// LinkClip · Meus vídeos: lista com data/hora e as ações Salvar, Compartilhar, Abrir, Apagar, Copiar link e Copiar post.
import { montarMoldura } from './moldura.js';
import { $, api, esc, icone, avisar, copiar, linkCurto, quando, ouvir, juntar } from './comum.js';

montarMoldura();
let videos = [];
let paraApagar = null;

function htmlItem(v) {
  return `<article class="cartao sv-item" data-id="${v.id}">
    ${v.capa ? `<img src="${v.capa}" alt="">` : '<span class="sv-sem-capa"></span>'}
    <div class="sv-item-info">
      <span class="nome" title="${esc(v.produto)}">${esc(v.produto)}</span>
      <span class="quando num">${quando(v.criado_em)} · versão ${v.versao.replace('v', '')}${v.postado_em ? ' · postado' : ''}</span>
      ${v.link ? `<div class="link-afiliado"><code>${esc(linkCurto(v.link))}</code><button class="botao-icone pequeno" type="button" data-copiar="${esc(v.link)}" aria-label="Copiar link" title="Copiar link">${icone('copy', 16)}</button></div>` : ''}
    </div>
    <div class="sv-item-acoes">
      ${v.arquivo ? `<a class="botao pequeno" href="${v.arquivo}?baixar=1">${icone('download', 16)}Salvar na galeria</a>` : `<button class="botao pequeno" type="button" disabled>${icone('download', 16)}No HD externo</button>`}
      <button class="botao pequeno" type="button" data-compartilhar="${v.id}" ${v.arquivo ? '' : 'disabled'}>${icone('share-2', 16)}Compartilhar</button>
      <button class="botao pequeno" type="button" data-post="${v.id}" ${v.tem_post ? '' : 'disabled'}>${icone('clipboard-paste', 16)}Copiar post</button>
      <button class="botao-icone pequeno contorno" type="button" data-abrir="${v.id}" aria-label="Abrir" title="Abrir" ${v.arquivo ? '' : 'disabled'}>${icone('play', 16)}</button>
      <button class="botao-icone pequeno contorno" type="button" data-apagar="${v.id}" aria-label="Apagar" title="Apagar">${icone('trash-2', 16)}</button>
    </div></article>`;
}

async function carregar() {
  try { videos = (await api('videos')).videos.filter((v) => v.origem === 'LinkClip'); } catch (e) { $('#lista').innerHTML = `<p class="aviso-erro">${esc(e.message)}</p>`; return; }
  $('#lista').innerHTML = videos.length ? videos.map(htmlItem).join('')
    : `<div class="vazio-estado">${icone('film', 32)}<b>Nenhum vídeo ainda</b><span>Cole o link de um produto e gere os seus primeiros vídeos.</span><a class="botao primario" href="/linkclip.html">${icone('plus', 16)}Criar novo</a></div>`;
}

/** Compartilhar: no celular, o menu do sistema com o arquivo; no computador, abre a pasta do vídeo. */
async function compartilhar(v, botao) {
  try {
    if (navigator.canShare) {
      const blob = await (await fetch(v.arquivo)).blob();
      const arquivo = new File([blob], `${v.produto.slice(0, 40)}.mp4`, { type: 'video/mp4' });
      if (navigator.canShare({ files: [arquivo] })) {
        const { texto } = await api(`videos/${v.id}/post`);
        await navigator.share({ files: [arquivo], text: texto });
        return;
      }
    }
  } catch (e) { if (e.name === 'AbortError') return; }
  await api(`videos/${v.id}/abrir`, { metodo: 'POST' });
  avisar('Abri a pasta do vídeo: arraste o arquivo para o app ou para o WhatsApp.');
  botao?.blur();
}

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button');
  if (!b || b.disabled) return;
  const v = videos.find((x) => x.id === (b.dataset.compartilhar || b.dataset.post || b.dataset.abrir || b.dataset.apagar));
  try {
    if (b.dataset.copiar) return copiar(b.dataset.copiar, b, 'Link copiado.');
    if (b.dataset.post) { const { texto } = await api(`videos/${v.id}/post`); return copiar(texto, b, 'Post copiado. Cole no app junto com o vídeo.'); }
    if (b.dataset.compartilhar) return compartilhar(v, b);
    if (b.dataset.abrir) { $('#video').src = v.arquivo; $('#player').showModal(); $('#video').play().catch(() => {}); return; }
    if (b.dataset.apagar) { paraApagar = v.id; return $('#confirmar').showModal(); }
    if (b.id === 'sim-apagar') { $('#confirmar').close(); await api(`videos/${paraApagar}`, { metodo: 'DELETE' }); avisar('Vídeo apagado.'); return carregar(); }
    if (b.id === 'nao-apagar') return $('#confirmar').close();
    if (b.id === 'fechar-player') { $('#video').pause(); $('#player').close(); }
  } catch (e) { avisar(e.message, { erro: true }); }
});
$('#player').addEventListener('close', () => { $('#video').pause(); $('#video').removeAttribute('src'); });
ouvir('videos', juntar(carregar, 400));
carregar();
