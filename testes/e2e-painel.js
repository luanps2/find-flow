#!/usr/bin/env node
// Teste de ponta a ponta do painel num navegador real (Microsoft Edge em modo automático),
// controlado pelo protocolo DevTools (CDP) — sem instalar nada.
//
//   1) suba o painel:  npm run painel
//   2) rode:           npm run teste:painel   [-- --dia AAAA-MM-DD] [--sem-claude]
//
// Percorre: Novos produtos → Gerar roteiros (Claude) → Material (upload, prompts, remover)
// → Montagem (+ trava, + refazer) → Postar (copiar, marcar postado) → Hoje → Histórico.
// Capturas de tela em testes/capturas/.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { ffmpeg } from '../src/exec.js';
import { dataLocal } from '../src/log.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const DIA = args.includes('--dia') ? args[args.indexOf('--dia') + 1] : dataLocal();
const SEM_CLAUDE = args.includes('--sem-claude');
const BASE = 'http://localhost:3333';
const CAPTURAS = path.join(RAIZ, 'testes', 'capturas');
const PORTA_CDP = 9333;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const resultados = [];
function ok(nome, cond, detalhe = '') {
  resultados.push({ nome, ok: !!cond, detalhe });
  console.log(`${cond ? '✔' : '✘'} ${nome}${detalhe ? ` — ${detalhe}` : ''}`);
}

// ------------------------------------------------------------------ Edge + CDP
function acharEdge() {
  const c = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  return c.find((p) => existsSync(p));
}

export class Navegador {
  async abrir() {
    const exe = acharEdge();
    if (!exe) throw new Error('Microsoft Edge não encontrado');
    this.perfil = mkdtempSync(path.join(os.tmpdir(), 'edge-teste-'));
    this.proc = spawn(exe, [
      '--headless=new', `--remote-debugging-port=${PORTA_CDP}`, `--user-data-dir=${this.perfil}`,
      '--window-size=1400,1000', '--no-first-run', '--no-default-browser-check', '--mute-audio', 'about:blank',
    ], { stdio: 'ignore' });
    let alvo;
    for (let i = 0; i < 50 && !alvo; i++) {
      await espera(200);
      try {
        alvo = (await (await fetch(`http://127.0.0.1:${PORTA_CDP}/json/list`)).json()).find((t) => t.type === 'page');
      } catch { /* ainda subindo */ }
    }
    if (!alvo) throw new Error('Edge não abriu a porta de depuração');
    this.ws = new WebSocket(alvo.webSocketDebuggerUrl);
    await new Promise((r, j) => { this.ws.onopen = r; this.ws.onerror = j; });
    this.id = 0;
    this.pendentes = new Map();
    this.erros = [];
    this.ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && this.pendentes.has(msg.id)) {
        const { resolve, reject } = this.pendentes.get(msg.id);
        this.pendentes.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
      if (msg.method === 'Runtime.exceptionThrown') this.erros.push(msg.params.exceptionDetails?.exception?.description ?? 'exceção');
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') this.erros.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    };
    await this.cmd('Page.enable');
    await this.cmd('Runtime.enable');
    await this.cmd('DOM.enable');
    await this.cmd('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
  }

  cmd(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pendentes.set(id, { resolve, reject }));
  }

  async avaliar(expr) {
    const r = await this.cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  async esperar(expr, { ms = 20000, nome = expr } = {}) {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      try { if (await this.avaliar(expr)) return true; } catch { /* ainda não */ }
      await espera(250);
    }
    throw new Error(`Tempo esgotado esperando: ${nome}`);
  }

  async ir(url) {
    await this.cmd('Page.navigate', { url });
    await this.esperar('document.readyState === "complete"');
  }

  async clicar(seletor) {
    const achou = await this.avaliar(`(() => { const el = document.querySelector(${JSON.stringify(seletor)}); if (!el) return false; el.scrollIntoView({block:'center'}); el.click(); return true; })()`);
    if (!achou) throw new Error(`Elemento não encontrado: ${seletor}`);
  }

  async preencher(seletor, valor) {
    await this.avaliar(`(() => { const el = document.querySelector(${JSON.stringify(seletor)}); el.value = ${JSON.stringify(valor)}; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  }

  /** Simula escolher arquivos num <input type=file> (dispara o "change" como um usuário). */
  async enviarArquivos(seletor, arquivos) {
    const { root } = await this.cmd('DOM.getDocument', { depth: -1 });
    const { nodeId } = await this.cmd('DOM.querySelector', { nodeId: root.nodeId, selector: seletor });
    if (!nodeId) throw new Error(`Input não encontrado: ${seletor}`);
    await this.cmd('DOM.setFileInputFiles', { nodeId, files: arquivos });
  }

  async capturar(nome, { inteira = true } = {}) {
    mkdirSync(CAPTURAS, { recursive: true });
    let clip;
    if (inteira) {
      const { contentSize } = await this.cmd('Page.getLayoutMetrics');
      clip = { x: 0, y: 0, width: contentSize.width, height: Math.min(contentSize.height, 6000), scale: 1 };
    }
    const { data } = await this.cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: inteira, ...(clip ? { clip } : {}) });
    const arq = path.join(CAPTURAS, `${nome}.png`);
    writeFileSync(arq, Buffer.from(data, 'base64'));
    return arq;
  }

  async fechar() {
    try { this.ws?.close(); } catch { /* */ }
    this.proc?.kill();
    await espera(500);
    try { rmSync(this.perfil, { recursive: true, force: true }); } catch { /* Edge ainda segurando arquivos */ }
  }
}

// ------------------------------------------------------------------ arquivos de teste (nomes com espaço e acento)
async function criarArquivosTeste() {
  const pasta = mkdtempSync(path.join(os.tmpdir(), 'material-teste-'));
  const img = (nome, cor, tam, corProd) => ffmpeg(['-f', 'lavfi', '-i',
    `color=c=${cor}:s=${tam},drawbox=x=iw*0.32:y=ih*0.25:w=iw*0.36:h=ih*0.5:color=${corProd}:t=fill`,
    '-frames:v', '1', path.join(pasta, nome)]);
  await img('foto frente ação.jpg', '0xEFF3F6', '1080x1080', '0x1F6FB2');
  await img('foto lateral café.png', '0xF6F1EA', '1200x900', '0x1F6FB2');
  await img('modelo usando.webp', '0xF3ECF2', '900x1200', '0x9B3D78');
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=0xE8EEF2:s=1080x1920:r=30:d=6[bg];color=c=0x1F6FB2:s=420x700:r=30:d=6[p];[bg][p]overlay=x=\'330+80*sin(t)\':y=600',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', path.join(pasta, 'clipe do gancho.mp4')]);
  writeFileSync(path.join(pasta, 'documento.pdf'), 'não é imagem');
  return pasta;
}

const api = async (c) => (await fetch(`${BASE}/api/${c}`)).json();

// ------------------------------------------------------------------ fluxo
async function main() {
  try {
    await fetch(`${BASE}/api/estado`);
  } catch {
    console.error('O painel não está rodando. Abra outro terminal e rode: npm run painel');
    process.exit(1);
  }
  console.log(`Teste do painel — dia ${DIA}\n`);
  const arquivos = await criarArquivosTeste();
  const nav = new Navegador();
  await nav.abrir();
  const inicio = Date.now();

  try {
    // ---- abrir o painel no dia ----
    await nav.ir(`${BASE}/#hoje`);
    await nav.avaliar(`sessionStorage.setItem('dia', '${DIA}')`);
    // recarrega de verdade (trocar só o "#" da URL não relê o dia guardado)
    await nav.cmd('Page.reload', { ignoreCache: true });
    await espera(500);
    await nav.esperar('document.readyState === "complete"');
    await nav.esperar('document.querySelector(".numero strong")', { nome: 'cards do dia' });
    // trocar o confirm() e a área de transferência por versões que registram (headless não tem clipboard)
    const preparar = `window.confirm = () => true; window.__copiado = [];
      navigator.clipboard.writeText = async (t) => { window.__copiado.push(t); };`;
    await nav.avaliar(preparar);
    ok('Painel abre na aba Hoje', await nav.avaliar('document.querySelector(".abas a.ativa").textContent === "Hoje"'));
    await nav.capturar('01-hoje-inicio');

    // ---- NOVOS PRODUTOS ----
    await nav.clicar('a[data-aba="novos"]');
    await nav.esperar('document.querySelector("#form-novos")');
    const nomeTeste = 'Garrafa Squeeze Térmica 750ml';
    await nav.preencher('input[name="nome"]', nomeTeste);
    await nav.preencher('input[name="preco"]', 'R$ 39,90');
    await nav.preencher('input[name="link"]', 'https://s.shopee.com.br/TESTE6');
    await nav.preencher('textarea[name="observacoes"]', 'mantém gelado por 12 horas, tampa antivazamento, mais de 5 mil vendidos');
    await nav.clicar('#btn-criar');
    await nav.esperar('document.querySelector("#resultado-novos h2")', { nome: 'resultado da criação' });
    const criado = await nav.avaliar('document.querySelector("#resultado-novos").textContent');
    let pastaNova = criado.match(/\d{3}_garrafa-squeeze[\w-]*/)?.[0];
    const jaExistia = !pastaNova && /já existe/.test(criado);
    if (jaExistia) pastaNova = (await api(`dia/${DIA}`)).produtos.find((p) => p.nome === nomeTeste)?.pasta;
    ok('Criar produto pelo formulário', !!pastaNova, `${pastaNova}${jaExistia ? ' (já existia de um teste anterior)' : ''}`);
    await nav.capturar('02-novos-produtos');
    // repetido não duplica
    await nav.preencher('input[name="nome"]', nomeTeste);
    await nav.preencher('input[name="link"]', 'https://s.shopee.com.br/TESTE6');
    await nav.clicar('#btn-criar');
    await nav.esperar('document.querySelector("#resultado-novos h2")?.textContent.startsWith("0 produto")', { nome: 'aviso de repetido' });
    ok('Produto repetido é ignorado', true);

    // ---- ROTEIROS (Claude) ----
    await nav.clicar('a[data-aba="roteiros"]');
    await nav.esperar('document.querySelector("#btn-gerar")');
    const precisaClaude = !(await api(`produto/${DIA}/${encodeURIComponent(pastaNova)}/roteiro`)).roteiro;
    if (!SEM_CLAUDE && !precisaClaude) console.log('  (o produto de teste já tem roteiro — pulando o Claude)');
    if (!SEM_CLAUDE && precisaClaude) {
      await nav.clicar('#btn-gerar');
      // o log da rodada anterior (histórico) é limpo quando a nova começa: espera isso antes de esperar o fim
      await nav.esperar('!/Terminou|terminou com erro/.test(document.querySelector("#log-claude")?.textContent ?? "")', { nome: 'Claude começar' });
      console.log('  … Claude gerando roteiros (pode levar alguns minutos)');
      await nav.esperar('document.querySelector("#log-claude")?.textContent.includes("Terminou") || document.querySelector("#log-claude")?.textContent.includes("terminou com erro")', { ms: 15 * 60 * 1000, nome: 'Claude terminar' });
      await espera(1500);
      await nav.capturar('03-roteiros-claude');
      const r = await api(`produto/${DIA}/${encodeURIComponent(pastaNova)}/roteiro`);
      ok('Claude gerou o roteiro do produto novo', !!r.roteiro && r.erros.length === 0,
        r.roteiro ? `${r.versoes.length} versões, ${JSON.stringify(r.duracoes)}${r.erros.length ? ` ERROS: ${r.erros.join('; ')}` : ''}` : 'sem roteiro');
      const m = await api(`produto/${DIA}/${encodeURIComponent(pastaNova)}/material`);
      ok('Claude escreveu o prompts.md', !!m.prompts.modelo && !!m.prompts.clipe);
    }

    // editor: abre o roteiro do produto novo (ou o 001), edita, tenta salvar com preço (deve bloquear), salva certo
    const temRoteiroNovo = !!(await api(`produto/${DIA}/${encodeURIComponent(pastaNova)}/roteiro`)).roteiro;
    const alvoEditor = temRoteiroNovo ? pastaNova : (await api(`dia/${DIA}`)).produtos.find((p) => p.tem_roteiro).pasta;
    await nav.ir(`${BASE}/#roteiros`);
    await nav.avaliar(preparar);
    await nav.esperar(`document.querySelector('.item-roteiro[data-pasta="${alvoEditor}"]')`);
    await nav.clicar(`.item-roteiro[data-pasta="${alvoEditor}"]`);
    await nav.esperar('document.querySelector("#btn-salvar")', { nome: 'editor aberto' });
    const textoOriginal = await nav.avaliar('document.querySelector(".cena:last-child [data-c=texto_tela]").value');
    await nav.preencher('.cena:last-child [data-c=texto_tela]', 'Só R$ 39,90');
    await nav.clicar('#btn-salvar');
    await nav.esperar('document.querySelector("#mensagens .e")', { nome: 'erro de preço' });
    ok('Editor bloqueia preço no roteiro', (await nav.avaliar('document.querySelector("#mensagens").textContent')).includes('valor'));
    await nav.preencher('.cena:last-child [data-c=texto_tela]', textoOriginal || 'Link na descrição');
    await nav.clicar('#btn-salvar');
    await nav.esperar('[...document.querySelectorAll(".toast")].some(t => t.textContent.includes("Roteiro salvo"))', { nome: 'roteiro salvo' });
    ok('Editor salva o roteiro', true);
    await nav.capturar('04-roteiros-editor');

    // ---- MATERIAL ----
    await nav.clicar('a[data-aba="material"]');
    const sel = (sub) => `.cartao-material[data-pasta="${pastaNova}"] [data-entrada="${sub}"]`;
    await nav.esperar(`document.querySelector('${sel('fotos')}')`, { nome: 'cartão do produto novo' });
    await nav.avaliar(preparar);
    await nav.enviarArquivos(sel('fotos'), [path.join(arquivos, 'foto frente ação.jpg'), path.join(arquivos, 'foto lateral café.png')]);
    await nav.esperar(`document.querySelectorAll('.cartao-material[data-pasta="${pastaNova}"] [data-zona="fotos"] .mini').length === 2`, { nome: '2 fotos enviadas' });
    ok('Upload de fotos (nomes com espaço e acento)', true);
    await nav.enviarArquivos(sel('modelo'), [path.join(arquivos, 'modelo usando.webp')]);
    await nav.esperar(`document.querySelectorAll('.cartao-material[data-pasta="${pastaNova}"] [data-zona="modelo"] .mini').length === 1`, { nome: 'modelo enviada' });
    await nav.enviarArquivos(sel('clipes'), [path.join(arquivos, 'clipe do gancho.mp4')]);
    await nav.esperar(`document.querySelectorAll('.cartao-material[data-pasta="${pastaNova}"] [data-zona="clipes"] .mini').length === 1`, { nome: 'clipe enviado' });
    ok('Upload da modelo (webp) e do clipe (mp4)', true);
    await nav.enviarArquivos(sel('fotos'), [path.join(arquivos, 'documento.pdf')]);
    await nav.esperar('[...document.querySelectorAll(".toast")].some(t => t.textContent.includes("não aceito"))', { nome: 'recusa do pdf' });
    ok('Arquivo de tipo errado é recusado', true);
    const st = await api(`dia/${DIA}`);
    const pNovo = st.produtos.find((p) => p.pasta === pastaNova);
    ok('status.json atualizado com o material', pNovo.material.fotos === 2 && pNovo.material.modelo === 1 && pNovo.material.clipes === 1, JSON.stringify(pNovo.material));
    if (temRoteiroNovo) {
      await nav.clicar(`.cartao-material[data-pasta="${pastaNova}"] [data-copiar="modelo"]`);
      await nav.clicar(`.cartao-material[data-pasta="${pastaNova}"] [data-copiar="clipe"]`);
      const copiados = await nav.avaliar('window.__copiado');
      ok('Copiar prompt da modelo e do clipe', copiados.length === 2 && copiados.every((t) => t.length > 40), copiados.map((t) => `${t.slice(0, 50)}…`).join(' | '));
    }
    // fotos do produto 005 (tinha roteiro, mas nenhuma imagem)
    const p005 = st.produtos.find((p) => p.numero === '005' && p.material.fotos === 0);
    if (p005) {
      await nav.enviarArquivos(`.cartao-material[data-pasta="${p005.pasta}"] [data-entrada="fotos"]`, [path.join(arquivos, 'foto frente ação.jpg')]);
      await nav.esperar(`document.querySelectorAll('.cartao-material[data-pasta="${p005.pasta}"] [data-zona="fotos"] .mini').length === 1`);
    }
    // remover: envia uma foto extra e remove
    await nav.enviarArquivos(sel('fotos'), [path.join(arquivos, 'foto frente ação.jpg')]);
    await nav.esperar(`document.querySelectorAll('.cartao-material[data-pasta="${pastaNova}"] [data-zona="fotos"] .mini').length === 3`);
    await nav.clicar(`.cartao-material[data-pasta="${pastaNova}"] [data-zona="fotos"] .mini:last-child button`);
    await nav.esperar(`document.querySelectorAll('.cartao-material[data-pasta="${pastaNova}"] [data-zona="fotos"] .mini').length === 2`, { nome: 'remoção' });
    ok('Remover arquivo pela miniatura', true);
    await nav.capturar('05-material');

    // ---- MONTAGEM ----
    await nav.clicar('a[data-aba="montagem"]');
    await nav.esperar('document.querySelector("#btn-montar") && !document.querySelector("#btn-montar").disabled');
    await nav.avaliar(preparar);
    await nav.clicar('#btn-montar');
    await nav.esperar('document.querySelector("#btn-montar")?.disabled', { nome: 'montagem iniciada' });
    // trava: segunda montagem ao mesmo tempo deve ser recusada (pela API, como faria um 2º clique/aba)
    const segunda = await nav.avaliar(`fetch('/api/dia/${DIA}/montar', {method:'POST', headers:{'X-Painel':'1','Content-Type':'application/json'}, body:'{}'}).then(r => r.status)`);
    ok('Não permite duas montagens ao mesmo tempo', segunda === 409, `2ª tentativa → HTTP ${segunda}`);
    await nav.esperar('[...document.querySelectorAll(".barra > i")].some(i => parseFloat(i.style.width) > 0 && parseFloat(i.style.width) < 100)', { ms: 60000, nome: 'barra de progresso andando' });
    await espera(4000);
    await nav.capturar('06-montagem-andamento');
    ok('Barra de progresso e log ao vivo', (await nav.avaliar('document.querySelector("#log-montagem").children.length')) > 3);
    await nav.esperar('document.querySelector("#btn-montar") && !document.querySelector("#btn-montar").disabled', { ms: 15 * 60 * 1000, nome: 'montagem terminar' });
    await espera(1000);
    const diaDepois = await api(`dia/${DIA}`);
    const novoDepois = diaDepois.produtos.find((p) => p.pasta === pastaNova);
    ok('Montagem gerou os vídeos do produto novo', novoDepois.prontos.length >= 1 && novoDepois.prontos.length === novoDepois.versoes.length, `${novoDepois.prontos.join(', ')}`);
    await nav.capturar('07-montagem-fim');

    // refazer um vídeo
    const antes = (await api(`dia/${DIA}/postar`)).videos.length;
    await nav.clicar(`[data-refazer="${pastaNova}"][data-versao="v1"]`);
    await nav.esperar('document.querySelector("#btn-montar")?.disabled', { ms: 10000, nome: 'refazer iniciado' });
    await nav.esperar('document.querySelector("#btn-montar") && !document.querySelector("#btn-montar").disabled', { ms: 5 * 60 * 1000, nome: 'refazer terminar' });
    const logRefazer = await nav.avaliar('document.querySelector("#log-montagem").textContent');
    ok('Refazer um vídeo específico', logRefazer.includes(`[${pastaNova}] [v1] Concluído`) && (await api(`dia/${DIA}/postar`)).videos.length === antes);

    // ---- POSTAR ----
    await nav.clicar('a[data-aba="postar"]');
    await nav.esperar('document.querySelector(".cartao-video")', { nome: 'grade de vídeos' });
    await nav.avaliar(preparar);
    const nVideos = await nav.avaliar('document.querySelectorAll(".cartao-video").length');
    ok('Grade de vídeos do _PARA_POSTAR', nVideos === antes, `${nVideos} vídeos`);
    await nav.esperar('[...document.querySelectorAll(".cartao-video video")].slice(0, 2).every(v => v.readyState >= 1)', { nome: 'prévia carregar' });
    ok('Player de prévia carrega o vídeo', true);
    const iNovo = await nav.avaliar(`[...document.querySelectorAll('.cartao-video strong')].findIndex(s => s.textContent.includes('garrafa-squeeze'))`);
    const cartaoSel = `.cartao-video[data-i="${iNovo}"]`;
    await nav.clicar(`${cartaoSel} [data-acao="legenda"]`);
    await nav.clicar(`${cartaoSel} [data-acao="link"]`);
    const cop = await nav.avaliar('window.__copiado');
    ok('Copiar legenda e link', cop.length === 2 && cop[1] === 'https://s.shopee.com.br/TESTE6' && !/R\$|39,90/.test(cop[0]), `legenda: "${cop[0]?.slice(0, 60)}…" | link: ${cop[1]}`);
    const linkBaixar = await nav.avaliar(`document.querySelector('${cartaoSel} a[download]').href`);
    const resp = await fetch(linkBaixar);
    ok('Baixar vídeo', resp.ok && /attachment/.test(resp.headers.get('content-disposition') ?? ''), resp.headers.get('content-disposition'));
    await nav.clicar(`${cartaoSel} [data-acao="postado"]`);
    await nav.esperar(`document.querySelector('${cartaoSel}.postado')`, { nome: 'marcado como postado' });
    ok('Marcar como postado', true);
    await nav.capturar('08-postar');

    // ---- HOJE (contagem de postados) ----
    await nav.clicar('a[data-aba="hoje"]');
    await nav.esperar('document.querySelector(".numero.info strong")');
    const postados = await nav.avaliar('Number(document.querySelector(".numero.info strong").textContent)');
    ok('Dashboard conta os postados', postados >= 1, `${postados} postado(s)`);
    await nav.capturar('09-hoje-fim');

    // ---- HISTÓRICO ----
    await nav.clicar('a[data-aba="historico"]');
    await nav.esperar(`document.querySelector('tr[data-dia="${DIA}"]')`, { nome: 'linha do dia no histórico' });
    ok('Histórico lista o dia', true, await nav.avaliar(`document.querySelector('tr[data-dia="${DIA}"]').innerText.replace(/\\s+/g, ' ')`));
    await nav.capturar('10-historico');

    // ---- celular ----
    await nav.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await nav.ir(`${BASE}/#material`);
    await nav.esperar('document.querySelector(".zona")');
    await espera(800);
    const rolagemLateral = await nav.avaliar('document.documentElement.scrollWidth > window.innerWidth + 2');
    ok('Layout de celular sem rolagem lateral', !rolagemLateral);
    await nav.capturar('11-celular-material', { inteira: false });

    ok('Sem erros de JavaScript na página', nav.erros.length === 0, nav.erros.slice(0, 3).join(' | '));
  } catch (e) {
    ok('Fluxo completo', false, e.message);
    try { await nav.capturar('erro'); } catch { /* */ }
  } finally {
    await nav.fechar();
    rmSync(arquivos, { recursive: true, force: true });
  }

  const falhas = resultados.filter((r) => !r.ok);
  console.log(`\n${resultados.length - falhas.length}/${resultados.length} verificações OK em ${Math.round((Date.now() - inicio) / 1000)}s. Capturas em ${path.relative(RAIZ, CAPTURAS)}/`);
  process.exit(falhas.length ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
