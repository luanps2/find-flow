#!/usr/bin/env node
// Teste de ponta a ponta da PRODUÇÃO AUTOMÁTICA no navegador (Edge headless, CDP),
// no MODO TESTE — produtos de exemplo, sem GPU e sem chaves.
//
//   1) suba o painel:  npm run painel
//   2) rode:           npm run teste:producao   [-- --dia AAAA-MM-DD]
//
// Percorre: Configurações (salvar + validação) → Minerar (buscar, escolher, criar)
// → Hoje: Produzir o dia (estimativa de tempo, etapas ao vivo, relatório) → trava (2ª produção)
// → Material (storyboard, prancha, refazer imagem) → Postar.
// O config.json é restaurado no fim. Capturas em testes/capturas/.
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Navegador } from './e2e-painel.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const DIA = args.includes('--dia') ? args[args.indexOf('--dia') + 1] : '2030-01-02';
const BASE = 'http://localhost:3333';
const ARQ_CONFIG = path.join(RAIZ, 'config.json');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const resultados = [];
function ok(nome, cond, detalhe = '') {
  resultados.push({ nome, ok: !!cond, detalhe });
  console.log(`${cond ? '✔' : '✘'} ${nome}${detalhe ? ` — ${detalhe}` : ''}`);
}

async function api(caminho, { metodo = 'GET', corpo } = {}) {
  const r = await fetch(`${BASE}/api/${caminho}`, {
    method: metodo,
    headers: { 'X-Painel': '1', 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, dados: await r.json().catch(() => ({})) };
}

async function main() {
  try {
    await fetch(`${BASE}/api/estado`);
  } catch {
    console.error('O painel não está rodando. Abra outro terminal e rode: npm run painel');
    process.exit(1);
  }
  console.log(`Teste da produção automática (MODO TESTE) — dia ${DIA}\n`);
  const configOriginal = readFileSync(ARQ_CONFIG, 'utf8');
  const nav = new Navegador();
  await nav.abrir();
  const inicio = Date.now();
  const preparar = `window.confirm = (t) => { (window.__confirmacoes ??= []).push(t); return true; };`;

  try {
    await nav.ir(`${BASE}/avancado.html#configuracoes`);
    await nav.avaliar(`sessionStorage.setItem('dia', '${DIA}')`);
    // recarrega de verdade (trocar só o "#" da URL não relê o dia guardado)
    await nav.cmd('Page.reload', { ignoreCache: true });
    await espera(500);
    await nav.esperar('document.readyState === "complete"');
    const diaNaTela = await nav.avaliar('document.querySelector("#dia").value');
    if (diaNaTela !== DIA) throw new Error(`O painel abriu no dia ${diaNaTela}, não em ${DIA}`);

    // ---- CONFIGURAÇÕES ----
    await nav.avaliar(preparar);
    await nav.esperar('document.querySelectorAll("[data-caminho]").length > 20', { nome: 'campos de configuração' });
    const nCampos = await nav.avaliar('document.querySelectorAll("[data-caminho]").length');
    const chaves = await nav.avaliar('document.querySelectorAll(".lista-chaves li").length');
    ok('Configurações: formulário com os campos e o status das chaves (só Shopee)', nCampos > 20 && chaves === 2, `${nCampos} campos, ${chaves} chaves`);
    const semCampoRemovido = await nav.avaliar('!document.querySelector(\'[data-caminho^="video_ia"], [data-caminho^="imagem_ia"], [data-caminho^="custo"], [data-caminho^="provedores"]\')');
    ok('Configurações: sem campos de API paga, custo ou provedores', semCampoRemovido);
    // valor inválido não grava
    await nav.preencher('[data-caminho="mineracao.oportunidade.nota_minima"]', '9');
    await nav.clicar('#btn-salvar-cfg');
    await nav.esperar('[...document.querySelectorAll(".toast.erro")].some((t) => t.textContent.includes("Nota mínima"))', { nome: 'erro de validação' });
    ok('Configurações: valor inválido é recusado', readFileSync(ARQ_CONFIG, 'utf8') === configOriginal);
    // valores válidos gravam
    await nav.preencher('[data-caminho="mineracao.oportunidade.nota_minima"]', '4.5');
    await nav.preencher('[data-caminho="mineracao.quantidade"]', '2');
    await nav.preencher('[data-caminho="produzir.versoes"]', '2');
    // só o gancho animado (2 clipes no total); entrega no HD testada à parte
    await nav.preencher('[data-caminho="comfy.video.cenas_animadas"]', 'gancho');
    await nav.avaliar('document.querySelector(\'[data-caminho="armazenamento.mover_finais"]\').checked = false');
    await nav.clicar('#btn-salvar-cfg');
    await nav.esperar('[...document.querySelectorAll(".toast.ok")].some((t) => t.textContent.includes("salvas"))', { nome: 'salvar configurações' });
    const salvo = JSON.parse(readFileSync(ARQ_CONFIG, 'utf8'));
    ok('Configurações: salvas no config.json', salvo.mineracao.quantidade === 2 && salvo.produzir.versoes === 2
      && salvo.comfy?.video?.cenas_animadas === 'gancho' && salvo.armazenamento?.mover_finais === false);
    await nav.capturar('p01-configuracoes');

    // ---- MINERAR ----
    await nav.clicar('a[data-aba="minerar"]');
    await nav.esperar('document.querySelector("#form-minerar")');
    await nav.avaliar(preparar);
    await nav.avaliar('document.querySelector("[name=teste]").checked = true');
    await nav.clicar('#btn-buscar');
    await nav.esperar('document.querySelectorAll(".tabela tbody tr").length > 0', { nome: 'candidatos', ms: 30000 });
    const linhas = await nav.avaliar('document.querySelectorAll(".tabela tbody tr").length');
    const marcadas = await nav.avaliar('document.querySelectorAll(".tabela tbody input:checked").length');
    ok('Minerar: busca do Modo teste lista candidatos com pontuação', linhas > 5 && marcadas === 2, `${linhas} candidatos, ${marcadas} marcados`);
    await nav.capturar('p02-minerar');
    // deixa só o primeiro marcado e cria
    await nav.avaliar('[...document.querySelectorAll(".tabela tbody input:checked")].slice(1).forEach((c) => { c.checked = false; c.dispatchEvent(new Event("change")); })');
    await nav.clicar('#btn-criar-minerados');
    await nav.esperar('document.querySelector("#criados-minerar h2")', { nome: 'produtos criados', ms: 60000 });
    const criados = await nav.avaliar('document.querySelector("#criados-minerar h2").textContent');
    ok('Minerar: cria o produto escolhido (foto + links)', criados.startsWith('1 produto'), criados);
    const dia1 = (await api(`dia/${DIA}`)).dados;
    const p1 = dia1.produtos[0];
    ok('Produto minerado tem foto e é marcado como teste', p1?.material.fotos === 1 && p1?.teste, p1?.pasta);
    const historico = JSON.parse(readFileSync(path.join(RAIZ, 'dados', 'minerados.json'), 'utf8'));
    ok('Modo teste não grava no histórico da mineração', !Object.values(historico.itens ?? {}).some((v) => v.dia === DIA));

    // ---- HOJE: PRODUZIR O DIA ----
    await nav.clicar('a[data-aba="hoje"]');
    await nav.esperar('document.querySelector("#btn-produzir")');
    await nav.avaliar(preparar);
    const est = await nav.avaliar('document.querySelector("#estimativa").textContent');
    ok('Hoje: mostra a estimativa de tempo (sem dinheiro) antes de rodar', /min|h\b/.test(est) && !/US\$|custo|gasto/i.test(est), est.replace(/\s+/g, ' ').trim());
    await nav.avaliar('document.querySelector("#chk-teste").checked = true');
    await nav.clicar('#btn-produzir');
    await nav.esperar('window.__confirmacoes?.some((t) => t.includes("Este lote deve levar"))', { nome: 'confirmação com o tempo' });
    ok('Produzir pede confirmação com "Este lote deve levar ~X min"', true, (await nav.avaliar('window.__confirmacoes.at(-1)')).split('\n')[0]);
    await nav.esperar('document.querySelector(".etapas-producao li.rodando, .etapas-producao li.ok")', { nome: 'etapas ao vivo', ms: 30000 });
    // segunda produção ao mesmo tempo: recusada
    const segunda = await api(`dia/${DIA}/produzir`, { metodo: 'POST', corpo: { teste: true } });
    ok('Trava: não roda duas produções ao mesmo tempo', segunda.status === 409, segunda.dados.erro);
    await espera(2500);
    await nav.capturar('p03-produzindo');
    console.log('  … produzindo (Modo teste), leva cerca de 1 minuto');
    await nav.esperar('document.querySelector(".relatorio") && !document.querySelector("#btn-produzir")?.disabled', { nome: 'fim da produção', ms: 10 * 60 * 1000 });
    await espera(800);
    await nav.capturar('p04-relatorio');
    const prod = (await api(`dia/${DIA}/producao`)).dados;
    const r = prod.ultima?.relatorio;
    ok('Produção terminou: 2 produtos, 4 vídeos novos (2 versões cada)', r?.estado === 'concluído' && r.produtos === 2 && r.videos_gerados === 4,
      r ? `${r.produtos} produtos, ${r.videos_gerados} vídeos, ${r.minutos} min, falhas: ${r.falhas.length}` : 'sem relatório');
    const etapas = Object.values(prod.ultima?.etapas ?? {}).map((e) => e.estado);
    ok('Todas as etapas ok (nenhuma com erro)', etapas.length === 6 && etapas.every((e) => e === 'ok' || e === 'pulada'), etapas.join(', '));
    ok('Relatório conta 12 imagens e 2 clipes (só o gancho), sem custo', r?.imagens_geradas === 12 && r?.clipes_gerados === 2 && r?.custo_usd === undefined,
      `${r?.imagens_geradas} imagens, ${r?.clipes_gerados} clipes`);
    const pastaDia = path.join((await import('../src/config.js')).pastaSaida(), DIA);
    ok('relatorio.txt e producao.json gravados', existsSync(path.join(pastaDia, 'relatorio.txt')) && existsSync(path.join(pastaDia, 'producao.json')));

    // ---- MATERIAL: storyboard ----
    await nav.clicar('a[data-aba="material"]');
    await nav.esperar('document.querySelectorAll(".cena-sb img").length >= 12', { nome: 'storyboard', ms: 20000 });
    await nav.avaliar(preparar);
    const imgs = await nav.avaliar('document.querySelectorAll(".cena-sb > img").length');
    const opcoes = await nav.avaliar('document.querySelectorAll(".cena-sb .variacao").length');
    const juiz = await nav.avaliar('document.querySelectorAll(".cena-sb .juiz").length');
    const clipes = await nav.avaliar('document.querySelectorAll(".selo-clipe").length');
    const pranchas = await nav.avaliar('document.querySelectorAll(\'a[href*="/api/prancha/"]\').length');
    ok('Material: 6 imagens por produto (+ a 2ª opção de cada), escolha do juiz, clipe no gancho e prancha', imgs === 12 && opcoes === 12 && juiz === 12 && clipes === 2 && pranchas === 2, `${imgs} imagens, ${opcoes} opções, ${juiz} escolhas, ${clipes} clipes, ${pranchas} pranchas`);
    const prancha = await fetch(`${BASE}${await nav.avaliar('document.querySelector(\'a[href*="/api/prancha/"]\').getAttribute("href")')}`);
    ok('Prancha storyboard.jpg abre', prancha.ok && prancha.headers.get('content-type')?.includes('image'));
    await nav.capturar('p05-material-storyboard');
    const pastaSb = path.join(pastaDia, (await api(`dia/${DIA}`)).dados.produtos[0].pasta, 'storyboard');
    const horas = () => [1, 2, 3, 4, 5, 6].map((n) => statSync(path.join(pastaSb, `cena${n}.png`)).mtimeMs);
    const antesRefazer = horas();
    await nav.clicar('[data-refazer-cena="2"]');
    await nav.esperar('[...document.querySelectorAll(".toast.ok")].some((t) => t.textContent.includes("Imagem 2 gerada"))', { nome: 'refazer imagem', ms: 60000 });
    const depoisRefazer = horas();
    const mudaram = depoisRefazer.map((t, i) => (t !== antesRefazer[i] ? i + 1 : null)).filter(Boolean);
    ok('Refazer UMA imagem gera só ela', mudaram.length === 1 && mudaram[0] === 2, `cenas refeitas: ${mudaram.join(', ') || 'nenhuma'}`);

    // ---- POSTAR ----
    await nav.clicar('a[data-aba="postar"]');
    await nav.esperar('document.querySelectorAll(".cartao-video").length >= 4', { nome: 'vídeos para postar', ms: 20000 });
    ok('Postar: os 4 vídeos aparecem', (await nav.avaliar('document.querySelectorAll(".cartao-video").length')) === 4);
    const posts = (await api(`dia/${DIA}/postar`)).dados.videos;
    const linksDiferentes = new Set(posts.map((v) => v.link)).size === posts.length;
    const semPreco = posts.every((v) => !/R\$|\d+[.,]\d{2}/.test(v.legenda));
    ok('Cada versão tem o próprio link (subId) e nenhuma legenda tem preço', linksDiferentes && semPreco);
    await nav.capturar('p06-postar');

    ok('Nenhum erro de JavaScript na página', nav.erros.length === 0, nav.erros.slice(0, 3).join(' | '));
  } catch (e) {
    ok('Fluxo completo sem exceções', false, e.message);
    await nav.capturar('p99-erro').catch(() => {});
  } finally {
    writeFileSync(ARQ_CONFIG, configOriginal, 'utf8');
    console.log('\n(config.json restaurado)');
    await nav.fechar();
  }
  const falhas = resultados.filter((x) => !x.ok).length;
  console.log(`\n${resultados.length - falhas}/${resultados.length} verificações ok · ${Math.round((Date.now() - inicio) / 1000)}s`);
  process.exit(falhas ? 1 : 0);
}

main();
