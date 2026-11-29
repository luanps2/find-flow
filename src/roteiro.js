// Leitura e validação do roteiro.json — formato STORYBOARD (o único aceito):
// 6 imagens por produto, compartilhadas pelas versões; cada cena da versão aponta
// para uma imagem ("imagem": 1..6):
//   { "produto_en": "black robot vacuum", "texto_logo": "idali Life",
//     "storyboard": [ { "cena": 1, "papel": "gancho", "prompt_imagem": "...", "prompt_movimento": "...",
//                       "legenda_cena": "O robô aspirador idali Life limpando sozinho" }, ... ],
//     "versoes": [ { "id": "v1", "voz": "...", "cenas": [ { "imagem": 1, "texto_tela": "...", "narracao": "..." }, ... ],
//                    "post": { "emojis": ["🤖", "🧹"], "hashtags": ["#roboaspirador", "#limpeza", "#casa"] } } ] }
import { verificarValores, encontrarValores } from './validacao.js';
import { validarPostRoteiro } from './post.js';

/** Papéis fixos das 6 cenas do storyboard premium (v2, Fase 3). */
export const PAPEIS = ['gancho', 'problema', 'detalhe', 'beneficio', 'prova', 'cta'];
export const MAX_LEGENDA_CENA = 70; // caracteres (cabe em 3 linhas na prancha)

export const PALAVRAS_POR_SEGUNDO = 3.3; // medido com edge-tts pt-BR a +8% (só a fala, 2026-11-28)
const PAUSA_FALA_SEG = 0.26; // silêncio inicial da voz (~0,14 s) + cauda mantida (0,12 s)

/** O roteiro está no formato storyboard? */
export const ehStoryboard = (roteiro) => Array.isArray(roteiro?.storyboard);

/** Normaliza o roteiro em uma lista de versões. Campos de fora valem como padrão. */
export function lerVersoes(roteiro) {
  const base = { ...roteiro };
  delete base.versoes;
  delete base.storyboard;
  const lista = Array.isArray(roteiro.versoes) && roteiro.versoes.length ? roteiro.versoes : [roteiro];
  const multiplas = lista.length > 1;
  return lista.map((v, i) => ({
    ...base,
    ...v,
    // com várias versões, a voz de fora NÃO vale para todas (cada versão varia a voz)
    voz: v.voz ?? (multiplas ? null : base.voz ?? null),
    id: String(v.id ?? `v${i + 1}`).replace(/[^\w-]/g, ''),
    cenas: v.cenas ?? base.cenas ?? [],
  }));
}

/** Estimativa da duração (s) de uma versão, a partir do número de palavras. */
export function estimarDuracao(versao, cfg) {
  return (versao.cenas ?? []).reduce((s, c) => {
    const palavras = String(c.narracao ?? '').split(/\s+/).filter(Boolean).length;
    const fala = palavras ? palavras / PALAVRAS_POR_SEGUNDO + PAUSA_FALA_SEG : cfg.duracao_cena_sem_narracao_seg;
    return s + Math.max(fala + cfg.folga_cena_seg, cfg.duracao_minima_cena_seg);
  }, 0);
}

/**
 * Valida o roteiro. Retorna { erros, avisos } (listas de textos).
 * Erros impedem a montagem; avisos são recomendações (duração, tamanho do texto…).
 */
export function validarRoteiro(roteiro, cfg) {
  const erros = [];
  const avisos = [];
  if (!roteiro || typeof roteiro !== 'object') return { erros: ['roteiro vazio'], avisos };

  const versoes = lerVersoes(roteiro);
  if (versoes.length > 3) avisos.push(`${versoes.length} versões (o recomendado é 2 ou 3)`);
  const ids = new Set();

  // ---------- storyboard (imagens do produto) ----------
  if (!ehStoryboard(roteiro)) {
    return { erros: ['roteiro sem "storyboard" (o formato antigo, com cenas clipe/foto/modelo, não é mais aceito)'], avisos, versoes };
  }
  const totalImagens = roteiro.storyboard.length;
  const esperadas = cfg.storyboard?.cenas ?? 6;
  if (totalImagens !== esperadas) erros.push(`storyboard com ${totalImagens} imagem(ns) (são ${esperadas})`);
  roteiro.storyboard.forEach((img, i) => {
    const n = i + 1;
    if (Number(img.cena ?? n) !== n) avisos.push(`storyboard item ${n}: "cena" deveria ser ${n}`);
    if (!String(img.prompt_imagem ?? '').trim()) erros.push(`storyboard cena ${n}: sem prompt_imagem`);
    if (esperadas === PAPEIS.length && img.papel !== PAPEIS[i]) avisos.push(`storyboard cena ${n}: papel "${img.papel ?? ''}" (deveria ser "${PAPEIS[i]}")`);
    const legenda = String(img.legenda_cena ?? '').trim();
    if (!legenda) avisos.push(`storyboard cena ${n}: sem legenda_cena`);
    else if (legenda.length > MAX_LEGENDA_CENA) avisos.push(`storyboard cena ${n}: legenda_cena com ${legenda.length} caracteres (máx. ${MAX_LEGENDA_CENA})`);
    if (cfg.bloqueio_valores.ativo) {
      for (const campo of ['prompt_imagem', 'prompt_movimento', 'prompt_video', 'legenda_cena']) {
        const v = encontrarValores(img[campo], cfg.bloqueio_valores.padroes);
        if (v.length) (cfg.bloqueio_valores.acao === 'aviso' ? avisos : erros).push(`storyboard cena ${n} ${campo} contém valor: ${v.map((x) => `"${x}"`).join(', ')}`);
      }
    }
  });

  for (const v of versoes) {
    const p = `versão ${v.id}`;
    if (ids.has(v.id)) erros.push(`${p}: id repetido`);
    ids.add(v.id);
    if (!Array.isArray(v.cenas) || v.cenas.length === 0) {
      erros.push(`${p}: sem "cenas"`);
      continue;
    }
    if (v.cenas.length !== esperadas) avisos.push(`${p}: ${v.cenas.length} cenas (o storyboard pede ${esperadas})`);
    v.cenas.forEach((c, i) => {
      const n = i + 1;
      if (c.imagem == null) {
        erros.push(`${p} cena ${n}: sem "imagem" (número da imagem do storyboard)`);
      } else {
        const img = Number(c.imagem);
        if (!Number.isInteger(img) || img < 1 || img > totalImagens) erros.push(`${p} cena ${n}: "imagem" ${c.imagem} não existe no storyboard (1 a ${totalImagens})`);
      }
      if (!String(c.narracao ?? '').trim()) avisos.push(`${p} cena ${n}: sem narração`);
      const palavrasTela = String(c.texto_tela ?? '').split(/\s+/).filter(Boolean).length;
      if (palavrasTela > 4) avisos.push(`${p} cena ${n}: texto_tela com ${palavrasTela} palavras (máx. 4)`);
    });
    const ultima = v.cenas.at(-1) ?? {};
    const fimTxt = `${ultima.narracao ?? ''} ${ultima.texto_tela ?? ''}`;
    if (!/link/i.test(fimTxt) || !/descri/i.test(fimTxt)) {
      avisos.push(`${p}: a última cena deveria ser o CTA com "link na descrição"`);
    }
    const dur = estimarDuracao(v, cfg);
    const alvo = cfg.duracao_alvo ?? { min: 12, max: 15 };
    if (dur < alvo.min || dur > alvo.max) avisos.push(`${p}: duração estimada ${dur.toFixed(1)}s (alvo ${alvo.min}–${alvo.max}s)`);
    // post (emojis + hashtags): roteiro antigo, sem "post", só avisa (o post sai sem emojis)
    if (!v.post) avisos.push(`${p}: sem "post" (2 emojis do produto e 3 a 6 hashtags)`);
    else {
      const r = validarPostRoteiro(v.post, cfg);
      erros.push(...r.erros.map((e) => `${p}: ${e}`));
      avisos.push(...r.avisos.map((e) => `${p}: ${e}`));
    }

    const cenasNumeradas = v.cenas.map((c, i) => ({ ...c, numero: i + 1 }));
    for (const prob of verificarValores(v, cenasNumeradas, cfg)) {
      (cfg.bloqueio_valores.acao === 'aviso' ? avisos : erros).push(`${p}: ${prob}`);
    }
  }
  return { erros, avisos, versoes };
}
