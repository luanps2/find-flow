// Orquestra a montagem de UM produto (todas as suas versões):
// validar → [por versão: narração → cenas → legendas → áudio → render → post]
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, copyFileSync, rmSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { gerarNarracao } from './tts.js';
import { renderizarCena } from './cenas.js';
import { gerarAss } from './legendas.js';
import { montarNarracao, mixarAudio, renderizarFinal, validarFinal, listarMusicas, usaXfade } from './render.js';
import { gerarPost } from './post.js';
import { validarRoteiro } from './roteiro.js';
import { atualizarStatus, atualizarMaterial, contarMaterial, temImagem, videosProntos, lerStatus, EXT_IMAGEM, EXT_VIDEO } from './status.js';
import { duracaoMidia, infoVideo } from './exec.js';
import { criarLog } from './log.js';
import { acharImagemCena, acharClipeCena } from './storyboard.js';
import { provedorVideo } from './video_ia.js';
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

/** Material do produto + "melhor foto" (maior resolução), calculada uma vez. */
async function carregarMaterial(pasta) {
  const m = {
    clipe: listar(path.join(pasta, 'clipes'), EXT_VIDEO),
    foto: listar(path.join(pasta, 'fotos'), EXT_IMAGEM),
    modelo: listar(path.join(pasta, 'modelo'), EXT_IMAGEM),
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
 * Descobre o arquivo de cada cena de uma versão.
 * - Sem "arquivo": usa o próximo arquivo da pasta do tipo.
 * - Clipe faltando: SEMPRE substitui (modelo → melhor foto). O vídeo nunca deixa de
 *   sair por falta de clipe.
 * - Modelo/foto faltando: substitui por outra imagem (ou pula, se cena_faltando = "pular").
 * - A 1ª cena, quando não é um clipe de verdade, vira "gancho": zoom rápido + texto forte.
 */
function resolverCenas(pasta, cenasRoteiro, material, cfg, log) {
  const pastas = { clipe: 'clipes', foto: 'fotos', modelo: 'modelo' };
  const usados = { clipe: 0, foto: 0, modelo: 0 };
  const proximo = (tipo) => {
    const lista = material[tipo];
    if (!lista.length) return null;
    return lista[usados[tipo]++ % lista.length];
  };
  const resultado = [];
  const avisos = [];

  cenasRoteiro.forEach((cenaOriginal, i) => {
    const n = i + 1;
    // "inicio" do roteiro = de onde começar o clipe; vira inicio_clipe (o "inicio" passa a ser o da linha do tempo)
    const { inicio: inicioClipe, ...resto } = cenaOriginal;
    const cena = { ...resto, ...(inicioClipe != null ? { inicio_clipe: inicioClipe } : {}) };
    // ---- formato storyboard: a cena aponta para uma imagem do storyboard ----
    if (cena.imagem != null && !cena.tipo) {
      const num = Number(cena.imagem);
      // clipe da cena (clipes/cenaN.mp4: GPU local, Flow ou API); "kenburns" ignora clipes
      const clipeCena = provedorVideo(cfg) !== 'kenburns' ? acharClipeCena(pasta, num) : null;
      // clipe antigo enviado sem número de cena (ex.: "gancho.mp4") vale para a 1ª cena
      const manual = i === 0 && !clipeCena ? material.clipe.find((c) => !/^cena\d+(\.bruto)?\.mp4$/i.test(path.basename(c))) ?? null : null;
      const clipeIA = clipeCena;
      const imagem = acharImagemCena(pasta, num);
      let caminho = manual ?? clipeIA ?? imagem;
      let tipoReal = manual || clipeIA ? 'clipe' : 'foto';
      if (!caminho) {
        // sem a imagem gerada (limite de gasto, falha da API…): usa as fotos reais
        caminho = proximo('foto') ?? material.melhorFoto ?? material.modelo[0] ?? null;
        tipoReal = 'foto';
        if (!caminho) {
          avisos.push(`cena ${n}: sem imagem do storyboard nem foto — pulada`);
          return;
        }
        avisos.push(`cena ${n}: storyboard cena${num} não existe, usando ${path.basename(caminho)}`);
      }
      resultado.push({ ...cena, tipo: tipoReal, tipo_roteiro: 'storyboard', caminho, numero: n });
      return;
    }
    const tipo = String(cena.tipo ?? '').toLowerCase();
    if (!pastas[tipo]) {
      avisos.push(`cena ${n}: tipo desconhecido "${cena.tipo}" — pulada`);
      return;
    }
    let caminho = null;
    if (cena.arquivo) {
      const candidatos = [path.join(pasta, pastas[tipo], cena.arquivo), path.join(pasta, cena.arquivo)];
      caminho = candidatos.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
    }
    caminho ??= proximo(tipo);

    let tipoReal = tipo;
    if (!caminho) {
      if (tipo !== 'clipe' && cfg.cena_faltando === 'pular') {
        avisos.push(`cena ${n} (${tipo}): sem arquivo em ${pastas[tipo]}/ — pulada`);
        return;
      }
      caminho =
        tipo === 'clipe' ? (material.modelo[0] ?? material.melhorFoto)
        : tipo === 'modelo' ? (proximo('foto') ?? material.melhorFoto)
        : (material.modelo[0] ?? null);
      if (!caminho) {
        avisos.push(`cena ${n} (${tipo}): nenhuma imagem disponível — pulada`);
        return;
      }
      tipoReal = 'foto';
      avisos.push(`cena ${n} (${tipo}): sem arquivo, usando ${path.basename(caminho)}`);
    }
    resultado.push({ ...cena, tipo: tipoReal, tipo_roteiro: tipo, caminho, numero: n });
  });

  if (resultado.length && resultado[0].tipo !== 'clipe') resultado[0].gancho = true;
  for (const a of avisos) log.aviso(a);
  return { cenas: resultado, avisos };
}

/** Data (ms) do arquivo de material mais recente do produto. */
function materialMaisRecente(pasta) {
  let maior = 0;
  const ver = (arq) => { try { maior = Math.max(maior, statSync(arq).mtimeMs); } catch { /* não existe */ } };
  ver(path.join(pasta, 'roteiro.json'));
  for (const [sub, re] of [['storyboard', /^cena\d+\.(png|jpe?g|webp)$/i], ['clipes', /\.(mp4|mov|webm|m4v|mkv)$/i], ['fotos', /\.(png|jpe?g|webp|bmp)$/i], ['modelo', /\.(png|jpe?g|webp|bmp)$/i]]) {
    const dir = path.join(pasta, sub);
    if (!existsSync(dir)) continue;
    for (const n of readdirSync(dir)) if (re.test(n) && !/\.bruto\./i.test(n)) ver(path.join(dir, n));
  }
  return maior;
}

/** Monta UMA versão → final_<id>.mp4 + post_<id>.txt. Retorna a duração. */
async function montarVersao({ pasta, produto, versao, voz, musica, material, cfg, log, aoMudarEtapa, prog = () => {} }) {
  const id = versao.id;
  const fps = cfg.video.fps;
  const trabalho = path.join(pasta, '_trabalho', id);
  limparPasta(trabalho);

  const { cenas } = resolverCenas(pasta, versao.cenas, material, cfg, log);
  if (cenas.length === 0) throw new Error('nenhuma cena utilizável');

  // ---------- 1) Narração ----------
  aoMudarEtapa('narração');
  log.info(`[${id}] Narração: ${cenas.length} cena(s), voz ${voz}`);
  for (const [i, cena] of cenas.entries()) {
    prog(0.3 * (i / cenas.length), 'narração', `narração ${i + 1}/${cenas.length}`);
    const n = String(i + 1).padStart(2, '0');
    const r = await gerarNarracao({
      texto: cena.narracao,
      voz,
      velocidade: versao.velocidade ?? cfg.velocidade_fala,
      mp3: path.join(trabalho, `narracao_${n}.mp3`),
      srt: path.join(trabalho, `narracao_${n}.srt`),
      wavSilencio: path.join(trabalho, `narracao_${n}.wav`),
      duracaoSilencio: Number(cena.duracao) || cfg.duracao_cena_sem_narracao_seg,
      config: cfg,
      log,
    });
    // duração da cena = narração + folga, em quadros inteiros
    const dur = Math.max(r.duracao + cfg.folga_cena_seg, cfg.duracao_minima_cena_seg);
    cena.quadros = Math.ceil(dur * fps);
    cena.duracao = cena.quadros / fps;
    cena.audio = r.audio;
    cena.cues = r.cues;
    cena.id = n;
  }

  // ---------- 2) Cenas ----------
  aoMudarEtapa('render');
  // Com xfade, as cenas (menos a última) ganham alguns quadros a mais no fim,
  // que ficam "por baixo" da transição — a linha do tempo não muda.
  const quadrosTransicao = usaXfade(cfg, cenas.length) ? Math.round(cfg.transicao.duracao_seg * fps) : 0;
  let t = 0;
  for (const [i, cena] of cenas.entries()) {
    cena.inicio = t;
    cena.fim = t + cena.duracao;
    t = cena.fim;
    cena.video = path.join(trabalho, `cena_${cena.id}.mp4`);
    const extra = i < cenas.length - 1 ? quadrosTransicao : 0;
    log.info(`[${id}] Cena ${cena.id} (${cena.tipo}${cena.gancho ? ', gancho' : ''}, ${cena.duracao.toFixed(2)}s): ${path.basename(cena.caminho)}`);
    prog(0.3 + 0.45 * (i / cenas.length), 'render', `cena ${i + 1}/${cenas.length}`);
    await renderizarCena({
      cena, indice: i, quadros: cena.quadros + extra, duracao: cena.duracao + extra / fps, saida: cena.video, cfg,
    });
  }
  const duracaoTotal = t;

  // ---------- 3) Legendas ----------
  writeFileSync(path.join(trabalho, 'legendas.ass'), gerarAss(cenas, cfg, { preco: produto.preco }), 'utf8');
  const fontes = listar(cfg.pasta_fontes, EXT_FONTE);
  if (fontes.length) {
    mkdirSync(path.join(trabalho, 'fontes'), { recursive: true });
    for (const f of fontes) copyFileSync(f, path.join(trabalho, 'fontes', path.basename(f)));
  }

  // ---------- 4) Áudio ----------
  prog(0.78, 'render', 'mixando áudio');
  const narracao = path.join(trabalho, 'narracao.wav');
  await montarNarracao({ audios: cenas.map((c) => c.audio), duracoes: cenas.map((c) => c.duracao), saida: narracao, cwd: trabalho });
  log.info(`[${id}] Música: ${musica ? path.basename(musica) : '(nenhuma)'}`);
  const audio = await mixarAudio({ trabalho, narracao, musica, duracaoTotal, cfg });

  // ---------- 5) Render final (temporário → verificado → final_<id>.mp4) ----------
  const final = path.join(pasta, `final_${id}.mp4`);
  const temporario = path.join(trabalho, 'final_tmp.mp4');
  log.info(`[${id}] Render final (${duracaoTotal.toFixed(2)}s)`);
  prog(0.85, 'render', 'render final');
  await renderizarFinal({
    trabalho, arquivosCenas: cenas.map((c) => c.video), inicios: cenas.map((c) => c.inicio), audio, duracaoTotal,
    temFontes: fontes.length > 0, saida: temporario, cfg,
  });
  await validarFinal(temporario, duracaoTotal, cfg);
  try {
    rmSync(final, { force: true, maxRetries: 3, retryDelay: 300 });
    renameSync(temporario, final);
  } catch (e) {
    if (['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
      throw new Error(`Não consegui substituir ${path.basename(final)}: ele está aberto em outro programa (player?). Feche e rode de novo.`);
    }
    throw e;
  }

  // ---------- 6) Post ----------
  gerarPost({ produto, roteiro: versao, arquivo: path.join(pasta, `post_${id}.txt`) });
  if (!cfg.manter_trabalho) rmSync(trabalho, { recursive: true, force: true });
  return Math.round((await duracaoMidia(final)) * 100) / 100;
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
    return { pasta: nomePasta, ok: false, aguardando: 'sem imagens (fotos/, modelo/ ou storyboard/)', versoes: [] };
  }

  let versoes;
  let produto;
  try {
    produto = lerJson(path.join(pasta, 'produto.json'), false);
    const roteiro = lerJson(path.join(pasta, 'roteiro.json'));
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
  const musicas = listarMusicas(cfg); // embaralhadas: cada versão pega uma diferente
  const statusVersoes = Object.fromEntries(
    versoes.filter((v) => !fazer.includes(v)).map((v) => [v.id, { etapa: 'concluído' }]),
  );

  for (const [i, versao] of versoes.entries()) {
    if (!fazer.includes(versao)) continue;
    const voz = versao.voz || (versoes.length > 1 ? cfg.vozes_variacao[i % cfg.vozes_variacao.length] : null) || cfg.voz_padrao;
    const musica = versao.musica
      ? path.join(cfg.musica.pasta, versao.musica)
      : musicas.length ? musicas[i % musicas.length] : null;
    const aoMudarEtapa = (etapa) => {
      statusVersoes[versao.id] = { etapa };
      atualizarStatus(pasta, { etapa, versoes: { ...statusVersoes } });
    };
    const prog = (progresso, etapa, mensagem) =>
      aoProgresso({ produto: nomePasta, versao: versao.id, etapa, progresso, mensagem });
    try {
      prog(0, 'narração', 'iniciando');
      const t0 = Date.now();
      const duracao = await montarVersao({ pasta, produto, versao, voz, musica, material, cfg, log, aoMudarEtapa, prog });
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
