// Tela Meus vídeos: todos os vídeos prontos (FindFlow e ShoVideo), com filtros e as ações de postar.
import { montarMoldura } from './moldura.js';
import { $, $$, api, esc, icone, avisar, copiar, linkCurto, ouvir, juntar, quando, ehCelular } from './comum.js';

montarMoldura();

let videos = [];
let situacao = 'nao';
const origemUrl = new URLSearchParams(location.search).get('origem');
if (origemUrl) $('#origem').value = origemUrl;

const diaDe = (iso) => new Date(iso).toDateString();
function noPeriodo(v, dias) {
  if (dias === '') return true;
  const d = new Date(v.criado_em);
  if (dias === '0') return diaDe(v.criado_em) === new Date().toDateString();
  return Date.now() - d.getTime() <= Number(dias) * 86400000;
}

function htmlVideo(v) {
  const celular = ehCelular();
  const indisponivel = !v.disponivel;
  return `<article class="video${v.postado_em ? ' postado' : ''}" data-id="${v.id}">
    <div class="video-capa">${v.capa ? `<img src="${v.capa}" alt="" loading="lazy">` : `<div class="video-sem-capa">${icone('hard-drive', 24)}<span>${indisponivel ? 'No HD externo' : 'Sem capa'}</span></div>`}
      <div class="video-topo"><span class="selo selo-flutuante">${esc(v.origem)}</span>${v.postado_em ? `<span class="selo ok selo-flutuante">${icone('check', 13)}Postado</span>` : ''}</div>
      ${v.arquivo ? `<button class="video-play" type="button" data-play="${v.id}" aria-label="Assistir"><span>${icone('play', 24)}</span></button>` : ''}
      ${v.duracao ? `<span class="video-dur">${Math.round(v.duracao)} s</span>` : ''}</div>
    <div class="video-corpo">
      <p class="video-nome" title="${esc(v.produto)}">${esc(v.produto)}</p>
      <p class="video-quando num">${quando(v.criado_em)}${v.versao ? ` · versão ${v.versao.replace('v', '')}` : ''}${indisponivel ? ' · HD externo desconectado' : ''}</p>
      ${v.link ? `<div class="link-afiliado"><code>${esc(linkCurto(v.link))}</code><button class="botao-icone pequeno" type="button" aria-label="Copiar link" title="Copiar link" data-copiar="${esc(v.link)}">${icone('copy', 16)}</button></div>` : ''}
      <div class="video-acoes">
        <button class="botao pequeno" type="button" data-post="${v.id}" ${v.tem_post ? '' : 'disabled'}>${icone('clipboard-paste', 16)}<span>Copiar post</span></button>
        ${celular ? '' : `<button class="botao-icone pequeno contorno" type="button" data-abrir="${v.id}" aria-label="Abrir pasta" title="Abrir pasta" ${indisponivel ? 'disabled' : ''}>${icone('folder-open', 16)}</button>`}
        ${v.arquivo ? `<a class="botao-icone pequeno contorno" href="${v.arquivo}?baixar=1" aria-label="Baixar" title="Baixar">${icone('download', 16)}</a>` : `<button class="botao-icone pequeno contorno" type="button" disabled aria-label="Baixar">${icone('download', 16)}</button>`}
      </div>
      <div class="video-acoes">
        ${v.postado_em
          ? `<button class="botao pequeno fantasma" type="button" data-postado="${v.id}" data-valor="0">${icone('rotate-ccw', 16)}<span>Desmarcar postado</span></button>`
          : `<button class="botao pequeno" type="button" data-postado="${v.id}" data-valor="1">${icone('circle-check', 16)}<span>Marcar como postado</span></button>`}
        <button class="botao-icone pequeno contorno" type="button" data-apagar="${v.id}" aria-label="Apagar" title="Apagar">${icone('trash-2', 16)}</button>
      </div>
    </div></article>`;
}

function desenhar() {
  const origem = $('#origem').value, nicho = $('#nicho').value, dias = $('#data').value;
  const base = videos.filter((v) => (!origem || v.origem === origem) && (!nicho || v.nicho_nome === nicho) && noPeriodo(v, dias));
  $('#n-nao').textContent = base.filter((v) => !v.postado_em).length;
  $('#n-sim').textContent = base.filter((v) => v.postado_em).length;
  const lista = base.filter((v) => situacao === 'todos' || (situacao === 'sim') === !!v.postado_em);
  $('#grade').innerHTML = lista.length ? lista.map(htmlVideo).join('')
    : `<div class="vazio-estado" style="grid-column:1/-1">${icone('film', 32)}<b>${videos.length ? 'Nenhum vídeo com esses filtros' : 'Nenhum vídeo ainda'}</b><span>${videos.length ? (situacao === 'nao' ? 'Tudo postado por aqui. Veja os postados ou mude os filtros.' : 'Mude os filtros.') : 'Os vídeos aparecem aqui quando ficam prontos. Comece pelo Início.'}</span>${videos.length ? '' : `<a class="botao primario" href="/">${icone('house', 16)}Ir para o Início</a>`}</div>`;
}

async function carregar() {
  try {
    videos = (await api('videos')).videos;
  } catch (e) {
    $('#grade').innerHTML = `<div class="vazio-estado" style="grid-column:1/-1">${icone('triangle-alert', 32)}<b>Não consegui ler os vídeos</b><span>${esc(e.message)}</span></div>`;
    return;
  }
  const nichos = [...new Set(videos.map((v) => v.nicho_nome).filter(Boolean))].sort();
  const atual = $('#nicho').value;
  $('#nicho').innerHTML = `<option value="">Todos os nichos</option>${nichos.map((n) => `<option${n === atual ? ' selected' : ''}>${esc(n)}</option>`).join('')}`;
  desenhar();
}

let paraApagar = null;
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button');
  if (!b || b.disabled) return;
  try {
    if (b.dataset.sit) {
      situacao = b.dataset.sit;
      for (const x of $$('#situacao button')) x.setAttribute('aria-pressed', String(x === b));
      return desenhar();
    }
    if (b.dataset.copiar) return copiar(b.dataset.copiar, b, 'Link copiado.');
    if (b.dataset.post) {
      const { texto } = await api(`videos/${b.dataset.post}/post`);
      return copiar(texto, b, 'Post copiado. Cole no app junto com o vídeo.');
    }
    if (b.dataset.abrir) { await api(`videos/${b.dataset.abrir}/abrir`, { metodo: 'POST' }); return avisar('Abri a pasta do vídeo no Explorer.'); }
    if (b.dataset.postado) {
      await api(`videos/${b.dataset.postado}/postado`, { metodo: 'POST', corpo: { postado: b.dataset.valor === '1' } });
      avisar(b.dataset.valor === '1' ? 'Marcado como postado.' : 'Voltou para os não postados.');
      return carregar();
    }
    if (b.dataset.apagar) { paraApagar = b.dataset.apagar; return $('#confirmar').showModal(); }
    if (b.id === 'sim-apagar') {
      $('#confirmar').close();
      await api(`videos/${paraApagar}`, { metodo: 'DELETE' });
      avisar('Vídeo apagado.');
      return carregar();
    }
    if (b.id === 'nao-apagar') return $('#confirmar').close();
    if (b.dataset.play) {
      const v = videos.find((x) => x.id === b.dataset.play);
      $('#video').src = v.arquivo;
      $('#player').showModal();
      $('#video').play().catch(() => {});
      return;
    }
    if (b.id === 'fechar-player') { $('#video').pause(); $('#player').close(); }
  } catch (e) { avisar(e.message, { erro: true }); }
});
$('#player').addEventListener('close', () => { $('#video').pause(); $('#video').removeAttribute('src'); });
for (const id of ['#origem', '#nicho', '#data']) $(id).addEventListener('change', desenhar);

// passar o mouse na capa: o vídeo toca em silêncio (desktop)
document.addEventListener('mouseover', (ev) => {
  const capa = ev.target.closest('.video-capa');
  if (!capa || capa.querySelector('video') || ehCelular()) return;
  const v = videos.find((x) => x.id === capa.closest('.video')?.dataset.id);
  if (!v?.arquivo) return;
  const el = document.createElement('video');
  Object.assign(el, { src: v.arquivo, muted: true, autoplay: true, loop: true, playsInline: true });
  el.className = 'video-previa';
  capa.append(el);
  capa.addEventListener('mouseleave', () => el.remove(), { once: true });
});

ouvir('videos', juntar(carregar, 300));
ouvir('fila', juntar(carregar, 1500));
carregar();
