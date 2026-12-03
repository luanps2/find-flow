// Orquestra a montagem de UM produto (todas as suas versões):
// validar → [por versão: narração → cenas → legendas → áudio → render → post]
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, copyFileSync, rmSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { validarFinal } from './render.js';
import { narrarVersoes, temposDaFala } from './voz.js';
import { planejarVersao } from './edicao/tempo.js';
import { montarEditado } from './edicao/montar.js';
import { escolherMusica } from './musica.js';
import { revisarProduto, aplicarCorrecoes } from './revisao.js';
import { localizarClaude } from './claude.js';
import { gerarPost, validarTextoPost } from './post.js';
import { validarRoteiro, PAPEIS, fotosLimpas } from './roteiro.js';
import { atualizarStatus, atualizarMaterial, contarMaterial, temImagem, videosProntos, lerStatus, EXT_IMAGEM } from './status.js';
import { duracaoMidia, infoVideo } from './exec.js';
import { criarLog } from './log.js';
import { acharImagemCena, acharClipeCena } from './storyboard.js';
import { lerJuizVideo } from './juiz_video.js';
import { falaAtiva, papeisFala, rostoParaFala, garantirClipeFala } from './fala.js';
import { registrarTempo } from './tempos.js';

const EXT_FONTE = new Set(['.ttf', '.otf', '.ttc']);

function lerJson(arquivo, obrigatorio = true) {
  if (!existsSync(arquivo)) {
    if (obrigatorio) throw new Error(`Arquivo não encontrado: ${path.basename(arquivo)}`);
    return {};
  }
  try {
    return JSON.parse(readFileSync(arquivo, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    throw new Error(`${path.basename(arquivo)} inválido: ${e.message}`);
  }
}

/** Esvazia a pasta (sem apagá-la — no Windows ela pode estar aberta no Explorer). */
function limparPasta(pasta) {
  mkdirSync(pasta, { recursive: true });
  for (const n of readdirSync(pasta)) {
    try {
      rmSync(path.join(pasta, n), { recursive: true, force: true, maxRetries: 3, retryDelay: 300 });
    } catch (e) {
      throw new Error(`Não consegui limpar ${path.join(pasta, n)} (arquivo aberto em outro programa?): ${e.code ?? e.message}`);
    }
  }
}

function listar(pasta, exts) {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta)
    .filter((n) => exts.has(path.extname(n).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
    .map((n) => path.join(pasta, n));
}

/** Fotos do produto + "melhor foto" (maior resolução), calculada uma vez. */
async function carregarMaterial(pasta) {
  const m = {
    foto: listar(path.join(pasta, 'fotos'), EXT_IMAGEM),
    melhorFoto: null,
  };
  let melhorArea = -1;
  for (const f of m.foto) {
    try {
      const v = (await infoVideo(f)).streams.find((s) => s.codec_type === 'video');
      const area = (v?.width ?? 0) * (v?.height ?? 0);
      if (area > melhorArea) {
        melhorArea = area;
        m.melhorFoto = f;
      }
    } catch {
      /* imagem ilegível: ignora */
    }
  }
  m.melhorFoto ??= m.foto[0] ?? null;
  return m;
}

/**
 * Descobre o arquivo de cada cena de uma versão (a cena aponta para uma imagem do storyboard):
 *   1) clipe da cena (clipes/cenaN.mp4, feito pelo ComfyUI)
 *   2) imagem da cena (storyboard/cenaN.png) com Ken Burns
 *   3) fallback: as fotos do produto com Ken Burns (ComfyUI fora do ar ou falhou)
 * A 1ª cena, quando não é um clipe, vira "gancho": zoom rápido + texto forte.
 */
function resolverCenas(pasta, cenasRoteiro, material, log) {
  let usadas = 0;
  const proximaFoto = () => (material.foto.length ? material.foto[usadas++ % material.foto.length] : null);
  const resultado = [];
  const avisos = [];
  const juizVideo = lerJuizVideo(pasta);
  const limpas = fotosLimpas(lerJson(path.join(pasta, 'roteiro.json'), false)).map((k) => material.foto[k - 1]).filter(Boolean);
  let usadasLimpas = 0;
  const proximaLimpa = () => (limpas.length ? limpas[usadasLimpas++ % limpas.length] : null);

  cenasRoteiro.forEach((cena, i) => {
    const n = i + 1;
    const num = Number(cena.imagem);
    // C6: a versão pediu a foto real do anúncio nesta cena (zoom suave, sem clipe)
    const pedida = cena.foto_real != null ? material.foto[Number(cena.foto_real) - 1] : null;
    if (cena.foto_real != null && !pedida) avisos.push(`cena ${n}: foto_real ${cena.foto_real} não existe em fotos/ — usando a cena do storyboard`);
    if (pedida) {
      resultado.push({ ...cena, tipo: 'foto', caminho: pedida, numero: n, papel: PAPEIS[num - 1] ?? null, foto_real: true });
      return;
    }
    const clipe = acharClipeCena(pasta, num);
    // C5: clipe reprovado no realismo → a FOTO REAL do anúncio com zoom suave (no lugar da imagem gerada)
    // (só foto limpa — sem preço, %, selo —, conferida no roteiro; sem nenhuma, fica a imagem da cena)
    const fotoReal = !clipe && juizVideo.cenas?.[num]?.final === 'foto' ? proximaLimpa() : null;
    let caminho = clipe ?? fotoReal ?? acharImagemCena(pasta, num);
    let tipo = clipe ? 'clipe' : 'foto';
    if (fotoReal) avisos.push(`cena ${n}: clipe reprovado no realismo — usando a foto real ${path.basename(fotoReal)}`);
    if (!caminho) {
      caminho = proximaFoto() ?? material.melhorFoto;
      tipo = 'foto';
      if (!caminho) {
        avisos.push(`cena ${n}: sem imagem do storyboard nem foto do produto — pulada`);
        return;
      }
      avisos.push(`cena ${n}: storyboard cena${num} não existe, usando ${path.basename(caminho)}`);
    }
    resultado.push({ ...cena, tipo, caminho, numero: n, papel: PAPEIS[num - 1] ?? null });
  });

  // C5/item 9: cena reprovada de vez num vídeo com pessoa é REMOVIDA — a fala dela vai para a cena vizinha (a duração
  // se redistribui sozinha, pelo plano da narração)
  const finais = removerCenas(resultado, (c) => juizVideo.cenas?.[Number(c.imagem)]?.final === 'remover');
  if (finais.removidas.length) avisos.push(`cena(s) removida(s) (clipe reprovado de vez): ${finais.removidas.join(', ')}`);
  resultado.splice(0, resultado.length, ...finais.cenas);
  if (resultado.length) resultado[0].abertura = true; // texto forte + zoom punch (cfg.gancho)
  if (resultado.length && resultado[0].tipo !== 'clipe') resultado[0].gancho = true;
  for (const a of avisos) log.aviso(a);
  return { cenas: resultado, avisos };
}

/**
 * Tira as cenas marcadas e junta a fala de cada uma na vizinha (a anterior; a do gancho vai para a seguinte).
 * Se a removida é o CTA, a vizinha vira o CTA (título, emoji e papel). Nunca remove todas.
 */
export function removerCenas(cenas, remover) {
  const out = cenas.map((c) => ({ ...c }));
  const removidas = [];
  for (let i = out.length - 1; i >= 0 && out.length > 1; i--) {
    if (!remover(out[i])) continue;
    const c = out[i];
    const alvo = i > 0 ? i - 1 : 1;
    const viz = out[alvo];
    const falas = alvo < i ? [viz.narracao, c.narracao] : [c.narracao, viz.narracao];
    viz.narracao = falas.map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
    if (c.papel === 'cta') Object.assign(viz, { papel: 'cta', texto_tela: c.texto_tela, emoji: c.emoji });
    removidas.push(c.numero ?? i + 1);
    out.splice(i, 1);
  }
  out.forEach((c, k) => { c.numero = k + 1; });
  return { cenas: out, removidas: removidas.reverse() };
}

/** Data (ms) do arquivo de material mais recente do produto. */
function materialMaisRecente(pasta) {
  let maior = 0;
  const ver = (arq) => { try { maior = Math.max(maior, statSync(arq).mtimeMs); } catch { /* não existe */ } };
  ver(path.join(pasta, 'roteiro.json'));
  for (const [sub, re] of [['storyboard', /^cena\d+\.(png|jpe?g|webp)$/i], ['clipes', /\.(mp4|mov|webm|m4v|mkv)$/i], ['fotos', /\.(png|jpe?g|webp|bmp)$/i]]) {
    const dir = path.join(pasta, sub);
    if (!existsSync(dir)) continue;
    for (const n of readdirSync(dir)) if (re.test(n) && !/\.bruto\./i.test(n)) ver(path.join(dir, n));
  }
  return maior;
}

/**
 * Monta UMA versão → final_<id>.mp4 + capa_<id>.jpg + folha_<id>.jpg + post_<id>.txt. Retorna a duração.
 * narracao: { wav, escolha } (a voz da versão já gerada, numa passada só).
 */
async function montarVersao({ pasta, produto, roteiro, versao, narracao, musica, material, cfg, log, aoMudarEtapa, prog = () => {} }) {
  const id = versao.id;
  const trabalho = path.join(pasta, '_trabalho', id);
  const { cenas } = resolverCenas(pasta, versao.cenas, material, log);
  if (cenas.length === 0) throw new Error('nenhuma cena utilizável');

  // ---------- 1) tempos da fala (faster-whisper) → plano da linha do tempo (12/15 s exatos) ----------
  aoMudarEtapa('narração');
  prog(0.1, 'narração', 'tempos da fala');
  const cenasTexto = cenas.map((c) => String(c.narracao ?? '').trim());
  const tempos = await temposDaFala({ wav: narracao.wav, texto: cenasTexto.join(' '), cfg, log });
  const alvo = [12, 15].includes(Number(versao.duracao_seg)) ? Number(versao.duracao_seg) : null;
  const plano = planejarVersao({ cenasTexto, palavras: tempos.palavras, duracaoAudio: tempos.duracao, alvo, fps: cfg.video.fps });
  if (plano.excedeu) log.aviso(`[${id}] a fala não coube em ${alvo} s mesmo acelerada (${plano.total.toFixed(2)} s) — encurte a narração`);
  log.info(`[${id}] Voz: ${narracao.escolha.rotulo} · tempos: ${tempos.fonte} · atempo ${plano.atempo} · ${plano.total.toFixed(2)} s`);
  writeFileSync(path.join(trabalho, 'plano.json'), JSON.stringify(plano, null, 1), 'utf8');

  // ---------- 1b) fala na câmera (C2): gancho/prova/CTA com a pessoa falando, boca sincronizada com ESTE plano ----------
  if (falaAtiva(roteiro, cfg)) {
    const papeis = papeisFala(cfg);
    for (const [i, c] of cenas.entries()) {
      if (!papeis.includes(c.papel) || c.foto_real || !plano.cenas[i] || plano.cenas[i].audio.ate - plano.cenas[i].audio.de < 0.3) continue;
      const imagem = acharImagemCena(pasta, Number(c.imagem));
      if (!imagem || !(await rostoParaFala(imagem, cfg)).ok) continue;
      prog(0.2, 'narração', `fala na câmera (cena ${i + 1})`);
      const clipe = await garantirClipeFala({
        pasta, versaoId: id, numeroImagem: Number(c.imagem), imagem, item: roteiro.storyboard?.[Number(c.imagem) - 1],
        roteiro, wav: narracao.wav, cenaPlano: plano.cenas[i], atempo: plano.atempo, cfg, log,
      });
      if (clipe) cenas[i] = { ...c, tipo: 'clipe', caminho: clipe, fala: true, gancho: false };
    }
  }

  // ---------- 2) montagem (skill findflow-edicao) ----------
  aoMudarEtapa('render');
  prog(0.3, 'render', 'cenas, títulos e áudio');
  const final = path.join(pasta, `final_${id}.mp4`);
  const tmp = await montarEditado({
    trabalho, cenas, plano, voz: narracao.wav, roteiro, produto, musica, cfg, log,
    capa: path.join(pasta, `capa_${id}.jpg`), folha: path.join(pasta, `folha_${id}.jpg`),
  });
  prog(0.9, 'render', 'conferindo o vídeo');
  await validarFinal(tmp, plano.total, cfg);
  try {
    rmSync(final, { force: true, maxRetries: 3, retryDelay: 300 });
    renameSync(tmp, final);
  } catch (e) {
    if (['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
      throw new Error(`Não consegui substituir ${path.basename(final)}: ele está aberto em outro programa (player?). Feche e rode de novo.`);
    }
    throw e;
  }

  // ---------- 3) post ----------
  const textoPost = gerarPost({ produto, roteiro: versao, arquivo: path.join(pasta, `post_${id}.txt`) });
  const probPost = validarTextoPost(textoPost, cfg);
  if (probPost.length) log.aviso(`[${id}] Post fora do padrão: ${probPost.join('; ')}`);
  return Math.round((await duracaoMidia(final)) * 100) / 100;
}

/** Registra no roteiro.json a voz usada em cada versão (campo "voz_usada"). */
function registrarVozes(pasta, vozes) {
  const arq = path.join(pasta, 'roteiro.json');
  try {
    const r = JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, ''));
    let mudou = false;
    for (const v of r.versoes ?? []) {
      const usada = vozes[String(v.id)]?.escolha?.rotulo;
      if (usada && v.voz_usada !== usada) { v.voz_usada = usada; mudou = true; }
    }
    if (mudou) writeFileSync(arq, JSON.stringify(r, null, 2) + '\n', 'utf8');
  } catch { /* roteiro ilegível: a validação já avisou */ }
}

/**
 * Monta todas as versões de um produto.
 * Retomada: versões que já têm final_<id>.mp4 são puladas (a menos que refazer = true).
 *
 * Opções:
 *   refazer      gera de novo mesmo as versões prontas
 *   versoes      ["v2"] → mexe só nessas versões (ex.: botão "Refazer" do painel)
 *   aoProgresso  fn({ produto, versao, etapa, progresso (0–1), mensagem }) — para o painel
 *
 * Retorna { pasta, ok, aguardando?, versoes: [{ id, ok, pulada, duracao, erro }], erro? }
 */
export async function montarProduto(pastaProduto, cfg, { refazer = false, versoes: soVersoes = null, aoProgresso = () => {} } = {}) {
  const pasta = path.resolve(pastaProduto);
  const nomePasta = path.basename(pasta);
  const log = criarLog(nomePasta);
  const inicio = new Date();

  if (!existsSync(pasta) || !statSync(pasta).isDirectory()) {
    return { pasta: nomePasta, ok: false, versoes: [], erro: `Pasta do produto não existe: ${pasta}` };
  }

  // ---- já entregue no HD externo (vídeos conferidos e SSD limpo): nada a fazer ----
  const st = lerStatus(pasta);
  if (st?.entregue && !refazer) {
    return { pasta: nomePasta, ok: true, versoes: Object.keys(st.finais ?? {}).map((id) => ({ id, ok: true, pulada: true, duracao: st.finais[id].duracao ?? null })) };
  }

  // ---- ainda não está pronto para montar? (não é erro: só aguarda) ----
  atualizarMaterial(pasta);
  if (!existsSync(path.join(pasta, 'roteiro.json'))) {
    return { pasta: nomePasta, ok: false, aguardando: 'sem roteiro.json', versoes: [] };
  }
  if (!temImagem(contarMaterial(pasta))) {
    return { pasta: nomePasta, ok: false, aguardando: 'sem imagens (fotos/ ou storyboard/)', versoes: [] };
  }

  let versoes;
  let produto;
  let roteiro;
  try {
    produto = lerJson(path.join(pasta, 'produto.json'), false);
    roteiro = lerJson(path.join(pasta, 'roteiro.json'));
    const val = validarRoteiro(roteiro, cfg);
    for (const a of val.avisos) log.aviso(`roteiro: ${a}`);
    if (val.erros.length) throw new Error(`Roteiro inválido: ${val.erros.join(' | ')}`);
    versoes = val.versoes;
  } catch (e) {
    atualizarStatus(pasta, { etapa: 'erro', fim: new Date().toISOString(), erro: e.message });
    log.erro(e.message);
    return { pasta: nomePasta, ok: false, versoes: [], erro: e.message };
  }

  // pronta = final_vN.mp4 existe E é mais novo que o material (imagens, clipes, fotos, roteiro);
  // se chegou material novo depois (ex.: o ComfyUI estava fora do ar), a versão é remontada
  const recente = materialMaisRecente(pasta);
  const prontas = new Set(videosProntos(pasta).filter((id) => {
    const local = path.join(pasta, `final_${id}.mp4`);
    return existsSync(local) ? statSync(local).mtimeMs >= recente : true; // já no HD: conta como pronta
  }));
  const desatualizadas = videosProntos(pasta).filter((id) => !prontas.has(id));
  if (desatualizadas.length) log.info(`Material novo desde a última montagem: remontando ${desatualizadas.join(', ')}`);
  const fazer = versoes.filter((v) =>
    (!soVersoes || soVersoes.includes(v.id)) && (refazer || !prontas.has(v.id)));
  const resultados = versoes
    .filter((v) => !fazer.includes(v))
    .map((v) => ({ id: v.id, ok: true, pulada: true, duracao: null }));

  if (fazer.length === 0) {
    log.info(`Todas as ${versoes.length} versão(ões) já prontas — pulando`);
    atualizarStatus(pasta, { etapa: 'concluído', erro: null });
    return { pasta: nomePasta, ok: true, versoes: resultados };
  }

  atualizarStatus(pasta, { etapa: 'narração', inicio: inicio.toISOString(), fim: null, erro: null });
  log.info(`Iniciando: ${fazer.length} versão(ões) a gerar${prontas.size ? `, ${versoes.length - fazer.length} já pronta(s)` : ''}`);

  const material = await carregarMaterial(pasta);
  const statusVersoes = Object.fromEntries(
    versoes.filter((v) => !fazer.includes(v)).map((v) => [v.id, { etapa: 'concluído' }]),
  );

  // narrações de TODAS as versões a fazer, numa passada cada (1 processo na GPU; o ComfyUI já terminou)
  let vozes = {};
  try {
    aoProgresso({ produto: nomePasta, versao: fazer[0].id, etapa: 'narração', progresso: 0, mensagem: 'gerando as vozes' });
    const itens = fazer.map((v) => {
      const trabalho = path.join(pasta, '_trabalho', v.id);
      limparPasta(trabalho);
      return { versao: v, indice: versoes.indexOf(v), saida: path.join(trabalho, 'voz.wav') };
    });
    vozes = await narrarVersoes({ roteiro, itens, cfg, log });
    registrarVozes(pasta, vozes);
  } catch (e) {
    log.erro(`Narração: ${e.message}`);
  }

  for (const [i, versao] of versoes.entries()) {
    if (!fazer.includes(versao)) continue;
    const musica = await escolherMusica({ pasta, roteiro, produto, versao, indice: i, cfg, log });
    const aoMudarEtapa = (etapa) => {
      statusVersoes[versao.id] = { etapa };
      atualizarStatus(pasta, { etapa, versoes: { ...statusVersoes } });
    };
    const prog = (progresso, etapa, mensagem) =>
      aoProgresso({ produto: nomePasta, versao: versao.id, etapa, progresso, mensagem });
    try {
      prog(0, 'narração', 'iniciando');
      const t0 = Date.now();
      if (!vozes[versao.id]) throw new Error('sem narração (a voz falhou)');
      const duracao = await montarVersao({ pasta, produto, roteiro, versao, narracao: vozes[versao.id], musica, material, cfg, log, aoMudarEtapa, prog });
      registrarTempo('montagem', (Date.now() - t0) / 1000, { versao: versao.id });
      statusVersoes[versao.id] = { etapa: 'concluído', duracao };
      resultados.push({ id: versao.id, ok: true, pulada: false, duracao });
      log.info(`[${versao.id}] Concluído: final_${versao.id}.mp4 (${duracao}s)`);
      prog(1, 'concluído', `${duracao}s`);
    } catch (e) {
      statusVersoes[versao.id] = { etapa: 'erro', erro: e.message };
      resultados.push({ id: versao.id, ok: false, pulada: false, erro: e.message });
      log.erro(`[${versao.id}] ${e.message}`);
      prog(1, 'erro', e.message.split('\n')[0]);
    }
    atualizarStatus(pasta, { versoes: { ...statusVersoes } });
  }

  // ---- revisão automática (técnica + folha de contato pelo Claude, 1 chamada) e correção de erro conhecido ----
  const feitas = resultados.filter((r) => r.ok && !r.pulada);
  if (feitas.length && cfg.edicao?.revisao?.ativo !== false) {
    const ehTesteProd = !!(produto.teste || produto.simulado || cfg.modo_teste);
    const dados = () => feitas.map((r) => {
      const v = versoes.find((x) => x.id === r.id);
      return { id: r.id, cenas: v.cenas, final: path.join(pasta, `final_${r.id}.mp4`), trabalho: path.join(pasta, '_trabalho', r.id), folha: path.join(pasta, `folha_${r.id}.jpg`), duracao: [12, 15].includes(Number(v.duracao_seg)) ? Number(v.duracao_seg) : null };
    });
    try {
      aoProgresso({ produto: nomePasta, versao: feitas[0].id, etapa: 'render', progresso: 0.95, mensagem: 'revisando os vídeos' });
      const rev = await revisarProduto({ pasta, roteiro, versoes: dados(), cfg, log, foto: material.melhorFoto,
        comClaude: cfg.edicao?.revisao?.claude !== false && !ehTesteProd && !!localizarClaude(cfg) });
      for (const r of feitas) {
        const corr = rev[r.id]?.correcoes ?? [];
        if (!corr.length || !(cfg.edicao?.revisao?.refazer ?? 1)) continue;
        const n = aplicarCorrecoes(pasta, r.id, corr);
        if (!n) continue;
        log.info(`[${r.id}] revisão: ${n} correção(ões) no título/emoji — exportando de novo`);
        roteiro = lerJson(path.join(pasta, 'roteiro.json'));
        const versao = validarRoteiro(roteiro, cfg).versoes.find((x) => x.id === r.id);
        r.duracao = await montarVersao({ pasta, produto, roteiro, versao, narracao: vozes[r.id], musica: await escolherMusica({ pasta, roteiro, produto, versao, indice: versoes.findIndex((x) => x.id === r.id), cfg, log }), material, cfg, log, aoMudarEtapa: () => {} });
        r.revisado = true;
      }
    } catch (e) {
      log.aviso(`Revisão: ${e.message.split(/\r?\n/)[0]}`);
    }
  }

  resultados.sort((a, b) => a.id.localeCompare(b.id, 'pt-BR', { numeric: true }));
  const falhas = resultados.filter((r) => !r.ok);
  const fim = new Date();
  const primeiraDuracao = resultados.find((r) => r.duracao)?.duracao ?? null;
  atualizarStatus(pasta, {
    etapa: falhas.length ? 'erro' : 'concluído',
    fim: fim.toISOString(),
    duracao_video: primeiraDuracao,
    erro: falhas.length ? falhas.map((f) => `${f.id}: ${f.erro}`).join(' | ') : null,
  });
  log.info(`Produto finalizado em ${((fim - inicio) / 1000).toFixed(1)}s`);
  return { pasta: nomePasta, ok: falhas.length === 0, versoes: resultados };
}
