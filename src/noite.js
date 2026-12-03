#!/usr/bin/env node
// AGENDA NOTURNA (v2): em sequência, sem disputar a GPU.
//   1) mineração (feed DELTA + releitura das lojas em rodízio) dentro da janela agenda.mineracao (padrão 1h–4h);
//   2) produção (roteiros → imagens → clipes → montagem) dentro da janela agenda.producao (padrão 4h–8h).
// Durante as duas, o PC não entra em suspensão/hibernação (SetThreadExecutionState). No fim, grava o
// relatório da noite (pasta do dia: relatorio_noite.txt + dados/noites.json) e, se configurado, hiberna/desliga.
//
//   node src/noite.js              agendado pelo Windows na hora de início da mineração
//   node src/noite.js --agora      roda já, com a mesma duração das janelas, sem esperar a janela da produção
//   node src/noite.js --dia AAAA-MM-DD   (opcional) outro dia
//   node src/noite.js --agora --teste   Modo teste (sem API e sem GPU)
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarConfig, pastaDoDia } from './config.js';
import { dataLocal, criarLog } from './log.js';
import { lerDados, gravarDados, esperar } from './dados.js';
import { temShopee } from './env.js';
import { minerarFinalistas } from './oportunidades.js';
import { calibrarDosDados } from './calibracao.js';
import { clipesPorProduto, cenasAnimadas } from './clipes.js';
import { produzirDia, desligarAoTerminar, aplicarModoNoite } from './produzir.js';
import { estimarNoite } from './tempos.js';

const log = criarLog('noite');
const ARQ_NOITES = 'noites.json';

/** "HH:MM" → minutos do dia. */
export function minutosDoDia(hhmm) {
  const m = String(hhmm ?? '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error(`Horário inválido: "${hhmm}" (use HH:MM)`);
  return +m[1] * 60 + +m[2];
}

/**
 * Janelas da noite a partir de um instante de início (`agora`):
 *   agendado: a mineração começa no horário dela (hoje, ou o mesmo instante se já passou um pouco);
 *   --agora: começa já e mantém as mesmas durações e o mesmo intervalo entre as janelas.
 * Retorna { mineracao: { inicio, fim }, producao: { inicio, fim } } em timestamps (ms).
 */
export function janelasDaNoite(agenda, agora = Date.now()) {
  const dur = (a, b) => ((minutosDoDia(b) - minutosDoDia(a) + 1440) % 1440 || 1440) * 60000;
  const mIni = agora;
  const mFim = mIni + dur(agenda.mineracao.inicio, agenda.mineracao.fim);
  const pIni = Math.max(mFim, mIni + dur(agenda.mineracao.inicio, agenda.producao.inicio) % (1440 * 60000));
  const pFim = pIni + dur(agenda.producao.inicio, agenda.producao.fim);
  return { mineracao: { inicio: mIni, fim: mFim }, producao: { inicio: pIni, fim: pFim } };
}

/**
 * Impede o PC de suspender/hibernar enquanto o processo roda (ES_CONTINUOUS | ES_SYSTEM_REQUIRED).
 * Retorna { ativo, parar() }. Fora do Windows não faz nada.
 */
export function manterAcordado() {
  if (process.platform !== 'win32') return { ativo: false, parar() {} };
  const script = [
    "$t = Add-Type -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);' -Name Energia -Namespace FindFlow -PassThru",
    'while ($true) { [void]$t::SetThreadExecutionState([uint32]"0x80000001"); Start-Sleep -Seconds 30 }',
  ].join('; ');
  const proc = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: 'ignore' });
  proc.on('error', () => {});
  return { ativo: true, parar: () => { try { proc.kill(); } catch { /* já saiu */ } } };
}

const hora = (ts) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Relatório da noite em texto. */
export function textoRelatorioNoite(r) {
  const l = [`Noite de ${r.dia}${r.teste ? ' (MODO TESTE)' : ''} — ${r.origem}`, ''];
  l.push(`PC acordado durante as tarefas: ${r.acordado ? 'sim' : 'não (fora do Windows)'}`);
  l.push(`Janela da mineração: ${hora(r.janelas.mineracao.inicio)}–${hora(r.janelas.mineracao.fim)} · produção: ${r.producao?.pulada?.startsWith('produção noturna desligada') ? 'desligada' : `${hora(r.janelas.producao.inicio)}–${hora(r.janelas.producao.fim)}`}`);
  l.push('');
  const m = r.mineracao;
  if (m.pulada) l.push(`Mineração: não rodou (${m.pulada})`);
  else {
    l.push(`Mineração: ${hora(m.inicio)} → ${hora(m.fim)}${m.erro ? ` · ERRO: ${m.erro}` : ''}`);
    if (m.resumo) {
      const s = m.resumo;
      l.push(`  feed DELTA: ${s.linhas_feed} linhas, ${s.novos_feed} NOVO(S) · feed`);
      l.push(`  lojas relidas: ${s.lojas} (${s.lojas_completas} até o fim), ${s.lidos} produtos, ${s.novos_releitura} NOVO(S) · releitura`);
      l.push(`  aprovados nos filtros: ${s.aprovados} · finalistas: ${m.finalistas}${s.falhas ? ` · ${s.falhas} página(s) com falha puladas` : ''}`);
      if (s.aviso) l.push(`  aviso: ${s.aviso}`);
    }
  }
  if (r.calibracao) {
    l.push(r.calibracao.erro ? `Ranking da calibração: ERRO — ${r.calibracao.erro}`
      : `Ranking da calibração: ${r.calibracao.top} produto(s) em docs/calibracao-fase2.md (${r.calibracao.aprovados} aprovados de ${r.calibracao.lidos} lidos)${r.calibracao.aviso ? ` · aviso: ${r.calibracao.aviso}` : ''}`);
  }
  const p = r.producao;
  l.push('');
  if (p.pulada) l.push(`Produção: não rodou (${p.pulada})`);
  else {
    l.push(`Produção: ${hora(p.inicio)} → ${hora(p.fim)} · ${p.quantidade} produto(s) planejado(s) para caber na janela${p.erro ? ` · ERRO: ${p.erro}` : ''}`);
    if (p.relatorio) l.push(`  ${p.relatorio.videos_gerados} vídeo(s) novo(s), ${p.relatorio.falhas?.length ?? 0} aviso(s)/falha(s), ${p.relatorio.minutos} min`);
    if (p.fim > r.janelas.producao.fim) l.push(`  passou do fim da janela em ${Math.round((p.fim - r.janelas.producao.fim) / 60000)} min`);
  }
  l.push('', `Ao terminar: ${r.ao_terminar}`);
  return l.join('\n') + '\n';
}

/**
 * A noite inteira. agora: true = começa já (teste manual). Retorna o relatório (objeto).
 */
export async function executarNoite({ cfg = carregarConfig(), dia = dataLocal(), teste = null, origem = 'agenda noturna', esperarJanela = true, aoLinha = (t) => log.info(t) } = {}) {
  const sim = !!(teste ?? cfg.modo_teste);
  const janelas = janelasDaNoite(cfg.agenda);
  const acordado = manterAcordado();
  const r = { dia, origem, teste: sim, inicio: Date.now(), janelas, acordado: acordado.ativo, mineracao: {}, producao: {}, ao_terminar: cfg.noite?.ao_terminar ?? 'nada' };
  aoLinha(`Noite: mineração até ${hora(janelas.mineracao.fim)}, produção ${hora(janelas.producao.inicio)}–${hora(janelas.producao.fim)}. PC acordado: ${acordado.ativo ? 'sim' : 'não'}.`);
  try {
    // ---- 1) mineração ----
    if (!cfg.produzir.minerar) r.mineracao.pulada = 'mineração automática desligada nas configurações';
    else if (sim) r.mineracao.pulada = 'Modo teste (os produtos de exemplo são criados na produção)';
    else if (!temShopee()) r.mineracao.pulada = 'faltam as chaves da Shopee no .env';
    else {
      r.mineracao.inicio = Date.now();
      try {
        const m = await minerarFinalistas({ cfg, dia, prazo: janelas.mineracao.fim, aoLinha });
        r.mineracao.resumo = m.resumo;
        r.mineracao.finalistas = m.finalistas.length;
      } catch (e) {
        r.mineracao.erro = e.message;
        aoLinha(`Mineração falhou: ${e.message}`);
      }
      r.mineracao.fim = Date.now();
    }
    // ---- 1b) ranking da calibração a partir da leitura que acabou de ser gravada (sem a API) ----
    if (cfg.agenda.calibracao_apos_mineracao && r.mineracao.inicio && !r.mineracao.erro) {
      try {
        const c = await calibrarDosDados({ cfg, aoLinha, prazo: janelas.mineracao.fim });
        r.calibracao = { arquivo: c.arquivo, top: c.top.length, aprovados: c.aprovados, lidos: c.lidos, aviso: c.aviso };
        aoLinha(`Ranking da calibração gravado: ${c.arquivo} (${c.top.length} produtos)`);
      } catch (e) {
        r.calibracao = { erro: e.message };
        aoLinha(`Ranking da calibração falhou: ${e.message}`);
      }
    }
    // ---- 2) produção (só depois da mineração: a GPU fica livre para o ComfyUI) ----
    if (cfg.agenda.producao_ativa === false) {
      r.producao.pulada = 'produção noturna desligada (agenda.producao_ativa)';
      return r;
    }
    if (esperarJanela && Date.now() < janelas.producao.inicio) {
      aoLinha(`Aguardando a janela da produção (${hora(janelas.producao.inicio)})…`);
      while (Date.now() < janelas.producao.inicio) await esperar(Math.min(60000, janelas.producao.inicio - Date.now()));
    }
    const horas = Math.max(0, (janelas.producao.fim - Date.now()) / 3600000);
    aplicarModoNoite(cfg, { fimJanela: janelas.producao.fim });
    const cenas = clipesPorProduto(cenasAnimadas(cfg), cfg.storyboard.cenas);
    const cabem = estimarNoite({ horas, imagensPorProduto: cfg.storyboard.cenas * (cfg.comfy.imagem.variacoes_por_cena || 1), clipesPorProduto: cenas, versoes: cfg.produzir.versoes }).produtos;
    const quantidade = Math.max(0, Math.min(cfg.mineracao.quantidade, cabem));
    r.producao.quantidade = quantidade;
    if (!quantidade) r.producao.pulada = `não cabe nenhum produto em ${Math.round(horas * 60)} min`;
    else {
      r.producao.inicio = Date.now();
      try {
        cfg.comfy.auto_iniciar = true; // de madrugada, abre o ComfyUI sozinho
        r.producao.relatorio = await produzirDia({ cfg, dia, teste: sim, auto: true, quantidade, origem });
      } catch (e) {
        r.producao.erro = e.message;
        aoLinha(`Produção falhou: ${e.message}`);
      }
      r.producao.fim = Date.now();
    }
  } finally {
    acordado.parar();
    r.fim = Date.now();
    gravarRelatorioNoite(r, cfg);
  }
  return r;
}

function gravarRelatorioNoite(r, cfg) {
  try {
    const pasta = pastaDoDia(r.dia, cfg);
    mkdirSync(pasta, { recursive: true });
    writeFileSync(path.join(pasta, 'relatorio_noite.txt'), textoRelatorioNoite(r), 'utf8');
  } catch (e) {
    log.aviso(`relatório da noite: ${e.message}`);
  }
  const h = lerDados(ARQ_NOITES, { noites: [] });
  const resumo = { ...r, producao: { ...r.producao, relatorio: r.producao.relatorio ? { videos_gerados: r.producao.relatorio.videos_gerados, falhas: r.producao.relatorio.falhas?.length ?? 0, minutos: r.producao.relatorio.minutos } : null } };
  h.noites = [resumo, ...h.noites].slice(0, 30);
  gravarDados(ARQ_NOITES, h);
}

/** Últimas noites (para o painel). */
export const ultimasNoites = () => lerDados(ARQ_NOITES, { noites: [] }).noites;

async function main() {
  const args = process.argv.slice(2);
  const cfg = carregarConfig();
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const agora = args.includes('--agora');
  const r = await executarNoite({
    cfg, dia: valor('--dia') ?? dataLocal(), teste: args.includes('--teste') ? true : null,
    origem: agora ? 'manual (--agora)' : 'agenda noturna', esperarJanela: !agora,
  });
  console.log('\n' + textoRelatorioNoite(r));
  desligarAoTerminar(cfg);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    log.erro(e.stack ?? e.message);
    process.exit(1);
  });
}
