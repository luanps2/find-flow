// Testes unitários da mineração v2 (sem API): node --test testes/unit-mineracao.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carregarConfig } from '../src/config.js';
import { catalogoVazio, registrarLeitura, diasDeNovo, textoNovo, ordemRodizio } from '../src/catalogo.js';
import { motivoTituloQuebrado, marcarPosicoes, filtrarOportunidades } from '../src/oportunidades.js';

const cfg = carregarConfig();
const prod = (id, extra = {}) => ({
  item_id: String(id), nome: 'Organizador de Gaveta Ajustável', vendas: 0, nota: 0, comissao_pct: 20,
  comissao_vendedor_pct: 10, loja_tipo: 'oficial', categoria: '100636', topo_pct: 5, ...extra, // topo_pct 5: tem novidade (B1)
});

test('base: a 1ª leitura não marca nada como NOVO', () => {
  const cat = catalogoVazio('123');
  const r = registrarLeitura(cat, [prod(10), prod(20)], { dia: '2026-11-28' });
  assert.equal(r.novos.length, 0);
  assert.deepEqual(Object.keys(cat.itens).sort(), ['10', '20']);
});

test('depois da base completa: itemId desconhecido e maior = NOVO com data', () => {
  const cat = catalogoVazio('123');
  registrarLeitura(cat, [prod(10), prod(20)], { dia: '2026-11-28' });
  cat.base_completa = true;
  cat.maior_id_base = '20';
  const r = registrarLeitura(cat, [prod(10), prod(20), prod(30), prod(15)], { dia: '2026-11-30' });
  assert.deepEqual(r.novos.map((o) => o.item_id), ['30']);
  assert.equal(r.faltavam, 1); // o 15 é antigo: faltou na base, não é NOVO
  assert.equal(diasDeNovo(cat, '30', '2026-12-03'), 3);
  assert.equal(diasDeNovo(cat, '15', '2026-12-03'), null);
  assert.equal(textoNovo(0), 'NOVO hoje');
  assert.equal(textoNovo(3), 'NOVO há 3 dias');
});

test('proteção desligada: todo desconhecido vira NOVO', () => {
  const cat = catalogoVazio('1');
  registrarLeitura(cat, [prod(20)]);
  cat.base_completa = true;
  cat.maior_id_base = '20';
  const r = registrarLeitura(cat, [prod(15)], { exigirIdMaior: false });
  assert.equal(r.novos.length, 1);
});

test('rodízio: nunca lidas → em andamento → lidas há mais tempo', () => {
  const lojas = [{ loja_id: 'a' }, { loja_id: 'b' }, { loja_id: 'c' }, { loja_id: 'd' }];
  const resumo = {
    a: { base_completa: true, ultima_leitura: '2026-11-27T00:00:00Z', retomar_pagina: 1 },
    b: { base_completa: true, ultima_leitura: '2026-11-20T00:00:00Z', retomar_pagina: 1 },
    c: { base_completa: false, ultima_leitura: '2026-11-28T00:00:00Z', retomar_pagina: 40 },
  };
  assert.deepEqual(ordemRodizio(lojas, resumo).map((l) => l.loja_id), ['d', 'c', 'b', 'a']);
});

test('título: só recusa título quebrado (SEO e nome curto de marca passam)', () => {
  assert.equal(motivoTituloQuebrado('Quadro Minimalista Quadro Decorativo Quadro Abstrato Sala'), null);
  assert.equal(motivoTituloQuebrado('Total Reset'), null);
  assert.equal(motivoTituloQuebrado('Ômega 3 - 30 Cápsulas'), null);
  assert.equal(motivoTituloQuebrado('Beleza Beleza Beleza'), 'título quebrado');
  assert.equal(motivoTituloQuebrado('   '), 'título quebrado');
});

test('posição no catálogo inteiro da loja', () => {
  const ids = Array.from({ length: 100 }, (_, i) => String(1000 + i));
  const [a, b] = marcarPosicoes([prod(1099), prod(1000)], ids, cfg);
  assert.equal(a.posicao_loja, 1);
  assert.equal(a.topo_pct, 1);
  assert.equal(a.topo, true);
  assert.equal(b.topo_pct, 100);
  assert.equal(b.topo, false);
});

test('filtros: loja oficial obrigatória, vendas, comissão, nota, categoria, histórico, ignorados', () => {
  const c = structuredClone(cfg);
  c.mineracao.oportunidade.categorias_bloqueadas = ['999'];
  const lista = [
    prod(1),
    prod(2, { loja_tipo: 'indicada' }),
    prod(3, { vendas: 11 }),
    prod(4, { comissao_pct: 11.9 }),
    prod(5, { nota: 4.2 }),
    prod(6, { categoria: '999' }),
    prod(7),
    prod(8),
    prod(9, { vendas: 10, nota: 4.8 }),
  ];
  const r = filtrarOportunidades(lista, c, { jaDivulgados: new Set(['7']), ignorar: new Set(['8']) });
  assert.deepEqual(r.aprovados.map((o) => o.item_id), ['1', '9']);
  assert.equal(r.motivos['não é loja oficial'], 1);
  assert.equal(r.motivos['mais de 10 vendas'], 1);
  assert.equal(r.motivos['comissão abaixo de 12%'], 1);
  assert.equal(r.motivos['nota abaixo de 4.5'], 1);
  assert.equal(r.motivos['categoria bloqueada'], 1);
  assert.equal(r.motivos['já divulgado'], 1);
  assert.equal(r.motivos['ignorado no painel'], 1);
});

// ---------------- pontuação ----------------
import { pontuar, motivoOportunidade, lerRespostaPotencial, ranquear } from '../src/pontuacao.js';

const cheio = prod(1, { preco: 100, comissao_rs: 30, comissao_vendedor_pct: 30, novo_dias: 0, topo: true, topo_pct: 1, loja: 'Loja X', loja_info: { nota: 4.9 } });

test('pontuação: produto ideal = 80 sem potencial e 100 com potencial 10', () => {
  assert.equal(pontuar(cheio, cfg), 80);
  assert.equal(pontuar(cheio, cfg, 10), 100);
});

test('pontuação: preço fora da faixa e loja com nota baixa reduzem; sem nota não perde', () => {
  assert.equal(pontuar({ ...cheio, preco: 250 }, cfg), Math.round(80 * 0.85));
  assert.equal(pontuar({ ...cheio, loja_info: { nota: 4.3 } }, cfg), Math.round(80 * 0.9));
  assert.equal(pontuar({ ...cheio, nota: 0 }, cfg), 80);
  assert.ok(pontuar({ ...cheio, vendas: 10 }, cfg) < 80);
  assert.ok(pontuar({ ...cheio, novo_dias: null }, cfg) < 80);
});

test('motivo do card', () => {
  const m = motivoOportunidade({ ...cheio, preco: 89.9, comissao_pct: 33, comissao_rs: 29.67, novo_dias: 2, potencial: 8 });
  assert.equal(m, 'Loja oficial · NOVO há 2 dias · 0 vendas · R$ 89,90 · 33% = R$ 29,67 (+30% extra) · potencial 8/10');
});

test('potencial: lê o JSON do Claude e usa no ranking', async () => {
  const r = lerRespostaPotencial('Aqui: [{"id":"1","d":8,"p":6,"i":10,"v":8,"motivo":"mostra fácil"}] fim');
  assert.equal(r['1'].potencial, 8);
  const { ranking, aviso } = await ranquear([cheio, prod(2, { preco: 50, comissao_rs: 5 })], cfg, {
    usarClaude: true, perguntar: async () => '[{"id":"1","d":10,"p":10,"i":10,"v":10,"motivo":"ok"}]',
  });
  assert.ok(aviso.startsWith('1 produto(s) ficaram sem nota')); // o 2 não veio na resposta (nem na 2ª tentativa): fica FORA
  assert.equal(ranking.length, 1);
  assert.equal(ranking[0].item_id, '1');
  assert.equal(ranking[0].pontuacao, 100);
  assert.match(ranking[0].motivo, /potencial 10\/10/);
});

test('potencial: Claude falhou → produto FORA do ranking (nunca sem filtro), com aviso', async () => {
  let chamadas = 0;
  const { ranking, aviso } = await ranquear([cheio], cfg, { usarClaude: true, perguntar: async () => { chamadas++; throw new Error('fora'); } });
  assert.equal(ranking.length, 0);
  assert.equal(chamadas, 2, '1 lote + 1 nova tentativa');
  assert.match(aviso, /FORA do ranking/);
});

test('potencial: lotes de 10, objeto quebrado não derruba os outros, 2ª tentativa só para quem faltou', async () => {
  const lista = Array.from({ length: 12 }, (_, i) => prod(i + 1, { comissao_rs: 30 - i, loja_id: `L${i}` }));
  const pedidos = [];
  const perguntar = async ({ pedido }) => {
    const ids = [...pedido.matchAll(/\[(\d+)\]/g)].map((m) => m[1]);
    pedidos.push(ids.length);
    // 1ª vez: o id 3 vem com JSON quebrado; na 2ª tentativa vem certo
    return ids.map((id) => (id === '3' && pedidos.length <= 2 ? '{"id":"3","d":8,"p":' : `{"id":"${id}","d":8,"p":8,"i":8,"v":8,"motivo":"x"}`)).join(',');
  };
  const { ranking, aviso } = await ranquear(lista, cfg, { usarClaude: true, perguntar });
  assert.deepEqual(pedidos, [10, 2, 1]);
  assert.equal(aviso, null);
  assert.ok(ranking.some((o) => o.item_id === '3'));
});

test('finalistas: no máximo N por loja', async () => {
  const lista = [1, 2, 3, 4].map((i) => prod(i, { loja_id: 'A', preco: 100, comissao_rs: 30 - i })).concat([prod(9, { loja_id: 'B', preco: 100, comissao_rs: 1 })]);
  const { finalistas } = await ranquear(lista, cfg, { usarClaude: false });
  assert.deepEqual(finalistas.map((o) => o.item_id), ['1', '2', '9']);
});

// ---------------- feeds ----------------
import { lojaDoLink, juntarCategorias, nomeCategoria } from '../src/feeds.js';

test('feed: loja pelo link e nomes de categoria com os pais', () => {
  assert.equal(lojaDoLink('https://shopee.com.br/product/455834389/4094580396'), '455834389');
  assert.equal(lojaDoLink('https://x/y'), null);
  const mapa = juntarCategorias({}, { global_catid1: '100636', global_category1: 'Home & Living', global_catid2: '100722', global_category2: 'Party Supplies' });
  assert.equal(nomeCategoria('100722', mapa), 'Home & Living › Party Supplies');
  assert.equal(nomeCategoria('999', mapa), '999');
});

test('motivo mostra a origem do NOVO; categoria bloqueada vale em qualquer nível', () => {
  assert.match(motivoOportunidade({ ...cheio, novo_dias: 0, novo_origem: 'feed' }), /NOVO hoje \(feed\)/);
  const c = structuredClone(cfg);
  c.mineracao.oportunidade.categorias_bloqueadas = ['100722'];
  const r = filtrarOportunidades([prod(1, { categoria: '100636', categorias: ['100636', '100722'] })], c);
  assert.equal(r.aprovados.length, 0);
});

// ---------------- agenda noturna ----------------
import { janelasDaNoite, minutosDoDia, textoRelatorioNoite } from '../src/noite.js';
import { validarAgenda } from '../src/agenda.js';

test('agenda: janelas padrão 1h–4h e 4h–8h, a partir do início', () => {
  const ag = { mineracao: { inicio: '01:00', fim: '04:00' }, producao: { inicio: '04:00', fim: '08:00' } };
  const t0 = new Date('2026-11-30T01:00:00').getTime();
  const j = janelasDaNoite(ag, t0);
  const h = 3600000;
  assert.equal(j.mineracao.fim - t0, 3 * h);
  assert.equal(j.producao.inicio - t0, 3 * h);
  assert.equal(j.producao.fim - t0, 7 * h);
  // produção que começa um pouco depois da mineração: respeita o intervalo
  const j2 = janelasDaNoite({ ...ag, producao: { inicio: '05:00', fim: '08:00' } }, t0);
  assert.equal(j2.producao.inicio - t0, 4 * h);
  // virando a meia-noite
  const j3 = janelasDaNoite({ mineracao: { inicio: '23:00', fim: '01:00' }, producao: { inicio: '01:00', fim: '06:00' } }, t0);
  assert.equal(j3.mineracao.fim - t0, 2 * h);
  assert.equal(j3.producao.fim - t0, 7 * h);
  assert.equal(minutosDoDia('04:30'), 270);
  assert.throws(() => minutosDoDia('25:00'));
});

test('agenda: validação dos horários', () => {
  const ag = { mineracao: { inicio: '01:00', fim: '04:00' }, producao: { inicio: '04:00', fim: '08:00' } };
  assert.equal(validarAgenda(ag), true);
  assert.throws(() => validarAgenda({ ...ag, producao: { inicio: '03:00', fim: '08:00' } }), /antes de a mineração terminar/);
  assert.throws(() => validarAgenda({ ...ag, mineracao: { inicio: '01:00', fim: '01:00' } }), /início e fim diferentes/);
});

test('agenda: relatório da noite em texto', () => {
  const t0 = new Date('2026-11-30T01:00:00').getTime();
  const txt = textoRelatorioNoite({
    dia: '2026-11-30', origem: 'agenda noturna', teste: false, acordado: true, ao_terminar: 'nada',
    janelas: janelasDaNoite({ mineracao: { inicio: '01:00', fim: '04:00' }, producao: { inicio: '04:00', fim: '08:00' } }, t0),
    mineracao: { inicio: t0, fim: t0 + 3600000, finalistas: 40, resumo: { linhas_feed: 100, novos_feed: 3, lojas: 120, lojas_completas: 118, lidos: 5000, novos_releitura: 7, aprovados: 900, falhas: 2 } },
    producao: { inicio: t0 + 3 * 3600000, fim: t0 + 5 * 3600000, quantidade: 8, relatorio: { videos_gerados: 24, falhas: [], minutos: 120 } },
  });
  assert.match(txt, /PC acordado durante as tarefas: sim/);
  assert.match(txt, /3 NOVO\(S\) · feed/);
  assert.match(txt, /7 NOVO\(S\) · releitura/);
  assert.match(txt, /24 vídeo\(s\) novo\(s\)/);
});

// ---------------- Parte B: novidade obrigatória, bloqueios, potencial mínimo, categorias ----------------
import { motivoBloqueio } from '../src/oportunidades.js';
import { normalizarOferta } from '../src/shopee.js';

test('B1: sem NOVO e fora do top 20% da loja não entra; NOVO entra mesmo fora do topo', () => {
  const r = filtrarOportunidades([prod(1, { topo_pct: 72 }), prod(2, { topo_pct: 72, novo_dias: 1 }), prod(3, { topo_pct: 20 })], cfg);
  assert.deepEqual(r.aprovados.map((o) => o.item_id), ['2', '3']);
  assert.equal(r.motivos['sem novidade (fora do top 20% mais recentes da loja)'], 1);
});

test('B3: bloqueios por termo no título (licenciado, infantil, saúde/estética), sem acento e palavra inteira', () => {
  assert.ok(motivoBloqueio('Tenis Infantil Juvenil Meninas Stitch Disney', cfg).startsWith('personagem/marca licenciada'));
  assert.ok(motivoBloqueio('Tênis Homem-Aranha Spider', cfg).includes('(homem aranha)'));
  assert.ok(motivoBloqueio('Kit Bebê Body Algodão', cfg).includes('(bebe)'));
  assert.equal(motivoBloqueio('Creatina Monohidratada 1Kg', cfg), 'promessa de saúde/estética (creatina)');
  assert.match(motivoBloqueio('Kit 6 Calcinhas Boxer Redutora', cfg), /redutora/);
  assert.equal(motivoBloqueio('Organizador de Gaveta Ajustável', cfg), null);
  assert.equal(motivoBloqueio('Babador de silicone', cfg), null, 'termo dentro de outra palavra não bloqueia');
  const r = filtrarOportunidades([prod(1, { nome: 'Shampoo Antiqueda Hairvik' })], cfg);
  assert.equal(r.aprovados.length, 0);
});

test('B2: com a nota do Claude, potencial < 6 sai do ranking final', async () => {
  const lista = [prod(1, { comissao_rs: 30 }), prod(2, { comissao_rs: 29 }), prod(3, { comissao_rs: 1 })];
  const perguntar = async () => '[{"id":"1","d":8,"p":8,"i":8,"v":8,"motivo":"a"},{"id":"2","d":4,"p":5,"i":5,"v":4,"motivo":"b"}]';
  const r = await ranquear(lista, cfg, { usarClaude: true, perguntar });
  assert.deepEqual(r.ranking.map((o) => o.item_id), ['1']);
  assert.equal(r.abaixoPotencial, 2);
  const semClaude = await ranquear(lista, cfg, { usarClaude: true, perguntar: async () => { throw new Error('sem cota'); } });
  assert.equal(semClaude.ranking.length, 0, 'sem a nota do Claude, ninguém entra (avisa)');
});

test('B4: categoria sem o nível vazio (0)', () => {
  const o = normalizarOferta({ itemId: 1, productName: 'x', productCatIds: [100636, 100717, 0], priceMin: '10', commissionRate: '0.1' });
  assert.deepEqual(o.categorias, ['100636', '100717']);
});

// ---------------- B7: rodízio de modelos ----------------
import { avisosRodizio, listarFolhas } from '../src/modelos.js';

test('B7: mesma folha em 2 produtos do dia, havendo outra do mesmo gênero para o nicho → aviso', () => {
  if (!listarFolhas(cfg).some((f) => f.nome === 'mulher-morena')) return; // sem as folhas no PC: nada a conferir
  const dia = [
    { nome: '001_a', roteiro: { formato: 'pessoa', folha: 'mulher-morena', nicho: 'moda' } },
    { nome: '002_b', roteiro: { formato: 'pessoa', folha: 'mulher-morena', nicho: 'moda' } },
    { nome: '003_c', roteiro: { formato: 'produto', folha: 'mulher-morena', nicho: 'moda' } },
  ];
  const a = avisosRodizio(dia, cfg);
  assert.equal(a.length, 1);
  assert.match(a[0], /mulher-morena.*2 produtos/);
  assert.deepEqual(avisosRodizio(dia.slice(0, 1), cfg), []);
});

// ---------------- bloqueio por categoria (Health › Food Supplement e subcategorias) ----------------
import { motivoBloqueioCategoria } from '../src/oportunidades.js';

test('bloqueio por categoria: Food Supplement e as subcategorias (pela cadeia de pais)', () => {
  const mapa = {
    100001: { nome: 'Health', pai: null }, 100002: { nome: 'Food Supplement', pai: '100001' },
    200001: { nome: 'Weight Management', pai: '100002' }, 300001: { nome: 'Home & Living', pai: null },
  };
  assert.equal(motivoBloqueioCategoria({ categoria: '100001', categorias: ['100001', '100002', '200001'] }, cfg, mapa), 'promessa de saúde/estética (categoria Food Supplement)');
  assert.equal(motivoBloqueioCategoria({ categoria: '200001', categorias: ['200001'] }, cfg, mapa), 'promessa de saúde/estética (categoria Food Supplement)');
  assert.equal(motivoBloqueioCategoria({ categoria: '300001', categorias: ['300001'] }, cfg, mapa), null);
});

// ---------------- nota de potencial × limite de uso do Claude (falha de 2026-12-01) ----------------
import { limiteDoClaude, notasDePotencial } from '../src/pontuacao.js';

const MSG_LIMITE = "Claude: You've hit your 5-hour limit · resets 4am (America/Sao_Paulo)";

test('limite do Claude: reconhece a mensagem e a hora de volta; outras falhas não são limite', () => {
  const agora = new Date(2026, 11, 1, 3, 38);
  const l = limiteDoClaude(MSG_LIMITE, agora);
  assert.equal(l.reset.getTime(), new Date(2026, 11, 1, 4, 0).getTime());
  assert.equal(limiteDoClaude("You've hit your limit · resets 3am", agora).reset.getDate(), 2, 'já passou hoje → amanhã');
  assert.equal(limiteDoClaude('resposta do Claude sem JSON'), null);
  assert.equal(limiteDoClaude('sem cota'), null);
});

test('limite do Claude com volta DENTRO da janela: para, espera o reset e conclui a nota (sem gastar 40 chamadas)', async () => {
  let relogio = new Date(2026, 11, 1, 3, 38).getTime();
  let chamadas = 0;
  const esperas = [];
  const perguntar = async ({ pedido }) => {
    chamadas++;
    if (relogio < new Date(2026, 11, 1, 4, 0).getTime()) throw new Error(MSG_LIMITE);
    const ids = [...pedido.matchAll(/\[(\d+)\]/g)].map((m) => m[1]);
    return JSON.stringify(ids.map((id) => ({ id, d: 8, p: 8, i: 8, v: 8, motivo: 'ok' })));
  };
  const lista = Array.from({ length: 25 }, (_, i) => prod(i + 1, { comissao_rs: 30 - i }));
  const r = await notasDePotencial(lista, cfg, {
    perguntar, prazo: new Date(2026, 11, 1, 5, 0).getTime(), agora: () => new Date(relogio),
    esperarMs: async (ms) => { esperas.push(ms); relogio += ms; },
  });
  assert.equal(esperas.length, 1, 'esperou o reset uma vez');
  assert.ok(Math.abs(relogio - new Date(2026, 11, 1, 4, 2).getTime()) < 1000, 'reset + 2 min de folga');
  assert.equal(r.falhas, 0);
  assert.equal(chamadas, 4, '1 chamada barrada + 3 lotes depois do reset (antes eram 40 falhas)');
  assert.deepEqual([r.limite.esperou, r.limite.ativo], [true, false]);
});

test('limite do Claude com volta FORA da janela: para no 1º pedido e o ranking sai PROVISÓRIO (não vazio)', async () => {
  let chamadas = 0;
  const perguntar = async () => { chamadas++; throw new Error(MSG_LIMITE); };
  const lista = [prod(1, { comissao_rs: 30 }), prod(2, { comissao_rs: 20 }), prod(3, { comissao_rs: 10 })];
  const agora = () => new Date(2026, 11, 1, 3, 38);
  const r = await ranquear(lista, cfg, { usarClaude: true, perguntar, prazo: new Date(2026, 11, 1, 3, 50).getTime(), agora, esperarMs: async () => { throw new Error('não devia esperar'); } });
  assert.equal(chamadas, 1, 'nenhum pedido depois do limite');
  assert.equal(r.provisorio, true);
  assert.equal(r.ranking.length, 3, 'por falta de cota o ranking não esvazia');
  assert.match(r.aviso, /Limite de uso do Claude atingido às 03:38 \(volta às 04:00\).*PROVISÓRIO.*--dos-dados/);
  // sem prazo (rodada manual) também não espera: provisório na hora
  const r2 = await ranquear(lista, cfg, { usarClaude: true, perguntar, agora });
  assert.equal(r2.provisorio, true);
  // resposta inválida (não é limite) continua com a regra antiga: sem nota = fora
  const r3 = await ranquear(lista, cfg, { usarClaude: true, perguntar: async () => 'sem json' });
  assert.equal(r3.ranking.length, 0);
  assert.equal(r3.provisorio, false);
});

// ---------------- limite do Claude na produção ----------------
import { textoLimite } from '../src/claude.js';
import { aplicarModoNoite } from '../src/produzir.js';

test('produção à noite: a janela vira prazo para esperar o limite do Claude; o relatório diz o que houve', () => {
  const c = aplicarModoNoite(structuredClone(cfg), { fimJanela: 123 });
  assert.equal(c.claude.esperar_limite_ate, 123);
  const t = textoLimite({ quando: new Date(2026, 11, 3, 4, 10), reset: new Date(2026, 11, 3, 5, 0), esperou: true });
  assert.match(t, /atingido às 04:10 \(volta às 05:00\) — a produção esperou e continuou/);
});
