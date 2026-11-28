// Aba HOJE: botão "Produzir o dia" (estimativa, etapas ao vivo, relatório) +
// cards do dia + lista de produtos com etapa e o que falta.
import { api, esc, avisar, $, classeEtapa, formatarHora } from '../app.js';

let alvoAtual = null;
let linhas = []; // andamento da produção (texto)
let etapasVivo = {}; // { minerar: { estado, mensagem } }

const ICONE = { pendente: '○', rodando: '◐', ok: '✔', pulada: '–', erro: '✖' };
const formatarMinutos = (m) => (m < 60 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1).replace('.', ',')} h`);

/** "~N min no seu PC" (pelos tempos medidos de imagem, clipe e montagem). */
const textoEstimativa = (e) => `<b>~${formatarMinutos(e.minutos)}</b> ${e.teste ? 'no Modo teste' : 'no seu PC'}`;

function rotuloFalta(f) {
  return { fotos: 'fotos', roteiro: 'roteiro', storyboard: 'imagens' }[f] ?? f;
}

function htmlEtapas(etapas, estados) {
  return `<ol class="etapas-producao">${etapas.map((e) => {
    const st = estados[e.id] ?? { estado: 'pendente', mensagem: '' };
    return `<li class="${esc(st.estado)}" data-etapa="${esc(e.id)}">
      <span class="icone">${ICONE[st.estado] ?? '○'}</span>
      <span class="titulo">${esc(e.titulo)}</span>
      <span class="msg">${esc(st.mensagem ?? '')}</span></li>`;
  }).join('')}</ol>`;
}

function htmlRelatorio(r) {
  if (!r) return '';
  return `
    <div class="relatorio">
      <strong>${r.estado === 'concluído' ? 'Última produção' : `Última produção (${esc(r.estado)})`}${r.teste ? ' · Modo teste' : ''}</strong>
      <span class="fraco"> — ${esc(formatarHora(r.terminou_em))}</span>
      <div class="numeros-relatorio">
        <span><b>${r.produtos}</b> produtos</span>
        <span><b>${r.videos_gerados}</b> vídeos novos</span>
        <span><b>${r.videos_total}</b> no dia</span>
        <span><b>${r.minutos}</b> min</span>
      </div>
      ${r.falhas?.length ? `<details><summary>${r.falhas.length} aviso(s) / falha(s)</summary>
        <ul>${r.falhas.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></details>` : '<div class="fraco">Sem falhas.</div>'}
      ${r.videos_total ? '<a href="#postar">Ver vídeos para postar →</a>' : ''}
    </div>`;
}

function desenharLinhas() {
  const el = $('#linhas-producao');
  if (!el) return;
  el.innerHTML = linhas.slice(-60).map((l) => `<div>${esc(l)}</div>`).join('');
  el.scrollTop = el.scrollHeight;
}

export function aoEvento(tipo, dados, ctx) {
  if (tipo === 'historico') {
    linhas = (dados.producao ?? []).filter((e) => e.tipo === 'linha').map((e) => e.texto);
    for (const e of dados.producao ?? []) if (e.tipo === 'etapa') etapasVivo[e.etapa] = { estado: e.estado, mensagem: e.mensagem };
    desenharLinhas();
  }
  if (tipo !== 'producao') return;
  if (dados.tipo === 'inicio') {
    linhas = [];
    etapasVivo = {};
  }
  if (dados.tipo === 'linha') {
    linhas.push(dados.texto);
    if (linhas.length > 300) linhas.splice(0, linhas.length - 300);
    const el = $('#linhas-producao');
    if (el) {
      el.insertAdjacentHTML('beforeend', `<div>${esc(dados.texto)}</div>`);
      el.scrollTop = el.scrollHeight;
    }
  }
  if (dados.tipo === 'etapa') {
    etapasVivo[dados.etapa] = { estado: dados.estado, mensagem: dados.mensagem };
    const li = $(`.etapas-producao li[data-etapa="${CSS.escape(dados.etapa)}"]`);
    if (li) {
      li.className = dados.estado;
      $('.icone', li).textContent = ICONE[dados.estado] ?? '○';
      $('.msg', li).textContent = dados.mensagem ?? '';
    }
  }
  if (dados.tipo === 'fim') {
    if (dados.erro) avisar(dados.erro, 'erro', 9000);
    else if (dados.pausado) avisar('Produção pausada: revise as pranchas na aba Material e clique em Continuar.', 'aviso', 9000);
    else avisar(`Produção terminada: ${dados.relatorio.videos_gerados} vídeo(s) novo(s) · ${dados.relatorio.minutos} min`, dados.relatorio.falhas.length ? 'aviso' : 'ok', 9000);
    if (alvoAtual && ctx.aba === 'hoje') render(alvoAtual, ctx);
  }
  if (dados.tipo === 'inicio' && alvoAtual && ctx.aba === 'hoje') render(alvoAtual, ctx);
}

export async function render(alvo, ctx) {
  alvoAtual = alvo;
  const [d, pr, estado] = await Promise.all([api(`dia/${ctx.dia}`), api(`dia/${ctx.dia}/producao`), api('estado')]);
  const c = d.cards;
  const rodando = estado.producao?.rodando;
  const rodandoAqui = rodando && estado.producao.dia === ctx.dia;
  const est = pr.estimativa;
  const ultima = pr.ultima;
  const pausado = ultima?.estado === 'pausado' && !rodando;
  // etapas: ao vivo (se rodando) ou as da última produção deste dia
  const estados = rodandoAqui ? { ...(estado.producao.etapas ?? {}), ...etapasVivo } : (ultima?.etapas ?? {});
  const dataBonita = new Date(`${ctx.dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Hoje</h1><p>${esc(dataBonita)}</p></div>
      <div class="grupo-btn">
        <a class="btn secundario" href="#minerar">Minerar</a>
        <a class="btn secundario" href="#novos">+ Novos produtos</a>
        <a class="btn secundario" href="#montagem">Montar vídeos</a>
      </div>
    </div>

    <div class="cartao producao">
      <div class="producao-topo">
        <div>
          <h2>Produção automática</h2>
          <p class="fraco">Minerar → roteiros → imagens → clipes → montar → postar, tudo de uma vez no seu PC.
            <a href="#configuracoes">Configurar</a></p>
        </div>
        <div class="producao-acoes">
          <label class="check" title="Produtos de exemplo e imagens de mentira, sem usar a placa de vídeo"><input type="checkbox" id="chk-teste" ${pr.config.modo_teste ? 'checked' : ''} ${rodando ? 'disabled' : ''}> Modo teste</label>
          ${pausado
            ? `<button class="btn grande ok" id="btn-continuar">▶ Continuar (clipes e montagem)</button>`
            : `<button class="btn grande" id="btn-produzir" ${rodando ? 'disabled' : ''}>${rodando ? (rodandoAqui ? 'Produzindo…' : `Produzindo o dia ${esc(estado.producao.dia)}…`) : '▶ Produzir o dia'}</button>`}
        </div>
      </div>
      <div class="estimativa" id="estimativa">
        <span>${est.produtos_existentes} produto(s) no dia${est.produtos_novos ? ` + <b>${est.produtos_novos}</b> a minerar` : ''}</span>
        <span>${est.imagens} imagem(ns) · ${est.clipes} clipe(s)</span>
        <span id="tempo-estimado">${textoEstimativa(est)}</span>
      </div>
      ${est.avisos.map((a) => `<div class="aviso-linha">⚠ ${esc(a)}</div>`).join('')}
      ${rodandoAqui || ultima ? htmlEtapas(pr.etapas, estados) : ''}
      ${rodandoAqui ? '<div class="log" id="linhas-producao" style="height:150px"></div>' : ''}
      ${!rodandoAqui ? htmlRelatorio(ultima?.relatorio) : ''}
    </div>

    <div class="grade cards">
      <div class="cartao numero"><strong>${c.produtos}</strong><span>produtos do dia</span></div>
      <div class="cartao numero ok"><strong>${c.videos}</strong><span>vídeos prontos</span></div>
      <div class="cartao numero aviso"><strong>${c.pendentes}</strong><span>pendentes</span></div>
      <div class="cartao numero erro"><strong>${c.erros}</strong><span>com erro</span></div>
      <div class="cartao numero info"><strong>${c.postados}</strong><span>postados</span></div>
    </div>
    ${d.produtos.length === 0 ? `
      <div class="cartao vazio">
        <strong>Nenhum produto neste dia</strong>
        Clique em <b>Produzir o dia</b>, ou cadastre produtos em <a href="#minerar">Minerar</a> / <a href="#novos">Novos produtos</a>.
      </div>` : `
      <div class="lista">
        ${d.produtos.map((p) => `
          <div class="linha-produto">
            <div class="num">${esc(p.numero)}</div>
            <div>
              <div class="nome">${esc(p.nome)}</div>
              <div class="detalhes">
                ${p.teste ? '<span class="etiqueta">teste</span>' : ''}
                ${p.entregue ? '<span class="etiqueta tem" title="Vídeos guardados no HD externo">no HD</span>' : ''}
                ${p.falta.map((f) => `<span class="etiqueta falta" title="Falta ${esc(rotuloFalta(f))}">falta ${esc(rotuloFalta(f))}</span>`).join('')}
                ${p.material.fotos ? `<span class="etiqueta tem">${p.material.fotos} foto(s)</span>` : ''}
                ${p.storyboard ? `<span class="etiqueta ${p.storyboard.prontas >= p.storyboard.total ? 'tem' : ''}">storyboard ${p.storyboard.prontas}/${p.storyboard.total}</span>` : ''}
                ${p.versoes.length ? `<span class="etiqueta">${p.versoes.length} versão(ões)</span>` : ''}
                ${p.prontos.length ? `<span class="etiqueta tem">${p.prontos.length} vídeo(s)</span>` : ''}
                ${p.postados.length ? `<span class="etiqueta tem">${p.postados.length} postado(s)</span>` : ''}
              </div>
              ${p.erro ? `<div class="erro-texto">${esc(p.erro.split('\n')[0]).slice(0, 220)}</div>` : ''}
              ${p.aviso ? `<div class="aviso-texto pequeno-aviso">⚠ ${esc(p.aviso)}</div>` : ''}
            </div>
            <span class="etapa ${classeEtapa(p.rotulo)}">${esc(p.rotulo)}</span>
          </div>`).join('')}
      </div>`}
  `;
  desenharLinhas();

  const iniciar = async (continuar) => {
    const teste = $('#chk-teste').checked;
    let e = est;
    if (teste !== !!est.teste) e = (await api(`dia/${ctx.dia}/producao?teste=${teste ? 1 : 0}`)).estimativa;
    const texto = continuar
      ? 'Continuar a produção (gerar os clipes e montar os vídeos)?'
      : `Este lote deve levar ~${formatarMinutos(e.minutos)}${e.teste ? ' (Modo teste)' : ' no seu PC'}.\n\n` +
        `${e.produtos_existentes} produto(s) no dia + ${e.produtos_novos} a minerar · ${e.imagens} imagem(ns) · ${e.clipes} clipe(s).` +
        `${e.avisos.length ? `\n\n⚠ ${e.avisos.join('\n⚠ ')}` : ''}\n\nProduzir agora?`;
    if (!confirm(texto)) return;
    try {
      await api(`dia/${ctx.dia}/produzir`, { metodo: 'POST', corpo: { teste, continuar } });
      avisar('Produção iniciada', 'ok');
    } catch (err) {
      avisar(err.message, 'erro', 7000);
    }
  };
  $('#btn-produzir')?.addEventListener('click', () => iniciar(false));
  $('#btn-continuar')?.addEventListener('click', () => iniciar(true));
  $('#chk-teste')?.addEventListener('change', async (ev) => {
    const r = await api(`dia/${ctx.dia}/producao?teste=${ev.target.checked ? 1 : 0}`);
    const el = $('#tempo-estimado');
    if (el) el.innerHTML = textoEstimativa(r.estimativa);
  });
}

export function aoMudar(ctx) {
  // durante a produção as etapas se atualizam sozinhas; a lista recarrega quando uma etapa termina
  if (alvoAtual && ctx.aba === 'hoje') render(alvoAtual, ctx);
}
