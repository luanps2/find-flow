// REVISÃO AUTOMÁTICA dos vídeos montados (skill findflow-edicao, seção 10 / editor 18):
//   1) técnica, local: H.264 High 1080x1920 30 fps bt709 ≤ 70 MB; −14 LUFS e pico ≤ −1 dBTP; áudio = vídeo;
//      primeiro quadro não preto;
//   2) o Claude revisa a FOLHA DE CONTATO de cada versão — UMA chamada por produto (todas as versões juntas):
//      títulos legíveis e em português correto, emoji ligado ao produto, nada sobre o card, título cobrindo o produto,
//      quadro preto ou "fantasma", produto diferente entre as cenas.
// Erro conhecido (texto do título, emoji, posição do título) → a correção vai para o roteiro e a versão é exportada
// de novo (uma vez). O resultado fica em revisao.json, na pasta do produto.
import { statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { executar, infoVideo } from './exec.js';
import { perguntarClaude } from './claude.js';
import { lerJson } from './dados.js';

/** Checagem técnica de um vídeo final. Retorna { ok, problemas, medidas }. */
export async function checagemTecnica(video, { duracaoEsperada = null } = {}) {
  const problemas = [];
  const info = await infoVideo(video);
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  if (!v || v.codec_name !== 'h264') problemas.push('vídeo não é H.264');
  if (v && !/high/i.test(v.profile ?? '')) problemas.push(`perfil ${v.profile} (esperado High)`);
  if (v && (v.width !== 1080 || v.height !== 1920)) problemas.push(`resolução ${v.width}x${v.height}`);
  if (v && v.r_frame_rate !== '30/1') problemas.push(`fps ${v.r_frame_rate}`);
  if (v && v.color_primaries && v.color_primaries !== 'bt709') problemas.push(`cor ${v.color_primaries} (esperado bt709)`);
  const mb = statSync(video).size / 1048576;
  if (mb > 70) problemas.push(`${mb.toFixed(1)} MB (máx. 70)`);
  const dv = Number(v?.duration ?? info.format?.duration ?? 0);
  const da = Number(a?.duration ?? 0);
  if (!a) problemas.push('sem áudio');
  else if (Math.abs(dv - da) > 0.05) problemas.push(`áudio ${da.toFixed(2)} s × vídeo ${dv.toFixed(2)} s`);
  if (duracaoEsperada && Math.abs(dv - duracaoEsperada) > 0.05) problemas.push(`duração ${dv.toFixed(2)} s (esperado ${duracaoEsperada} s)`);
  const { stderr } = await executar('ffmpeg', ['-hide_banner', '-nostdin', '-i', video, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const I = Number(stderr.match(/I:\s+(-?[\d.]+) LUFS(?![\s\S]*I:\s)/)?.[1] ?? NaN);
  const pico = Number([...stderr.matchAll(/Peak:\s+(-?[\d.]+) dBFS/g)].at(-1)?.[1] ?? NaN);
  if (Number.isFinite(I) && Math.abs(I + 14) > 1) problemas.push(`loudness ${I} LUFS (alvo −14)`);
  if (Number.isFinite(pico) && pico > -1) problemas.push(`pico ${pico} dBFS (máx. −1)`);
  const { stderr: s2 } = await executar('ffmpeg', ['-hide_banner', '-nostdin', '-i', video, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-frames:v', '1', '-f', 'null', '-']);
  const yavg = Number(s2.match(/YAVG=([\d.]+)/)?.[1] ?? NaN);
  if (Number.isFinite(yavg) && yavg < 20) problemas.push('primeiro quadro preto');
  return { ok: !problemas.length, problemas, medidas: { mb: Math.round(mb * 10) / 10, duracao: Math.round(dv * 100) / 100, lufs: I, pico, yavg } };
}

export const CRITERIO_REVISAO = [
  'títulos (texto grande em cima) legíveis e em português correto, sem palavra deformada',
  'emoji do título ligado ao produto (que parte do produto ou do uso ele representa?)',
  'nenhum título ou legenda dentro da faixa vermelha (área do card do produto da Shopee)',
  'título não cobre o produto nem o rosto',
  'sem quadro preto, sem "fantasma" (duas cenas sobrepostas) e sem corte com quadro perdido',
  'o produto é o mesmo em todas as cenas (forma, cor, logo)',
];

export function pedidoRevisao({ folhas, foto, roteiro, versoes }) {
  return [
    'Você é o editor-chefe que revisa vídeos de venda para o Shopee Vídeo antes de postar.',
    `Abra com a ferramenta Read a foto REAL do produto: "${foto}".`,
    'Depois abra a folha de contato de cada versão (4 quadros por segundo; o tempo está no canto; a faixa vermelha embaixo é o card do produto):',
    ...folhas.map((f) => `  - versão ${f.id}: "${f.arquivo}"`),
    'Confira cada item:',
    ...CRITERIO_REVISAO.map((c, i) => `  ${i + 1}. ${c}`),
    '',
    'Títulos e emojis de cada versão (cena: emoji título):',
    ...versoes.map((v) => `  ${v.id}: ${v.cenas.map((c, i) => `${i + 1}: ${c.emoji ?? ''} ${c.texto_tela ?? ''}`).join(' | ')}`),
    `Produto: ${roteiro?.produto_en ?? ''}.`,
    '',
    'Para cada problema que tiver correção simples, proponha a correção: "texto_tela" (até 5 palavras, português correto)',
    'ou "emoji" (1 emoji do produto). A posição do título é automática (foge dos rostos): não proponha posição.',
    'Responda APENAS com JSON, sem texto antes ou depois:',
    '[{"versao":"v1","ok":true,"problemas":[]},{"versao":"v2","ok":false,"problemas":[{"cena":3,"tipo":"emoji","detalhe":"<até 15 palavras>","correcao":{"emoji":"🧹"}}]}]',
  ].join('\n');
}

export function lerRespostaRevisao(texto) {
  const ini = texto.indexOf('[');
  const fim = texto.lastIndexOf(']');
  if (ini < 0 || fim < ini) throw new Error('resposta da revisão sem JSON');
  const out = {};
  for (const r of JSON.parse(texto.slice(ini, fim + 1))) {
    if (!r?.versao) continue;
    out[String(r.versao)] = {
      ok: r.ok !== false,
      problemas: (Array.isArray(r.problemas) ? r.problemas : []).map((p) => ({
        cena: Number(p.cena) || null, tipo: String(p.tipo ?? 'outro'), detalhe: String(p.detalhe ?? '').slice(0, 200),
        correcao: p.correcao && typeof p.correcao === 'object' ? p.correcao : null,
      })),
    };
  }
  return out;
}

/** Correções aplicáveis (texto_tela, emoji, titulo_y) de uma versão → [{ cena, campos }]. */
export function correcoesAplicaveis(revisaoVersao) {
  const out = [];
  for (const p of revisaoVersao?.problemas ?? []) {
    if (!p.cena || !p.correcao) continue;
    const campos = {};
    if (typeof p.correcao.texto_tela === 'string' && p.correcao.texto_tela.trim()) campos.texto_tela = p.correcao.texto_tela.trim().slice(0, 60);
    if (typeof p.correcao.emoji === 'string' && p.correcao.emoji.trim()) campos.emoji = p.correcao.emoji.trim();
    // posição do título: automática (rostos, botão, legenda) — a revisão não muda mais (no teste real, o "desce para
    // y 950" do Claude jogou o título em cima da legenda)
    if (Object.keys(campos).length) out.push({ cena: p.cena, campos });
  }
  return out;
}

/** Aplica as correções no roteiro.json (só na versão/cena apontada). Retorna quantas aplicou. */
export function aplicarCorrecoes(pasta, id, correcoes) {
  const arq = path.join(pasta, 'roteiro.json');
  const r = lerJson(arq);
  const v = r?.versoes?.find((x) => String(x.id) === String(id));
  if (!v) return 0;
  let n = 0;
  for (const { cena, campos } of correcoes) {
    const c = v.cenas?.[cena - 1];
    if (!c) continue;
    Object.assign(c, campos);
    n++;
  }
  if (n) writeFileSync(arq, `${JSON.stringify(r, null, 2)}\n`, 'utf8');
  return n;
}

/**
 * Revisa as versões montadas de UM produto (1 chamada ao Claude). versoes: [{ id, cenas, final, folha, duracao }].
 * Retorna { [id]: { tecnica, claude: { ok, problemas }, correcoes } } e grava revisao.json.
 */
export async function revisarProduto({ pasta, roteiro, versoes, cfg, log, foto, perguntar = perguntarClaude, comClaude = true }) {
  const resultado = {};
  for (const v of versoes) {
    try {
      resultado[v.id] = { tecnica: await checagemTecnica(v.final, { duracaoEsperada: v.duracao }) };
    } catch (e) {
      resultado[v.id] = { tecnica: { ok: false, problemas: [`checagem falhou: ${e.message.split('\n')[0]}`] } };
    }
    // título sobre rosto (Parte A3): posições gravadas pela montagem (titulos.json) × rostos detectados
    const titulos = v.trabalho ? lerJson(path.join(v.trabalho, 'titulos.json')) : null;
    for (const t of Array.isArray(titulos) ? titulos : []) {
      if (t.sobreposicao > 0) resultado[v.id].tecnica.problemas.push(`título sobre o rosto na cena ${t.cena}`);
      if (t.colisao_texto > 0) resultado[v.id].tecnica.problemas.push(`título sobre a legenda ou o botão na cena ${t.cena}`);
    }
    resultado[v.id].tecnica.ok = !resultado[v.id].tecnica.problemas.length;
    if (!resultado[v.id].tecnica.ok) log?.aviso(`[${v.id}] revisão técnica: ${resultado[v.id].tecnica.problemas.join('; ')}`);
  }
  if (comClaude && foto) {
    try {
      const resp = lerRespostaRevisao(await perguntar({
        cfg, pedido: pedidoRevisao({ folhas: versoes.map((v) => ({ id: v.id, arquivo: v.folha })), foto, roteiro, versoes }),
        ferramentas: ['Read'], pastas: [pasta], timeoutMs: 600000,
      }));
      for (const v of versoes) {
        const r = resp[v.id] ?? { ok: true, problemas: [] };
        resultado[v.id].claude = r;
        resultado[v.id].correcoes = correcoesAplicaveis(r);
        if (!r.ok) log?.aviso(`[${v.id}] revisão do Claude: ${r.problemas.map((p) => `cena ${p.cena ?? '?'}: ${p.detalhe}`).join('; ')}`);
      }
    } catch (e) {
      log?.aviso(`Revisão do Claude: ${e.message.split('\n')[0]} — fica só a checagem técnica`);
      for (const v of versoes) resultado[v.id].claude = { ok: null, erro: e.message.split('\n')[0] };
    }
  }
  const anterior = lerJson(path.join(pasta, 'revisao.json')) ?? {};
  writeFileSync(path.join(pasta, 'revisao.json'), `${JSON.stringify({ ...anterior, ...resultado, quando: new Date().toISOString() }, null, 2)}\n`, 'utf8');
  return resultado;
}

