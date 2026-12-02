// ITEM do modo por link: pasta <dia>/_link/NNN_produto/ com o produto.json (origem "link").
// A pasta começa com "_" de propósito: a esteira, o painel, a montagem do dia e o arquivamento a ignoram.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { slugificar } from '../novo.js';
import { lerJson } from '../dados.js';
import { pastaLinkDoDia } from './config.js';

/** Itens já criados no dia: [{ pasta, produto }]. */
export function listarItensLink(pastaDia) {
  const base = pastaLinkDoDia(pastaDia);
  if (!existsSync(base)) return [];
  return readdirSync(base)
    .filter((n) => /^\d{3}_/.test(n))
    .sort()
    .map((n) => ({ pasta: path.join(base, n), produto: lerJson(path.join(base, n, 'produto.json')) }))
    .filter((x) => x.produto);
}

/** Pasta do item para o itemId (reaproveita a existente; senão cria NNN_slug). */
export function pastaDoItem(pastaDia, itemId, nome = 'produto') {
  const existente = listarItensLink(pastaDia).find((x) => String(x.produto.itemId) === String(itemId));
  if (existente) return existente.pasta;
  const base = pastaLinkDoDia(pastaDia);
  mkdirSync(base, { recursive: true });
  const n = readdirSync(base).map((x) => parseInt(x.match(/^(\d{3})_/)?.[1] ?? '0', 10)).reduce((a, b) => Math.max(a, b), 0) + 1;
  const pasta = path.join(base, `${String(n).padStart(3, '0')}_${slugificar(nome)}`);
  mkdirSync(pasta, { recursive: true });
  return pasta;
}

/** Grava o produto.json do item (com origem "link", o link colado, os avisos e a origem dos dados). */
export function gravarItem(pasta, { produto, linkColado, avisos = [], origem, video = null, coleta = null }) {
  const dados = {
    ...produto,
    origem: 'link',
    link_colado: linkColado,
    dados_de: origem,
    avisos,
    video_vendedor: video ? { duracao: video.duracao, largura: video.largura, altura: video.altura } : null,
    coleta: coleta ? { ok: !!coleta.ok, motivo: coleta.motivo ?? null, origem: coleta.origem ?? null } : null,
    criado_em: new Date().toISOString(),
  };
  writeFileSync(path.join(pasta, 'produto.json'), `${JSON.stringify(dados, null, 2)}\n`, 'utf8');
  return dados;
}
