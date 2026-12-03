// Roteiro do ShoVideo: modelos prontos (sem IA) com variantes, textos na tela com a palavra-chave em CAIXA ALTA,
// divisão de um roteiro livre em cenas, regras da casa (sem preço, sem "%", sem "link na bio", sem 1ª pessoa,
// CTA para o carrinho) e a linha do post. Puro: serve ao desktop e ao Android (fallback sem chave de IA).
import type { CenaRoteiro, Papel, ProdutoSv, Roteiro } from './tipos.ts';

export const CTA_TELA = 'PEGA O SEU NO CARRINHO';
export const MAX_ROTEIRO = 1500;

/** Emoji do título/post por nicho (sempre ligado ao tipo de produto). */
export const EMOJI_NICHO: Record<string, [string, string]> = {
  casa: ['🏠', '✨'], beleza: ['🧴', '💄'], moda: ['👗', '👕'], tech: ['📱', '🎧'], pet: ['🐾', '🐶'],
  infantil: ['🧸', '🎒'], papelaria: ['✏️', '📒'], fitness: ['💪', '🏃'], alimentos: ['🍽️', '🥤'], organizacao: ['📦', '🗂️'],
};
/** Emojis pelo que o produto É (nome do anúncio); sem palavra conhecida, os do nicho. A 1ª regra que casar vence. */
const EMOJI_PALAVRA: [RegExp, [string, string]][] = [
  [/caf[eé]|cafeteira|x[ií]cara|caneca|bule|ch[aá]/i, ['☕', '🫖']],
  [/garrafa|squeeze|copo|t[eé]rmic|cantil/i, ['🥤', '💧']],
  [/panela|frigideira|assadeira|cozinha|forma de bolo|air ?fryer/i, ['🍳', '🥘']],
  [/toalha|banho|banheiro|chuveiro/i, ['🛁', '🧼']],
  [/limpeza|vassoura|esfreg|rodo|esponja|mop/i, ['🧽', '🧼']],
  [/espelho/i, ['🪞', '✨']],
  [/l[aâ]mpada|lumin[aá]ria|abajur|led|refletor/i, ['💡', '✨']],
  [/cama|travesseiro|len[cç]ol|edredom|colch/i, ['🛏️', '😴']],
  [/planta|jardim|vaso/i, ['🪴', '🌿']],
  [/quadro|decora/i, ['🖼️', '✨']],
  [/torneira|pia/i, ['🚰', '✨']],
  [/parafusadeira|furadeira|ferramenta|chave de/i, ['🔧', '🛠️']],
  [/carro|automotiv|snow foam|lava ?jato/i, ['🚗', '🫧']],
  [/palito|escova de dente|dental|fio dental/i, ['🦷', '✨']],
  [/fone|headphone|caixa de som/i, ['🎧', '🎶']],
  [/celular|iphone|smartphone|capinha|carregador/i, ['📱', '⚡']],
  [/rel[oó]gio|smartwatch/i, ['⌚', '✨']],
  [/t[eê]nis|sapato|sand[aá]lia|chinelo|bota/i, ['👟', '✨']],
  [/bolsa|mochila|carteira/i, ['👜', '✨']],
  [/legging|cal[cç]a|short|saia|vestido|blusa|camis|cropped|macac|top|biqu[ií]ni/i, ['👗', '✨']],
  [/shampoo|condicionador|cabelo|matizador|tonalizante/i, ['🧴', '💇‍♀️']],
  [/batom|maquiagem|r[ií]mel|blush|base/i, ['💄', '✨']],
  [/perfume|col[oô]nia|body splash/i, ['🌸', '✨']],
  [/hidratante|creme|s[eé]rum|facial|sabonete|manteiga/i, ['🧴', '✨']],
  [/cachorro|c[aã]o|gato|pet|ra[cç][aã]o/i, ['🐾', '🐶']],
  [/brinquedo|beb[eê]|infantil|boneca/i, ['🧸', '👶']],
  [/caderno|caneta|l[aá]pis|agenda/i, ['✏️', '📒']],
  [/organizador|caixa organizadora|porta[- ]/i, ['📦', '✨']],
];

/** Os 2 emojis do vídeo e do post: ligados ao produto (pelo nome), senão ao nicho. */
export function emojisDoProduto(produto: { nome?: string; nicho?: string | null }): [string, string] {
  const nome = String(produto.nome ?? '');
  for (const [re, par] of EMOJI_PALAVRA) if (re.test(nome)) return par;
  return EMOJI_NICHO[String(produto.nicho)] ?? EMOJI_NICHO.casa;
}

const HASHTAGS_NICHO: Record<string, string[]> = {
  casa: ['#casa', '#utilidades'], beleza: ['#beleza', '#autocuidado'], moda: ['#moda', '#look'], tech: ['#tecnologia', '#gadgets'],
  pet: ['#pet', '#petlovers'], infantil: ['#infantil', '#maternidade'], papelaria: ['#papelaria', '#estudos'], fitness: ['#fitness', '#treino'],
  alimentos: ['#cozinha', '#receitas'], organizacao: ['#organizacao', '#casaorganizada'],
};

// [narração, texto na tela] — o texto na tela resume com OUTRAS palavras (nunca repete a fala)
const BANCO: Record<string, [string, string][]> = {
  gancho: [
    ['Olha só que achado!', 'Achado do DIA'], ['Você precisa ver isso aqui.', 'Olha ISSO'], ['Repara só nesse achado.', 'Achado BOM demais'],
    ['Para tudo e olha isso aqui.', 'Para TUDO'], ['Esse aqui virou meu queridinho da loja.', 'O QUERIDINHO'], ['Achei e precisava te mostrar.', 'Que ACHADO'],
  ],
  detalhe: [
    ['Repara nos detalhes de perto.', 'Detalhe de PERTO'], ['Dá uma olhada no acabamento.', 'Olha o ACABAMENTO'], ['Cada detalhe aparece bem aqui.', 'Veja os DETALHES'],
    ['O acabamento é caprichado.', 'Acabamento CAPRICHADO'],
  ],
  beneficio: [
    ['Fica prático pro seu dia a dia.', 'PRÁTICO no dia a dia'], ['É do tipo que você usa todo dia.', 'Uso de TODO DIA'], ['Resolve sem complicação.', 'SEM complicação'],
  ],
  prova_oficial: [['E é da loja oficial {loja}.', 'Loja OFICIAL'], ['Vendido pela loja oficial {loja}.', 'Direto da loja OFICIAL']],
  prova: [['Confere as fotos e escolhe o seu.', 'Veja as FOTOS'], ['Vê como ele é na real.', 'Como ele É'], ['As avaliações mostram como ele é.', 'Veja as AVALIAÇÕES']],
  cta: [['Toca no carrinho aqui embaixo!', CTA_TELA], ['Pega o seu no carrinho aqui embaixo!', CTA_TELA], ['Garante o seu no carrinho aqui embaixo!', CTA_TELA]],
};
const BENEFICIO_NICHO: Record<string, [string, string]> = {
  casa: ['Facilita a sua rotina em casa.', 'Mais PRATICIDADE'], moda: ['Combina com vários looks do dia a dia.', 'Combina com TUDO'],
  beleza: ['Entra fácil na sua rotina de cuidados.', 'Rotina de CUIDADOS'], tech: ['Prático pra usar no dia a dia.', 'PRÁTICO no dia a dia'],
  pet: ['Pensado pra rotina do seu pet.', 'Pro seu PET'], infantil: ['Prático pra rotina das crianças.', 'Pra CRIANÇADA'],
  fitness: ['Acompanha o seu treino.', 'No seu TREINO'], alimentos: ['Prático na hora de cozinhar.', 'Na sua COZINHA'],
  organizacao: ['Ajuda a deixar tudo no lugar.', 'Tudo no LUGAR'], papelaria: ['Deixa os estudos mais gostosos.', 'Pra ESTUDAR'],
};
// complementos para vídeos mais longos (15 e 20 s): uma frase a mais em algumas cenas
const COMPLEMENTO: Record<string, string[]> = {
  detalhe: ['Olha como ele é bem feito.', 'Dá pra ver a qualidade de perto.'],
  beneficio: ['E ainda economiza o seu tempo.', 'Fica bonito e funciona de verdade.'],
  prova: ['Dá pra ver como ele é de verdade.', 'O vídeo mostra ele de pertinho.'],
};

const PALAVRAS_FRACAS = new Set(['kit', 'com', 'de', 'da', 'do', 'para', 'e', 'em', 'a', 'o', 'as', 'os', 'novo', 'nova', 'original', 'premium', 'promocao', 'promoção', 'oferta', 'frete', 'gratis', 'grátis']);

/** Nome curto (2 palavras do começo do anúncio, sem números, medidas e "kit/promoção"). */
export function nomeCurto(nome: string | null | undefined): string {
  const palavras = String(nome ?? '').replace(/[|\-–—,.;:()[\]{}"!+/]+/g, ' ').split(/\s+/)
    .filter((w) => w && !/\d/.test(w) && !PALAVRAS_FRACAS.has(w.toLowerCase()));
  return palavras.slice(0, 2).map((w) => w.toLowerCase()).join(' ') || 'produto';
}

/** Sorteio determinístico (mesma semente → mesmas escolhas). */
export function sorteio(semente: string | number): <T>(lista: T[]) => T {
  let h = 2166136261;
  for (const ch of String(semente)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return <T>(lista: T[]): T => { h = (Math.imul(h, 1103515245) + 12345) >>> 0; return lista[h % lista.length]; };
}

const PAPEIS_POR_DURACAO: Record<number, Papel[]> = {
  12: ['gancho', 'detalhe', 'beneficio', 'prova', 'cta'],
  15: ['gancho', 'detalhe', 'beneficio', 'prova', 'cta'],
  20: ['gancho', 'detalhe', 'beneficio', 'detalhe', 'prova', 'cta'],
};

/**
 * Roteiro por modelos. `variante` muda as frases sorteadas (vídeo 1, 2, 3… saem diferentes).
 * Duração: 12 s (~30 palavras), 15 s (~38), 20 s (~50).
 */
export function roteiroModelo(produto: ProdutoSv, { duracao = 15, variante = 0 }: { duracao?: number; variante?: number } = {}): Roteiro {
  const pegar = sorteio(`${produto.itemId || produto.nome}:${variante}`);
  const curto = nomeCurto(produto.nome);
  const nicho = EMOJI_NICHO[String(produto.nicho)] ? String(produto.nicho) : 'casa';
  const [emoji, emoji2] = emojisDoProduto(produto);
  const oficial = produto.loja_tipo === 'oficial' && produto.loja;
  const troca = (t: string): string => t.replace('{curto}', curto).replace('{loja}', produto.loja ?? '');
  const usados = new Set<string>();
  const sem = (lista: [string, string][]): [string, string][] => lista.filter(([n]) => !usados.has(n)).length ? lista.filter(([n]) => !usados.has(n)) : lista;
  const papeis = PAPEIS_POR_DURACAO[duracao] ?? PAPEIS_POR_DURACAO[15];
  const longo = duracao >= 15;
  const cenas: CenaRoteiro[] = papeis.map((papel, i) => {
    let par: [string, string];
    if (papel === 'beneficio' && pegar([0, 1]) === 0) par = BENEFICIO_NICHO[nicho];
    else if (papel === 'prova') par = pegar(sem(BANCO[oficial ? 'prova_oficial' : 'prova']));
    else par = pegar(sem(BANCO[papel]));
    usados.add(par[0]);
    let narracao = troca(par[0]);
    // gancho com o nome do produto em metade das variantes
    if (papel === 'gancho' && variante % 2 === 1) narracao = `${narracao.replace(/[.!]$/, '')}: ${curto}!`;
    if (longo && COMPLEMENTO[papel] && papel === 'detalhe') narracao = `${narracao} ${pegar(COMPLEMENTO[papel])}`;
    return { papel, narracao, titulo: troca(par[1]) };
  });
  const tagsNome = curto.split(' ').map((w) => `#${w.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')}`).filter((t) => t.length > 3);
  return {
    texto: cenas.map((c) => c.narracao).join(' '),
    cenas,
    emojis: [emoji, emoji2],
    hashtags: [...new Set([...tagsNome, ...HASHTAGS_NICHO[nicho], '#achadinhos', '#achadinhosshopee'])].slice(0, 6),
  };
}

/** Frases de um texto livre (mantém a pontuação). */
export function frases(texto: string): string[] {
  return String(texto ?? '').replace(/\s+/g, ' ').trim().match(/[^.!?…]+[.!?…]*/g)?.map((f) => f.trim()).filter(Boolean) ?? [];
}

/**
 * Divide um roteiro livre (o que você escreveu ou a IA reescreveu) em `n` cenas, sem cortar frases e
 * equilibrando as palavras. A última cena sempre tem o CTA.
 */
export function dividirEmCenas(texto: string, n: number): string[] {
  const fs = frases(texto);
  if (!fs.length) return Array(n).fill('');
  if (fs.length <= n) return [...fs, ...Array(n - fs.length).fill('')];
  const total = fs.reduce((s, f) => s + f.split(' ').length, 0);
  const alvo = total / n;
  const out: string[][] = [[]];
  let conta = 0;
  for (const [i, f] of fs.entries()) {
    const restamFrases = fs.length - i;
    const restamCenas = n - out.length;
    if (out.at(-1)!.length && (conta >= alvo * out.length || restamFrases <= restamCenas) && out.length < n) out.push([]);
    out.at(-1)!.push(f);
    conta += f.split(' ').length;
  }
  while (out.length < n) out.push([]);
  return out.map((x) => x.join(' '));
}

const PALAVRAS_SEM_PESO = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'de', 'da', 'do', 'das', 'dos', 'com', 'pra', 'para', 'e', 'que', 'no', 'na', 'em', 'seu', 'sua', 'mais', 'muito', 'isso', 'esse', 'essa', 'é', 'só', 'tudo']);

/** Texto na tela: tudo em caixa normal e a palavra mais forte em CAIXA ALTA ("Manga com BABADO"). */
export function destacarPalavra(titulo: string): string {
  const t = String(titulo ?? '').trim();
  if (!t) return t;
  if (t === CTA_TELA) return t;
  if (t.split(' ').some((w) => w.length >= 2 && w === w.toUpperCase() && /[A-ZÀ-Ú]/.test(w))) return t; // já tem a chave
  const palavras = t.split(' ');
  let melhor = -1;
  palavras.forEach((w, i) => {
    const limpa = w.toLowerCase().replace(/[^a-zà-ú]/g, '');
    if (PALAVRAS_SEM_PESO.has(limpa)) return;
    if (melhor < 0 || limpa.length >= palavras[melhor].replace(/[^a-zà-úA-ZÀ-Ú]/g, '').length) melhor = i;
  });
  if (melhor < 0) melhor = palavras.length - 1;
  return palavras.map((w, i) => (i === melhor ? w.toUpperCase() : w.charAt(0) + w.slice(1).toLowerCase())).join(' ').replace(/^./, (c) => c.toUpperCase());
}

/** Problemas de um roteiro pelas regras da casa (lista vazia = ok). */
export function problemasDoRoteiro(texto: string): string[] {
  const t = String(texto ?? '');
  const p: string[] = [];
  if (t.length > MAX_ROTEIRO) p.push(`O roteiro passou de ${MAX_ROTEIRO} caracteres.`);
  if (/R\$\s*\d|\d+\s*reais|\d+[,.]\d{2}\b/i.test(t)) p.push('Tire o preço: ele nunca aparece no vídeo.');
  if (/\d+\s*%|por cento/i.test(t)) p.push('Tire a porcentagem de desconto.');
  if (/link na (bio|descri)/i.test(t)) p.push('O convite é para o carrinho, não para "link na bio/descrição".');
  if (/\b(eu comprei|comprei o meu|eu uso|eu testei|minha experiência)\b/i.test(t)) p.push('Sem depoimento em 1ª pessoa.');
  if (t.trim() && !/carrinho/i.test(t)) p.push('Termine chamando para o carrinho ("pega o seu no carrinho").');
  return p;
}

/** Linha do post: [emoji] Nome igual ao anúncio [emoji] #hashtags #publi — e o link de afiliado na 2ª linha. */
export function textoDoPost({ nome, emojis, hashtags, link }: { nome: string; emojis: [string, string]; hashtags: string[]; link: string }): string {
  const tags = [...new Set(hashtags.map((h) => `#${String(h).replace(/^#/, '').toLowerCase()}`).filter((h) => h !== '#publi'))].slice(0, 6);
  return `${emojis[0]} ${String(nome).trim()} ${emojis[1]} ${[...tags, '#publi'].join(' ')}\n${link}`;
}
