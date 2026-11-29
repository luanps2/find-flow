// Roteiro/storyboard do MODO TESTE: substitui o Claude, para rodar a produção
// inteira em poucos minutos. Segue as mesmas regras do
// CLAUDE.md (6 cenas, gancho, CTA sem preço, 12–15 s, prompts em inglês,
// versões com voz e ordem diferentes).
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { lerJson } from './dados.js';

/** "Mini Processador de Alimentos Elétrico..." → "mini processador de alimentos" */
function nomeCurto(nome) {
  return String(nome ?? 'esse produto').split(/\s+/).slice(0, 3).join(' ').toLowerCase().replace(/[,.;:]+$/, '');
}

/** 2 emojis ligados ao produto (pelo nome), para o post do Modo teste. */
const EMOJIS_TESTE = [
  [/processador|liquidific|panela|fatiador|cozinha|pote|escorredor/i, ['🍳', '🥕']],
  [/garrafa|térmica|copo/i, ['🥤', '❄️']],
  [/organizador|gaveta|caixa|cabide/i, ['🗂️', '📦']],
  [/lumin|led|lâmpada/i, ['💡', '🏠']],
  [/mop|limpeza|aspirador|vassoura/i, ['🧹', '🧽']],
  [/umidificador|difusor/i, ["💧", "🌿"]],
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
  const storyboard = [
    { cena: 1, papel: 'gancho', prompt_imagem: 'dramatic close-up of the product on a bright kitchen counter, soft window light', prompt_movimento: 'slow push-in towards the product', legenda_cena: `O ${n} em destaque na bancada` },
    { cena: 2, papel: 'problema', prompt_imagem: "an adult person's hands using the product in a cozy home, medium shot", prompt_movimento: 'hands use the product calmly; static camera', legenda_cena: `Mãos usando o ${n} em casa` },
    { cena: 3, papel: 'detalhe', prompt_imagem: 'detail shot of the product finish with a blurred background', prompt_movimento: 'slow orbit around the product', legenda_cena: `Detalhe do acabamento do ${n}` },
    { cena: 4, papel: 'beneficio', prompt_imagem: 'a smiling adult woman holding the product in a modern living room', prompt_movimento: 'the woman lifts the product towards the camera', legenda_cena: `Mulher mostrando o ${n} na sala` },
    { cena: 5, papel: 'prova', prompt_imagem: 'the product on a wooden table next to its box, warm cozy light', prompt_movimento: 'gentle handheld camera drift', legenda_cena: `O ${n} ao lado da caixa` },
    { cena: 6, papel: 'cta', prompt_imagem: 'the product centered on a clean light background, soft studio light', prompt_movimento: 'slow pull-back revealing the product', legenda_cena: `O ${n} em destaque, fundo claro` },
  ];
  const modelos = [
    {
      id: 'v1', voz: 'pt-BR-FranciscaNeural', ordem: [1, 2, 3, 4, 5, 6],
      textos: ['Para tudo', 'Facilita a rotina', 'Acabamento caprichado', 'Uso diário', 'Todo mundo aprovou', 'Link na descrição'],
      falas: ['Para tudo, olha só isso aqui!', `Esse ${n} facilita muito.`, 'O acabamento é bem caprichado.', 'Dá para usar todo santo dia.',
        vendeu ? 'Já tem milhares de vendas.' : 'Todo mundo está aprovando.', 'O link está na descrição!'],
    },
    {
      id: 'v2', voz: 'pt-BR-AntonioNeural', ordem: [1, 4, 5, 2, 3, 6],
      textos: ['Ninguém te conta', 'Olha que prático', 'Avaliação lá em cima', 'Resolve rapidinho', 'Detalhe que importa', 'Link na descrição'],
      falas: ['Ninguém te conta isso, sério!', 'Olha como ele é prático.', 'A avaliação dele é altíssima.', 'Resolve tudo bem rapidinho.',
        'Cada detalhe foi bem pensado.', 'Confere o link na descrição!'],
    },
    {
      id: 'v3', voz: 'pt-BR-ThalitaMultilingualNeural', ordem: [1, 3, 2, 4, 5, 6],
      textos: ['Eu não sabia', 'Qualidade de verdade', 'Muito mais fácil', 'Combina com tudo', 'Sucesso de vendas', 'Link na descrição'],
      falas: ['Eu não sabia que precisava disso!', 'A qualidade surpreende muito.', 'Fica tudo bem mais fácil assim.', 'Combina com qualquer lugar da casa.',
        'Não é à toa que vende tanto.', 'Corre no link da descrição!'],
    },
  ].slice(0, Math.max(1, Math.min(3, versoes)));

  return {
    produto_en: 'product',
    storyboard,
    versoes: modelos.map((m) => ({
      id: m.id,
      voz: m.voz,
      cenas: m.ordem.map((img, i) => ({ imagem: img, texto_tela: m.textos[i], narracao: m.falas[i] })),
      post: { emojis: emojisTeste(produto.nome), hashtags: ['#achadinhos', '#shopee', '#achadosdashopee', '#casa'] },
    })),
  };
}

/** Escreve o roteiro.json de teste na pasta do produto. */
export function escreverRoteiroTeste(pastaProduto, versoes = 2) {
  const produto = lerJson(path.join(pastaProduto, 'produto.json')) ?? {};
  writeFileSync(path.join(pastaProduto, 'roteiro.json'), JSON.stringify(roteiroTeste(produto, versoes), null, 2) + '\n', 'utf8');
}
