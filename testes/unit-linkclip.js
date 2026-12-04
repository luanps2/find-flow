// LinkClip no FindFlow (casca): o FindFlow consome @linkclip/core (os testes do core ficam no repositório dele).
// Aqui: o pacote instalado responde, a casca não copia código do core e os provedores pessoais têm o formato certo.
//   node --test testes/unit-linkclip.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as core from '@linkclip/core';
import { normalizarOpcoes, escolherMaterial, OPCOES_PADRAO, MARCA } from '../src/linkclip/index.js';
import { armazenamento, musica, provedoresGeracao, provedoresCaptura, lojaShopee } from '../src/linkclip/provedores.js';
import { carregarConfig } from '../src/config.js';

test('@linkclip/core instalado como dependência (sem cópia de código no FindFlow)', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.dependencies['@linkclip/core']);
  assert.equal(MARCA.nome, 'LinkClip');
  assert.equal(typeof core.gerarVideos, 'function');
  assert.ok(!existsSync(new URL('../shovideo/', import.meta.url)), 'o núcleo antigo não pode voltar para o FindFlow');
  for (const n of readdirSync(new URL('../src/linkclip/', import.meta.url))) {
    const s = readFileSync(new URL(`../src/linkclip/${n}`, import.meta.url), 'utf8');
    assert.ok(!/export function (planejarVariacoes|roteiroModelo|cenasPadrao|cortarEmCenas|textoDoPost)\b/.test(s), `${n} copia função do core`);
  }
});

test('opções e material vêm do core, iguais ao que a tela espera', () => {
  const o = normalizarOpcoes({ quantidade: 9, voz: 'rm -rf', antiPunicao: false });
  assert.equal(o.quantidade, 6);
  assert.equal(o.voz, null);
  assert.equal(o.antiBan, 'nenhum');
  assert.equal(OPCOES_PADRAO.antiBan, 'as_duas');
  const m = escolherMaterial({ variacao: { ordem: ['a'] }, cenasMaterial: [{ id: 'a', tipo: 'clipe', arquivo: 'v.mp4', inicio: 1, duracao: 3 }], duracoes: [2, 2] });
  assert.equal(m.length, 2);
});

test('armazenamento: versão livre seguinte, slug do item, textos gravados com a pasta criada', () => {
  const pasta = path.join(mkdtempSync(path.join(tmpdir(), 'lc-')), '003_garrafa-termica');
  armazenamento.escreverTexto(path.join(pasta, 'post_v2.txt'), 'x');
  writeFileSync(path.join(pasta, 'final_v1.mp4'), '');
  assert.equal(armazenamento.proximaVersao(pasta), 3);
  assert.equal(armazenamento.slugDoProjeto({ pasta }), 'garrafa-termica');
  assert.equal(core.nomeArquivo(armazenamento.slugDoProjeto({ pasta }), 3), 'linkclip_garrafa-termica_03.mp4');
});

test('provedores pessoais: Francisca padrão, render ffmpeg, música da biblioteca, loja Shopee, conector do app', () => {
  const cfg = carregarConfig();
  const g = provedoresGeracao({ cfg, log: { info() {}, aviso() {}, erro() {} } });
  assert.equal(g.vozPadrao, 'pt-BR-FranciscaNeural');
  assert.equal(g.render.fps, cfg.video.fps);
  for (const f of ['planejar', 'silencio', 'prepararTrecho', 'montar', 'finalizar']) assert.equal(typeof g.render[f], 'function');
  assert.equal(musica(cfg).escolher({ musica: { modo: 'nenhuma' } }), null);
  const c = provedoresCaptura({ cfg, ponte: null, log: { info() {}, aviso() {}, erro() {} } });
  assert.equal(c.pagina, null);
  assert.match(c.textos.semConector, /FindFlow/);
  const loja = lojaShopee();
  assert.equal(loja.extrairLink('olha https://s.shopee.com.br/1CKA7IXo9 aqui'), 'https://s.shopee.com.br/1CKA7IXo9');
  assert.equal(loja.urlLimpa({ shopId: '1', itemId: '2' }), 'https://shopee.com.br/product/1/2');
});
