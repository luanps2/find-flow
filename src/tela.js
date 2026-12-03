// TELA PRINCIPAL (versão 1.0): fila de produtos → vídeos. Junta os dois modos num fluxo só:
//   "Vídeo do vendedor" (src/link/: vídeo/fotos do anúncio + edição da esteira, ~1 min) e
//   "Com IA" (esteira completa: roteiro pelo Claude, imagens e clipes no ComfyUI, ~45 min).
// A fila fica em dados/fila_tela.json. Um produto por vez. Mensagens em linguagem humana, sem nada técnico.
import { existsSync, mkdirSync, copyFileSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { carregarConfig, pastaDoDia } from './config.js';
import { lerDados, gravarDados, lerJson } from './dados.js';
import { dataLocal, ouvirLog, criarLog } from './log.js';
import { extrairLinks } from './link/links.js';
import { adicionarLink } from './link/adicionar.js';
import { listarItensLink } from './link/item.js';
import { montarVendedor, videosDoItem } from './link/montar-vendedor.js';
import { criarProdutos } from './novo.js';
import { videosProntos, listarProdutosDoDia } from './status.js';
import { arquivoFinal } from './armazenamento.js';
import { gerarParaPostar } from './postagem.js';

const ARQ = 'fila_tela.json';
const log = criarLog('tela');
export const MINUTOS = { vendedor: 1, ia: 45 };

export const lerFila = () => lerDados(ARQ, { itens: [] });
const gravarFila = (f) => gravarDados(ARQ, f);
const mudar = (id, campos) => {
  const f = lerFila();
  const it = f.itens.find((x) => x.id === id);
  if (it) Object.assign(it, campos);
  gravarFila(f);
  return it;
};

/** Modo padrão: vídeo do vendedor quando existe; senão, com IA. */
export const modoPadrao = (temVideo) => (temVideo ? 'vendedor' : 'ia');

/** Itens recebidos pela extensão hoje entram sozinhos na fila; o "tem vídeo" é sempre conferido na pasta. */
export function sincronizarFila({ cfg = carregarConfig(), dia = dataLocal() } = {}) {
  const f = lerFila();
  for (const { pasta, produto } of listarItensLink(pastaDoDia(dia, cfg))) {
    let it = f.itens.find((x) => x.pastaLink === pasta || (x.itemId && x.itemId === String(produto.itemId)));
    const temVideo = videosDoItem(pasta).length > 0;
    if (!it) {
      it = { id: randomUUID(), link: produto.link_colado ?? produto.link, itemId: String(produto.itemId), nome: produto.nome, preco: produto.preco ?? null,
        foto: produto.fotos?.[0] ?? null, pastaLink: pasta, modo: modoPadrao(temVideo), estado: 'na_fila', etapa: '', progresso: 0 };
      f.itens.push(it);
    }
    if (it.temVideo === false && temVideo && it.estado === 'na_fila') it.modo = 'vendedor'; // o vídeo chegou pela extensão
    it.temVideo = temVideo;
    it.pastaLink = pasta;
    if (!it.foto && produto.fotos?.[0]) it.foto = produto.fotos[0];
  }
  gravarFila(f);
  return f;
}

/** Cola links (um ou vários) → itens na fila (lê o produto pela API; erro vira mensagem no item). */
export async function adicionarLinks(texto, { cfg = carregarConfig(), dia = dataLocal() } = {}) {
  const links = extrairLinks(texto);
  if (!links.length) throw new Error('Nenhum link da Shopee encontrado. Copie o link do produto no app ou no site da Shopee e cole aqui.');
  const erros = [];
  for (const link of links) {
    const r = await adicionarLink(link, { pastaDia: pastaDoDia(dia, cfg), cfg });
    if (!r.ok) erros.push(`${link}: ${r.erro}`);
  }
  sincronizarFila({ cfg, dia });
  return { adicionados: links.length - erros.length, erros };
}

/** Produtos da última mineração (finalistas) → fila, no modo "Com IA" (sem vídeo do vendedor). */
export function adicionarDaMineracao({ quantidade = 10 } = {}) {
  const fin = lerDados('finalistas.json', { itens: [] });
  if (!fin.itens?.length) throw new Error('Ainda não há produtos da mineração. Cole links de produtos ou rode a mineração.');
  const f = lerFila();
  let n = 0;
  for (const o of fin.itens.slice(0, quantidade)) {
    if (f.itens.some((x) => x.itemId === String(o.item_id))) continue;
    f.itens.push({ id: randomUUID(), link: o.link_oferta ?? o.link_produto, itemId: String(o.item_id), nome: o.nome, preco: o.preco ?? null,
      foto: o.imagem ?? null, mineracao: o, modo: 'ia', temVideo: false, estado: 'na_fila', etapa: '', progresso: 0 });
    n++;
  }
  gravarFila(f);
  return { adicionados: n };
}

export function mudarModo(id, modo) {
  if (!['vendedor', 'ia'].includes(modo)) throw new Error('Escolha "Vídeo do vendedor" ou "Com IA".');
  const it = lerFila().itens.find((x) => x.id === id);
  if (!it) throw new Error('Esse produto não está mais na lista.');
  if (modo === 'vendedor' && !it.temVideo && !it.pastaLink) throw new Error('Este produto não tem vídeo do vendedor. Envie pela extensão na página do produto ou use "Com IA".');
  return mudar(id, { modo });
}

export function removerItem(id) {
  const f = lerFila();
  const it = f.itens.find((x) => x.id === id);
  if (it?.estado === 'produzindo') throw new Error('Este produto está sendo produzido agora. Espere terminar.');
  f.itens = f.itens.filter((x) => x.id !== id);
  gravarFila(f);
}

/** Estimativa em minutos dos itens que ainda vão ser produzidos. */
export const estimativa = (itens) => itens.filter((x) => x.estado === 'na_fila' || x.estado === 'erro').reduce((s, x) => s + MINUTOS[x.modo === 'vendedor' ? 'vendedor' : 'ia'], 0);

/** Texto do post (para o botão "Copiar post"). */
export const textoPost = (it) => (it?.post && existsSync(it.post) ? readFileSync(it.post, 'utf8').trim() : '');

/** Abre a pasta do vídeo no Explorer. */
export function abrirPasta(it) {
  const alvo = it?.final ? path.dirname(it.final) : it?.pastaLink;
  if (!alvo || !existsSync(alvo)) throw new Error('A pasta deste vídeo não foi encontrada (o HD externo está conectado?).');
  spawn('explorer.exe', [alvo], { detached: true, stdio: 'ignore' }).unref();
}

// ------------------------------------------------------------------ produção
let rodando = false;
export const produzindo = () => rodando;

/** Mensagens humanas a partir das linhas do log da esteira (por pasta do produto). */
export function etapaDaLinha(linha) {
  const s = String(linha);
  let m;
  if ((m = s.match(/Storyboard: cena(\d)\.png/))) return { texto: `Criando imagens ${m[1]}/6`, progresso: 0.1 + 0.4 * (Number(m[1]) / 6) };
  if ((m = s.match(/Clipe: cena(\d)\.mp4/))) return { texto: 'Animando as cenas', progresso: 0.6 };
  if (/Fala na câmera/.test(s)) return { texto: 'Gravando a fala da modelo', progresso: 0.8 };
  if (/Montagem: \d+ cena/.test(s)) return { texto: 'Montando vídeo', progresso: 0.9 };
  if (/ambiente\.png/.test(s)) return { texto: 'Criando imagens 0/6', progresso: 0.1 };
  return null;
}

async function produzirVendedor(it, cfg) {
  mudar(it.id, { estado: 'produzindo', etapa: 'Preparando', progresso: 0.1, erro: null });
  const r = await montarVendedor({ pasta: it.pastaLink, cfg, aoLinha: (t) => mudar(it.id, { etapa: t, progresso: 0.5 }) });
  mudar(it.id, { estado: 'pronto', etapa: 'Pronto', progresso: 1, final: r.final, capa: r.capa, post: r.post });
}

async function produzirComIa(itens, cfg, dia) {
  const pastaDia = pastaDoDia(dia, cfg);
  // cria os produtos da esteira (com a foto já baixada quando o item veio de link)
  const lista = itens.map((it) => {
    const p = it.pastaLink ? lerJson(path.join(it.pastaLink, 'produto.json')) : null;
    return { nome: it.nome, preco: it.preco, link_afiliado: p?.link ?? it.link, observacoes: it.mineracao ? '' : '', extras: { item_id: it.itemId, ...(it.mineracao ?? {}) } };
  });
  criarProdutos(lista, pastaDia);
  const pastas = listarProdutosDoDia(pastaDia);
  const pastaDe = (it) => pastas.find((p) => String(lerJson(path.join(p, 'produto.json'))?.item_id ?? '') === it.itemId);
  for (const it of itens) {
    const p = pastaDe(it);
    mudar(it.id, { estado: 'produzindo', etapa: 'Escrevendo o roteiro', progresso: 0.05, pastaProduto: p, erro: null });
    if (p && it.pastaLink) {
      const fotos = path.join(it.pastaLink, 'fotos');
      if (existsSync(fotos)) for (const n of readdirSync(fotos)) { mkdirSync(path.join(p, 'fotos'), { recursive: true }); copyFileSync(path.join(fotos, n), path.join(p, 'fotos', n)); }
    }
  }
  // progresso pelas linhas do log (cada linha traz a pasta do produto)
  const parar = ouvirLog(({ linha }) => {
    for (const it of itens) {
      const p = lerFila().itens.find((x) => x.id === it.id)?.pastaProduto;
      if (!p || !String(linha).includes(`[${path.basename(p)}]`)) continue;
      const e = etapaDaLinha(linha);
      if (e) mudar(it.id, { etapa: e.texto, progresso: e.progresso });
    }
  });
  try {
    const { produzirDia } = await import('./produzir.js');
    await produzirDia({ cfg, dia, auto: true, quantidade: listarProdutosDoDia(pastaDia).length, origem: 'tela' });
  } finally {
    parar?.();
  }
  for (const it of itens) {
    const p = lerFila().itens.find((x) => x.id === it.id)?.pastaProduto;
    const final = p && videosProntos(p).length ? arquivoFinal(p, videosProntos(p)[0]) : null;
    if (final) {
      const capa = [path.join(path.dirname(final), 'capa_v1.jpg'), path.join(p, 'capa_v1.jpg')].find((x) => existsSync(x)) ?? null;
      const post = [path.join(p, 'post_v1.txt'), path.join(path.dirname(final), 'post_v1.txt')].find((x) => existsSync(x)) ?? null;
      mudar(it.id, { estado: 'pronto', etapa: 'Pronto', progresso: 1, final, capa, post });
    } else {
      mudar(it.id, { estado: 'erro', etapa: '', progresso: 0, erro: 'O vídeo com IA não saiu. Confira se o programa de imagens (ComfyUI) está aberto e tente de novo.' });
    }
  }
}

/** Produz todos os itens na fila (vendedor primeiro, rápidos; depois os com IA). Roda em segundo plano. */
export async function produzirFila({ cfg = carregarConfig(), dia = dataLocal() } = {}) {
  if (rodando) throw new Error('Já estou produzindo. Espere terminar para começar outra leva.');
  const fila = sincronizarFila({ cfg, dia }).itens.filter((x) => x.estado === 'na_fila' || x.estado === 'erro');
  if (!fila.length) throw new Error('Não há produtos para produzir. Cole links ou use os produtos da mineração.');
  rodando = true;
  (async () => {
    try {
      for (const it of fila.filter((x) => x.modo === 'vendedor')) {
        try { await produzirVendedor(it, cfg); } catch (e) {
          mudar(it.id, { estado: 'erro', etapa: '', progresso: 0, erro: e.message.split(/\r?\n/)[0] });
          log.aviso(`tela: ${it.nome}: ${e.message}`);
        }
      }
      const ia = fila.filter((x) => x.modo !== 'vendedor');
      if (ia.length) {
        try { await produzirComIa(ia, cfg, dia); } catch (e) {
          for (const it of ia) mudar(it.id, { estado: 'erro', etapa: '', progresso: 0, erro: `Não consegui produzir com IA: ${e.message.split(/\r?\n/)[0]}` });
          log.aviso(`tela: IA: ${e.message}`);
        }
      }
      try { gerarParaPostar(pastaDoDia(dia, cfg), cfg); } catch (e) { log.aviso(`tela: _PARA_POSTAR: ${e.message}`); }
    } finally {
      rodando = false;
    }
  })();
  return { produzindo: fila.length };
}

// ------------------------------------------------------------------ ajustes da engrenagem
import { writeFileSync } from 'node:fs';
import { ARQ_CONFIG, lerConfigUsuario } from './config.js';
import { aplicarAgenda } from './agenda.js';

export const VOZES = [
  { id: 'pt-BR-FranciscaNeural', nome: 'Francisca (feminina)' },
  { id: 'pt-BR-ThalitaMultilingualNeural', nome: 'Thalita (feminina, jovem)' },
  { id: 'pt-BR-AntonioNeural', nome: 'Antonio (masculina)' },
];

export function lerAjustes(cfg = carregarConfig()) {
  return {
    voz: cfg.voz?.padrao ?? VOZES[0].id, vozes: VOZES, premium: !!cfg.premium?.ativo,
    noite: !!(cfg.agenda?.ativa && cfg.agenda?.producao_ativa),
    buscar_noite: !!cfg.agenda?.ativa, // a tarefa da noite (busca de novidades; desligada por padrão)
    produzir_noite: !!(cfg.agenda?.ativa && cfg.agenda?.producao_ativa), // depois da busca, produz
    hora_noite: cfg.agenda?.mineracao?.inicio ?? '02:00',
  };
}

/** Grava voz / produzir à noite / premium no config.json; "noite" liga ou desliga a tarefa agendada do Windows. */
export function salvarAjustes({ voz, noite, premium, buscar_noite, produzir_noite } = {}) {
  const u = lerConfigUsuario();
  if (voz != null) {
    if (!VOZES.some((v) => v.id === voz)) throw new Error('Escolha uma das vozes da lista.');
    u.voz = { ...(u.voz ?? {}), padrao: voz };
    u.link_video = { ...(u.link_video ?? {}), voz };
  }
  if (premium != null) u.premium = { ...(u.premium ?? {}), ativo: !!premium };
  if (noite != null) u.agenda = { ...(u.agenda ?? {}), ativa: !!noite, producao_ativa: !!noite };
  // tela nova: "Buscar novidades à noite" liga a tarefa; "Produzir à noite" produz depois da busca (precisa da busca)
  if (buscar_noite != null) u.agenda = { ...(u.agenda ?? {}), ativa: !!buscar_noite, ...(buscar_noite ? {} : { producao_ativa: false }) };
  if (produzir_noite != null) u.agenda = { ...(u.agenda ?? {}), producao_ativa: !!produzir_noite, ...(produzir_noite ? { ativa: true } : {}) };
  const mudouAgenda = noite != null || buscar_noite != null || produzir_noite != null;
  writeFileSync(ARQ_CONFIG, `${JSON.stringify(u, null, 2)}\n`, 'utf8');
  let aviso = null;
  if (mudouAgenda) {
    const r = aplicarAgenda(carregarConfig());
    if (!r.ok) aviso = 'Não consegui mudar a produção à noite no Windows. Abra o FindFlow como administrador e tente de novo.';
  }
  return { ...lerAjustes(), aviso };
}
