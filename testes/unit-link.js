// Testes do modo "Por link" (fase L0: contratos, config, Modo teste e a pasta _link fora da esteira).
//   node --test testes/unit-link.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  criarProduto, validarProduto, criarClipe, validarClipe, validarRoteiro, duracaoClipe, orientacao,
  configLink, duracaoPorComplexidade, duracaoDoVideo, resolucaoSaida, pastaLinkDoDia, PASTA_LINK,
  produtoTeste, gerarClipesTeste,
} from '../src/link/index.js';
import { configPadrao, mesclar } from '../src/config.js';
import { infoVideo } from '../src/exec.js';
import { listarProdutosDoDia } from '../src/status.js';
import { gerarParaPostar } from '../src/postagem.js';

test('contratos: produto e clipe completos passam; faltas e tempos errados viram problemas claros', () => {
  const p = criarProduto({ item_id: 'i.123', loja_id: '456', nome: ' Fone ', link: 'https://s.shopee.com.br/x', fotos: ['a.jpg', ''] });
  assert.deepEqual([p.itemId, p.shopId, p.nome, p.fotos], ['123', '456', 'Fone', ['a.jpg']]);
  assert.deepEqual(validarProduto(p), []);
  assert.ok(validarProduto(criarProduto({})).length >= 3);

  const c = criarClipe({ id: 'c1', origem: 'anuncio', arquivo: 'x.mp4', inicio: 1, fim: 3.5, largura: 1080, altura: 1920 });
  assert.deepEqual(validarClipe(c), []);
  assert.equal(duracaoClipe(c), 2.5);
  assert.equal(orientacao(c), 'vertical');
  assert.equal(orientacao({ largura: 1920, altura: 1080 }), 'horizontal');
  const ruim = validarClipe(criarClipe({ id: '', origem: 'tiktok', inicio: 3, fim: 2, nota: 11 }));
  for (const trecho of ['sem id', 'origem desconhecida', 'sem arquivo nem url', 'tempo inválido', 'nota fora']) {
    assert.ok(ruim.some((x) => x.includes(trecho)), `falta o problema "${trecho}"`);
  }
});

test('contratos: roteiro com duração 10/12/15, papéis conhecidos e CTA no fim', () => {
  const cenas = [{ papel: 'gancho', titulo: 'Olha isso', emoji: '🎧', narracao: 'x' }, { papel: 'cta', titulo: 'PEGA O SEU NO CARRINHO', emoji: '🎧', narracao: 'y' }];
  assert.deepEqual(validarRoteiro({ duracao: 12, cenas }), []);
  const r = validarRoteiro({ duracao: 20, cenas: [{ papel: 'abertura', titulo: '' }] });
  assert.ok(r.some((x) => x.includes('duração 20')));
  assert.ok(r.some((x) => x.includes('papel desconhecido')));
  assert.ok(r.some((x) => x.includes('CTA')));
});

test('config: padrões aprovados (modelos, anti-ban M, 60 páginas/dia) e valores inválidos voltam ao padrão', () => {
  const c = configLink(configPadrao());
  assert.equal(c.modo, 'automatico');
  assert.equal(c.roteiro, 'modelos');
  assert.equal(c.resolucao, '1080p');
  assert.equal(c.antiban.tamanho, 'M');
  assert.deepEqual(c.coleta.ritmo_seg, [5, 15]);
  assert.equal(c.coleta.max_paginas_dia, 60);
  assert.deepEqual(c.avisos, []);
  // sobrescrita no config.json (mesclada sobre os padrões, como o carregarConfig faz)
  const errada = configLink(mesclar(configPadrao(), { link_video: { modo: 'turbo', duracao: 20, resolucao: '4k', roteiro: 'gpt', antiban: { tamanho: 'XG' }, coleta: { ritmo_seg: [9, 2] } } }));
  assert.deepEqual([errada.modo, errada.duracao, errada.resolucao, errada.roteiro, errada.antiban.tamanho], ['automatico', 'auto', '1080p', 'modelos', 'M']);
  assert.deepEqual(errada.coleta.ritmo_seg, [5, 15]);
  assert.equal(errada.avisos.length, 6);
  const fixa = configLink(mesclar(configPadrao(), { link_video: { duracao: '15', resolucao: '720p' } }));
  assert.equal(fixa.duracao, 15);
  assert.equal(duracaoDoVideo(fixa, 'simples'), 15, 'duração fixa vence a complexidade');
});

test('duração pela complexidade (10 · 12 · 15) e resolução de saída com a escala do 720p', () => {
  assert.deepEqual(['simples', 'medio', 'complexo', 'outro'].map(duracaoPorComplexidade), [10, 12, 15, 12]);
  assert.equal(duracaoDoVideo(configLink(configPadrao()), 'complexo'), 15);
  assert.deepEqual(resolucaoSaida({ resolucao: '1080p' }), { largura: 1080, altura: 1920, escala: 1 });
  assert.deepEqual(resolucaoSaida({ resolucao: '720p' }), { largura: 720, altura: 1280, escala: 0.6667 });
});

test('Modo teste: produto determinístico pelo link e clipes falsos de verdade (origens, orientação, duração)', async () => {
  const a = produtoTeste('https://s.shopee.com.br/abc');
  assert.deepEqual(a, produtoTeste('https://s.shopee.com.br/abc'));
  assert.notEqual(a.itemId, produtoTeste('https://s.shopee.com.br/xyz').itemId);
  assert.deepEqual(validarProduto(a), []);
  const pasta = mkdtempSync(path.join(os.tmpdir(), 'link-teste-'));
  try {
    const r = await gerarClipesTeste(a, { pasta, quantidade: 5 });
    assert.equal(r.clipes.length, 5);
    assert.ok(existsSync(r.fotos[0]));
    assert.deepEqual(r.produto.fotos, r.fotos);
    assert.deepEqual(new Set(r.clipes.map((c) => c.origem)), new Set(['anuncio', 'avaliacao', 'youtube']));
    assert.ok(r.clipes.some((c) => c.marcaDagua), 'um clipe com marca d\'água de terceiros');
    for (const c of r.clipes) {
      assert.deepEqual(validarClipe(c), []);
      const v = (await infoVideo(c.arquivo)).streams.find((s) => s.codec_type === 'video');
      assert.deepEqual([v.width, v.height], [c.largura, c.altura]);
      assert.ok(Math.abs(Number(v.duration) - duracaoClipe(c)) < 0.1, `${c.id}: duração ${v.duration}`);
    }
    assert.ok(r.clipes.some((c) => orientacao(c) === 'horizontal') && r.clipes.some((c) => orientacao(c) === 'vertical'));
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('pasta _link: a esteira, o painel, a montagem do dia e o _PARA_POSTAR não a tratam como produto', () => {
  const dia = mkdtempSync(path.join(os.tmpdir(), 'dia-link-'));
  try {
    mkdirSync(path.join(dia, '001_produto-da-esteira'));
    writeFileSync(path.join(dia, '001_produto-da-esteira', 'produto.json'), '{"nome":"x"}');
    const linkProd = path.join(pastaLinkDoDia(dia), '001_fone-bluetooth');
    mkdirSync(linkProd, { recursive: true });
    writeFileSync(path.join(linkProd, 'produto.json'), '{"nome":"y"}');
    writeFileSync(path.join(linkProd, 'final_v1.mp4'), 'x');
    // um produto.json solto na raiz do _link também não pode virar produto
    writeFileSync(path.join(pastaLinkDoDia(dia), 'produto.json'), '{"nome":"z"}');
    assert.equal(PASTA_LINK, '_link');
    // listarProdutosDoDia é a lista usada pela produção, montagem do dia, painel, mineração, validação e arquivamento
    assert.deepEqual(listarProdutosDoDia(dia).map((p) => path.basename(p)), ['001_produto-da-esteira']);
    const cfg = mesclar(configPadrao(), { armazenamento: { final: null } });
    const r = gerarParaPostar(dia, cfg);
    // o item de _link com vídeo pronto entra no mesmo _PARA_POSTAR (versão 1.0), sem virar produto da esteira
    assert.equal(r.videos, 1);
    assert.ok(readdirSync(path.join(dia, '_PARA_POSTAR')).some((n) => /fone/.test(n)));
  } finally {
    rmSync(dia, { recursive: true, force: true });
  }
});

// =============================== fase L1 — Shopee ===============================
import {
  extrairLinks, classificarLink, resolverLink, idsDaUrl, linkLimpo, lerProduto, AVISOS, motivoDeParada, midiaDaPagina,
  coletarPagina, baixarVideo, conferirVideo, importarArquivos, nichoDaCategoria, adicionarLink,
} from '../src/link/index.js';
import { ffmpeg as rodar } from '../src/exec.js';

test('L1 links: extrai do texto (lote), sem repetidos, e classifica curto/completo/afiliado', () => {
  const texto = `olha https://s.shopee.com.br/7Kx9 e https://shopee.com.br/Fone-i.123.456?utm_source=an_999&af_siteid=x
    de novo https://s.shopee.com.br/7Kx9, https://google.com/x e https://br.shp.ee/AbC.`;
  assert.deepEqual(extrairLinks(texto), ['https://s.shopee.com.br/7Kx9', 'https://shopee.com.br/Fone-i.123.456?utm_source=an_999&af_siteid=x', 'https://br.shp.ee/AbC']);
  assert.deepEqual(classificarLink('https://shopee.com.br/Fone-i.123.456'), { tipo: 'completo', afiliado: false, itemId: '456', shopId: '123' });
  assert.deepEqual(classificarLink('https://shopee.com.br/product/123/456?smtt=0.0.9'), { tipo: 'completo', afiliado: true, itemId: '456', shopId: '123' });
  assert.equal(classificarLink('https://s.shopee.com.br/x').tipo, 'curto');
  assert.equal(classificarLink('https://shopee.com.br/').tipo, 'invalido');
  assert.deepEqual(idsDaUrl('https://shopee.com.br/universal-link?redir=https%3A%2F%2Fshopee.com.br%2Fproduct%2F11%2F22'), { shopId: '11', itemId: '22' });
  assert.equal(linkLimpo({ shopId: '123', itemId: '456' }), 'https://shopee.com.br/product/123/456');
  // destino real do link curto de afiliado (2026-12-02)
  assert.deepEqual(idsDaUrl('https://shopee.com.br/opaanlp/969993035/23992187245?__mobile__=1&utm_source=an_18334661409'), { shopId: '969993035', itemId: '23992187245' });
});

test('L1 links: link curto segue o redirecionamento até o produto; sem produto → erro claro', async () => {
  const saltos = {
    'https://s.shopee.com.br/abc': 'https://shopee.com.br/universal-link/now-food/?deep_and_deferred=1&redir=x',
    'https://shopee.com.br/universal-link/now-food/?deep_and_deferred=1&redir=x': 'https://shopee.com.br/Kit-i.77.88?utm_source=an_123',
  };
  const buscar = async (u) => ({ headers: { get: (h) => (h === 'location' ? saltos[u] ?? null : null) } });
  const r = await resolverLink('https://s.shopee.com.br/abc', { buscar });
  assert.deepEqual([r.tipo, r.itemId, r.shopId, r.afiliado], ['curto', '88', '77', true]);
  await assert.rejects(resolverLink('https://s.shopee.com.br/zzz', { buscar }), /não consegui achar o produto/);
  await assert.rejects(resolverLink('https://google.com/x'), /não é de um produto da Shopee/);
});

// dependências falsas da fonte Shopee (sem rede)
function deps({ api = { nome: 'Fone Bluetooth X', shopId: '123', imagem: 'https://img/1.jpg', categorias: ['100535'], desconto: 0.2 }, coleta = { ok: false, motivo: 'login', mensagem: 'a Shopee pediu login' } } = {}) {
  const chamadas = { gerarLink: [] };
  return {
    chamadas,
    dep: {
      resolverLink: async (l) => ({ ...classificarLink(l), final: l }),
      lerDaApi: async () => api,
      coletarPagina: async () => coleta,
      gerarLinkCurto: async (url, sub) => { chamadas.gerarLink.push(url); return `https://s.shopee.com.br/MEU${sub.join('')}`; },
      baixarArquivo: async (u, destino) => destino,
      baixarVideo: async (u, destino) => ({ arquivo: destino, duracao: 12.3, largura: 720, altura: 1280 }),
      temShopee: () => true,
    },
  };
}
const cfgL1 = () => configLink(mesclar(configPadrao(), { link_video: { fontes: { anuncio: true } } }));

test('L1: link de afiliado colado NUNCA é reaproveitado — o meu link sai do link limpo do produto', async () => {
  const colado = 'https://shopee.com.br/Fone-i.123.456?utm_source=an_OUTRO&af_siteid=OUTRO&smtt=0.0.9';
  const { dep, chamadas } = deps();
  const r = await lerProduto(colado, { pasta: os.tmpdir(), cfgLink: cfgL1(), pastaCache: os.tmpdir(), dep });
  assert.deepEqual(chamadas.gerarLink, ['https://shopee.com.br/product/123/456'], 'gerado do link limpo, sem o rastreio de ninguém');
  assert.equal(r.produto.link, 'https://s.shopee.com.br/MEUporlink');
  assert.notEqual(r.produto.link, colado);
  assert.ok(!r.produto.link.includes('OUTRO'));
  assert.ok(r.avisos.includes(AVISOS.link_de_outro));
  assert.equal(r.origem, 'api');
  assert.equal(r.produto.nicho, 'tech');
  assert.ok(r.avisos.some((a) => /login/.test(a)), 'login na página vira aviso, sem quebrar');
  // sem a chave: não há link de afiliado, mas NUNCA o colado — fica o link limpo e o aviso
  const sem = deps();
  sem.dep.temShopee = () => false;
  const r2 = await lerProduto(colado, { pasta: os.tmpdir(), cfgLink: cfgL1(), pastaCache: os.tmpdir(), dep: { ...sem.dep, coletarPagina: async () => ({ ok: true, midia: { nome: 'Fone da página', fotos: [], videos: [] } }) } });
  assert.equal(r2.produto.link, 'https://shopee.com.br/product/123/456');
  assert.ok(r2.avisos.includes(AVISOS.sem_link));
});

test('L1: produto fora do programa (a API não devolve) usa a página e avisa "sem comissão"; sem nada → erro claro', async () => {
  const pagina = { ok: true, origem: 'pagina', midia: { nome: 'Garrafa da página', fotos: ['https://f/1', 'https://f/2'], videos: [{ url: 'https://v/x.m3u8', duracao: 12 }] } };
  const { dep } = deps({ api: null, coleta: pagina });
  const r = await lerProduto('https://shopee.com.br/product/9/8', { pasta: os.tmpdir(), cfgLink: cfgL1(), pastaCache: os.tmpdir(), dep });
  assert.equal(r.origem, 'pagina');
  assert.equal(r.produto.nome, 'Garrafa da página');
  assert.ok(r.avisos.includes(AVISOS.sem_comissao));
  assert.equal(r.produto.fotos.length, 2);
  assert.ok(r.produto.videoVendedor?.endsWith('anuncio.mp4'));
  const vazio = deps({ api: null });
  await assert.rejects(lerProduto('https://shopee.com.br/product/9/8', { pasta: os.tmpdir(), cfgLink: cfgL1(), pastaCache: os.tmpdir(), dep: vazio.dep }), /envie as fotos e os vídeos manualmente/);
});

test('L1 coleta: login, captcha e bloqueio são reconhecidos (url e resposta da API da página)', () => {
  assert.equal(motivoDeParada({ url: 'https://shopee.com.br/verify/traffic/error?is_logged_in=false&type=4' }), 'login');
  assert.equal(motivoDeParada({ url: 'https://shopee.com.br/verify/captcha?x=1' }), 'captcha');
  assert.equal(motivoDeParada({ url: 'https://shopee.com.br/buyer/login?next=x' }), 'login');
  assert.equal(motivoDeParada({ url: 'https://shopee.com.br/product/1/2', resposta: { error: 90309999 } }), 'login');
  assert.equal(motivoDeParada({ url: 'https://shopee.com.br/product/1/2', resposta: { error: 4 } }), 'bloqueio');
  assert.equal(motivoDeParada({ url: 'https://shopee.com.br/product/1/2', resposta: { data: { item: {} } } }), null);
  const m = midiaDaPagina({ data: { item: { title: 'Kit', images: ['abc', 'https://x/y.jpg'], video_info_list: [{ duration: 14, default_format: { url: 'https://v/1.m3u8', width: 720, height: 1280 } }] } } });
  assert.deepEqual(m.fotos, ['https://down-br.img.susercontent.com/file/abc', 'https://x/y.jpg']);
  assert.deepEqual(m.videos[0], { url: 'https://v/1.m3u8', duracao: 14, largura: 720, altura: 1280 });
});

test('L1 coleta: limite diário e cache por itemId — sem abrir o navegador', async () => {
  const cache = mkdtempSync(path.join(os.tmpdir(), 'cache-link-'));
  try {
    const cfgL = cfgL1();
    const lim = await coletarPagina({ itemId: '1', shopId: '2', cfgLink: { ...cfgL, coleta: { ...cfgL.coleta, max_paginas_dia: 0 } }, pastaCache: cache });
    assert.deepEqual([lim.ok, lim.motivo], [false, 'limite']);
    writeFileSync(path.join(cache, '555.json'), JSON.stringify({ data: { item: { title: 'Do cache', images: ['h1'] } } }));
    const c = await coletarPagina({ itemId: '555', shopId: '2', cfgLink: cfgL, pastaCache: cache });
    assert.deepEqual([c.ok, c.origem, c.midia.nome], [true, 'cache', 'Do cache']);
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
});

test('L1 vídeo do vendedor em HLS (.m3u8): baixa pelo ffmpeg e confere no ffprobe (abre e duração esperada)', async () => {
  const pasta = mkdtempSync(path.join(os.tmpdir(), 'hls-'));
  try {
    const m3u8 = path.join(pasta, 'v.m3u8');
    await rodar(['-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=30:d=6', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-f', 'hls', '-hls_time', '2', '-hls_playlist_type', 'vod', m3u8]);
    const v = await baixarVideo(m3u8, path.join(pasta, 'anuncio.mp4'), { duracaoEsperada: 6 });
    assert.ok(Math.abs(v.duracao - 6) < 0.2);
    assert.deepEqual([v.largura, v.altura], [360, 640]);
    await assert.rejects(baixarVideo(m3u8, path.join(pasta, 'b.mp4'), { duracaoEsperada: 20 }), /incompleto/);
    assert.ok(!existsSync(path.join(pasta, 'b.mp4')), 'vídeo incompleto não fica na pasta');
    writeFileSync(path.join(pasta, 'quebrado.mp4'), 'x'.repeat(4000));
    await assert.rejects(conferirVideo(path.join(pasta, 'quebrado.mp4')), /não abre|sem duração|não tem vídeo/);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('L1 upload manual: vídeos viram clipes "enviado", imagens viram fotos, o resto é recusado com motivo', async () => {
  const pasta = mkdtempSync(path.join(os.tmpdir(), 'upload-'));
  try {
    const r = await gerarClipesTeste(produtoTeste('x'), { pasta: path.join(pasta, 'origem'), quantidade: 2 });
    writeFileSync(path.join(pasta, 'origem', 'leia.txt'), 'x');
    const imp = await importarArquivos([...r.clipes.map((c) => c.arquivo), r.fotos[0], path.join(pasta, 'origem', 'leia.txt')], path.join(pasta, 'item'));
    assert.equal(imp.clipes.length, 2);
    assert.ok(imp.clipes.every((c) => c.origem === 'enviado' && validarClipe(c).length === 0 && existsSync(c.arquivo)));
    assert.equal(imp.fotos.length, 1);
    assert.equal(imp.recusados.length, 1);
    assert.match(imp.recusados[0].motivo, /tipo não aceito/);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('L1 nicho pela categoria da Shopee e Modo teste do adicionarLink (nunca devolve o link colado)', async () => {
  const mapa = { 1: { nome: 'Mobile & Gadgets', pai: null }, 2: { nome: 'Pets', pai: null }, 3: { nome: 'Cat Food', pai: '2' } };
  assert.equal(nichoDaCategoria(['1'], { mapa }), 'tech');
  assert.equal(nichoDaCategoria(['3'], { mapa }), 'pet');
  assert.equal(nichoDaCategoria([], { mapa }), 'casa');
  // "Accessories" sozinho não é moda (garrafa térmica caía em moda com 👗)
  const mapa2 = { 10: { nome: 'Home & Living', pai: null }, 11: { nome: 'Water Bottles & Accessories', pai: '10' }, 12: { nome: 'Fashion Accessories', pai: null } };
  assert.equal(nichoDaCategoria(['11'], { mapa: mapa2 }), 'casa');
  assert.equal(nichoDaCategoria(['12'], { mapa: mapa2 }), 'moda');
  const dia = mkdtempSync(path.join(os.tmpdir(), 'dia-l1-'));
  try {
    const colado = 'https://s.shopee.com.br/DEOUTRO';
    const r = await adicionarLink(colado, { pastaDia: dia, cfg: configPadrao(), teste: true });
    assert.ok(r.ok);
    assert.notEqual(r.produto.link, colado);
    assert.ok(r.pasta.includes(`${path.sep}_link${path.sep}001_`));
    assert.equal(listarProdutosDoDia(dia).length, 0, 'o item de _link não aparece na esteira');
  } finally {
    rmSync(dia, { recursive: true, force: true });
  }
});

test('L1 decisão "sem login": por padrão a página da Shopee nem é aberta e o item pede o vídeo pelo upload', async () => {
  const c = configLink(configPadrao());
  assert.equal(c.fontes.anuncio, false);
  const { dep } = deps();
  let abriu = false;
  dep.coletarPagina = async () => { abriu = true; return { ok: true, midia: { nome: 'x', fotos: [], videos: [] } }; };
  const r = await lerProduto('https://shopee.com.br/product/123/456', { pasta: os.tmpdir(), cfgLink: c, pastaCache: os.tmpdir(), dep });
  assert.equal(abriu, false, 'nenhuma página aberta');
  assert.ok(r.avisos.includes(AVISOS.envie_video));
  assert.equal(r.origem, 'api');
  assert.equal(r.produto.fotos.length, 1, 'a foto da API');
});

test('nicho: "Personal Care" vai para casa; beleza só com subcategoria de beleza (maquiagem, skincare, cabelo, perfume)', () => {
  const mapa = {
    10: { nome: 'Health', pai: null }, 11: { nome: 'Personal Care', pai: '10' }, 12: { nome: 'Oral Care', pai: '11' },
    20: { nome: 'Beauty', pai: null }, 21: { nome: 'Hair Care', pai: '20' }, 22: { nome: 'Shampoo', pai: '21' },
    23: { nome: 'Skincare', pai: '20' }, 24: { nome: 'Makeup', pai: '20' }, 25: { nome: 'Fragrance', pai: '20' }, 26: { nome: 'Bath & Body', pai: '20' },
  };
  assert.equal(nichoDaCategoria(['12'], { mapa }), 'casa', 'palito/escova de dente');
  assert.equal(nichoDaCategoria(['11'], { mapa }), 'casa');
  assert.equal(nichoDaCategoria(['22'], { mapa }), 'beleza');
  assert.equal(nichoDaCategoria(['23'], { mapa }), 'beleza');
  assert.equal(nichoDaCategoria(['24'], { mapa }), 'beleza');
  assert.equal(nichoDaCategoria(['25'], { mapa }), 'beleza');
  assert.equal(nichoDaCategoria(['26'], { mapa }), 'casa', '"Beauty" genérico sem subcategoria de beleza');
});
