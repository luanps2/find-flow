// Testes unitários do storyboard premium e do post (v2, Fases 3 e 4): node --test testes/unit-video.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carregarConfig } from '../src/config.js';
import { limparTitulo, linhaTitulo, validarTextoPost, validarPostRoteiro, ehEmoji, hashtagsDoPost } from '../src/post.js';
import { validarRoteiro, PAPEIS } from '../src/roteiro.js';
import { roteiroTeste, emojisTeste } from '../src/roteiro_teste.js';
import { quebrarLinhas } from '../src/imagens.js';
import { montarPromptMovimento } from '../src/clipes.js';

const cfg = carregarConfig();

test('título do anúncio: tira símbolos e CAIXA ALTA, mantém siglas', () => {
  assert.equal(limparTitulo('ROBÔ ASPIRADOR INTELIGENTE COM BASE ★★★ 【OFICIAL】'), 'Robô Aspirador Inteligente com Base Oficial');
  assert.equal(limparTitulo('CARREGADOR USB-C 20W TURBO'), 'Carregador USB-C 20W Turbo');
  assert.equal(limparTitulo('Garrafa Térmica 1L  -- Inox'), 'Garrafa Térmica 1L - Inox');
});

test('linha do post: emoji · nome · emoji · hashtags · #publi', () => {
  const l = linhaTitulo({ nome: 'Robô Aspirador idali', emojis: ['🤖', '🧹'], hashtags: hashtagsDoPost({ hashtags: ['#RobôAspirador', 'limpeza', '#casa', '#publi'] }) });
  assert.equal(l, '🤖 Robô Aspirador idali 🧹 #roboaspirador #limpeza #casa #publi');
  assert.deepEqual(validarTextoPost(`${l}\nhttps://s.shopee.com.br/abc`, cfg), []);
});

test('post: validação do texto pronto', () => {
  assert.ok(validarTextoPost('Robô 🧹 #a #b #c #publi\nhttps://x.y', cfg).some((p) => /não começa com emoji/.test(p)));
  assert.ok(validarTextoPost('🤖 Robô 🧹 #publi #a #b #c\nhttps://x.y', cfg).some((p) => /#publi não está no fim/.test(p)));
  assert.ok(validarTextoPost('🤖 Robô 🧹 #a #b #c #publi', cfg).some((p) => /linha/.test(p)));
  assert.ok(validarTextoPost('🤖 Robô por R$ 49,90 🧹 #a #b #c #publi\nhttps://x.y', cfg).some((p) => /preço/.test(p)));
});

test('post do roteiro: 2 emojis do produto, sem genéricos, 3 a 6 hashtags', () => {
  assert.deepEqual(validarPostRoteiro({ emojis: ['🤖', '🧹'], hashtags: ['#a', '#b', '#c'] }, cfg).erros, []);
  assert.ok(validarPostRoteiro({ emojis: ['🔥', '🧹'], hashtags: ['#a', '#b', '#c'] }, cfg).erros.some((e) => /genérico/.test(e)));
  assert.ok(validarPostRoteiro({ emojis: ['✨', '🔥'], hashtags: ['#a', '#b', '#c'] }, cfg).erros.length >= 2);
  assert.ok(validarPostRoteiro({ emojis: ['🤖'], hashtags: ['#a', '#b', '#c'] }, cfg).erros.some((e) => /exatamente 2/.test(e)));
  assert.ok(validarPostRoteiro({ emojis: ['🤖', '🧹'], hashtags: ['#a', '#b'] }, cfg).erros.some((e) => /3 a 6/.test(e)));
  assert.ok(ehEmoji('❄️') && ehEmoji('👩‍🍳') && !ehEmoji('ab') && !ehEmoji('🤖🧹'));
});

test('roteiro de teste: papéis fixos, legenda_cena, post válido, CTA com link na descrição, sem erros', () => {
  const r = roteiroTeste({ nome: 'Mop Spray com Reservatório' }, 2);
  assert.deepEqual(r.storyboard.map((s) => s.papel), PAPEIS);
  assert.ok(r.storyboard.every((s) => s.legenda_cena));
  assert.equal(r.versoes.length, 2);
  assert.deepEqual(emojisTeste('Mop Spray'), ['🧹', '🧽']);
  const v = validarRoteiro(r, cfg);
  assert.deepEqual(v.erros, []);
  assert.ok(!v.avisos.some((a) => /papel|legenda_cena|post|CTA/.test(a)), v.avisos.join(' | '));
});

test('roteiro: papel fora de ordem e post inválido são apontados', () => {
  const r = roteiroTeste({ nome: 'Fone Bluetooth' }, 2);
  r.storyboard[1].papel = 'modelo';
  delete r.storyboard[2].legenda_cena;
  r.versoes[0].post.emojis = ['🔥', '🎧'];
  const v = validarRoteiro(r, cfg);
  assert.ok(v.avisos.some((a) => /cena 2: papel "modelo"/.test(a)));
  assert.ok(v.avisos.some((a) => /cena 3: sem legenda_cena/.test(a)));
  assert.ok(v.erros.some((e) => /v1: post: emoji genérico/.test(e)));
});

test('prancha: legenda em até 3 linhas; prompt do clipe leva a legenda como contexto', () => {
  const l = quebrarLinhas('Robô aspirador idali Life limpando debaixo do sofá da sala sem ajuda de ninguém mesmo', 26, 3);
  assert.equal(l.length, 3);
  assert.ok(l.every((x) => x.length <= 26));
  const p = montarPromptMovimento({ prompt_movimento: 'slow push-in', prompt_imagem: 'robot on floor', legenda_cena: 'Robô "idali" na sala' }, { produto_en: 'robot vacuum' });
  assert.match(p, /About this shot \(for understanding only, never shown as text\): Robô idali na sala\./);
  assert.ok(!p.includes('"'), 'a legenda não pode ir entre aspas (o LTX tenta escrever)');
  assert.match(p, /no text/);
});

// ---------------- juiz das variações ----------------
import { mkdtempSync, mkdirSync, writeFileSync as gravar, existsSync, readFileSync, statSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { julgarProduto, lerRespostaJuiz, cenasParaJulgar, jaJulgado } from '../src/juiz.js';
import { desenharCenaTeste, desenharFotoTeste } from '../src/imagens.js';

test('juiz: lê a resposta, aplica a escolha (vira cenaN.png) e grava o motivo', async () => {
  assert.deepEqual(lerRespostaJuiz('ok: [{"cena":1,"escolha":"C:/x/cena1_v2.png","motivo":"logo legível"}]'), { 1: { escolha: 'cena1_v2.png', motivo: 'logo legível' } });
  const pasta = mkdtempSync(path.join(os.tmpdir(), 'juiz-'));
  try {
    mkdirSync(path.join(pasta, 'storyboard'), { recursive: true });
    mkdirSync(path.join(pasta, 'fotos'), { recursive: true });
    await desenharFotoTeste(path.join(pasta, 'fotos', 'foto1.jpg'), { rotulo: 'teste', indice: 1 });
    gravar(path.join(pasta, 'roteiro.json'), JSON.stringify(roteiroTeste({ nome: 'Fone Bluetooth' }, 2)));
    for (const n of [1, 2]) {
      await desenharCenaTeste(path.join(pasta, 'storyboard', `cena${n}.png`), { foto: path.join(pasta, 'fotos', 'foto1.jpg'), numero: n });
      await desenharCenaTeste(path.join(pasta, 'storyboard', `cena${n}_v2.png`), { foto: path.join(pasta, 'fotos', 'foto1.jpg'), numero: n + 10 });
    }
    const tamanhoV2 = statSync(path.join(pasta, 'storyboard', 'cena1_v2.png')).size;
    assert.equal(cenasParaJulgar(pasta).length, 2);
    let pedido = null;
    const r = await julgarProduto({
      pasta, cfg,
      perguntar: async (o) => { pedido = o; return '[{"cena":1,"escolha":"cena1_v2.png","motivo":"cores iguais à foto"},{"cena":2,"escolha":"cena2.png","motivo":"sem deformação"}]'; },
    });
    assert.deepEqual(r, { julgadas: 2, trocadas: 1, erro: null });
    assert.deepEqual(pedido.ferramentas, ['Read']);
    assert.match(pedido.pedido, /foto1\.jpg/);
    assert.equal(statSync(path.join(pasta, 'storyboard', 'cena1.png')).size, tamanhoV2); // a v2 virou a principal
    const j = JSON.parse(readFileSync(path.join(pasta, 'storyboard', 'juiz.json'), 'utf8'));
    assert.equal(j.cenas[1].variacao, 2);
    assert.equal(j.cenas[1].motivo, 'cores iguais à foto');
    assert.ok(jaJulgado(pasta));
    assert.ok(existsSync(path.join(pasta, 'storyboard', 'prancha.jpg')));
    // juiz falhou → fica a variação 1, com o erro registrado
    const r2 = await julgarProduto({ pasta, cfg, perguntar: async () => { throw new Error('sem cota'); } });
    assert.equal(r2.erro, 'sem cota');
    assert.equal(r2.trocadas, 0);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('post: a marca mantém a grafia do logo', () => {
  const l = linhaTitulo({ nome: 'ROBÔ ASPIRADOR IDALI LIFE COM BASE', emojis: ['🤖', '🧹'], hashtags: ['#a', '#b', '#c'], marca: 'idali Life' });
  assert.equal(l, '🤖 Robô Aspirador idali Life com Base 🧹 #a #b #c #publi');
});
