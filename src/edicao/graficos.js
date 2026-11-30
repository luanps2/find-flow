// Gráficos da edição (títulos com emoji e botão de compra) — chama scripts/edicao/graficos.py (Pillow).
// Também garante os recursos (fontes estáticas + kit de efeitos) na 1ª montagem (scripts/edicao/preparar.py).
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from '../config.js';
import { executar } from '../exec.js';

export const PASTA_FONTES = path.join(RAIZ, 'assets', 'fonts');
export const PASTA_SFX = path.join(RAIZ, 'assets', 'sfx');
const FONTES = ['Fredoka-Bold.ttf', 'Baloo2-ExtraBold.ttf', 'Nunito-Black.ttf', 'Montserrat-Black.ttf'];
const EFEITOS = ['whoosh', 'pop', 'ding', 'riser', 'boom', 'caixa', 'click'];

/** Fontes e efeitos existem? Se faltar algo, roda o preparar.py (baixa as fontes OFL e gera o kit). */
export async function garantirRecursos(cfg) {
  const falta = FONTES.some((f) => !existsSync(path.join(PASTA_FONTES, f))) || EFEITOS.some((e) => !existsSync(path.join(PASTA_SFX, `sfx_${e}.wav`)));
  if (falta) await executar(cfg.python, [path.join(RAIZ, 'scripts', 'edicao', 'preparar.py'), RAIZ]);
}

export const efeito = (nome) => path.join(PASTA_SFX, `sfx_${nome}.wav`);

/**
 * Gera os PNGs. itens: [{ tipo: 'titulo', prefixo, texto, emoji, tamanho, destaque, y } | { tipo: 'botao', saida, l1, l2 }]
 * Retorna, para cada item, a lista [{ saida, bbox: [x0,y0,x1,y1], texto }].
 */
export async function gerarGraficos({ itens, pasta, cfg }) {
  if (!itens.length) return [];
  const arq = path.join(pasta, 'graficos_pedido.json');
  writeFileSync(arq, JSON.stringify({ fontes: PASTA_FONTES, itens }, null, 1), 'utf8');
  const { stdout } = await executar(cfg.python, [path.join(RAIZ, 'scripts', 'edicao', 'graficos.py'), arq]);
  return JSON.parse(stdout.trim().split(/\r?\n/).pop());
}

/** Texto do botão de compra: com desconto real (API) "COMPRE AQUI COM / DESCONTO EXCLUSIVO"; senão "COMPRE AQUI / AQUI EMBAIXO". */
export function textoBotao(produto) {
  const desconto = Number(produto?.desconto_pct ?? produto?.priceDiscountRate ?? 0);
  return desconto > 0 ? { l1: 'COMPRE AQUI COM', l2: 'DESCONTO EXCLUSIVO' } : { l1: 'COMPRE AQUI', l2: 'AQUI EMBAIXO' };
}
