// Cliente da API do Google Gemini (chave GEMINI_API_KEY no .env).
//  - Imagem (Nano Banana): models/<modelo>:generateContent  — com foto de referência
//  - Lote (Batch API, metade do preço): models/<modelo>:batchGenerateContent + batches/<id>
//  - Vídeo (Gemini Omni Flash): /v1beta/interactions  — imagem inicial + texto → mp4
// O Veo 3.1 foi desligado na API do Gemini em 22/10/2026; o Omni Flash é o substituto.
import { chave } from './env.js';
import { esperar } from './dados.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

function cabecalhos() {
  const k = chave('GEMINI_API_KEY');
  if (!k) throw new Error('GEMINI_API_KEY não configurada no .env');
  return { 'x-goog-api-key': k, 'Content-Type': 'application/json' };
}

/** POST/GET com novas tentativas para 429/5xx/rede. Erros 4xx viram mensagens legíveis. */
async function chamar(metodo, caminho, corpo, { timeoutMs = 180000, tentativas = 3 } = {}) {
  let ultimo;
  for (let i = 1; i <= tentativas; i++) {
    try {
      const r = await fetch(`${BASE}/${caminho}`, {
        method: metodo,
        headers: cabecalhos(),
        body: corpo ? JSON.stringify(corpo) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const texto = await r.text();
      let json = null;
      try {
        json = texto ? JSON.parse(texto) : {};
      } catch {
        /* resposta não-JSON */
      }
      if (!r.ok) {
        const msg = json?.error?.message ?? texto.slice(0, 300);
        const e = new Error(`Gemini HTTP ${r.status}: ${msg}`);
        e.status = r.status;
        e.repetir = r.status === 429 || r.status >= 500;
        throw e;
      }
      return json;
    } catch (e) {
      ultimo = e;
      const repetir = e.repetir ?? (e.name === 'TimeoutError' || e.name === 'TypeError');
      if (!repetir || i === tentativas) break;
      await esperar(4000 * i);
    }
  }
  throw ultimo;
}

// ------------------------------------------------------------------ imagem
/**
 * Corpo do generateContent para UMA imagem: fotos de referência + texto.
 * referencias: [{ mime, base64 }]
 */
export function pedidoImagem({ prompt, referencias = [], aspecto = '9:16', tamanho = '1K' }) {
  return {
    contents: [{
      role: 'user',
      parts: [
        ...referencias.map((r) => ({ inline_data: { mime_type: r.mime, data: r.base64 } })),
        { text: prompt },
      ],
    }],
    generationConfig: {
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: aspecto, imageSize: tamanho },
    },
  };
}

/** Extrai a imagem de uma resposta do generateContent → { mime, dados(Buffer), uso } */
export function extrairImagem(resposta) {
  const cand = resposta?.candidates?.[0];
  const partes = cand?.content?.parts ?? [];
  const img = partes.map((p) => p.inlineData ?? p.inline_data).find((d) => d?.data);
  if (!img) {
    const motivo = resposta?.promptFeedback?.blockReason ?? cand?.finishReason ?? 'sem imagem na resposta';
    const textoModelo = partes.map((p) => p.text).filter(Boolean).join(' ').slice(0, 200);
    throw new Error(`Gemini não gerou a imagem (${motivo})${textoModelo ? `: ${textoModelo}` : ''}`);
  }
  return {
    mime: img.mimeType ?? img.mime_type ?? 'image/png',
    dados: Buffer.from(img.data, 'base64'),
    uso: resposta.usageMetadata ?? null,
  };
}

export async function gerarImagem({ modelo, pedido, timeoutSeg = 180 }) {
  const r = await chamar('POST', `models/${modelo}:generateContent`, pedido, { timeoutMs: timeoutSeg * 1000 });
  return extrairImagem(r);
}

// ------------------------------------------------------------------ lote (Batch API)
/** Envia um lote. itens: [{ chave, pedido }]. Retorna o nome do lote ("batches/123"). */
export async function enviarLote({ modelo, itens, nome }) {
  const r = await chamar('POST', `models/${modelo}:batchGenerateContent`, {
    batch: {
      display_name: nome,
      input_config: { requests: { requests: itens.map((it) => ({ request: it.pedido, metadata: { key: it.chave } })) } },
    },
  }, { timeoutMs: 300000 });
  const id = r?.name ?? r?.metadata?.name;
  if (!id) throw new Error('Gemini não devolveu o nome do lote');
  return id;
}

const ESTADOS_FIM = ['JOB_STATE_SUCCEEDED', 'JOB_STATE_FAILED', 'JOB_STATE_CANCELLED', 'JOB_STATE_EXPIRED',
  'BATCH_STATE_SUCCEEDED', 'BATCH_STATE_FAILED', 'BATCH_STATE_CANCELLED', 'BATCH_STATE_EXPIRED'];

/** Consulta o lote → { estado, terminou, resultados: [{ chave, resposta?, erro? }] } */
export async function consultarLote(nomeLote) {
  const r = await chamar('GET', nomeLote, null, { timeoutMs: 120000 });
  const estado = r?.metadata?.state ?? r?.state ?? (r?.done ? 'JOB_STATE_SUCCEEDED' : 'JOB_STATE_RUNNING');
  const terminou = ESTADOS_FIM.includes(estado) || r?.done === true;
  const caixa = r?.response?.inlinedResponses ?? r?.dest?.inlinedResponses ?? r?.metadata?.output?.inlinedResponses ?? null;
  const lista = Array.isArray(caixa) ? caixa : caixa?.inlinedResponses ?? [];
  return {
    estado,
    terminou,
    resultados: lista.map((x) => ({
      chave: x.metadata?.key ?? x.key ?? null,
      resposta: x.response ?? null,
      erro: x.error ? (x.error.message ?? JSON.stringify(x.error)) : null,
    })),
  };
}

/** Espera o lote terminar (consultando a cada `intervaloSeg`) até `maxMin`. */
export async function aguardarLote(nomeLote, { maxMin = 120, intervaloSeg = 30, aoEstado = () => {} } = {}) {
  const limite = Date.now() + maxMin * 60000;
  for (;;) {
    const r = await consultarLote(nomeLote);
    aoEstado(r.estado);
    if (r.terminou) return r;
    if (Date.now() > limite) return { ...r, expirou: true };
    await esperar(intervaloSeg * 1000);
  }
}

// ------------------------------------------------------------------ vídeo (Omni Flash)
/**
 * Clipe image-to-video: a imagem da cena como quadro inicial + o prompt.
 * Retorna { dados(Buffer mp4) }. Síncrono (a resposta traz o vídeo); se vier
 * "em andamento", consulta a interação até terminar.
 */
export async function gerarVideo({ modelo, prompt, imagem, segundos = 4, resolucao = '720p', aspecto = '9:16', timeoutMin = 10 }) {
  const corpo = {
    model: modelo,
    input: [
      { type: 'image', mime_type: imagem.mime, data: imagem.base64 },
      { type: 'text', text: prompt },
    ],
    response_format: { type: 'video', aspect_ratio: aspecto, resolution: resolucao, duration: `${Math.round(segundos)}s` },
  };
  let r = await chamar('POST', 'interactions', corpo, { timeoutMs: timeoutMin * 60000, tentativas: 2 });
  const limite = Date.now() + timeoutMin * 60000;
  while (!acharVideo(r) && r?.id && ['in_progress', 'queued', 'running', 'pending'].includes(String(r.status).toLowerCase())) {
    if (Date.now() > limite) throw new Error('tempo esgotado esperando o vídeo');
    await esperar(10000);
    r = await chamar('GET', `interactions/${r.id}`, null, { timeoutMs: 120000 });
  }
  const v = acharVideo(r);
  if (!v) throw new Error(`Gemini não gerou o vídeo (status ${r?.status ?? '?'})`);
  return { dados: Buffer.from(v, 'base64') };
}

function acharVideo(r) {
  if (r?.output_video?.data) return r.output_video.data;
  for (const passo of r?.steps ?? []) {
    if (passo.type !== 'model_output') continue;
    const v = (passo.content ?? []).find((c) => c.type === 'video' && c.data);
    if (v) return v.data;
  }
  return null;
}
