// JUIZ DE VÍDEO (Etapa R, 5.2): o Claude confere 3 quadros (início, meio, fim) de cada clipe contra a foto real do
// produto (e a folha de modelo, se houver pessoa) — UMA chamada por rodada, por produto.
// Procura: produto deformado ou diferente, peças duplicadas, física impossível, texto inventado, pessoa diferente.
// Clipe reprovado → gerado de novo com outro seed (rodada 2) → reprovado de novo → a cena usa a imagem com Ken Burns.
// Resultado em clipes/juiz_video.json: { rodadas: [...], cenas: { n: { ok, problema, rodada, final: 'clipe'|'imagem' } } }.
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { perguntarClaude } from './claude.js';
import { ffmpeg, duracaoMidia } from './exec.js';
import { lerJson } from './dados.js';
import { criarLog } from './log.js';
import { acharClipeCena, fotosDoProduto, lerRoteiro } from './storyboard.js';
import { referenciaFolha } from './modelos.js';

export const CRITERIO_VIDEO = [
  'o produto continua igual à foto real em todos os quadros (forma, cores, logo, número de peças)',
  'nada deformado, derretido ou duplicado (peças, mãos, dedos)',
  'física possível: nada surge, some, flutua ou atravessa superfícies; escala realista',
  'nenhum texto, letra, legenda ou marca d\'água inventado',
  'a pessoa (quando há) é a mesma da folha de modelo e das outras cenas',
  'na cena do CTA (papel cta), o ÚLTIMO quadro mostra o look/produto inteiro: reprove se termina com zoom no pescoço, colo ou corpo',
];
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

/** 3 quadros (10 %, 50 %, 90 %) de um clipe, pequenos, para o Claude ver. */
async function extrairQuadros(clipe, pastaQuadros, n) {
  mkdirSync(pastaQuadros, { recursive: true });
  const d = await duracaoMidia(clipe).catch(() => 3);
  const out = [];
  for (const [i, f] of [0.1, 0.5, 0.9].entries()) {
    const arq = path.join(pastaQuadros, `cena${n}_${'abc'[i]}.jpg`);
    await ffmpeg(['-ss', (d * f).toFixed(2), '-i', clipe, '-frames:v', '1', '-vf', 'scale=432:-2', '-q:v', '4', arq]);
    out.push(arq);
  }
  return out;
}

export function pedidoJuizVideo({ fotos, folha, cenas, roteiro }) {
  return [
    'Você é o juiz de qualidade de clipes de vídeo gerados por IA (image-to-video) para um anúncio de produto.',
    `Abra com a ferramenta Read a(s) foto(s) REAL(is) do produto: ${fotos.map((f) => `"${f}"`).join(', ')}.`,
    ...(folha ? [`Abra também a folha da modelo (a pessoa tem de ser ESTA): "${folha}".`] : []),
    'Para cada cena abaixo, abra os 3 quadros (início, meio e fim do clipe) e reprove o clipe se QUALQUER item falhar:',
    ...CRITERIO_VIDEO.map((c, i) => `  ${i + 1}. ${c}`),
    'Pequenas diferenças de luz ou de ângulo são normais: reprove só defeitos que um comprador notaria.',
    'NÃO reprove porque o movimento ou a direção diferem do pedido (ex.: o robô vai para outro lado, não entra na base): '
      + 'isso não é defeito. Nesses casos aprove e, se quiser, comente em "problema" começando com "obs:".',
    '',
    ...cenas.map(({ n, quadros }) => {
      const sb = roteiro?.storyboard?.[n - 1] ?? {};
      return `Cena ${n} (${sb.papel ?? ''}) — movimento pedido: ${String(sb.prompt_movimento ?? '').slice(0, 160)}${sb.estado_produto ? ` | estado do produto: ${sb.estado_produto}` : ''}\n${quadros.map((q) => `  - "${q}"`).join('\n')}`;
    }),
    '',
    'Responda APENAS com JSON, sem texto antes ou depois:',
    '[{"cena":1,"ok":true,"problema":""},{"cena":2,"ok":false,"problema":"<até 15 palavras, em português>"}]',
  ].join('\n');
}

export function lerRespostaJuizVideo(texto) {
  const ini = texto.indexOf('[');
  const fim = texto.lastIndexOf(']');
  if (ini < 0 || fim < ini) throw new Error('resposta do juiz de vídeo sem JSON');
  const out = {};
  for (const r of JSON.parse(texto.slice(ini, fim + 1))) {
    const n = Number(r.cena);
    if (Number.isInteger(n)) out[n] = { ok: r.ok !== false, problema: String(r.problema ?? '').slice(0, 160) };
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
  const out = { julgados: 0, reprovados: [], trocadosPorImagem: [], erro: null };
  const pendentes = clipesParaJulgar(pasta, roteiro);
  if (!pendentes.length) return out;
  const maxRodadas = Math.max(1, Number(cfg.comfy.video.juiz?.rodadas) || 2);
  const pastaQuadros = path.join(pasta, 'clipes', '_quadros');
  const cenas = [];
  for (const p of pendentes) cenas.push({ ...p, quadros: await extrairQuadros(p.clipe, pastaQuadros, p.n) });
  const comPessoa = roteiro?.formato === 'pessoa' || roteiro?.formato === 'ugc_pov';
  const folha = comPessoa && roteiro?.folha ? await referenciaFolha(cfg, roteiro.folha) : null;
  aoLinha(`${nome}: Claude conferindo ${cenas.length} clipe(s) (rodada ${rodada}/${maxRodadas})…`);
  let respostas;
  try {
    respostas = lerRespostaJuizVideo(await perguntar({
      cfg, pedido: pedidoJuizVideo({ fotos: fotosDoProduto(pasta).slice(0, 2), folha, cenas, roteiro }),
      ferramentas: ['Read'], pastas: [pasta, ...(folha ? [path.dirname(folha)] : [])],
      timeoutMs: (cfg.comfy.video.juiz?.timeout_seg ?? 600) * 1000,
    }));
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
      j.cenas[n] = { ok: true, problema: '', rodada, final: 'clipe', mtime: Math.round(statSync(clipe).mtimeMs) };
      continue;
    }
    // reprovado: tira o clipe de clipes/ (a geração faz outro com seed novo) ou, na última rodada, usa a imagem
    renameSync(clipe, path.join(path.dirname(clipe), `cena${n}.reprovado${rodada}.mp4`));
    const ultima = rodada >= maxRodadas;
    j.cenas[n] = { ok: false, problema: r.problema, rodada, final: ultima ? 'imagem' : 'refazer' };
    (ultima ? out.trocadosPorImagem : out.reprovados).push(n);
    log.info(`Juiz de vídeo cena ${n}: reprovado — ${r.problema}${ultima ? ' (fica a imagem com Ken Burns)' : ' (gerando de novo)'}`);
  }
  j.criterio = CRITERIO_VIDEO;
  writeFileSync(arqJuiz(pasta), `${JSON.stringify(j, null, 2)}\n`, 'utf8');
  return out;
}

/** O juiz de vídeo já conferiu todos os clipes atuais? */
export const jaJulgouClipes = (pasta) => !clipesParaJulgar(pasta).length;
export const existeJuizVideo = (pasta) => existsSync(arqJuiz(pasta));
