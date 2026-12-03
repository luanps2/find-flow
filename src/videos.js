// MEUS VÍDEOS: todos os vídeos prontos (todos os dias), do FindFlow (esteira com IA) e do ShoVideo (cenas reais
// do produto: itens <dia>/_link/NNN_produto). Só dias até hoje (pastas com data futura são testes) e sem produtos
// de teste. O arquivo pode estar no SSD ou no HD externo (status.json → finais); com o HD desconectado o vídeo
// aparece, mas sem miniatura nem "Abrir pasta"/"Baixar".
import { existsSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { carregarConfig, pastaSaida } from './config.js';
import { dataLocal } from './log.js';
import { lerJson } from './dados.js';
import { listarDias, listarProdutosDoDia, videosProntos, lerStatus, atualizarStatus, marcarPostado } from './status.js';
import { listarItensLink } from './link/item.js';
import { arquivoFinal } from './armazenamento.js';
import { separarPost } from './postagem.js';
import { nichoDaCategoria } from './link/nicho.js';

export const NOME_NICHO = {
  casa: 'Casa', moda: 'Moda', beleza: 'Beleza', tech: 'Eletrônicos', pet: 'Pets', fitness: 'Esporte',
  alimentos: 'Alimentos', organizacao: 'Organização', papelaria: 'Papelaria', infantil: 'Infantil',
};

/** Id estável de um vídeo: dia + pasta (relativa ao dia) + versão. */
export const idVideo = (dia, rel, versao) => Buffer.from(JSON.stringify([dia, rel, versao])).toString('base64url');
export function lerIdVideo(id) {
  try {
    const [dia, rel, versao] = JSON.parse(Buffer.from(String(id), 'base64url').toString('utf8'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^v\d+$|^premium$/.test(versao)) return null;
    const partes = String(rel).split('/');
    if (!partes.length || partes.length > 2 || partes.some((x) => !x || x === '..' || x.includes('\\'))) return null;
    if (partes.length === 2 && partes[0] !== '_link') return null;
    return { dia, rel, versao };
  } catch {
    return null;
  }
}

/** Nicho do produto (produto.json → nicho, ou pela categoria da Shopee). */
export function nichoDoProduto(produto) {
  if (produto?.nicho) return produto.nicho;
  const ids = [produto?.categoria, ...(produto?.categorias ?? [])].filter(Boolean).map(String);
  return ids.length ? nichoDaCategoria(ids) : null;
}

function capaDe(pastaProduto, final, versao) {
  for (const pasta of [final ? path.dirname(final) : null, pastaProduto].filter(Boolean)) {
    const c = path.join(pasta, `capa_${versao}.jpg`);
    if (existsSync(c)) return c;
  }
  return null;
}

function textoPostDe(pastaProduto, versao) {
  const arq = path.join(pastaProduto, `post_${versao}.txt`);
  return existsSync(arq) ? readFileSync(arq, 'utf8').trim() : '';
}

/** Um vídeo (para a tela). Não lê o arquivo de vídeo, só os metadados. */
function montarVideo({ dia, rel, pastaProduto, versao, origem }) {
  const produto = lerJson(path.join(pastaProduto, 'produto.json')) ?? {};
  const status = lerStatus(pastaProduto) ?? {};
  const final = arquivoFinal(pastaProduto, versao);
  const noHd = status.finais?.[versao]?.arquivo ?? null;
  const post = textoPostDe(pastaProduto, versao);
  const { link } = separarPost(post);
  let criado = status.finais?.[versao]?.copiado_em ?? null;
  if (!criado && final) criado = statSync(final).mtime.toISOString();
  const nicho = nichoDoProduto(produto);
  return {
    id: idVideo(dia, rel, versao),
    dia,
    versao,
    origem,
    produto: produto.nome ?? path.basename(pastaProduto).replace(/^\d+_/, ''),
    link: link || produto.links_versao?.[versao] || produto.link_afiliado || produto.link || '',
    nicho,
    nicho_nome: nicho ? (NOME_NICHO[nicho] ?? nicho) : null,
    criado_em: criado ?? `${dia}T12:00:00`,
    postado_em: status.postados?.[versao] ?? null,
    disponivel: !!final, // false: está no HD externo desconectado
    no_hd: !!(noHd && (!final || path.resolve(final) === path.resolve(noHd))),
    tem_capa: !!capaDe(pastaProduto, final, versao),
    tem_post: !!post,
    duracao: status.finais?.[versao]?.duracao ?? status.duracao_video ?? null,
  };
}

/** Pastas de produto com vídeo pronto de um dia: [{ rel, pastaProduto, origem }]. */
function produtosComVideo(pastaDia) {
  const lista = listarProdutosDoDia(pastaDia).map((p) => ({ rel: path.basename(p), pastaProduto: p, origem: 'FindFlow' }));
  for (const { pasta } of listarItensLink(pastaDia)) lista.push({ rel: `_link/${path.basename(pasta)}`, pastaProduto: pasta, origem: 'ShoVideo' });
  return lista.filter((x) => {
    const produto = lerJson(path.join(x.pastaProduto, 'produto.json'));
    return !(produto?.teste || produto?.simulado) && videosProntos(x.pastaProduto).length;
  });
}

/** Todos os vídeos (mais novos primeiro). Dias com data depois de hoje são de teste e ficam de fora. */
export function listarVideos({ cfg = carregarConfig(), hoje = dataLocal() } = {}) {
  const saida = pastaSaida(cfg);
  const videos = [];
  for (const dia of listarDias(saida).filter((d) => d <= hoje)) {
    for (const x of produtosComVideo(path.join(saida, dia))) {
      for (const versao of videosProntos(x.pastaProduto)) videos.push(montarVideo({ dia, ...x, versao }));
    }
  }
  return videos.sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
}

/** Caminhos de um vídeo pelo id: { pastaProduto, final, capa, post } (lança erro humano se não existe). */
export function localizarVideo(id, { cfg = carregarConfig() } = {}) {
  const v = lerIdVideo(id);
  if (!v) throw new Error('Vídeo não encontrado.');
  const pastaProduto = path.join(pastaSaida(cfg), v.dia, ...v.rel.split('/'));
  if (!existsSync(pastaProduto) || !videosProntos(pastaProduto).includes(v.versao)) throw new Error('Este vídeo não existe mais.');
  const final = arquivoFinal(pastaProduto, v.versao);
  return { ...v, pastaProduto, final, capa: capaDe(pastaProduto, final, v.versao), post: textoPostDe(pastaProduto, v.versao) };
}

export function marcarVideoPostado(id, postado = true) {
  const v = localizarVideo(id);
  marcarPostado(v.pastaProduto, v.versao, postado);
  return { ok: true };
}

/** Apaga o vídeo (SSD e/ou HD), a capa, a folha e o post da versão. O produto e as outras versões ficam. */
export function apagarVideo(id) {
  const v = localizarVideo(id);
  const status = lerStatus(v.pastaProduto) ?? {};
  const alvos = [
    path.join(v.pastaProduto, `final_${v.versao}.mp4`), status.finais?.[v.versao]?.arquivo,
    v.capa, path.join(v.pastaProduto, `folha_${v.versao}.jpg`), path.join(v.pastaProduto, `post_${v.versao}.txt`),
  ].filter(Boolean);
  for (const a of alvos) {
    try {
      if (existsSync(a)) unlinkSync(a);
    } catch (e) {
      throw new Error(`Não consegui apagar ${path.basename(a)} (está aberto em outro programa?). Feche e tente de novo.`);
    }
  }
  const finais = { ...(status.finais ?? {}) };
  delete finais[v.versao];
  const postados = { ...(status.postados ?? {}) };
  delete postados[v.versao];
  atualizarStatus(v.pastaProduto, { finais, postados });
  return { ok: true };
}
