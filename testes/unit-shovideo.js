// Testes do núcleo do ShoVideo (TypeScript, compartilhado desktop/Android) e das partes de desktop sem rede.
//   node --test testes/unit-shovideo.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { midiaDoProduto, midiaDasAvaliacoes, cortarEmCenas, cenasDoVideo, cenasPadrao, segundos, qualidadeDoTrecho, fonteDasCenas } from '../shovideo/nucleo/materiais.ts';
import { roteiroModelo, dividirEmCenas, destacarPalavra, problemasDoRoteiro, textoDoPost, nomeCurto, CTA_TELA } from '../shovideo/nucleo/roteiro.ts';
import { planejarVariacoes, nomeArquivo } from '../shovideo/nucleo/variacoes.ts';
import { normalizarOpcoes, escolherMaterial } from '../src/shovideo/gerar.js';

const produto = { itemId: '58267547933', nome: 'Camisa Cropped Feminina Manga Com Babado', nicho: 'moda', loja: 'Malwee', loja_tipo: 'oficial', link: 'https://s.shopee.com.br/x' };

test('materiais: fotos e vídeo do vendedor da resposta da página; avaliações sem repetir', () => {
  const m = midiaDoProduto({ data: { item: { title: 'Camisa', images: ['abc', 'https://x/y.jpg'], video_info_list: [{ duration: 12, default_format: { url: 'https://v/1.mp4' } }] } } });
  assert.deepEqual(m.fotos, ['https://down-br.img.susercontent.com/file/abc', 'https://x/y.jpg']);
  assert.deepEqual(m.videos, [{ url: 'https://v/1.mp4', duracao: 12 }]);
  const a = midiaDasAvaliacoes([{ data: { ratings: [{ videos: [{ url: 'https://r/1.mp4', duration: 8 }], images: ['f1'] }, { videos: [{ url: 'https://r/1.mp4' }], images: ['f1', 'f2'] }] } }]);
  assert.equal(a.videos.length, 1);
  assert.equal(a.fotos.length, 2);
});

test('materiais: formato atual da página (product_images) e durações em milissegundos das avaliações', () => {
  const pdp = { error: 0, data: { item: { title: 'Garrafa', image: 'capa' }, product_images: { images: ['h1', 'h2'], video: {
    duration: 60, default_format: { url: 'https://v/540.mp4' }, formats: [{ url: 'https://v/720.mp4', height: 1280, profile: 'MP4' }] } } } };
  const m = midiaDoProduto(pdp);
  assert.equal(m.fotos.length, 2);
  assert.deepEqual(m.videos, [{ url: 'https://v/720.mp4', duracao: 60 }]);
  const a = midiaDasAvaliacoes([{ data: { ratings: [{ videos: [{ url: 'https://r/a.mp4', duration: 37848, cover: 'c' }], images: [] }] } }]);
  assert.equal(a.videos[0].duracao, 37.85);
  assert.equal(segundos(12), 12);
  assert.equal(segundos(0), null);
});

test('materiais: trechos curtos, escuros, com tela preta e tremidos ficam de fora', () => {
  const am = (yavg, ydif) => Array.from({ length: 24 }, (_, i) => ({ t: i / 8, yavg, ydif }));
  assert.equal(qualidadeDoTrecho(am(110, 6), 0, 0.8).descartada, 'curta');
  assert.equal(qualidadeDoTrecho(am(8, 1), 0, 2).descartada, 'tela preta');
  assert.equal(qualidadeDoTrecho(am(30, 4), 0, 2).descartada, 'escura');
  assert.equal(qualidadeDoTrecho(am(118, 22), 0, 2).descartada, 'tremida');
  assert.equal(qualidadeDoTrecho(am(118, 5).map((a) => ({ ...a, blur: 19 })), 0, 2).descartada, 'desfocada');
  const boa = qualidadeDoTrecho(am(118, 5), 0, 2);
  assert.equal(boa.descartada, null);
  assert.ok(boa.nota > qualidadeDoTrecho(am(118, 12), 0, 2).nota);
});

test('materiais: vídeo dividido em cenas pelos cortes (curtas se juntam, longas se partem)', () => {
  const c = cortarEmCenas([2.1, 2.6, 7.0], 9.9);
  assert.ok(c.every((x) => x.duracao >= 1.2 && x.duracao <= 3.5));
  assert.equal(c[0].inicio, 0.3);
  assert.ok(Math.abs(c.reduce((s, x) => s + x.duracao, 0) - (9.75 - 0.3)) < 0.05);
  const cenas = cenasDoVideo('a.mp4', 'vendedor', c, 'v1_');
  assert.equal(cenas[0].id, 'v1_01');
  // padrão: vídeos primeiro (um trecho de cada vídeo por vez, vendedor antes); fotos ficam de fora quando há vídeo
  const aval = cenasDoVideo('b.mp4', 'avaliacao', [{ inicio: 0, duracao: 2 }, { inicio: 2, duracao: 2 }], 'a1_');
  aval[1].descartada = 'tremida';
  const todas = [...aval, ...cenas, { id: 'f01', origem: 'foto', tipo: 'foto', arquivo: 'f.jpg', inicio: 0, duracao: 2.5 }];
  const padrao = cenasPadrao(todas, { maximo: 5 });
  assert.deepEqual(padrao.slice(0, 2), [cenas[0].id, 'a1_01']);
  assert.ok(!padrao.includes('a1_02') && !padrao.includes('f01'));
  // sem vídeo: as animadas com IA; sem IA: as fotos
  const ia = cenasDoVideo('ia.mp4', 'ia', [{ inicio: 0, duracao: 3 }], 'ia1_');
  assert.deepEqual(cenasPadrao([...ia, todas.at(-1)], { maximo: 1 }), ['ia1_01']);
  assert.deepEqual(cenasPadrao([todas.at(-1)]), ['f01']);
  assert.equal(fonteDasCenas([cenas[0]]), 'videos');
  assert.equal(fonteDasCenas(ia), 'ia');
  assert.equal(fonteDasCenas([todas.at(-1)]), 'fotos');
});

test('roteiro (modelos): 5 cenas, CTA para o carrinho, sem preço, tamanho pela duração, variantes diferentes', () => {
  const tam = (d, v = 0) => roteiroModelo(produto, { duracao: d, variante: v }).texto.split(' ').length;
  assert.ok(tam(12) < tam(15) || tam(12, 1) < tam(15, 1));
  assert.ok(tam(20) <= 62);
  const r0 = roteiroModelo(produto, { duracao: 15, variante: 0 });
  const r1 = roteiroModelo(produto, { duracao: 15, variante: 1 });
  assert.notEqual(r0.texto, r1.texto);
  assert.equal(r0.cenas.at(-1).titulo, CTA_TELA);
  assert.match(r0.cenas.at(-1).narracao, /carrinho/i);
  assert.deepEqual(problemasDoRoteiro(r0.texto), []);
  assert.deepEqual(r0.emojis, ['👗', '✨']); // emoji ligado ao produto (camisa)
  assert.deepEqual(roteiroModelo({ ...produto, nome: 'Garrafa Térmica Para Café 1l', nicho: 'casa' }).emojis, ['☕', '🫖']); // garrafa de café, não 🧽
  for (const c of r0.cenas) assert.notEqual(c.titulo.toLowerCase(), c.narracao.toLowerCase());
});

test('roteiro: regras da casa', () => {
  const p = problemasDoRoteiro('Por R$ 49,90 com 30% off! Link na bio. Eu comprei e amei.');
  assert.ok(p.some((x) => /preço/.test(x)));
  assert.ok(p.some((x) => /porcentagem/.test(x)));
  assert.ok(p.some((x) => /bio/.test(x)));
  assert.ok(p.some((x) => /1ª pessoa/.test(x)));
  assert.ok(p.some((x) => /carrinho/.test(x)));
  assert.ok(problemasDoRoteiro('x'.repeat(1501) + ' carrinho').some((x) => /1500/.test(x)));
});

test('roteiro: texto livre dividido em cenas sem cortar frases', () => {
  const c = dividirEmCenas('Olha isso! Repara no babado. É levinho. Da loja oficial. Pega o seu no carrinho!', 5);
  assert.equal(c.length, 5);
  assert.equal(c.at(-1), 'Pega o seu no carrinho!');
  const c2 = dividirEmCenas('Uma frase só.', 3);
  assert.deepEqual(c2, ['Uma frase só.', '', '']);
});

test('texto na tela: palavra-chave em caixa alta', () => {
  assert.equal(destacarPalavra('manga com babado'), 'Manga com BABADO');
  assert.equal(destacarPalavra('Termina na cintura'), 'Termina na CINTURA');
  assert.equal(destacarPalavra('Detalhe ROMÂNTICO'), 'Detalhe ROMÂNTICO'); // já tinha a chave
  assert.equal(destacarPalavra(CTA_TELA), CTA_TELA);
  assert.equal(nomeCurto('Kit 2 Camisa Cropped Premium 100% algodão'), 'camisa cropped');
});

test('post: [emoji] Nome igual ao anúncio [emoji] #hashtags #publi + link na 2ª linha', () => {
  const t = textoDoPost({ nome: produto.nome, emojis: ['👗', '👕'], hashtags: ['#Moda', 'look', '#publi'], link: produto.link });
  assert.equal(t, '👗 Camisa Cropped Feminina Manga Com Babado 👕 #moda #look #publi\nhttps://s.shopee.com.br/x');
});

test('variações: 1 a 6, abertura diferente, um "só música" a partir de 2, nenhuma igual', () => {
  const cenas = ['a', 'b', 'c', 'd', 'e'];
  for (const q of [1, 2, 3, 6]) {
    const v = planejarVariacoes({ quantidade: q, cenas });
    assert.equal(v.length, q);
    assert.deepEqual(v[0].ordem, cenas); // o vídeo 1 segue a ordem escolhida
    assert.equal(v.filter((x) => x.soMusica).length, q >= 2 ? 1 : 0);
    assert.equal(new Set(v.map((x) => `${x.ordem.join('')}|${x.voz}|${x.roteiro}`)).size, q);
    assert.equal(new Set(v.slice(0, Math.min(q, cenas.length)).map((x) => x.ordem[0])).size, Math.min(q, cenas.length));
  }
  const m = planejarVariacoes({ quantidade: 3, cenas, vozGenero: 'masculina' });
  assert.equal(m[0].voz, 'pt-BR-AntonioNeural');
  assert.equal(planejarVariacoes({ quantidade: 2, cenas, narracao: false }).every((x) => x.soMusica), true);
  assert.throws(() => planejarVariacoes({ quantidade: 2, cenas: [] }), /Marque/);
  assert.equal(nomeArquivo('camisa-cropped', 3), 'shovideo_camisa-cropped_03.mp4');
});

test('opções: limites e valores seguros', () => {
  const o = normalizarOpcoes({ quantidade: 9, qualidade: 'x', duracao: 17, voz: 'rm -rf', musica: { modo: 'y', volume: 3 } });
  assert.equal(o.quantidade, 6);
  assert.equal(o.qualidade, 'hd');
  assert.equal(o.duracao, 15);
  assert.equal(o.voz, null);
  assert.equal(o.musica.modo, 'biblioteca');
  assert.equal(o.musica.volume, 1);
  assert.equal(normalizarOpcoes({ quantidade: 0 }).quantidade, 2);
  // anti-ban: as duas por padrão; valores conhecidos; o antigo antiPunicao:false vira nenhum
  assert.equal(o.antiBan, 'as_duas');
  assert.equal(normalizarOpcoes({ antiBan: 'figurinha' }).antiBan, 'figurinha');
  assert.equal(normalizarOpcoes({ antiPunicao: false }).antiBan, 'nenhum');
});

test('gerar: cada cena do roteiro recebe uma cena do material, na ordem da variação; gancho abre o vídeo 1', () => {
  const material = [
    { id: 'a', tipo: 'clipe', arquivo: 'v.mp4', inicio: 1, duracao: 3 },
    { id: 'b', tipo: 'clipe', arquivo: 'v.mp4', inicio: 5, duracao: 1.2 },
    { id: 'f', tipo: 'foto', arquivo: 'f.jpg', inicio: 0, duracao: 2.5 },
  ];
  const m = escolherMaterial({ variacao: { ordem: ['b', 'a', 'f'] }, cenasMaterial: material, duracoes: [2, 2, 2, 2] });
  assert.deepEqual(m.map((x) => x.id), ['b', 'a', 'f', 'b']);
  assert.ok(m[0].inicio < 5); // trecho curto: começa antes para caber a cena
  const g = escolherMaterial({ variacao: { ordem: ['a'] }, cenasMaterial: material, duracoes: [1.5, 2], ganchoArquivo: 'gancho.mp4' });
  assert.equal(g[0].arquivo, 'gancho.mp4');
});
