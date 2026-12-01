// Aba MATERIAL: por produto — fotos (arrastar e soltar), storyboard (refazer, escolher variação) e clipes.
import { api, esc, avisar, $, $$, url, classeEtapa } from '../app.js';

const ZONAS = [
  { sub: 'fotos', titulo: 'Fotos do produto', aceita: '.jpg,.jpeg,.png,.webp', multiplo: true, dica: 'Arraste fotos aqui<br>ou clique para escolher<br><small>jpg, png, webp</small>' },
];
const EXT_OK = { fotos: /\.(jpe?g|png|webp)$/i };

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

function htmlStoryboard(ctx, p, sb) {
  if (!sb?.existe) return '';
  const versao = Date.now(); // evita a miniatura antiga em cache depois de "Refazer"
  if (sb.entregue) {
    return `
      <div class="storyboard">
        <div class="titulo-zona"><span>Storyboard</span>
          ${sb.prancha ? `<a href="/api/prancha/${url(ctx.dia, p.pasta)}?v=${versao}" target="_blank" rel="noopener">abrir prancha ↗</a>` : ''}</div>
        <p class="fraco">Vídeos prontos e guardados no HD externo. As imagens e os clipes foram removidos do SSD para liberar espaço.</p>
        ${sb.prancha ? `<img class="prancha-mini" src="/api/prancha/${url(ctx.dia, p.pasta)}?v=${versao}" alt="Prancha do storyboard de ${esc(p.nome)}" loading="lazy">` : ''}
      </div>`;
  }
  const prontas = sb.cenas.filter((c) => c.imagem).length;
  return `
    <div class="storyboard">
      <div class="titulo-zona">
        <span>Storyboard <span class="fraco">${prontas}/${sb.cenas.length} imagens</span>${sb.decisao?.ambiente ? ` · <a href="/api/arquivo/${url(ctx.dia, p.pasta, 'storyboard', sb.decisao.ambiente)}?v=${versao}" target="_blank" rel="noopener" title="O cômodo vazio que serve de referência para todas as cenas">placa de ambiente ↗</a>` : ''}</span>
        ${sb.prancha ? `<a href="/api/prancha/${url(ctx.dia, p.pasta)}?v=${versao}" target="_blank" rel="noopener">abrir prancha ↗</a>` : '<span class="fraco">a prancha aparece quando as imagens forem geradas</span>'}
      </div>
      <div class="grade-storyboard">
        ${sb.cenas.map((c) => `
          <figure class="cena-sb ${c.imagem ? '' : 'falta'}" title="${esc(c.prompt)}">
            ${c.imagem
              ? `<img src="/api/arquivo/${url(ctx.dia, p.pasta, 'storyboard', c.imagem)}?v=${versao}" alt="Cena ${c.n}" loading="lazy">`
              : '<div class="sem-imagem">ainda não gerada</div>'}
            ${c.clipe ? '<span class="selo-clipe" title="Esta cena está animada">animada</span>' : ''}
            <figcaption><b>${c.n}</b> ${esc(c.legenda_cena || c.texto_tela || c.papel)}</figcaption>
            ${c.juiz ? `<details class="juiz"><summary>Escolha do Claude</summary><small>Opção ${c.juiz.variacao}: ${esc(c.juiz.motivo)}</small></details>` : ''}
            ${c.juiz_video ? `<small class="juiz-video ${c.juiz_video.ok ? '' : 'reprovado'}">${c.juiz_video.ok
              ? `✔ Clipe aprovado${c.juiz_video.nota ? ` (realismo ${c.juiz_video.nota}/10)` : ''}${c.juiz_video.rodada > 1 ? ' — refeito' : ''}`
              : c.juiz_video.final === 'foto' ? `Clipe reprovado (${esc(c.juiz_video.problema)}) — usa a foto real do anúncio`
              : c.juiz_video.final === 'imagem' ? `Clipe reprovado (${esc(c.juiz_video.problema)}) — usa a imagem`
              : `Clipe reprovado${c.juiz_video.nota ? ` (realismo ${c.juiz_video.nota}/10)` : ''}: ${esc(c.juiz_video.problema)}`}</small>` : ''}
            ${c.quadro_final ? `<small class="fraco">Animada até o quadro final: ${esc(c.quadro_final.mudanca)}${c.quadro_final.folha
              ? ` · <a href="/api/arquivo/${url(ctx.dia, p.pasta, 'storyboard', c.quadro_final.folha)}?v=${versao}" target="_blank" rel="noopener">ver os quadros</a>` : ''}</small>` : ''}
            ${c.variacoes?.length ? `
              <div class="variacoes" role="group" aria-label="Outras opções da cena ${c.n}">
                ${c.variacoes.map((v) => `
                  <button class="variacao" data-variacao="${esc(v)}" data-cena="${c.n}" title="Usar esta opção na cena ${c.n}" aria-label="Usar esta opção na cena ${c.n}">
                    <img src="/api/arquivo/${url(ctx.dia, p.pasta, 'storyboard', v)}?v=${versao}" alt="" loading="lazy">
                  </button>`).join('')}
              </div>` : ''}
            <button class="btn fantasma pequeno" data-refazer-cena="${c.n}">${c.imagem ? 'Refazer' : 'Gerar'}</button>
            ${c.imagem ? `
              <details class="quadro-final">
                <summary>Animar até um quadro final</summary>
                <form data-quadro-final="${c.n}">
                  <label>O que muda no fim da cena?
                    <input type="text" name="mudanca" maxlength="300" required placeholder="ex.: o robô andou até a janela">
                  </label>
                  <small class="fraco">Use só quando o cenário fica igual. Leva uns 2 minutos.</small>
                  <button class="btn secundario pequeno" type="submit">Gerar clipe</button>
                </form>
              </details>` : ''}
          </figure>`).join('')}
      </div>
    </div>`;
}

const FORMATOS = { pessoa: 'Pessoa usando', ugc_pov: 'Primeira pessoa (UGC)', produto: 'Só o produto' };
const MODOS_MUSICA = { padrao: 'Igual às configurações', nenhuma: 'Sem música', gerar: 'Gerar trilha no PC', minhas: 'Minhas músicas' };

/** Formato do vídeo + motivo, folha de modelo usada, duração e voz (decisão do roteiro). */
function htmlDecisao(d) {
  if (!d?.formato) return '';
  const vozes = [...new Set(d.vozes.map((v) => v.voz).filter(Boolean))];
  return `
    <div class="decisao" aria-label="Decisão do vídeo">
      <span class="chip forte" title="${esc(d.formato_motivo)}">🎬 ${esc(FORMATOS[d.formato] ?? d.formato)}</span>
      ${d.folha
        ? `<span class="chip" title="${esc(d.perfil)}"><img class="folha-mini" src="/api/folha/${encodeURIComponent(d.folha)}" alt="Folha da modelo ${esc(d.folha)}" loading="lazy"> ${esc(d.folha)}</span>`
        : d.formato !== 'produto' ? '<span class="chip" title="Nenhuma folha de modelo combinou com o público">sem folha de modelo</span>' : ''}
      ${d.duracao_seg ? `<span class="chip" title="${esc(d.duracao_motivo)}">⏱ ${d.duracao_seg} s</span>` : ''}
      ${vozes.length ? `<span class="chip">🎙 ${esc(vozes.join(' · '))}</span>` : ''}
    </div>
    ${d.formato_motivo ? `<p class="fraco" style="margin:0 0 12px;font-size:.85rem">${esc(d.formato_motivo)}</p>` : ''}`;
}

/** Música de fundo deste produto (sobrepõe a das configurações). */
function htmlMusica(mu, biblioteca) {
  if (!mu) return '';
  const modo = mu.escolha?.modo ?? 'padrao';
  return `
    <div class="musica-produto" data-musica>
      <label>Música de fundo
        <select data-mus="modo">
          ${Object.entries(MODOS_MUSICA).map(([k, v]) => `<option value="${k}" ${k === modo ? 'selected' : ''}>${esc(v)}${k === 'padrao' ? ` (${esc(MODOS_MUSICA[mu.efetiva.modo])})` : ''}</option>`).join('')}
        </select></label>
      <select data-mus="estilo" aria-label="Estilo da música" ${['gerar', 'minhas'].includes(modo) ? '' : 'hidden'}>
        <option value="">Estilo do produto</option>
        ${biblioteca.estilos.map((e) => `<option value="${e.id}" ${mu.escolha?.estilo === e.id ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}
      </select>
      <select data-mus="arquivo" aria-label="Música da biblioteca" ${modo === 'minhas' ? '' : 'hidden'}>
        <option value="">Sortear pelo estilo</option>
        ${biblioteca.musicas.map((m) => `<option value="${esc(m.arquivo)}" ${mu.escolha?.arquivo === m.arquivo ? 'selected' : ''}>${esc(m.nome)}</option>`).join('')}
      </select>
    </div>`;
}

function htmlCartao(ctx, p, m, sb, mu = null, biblioteca = { musicas: [], estilos: [] }, pr = null) {
  return `
    <h3>
      <span class="mono fraco">${esc(p.numero)}</span> ${esc(p.nome)}
      <span class="etapa ${classeEtapa(p.rotulo)}" style="margin-left:auto">${esc(p.rotulo)}</span>
    </h3>
    ${htmlDecisao(sb?.decisao)}
    ${htmlMusica(mu, biblioteca)}
    <div class="zonas">
      ${ZONAS.map((z) => `
        <div class="zona" data-zona="${z.sub}">
          <div class="titulo-zona"><span>${z.titulo}</span><span class="fraco">${m.arquivos[z.sub].length}</span></div>
          <div class="miniaturas">${m.arquivos[z.sub].map((a) => miniatura(ctx, p.pasta, z.sub, a)).join('')}</div>
          <div class="dica" role="button" tabindex="0">${z.dica}</div>
          <input type="file" accept="${z.aceita}" ${z.multiplo ? 'multiple' : ''} class="oculto" data-entrada="${z.sub}" aria-label="${z.titulo}">
          <div class="enviando"></div>
        </div>`).join('')}
    </div>
    ${htmlStoryboard(ctx, p, sb)}
    ${htmlPremium(ctx, p, sb, pr, m)}`;
}

/**
 * Premium (Flow), C7: prompt para copiar no Google Flow + as cenas do vídeo + área para soltar o vídeo que o Flow fez.
 * Aparece quando o modo Premium está ligado (ou o produto já tem prompt).
 */
function htmlPremium(ctx, p, sb, pr, m) {
  if (!pr || (!pr.ativo && !pr.premium)) return '';
  const f = pr.premium;
  const v = Date.now();
  if (!f) {
    return `
      <section class="premium" aria-label="Premium (Flow)">
        <div class="titulo-zona"><span>Premium (Flow)</span></div>
        <p class="fraco">Um prompt pronto para o Google Flow (Veo 3.1 Lite, 8 s) a partir do storyboard deste produto.</p>
        <button class="btn secundario" data-premium-gerar ${sb?.existe ? '' : 'disabled'}>Gerar prompt do Flow</button>
      </section>`;
  }
  return `
    <section class="premium" aria-label="Premium (Flow)">
      <div class="titulo-zona"><span>Premium (Flow) <span class="fraco">${esc(f.modelo)} · ${f.duracao_seg} s</span></span>
        ${sb?.prancha ? `<a href="/api/prancha/${url(ctx.dia, p.pasta)}?v=${v}" target="_blank" rel="noopener">abrir storyboard ↗</a>` : ''}</div>
      <ol class="passos-premium">
        <li>Copie o prompt e cole no Google Flow. Anexe como referência:
          ${m?.arquivos?.fotos?.[0] ? `<a href="/api/arquivo/${url(ctx.dia, p.pasta, 'fotos', m.arquivos.fotos[0].nome)}" download>a foto do produto</a> (imagem 1)` : 'a foto do produto (imagem 1)'}${sb?.decisao?.folha
            ? ` e <a href="/api/folha/${encodeURIComponent(sb.decisao.folha)}" download>a folha da modelo</a> (imagem 2)` : ''}.</li>
        <li>Baixe o vídeo que o Flow gerar e solte aqui embaixo.</li>
        <li>O FindFlow edita no padrão dos outros vídeos e coloca em "Prontos para postar".</li>
      </ol>
      <label class="rotulo-prompt" for="prompt-${esc(p.pasta)}">Prompt do vídeo</label>
      <textarea id="prompt-${esc(p.pasta)}" class="prompt-flow" readonly rows="8">${esc(f.prompt)}</textarea>
      <div class="acoes-premium">
        <button class="btn primario" data-premium-copiar>Copiar prompt</button>
        <button class="btn fantasma pequeno" data-premium-gerar title="Escreve o prompt de novo">Gerar de novo</button>
      </div>
      <details class="cenas-premium"><summary>Cenas do vídeo (${f.beats.length})</summary>
        <ul>${f.beats.map((b) => `<li><span class="mono">${b.ini.toFixed(1)}–${b.fim.toFixed(1)} s</span> ${esc(b.acao)} <small class="fraco">“${esc(b.narracao)}”</small></li>`).join('')}</ul>
      </details>
      ${f.final ? `
        <div class="final-premium">
          <video src="/api/produto/${url(ctx.dia, p.pasta)}/premium/final?v=${v}" controls preload="metadata" playsinline></video>
          <p class="fraco">✔ Vídeo Premium editado — já está em "Prontos para postar". Solte outro vídeo para trocar.</p>
        </div>` : ''}
      <div class="zona" data-zona-premium>
        <div class="dica" role="button" tabindex="0">${f.video ? 'Trocar o vídeo do Flow' : 'Solte aqui o vídeo do Flow'}<br><small>mp4</small></div>
        <input type="file" accept=".mp4,video/mp4" class="oculto" data-entrada-premium aria-label="Vídeo do Flow">
        <div class="enviando"></div>
      </div>
    </section>`;
}

function ligarPremium(ctx, p, cartao) {
  const base = `produto/${url(ctx.dia, p.pasta)}/premium`;
  $$('[data-premium-gerar]', cartao).forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    b.textContent = 'Escrevendo o prompt…';
    enviando++;
    try {
      await api(`${base}/gerar`, { metodo: 'POST', corpo: {} });
      avisar('Prompt do Flow pronto', 'ok');
    } catch (e) {
      avisar(e.message, 'erro', 7000);
    } finally {
      enviando--;
      await atualizarCartao(ctx, p.pasta, cartao);
    }
  }));
  const copiar = $('[data-premium-copiar]', cartao);
  copiar?.addEventListener('click', async () => {
    const texto = $('.prompt-flow', cartao).value;
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      $('.prompt-flow', cartao).select();
      document.execCommand('copy');
    }
    copiar.textContent = 'Copiado ✓';
    avisar('Prompt copiado — cole no Google Flow', 'ok');
    setTimeout(() => { copiar.textContent = 'Copiar prompt'; }, 2000);
  });
  const zona = $('[data-zona-premium]', cartao);
  if (!zona) return;
  const entrada = $('[data-entrada-premium]', zona);
  const dica = $('.dica', zona);
  const status = $('.enviando', zona);
  const enviarVideo = async (arq) => {
    if (!arq) return;
    if (!/\.mp4$/i.test(arq.name)) { avisar('Envie o vídeo do Flow em mp4', 'aviso', 6000); return; }
    enviando++;
    status.textContent = 'Enviando e editando o vídeo (cerca de 1 minuto)…';
    try {
      await api(`${base}/video`, { metodo: 'PUT', bruto: arq });
      avisar('Vídeo Premium editado e pronto para postar', 'ok', 6000);
    } catch (e) {
      avisar(e.message, 'erro', 8000);
    } finally {
      enviando--;
      status.textContent = '';
      await atualizarCartao(ctx, p.pasta, cartao);
    }
  };
  dica.addEventListener('click', () => entrada.click());
  dica.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); entrada.click(); } });
  entrada.addEventListener('change', () => enviarVideo(entrada.files[0]));
  zona.addEventListener('dragover', (ev) => { ev.preventDefault(); zona.classList.add('arrastando'); });
  zona.addEventListener('dragleave', () => zona.classList.remove('arrastando'));
  zona.addEventListener('drop', (ev) => { ev.preventDefault(); zona.classList.remove('arrastando'); enviarVideo(ev.dataTransfer.files[0]); });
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

let biblioteca = { musicas: [], estilos: [] }; // "Minhas músicas" (carregada uma vez por renderização)

async function carregarDados(ctx, pasta) {
  return Promise.all([
    api(`produto/${url(ctx.dia, pasta)}/material`),
    api(`produto/${url(ctx.dia, pasta)}/storyboard`).catch(() => null),
    api(`produto/${url(ctx.dia, pasta)}/musica`).catch(() => null),
    api(`produto/${url(ctx.dia, pasta)}/premium`).catch(() => null),
  ]);
}

function montarCartao(ctx, p, [m, sb, mu, pr], cartao) {
  cartao.innerHTML = htmlCartao(ctx, p, m, sb, mu, biblioteca, pr);
  ligarCartao(ctx, p, m, cartao);
  ligarMusica(ctx, p, cartao);
  ligarPremium(ctx, p, cartao);
}

async function atualizarCartao(ctx, pasta, cartao) {
  const [d, dados] = await Promise.all([api(`dia/${ctx.dia}`), carregarDados(ctx, pasta)]);
  const p = d.produtos.find((x) => x.pasta === pasta);
  if (!p) return;
  montarCartao(ctx, p, dados, cartao);
}

/** Troca da música do produto: grava na hora (vale para a próxima montagem). */
function ligarMusica(ctx, p, cartao) {
  const caixa = $('[data-musica]', cartao);
  if (!caixa) return;
  const sel = (k) => $(`[data-mus="${k}"]`, caixa);
  const gravar = async () => {
    const modo = sel('modo').value;
    sel('estilo').hidden = !['gerar', 'minhas'].includes(modo);
    sel('arquivo').hidden = modo !== 'minhas';
    try {
      await api(`produto/${url(ctx.dia, p.pasta)}/musica`, { metodo: 'PUT', corpo: { modo, estilo: sel('estilo').value || null, arquivo: modo === 'minhas' ? sel('arquivo').value || null : null } });
      avisar('Música do produto salva — vale na próxima montagem', 'ok');
    } catch (e) {
      avisar(e.message, 'erro');
    }
  };
  for (const k of ['modo', 'estilo', 'arquivo']) sel(k).addEventListener('change', gravar);
}

function ligarCartao(ctx, p, m, cartao) {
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
  $$('[data-variacao]', cartao).forEach((b) => b.addEventListener('click', async () => {
    try {
      await api(`produto/${url(ctx.dia, p.pasta)}/storyboard/${b.dataset.cena}/variacao`, { metodo: 'POST', corpo: { arquivo: b.dataset.variacao } });
      avisar(`Cena ${b.dataset.cena}: opção trocada (o vídeo é remontado na próxima produção)`, 'ok');
    } catch (e) {
      avisar(e.message, 'erro', 6000);
    }
    await atualizarCartao(ctx, p.pasta, cartao);
  }));
  $$('[data-refazer-cena]', cartao).forEach((b) => b.addEventListener('click', async () => {
    const n = b.dataset.refazerCena;
    if (!confirm(`Gerar de novo a imagem ${n} do storyboard? (o clipe dessa cena, se houver, é refeito na próxima produção)`)) return;
    b.disabled = true;
    b.textContent = 'Gerando…';
    enviando++;
    try {
      const r = await api(`produto/${url(ctx.dia, p.pasta)}/storyboard/${n}/refazer`, { metodo: 'POST', corpo: {} });
      if (r.ok) avisar(`Imagem ${n} gerada`, 'ok');
    } catch (e) {
      avisar(e.message, 'erro', 7000);
    } finally {
      enviando--;
      await atualizarCartao(ctx, p.pasta, cartao);
    }
  }));
  $$('[data-quadro-final]', cartao).forEach((f) => f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const n = f.dataset.quadroFinal;
    const mudanca = f.mudanca.value.trim();
    if (!mudanca) return;
    const b = $('button[type="submit"]', f);
    b.disabled = true;
    b.textContent = 'Gerando…';
    enviando++;
    try {
      const r = await api(`produto/${url(ctx.dia, p.pasta)}/clipe/${n}/quadro-final`, { metodo: 'POST', corpo: { mudanca } });
      if (r.ok) avisar(`Cena ${n}: clipe pronto (${r.segundos} s). Confira os quadros antes de montar.`, 'ok', 6000);
    } catch (e) {
      avisar(e.message, 'erro', 7000);
    } finally {
      enviando--;
      await atualizarCartao(ctx, p.pasta, cartao);
    }
  }));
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
  const d = await api(`dia/${ctx.dia}`);
  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Material</h1><p>Fotos, storyboard e clipes de cada produto. A foto real é a referência das imagens geradas; sem imagens ou clipes, o vídeo sai com as fotos do produto.</p></div>
    </div>
    ${d.produtos.length === 0 ? '<div class="cartao vazio"><strong>Nenhum produto neste dia</strong><a href="#novos">Cadastre produtos</a> primeiro.</div>'
      : `<div id="cartoes">${d.produtos.map((p) => `<div class="cartao cartao-material" data-pasta="${esc(p.pasta)}"><span class="fraco">Carregando ${esc(p.nome)}…</span></div>`).join('')}</div>`}
  `;

  biblioteca = await api('musicas').catch(() => ({ musicas: [], estilos: [] }));
  // carrega os cartões em paralelo
  await Promise.all(d.produtos.map(async (p) => {
    const cartao = $(`.cartao-material[data-pasta="${CSS.escape(p.pasta)}"]`, alvo);
    montarCartao(ctx, p, await carregarDados(ctx, p.pasta), cartao);
  }));
}

export function aoMudar(ctx) {
  // mudanças vindas da produção ou de outra aba: recarrega se nada estiver sendo enviado
  if (alvoAtual && ctx.aba === 'material' && enviando === 0) render(alvoAtual, ctx);
}
