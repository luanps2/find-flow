// Aba POSTAR: vídeos de _PARA_POSTAR com prévia, copiar legenda/link, baixar e marcar como postado.
import { api, esc, avisar, copiar, $$, url, formatarHora } from '../app.js';

let alvoAtual = null;

export async function render(alvo, ctx) {
  alvoAtual = alvo;
  const { videos } = await api(`dia/${ctx.dia}/postar`);
  const postados = videos.filter((v) => v.postado_em).length;
  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Postar</h1><p>${videos.length} vídeo(s) · ${postados} postado(s) · na ordem do <span class="mono">postar.txt</span></p></div>
    </div>
    ${videos.length === 0 ? '<div class="cartao vazio"><strong>Nenhum vídeo pronto neste dia</strong>Monte os vídeos na aba <a href="#montagem">Montagem</a>.</div>' : `
    <div class="grade videos">
      ${videos.map((v, i) => {
        const src = `/api/postar/${url(ctx.dia, v.arquivo)}`;
        const capa = v.capa ? `/api/postar/${url(ctx.dia, v.capa)}` : null;
        return `
        <div class="cartao cartao-video ${v.postado_em ? 'postado' : ''}" data-i="${i}">
          <video src="${src}${capa ? '' : '#t=1'}" ${capa ? `poster="${capa}"` : ''} controls preload="metadata" playsinline></video>
          <div class="corpo">
            <strong class="mono" style="font-size:.85rem">${esc(v.arquivo)}</strong>
            <span class="fraco" style="font-size:.85rem">${esc(v.nome)}</span>
            <div class="legenda">${esc(v.legenda)}</div>
            <p class="lembrete-postar" role="note">⚠ Ative o rótulo de conteúdo gerado por IA e marque o produto ao postar</p>
            <div class="grupo-btn">
              <button class="btn secundario pequeno" data-acao="legenda">Copiar legenda</button>
              <button class="btn secundario pequeno" data-acao="link" ${v.link ? '' : 'disabled'}>Copiar link</button>
              <a class="btn secundario pequeno" href="${src}?baixar=1" download="${esc(v.arquivo)}">Baixar vídeo</a>
              ${capa ? `<a class="btn fantasma pequeno" href="${capa}?baixar=1" download="${esc(v.capa)}">Baixar capa</a>` : ''}
            </div>
            ${v.postado_em
              ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                   <span class="selo-postado">✔ Postado ${esc(formatarHora(v.postado_em))}</span>
                   <button class="btn fantasma pequeno" data-acao="desmarcar">Desfazer</button></div>`
              : '<button class="btn ok" data-acao="postado">Marcar como postado</button>'}
          </div>
        </div>`;
      }).join('')}
    </div>`}
  `;

  $$('.cartao-video', alvo).forEach((cartao) => {
    const v = videos[Number(cartao.dataset.i)];
    $$('[data-acao]', cartao).forEach((b) => b.addEventListener('click', async () => {
      const acao = b.dataset.acao;
      if (acao === 'legenda') return copiar(v.legenda, 'Legenda copiada');
      if (acao === 'link') return copiar(v.link, 'Link copiado');
      try {
        await api(`produto/${url(ctx.dia, v.produto)}/postado`, { metodo: 'POST', corpo: { versao: v.versao, postado: acao === 'postado' } });
        avisar(acao === 'postado' ? `${v.arquivo} marcado como postado` : 'Marcação desfeita', 'ok');
        render(alvo, ctx);
      } catch (e) {
        avisar(e.message, 'erro');
      }
    }));
  });
}

export function aoMudar(ctx) {
  // não recarrega no meio de um vídeo tocando
  const tocando = [...document.querySelectorAll('.cartao-video video')].some((v) => !v.paused);
  if (alvoAtual && ctx.aba === 'postar' && !tocando) render(alvoAtual, ctx);
}
