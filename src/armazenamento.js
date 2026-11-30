// ARMAZENAMENTO: o C: (SSD) é pequeno; o J: (HD externo) é grande.
//  - Trabalho do lote fica no SSD (config.json → armazenamento.trabalho).
//  - Vídeo pronto → copiado para o HD (armazenamento.final/<dia>/<produto>/), conferido
//    (tamanho + duração com ffprobe) e SÓ ENTÃO apagado do SSD, junto com os
//    intermediários pesados (renders, clipes, imagens). Ficam roteiro, posts e prancha.
//  - _PARA_POSTAR do dia também vai para o HD.
//  - HD desconectado: os vídeos ficam no SSD (marcados como pendentes) e são
//    movidos quando ele voltar. Nunca se apaga nada sem uma cópia conferida.
//  - Dias antigos (armazenamento.arquivar_apos_dias) são movidos para armazenamento.arquivo.
import { existsSync, mkdirSync, readdirSync, statSync, copyFileSync, renameSync, unlinkSync, rmSync, cpSync } from 'node:fs';
import path from 'node:path';
import { carregarConfig } from './config.js';
import { duracaoMidia } from './exec.js';
import { espacoDisco } from './disco.js';
import { lerStatus, atualizarStatus, listarProdutosDoDia, listarDias, videosProntos } from './status.js';
import { lerVersoes } from './roteiro.js';
import { lerJson } from './dados.js';
import { criarLog } from './log.js';
import { dataLocal } from './log.js';

const log = criarLog('armazenamento');

export const discoConectado = (caminho) => !!caminho && espacoDisco(caminho).conectado;

/** O HD de destino está configurado e conectado? */
export function hdDisponivel(cfg = carregarConfig()) {
  const a = cfg.armazenamento;
  return !!(a.mover_finais && a.final && discoConectado(a.final));
}

/** Pasta _PARA_POSTAR do dia: no HD (se ligado e conectado) ou no SSD. */
export function pastaPostar(pastaDia, cfg = carregarConfig()) {
  const a = cfg.armazenamento;
  if (hdDisponivel(cfg)) return path.join(a.final, path.basename(pastaDia), '_PARA_POSTAR');
  return path.join(pastaDia, '_PARA_POSTAR');
}

/** Onde está o vídeo final de uma versão (SSD ou HD), ou null. */
export function arquivoFinal(pastaProduto, versao) {
  const local = path.join(pastaProduto, `final_${versao}.mp4`);
  if (existsSync(local)) return local;
  const noHd = lerStatus(pastaProduto)?.finais?.[versao]?.arquivo;
  return noHd && existsSync(noHd) ? noHd : null;
}

/** Copia e confere (tamanho + duração). Lança erro se a cópia não bater. */
async function copiarConferindo(origem, destino) {
  mkdirSync(path.dirname(destino), { recursive: true });
  const tmp = `${destino}.copiando`;
  copyFileSync(origem, tmp);
  const a = statSync(origem).size;
  const b = statSync(tmp).size;
  if (a !== b) {
    unlinkSync(tmp);
    throw new Error(`cópia incompleta de ${path.basename(origem)} (${b} de ${a} bytes)`);
  }
  if (/\.mp4$/i.test(origem)) {
    const [da, db] = await Promise.all([duracaoMidia(origem), duracaoMidia(tmp)]);
    if (Math.abs(da - db) > 0.05) {
      unlinkSync(tmp);
      throw new Error(`cópia de ${path.basename(origem)} com duração diferente (${db}s ≠ ${da}s)`);
    }
  }
  if (existsSync(destino)) unlinkSync(destino);
  renameSync(tmp, destino);
  return b;
}

function apagar(alvo) {
  try {
    rmSync(alvo, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 });
    return true;
  } catch {
    return false; // em uso: fica para a próxima
  }
}

/** Apaga do SSD os intermediários pesados de um produto já entregue. Mantém roteiro, posts, prancha, fotos. */
export function limparIntermediarios(pastaProduto) {
  apagar(path.join(pastaProduto, '_trabalho'));
  const clipes = path.join(pastaProduto, 'clipes');
  if (existsSync(clipes)) for (const n of readdirSync(clipes)) apagar(path.join(clipes, n));
  const sb = path.join(pastaProduto, 'storyboard');
  if (existsSync(sb)) {
    for (const n of readdirSync(sb)) if (/^cena\d+.*\.(png|jpe?g|webp|mp4)$/i.test(n) || n === '_ref') apagar(path.join(sb, n));
  }
}

/**
 * Entrega UM produto: copia os vídeos prontos (+ posts, roteiro, prancha) para o HD,
 * confere e apaga do SSD. Com todas as versões entregues, limpa os intermediários.
 * Retorna { entregues: [versões], pendente, erro }.
 */
export async function entregarProduto(pastaProduto, cfg = carregarConfig()) {
  const a = cfg.armazenamento;
  const nome = path.basename(pastaProduto);
  const dia = path.basename(path.dirname(pastaProduto));
  const out = { entregues: [], pendente: false, erro: null };
  if (!a.mover_finais || !a.final) return out;
  const locais = readdirSync(pastaProduto).map((n) => n.match(/^final_(v\d+)\.mp4$/i)?.[1]).filter(Boolean);
  if (!locais.length) return out;
  if (!discoConectado(a.final)) {
    out.pendente = true;
    atualizarStatus(pastaProduto, { pendente_hd: true });
    log.aviso(`${nome}: HD externo (${path.parse(a.final).root}) desconectado — os vídeos ficam no SSD e serão movidos quando ele voltar`);
    return out;
  }
  const destino = path.join(a.final, dia, nome);
  const finais = { ...(lerStatus(pastaProduto)?.finais ?? {}) };
  try {
    for (const v of locais) {
      const origem = path.join(pastaProduto, `final_${v}.mp4`);
      const alvo = path.join(destino, `final_${v}.mp4`);
      const bytes = await copiarConferindo(origem, alvo);
      // post, capa e folha de contato da versão vão junto
      for (const n of [`post_${v}.txt`, `capa_${v}.jpg`, `folha_${v}.jpg`]) {
        const arq = path.join(pastaProduto, n);
        if (existsSync(arq)) copyFileSync(arq, path.join(destino, n));
      }
      finais[v] = { arquivo: alvo, bytes, duracao: Math.round((await duracaoMidia(alvo)) * 100) / 100, copiado_em: new Date().toISOString() };
      unlinkSync(origem); // só depois da cópia conferida
      out.entregues.push(v);
    }
    for (const extra of ['roteiro.json', 'produto.json', path.join('storyboard', 'prancha.jpg')]) {
      const arq = path.join(pastaProduto, extra);
      if (existsSync(arq)) copyFileSync(arq, path.join(destino, path.basename(extra)));
    }
  } catch (e) {
    out.erro = e.message;
    log.erro(`${nome}: ${e.message} — os vídeos continuam no SSD`);
  }
  // todas as versões do roteiro entregues → limpa o SSD
  const roteiro = lerJson(path.join(pastaProduto, 'roteiro.json'));
  const ids = roteiro ? lerVersoes(roteiro).map((v) => v.id) : [];
  const todas = ids.length > 0 && ids.every((id) => finais[id]);
  if (todas && !out.erro) limparIntermediarios(pastaProduto);
  atualizarStatus(pastaProduto, {
    finais,
    pendente_hd: !!out.erro,
    ...(todas && !out.erro ? { entregue: true, entregue_em: new Date().toISOString() } : {}),
  });
  if (out.entregues.length) log.info(`${nome}: ${out.entregues.length} vídeo(s) no HD (${destino})`);
  return out;
}

/** Produtos com vídeo pronto ainda no SSD (HD estava desconectado, ou falhou). */
export function produtosPendentes(cfg = carregarConfig()) {
  const base = cfg.armazenamento.trabalho;
  const lista = [];
  for (const dia of listarDias(base)) {
    for (const p of listarProdutosDoDia(path.join(base, dia))) {
      if (readdirSync(p).some((n) => /^final_v\d+\.mp4$/i.test(n)) && (lerStatus(p)?.pendente_hd || cfg.armazenamento.mover_finais)) lista.push(p);
    }
  }
  return lista;
}

/**
 * Move para o HD o que ficou pendente (chamado ao iniciar uma produção e,
 * pelo painel, de tempos em tempos). Refaz o _PARA_POSTAR dos dias afetados.
 */
export async function entregarPendentes(cfg = carregarConfig(), { gerarParaPostar = null } = {}) {
  if (!hdDisponivel(cfg)) return { movidos: 0, dias: [] };
  const dias = new Set();
  let movidos = 0;
  for (const p of produtosPendentes(cfg)) {
    const r = await entregarProduto(p, cfg);
    movidos += r.entregues.length;
    if (r.entregues.length) dias.add(path.dirname(p));
  }
  if (gerarParaPostar) for (const d of dias) gerarParaPostar(d, cfg);
  if (movidos) log.info(`HD externo de volta: ${movidos} vídeo(s) movidos do SSD`);
  return { movidos, dias: [...dias].map((d) => path.basename(d)) };
}

/**
 * Arquiva os dias com mais de N dias: copia a pasta inteira para armazenamento.arquivo,
 * confere (quantidade e tamanho dos arquivos) e só então apaga do SSD.
 */
export function arquivarDiasAntigos(cfg = carregarConfig(), { hoje = dataLocal() } = {}) {
  const a = cfg.armazenamento;
  if (!a.arquivo || !discoConectado(a.arquivo)) return [];
  const limite = new Date(`${hoje}T12:00:00`);
  limite.setDate(limite.getDate() - (Number(a.arquivar_apos_dias) || 7));
  const corte = dataLocal(limite);
  const arquivados = [];
  for (const dia of listarDias(a.trabalho)) {
    if (dia >= corte) continue;
    const origem = path.join(a.trabalho, dia);
    const destino = path.join(a.arquivo, dia);
    try {
      cpSync(origem, destino, { recursive: true, force: true });
      // confere CADA arquivo da origem: existe no destino e com o mesmo tamanho
      // (o destino pode já ter arquivos de um arquivamento anterior do mesmo dia)
      const conferir = (rel) => {
        for (const x of readdirSync(path.join(origem, rel), { withFileTypes: true })) {
          const r = path.join(rel, x.name);
          if (x.isDirectory()) conferir(r);
          else {
            const d = path.join(destino, r);
            if (!existsSync(d) || statSync(d).size !== statSync(path.join(origem, r)).size) throw new Error(`a cópia de ${r} não bateu com o original`);
          }
        }
      };
      conferir('');
      if (apagar(origem)) arquivados.push(dia);
    } catch (e) {
      log.erro(`Arquivar ${dia}: ${e.message} — o dia continua no SSD`);
    }
  }
  if (arquivados.length) log.info(`Arquivado(s) no HD: ${arquivados.join(', ')}`);
  return arquivados;
}

/** Versões prontas de um produto (no SSD ou já no HD). */
export const versoesProntas = (pastaProduto) => videosProntos(pastaProduto);
