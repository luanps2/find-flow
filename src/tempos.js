// Tempo de cada job de GPU (imagem, clipe) em dados/tempos.json — para mostrar médias
// no painel e estimar quantos produtos cabem numa noite.
import { lerDados, gravarDados } from './dados.js';

const ARQ = 'tempos.json';
const MAX_POR_TIPO = 300; // guarda só os mais recentes

/** tipo: "imagem" | "video" | "produto" (montagem completa de um produto). */
export function registrarTempo(tipo, segundos, detalhe = {}) {
  const t = lerDados(ARQ, { jobs: {} });
  const lista = (t.jobs[tipo] ??= []);
  lista.push({ quando: new Date().toISOString(), segundos: Math.round(segundos * 10) / 10, ...detalhe });
  if (lista.length > MAX_POR_TIPO) lista.splice(0, lista.length - MAX_POR_TIPO);
  gravarDados(ARQ, t);
}

/** { imagem: { media_seg, n }, video: {…}, produto: {…} } (últimos 30 de cada). */
export function mediasDeTempo() {
  const t = lerDados(ARQ, { jobs: {} });
  const out = {};
  for (const [tipo, lista] of Object.entries(t.jobs)) {
    const ultimos = lista.slice(-30);
    out[tipo] = {
      n: lista.length,
      media_seg: ultimos.length ? Math.round(ultimos.reduce((s, x) => s + x.segundos, 0) / ultimos.length * 10) / 10 : null,
    };
  }
  return out;
}

/**
 * Quantos produtos cabem em `horas`, pelos tempos medidos (ou pelos de referência
 * quando ainda não há medição): imagens × cenas + clipes × cenas animadas + montagem.
 */
export function estimarNoite({ horas = 8, imagensPorProduto = 6, clipesPorProduto = 6, versoes = 3 } = {}) {
  const m = mediasDeTempo();
  const img = m.imagem?.media_seg ?? 19;
  const vid = m.video?.media_seg ?? 75;
  const montagem = (m.montagem?.media_seg ?? 25) * versoes;
  const porProduto = img * imagensPorProduto + vid * clipesPorProduto + montagem;
  return {
    segundos_por_produto: Math.round(porProduto),
    produtos: Math.floor((horas * 3600) / porProduto),
    medido: !!(m.imagem?.n && m.video?.n),
  };
}
