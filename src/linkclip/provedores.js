// LINKCLIP no FindFlow (casca) — os provedores do MEU uso pessoal, injetados no @linkclip/core:
// voz edge-tts + tempos do faster-whisper, roteiro pelo Claude deste PC, montagem pela edição da esteira (ffmpeg,
// skill findflow-edicao), fotos animadas com IA (Wan no ComfyUI), projetos nas pastas do FindFlow (J:\ / <dia>/_link),
// link de afiliado da MINHA conta e "Conectar Shopee" do app de desktop. Sem licença e sem créditos.
// O core não sabe nada disto: a regra é "o LinkClip não depende do FindFlow; o FindFlow consome @linkclip/core".
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, renameSync } from 'node:fs';
import path from 'node:path';
import { VOZES } from '@linkclip/core';
import { carregarConfig, pastaDoDia } from '../config.js';
import { dataLocal, criarLog } from '../log.js';
import { lerDados, gravarDados } from '../dados.js';
import { executar, ffmpeg, infoVideo } from '../exec.js';
import { temShopee, carregarEnv } from '../env.js';
import { gerarLinkCurto } from '../shopee.js';
import { narrarEdge, temposDaFala } from '../voz.js';
import { planejarVersao } from '../edicao/tempo.js';
import { montarEditado } from '../edicao/montar.js';
import { checagemTecnica } from '../revisao.js';
import { listarBiblioteca } from '../musica.js';
import { slugDoProduto } from '../postagem.js';
import { localizarClaude, perguntarClaude } from '../claude.js';
import { resolverLink, linkLimpo, extrairLinks } from '../link/links.js';
import { lerDaApi } from '../link/fonte-shopee.js';
import { baixarArquivo, baixarVideo } from '../link/baixar.js';
import { nichoDaCategoria } from '../link/nicho.js';
import { criarProduto } from '../link/tipos.js';
import { pastaDoItem, gravarItem } from '../link/item.js';
import { estadoComfy, enviarImagem, executarWorkflow, baixarSaida, apagarDoComfy, SUBPASTA_UPLOAD } from '../provedores/comfy/cliente.js';
import { workflowVideo } from '../provedores/comfy/workflows.js';
import { parametrosVideo, modeloVideo } from '../clipes.js';

// nomes mantidos para os projetos que já existem nas pastas
export const ARQ_PROJETO = 'shovideo.json';
const ARQ_INDICE = 'shovideo_projetos.json';
const MAX_FOTOS_IA = 4; // fotos animadas com IA quando não há vídeo (≈ 100 s cada no Wan)

/** Adaptador do core para o log do FindFlow. */
export const logDoFindFlow = (nome) => {
  const l = criarLog(nome);
  return { info: (m) => l.info(m), aviso: (m) => l.aviso(m), erro: (m) => l.erro(m) };
};

/** Ponte do app de desktop (Electron): Conectar Shopee e visita à página. null no navegador comum. */
export const ponteShopee = () => globalThis.findflowDesktop?.shopee ?? null;

// ------------------------------------------------------------------ armazenamento (pastas do FindFlow)
export function lerProjeto(itemId) {
  const pasta = lerDados(ARQ_INDICE, {})[String(itemId)];
  if (!pasta || !existsSync(path.join(pasta, ARQ_PROJETO))) return null;
  try { return { ...JSON.parse(readFileSync(path.join(pasta, ARQ_PROJETO), 'utf8')), pasta }; } catch { return null; }
}
export function gravarProjeto(projeto) {
  const { pasta, ...dados } = projeto;
  mkdirSync(pasta, { recursive: true });
  writeFileSync(path.join(pasta, ARQ_PROJETO), `${JSON.stringify(dados, null, 2)}\n`, 'utf8');
  const indice = lerDados(ARQ_INDICE, {});
  indice[String(projeto.itemId)] = pasta;
  gravarDados(ARQ_INDICE, indice);
  return projeto;
}

const gravar = (arquivo, dados, cod) => { mkdirSync(path.dirname(arquivo), { recursive: true }); writeFileSync(arquivo, dados, cod); };

export const armazenamento = {
  lerProjeto, gravarProjeto,
  caminho: (...p) => path.join(...p),
  existe: (a) => !!a && existsSync(a),
  pastaLimpa: (p) => { rmSync(p, { recursive: true, force: true }); mkdirSync(p, { recursive: true }); },
  apagar: (a) => rmSync(a, { recursive: true, force: true }),
  escreverTexto: (a, t) => gravar(a, t, 'utf8'),
  escreverBinario: (a, d) => gravar(a, d),
  // próximo número de versão livre no item (v1, v2…): gerar de novo nunca apaga os vídeos que você já tem
  proximaVersao: (pasta) => Math.max(0, ...readdirSync(pasta).map((n) => Number(n.match(/^(?:final|post|capa)_v(\d+)\./)?.[1] ?? 0))) + 1,
  slugDoProjeto: (p) => slugDoProduto(path.basename(p.pasta)),
};

// ------------------------------------------------------------------ geração
/** Música escolhida (biblioteca ou enviada), ou null. */
export const musica = (cfg) => ({
  escolher(op, { obrigatoria = false } = {}) {
    const bib = listarBiblioteca(cfg);
    if (op.musica.modo === 'arquivo' && op.musica.arquivo && existsSync(op.musica.arquivo)) return op.musica.arquivo;
    if (op.musica.modo === 'biblioteca' || obrigatoria) {
      const m = bib.find((x) => x.arquivo === op.musica.arquivo) ?? bib[0];
      return m ? path.join(cfg.musica.pasta, m.arquivo) : null;
    }
    return null;
  },
});

/** Roteiro pelo Claude deste PC (claude -p); sem o Claude, null (o core usa os modelos prontos). */
export const roteiroClaude = (cfg) => (localizarClaude(cfg) ? { nome: 'Claude', perguntar: (pedido) => perguntarClaude({ cfg, pedido, timeoutMs: 180000 }) } : null);

export const vozEdge = (cfg, log) => ({
  narrar: ({ texto, voz, saida }) => narrarEdge({ texto, voz, saida, cfg }),
  tempos: ({ wav, texto }) => temposDaFala({ wav, texto, cfg, log }),
});

/** Montagem com a edição da esteira (ffmpeg + Pillow). */
export const renderFfmpeg = (cfg, log) => ({
  fps: cfg.video.fps,
  planejar: ({ cenasTexto, palavras, duracaoAudio, alvo }) => planejarVersao({ cenasTexto, palavras, duracaoAudio, alvo, fps: cfg.video.fps }),
  silencio: ({ saida, duracao }) => ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', String(duracao), saida]),
  // corta e prepara um trecho 9:16 (HDR → SDR, 30 fps, sem o áudio original)
  async prepararTrecho({ arquivo, inicio, dur, saida }) {
    let hdr = false;
    try { hdr = /arib-std-b67|smpte2084/.test((await infoVideo(arquivo)).streams.find((x) => x.codec_type === 'video')?.color_transfer ?? ''); } catch { /* sem tonemap */ }
    const sdr = hdr ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,' : '';
    await ffmpeg(['-ss', Math.max(0, inicio).toFixed(3), '-t', (dur + 0.25).toFixed(3), '-i', arquivo, '-vf',
      `${sdr}fps=30,scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,format=yuv420p`,
      '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', saida]);
  },
  montar: (p) => montarEditado({ ...p, cfg, log }),
  async finalizar({ entrada, saida, qualidade }) {
    rmSync(saida, { force: true });
    if (qualidade === 'padrao') {
      await ffmpeg(['-i', entrada, '-vf', 'scale=720:1280:flags=lanczos', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'copy', '-movflags', '+faststart', saida]);
      rmSync(entrada, { force: true });
    } else renameSync(entrada, saida);
  },
  revisar: ({ arquivo, duracaoEsperada }) => checagemTecnica(arquivo, { duracaoEsperada }),
});

export function provedoresGeracao({ cfg = carregarConfig(), log }) {
  return { armazenamento, voz: vozEdge(cfg, log), render: renderFfmpeg(cfg, log), musica: musica(cfg), roteiro: roteiroClaude(cfg), vozes: VOZES, vozPadrao: 'pt-BR-FranciscaNeural', log };
}

// ------------------------------------------------------------------ captura
/** Análise de vídeo pelo ffmpeg: cortes de cena, amostras (8/s: desfoque, brilho, trepidação) e miniaturas. */
export const analiseFfmpeg = {
  async duracao(arquivo) {
    const { stdout } = await executar('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arquivo]);
    return Number(stdout.trim()) || 0;
  },
  async cortes(arquivo, { limiar = 0.32 } = {}) {
    const { stderr } = await executar('ffmpeg', ['-hide_banner', '-nostdin', '-i', arquivo, '-vf', `select='gt(scene,${limiar})',showinfo`, '-an', '-f', 'null', '-']);
    return [...stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
  },
  async amostras(arquivo) {
    const { stderr } = await executar('ffmpeg', ['-hide_banner', '-nostdin', '-i', arquivo, '-vf', 'fps=8,scale=360:-2,blurdetect,scale=96:-2,signalstats,metadata=print', '-an', '-f', 'null', '-']);
    const out = [];
    let atual = null;
    for (const linha of stderr.split(/\r?\n/)) {
      const t = linha.match(/pts_time:([\d.]+)/);
      if (t) { atual = { t: Number(t[1]), yavg: 0, ydif: 0, blur: 0 }; out.push(atual); continue; }
      const b = linha.match(/lavfi\.blur=([\d.]+)/);
      if (b && atual) { atual.blur = Number(b[1]); continue; }
      const m = linha.match(/lavfi\.signalstats\.(YAVG|YDIF)=([\d.]+)/);
      if (m && atual) atual[m[1] === 'YAVG' ? 'yavg' : 'ydif'] = Number(m[2]);
    }
    if (out.length) out[0].ydif = out[1]?.ydif ?? 0; // o 1º quadro não tem anterior
    return out;
  },
  async miniatura(entrada, saida, inicio = null) {
    mkdirSync(path.dirname(saida), { recursive: true });
    await ffmpeg([...(inicio != null ? ['-ss', inicio.toFixed(2)] : []), '-i', entrada, '-frames:v', '1',
      '-vf', 'scale=270:480:force_original_aspect_ratio=increase,crop=270:480', '-q:v', '5', saida]);
    return saida;
  },
};

const PROMPT_ANIMAR = 'Product showcase shot. Slow, smooth camera push-in on the product with gentle natural light reflections gliding across it. '
  + 'The product keeps exactly the same shape, color, size, logo and design. Static background, no people, no hands, no new objects, no text changes. Photorealistic, sharp, stable.';

/** Sem vídeo do produto: anima até 4 fotos com IA (Wan no ComfyUI local). Vazio se o ComfyUI estiver fora. */
export const animarWan = (cfg, log) => async ({ fotos, pasta, aoEtapa = () => {}, max = MAX_FOTOS_IA }) => {
  if (!fotos.length || !(await estadoComfy(cfg)).online) return [];
  const pv = parametrosVideo(cfg);
  const [largura, altura] = pv.resolucao;
  const modelo = modeloVideo(cfg);
  const feitos = [];
  const lista = fotos.slice(0, max);
  for (const [i, foto] of lista.entries()) {
    const destino = path.join(pasta, 'ia', `ia_${String(i + 1).padStart(2, '0')}.mp4`);
    if (existsSync(destino)) { feitos.push(destino); continue; }
    aoEtapa({ texto: `Animando as fotos com IA: ${i + 1} de ${lista.length} (cerca de ${Math.ceil((lista.length - i) * 1.8)} min)`, progresso: 0.5 + 0.35 * (i / lista.length) });
    const nomeUpload = `linkclip_${path.basename(pasta)}_${i + 1}${path.extname(foto) || '.jpg'}`;
    try {
      const enviada = await enviarImagem(cfg, foto, nomeUpload);
      const { workflow, no_saida } = workflowVideo({ imagem: enviada, prompt: PROMPT_ANIMAR, largura, altura, duracao: cfg.comfy.video.duracao_seg ?? 3, fps: pv.fps, modelo });
      const r = await executarWorkflow(cfg, workflow, { tipo: 'video' });
      const saida = r.saidas.find((x) => x.no === no_saida) ?? r.saidas[0];
      if (!saida) throw new Error('o ComfyUI não devolveu o vídeo');
      mkdirSync(path.dirname(destino), { recursive: true });
      const bruto = `${destino}.bruto.mp4`;
      await baixarSaida(cfg, saida, bruto);
      await ffmpeg(['-i', bruto, '-an', '-c:v', 'copy', destino]);
      rmSync(bruto, { force: true });
      apagarDoComfy(cfg, saida);
      feitos.push(destino);
    } catch (e) {
      log.aviso(`Animar foto ${i + 1} com IA falhou: ${e.message} (fica a foto com movimento suave)`);
    } finally {
      apagarDoComfy(cfg, { filename: nomeUpload, subfolder: SUBPASTA_UPLOAD, type: 'input' });
    }
  }
  return feitos;
};

/** Loja Shopee com a MINHA conta de afiliado (API + link curto). */
export const lojaShopee = () => {
  carregarEnv({ recarregar: true });
  const comApi = temShopee();
  return {
    nome: 'shopee',
    textos: { semLink: 'Não achei um link da Shopee. Na Shopee, abra o produto e toque em Compartilhar › Copiar link.' },
    extrairLink: (t) => extrairLinks(t)[0] ?? null,
    resolver: (link) => resolverLink(link),
    urlLimpa: linkLimpo,
    dados: comApi ? (itemId) => lerDaApi(itemId) : undefined,
    linkAfiliado: comApi ? (url) => gerarLinkCurto(url, ['linkclip']) : undefined,
    nicho: (categorias) => nichoDaCategoria(categorias),
  };
};

export function provedoresCaptura({ cfg = carregarConfig(), dia = dataLocal(), ponte = ponteShopee(), log }) {
  return {
    loja: lojaShopee(),
    pagina: ponte,
    armazenamento,
    analise: analiseFfmpeg,
    arquivos: {
      pastaDoProduto: (itemId, nome) => pastaDoItem(pastaDoDia(dia, cfg), itemId, nome),
      baixarArquivo: (url, destino) => baixarArquivo(url, destino),
      baixarVideo: async (url, destino, o) => (await baixarVideo(url, destino, o)).arquivo,
    },
    animar: animarWan(cfg, log),
    // o produto.json do item (para "Meus vídeos" e a vitrine do FindFlow)
    registrarItem: (pasta, { produto, ...resto }) => gravarItem(pasta, { ...resto, produto: criarProduto(produto), video: null }),
    textos: { semConector: 'Abra pelo app FindFlow (Conectar Shopee) para trazer o vídeo do vendedor e as avaliações.' },
    log,
  };
}
