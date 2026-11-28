#!/usr/bin/env node
// Cria as pastas dos produtos a partir de entrada/produtos.txt.
//   node src/novo.js [--dia AAAA-MM-DD] [--arquivo caminho.txt]
//
// Formato do produtos.txt (uma linha por produto; linhas vazias e com # são ignoradas):
//   nome | preço | link_afiliado | observações (opcional)
import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RAIZ, pastaDoDia } from './config.js';
import { dataLocal, criarLog } from './log.js';
import { atualizarStatus, listarProdutosDoDia, atualizarResumoDia, contarMaterial } from './status.js';

const log = criarLog('novo');

export function slugificar(texto) {
  return String(texto)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 40).replace(/-+$/, '') || 'produto';
}

/** Lê o texto do produtos.txt → [{ linha, nome, preco, link_afiliado, observacoes }] + erros */
export function lerListaProdutos(conteudo) {
  const produtos = [];
  const erros = [];
  conteudo.replace(/^﻿/, '').split(/\r?\n/).forEach((bruta, i) => {
    const linha = bruta.trim();
    if (!linha || linha.startsWith('#')) return;
    const [nome, preco, link, ...resto] = linha.split('|').map((s) => s.trim());
    if (!nome) {
      erros.push(`linha ${i + 1}: sem nome`);
      return;
    }
    if (link && !/^https?:\/\//i.test(link)) erros.push(`linha ${i + 1}: link não começa com http(s):// — "${link}"`);
    produtos.push({ linha: i + 1, nome, preco: preco ?? '', link_afiliado: link ?? '', observacoes: resto.join(' | ') });
  });
  return { produtos, erros };
}

function lerProdutoJson(pasta) {
  try {
    return JSON.parse(readFileSync(path.join(pasta, 'produto.json'), 'utf8'));
  } catch {
    return {};
  }
}

/**
 * Cria as pastas dos produtos no dia. Produtos já existentes no dia
 * (mesmo item da Shopee, mesmo link ou mesmo nome) não são duplicados.
 * Cada item: { nome, preco, link_afiliado, observacoes, extras? } — "extras" vai
 * junto para o produto.json (usado pela mineração).
 * Retorna { criados: [pasta], repetidos: [nome] }.
 */
export function criarProdutos(lista, pastaDia) {
  mkdirSync(pastaDia, { recursive: true });
  const existentes = listarProdutosDoDia(pastaDia).map((p) => ({ pasta: p, ...lerProdutoJson(p) }));
  let numero = readdirSync(pastaDia)
    .map((n) => parseInt(n.match(/^(\d{3})_/)?.[1] ?? '0', 10))
    .reduce((a, b) => Math.max(a, b), 0);

  const criados = [];
  const repetidos = [];
  for (const p of lista) {
    const dup = existentes.find((e) =>
      (p.extras?.item_id && String(e.item_id ?? '') === String(p.extras.item_id)) ||
      (p.link_afiliado && e.link_afiliado === p.link_afiliado) ||
      String(e.nome ?? '').toLowerCase() === p.nome.toLowerCase());
    if (dup) {
      repetidos.push(`${p.nome} (já existe em ${path.basename(dup.pasta)})`);
      continue;
    }
    numero++;
    const pasta = path.join(pastaDia, `${String(numero).padStart(3, '0')}_${slugificar(p.nome)}`);
    for (const sub of ['fotos', 'clipes', 'modelo']) mkdirSync(path.join(pasta, sub), { recursive: true });
    const produto = {
      nome: p.nome,
      preco: p.preco,
      link_afiliado: p.link_afiliado,
      observacoes: p.observacoes,
      ...(p.extras ?? {}), // dados da mineração (item_id, vendas, nota, comissão…)
      criado_em: new Date().toISOString(),
    };
    writeFileSync(path.join(pasta, 'produto.json'), JSON.stringify(produto, null, 2) + '\n', 'utf8');
    atualizarStatus(pasta, {
      produto: path.basename(pasta),
      etapa: 'aguardando material',
      material: contarMaterial(pasta),
      tem_roteiro: false,
    });
    existentes.push({ pasta, ...produto });
    criados.push(pasta);
  }
  atualizarResumoDia(pastaDia);
  return { criados, repetidos };
}

async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const dia = valor('--dia') ?? dataLocal();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) {
    console.error(`Data inválida: "${dia}". Use AAAA-MM-DD.`);
    process.exit(1);
  }
  const arquivo = path.resolve(valor('--arquivo') ?? path.join(RAIZ, 'entrada', 'produtos.txt'));
  if (!existsSync(arquivo)) {
    console.error(`Arquivo não encontrado: ${arquivo}\nCrie-o com uma linha por produto: nome | preço | link | observações`);
    process.exit(1);
  }

  const { produtos, erros } = lerListaProdutos(readFileSync(arquivo, 'utf8'));
  for (const e of erros) log.aviso(e);
  if (produtos.length === 0) {
    console.error('Nenhum produto válido no arquivo.');
    process.exit(1);
  }

  const pastaDia = pastaDoDia(dia);
  const { criados, repetidos } = criarProdutos(produtos, pastaDia);
  for (const c of criados) log.info(`Criado: ${path.relative(RAIZ, c)}`);
  for (const r of repetidos) log.aviso(`Ignorado (repetido): ${r}`);

  // renomeia o arquivo para não ser processado de novo
  const base = path.join(path.dirname(arquivo), `produtos_${dia}_processado`);
  let destino = `${base}.txt`;
  for (let i = 2; existsSync(destino); i++) destino = `${base}-${i}.txt`;
  renameSync(arquivo, destino);

  console.log(`\n${criados.length} produto(s) criado(s) em saida/${dia}/` +
    `${repetidos.length ? ` (${repetidos.length} repetido(s) ignorado(s))` : ''}.`);
  console.log(`Lista processada movida para ${path.relative(RAIZ, destino)}`);
  console.log('\nPróximo passo: peça ao Claude "gerar roteiros do dia".');
}

// roda o main só quando executado direto (não quando importado pela interface)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    log.erro(e.stack ?? e.message);
    process.exit(1);
  });
}
