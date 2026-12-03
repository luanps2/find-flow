// Tela Início (vitrine): destaque, nichos, grade de produtos com seleção, "Gerar este", links e a busca de novidades.
import { montarMoldura } from './moldura.js';
import { $, $$, api, esc, icone, trocarIcones, avisar, copiar, reais, linkCurto, anelPotencial, ouvir, juntar, quando, hora } from './comum.js';

montarMoldura();

let dados = null;
let nicho = '';
const selecionados = new Set();
const ehNovo = (p) => p.novo_dias != null;
const poucasVendas = (p) => p.vendas < 30;
const lancado = (p) => (p.novo_dias != null ? `lançado há ${p.novo_dias <= 1 ? '1 dia' : `${p.novo_dias} dias`}` : '');
const abrirNoShoVideo = (p) => `/shovideo.html?link=${encodeURIComponent(p.link || p.link_produto || '')}`;

function htmlHero(h) {
  return `<div class="hero-texto">
      <p class="hero-sobre">${icone('badge-check', 16)}Novidades de lojas oficiais</p>
      <h1 id="t-hero">${esc(h.nome)}</h1>
      <p class="hero-loja">${[esc(h.loja), lancado(h), `${h.vendas} ${h.vendas === 1 ? 'venda' : 'vendas'} até agora`].filter(Boolean).join(' · ')}</p>
      <dl class="hero-numeros">
        <div><dt>Preço</dt><dd class="num">${reais(h.preco)}</dd></div>
        <div><dt>Sua comissão</dt><dd class="num">${reais(h.comissao_rs)} <small>${h.comissao_pct}%</small></dd></div>
        ${h.nota ? `<div><dt>Nota</dt><dd class="num">${String(h.nota).replace('.', ',')}</dd></div>` : ''}
      </dl>
      <div class="hero-acoes">
        <button class="botao primario grande" type="button" data-gerar="${h.id}" ${h.fila ? 'disabled' : ''}>${icone('clapperboard')}${h.fila ? 'Na fila' : 'Gerar vídeo'}</button>
        <a class="botao grande hero-sec" href="${abrirNoShoVideo(h)}">${icone('smartphone')}Abrir no ShoVideo</a>
      </div>
      <div class="link-afiliado hero-link">${icone('link', 16)}${h.link ? `<code>${esc(linkCurto(h.link))}</code><button class="botao pequeno hero-sec" type="button" data-copiar="${esc(h.link)}">${icone('copy', 16)}<span>Copiar link</span></button>` : '<code>gerando o seu link…</code>'}</div>
    </div>
    <div class="hero-foto">
      ${h.foto ? `<img src="${esc(h.foto)}" alt="${esc(h.nome)}" referrerpolicy="no-referrer">` : ''}
      ${h.potencial != null ? `<div class="hero-potencial">${anelPotencial(h.potencial, 64)}<span>${h.novo_dias != null ? "Maior potencial<br>entre os lançamentos" : "Maior potencial<br>da última busca"}</span></div>` : ''}
    </div>`;
}

function htmlCard(p) {
  const sel = selecionados.has(p.id);
  const selos = `${ehNovo(p) ? '<span class="selo novo selo-flutuante">Novo</span>' : ''}${poucasVendas(p) ? '<span class="selo selo-flutuante">Poucas vendas</span>' : ''}${p.origem === 'link' ? '<span class="selo selo-flutuante">Adicionado por você</span>' : ''}`;
  const meta = [`${p.vendas} ${p.vendas === 1 ? 'venda' : 'vendas'}`, lancado(p)].filter(Boolean).join(' · ');
  const botaoGerar = p.fila
    ? `<button class="botao pequeno" type="button" disabled>${icone('clock', 16)}${p.fila === 'produzindo' ? 'Produzindo' : 'Na fila'}</button>`
    : `<button class="botao primario pequeno" type="button" data-gerar="${p.id}">Gerar este</button>`;
  return `<article class="produto${sel ? ' selecionado' : ''}" data-id="${p.id}">
    <div class="produto-foto">${p.foto ? `<img src="${esc(p.foto)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <label class="produto-marcar"><span class="sr">Selecionar ${esc(p.nome)}</span><input type="checkbox" class="marcar" data-sel="${p.id}"${sel ? ' checked' : ''}${p.fila ? ' disabled' : ''}></label>
      <div class="selos produto-selos">${selos}</div></div>
    <div class="produto-corpo">
      <p class="produto-loja">${p.oficial ? `<span class="selo oficial" title="Loja oficial">${icone('badge-check', 13)}<span>Loja oficial</span></span>` : ''}<span>${esc(p.loja)}</span></p>
      <h3 class="produto-nome" title="${esc(p.nome)}">${esc(p.nome)}</h3>
      <p class="produto-meta num">${meta}</p>
      <div class="produto-preco"><span class="num">${reais(p.preco)}</span>${anelPotencial(p.potencial, 36)}</div>
      <p class="produto-ganho num">${p.comissao_rs ? `Comissão <b>${reais(p.comissao_rs)}</b> · ${p.comissao_pct}%` : 'Comissão: a Shopee não informou'}</p>
      <div class="link-afiliado">${p.link ? `<code>${esc(linkCurto(p.link))}</code><button class="botao-icone pequeno" type="button" aria-label="Copiar link" title="Copiar link" data-copiar="${esc(p.link)}">${icone('copy', 16)}</button>` : '<code class="texto-2">gerando o seu link…</code>'}</div>
      <div class="produto-acoes">
        ${botaoGerar}
        <a class="botao-icone pequeno contorno" href="${abrirNoShoVideo(p)}" aria-label="Abrir no ShoVideo" title="Abrir no ShoVideo">${icone('smartphone', 16)}</a>
        ${p.link_produto ? `<a class="botao-icone pequeno contorno" href="${esc(p.link_produto)}" target="_blank" rel="noopener" aria-label="Ver na Shopee" title="Ver na Shopee">${icone('external-link', 16)}</a>` : ''}
        <button class="botao-icone pequeno contorno" type="button" data-ignorar="${p.id}" aria-label="Ignorar" title="Ignorar (não aparece mais)">${icone('eye-off', 16)}</button>
      </div>
    </div></article>`;
}

function filtrar(lista) {
  const [min, max] = ($('#faixa').value || '-').split('-').map((x) => (x === '' ? null : Number(x)));
  let l = lista.filter((p) => (!nicho || p.nicho === nicho) && (min == null || p.preco >= min) && (max == null || p.preco <= max));
  const ordem = $('#ordem').value;
  const por = {
    potencial: (a, b) => (b.potencial ?? -1) - (a.potencial ?? -1),
    novo: (a, b) => (a.novo_dias ?? 999) - (b.novo_dias ?? 999) || (b.potencial ?? 0) - (a.potencial ?? 0),
    comissao: (a, b) => b.comissao_rs - a.comissao_rs,
    vendas: (a, b) => a.vendas - b.vendas || (b.potencial ?? 0) - (a.potencial ?? 0),
  }[ordem];
  l = [...l].sort(por);
  return l;
}

function desenharGrade() {
  const lista = filtrar(dados.produtos.filter((p) => p.id !== dados.destaque?.id || nicho));
  const grade = $('#grade');
  grade.innerHTML = lista.length ? lista.map(htmlCard).join('')
    : `<div class="vazio-estado" style="grid-column:1/-1">${icone('scan-search', 32)}<b>${dados.produtos.length ? 'Nenhum produto com esses filtros' : 'Ainda não há produtos na vitrine'}</b><span>${dados.produtos.length ? 'Mude o nicho ou a faixa de preço.' : 'Clique em "Buscar novidades agora" ou adicione um produto pelo link.'}</span></div>`;
  desenharSelecao();
}

function desenharSelecao() {
  const n = selecionados.size;
  $('#barra-selecao').hidden = !n;
  document.body.classList.toggle('com-selecao', n > 0);
  $('#n-sel').textContent = n;
  $('#gerar-sel span').textContent = `Gerar selecionados (${n})`;
}

function desenharFaixa() {
  const b = dados.busca;
  const t = b.em
    ? `Última busca ${quando(b.em).replace(/^Hoje/, 'hoje').replace(/^Ontem/, 'ontem').replace(', ', ' às ')}: ${b.total} produtos de lojas oficiais${b.resumo ? `, ${(b.resumo.novos_feed ?? 0) + (b.resumo.novos_releitura ?? 0)} lançamentos novos` : ''}.`
    : 'Ainda não houve nenhuma busca.';
  $('#faixa-texto').textContent = `${t} Para buscar sozinho toda noite, ligue o agendamento nas Configurações.`;
}

function desenharBusca(e) {
  const rodando = !!e?.rodando;
  $('#busca-andamento').hidden = !rodando;
  for (const b of [$('#buscar'), $('#buscar2')]) b.disabled = rodando;
  if (rodando) {
    $('#busca-texto').textContent = e.texto || 'Buscando novidades';
    $('#busca-pct').textContent = `${Math.round((e.progresso ?? 0) * 100)}% · até ${hora(e.prazo)}`;
    $('#busca-barra').style.width = `${Math.max(2, Math.round((e.progresso ?? 0) * 100))}%`;
  }
  const erro = $('#erro-topo');
  erro.hidden = !e?.erro;
  if (e?.erro) erro.textContent = `${e.erro} Tente de novo.`;
}

async function carregar() {
  try {
    dados = await api('vitrine');
  } catch (e) {
    $('#grade').innerHTML = `<div class="vazio-estado" style="grid-column:1/-1">${icone('triangle-alert', 32)}<b>Não consegui ler a vitrine</b><span>${esc(e.message)}</span></div>`;
    return;
  }
  for (const id of [...selecionados]) if (!dados.produtos.some((p) => p.id === id && !p.fila)) selecionados.delete(id);
  const hero = $('#hero');
  hero.hidden = !dados.destaque;
  if (dados.destaque) hero.innerHTML = htmlHero(dados.destaque);
  const total = dados.produtos.length;
  $('#nichos').innerHTML = [`<button class="chip" type="button" data-nicho="" aria-pressed="${!nicho}">Todos <span class="n">${total}</span></button>`,
    ...dados.nichos.map((n) => `<button class="chip" type="button" data-nicho="${esc(n.id)}" aria-pressed="${nicho === n.id}">${esc(n.nome)} <span class="n">${n.n}</span></button>`)].join('');
  desenharGrade();
  desenharFaixa();
  desenharBusca(dados.busca_estado);
}

// ---------- ações ----------
async function gerar(ids) {
  try {
    const r = await api('fila', { metodo: 'POST', corpo: { ids } });
    for (const id of ids) selecionados.delete(id);
    avisar(`${r.adicionados} produto${r.adicionados > 1 ? 's' : ''} na fila de produção.`, { acao: { texto: 'Ver fila', fn: () => { location.href = '/produzir.html'; } } });
  } catch (e) { avisar(e.message, { erro: true }); }
  carregar();
}

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button, [data-nicho]');
  if (!b || b.disabled) return;
  if (b.dataset.nicho != null && b.classList.contains('chip')) { nicho = b.dataset.nicho; carregar(); return; }
  if (b.dataset.copiar) { copiar(b.dataset.copiar, b, 'Link copiado.'); return; }
  if (b.dataset.gerar) { gerar([b.dataset.gerar]); return; }
  if (b.dataset.ignorar) {
    const id = b.dataset.ignorar;
    try {
      await api(`vitrine/${id}/ignorar`, { metodo: 'POST' });
      selecionados.delete(id);
      avisar('Produto ignorado. Ele não aparece mais.', { acao: { texto: 'Desfazer', fn: async () => { await api(`vitrine/${id}/voltar`, { metodo: 'POST' }); carregar(); } } });
      carregar();
    } catch (e) { avisar(e.message, { erro: true }); }
  }
});
document.addEventListener('change', (ev) => {
  const c = ev.target.closest('[data-sel]');
  if (c) {
    if (c.checked) selecionados.add(c.dataset.sel); else selecionados.delete(c.dataset.sel);
    c.closest('.produto')?.classList.toggle('selecionado', c.checked);
    desenharSelecao();
    return;
  }
  if (ev.target.id === 'ordem' || ev.target.id === 'faixa') desenharGrade();
});
$('#limpar-sel').addEventListener('click', () => { selecionados.clear(); desenharGrade(); });
$('#gerar-sel').addEventListener('click', () => gerar([...selecionados]));

$('#form-link').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const botao = $('#adicionar');
  const texto = $('#por-link').value.trim();
  if (!texto) { $('#por-link').focus(); return; }
  botao.disabled = true;
  botao.textContent = 'Lendo o produto…';
  try {
    const r = await api('vitrine/links', { metodo: 'POST', corpo: { texto } });
    if (r.adicionados) { $('#por-link').value = ''; avisar(`${r.adicionados} produto${r.adicionados > 1 ? 's' : ''} na vitrine.`); }
    if (r.erros?.length) avisar(r.erros[0], { erro: true });
    carregar();
  } catch (e) { avisar(e.message, { erro: true }); }
  botao.disabled = false;
  botao.textContent = 'Adicionar';
});

async function buscar() {
  try {
    desenharBusca(await api('busca', { metodo: 'POST' }));
  } catch (e) { avisar(e.message, { erro: true }); }
}
$('#buscar').addEventListener('click', buscar);
$('#buscar2').addEventListener('click', buscar);

ouvir('vitrine', juntar(carregar, 500));
ouvir('fila', juntar(carregar, 800));
ouvir('busca', (e) => desenharBusca(e));
setInterval(async () => { if (!$('#busca-andamento').hidden) desenharBusca(await api('busca').catch(() => null)); }, 5000);
trocarIcones(document);
carregar();
