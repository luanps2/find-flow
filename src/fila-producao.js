// FILA DE PRODUÇÃO (tela "Produzir"): os produtos que você mandou gerar ("Gerar este" / "Gerar selecionados"),
// um por vez, na ordem da fila. Cada um passa pela esteira com IA inteira (roteiro → imagens → clipes → edição),
// só ele (produzirDia com `somente`). Dá para cancelar, mudar a ordem e tentar de novo.
// Guardada em dados/fila_producao.json (sobrevive a fechar o painel; o que estava "produzindo" volta para a fila).
import { existsSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { carregarConfig, pastaDoDia } from './config.js';
import { dataLocal, criarLog, ouvirLog } from './log.js';
import { lerDados, gravarDados, lerJson } from './dados.js';
import { criarProdutos } from './novo.js';
import { criarProdutosMinerados } from './minerar.js';
import { listarProdutosDoDia, videosProntos } from './status.js';
import { interromper } from './provedores/comfy/cliente.js';
import { produtoDaVitrine, finalistaCru } from './vitrine.js';
import { idVideo } from './videos.js';

const ARQ = 'fila_producao.json';
const log = criarLog('fila');
export const MINUTOS_PADRAO = 45; // sem medição ainda

const ler = () => lerDados(ARQ, { itens: [] });
const gravar = (f) => gravarDados(ARQ, f);
function mudar(id, campos) {
  const f = ler();
  const it = f.itens.find((x) => x.id === id);
  if (it) Object.assign(it, campos);
  gravar(f);
  avisar();
  return it;
}

let ouvinte = () => {};
/** A tela recebe um aviso a cada mudança da fila (SSE). */
export const aoMudarFila = (fn) => { ouvinte = fn; };
const avisar = () => { try { ouvinte(lerFilaProducao()); } catch { /* tela fechada */ } };

/** Média dos últimos produtos prontos (minutos), ou o padrão. */
export function minutosPorProduto(itens = ler().itens) {
  const feitos = itens.filter((x) => x.estado === 'pronto' && x.inicio && x.fim).slice(-10);
  if (!feitos.length) return MINUTOS_PADRAO;
  return Math.round(feitos.reduce((s, x) => s + (new Date(x.fim) - new Date(x.inicio)) / 60000, 0) / feitos.length);
}

/** Fila para a tela: { itens, rodando, minutos_por_produto, minutos_restantes }. */
export function lerFilaProducao() {
  const f = ler();
  const mpp = minutosPorProduto(f.itens);
  const aFazer = f.itens.filter((x) => x.estado === 'na_fila').length;
  const atual = f.itens.find((x) => x.estado === 'produzindo');
  const restanteAtual = atual ? Math.max(1, Math.round(mpp * (1 - (atual.progresso ?? 0)))) : 0;
  return { itens: f.itens, rodando, minutos_por_produto: mpp, minutos_restantes: aFazer * mpp + restanteAtual };
}

/** Põe produtos da vitrine na fila (os que já estão na fila ou produzindo não repetem). Começa a produzir. */
export function adicionarNaFila(ids, { iniciar = true } = {}) {
  const f = ler();
  let n = 0;
  for (const id of ids.map(String)) {
    if (f.itens.some((x) => x.item_id === id && ['na_fila', 'produzindo'].includes(x.estado))) continue;
    const p = produtoDaVitrine(id);
    if (!p) continue;
    f.itens.push({
      id: randomUUID(), item_id: id, origem: p.origem, nome: p.nome, foto: p.foto, link: p.link, pasta_link: p.pasta ?? null,
      estado: 'na_fila', etapa: 'Na fila', progresso: 0, adicionado_em: new Date().toISOString(),
    });
    n++;
  }
  gravar(f);
  avisar();
  if (!n && ids.length) throw new Error('Esses produtos já estão na fila.');
  if (iniciar) iniciarFila();
  return { adicionados: n };
}

let cancelarAtual = null; // id do item em produção que deve parar
/** Cancela: na fila → sai da fila; produzindo → para entre as etapas (a etapa em andamento é interrompida no ComfyUI). */
export async function cancelarItem(id, { cfg = carregarConfig() } = {}) {
  const it = ler().itens.find((x) => x.id === id);
  if (!it) throw new Error('Este produto não está mais na fila.');
  if (it.estado === 'na_fila') return mudar(id, { estado: 'cancelado', etapa: 'Cancelado', progresso: 0 });
  if (it.estado !== 'produzindo') throw new Error('Só dá para cancelar o que está na fila ou produzindo.');
  cancelarAtual = id;
  mudar(id, { etapa: 'Cancelando…' });
  try { await interromper(cfg); } catch { /* ComfyUI fechado */ }
  return { ok: true };
}

/** Tira da lista (só o que não está produzindo). */
export function removerItem(id) {
  const f = ler();
  const it = f.itens.find((x) => x.id === id);
  if (it?.estado === 'produzindo') throw new Error('Este produto está sendo produzido. Cancele antes de tirar da lista.');
  f.itens = f.itens.filter((x) => x.id !== id);
  gravar(f);
  avisar();
  return { ok: true };
}

/** Muda a posição de um item que está na fila: "subir" | "descer" | "topo". */
export function moverItem(id, para) {
  const f = ler();
  const i = f.itens.findIndex((x) => x.id === id);
  if (i < 0) throw new Error('Este produto não está mais na fila.');
  if (f.itens[i].estado !== 'na_fila') throw new Error('Só dá para mudar a ordem do que ainda está na fila.');
  const [it] = f.itens.splice(i, 1);
  const naFila = f.itens.map((x, k) => (x.estado === 'na_fila' ? k : -1)).filter((k) => k >= 0);
  let alvo;
  if (para === 'topo') alvo = naFila[0] ?? f.itens.length;
  else if (para === 'subir') alvo = [...naFila].reverse().find((k) => k < i) ?? i;
  else if (para === 'descer') alvo = (naFila.find((k) => k >= i) ?? f.itens.length - 1) + 1;
  else throw new Error('Posição inválida.');
  f.itens.splice(Math.max(0, Math.min(alvo, f.itens.length)), 0, it);
  gravar(f);
  avisar();
  return { ok: true };
}

/** Erro ou cancelado → volta para o fim da fila. */
export function tentarDeNovo(id, { iniciar = true } = {}) {
  const f = ler();
  const i = f.itens.findIndex((x) => x.id === id);
  if (i < 0) throw new Error('Este produto não está mais na fila.');
  if (!['erro', 'cancelado'].includes(f.itens[i].estado)) throw new Error('Só dá para tentar de novo o que deu erro ou foi cancelado.');
  const [it] = f.itens.splice(i, 1);
  Object.assign(it, { estado: 'na_fila', etapa: 'Na fila', progresso: 0, erro: null });
  f.itens.push(it);
  gravar(f);
  avisar();
  if (iniciar) iniciarFila();
  return { ok: true };
}

/** Tira da lista os prontos e cancelados. */
export function limparConcluidos() {
  const f = ler();
  f.itens = f.itens.filter((x) => !['pronto', 'cancelado'].includes(x.estado));
  gravar(f);
  avisar();
  return { ok: true };
}

// ------------------------------------------------------------------ progresso em linguagem humana
/**
 * Linha do log da esteira → { texto, progresso } (ou null). As etapas: roteiro (5–10%) → imagens (10–50%) →
 * animação (50–80%) → fala (80–85%) → edição (85–99%).
 */
export function progressoDaLinha(linha, ctx = { clipes: 0, totalClipes: 3 }) {
  const s = String(linha);
  let m;
  if (/Claude: gerando .* roteiro/.test(s)) return { texto: 'Escrevendo o roteiro', progresso: 0.05 };
  if (/ambiente\.png/.test(s)) return { texto: 'Criando imagens 0/6', progresso: 0.1 };
  if ((m = s.match(/Storyboard: cena(\d+)\.png/))) return { texto: `Criando imagens ${m[1]}/6`, progresso: 0.1 + 0.4 * (Number(m[1]) / 6) };
  if ((m = s.match(/(\d+) clipe\(s\) no ComfyUI/))) { ctx.totalClipes = Number(m[1]) || ctx.totalClipes; ctx.clipes = 0; return { texto: `Animando cenas 0/${ctx.totalClipes}`, progresso: 0.5 }; }
  if (/Clipe: cena\d+\.mp4/.test(s)) {
    ctx.clipes++;
    return { texto: `Animando cenas ${Math.min(ctx.clipes, ctx.totalClipes)}/${ctx.totalClipes}`, progresso: 0.5 + 0.3 * Math.min(1, ctx.clipes / ctx.totalClipes) };
  }
  if (/Juiz de vídeo/.test(s)) return { texto: 'Conferindo as cenas', progresso: 0.8 };
  if (/Fala na câmera/.test(s)) return { texto: 'Gravando a fala', progresso: 0.83 };
  if (/Montagem: \d+ produto|Concluído: final_v1/.test(s)) return { texto: 'Editando', progresso: 0.9 };
  if (/Concluído: final_v\d/.test(s)) return { texto: 'Editando', progresso: 0.97 };
  return null;
}

// ------------------------------------------------------------------ produção
let rodando = false;
export const filaRodando = () => rodando;

/** Cria (ou acha) o produto da esteira no dia, a partir do item da fila. Retorna a pasta. */
async function criarNaEsteira(it, cfg, dia) {
  const pastaDia = pastaDoDia(dia, cfg);
  const achar = () => listarProdutosDoDia(pastaDia).find((p) => String(lerJson(path.join(p, 'produto.json'))?.item_id ?? '') === it.item_id);
  const existente = achar();
  if (existente) return existente;
  if (it.origem === 'mineracao') {
    const o = finalistaCru(it.item_id);
    if (!o) throw new Error('Este produto saiu da vitrine (nova busca). Adicione de novo pelo link.');
    const r = await criarProdutosMinerados({ cfg, dia, ofertas: [{ ...o, pontos: o.pontuacao, origem: 'lojas oficiais' }] });
    for (const f of r.falhas) log.aviso(f);
  } else {
    const p = it.pasta_link ? lerJson(path.join(it.pasta_link, 'produto.json')) : null;
    if (!p) throw new Error('Não achei os dados deste produto. Adicione de novo pelo link.');
    criarProdutos([{ nome: p.nome, preco: p.preco ? `R$ ${Number(p.preco).toFixed(2).replace('.', ',')}` : '', link_afiliado: p.link,
      observacoes: p.loja_tipo === 'oficial' && p.loja ? `loja oficial ${p.loja}` : '',
      extras: { item_id: String(p.itemId), categoria: p.categoria, loja: p.loja, nicho: p.nicho, origem: 'link' } }], pastaDia);
    const pasta = achar();
    const fotos = path.join(it.pasta_link, 'fotos');
    if (pasta && existsSync(fotos)) {
      mkdirSync(path.join(pasta, 'fotos'), { recursive: true });
      for (const n of readdirSync(fotos)) copyFileSync(path.join(fotos, n), path.join(pasta, 'fotos', n));
    }
  }
  const pasta = achar();
  if (!pasta) throw new Error('Não consegui criar o produto na pasta do dia.');
  return pasta;
}

const mensagemDeErro = (relatorio) => {
  const falhas = relatorio?.falhas ?? [];
  if (falhas.some((f) => /Claude Code não encontrado/.test(f))) return 'O Claude não foi encontrado neste computador. Abra o Claude Code uma vez e tente de novo.';
  if (falhas.some((f) => /Limite de uso do Claude/.test(f))) return 'O limite de uso do Claude acabou. Tente de novo depois do horário de volta (aparece no Painel).';
  if (falhas.some((f) => /roteiro/.test(f))) return 'O roteiro não saiu. Clique em Tentar de novo.';
  return 'O vídeo não saiu. Confira se o ComfyUI está aberto e clique em Tentar de novo.';
};

async function produzirItem(it, cfg) {
  const dia = dataLocal();
  const inicio = new Date().toISOString();
  mudar(it.id, { estado: 'produzindo', etapa: 'Preparando o produto', progresso: 0.02, inicio, fim: null, erro: null, dia });
  const pasta = await criarNaEsteira(it, cfg, dia);
  mudar(it.id, { pasta, etapa: 'Escrevendo o roteiro', progresso: 0.04 });
  const ctx = { clipes: 0, totalClipes: 3 };
  const nomePasta = path.basename(pasta);
  const parar = ouvirLog(({ linha }) => {
    if (!String(linha).includes(nomePasta) && !/Claude: gerando|clipe\(s\) no ComfyUI/.test(linha)) return;
    const e = progressoDaLinha(linha, ctx);
    if (e) {
      const atual = ler().itens.find((x) => x.id === it.id);
      if (atual && e.progresso >= (atual.progresso ?? 0) && atual.etapa !== 'Cancelando…') mudar(it.id, { etapa: e.texto, progresso: e.progresso });
    }
  });
  let relatorio;
  try {
    const { produzirDia } = await import('./produzir.js');
    relatorio = await produzirDia({
      cfg, dia, auto: true, origem: 'fila', somente: [pasta], deveParar: () => cancelarAtual === it.id,
      aoEvento: (ev) => {
        if (ev.tipo === 'etapa' && ev.etapa === 'montar' && ev.estado === 'rodando') mudar(it.id, { etapa: 'Editando', progresso: 0.88 });
      },
    });
  } finally {
    parar?.();
  }
  const prontos = videosProntos(pasta);
  const fim = new Date().toISOString();
  if (cancelarAtual === it.id || relatorio?.estado === 'cancelado') {
    cancelarAtual = null;
    return mudar(it.id, { estado: 'cancelado', etapa: 'Cancelado', progresso: 0, fim });
  }
  if (prontos.length) {
    return mudar(it.id, {
      estado: 'pronto', etapa: 'Pronto', progresso: 1, fim,
      videos: prontos.map((v) => idVideo(dia, nomePasta, v)),
    });
  }
  return mudar(it.id, { estado: 'erro', etapa: 'Não saiu', progresso: 0, fim, erro: mensagemDeErro(relatorio) });
}

/** Começa a produzir a fila (se ainda não está). Roda em segundo plano, um produto por vez. */
export function iniciarFila({ cfg = null } = {}) {
  if (rodando) return { ok: true, ja: true };
  if (process.env.FINDFLOW_FILA_PAUSADA === '1') return { ok: true, pausada: true }; // testes automáticos da tela
  rodando = true;
  avisar();
  (async () => {
    try {
      for (;;) {
        const it = ler().itens.find((x) => x.estado === 'na_fila');
        if (!it) break;
        try {
          await produzirItem(it, cfg ?? carregarConfig());
        } catch (e) {
          log.erro(`${it.nome}: ${e.message}`);
          const ocupado = /Já existe uma produção em andamento/.test(e.message);
          mudar(it.id, {
            estado: ocupado ? 'na_fila' : 'erro', etapa: ocupado ? 'Esperando a outra produção terminar' : 'Não saiu', progresso: 0,
            erro: ocupado ? null : e.message.split(/\r?\n/)[0],
          });
          if (ocupado) break; // a produção da noite (ou outra) está rodando: tenta de novo depois
        }
      }
    } finally {
      rodando = false;
      cancelarAtual = null;
      avisar();
    }
  })();
  return { ok: true };
}

/** Ao abrir o painel: o que ficou "produzindo" (painel fechado no meio) volta para a fila. */
export function recuperarFila() {
  const f = ler();
  let n = 0;
  for (const it of f.itens) if (it.estado === 'produzindo') { Object.assign(it, { estado: 'na_fila', etapa: 'Na fila', progresso: 0 }); n++; }
  if (n) gravar(f);
  return n;
}
