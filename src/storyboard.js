// STORYBOARD: gera as 6 imagens 9:16 de cada produto, SEMPRE com a foto real do
// produto como referência (produto fiel). Provedores (config.json → provedores.imagem):
//   local   ComfyUI na sua GPU (Qwen Image 2.1) — sem custo por imagem
//   gemini  API do Google (Nano Banana) — pago, com lote barato
//   fotos   não gera: o vídeo usa as fotos do produto
//   storyboard/cena1.png … cena6.png (+ variações cena1_v2.png…) + storyboard/prancha.jpg
// Imagens que já existem não são geradas de novo.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, unlinkSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { lerJson } from './dados.js';
import { ehStoryboard, lerVersoes } from './roteiro.js';
import { EXT_IMAGEM, atualizarStatus, atualizarMaterial } from './status.js';
import { pedidoImagem, gerarImagem, extrairImagem, enviarLote, aguardarLote } from './gemini.js';
import { precoImagem, arredondar } from './custos.js';
import { prepararReferencia, desenharCenaSimulada, gerarPrancha } from './imagens.js';
import { executarFila } from './fila.js';
import { criarLog } from './log.js';
import { estadoComfy, enviarImagem, executarWorkflow, baixarSaida, apagarDoComfy, SUBPASTA_UPLOAD } from './provedores/comfy/cliente.js';
import { workflowImagem } from './provedores/comfy/workflows.js';
import { registrarTempo } from './tempos.js';

export const PASTA = 'storyboard';
export const ARQ_PRANCHA = path.join('storyboard', 'prancha.jpg');
const ARQ_PRANCHA_ANTIGA = 'storyboard.jpg';
export const PROVEDORES_IMAGEM = ['local', 'gemini', 'fotos'];

/** Provedor de imagem efetivo (simulado sempre desenha imagens falsas). */
export const provedorImagem = (cfg, simulado = false) => (simulado ? 'simulado' : cfg.provedores?.imagem ?? 'local');
const EXT_SAIDA = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
const LIMITE_LOTE_BYTES = 15 * 1024 * 1024; // a API aceita até 20 MB por lote "inline"

// ------------------------------------------------------------------ arquivos
export function acharImagemCena(pastaProduto, n) {
  for (const ext of ['.png', '.jpg', '.webp']) {
    const arq = path.join(pastaProduto, PASTA, `cena${n}${ext}`);
    if (existsSync(arq)) return arq;
  }
  return null;
}

/** Clipe da cena: clipes/cenaN.mp4 (local, Flow ou API). storyboard/cenaN.mp4 = versão antiga. */
export function acharClipeCena(pastaProduto, n) {
  for (const arq of [path.join(pastaProduto, 'clipes', `cena${n}.mp4`), path.join(pastaProduto, PASTA, `cena${n}.mp4`)]) {
    if (existsSync(arq)) return arq;
  }
  return null;
}

/** Variações extras de uma cena (cenaN_v2.png…), em ordem. */
export function variacoesCena(pastaProduto, n) {
  const pasta = path.join(pastaProduto, PASTA);
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta)
    .filter((x) => new RegExp(`^cena${n}_v\\d+\\.(png|jpg|webp)$`, 'i').test(x))
    .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

/** Torna a variação escolhida a imagem principal da cena (troca os arquivos de lugar). */
export function escolherVariacao(pastaProduto, n, arquivoVariacao) {
  const pasta = path.join(pastaProduto, PASTA);
  const variacao = path.join(pasta, path.basename(arquivoVariacao));
  if (!variacoesCena(pastaProduto, n).includes(path.basename(variacao))) throw new Error('Variação não encontrada');
  const principal = acharImagemCena(pastaProduto, n);
  const tmp = path.join(pasta, `_troca_${Date.now()}${path.extname(variacao)}`);
  renameSync(variacao, tmp);
  if (principal) renameSync(principal, variacao);
  renameSync(tmp, path.join(pasta, `cena${n}${path.extname(variacao)}`));
  // o clipe era da imagem antiga: some, para ser refeito com a nova
  const clipe = path.join(pastaProduto, 'clipes', `cena${n}.mp4`);
  if (existsSync(clipe)) unlinkSync(clipe);
}

export function lerRoteiro(pastaProduto) {
  return lerJson(path.join(pastaProduto, 'roteiro.json'));
}

/** Números das imagens do storyboard que ainda não existem. */
export function imagensFaltando(pastaProduto, roteiro = lerRoteiro(pastaProduto)) {
  if (!ehStoryboard(roteiro)) return [];
  return roteiro.storyboard.map((_, i) => i + 1).filter((n) => !acharImagemCena(pastaProduto, n));
}

/** Fotos reais do produto (fotos/), em ordem. */
export function fotosDoProduto(pastaProduto) {
  const pasta = path.join(pastaProduto, 'fotos');
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta)
    .filter((n) => EXT_IMAGEM.has(path.extname(n).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
    .map((n) => path.join(pasta, n));
}

/** Fotos de referência reduzidas (cache em storyboard/_ref/) → [{ mime, base64, arquivo }] */
export async function prepararReferencias(pastaProduto, cfg) {
  const fotos = fotosDoProduto(pastaProduto).slice(0, cfg.imagem_ia.max_referencias);
  const pastaRef = path.join(pastaProduto, PASTA, '_ref');
  mkdirSync(pastaRef, { recursive: true });
  const refs = [];
  for (const [i, f] of fotos.entries()) {
    const destino = path.join(pastaRef, `ref${i + 1}.jpg`);
    if (!existsSync(destino) || statSync(destino).mtimeMs < statSync(f).mtimeMs) await prepararReferencia(f, destino);
    refs.push({ mime: 'image/jpeg', base64: readFileSync(destino).toString('base64'), arquivo: destino });
  }
  return refs;
}

/**
 * Prompt da imagem (em inglês, formato de instrução — vale para o Qwen local e para o Gemini):
 * a cena do roteiro + regras fixas (produto idêntico à foto, pessoas genéricas, sem texto).
 */
export function montarPrompt(item, roteiro = {}, { fotoExtra = false } = {}) {
  const produto = String(roteiro.produto_en ?? '').trim() || 'product';
  const logo = String(roteiro.texto_logo ?? '').trim();
  const cena = String(item.prompt_imagem ?? '').trim().replace(/\.?$/, '.');
  return [
    `Place the ${produto} from image 1 into a new vertical realistic smartphone photo: ${cena}`,
    `Keep the product exactly identical to image 1: same shape, colors, ${logo ? `logo "${logo}", ` : 'logo, '}textures, details and proportions. Do not add, remove or redesign any part of the product.`,
    fotoExtra ? 'Image 2 is a close-up of the same product: use it only as reference for the logo and fine details.' : null,
    'Any person must be a generic anonymous adult, never a real or famous person.',
    'Single photo, no text, no captions, no watermark, no price tags. Keep the top and bottom of the frame free of important details.',
  ].filter(Boolean).join(' ');
}

/** Registra a seed / provedor de cada imagem gerada (storyboard/seeds.json). */
function registrarSeed(pastaProduto, arquivo, dados) {
  const arq = path.join(pastaProduto, PASTA, 'seeds.json');
  const atual = lerJson(arq) ?? {};
  atual[path.basename(arquivo)] = { ...dados, quando: new Date().toISOString() };
  writeFileSync(arq, JSON.stringify(atual, null, 2) + '\n', 'utf8');
}

function gravarImagem(pastaProduto, n, { mime, dados }) {
  const pasta = path.join(pastaProduto, PASTA);
  mkdirSync(pasta, { recursive: true });
  const ext = EXT_SAIDA[mime] ?? '.png';
  const destino = path.join(pasta, `cena${n}${ext}`);
  const tmp = `${destino}.tmp`;
  writeFileSync(tmp, dados);
  renameSync(tmp, destino);
  return destino;
}

/** Texto da tela da v1 para cada imagem (rótulo da prancha / imagem simulada). */
function rotulosPorImagem(roteiro) {
  const v1 = lerVersoes(roteiro)[0];
  const rotulos = {};
  for (const c of v1?.cenas ?? []) if (c.imagem != null && !rotulos[c.imagem]) rotulos[c.imagem] = c.texto_tela ?? '';
  return rotulos;
}

/** Recria a prancha storyboard/prancha.jpg com as imagens existentes. */
export async function atualizarPrancha(pastaProduto, roteiro = lerRoteiro(pastaProduto)) {
  if (!ehStoryboard(roteiro)) return null;
  const rotulos = rotulosPorImagem(roteiro);
  const nums = roteiro.storyboard.map((_, i) => i + 1).filter((n) => acharImagemCena(pastaProduto, n));
  if (!nums.length) return null;
  const saida = path.join(pastaProduto, ARQ_PRANCHA);
  await gerarPrancha(saida, nums.map((n) => acharImagemCena(pastaProduto, n)), nums.map((n) => rotulos[n] ?? ''));
  const antiga = path.join(pastaProduto, ARQ_PRANCHA_ANTIGA);
  if (existsSync(antiga)) unlinkSync(antiga);
  return saida;
}

// ------------------------------------------------------------------ geração (na hora)
/**
 * Gera as imagens que faltam de UM produto, na hora (sem lote).
 * - Sem foto real em fotos/: não gera (a foto é obrigatória como referência).
 * - Reserva no orçamento o produto inteiro; se não couber, não gera nada
 *   (o vídeo sai com as fotos reais, no modo econômico).
 * Retorna { geradas, falhas: [texto], semOrcamento, semFoto, usd }.
 */
export async function gerarImagensProduto({ pasta, cfg, orcamento, simulado = false, somente = null, aoLinha = () => {} }) {
  const nome = path.basename(pasta);
  const log = criarLog(nome);
  const roteiro = lerRoteiro(pasta);
  const out = { geradas: 0, falhas: [], semOrcamento: false, semFoto: false, indisponivel: false, usd: 0 };
  if (!ehStoryboard(roteiro)) return out;
  const faltam = (somente ?? imagensFaltando(pasta, roteiro)).filter((n) => n >= 1 && n <= roteiro.storyboard.length);
  if (!faltam.length) return out;
  const provedor = provedorImagem(cfg, simulado);
  if (provedor === 'fotos') {
    atualizarStatus(pasta, { storyboard: { estado: 'usando as fotos do produto' } });
    return out;
  }

  const refs = await prepararReferencias(pasta, cfg);
  if (!refs.length) {
    out.semFoto = true;
    out.falhas.push('sem foto do produto em fotos/ (a foto real é obrigatória como referência)');
    atualizarStatus(pasta, { storyboard: { estado: 'sem foto' } });
    return out;
  }
  if (provedor === 'local') {
    const r = await gerarImagensLocal({ pasta, cfg, roteiro, faltam, refs, aoLinha, log });
    await finalizarProduto(pasta, roteiro);
    return { ...out, ...r };
  }
  // simulado custa o que o provedor real custaria (GPU local = zero)
  const preco = simulado && cfg.provedores?.imagem !== 'gemini' ? 0 : precoImagem(cfg);
  const total = preco * faltam.length;
  if (!orcamento.reservar(total)) {
    out.semOrcamento = true;
    log.aviso(`Limite diário de gasto atingido: imagens não geradas (o vídeo sai com as fotos reais)`);
    atualizarStatus(pasta, { storyboard: { estado: 'limite de gasto' }, economico_por_limite: true });
    return out;
  }
  aoLinha(`${nome}: gerando ${faltam.length} imagem(ns)${simulado ? ' (simulado)' : ''}`);

  await executarFila(faltam, cfg.imagem_ia.paralelo, async (n) => {
    const item = roteiro.storyboard[n - 1];
    try {
      if (simulado) {
        await desenharCenaSimulada(path.join(pasta, PASTA, `cena${n}.png`), { foto: refs[0].arquivo, numero: n });
      } else {
        const img = await gerarImagem({
          modelo: cfg.imagem_ia.modelo,
          pedido: pedidoImagem({ prompt: montarPrompt(item, roteiro, { fotoExtra: refs.length > 1 }), referencias: refs, tamanho: cfg.imagem_ia.tamanho }),
          timeoutSeg: cfg.imagem_ia.timeout_seg,
        });
        gravarImagem(pasta, n, img);
      }
      orcamento.confirmar({ usd: preco, produto: nome, tipo: 'imagem', detalhe: `cena${n} ${cfg.imagem_ia.modelo} ${cfg.imagem_ia.tamanho}` });
      out.geradas++;
      out.usd += preco;
      log.info(`Storyboard: cena${n} gerada`);
    } catch (e) {
      orcamento.cancelar(preco);
      out.falhas.push(`cena${n}: ${e.message}`);
      log.aviso(`Storyboard cena${n}: ${e.message}`);
    }
  });
  await finalizarProduto(pasta, roteiro);
  out.usd = arredondar(out.usd);
  return out;
}

/**
 * Imagens pelo ComfyUI local (Qwen Image 2.1). A fila da GPU é única; cada imagem
 * tem até 2 tentativas (no cliente). Sem ComfyUI: não gera (o vídeo usa as fotos).
 */
async function gerarImagensLocal({ pasta, cfg, roteiro, faltam, refs, aoLinha, log }) {
  const nome = path.basename(pasta);
  const out = { geradas: 0, falhas: [], indisponivel: false };
  const st = await estadoComfy(cfg);
  if (!st.online) {
    out.indisponivel = true;
    out.falhas.push(`ComfyUI ${st.erro ?? 'indisponível'} — usando as fotos do produto`);
    atualizarStatus(pasta, { storyboard: { estado: 'ComfyUI indisponível: usando as fotos' } });
    return out;
  }
  const c = cfg.comfy.imagem;
  const [largura, altura] = c.resolucoes[c.qualidade] ?? c.resolucoes.padrao;
  const variacoes = Math.max(1, Math.min(3, Number(c.variacoes_por_cena) || 1));
  // até 2 fotos de referência: a principal (image_1) e, se houver, um close de logo/detalhe (image_2)
  const enviadas = [];
  for (const [i, r] of refs.slice(0, 2).entries()) enviadas.push(await enviarImagem(cfg, r.arquivo, `${nome}_ref${i + 1}.jpg`));
  aoLinha(`${nome}: gerando ${faltam.length} imagem(ns) no ComfyUI (${largura}x${altura}${variacoes > 1 ? `, ${variacoes} variações` : ''})`);

  for (const n of faltam) {
    const item = roteiro.storyboard[n - 1];
    const prompt = montarPrompt(item, roteiro, { fotoExtra: enviadas.length > 1 });
    for (let v = 1; v <= variacoes; v++) {
      const destino = path.join(pasta, PASTA, v === 1 ? `cena${n}.png` : `cena${n}_v${v}.png`);
      if (existsSync(destino)) continue;
      try {
        const { workflow, seed, no_saida } = workflowImagem({ fotos: enviadas, prompt, largura, altura });
        const r = await executarWorkflow(cfg, workflow, { tipo: 'imagem', aoLinha });
        const saida = r.saidas.find((x) => x.no === no_saida) ?? r.saidas[0];
        if (!saida) throw new Error('o ComfyUI não devolveu a imagem');
        mkdirSync(path.dirname(destino), { recursive: true });
        await baixarSaida(cfg, saida, destino);
        apagarDoComfy(cfg, saida);
        registrarSeed(pasta, destino, { provedor: 'local', seed, largura, altura, segundos: r.segundos });
        registrarTempo('imagem', r.segundos, { largura, altura });
        if (v === 1) out.geradas++;
        log.info(`Storyboard local: ${path.basename(destino)} (${r.segundos}s, seed ${seed})`);
      } catch (e) {
        out.falhas.push(`cena${n}${v > 1 ? ` variação ${v}` : ''}: ${e.message} — usando a foto do produto`);
        log.aviso(`Storyboard local cena${n}: ${e.message}`);
        if (v === 1) break; // sem a principal, não adianta tentar as variações
      }
    }
  }
  enviadas.forEach((_, i) => apagarDoComfy(cfg, { filename: `${nome}_ref${i + 1}.jpg`, subfolder: SUBPASTA_UPLOAD, type: 'input' }));
  return out;
}

async function finalizarProduto(pasta, roteiro) {
  try {
    await atualizarPrancha(pasta, roteiro);
  } catch (e) {
    criarLog(path.basename(pasta)).aviso(`Prancha: ${e.message.split('\n')[0]}`);
  }
  const faltam = imagensFaltando(pasta, roteiro);
  atualizarStatus(pasta, { storyboard: { estado: faltam.length ? `faltam ${faltam.length}` : 'pronto', faltando: faltam } });
  atualizarMaterial(pasta);
}

// ------------------------------------------------------------------ geração em lote (Batch API)
/**
 * Gera as imagens de VÁRIOS produtos num lote da Batch API (metade do preço).
 * Espera até `batch_espera_max_min`; o que não voltar a tempo (ou falhar) fica
 * faltando e é gerado na hora pela etapa seguinte.
 * Retorna { geradas, produtos: { pasta: { geradas, falhas } }, semOrcamento: [pasta], expirou }.
 */
export async function gerarImagensEmLote({ pastas, cfg, orcamento, dia, aoLinha = () => {} }) {
  const log = criarLog('storyboard');
  const preco = precoImagem(cfg, { lote: true });
  const itens = [];
  const porChave = new Map();
  const out = { geradas: 0, produtos: {}, semOrcamento: [], expirou: false };

  for (const pasta of pastas) {
    const roteiro = lerRoteiro(pasta);
    const faltam = imagensFaltando(pasta, roteiro);
    if (!faltam.length) continue;
    const refs = await prepararReferencias(pasta, cfg);
    if (!refs.length) continue; // a etapa "na hora" registra a falta de foto
    if (!orcamento.reservar(preco * faltam.length)) {
      out.semOrcamento.push(pasta);
      atualizarStatus(pasta, { storyboard: { estado: 'limite de gasto' }, economico_por_limite: true });
      continue;
    }
    for (const n of faltam) {
      const chave = `${path.basename(pasta)}|${n}`;
      const pedido = pedidoImagem({ prompt: montarPrompt(roteiro.storyboard[n - 1], roteiro, { fotoExtra: refs.length > 1 }), referencias: refs, tamanho: cfg.imagem_ia.tamanho });
      itens.push({ chave, pedido, bytes: JSON.stringify(pedido).length });
      porChave.set(chave, { pasta, n });
    }
    out.produtos[pasta] = { geradas: 0, falhas: [] };
  }
  if (!itens.length) return out;

  // divide em lotes de até ~15 MB
  const lotes = [];
  let atual = [];
  let tamanho = 0;
  for (const it of itens) {
    if (atual.length && tamanho + it.bytes > LIMITE_LOTE_BYTES) {
      lotes.push(atual);
      atual = [];
      tamanho = 0;
    }
    atual.push(it);
    tamanho += it.bytes;
  }
  if (atual.length) lotes.push(atual);

  const pendentes = new Set(itens.map((i) => i.chave));
  try {
    const nomes = [];
    for (const [i, lote] of lotes.entries()) {
      const nome = await enviarLote({ modelo: cfg.imagem_ia.modelo, itens: lote, nome: `findflow-${dia}-${i + 1}` });
      nomes.push(nome);
      aoLinha(`Lote ${i + 1}/${lotes.length} enviado (${lote.length} imagens): ${nome}`);
    }
    for (const nome of nomes) {
      const r = await aguardarLote(nome, {
        maxMin: cfg.imagem_ia.batch_espera_max_min,
        aoEstado: (estado) => aoLinha(`Lote ${nome}: ${estado.replace(/^(JOB|BATCH)_STATE_/, '').toLowerCase()}`),
      });
      if (r.expirou) out.expirou = true;
      for (const res of r.resultados) {
        const alvo = porChave.get(res.chave);
        if (!alvo) continue;
        try {
          if (res.erro) throw new Error(res.erro);
          gravarImagem(alvo.pasta, alvo.n, extrairImagem(res.resposta));
          pendentes.delete(res.chave);
          out.geradas++;
          out.produtos[alvo.pasta].geradas++;
          orcamento.confirmar({ usd: preco, produto: path.basename(alvo.pasta), tipo: 'imagem', detalhe: `cena${alvo.n} lote ${cfg.imagem_ia.modelo}` });
        } catch (e) {
          out.produtos[alvo.pasta].falhas.push(`cena${alvo.n}: ${e.message}`);
        }
      }
    }
  } catch (e) {
    log.aviso(`Lote falhou (${e.message}) — as imagens serão geradas na hora`);
  }
  // o que não voltou: libera a reserva (será gerado na hora, ao preço normal)
  for (const chave of pendentes) orcamento.cancelar(preco);
  for (const pasta of Object.keys(out.produtos)) await finalizarProduto(pasta, lerRoteiro(pasta));
  return out;
}

// ------------------------------------------------------------------ painel
/**
 * Gera de novo UMA imagem (e apaga o clipe feito com a antiga). Se a geração falhar,
 * a imagem antiga volta — nunca fica sem imagem por causa de um "Refazer".
 */
export async function refazerImagem({ pasta, n, cfg, orcamento, simulado = false }) {
  const provedor = provedorImagem(cfg, simulado);
  if (provedor === 'fotos') throw new Error('O provedor de imagem está em "fotos" (não gera imagens). Mude em Configurações.');
  if (provedor === 'gemini' && orcamento.restante() < precoImagem(cfg)) throw new Error('Limite diário de gasto atingido — aumente em Configurações para refazer a imagem.');
  if (!fotosDoProduto(pasta).length) throw new Error('Sem foto do produto em fotos/ (a foto real é a referência).');
  const img = acharImagemCena(pasta, n);
  const reserva = img ? `${img}.anterior` : null;
  if (img) renameSync(img, reserva);
  const r = await gerarImagensProduto({ pasta, cfg, orcamento, simulado, somente: [n] });
  if (acharImagemCena(pasta, n)) {
    if (reserva) unlinkSync(reserva);
    for (const clipe of [path.join(pasta, 'clipes', `cena${n}.mp4`), path.join(pasta, PASTA, `cena${n}.mp4`)]) if (existsSync(clipe)) unlinkSync(clipe);
  } else if (reserva) {
    renameSync(reserva, img);
    await atualizarPrancha(pasta);
  }
  return r;
}

/** Situação do storyboard para as telas. */
export function estadoStoryboard(pasta) {
  const roteiro = lerRoteiro(pasta);
  if (!ehStoryboard(roteiro)) return { existe: false, cenas: [] };
  const rotulos = rotulosPorImagem(roteiro);
  const st = lerJson(path.join(pasta, 'status.json')) ?? {};
  return {
    existe: true,
    // entregue: vídeos já no HD externo e imagens removidas do SSD (fica a prancha)
    entregue: !!st.entregue,
    prancha: existsSync(path.join(pasta, ARQ_PRANCHA)) ? ARQ_PRANCHA : existsSync(path.join(pasta, ARQ_PRANCHA_ANTIGA)) ? ARQ_PRANCHA_ANTIGA : null,
    cenas: roteiro.storyboard.map((item, i) => {
      const n = i + 1;
      const img = acharImagemCena(pasta, n);
      const clipe = acharClipeCena(pasta, n);
      return {
        n,
        papel: item.papel ?? '',
        prompt: item.prompt_imagem ?? '',
        texto_tela: rotulos[n] ?? '',
        imagem: img ? path.basename(img) : null,
        variacoes: variacoesCena(pasta, n),
        clipe: clipe ? path.basename(clipe) : null,
        clipe_pasta: clipe ? path.basename(path.dirname(clipe)) : null,
      };
    }),
  };
}
