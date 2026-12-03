// Nicho do FindFlow (src/edicao/nichos.js) a partir dos NOMES das categorias da Shopee (dados/categorias.json).
// A 1ª regra que casar com algum nível da categoria vence; sem casar → "casa" (o padrão da edição).
import { categoriasGuardadas } from '../feeds.js';

const REGRAS = [
  [/pet/i, 'pet'],
  [/mom\s*&\s*baby|baby|kids|toys|hobbies/i, 'infantil'],
  [/stationery|books|art supplies/i, 'papelaria'],
  // beleza só com subcategoria DE BELEZA (maquiagem, pele, cabelo, perfume, unhas); "Beauty" genérico, "Personal Care"
  // (higiene: palito, escova de dente…) e "Bath & Body" caem em casa (decisão do usuário, 2026-12-02)
  [/makeup|make-up|cosmetic|lips?\b|eyes?\b|face\b|skin\s*care|skincare|hair|fragrance|perfume|nails?\b|beauty sets/i, 'beleza'],
  // 'accessories' sozinho NÃO é moda (Water Bottles & Accessories, Mobile Accessories…): os de moda ficam em Fashion Accessories
  [/fashion|clothes|shoes|bags|watches|jewel|muslim/i, 'moda'],
  [/sports|outdoor|fitness|cycling/i, 'fitness'],
  [/food|beverage|drinks|snacks|grocer/i, 'alimentos'],
  [/storage|organi[sz]|organizer/i, 'organizacao'],
  [/mobile|gadget|computer|laptop|audio|camera|gaming|consoles|electronic|smart/i, 'tech'],
  [/home|living|kitchen|furniture|appliance|tools|garden|decor/i, 'casa'],
];

/** Nomes da categoria e dos pais (nível 3 → 1). */
export function cadeiaDaCategoria(id, mapa = categoriasGuardadas().categorias) {
  const nomes = [];
  let atual = mapa?.[String(id)];
  for (let i = 0; atual && i < 4; i++) {
    nomes.push(atual.nome);
    atual = atual.pai ? mapa[String(atual.pai)] : null;
  }
  return nomes;
}

/** Nicho pelos ids de categoria (qualquer nível) ou pelos nomes. */
export function nichoDaCategoria(ids = [], { mapa, nomes = [] } = {}) {
  const todos = [...nomes, ...ids.flatMap((id) => cadeiaDaCategoria(id, mapa))];
  // a regra de maior prioridade que casar com QUALQUER nível vence ("Pets › Cat Food" é pet, não alimentos)
  for (const [re, nicho] of REGRAS) if (todos.some((nome) => re.test(nome))) return nicho;
  return 'casa';
}
