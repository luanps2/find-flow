// SHOVIDEO (desktop) — busca de materiais: link → produto (API de afiliados), SEU link curto, e — com a Shopee
// conectada no app — a visita à página do produto (uma só), de onde saem as fotos, o vídeo do vendedor e as fotos e
// vídeos das avaliações. Os vídeos viram cenas (cortes detectados pelo ffmpeg) com miniatura e duração.
// Tudo fica no item <dia>/_link/NNN_produto/ (o mesmo do "Meus vídeos"), com o projeto em shovideo.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { carregarConfig, pastaDoDia } from '../config.js';
import { dataLocal, criarLog } from '../log.js';
import { lerDados, gravarDados } from '../dados.js';
import { executar, ffmpeg } from '../exec.js';
import { temShopee, carregarEnv } from '../env.js';
import { gerarLinkCurto } from '../shopee.js';
import { resolverLink, linkLimpo, extrairLinks } from '../link/links.js';
import { lerDaApi } from '../link/fonte-shopee.js';
import { baixarArquivo, baixarVideo } from '../link/baixar.js';
import { nichoDaCategoria } from '../link/nicho.js';
import { criarProduto } from '../link/tipos.js';
import { pastaDoItem, gravarItem } from '../link/item.js';
import { midiaDoProduto, midiaDasAvaliacoes, cortarEmCenas, cenasDoVideo, cenasPadrao, qualidadeDoTrecho, fonteDasCenas, TEXTO_FONTE } from '../../shovideo/nucleo/materiais.ts';
import { estadoComfy, enviarImagem, executarWorkflow, baixarSaida, apagarDoComfy, SUBPASTA_UPLOAD } from '../provedores/comfy/cliente.js';
import { workflowVideo } from '../provedores/comfy/workflows.js';
import { parametrosVideo, modeloVideo } from '../clipes.js';

const log = criarLog('shovideo');
export const ARQ_PROJETO = 'shovideo.json';
const ARQ_INDICE = 'shovideo_projetos.json';
const MAX_FOTOS = 10;
const MAX_VIDEOS_AVALIACAO = 30;
const MAX_FOTOS_AVALIACAO = 12;
const MAX_FOTOS_IA = 4; // fotos animadas com IA quando não há vídeo (≈ 100 s cada no Wan)

/** Ponte do app de desktop (Electron): Conectar Shopee e visita à página. null no navegador comum. */
export const ponteShopee = () => globalThis.findflowDesktop?.shopee ?? null;

export async function estadoShopee() {
  const p = ponteShopee();
  if (!p) return { disponivel: false, conectada: false };
  try { return await p.estado(); } catch { return { disponivel: true, conectada: false }; }
}

// ------------------------------------------------------------------ projeto (shovideo.json no item)
export function lerProjeto(itemId) {
  const pasta = lerDados(ARQ_INDICE, {})[String(itemId)];
  if (!pasta || !existsSync(path.join(pasta, ARQ_PROJETO))) return null;
  try { return { ...JSON.parse(readFileSync(path.join(pasta, ARQ_PROJETO), 'utf8')), pasta }; } catch { return null; }
}
export function gravarProjeto(projeto) {
  const { pasta, ...dados } = projeto;
  writeFileSync(path.join(pasta, ARQ_PROJETO), `${JSON.stringify(dados, null, 2)}\n`, 'utf8');
  const indice = lerDados(ARQ_INDICE, {});
  indice[String(projeto.itemId)] = pasta;
  gravarDados(ARQ_INDICE, indice);
  return projeto;
}

// ------------------------------------------------------------------ cenas
/** Tempos (s) dos cortes de cena de um vídeo (ffmpeg scene > limiar). */
export async function detectarCortes(arquivo, { limiar = 0.32 } = {}) {
  const { stderr } = await executar('ffmpeg', ['-hide_banner', '-nostdin', '-i', arquivo, '-vf', `select='gt(scene,${limiar})',showinfo`, '-an', '-f', 'null', '-']);
  return [...stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
}

async function duracaoVideo(arquivo) {
  const { stdout } = await executar('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arquivo]);
  return Number(stdout.trim()) || 0;
}

async function miniatura(entrada, saida, inicio = null) {
  mkdirSync(path.dirname(saida), { recursive: true });
  await ffmpeg([...(inicio != null ? ['-ss', inicio.toFixed(2)] : []), '-i', entrada, '-frames:v', '1',
    '-vf', 'scale=270:480:force_original_aspect_ratio=increase,crop=270:480', '-q:v', '5', saida]);
  return saida;
}

/** Amostras do vídeo, 8 por segundo: desfoque (blurdetect, em 360 px), brilho (YAVG) e trepidação (YDIF), em 96 px (rápido). */
export async function amostrasDoVideo(arquivo) {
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
}

/** Vídeo → cenas (cortes do ffmpeg), cada uma com nota de qualidade, motivo de descarte e miniatura. */
export async function cenasDeVideo(arquivo, origem, prefixo, pasta) {
  const dur = await duracaoVideo(arquivo);
  if (dur < 1) return [];
  const cortes = await detectarCortes(arquivo).catch(() => []);
  const amostras = await amostrasDoVideo(arquivo).catch(() => []);
  const cenas = cenasDoVideo(arquivo, origem, cortarEmCenas(cortes, dur, { min: 1, max: 3.5 }), prefixo);
  for (const c of cenas) {
    Object.assign(c, qualidadeDoTrecho(amostras, c.inicio, c.duracao));
    c.miniatura = await miniatura(arquivo, path.join(pasta, 'cenas', `${c.id}.jpg`), c.inicio + c.duracao / 2).catch(() => null);
  }
  return cenas;
}

/** Faz `fn` em `itens` com no máximo `n` ao mesmo tempo (downloads). */
async function emParalelo(itens, n, fn) {
  const saida = new Array(itens.length);
  let proximo = 0;
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, async () => {
    while (proximo < itens.length) { const i = proximo++; saida[i] = await fn(itens[i], i); }
  }));
  return saida;
}

const PROMPT_ANIMAR = 'Product showcase shot. Slow, smooth camera push-in on the product with gentle natural light reflections gliding across it. '
  + 'The product keeps exactly the same shape, color, size, logo and design. Static background, no people, no hands, no new objects, no text changes. Photorealistic, sharp, stable.';

/**
 * Sem vídeo do produto (PC): anima até MAX_FOTOS_IA fotos com IA (Wan no ComfyUI local, como a esteira).
 * Devolve os arquivos .mp4; vazio se o ComfyUI estiver fora (aí ficam as fotos com movimento suave).
 */
export async function animarFotos({ fotos, pasta, cfg = carregarConfig(), aoEtapa = () => {}, max = MAX_FOTOS_IA }) {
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
    const nomeUpload = `shovideo_${path.basename(pasta)}_${i + 1}${path.extname(foto) || '.jpg'}`;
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
}

async function cenaDeFoto(arquivo, origem, id, pasta) {
  return { id, origem, tipo: 'foto', arquivo, inicio: 0, duracao: 2.5, miniatura: await miniatura(arquivo, path.join(pasta, 'cenas', `${id}.jpg`)).catch(() => null) };
}

// ------------------------------------------------------------------ busca
const ehVideo = (n) => /\.(mp4|mov|webm|m4v|mkv)$/i.test(n);

/**
 * Busca os materiais de um link. aoEtapa({ texto, progresso }) para a tela.
 * Retorna o projeto { itemId, pasta, produto, cenas, selecionadas, materiais, avisos, conectada }.
 */
export async function buscarMateriais(texto, { cfg = carregarConfig(), dia = dataLocal(), aoEtapa = () => {}, ponte = ponteShopee(), animar = !!ponte } = {}) {
  carregarEnv({ recarregar: true });
  const link = extrairLinks(texto)[0];
  if (!link) throw new Error('Não achei um link da Shopee. Na Shopee, abra o produto e toque em Compartilhar › Copiar link.');
  const avisos = [];
  aoEtapa({ texto: 'Buscando o produto', progresso: 0.05 });
  const ids = await resolverLink(link);
  let dados = null;
  if (temShopee()) {
    try { dados = await lerDaApi(ids.itemId); } catch (e) { avisos.push(`A API de afiliados não respondeu (${e.message.split(/\r?\n/)[0]}).`); }
  }
  // a página do produto (só com a Shopee conectada no app)
  let pacote = null;
  const conectada = !!(ponte && (await ponte.estado().catch(() => ({}))).conectada);
  if (conectada) {
    aoEtapa({ texto: 'Abrindo a página do produto', progresso: 0.15 });
    pacote = await ponte.visitar(linkLimpo(ids), { aoLinha: (t) => aoEtapa({ texto: t, progresso: 0.25 }) });
  } else {
    avisos.push(ponte ? 'Conecte a Shopee para trazer o vídeo do vendedor e as avaliações.' : 'Abra pelo app FindFlow (Conectar Shopee) para trazer o vídeo do vendedor e as avaliações.');
  }
  const midia = pacote ? midiaDoProduto(pacote.pdp) : { nome: null, fotos: [], videos: [] };
  const aval = pacote ? midiaDasAvaliacoes(pacote.avaliacoes) : { videos: [], fotos: [] };
  const nome = dados?.nome || midia.nome;
  if (!nome) throw new Error('Não consegui ler este produto. Confira o link (ou conecte a Shopee) e tente de novo.');
  const pasta = pastaDoItem(pastaDoDia(dia, cfg), ids.itemId, nome);
  if (pacote) {
    // o que a página carregou (para conferir depois) e, se algo deu errado, o print da janela
    mkdirSync(pasta, { recursive: true });
    const { print, ...bruto } = pacote;
    writeFileSync(path.join(pasta, 'pagina.json'), JSON.stringify(bruto), 'utf8');
    if (print) writeFileSync(path.join(pasta, 'pagina.png'), print);
  }

  // downloads (vídeos conferidos no ffprobe; HLS pelo ffmpeg) — 4 de cada vez
  aoEtapa({ texto: 'Baixando as fotos e o vídeo do vendedor', progresso: 0.3 });
  const fotos = (await emParalelo((midia.fotos.length ? midia.fotos : [dados?.imagem].filter(Boolean)).slice(0, MAX_FOTOS), 4, async (u, i) => {
    try { return await baixarArquivo(u, path.join(pasta, 'fotos', `foto${i + 1}.jpg`)); } catch { avisos.push(`Foto ${i + 1} não baixou.`); return null; }
  })).filter(Boolean);
  const videosVend = (await emParalelo(midia.videos.slice(0, 3), 2, async (v, i) => {
    try { return (await baixarVideo(v.url, path.join(pasta, 'videos', i ? `anuncio_${i + 1}.mp4` : 'anuncio.mp4'), { duracaoEsperada: v.duracao })).arquivo; } catch { avisos.push('O vídeo do vendedor não baixou.'); return null; }
  })).filter(Boolean);
  if (pacote && !midia.videos.length) avisos.push('Este anúncio não tem vídeo do vendedor.');
  const listaAval = aval.videos.slice(0, MAX_VIDEOS_AVALIACAO);
  let baixados = 0;
  const videosAval = (await emParalelo(listaAval, 4, async (v, i) => {
    try {
      return (await baixarVideo(v.url, path.join(pasta, 'avaliacoes', `avaliacao_${String(i + 1).padStart(2, '0')}.mp4`), { duracaoEsperada: v.duracao })).arquivo;
    } catch { return null; } finally {
      baixados++;
      aoEtapa({ texto: `Baixando os vídeos das avaliações: ${baixados} de ${listaAval.length}`, progresso: 0.35 + 0.2 * (baixados / listaAval.length) });
    }
  })).filter(Boolean);
  if (listaAval.length > videosAval.length) avisos.push(`${listaAval.length - videosAval.length} vídeo(s) de avaliação não baixaram.`);
  const fotosAval = (await emParalelo(aval.fotos.slice(0, MAX_FOTOS_AVALIACAO), 4, async (u, i) => {
    try { return await baixarArquivo(u, path.join(pasta, 'avaliacoes', `foto_${String(i + 1).padStart(2, '0')}.jpg`)); } catch { return null; }
  })).filter(Boolean);

  // cenas (cortes + qualidade: curtas, escuras, tela preta e tremidas ficam de fora)
  const cenas = [];
  const separar = async (lista, origem, letra) => {
    for (const [i, v] of lista.entries()) {
      aoEtapa({ texto: `Separando as cenas: vídeo ${i + 1} de ${lista.length}${origem === 'avaliacao' ? ' das avaliações' : ''}`, progresso: 0.55 + 0.1 * (i / Math.max(1, lista.length)) });
      cenas.push(...await cenasDeVideo(v, origem, `${letra}${i + 1}_`, pasta));
    }
  };
  await separar(videosVend, 'vendedor', 'v');
  await separar(videosAval, 'avaliacao', 'a');
  // b) sem vídeo nenhum: no PC, as fotos do produto animadas com IA (Wan); se o ComfyUI estiver fora, c) fotos com movimento
  const temVideo = cenas.some((c) => !c.descartada);
  if (!temVideo && animar && fotos.length) {
    const animados = await animarFotos({ fotos, pasta, cfg, aoEtapa });
    await separar(animados, 'ia', 'ia');
    if (!animados.length) avisos.push('Não consegui animar as fotos com IA (o ComfyUI está fechado?): o vídeo usa as fotos com movimento suave.');
  }
  for (const [i, f] of fotos.entries()) cenas.push(await cenaDeFoto(f, 'foto', `f${String(i + 1).padStart(2, '0')}`, pasta));
  for (const [i, f] of fotosAval.entries()) cenas.push(await cenaDeFoto(f, 'avaliacao', `af${String(i + 1).padStart(2, '0')}`, pasta));
  // cenas que você já tinha enviado (Minhas cenas) continuam
  const anterior = lerProjeto(ids.itemId);
  const minhas = (anterior?.cenas ?? []).filter((c) => c.origem === 'minha' && existsSync(c.arquivo));
  cenas.unshift(...minhas);
  if (!cenas.length) throw new Error('Não achei fotos nem vídeos deste produto. Conecte a Shopee ou envie as suas cenas.');
  const descartadas = cenas.filter((c) => c.descartada);
  if (pacote?.aviso) avisos.push(pacote.aviso);

  // o SEU link de afiliado
  let meuLink = linkLimpo({ shopId: dados?.shopId || ids.shopId, itemId: ids.itemId });
  try { if (temShopee()) meuLink = await gerarLinkCurto(meuLink, ['shovideo']); } catch { avisos.push('Não consegui gerar o seu link curto agora: o post leva o link do produto.'); }
  const produto = criarProduto({
    itemId: ids.itemId, shopId: dados?.shopId || ids.shopId, nome, categoria: dados?.categorias?.[0] ?? null,
    nicho: nichoDaCategoria(dados?.categorias ?? []), fotos, videoVendedor: videosVend[0] ?? null, desconto: dados?.desconto ?? null,
    link: meuLink, loja: dados?.loja ?? null, loja_tipo: dados?.loja_tipo ?? null, preco: dados?.preco ?? null,
    comissao_pct: dados?.comissao_pct ?? null, comissao_rs: dados?.comissao_rs ?? null, vendas: dados?.vendas ?? null, nota: dados?.nota ?? null,
  });
  gravarItem(pasta, { produto, linkColado: link, avisos, origem: pacote ? 'api+pagina' : 'api', video: null, coleta: { ok: !!pacote, origem: pacote ? 'shovideo' : null } });
  const projeto = {
    itemId: ids.itemId, pasta, criado_em: new Date().toISOString(), conectada,
    produto: { nome, loja: produto.loja, loja_tipo: produto.loja_tipo, nicho: produto.nicho, link: meuLink, foto: fotos[0] ?? null },
    cenas, selecionadas: cenasPadrao(cenas),
    materiais: {
      vendedor: cenas.filter((c) => c.origem === 'vendedor' && !c.descartada).length, videos_vendedor: videosVend.length,
      avaliacoes: cenas.filter((c) => c.origem === 'avaliacao' && !c.descartada).length, videos_avaliacoes: videosAval.length, fotos_avaliacoes: fotosAval.length,
      ia: cenas.filter((c) => c.origem === 'ia' && !c.descartada).length, fotos: fotos.length, minhas: minhas.length,
      descartadas: descartadas.length, paginas_avaliacoes: pacote?.paginas ?? 0,
    },
    avisos, roteiro: anterior?.roteiro ?? null,
  };
  projeto.fonte = fonteDasCenas(projeto.selecionadas.map((id) => cenas.find((c) => c.id === id)).filter(Boolean));
  gravarProjeto(projeto);
  aoEtapa({ texto: 'Pronto para gerar', progresso: 1 });
  const m = projeto.materiais;
  log.info(`ShoVideo: ${nome} — ${m.videos_vendedor} vídeo(s) do vendedor (${m.vendedor} cenas), ${m.videos_avaliacoes} vídeo(s) de avaliações (${m.avaliacoes} cenas, ${m.paginas_avaliacoes} pág.), ${m.ia} cena(s) de IA, ${fotos.length} foto(s), ${m.descartadas} descartada(s) — fonte: ${TEXTO_FONTE[projeto.fonte]}`);
  return projeto;
}

/** "Minhas cenas": um arquivo enviado (vídeo ou foto) vira cena(s) marcadas no projeto. */
export async function adicionarMinhaCena(itemId, nomeArquivo, conteudo) {
  const projeto = lerProjeto(itemId);
  if (!projeto) throw new Error('Cole o link do produto primeiro.');
  const nome = String(nomeArquivo ?? 'cena').replace(/[^\w.-]+/g, '_').slice(-60) || 'cena';
  if (!/\.(mp4|mov|webm|m4v|jpe?g|png|webp)$/i.test(nome)) throw new Error('Envie um vídeo (mp4, mov) ou uma foto (jpg, png).');
  const destino = path.join(projeto.pasta, 'minhas', `${Date.now()}_${nome}`);
  mkdirSync(path.dirname(destino), { recursive: true });
  writeFileSync(destino, conteudo);
  const n = projeto.cenas.filter((c) => c.origem === 'minha').length + 1;
  const novas = ehVideo(nome) ? await cenasDeVideo(destino, 'minha', `m${n}_`, projeto.pasta) : [await cenaDeFoto(destino, 'minha', `mf${n}`, projeto.pasta)];
  if (!novas.length) throw new Error('Este vídeo não abriu. Tente outro arquivo.');
  projeto.cenas = [...novas, ...projeto.cenas];
  projeto.selecionadas = [...novas.map((c) => c.id), ...projeto.selecionadas];
  projeto.materiais.minhas = projeto.cenas.filter((c) => c.origem === 'minha').length;
  return gravarProjeto(projeto);
}

export { readdirSync };
