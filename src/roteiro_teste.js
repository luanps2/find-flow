// Roteiro/storyboard do MODO TESTE: substitui o Claude, para rodar a produção
// inteira em poucos minutos. Segue as regras da skill findflow-storyboard
// (formato, 15 s exatos, cena-mestre, estado do produto, títulos ≠ falas, emoji do título,
// narração sem 1ª pessoa, CTA para o carrinho, problema antes da solução nas versões).
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { lerJson } from './dados.js';

/** "Mini Processador de Alimentos Elétrico..." → "mini processador de alimentos" */
function nomeCurto(nome) {
  return String(nome ?? 'esse produto').split(/\s+/).slice(0, 3).join(' ').toLowerCase().replace(/[,.;:]+$/, '');
}

/** 2 emojis ligados ao produto (pelo nome), para o post e os títulos do Modo teste. */
const EMOJIS_TESTE = [
  [/processador|liquidific|panela|fatiador|cozinha|pote|escorredor/i, ['🍳', '🥕']],
  [/garrafa|térmica|copo/i, ['🥤', '❄️']],
  [/organizador|gaveta|caixa|cabide/i, ['🗂️', '📦']],
  [/lumin|led|lâmpada/i, ['💡', '🏠']],
  [/mop|limpeza|aspirador|vassoura/i, ['🧹', '🧽']],
  [/umidificador|difusor/i, ['💧', '🌿']],
  [/escova|secadora|cabelo/i, ['💇‍♀️', '💨']],
  [/massageador|facial|maquiagem|beleza/i, ['💄', '🪞']],
  [/pet|gato|cão|cães|cachorro/i, ['🐶', '🐱']],
  [/fone|bluetooth|som/i, ['🎧', '🎶']],
  [/celular|suporte|carregador|power bank/i, ['📱', '🔋']],
  [/projetor/i, ['📽️', '🎬']],
];
export function emojisTeste(nome) {
  return EMOJIS_TESTE.find(([re]) => re.test(nome ?? ''))?.[1] ?? ['🏠', '📦'];
}

export function roteiroTeste(produto, versoes = 2) {
  const n = nomeCurto(produto.nome);
  const vendeu = /vendid/i.test(produto.observacoes ?? '');
  const [e1, e2] = emojisTeste(produto.nome);
  const real = 'photorealistic smartphone photo, natural window light, real lived-in home, subtle natural imperfections';
  const fisica = 'the product keeps its exact shape and size, nothing floating or duplicated';
  const storyboard = [
    { cena: 1, papel: 'gancho', estado_produto: 'in use on the kitchen counter', prompt_imagem: `close-up of the product in use on a bright kitchen counter, ${real}; ${fisica}`, prompt_movimento: 'slow push-in towards the product; the product keeps its exact shape', legenda_cena: `O ${n} em uso na bancada` },
    { cena: 2, papel: 'problema', estado_produto: 'not in use yet, on the counter', prompt_imagem: `a messy kitchen counter during a busy morning, the product resting at the side, ${real}`, prompt_movimento: 'a hand moves a dish aside; static camera', legenda_cena: 'Bancada bagunçada numa manhã corrida' },
    { cena: 3, papel: 'detalhe', estado_produto: 'held in a hand, close detail', prompt_imagem: `macro detail of the product finish held in an adult hand, same kitchen in the background, ${real}; ${fisica}`, prompt_movimento: 'the hand turns the product slowly about 20 degrees; static camera', legenda_cena: `Detalhe do acabamento do ${n}` },
    { cena: 4, papel: 'beneficio', estado_produto: 'being used by the woman', prompt_imagem: `a smiling adult woman using the product in the same kitchen, medium shot, ${real}; realistic scale next to her hands`, prompt_movimento: 'the woman uses the product calmly; slow push-in', legenda_cena: `Mulher usando o ${n} na cozinha` },
    { cena: 5, papel: 'prova', estado_produto: 'finished result next to the product', prompt_imagem: `the clean organized counter with the product beside the result, same kitchen, ${real}`, prompt_movimento: 'slow pan from the result to the product', legenda_cena: `Resultado pronto ao lado do ${n}` },
    { cena: 6, papel: 'cta', estado_produto: 'resting in its place on the counter', prompt_imagem: `the product in highlight on the same kitchen counter, soft window light, ${real}; ${fisica}`, prompt_movimento: 'slow orbit of about 15 degrees around the product', legenda_cena: `O ${n} em destaque na cozinha` },
  ];
  const modelos = [
    {
      id: 'v1', ordem: [1, 2, 3, 4, 5, 6],
      textos: ['Surpresa na cozinha', 'Rotina corrida', 'Detalhe de qualidade', 'Praticidade em casa', 'Aprovado por muitos', 'PEGA O SEU NO CARRINHO'],
      falas: ['Olha o que esse achado faz.', 'Bagunça e pressa todo dia cansa, né?', 'Repara no acabamento caprichado dele.', 'No dia a dia, tudo fica mais fácil.',
        vendeu ? 'Já são milhares de pedidos.' : 'Quem leva sempre volta pra elogiar.', 'Toca no carrinho aqui embaixo!'],
    },
    {
      id: 'v2', ordem: [1, 2, 4, 3, 5, 6],
      textos: ['PARE TUDO', 'Rotina cansativa', 'Muito mais prático', 'Feito com cuidado', 'Clientes satisfeitos', 'PEGA O SEU NO CARRINHO'],
      falas: ['Para tudo e repara nisso aqui.', 'Sabe aquela tarefa chata de todo dia?', 'Com ele, resolve em poucos minutos.', 'E cada detalhe foi bem pensado.',
        'Tem muita gente aprovando o resultado.', 'Toca no carrinho aqui embaixo e garante o seu!'],
    },
    {
      id: 'v3', ordem: [1, 2, 5, 4, 3, 6],
      textos: ['Achado esperto', 'Chega de enrolação', 'Resultado visível', 'Uso diário', 'Capricho nos detalhes', 'PEGA O SEU NO CARRINHO'],
      falas: ['Esse achado vai mudar sua rotina.', 'Perder tempo com isso cansa demais.', 'O resultado aparece logo no primeiro uso.', 'Prático para usar todo santo dia.',
        'E o acabamento é de primeira.', 'Toca no carrinho aqui embaixo!'],
    },
  ].slice(0, Math.max(1, Math.min(3, versoes)));

  return {
    produto_en: 'product',
    nicho: 'casa',
    formato: 'ugc_pov',
    formato_motivo: 'Produto de uso no dia a dia: as mãos usando na cozinha real explicam melhor.',
    publico: 'Pessoas de 25 a 45 anos que cuidam da casa e têm pouco tempo',
    perfil_pt: 'Mulher de 34 anos, visual cotidiano, camiseta rosa e jeans, cozinha clara',
    perfil_en: 'a 34-year-old woman with an everyday look, pink t-shirt and jeans, bright kitchen',
    folha: null,
    complexidade: 'complexo',
    duracao_seg: 15,
    duracao_motivo: 'Modo teste: mostra problema, detalhe, uso e resultado',
    objecao: 'Funciona mesmo no dia a dia?',
    ambiente_en: 'bright home kitchen with a light countertop, white cabinets and a window with soft daylight',
    cena_mestre: 4,
    storyboard,
    versoes: modelos.map((m) => ({
      id: m.id,
      cenas: m.ordem.map((img, i) => ({ imagem: img, texto_tela: m.textos[i], emoji: i % 2 ? e2 : e1, narracao: m.falas[i] })),
      post: { emojis: [e1, e2], hashtags: ['#achadinhos', '#shopee', '#achadosdashopee', '#casa'] },
    })),
  };
}

/** Escreve o roteiro.json de teste na pasta do produto. */
export function escreverRoteiroTeste(pastaProduto, versoes = 2) {
  const produto = lerJson(path.join(pastaProduto, 'produto.json')) ?? {};
  writeFileSync(path.join(pastaProduto, 'roteiro.json'), JSON.stringify(roteiroTeste(produto, versoes), null, 2) + '\n', 'utf8');
}
