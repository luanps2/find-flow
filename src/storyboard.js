// STORYBOARD: gera as 6 imagens 9:16 de cada produto no ComfyUI local (Qwen Image 2.1),
// SEMPRE com a foto real do produto como referência (produto fiel).
//   storyboard/cena1.png … cena6.png (+ variações cena1_v2.png…) + storyboard/prancha.jpg
// Sem ComfyUI (ou se a imagem falhar): não gera — o vídeo usa as fotos do produto (Ken Burns).
// Modo teste: imagens de mentira desenhadas na hora (sem GPU).
// Imagens que já existem não são geradas de novo.
import { existsSync, readdirSync, writeFileSync, mkdirSync, unlinkSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { lerJson } from './dados.js';
import { ehStoryboard, lerVersoes } from './roteiro.js';
import { EXT_IMAGEM, atualizarStatus, atualizarMaterial } from './status.js';
import { prepararReferencia, desenharCenaTeste, gerarPrancha } from './imagens.js';
import { criarLog } from './log.js';
import { estadoComfy, enviarImagem, executarWorkflow, baixarSaida, apagarDoComfy, SUBPASTA_UPLOAD } from './provedores/comfy/cliente.js';
import { workflowImagem } from './provedores/comfy/workflows.js';
import { registrarTempo } from './tempos.js';
import { referenciaFolha } from './modelos.js';

export const PASTA = 'storyboard';
export const ARQ_PRANCHA = path.join('storyboard', 'prancha.jpg');
const ARQ_PRANCHA_ANTIGA = 'storyboard.jpg';

// ------------------------------------------------------------------ arquivos
export function acharImagemCena(pastaProduto, n) {
  for (const ext of ['.png', '.jpg', '.webp']) {
    const arq = path.join(pastaProduto, PASTA, `cena${n}${ext}`);
    if (existsSync(arq)) return arq;
  }
  return null;
}

/** Clipe da cena: clipes/cenaN.mp4 (feito pelo ComfyUI). storyboard/cenaN.mp4 = versão antiga. */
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

/** Fotos de referência reduzidas (cache em storyboard/_ref/) → [caminho]. */
export async function prepararReferencias(pastaProduto, cfg) {
  const max = Math.max(1, Number(cfg.comfy.imagem.max_referencias) || 2);
  const fotos = fotosDoProduto(pastaProduto).slice(0, max);
  const pastaRef = path.join(pastaProduto, PASTA, '_ref');
  mkdirSync(pastaRef, { recursive: true });
  const refs = [];
  for (const [i, f] of fotos.entries()) {
    const destino = path.join(pastaRef, `ref${i + 1}.jpg`);
    if (!existsSync(destino) || statSync(destino).mtimeMs < statSync(f).mtimeMs) await prepararReferencia(f, destino);
    refs.push(destino);
  }
  return refs;
}

/** Cena-mestre do roteiro (define o ambiente; é gerada primeiro e vira referência das outras). */
export function cenaMestre(roteiro) {
  const m = Number(roteiro?.cena_mestre);
  const total = roteiro?.storyboard?.length ?? 0;
  return Number.isInteger(m) && m >= 1 && m <= total ? m : 1;
}

/**
 * Prompt da imagem (inglês, formato de instrução do Qwen Image Edit) — skill findflow-storyboard:
 * a cena + estado do produto + pessoa da folha (image_N) + mesmo ambiente da cena-mestre (image_N) + realismo e física.
 * refs: { produto: 1, detalhe: n|null, folha: n|null, mestre: n|null } (números das imagens enviadas).
 */
export function montarPrompt(item, roteiro = {}, refs = {}) {
  const r = typeof refs === 'object' && refs ? refs : {};
  if (refs?.fotoExtra) r.detalhe = 2; // compatibilidade (chamada antiga)
  const produto = String(roteiro.produto_en ?? '').trim() || 'product';
  const logo = String(roteiro.texto_logo ?? '').trim();
  const cena = String(item.prompt_imagem ?? '').trim().replace(/\.?$/, '.');
  const estado = String(item.estado_produto ?? '').trim();
  const formato = roteiro.formato;
  const perfil = String(roteiro.perfil_en ?? '').trim();
  const pessoa = [];
  if (formato === 'pessoa') {
    pessoa.push(r.folha
      ? `The person in the photo is exactly the model from image ${r.folha}: same face, hair, skin tone and body (ignore the labels and the layout of image ${r.folha}).`
      : perfil ? `The person in the photo is ${perfil}, the same person in every shot.` : null);
  } else if (formato === 'ugc_pov') {
    pessoa.push(r.folha
      ? `First-person point of view: only the hands and forearms of the person from image ${r.folha} appear (same skin tone and nails), no face.`
      : `First-person point of view: only the hands and forearms appear${perfil ? ` (${perfil})` : ''}, no face.`);
  }
  return [
    `Place the ${produto} from image 1 into a new vertical photorealistic smartphone photo: ${cena}`,
    estado ? `The product in this shot: ${estado.replace(/\.?$/, '.')}` : null,
    ...pessoa,
    // a cena-mestre vale só para o AMBIENTE: no teste real ela "puxou" o enquadramento e a ação (cenas quase iguais)
    r.mestre ? `Use image ${r.mestre} ONLY as reference for the room, furniture, decoration and lighting${r.folha && formato !== 'produto' ? ' (and the same person)' : ''}. Do NOT copy its camera angle, framing, hands, objects in hand or action: this shot must look clearly different from image ${r.mestre}, following the description above.` : null,
    `Keep the product exactly identical to image 1: same shape, colors, ${logo ? `logo "${logo}", ` : 'logo, '}textures, details and proportions. Do not add, remove or redesign any part of the product.`,
    r.detalhe ? `Image ${r.detalhe} is a close-up of the same product: use it only as reference for the logo and fine details.` : null,
    'Natural light, real lived-in place, subtle natural imperfections; realistic scale and physics: nothing floating, no duplicated parts, plausible hand contact, coherent shadows and reflections.',
    'Any person must be a generic anonymous adult, never a real or famous person.',
    'Single photo, no text, no captions, no watermark, no price tags. Keep the top and bottom of the frame free of important details.',
  ].filter(Boolean).join(' ');
}

/** A imagem da cena foi gerada de novo: a escolha antiga do juiz não vale mais. */
function esquecerEscolha(pasta, n) {
  const arq = path.join(pasta, PASTA, 'juiz.json');
  const j = lerJson(arq);
  if (j?.cenas?.[n]) {
    delete j.cenas[n];
    writeFileSync(arq, `${JSON.stringify(j, null, 2)}\n`, 'utf8');
  }
}

/** Registra a seed de cada imagem gerada (storyboard/seeds.json). */
function registrarSeed(pastaProduto, arquivo, dados) {
  const arq = path.join(pastaProduto, PASTA, 'seeds.json');
  const atual = lerJson(arq) ?? {};
  atual[path.basename(arquivo)] = { ...dados, quando: new Date().toISOString() };
  writeFileSync(arq, JSON.stringify(atual, null, 2) + '\n', 'utf8');
}

/** Texto da tela da v1 para cada imagem (rótulo da prancha). */
function rotulosPorImagem(roteiro) {
  const v1 = lerVersoes(roteiro)[0];
  const rotulos = {};
  for (const c of v1?.cenas ?? []) if (c.imagem != null && !rotulos[c.imagem]) rotulos[c.imagem] = c.texto_tela ?? '';
  return rotulos;
}

/** Legenda de cada imagem na prancha: a legenda_cena (roteiro antigo: o texto da tela da v1). */
function legendasPrancha(roteiro) {
  const rotulos = rotulosPorImagem(roteiro);
  return Object.fromEntries(roteiro.storyboard.map((item, i) => [i + 1, String(item.legenda_cena ?? '').trim() || rotulos[i + 1] || '']));
}

/** Recria a prancha storyboard/prancha.jpg com as imagens existentes. */
export async function atualizarPrancha(pastaProduto, roteiro = lerRoteiro(pastaProduto)) {
  if (!ehStoryboard(roteiro)) return null;
  const rotulos = legendasPrancha(roteiro);
  const nums = roteiro.storyboard.map((_, i) => i + 1).filter((n) => acharImagemCena(pastaProduto, n));
  if (!nums.length) return null;
  const saida = path.join(pastaProduto, ARQ_PRANCHA);
  await gerarPrancha(saida, nums.map((n) => acharImagemCena(pastaProduto, n)), nums.map((n) => rotulos[n] ?? ''), nums);
  const antiga = path.join(pastaProduto, ARQ_PRANCHA_ANTIGA);
  if (existsSync(antiga)) unlinkSync(antiga);
  return saida;
}

// ------------------------------------------------------------------ geração
/**
 * Gera as imagens que faltam de UM produto.
 * - Sem foto real em fotos/: não gera (a foto é obrigatória como referência).
 * - teste = true: desenha imagens de mentira (sem GPU, em segundos).
 * Retorna { geradas, falhas: [texto], semFoto, indisponivel }.
 */
export async function gerarImagensProduto({ pasta, cfg, teste = false, somente = null, aoLinha = () => {}, julgarMestre = null }) {
  const nome = path.basename(pasta);
  const log = criarLog(nome);
  const roteiro = lerRoteiro(pasta);
  const out = { geradas: 0, falhas: [], semFoto: false, indisponivel: false };
  if (!ehStoryboard(roteiro)) return out;
  const faltam = (somente ?? imagensFaltando(pasta, roteiro)).filter((n) => n >= 1 && n <= roteiro.storyboard.length);
  if (!faltam.length) return out;

  const refs = await prepararReferencias(pasta, cfg);
  if (!refs.length) {
    out.semFoto = true;
    out.falhas.push('sem foto do produto em fotos/ (a foto real é obrigatória como referência)');
    atualizarStatus(pasta, { storyboard: { estado: 'sem foto' } });
    return out;
  }

  if (teste) {
    aoLinha(`${nome}: desenhando ${faltam.length} imagem(ns) de teste`);
    const variacoes = Math.max(1, Math.min(3, Number(cfg.comfy.imagem.variacoes_por_cena) || 1));
    for (const n of faltam) {
      try {
        await desenharCenaTeste(path.join(pasta, PASTA, `cena${n}.png`), { foto: refs[0], numero: n });
        for (let v = 2; v <= variacoes; v++) await desenharCenaTeste(path.join(pasta, PASTA, `cena${n}_v${v}.png`), { foto: refs[0], numero: n });
        out.geradas++;
      } catch (e) {
        out.falhas.push(`cena${n}: ${e.message}`);
      }
    }
  } else {
    Object.assign(out, await gerarImagensLocal({ pasta, cfg, roteiro, faltam, refs, aoLinha, log, julgarMestre }));
  }
  await finalizarProduto(pasta, roteiro);
  return out;
}

/**
 * Imagens pelo ComfyUI local (Qwen Image 2.1). A fila da GPU é única; cada imagem tem até 2 tentativas
 * (no cliente). Ordem (Etapa R): a CENA-MESTRE primeiro (2 variações → o juiz escolhe), depois as outras com
 * a mestre como referência do ambiente. Com pessoa, a folha de modelo do perfil vai junto.
 * Sem ComfyUI: não gera (o vídeo usa as fotos).
 */
async function gerarImagensLocal({ pasta, cfg, roteiro, faltam, refs, aoLinha, log, julgarMestre = null }) {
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
  const enviados = [];
  const enviar = async (arq, nomeUp) => { const v = await enviarImagem(cfg, arq, nomeUp); enviados.push(nomeUp); return v; };
  // referências: foto principal (image_1), folha de modelo (com pessoa), close de detalhe (se houver)
  const fotoPrincipal = await enviar(refs[0], `${nome}_ref1.jpg`);
  const comPessoa = roteiro.formato === 'pessoa' || roteiro.formato === 'ugc_pov';
  const arqFolha = comPessoa && roteiro.folha ? await referenciaFolha(cfg, roteiro.folha) : null;
  const folha = arqFolha ? await enviar(arqFolha, `${nome}_folha.jpg`) : null;
  const detalhe = refs[1] ? await enviar(refs[1], `${nome}_ref2.jpg`) : null;
  if (roteiro.folha && comPessoa && !arqFolha) log.aviso(`Folha de modelo "${roteiro.folha}" não encontrada — a pessoa segue só o perfil em texto`);
  const m = cenaMestre(roteiro);
  aoLinha(`${nome}: gerando ${faltam.length} imagem(ns) no ComfyUI (${largura}x${altura}${variacoes > 1 ? `, ${variacoes} variações` : ''}; cena-mestre ${m}${folha ? `, folha ${roteiro.folha}` : ''})`);

  const gerarCena = async (n, mestre) => {
    const item = roteiro.storyboard[n - 1];
    const fotos = [fotoPrincipal];
    const idx = { produto: 1, folha: null, mestre: null, detalhe: null };
    if (folha) { fotos.push(folha); idx.folha = fotos.length; }
    if (mestre) { fotos.push(mestre); idx.mestre = fotos.length; }
    if (detalhe && fotos.length < 4) { fotos.push(detalhe); idx.detalhe = fotos.length; }
    const prompt = montarPrompt(item, roteiro, idx);
    for (let v = 1; v <= variacoes; v++) {
      const destino = path.join(pasta, PASTA, v === 1 ? `cena${n}.png` : `cena${n}_v${v}.png`);
      if (existsSync(destino)) continue;
      try {
        const { workflow, seed, no_saida } = workflowImagem({ fotos, prompt, largura, altura });
        const r = await executarWorkflow(cfg, workflow, { tipo: 'imagem', aoLinha });
        const saida = r.saidas.find((x) => x.no === no_saida) ?? r.saidas[0];
        if (!saida) throw new Error('o ComfyUI não devolveu a imagem');
        mkdirSync(path.dirname(destino), { recursive: true });
        await baixarSaida(cfg, saida, destino);
        apagarDoComfy(cfg, saida);
        registrarSeed(pasta, destino, { seed, largura, altura, segundos: r.segundos, referencias: { folha: idx.folha ? roteiro.folha : null, mestre: idx.mestre ? m : null } });
        registrarTempo('imagem', r.segundos, { largura, altura });
        if (v === 1) { out.geradas++; esquecerEscolha(pasta, n); }
        log.info(`Storyboard: ${path.basename(destino)} (${r.segundos}s, seed ${seed})`);
      } catch (e) {
        out.falhas.push(`cena${n}${v > 1 ? ` variação ${v}` : ''}: ${e.message} — usando a foto do produto`);
        log.aviso(`Storyboard cena${n}: ${e.message}`);
        if (v === 1) break; // sem a principal, não adianta tentar as variações
      }
    }
  };

  // 1) cena-mestre (sem referência de ambiente) → o juiz escolhe a melhor variação antes das outras cenas
  if (faltam.includes(m)) {
    await gerarCena(m, null);
    if (julgarMestre && variacoesCena(pasta, m).length) {
      try { await julgarMestre(m); } catch (e) { log.aviso(`Juiz da cena-mestre: ${e.message} — fica a variação 1`); }
    }
  }
  // 2) as outras, com a mestre como referência do mesmo ambiente (reduzida para poupar a GPU)
  let mestre = null;
  const arqMestre = acharImagemCena(pasta, m);
  if (arqMestre) {
    const refMestre = path.join(pasta, PASTA, '_ref', 'mestre.jpg');
    await prepararReferencia(arqMestre, refMestre, 1024);
    mestre = await enviar(refMestre, `${nome}_mestre.jpg`);
  }
  for (const n of faltam.filter((x) => x !== m)) await gerarCena(n, mestre);
  for (const up of enviados) apagarDoComfy(cfg, { filename: up, subfolder: SUBPASTA_UPLOAD, type: 'input' });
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

// ------------------------------------------------------------------ painel
/**
 * Gera de novo UMA imagem (e apaga o clipe feito com a antiga). Se a geração falhar,
 * a imagem antiga volta — nunca fica sem imagem por causa de um "Refazer".
 */
export async function refazerImagem({ pasta, n, cfg, teste = false }) {
  if (!fotosDoProduto(pasta).length) throw new Error('Sem foto do produto em fotos/ (a foto real é a referência).');
  const img = acharImagemCena(pasta, n);
  const reserva = img ? `${img}.anterior` : null;
  if (img) renameSync(img, reserva);
  const r = await gerarImagensProduto({ pasta, cfg, teste, somente: [n] });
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
  const juiz = lerJson(path.join(pasta, PASTA, 'juiz.json'));
  const juizVideo = lerJson(path.join(pasta, 'clipes', 'juiz_video.json'));
  const mestre = cenaMestre(roteiro);
  return {
    existe: true,
    // decisão criativa do roteiro (formato do vídeo, pessoa, folha de modelo, duração, voz usada)
    decisao: {
      formato: roteiro.formato ?? null,
      formato_motivo: roteiro.formato_motivo ?? '',
      publico: roteiro.publico ?? '',
      perfil: roteiro.perfil_pt ?? '',
      folha: roteiro.formato !== 'produto' ? roteiro.folha ?? null : null,
      duracao_seg: roteiro.duracao_seg ?? null,
      duracao_motivo: roteiro.duracao_motivo ?? '',
      nicho: roteiro.nicho ?? null,
      cena_mestre: mestre,
      vozes: (roteiro.versoes ?? []).map((v, i) => ({ id: v.id ?? `v${i + 1}`, voz: v.voz_usada ?? null })),
    },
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
        legenda_cena: item.legenda_cena ?? '',
        juiz: juiz?.cenas?.[n] ? { variacao: juiz.cenas[n].variacao, motivo: juiz.cenas[n].motivo } : null,
        juiz_video: juizVideo?.cenas?.[n] ? { ok: juizVideo.cenas[n].ok, problema: juizVideo.cenas[n].problema, final: juizVideo.cenas[n].final, rodada: juizVideo.cenas[n].rodada } : null,
        mestre: n === mestre,
        imagem: img ? path.basename(img) : null,
        variacoes: variacoesCena(pasta, n),
        clipe: clipe ? path.basename(clipe) : null,
        clipe_pasta: clipe ? path.basename(path.dirname(clipe)) : null,
      };
    }),
  };
}

/** Produto do Modo teste (foto de exemplo)? Nunca usa a GPU. */
export const produtoDeTeste = (pasta) => {
  const p = lerJson(path.join(pasta, 'produto.json'));
  return !!(p?.teste || p?.simulado);
};
