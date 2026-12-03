// CLIPES: transforma as imagens do storyboard em clipes curtos no ComfyUI local
// (LTX-2.3, image-to-video, sem áudio) → clipes/cenaN.mp4.
// Quais cenas: comfy.video.cenas_animadas ("todas" | "gancho").
// Se um clipe falhar (ou o ComfyUI estiver fora do ar), a cena fica com Ken Burns — o vídeo nunca trava.
// Modo teste: clipes de mentira (zoom lento sobre a imagem, sem GPU).
import { renameSync, unlinkSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { ehStoryboard, lerVersoes } from './roteiro.js';
import { acharImagemCena, acharClipeCena, lerRoteiro } from './storyboard.js';
import { desenharClipeTeste } from './imagens.js';
import { criarLog } from './log.js';
import { ffmpeg } from './exec.js';
import { estadoComfy, enviarImagem, executarWorkflow, baixarSaida, apagarDoComfy, SUBPASTA_UPLOAD } from './provedores/comfy/cliente.js';
import { workflowVideo, workflowVideoFLF, workflowImagem } from './provedores/comfy/workflows.js';
import { extrairQuadros } from './juiz_video.js';
import { gravarJson } from './dados.js';
import { registrarTempo } from './tempos.js';
import { lerJson } from './dados.js';

/** Quais cenas viram clipe: "todas" | "gancho". */
export const cenasAnimadas = (cfg) => (['gancho', 'principais'].includes(cfg.comfy.video.cenas_animadas) ? cfg.comfy.video.cenas_animadas : 'todas');
/** Modo noite: só estas cenas viram clipe (as outras ficam com a imagem e movimento suave). */
export const PAPEIS_PRINCIPAIS = ['gancho', 'beneficio', 'prova'];
/** Quantos clipes por produto cada opção gera (para a estimativa). */
export const clipesPorProduto = (quais, cenas = 6) => (quais === 'gancho' ? 1 : quais === 'principais' ? PAPEIS_PRINCIPAIS.length : cenas);

/** Modelo dos clipes: 'wan' (padrão) | 'ltx'. */
export const modeloVideo = (cfg) => (cfg.comfy.video.modelo === 'ltx' ? 'ltx' : 'wan');

/** Resolução e fps do modelo escolhido. */
export function parametrosVideo(cfg) {
  const v = cfg.comfy.video;
  const m = modeloVideo(cfg) === 'wan' ? { resolucoes: v.wan?.resolucoes ?? { padrao: [480, 832] }, fps: v.wan?.fps ?? 16 } : v;
  return { resolucao: m.resolucoes[v.qualidade] ?? m.resolucoes.padrao, fps: m.fps };
}

/** Números das imagens que viram clipe. */
export function clipesNecessarios(roteiro, quais) {
  if (!ehStoryboard(roteiro)) return [];
  const nums = new Set();
  for (const v of lerVersoes(roteiro)) {
    // C6: cena com foto_real usa a foto do anúncio (sem clipe)
    for (const c of quais === 'gancho' ? v.cenas.slice(0, 1) : v.cenas) {
      if (c.imagem == null || c.foto_real != null) continue;
      if (quais === 'principais' && !PAPEIS_PRINCIPAIS.includes(roteiro.storyboard?.[Number(c.imagem) - 1]?.papel)) continue;
      nums.add(Number(c.imagem));
    }
  }
  return [...nums].sort((a, b) => a - b);
}

/** Clipes que ainda faltam. cfg pode ser o config ou direto "todas"/"gancho". */
export function clipesFaltando(pasta, cfg, roteiro = lerRoteiro(pasta)) {
  const quais = typeof cfg === 'string' ? cfg : cenasAnimadas(cfg);
  // cena reprovada pelo juiz de vídeo na última rodada: usa a foto real (ou a imagem), não gera de novo
  const usarImagem = new Set(Object.entries(lerJson(path.join(pasta, 'clipes', 'juiz_video.json'))?.cenas ?? {}).filter(([, c]) => ['imagem', 'foto', 'remover'].includes(c.final)).map(([n]) => Number(n)));
  return clipesNecessarios(roteiro, quais).filter((n) => !acharClipeCena(pasta, n) && !usarImagem.has(n));
}

/** Prompt do clipe (inglês): o movimento da cena + o contexto visual + regras fixas. */
export function montarPromptMovimento(item, roteiro = {}) {
  const movimento = String(item.prompt_movimento ?? item.prompt_video ?? '').trim() || 'slow subtle push-in';
  const produto = String(roteiro.produto_en ?? '').trim() || 'the product';
  const cena = String(item.prompt_imagem ?? '').trim();
  const contexto = String(item.legenda_cena ?? '').trim(); // português: só contexto, nunca texto na tela
  return [
    `${movimento.replace(/\.?$/, '.')}`,
    cena ? `Scene: ${cena.replace(/\.?$/, '.')}` : null,
    // sem aspas: com a frase entre aspas o LTX tentou ESCREVER a legenda na tela (teste real de 2026-11-29)
    contexto ? `About this shot (for understanding only, never shown as text): ${contexto.replace(/["“”]/g, '').replace(/\.?$/, '.')}` : null,
    item.estado_produto ? `The product in this shot: ${String(item.estado_produto).trim().replace(/\.?$/, '.')}` : null,
    // peças pequenas/móveis sem pessoa na cena: o produto fica PARADO e só a câmera se move (a torre do robô "derretia")
    item.produto_parado ? 'The product stays completely still: it does not move and none of its parts move or change; only the camera moves slowly and smoothly around it.' : null,
    roteiro.formato === 'pessoa' && roteiro.figurino_en ? `The person wears exactly: ${String(roteiro.figurino_en).trim().replace(/\.?$/, '.')} The clothes never change.` : null,
    `Realistic smartphone footage of the ${produto}; it keeps exactly the same shape, colors and logo the whole time.`,
    'Realistic physics: nothing appears, disappears, duplicates or passes through surfaces; hands keep plausible contact; coherent shadows.',
    item.papel === 'cta'
      ? 'Final shot: the camera stays wide and steady (at most a very slight pull-back); the whole outfit/product stays fully visible until the last frame. NO zoom in, NO push-in, never ends on a close-up of the body, neck or chest.'
      : null,
    // C3: câmera de celular na mão, movimento contínuo, nada congelado, um só sujeito se mexendo
    'Handheld smartphone feel with a slight natural sway. Natural, smooth, continuous motion from the first to the last frame:',
    'people keep breathing, blinking and moving, nothing freezes; only one subject moves at a time; anything that rolls has its wheels turning.',
    'No cuts, no text, no captions, nobody talking to the camera.',
  ].filter(Boolean).join(' ');
}

/** Remove o áudio do clipe (a narração e a música são nossas). */
async function semAudio(bruto, destino) {
  const tmp = `${destino}.tmp.mp4`;
  await ffmpeg(['-i', bruto, '-an', '-c:v', 'copy', '-movflags', '+faststart', tmp]);
  renameSync(tmp, destino);
}

/**
 * Gera os clipes que faltam de UM produto (só das cenas que já têm imagem).
 * Retorna { gerados, falhas: [texto], indisponivel }.
 */
export async function gerarClipesProduto({ pasta, cfg, teste = false, aoLinha = () => {} }) {
  const nome = path.basename(pasta);
  const log = criarLog(nome);
  const out = { gerados: 0, falhas: [], indisponivel: false };
  const roteiro = lerRoteiro(pasta);
  const faltam = clipesFaltando(pasta, cfg, roteiro).filter((n) => acharImagemCena(pasta, n));
  if (!faltam.length) return out;
  const pastaClipes = path.join(pasta, 'clipes');
  mkdirSync(pastaClipes, { recursive: true });
  const v = cfg.comfy.video;

  if (teste) {
    aoLinha(`${nome}: ${faltam.length} clipe(s) de teste`);
    for (const n of faltam) {
      try {
        await desenharClipeTeste(path.join(pastaClipes, `cena${n}.mp4`), { imagem: acharImagemCena(pasta, n), segundos: v.duracao_seg });
        out.gerados++;
      } catch (e) {
        out.falhas.push(`cena${n}: ${e.message} — fica com Ken Burns`);
      }
    }
    return out;
  }

  const st = await estadoComfy(cfg);
  if (!st.online) {
    out.indisponivel = true;
    out.falhas.push(`ComfyUI ${st.erro ?? 'indisponível'} — cenas com Ken Burns`);
    return out;
  }
  const modelo = modeloVideo(cfg);
  const pv = parametrosVideo(cfg);
  const [largura, altura] = pv.resolucao;
  aoLinha(`${nome}: ${faltam.length} clipe(s) no ComfyUI (${modelo === 'wan' ? 'Wan 2.2' : 'LTX-2.3'}, ${largura}x${altura}, ${v.duracao_seg}s)`);
  for (const n of faltam) {
    const imagem = acharImagemCena(pasta, n);
    const destino = path.join(pastaClipes, `cena${n}.mp4`);
    const bruto = path.join(pastaClipes, `cena${n}.bruto.mp4`);
    const nomeUpload = `${nome}_cena${n}${path.extname(imagem)}`;
    try {
      const enviada = await enviarImagem(cfg, imagem, nomeUpload);
      const { workflow, seed, no_saida } = workflowVideo({
        imagem: enviada, prompt: montarPromptMovimento(roteiro.storyboard[n - 1], roteiro),
        largura, altura, duracao: v.duracao_seg, fps: pv.fps, modelo,
      });
      const r = await executarWorkflow(cfg, workflow, { tipo: 'video', aoLinha });
      const saida = r.saidas.find((x) => x.no === no_saida) ?? r.saidas[0];
      if (!saida) throw new Error('o ComfyUI não devolveu o vídeo');
      await baixarSaida(cfg, saida, bruto);
      await semAudio(bruto, destino);
      unlinkSync(bruto);
      apagarDoComfy(cfg, saida);
      registrarTempo('video', r.segundos, { largura, altura, duracao: v.duracao_seg });
      out.gerados++;
      log.info(`Clipe: cena${n}.mp4 (${r.segundos}s, seed ${seed})`);
    } catch (e) {
      if (existsSync(bruto)) unlinkSync(bruto);
      out.falhas.push(`cena${n}: ${e.message} — fica com Ken Burns`);
      log.aviso(`Clipe cena${n} falhou: ${e.message} (a cena fica com Ken Burns)`);
    } finally {
      apagarDoComfy(cfg, { filename: nomeUpload, subfolder: SUBPASTA_UPLOAD, type: 'input' });
    }
  }
  return out;
}

/** Prompt do Qwen para o QUADRO FINAL: a mesma foto, só com a mudança pedida. */
export function promptQuadroFinal(mudanca) {
  return [
    'Edit this exact photo. Keep everything identical: the same room and furniture, the same person (face, hair, body),',
    'the same product (shape, color, logo), the same camera position, framing, light and colors.',
    `The only change: ${String(mudanca).trim().replace(/\.?$/, '.')}`,
    'Photorealistic smartphone photo; furniture stays supported on its legs; nothing appears or disappears; no text.',
  ].join(' ');
}

/**
 * C1 (opção manual): clipe "do quadro inicial ao final". O Qwen edita a imagem da cena só com a mudança pedida
 * (storyboard/cenaN_fim.png) e o modelo de vídeo anima de um quadro ao outro (Wan FLF2V; LTX se comfy.video.modelo = ltx).
 * Use só quando o quadro final NÃO muda o cenário (no A/B, o sofá mudou no quadro final e o clipe "derreteu" o móvel).
 * O clipe novo substitui clipes/cenaN.mp4 e volta para o juiz de vídeo; devolve a folha de 8 quadros para conferir.
 */
export async function gerarClipeQuadroFinal({ pasta, n, cfg, mudanca, aoLinha = () => {} }) {
  if (!String(mudanca ?? '').trim()) throw new Error('Descreva o que muda no fim da cena');
  const roteiro = lerRoteiro(pasta);
  const item = roteiro?.storyboard?.[n - 1];
  const imagem = acharImagemCena(pasta, n);
  if (!item || !imagem) throw new Error(`A cena ${n} ainda não tem imagem`);
  const st = await estadoComfy(cfg);
  if (!st.online) throw new Error(`ComfyUI ${st.erro ?? 'indisponível'}`);
  const nome = path.basename(pasta);
  const log = criarLog(nome);
  const modelo = modeloVideo(cfg);
  const pv = parametrosVideo(cfg);
  const [largura, altura] = pv.resolucao;
  const v = cfg.comfy.video;
  const pastaClipes = path.join(pasta, 'clipes');
  mkdirSync(pastaClipes, { recursive: true });
  const enviados = [];
  const enviar = async (arq, nomeUp) => { const r = await enviarImagem(cfg, arq, nomeUp); enviados.push(nomeUp); return r; };
  try {
    // 1) quadro final pelo Qwen (edita a própria imagem da cena)
    aoLinha(`${nome}: quadro final da cena ${n} (Qwen)…`);
    const inicio = await enviar(imagem, `${nome}_cena${n}_ini${path.extname(imagem)}`);
    const [li, ai] = cfg.comfy.imagem.resolucoes[cfg.comfy.imagem.qualidade] ?? cfg.comfy.imagem.resolucoes.padrao;
    const wi = workflowImagem({ fotos: [inicio], prompt: promptQuadroFinal(mudanca), largura: li, altura: ai });
    const ri = await executarWorkflow(cfg, wi.workflow, { tipo: 'imagem', aoLinha });
    const si = ri.saidas.find((x) => x.no === wi.no_saida) ?? ri.saidas[0];
    const fim = path.join(pasta, 'storyboard', `cena${n}_fim.png`);
    await baixarSaida(cfg, si, fim);
    apagarDoComfy(cfg, si);
    // 2) clipe do quadro inicial ao final
    aoLinha(`${nome}: clipe da cena ${n} do quadro inicial ao final (${modelo === 'wan' ? 'Wan 2.2' : 'LTX-2.3'})…`);
    const fimUp = await enviar(fim, `${nome}_cena${n}_fim.png`);
    const prompt = `${montarPromptMovimento(item, roteiro)} By the end of the shot: ${String(mudanca).trim().replace(/\.?$/, '.')}`;
    const wv = workflowVideoFLF({ imagem: inicio, imagemFinal: fimUp, prompt, largura, altura, duracao: v.duracao_seg, fps: pv.fps, modelo });
    const rv = await executarWorkflow(cfg, wv.workflow, { tipo: 'video', aoLinha });
    const sv = rv.saidas.find((x) => x.no === wv.no_saida) ?? rv.saidas.at(-1);
    const destino = path.join(pastaClipes, `cena${n}.mp4`);
    const bruto = path.join(pastaClipes, `cena${n}.bruto.mp4`);
    await baixarSaida(cfg, sv, bruto);
    apagarDoComfy(cfg, sv);
    await semAudio(bruto, destino);
    unlinkSync(bruto);
    // registro + o juiz de vídeo confere de novo na próxima produção
    const arqFlf = path.join(pastaClipes, 'quadro_final.json');
    const reg = lerJson(arqFlf) ?? {};
    reg[n] = { mudanca: String(mudanca).trim(), modelo, quando: new Date().toISOString(), segundos: ri.segundos + rv.segundos };
    gravarJson(arqFlf, reg);
    const arqJuiz = path.join(pastaClipes, 'juiz_video.json');
    const j = lerJson(arqJuiz);
    if (j?.cenas?.[n]) { delete j.cenas[n]; gravarJson(arqJuiz, j); }
    const [quadros] = await extrairQuadros(destino, path.join(pastaClipes, '_quadros'), n);
    const folha = path.join(pasta, 'storyboard', `cena${n}_fim_quadros.jpg`); // o painel mostra (aba Material)
    copyFileSync(quadros, folha);
    log.info(`Clipe com quadro final: cena${n}.mp4 (${Math.round(ri.segundos + rv.segundos)}s) — "${mudanca}"`);
    return { clipe: destino, quadroFinal: fim, folha, segundos: Math.round(ri.segundos + rv.segundos) };
  } finally {
    for (const u of enviados) apagarDoComfy(cfg, { filename: u, subfolder: SUBPASTA_UPLOAD, type: 'input' });
  }
}
