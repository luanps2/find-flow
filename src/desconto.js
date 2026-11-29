// DESCONTO REAL do produto (para o texto do botão de compra — skill findflow-edicao 7):
// consulta só o priceDiscountRate do item na API de afiliados, na hora de produzir (não mexe na mineração).
// Com desconto > 0: "COMPRE AQUI COM / DESCONTO EXCLUSIVO ▼"; sem: "COMPRE AQUI / AQUI EMBAIXO ▼".
// Nunca mostra valor nem %. Guarda em produto.json → desconto_pct e desconto_consultado_em.
import path from 'node:path';
import { lerJson, gravarJson } from './dados.js';
import { consultar } from './shopee.js';
import { temShopee } from './env.js';

const VALIDADE_HORAS = 12;

/** Atualiza o desconto de UM produto (se tiver item_id e a chave da Shopee). Retorna o % ou null. */
export async function atualizarDesconto(pasta, { forcar = false } = {}) {
  const arq = path.join(pasta, 'produto.json');
  const p = lerJson(arq);
  const itemId = String(p?.item_id ?? p?.itemId ?? '').replace(/\D/g, '');
  if (!p || !itemId || p.teste || p.simulado || !temShopee()) return p?.desconto_pct ?? null;
  const idade = p.desconto_consultado_em ? (Date.now() - Date.parse(p.desconto_consultado_em)) / 3.6e6 : Infinity;
  if (!forcar && idade < VALIDADE_HORAS) return p.desconto_pct ?? null;
  const d = await consultar(`{ productOfferV2(itemId: ${itemId}, limit: 1) { nodes { itemId priceDiscountRate } } }`, { tentativas: 2 });
  const no = d?.productOfferV2?.nodes?.[0];
  if (!no) return p.desconto_pct ?? null;
  const pct = Math.max(0, Number(no.priceDiscountRate) || 0);
  gravarJson(arq, { ...p, desconto_pct: pct, desconto_consultado_em: new Date().toISOString() });
  return pct;
}
