// LEGENDAS DA FALA (skill findflow-edicao, seção 6 / editor 12): 1–3 palavras, ≤ 16 caracteres, 1 linha,
// CAIXA ALTA, Fredoka; a palavra falada na cor do nicho (karaokê), o resto branco com contorno ameixa.
// Base em y ≈ 1290; quando o botão de compra está na tela, a legenda sobe (y ≈ 1080). Nada abaixo de y ≈ 1340.
import { corAss } from '../legendas.js';

const GLUE = new Set(['O', 'A', 'OS', 'AS', 'DE', 'DA', 'DO', 'DAS', 'DOS', 'EM', 'NO', 'NA', 'NOS', 'NAS', 'E', 'UM', 'UMA', 'PRA', 'PRO', 'COM', 'POR', 'SEU', 'SUA', 'ESSE', 'ESSA', 'SÓ', 'MAIS', 'MUITO', 'TÃO', 'QUE', 'SE', 'AO', 'À', 'PARA']);
const limpar = (w) => String(w).replace(/[.,!?;:…"“”]+$/g, '').replace(/^["“”]+/, '');

function tempoAss(s) {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const sec = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}
const esc = (t) => String(t).replace(/\\/g, '').replace(/[{}]/g, '');

/** Agrupa as palavras [{ini, fim, texto}] em blocos de 1–3 palavras / ≤ 16 caracteres (editor 12). */
export function blocosLegenda(palavras, { maxPalavras = 3, maxCaracteres = 16, pausa = 0.1 } = {}) {
  const ws = palavras.filter((p) => limpar(p.texto)).map((p) => ({ ...p, up: limpar(p.texto).toLocaleUpperCase('pt-BR'), pont: /[.,!?;:…]$/.test(p.texto) }));
  const blocos = [];
  let cur = [];
  for (const w of ws) {
    if (cur.length) {
      const gap = w.ini - cur.at(-1).fim;
      const cheio = cur.length >= maxPalavras || [...cur.map((x) => x.up), w.up].join(' ').length > maxCaracteres;
      const troca = cheio || gap > pausa || cur.at(-1).pont || w.cena !== cur.at(-1).cena;
      if (troca) {
        const leva = [];
        // não termina bloco em artigo/preposição: a palavra "cola" na seguinte
        while (cur.length > 1 && GLUE.has(cur.at(-1).up) && !cur.at(-1).pont && w.cena === cur.at(-1).cena) leva.unshift(cur.pop());
        blocos.push(cur);
        cur = leva;
      }
    }
    cur.push(w);
  }
  if (cur.length) blocos.push(cur);
  // tempos: entra 0,07 s antes; mínimo 0,35 s; emenda no próximo se o buraco for < 0,6 s
  return blocos.map((b, i) => {
    const t0 = Math.max(0, b[0].ini - 0.07);
    const prox = blocos[i + 1];
    let t1 = prox && prox[0].ini - 0.07 - b.at(-1).fim < 0.6 ? prox[0].ini - 0.07 : b.at(-1).fim + 0.15;
    t1 = Math.max(t1, t0 + 0.35);
    if (prox) t1 = Math.min(t1, Math.max(t0 + 0.05, prox[0].ini - 0.07));
    return { t0, t1, palavras: b };
  });
}

/**
 * Arquivo ASS das legendas da fala.
 * @param palavras [{ini, fim, texto, cena}] na linha do tempo final
 * @param o.cor cor de destaque do nicho; o.janelasBotao [[ini, fim]] em que o botão está na tela (legenda sobe)
 */
export function gerarAssFala(palavras, { cor = '#2BB673', janelasBotao = [], largura = 1080, altura = 1920, tamanho = 76 } = {}) {
  const branco = corAss('#FFFFFF');
  const ameixa = corAss('#3A2A33');
  const destaque = corAss(cor);
  const estilo = (nome, margemV) =>
    `Style: ${nome},Fredoka,${tamanho},${branco},${branco},${ameixa},&H64000000,-1,0,0,0,100,100,0,0,1,${Math.round(tamanho * 0.085)},3,2,60,60,${margemV},1`;
  const linhas = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${largura}`, `PlayResY: ${altura}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', 'YCbCr Matrix: TV.709', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    estilo('Fala', altura - 1290), // base em y ≈ 1290 (acima do card do produto)
    estilo('FalaAlta', altura - 1080), // botão de compra na tela: sobe ~210 px
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const comBotao = (t0, t1) => janelasBotao.some(([a, b]) => t0 < b && t1 > a);
  for (const { t0, t1, palavras: b } of blocosLegenda(palavras)) {
    // karaokê: cada palavra muda para a cor do nicho no seu tempo e volta ao branco no fim
    const partes = b.map((w) => {
      const a = Math.max(0, Math.round((w.ini - t0) * 1000));
      const z = Math.max(a + 1, Math.round((w.fim - t0) * 1000));
      return `{\\1c${branco}\\t(${a},${a + 1},\\1c${destaque})\\t(${z},${z + 1},\\1c${branco})}${esc(w.up)}`;
    });
    const texto = `{\\fscx85\\fscy85\\t(0,80,\\fscx100\\fscy100)}${partes.join(' ')}`;
    linhas.push(`Dialogue: 1,${tempoAss(t0)},${tempoAss(t1)},${comBotao(t0, t1) ? 'FalaAlta' : 'Fala'},,0,0,0,,${texto}`);
  }
  return linhas.join('\n') + '\n';
}
