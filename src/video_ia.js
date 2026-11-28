// VÍDEO: transforma imagens do storyboard em clipes (image-to-video) → clipes/cenaN.mp4.
// config.json → provedores.video:
//   local        ComfyUI na sua GPU (LTX-2.3) — sem custo por clipe
//   flow_manual  você gera no Google Flow e solta o clipe (aba Material / organizador)
//   api          Gemini Omni Flash (pago) — opcional, desligado por padrão
//   kenburns     nenhum clipe: zoom/movimento nas imagens
// Quais cenas: comfy.video.cenas_animadas ("todas" | "gancho"); na API, video_ia.modo.
// Se um clipe falhar, a cena fica com Ken Burns — o vídeo nunca trava.
import { readFileSync, writeFileSync, renameSync, unlinkSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { lerJson } from './dados.js';
import { ehStoryboard, lerVersoes } from './roteiro.js';
import { acharImagemCena, acharClipeCena, lerRoteiro } from './storyboard.js';
import { gerarVideo } from './gemini.js';
import { precoClipe, arredondar } from './custos.js';
import { desenharClipeSimulado } from './imagens.js';
import { executarFila } from './fila.js';
import { criarLog } from './log.js';
import { ffmpeg } from './exec.js';
import { estadoComfy, enviarImagem, executarWorkflow, baixarSaida, apagarDoComfy, SUBPASTA_UPLOAD } from './provedores/comfy/cliente.js';
import { workflowVideo } from './provedores/comfy/workflows.js';
import { registrarTempo } from './tempos.js';

export const PROVEDORES_VIDEO = ['local', 'flow_manual', 'api', 'kenburns'];
export const MODOS = PROVEDORES_VIDEO; // compatibilidade

/** Provedor de vídeo efetivo (simulado desenha clipes falsos). */
export const provedorVideo = (cfg, simulado = false) => (simulado ? 'simulado' : cfg.provedores?.video ?? 'local');

/**
 * Quais cenas viram clipe: "todas" | "gancho" | "nenhuma" — sempre pelo provedor
 * CONFIGURADO (no modo simulado, a simulação imita o provedor real).
 */
export function cenasAnimadas(cfg) {
  const p = cfg.provedores?.video ?? 'local';
  if (p === 'local') return cfg.comfy.video.cenas_animadas === 'gancho' ? 'gancho' : 'todas';
  if (p === 'api') return cfg.video_ia.modo === 'completo' ? 'todas' : 'gancho';
  return 'nenhuma';
}

/** O provedor configurado gera clipes sozinho? (flow_manual e kenburns não; o simulado imita o real) */
export const geraClipes = (cfg) => ['local', 'api'].includes(cfg.provedores?.video ?? 'local');
/** compatibilidade com o código antigo */
export const usaClipesIA = (modo) => modo === 'equilibrado' || modo === 'completo' || modo === 'local' || modo === 'api';

/** Números das imagens que viram clipe. */
export function clipesNecessarios(roteiro, quais) {
  if (!ehStoryboard(roteiro) || quais === 'nenhuma') return [];
  const nums = new Set();
  for (const v of lerVersoes(roteiro)) {
    for (const c of quais === 'gancho' ? v.cenas.slice(0, 1) : v.cenas) if (c.imagem != null) nums.add(Number(c.imagem));
  }
  return [...nums].sort((a, b) => a - b);
}

/** Clipes que ainda faltam (só conta os que já têm a imagem para animar). */
export function clipesFaltando(pasta, cfg, roteiro = lerRoteiro(pasta), simulado = false) {
  const quais = typeof cfg === 'string' ? cfg : cenasAnimadas(cfg); // aceita "todas"/"gancho"
  return clipesNecessarios(roteiro, quais).filter((n) => !acharClipeCena(pasta, n));
}

/** Prompt do clipe (inglês): o movimento da cena + o contexto visual + regras fixas. */
export function montarPromptMovimento(item, roteiro = {}) {
  const movimento = String(item.prompt_movimento ?? item.prompt_video ?? '').trim() || 'slow subtle push-in';
  const produto = String(roteiro.produto_en ?? '').trim() || 'the product';
  const cena = String(item.prompt_imagem ?? '').trim();
  return [
    `${movimento.replace(/\.?$/, '.')}`,
    cena ? `Scene: ${cena.replace(/\.?$/, '.')}` : null,
    `Realistic smartphone footage of the ${produto}; it keeps exactly the same shape, colors and logo the whole time.`,
    'Natural, smooth, continuous motion. No cuts, no text, no captions, nobody talking to the camera.',
  ].filter(Boolean).join(' ');
}

/** Remove o áudio do clipe (a narração e a música são nossas). */
async function semAudio(bruto, destino) {
  const tmp = `${destino}.tmp.mp4`;
  await ffmpeg(['-i', bruto, '-an', '-c:v', 'copy', '-movflags', '+faststart', tmp]);
  renameSync(tmp, destino);
}

/**
 * Gera os clipes que faltam de UM produto.
 * Retorna { gerados, falhas: [texto], semOrcamento, indisponivel, usd }.
 */
export async function gerarClipesProduto({ pasta, cfg, orcamento, simulado = false, aoLinha = () => {} }) {
  const nome = path.basename(pasta);
  const log = criarLog(nome);
  const out = { gerados: 0, falhas: [], semOrcamento: false, indisponivel: false, usd: 0 };
  const provedor = provedorVideo(cfg, simulado);
  if (!geraClipes(cfg)) return out;
  const roteiro = lerRoteiro(pasta);
  const faltam = clipesFaltando(pasta, cfg, roteiro, simulado).filter((n) => acharImagemCena(pasta, n));
  if (!faltam.length) return out;
  const pastaClipes = path.join(pasta, 'clipes');
  mkdirSync(pastaClipes, { recursive: true });

  if (provedor === 'local') {
    const st = await estadoComfy(cfg);
    if (!st.online) {
      out.indisponivel = true;
      out.falhas.push(`ComfyUI ${st.erro ?? 'indisponível'} — cenas com Ken Burns`);
      return out;
    }
    const v = cfg.comfy.video;
    const [largura, altura] = v.resolucoes[v.qualidade] ?? v.resolucoes.padrao;
    aoLinha(`${nome}: ${faltam.length} clipe(s) no ComfyUI (${largura}x${altura}, ${v.duracao_seg}s)`);
    for (const n of faltam) {
      const imagem = acharImagemCena(pasta, n);
      const destino = path.join(pastaClipes, `cena${n}.mp4`);
      const bruto = path.join(pastaClipes, `cena${n}.bruto.mp4`);
      const nomeUpload = `${nome}_cena${n}${path.extname(imagem)}`;
      try {
        const enviada = await enviarImagem(cfg, imagem, nomeUpload);
        const { workflow, seed, no_saida } = workflowVideo({
          imagem: enviada, prompt: montarPromptMovimento(roteiro.storyboard[n - 1], roteiro),
          largura, altura, duracao: v.duracao_seg, fps: v.fps,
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
        log.info(`Clipe local: cena${n}.mp4 (${r.segundos}s, seed ${seed})`);
      } catch (e) {
        if (existsSync(bruto)) unlinkSync(bruto);
        out.falhas.push(`cena${n}: ${e.message} — fica com Ken Burns`);
        log.aviso(`Clipe local cena${n} falhou: ${e.message} (a cena fica com Ken Burns)`);
      } finally {
        apagarDoComfy(cfg, { filename: nomeUpload, subfolder: SUBPASTA_UPLOAD, type: 'input' });
      }
    }
    return out;
  }

  // ---- API paga (Omni Flash) ou simulado ----
  const va = cfg.video_ia;
  // simulado custa o que o provedor real custaria (GPU local = zero)
  const preco = provedor === 'simulado' && cfg.provedores?.video !== 'api' ? 0 : precoClipe(cfg);
  aoLinha(`${nome}: ${faltam.length} clipe(s) de IA${provedor === 'simulado' ? ' (simulado)' : ''}`);
  await executarFila(faltam, va.paralelo, async (n) => {
    if (!orcamento.reservar(preco)) {
      out.semOrcamento = true;
      out.falhas.push(`cena${n}: limite diário de gasto — fica com Ken Burns`);
      return;
    }
    const imagem = acharImagemCena(pasta, n);
    const destino = path.join(pastaClipes, `cena${n}.mp4`);
    try {
      if (provedor === 'simulado') {
        await desenharClipeSimulado(destino, { imagem, segundos: cfg.comfy.video.duracao_seg });
      } else {
        const ext = path.extname(imagem).toLowerCase();
        const mime = ext === '.jpg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
        const r = await gerarVideo({
          modelo: va.modelo,
          prompt: montarPromptMovimento(roteiro.storyboard[n - 1], roteiro),
          imagem: { mime, base64: readFileSync(imagem).toString('base64') },
          segundos: va.duracao_seg,
          resolucao: va.resolucao,
          timeoutMin: va.timeout_min,
        });
        const bruto = `${destino}.bruto.mp4`;
        writeFileSync(bruto, r.dados);
        await semAudio(bruto, destino);
        unlinkSync(bruto);
      }
      orcamento.confirmar({ usd: preco, produto: nome, tipo: 'video', detalhe: `cena${n} ${provedor === 'simulado' ? 'simulado' : `${va.modelo} ${va.resolucao} ${va.duracao_seg}s`}` });
      out.gerados++;
      out.usd += preco;
      log.info(`Clipe IA: cena${n}.mp4 gerado`);
    } catch (e) {
      orcamento.cancelar(preco);
      out.falhas.push(`cena${n}: ${e.message} — fica com Ken Burns`);
      log.aviso(`Clipe IA cena${n} falhou: ${e.message} (a cena fica com Ken Burns)`);
    }
  });
  out.usd = arredondar(out.usd);
  return out;
}

/** Produto simulado (foto falsa)? Nunca usa provedor pago nem a GPU. */
export const produtoSimulado = (pasta) => !!lerJson(path.join(pasta, 'produto.json'))?.simulado;
