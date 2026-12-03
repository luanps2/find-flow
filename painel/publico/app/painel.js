// Tela Painel (dashboard): KPIs, vídeos por dia, por nicho, espaço no C:, saúde do sistema, ganhos e últimos vídeos.
// Tudo vem de /api/app/painel (dados reais). Atualiza a cada 15 s e quando a fila muda.
import { montarMoldura } from './moldura.js';
import { $, $$, api, esc, icone, avisar, copiar, linkCurto, reais, numero, quando, hora, ouvir, juntar, ehCelular } from './comum.js';

montarMoldura();
let periodo = 30;

const kpi = (ic, rotulo, valor, rodape) => `<div class="cartao kpi"><div class="kpi-rotulo">${icone(ic, 16)}${rotulo}</div><div class="kpi-valor num">${valor}</div><div class="kpi-rodape">${rodape}</div></div>`;

function desenharKpis(d) {
  const k = d.kpis;
  const t = k.tempo_por_video;
  $('#kpis').innerHTML = [
    kpi('clapperboard', 'Vídeos gerados', `${k.videos_hoje}<small>hoje</small>`, `<span class="sobe num">${k.videos_semana}</span> nos últimos 7 dias`),
    kpi('store', 'Na vitrine', String(k.vitrine), 'de lojas oficiais'),
    kpi('scan-search', 'Novos na busca', k.novos_ultima_busca == null ? '—' : String(k.novos_ultima_busca), k.ultima_busca ? quando(k.ultima_busca) : 'nenhuma busca ainda'),
    kpi('trending-up', 'Comissão média', k.comissao_media_pct == null ? '—' : `${numero(k.comissao_media_pct, 1)}<small>%</small>`, k.comissao_media_rs == null ? 'dos produtos da vitrine' : `${reais(k.comissao_media_rs)} por venda`),
    kpi('clock', 'Tempo por vídeo', `${t.minutos}<small>min</small>`, t.medido ? `média de ${t.n} produto${t.n > 1 ? 's' : ''}` : 'estimado pelos tempos medidos'),
    kpi('circle-check', 'Para postar', String(k.para_postar), '<a href="/videos.html">Ver vídeos</a>'),
  ].join('');
}

// ---------- linha: vídeos por dia (uma série, com dica ao passar o mouse) ----------
function desenharLinha(d) {
  const el = $('#linha');
  const serie = d.serie;
  const movel = el.clientWidth < 520;
  const W = movel ? 340 : 760, H = movel ? 200 : 240, m = { l: 28, r: 10, t: 12, b: 28 };
  const maxV = Math.max(4, ...serie.map((s) => s.videos));
  const passo = maxV <= 5 ? 1 : Math.ceil(maxV / 4);
  const max = Math.ceil(maxV / passo) * passo;
  const x = (i) => m.l + (i * (W - m.l - m.r)) / Math.max(1, serie.length - 1);
  const y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
  let g = '';
  for (let v = 0; v <= max; v += passo) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grade-grafico)"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  const marcas = movel ? [0, Math.floor((serie.length - 1) / 2), serie.length - 1] : [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (serie.length - 1)));
  for (const [k, i] of [...new Set(marcas)].entries()) {
    const [, mes, dia] = serie[i].dia.split('-');
    g += `<text x="${x(i)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : i === serie.length - 1 ? 'end' : 'middle'}">${dia}/${mes}</text>`;
  }
  const pts = serie.map((s, i) => `${x(i).toFixed(1)},${y(s.videos).toFixed(1)}`);
  g += `<path d="M${x(0)},${y(0)} L${pts.join(' L')} L${x(serie.length - 1)},${y(0)}Z" fill="var(--laranja)" opacity=".08"/>`;
  g += `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--laranja)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  g += `<line id="mira" y1="${m.t}" y2="${y(0)}" stroke="var(--borda-forte)" stroke-dasharray="3 3" visibility="hidden"/><circle id="ponto-mira" r="5" fill="var(--laranja)" stroke="var(--superficie)" stroke-width="2" visibility="hidden"/>`;
  const total = serie.reduce((s, x2) => s + x2.videos, 0);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Vídeos gerados por dia: ${total} em ${serie.length} dias">${g}<rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" id="alvo"/></svg><div class="dica-grafico" id="dica" hidden></div>`;
  $('#total-periodo').textContent = `${total} em ${serie.length} dias`;
  const svg = el.querySelector('svg');
  const mover = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(serie.length - 1, Math.round(((px - m.l) / (W - m.l - m.r)) * (serie.length - 1))));
    const s = serie[i];
    for (const id of ['mira', 'ponto-mira']) svg.getElementById(id).setAttribute('visibility', 'visible');
    svg.getElementById('mira').setAttribute('x1', x(i)); svg.getElementById('mira').setAttribute('x2', x(i));
    svg.getElementById('ponto-mira').setAttribute('cx', x(i)); svg.getElementById('ponto-mira').setAttribute('cy', y(s.videos));
    const dica = $('#dica');
    dica.hidden = false;
    dica.innerHTML = `<b class="num">${s.videos} vídeo${s.videos === 1 ? '' : 's'}</b>${new Date(`${s.dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}`;
    dica.style.left = `${(x(i) / W) * 100}%`;
    dica.style.top = `${(y(s.videos) / H) * 100}%`;
    dica.classList.toggle('a-direita', x(i) < W * 0.35);
  };
  svg.addEventListener('mousemove', mover);
  svg.addEventListener('mouseleave', () => {
    $('#dica').hidden = true;
    for (const id of ['mira', 'ponto-mira']) svg.getElementById(id).setAttribute('visibility', 'hidden');
  });
}

// ---------- rosca: vídeos por nicho (no máximo 4 + "Outros") ----------
function desenharRosca(d) {
  let n = d.nichos;
  if (n.length > 5) n = [...n.slice(0, 4), { nome: 'Outros', n: n.slice(4).reduce((s, x) => s + x.n, 0) }];
  const total = n.reduce((s, x) => s + x.n, 0);
  if (!total) {
    $('#rosca').innerHTML = `<div class="vazio-estado">${icone('film', 28)}<span>Nenhum vídeo neste período.</span></div>`;
    return;
  }
  const r = 62, c = 2 * Math.PI * r;
  let acc = 0;
  const arcos = n.map((x, i) => {
    const len = (c * x.n) / total;
    const a = `<circle cx="78" cy="78" r="${r}" fill="none" stroke="var(--serie-${i + 1})" stroke-width="18" stroke-dasharray="${Math.max(len - (n.length > 1 ? 2 : 0), 0.5).toFixed(1)} ${c.toFixed(1)}" stroke-dashoffset="${(-acc).toFixed(1)}" transform="rotate(-90 78 78)"><title>${esc(x.nome)}: ${x.n}</title></circle>`;
    acc += len;
    return a;
  }).join('');
  $('#rosca').innerHTML = `<svg viewBox="0 0 156 156" role="img" aria-label="Vídeos por nicho">${arcos}<text x="78" y="76" text-anchor="middle" style="font:600 26px var(--fonte-titulo);fill:var(--texto)">${total}</text><text x="78" y="96" text-anchor="middle">vídeo${total > 1 ? 's' : ''}</text></svg>` +
    `<ul class="legenda">${n.map((x, i) => `<li><i style="background:var(--serie-${i + 1})"></i>${esc(x.nome)}<b>${x.n}</b></li>`).join('')}</ul>`;
}

// ---------- medidor: espaço livre no C: ----------
function desenharMedidor(s) {
  const c = s.disco_c;
  if (!c?.conectado) { $('#medidor').innerHTML = '<p class="texto-2">Não consegui ler o disco C:.</p>'; return; }
  const livre = c.livre_gb, minimo = c.minimo_gb, escala = Math.max(150, minimo * 4);
  const R = 90, cx = 110, cy = 104;
  const arco = (de, ate) => {
    const a0 = Math.PI * (1 - de), a1 = Math.PI * (1 - ate);
    return `M${(cx + R * Math.cos(a0)).toFixed(1)},${(cy - R * Math.sin(a0)).toFixed(1)} A${R},${R} 0 0 1 ${(cx + R * Math.cos(a1)).toFixed(1)},${(cy - R * Math.sin(a1)).toFixed(1)}`;
  };
  const f = Math.max(0.005, Math.min(livre / escala, 1)), fl = minimo / escala, aL = Math.PI * (1 - fl);
  const estado = livre < minimo ? 'erro' : livre < minimo * 1.5 ? 'alerta' : 'ok';
  const cor = { erro: 'var(--erro)', alerta: 'var(--alerta)', ok: 'var(--ok)' }[estado];
  const selo = { erro: `<span class="selo erro">${icone('triangle-alert', 13)}Pouco espaço</span>`, alerta: `<span class="selo alerta">${icone('triangle-alert', 13)}Perto do limite</span>`, ok: `<span class="selo ok">${icone('check', 13)}Espaço bom</span>` }[estado];
  $('#medidor').innerHTML = `<svg viewBox="0 0 220 120" role="img" aria-label="${Math.round(livre)} GB livres no disco C; alerta abaixo de ${minimo} GB">
      <path d="${arco(0, 1)}" fill="none" stroke="var(--superficie-2)" stroke-width="16" stroke-linecap="round"/>
      <path d="${arco(0, f)}" fill="none" stroke="${cor}" stroke-width="16" stroke-linecap="round"/>
      <line x1="${cx + (R - 14) * Math.cos(aL)}" y1="${cy - (R - 14) * Math.sin(aL)}" x2="${cx + (R + 14) * Math.cos(aL)}" y2="${cy - (R + 14) * Math.sin(aL)}" stroke="var(--erro)" stroke-width="2"/>
      <text x="${cx + (R + 22) * Math.cos(aL) - 4}" y="${cy - (R + 22) * Math.sin(aL)}" text-anchor="end">${minimo}</text></svg>
    <div class="medidor-valor num">${Math.round(livre)} <small>GB livres</small></div>
    <p class="medidor-nota">${selo}<br>de ${Math.round(c.total_gb)} GB. Abaixo de ${minimo} GB a produção pode falhar; o medidor vai até ${escala} GB.</p>`;
}

function desenharSaude(s) {
  const li = (ponto, nome, valor) => `<li><span class="ponto ${ponto}"></span>${nome}<span class="valor num">${valor}</span></li>`;
  const g = s.gpu;
  $('#saude').innerHTML = [
    li(s.comfy.online ? '' : 'desl', 'ComfyUI', s.comfy.online ? 'ligado' : 'desligado'),
    g ? li(g.memoria_livre_gb < 2 ? 'alerta' : '', `Placa de vídeo (${esc(g.nome)})`, `${numero(g.memoria_livre_gb, 1)} de ${numero(g.memoria_total_gb, 1)} GB livres`) : li('desl', 'Placa de vídeo', 'não encontrada'),
    li(!s.claude.encontrado ? 'erro' : s.claude.limite ? 'alerta' : '', 'Limite do Claude', !s.claude.encontrado ? 'Claude não encontrado' : s.claude.limite ? `atingido · volta às ${hora(s.claude.volta)}` : 'disponível'),
    li(s.fila.produzindo ? 'alerta' : '', 'Fila de produção', s.fila.produzindo + s.fila.na_fila ? `${s.fila.produzindo + s.fila.na_fila} produto${s.fila.produzindo + s.fila.na_fila > 1 ? 's' : ''} · ~${s.fila.minutos} min` : 'vazia'),
    s.hd ? li(s.hd.conectado ? '' : 'desl', `HD externo (${esc(s.hd.disco.replace('\\', ''))})`, s.hd.conectado ? `${Math.round(s.hd.livre_gb)} GB livres` : 'desconectado') : '',
  ].join('');
}

async function desenharGanhos() {
  let g;
  try { g = await api('painel/ganhos'); } catch (e) { g = { disponivel: false, erro: e.message }; }
  const el = $('#ganhos');
  if (!g.disponivel) { el.innerHTML = `<p class="texto-2">${esc(g.erro)}</p>`; return; }
  el.innerHTML = `<div class="ganhos-linhas">
      <div><span>Vendas</span><b class="num">${g.vendas}</b></div>
      <div><span>Comissão ganha</span><b class="num">${reais(g.comissao)}</b></div>
      <div><span>Cliques</span><b class="num">—</b></div></div>
    ${g.por_produto.length ? `<ul class="lista-saude">${g.por_produto.slice(0, 4).map((p) => `<li>${esc(p.nome)}<span class="valor num">${p.vendas} · ${reais(p.comissao)}</span></li>`).join('')}</ul>`
      : '<p class="texto-2">Nenhuma venda pelos seus links nos últimos 30 dias. Os cliques a Shopee não informa pela API: veja no app de afiliados.</p>'}`;
  el.classList.toggle('com-dados', g.por_produto.length > 0);
}

function desenharTabela(d) {
  const celular = ehCelular();
  const linhasFila = d.fila_problemas.map((it) => `<tr>
      <td><div class="mini-prod">${it.foto ? `<img src="${esc(it.foto)}" alt="" referrerpolicy="no-referrer">` : ''}<span title="${esc(it.nome)}">${esc(it.nome)}</span></div></td>
      <td>${it.link ? `<div class="link-afiliado"><code>${esc(linkCurto(it.link))}</code><button class="botao-icone pequeno" type="button" data-copiar="${esc(it.link)}" aria-label="Copiar link" title="Copiar link">${icone('copy', 16)}</button></div>` : ''}</td>
      <td>FindFlow</td>
      <td><span class="selo ${it.estado === 'erro' ? 'erro' : 'alerta'}">${it.estado === 'erro' ? 'Não saiu' : esc(it.etapa || 'Produzindo')}</span></td>
      <td class="num texto-2">${quando(it.inicio || it.adicionado_em)}</td>
      <td class="direita">${it.estado === 'erro' ? `<button class="botao-icone pequeno" type="button" data-tentar="${it.id}" aria-label="Tentar de novo" title="Tentar de novo">${icone('rotate-ccw', 16)}</button>` : `<a class="botao-icone pequeno" href="/produzir.html" aria-label="Ver na fila" title="Ver na fila">${icone('clapperboard', 16)}</a>`}</td></tr>`);
  const linhasVideos = d.ultimos.map((v) => `<tr>
      <td><div class="mini-prod">${v.capa ? `<img src="${v.capa}" alt="">` : ''}<span title="${esc(v.produto)}">${esc(v.produto)}</span></div></td>
      <td>${v.link ? `<div class="link-afiliado"><code>${esc(linkCurto(v.link))}</code><button class="botao-icone pequeno" type="button" data-copiar="${esc(v.link)}" aria-label="Copiar link" title="Copiar link">${icone('copy', 16)}</button></div>` : ''}</td>
      <td>${esc(v.origem)}</td>
      <td><span class="selo ${v.postado_em ? '' : 'ok'}">${v.postado_em ? 'Postado' : 'Pronto'}</span></td>
      <td class="num texto-2">${quando(v.criado_em)}</td>
      <td class="direita">${celular ? '' : `<button class="botao-icone pequeno" type="button" data-abrir="${v.id}" aria-label="Abrir pasta" title="Abrir pasta" ${v.disponivel ? '' : 'disabled'}>${icone('folder-open', 16)}</button>`}<button class="botao-icone pequeno" type="button" data-post="${v.id}" aria-label="Copiar post" title="Copiar post" ${v.tem_post ? '' : 'disabled'}>${icone('clipboard-paste', 16)}</button></td></tr>`);
  const linhas = [...linhasFila, ...linhasVideos];
  $('#tabela tbody').innerHTML = linhas.length ? linhas.join('') : `<tr><td colspan="6"><div class="vazio-estado">${icone('film', 28)}<span>Nenhum vídeo ainda. Escolha produtos no Início e clique em "Gerar este".</span></div></td></tr>`;
}

async function carregar() {
  let d;
  try { d = await api(`painel?periodo=${periodo}`); } catch (e) { avisar(e.message, { erro: true }); return; }
  desenharKpis(d);
  desenharLinha(d);
  desenharRosca(d);
  desenharMedidor(d.saude);
  desenharSaude(d.saude);
  desenharTabela(d);
}

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button');
  if (!b || b.disabled) return;
  try {
    if (b.dataset.p) {
      periodo = Number(b.dataset.p);
      for (const x of $$('#periodo button')) x.setAttribute('aria-pressed', String(x === b));
      return carregar();
    }
    if (b.dataset.copiar) return copiar(b.dataset.copiar, b, 'Link copiado.');
    if (b.dataset.post) { const { texto } = await api(`videos/${b.dataset.post}/post`); return copiar(texto, b, 'Post copiado.'); }
    if (b.dataset.abrir) { await api(`videos/${b.dataset.abrir}/abrir`, { metodo: 'POST' }); return avisar('Abri a pasta do vídeo no Explorer.'); }
    if (b.dataset.tentar) { await api(`fila/${b.dataset.tentar}/tentar`, { metodo: 'POST' }); avisar('Voltou para a fila.'); return carregar(); }
  } catch (e) { avisar(e.message, { erro: true }); }
});

ouvir('fila', juntar(carregar, 1500));
ouvir('videos', juntar(carregar, 500));
setInterval(carregar, 15000);
carregar();
desenharGanhos();
