// Moldura das telas: barra lateral (desktop), barra do topo + navegação inferior (celular), troca FindFlow | ShoVideo,
// tema claro/escuro (lembrado) e a situação real do computador. Uso: <body data-app="findflow" data-pagina="inicio">
// com o conteúdo em <main class="principal">. A página importa este módulo e espera montarMoldura().
import { api, esc, icone, trocarIcones, ouvir, juntar } from './comum.js';

const raiz = document.documentElement;
function temaSalvo() {
  try { return localStorage.getItem('ff-tema'); } catch { return null; }
}
const q = new URLSearchParams(location.search).get('tema');
const t0 = q || temaSalvo();
if (t0 === 'claro' || t0 === 'escuro') raiz.dataset.tema = t0;
const temaAtual = () => raiz.dataset.tema || (matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro');

function desenharBotoesTema() {
  for (const b of document.querySelectorAll('[data-tema-botao]')) {
    const escuro = temaAtual() === 'escuro';
    b.innerHTML = icone(escuro ? 'sun' : 'moon') + (b.dataset.temaBotao === 'texto' ? `<span>${escuro ? 'Tema claro' : 'Tema escuro'}</span>` : '');
    b.setAttribute('aria-label', escuro ? 'Usar tema claro' : 'Usar tema escuro');
    b.title = b.getAttribute('aria-label');
  }
}
function alternarTema() {
  const novo = temaAtual() === 'escuro' ? 'claro' : 'escuro';
  raiz.dataset.tema = novo;
  try { localStorage.setItem('ff-tema', novo); } catch { /* sem armazenamento */ }
  desenharBotoesTema();
}

const MENUS = {
  findflow: [
    ['inicio', 'Início', 'house', '/'],
    ['painel', 'Painel', 'layout-dashboard', '/painel.html'],
    ['produzir', 'Produzir', 'clapperboard', '/produzir.html'],
    ['videos', 'Meus vídeos', 'film', '/videos.html'],
    ['mineracao', 'Mineração', 'pickaxe', '/mineracao.html'],
    ['config', 'Configurações', 'settings', '/configuracoes.html'],
  ],
  shovideo: [
    ['novo', 'Novo vídeo', 'plus', '/shovideo.html'],
    ['videos', 'Meus vídeos', 'film', '/videos.html?origem=ShoVideo'],
    ['config', 'Ajustes', 'settings', '/configuracoes.html'],
  ],
};
const INFERIOR = { findflow: ['inicio', 'painel', 'produzir', 'videos', 'config'], shovideo: ['novo', 'videos', 'config'] };

const trocaApp = (app) => `<nav class="troca-app" aria-label="Trocar de app">
  <a href="/" aria-current="${app === 'findflow'}">FindFlow</a><a href="/shovideo.html" aria-current="${app === 'shovideo'}">ShoVideo</a></nav>`;

const ponto = (estado) => `<span class="ponto ${estado}"></span>`;

/** Situação do PC no rodapé da barra lateral (real). */
async function atualizarStatus(app) {
  const el = document.getElementById('status-mini');
  if (!el) return;
  try {
    const s = await api('saude');
    const c = s.disco_c;
    const linhas = [
      `<div>${ponto(s.comfy.online ? '' : 'desl')}ComfyUI<b>${s.comfy.online ? 'ligado' : 'desligado'}</b></div>`,
      `<div>${ponto(!s.claude.encontrado ? 'erro' : s.claude.limite ? 'alerta' : '')}Claude<b>${!s.claude.encontrado ? 'não achado' : s.claude.limite ? `volta ${new Date(s.claude.volta).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'disponível'}</b></div>`,
      c?.conectado ? `<div>${ponto(c.livre_gb < c.minimo_gb ? 'erro' : c.livre_gb < c.minimo_gb * 1.5 ? 'alerta' : '')}Disco C:<b class="num">${Math.round(c.livre_gb)} GB</b></div>` : '',
    ];
    if (app === 'findflow') el.innerHTML = linhas.join('');
    const n = s.fila.produzindo + s.fila.na_fila;
    for (const c2 of document.querySelectorAll('[data-contador="produzir"]')) c2.textContent = n ? String(n) : '';
  } catch { /* painel reiniciando */ }
}

export function montarMoldura() {
  const app = document.body.dataset.app || 'findflow';
  const pagina = document.body.dataset.pagina;
  const menu = MENUS[app];
  const principal = document.querySelector('main.principal');
  const nav = menu.map((m) => `<a href="${m[3]}"${m[0] === pagina ? ' aria-current="page"' : ''}>${icone(m[2])}<span>${m[1]}</span>${m[0] === 'produzir' ? '<span class="contador num" data-contador="produzir"></span>' : ''}</a>`).join('');
  const inferior = menu.filter((m) => INFERIOR[app].includes(m[0])).map((m) =>
    `<a href="${m[3]}"${m[0] === pagina ? ' aria-current="page"' : ''}>${icone(m[2], 22)}<span>${m[0] === 'config' ? 'Ajustes' : m[1]}</span></a>`).join('');
  const app0 = document.createElement('div');
  app0.className = 'app';
  app0.innerHTML = `<aside class="lateral" aria-label="Menu">${trocaApp(app)}<nav class="nav">${nav}</nav>
      <div class="lateral-rodape"><div class="status-mini" id="status-mini" aria-label="Situação do computador"${app === 'findflow' ? '' : ' hidden'}></div>
      <button class="botao fantasma" type="button" data-tema-botao="texto" style="justify-content:flex-start"></button></div></aside>
    <div class="conteudo"><header class="barra-movel">${trocaApp(app)}<button class="botao-icone" type="button" data-tema-botao></button></header></div>
    <nav class="nav-inferior" aria-label="Menu">${inferior}</nav>`;
  principal.replaceWith(app0);
  app0.querySelector('.conteudo').append(principal);
  trocarIcones(document);
  desenharBotoesTema();
  for (const b of document.querySelectorAll('[data-tema-botao]')) b.addEventListener('click', alternarTema);
  atualizarStatus(app);
  setInterval(() => atualizarStatus(app), 15000);
  ouvir('fila', juntar(() => atualizarStatus(app), 800));
}

export { esc };
