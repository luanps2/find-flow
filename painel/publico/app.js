// Núcleo do painel: abas, API, eventos ao vivo (SSE), avisos.
import * as hoje from './abas/hoje.js';
import * as novos from './abas/novos.js';
import * as roteiros from './abas/roteiros.js';
import * as material from './abas/material.js';
import * as montagem from './abas/montagem.js';
import * as postar from './abas/postar.js';
import * as historico from './abas/historico.js';
import * as minerar from './abas/minerar.js';
import * as configuracoes from './abas/configuracoes.js';

const ABAS = { hoje, minerar, novos, roteiros, material, montagem, postar, historico, configuracoes };

// ------------------------------------------------------------------ utilidades
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

/** Escapa texto para colocar dentro de HTML. */
export function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Codifica cada parte de um caminho de URL (espaços, acentos…). */
export const url = (...partes) => partes.map((p) => encodeURIComponent(p)).join('/');

export async function api(caminho, { metodo = 'GET', corpo, bruto, tipo } = {}) {
  const opcoes = { method: metodo, headers: { 'X-Painel': '1' } };
  if (bruto !== undefined) {
    opcoes.body = bruto;
    opcoes.headers['Content-Type'] = tipo || 'application/octet-stream';
  } else if (corpo !== undefined) {
    opcoes.body = JSON.stringify(corpo);
    opcoes.headers['Content-Type'] = 'application/json';
  }
  const r = await fetch(`/api/${caminho}`, opcoes);
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(dados.erro || `Erro ${r.status}`);
    e.dados = dados;
    e.status = r.status;
    throw e;
  }
  return dados;
}

export function avisar(texto, tipo = 'info', ms = 4000) {
  const el = document.createElement('div');
  el.className = `toast ${tipo}`;
  el.textContent = texto;
  const pilha = $('#avisos');
  pilha.append(el);
  // no máximo 4 avisos na tela: os mais antigos saem primeiro
  while (pilha.children.length > 4) pilha.firstElementChild.remove();
  setTimeout(() => el.remove(), ms);
}

export async function copiar(texto, rotulo = 'Copiado') {
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    // reserva (navegadores sem clipboard API)
    const t = document.createElement('textarea');
    t.value = texto;
    document.body.append(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
  avisar(`${rotulo} ✓`, 'ok', 2000);
}

/** Classe CSS a partir do rótulo da etapa ("pronto p/ montar" → "pronto-p-montar"). */
export const classeEtapa = (rotulo) => rotulo.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]+/gi, '-').replace(/-$/, '').toLowerCase();

export function formatarHora(iso) {
  return iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
}

// ------------------------------------------------------------------ estado
const dataHoje = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const ctx = {
  dia: sessionStorage.getItem('dia') || dataHoje(),
  estado: null,
  aba: null,
  irPara(aba, dia) {
    if (dia) definirDia(dia);
    location.hash = aba;
  },
  recarregar: () => mostrarAba(true),
};

function definirDia(dia) {
  ctx.dia = dia;
  $('#dia').value = dia;
  try { sessionStorage.setItem('dia', dia); } catch { /* sem storage */ }
}

// ------------------------------------------------------------------ indicadores do topo
function desenharIndicadores() {
  const e = ctx.estado;
  if (!e) return;
  const m = e.montagem;
  const pil = (txt, classe, titulo = '') => `<span class="pilula ${classe}" title="${esc(titulo)}">${esc(txt)}</span>`;
  const pr = e.producao ?? { rodando: false };
  // ComfyUI (GPU local): só aparece quando algum provedor usa o PC
  const c = e.comfy ?? {};
  const usaLocal = c.provedores?.imagem === 'local' || c.provedores?.video === 'local';
  const pilComfy = !usaLocal ? null : c.verificando
    ? pil('PC: verificando…', '')
    : c.online
      ? pil(`PC pronto · ${c.vram_livre_gb} GB livres`, 'ativa', `Local (ComfyUI ${c.versao}) — ${c.gpu}: ${c.vram_livre_gb} de ${c.vram_total_gb} GB de memória de vídeo livres`)
      : pil('PC: ComfyUI fechado', 'alerta', 'O ComfyUI não está aberto. Ele abre sozinho ao iniciar a produção (se ligado em Configurações); senão, as imagens usam as fotos do produto.');
  // espaço: SSD (C:) e HD externo
  const d = e.discos;
  const pilDisco = !d ? null : (() => {
    const ssd = d.ssd?.livre_gb;
    const ext = d.externo?.conectado ? d.externo.livre_gb : null;
    const pouco = ssd != null && ssd < d.minimo_gb;
    const espera = d.pendentes ? ` · ${d.pendentes} aguardando o HD` : '';
    const texto = `C: ${ssd ?? '?'} GB${ext != null ? ` · ${d.externo.disco.replace(/\\$/, '')} ${ext} GB` : ' · HD externo desconectado'}${espera}`;
    return pil(texto, pouco || ext == null || d.pendentes ? 'alerta' : '',
      `Espaço livre. SSD (C:)${pouco ? ` abaixo de ${d.minimo_gb} GB — libere espaço` : ''}; HD externo: ${ext != null ? `${ext} GB livres` : 'desconectado — os vídeos ficam no SSD e são movidos quando ele voltar'}${d.pendentes ? `; ${d.pendentes} produto(s) com vídeo esperando para ir ao HD` : ''}`);
  })();
  $('#indicadores').innerHTML = [
    ...(pr.rodando ? [pil(`Produzindo${pr.origem === 'agendador' ? ' (agendado)' : pr.origem === 'terminal' ? ' (terminal)' : ''}`, 'trabalhando', `etapa: ${pr.etapa ?? ''}`)] : []),
    pilComfy,
    pilDisco,
    pil(m.rodando ? `Montando${m.origem === 'terminal' ? ' (terminal)' : ''}` : 'Montagem parada', m.rodando ? 'trabalhando' : ''),
    pil(e.organizador.ativo ? `Organizador ligado (${e.organizador.total})` : 'Organizador desligado', e.organizador.ativo ? 'ativa' : '', e.organizador.pasta),
    pil(e.claude.rodando ? 'Claude gerando roteiros' : e.claude.encontrado === false ? 'Claude não encontrado' : 'Claude pronto', e.claude.rodando ? 'trabalhando' : e.claude.encontrado === false ? '' : 'ativa'),
  ].filter(Boolean).join('');
}

// o estado do PC/discos muda sozinho: atualiza a cada 15 s (leve: o servidor usa cache)
setInterval(() => { if (!document.hidden) atualizarEstado(); }, 15000);

async function atualizarEstado() {
  try {
    ctx.estado = await api('estado');
    desenharIndicadores();
  } catch { /* servidor fora do ar: o SSE reconecta */ }
}

// ------------------------------------------------------------------ abas
let renderizando = null;
async function mostrarAba(forcar = false) {
  const nome = (location.hash.slice(1) || 'hoje').split('?')[0];
  const aba = ABAS[nome] ? nome : 'hoje';
  if (aba === ctx.aba && !forcar) return;
  ctx.aba = aba;
  $$('#abas a').forEach((a) => a.classList.toggle('ativa', a.dataset.aba === aba));
  const alvo = $('#conteudo');
  const minha = (renderizando = Symbol('render'));
  try {
    await ABAS[aba].render(alvo, ctx);
  } catch (e) {
    if (minha === renderizando) alvo.innerHTML = `<div class="cartao vazio"><strong>Não foi possível carregar</strong>${esc(e.message)}</div>`;
  }
}

// ------------------------------------------------------------------ eventos ao vivo
let atualizarDepois = null;
function conectarEventos() {
  const fonte = new EventSource('/api/eventos');
  const repassar = (tipo) => (ev) => {
    const dados = JSON.parse(ev.data);
    for (const a of Object.values(ABAS)) a.aoEvento?.(tipo, dados, ctx);
  };
  for (const tipo of ['log', 'claude', 'progresso', 'montagem', 'historico', 'producao']) fonte.addEventListener(tipo, repassar(tipo));
  fonte.addEventListener('estado', (ev) => {
    ctx.estado = JSON.parse(ev.data);
    desenharIndicadores();
  });
  fonte.addEventListener('mudanca', (ev) => {
    const { dia } = JSON.parse(ev.data);
    if (dia !== ctx.dia) return;
    // agrupa várias mudanças seguidas num só recarregamento
    clearTimeout(atualizarDepois);
    atualizarDepois = setTimeout(() => {
      atualizarEstado();
      ABAS[ctx.aba]?.aoMudar?.(ctx);
    }, 400);
  });
  fonte.addEventListener('montagem', () => atualizarEstado());
  fonte.addEventListener('claude', () => atualizarEstado());
  fonte.addEventListener('producao', (ev) => {
    const d = JSON.parse(ev.data);
    if (d.tipo !== 'linha') atualizarEstado();
  });
  fonte.onopen = () => atualizarEstado();
}

// ------------------------------------------------------------------ início
definirDia(ctx.dia);
$('#dia').addEventListener('change', (e) => {
  if (!e.target.value) return;
  definirDia(e.target.value);
  mostrarAba(true);
});
$('#btn-hoje').addEventListener('click', () => {
  definirDia(dataHoje());
  mostrarAba(true);
});
window.addEventListener('hashchange', () => mostrarAba());
await atualizarEstado();
conectarEventos();
mostrarAba(true);
