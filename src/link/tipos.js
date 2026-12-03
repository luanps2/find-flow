// CONTRATOS do modo "Por link" (docs/PLANO_LINK_VIDEO.md, seção 5). Todos os módulos de src/link/ falam estes
// formatos; as funções criarX() completam os campos e validarX() devolvem a lista de problemas (vazia = ok).
// Sem dependências de rede, GPU ou do resto do FindFlow: é a parte que vira pacote na fase L8.

/** De onde veio um clipe (selo na grade: Anúncio · Avaliação · YouTube · Enviado). */
export const ORIGENS = ['anuncio', 'avaliacao', 'youtube', 'enviado'];

/** Situação de um item do lote (seção 6.7). */
export const ESTADOS_LOTE = ['buscando', 'aguardando_escolha', 'montando', 'pronto', 'erro'];

/** Papéis das cenas do vídeo de venda (estrutura da findflow-edicao / /edit 5.2). */
export const PAPEIS = ['gancho', 'problema', 'detalhe', 'beneficio', 'prova', 'cta'];

/** Durações permitidas (s): simples 10 · médio 12 · complexo 15. */
export const DURACOES = [10, 12, 15];

/**
 * @typedef {object} Produto
 * @property {string} itemId          id do item na Shopee
 * @property {string|null} shopId     id da loja
 * @property {string} nome            nome do anúncio (limpo)
 * @property {string|null} categoria  id da categoria (nível 1)
 * @property {string|null} nicho      nicho do FindFlow (src/edicao/nichos.js)
 * @property {string[]} fotos         caminhos locais das fotos oficiais (a 1ª é a principal)
 * @property {string|null} videoVendedor caminho local do vídeo do anúncio, se houver
 * @property {number|null} desconto   priceDiscountRate da API (só decide o texto do botão; nunca aparece no vídeo)
 * @property {string} link            link de afiliado (ou o colado, se não houver)
 * @property {boolean} [teste]        produto do Modo teste
 */

/**
 * @typedef {object} Clipe
 * @property {string} id
 * @property {'anuncio'|'avaliacao'|'youtube'|'enviado'} origem
 * @property {string|null} arquivo    caminho local (ou null enquanto só há url)
 * @property {string|null} url        endereço remoto (YouTube, avaliação)
 * @property {number} inicio          s, dentro da fonte
 * @property {number} fim             s, dentro da fonte (> inicio)
 * @property {number} largura
 * @property {number} altura
 * @property {number|null} nota       qualidade 0–10 (fase L6)
 * @property {string|null} miniatura  caminho da miniatura 9:16
 * @property {boolean} marcaDagua     marca d'água de terceiros (no automático não entra; no manual ganha aviso)
 */

/**
 * @typedef {object} CenaRoteiro
 * @property {string} papel     um de PAPEIS
 * @property {string} titulo    texto da tela (≠ fala)
 * @property {string} emoji     ligado ao produto
 * @property {string} narracao  fala da cena ('' com a narração desligada)
 *
 * @typedef {object} Roteiro
 * @property {number} duracao   10 | 12 | 15
 * @property {CenaRoteiro[]} cenas
 * @property {{emojis: string[], hashtags: string[]}} post
 */

/**
 * @typedef {object} PlanoEdicao  formato do edl.json do /edit (5.5): segmentos com tempos RELATIVOS ao segmento
 * @property {number} largura
 * @property {number} altura
 * @property {number} duracao
 * @property {{clipe: string, entrada: number, saida: number, dur: number, papel: string}[]} segmentos
 */

/**
 * @typedef {object} ItemLote
 * @property {string} link
 * @property {string} estado    um de ESTADOS_LOTE
 * @property {string|null} pasta <dia>/_link/NNN_produto
 * @property {string|null} erro  mensagem humana ("envie os vídeos manualmente", …)
 */

const texto = (v) => String(v ?? '').trim();
const numeroOuNull = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** @returns {Produto} */
export function criarProduto(d = {}) {
  return {
    itemId: texto(d.itemId ?? d.item_id).replace(/\D/g, ''),
    shopId: texto(d.shopId ?? d.loja_id).replace(/\D/g, '') || null,
    nome: texto(d.nome),
    categoria: texto(d.categoria) || null,
    nicho: texto(d.nicho) || null,
    fotos: Array.isArray(d.fotos) ? d.fotos.map(texto).filter(Boolean) : [],
    videoVendedor: texto(d.videoVendedor) || null,
    desconto: numeroOuNull(d.desconto),
    link: texto(d.link),
    loja: texto(d.loja) || null,
    loja_tipo: texto(d.loja_tipo) || null,
    preco: numeroOuNull(d.preco), // registro (lista da tela); NUNCA aparece no vídeo
    // registro para a vitrine (opcionais)
    ...(d.comissao_pct != null ? { comissao_pct: numeroOuNull(d.comissao_pct) } : {}),
    ...(d.comissao_rs != null ? { comissao_rs: numeroOuNull(d.comissao_rs) } : {}),
    ...(d.vendas != null ? { vendas: numeroOuNull(d.vendas) } : {}),
    ...(d.nota != null ? { nota: numeroOuNull(d.nota) } : {}),
    ...(d.teste ? { teste: true } : {}),
  };
}

/** Problemas do produto (lista vazia = ok). */
export function validarProduto(p) {
  const prob = [];
  if (!p?.itemId) prob.push('produto sem itemId');
  if (!p?.nome) prob.push('produto sem nome');
  if (!p?.link) prob.push('produto sem link');
  if (!Array.isArray(p?.fotos)) prob.push('fotos deve ser uma lista');
  return prob;
}

/** @returns {Clipe} */
export function criarClipe(d = {}) {
  return {
    id: texto(d.id),
    origem: texto(d.origem),
    arquivo: texto(d.arquivo) || null,
    url: texto(d.url) || null,
    inicio: Number(d.inicio ?? 0) || 0,
    fim: Number(d.fim ?? 0) || 0,
    largura: parseInt(d.largura, 10) || 0,
    altura: parseInt(d.altura, 10) || 0,
    nota: numeroOuNull(d.nota),
    miniatura: texto(d.miniatura) || null,
    marcaDagua: !!d.marcaDagua,
  };
}

/** Problemas do clipe (lista vazia = ok). */
export function validarClipe(c) {
  const prob = [];
  if (!c?.id) prob.push('clipe sem id');
  if (!ORIGENS.includes(c?.origem)) prob.push(`origem desconhecida: ${c?.origem || 'vazia'}`);
  if (!c?.arquivo && !c?.url) prob.push('clipe sem arquivo nem url');
  if (!(c?.fim > c?.inicio)) prob.push(`tempo inválido (${c?.inicio} → ${c?.fim})`);
  if (c?.inicio < 0) prob.push('início negativo');
  if (c?.nota != null && (c.nota < 0 || c.nota > 10)) prob.push(`nota fora de 0–10: ${c.nota}`);
  return prob;
}

/** Duração do clipe em segundos. */
export const duracaoClipe = (c) => Math.max(0, (c?.fim ?? 0) - (c?.inicio ?? 0));

/** Orientação pela largura × altura. */
export function orientacao(c) {
  if (!c?.largura || !c?.altura) return 'desconhecida';
  if (c.altura > c.largura * 1.1) return 'vertical';
  if (c.largura > c.altura * 1.1) return 'horizontal';
  return 'quadrado';
}

/** Problemas do roteiro (lista vazia = ok). Preço e regras de texto ficam com a fase L3. */
export function validarRoteiro(r) {
  const prob = [];
  if (!DURACOES.includes(Number(r?.duracao))) prob.push(`duração ${r?.duracao} (use ${DURACOES.join(', ')} s)`);
  if (!Array.isArray(r?.cenas) || !r.cenas.length) prob.push('roteiro sem cenas');
  else {
    r.cenas.forEach((c, i) => {
      if (!PAPEIS.includes(c.papel)) prob.push(`cena ${i + 1}: papel desconhecido (${c.papel})`);
      if (!texto(c.titulo)) prob.push(`cena ${i + 1}: sem título`);
    });
    if (r.cenas.at(-1)?.papel !== 'cta') prob.push('a última cena tem de ser o CTA');
  }
  return prob;
}
