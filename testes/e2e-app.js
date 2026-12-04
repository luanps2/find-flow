// Teste de ponta a ponta da interface nova (Início, Produzir, Meus vídeos, Painel, Mineração, Configurações).
//   npm run teste:app
// Sobe um painel próprio na porta 3399 com uma CÓPIA dos dados (pasta temporária) e a fila PAUSADA (nada é produzido
// de verdade). Os vídeos e a vitrine são os reais (só leitura). Abre num Edge/Chrome sem janela e confere as telas,
// também em largura de celular.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Navegador } from './e2e-painel.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORTA = 3399;
const BASE = `http://localhost:${PORTA}`;
const resultados = [];
const ok = (nome, cond, detalhe = '') => {
  resultados.push({ nome, ok: !!cond });
  console.log(`${cond ? '✔' : '✖'} ${nome}${detalhe ? ` — ${detalhe}` : ''}`);
};
const esperarMs = (ms) => new Promise((r) => setTimeout(r, ms));

async function subirPainel(dados) {
  const proc = spawn(process.execPath, [path.join(RAIZ, 'painel', 'servidor.js')], {
    cwd: RAIZ, env: { ...process.env, PORTA_PAINEL: String(PORTA), FINDFLOW_DADOS: dados, FINDFLOW_FILA_PAUSADA: '1' }, stdio: 'ignore', windowsHide: true,
  });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${BASE}/api/estado`)).ok) return proc; } catch { /* subindo */ }
    await esperarMs(500);
  }
  proc.kill();
  throw new Error('o painel de teste não subiu');
}

async function main() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'findflow-e2e-app-'));
  const dados = path.join(tmp, 'dados');
  mkdirSync(dados, { recursive: true });
  for (const n of ['finalistas.json', 'links_vitrine.json', 'categorias.json', 'ignorados.json']) {
    if (existsSync(path.join(RAIZ, 'dados', n))) copyFileSync(path.join(RAIZ, 'dados', n), path.join(dados, n));
  }
  const painel = await subirPainel(dados);
  const nav = new Navegador();
  await nav.abrir();
  const api = async (c, o) => (await fetch(`${BASE}/api/app/${c}`, o)).json();
  const inicio = Date.now();
  try {
    await nav.cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // ---------- Início ----------
    await nav.ir(`${BASE}/`);
    await nav.esperar(`document.querySelectorAll('#grade .produto').length > 0`, { nome: 'cards da vitrine' });
    const n = await nav.avaliar(`document.querySelectorAll('#grade .produto').length`);
    const vit = await api('vitrine');
    ok('Início: vitrine com os produtos reais da última busca', n > 0 && n <= vit.produtos.length, `${n} cards`);
    ok('Início: destaque (hero) com o produto de maior potencial', await nav.avaliar(`!document.querySelector('#hero').hidden && document.querySelector('#t-hero').textContent.length > 3`));
    ok('Início: cada card mostra o link de afiliado ou "gerando o seu link"', await nav.avaliar(`[...document.querySelectorAll('#grade .produto')].every((c) => c.querySelector('.link-afiliado code'))`));
    ok('Início: chips de nicho com contagem', await nav.avaliar(`document.querySelectorAll('#nichos .chip').length >= 2`));
    const ids = await nav.avaliar(`[...document.querySelectorAll('#grade [data-sel]:not(:disabled)')].slice(0, 2).map((c) => c.dataset.sel)`);
    for (const id of ids) await nav.clicar(`[data-sel="${id}"]`);
    ok('Início: marcar 2 produtos mostra "Gerar selecionados (2)"', await nav.avaliar(`!document.querySelector('#barra-selecao').hidden && /\\(2\\)/.test(document.querySelector('#gerar-sel').textContent)`));
    ok('Início: com a barra aberta o conteúdo ganha espaço embaixo (não cobre o rodapé)', await nav.avaliar(`document.body.classList.contains('com-selecao') && parseInt(getComputedStyle(document.querySelector('.principal')).paddingBottom) >= 120`));
    await nav.clicar('#gerar-sel');
    await nav.esperar(`document.querySelector('#barra-selecao').hidden`, { nome: 'fila recebeu os selecionados' });
    let f = await api('fila');
    ok('Início → fila: os 2 selecionados entraram na fila (pausada no teste)', f.itens.filter((x) => x.estado === 'na_fila').length === 2);
    const umMais = await nav.avaliar(`[...document.querySelectorAll('#grade [data-gerar]')].map((b) => b.dataset.gerar).find((x) => !${JSON.stringify(ids)}.includes(x))`);
    await nav.clicar(`#grade [data-gerar="${umMais}"]`);
    await esperarMs(800);
    f = await api('fila');
    ok('Início: "Gerar este" põe um produto na fila', f.itens.filter((x) => x.estado === 'na_fila').length === 3);

    // ---------- Produzir ----------
    await nav.ir(`${BASE}/produzir.html`);
    await nav.esperar(`document.querySelectorAll('#fila .fila-item').length === 3`, { nome: 'fila na tela' });
    const ultimo = f.itens[2].id;
    await nav.clicar(`[data-mover="topo"][data-id="${ultimo}"]`);
    await esperarMs(600);
    f = await api('fila');
    ok('Produzir: "passar para o começo" muda a ordem', f.itens.filter((x) => x.estado === 'na_fila')[0].id === ultimo);
    await nav.clicar(`[data-cancelar="${ultimo}"]`);
    await esperarMs(600);
    f = await api('fila');
    ok('Produzir: cancelar tira da fila', f.itens.find((x) => x.id === ultimo).estado === 'cancelado');
    await nav.esperar(`document.querySelector('[data-tentar="${ultimo}"]')`, { nome: 'botão tentar de novo' });
    await nav.clicar(`[data-tentar="${ultimo}"]`);
    await esperarMs(600);
    f = await api('fila');
    ok('Produzir: "Tentar de novo" volta para a fila', f.itens.find((x) => x.id === ultimo).estado === 'na_fila');
    ok('Produzir: resumo com tempo estimado', await nav.avaliar(`/cerca de/.test(document.querySelector('#resumo').textContent)`));

    // ---------- Meus vídeos ----------
    const vids = (await api('videos')).videos;
    await nav.ir(`${BASE}/videos.html`);
    await nav.esperar(`document.querySelector('#grade .video, #grade .vazio-estado')`, { nome: 'grade de vídeos' });
    ok('Meus vídeos: grade com os vídeos reais', await nav.avaliar(`document.querySelectorAll('#grade .video').length`) === vids.filter((v) => !v.postado_em).length, `${vids.length} vídeo(s)`);
    if (vids.length) {
      ok('Meus vídeos: link de afiliado com "Copiar link"', await nav.avaliar(`!!document.querySelector('#grade .video [data-copiar]')`));
      ok('Meus vídeos: Copiar post, Abrir pasta, Baixar, Marcar como postado e Apagar', await nav.avaliar(`['[data-post]','[data-abrir]','a[href*="baixar=1"]','[data-postado]','[data-apagar]'].every((s) => document.querySelector('#grade .video ' + s))`));
      const r = await fetch(`${BASE}${vids.find((v) => v.arquivo).arquivo}?baixar=1`, { method: 'HEAD' });
      ok('Meus vídeos: "Baixar" entrega o arquivo .mp4', r.ok && /attachment/.test(r.headers.get('content-disposition') ?? ''));
    }

    // ---------- Painel ----------
    await nav.ir(`${BASE}/painel.html`);
    await nav.esperar(`document.querySelectorAll('#kpis .kpi').length === 6 && document.querySelector('#linha svg')`, { nome: 'painel' });
    const saude = await api('saude');
    ok('Painel: 6 KPIs, gráfico de linha, rosca e medidor', await nav.avaliar(`document.querySelectorAll('#kpis .kpi').length === 6 && !!document.querySelector('#linha svg polyline') && !!document.querySelector('#medidor svg')`));
    ok('Painel: placa de vídeo real (nvidia-smi)', !saude.gpu || await nav.avaliar(`document.querySelector('#saude').textContent.includes(${JSON.stringify(saude.gpu?.nome ?? '')})`), saude.gpu?.nome ?? 'sem GPU NVIDIA');
    ok('Painel: tabela sem cortar a coluna de ações', await nav.avaliar(`(() => { const t = document.querySelector('#tabela'); return t.scrollWidth <= t.parentElement.clientWidth + 1; })()`));
    await nav.esperar(`!document.querySelector('#ganhos .esqueleto')`, { nome: 'ganhos', ms: 40000 });
    ok('Painel: bloco de ganhos respondeu (Shopee Afiliados)', await nav.avaliar(`document.querySelector('#ganhos').textContent.length > 10`));

    // ---------- Mineração e Configurações ----------
    await nav.ir(`${BASE}/mineracao.html`);
    await nav.esperar(`document.querySelector('#resumo').children.length > 0`, { nome: 'mineração' });
    ok('Mineração: resumo da última busca e agendamento', await nav.avaliar(`document.querySelector('#agenda').textContent.length > 20`));
    await nav.ir(`${BASE}/configuracoes.html`);
    await nav.esperar(`document.querySelector('#voz option')`, { nome: 'configurações' });
    ok('Configurações: voz, busca e produção à noite, premium', await nav.avaliar(`['#voz','#buscar-noite','#produzir-noite','#premium'].every((s) => document.querySelector(s))`));

    // ---------- LinkClip ----------
    await nav.ir(`${BASE}/linkclip.html?link=${encodeURIComponent('https://s.shopee.com.br/1CKA7IXo9')}`);
    await nav.esperar(`!document.querySelector('#produto').hidden || !document.querySelector('#erro-link').hidden`, { nome: 'LinkClip: produto', ms: 90000 });
    ok('LinkClip: link → produto com o seu link de afiliado e as cenas', await nav.avaliar(`!document.querySelector('#produto').hidden && !!document.querySelector('#produto [data-copiar]')`),
      await nav.avaliar(`document.querySelector('#erro-link').hidden ? '' : document.querySelector('#erro-link').textContent`));
    ok('LinkClip: sem o app de desktop, avisa para abrir pelo app (Conectar Shopee)', await nav.avaliar(`/app FindFlow/.test(document.querySelector('#shopee-texto').textContent)`));
    await nav.clicar('#abrir-avancado');
    await nav.esperar(`document.querySelector('#roteiro').value.length > 30`, { nome: 'LinkClip: roteiro', ms: 240000 });
    ok('LinkClip: roteiro escrito (até 1500 caracteres) e textos na tela', await nav.avaliar(`document.querySelector('#roteiro').value.length <= 1500 && document.querySelectorAll('#frases input').length === 5`));
    ok('LinkClip: grade de cenas com marcar/desmarcar', await nav.avaliar(`document.querySelectorAll('#cenas .cena').length > 0`));
    ok('LinkClip: cartão das cenas aparece com a fonte usada', await nav.avaliar(`!document.querySelector('#bloco-cenas').hidden && /Fonte: /.test(document.querySelector('#fonte').textContent)`));
    await nav.clicar('[data-opcao="quantidade"] [data-valor="3"]');
    ok('LinkClip: seletor de 1 a 6 vídeos atualiza o botão', await nav.avaliar(`/Gerar 3 vídeos/.test(document.querySelector('#gerar').textContent)`));
    ok('LinkClip: todas as opções (qualidade, anti-ban com 3 escolhas, voz, gancho, textos, legendas, música, duração)',
      await nav.avaliar(`['[data-opcao="qualidade"]','[data-opcao="antiBan"] [data-valor="foto_inicio"]','[data-opcao="antiBan"] [data-valor="figurinha"]','[data-opcao="antiBan"] [data-valor="as_duas"][aria-pressed="true"]','#voz','#gancho','[data-opcao="estilo"]','#legendas','[data-opcao="musicaModo"]','#vol','[data-opcao="duracao"]','#narracao','#reescrever'].every((x) => document.querySelector(x))`));
    await nav.ir(`${BASE}/sv-videos.html`);
    await nav.esperar(`document.querySelector('#lista .sv-item, #lista .vazio-estado')`, { nome: 'LinkClip: meus vídeos' });
    ok('LinkClip · Meus vídeos: Salvar, Compartilhar, Abrir, Apagar, Copiar link e Copiar post',
      await nav.avaliar(`!document.querySelector('#lista .sv-item') || ['a[href*="baixar=1"]','[data-compartilhar]','[data-abrir]','[data-apagar]','[data-copiar]','[data-post]'].every((x) => document.querySelector('#lista .sv-item ' + x))`));

    // ---------- tema e celular ----------
    await nav.ir(`${BASE}/?tema=escuro`);
    await nav.esperar(`document.querySelector('.lateral')`, { nome: 'tema' });
    ok('Tema escuro aplicado', await nav.avaliar(`getComputedStyle(document.body).backgroundColor === 'rgb(18, 20, 23)'`));
    await nav.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    const largas = [];
    for (const p of ['/', '/produzir.html', '/videos.html', '/painel.html', '/mineracao.html', '/configuracoes.html', '/linkclip.html', '/sv-videos.html']) {
      await nav.ir(`${BASE}${p}`);
      await nav.esperar(`document.querySelector('.nav-inferior')`, { nome: `celular ${p}` });
      await esperarMs(1200);
      if (!(await nav.avaliar(`document.documentElement.scrollWidth <= innerWidth`))) largas.push(p);
    }
    ok('Celular (390 px): nenhuma tela com rolagem para o lado', !largas.length, largas.join(', '));
    await nav.ir(`${BASE}/videos.html`);
    await nav.esperar(`document.querySelector('#grade .video, #grade .vazio-estado')`, { nome: 'vídeos no celular' });
    ok('Celular: "Abrir pasta" escondido (Baixar fica)', await nav.avaliar(`!document.querySelector('#grade [data-abrir]')`));
    ok('Sem erros de JavaScript nas telas', nav.erros.length === 0, nav.erros.slice(0, 3).join(' | '));
  } finally {
    await nav.fechar();
    painel.kill();
    rmSync(tmp, { recursive: true, force: true });
  }
  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\n${resultados.length - falhas}/${resultados.length} verificações OK em ${Math.round((Date.now() - inicio) / 1000)}s`);
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
