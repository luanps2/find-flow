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

test('roteiro de teste: papéis fixos, legenda_cena, post válido, CTA para o carrinho, sem erros', () => {
  const r = roteiroTeste({ nome: 'Mop Spray com Reservatório' }, 2);
  assert.deepEqual(r.storyboard.map((s) => s.papel), PAPEIS);
  assert.ok(r.storyboard.every((s) => s.legenda_cena));
  assert.equal(r.versoes.length, 2);
  assert.deepEqual(emojisTeste('Mop Spray'), ['🧹', '🧽']);
  const v = validarRoteiro(r, cfg);
  assert.deepEqual(v.erros, []);
  assert.ok(!v.avisos.some((a) => /papel|legenda_cena|post|carrinho/.test(a)), v.avisos.join(' | '));
  assert.ok(r.versoes.every((x) => /carrinho/i.test(x.cenas.at(-1).narracao)));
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
import { julgarProduto, lerRespostaJuiz, cenasParaJulgar, jaJulgado, esquecerJuiz } from '../src/juiz.js';
import { desenharCenaTeste, desenharFotoTeste } from '../src/imagens.js';

test('juiz: lê a resposta, aplica a escolha (vira cenaN.png) e grava o motivo', async () => {
  assert.deepEqual(lerRespostaJuiz('ok: [{"cena":1,"escolha":"C:/x/cena1_v2.png","motivo":"logo legível"}]'), { 1: { escolha: 'cena1_v2.png', motivo: 'logo legível', espelho: 'sem', refazer: '' } });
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
    assert.deepEqual(r, { julgadas: 2, trocadas: 1, erro: null, espelhoRuim: [], refazer: [] });
    assert.deepEqual(pedido.ferramentas, ['Read']);
    assert.match(pedido.pedido, /foto1\.jpg/);
    assert.equal(statSync(path.join(pasta, 'storyboard', 'cena1.png')).size, tamanhoV2); // a v2 virou a principal
    const j = JSON.parse(readFileSync(path.join(pasta, 'storyboard', 'juiz.json'), 'utf8'));
    assert.equal(j.cenas[1].variacao, 2);
    assert.equal(j.cenas[1].motivo, 'cores iguais à foto');
    assert.ok(jaJulgado(pasta));
    assert.ok(existsSync(path.join(pasta, 'storyboard', 'prancha.jpg')));
    // cenas já resolvidas não são julgadas de novo (ex.: a cena-mestre, julgada antes das outras)
    const r1 = await julgarProduto({ pasta, cfg, perguntar: async () => { throw new Error('não deveria perguntar'); } });
    assert.deepEqual(r1, { julgadas: 0, trocadas: 0, erro: null, espelhoRuim: [], refazer: [] });
    // imagem refeita → a escolha é esquecida; juiz falhou → fica a variação 1, com o erro registrado
    esquecerJuiz(pasta, 2);
    const r2 = await julgarProduto({ pasta, cfg, somente: [2], perguntar: async () => { throw new Error('sem cota'); } });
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

// ---------------- Etapa R (realismo e edição): roteiro, linha do tempo, legendas, botão ----------------
import { sobreposicaoTituloFala, palavrasNarracao } from '../src/roteiro.js';
import { planejarVersao, alinharPalavras } from '../src/edicao/tempo.js';
import { blocosLegenda, gerarAssFala } from '../src/edicao/legendas.js';
import { transicoesDosBlocos, janelasDoBotao } from '../src/edicao/montar.js';
import { textoBotao } from '../src/edicao/graficos.js';
import { escolherVoz, temposProporcionais } from '../src/voz.js';
import { listarFolhas } from '../src/modelos.js';
import { musicaDoProduto, nomeSeguro } from '../src/musica.js';

test('roteiro (Etapa R): 1ª pessoa, link na descrição, título = fala, ordem e duração são erros', () => {
  const r = roteiroTeste({ nome: 'Mop Spray' }, 2);
  r.versoes[0].cenas[1].narracao = 'Eu comprei e amei demais.';
  r.versoes[0].cenas[5].narracao = 'O link está na descrição!';
  r.versoes[0].cenas[2].texto_tela = 'Acabamento caprichado';
  r.versoes[1].cenas = [r.versoes[1].cenas[0], r.versoes[1].cenas[2], r.versoes[1].cenas[1], ...r.versoes[1].cenas.slice(3)];
  r.duracao_seg = 20;
  const v = validarRoteiro(r, cfg);
  assert.ok(v.erros.some((e) => /1ª pessoa/.test(e)), 'primeira pessoa');
  assert.ok(v.erros.some((e) => /redireciona para fora/.test(e)), 'link na descrição');
  assert.ok(v.erros.some((e) => /título repete a fala/.test(e)), 'título = fala');
  assert.ok(v.erros.some((e) => /v2: o problema/.test(e)), 'problema antes da solução');
  assert.ok(v.erros.some((e) => /duracao_seg/.test(e)), 'duração 12/15');
  assert.ok(sobreposicaoTituloFala('PEGA O SEU NO CARRINHO', 'Toca no carrinho aqui embaixo!') < 0.75);
});

test('roteiro (Etapa R): formato, folha, estúdio e emoji do título', () => {
  const r = roteiroTeste({ nome: 'Mop Spray' }, 1);
  r.formato = 'pessoa';
  r.folha = 'nao-existe';
  r.storyboard[5].prompt_imagem = 'the product on a seamless white background';
  r.versoes[0].cenas[0].emoji = '🔥';
  const v = validarRoteiro(r, cfg, { folhas: ['mulher-casa'] });
  assert.ok(v.erros.some((e) => /folha "nao-existe" não existe/.test(e)));
  assert.ok(v.erros.some((e) => /fundo de estúdio/.test(e)));
  assert.ok(v.erros.some((e) => /emoji genérico/.test(e)));
  delete r.formato;
  assert.ok(validarRoteiro(r, cfg, { folhas: [] }).erros.some((e) => /"formato"/.test(e)));
  assert.equal(palavrasNarracao(roteiroTeste({ nome: 'x' }, 1).versoes[0]), 37);
});

test('linha do tempo: soma exata de quadros, fala acelerada quando não cabe, cenas no início da fala', () => {
  const cenasTexto = ['Olha isso.', 'Cansa, né?', 'Detalhe bom.', 'Fica fácil.', 'Muita gente usa.', 'Toca no carrinho!'];
  const palavras = temposProporcionais(cenasTexto.join(' '), 0.2, 16.2); // 16 s de fala para 15 s de vídeo
  const p = planejarVersao({ cenasTexto, palavras, duracaoAudio: 16.5, alvo: 15, fps: 30 });
  assert.equal(p.quadrosTotal, 450);
  assert.equal(p.cenas.reduce((s, c) => s + c.quadros, 0), 450);
  assert.ok(p.atempo > 1 && p.atempo <= 1.15, `atempo ${p.atempo}`);
  assert.equal(p.cenas[0].inicio, 0);
  for (const w of p.palavras) assert.ok(w.ini >= p.cenas[w.cena].inicio - 1e-6 && w.ini < p.cenas[w.cena].inicio + p.cenas[w.cena].duracao, `${w.texto} fora da cena`);
  // fala curta: sem acelerar, a sobra vira pausas curtas + o CTA segurando
  const curta = planejarVersao({ cenasTexto, palavras: temposProporcionais(cenasTexto.join(' '), 0.1, 9), duracaoAudio: 9.2, alvo: 12, fps: 30 });
  assert.equal(curta.atempo, 1);
  assert.equal(curta.quadrosTotal, 360);
  assert.ok(curta.cenas.every((c) => c.duracao >= 1));
});

test('alinhamento: a legenda usa a grafia do roteiro com os tempos do Whisper', () => {
  const w = [{ ini: 0, fim: 0.3, texto: 'Ele' }, { ini: 0.3, fim: 0.8, texto: 'seguia' }, { ini: 0.8, fim: 1.2, texto: 'pelo' }, { ini: 1.2, fim: 1.6, texto: 'laser.' }];
  const al = alinharPalavras(['Ele se guia pelo laser.'], w);
  assert.deepEqual(al.map((x) => x.texto), ['Ele', 'se', 'guia', 'pelo', 'laser.']);
  assert.ok(al[1].ini >= 0.3 && al[2].ini < 0.8 && al[4].ini >= 1.2);
});

test('legendas: 1–3 palavras, ≤ 16 caracteres, sem terminar em preposição; sobem com o botão', () => {
  const ps = temposProporcionais('Toca no carrinho aqui embaixo e garante o seu agora mesmo!', 0, 4).map((x) => ({ ...x, cena: 0 }));
  const b = blocosLegenda(ps);
  for (const x of b) {
    const t = x.palavras.map((w) => w.up).join(' ');
    assert.ok(x.palavras.length <= 3 && t.length <= 16, t);
    assert.ok(!['NO', 'O', 'E', 'DE'].includes(x.palavras.at(-1).up) || x.palavras.at(-1).pont, t);
  }
  const ass = gerarAssFala(ps, { janelasBotao: [[2, 4]] });
  assert.match(ass, /Style: Fala,Fredoka/);
  assert.match(ass, /,FalaAlta,/);
});

test('edição: transição só entre blocos; botão no meio e no fim; texto do botão pelo desconto real', () => {
  assert.deepEqual(transicoesDosBlocos(6, cfg), {}); // só cortes secos: whoosh na abertura, caixa no CTA
  const plano = { total: 15, cenas: [0, 2, 4.4, 7, 9.7, 12.9].map((inicio) => ({ inicio })) };
  const j = janelasDoBotao(plano, 3);
  assert.equal(j.length, 2);
  assert.ok(j[0].ini >= 7 && j[0].fim - j[0].ini <= 1.8 + 1e-9 && !j[0].pulso);
  assert.ok(j[1].pulso && j[1].fim === 15 && j[1].ini === 12.9);
  assert.deepEqual(textoBotao({ desconto_pct: 20 }), { l1: 'COMPRE AQUI COM', l2: 'DESCONTO EXCLUSIVO' });
  assert.deepEqual(textoBotao({}), { l1: 'COMPRE AQUI', l2: 'AQUI EMBAIXO' });
});

test('voz: edge-tts — sem pessoa Francisca; com folha a voz_edge dela (a mesma nas versões); música desligada por padrão', () => {
  const semPessoa = { formato: 'produto', folha: 'mulher-morena' };
  assert.equal(escolherVoz(semPessoa, 0, cfg).voz, 'pt-BR-FranciscaNeural');
  assert.equal(escolherVoz(semPessoa, 1, cfg).voz, 'pt-BR-FranciscaNeural');
  const comPessoa = { formato: 'pessoa', folha: 'mulher-morena' };
  if (listarFolhas(cfg).some((f) => f.nome === 'mulher-morena')) {
    assert.equal(escolherVoz(comPessoa, 0, cfg).voz, 'pt-BR-ThalitaMultilingualNeural');
    assert.equal(escolherVoz(comPessoa, 1, cfg).voz, 'pt-BR-ThalitaMultilingualNeural');
    assert.equal(escolherVoz({ formato: 'ugc_pov', folha: 'homem-casual' }, 0, cfg).voz, 'pt-BR-AntonioNeural');
  }
  assert.equal(escolherVoz({ formato: 'pessoa', folha: 'nao-existe' }, 0, cfg).rotulo, 'Microsoft · Francisca');
  assert.equal(musicaDoProduto({}, cfg).modo, 'nenhuma');
  assert.equal(musicaDoProduto({ musica: { modo: 'gerar' } }, cfg).modo, 'gerar');
  assert.equal(nomeSeguro('Minha Música Ótima!!.MP3'), 'Minha-Musica-Otima.mp3');
});

// ---------------- Parte A2: placa de ambiente ----------------
import { promptAmbiente, montarPrompt as promptCena } from '../src/storyboard.js';
import { julgarAmbiente } from '../src/juiz.js';

test('placa de ambiente: cômodo vazio (sem pessoa nem produto) e as cenas a usam só como lugar', async () => {
  const r = { produto_en: 'robot vacuum', ambiente_en: 'living room with beige sofa', cena_mestre: 1, storyboard: [{ prompt_imagem: 'x' }] };
  const p = promptAmbiente(r);
  assert.match(p, /living room with beige sofa/);
  assert.match(p, /clear and bare/);
  assert.doesNotMatch(p, /robot vacuum/, 'o produto vai só no negativo');
  const c = promptCena({ prompt_imagem: 'robot leaving the dock' }, { ...r, formato: 'produto' }, { produto: 1, ambiente: 2 });
  assert.match(c, /Image 2 shows the empty room/);
  assert.match(c, /its own camera angle/);
  const j = await julgarAmbiente({ arquivo: 'C:/x/ambiente.png', roteiro: r, cfg, perguntar: async () => 'ok {"vazia":false,"motivo":"aparece uma mão"}' });
  assert.deepEqual(j, { vazia: false, motivo: 'aparece uma mão' });
});

// ---------------- Parte A3: título fora do rosto ----------------
import { escolherFaixaTitulo, alturaTitulo } from '../src/edicao/montar.js';

test('título fora do rosto: rosto no topo → faixa do meio; com o botão → meio-alto; sem rosto → topo', () => {
  const rostoTopo = [[300, 0, 700, 520]];
  assert.equal(escolherFaixaTitulo({ rostos: [], texto: 'Limpa sozinho', tamanho: 84 }).faixa, 'topo');
  assert.equal(escolherFaixaTitulo({ rostos: rostoTopo, texto: 'Combina com cintura alta', tamanho: 70 }).faixa, 'meio');
  const cta = escolherFaixaTitulo({ rostos: rostoTopo, texto: 'Pega o seu no carrinho', tamanho: 64, comBotao: true });
  assert.equal(cta.faixa, 'meio-alto');
  assert.equal(cta.sobreposicao, 0);
  assert.equal(alturaTitulo('Pega o seu no carrinho', 64), Math.round(2 * 64 * 1.18));
});

test('título de lado: pessoa vestindo o produto não usa as faixas do meio (cobririam a roupa)', () => {
  const rostoEsq = [[100, 0, 420, 520]];
  const r = escolherFaixaTitulo({ rostos: rostoEsq, texto: 'Look pronto em segundos', tamanho: 70, vestivel: true });
  assert.equal(r.faixa, 'topo-direita');
  assert.equal(r.cx, 800);
  assert.ok(!['meio', 'meio-alto'].includes(escolherFaixaTitulo({ rostos: [[0, 0, 1080, 900]], texto: 'x', tamanho: 70, vestivel: true }).faixa));
});

// ---------------- antes da Parte C: colisão de textos, CTA sem zoom no corpo, espelho ----------------
import { obstaculosTexto, CAIXAS_TEXTO } from '../src/edicao/montar.js';
import { lerRespostaJuiz as lerJuiz } from '../src/juiz.js';
import { montarPromptMovimento as promptClipe } from '../src/clipes.js';
import { montarPrompt as promptImagem } from '../src/storyboard.js';

test('colisão: o título nunca fica sobre a legenda nem o botão (encolhe se precisar)', () => {
  const r = escolherFaixaTitulo({ rostos: [[0, 0, 1080, 650]], texto: 'Combina com seu jeans', tamanho: 70, comBotao: true, obstaculos: obstaculosTexto({ comBotao: true }) });
  assert.equal(r.colisao_texto, 0);
  const caixa = [90, r.y - 10, 990, r.y + alturaTitulo('Combina com seu jeans', r.tamanho, r.largura) + 10];
  for (const o of [CAIXAS_TEXTO.legendaAlta, CAIXAS_TEXTO.botao]) assert.ok(caixa[3] <= o[1] || caixa[1] >= o[3], 'sem sobreposição vertical');
});

test('CTA: o clipe termina aberto (sem push-in) e o juiz lê o campo do espelho', () => {
  assert.match(promptClipe({ papel: 'cta', prompt_movimento: 'she smiles' }, {}), /NO zoom in, NO push-in/);
  assert.doesNotMatch(promptClipe({ papel: 'detalhe', prompt_movimento: 'x' }, {}), /NO push-in/);
  const j = lerJuiz('[{"cena":5,"escolha":"cena5_v2.png","motivo":"x","espelho":"impossivel"}]');
  assert.equal(j[5].espelho, 'impossivel');
  assert.match(promptImagem({ prompt_imagem: 'in front of the mirror', sem_espelho: true }, {}), /There is NO mirror/);
});

// ---------------- C5: nota de realismo do juiz de vídeo ----------------
import { lerRespostaJuizVideo, segundosParado, notaMinima } from '../src/juiz_video.js';
import { ffmpeg as rodarFfmpeg } from '../src/exec.js';

test('C5: nota de realismo — abaixo da mínima reprova; sem nota vale o "ok" antigo', () => {
  const r = lerRespostaJuizVideo('ok: [{"cena":1,"nota":8,"problema":""},{"cena":2,"nota":6.5,"problema":"mãos derretem"},{"cena":3,"ok":false,"problema":"x"},{"cena":4,"nota":"abc"}]', 7);
  assert.deepEqual([r[1].ok, r[1].nota], [true, 8]);
  assert.deepEqual([r[2].ok, r[2].nota], [false, 6.5]);
  assert.equal(r[3].ok, false);
  assert.deepEqual([r[4].ok, r[4].nota], [true, null]);
  assert.equal(notaMinima({}), 7);
  assert.equal(notaMinima({ comfy: { video: { juiz: { nota_minima: 8 } } } }), 8);
});

test('C5: clipe parado é medido (freezedetect) e o clipe em movimento não', async () => {
  const pasta = mkdtempSync(path.join(os.tmpdir(), 'parado-'));
  try {
    const parado = path.join(pasta, 'parado.mp4');
    const mexe = path.join(pasta, 'mexe.mp4');
    await rodarFfmpeg(['-f', 'lavfi', '-i', 'color=c=gray:s=160x284:d=3:r=25', '-pix_fmt', 'yuv420p', parado]);
    await rodarFfmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=160x284:d=3:r=25', '-pix_fmt', 'yuv420p', mexe]);
    assert.ok((await segundosParado(parado)) >= 2.4);
    assert.ok((await segundosParado(mexe)) < 0.5);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

// ---------------- C6: foto real do anúncio na cena ----------------
import { validarRoteiro as validarC6 } from '../src/roteiro.js';
import { clipesNecessarios as clipesC6 } from '../src/clipes.js';

test('C6: foto_real só em detalhe/benefício/prova, só foto limpa e no máximo 2 por versão; sem clipe nessa cena', () => {
  const sb = ['gancho', 'problema', 'detalhe', 'beneficio', 'prova', 'cta'].map((papel, i) => ({ cena: i + 1, papel, prompt_imagem: 'x', prompt_movimento: 'y', legenda_cena: 'z', estado_produto: 'w' }));
  const cena = (imagem, extra = {}) => ({ imagem, texto_tela: `Título ${imagem}`, emoji: '🤖', narracao: `fala diferente número ${imagem}`, ...extra });
  const rot = (cenas, limpas = [1, 2]) => ({ formato: 'produto', fotos_limpas: limpas, storyboard: sb, versoes: [{ id: 'v1', cenas }] });
  const cfg = { bloqueio_valores: { acao: 'erro', padroes: [] }, post: {} };
  const erros = (r) => validarC6(r, cfg).erros.filter((e) => /foto/.test(e));
  assert.deepEqual(erros(rot([1, 2, cena(3, { foto_real: 1 }), cena(4, { foto_real: 2 }), 5, 6].map((c) => (typeof c === 'number' ? cena(c) : c)))), []);
  assert.match(erros(rot([cena(1, { foto_real: 1 }), cena(2), cena(3), cena(4), cena(5), cena(6)])).join(), /só em detalhe/);
  assert.match(erros(rot([cena(1), cena(2), cena(3, { foto_real: 3 }), cena(4), cena(5), cena(6)])).join(), /fotos_limpas/);
  assert.match(erros(rot([cena(1), cena(2), cena(3, { foto_real: 1 }), cena(4, { foto_real: 2 }), cena(5, { foto_real: 1 }), cena(6)])).join(), /máx\. 2/);
  const r = rot([cena(1), cena(2), cena(3, { foto_real: 1 }), cena(4), cena(5), cena(6)]);
  assert.deepEqual(clipesC6(r, 'todas'), [1, 2, 4, 5, 6]);
});

// ---------------- C2: fala na câmera ----------------
import { falaAtiva, papeisFala, promptFala, cortarTrechoFala } from '../src/fala.js';
import { duracaoMidia as duracaoC2 } from '../src/exec.js';

test('C2: fala só nos formatos com pessoa, nos papéis configurados; trecho de áudio igual ao da mixagem', async () => {
  const cfg = { comfy: { video: { fala: { ativa: true, papeis: ['gancho', 'prova'] } } } };
  assert.equal(falaAtiva({ formato: 'pessoa' }, cfg), true);
  assert.equal(falaAtiva({ formato: 'produto' }, cfg), false);
  assert.equal(falaAtiva({ formato: 'pessoa' }, { comfy: { video: { fala: { ativa: false } } } }), false);
  assert.deepEqual(papeisFala(cfg), ['gancho', 'prova']);
  assert.match(promptFala({}, { perfil_en: 'a 25-year-old woman' }), /talks naturally.*lips moving in sync/);
  const pasta = mkdtempSync(path.join(os.tmpdir(), 'fala-'));
  try {
    const wav = path.join(pasta, 'voz.wav');
    await rodarFfmpeg(['-f', 'lavfi', '-i', 'sine=f=300:d=4', '-ar', '48000', wav]);
    const saida = await cortarTrechoFala({ wav, cenaPlano: { audio: { de: 1, ate: 2.2 }, duracao: 1.5 }, atempo: 1.2, saida: path.join(pasta, 't.wav') });
    assert.ok(Math.abs((await duracaoC2(saida)) - 1.5) < 0.05, 'o trecho tem a duração da cena');
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

// ---------------- C7: Premium (Flow) ----------------
import { lerRespostaFlow, planoPremium } from '../src/premium.js';

test('C7: prompt do Flow — beats contíguos em 8 s, sem preço, sem emoji genérico, CTA no carrinho; plano segue os beats', () => {
  const beat = (ini, fim, extra = {}) => ({ ini, fim, papel: 'x', acao: 'a', narracao: 'Olha esse detalhe da manga', texto_tela: 'Manga com babado', emoji: '👚', ...extra });
  const ok = { modelo: 'Veo 3.1 Lite', duracao_seg: 8, prompt: '8-second vertical 9:16 video', legenda_shopee: 'Camisa #moda',
    beats: [beat(0, 2), beat(2, 4), beat(4, 6), beat(6, 8, { narracao: 'Toca no carrinho aqui embaixo!', texto_tela: 'PEGA O SEU NO CARRINHO' })] };
  const f = lerRespostaFlow(`aqui: ${JSON.stringify(ok)}`, { bloqueio_valores: { padroes: [] } });
  assert.equal(f.beats.length, 4);
  const recusa = (mud) => { const j = structuredClone(ok); mud(j); return assert.throws(() => lerRespostaFlow(JSON.stringify(j), {})); };
  recusa((j) => { j.beats[1].narracao = 'Por apenas R$ 49'; });
  recusa((j) => { j.beats[0].emoji = '⭐'; });
  recusa((j) => { j.beats[2].ini = 4.5; });
  recusa((j) => { j.beats[3].narracao = 'Corre que acaba!'; j.beats[3].texto_tela = 'Últimas unidades'; });
  const p = planoPremium(f.beats, [{ ini: 0.1, fim: 0.4, texto: 'Olha' }, { ini: 6.2, fim: 6.6, texto: 'Toca' }], 30);
  assert.equal(p.quadrosTotal, 240);
  assert.deepEqual(p.cenas.map((c) => c.quadros), [60, 60, 60, 60]);
  assert.deepEqual(p.palavras.map((w) => w.cena), [0, 3]);
});

// ---------------- C5: foto real só onde faz sentido ----------------
import { podeUsarFotoReal, destinoReprovado } from '../src/juiz_video.js';

test('C5: clipe reprovado só vira foto real fora do formato pessoa, com foto limpa, em detalhe/benefício/prova/CTA', () => {
  const sb = ['gancho', 'problema', 'detalhe', 'beneficio', 'prova', 'cta'].map((papel) => ({ papel }));
  const r = (formato, limpas = [1]) => ({ formato, fotos_limpas: limpas, storyboard: sb });
  assert.equal(podeUsarFotoReal(r('produto'), 3), true);
  assert.equal(podeUsarFotoReal(r('ugc_pov'), 6), false, 'POV tem mãos de uma pessoa');
  assert.equal(podeUsarFotoReal(r('produto'), 6), true);
  assert.equal(podeUsarFotoReal(r('produto'), 1), false, 'gancho');
  assert.equal(podeUsarFotoReal(r('produto'), 2), false, 'problema');
  assert.equal(podeUsarFotoReal(r('pessoa'), 3), false, 'a foto do anúncio traz outra modelo');
  assert.equal(podeUsarFotoReal(r('produto', []), 3), false, 'sem foto limpa');
  assert.equal(podeUsarFotoReal(r('produto'), 3, { comfy: { video: { juiz: { reprovado: 'imagem' } } } }), false);
});

test('C5: reprovado de vez — com pessoa a cena é removida (máx. 2), sem pessoa vira foto real ou imagem', () => {
  const sb = ['gancho', 'problema', 'detalhe', 'beneficio', 'prova', 'cta'].map((papel) => ({ papel }));
  const pessoa = { formato: 'pessoa', fotos_limpas: [1], storyboard: sb };
  assert.equal(destinoReprovado(pessoa, 2, {}, { cenas: {} }), 'remover');
  assert.equal(destinoReprovado(pessoa, 6, {}, { cenas: { 2: { final: 'remover' }, 3: { final: 'remover' } } }), 'imagem');
  assert.equal(destinoReprovado({ ...pessoa, formato: 'produto' }, 3), 'foto');
  assert.equal(destinoReprovado({ ...pessoa, formato: 'produto' }, 2), 'imagem');
  const r = lerRespostaJuizVideo('[{"cena":1,"nota":3,"problema":"modelo diferente","causa":"imagem"},{"cena":2,"nota":4,"problema":"derrete"}]', 7);
  assert.deepEqual([r[1].causa, r[2].causa], ['imagem', 'clipe']);
});

// ---------------- cena removida: a fala vai para a vizinha ----------------
import { removerCenas } from '../src/pipeline.js';

test('cena reprovada de vez é removida e a fala vai para a vizinha (CTA passa o título)', () => {
  const c = (n, papel, extra = {}) => ({ numero: n, imagem: n, papel, narracao: `fala ${n}`, texto_tela: `T${n}`, emoji: '👚', ...extra });
  const base = [c(1, 'gancho'), c(2, 'problema'), c(3, 'detalhe'), c(4, 'beneficio'), c(5, 'prova'), c(6, 'cta', { texto_tela: 'PEGA O SEU NO CARRINHO' })];
  const r = removerCenas(base, (x) => [2, 6].includes(x.imagem));
  assert.deepEqual(r.removidas, [2, 6]);
  assert.equal(r.cenas.length, 4);
  assert.equal(r.cenas[0].narracao, 'fala 1 fala 2');
  assert.equal(r.cenas[3].narracao, 'fala 5 fala 6');
  assert.equal(r.cenas[3].texto_tela, 'PEGA O SEU NO CARRINHO');
  assert.equal(r.cenas[3].papel, 'cta');
  const g = removerCenas(base, (x) => x.imagem === 1);
  assert.equal(g.cenas[0].narracao, 'fala 1 fala 2', 'a fala do gancho vai para a cena seguinte');
});

test('roteiro: foto_real só no formato produto; figurino cobrado com pessoa; fala de 3–4 s no gancho/prova', () => {
  const sb = ['gancho', 'problema', 'detalhe', 'beneficio', 'prova', 'cta'].map((papel, i) => ({ cena: i + 1, papel, prompt_imagem: 'x', prompt_movimento: 'y', legenda_cena: 'z', estado_produto: 'w' }));
  const cena = (imagem, extra = {}) => ({ imagem, texto_tela: `Título ${imagem}`, emoji: '👚', narracao: `fala curta ${imagem}`, ...extra });
  const cenas = [1, 2, 3, 4, 5, 6].map((n) => cena(n, n === 3 ? { foto_real: 1 } : {}));
  const cfg = { bloqueio_valores: { acao: 'erro', padroes: [] }, post: {} };
  const r = validarC6({ formato: 'pessoa', folha: null, fotos_limpas: [1], storyboard: sb, versoes: [{ id: 'v1', cenas }] }, cfg);
  assert.ok(r.erros.some((e) => /só no formato "produto"/.test(e)));
  assert.ok(r.avisos.some((e) => /figurino_en/.test(e)));
  assert.ok(r.avisos.some((e) => /gancho\): 3 palavras/.test(e)));
});

// ---------------- placa de ambiente: produto só no negativo ----------------
import { negativoAmbiente } from '../src/storyboard.js';

test('placa de ambiente: o nome do produto não entra no prompt (só no negativo)', () => {
  const r = { produto_en: 'black round robot vacuum cleaner', ambiente_en: 'bright living room with a beige sofa' };
  assert.doesNotMatch(promptAmbiente(r), /robot|vacuum/i);
  assert.match(negativoAmbiente(r), /black round robot vacuum cleaner/);
});

// ---------------- gancho que fala: close forte até 2x ----------------
import { ganchoPrecisaClose } from '../src/fala.js';

test('gancho do formato pessoa com rosto pequeno: refaz com close forte até 2x; depois fica sem fala', () => {
  const sb = ['gancho', 'problema', 'detalhe', 'beneficio', 'prova', 'cta'].map((papel) => ({ papel, prompt_imagem: 'x' }));
  const cfg = { comfy: { video: { fala: { ativa: true, papeis: ['gancho', 'prova', 'cta'] } } } };
  const roteiro = { formato: 'pessoa', storyboard: sb };
  assert.equal(ganchoPrecisaClose({ roteiro, cfg, rosto: { ok: false }, tentativa: 1 }), 1);
  assert.equal(ganchoPrecisaClose({ roteiro, cfg, rosto: { ok: false }, tentativa: 2 }), 1);
  assert.equal(ganchoPrecisaClose({ roteiro, cfg, rosto: { ok: false }, tentativa: 3 }), null, 'depois de 2 tentativas: sem fala');
  assert.equal(ganchoPrecisaClose({ roteiro, cfg, rosto: { ok: true } }), null);
  assert.equal(ganchoPrecisaClose({ roteiro: { ...roteiro, formato: 'ugc_pov' }, cfg, rosto: { ok: false } }), null);
  const p = promptCena({ prompt_imagem: 'x', papel: 'gancho', close_forte: true }, { formato: 'pessoa' }, { folha: 2 });
  assert.match(p, /tight head-and-shoulders close-up/);
  assert.doesNotMatch(p, /medium close-up from the chest up/);
});

// ---------------- modo noite (opção a) ----------------
import { aplicarModoNoite } from '../src/produzir.js';
import { clipesNecessarios as clipesNoite, clipesPorProduto } from '../src/clipes.js';
import { configPadrao as cfgPadraoNoite } from '../src/config.js';

test('modo noite: 1 imagem por cena, só gancho/benefício/prova animados, juiz 2 rodadas, fala no gancho e na prova', () => {
  const cfg = aplicarModoNoite(cfgPadraoNoite());
  assert.equal(cfg.comfy.imagem.variacoes_por_cena, 1);
  assert.equal(cfg.comfy.video.cenas_animadas, 'principais');
  assert.equal(cfg.comfy.video.juiz.rodadas, 2);
  assert.deepEqual(cfg.comfy.video.fala.papeis, ['gancho', 'prova']);
  assert.deepEqual(cfg.comfy.video.wan.resolucoes.padrao, [576, 1024], 'Wan 576x1024 também à noite');
  assert.equal(clipesPorProduto('principais'), 3);
  const sb = ['gancho', 'problema', 'detalhe', 'beneficio', 'prova', 'cta'].map((papel) => ({ papel }));
  const roteiro = { storyboard: sb, versoes: [{ id: 'v1', cenas: [1, 2, 3, 4, 5, 6].map((imagem) => ({ imagem })) }, { id: 'v2', cenas: [1, 2, 4, 3, 5, 6].map((imagem) => ({ imagem })) }] };
  assert.deepEqual(clipesNoite(roteiro, 'principais'), [1, 4, 5]);
  assert.deepEqual(clipesNoite(roteiro, 'todas'), [1, 2, 3, 4, 5, 6]);
  const desligado = cfgPadraoNoite();
  desligado.modo_noite.ativo = false;
  assert.equal(aplicarModoNoite(desligado).comfy.video.cenas_animadas, 'todas');
});
