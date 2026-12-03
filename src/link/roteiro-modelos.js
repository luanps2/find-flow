// ROTEIRO POR MODELOS (fase L3, provedor padrão — sem IA): falas e títulos sorteados de um banco por nicho, com o
// nome curto do produto. Regras de sempre: sem preço, sem "%", sem 1ª pessoa, sem link para fora, título ≠ fala,
// CTA para o carrinho, emoji ligado ao produto (pelo nicho). Mesmo produto → mesmo sorteio (semente = itemId).
import { createHash } from 'node:crypto';

/** Emoji do título/post por nicho (o mais ligado ao tipo de produto). */
export const EMOJI_NICHO = {
  casa: ['🏠', '🧽'], beleza: ['🧴', '💄'], moda: ['👗', '👕'], tech: ['📱', '🎧'], pet: ['🐾', '🐶'],
  infantil: ['🧸', '🎒'], papelaria: ['✏️', '📒'], fitness: ['💪', '🏃'], alimentos: ['🍽️', '🥤'], organizacao: ['📦', '🗂️'],
};

const HASHTAGS_NICHO = {
  casa: ['#casa', '#utilidades'], beleza: ['#beleza', '#autocuidado'], moda: ['#moda', '#look'], tech: ['#tecnologia', '#gadgets'],
  pet: ['#pet', '#cachorro'], infantil: ['#infantil', '#criancas'], papelaria: ['#papelaria', '#estudos'], fitness: ['#fitness', '#treino'],
  alimentos: ['#cozinha', '#receitas'], organizacao: ['#organizacao', '#casaorganizada'],
};

// [narração, título] — o título resume a ideia com OUTRAS palavras
const BANCO = {
  // sem artigo antes do nome (o gênero do produto é desconhecido: "esse camisa" saiu errado no 1º teste)
  gancho: [['Olha só que achado!', '{CURTO}'], ['Você precisa ver isso aqui.', '{CURTO}'], ['Repara só nesse achado.', '{CURTO}']],
  detalhe: [['Repara nos detalhes de perto.', 'DETALHE DE PERTO'], ['Dá uma olhada no acabamento.', 'OLHA DE PERTO'], ['Cada detalhe aparece bem aqui.', 'VEJA OS DETALHES']],
  beneficio: [['Fica prático pro seu dia a dia.', 'PRÁTICO NO DIA A DIA'], ['É do tipo que você usa todo dia.', 'USO DE TODO DIA']],
  prova_oficial: [['E é da loja oficial {loja}.', 'LOJA OFICIAL'], ['Vendido pela loja oficial {loja}.', 'DIRETO DA LOJA OFICIAL']],
  prova: [['Confere as fotos e escolhe o seu.', 'VEJA AS FOTOS'], ['Vê como ele é na real.', 'COMO ELE É']],
  cta: [['Toca no carrinho aqui embaixo!', 'PEGA O SEU NO CARRINHO'], ['Pega o seu no carrinho aqui embaixo!', 'PEGA O SEU NO CARRINHO']],
};

// benefício pelo nicho (frases genéricas, sem prometer o que o anúncio não diz)
const BENEFICIO_NICHO = {
  casa: ['Facilita a sua rotina em casa.', 'MAIS PRATICIDADE'], moda: ['Combina com vários looks do dia a dia.', 'COMBINA COM TUDO'],
  beleza: ['Entra fácil na sua rotina de cuidados.', 'ROTINA DE CUIDADOS'], tech: ['Prático pra usar no dia a dia.', 'PRÁTICO NO DIA A DIA'],
  pet: ['Pensado pra rotina do seu pet.', 'PRO SEU PET'], infantil: ['Prático pra rotina das crianças.', 'PRA CRIANÇADA'],
  fitness: ['Acompanha o seu treino.', 'NO SEU TREINO'], alimentos: ['Prático na hora de cozinhar.', 'NA SUA COZINHA'],
  organizacao: ['Ajuda a deixar tudo no lugar.', 'TUDO NO LUGAR'], papelaria: ['Deixa os estudos mais gostosos.', 'PRA ESTUDAR'],
};

const PALAVRAS_FRACAS = new Set(['kit', 'com', 'de', 'da', 'do', 'para', 'e', 'em', 'a', 'o', 'as', 'os', 'novo', 'nova', 'original', 'premium', 'promocao', 'promoção', 'oferta', 'frete', 'gratis', 'grátis']);

/** Nome curto para a fala e o título (2–3 palavras do começo do anúncio, sem números, medidas e marcas de vitrine). */
export function nomeCurto(nome) {
  const palavras = String(nome ?? '').replace(/[|\-–—,.;:()[\]{}"!+/]+/g, ' ').split(/\s+/)
    .filter((w) => w && !/\d/.test(w) && !PALAVRAS_FRACAS.has(w.toLowerCase()));
  const curtas = palavras.slice(0, 2).map((w) => w.toLowerCase());
  return curtas.join(' ') || 'produto';
}

const sorteio = (semente) => {
  let h = parseInt(createHash('sha1').update(String(semente)).digest('hex').slice(0, 8), 16);
  return (lista) => { h = (h * 1103515245 + 12345) >>> 0; return lista[h % lista.length]; };
};

/**
 * Roteiro do vídeo do vendedor: 5 cenas (gancho, detalhe, benefício, prova, CTA) ≈ 28–34 palavras (12 s).
 * produto: { itemId, nome, nicho, loja?, loja_tipo? }. Retorna { duracao, nicho, cenas: [{papel, titulo, emoji, narracao}], post }.
 */
export function roteiroPorModelos(produto, { duracao = 12, semente = produto?.itemId } = {}) {
  const pegar = sorteio(semente ?? produto?.nome);
  const curto = nomeCurto(produto?.nome);
  const nicho = EMOJI_NICHO[produto?.nicho] ? produto.nicho : 'casa';
  const [emoji, emoji2] = EMOJI_NICHO[nicho];
  const oficial = produto?.loja_tipo === 'oficial' && produto?.loja;
  const trocar = (t) => t.replace('{curto}', curto).replace('{CURTO}', curto.toUpperCase()).replace('{loja}', produto?.loja ?? '');
  const cena = (papel, chave = papel) => {
    const [narracao, titulo] = pegar(BANCO[chave]);
    return { papel, titulo: trocar(titulo), emoji, narracao: trocar(narracao) };
  };
  const [nBen, tBen] = BENEFICIO_NICHO[nicho];
  const beneficio = pegar([0, 1]) === 0 ? { papel: 'beneficio', titulo: tBen, emoji, narracao: nBen } : cena('beneficio');
  const cenas = [cena('gancho'), cena('detalhe'), beneficio, cena('prova', oficial ? 'prova_oficial' : 'prova'), cena('cta')];
  // título nunca igual à fala (o gancho "{CURTO}" vira outra frase quando a fala também é só o nome)
  for (const c of cenas) if (c.titulo.toLowerCase().replace(/[^a-zà-ú ]/g, '') === c.narracao.toLowerCase().replace(/[^a-zà-ú ]/g, '')) c.titulo = 'OLHA ISSO';
  const tagsNome = curto.split(' ').map((w) => `#${w.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')}`).filter((t) => t.length > 3);
  const post = { emojis: [emoji, emoji2], hashtags: [...new Set([...tagsNome, ...HASHTAGS_NICHO[nicho], '#achadinhos', '#achadinhosshopee'])].slice(0, 6) };
  return { duracao, nicho, cenas, post };
}
