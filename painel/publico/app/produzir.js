// Tela Produzir: a fila, com o progresso de cada produto em linguagem humana; cancelar, mudar a ordem e tentar de novo.
import { montarMoldura } from './moldura.js';
import { $, api, esc, icone, avisar, copiar, linkCurto, ouvir, juntar, minutosTexto, quando } from './comum.js';

montarMoldura();

const PASSOS = [['Roteiro', 0.1], ['Imagens', 0.5], ['Animação', 0.85], ['Edição', 1], ['Pronto', 1.01]];
function passoAtual(it) {
  if (it.estado === 'pronto') return PASSOS.length - 1;
  const p = it.progresso ?? 0;
  return Math.max(0, PASSOS.findIndex(([, ate]) => p < ate));
}

const SELO = {
  na_fila: ['', 'Na fila'], produzindo: ['alerta', 'Produzindo'], pronto: ['ok', 'Pronto'], erro: ['erro', 'Não saiu'], cancelado: ['', 'Cancelado'],
};

function htmlItem(it, posicao, totalNaFila) {
  const [cls, rotulo] = SELO[it.estado] ?? ['', it.estado];
  const atual = passoAtual(it);
  const passos = it.estado === 'produzindo' || it.estado === 'pronto'
    ? `<ol class="passos" aria-label="Etapas">${PASSOS.map(([n], i) => `<li class="${i < atual || it.estado === 'pronto' ? 'feito' : i === atual ? 'atual' : ''}">${n}</li>`).join('')}</ol>` : '';
  const prog = it.estado === 'produzindo'
    ? `<div class="barra-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((it.progresso ?? 0) * 100)}"><span style="width:${Math.max(3, Math.round((it.progresso ?? 0) * 100))}%"></span></div>` : '';
  let acoes = '';
  if (it.estado === 'na_fila') {
    acoes = `<button class="botao-icone pequeno contorno" type="button" data-mover="topo" data-id="${it.id}" aria-label="Passar para o começo" title="Passar para o começo" ${posicao === 0 ? 'disabled' : ''}>${icone('arrow-up-to-line', 16)}</button>
      <button class="botao-icone pequeno contorno" type="button" data-mover="subir" data-id="${it.id}" aria-label="Subir" title="Subir" ${posicao === 0 ? 'disabled' : ''}>${icone('arrow-up', 16)}</button>
      <button class="botao-icone pequeno contorno" type="button" data-mover="descer" data-id="${it.id}" aria-label="Descer" title="Descer" ${posicao === totalNaFila - 1 ? 'disabled' : ''}>${icone('arrow-down', 16)}</button>
      <button class="botao pequeno" type="button" data-cancelar="${it.id}">${icone('x', 16)}Cancelar</button>`;
  } else if (it.estado === 'produzindo') {
    acoes = `<button class="botao pequeno" type="button" data-cancelar="${it.id}" ${it.etapa === 'Cancelando…' ? 'disabled' : ''}>${icone('x', 16)}Cancelar</button>`;
  } else if (it.estado === 'erro' || it.estado === 'cancelado') {
    acoes = `<button class="botao pequeno" type="button" data-tentar="${it.id}">${icone('rotate-ccw', 16)}Tentar de novo</button>
      <button class="botao-icone pequeno contorno" type="button" data-remover="${it.id}" aria-label="Tirar da lista" title="Tirar da lista">${icone('trash-2', 16)}</button>`;
  } else if (it.estado === 'pronto') {
    acoes = `<a class="botao pequeno primario" href="/videos.html">${icone('film', 16)}Ver nos Meus vídeos</a>
      <button class="botao-icone pequeno contorno" type="button" data-remover="${it.id}" aria-label="Tirar da lista" title="Tirar da lista">${icone('trash-2', 16)}</button>`;
  }
  const detalhe = it.estado === 'erro' ? `<p class="fila-erro">${esc(it.erro || 'O vídeo não saiu.')}</p>`
    : it.estado === 'pronto' ? `<p class="texto-2 fila-etapa">Pronto ${quando(it.fim).toLowerCase()} · ${it.videos?.length ?? 1} vídeo${(it.videos?.length ?? 1) > 1 ? 's' : ''}</p>`
    : `<p class="fila-etapa">${esc(it.etapa || rotulo)}${it.estado === 'produzindo' ? `<span class="num texto-2"> · ${Math.round((it.progresso ?? 0) * 100)}%</span>` : ''}</p>`;
  return `<li class="cartao fila-item ${it.estado}">
    ${it.foto ? `<img class="fila-foto" src="${esc(it.foto)}" alt="" referrerpolicy="no-referrer">` : '<span class="fila-foto"></span>'}
    <div class="fila-info">
      <div class="fila-topo"><span class="selo ${cls}">${it.estado === 'na_fila' ? `${posicao + 1}º na fila` : rotulo}</span><span class="fila-nome" title="${esc(it.nome)}">${esc(it.nome)}</span></div>
      ${detalhe}
      ${passos}${prog}
      ${it.link ? `<div class="link-afiliado"><code>${esc(linkCurto(it.link))}</code><button class="botao-icone pequeno" type="button" data-copiar="${esc(it.link)}" aria-label="Copiar link" title="Copiar link">${icone('copy', 16)}</button></div>` : ''}
    </div>
    <div class="fila-acoes">${acoes}</div>
  </li>`;
}

async function carregar() {
  let f;
  try { f = await api('fila'); } catch (e) { $('#fila').innerHTML = `<li class="vazio-estado">${esc(e.message)}</li>`; return; }
  const ordem = { produzindo: 0, na_fila: 1, erro: 2, cancelado: 3, pronto: 4 };
  const itens = [...f.itens].map((x, i) => ({ ...x, i })).sort((a, b) => (ordem[a.estado] - ordem[b.estado]) || (a.estado === 'pronto' ? String(b.fim).localeCompare(String(a.fim)) : a.i - b.i));
  const naFila = itens.filter((x) => x.estado === 'na_fila');
  const produzindo = itens.find((x) => x.estado === 'produzindo');
  $('#fila').innerHTML = itens.length
    ? itens.map((it) => htmlItem(it, naFila.indexOf(it), naFila.length)).join('')
    : `<li class="vazio-estado">${icone('clapperboard', 32)}<b>Nada na fila</b><span>No Início, clique em "Gerar este" num produto ou marque vários e clique em "Gerar selecionados".</span><a class="botao primario" href="/">${icone('house', 16)}Ir para o Início</a></li>`;
  const resto = naFila.length + (produzindo ? 1 : 0);
  $('#resumo').textContent = resto
    ? `${resto} produto${resto > 1 ? 's' : ''} para fazer · ${minutosTexto(f.minutos_restantes)} (um por vez, ~${f.minutos_por_produto} min cada).`
    : 'Os vídeos são feitos um por vez, na ordem da fila.';
  $('#limpar').hidden = !itens.some((x) => ['pronto', 'cancelado'].includes(x.estado));
}

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button');
  if (!b || b.disabled) return;
  try {
    if (b.dataset.copiar) return copiar(b.dataset.copiar, b, 'Link copiado.');
    if (b.dataset.mover) await api(`fila/${b.dataset.id}/mover`, { metodo: 'POST', corpo: { para: b.dataset.mover } });
    if (b.dataset.cancelar) { await api(`fila/${b.dataset.cancelar}/cancelar`, { metodo: 'POST' }); avisar('Cancelado. Se já estava produzindo, para ao fim da etapa atual.'); }
    if (b.dataset.tentar) { await api(`fila/${b.dataset.tentar}/tentar`, { metodo: 'POST' }); avisar('Voltou para a fila.'); }
    if (b.dataset.remover) await api(`fila/${b.dataset.remover}`, { metodo: 'DELETE' });
    if (b.id === 'limpar') await api('fila/limpar', { metodo: 'POST' });
  } catch (e) { avisar(e.message, { erro: true }); }
  carregar();
});

ouvir('fila', juntar(carregar, 300));
setInterval(carregar, 10000);
carregar();
