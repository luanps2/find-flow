// Aba MATERIAL: por produto — copiar prompts, arrastar e soltar fotos/modelo/clipe, miniaturas.
import { api, esc, avisar, copiar, $, $$, url, classeEtapa } from '../app.js';

const ZONAS = [
  { sub: 'fotos', titulo: 'Fotos do produto', aceita: '.jpg,.jpeg,.png,.webp', multiplo: true, dica: 'Arraste fotos aqui<br>ou clique para escolher<br><small>jpg, png, webp</small>' },
  { sub: 'modelo', titulo: 'Imagem da modelo', aceita: '.jpg,.jpeg,.png,.webp', multiplo: false, dica: 'Arraste a imagem da modelo<br><small>jpg, png, webp</small>' },
  { sub: 'clipes', titulo: 'Clipe (gancho)', aceita: '.mp4', multiplo: false, dica: 'Arraste o clipe do Flow<br><small>mp4</small>' },
];
const EXT_OK = { fotos: /\.(jpe?g|png|webp)$/i, modelo: /\.(jpe?g|png|webp)$/i, clipes: /\.mp4$/i };

let alvoAtual = null;
let enviando = 0; // uploads em andamento (evita recarregar a tela no meio)

function miniatura(ctx, pasta, sub, arq) {
  const src = `/api/arquivo/${url(ctx.dia, pasta, sub, arq.nome)}`;
  const midia = sub === 'clipes'
    ? `<video src="${src}#t=0.5" preload="metadata" muted playsinline></video>`
    : `<img src="${src}" alt="${esc(arq.nome)}" loading="lazy">`;
  return `<div class="mini" title="${esc(arq.nome)}">${midia}
    <span class="nome-mini">${esc(arq.nome)}</span>
    <button data-remover="${esc(arq.nome)}" data-sub="${sub}" aria-label="Remover ${esc(arq.nome)}">✕</button></div>`;
}

function htmlCartao(ctx, p, m) {
  const pr = m.prompts;
  return `
    <h3>
      <span class="mono fraco">${esc(p.numero)}</span> ${esc(p.nome)}
      <span class="etapa ${classeEtapa(p.rotulo)}" style="margin-left:auto">${esc(p.rotulo)}</span>
    </h3>
    <div class="grupo-btn">
      <button class="btn secundario pequeno" data-copiar="modelo" ${pr.modelo ? '' : 'disabled'} title="${pr.modelo ? esc(pr.modelo) : 'Sem prompts.md — gere os roteiros primeiro'}">Copiar prompt da modelo</button>
      <button class="btn secundario pequeno" data-copiar="clipe" ${pr.clipe ? '' : 'disabled'} title="${pr.clipe ? esc(pr.clipe) : 'Sem prompts.md — gere os roteiros primeiro'}">Copiar prompt do clipe</button>
      ${pr.existe ? '' : `<span class="fraco" style="font-size:.8rem;align-self:center">${p.tem_roteiro ? 'este produto não tem prompts.md' : 'sem prompts.md — gere os roteiros primeiro'}</span>`}
    </div>
    <div class="zonas">
      ${ZONAS.map((z) => `
        <div class="zona" data-zona="${z.sub}">
          <div class="titulo-zona"><span>${z.titulo}</span><span class="fraco">${m.arquivos[z.sub].length}</span></div>
          <div class="miniaturas">${m.arquivos[z.sub].map((a) => miniatura(ctx, p.pasta, z.sub, a)).join('')}</div>
          <div class="dica" role="button" tabindex="0">${z.dica}</div>
          <input type="file" accept="${z.aceita}" ${z.multiplo ? 'multiple' : ''} class="oculto" data-entrada="${z.sub}" aria-label="${z.titulo}">
          <div class="enviando"></div>
        </div>`).join('')}
    </div>`;
}

async function enviar(ctx, pasta, sub, arquivos, cartao) {
  const validos = [...arquivos].filter((f) => EXT_OK[sub].test(f.name));
  const recusados = [...arquivos].filter((f) => !EXT_OK[sub].test(f.name));
  if (recusados.length) avisar(`Tipo não aceito em ${sub}: ${recusados.map((f) => f.name).join(', ')}`, 'aviso', 6000);
  if (!validos.length) return;
  const status = $(`[data-zona="${sub}"] .enviando`, cartao);
  enviando++;
  try {
    for (const [i, f] of validos.entries()) {
      status.textContent = `Enviando ${i + 1}/${validos.length}: ${f.name}…`;
      await api(`produto/${url(ctx.dia, pasta)}/material/${sub}?nome=${encodeURIComponent(f.name)}`, { metodo: 'PUT', bruto: f });
    }
    avisar(`${validos.length} arquivo(s) enviado(s) para ${sub}/`, 'ok');
  } catch (e) {
    avisar(e.message, 'erro', 6000);
  } finally {
    enviando--;
    status.textContent = '';
    await atualizarCartao(ctx, pasta, cartao);
  }
}

async function atualizarCartao(ctx, pasta, cartao) {
  const [d, m] = await Promise.all([api(`dia/${ctx.dia}`), api(`produto/${url(ctx.dia, pasta)}/material`)]);
  const p = d.produtos.find((x) => x.pasta === pasta);
  if (!p) return;
  cartao.innerHTML = htmlCartao(ctx, p, m);
  ligarCartao(ctx, p, m, cartao);
}

function ligarCartao(ctx, p, m, cartao) {
  $$('[data-copiar]', cartao).forEach((b) => b.addEventListener('click', () => {
    const tipo = b.dataset.copiar;
    const texto = m.prompts[tipo];
    const nome = tipo === 'modelo' ? m.prompts.nomeModelo : m.prompts.nomeClipe;
    copiar(texto, `Prompt ${tipo === 'modelo' ? 'da modelo' : 'do clipe'} copiado${nome ? ` — salve como ${nome}` : ''}`);
  }));
  $$('[data-zona]', cartao).forEach((zona) => {
    const sub = zona.dataset.zona;
    const entrada = $('[data-entrada]', zona);
    const abrir = () => entrada.click();
    $('.dica', zona).addEventListener('click', abrir);
    $('.dica', zona).addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
    entrada.addEventListener('change', () => enviar(ctx, p.pasta, sub, entrada.files, cartao));
    zona.addEventListener('dragover', (e) => { e.preventDefault(); zona.classList.add('arrastando'); });
    zona.addEventListener('dragleave', () => zona.classList.remove('arrastando'));
    zona.addEventListener('drop', (e) => {
      e.preventDefault();
      zona.classList.remove('arrastando');
      enviar(ctx, p.pasta, sub, e.dataTransfer.files, cartao);
    });
  });
  $$('[data-remover]', cartao).forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(`Remover ${b.dataset.remover}?`)) return;
    try {
      await api(`produto/${url(ctx.dia, p.pasta)}/material/${url(b.dataset.sub, b.dataset.remover)}`, { metodo: 'DELETE' });
      avisar('Arquivo removido', 'ok');
      await atualizarCartao(ctx, p.pasta, cartao);
    } catch (e) {
      avisar(e.message, 'erro');
    }
  }));
}

export async function render(alvo, ctx) {
  alvoAtual = alvo;
  const [d, estado] = await Promise.all([api(`dia/${ctx.dia}`), api('estado')]);
  const org = estado.organizador;
  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Material</h1><p>Arraste as fotos, a imagem da modelo e o clipe de cada produto. Sem clipe ou modelo o vídeo sai do mesmo jeito.</p></div>
      <div class="cartao" style="padding:10px 14px;display:flex;gap:12px;align-items:center">
        <div><strong>Organizador de Downloads</strong><br>
          <small class="fraco">${org.ativo ? `ligado · ${org.total} arquivo(s) movido(s)` : 'arquivos "003_xxx.jpg" baixados vão direto para o produto'}</small></div>
        <button class="btn ${org.ativo ? 'perigo' : 'secundario'} pequeno" id="btn-organizador">${org.ativo ? 'Desligar' : 'Ligar'}</button>
      </div>
    </div>
    ${d.produtos.length === 0 ? '<div class="cartao vazio"><strong>Nenhum produto neste dia</strong><a href="#novos">Cadastre produtos</a> primeiro.</div>'
      : `<div id="cartoes">${d.produtos.map((p) => `<div class="cartao cartao-material" data-pasta="${esc(p.pasta)}"><span class="fraco">Carregando ${esc(p.nome)}…</span></div>`).join('')}</div>`}
  `;

  $('#btn-organizador').addEventListener('click', async () => {
    try {
      const r = await api('organizador', { metodo: 'POST', corpo: { ligar: !org.ativo, dia: ctx.dia } });
      avisar(r.ativo ? `Organizador ligado: vigiando ${r.pasta}` : 'Organizador desligado', 'ok');
      render(alvo, ctx);
    } catch (e) {
      avisar(e.message, 'erro');
    }
  });

  // carrega os cartões em paralelo
  await Promise.all(d.produtos.map(async (p) => {
    const cartao = $(`.cartao-material[data-pasta="${CSS.escape(p.pasta)}"]`, alvo);
    const m = await api(`produto/${url(ctx.dia, p.pasta)}/material`);
    cartao.innerHTML = htmlCartao(ctx, p, m);
    ligarCartao(ctx, p, m, cartao);
  }));
}

export function aoMudar(ctx) {
  // mudanças vindas do organizador ou de outra aba: recarrega se nada estiver sendo enviado
  if (alvoAtual && ctx.aba === 'material' && enviando === 0) render(alvoAtual, ctx);
}
