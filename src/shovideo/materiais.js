// SHOVIDEO (desktop) — busca de materiais: link → produto (API de afiliados), SEU link curto, e — com a Shopee
// conectada no app — a visita à página do produto (uma só), de onde saem as fotos, o vídeo do vendedor e as fotos e
// vídeos das avaliações. Os vídeos viram cenas (cortes detectados pelo ffmpeg) com miniatura e duração.
// Tudo fica no item <dia>/_link/NNN_produto/ (o mesmo do "Meus vídeos"), com o projeto em shovideo.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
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
import { midiaDoProduto, midiaDasAvaliacoes, cortarEmCenas, cenasDoVideo, cenasPadrao } from '../../shovideo/nucleo/materiais.ts';

const log = criarLog('shovideo');
export const ARQ_PROJETO = 'shovideo.json';
const ARQ_INDICE = 'shovideo_projetos.json';
const MAX_FOTOS = 10;
const MAX_VIDEOS_AVALIACAO = 8;
const MAX_FOTOS_AVALIACAO = 6;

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

/** Vídeo → cenas (com miniatura no meio de cada trecho). */
export async function cenasDeVideo(arquivo, origem, prefixo, pasta) {
  const dur = await duracaoVideo(arquivo);
  if (dur < 1) return [];
  const cortes = await detectarCortes(arquivo).catch(() => []);
  const cenas = cenasDoVideo(arquivo, origem, cortarEmCenas(cortes, dur), prefixo);
  for (const c of cenas) {
    c.miniatura = await miniatura(arquivo, path.join(pasta, 'cenas', `${c.id}.jpg`), c.inicio + c.duracao / 2).catch(() => null);
  }
  return cenas;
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
export async function buscarMateriais(texto, { cfg = carregarConfig(), dia = dataLocal(), aoEtapa = () => {}, ponte = ponteShopee() } = {}) {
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

  // downloads
  aoEtapa({ texto: 'Baixando as cenas', progresso: 0.35 });
  const fotos = [];
  for (const [i, u] of (midia.fotos.length ? midia.fotos : [dados?.imagem].filter(Boolean)).slice(0, MAX_FOTOS).entries()) {
    try { fotos.push(await baixarArquivo(u, path.join(pasta, 'fotos', `foto${i + 1}.jpg`))); } catch (e) { avisos.push(`Foto ${i + 1} não baixou.`); }
  }
  const videosVend = [];
  for (const [i, v] of midia.videos.slice(0, 3).entries()) {
    try { videosVend.push((await baixarVideo(v.url, path.join(pasta, 'videos', i ? `anuncio_${i + 1}.mp4` : 'anuncio.mp4'), { duracaoEsperada: v.duracao })).arquivo); } catch { avisos.push('O vídeo do vendedor não baixou.'); }
  }
  if (pacote && !midia.videos.length) avisos.push('Este anúncio não tem vídeo do vendedor: use as fotos, as avaliações ou envie as suas cenas.');
  const videosAval = [];
  for (const [i, v] of aval.videos.slice(0, MAX_VIDEOS_AVALIACAO).entries()) {
    aoEtapa({ texto: `Baixando as avaliações ${i + 1}/${Math.min(aval.videos.length, MAX_VIDEOS_AVALIACAO)}`, progresso: 0.4 + 0.2 * (i / Math.max(1, aval.videos.length)) });
    try { videosAval.push((await baixarVideo(v.url, path.join(pasta, 'avaliacoes', `avaliacao_${String(i + 1).padStart(2, '0')}.mp4`), { duracaoEsperada: v.duracao })).arquivo); } catch { /* um vídeo de avaliação a menos */ }
  }
  const fotosAval = [];
  for (const [i, u] of aval.fotos.slice(0, MAX_FOTOS_AVALIACAO).entries()) {
    try { fotosAval.push(await baixarArquivo(u, path.join(pasta, 'avaliacoes', `foto_${String(i + 1).padStart(2, '0')}.jpg`))); } catch { /* idem */ }
  }

  // cenas
  aoEtapa({ texto: 'Separando as cenas', progresso: 0.7 });
  const cenas = [];
  for (const [i, v] of videosVend.entries()) cenas.push(...await cenasDeVideo(v, 'vendedor', `v${i + 1}_`, pasta));
  for (const [i, v] of videosAval.entries()) cenas.push(...await cenasDeVideo(v, 'avaliacao', `a${i + 1}_`, pasta));
  for (const [i, f] of fotos.entries()) cenas.push(await cenaDeFoto(f, 'foto', `f${String(i + 1).padStart(2, '0')}`, pasta));
  for (const [i, f] of fotosAval.entries()) cenas.push(await cenaDeFoto(f, 'avaliacao', `af${String(i + 1).padStart(2, '0')}`, pasta));
  // cenas que você já tinha enviado (Minhas cenas) continuam
  const anterior = lerProjeto(ids.itemId);
  const minhas = (anterior?.cenas ?? []).filter((c) => c.origem === 'minha' && existsSync(c.arquivo));
  cenas.unshift(...minhas);
  if (!cenas.length) throw new Error('Não achei fotos nem vídeos deste produto. Conecte a Shopee ou envie as suas cenas.');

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
    materiais: { vendedor: cenas.filter((c) => c.origem === 'vendedor').length, avaliacoes: cenas.filter((c) => c.origem === 'avaliacao').length, fotos: fotos.length, minhas: minhas.length },
    avisos, roteiro: anterior?.roteiro ?? null,
  };
  gravarProjeto(projeto);
  aoEtapa({ texto: 'Pronto para gerar', progresso: 1 });
  log.info(`ShoVideo: ${nome} — ${projeto.materiais.vendedor} cena(s) do vendedor, ${projeto.materiais.avaliacoes} de avaliações, ${fotos.length} foto(s)`);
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
