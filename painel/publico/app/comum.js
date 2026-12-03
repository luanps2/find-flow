// Ajudantes das telas: chamadas à API, avisos (toast), formatação, anel de potencial e eventos em tempo real.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const icone = (n, t) => window.icone(n, t);
export const trocarIcones = (raiz) => window.trocarIcones(raiz);

/** Chamada à API do painel (/api/app/...). Erro → Error com a frase humana do servidor. */
export async function api(caminho, { metodo = 'GET', corpo } = {}) {
  const r = await fetch(`/api/app/${caminho}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', 'x-painel': '1' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || 'Algo deu errado. Tente de novo.');
  return j;
}

let tempoToast;
/** Aviso no canto (some em 4 s). acao = { texto, fn } opcional (ex.: "Desfazer"). */
export function avisar(texto, { erro = false, acao = null } = {}) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    document.body.append(t);
  }
  t.innerHTML = `${icone(erro ? 'triangle-alert' : 'circle-check', 18)}<span>${esc(texto)}</span>${acao ? `<button class="botao pequeno fantasma" type="button">${esc(acao.texto)}</button>` : ''}`;
  t.classList.toggle('erro', erro);
  t.hidden = false;
  if (acao) t.querySelector('button').onclick = () => { t.hidden = true; acao.fn(); };
  clearTimeout(tempoToast);
  tempoToast = setTimeout(() => { t.hidden = true; }, acao ? 6000 : 4000);
}

/** Copia e dá retorno no próprio botão ("Copiado ✓") e no aviso. */
export async function copiar(texto, botao, aviso = 'Copiado.') {
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = texto;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  if (botao) {
    const antes = botao.innerHTML;
    botao.innerHTML = `${icone('check', 16)}${botao.classList.contains('botao-icone') ? '' : '<span>Copiado</span>'}`;
    botao.classList.add('copiado');
    setTimeout(() => { botao.innerHTML = antes; botao.classList.remove('copiado'); }, 1800);
  }
  avisar(aviso);
}

export const reais = (v) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
export const numero = (v, casas = 0) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }));
export const linkCurto = (l) => String(l ?? '').replace(/^https?:\/\//, '');

/** "Hoje, 00:51" / "Ontem, 22:40" / "01/12, 19:05". */
export function quando(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const hoje = new Date();
  const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return `Hoje, ${hora}`;
  if (d.toDateString() === ontem.toDateString()) return `Ontem, ${hora}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${hora}`;
}
export const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
export function minutosTexto(m) {
  if (m == null) return '';
  if (m < 2) return 'cerca de 1 minuto';
  if (m < 60) return `cerca de ${Math.round(m)} minutos`;
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return `cerca de ${h} h${r ? ` ${r} min` : ''}`;
}

/** Anel da nota de potencial (0–100). */
export function anelPotencial(n, tam = 44) {
  if (n == null) return '';
  const r = tam / 2 - 3, c = 2 * Math.PI * r, f = (c * Math.max(0, Math.min(100, n))) / 100, m = tam / 2;
  return `<span class="anel" style="width:${tam}px;height:${tam}px" role="img" aria-label="Potencial ${n} de 100" title="Nota de potencial: ${n} de 100">` +
    `<svg width="${tam}" height="${tam}" viewBox="0 0 ${tam} ${tam}" aria-hidden="true"><circle cx="${m}" cy="${m}" r="${r}" fill="none" stroke="var(--superficie-2)" stroke-width="3"/>` +
    `<circle cx="${m}" cy="${m}" r="${r}" fill="none" stroke="var(--laranja)" stroke-width="3" stroke-linecap="round" stroke-dasharray="${f.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${m} ${m})"/></svg>` +
    `<b class="num">${n}</b></span>`;
}

/** Eventos em tempo real do servidor: ouvir('fila', fn). Uma conexão só por página. */
let fonte = null;
const ouvintes = {};
export function ouvir(canal, fn) {
  if (!fonte) {
    fonte = new EventSource('/api/eventos');
    fonte.onerror = () => {};
  }
  if (!ouvintes[canal]) {
    ouvintes[canal] = [];
    fonte.addEventListener(canal, (ev) => {
      let d = null;
      try { d = JSON.parse(ev.data); } catch { /* vazio */ }
      for (const f of ouvintes[canal]) f(d);
    });
  }
  ouvintes[canal].push(fn);
}

/** Chama fn no máximo a cada `ms` (vários eventos seguidos viram uma atualização). */
export function juntar(fn, ms = 400) {
  let t = null;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Celular? (algumas ações não fazem sentido no telefone, ex.: Abrir pasta) */
export const ehCelular = () => matchMedia('(max-width: 640px)').matches || /Android|iPhone/i.test(navigator.userAgent);
