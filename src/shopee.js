// Cliente da Shopee Affiliate Open API (Brasil) — GraphQL.
//   Endpoint: https://open-api.affiliate.shopee.com.br/graphql
//   Assinatura: Authorization: SHA256 Credential=<AppId>, Timestamp=<seg>, Signature=<hex>
//               Signature = sha256(AppId + Timestamp + corpo_da_requisição + Secret)
// As chaves vêm do .env (SHOPEE_APP_ID / SHOPEE_APP_SECRET).
//
// A documentação oficial só abre logado no portal de afiliados; os campos abaixo
// seguem a versão conhecida do productOfferV2. Se a Shopee mudar algum nome, a
// mensagem de erro do GraphQL aparece no log e basta ajustar CAMPOS_OFERTA.
import { createHash } from 'node:crypto';
import { chave } from './env.js';
import { esperar } from './dados.js';

export const ENDPOINT = 'https://open-api.affiliate.shopee.com.br/graphql';

const CAMPOS_OFERTA = [
  'itemId', 'productName', 'commissionRate', 'commission', 'priceMin', 'priceMax', 'sales',
  'ratingStar', 'imageUrl', 'productLink', 'offerLink', 'productCatIds', 'shopName',
  'shopId', 'shopType', 'sellerCommissionRate', 'shopeeCommissionRate',
];

const CAMPOS_LOJA = ['shopId', 'shopName', 'shopType', 'commissionRate', 'sellerCommCoveRatio', 'ratingStar', 'remainingBudget', 'periodStartTime', 'periodEndTime'];

/** shopType da API (lista): 1 = loja oficial (Mall), 2 = indicada (Preferred). Vazio = comum. */
export function tipoDeLoja(shopType) {
  const t = Array.isArray(shopType) ? shopType.map(Number) : [];
  if (t.includes(1)) return 'oficial';
  if (t.includes(2)) return 'indicada';
  return 'comum';
}
export const ROTULO_LOJA = { oficial: 'Loja oficial', indicada: 'Indicada', comum: 'Comum' };

/** sortType do productOfferV2: 1 relevância · 2 mais vendidos · 3 maior preço · 4 menor preço · 5 maior comissão */
export const ORDENACAO = { relevancia: 1, vendas: 2, comissao: 5 };

export function assinar(appId, secret, timestamp, corpo) {
  return createHash('sha256').update(`${appId}${timestamp}${corpo}${secret}`, 'utf8').digest('hex');
}

export function cabecalhoAutorizacao(appId, secret, corpo, timestamp = Math.floor(Date.now() / 1000)) {
  return `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${assinar(appId, secret, timestamp, corpo)}`;
}

/** Literal GraphQL seguro para strings (aspas, barras, acentos). */
const gql = (v) => JSON.stringify(String(v));

/** Executa uma query/mutation. Tenta de novo em erro de rede / limite (até 3x). */
export async function consultar(query, { tentativas = 3 } = {}) {
  const appId = chave('SHOPEE_APP_ID');
  const secret = chave('SHOPEE_APP_SECRET');
  if (!appId || !secret) throw new Error('SHOPEE_APP_ID / SHOPEE_APP_SECRET não configurados no .env');
  const corpo = JSON.stringify({ query });
  let ultimoErro;
  for (let i = 1; i <= tentativas; i++) {
    try {
      const r = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: cabecalhoAutorizacao(appId, secret, corpo) },
        body: corpo,
        signal: AbortSignal.timeout(30000),
      });
      const texto = await r.text();
      let json;
      try {
        json = JSON.parse(texto);
      } catch {
        throw new Error(`Shopee respondeu HTTP ${r.status}: ${texto.slice(0, 200)}`);
      }
      if (json.errors?.length) {
        const msg = json.errors.map((e) => `${e.message}${e.extensions?.code ? ` (${e.extensions.code})` : ''}`).join('; ');
        const erro = new Error(`Shopee: ${msg}`);
        // limite de requisições / erro interno → vale tentar de novo; o resto (assinatura, campo inválido) não
        erro.repetir = /limit|too many|system error|internal/i.test(msg);
        throw erro;
      }
      if (!r.ok) throw Object.assign(new Error(`Shopee respondeu HTTP ${r.status}`), { repetir: r.status >= 500 || r.status === 429 });
      return json.data;
    } catch (e) {
      ultimoErro = e;
      const repetir = e.repetir ?? (e.name === 'TimeoutError' || e.name === 'TypeError');
      if (!repetir || i === tentativas) break;
      await esperar(1500 * i);
    }
  }
  throw ultimoErro;
}

/** Normaliza um nó do productOfferV2 para o formato usado pela esteira. */
/** Ids de categoria da oferta, sem o nível vazio (a API manda 0 quando a categoria não tem o 3º nível). */
const catIds = (n) => (Array.isArray(n.productCatIds) ? n.productCatIds.map(String).filter((c) => c && c !== '0') : []);

export function normalizarOferta(n) {
  const preco = Number(n.priceMin ?? n.price ?? 0) || 0;
  const taxa = Number(n.commissionRate ?? 0) || 0; // ex.: "0.08" = 8%
  const comissao = Number(n.commission) || Math.round(preco * taxa * 100) / 100;
  return {
    item_id: String(n.itemId),
    nome: String(n.productName ?? '').trim(),
    preco,
    preco_max: Number(n.priceMax ?? preco) || preco,
    comissao_pct: Math.round(taxa * 10000) / 100,
    comissao_rs: comissao,
    vendas: parseInt(n.sales, 10) || 0,
    nota: Number(n.ratingStar) || 0,
    imagem: n.imageUrl ?? null,
    link_produto: n.productLink ?? null,
    link_oferta: n.offerLink ?? null,
    categoria: catIds(n).length ? catIds(n)[0] : 'sem-categoria',
    categorias: catIds(n), // níveis 1→3 (ids do feed); o nível vazio vem como 0 e sai (aparecia "0" na calibração)
    loja: n.shopName ?? '',
    loja_id: n.shopId != null ? String(n.shopId) : null,
    loja_tipo: tipoDeLoja(n.shopType),
    comissao_vendedor_pct: Math.round((Number(n.sellerCommissionRate) || 0) * 10000) / 100,
    comissao_shopee_pct: Math.round((Number(n.shopeeCommissionRate) || 0) * 10000) / 100,
  };
}

/** Uma página de ofertas. Retorna { ofertas, temMais }. */
export async function buscarOfertas({ palavra = null, categoria = null, lojaId = null, itemId = null, ams = null, ordenar = 'vendas', pagina = 1, limite = 50, tentativas = 3 }) {
  const args = [
    palavra ? `keyword: ${gql(palavra)}` : null,
    categoria ? `productCatId: ${parseInt(categoria, 10)}` : null,
    lojaId ? `shopId: ${String(lojaId).replace(/\D/g, '')}` : null,
    itemId ? `itemId: ${String(itemId).replace(/\D/g, '')}` : null,
    ams != null ? `isAMSOffer: ${ams ? 'true' : 'false'}` : null,
    `sortType: ${ORDENACAO[ordenar] ?? 2}`,
    `page: ${pagina}`,
    `limit: ${limite}`,
  ].filter(Boolean).join(', ');
  const q = `{ productOfferV2(${args}) { nodes { ${CAMPOS_OFERTA.join(' ')} } pageInfo { page limit hasNextPage } } }`;
  const d = await consultar(q, { tentativas });
  const r = d?.productOfferV2 ?? {};
  return { ofertas: (r.nodes ?? []).map(normalizarOferta), temMais: !!r.pageInfo?.hasNextPage };
}

/**
 * Uma página de LOJAS (shopOfferV2). tipos: shopType aceitos ([1] = oficial).
 * ordenar: sortType 2 = maior comissão (testado em 2026-11-28; 1 e 3 devolvem outras ordens).
 * Retorna { lojas: [{ loja_id, nome, tipo, comissao_pct, cobertura_vendedor, nota, verba_restante, inicio, fim }], temMais }.
 */
export async function buscarLojas({ tipos = [1], sortType = 2, pagina = 1, limite = 50, tentativas = 3 }) {
  const q = `{ shopOfferV2(shopType: ${JSON.stringify(tipos.map(Number))}, sortType: ${sortType}, page: ${pagina}, limit: ${limite}) { nodes { ${CAMPOS_LOJA.join(' ')} } pageInfo { page limit hasNextPage } } }`;
  const d = await consultar(q, { tentativas });
  const r = d?.shopOfferV2 ?? {};
  return {
    lojas: (r.nodes ?? []).map((n) => ({
      loja_id: String(n.shopId),
      nome: String(n.shopName ?? '').trim(),
      tipo: tipoDeLoja(n.shopType),
      comissao_pct: Math.round((Number(n.commissionRate) || 0) * 10000) / 100,
      cobertura_vendedor: Number(n.sellerCommCoveRatio) || 0, // fração dos produtos com comissão extra do vendedor
      nota: Number(n.ratingStar) || 0,
      verba_restante: n.remainingBudget ?? null,
      inicio: n.periodStartTime ? new Date(Number(n.periodStartTime) * 1000).toISOString().slice(0, 10) : null,
      fim: n.periodEndTime ? new Date(Number(n.periodEndTime) * 1000).toISOString().slice(0, 10) : null,
    })),
    temMais: !!r.pageInfo?.hasNextPage,
  };
}

/**
 * Link curto de afiliado com subIds (aparecem no relatório da Shopee — dá para
 * saber qual vídeo/versão vendeu). subIds: só letras e números, até 5.
 */
export async function gerarLinkCurto(urlOrigem, subIds = []) {
  const ids = subIds.map((s) => String(s).replace(/[^a-zA-Z0-9]/g, '')).filter(Boolean).slice(0, 5);
  const q = `mutation { generateShortLink(input: { originUrl: ${gql(urlOrigem)}, subIds: ${JSON.stringify(ids)} }) { shortLink } }`;
  const d = await consultar(q);
  const link = d?.generateShortLink?.shortLink;
  if (!link) throw new Error('Shopee não devolveu o link curto');
  return link;
}

// ============================================================================
// MODO TESTE — produtos de exemplo, realistas, para testar sem credenciais.
// ============================================================================
const CATALOGO_TESTE = [
  ['cozinha', 100636, [
    ['Mini Processador de Alimentos Elétrico Recarregável USB 250ml', 39.9, '3 lâminas de inox, recarrega no USB, tritura alho e cebola em segundos'],
    ['Kit 10 Potes Herméticos de Vidro com Tampa Antivazamento', 89.9, 'vidro borossilicato, vai ao micro-ondas e freezer, tampa com trava'],
    ['Escorredor de Louça Dobrável de Silicone para Pia', 34.9, 'dobra e ocupa pouco espaço, silicone resistente ao calor'],
    ['Fatiador de Legumes Multifuncional 12 em 1 com Recipiente', 54.9, '12 lâminas, protetor de mão, recipiente coletor'],
    ['Garrafa Térmica Inox 1 Litro com Infusor de Chá', 69.9, 'mantém quente por 12 horas e gelado por 24, infusor removível'],
  ]],
  ['organização', 100630, [
    ['Organizador de Gaveta Ajustável Kit 8 Peças', 29.9, 'encaixes modulares, plástico resistente, vários tamanhos'],
    ['Caixa Organizadora Dobrável com Tampa Transparente 30L', 44.9, 'dobra quando vazia, tampa transparente, empilhável'],
    ['Cabide Organizador de Calças 5 em 1 Antideslizante', 24.9, 'economiza espaço no guarda-roupa, barras com borracha'],
  ]],
  ['casa', 100629, [
    ['Luminária LED Sensor de Presença Recarregável Kit 3', 59.9, 'fixa com ímã, acende sozinha ao passar, bateria recarregável'],
    ['Mop Spray com Reservatório e Refil de Microfibra', 49.9, 'borrifa água ou produto, refil lavável, cabo giratório 360 graus'],
    ['Umidificador de Ar Ultrassônico 300ml com Luz LED', 45.9, 'silencioso, 7 cores de luz, desliga sozinho sem água'],
  ]],
  ['beleza', 100632, [
    ['Escova Secadora Alisadora 3 em 1 Íons Negativos', 119.9, 'seca, alisa e modela, íons negativos contra frizz, 3 temperaturas'],
    ['Massageador Facial Rolo de Quartzo Rosa com Gua Sha', 32.9, 'pedra natural, kit com rolo e gua sha, ajuda a desinchar'],
    ['Organizador de Maquiagem Giratório 360 Graus Acrílico', 64.9, 'gira 360 graus, ajuste de altura das prateleiras, acrílico transparente'],
  ]],
  ['pet', 100634, [
    ['Escova Removedora de Pelos para Pet Autolimpante', 27.9, 'botão solta os pelos de uma vez, cerdas finas que não machucam'],
    ['Fonte Bebedouro para Gatos 2L Silenciosa com Filtro', 79.9, 'água corrente filtrada, motor silencioso, 2 litros'],
    ['Comedouro Lento Anti Engasgo para Cães', 22.9, 'labirinto que faz comer devagar, base antiderrapante'],
  ]],
  ['eletrônicos', 100535, [
    ['Fone de Ouvido Bluetooth 5.3 com Cancelamento de Ruído', 89.9, 'bluetooth 5.3, case com carregamento, até 30 horas de bateria'],
    ['Suporte Celular Articulado de Mesa em Alumínio', 36.9, 'alumínio, ajuste de altura e ângulo, dobrável'],
    ['Mini Projetor Portátil Full HD Wi-Fi', 349.9, 'conecta no celular por wi-fi, imagem até 120 polegadas'],
    ['Carregador Portátil Power Bank 20000mAh Carga Rápida', 99.9, '20000mAh, 2 saídas USB e uma tipo C, display de carga'],
  ]],
];

/** Gerador pseudoaleatório determinístico (mesma busca → mesmos números). */
function aleatorio(semente) {
  let h = 2166136261;
  for (const c of String(semente)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function ofertasTeste({ palavra = null, semente = '' }) {
  const termo = String(palavra ?? '').toLowerCase();
  const grupos = CATALOGO_TESTE.filter(([nome]) => !termo || nome.includes(termo) || termo.includes(nome));
  const usar = grupos.length ? grupos : CATALOGO_TESTE;
  const rnd = aleatorio(`${semente}|${termo}`);
  return usar.flatMap(([, categoria, itens]) => itens.map(([nome, preco, obs], i) => {
    const taxa = [0.06, 0.08, 0.1, 0.12, 0.15][Math.floor(rnd() * 5)];
    const id = `9${String(categoria).slice(-3)}${String(i).padStart(2, '0')}${Math.floor(rnd() * 900 + 100)}`;
    return {
      item_id: id,
      nome,
      preco,
      preco_max: preco,
      comissao_pct: taxa * 100,
      comissao_rs: Math.round(preco * taxa * 100) / 100,
      vendas: Math.round(80 + rnd() ** 2 * 25000),
      nota: Math.round((4.3 + rnd() * 0.7) * 10) / 10,
      imagem: null, // teste: a foto é desenhada pelo ffmpeg
      link_produto: `https://shopee.com.br/produto-teste-i.${id}`,
      link_oferta: `https://s.shopee.com.br/teste${id}`,
      categoria: String(categoria),
      loja: 'Loja de Teste',
      observacoes_teste: obs,
      teste: true,
    };
  }));
}

export function linkCurtoTeste(urlOrigem, subIds = []) {
  const h = createHash('sha1').update(urlOrigem + subIds.join('|')).digest('hex').slice(0, 8);
  return `https://s.shopee.com.br/teste${h}`;
}
