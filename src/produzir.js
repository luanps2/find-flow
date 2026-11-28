#!/usr/bin/env node
// "PRODUZIR O DIA": a esteira inteira em 1 comando (ou 1 clique no painel).
//   minerar (+ fotos) → roteiros/storyboard (claude -p) → imagens → clipes → montar → _PARA_POSTAR
//
//   node src/produzir.js                 mostra a estimativa de custo e pergunta antes
//   node src/produzir.js --auto          sem perguntas (Agendador do Windows)
//   node src/produzir.js --estimar       só mostra a estimativa
//   node src/produzir.js --simulado      tudo simulado (não gasta nada)
//   node src/produzir.js --noite         lote completo no seu PC (ComfyUI), sem perguntas;
//                                        no fim, relatório e (se configurado) hiberna/desliga o PC
//   opções: --dia AAAA-MM-DD  --quantidade N (ou --qtd N)  --sim (não perguntar)  --continuar
//
// Retomada: cada etapa pula o que já está pronto. Se cair no meio, rode de novo.
import { existsSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { carregarConfig, RAIZ, pastaDoDia, pastaSaida } from './config.js';
import { dataLocal, criarLog } from './log.js';
import { temGemini, temShopee, carregarEnv } from './env.js';
import { lerJson, gravarJson } from './dados.js';
import { criarTrava } from './trava.js';
import { listarProdutosDoDia, atualizarMaterial, atualizarResumoDia, videosProntos } from './status.js';
import { minerarDia } from './minerar.js';
import { executarClaude, localizarClaude, pedidoRoteiros } from './claude.js';
import { escreverRoteiroSimulado } from './roteiro_simulado.js';
import { validarRoteiro, ehStoryboard } from './roteiro.js';
import { imagensFaltando, gerarImagensProduto, gerarImagensEmLote, lerRoteiro, provedorImagem, PROVEDORES_IMAGEM } from './storyboard.js';
import { gerarClipesProduto, clipesFaltando, cenasAnimadas, provedorVideo, geraClipes, PROVEDORES_VIDEO } from './video_ia.js';
import { garantirComfy } from './provedores/comfy/cliente.js';
import { espacoDisco } from './disco.js';
import { mediasDeTempo, registrarTempo } from './tempos.js';
import { entregarPendentes, arquivarDiasAntigos } from './armazenamento.js';
import { gerarParaPostar } from './postagem.js';
import { lerStatus } from './status.js';
import { criarOrcamento, precoImagem, precoClipe, gastoDoDia, arredondar } from './custos.js';
import { executarMontagem } from './montagem.js';

const log = criarLog('produzir');
const trava = criarTrava('producao');

export const ETAPAS_PRODUCAO = [
  { id: 'minerar', titulo: 'Minerar produtos e baixar fotos' },
  { id: 'roteiros', titulo: 'Roteiros e storyboard (Claude)' },
  { id: 'imagens', titulo: 'Imagens do storyboard' },
  { id: 'clipes', titulo: 'Clipes (animação das cenas)' },
  { id: 'montar', titulo: 'Montar os vídeos' },
  { id: 'postar', titulo: 'Separar para postar' },
];

export const estadoProducao = () => trava.estado();

/** Produto minerado em modo simulado (foto falsa): nunca usa API paga. */
export const produtoSimulado = (pasta) => !!lerJson(path.join(pasta, 'produto.json'))?.simulado;
const arqEstado = (dia) => path.join(pastaDoDia(dia), 'producao.json');
export const lerProducao = (dia) => lerJson(arqEstado(dia));

/** Lote da Batch API (só Gemini)? "auto" = só no --auto (de madrugada dá tempo de esperar). */
export function usarLote(cfg, auto) {
  const b = cfg.imagem_ia.batch;
  return cfg.provedores?.imagem === 'gemini' && (b === 'sempre' || (b === 'auto' && !!auto));
}

/** Aviso de pouco espaço no SSD (C:), onde ficam o ComfyUI e o trabalho temporário. */
export function avisoDeEspaco(cfg) {
  const minimo = cfg.comfy?.espaco_minimo_gb ?? 30;
  const c = espacoDisco('C:\\');
  return c.conectado && c.livre_gb < minimo
    ? `Pouco espaço no C: (${c.livre_gb} GB livres; o recomendado é ${minimo} GB) — libere espaço para o lote não falhar.`
    : null;
}

// ------------------------------------------------------------------ estimativa
/**
 * Quanto o lote deve custar, antes de rodar.
 * Produtos que ainda não têm roteiro contam como 6 imagens (e 1 ou 6 clipes, pelo modo).
 */
export function estimarProducao({ cfg, dia, quantidade = null, simulado = null, auto = false }) {
  const sim = simulado ?? cfg.simulado;
  const pastaDia = pastaDoDia(dia, cfg);
  const existentes = listarProdutosDoDia(pastaDia);
  const alvo = quantidade ?? cfg.mineracao.quantidade;
  const novos = cfg.produzir.minerar && (sim || temShopee()) ? Math.max(0, alvo - existentes.length) : 0;
  const provImg = provedorImagem(cfg);
  const provVid = provedorVideo(cfg);
  const quais = geraClipes(cfg) ? cenasAnimadas(cfg) : 'nenhuma';
  const porProdutoClipes = quais === 'todas' ? cfg.storyboard.cenas : quais === 'gancho' ? 1 : 0;
  const porProdutoImagens = provImg === 'fotos' ? 0 : cfg.storyboard.cenas;

  let imagens = novos * porProdutoImagens;
  let clipes = novos * porProdutoClipes;
  for (const p of existentes) {
    const roteiro = lerRoteiro(p);
    if (!roteiro) {
      imagens += porProdutoImagens;
      clipes += porProdutoClipes;
    } else if (ehStoryboard(roteiro)) {
      if (porProdutoImagens) imagens += imagensFaltando(p, roteiro).length;
      clipes += clipesFaltando(p, quais, roteiro).length;
    }
  }
  const lote = usarLote(cfg, auto) && !sim;
  // só as APIs custam; a GPU local é de graça
  const usdImagens = provImg === 'gemini' ? imagens * precoImagem(cfg, { lote }) : 0;
  const usdClipes = provVid === 'api' ? clipes * precoClipe(cfg) : 0;
  // tempo de GPU (provedor local), pelos tempos medidos
  const medias = mediasDeTempo();
  const segGpu = (provImg === 'local' ? imagens * (medias.imagem?.media_seg ?? 20) : 0)
    + (provVid === 'local' ? clipes * (medias.video?.media_seg ?? 70) : 0);
  const gasto = gastoDoDia(dia, { simulado: sim });
  const limite = Number(cfg.custo.limite_diario_usd) || 0;
  const total = usdImagens + usdClipes;
  const avisos = [];
  if (!sim && provImg === 'gemini' && !temGemini() && imagens) avisos.push('Sem GEMINI_API_KEY no .env: as imagens não serão geradas (vídeos com as fotos reais).');
  if (!sim && provVid === 'api' && !temGemini() && clipes) avisos.push('Sem GEMINI_API_KEY no .env: os clipes não serão gerados (Ken Burns).');
  if (!sim && (provImg === 'local' || provVid === 'local')) {
    const espaco = avisoDeEspaco(cfg);
    if (espaco) avisos.push(espaco);
  }
  if (!sim && !temShopee() && cfg.produzir.minerar) avisos.push('Sem a chave da Shopee: a mineração fica de fora e entram só os produtos que você cadastrar.');
  if (limite && gasto + total > limite) avisos.push(`A estimativa passa do limite diário (US$ ${limite.toFixed(2)}): parte dos produtos sairá no modo econômico, com as fotos reais.`);
  return {
    dia,
    simulado: !!sim,
    modo_video: provVid,
    provedor_imagem: provImg,
    provedor_video: provVid,
    cenas_animadas: quais,
    minutos_gpu: Math.round(segGpu / 6) / 10,
    lote,
    produtos_existentes: existentes.length,
    produtos_novos: novos,
    imagens,
    clipes,
    usd_imagens: arredondar(usdImagens),
    usd_clipes: arredondar(usdClipes),
    usd_total: arredondar(total),
    gasto_hoje: gasto,
    limite,
    restante: limite ? arredondar(Math.max(0, limite - gasto)) : null,
    avisos,
  };
}

// ------------------------------------------------------------------ produção
/**
 * Roda a produção do dia. Eventos em aoEvento({ tipo: 'etapa'|'linha'|'fim', ... }).
 * aoProgresso: progresso da montagem (mesmo formato do executarMontagem).
 * Retorna o relatório final.
 */
export async function produzirDia({
  cfg = carregarConfig(), dia = dataLocal(), simulado = null, auto = false, quantidade = null,
  continuar = false, origem = 'terminal', aoEvento = () => {}, aoProgresso = () => {},
}) {
  carregarEnv({ recarregar: true }); // pega chaves novas do .env (painel aberto há horas)
  const sim = !!(simulado ?? cfg.simulado);
  if (!PROVEDORES_IMAGEM.includes(cfg.provedores?.imagem)) throw new Error(`provedores.imagem inválido: "${cfg.provedores?.imagem}" (use ${PROVEDORES_IMAGEM.join(', ')})`);
  if (!PROVEDORES_VIDEO.includes(cfg.provedores?.video)) throw new Error(`provedores.video inválido: "${cfg.provedores?.video}" (use ${PROVEDORES_VIDEO.join(', ')})`);
  trava.pegar({ origem, dia, etapa: 'início' }, (a, hora) => `Já existe uma produção em andamento (iniciada às ${hora} pelo ${a.origem}). Aguarde terminar.`);

  const pastaDia = pastaDoDia(dia, cfg);
  const inicio = Date.now();
  const anterior = lerProducao(dia);
  const estado = {
    dia,
    simulado: sim,
    auto: !!auto,
    modo_video: cfg.provedores.video,
    provedor_imagem: cfg.provedores.imagem,
    provedor_video: cfg.provedores.video,
    inicio: new Date().toISOString(),
    fim: null,
    estado: 'rodando',
    revisado: !!(continuar || anterior?.revisado),
    etapas: Object.fromEntries(ETAPAS_PRODUCAO.map((e) => [e.id, { estado: 'pendente', mensagem: '' }])),
    falhas: [],
    contagem: { imagens: 0, clipes: 0 },
    relatorio: null,
  };
  const gastoAntes = gastoDoDia(dia, { simulado: sim });
  const gravar = () => gravarJson(arqEstado(dia), estado);
  const linha = (texto) => {
    log.info(texto);
    aoEvento({ tipo: 'linha', texto });
  };
  const etapa = (id, novoEstado, mensagem = '') => {
    const e = estado.etapas[id];
    e.estado = novoEstado;
    e.mensagem = mensagem;
    if (novoEstado === 'rodando') e.inicio = new Date().toISOString();
    else e.fim = new Date().toISOString();
    trava.atualizar({ etapa: id });
    gravar();
    aoEvento({ tipo: 'etapa', etapa: id, estado: novoEstado, mensagem });
    if (novoEstado !== 'rodando') log.info(`[${id}] ${novoEstado}${mensagem ? `: ${mensagem}` : ''}`);
  };
  const falha = (texto) => {
    estado.falhas.push(texto);
    log.aviso(texto);
  };

  let videosAntes = 0;
  let montagem = null;
  try {
    gravar();
    log.info(`Produção do dia ${dia} iniciada${sim ? ' (SIMULADO)' : ''}${auto ? ' (automática)' : ''} — imagens: ${cfg.provedores.imagem}, vídeo: ${cfg.provedores.video}`);
    videosAntes = listarProdutosDoDia(pastaDia).reduce((s, p) => s + videosProntos(p).length, 0);
    // armazenamento: o que ficou no SSD (HD estava desconectado) vai para o HD; dias antigos são arquivados
    try {
      const pend = await entregarPendentes(cfg, { gerarParaPostar });
      if (pend.movidos) linha(`${pend.movidos} vídeo(s) pendente(s) movido(s) para o HD externo`);
      if (cfg.armazenamento.arquivar_automatico) {
        const arq = arquivarDiasAntigos(cfg, { hoje: dia });
        if (arq.length) linha(`Dias antigos arquivados no HD: ${arq.join(', ')}`);
      }
    } catch (e) {
      falha(`armazenamento: ${e.message}`);
    }

    // ---------------- 1) minerar ----------------
    etapa('minerar', 'rodando');
    if (!cfg.produzir.minerar) {
      etapa('minerar', 'pulada', 'mineração desligada (usa os produtos cadastrados)');
    } else if (!sim && !temShopee()) {
      // sem as chaves, uma produção de verdade não cria produtos falsos: usa os cadastrados
      etapa('minerar', 'pulada', 'sem a chave da Shopee: usando os produtos cadastrados');
    } else {
      const existentes = listarProdutosDoDia(pastaDia).length;
      const alvo = quantidade ?? cfg.mineracao.quantidade;
      const falta = alvo - existentes;
      if (falta <= 0) {
        etapa('minerar', 'ok', `o dia já tem ${existentes} produto(s)`);
      } else {
        try {
          const r = await minerarDia({ cfg, dia, quantidade: falta, simulado: sim ? true : null, aoLinha: linha });
          for (const f of r.falhas) falha(`minerar: ${f}`);
          etapa('minerar', 'ok', `${r.criados.length} produto(s) criado(s)${r.simulado ? ' (dados simulados)' : ''}`);
        } catch (e) {
          falha(`minerar: ${e.message}`);
          etapa('minerar', 'erro', e.message);
        }
      }
    }
    const produtos = listarProdutosDoDia(pastaDia);
    if (!produtos.length) throw new Error('Nenhum produto no dia (a mineração não criou nada).');

    // ---------------- 2) roteiros ----------------
    etapa('roteiros', 'rodando');
    const semRoteiro = produtos.filter((p) => !existsSync(path.join(p, 'roteiro.json')));
    if (!semRoteiro.length) {
      etapa('roteiros', 'ok', 'todos os produtos já têm roteiro');
    } else if (sim) {
      for (const p of semRoteiro) escreverRoteiroSimulado(p, cfg.produzir.versoes);
      etapa('roteiros', 'ok', `${semRoteiro.length} roteiro(s) simulado(s)`);
    } else if (!localizarClaude(cfg)) {
      falha('roteiros: Claude Code não encontrado (defina "claude.caminho" no config.json)');
      etapa('roteiros', 'erro', 'Claude Code não encontrado');
    } else {
      linha(`Claude: gerando ${semRoteiro.length} roteiro(s)…`);
      const r = await executarClaude({
        cfg,
        pedido: pedidoRoteiros(cfg, dia),
        aoLinha: (t) => aoEvento({ tipo: 'linha', texto: t }),
      });
      const aindaSem = semRoteiro.filter((p) => !existsSync(path.join(p, 'roteiro.json')));
      for (const p of aindaSem) falha(`${path.basename(p)}: o Claude não escreveu o roteiro`);
      etapa('roteiros', r.ok && !aindaSem.length ? 'ok' : 'erro',
        `${semRoteiro.length - aindaSem.length} de ${semRoteiro.length} roteiro(s)${r.ok ? '' : ` — Claude terminou com erro (código ${r.codigo})`}`);
    }
    // roteiros inválidos não seguem (o montar.js também recusaria)
    const validos = [];
    for (const p of produtos) {
      const roteiro = lerRoteiro(p);
      if (!roteiro) continue;
      const v = validarRoteiro(roteiro, cfg);
      if (v.erros.length) falha(`${path.basename(p)}: roteiro com erro — ${v.erros[0]}`);
      else validos.push(p);
      atualizarMaterial(p);
    }

    // ---------------- 3) imagens ----------------
    etapa('imagens', 'rodando');
    const orcamento = criarOrcamento({ cfg, dia, simulado: sim });
    // produtos já entregues no HD (SSD limpo) não geram nada de novo
    const comStoryboard = validos.filter((p) => ehStoryboard(lerRoteiro(p)) && !lerStatus(p)?.entregue);
    const precisam = comStoryboard.filter((p) => imagensFaltando(p).length);
    const provImg = provedorImagem(cfg);
    // ComfyUI: confere (e, se configurado, inicia) uma vez antes de TODAS as imagens
    const precisaGpu = !sim && (provImg === 'local' || provedorVideo(cfg) === 'local');
    let comfyOk = false;
    if (precisaGpu && (precisam.length || comStoryboard.some((p) => clipesFaltando(p, cfg).length))) {
      const espaco = avisoDeEspaco(cfg);
      if (espaco) falha(espaco);
      const st = await garantirComfy(cfg, { aoLinha: linha });
      comfyOk = st.online;
      if (comfyOk) linha(`ComfyUI pronto: ${st.gpu}, ${st.vram_livre_gb} GB de VRAM livre`);
      else falha(`ComfyUI ${st.erro ?? 'indisponível'} — imagens com as fotos do produto e cenas com Ken Burns`);
    }
    if (!precisam.length) {
      etapa('imagens', 'ok', comStoryboard.length ? 'todas as imagens já existem' : 'nenhum roteiro em formato storyboard');
    } else if (!sim && provImg === 'fotos') {
      etapa('imagens', 'pulada', 'usando as fotos do produto (provedor "fotos")');
    } else if (!sim && provImg === 'local' && !comfyOk) {
      etapa('imagens', 'pulada', 'ComfyUI indisponível — usando as fotos do produto');
    } else if (!sim && provImg === 'gemini' && !temGemini()) {
      falha('imagens: sem GEMINI_API_KEY no .env — vídeos montados com as fotos reais');
      etapa('imagens', 'pulada', 'sem GEMINI_API_KEY (vídeos com as fotos reais)');
    } else {
      let geradas = 0;
      let semOrcamento = 0;
      const reais = precisam.filter((p) => !produtoSimulado(p));
      if (usarLote(cfg, auto) && !sim && reais.length) {
        linha(`Enviando ${reais.length} produto(s) num lote da Batch API (metade do preço)…`);
        const r = await gerarImagensEmLote({ pastas: reais, cfg, orcamento, dia, aoLinha: linha });
        geradas += r.geradas;
        estado.contagem.imagens += r.geradas;
        semOrcamento += r.semOrcamento.length;
        if (r.expirou) linha('O lote não terminou a tempo: o restante será gerado na hora.');
      }
      for (const [i, p] of precisam.entries()) {
        if (!imagensFaltando(p).length) continue;
        aoEvento({ tipo: 'etapa', etapa: 'imagens', estado: 'rodando', mensagem: `produto ${i + 1}/${precisam.length}` });
        const r = await gerarImagensProduto({ pasta: p, cfg, orcamento, simulado: sim || produtoSimulado(p), aoLinha: linha });
        geradas += r.geradas;
        estado.contagem.imagens += r.geradas;
        if (r.semOrcamento) semOrcamento++;
        for (const f of r.falhas) falha(`${path.basename(p)}: imagem ${f}`);
      }
      etapa('imagens', 'ok', `${geradas} imagem(ns) gerada(s)${semOrcamento ? ` · ${semOrcamento} produto(s) no modo econômico (limite de gasto)` : ''}`);
    }

    // pausa opcional para revisar a prancha antes dos clipes (que custam mais / demoram mais)
    if (cfg.produzir.pausar_no_storyboard && !auto && !estado.revisado && geraClipes(cfg)) {
      estado.estado = 'pausado';
      for (const id of ['clipes', 'montar', 'postar']) estado.etapas[id].mensagem = 'aguardando sua revisão do storyboard';
      gravar();
      linha('Pausado: revise as pranchas (aba Material) e clique em "Continuar" para gerar os clipes e montar.');
      const relatorio = montarRelatorio({ estado, dia, pastaDia, inicio, gastoAntes, sim, videosAntes, montagem });
      aoEvento({ tipo: 'fim', relatorio, pausado: true });
      return relatorio;
    }

    // ---------------- 4) clipes ----------------
    // (todas as imagens de todos os produtos já foram feitas: agora só o modelo de vídeo fica na GPU)
    etapa('clipes', 'rodando');
    const provVid = provedorVideo(cfg);
    if (!geraClipes(cfg)) {
      etapa('clipes', 'pulada', provVid === 'flow_manual' ? 'Flow manual: envie os clipes na aba Material (o vídeo é remontado)' : 'Ken Burns (sem clipes)');
    } else if (!sim && provVid === 'local' && !comfyOk) {
      etapa('clipes', 'pulada', 'ComfyUI indisponível — cenas com Ken Burns');
    } else if (!sim && provVid === 'api' && !temGemini()) {
      etapa('clipes', 'pulada', 'sem GEMINI_API_KEY (Ken Burns)');
    } else {
      let gerados = 0;
      const alvos = comStoryboard.filter((p) => clipesFaltando(p, cfg, undefined, sim).length);
      for (const [i, p] of alvos.entries()) {
        aoEvento({ tipo: 'etapa', etapa: 'clipes', estado: 'rodando', mensagem: `produto ${i + 1}/${alvos.length}` });
        const r = await gerarClipesProduto({ pasta: p, cfg, orcamento, simulado: sim || produtoSimulado(p), aoLinha: linha });
        gerados += r.gerados;
        estado.contagem.clipes += r.gerados;
        for (const f of r.falhas) falha(`${path.basename(p)}: clipe ${f}`);
      }
      etapa('clipes', 'ok', alvos.length ? `${gerados} clipe(s) gerado(s)` : 'todos os clipes já existem');
    }

    // ---------------- 5) montar + 6) postar ----------------
    etapa('montar', 'rodando');
    try {
      montagem = await executarMontagem({ cfg, pastaDia, origem: 'produção', aoProgresso });
      const vs = montagem.resultados.flatMap((r) => r.versoes);
      const falhasM = vs.filter((v) => !v.ok);
      for (const r of montagem.resultados) {
        if (r.aguardando) falha(`${r.pasta}: não montado (${r.aguardando})`);
        if (r.erro) falha(`${r.pasta}: ${r.erro}`);
        for (const v of r.versoes.filter((x) => !x.ok)) falha(`${r.pasta} ${v.id}: ${v.erro}`);
      }
      etapa('montar', falhasM.length ? 'erro' : 'ok',
        `${vs.filter((v) => v.ok && !v.pulada).length} vídeo(s) gerado(s), ${vs.filter((v) => v.pulada).length} já pronto(s)${falhasM.length ? `, ${falhasM.length} falha(s)` : ''}`);
      etapa('postar', montagem.postagem ? 'ok' : 'erro', montagem.postagem ? `${montagem.postagem.videos} vídeo(s) em _PARA_POSTAR` : 'não gerou a pasta');
    } catch (e) {
      falha(`montar: ${e.message}`);
      etapa('montar', 'erro', e.message);
      etapa('postar', 'pulada', 'montagem não rodou');
    }
    estado.estado = 'concluído';
  } catch (e) {
    estado.estado = 'erro';
    falha(e.message);
  } finally {
    estado.fim = new Date().toISOString();
    for (const e of Object.values(estado.etapas)) if (e.estado === 'rodando') e.estado = 'erro';
    if (estado.estado !== 'pausado') {
      estado.relatorio = montarRelatorio({ estado, dia, pastaDia, inicio, gastoAntes, sim, videosAntes, montagem });
      gravar();
      escreverRelatorioTxt(pastaDia, estado.relatorio);
      if (existsSync(pastaDia)) atualizarResumoDia(pastaDia);
    }
    trava.soltar();
  }
  log.info(`Produção terminada: ${estado.relatorio.videos_gerados} vídeo(s) novo(s), ${estado.falhas.length} aviso(s)/falha(s), US$ ${estado.relatorio.custo_usd.toFixed(2)}, ${estado.relatorio.minutos} min`);
  aoEvento({ tipo: 'fim', relatorio: estado.relatorio });
  return estado.relatorio;
}

function montarRelatorio({ estado, dia, pastaDia, inicio, gastoAntes, sim, videosAntes }) {
  const produtos = listarProdutosDoDia(pastaDia);
  const videosTotal = produtos.reduce((s, p) => s + videosProntos(p).length, 0);
  const custo = arredondar(gastoDoDia(dia, { simulado: sim }) - gastoAntes);
  return {
    dia,
    simulado: sim,
    estado: estado.estado,
    modo_video: estado.modo_video,
    produtos: produtos.length,
    videos_total: videosTotal,
    videos_gerados: Math.max(0, videosTotal - videosAntes),
    imagens_geradas: estado.contagem?.imagens ?? 0,
    clipes_gerados: estado.contagem?.clipes ?? 0,
    falhas: estado.falhas,
    custo_usd: custo,
    gasto_dia_usd: gastoDoDia(dia, { simulado: sim }),
    minutos: Math.round((Date.now() - inicio) / 6000) / 10,
    etapas: Object.fromEntries(Object.entries(estado.etapas).map(([k, v]) => [k, `${v.estado}${v.mensagem ? ` — ${v.mensagem}` : ''}`])),
    terminou_em: new Date().toISOString(),
  };
}

function escreverRelatorioTxt(pastaDia, r) {
  if (!existsSync(pastaDia)) return;
  const linhas = [
    `Relatório da produção — ${r.dia}${r.simulado ? ' (SIMULADO)' : ''}`,
    `Situação: ${r.estado} · vídeo: ${r.modo_video} · ${r.minutos} min`,
    `Produtos: ${r.produtos} · imagens: ${r.imagens_geradas} · clipes: ${r.clipes_gerados} · vídeos novos: ${r.videos_gerados} · vídeos no dia: ${r.videos_total}`,
    `Custo desta produção: US$ ${r.custo_usd.toFixed(2)} · gasto do dia: US$ ${r.gasto_dia_usd.toFixed(2)}${r.simulado ? ' (simulado)' : ''}`,
    '',
    'Etapas:',
    ...ETAPAS_PRODUCAO.map((e) => `  ${e.titulo}: ${r.etapas[e.id]}`),
    '',
    r.falhas.length ? `Avisos e falhas (${r.falhas.length}):` : 'Sem falhas.',
    ...r.falhas.map((f) => `  - ${f}`),
  ];
  writeFileSync(path.join(pastaDia, 'relatorio.txt'), linhas.join('\n') + '\n', 'utf8');
}

// ------------------------------------------------------------------ terminal
function mostrarEstimativa(e) {
  console.log(`\nEstimativa para ${e.dia}${e.simulado ? ' (SIMULADO — não gasta nada)' : ''}:`);
  console.log(`  produtos: ${e.produtos_existentes} no dia + ${e.produtos_novos} a minerar`);
  console.log(`  imagens: ${e.imagens} (US$ ${e.usd_imagens.toFixed(2)}${e.lote ? ', lote batch' : ''}) · clipes: ${e.clipes} (US$ ${e.usd_clipes.toFixed(2)}) · modo ${e.modo_video}`);
  console.log(`  → este lote vai custar ~US$ ${e.usd_total.toFixed(2)}`);
  console.log(`  gasto hoje: US$ ${e.gasto_hoje.toFixed(2)}${e.limite ? ` de US$ ${e.limite.toFixed(2)} (limite diário)` : ' (sem limite)'}`);
  for (const a of e.avisos) console.log(`  ⚠ ${a}`);
}

/**
 * Modo noite: ao terminar, hiberna ou desliga o PC se configurado (noite.ao_terminar).
 * Desligar dá 2 minutos de aviso (cancele com "shutdown /a").
 */
export function desligarAoTerminar(cfg) {
  const acao = cfg.noite?.ao_terminar ?? 'nada';
  if (acao === 'hibernar') {
    log.info('Modo noite: hibernando o PC em 60 s (cancele fechando esta janela).');
    spawn('cmd.exe', ['/c', 'timeout /t 60 /nobreak >nul && shutdown /h'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else if (acao === 'desligar') {
    log.info('Modo noite: desligando o PC em 2 minutos (para cancelar: shutdown /a).');
    spawn('shutdown', ['/s', '/t', '120', '/c', 'FindFlow terminou a producao da noite. Para cancelar: shutdown /a'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
  return acao;
}

async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const dia = valor('--dia') ?? dataLocal();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error(`Data inválida: "${dia}". Use AAAA-MM-DD.`);
  const cfg = carregarConfig();
  const noite = args.includes('--noite');
  const auto = args.includes('--auto') || noite;
  if (noite) {
    // modo noite: tudo no seu PC (ComfyUI), sem gastar com APIs
    cfg.provedores.imagem = 'local';
    cfg.provedores.video = 'local';
    cfg.comfy.auto_iniciar = true;
  }
  const simulado = args.includes('--simulado') ? true : null;
  const qtd = valor('--quantidade') ?? valor('--qtd');
  const quantidade = qtd ? parseInt(qtd, 10) : null;

  const est = estimarProducao({ cfg, dia, quantidade, simulado, auto });
  mostrarEstimativa(est);
  if (args.includes('--estimar')) return 0;
  if (!auto && !args.includes('--sim') && process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const resp = await rl.question('\nContinuar? (s/N) ');
    rl.close();
    if (!/^s/i.test(resp.trim())) {
      console.log('Cancelado.');
      return 0;
    }
  }
  const r = await produzirDia({ cfg, dia, simulado, auto, quantidade, continuar: args.includes('--continuar'), origem: noite ? 'modo noite' : auto ? 'agendador' : 'terminal' });
  console.log(`\n${r.estado === 'pausado' ? 'PAUSADO para revisão' : 'Pronto'}: ${r.videos_gerados} vídeo(s) novo(s) · US$ ${r.custo_usd.toFixed(2)} · ${r.minutos} min`);
  console.log(`Relatório: saida/${dia}/relatorio.txt · vídeos em saida/${dia}/_PARA_POSTAR/`);
  if (noite) desligarAoTerminar(cfg);
  return r.estado === 'erro' ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((c) => process.exit(c)).catch((e) => {
    log.erro(e.stack ?? e.message);
    process.exit(1);
  });
}
