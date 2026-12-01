// MODO PREMIUM (Flow) — Parte C7. Desligado por padrão (config premium.ativo).
// Para os 1–2 melhores produtos do dia, o Claude escreve um prompt completo para o Google Flow (Veo 3.1 Lite, 8 s,
// 9:16), no padrão da skill /story: beats com tempo exato, narração em português do Brasil integrada, produto e
// pessoa travados, bloco final de restrições de realismo. Nunca preço, nunca "link na descrição".
// O usuário gera o vídeo no Flow e solta o mp4 no painel (premium/flow.mp4). A esteira então edita no padrão
// findflow-edicao: corta o vídeo nos beats, usa o áudio do próprio Flow como voz (tempos das palavras pelo
// faster-whisper), títulos, legendas, botão de compra, cor e som → final_premium.mp4 + capa/folha/post.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import path from 'node:path';
import { perguntarClaude } from './claude.js';
import { lerJson } from './dados.js';
import { ARQ_PRANCHA, fotosDoProduto, lerRoteiro } from './storyboard.js';
import { ffmpeg, duracaoMidia } from './exec.js';
import { encontrarValores } from './validacao.js';
import { temposDaFala } from './voz.js';
import { montarEditado } from './edicao/montar.js';
import { gerarPost } from './post.js';
import { criarLog } from './log.js';
import { EMOJIS_GENERICOS, ehEmoji } from './post.js';
import { PRIMEIRA_PESSOA, PROMESSA } from './roteiro.js';

export const PASTA_PREMIUM = 'premium';
export const ARQ_FLOW = path.join(PASTA_PREMIUM, 'flow.json');
export const ARQ_VIDEO_FLOW = path.join(PASTA_PREMIUM, 'flow.mp4');
export const premiumAtivo = (cfg) => !!cfg.premium?.ativo;

/** Os N melhores produtos do dia (pontos da mineração; sem pontos, a ordem das pastas). */
export function escolherPremium(pastas, cfg) {
  const n = Math.max(1, Math.min(2, Number(cfg.premium?.quantidade) || 2));
  const comPontos = pastas.map((p, i) => ({ p, i, pontos: Number(lerJson(path.join(p, 'produto.json'))?.pontos) || null }));
  return comPontos
    .sort((a, b) => (b.pontos ?? -1) - (a.pontos ?? -1) || a.i - b.i)
    .slice(0, n)
    .map((x) => x.p);
}

export function pedidoFlow({ pasta, roteiro, produto, fotos, prancha }) {
  const v1 = roteiro?.versoes?.[0];
  return [
    'Você é diretor de anúncios de produto para Shopee Vídeo. Escreva o PROMPT DE VÍDEO para o Google Flow (Veo 3.1 Lite)',
    'deste produto, no padrão de um storyboard comercial premium, ultra-realista.',
    `Abra com a ferramenta Read as fotos reais do produto: ${fotos.map((f) => `"${f}"`).join(', ')}${prancha ? ` e a prancha do storyboard: "${prancha}"` : ''}.`,
    `Produto: ${produto?.nome ?? ''}. Observações: ${produto?.observacoes ?? ''}.`,
    `Dados confirmados (a ÚNICA prova social permitida): ${[produto?.loja_tipo === 'oficial' ? `loja oficial ${produto?.loja ?? ''}` : null, produto?.nota ? `nota ${produto.nota}` : null, produto?.vendas ? `${produto.vendas} vendas` : null].filter(Boolean).join(', ') || 'nenhum'}.`,
    `No Flow, as imagens de referência serão: image 1 = a foto real do produto${roteiro?.folha && roteiro?.formato !== 'produto' ? '; image 2 = a folha da modelo (a pessoa)' : ' (sem pessoa de referência)'}. Cite-as assim no prompt.`,
    roteiro ? `Decisão criativa já tomada: formato ${roteiro.formato}; ${roteiro.formato_motivo ?? ''}; público: ${roteiro.publico ?? ''}; pessoa: ${roteiro.perfil_en ?? 'nenhuma'}; ambiente: ${roteiro.ambiente_en ?? ''}.` : '',
    v1 ? `Narração aprovada da versão 1 (use como base, condensada): ${v1.cenas.map((c) => c.narracao).join(' ')}` : '',
    '',
    'Regras do prompt (obrigatórias):',
    '- vídeo vertical 9:16 de EXATAMENTE 8 segundos ("8-second vertical 9:16 video"), modelo Veo 3.1 Lite;',
    '- 4 a 6 beats contíguos com intervalos exatos em segundos (0–8), cada um com UMA ação simples e possível, no mesmo cenário;',
    '- filmagem real de celular, luz real, pele/tecidos/materiais reais, física real; câmera simples com poucos movimentos suaves;',
    '- produto travado (idêntico às fotos: cor, forma, tamanho, número de peças, logo); pessoa travada (mesmo rosto, cabelo e roupa);',
    '- narração em português do Brasil, voz natural e comercial sem exagero, falada pela pessoa ou em off, sincronizada com os beats;',
    '  2ª pessoa ("você"), nunca depoimento em 1ª pessoa; fim chamando para o carrinho ("toca no carrinho aqui embaixo");',
    '- PROIBIDO: preço, "R$", valores, "%", desconto em número, "link na descrição/bio", @, site; promessa exagerada; texto na tela;',
    '- termine com: "Ultra-realistic real-world smartphone footage. Show only the actions described above, in the same setting. No extra',
    '  scenes, no extra people or objects, no fantasy or impossible effects, no morphing, no product changes, no deformed hands or faces,',
    '  no on-screen text, captions or logos."',
    '',
    'Para a edição, cada beat também leva um título curto (até 5 palavras, ≠ da fala, sem ponto final) e 1 emoji ligado ao PRODUTO',
    '(proibidos os genéricos 🔥 ✨ 💥 ⭐ 🌟 😍 🤩 👀 💯 ❤️ 🛒 🛍️ 👇 ✅). O último beat (CTA) tem o título "PEGA O SEU NO CARRINHO".',
    'Sem urgência falsa ("garanta já", "últimas unidades", "só hoje").',
    'Responda APENAS com JSON, sem texto antes ou depois:',
    '{"modelo":"Veo 3.1 Lite","duracao_seg":8,"prompt":"<prompt completo em inglês, com as falas em português entre aspas>",',
    ' "beats":[{"ini":0,"fim":1.5,"papel":"gancho","acao":"<pt>","narracao":"<fala pt-BR>","texto_tela":"<título>","emoji":"<1 emoji>"}],',
    ' "legenda_shopee":"<nome do produto + 3 a 5 hashtags>"}',
  ].filter((x) => x !== '').join('\n');
}

/** Lê e confere a resposta (beats contíguos 0→duração, sem preço em lugar nenhum). Lança erro com o motivo. */
export function lerRespostaFlow(texto, cfg) {
  const ini = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (ini < 0 || fim < ini) throw new Error('resposta sem JSON');
  const j = JSON.parse(texto.slice(ini, fim + 1));
  const dur = Number(j.duracao_seg) || 8;
  const beats = (Array.isArray(j.beats) ? j.beats : []).map((b) => ({
    ini: Number(b.ini), fim: Number(b.fim), papel: String(b.papel ?? ''), acao: String(b.acao ?? ''),
    narracao: String(b.narracao ?? '').trim(), texto_tela: String(b.texto_tela ?? '').trim(), emoji: String(b.emoji ?? '').trim(),
  }));
  if (!String(j.prompt ?? '').trim()) throw new Error('sem prompt');
  if (beats.length < 3 || beats.length > 7) throw new Error(`${beats.length} beats (precisa de 4 a 6)`);
  beats.forEach((b, k) => {
    if (!(b.fim > b.ini)) throw new Error(`beat ${k + 1} com tempo inválido`);
    if (k === 0 && b.ini !== 0) throw new Error('o 1º beat não começa em 0');
    if (k > 0 && Math.abs(b.ini - beats[k - 1].fim) > 0.01) throw new Error(`beat ${k + 1} não é contíguo`);
  });
  if (Math.abs(beats.at(-1).fim - dur) > 0.01) throw new Error(`os beats não somam ${dur} s`);
  beats.forEach((b, k) => {
    const e = b.emoji.replace(/\uFE0F/g, '');
    if (!ehEmoji(b.emoji) || EMOJIS_GENERICOS.has(b.emoji) || EMOJIS_GENERICOS.has(e)) throw new Error(`beat ${k + 1}: emoji "${b.emoji}" genérico ou inválido (use um ligado ao produto)`);
    if (PRIMEIRA_PESSOA.test(b.narracao)) throw new Error(`beat ${k + 1}: depoimento em 1ª pessoa`);
    if (PROMESSA.test(b.narracao)) throw new Error(`beat ${k + 1}: promessa exagerada`);
    if (/garant[ae] (já|a sua|o seu)|últimas unidades|só hoje|corre/i.test(`${b.narracao} ${b.texto_tela}`)) throw new Error(`beat ${k + 1}: urgência falsa`);
  });
  if (!/carrinho|aqui embaixo/i.test(`${beats.at(-1).narracao} ${beats.at(-1).texto_tela}`)) throw new Error('o último beat não chama para o carrinho');
  const tudo = [j.prompt, j.legenda_shopee, ...beats.flatMap((b) => [b.narracao, b.texto_tela])].join(' \n ');
  const valores = encontrarValores(tudo, cfg?.bloqueio_valores?.padroes ?? []);
  if (valores.length || /R\$|\d+\s*%|link na (descri|bio)/i.test(tudo)) throw new Error(`preço, % ou link para fora no texto (${valores[0] ?? 'R$/%/link'})`);
  return { modelo: String(j.modelo ?? 'Veo 3.1 Lite'), duracao_seg: dur, prompt: String(j.prompt).trim(), beats, legenda_shopee: String(j.legenda_shopee ?? '').trim() };
}

/** Gera premium/flow.json de UM produto (1 chamada ao Claude + 1 nova tentativa se a resposta vier fora do padrão). */
export async function gerarFlow({ pasta, cfg, perguntar = perguntarClaude }) {
  const roteiro = lerRoteiro(pasta);
  const produto = lerJson(path.join(pasta, 'produto.json'));
  const fotos = fotosDoProduto(pasta).slice(0, 3);
  const prancha = existsSync(path.join(pasta, ARQ_PRANCHA)) ? path.join(pasta, ARQ_PRANCHA) : null;
  const pedido = pedidoFlow({ pasta, roteiro, produto, fotos, prancha });
  let ultimoErro = null;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    const extra = ultimoErro ? `\n\nA resposta anterior foi recusada: ${ultimoErro}. Corrija.` : '';
    const texto = await perguntar({ cfg, pedido: pedido + extra, ferramentas: ['Read'], pastas: [pasta], timeoutMs: 600000 });
    try {
      const flow = lerRespostaFlow(texto, cfg);
      mkdirSync(path.join(pasta, PASTA_PREMIUM), { recursive: true });
      writeFileSync(path.join(pasta, ARQ_FLOW), `${JSON.stringify({ ...flow, gerado_em: new Date().toISOString() }, null, 2)}\n`, 'utf8');
      criarLog(path.basename(pasta)).info(`Premium (Flow): prompt gerado (${flow.beats.length} beats, ${flow.duracao_seg} s)`);
      return flow;
    } catch (e) {
      ultimoErro = e.message;
    }
  }
  throw new Error(`prompt do Flow fora do padrão: ${ultimoErro}`);
}

/** Estado do Premium de um produto (para o painel). */
export function estadoPremium(pasta) {
  const flow = lerJson(path.join(pasta, ARQ_FLOW));
  if (!flow) return null;
  return {
    prompt: flow.prompt, modelo: flow.modelo, duracao_seg: flow.duracao_seg, beats: flow.beats, legenda_shopee: flow.legenda_shopee,
    video: existsSync(path.join(pasta, ARQ_VIDEO_FLOW)),
    final: existsSync(path.join(pasta, 'final_premium.mp4')),
  };
}

/**
 * Plano da montagem a partir dos beats: cada cena = um beat (tempos do Flow), a voz é o áudio do próprio Flow no
 * mesmo lugar (atempo 1), as palavras (faster-whisper) vão para a cena em que caem.
 */
export function planoPremium(beats, palavras, fps = 30) {
  let acumQ = 0;
  const total = beats.at(-1).fim;
  const quadrosTotal = Math.round(total * fps);
  const cenas = beats.map((b, k) => {
    const q = k === beats.length - 1 ? quadrosTotal - acumQ : Math.max(1, Math.round(b.fim * fps) - acumQ);
    const c = { inicio: acumQ / fps, duracao: q / fps, quadros: q, audio: { de: acumQ / fps, ate: (acumQ + q) / fps } };
    acumQ += q;
    return c;
  });
  const cenaDe = (t) => Math.max(0, cenas.findIndex((c) => t >= c.inicio && t < c.inicio + c.duracao));
  return {
    atempo: 1, total: quadrosTotal / fps, quadrosTotal, excedeu: false, cenas,
    palavras: palavras.filter((w) => w.ini < total).map((w) => ({ ini: w.ini, fim: Math.min(w.fim, total), texto: w.texto, cena: cenaDe((w.ini + w.fim) / 2) })),
  };
}

/** Edita o vídeo do Flow (premium/flow.mp4) no padrão findflow-edicao → final_premium.mp4 (+ capa, folha, post). */
export async function montarPremium({ pasta, cfg, log = criarLog(path.basename(pasta)) }) {
  const flow = lerJson(path.join(pasta, ARQ_FLOW));
  const video = path.join(pasta, ARQ_VIDEO_FLOW);
  if (!flow || !existsSync(video)) throw new Error('falta o prompt ou o vídeo do Flow');
  const roteiro = lerRoteiro(pasta) ?? {};
  const produto = lerJson(path.join(pasta, 'produto.json')) ?? {};
  const trabalho = path.join(pasta, '_trabalho', 'premium');
  rmSync(trabalho, { recursive: true, force: true });
  mkdirSync(trabalho, { recursive: true });
  // beats ajustados à duração real do vídeo do Flow
  const dur = await duracaoMidia(video);
  const escala = dur / flow.beats.at(-1).fim;
  const beats = flow.beats.map((b) => ({ ...b, ini: b.ini * escala, fim: b.fim * escala }));
  // voz = áudio do Flow; tempos das palavras pelo faster-whisper
  const wav = path.join(trabalho, 'voz.wav');
  await ffmpeg(['-i', video, '-vn', '-ac', '1', '-ar', '48000', wav]);
  const tempos = await temposDaFala({ wav, texto: beats.map((b) => b.narracao).join(' '), cfg, log });
  const plano = planoPremium(beats, tempos.palavras, cfg.video.fps);
  writeFileSync(path.join(trabalho, 'plano.json'), JSON.stringify(plano, null, 1), 'utf8');
  // cenas = trechos do vídeo do Flow
  const cenas = [];
  for (const [k, b] of beats.entries()) {
    const trecho = path.join(trabalho, `flow_${k + 1}.mp4`);
    await ffmpeg(['-ss', plano.cenas[k].inicio.toFixed(3), '-t', plano.cenas[k].duracao.toFixed(3), '-i', video, '-an', '-c:v', 'libx264', '-crf', '14', '-pix_fmt', 'yuv420p', trecho]);
    cenas.push({ tipo: 'clipe', caminho: trecho, numero: k + 1, papel: b.papel || null, texto_tela: b.texto_tela, emoji: b.emoji, narracao: b.narracao, abertura: k === 0 });
  }
  const tmp = await montarEditado({
    trabalho, cenas, plano, voz: wav, roteiro, produto, musica: null, cfg, log,
    capa: path.join(pasta, 'capa_premium.jpg'), folha: path.join(pasta, 'folha_premium.jpg'),
  });
  const final = path.join(pasta, 'final_premium.mp4');
  rmSync(final, { force: true });
  renameSync(tmp, final);
  gerarPost({ produto, roteiro: { post: roteiro.versoes?.[0]?.post }, arquivo: path.join(pasta, 'post_premium.txt') });
  log.info(`Premium (Flow): final_premium.mp4 (${(await duracaoMidia(final)).toFixed(2)} s)`);
  return final;
}

/** Produtos do dia com Premium (para o painel). */
export function produtosPremium(pastaDia) {
  if (!existsSync(pastaDia)) return [];
  return readdirSync(pastaDia).filter((n) => existsSync(path.join(pastaDia, n, ARQ_FLOW)));
}

