// CLIPES: transforma as imagens do storyboard em clipes curtos no ComfyUI local
// (LTX-2.3, image-to-video, sem áudio) → clipes/cenaN.mp4.
// Quais cenas: comfy.video.cenas_animadas ("todas" | "gancho").
// Se um clipe falhar (ou o ComfyUI estiver fora do ar), a cena fica com Ken Burns — o vídeo nunca trava.
// Modo teste: clipes de mentira (zoom lento sobre a imagem, sem GPU).
import { renameSync, unlinkSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ehStoryboard, lerVersoes } from './roteiro.js';
import { acharImagemCena, acharClipeCena, lerRoteiro } from './storyboard.js';
import { desenharClipeTeste } from './imagens.js';
import { criarLog } from './log.js';
import { ffmpeg } from './exec.js';
import { estadoComfy, enviarImagem, executarWorkflow, baixarSaida, apagarDoComfy, SUBPASTA_UPLOAD } from './provedores/comfy/cliente.js';
import { workflowVideo } from './provedores/comfy/workflows.js';
import { registrarTempo } from './tempos.js';
import { lerJson } from './dados.js';

/** Quais cenas viram clipe: "todas" | "gancho". */
export const cenasAnimadas = (cfg) => (cfg.comfy.video.cenas_animadas === 'gancho' ? 'gancho' : 'todas');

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
    for (const c of quais === 'gancho' ? v.cenas.slice(0, 1) : v.cenas) if (c.imagem != null && c.foto_real == null) nums.add(Number(c.imagem));
  }
  return [...nums].sort((a, b) => a - b);
}

/** Clipes que ainda faltam. cfg pode ser o config ou direto "todas"/"gancho". */
export function clipesFaltando(pasta, cfg, roteiro = lerRoteiro(pasta)) {
  const quais = typeof cfg === 'string' ? cfg : cenasAnimadas(cfg);
  // cena reprovada pelo juiz de vídeo na última rodada: usa a foto real (ou a imagem), não gera de novo
  const usarImagem = new Set(Object.entries(lerJson(path.join(pasta, 'clipes', 'juiz_video.json'))?.cenas ?? {}).filter(([, c]) => c.final === 'imagem' || c.final === 'foto').map(([n]) => Number(n)));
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
