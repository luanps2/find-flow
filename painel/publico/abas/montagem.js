// Aba MONTAGEM: montar o dia, progresso por produto/versão, log ao vivo, "Refazer" por vídeo.
import { api, esc, avisar, $, $$, url, classeEtapa } from '../app.js';

let alvoAtual = null;
let logLinhas = [];
let progresso = {}; // { pasta: { v1: { progresso, etapa, mensagem } } }
let ultimoResumo = null;

// ------------------------------------------------------------------ log
function htmlLinha(l) {
  return `<div class="${esc(l.nivel)}">${esc(l.hora)} ${l.contexto ? `[${esc(l.contexto)}] ` : ''}${esc(l.mensagem)}</div>`;
}
function desenharLog() {
  const el = $('#log-montagem');
  if (!el) return;
  el.innerHTML = logLinhas.map(htmlLinha).join('');
  el.scrollTop = el.scrollHeight;
}

// ------------------------------------------------------------------ barras
function atualizarBarra(pasta, versao) {
  const p = progresso[pasta]?.[versao];
  const linha = $(`.barra-linha[data-id="${CSS.escape(`${pasta}|${versao}`)}"]`);
  if (!p || !linha) return;
  const barra = $('.barra', linha);
  $('i', barra).style.width = `${Math.round(p.progresso * 100)}%`;
  barra.classList.toggle('ok', p.etapa === 'concluído');
  barra.classList.toggle('erro', p.etapa === 'erro');
  $('.msg', linha).textContent = p.etapa === 'concluído' ? `pronto · ${p.mensagem}` : p.etapa === 'erro' ? `erro: ${p.mensagem}` : p.mensagem;
  $('.msg', linha).title = $('.msg', linha).textContent;
}

export function aoEvento(tipo, dados, ctx) {
  if (tipo === 'historico') {
    logLinhas = dados.log ?? [];
    desenharLog();
  }
  if (tipo === 'log') {
    logLinhas.push(dados);
    if (logLinhas.length > 400) logLinhas.splice(0, logLinhas.length - 400);
    const el = $('#log-montagem');
    if (el) {
      el.insertAdjacentHTML('beforeend', htmlLinha(dados));
      el.scrollTop = el.scrollHeight;
    }
  }
  if (tipo === 'progresso') {
    (progresso[dados.produto] ??= {})[dados.versao] = dados;
    atualizarBarra(dados.produto, dados.versao);
  }
  if (tipo === 'montagem') {
    if (dados.tipo === 'inicio') {
      progresso = {};
      ultimoResumo = null;
    }
    if (dados.tipo === 'fim') {
      ultimoResumo = dados;
      if (dados.erro) avisar(dados.erro, 'erro', 8000);
      else avisar(`Montagem terminada: ${dados.gerados} vídeo(s) gerado(s), ${dados.falhas} falha(s)`, dados.falhas ? 'aviso' : 'ok', 7000);
    }
    if (ctx.aba === 'montagem' && alvoAtual) render(alvoAtual, ctx);
  }
}

// ------------------------------------------------------------------ render
export async function render(alvo, ctx) {
  alvoAtual = alvo;
  const [d, estado] = await Promise.all([api(`dia/${ctx.dia}`), api('estado')]);
  const m = estado.montagem;
  const rodando = m.rodando;
  if (rodando && m.progresso) progresso = { ...m.progresso, ...progresso };
  const comRoteiro = d.produtos.filter((p) => p.tem_roteiro);
  const faltam = comRoteiro.reduce((s, p) => s + p.versoes.filter((v) => !p.prontos.includes(v)).length, 0);

  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Montagem</h1><p>${comRoteiro.length} produto(s) com roteiro · ${faltam} vídeo(s) a gerar · versões prontas são puladas</p></div>
      <div class="grupo-btn">
        <button class="btn grande" id="btn-montar" ${rodando ? 'disabled' : ''}>${rodando ? `Montando${m.origem === 'terminal' ? ' (pelo terminal)' : ''}…` : 'Montar vídeos do dia'}</button>
        <button class="btn fantasma" id="btn-refazer-tudo" ${rodando ? 'disabled' : ''} title="Gera de novo todos os vídeos do dia">Refazer tudo</button>
      </div>
    </div>
    ${ultimoResumo && !rodando ? `
      <div class="cartao" style="margin-bottom:16px">
        ${ultimoResumo.erro ? `<strong style="color:var(--erro)">${esc(ultimoResumo.erro)}</strong>` : `
        <strong>Última montagem:</strong> ${ultimoResumo.gerados} gerado(s) · ${ultimoResumo.pulados} já pronto(s) ·
        ${ultimoResumo.falhas} falha(s) · ${ultimoResumo.para_postar} vídeo(s) em <a href="#postar">Postar</a> · ${ultimoResumo.segundos}s
        ${ultimoResumo.aguardando?.length ? `<div class="fraco">Aguardando: ${ultimoResumo.aguardando.map(esc).join('; ')}</div>` : ''}`}
      </div>` : ''}
    <div class="grade duas" style="align-items:start">
      <div>
        ${d.produtos.length === 0 ? '<div class="cartao vazio"><strong>Nenhum produto neste dia</strong></div>' : d.produtos.map((p) => `
          <div class="cartao progresso-produto">
            <h3><span><span class="mono fraco">${esc(p.numero)}</span> ${esc(p.nome)}</span>
              <span class="etapa ${classeEtapa(p.rotulo)}">${esc(p.rotulo)}</span></h3>
            ${!p.tem_roteiro ? '<div class="fraco">sem roteiro — <a href="#roteiros">gerar</a></div>'
              : p.material.fotos + p.material.storyboard === 0 ? '<div class="fraco">sem imagens — <a href="#material">enviar material</a></div>' : ''}
            ${p.versoes.map((v) => {
              const pronto = p.prontos.includes(v);
              const sv = p.status_versoes?.[v];
              const erroV = sv?.etapa === 'erro' ? sv.erro : null;
              return `
              <div class="barra-linha" data-id="${esc(`${p.pasta}|${v}`)}">
                <span class="mono">${esc(v)}</span>
                <div class="barra ${pronto ? 'ok' : erroV ? 'erro' : ''}"><i style="width:${pronto || erroV ? 100 : 0}%"></i></div>
                <span class="msg" title="${esc(erroV ?? '')}">${pronto ? 'pronto' : erroV ? `erro: ${esc(erroV.split('\n')[0])}` : 'aguardando'}</span>
                <button class="btn fantasma pequeno" data-refazer="${esc(p.pasta)}" data-versao="${esc(v)}" ${rodando || !(p.material.fotos + p.material.storyboard) ? 'disabled' : ''}>${pronto ? 'Refazer' : 'Montar'}</button>
              </div>`;
            }).join('')}
          </div>`).join('')}
      </div>
      <div class="cartao" style="position:sticky;top:120px">
        <h2>Log ao vivo</h2>
        <div class="log" id="log-montagem" style="height:480px"></div>
      </div>
    </div>
  `;
  desenharLog();
  for (const [pasta, vs] of Object.entries(progresso)) for (const v of Object.keys(vs)) atualizarBarra(pasta, v);

  const iniciar = async (caminho, corpo) => {
    try {
      await api(caminho, { metodo: 'POST', corpo });
    } catch (e) {
      avisar(e.message, 'erro', 6000);
    }
  };
  $('#btn-montar').addEventListener('click', () => iniciar(`dia/${ctx.dia}/montar`, {}));
  $('#btn-refazer-tudo').addEventListener('click', () => {
    if (confirm('Gerar de novo TODOS os vídeos do dia? Os atuais serão substituídos.')) iniciar(`dia/${ctx.dia}/montar`, { refazer: true });
  });
  $$('[data-refazer]').forEach((b) => b.addEventListener('click', () =>
    iniciar(`produto/${url(ctx.dia, b.dataset.refazer)}/refazer`, { versao: b.dataset.versao })));
}

export function aoMudar(ctx) {
  // durante a montagem as barras se atualizam sozinhas; fora dela, recarrega a lista
  if (alvoAtual && ctx.aba === 'montagem' && !ctx.estado?.montagem?.rodando) render(alvoAtual, ctx);
}
