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
import { ffmpeg } from './exec.js';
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

/** Cena-mestre do roteiro: a que descreve o ambiente (a placa de ambiente é o cômodo dela, vazio). */
export function cenaMestre(roteiro) {
  const m = Number(roteiro?.cena_mestre);
  const total = roteiro?.storyboard?.length ?? 0;
  return Number.isInteger(m) && m >= 1 && m <= total ? m : 1;
}

/** Ajustes por cena decididos pela esteira (ex.: { "3": "sem_espelho" } depois de 2 reflexos impossíveis). */
export const lerAjustes = (pasta) => lerJson(path.join(pasta, PASTA, 'ajustes.json')) ?? {};
export function gravarAjuste(pasta, n, ajuste) {
  const atual = lerAjustes(pasta);
  atual[n] = ajuste;
  writeFileSync(path.join(pasta, PASTA, 'ajustes.json'), `${JSON.stringify(atual, null, 2)}
`, 'utf8');
}

/** Apaga a imagem e as variações de uma cena (para gerar de novo). */
export function apagarCena(pasta, n) {
  const dir = path.join(pasta, PASTA);
  if (!existsSync(dir)) return;
  const re = new RegExp('^cena' + n + '(_v[0-9]+)?[.](png|jpg|webp)$', 'i');
  for (const x of readdirSync(dir).filter((y) => re.test(y))) unlinkSync(path.join(dir, x));
}

/** Placa de ambiente: o cômodo vazio, referência de todas as cenas (storyboard/ambiente.png). */
export const ARQ_AMBIENTE = 'ambiente.png';

/**
 * Prompt NEGATIVO da placa: o produto e o que não pode aparecer no cômodo vazio (o nome do produto vai SÓ aqui —
 * no prompt positivo, "NO robot vacuum" fez o Qwen desenhar um robô; teste de 2026-12-01).
 */
export function negativoAmbiente(roteiro = {}) {
  const produto = String(roteiro.produto_en ?? '').trim();
  return [produto, 'robot vacuum, appliance, gadget, device, product on the floor, person, people, hands, pet'].filter(Boolean).join(', ');
}

/** Tela neutra lisa (image_1 da placa de ambiente: o workflow do Qwen é de edição e exige uma imagem de entrada). */
export async function telaNeutra(pasta) {
  const arq = path.join(pasta, PASTA, '_ref', 'tela_neutra.png');
  if (!existsSync(arq)) {
    mkdirSync(path.dirname(arq), { recursive: true });
    await ffmpeg(['-f', 'lavfi', '-i', 'color=c=0xD9D6D0:s=1024x1792', '-frames:v', '1', arq]);
  }
  return arq;
}

/**
 * Prompt da placa de ambiente: o cômodo da cena-mestre (ou "ambiente_en" do roteiro) em plano aberto, VAZIO —
 * sem pessoas, mãos nem o produto (o produto da image_1 só diz que tipo de lugar combina; não aparece).
 */
export function promptAmbiente(roteiro = {}) {
  const sb = roteiro.storyboard?.[cenaMestre(roteiro) - 1] ?? {};
  const desc = String(roteiro.ambiente_en ?? '').trim() || String(sb.prompt_imagem ?? '').trim();
  return [
    `Create a new vertical photorealistic smartphone photo of an EMPTY place: a wide establishing shot of the room where this scene happens: ${desc.replace(/\.?$/, '.')}`,
    `Show ONLY the room itself (walls, floor, furniture, decoration, windows) with natural light, real lived-in look, subtle natural imperfections.`,
    'The floor and every surface are clear and bare: only the furniture and decoration described above.',
    'Image 1 is only a blank neutral canvas: ignore it completely and create the room from this description.',
  ].join(' ');
}

function gravarJuizAmbiente(pasta, dados) {
  const arq = path.join(pasta, PASTA, 'ambiente.json');
  const atual = lerJson(arq) ?? { tentativas: [] };
  atual.tentativas.push({ ...dados, quando: new Date().toISOString() });
  writeFileSync(arq, `${JSON.stringify(atual, null, 2)}\n`, 'utf8');
}

/**
 * Prompt da imagem (inglês, formato de instrução do Qwen Image Edit) — skill findflow-storyboard:
 * a cena + estado do produto + pessoa da folha (image_N) + o cômodo da placa de ambiente (image_N) + realismo e física.
 * refs: { produto: 1, detalhe: n|null, folha: n|null, ambiente: n|null } (números das imagens enviadas).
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
  const figurino = String(roteiro.figurino_en ?? '').trim();
  if (formato === 'pessoa') {
    pessoa.push(r.folha
      ? `The person in the photo is exactly the model from image ${r.folha}: same face, hair, skin tone and body (ignore the labels and the layout of image ${r.folha}).`
      : perfil ? `The person in the photo is ${perfil}, the same person in every shot.` : null);
    // figurino fixo: a roupa completa é a mesma em todas as cenas (no teste a modelo trocou o jeans por um short branco)
    if (figurino) pessoa.push(`Outfit, identical in every shot: ${figurino.replace(/\.?$/, '.')} Do not change any piece of clothing, shoes or accessories.`);
  } else if (formato === 'ugc_pov') {
    pessoa.push(r.folha
      ? `First-person point of view: only the hands and forearms of the person from image ${r.folha} appear (same skin tone and nails), no face.`
      : `First-person point of view: only the hands and forearms appear${perfil ? ` (${perfil})` : ''}, no face.`);
    // mãos só com ação e contato real; senão fora do quadro (no teste ficaram "pairando" na base do quadro)
    pessoa.push('Hands appear ONLY if they are doing the action described, with real contact (holding, pressing, pushing). If the shot has no hand action, keep the hands completely out of frame: never hovering, floating or resting idle at the edge of the frame.');
    if (figurino) pessoa.push(`Sleeves and clothing visible on the arms: ${figurino.replace(/\.?$/, '.')}`);
  }
  return [
    `Place the ${produto} from image 1 into a new vertical photorealistic smartphone photo: ${cena}`,
    estado ? `The product in this shot: ${estado.replace(/\.?$/, '.')}` : null,
    ...pessoa,
    // placa de ambiente (o cômodo vazio): mesmo lugar em todas as cenas, sem copiar enquadramento nem pose
    r.ambiente ? `Image ${r.ambiente} shows the empty room where this happens: keep the same room, furniture, decoration and lighting, but compose this shot freely as described above (its own camera angle, framing and action).` : null,
    `Keep the product exactly identical to image 1: same shape, colors, ${logo ? `logo "${logo}", ` : 'logo, '}textures, details and proportions. Do not add, remove or redesign any part of the product.`,
    r.detalhe ? `Image ${r.detalhe} is a close-up of the same product: use it only as reference for the logo and fine details.` : null,
    item.sem_espelho ? 'There is NO mirror and no reflective surface in this shot: frame it differently, without any mirror.' : null,
    // C2: cena em que a pessoa FALA (boca sincronizada) precisa de rosto grande — "medium shot" sozinho virou joelhos
    // para cima no teste de 2026-12-01 (rosto com 9% da altura) e a fala não entrou
    item.close_forte
      // gancho que saiu aberto demais (decisão de 2026-12-02: regerar até 2x com close mais forte)
      ? 'Framing: tight head-and-shoulders close-up, the face fills the upper half of the frame, eyes and mouth large and sharp, looking straight into the camera; the product visible on the shoulders and chest. NOT a full-body or knees-up shot.'
      : formato === 'pessoa' && ['gancho', 'prova'].includes(item.papel)
        ? 'Framing: medium close-up from the chest up, the face large and sharp in the upper third of the frame, looking into the camera, mouth relaxed and visible; the product still clearly visible on the body.'
        : null,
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
export async function gerarImagensProduto({ pasta, cfg, teste = false, somente = null, aoLinha = () => {}, julgarAmbiente = null }) {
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
    Object.assign(out, await gerarImagensLocal({ pasta, cfg, roteiro, faltam, refs, aoLinha, log, julgarAmbiente }));
  }
  await finalizarProduto(pasta, roteiro);
  return out;
}

/**
 * Imagens pelo ComfyUI local (Qwen Image 2.1). A fila da GPU é única; cada imagem tem até 2 tentativas
 * (no cliente). Ordem (Parte A2): primeiro a PLACA DE AMBIENTE — o cômodo da cena-mestre VAZIO (sem pessoa, mãos
 * nem produto), conferida pelo Claude e refeita 1 vez se não ficou vazia —, depois as 6 cenas com a placa como
 * referência do ambiente (image_3). Assim as cenas mantêm o mesmo cômodo sem copiar pose, objetos ou enquadramento
 * (com a cena-mestre como referência, no teste real, várias cenas saíram quase iguais).
 * Com pessoa, a folha de modelo do perfil vai junto (image_2). Sem ComfyUI: não gera (o vídeo usa as fotos).
 */
async function gerarImagensLocal({ pasta, cfg, roteiro, faltam, refs, aoLinha, log, julgarAmbiente = null }) {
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
  aoLinha(`${nome}: gerando ${faltam.length} imagem(ns) no ComfyUI (${largura}x${altura}${variacoes > 1 ? `, ${variacoes} variações` : ''}; placa de ambiente${folha ? `, folha ${roteiro.folha}` : ''})`);

  const gerarUma = async ({ fotos, prompt, destino, ref, negativoExtra = null }) => {
    const { workflow, seed, no_saida } = workflowImagem({ fotos, prompt, largura, altura, negativoExtra });
    const r = await executarWorkflow(cfg, workflow, { tipo: 'imagem', aoLinha });
    const saida = r.saidas.find((x) => x.no === no_saida) ?? r.saidas[0];
    if (!saida) throw new Error('o ComfyUI não devolveu a imagem');
    mkdirSync(path.dirname(destino), { recursive: true });
    await baixarSaida(cfg, saida, destino);
    apagarDoComfy(cfg, saida);
    registrarSeed(pasta, destino, { seed, largura, altura, segundos: r.segundos, referencias: ref });
    registrarTempo('imagem', r.segundos, { largura, altura });
    log.info(`Storyboard: ${path.basename(destino)} (${r.segundos}s, seed ${seed})`);
  };

  // 1) placa de ambiente (só se ainda faltar alguma cena): gera → o Claude confere se ficou vazia → refaz 1 vez
  let ambiente = null;
  const arqAmbiente = path.join(pasta, PASTA, ARQ_AMBIENTE);
  if (faltam.length) {
    let tentativa = 0;
    while (!existsSync(arqAmbiente) && tentativa < 2) {
      tentativa++;
      try {
        // sem a foto do produto (ela fazia o Qwen pôr o produto no cômodo "vazio": placa do robô recusada 2× em 2026-12-01)
        const tela = await enviar(await telaNeutra(pasta), `${nome}_tela.png`);
        await gerarUma({ fotos: [tela], prompt: promptAmbiente(roteiro), destino: arqAmbiente, ref: { ambiente: true, sem_produto: true }, negativoExtra: negativoAmbiente(roteiro) });
      } catch (e) {
        log.aviso(`Placa de ambiente: ${e.message}`);
        break;
      }
      if (julgarAmbiente && existsSync(arqAmbiente)) {
        const j = await julgarAmbiente(arqAmbiente).catch((e) => ({ vazia: true, motivo: `juiz falhou (${e.message}) — fica a placa` }));
        gravarJuizAmbiente(pasta, { ...j, tentativa });
        if (!j.vazia) {
          log.aviso(`Placa de ambiente não ficou vazia (${j.motivo})${tentativa < 2 ? ' — gerando de novo' : ' — as cenas seguem sem a placa'}`);
          renameSync(arqAmbiente, path.join(pasta, PASTA, `ambiente.recusada${tentativa}.png`));
        }
      }
    }
    if (existsSync(arqAmbiente)) {
      const refAmb = path.join(pasta, PASTA, '_ref', 'ambiente.jpg');
      await prepararReferencia(arqAmbiente, refAmb, 1024);
      ambiente = await enviar(refAmb, `${nome}_ambiente.jpg`);
    }
  }

  // 2) as cenas, com a placa como referência do mesmo cômodo
  for (const n of faltam) {
    const item = roteiro.storyboard[n - 1];
    const fotos = [fotoPrincipal];
    const idx = { produto: 1, folha: null, ambiente: null, detalhe: null };
    if (folha) { fotos.push(folha); idx.folha = fotos.length; }
    if (ambiente) { fotos.push(ambiente); idx.ambiente = fotos.length; }
    if (detalhe && fotos.length < 4) { fotos.push(detalhe); idx.detalhe = fotos.length; }
    const ajuste = lerAjustes(pasta)[n];
    const prompt = montarPrompt({ ...item, sem_espelho: ajuste === 'sem_espelho', close_forte: ajuste === 'close_forte' }, roteiro, idx);
    for (let v = 1; v <= variacoes; v++) {
      const destino = path.join(pasta, PASTA, v === 1 ? `cena${n}.png` : `cena${n}_v${v}.png`);
      if (existsSync(destino)) continue;
      try {
        await gerarUma({ fotos, prompt, destino, ref: { folha: idx.folha ? roteiro.folha : null, ambiente: !!idx.ambiente } });
        if (v === 1) { out.geradas++; esquecerEscolha(pasta, n); }
      } catch (e) {
        out.falhas.push(`cena${n}${v > 1 ? ` variação ${v}` : ''}: ${e.message} — usando a foto do produto`);
        log.aviso(`Storyboard cena${n}: ${e.message}`);
        if (v === 1) break; // sem a principal, não adianta tentar as variações
      }
    }
  }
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
  const quadroFinal = lerJson(path.join(pasta, 'clipes', 'quadro_final.json')) ?? {};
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
      ambiente: existsSync(path.join(pasta, PASTA, ARQ_AMBIENTE)) ? ARQ_AMBIENTE : null,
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
        juiz_video: juizVideo?.cenas?.[n] ? { ok: juizVideo.cenas[n].ok, nota: juizVideo.cenas[n].nota ?? null, problema: juizVideo.cenas[n].problema, final: juizVideo.cenas[n].final, rodada: juizVideo.cenas[n].rodada } : null,
        // C1: clipe feito do quadro inicial ao final (opção manual) + folha de 8 quadros para conferir
        quadro_final: quadroFinal[n] && clipe ? {
          mudanca: quadroFinal[n].mudanca,
          folha: existsSync(path.join(pasta, PASTA, `cena${n}_fim_quadros.jpg`)) ? `cena${n}_fim_quadros.jpg` : null,
        } : null,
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
