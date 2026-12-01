// JUIZ DE VÍDEO (Etapa R, 5.2): o Claude confere 3 quadros (início, meio, fim) de cada clipe contra a foto real do
// produto (e a folha de modelo, se houver pessoa) — UMA chamada por rodada, por produto.
// Procura: produto deformado ou diferente, peças duplicadas, física impossível, texto inventado, pessoa diferente.
// Parte C5: cada clipe recebe uma NOTA DE REALISMO (1–10); abaixo da mínima (padrão 7) é refeito com outro seed
// (até 2 vezes); reprovado na última rodada → a cena usa a FOTO REAL do anúncio com zoom suave (final: 'foto').
// Uma medida local (freezedetect do ffmpeg) avisa o juiz quando o clipe fica parado ("pessoa congelada").
// Resultado em clipes/juiz_video.json: { rodadas: [...], cenas: { n: { ok, nota, problema, rodada, final: 'clipe'|'foto'|'imagem' } } }.
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { perguntarClaude } from './claude.js';
import { ffmpeg, duracaoMidia, executar } from './exec.js';
import { lerJson } from './dados.js';
import { criarLog } from './log.js';
import { acharClipeCena, fotosDoProduto, lerRoteiro } from './storyboard.js';
import { referenciaFolha } from './modelos.js';
import { fotosLimpas, PAPEIS_FOTO_REAL } from './roteiro.js';

export const CRITERIO_VIDEO = [
  'o produto continua igual à foto real em todos os quadros (forma, cores, logo, número de peças)',
  'nada deformado, derretido ou duplicado (peças, mãos, dedos)',
  'física possível: nada surge, some, flutua ou atravessa superfícies; escala realista',
  'nenhum texto, letra, legenda ou marca d\'água inventado',
  'a pessoa (quando há) é a mesma da folha de modelo e das outras cenas',
  'na cena do CTA (papel cta), o ÚLTIMO quadro mostra o look/produto inteiro: reprove se termina com zoom no pescoço, colo ou corpo',
  'movimento natural e contínuo: nada congelado (pessoa parada como estátua, mãos imóveis) e nada deslizando sem física (robô ou carrinho sem as rodas girarem)',
  'sem morphing/warping: rosto, mãos, tecido e produto não derretem nem mudam de forma entre os quadros',
  'mãos corretas (5 dedos, pegada plausível) e, quando a pessoa fala, boca coerente com a fala (lip-sync)',
  'partes pequenas se mexem de forma coerente: escovas e rodas girando, líquidos balançando, tecido e cabelo acompanhando o movimento (no MAPA DE MOVIMENTO elas aparecem claras; pretas = paradas)',
  'a pessoa usa a roupa do figurino do roteiro do começo ao fim (roupa diferente reprova)',
  'móveis e cenário não mudam de forma (sofá não ganha pés, parede/janela não se deslocam) e espelho mostra sempre o reflexo certo (nunca vazio ou diferente da pessoa)',
];
/**
 * O clipe reprovado de vez pode virar a FOTO REAL do anúncio? Só com foto limpa, fora do formato "pessoa" (a foto do
 * anúncio traz OUTRA modelo — teste de 2026-12-01: a camisa ganhou uma pessoa diferente no problema e no CTA) e só em
 * detalhe, benefício, prova ou CTA (no gancho e no problema a foto do produto pronto contaria a história errada).
 */
export function podeUsarFotoReal(roteiro, n, cfg = {}) {
  if (cfg.comfy?.video?.juiz?.reprovado === 'imagem') return false;
  if (!fotosLimpas(roteiro).length || roteiro?.formato !== 'produto') return false;
  const papel = roteiro?.storyboard?.[n - 1]?.papel;
  return [...PAPEIS_FOTO_REAL, 'cta'].includes(papel);
}

/** Máximo de cenas removidas por vídeo (com pessoa); passou disso, a cena fica com a imagem. */
export const MAX_REMOVIDAS = 2;

/**
 * Para onde vai a cena reprovada na última rodada: vídeo com pessoa → 'remover' (a fala vai para a cena vizinha; nunca
 * foto do anúncio, que traz outra modelo); sem pessoa → 'foto' (foto real limpa em tela cheia) ou 'imagem'.
 */
export function destinoReprovado(roteiro, n, cfg = {}, j = { cenas: {} }) {
  const comPessoa = roteiro?.formato === 'pessoa' || roteiro?.formato === 'ugc_pov';
  if (comPessoa) {
    const jaRemovidas = Object.entries(j.cenas ?? {}).filter(([k, c]) => Number(k) !== n && c.final === 'remover').length;
    return jaRemovidas < MAX_REMOVIDAS ? 'remover' : 'imagem';
  }
  return podeUsarFotoReal(roteiro, n, cfg) ? 'foto' : 'imagem';
}

/** Nota mínima de realismo (1–10) para o clipe ficar. */
export const notaMinima = (cfg) => Number(cfg?.comfy?.video?.juiz?.nota_minima) || 7;
// Calibração (teste real de 2026-11-29): ação/direção diferente da pedida NÃO reprova (só observação) — com ela,
// o juiz reprovou 6 de 6 clipes do robô por "não entra na base" / "vai para baixo do sofá", que não é defeito visível.

const arqJuiz = (pasta) => path.join(pasta, 'clipes', 'juiz_video.json');
export const lerJuizVideo = (pasta) => lerJson(arqJuiz(pasta)) ?? { rodadas: [], cenas: {} };

/** Clipes ainda não julgados (os aprovados e os já trocados pela imagem ficam de fora). */
export function clipesParaJulgar(pasta, roteiro = lerRoteiro(pasta)) {
  const j = lerJuizVideo(pasta);
  const out = [];
  for (let n = 1; n <= (roteiro?.storyboard?.length ?? 0); n++) {
    const clipe = acharClipeCena(pasta, n);
    if (!clipe) continue;
    const c = j.cenas[n];
    if (c?.ok && c.final === 'clipe' && c.mtime === Math.round(statSync(clipe).mtimeMs)) continue; // aprovado e não mudou
    out.push({ n, clipe });
  }
  return out;
}

/**
 * Para o Claude ver (C5): uma FOLHA com 8 quadros em ordem (4x2, da esquerda para a direita, de cima para baixo) e um
 * MAPA DE MOVIMENTO (média das diferenças entre quadros seguidos, amplificada: claro = mexeu, preto = parado). O mapa
 * mostra o que 3 quadros soltos escondiam (no A/B de 2026-11-30 o juiz deu a mesma nota para clipes em que a escovinha
 * e a bebida ficavam paradas).
 */
export async function extrairQuadros(clipe, pastaQuadros, n) {
  mkdirSync(pastaQuadros, { recursive: true });
  const d = await duracaoMidia(clipe).catch(() => 3);
  const folha = path.join(pastaQuadros, `cena${n}_quadros.jpg`);
  const mapa = path.join(pastaQuadros, `cena${n}_movimento.jpg`);
  await ffmpeg(['-i', clipe, '-vf', `fps=8/${d.toFixed(3)},scale=360:640:force_original_aspect_ratio=decrease,pad=360:640:(ow-iw)/2:(oh-ih)/2,setsar=1,tile=4x2:padding=4:color=white`, '-frames:v', '1', '-q:v', '3', folha]);
  await ffmpeg(['-i', clipe, '-vf', "scale=432:-2,format=gray,tblend=all_mode=difference,tmix=frames=60,lutyuv=y='min(val*12,255)'", '-update', '1', '-q:v', '3', mapa]);
  return [folha, mapa];
}

/** Segundos em que o clipe fica parado (freezedetect; só uma pista para o juiz). */
export async function segundosParado(clipe) {
  try {
    const { stderr } = await executar('ffmpeg', ['-hide_banner', '-nostdin', '-i', clipe, '-map', '0:v', '-vf', 'freezedetect=n=0.002:d=0.5', '-f', 'null', '-']);
    // cada trecho parado: freeze_start … freeze_end; o que fica parado até o fim não tem freeze_end
    const total = await duracaoMidia(clipe).catch(() => 0);
    let soma = 0;
    let inicio = null;
    for (const m of stderr.matchAll(/freeze_(start|end):\s*([\d.]+)/g)) {
      if (m[1] === 'start') inicio = Number(m[2]);
      else if (inicio != null) { soma += Number(m[2]) - inicio; inicio = null; }
    }
    if (inicio != null) soma += Math.max(0, total - inicio);
    return Math.round(soma * 10) / 10;
  } catch {
    return null;
  }
}

export function pedidoJuizVideo({ fotos, folha, cenas, roteiro, minimo = 7 }) {
  return [
    'Você é o juiz de qualidade de clipes de vídeo gerados por IA (image-to-video) para um anúncio de produto.',
    `Abra com a ferramenta Read a(s) foto(s) REAL(is) do produto: ${fotos.map((f) => `"${f}"`).join(', ')}.`,
    ...(folha ? [`Abra também a folha da modelo (a pessoa tem de ser ESTA): "${folha}".`] : []),
    ...(roteiro?.figurino_en ? [`Figurino (a pessoa usa exatamente isto em todas as cenas): ${roteiro.figurino_en}`] : []),
    'Para cada cena abaixo, abra a FOLHA de 8 quadros (ordem: esquerda→direita, cima→baixo) e o MAPA DE MOVIMENTO',
    '(cinza: claro = mexeu durante o clipe, preto = ficou parado). Compare os quadros com atenção aos detalhes pequenos',
    '(escovas, rodas, líquido, tecido, cabelo, dedos, pés de móveis, reflexo do espelho) e dê uma NOTA DE REALISMO de 1 a 10',
    `(10 = parece filmado com celular de verdade; ${minimo} = aceitável; abaixo de ${minimo} = um comprador perceberia que é IA ou defeito).`,
    'Dê nota abaixo do mínimo se QUALQUER item falhar:',
    ...CRITERIO_VIDEO.map((c, i) => `  ${i + 1}. ${c}`),
    'Quando a cena diz "parado X s", a imagem ficou praticamente sem mudança por esse tempo: confira nos quadros se algo congelou.',
    'Pequenas diferenças de luz ou de ângulo são normais: reprove só defeitos que um comprador notaria.',
    'NÃO reprove porque o movimento ou a direção diferem do pedido (ex.: o robô vai para outro lado, não entra na base): '
      + 'isso não é defeito. Nesses casos aprove e, se quiser, comente em "problema" começando com "obs:".',
    '',
    ...cenas.map(({ n, quadros, parado, duracao }) => {
      const sb = roteiro?.storyboard?.[n - 1] ?? {};
      return `Cena ${n} (${sb.papel ?? ''}) — movimento pedido: ${String(sb.prompt_movimento ?? '').slice(0, 160)}${sb.estado_produto ? ` | estado do produto: ${sb.estado_produto}` : ''}${parado ? ` | parado ${parado} s de ${duracao ?? '?'} s` : ''}\n${quadros.map((q) => `  - "${q}"`).join('\n')}`;
    }),
    '',
    'Responda APENAS com JSON, sem texto antes ou depois:',
    'Em "causa": "imagem" quando o defeito JÁ ESTÁ no 1º quadro (pessoa diferente da folha, roupa diferente do figurino,',
    'reflexo impossível, produto errado, mãos paradas no POV) — aí é a imagem da cena que precisa ser refeita; "clipe" quando',
    'o defeito surge durante o movimento (deforma, derrete, some, desliza).',
    '[{"cena":1,"nota":8,"problema":"","causa":""},{"cena":2,"nota":5,"problema":"<até 15 palavras, em português>","causa":"clipe"}]',
  ].join('\n');
}

export function lerRespostaJuizVideo(texto, minimo = 7) {
  const ini = texto.indexOf('[');
  const fim = texto.lastIndexOf(']');
  if (ini < 0 || fim < ini) throw new Error('resposta do juiz de vídeo sem JSON');
  const out = {};
  for (const r of JSON.parse(texto.slice(ini, fim + 1))) {
    const n = Number(r.cena);
    if (!Number.isInteger(n)) continue;
    const nota = Number(r.nota);
    const temNota = Number.isFinite(nota) && nota >= 1 && nota <= 10;
    out[n] = {
      ok: temNota ? nota >= minimo : r.ok !== false,
      nota: temNota ? Math.round(nota * 10) / 10 : null,
      problema: String(r.problema ?? '').slice(0, 160),
      causa: r.causa === 'imagem' ? 'imagem' : 'clipe',
    };
  }
  return out;
}

/**
 * Uma rodada do juiz para UM produto: julga os clipes pendentes; os reprovados saem de clipes/ (viram
 * cenaN.reprovado<R>.mp4) para serem gerados de novo — ou, na última rodada, a cena passa a usar a imagem.
 * Retorna { julgados, reprovados: [n], trocadosPorImagem: [n], erro }.
 */
export async function julgarClipes({ pasta, cfg, rodada = 1, perguntar = perguntarClaude, aoLinha = () => {} }) {
  const nome = path.basename(pasta);
  const log = criarLog(nome);
  const roteiro = lerRoteiro(pasta);
  const out = { julgados: 0, reprovados: [], refazerImagem: [], trocadosPorImagem: [], removidas: [], erro: null };
  const pendentes = clipesParaJulgar(pasta, roteiro);
  if (!pendentes.length) return out;
  const maxRodadas = Math.max(1, Number(cfg.comfy.video.juiz?.rodadas) || 3);
  const minimo = notaMinima(cfg);
  const pastaQuadros = path.join(pasta, 'clipes', '_quadros');
  const cenas = [];
  for (const p of pendentes) {
    cenas.push({ ...p, quadros: await extrairQuadros(p.clipe, pastaQuadros, p.n), parado: await segundosParado(p.clipe),
      duracao: Math.round((await duracaoMidia(p.clipe).catch(() => 0)) * 10) / 10 });
  }
  const comPessoa = roteiro?.formato === 'pessoa' || roteiro?.formato === 'ugc_pov';
  const folha = comPessoa && roteiro?.folha ? await referenciaFolha(cfg, roteiro.folha) : null;
  aoLinha(`${nome}: Claude conferindo ${cenas.length} clipe(s) (rodada ${rodada}/${maxRodadas})…`);
  let respostas;
  try {
    respostas = lerRespostaJuizVideo(await perguntar({
      cfg, pedido: pedidoJuizVideo({ fotos: fotosDoProduto(pasta).slice(0, 2), folha, cenas, roteiro, minimo }),
      ferramentas: ['Read'], pastas: [pasta, ...(folha ? [path.dirname(folha)] : [])],
      timeoutMs: (cfg.comfy.video.juiz?.timeout_seg ?? 600) * 1000,
    }), minimo);
  } catch (e) {
    out.erro = e.message;
    log.aviso(`Juiz de vídeo: ${e.message} — os clipes ficam como estão`);
    return out;
  }
  const j = lerJuizVideo(pasta);
  j.rodadas.push({ rodada, quando: new Date().toISOString(), cenas: Object.fromEntries(cenas.map(({ n }) => [n, respostas[n] ?? null])) });
  for (const { n, clipe } of cenas) {
    const r = respostas[n];
    if (!r) continue; // sem resposta para a cena: fica o clipe
    out.julgados++;
    if (r.ok) {
      j.cenas[n] = { ok: true, nota: r.nota, problema: r.problema, rodada, final: 'clipe', mtime: Math.round(statSync(clipe).mtimeMs) };
      log.info(`Juiz de vídeo cena ${n}: nota ${r.nota ?? '?'} — aprovado${r.problema ? ` (${r.problema})` : ''}`);
      continue;
    }
    // reprovado: tira o clipe de clipes/ (a geração faz outro com seed novo) ou, na última rodada, usa a foto real
    renameSync(clipe, path.join(path.dirname(clipe), `cena${n}.reprovado${rodada}.mp4`));
    const ultima = rodada >= maxRodadas;
    const final = ultima ? destinoReprovado(roteiro, n, cfg, j) : r.causa === 'imagem' ? 'refazer_imagem' : 'refazer';
    j.cenas[n] = { ok: false, nota: r.nota, problema: r.problema, causa: r.causa, rodada, final };
    if (!ultima) (final === 'refazer_imagem' ? out.refazerImagem : out.reprovados).push(n);
    else (final === 'remover' ? out.removidas : out.trocadosPorImagem).push(n);
    const fim = { foto: ' (fica a foto real em tela cheia)', imagem: ' (fica a imagem com Ken Burns)', remover: ' (cena removida: a fala vai para a cena vizinha)',
      refazer_imagem: ' (o defeito está na IMAGEM: gerando a imagem e o clipe de novo)', refazer: ' (gerando o clipe de novo)' }[final];
    log.info(`Juiz de vídeo cena ${n}: nota ${r.nota ?? '?'} — ${r.problema}${fim}`);
  }
  j.criterio = CRITERIO_VIDEO;
  j.nota_minima = minimo;
  writeFileSync(arqJuiz(pasta), `${JSON.stringify(j, null, 2)}\n`, 'utf8');
  return out;
}

/** O juiz de vídeo já conferiu todos os clipes atuais? */
export const jaJulgouClipes = (pasta) => !clipesParaJulgar(pasta).length;
export const existeJuizVideo = (pasta) => existsSync(arqJuiz(pasta));
