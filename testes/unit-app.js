// Testes da interface nova (Fase 1): vitrine, fila de produção, Meus vídeos, Painel e Windows.
//   node --test testes/unit-app.js
// Usa uma pasta de dados temporária (FINDFLOW_DADOS): seus dados reais não são tocados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = mkdtempSync(path.join(os.tmpdir(), 'findflow-app-'));
process.env.FINDFLOW_DADOS = path.join(TMP, 'dados');
mkdirSync(process.env.FINDFLOW_DADOS, { recursive: true });
const { gravarDados, lerDados } = await import('../src/dados.js');
const fila = await import('../src/fila-producao.js');
const vitrine = await import('../src/vitrine.js');
const videos = await import('../src/videos.js');
const painel = await import('../src/painel-dados.js');
const sistema = await import('../src/sistema.js');

test.after(() => rmSync(TMP, { recursive: true, force: true }));

const finalista = (id, extra = {}) => ({
  item_id: id, nome: `Produto ${id}`, preco: 100, comissao_pct: 20, comissao_rs: 20, vendas: 3, nota: 4.8, imagem: 'https://cf.shopee.com.br/file/x',
  link_produto: `https://shopee.com.br/product/1/${id}`, categoria: '100017', categorias: ['100017'], loja: 'loja', loja_tipo: 'oficial',
  pontuacao: 70, novo_dias: null, ...extra,
});

test('vitrine: finalistas viram cards (sem os ignorados); destaque = maior potencial entre os lançamentos', () => {
  gravarDados('finalistas.json', { gerado_em: '2026-12-02T06:00:00Z', resumo: { novos_feed: 2, novos_releitura: 1 }, itens: [
    finalista('1', { pontuacao: 90 }), finalista('2', { pontuacao: 60, novo_dias: 2 }), finalista('3', { pontuacao: 75, novo_dias: 1 }), finalista('4'),
  ] });
  gravarDados('ignorados.json', { itens: [{ item_id: '4' }] });
  gravarDados('links_vitrine.json', { 1: { link: 'https://s.shopee.com.br/meu1' } });
  const v = vitrine.lerVitrine();
  assert.deepEqual(v.produtos.map((p) => p.id), ['1', '2', '3']);
  assert.equal(v.destaque.id, '3'); // há lançamentos: o melhor deles, não o melhor geral
  assert.equal(v.produtos[0].link, 'https://s.shopee.com.br/meu1');
  assert.equal(v.produtos[1].link, null); // ainda sem o link curto
  assert.equal(v.busca.total, 4);
  assert.ok(v.nichos.length >= 1);
});

test('vitrine: ignorar e desfazer', () => {
  vitrine.ignorarProduto('2');
  assert.ok(!vitrine.lerVitrine().produtos.some((p) => p.id === '2'));
  assert.equal(vitrine.listarIgnorados()[0].item_id, '2');
  vitrine.voltarProduto('2');
  assert.ok(vitrine.lerVitrine().produtos.some((p) => p.id === '2'));
});

test('vitrine: link curto gerado com o SEU link (generateShortLink), um por produto, sem repetir', async () => {
  process.env.SHOPEE_APP_ID = process.env.SHOPEE_APP_ID || 'teste';
  process.env.SHOPEE_APP_SECRET = process.env.SHOPEE_APP_SECRET || 'teste';
  const pedidos = [];
  const r = await vitrine.garantirLinks({ gerar: async (url, sub) => { pedidos.push([url, sub]); return `https://s.shopee.com.br/x${pedidos.length}`; } });
  assert.equal(r.gerados, 2); // o 1 já tinha
  assert.ok(pedidos.every(([url, sub]) => url.startsWith('https://shopee.com.br/product/') && sub[0] === 'findflow'));
  assert.equal((await vitrine.garantirLinks({ gerar: async () => 'x' })).gerados, 0);
});

test('busca de novidades: texto humano das linhas da mineração', () => {
  assert.equal(vitrine.textoDaBusca('Feed: 1000 linhas lidas'), 'Lendo as novidades do dia da Shopee');
  assert.equal(vitrine.textoDaBusca('Potencial: perguntando ao Claude'), 'Dando nota de potencial aos produtos');
  assert.equal(vitrine.textoDaBusca('qualquer coisa'), null);
});

test('fila: adicionar (sem repetir), mudar a ordem, cancelar e tentar de novo', () => {
  gravarDados('fila_producao.json', { itens: [] });
  fila.adicionarNaFila(['1', '2', '3'], { iniciar: false });
  assert.throws(() => fila.adicionarNaFila(['1'], { iniciar: false }), /já estão na fila/);
  const ids = () => fila.lerFilaProducao().itens.filter((x) => x.estado === 'na_fila').map((x) => x.item_id);
  assert.deepEqual(ids(), ['1', '2', '3']);
  const de = (item) => fila.lerFilaProducao().itens.find((x) => x.item_id === item).id;
  fila.moverItem(de('3'), 'topo');
  assert.deepEqual(ids(), ['3', '1', '2']);
  fila.moverItem(de('2'), 'subir');
  assert.deepEqual(ids(), ['3', '2', '1']);
  fila.moverItem(de('3'), 'descer');
  assert.deepEqual(ids(), ['2', '3', '1']);
  return fila.cancelarItem(de('3')).then(() => {
    assert.deepEqual(ids(), ['2', '1']);
    assert.throws(() => fila.moverItem(de('3'), 'topo'), /ainda está na fila/);
    fila.tentarDeNovo(de('3'), { iniciar: false });
    assert.deepEqual(ids(), ['2', '1', '3']);
    fila.removerItem(de('1'));
    assert.deepEqual(ids(), ['2', '3']);
  });
});

test('fila: produzindo não sai da lista; ao reabrir o painel volta para a fila', () => {
  const f = lerDados('fila_producao.json', { itens: [] });
  f.itens[0].estado = 'produzindo';
  gravarDados('fila_producao.json', f);
  assert.throws(() => fila.removerItem(f.itens[0].id), /Cancele antes/);
  assert.equal(fila.recuperarFila(), 1);
  assert.equal(fila.lerFilaProducao().itens[0].estado, 'na_fila');
});

test('fila: tempo por produto = média real dos prontos; sem medição, 45 min', () => {
  assert.equal(fila.minutosPorProduto([]), 45);
  const it = (min) => ({ estado: 'pronto', inicio: '2026-12-03T10:00:00Z', fim: new Date(Date.parse('2026-12-03T10:00:00Z') + min * 60000).toISOString() });
  assert.equal(fila.minutosPorProduto([it(20), it(30)]), 25);
});

test('fila: progresso em linguagem humana pelas linhas da esteira', () => {
  const ctx = { clipes: 0, totalClipes: 3 };
  assert.equal(fila.progressoDaLinha('Claude: gerando 1 roteiro(s)…', ctx).texto, 'Escrevendo o roteiro');
  assert.equal(fila.progressoDaLinha('[001_x] Storyboard: cena3.png (12s)', ctx).texto, 'Criando imagens 3/6');
  assert.equal(fila.progressoDaLinha('[produzir] 001_x: 3 clipe(s) no ComfyUI (Wan 2.2, 576x1024, 3s)', ctx).texto, 'Animando cenas 0/3');
  const p = fila.progressoDaLinha('[001_x] Clipe: cena1.mp4 (113s)', ctx);
  assert.equal(p.texto, 'Animando cenas 1/3');
  assert.ok(p.progresso > 0.5 && p.progresso < 0.8);
  assert.equal(fila.progressoDaLinha('[001_x] [v1] Fala na câmera: cena da imagem 1', ctx).texto, 'Gravando a fala');
  assert.equal(fila.progressoDaLinha('[001_x] [v1] Concluído: final_v1.mp4 (15s)', ctx).texto, 'Editando');
  assert.equal(fila.progressoDaLinha('linha qualquer', ctx), null);
});

test('meus vídeos: id do vídeo ida e volta; ids que saem da pasta são recusados', () => {
  const id = videos.idVideo('2026-12-03', '_link/001_camisa', 'v1');
  assert.deepEqual(videos.lerIdVideo(id), { dia: '2026-12-03', rel: '_link/001_camisa', versao: 'v1' });
  const ruim = (d, r, v) => videos.lerIdVideo(Buffer.from(JSON.stringify([d, r, v])).toString('base64url'));
  assert.equal(ruim('2026-12-03', '../segredo', 'v1'), null);
  assert.equal(ruim('2026-12-03', 'a/b', 'v1'), null);
  assert.equal(ruim('2026-12-03', '001_x', '../v1'), null);
  assert.equal(ruim('../../x', '001_x', 'v1'), null);
  assert.equal(videos.lerIdVideo('lixo'), null);
});

test('meus vídeos: nicho pelo produto ou pela categoria da Shopee', () => {
  assert.equal(videos.nichoDoProduto({ nicho: 'moda' }), 'moda');
  assert.equal(videos.nichoDoProduto({}), null);
});

test('painel: últimos N dias e vídeos por dia', () => {
  const dias = painel.ultimosDias(3, '2026-12-03');
  assert.deepEqual(dias, ['2026-12-01', '2026-12-02', '2026-12-03']);
  const s = painel.serieDiaria([{ criado_em: '2026-12-03T15:00:00' }, { criado_em: '2026-12-03T16:00:00' }, { criado_em: '2026-11-20T10:00:00' }], dias);
  assert.deepEqual(s.map((x) => x.videos), [0, 0, 2]);
});

test('painel: vendas e comissão pelo relatório de conversões (sem cancelados)', async () => {
  const consulta = async () => ({ conversionReport: { nodes: [
    { orders: [{ orderStatus: 'COMPLETED', items: [{ itemId: 9, itemName: 'Camisa', qty: 2, itemTotalCommission: '10.5' }] }] },
    { orders: [{ orderStatus: 'CANCELLED', items: [{ itemId: 9, itemName: 'Camisa', qty: 1, itemTotalCommission: '5' }] }] },
    { orders: [{ orderStatus: 'PENDING', items: [{ itemId: 7, itemName: 'Robô', qty: 1, itemTotalCommission: '30' }] }] },
  ], pageInfo: { hasNextPage: false } } });
  const g = await painel.lerGanhos({ consulta, agora: Date.now() + 9e9 });
  assert.equal(g.disponivel, true);
  assert.equal(g.vendas, 3);
  assert.equal(g.comissao, 40.5);
  assert.equal(g.por_produto[0].nome, 'Robô');
});

test('windows: GPU real pelo nvidia-smi', () => {
  const g = sistema.interpretarNvidiaSmi('NVIDIA GeForce RTX 5070, 12227, 8719, 3\n');
  assert.equal(g.nome, 'RTX 5070');
  assert.equal(g.memoria_total_gb, 11.9);
  assert.equal(g.memoria_livre_gb, 3.4);
  assert.equal(sistema.interpretarNvidiaSmi(''), null);
});

test('windows: Abrir pasta usa /select com barras do Windows (com "/" o Explorer abre Documentos)', () => {
  const a = sistema.argumentosExplorer('C:/FindFlow/trabalho/2026-12-03/001_x/final_v1.mp4');
  assert.deepEqual(a, ['/select,"C:\\FindFlow\\trabalho\\2026-12-03\\001_x\\final_v1.mp4"']);
  const pasta = mkdtempSync(path.join(TMP, 'pasta '));
  writeFileSync(path.join(pasta, 'a.txt'), 'x');
  assert.deepEqual(sistema.argumentosExplorer(pasta), [`"${pasta}"`]);
  assert.throws(() => sistema.abrirNoExplorer(path.join(TMP, 'nao-existe.mp4')), /Não achei/);
});
