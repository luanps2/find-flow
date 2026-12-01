// JUIZ DAS VARIAÇÕES (v2, Fase 3): com 2+ variações por cena, o Claude compara cada uma com a foto real
// do produto e escolhe a melhor — UMA chamada por produto (as 6 cenas juntas), para economizar cota.
// Critério escrito (CRITERIO_JUIZ). Resultado em storyboard/juiz.json (escolha + motivo por cena).
// Se o juiz falhar, fica a variação 1 (cenaN.png) e o lote segue.
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { perguntarClaude } from './claude.js';
import { acharImagemCena, variacoesCena, escolherVariacao, fotosDoProduto, lerRoteiro, atualizarPrancha } from './storyboard.js';
import { lerJson } from './dados.js';
import { criarLog } from './log.js';
import { referenciaFolha } from './modelos.js';

/** Defeitos da imagem escolhida que exigem gerar a imagem de novo (não basta refazer o clipe). */
export const DEFEITOS_IMAGEM = ['pessoa', 'figurino', 'espelho', 'maos', 'produto'];

export const CRITERIO_JUIZ = [
  'mesmo formato e mesmas cores do produto da foto real',
  'realismo: foto de celular em ambiente real (nada de fundo de estúdio fora do formato "só produto"), escala e física plausíveis',
  'estado do produto coerente com a cena pedida (ex.: limpando = fora da base; base encostada na parede)',
  'pessoa igual à da folha de modelo, quando houver (rosto, cabelo, corpo, mãos)',
  'figurino: a pessoa usa exatamente a roupa do figurino do roteiro (ex.: jeans no lugar de short branco reprova)',
  'primeira pessoa (POV): mãos só aparecem fazendo a ação com contato real; mãos paradas ou "pairando" na borda reprovam',
  'logo/marca legível e igual ao da foto (quando houver)',
  'produto sem deformação (partes faltando, derretidas, duplicadas ou tortas)',
  'sem objetos estranhos e sem textos, letras ou marcas d\'água inventados',
  'cena coerente com a descrição pedida',
  'móveis apoiados de verdade: sofá, mesa, cama e estante com pés ou base visível, nenhuma parte flutuando no ar (no vídeo a IA "conserta" e faz pés surgirem do nada)',
  'se há ESPELHO, o reflexo é fisicamente possível (a pessoa/objeto refletido do lado certo, ninguém "dentro" do espelho, reflexo que não falta)',
  'cena visualmente diferente das outras do storyboard (ângulo, enquadramento e ação próprios; não uma cópia de outra cena)',
];

/** Cenas com mais de uma opção: [{ n, opcoes: [arquivo absoluto] }] (a 1ª é a principal, cenaN.png). */
export function cenasParaJulgar(pasta, roteiro = lerRoteiro(pasta)) {
  const out = [];
  for (let n = 1; n <= (roteiro?.storyboard?.length ?? 0); n++) {
    const principal = acharImagemCena(pasta, n);
    if (!principal) continue;
    const extras = variacoesCena(pasta, n).map((x) => path.join(pasta, 'storyboard', x));
    if (extras.length) out.push({ n, opcoes: [principal, ...extras] });
  }
  return out;
}

/** Texto do pedido ao Claude: foto real + opções de cada cena, resposta só em JSON. */
export function pedidoJuiz({ fotos, cenas, roteiro, folha = null }) {
  return [
    'Você é o juiz de qualidade de imagens geradas por IA para um vídeo de produto.',
    `Abra com a ferramenta Read a(s) foto(s) REAL(is) do produto: ${fotos.map((f) => `"${f}"`).join(', ')}.`,
    ...(folha ? [`Abra também a folha da modelo (a pessoa das cenas tem de ser ESTA): "${folha}".`] : []),
    ...(roteiro?.figurino_en ? [`Figurino (roupa completa da pessoa em TODAS as cenas): ${roteiro.figurino_en}`] : []),
    'Depois, para cada cena abaixo, abra TODAS as opções e escolha a que melhor respeita o critério, nesta ordem de importância:',
    ...CRITERIO_JUIZ.map((c, i) => `  ${i + 1}. ${c}`),
    '',
    ...cenas.map(({ n, opcoes }) => {
      const sb = roteiro?.storyboard?.[n - 1] ?? {};
      return `Cena ${n} (${sb.papel ?? ''}) — pedido: ${String(sb.prompt_imagem ?? '').slice(0, 220)}${sb.estado_produto ? ` | estado do produto: ${sb.estado_produto}` : ''}\n${opcoes.map((o) => `  - "${o}"`).join('\n')}`;
    }),
    '',
    'Responda APENAS com JSON, sem texto antes ou depois:',
    'Em "espelho": "ok" (reflexo coerente), "impossivel" (reflexo errado na opção escolhida) ou "sem" (não há espelho na cena).',
    'Em "refazer": "" se a opção escolhida está boa; ou o defeito que ELA ainda tem e que exige gerar a imagem de novo:',
    '"pessoa" (não é a modelo da folha), "figurino" (roupa diferente do figurino), "espelho" (reflexo impossível), "maos" (mãos',
    'paradas/pairando no POV) ou "produto" (produto deformado/diferente). Use "" quando o defeito for pequeno.',
    '[{"cena":1,"escolha":"<nome do arquivo escolhido, ex.: cena1_v2.png>","motivo":"<até 15 palavras, em português>","espelho":"sem","refazer":""}]',
  ].join('\n');
}

/** Lê a resposta → { n: { escolha (nome do arquivo), motivo } }. */
export function lerRespostaJuiz(texto) {
  const ini = texto.indexOf('[');
  const fim = texto.lastIndexOf(']');
  if (ini < 0 || fim < ini) throw new Error('resposta do juiz sem JSON');
  const out = {};
  for (const r of JSON.parse(texto.slice(ini, fim + 1))) {
    const n = Number(r.cena);
    if (Number.isInteger(n) && r.escolha) {
      out[n] = {
        escolha: path.basename(String(r.escolha)), motivo: String(r.motivo ?? '').slice(0, 160),
        espelho: ['ok', 'impossivel', 'sem'].includes(r.espelho) ? r.espelho : 'sem',
        refazer: DEFEITOS_IMAGEM.includes(r.refazer) ? r.refazer : (r.espelho === 'impossivel' ? 'espelho' : ''),
      };
    }
  }
  return out;
}

/**
 * Julga as variações de UM produto e aplica as escolhas (a escolhida vira cenaN.png).
 * teste = true: não chama o Claude (fica a variação 1, motivo "Modo teste").
 * Retorna { julgadas, trocadas, erro }.
 */
export async function julgarProduto({ pasta, cfg, teste = false, perguntar = perguntarClaude, aoLinha = () => {}, somente = null }) {
  const nome = path.basename(pasta);
  const log = criarLog(nome);
  const roteiro = lerRoteiro(pasta);
  const arq = path.join(pasta, 'storyboard', 'juiz.json');
  const anterior = lerJson(arq);
  // cenas já julgadas (ex.: a cena-mestre, julgada antes das outras) não são julgadas de novo
  const cenas = cenasParaJulgar(pasta, roteiro).filter(({ n, opcoes }) => (!somente || somente.includes(n))
    && !anterior?.cenas?.[n]?.aplicada);
  const out = { julgadas: 0, trocadas: 0, erro: null, espelhoRuim: [], refazer: [] };
  if (!cenas.length) return out;
  const registro = { quando: new Date().toISOString(), criterio: CRITERIO_JUIZ, cenas: { ...(anterior?.cenas ?? {}) } };
  let respostas = {};
  if (teste) {
    for (const c of cenas) respostas[c.n] = { escolha: path.basename(c.opcoes[0]), motivo: 'Modo teste: fica a variação 1' };
  } else {
    aoLinha(`${nome}: Claude escolhendo a melhor variação de ${cenas.length} cena(s)…`);
    try {
      const fotos = fotosDoProduto(pasta).slice(0, 2);
      const comPessoa = roteiro?.formato === 'pessoa' || roteiro?.formato === 'ugc_pov';
      const folha = comPessoa && roteiro?.folha ? await referenciaFolha(cfg, roteiro.folha) : null;
      respostas = lerRespostaJuiz(await perguntar({
        cfg, pedido: pedidoJuiz({ fotos, cenas, roteiro, folha }), ferramentas: ['Read'], pastas: [pasta, ...(folha ? [path.dirname(folha)] : [])],
        timeoutMs: (cfg.storyboard.juiz?.timeout_seg ?? 600) * 1000,
      }));
    } catch (e) {
      out.erro = e.message;
      log.aviso(`Juiz: ${e.message} — fica a variação 1`);
      registro.erro = e.message;
    }
  }
  for (const { n, opcoes } of cenas) {
    const nomes = opcoes.map((o) => path.basename(o));
    const r = respostas[n];
    const valida = r && nomes.includes(r.escolha);
    const escolha = valida ? r.escolha : nomes[0];
    registro.cenas[n] = { opcoes: nomes, escolha, variacao: nomes.indexOf(escolha) + 1, motivo: valida ? r.motivo : (r ? 'resposta inválida — fica a variação 1' : 'sem resposta — fica a variação 1'), espelho: r?.espelho ?? 'sem', aplicada: true };
    if (valida && r.espelho === 'impossivel') out.espelhoRuim.push(n);
    if (valida && r.refazer) { out.refazer.push({ n, tipo: r.refazer, motivo: r.motivo }); registro.cenas[n].refazer = r.refazer; }
    if (valida) out.julgadas++;
    if (escolha !== nomes[0]) {
      escolherVariacao(pasta, n, escolha); // a escolhida vira cenaN.png (a antiga vira a variação)
      out.trocadas++;
    }
    log.info(`Juiz cena ${n}: ${escolha} — ${registro.cenas[n].motivo}`);
  }
  writeFileSync(arq, JSON.stringify(registro, null, 2) + '\n', 'utf8');
  await atualizarPrancha(pasta, roteiro).catch(() => {});
  return out;
}

/** O juiz já rodou para as imagens atuais? (evita julgar de novo numa retomada) */
export function jaJulgado(pasta) {
  const j = lerJson(path.join(pasta, 'storyboard', 'juiz.json'));
  if (!j?.cenas) return false;
  return cenasParaJulgar(pasta).every(({ n }) => j.cenas[n]);
}

export const existeJuiz = (pasta) => existsSync(path.join(pasta, 'storyboard', 'juiz.json'));

/** Esquece a escolha do juiz para uma cena (a imagem foi gerada de novo). */
export function esquecerJuiz(pasta, n) {
  const arq = path.join(pasta, 'storyboard', 'juiz.json');
  const j = lerJson(arq);
  if (j?.cenas?.[n]) {
    delete j.cenas[n];
    writeFileSync(arq, `${JSON.stringify(j, null, 2)}\n`, 'utf8');
  }
}

/**
 * Juiz da PLACA DE AMBIENTE (Parte A2): a imagem tem de mostrar só o cômodo vazio — sem pessoas, mãos, partes do
 * corpo nem o produto. 1 chamada curta. Retorna { vazia, motivo }.
 */
export async function julgarAmbiente({ arquivo, roteiro, cfg, perguntar = perguntarClaude }) {
  const pedido = [
    'Você confere uma imagem gerada por IA que deve ser a "placa de ambiente" de um vídeo: o cômodo VAZIO.',
    `Abra com a ferramenta Read: "${arquivo}".`,
    `Ela NÃO pode ter: pessoas, mãos, braços ou qualquer parte do corpo; o produto (${roteiro?.produto_en ?? 'produto'}); textos ou logos.`,
    'Móveis, decoração, janelas e objetos comuns do cômodo são esperados.',
    'Responda APENAS com JSON, sem texto antes ou depois: {"vazia":true,"motivo":"<até 12 palavras, em português>"}',
  ].join('\n');
  const texto = await perguntar({ cfg, pedido, ferramentas: ['Read'], pastas: [path.dirname(arquivo)], timeoutMs: 180000 });
  const ini = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (ini < 0 || fim < ini) throw new Error('resposta sem JSON');
  const j = JSON.parse(texto.slice(ini, fim + 1));
  return { vazia: j.vazia !== false, motivo: String(j.motivo ?? '').slice(0, 120) };
}
