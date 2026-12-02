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
    assert.equal(r.videos, 0, 'o vídeo de _link só entra no _PARA_POSTAR quando a fase L2 o incluir de propósito');
    assert.ok(readdirSync(path.join(dia, '_PARA_POSTAR')).every((n) => !/fone/.test(n)));
  } finally {
    rmSync(dia, { recursive: true, force: true });
  }
});
