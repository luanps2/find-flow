// Leitura e validação do roteiro.json (com ou sem versões).
//
// Formato com versões (recomendado):
//   { "versoes": [ { "id": "v1", "voz": "...", "cenas": [...], "legenda_post": "...", "hashtags": [...] }, ... ] }
// Formato antigo (uma versão só) continua aceito:
//   { "voz": "...", "cenas": [...], "legenda_post": "...", "hashtags": [...] }
import { verificarValores } from './validacao.js';

export const TIPOS_CENA = ['clipe', 'foto', 'modelo'];
export const PALAVRAS_POR_SEGUNDO = 2.6; // medido com edge-tts pt-BR a +8%

/** Normaliza o roteiro em uma lista de versões. Campos de fora valem como padrão. */
export function lerVersoes(roteiro) {
  const base = { ...roteiro };
  delete base.versoes;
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
    const fala = palavras ? palavras / PALAVRAS_POR_SEGUNDO + 0.15 : cfg.duracao_cena_sem_narracao_seg;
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

  for (const v of versoes) {
    const p = `versão ${v.id}`;
    if (ids.has(v.id)) erros.push(`${p}: id repetido`);
    ids.add(v.id);
    if (!Array.isArray(v.cenas) || v.cenas.length === 0) {
      erros.push(`${p}: sem "cenas"`);
      continue;
    }
    v.cenas.forEach((c, i) => {
      const n = i + 1;
      if (!TIPOS_CENA.includes(String(c.tipo ?? '').toLowerCase())) erros.push(`${p} cena ${n}: tipo inválido "${c.tipo}"`);
      if (!String(c.narracao ?? '').trim()) avisos.push(`${p} cena ${n}: sem narração`);
      const palavrasTela = String(c.texto_tela ?? '').split(/\s+/).filter(Boolean).length;
      if (palavrasTela > 4) avisos.push(`${p} cena ${n}: texto_tela com ${palavrasTela} palavras (máx. 4)`);
    });
    const dur = estimarDuracao(v, cfg);
    if (dur < 15 || dur > 25) avisos.push(`${p}: duração estimada ${dur.toFixed(1)}s (alvo 15–25s)`);
    if (!v.legenda_post) avisos.push(`${p}: sem legenda_post`);
    if (!v.hashtags || (Array.isArray(v.hashtags) && v.hashtags.length === 0)) avisos.push(`${p}: sem hashtags`);

    const cenasNumeradas = v.cenas.map((c, i) => ({ ...c, numero: i + 1 }));
    for (const prob of verificarValores(v, cenasNumeradas, cfg)) {
      (cfg.bloqueio_valores.acao === 'aviso' ? avisos : erros).push(`${p}: ${prob}`);
    }
  }
  return { erros, avisos, versoes };
}
