// LINHA DO TEMPO da versão (skill findflow-edicao, seção 2): a narração inteira vem de UMA passada da voz;
// os tempos das palavras (faster-whisper) dizem onde começa a fala de cada cena. Aqui:
//   1) alinha as palavras do ROTEIRO (grafia certa para a legenda) aos tempos do Whisper;
//   2) corta a voz em 6 trechos (um por cena, começando ~0,06 s antes da 1ª palavra);
//   3) acelera a fala se não couber (atempo até 1,15×) e distribui a sobra em pausas curtas + o CTA segurando;
//   4) arredonda tudo em quadros, com a soma EXATA da duração do roteiro (12 ou 15 s).
// Funções puras (testadas em testes/unit-video.js).

const norm = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Tempos das palavras do roteiro a partir das palavras do Whisper (alinhamento pela posição dos caracteres).
 * cenasTexto: [narração da cena 1, …]; whisper: [{ini, fim, texto}].
 * Retorna [{ ini, fim, texto, cena }] na escala do áudio original.
 */
export function alinharPalavras(cenasTexto, whisper) {
  const roteiro = [];
  cenasTexto.forEach((t, cena) => {
    for (const w of String(t ?? '').split(/\s+/).filter(Boolean)) roteiro.push({ texto: w, cena, n: norm(w) });
  });
  const ws = (whisper ?? []).map((w) => ({ ...w, n: norm(w.texto) })).filter((w) => w.n);
  if (!roteiro.length) return [];
  if (!ws.length) return roteiro.map((w) => ({ ini: 0, fim: 0, texto: w.texto, cena: w.cena }));
  // posições acumuladas (em letras) dos dois lados
  let p = 0;
  for (const w of roteiro) { w.c0 = p; p += Math.max(1, w.n.length); w.c1 = p; }
  const Ls = p;
  p = 0;
  for (const w of ws) { w.c0 = p; p += Math.max(1, w.n.length); w.c1 = p; }
  const Lw = p;
  const tempoEm = (pos, fim = false) => {
    const q = (pos * Lw) / Ls;
    let j = ws.findIndex((w) => q < w.c1 || (fim && q <= w.c1));
    if (j < 0) j = ws.length - 1;
    const w = ws[j];
    const f = Math.min(1, Math.max(0, (q - w.c0) / Math.max(1e-6, w.c1 - w.c0)));
    return w.ini + f * (w.fim - w.ini);
  };
  return roteiro.map((w) => {
    const ini = tempoEm(w.c0);
    const fim = Math.max(ini + 0.05, tempoEm(w.c1, true));
    return { ini, fim, texto: w.texto, cena: w.cena };
  });
}

/**
 * Planeja a versão.
 * @param o.cenasTexto narração de cada cena
 * @param o.palavras palavras do Whisper [{ini, fim, texto}] (escala do áudio original)
 * @param o.duracaoAudio duração do wav da voz
 * @param o.alvo duração do vídeo em segundos (12 ou 15); null = o que a fala pedir + 0,6 s
 * @returns { atempo, total, quadrosTotal, excedeu, cenas: [{ inicio, duracao, quadros, audio: {de, ate} }], palavras: [{ini, fim, texto, cena}] }
 */
export function planejarVersao({ cenasTexto, palavras, duracaoAudio, alvo = null, fps = 30, minCena = 1.0, maxAtempo = 1.15, pausaMax = 0.3, seguraMin = 0.6 }) {
  const n = cenasTexto.length;
  const al = alinharPalavras(cenasTexto, palavras);
  // início da fala de cada cena (cena sem fala: herda o fim da anterior)
  const primeira = Array.from({ length: n }, (_, k) => al.find((w) => w.cena === k));
  const ultimaFala = al.length ? al.at(-1).fim : 0;
  const fimVoz = Math.min(duracaoAudio ?? ultimaFala + 0.2, ultimaFala + 0.15);
  const ini = [];
  for (let k = 0; k < n; k++) {
    if (k === 0) ini.push(Math.max(0, (primeira[0]?.ini ?? 0) - 0.08));
    else ini.push(primeira[k] ? Math.max(ini[k - 1], primeira[k].ini - 0.06) : null);
  }
  // cenas sem fala: começam onde a anterior terminaria
  for (let k = 1; k < n; k++) if (ini[k] == null) ini[k] = ini[k - 1];
  const seg = ini.map((a, k) => ({ de: a, ate: k < n - 1 ? Math.max(a, ini[k + 1]) : Math.max(a, fimVoz) }));
  const fala = seg.reduce((s, x) => s + (x.ate - x.de), 0);

  const total = alvo ?? Math.max(n * minCena, fala + seguraMin);
  let atempo = 1;
  if (fala / atempo > total - seguraMin) atempo = Math.min(maxAtempo, fala / Math.max(0.1, total - seguraMin));
  const falaFinal = fala / atempo;
  const excedeu = falaFinal > total - 0.2;
  const totalReal = excedeu ? falaFinal + seguraMin : total;

  // sobra → pausas curtas entre as cenas (no fim de cada cena) + o CTA segurando
  const dur = seg.map((x) => (x.ate - x.de) / atempo);
  // cenas sem fala ganham o mínimo
  dur.forEach((d, k) => { if (d < 0.05) dur[k] = 0; });
  let sobra = totalReal - dur.reduce((s, d) => s + d, 0);
  const pausa = n > 1 ? Math.min(pausaMax, Math.max(0, (sobra - seguraMin) / (n - 1))) : 0;
  for (let k = 0; k < n - 1; k++) { dur[k] += pausa; sobra -= pausa; }
  dur[n - 1] += Math.max(0, sobra);
  // mínimo por cena (tira do CTA quando der)
  for (let k = 0; k < n - 1; k++) {
    if (dur[k] < minCena) {
      const falta = minCena - dur[k];
      dur[k] = minCena;
      dur[n - 1] = Math.max(minCena, dur[n - 1] - falta);
    }
  }
  // quadros inteiros, soma exata
  const quadrosTotal = Math.round(totalReal * fps);
  const quadros = [];
  let acum = 0;
  let acumQ = 0;
  for (let k = 0; k < n; k++) {
    acum += dur[k];
    const q = k === n - 1 ? quadrosTotal - acumQ : Math.max(1, Math.round(acum * fps) - acumQ);
    quadros.push(q);
    acumQ += q;
  }
  let t = 0;
  const cenas = quadros.map((q, k) => {
    const c = { inicio: t, duracao: q / fps, quadros: q, audio: seg[k] };
    t += q / fps;
    return c;
  });
  // palavras na linha do tempo final (cada trecho da voz entra no início da sua cena)
  const finais = al.map((w) => {
    const c = cenas[w.cena];
    const base = c.inicio - c.audio.de / atempo;
    return { ini: Math.max(c.inicio, base + w.ini / atempo), fim: Math.min(c.inicio + c.duracao, base + w.fim / atempo), texto: w.texto, cena: w.cena };
  });
  return { atempo: Math.round(atempo * 1000) / 1000, total: quadrosTotal / fps, quadrosTotal, excedeu, cenas, palavras: finais };
}
