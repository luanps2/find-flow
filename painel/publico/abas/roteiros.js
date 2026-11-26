// Aba ROTEIROS: "Gerar roteiros do dia" (Claude, log ao vivo) + editor por produto/versão.
import { api, esc, avisar, $, $$, url } from '../app.js';

const TIPOS = ['clipe', 'foto', 'modelo'];
let alvoAtual = null;
let selecionado = null; // pasta do produto aberto no editor
let edicao = null; // { versoes: [...], formatoVersoes, sujo }
let versaoAtiva = 0;
let logClaude = []; // linhas do Claude (persistem ao trocar de aba)
let validarTimer = null;

// ------------------------------------------------------------------ log do Claude
function linhaLog(texto) {
  const classe = /^✔/.test(texto) ? 'ok' : /^✘|erro/i.test(texto) ? 'ERRO' : /^→/.test(texto) ? 'ferramenta' : '';
  return `<div class="${classe}">${esc(texto)}</div>`;
}
function desenharLogClaude() {
  const el = $('#log-claude');
  if (!el) return;
  el.innerHTML = logClaude.map(linhaLog).join('');
  el.scrollTop = el.scrollHeight;
}

export function aoEvento(tipo, dados, ctx) {
  if (tipo === 'historico') {
    logClaude = (dados.claude ?? []).map((d) => d.texto);
    desenharLogClaude();
  }
  if (tipo !== 'claude') return;
  if (dados.tipo === 'inicio') logClaude = [];
  logClaude.push(dados.texto);
  desenharLogClaude();
  if (dados.tipo === 'fim') {
    avisar(dados.texto, dados.ok ? 'ok' : 'erro', 6000);
    if (ctx.aba === 'roteiros' && alvoAtual) render(alvoAtual, ctx);
  }
}

// ------------------------------------------------------------------ editor
function paraEdicao(roteiro) {
  const formatoVersoes = Array.isArray(roteiro?.versoes);
  const base = { ...(roteiro ?? {}) };
  delete base.versoes;
  const lista = formatoVersoes ? roteiro.versoes : [roteiro ?? { cenas: [] }];
  return {
    formatoVersoes,
    sujo: false,
    versoes: lista.map((v, i) => ({
      ...v,
      id: v.id ?? `v${i + 1}`,
      voz: v.voz ?? (formatoVersoes ? '' : base.voz ?? ''),
      legenda_post: v.legenda_post ?? base.legenda_post ?? '',
      hashtags: Array.isArray(v.hashtags ?? base.hashtags) ? (v.hashtags ?? base.hashtags).join(' ') : (v.hashtags ?? base.hashtags ?? ''),
      cenas: (v.cenas ?? []).map((c) => ({ ...c })),
    })),
  };
}

/** Monta o JSON para salvar: sempre no formato com "versoes" (o montar.js aceita os dois). */
function paraSalvar() {
  return {
    versoes: edicao.versoes.map((v) => {
      const saida = { ...v };
      if (!saida.voz) delete saida.voz;
      saida.hashtags = String(v.hashtags ?? '').split(/[\s,]+/).filter(Boolean);
      saida.cenas = v.cenas.map((c) => {
        const cena = { ...c };
        for (const k of ['arquivo', 'inicio', 'duracao']) if (cena[k] === '' || cena[k] == null) delete cena[k];
        return cena;
      });
      return saida;
    }),
  };
}

function htmlEditor(produto, vozes) {
  const v = edicao.versoes[versaoAtiva];
  return `
    <div class="cartao">
      <div class="cabecalho-aba" style="margin-bottom:10px">
        <div><h2 style="margin:0">${esc(produto.nome ?? selecionado)}</h2><small class="mono">${esc(selecionado)}</small></div>
        <div class="grupo-btn">
          <button class="btn secundario pequeno" id="btn-validar">Validar</button>
          <button class="btn pequeno" id="btn-salvar">Salvar roteiro</button>
        </div>
      </div>
      <div class="versoes-abas">
        ${edicao.versoes.map((x, i) => `<button class="btn ${i === versaoAtiva ? '' : 'secundario'} pequeno" data-versao="${i}">${esc(x.id)} <span id="dur-${esc(x.id)}" class="fraco"></span></button>`).join('')}
        ${edicao.versoes.length < 3 ? '<button class="btn fantasma pequeno" id="btn-nova-versao">+ versão</button>' : ''}
        ${edicao.versoes.length > 1 ? '<button class="btn perigo pequeno" id="btn-remover-versao">remover esta versão</button>' : ''}
      </div>
      <div class="campos duas" style="margin-bottom:10px">
        <label><span class="rotulo">Voz</span>
          <select data-campo="voz">
            <option value="">(automática)</option>
            ${vozes.map((z) => `<option ${z === v.voz ? 'selected' : ''}>${esc(z)}</option>`).join('')}
            ${v.voz && !vozes.includes(v.voz) ? `<option selected>${esc(v.voz)}</option>` : ''}
          </select></label>
        <label><span class="rotulo">Hashtags (separadas por espaço)</span><input data-campo="hashtags" value="${esc(v.hashtags)}"></label>
        <label class="inteira"><span class="rotulo">Legenda do post</span><textarea data-campo="legenda_post" rows="2">${esc(v.legenda_post)}</textarea></label>
      </div>
      <h3>Cenas</h3>
      <div id="cenas">
        ${v.cenas.map((c, i) => `
          <div class="cena" data-cena="${i}">
            <span class="n">${i + 1}</span>
            <select data-c="tipo" aria-label="Tipo da cena ${i + 1}">${TIPOS.map((t) => `<option ${t === c.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select>
            <input class="texto-tela" data-c="texto_tela" value="${esc(c.texto_tela)}" placeholder="Texto na tela (até 4 palavras)" aria-label="Texto na tela ${i + 1}">
            <textarea class="narracao" data-c="narracao" rows="2" placeholder="Narração" aria-label="Narração ${i + 1}">${esc(c.narracao)}</textarea>
            <div class="acoes-cena">
              <button class="btn fantasma pequeno" data-acao="subir" title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button class="btn fantasma pequeno" data-acao="descer" title="Descer" ${i === v.cenas.length - 1 ? 'disabled' : ''}>↓</button>
              <button class="btn perigo pequeno" data-acao="remover" title="Remover cena">✕</button>
            </div>
          </div>`).join('')}
      </div>
      <button class="btn fantasma pequeno" id="btn-nova-cena" style="margin-top:10px">+ cena</button>
      <div class="mensagens" id="mensagens"></div>
    </div>`;
}

function mostrarMensagens(r) {
  const el = $('#mensagens');
  if (!el) return;
  for (const [id, d] of Object.entries(r.duracoes ?? {})) {
    const s = $(`#dur-${CSS.escape(id)}`);
    if (s) s.textContent = `~${d}s`;
  }
  el.innerHTML = [
    ...(r.erros ?? []).map((e) => `<div class="e">✘ ${esc(e)}</div>`),
    ...(r.avisos ?? []).map((a) => `<div class="a">⚠ ${esc(a)}</div>`),
  ].join('') || '<div class="fraco">✔ Sem problemas.</div>';
}

async function validar() {
  try {
    mostrarMensagens(await api('validar-roteiro', { metodo: 'POST', corpo: paraSalvar() }));
  } catch (e) {
    avisar(e.message, 'erro');
  }
}

function ligarEditor(produto, vozes, ctx) {
  const area = $('#editor');
  const redesenhar = () => {
    area.innerHTML = htmlEditor(produto, vozes);
    ligarEditor(produto, vozes, ctx);
    validar();
  };
  const v = edicao.versoes[versaoAtiva];
  const marcarSujo = () => {
    edicao.sujo = true;
    clearTimeout(validarTimer);
    validarTimer = setTimeout(validar, 700);
  };

  $$('[data-campo]', area).forEach((el) => el.addEventListener('input', () => {
    v[el.dataset.campo] = el.value;
    marcarSujo();
  }));
  $$('.cena', area).forEach((linha) => {
    const i = Number(linha.dataset.cena);
    $$('[data-c]', linha).forEach((el) => el.addEventListener('input', () => {
      v.cenas[i][el.dataset.c] = el.value;
      marcarSujo();
    }));
    $$('[data-acao]', linha).forEach((b) => b.addEventListener('click', () => {
      const a = b.dataset.acao;
      if (a === 'remover') v.cenas.splice(i, 1);
      if (a === 'subir') [v.cenas[i - 1], v.cenas[i]] = [v.cenas[i], v.cenas[i - 1]];
      if (a === 'descer') [v.cenas[i + 1], v.cenas[i]] = [v.cenas[i], v.cenas[i + 1]];
      edicao.sujo = true;
      redesenhar();
    }));
  });
  $('#btn-nova-cena', area).addEventListener('click', () => {
    v.cenas.push({ tipo: 'foto', texto_tela: '', narracao: '' });
    edicao.sujo = true;
    redesenhar();
  });
  $$('[data-versao]', area).forEach((b) => b.addEventListener('click', () => {
    versaoAtiva = Number(b.dataset.versao);
    redesenhar();
  }));
  $('#btn-nova-versao', area)?.addEventListener('click', () => {
    const ids = new Set(edicao.versoes.map((x) => x.id));
    let n = edicao.versoes.length + 1;
    while (ids.has(`v${n}`)) n++;
    edicao.versoes.push({ ...structuredClone(v), id: `v${n}`, voz: '' });
    versaoAtiva = edicao.versoes.length - 1;
    edicao.sujo = true;
    redesenhar();
  });
  $('#btn-remover-versao', area)?.addEventListener('click', () => {
    if (!confirm(`Remover a versão ${v.id}? (o vídeo já gerado dela não é apagado)`)) return;
    edicao.versoes.splice(versaoAtiva, 1);
    versaoAtiva = 0;
    edicao.sujo = true;
    redesenhar();
  });
  $('#btn-validar', area).addEventListener('click', validar);
  $('#btn-salvar', area).addEventListener('click', async () => {
    try {
      const r = await api(`produto/${url(ctx.dia, selecionado)}/roteiro`, { metodo: 'PUT', corpo: paraSalvar() });
      edicao.sujo = false;
      mostrarMensagens(r);
      avisar('Roteiro salvo', 'ok');
    } catch (e) {
      if (e.dados?.erros) mostrarMensagens(e.dados);
      avisar(e.message, 'erro', 6000);
    }
  });
}

async function abrirProduto(pasta, ctx) {
  if (edicao?.sujo && !confirm('Há alterações não salvas. Descartar?')) return;
  selecionado = pasta;
  versaoAtiva = 0;
  $$('.item-roteiro').forEach((b) => b.classList.toggle('ativo', b.dataset.pasta === pasta));
  const area = $('#editor');
  area.innerHTML = '<div class="cartao fraco">Carregando…</div>';
  const d = await api(`produto/${url(ctx.dia, pasta)}/roteiro`);
  if (!d.roteiro) {
    area.innerHTML = `<div class="cartao vazio"><strong>Este produto ainda não tem roteiro</strong>
      Use "Gerar roteiros do dia" ou <button class="btn secundario pequeno" id="btn-criar-roteiro">criar do zero</button></div>`;
    $('#btn-criar-roteiro').addEventListener('click', () => {
      edicao = paraEdicao({ versoes: [{ id: 'v1', cenas: [{ tipo: 'clipe', texto_tela: '', narracao: '' }, { tipo: 'foto', texto_tela: 'Link na descrição', narracao: 'O link está na descrição!' }], legenda_post: '', hashtags: ['#achadinhos', '#shopee'] }] });
      edicao.sujo = true;
      area.innerHTML = htmlEditor(d.produto, d.vozes ?? []);
      ligarEditor(d.produto, d.vozes ?? [], ctx);
    });
    return;
  }
  edicao = paraEdicao(d.roteiro);
  area.innerHTML = htmlEditor(d.produto, d.vozes);
  ligarEditor(d.produto, d.vozes, ctx);
  mostrarMensagens(d);
}

// ------------------------------------------------------------------ render
export async function render(alvo, ctx) {
  alvoAtual = alvo;
  const [d, estado] = await Promise.all([api(`dia/${ctx.dia}`), api('estado')]);
  const semRoteiro = d.produtos.filter((p) => !p.tem_roteiro).length;
  const rodando = estado.claude.rodando;

  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Roteiros</h1><p>${d.produtos.length} produto(s) · ${semRoteiro} sem roteiro</p></div>
      <button class="btn grande" id="btn-gerar" ${rodando || semRoteiro === 0 || estado.claude.encontrado === false ? 'disabled' : ''}
        title="${semRoteiro === 0 ? 'Todos os produtos já têm roteiro' : 'Executa o Claude Code: escreve roteiro.json e prompts.md de cada produto sem roteiro'}">
        ${rodando ? 'Gerando…' : `Gerar roteiros do dia${semRoteiro ? ` (${semRoteiro})` : ''}`}
      </button>
    </div>
    <details class="cartao" id="painel-claude" ${rodando || logClaude.length ? 'open' : ''} style="margin-bottom:16px">
      <summary style="cursor:pointer;font-weight:600">Log do Claude</summary>
      <div class="log" id="log-claude" style="margin-top:10px;height:240px"></div>
    </details>
    ${d.produtos.length === 0 ? '<div class="cartao vazio"><strong>Nenhum produto neste dia</strong><a href="#novos">Cadastre produtos</a> primeiro.</div>' : `
    <div class="layout-roteiros">
      <div class="lista-roteiros">
        ${d.produtos.map((p) => `
          <button class="item-roteiro" data-pasta="${esc(p.pasta)}">
            <strong>${esc(p.numero)} · ${esc(p.nome)}</strong>
            <small>${p.tem_roteiro ? `${p.versoes.length} versão(ões): ${p.versoes.join(', ')}` : '<span style="color:var(--aviso)">sem roteiro</span>'}</small>
          </button>`).join('')}
      </div>
      <div id="editor"><div class="cartao vazio">Escolha um produto à esquerda para ver e editar o roteiro.</div></div>
    </div>`}
  `;
  desenharLogClaude();

  $('#btn-gerar')?.addEventListener('click', async () => {
    try {
      $('#painel-claude').open = true;
      await api(`dia/${ctx.dia}/roteiros/gerar`, { metodo: 'POST' });
      $('#btn-gerar').disabled = true;
      $('#btn-gerar').textContent = 'Gerando…';
    } catch (e) {
      avisar(e.message, 'erro', 6000);
    }
  });
  $$('.item-roteiro').forEach((b) => b.addEventListener('click', () => abrirProduto(b.dataset.pasta, ctx).catch((e) => avisar(e.message, 'erro'))));
  const reabrir = selecionado && d.produtos.find((p) => p.pasta === selecionado);
  if (reabrir) {
    edicao = null;
    await abrirProduto(selecionado, ctx);
  }
}
