// Gera o arquivo .ass (libass) com:
//  - "Topo": texto_tela grande, centralizado em cima, com contorno
//  - "Legenda": narração estilo TikTok (blocos curtos, palavra falada destacada)

/** "#RRGGBB" -> "&H00BBGGRR" (formato de cor do ASS) */
export function corAss(hex, alfa = '00') {
  const h = String(hex).replace('#', '').padStart(6, '0');
  return `&H${alfa}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
}

function tempoAss(seg) {
  const cs = Math.max(0, Math.round(seg * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  const p = (n) => String(n).padStart(2, '0');
  return `${h}:${p(m)}:${p(s)}.${p(c)}`;
}

/** Remove caracteres que o ASS interpreta como comando. */
function escaparAss(t) {
  return String(t).replace(/\\/g, '/').replace(/\{/g, '(').replace(/\}/g, ')');
}

/** opacidade 0..1 → alfa do ASS ("00" = opaco, "FF" = transparente) */
function alfaAss(opacidade) {
  return Math.round((1 - Math.min(Math.max(opacidade, 0), 1)) * 255).toString(16).padStart(2, '0').toUpperCase();
}

/**
 * Linha de estilo do ASS.
 * caixa: { cor, alfa, espaco } → BorderStyle 3 (caixa atrás do texto, a cor da
 * caixa vai no OutlineColour e o "Outline" vira o espaço interno da caixa).
 */
function estilo(nome, e, alinhamento, margemV, margemLR, caixa = null) {
  const borda = caixa
    ? [corAss(caixa.cor, caixa.alfa), corAss('#000000', 'FF'), 3, caixa.espaco, 0]
    : [corAss(e.cor_contorno), corAss('#000000', '80'), 1, e.espessura_contorno, e.sombra];
  const [corBorda, corFundo, tipoBorda, espessura, sombra] = borda;
  return [
    `Style: ${nome}`, e.fonte, e.tamanho, corAss(e.cor), corAss(e.cor_destaque ?? e.cor),
    corBorda, corFundo, e.negrito === false ? 0 : -1, 0, 0, 0, 100, 100, 0, 0,
    tipoBorda, espessura, sombra, alinhamento, margemLR, margemLR, margemV, 1,
  ].join(',');
}

/** "29.9" / 29.9 / "R$ 29,90" → "R$ 29,90" */
export function formatarPreco(preco) {
  if (preco === null || preco === undefined || String(preco).trim() === '') return null;
  if (typeof preco === 'number') {
    return preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');
  }
  const t = String(preco).trim();
  if (/^\d+([.,]\d{1,2})?$/.test(t)) return formatarPreco(Number(t.replace(',', '.')));
  return t;
}

/**
 * Divide cada frase do SRT em palavras, distribuindo o tempo da frase
 * proporcionalmente ao tamanho de cada palavra. (O edge-tts 7.x gera o
 * SRT por frase; se vier por palavra, o resultado é o tempo exato.)
 */
export function palavrasComTempo(cues) {
  const palavras = [];
  for (const cue of cues) {
    const ws = cue.texto.split(/\s+/).filter(Boolean);
    if (ws.length === 0) continue;
    const pesos = ws.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length + 1.5);
    const total = pesos.reduce((a, b) => a + b, 0);
    const dur = Math.max(cue.fim - cue.ini, 0.05);
    let t = cue.ini;
    ws.forEach((w, i) => {
      const d = (dur * pesos[i]) / total;
      palavras.push({ texto: w, ini: t, fim: t + d });
      t += d;
    });
  }
  return palavras;
}

/** Agrupa as palavras em blocos curtos (quebra em pontuação ou pausas). */
function agruparEmBlocos(palavras, maxPalavras, maxCaracteres) {
  const blocos = [];
  let atual = [];
  const tamanho = (lista) => lista.map((q) => q.texto).join(' ').length;
  palavras.forEach((p, i) => {
    atual.push(p);
    const prox = palavras[i + 1];
    const pontuacao = /[.!?;:,…]$/.test(p.texto);
    const pausa = prox && prox.ini - p.fim > 0.35;
    // palavra seguinte não cabe na mesma linha? fecha o bloco aqui
    const estoura = prox && tamanho([...atual, prox]) > maxCaracteres;
    if (atual.length >= maxPalavras || pontuacao || pausa || estoura || !prox) {
      blocos.push(atual);
      atual = [];
    }
  });
  return blocos;
}

/**
 * @param cenas [{inicio, fim, texto_tela, cues}] — tempos de início/fim da
 *        cena no vídeo final e cues relativos ao início da cena.
 */
export function gerarAss(cenas, cfg, { preco } = {}) {
  const { largura: L, altura: A } = cfg.video;
  const tt = cfg.texto_tela;
  const lg = cfg.legenda;
  const sp = cfg.selo_preco;
  const destaque = corAss(lg.cor_destaque);
  const esc = lg.escala_destaque;

  // Zona segura: a interface da Shopee/TikTok cobre os ~15% inferiores da tela.
  const zonaSegura = Math.ceil((A * cfg.zona_segura_inferior_pct) / 100);
  const caixaLegenda = lg.caixa
    ? { cor: lg.cor_caixa, alfa: alfaAss(lg.opacidade_caixa), espaco: lg.espaco_caixa }
    : null;
  const margemLegenda = Math.max(lg.margem_inferior, zonaSegura + (caixaLegenda ? lg.espaco_caixa : 0) + 10);
  const estiloSelo = {
    fonte: sp.fonte, tamanho: sp.tamanho, cor: sp.cor_texto, negrito: true,
  };

  const linhas = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${L}`,
    `PlayResY: ${A}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    estilo('Topo', tt, 8, tt.margem_topo, tt.margem_lateral),
    // Texto da legenda (contorno normal) + estilo só da caixa, desenhada numa
    // camada de trás: UMA caixa por bloco, que não muda quando a palavra destaca.
    estilo('Legenda', lg, 2, margemLegenda, lg.margem_lateral),
    estilo('LegendaCaixa', lg, 2, margemLegenda, lg.margem_lateral, caixaLegenda ?? { cor: '#000000', alfa: 'FF', espaco: 0 }),
    estilo('Selo', estiloSelo, 5, 0, 0, { cor: sp.cor_fundo, alfa: '00', espaco: sp.espessura_caixa }),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const evento = (camada, ini, fim, estiloNome, texto) =>
    linhas.push(`Dialogue: ${camada},${tempoAss(ini)},${tempoAss(fim)},${estiloNome},,0,0,0,,${texto}`);

  for (const cena of cenas) {
    // ---- texto na tela (topo) ----
    if (cena.texto_tela && String(cena.texto_tela).trim()) {
      let t = escaparAss(String(cena.texto_tela).trim());
      if (tt.maiusculas) t = t.toLocaleUpperCase('pt-BR');
      t = t.replace(/\r?\n/g, '\\N');
      // gancho sem clipe: texto maior, colorido e com contorno mais grosso
      const g = cfg.gancho_sem_clipe;
      const forte = cena.gancho
        ? `\\fs${Math.round(tt.tamanho * g.escala_texto)}\\c${corAss(g.cor_texto)}\\bord${tt.espessura_contorno + 2}`
        : '';
      evento(2, cena.inicio, cena.fim, 'Topo',
        `{\\fad(120,100)${forte}\\fscx80\\fscy80\\t(0,180,\\fscx100\\fscy100)}${t}`);
    }

    // ---- legenda da narração (baixo) ----
    const palavras = palavrasComTempo(cena.cues).map((p) => ({
      texto: escaparAss(lg.maiusculas ? p.texto.toLocaleUpperCase('pt-BR') : p.texto),
      ini: cena.inicio + p.ini,
      fim: cena.inicio + p.fim,
    }));
    const blocos = agruparEmBlocos(palavras, Math.max(1, lg.palavras_por_bloco), lg.max_caracteres_bloco ?? 18);

    blocos.forEach((bloco, bi) => {
      const proxBloco = blocos[bi + 1];
      const ultima = bloco.at(-1);
      // mantém o bloco na tela até o próximo (sem "piscar"), limitado ao fim da cena
      let fimBloco = proxBloco && proxBloco[0].ini - ultima.fim < 0.6 ? proxBloco[0].ini : ultima.fim + 0.25;
      fimBloco = Math.min(fimBloco, cena.fim);

      if (caixaLegenda) {
        // caixa do bloco inteiro: texto invisível (\1a&HFF&), só a caixa aparece
        const iniBloco = Math.max(bloco[0].ini, cena.inicio);
        if (fimBloco > iniBloco) {
          evento(0, iniBloco, fimBloco, 'LegendaCaixa', `{\\1a&HFF&}${bloco.map((q) => q.texto).join(' ')}`);
        }
      }

      bloco.forEach((p, wi) => {
        const ini = wi === 0 ? Math.max(p.ini, cena.inicio) : p.ini;
        const fim = wi < bloco.length - 1 ? bloco[wi + 1].ini : fimBloco;
        if (fim <= ini) return;
        const texto = bloco
          .map((q, qi) => (qi === wi ? `{\\c${destaque}\\fscx${esc}\\fscy${esc}}${q.texto}{\\r}` : q.texto))
          .join(' ');
        evento(1, ini, fim, 'Legenda', texto);
      });
    });
  }

  // ---- selo de preço animado na última cena ----
  const textoPreco = formatarPreco(preco);
  if (sp.ativo && textoPreco && cenas.length) {
    const ultima = cenas.at(-1);
    const ini = Math.min(ultima.inicio + sp.atraso_seg, ultima.fim - 0.5);
    // centro do selo, nunca dentro da zona segura inferior
    const yMax = A - zonaSegura - sp.tamanho;
    const y = Math.min(Math.round((A * sp.posicao_y_pct) / 100), yMax);
    const texto = escaparAss(`${sp.prefixo ? `${sp.prefixo} ` : ''}${textoPreco}`);
    // entra "estourando" (0 → 118% → 100%) e depois pulsa a cada 1,2 s
    let anim = `\\fscx0\\fscy0\\t(0,220,\\fscx118\\fscy118)\\t(220,380,\\fscx100\\fscy100)`;
    const durMs = Math.round((ultima.fim - ini) * 1000);
    for (let t = 1200; t + 500 < durMs; t += 1200) {
      anim += `\\t(${t},${t + 250},\\fscx107\\fscy107)\\t(${t + 250},${t + 500},\\fscx100\\fscy100)`;
    }
    evento(3, ini, ultima.fim, 'Selo',
      `{\\an5\\pos(${Math.round(L / 2)},${y})\\frz${sp.rotacao_graus}${anim}}${texto}`);
  }

  return linhas.join('\n') + '\n';
}
