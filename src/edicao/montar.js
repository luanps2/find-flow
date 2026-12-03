// MONTAGEM no padrão da skill findflow-edicao (adaptação do /edit). Recebe as cenas já resolvidas
// (clipe / imagem / foto), a voz (1 passada) e o plano da linha do tempo, e entrega:
//   final_vN.mp4 (1080x1920, 30 fps, H.264 High CRF 18 slow, bt709, AAC 256k, −14 LUFS),
//   capa_vN.jpg (quadro do gancho + título, sem botão) e folha_vN.jpg (folha de contato para a revisão).
// Tudo roda com cwd = pasta de trabalho (o filtro "ass" recebe só nomes relativos no Windows).
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ffmpeg, executar } from '../exec.js';
import { renderizarCena } from '../cenas.js';
import { gerarAssFala } from './legendas.js';
import { gerarGraficos, garantirRecursos, efeito, textoBotao, PASTA_FONTES } from './graficos.js';
import { dadosNicho, LOOK_IA } from './nichos.js';
import { RAIZ } from '../config.js';

const R = (x) => (Math.round(x * 1000) / 1000).toFixed(3);

/** Transições só entre blocos (gancho→problema e prova→CTA); o resto é corte seco. { índice da cena que entra: efeito } */
export function transicoesDosBlocos(n, cfg) {
  const t = cfg.edicao?.transicoes ?? {};
  if (t.ativo === false || n < 3) return {};
  // abertura (gancho → problema): corte seco + whoosh (Parte A4; o smoothleft foi apontado como cenas sobrepostas)
  // antes do CTA: corte seco + caixa registradora (o fadewhite deixava duas cenas sobrepostas, segundo a revisão)
  const out = {};
  if (t.entrada) out[1] = t.entrada;
  if (t.cta) out[n - 1] = t.cta;
  return out;
}

/** Janelas do botão de compra: meio (~1,8 s a partir da cena de benefício, se o vídeo tiver 8 s+) e final (últimos 2,5 s). */
export function janelasDoBotao(plano, iBeneficio) {
  const total = plano.total;
  const fim = Math.max(plano.cenas.at(-1).inicio, total - 2.5);
  const janelas = [];
  if (total >= 8 && iBeneficio > 0 && iBeneficio < plano.cenas.length - 1) {
    const a = plano.cenas[iBeneficio].inicio + 0.2;
    const b = Math.min(a + 1.8, fim - 0.3);
    if (b - a > 1) janelas.push({ ini: a, fim: b, pulso: false });
  }
  janelas.push({ ini: fim, fim: total, pulso: true });
  return janelas;
}

/** Anti-ban (ShoVideo): figurinha no canto inferior esquerdo, acima do card da Shopee (nada abaixo de y ≈ 1340). */
export const CAIXA_FIGURINHA = [40, 1150, 220, 1330];
/** Com a figurinha, o botão de compra (x 50–645) anda para a direita (x 250–845; a borda direita segura é ~920). */
export const DESLOCA_BOTAO = 200;

/** Escala do pop (60% → 108% → 100% em 0,28 s) a partir de T0 — expressão do ffmpeg. */
const escalaPop = (T0) => `max(0.6\\,if(lt(t-${R(T0)}\\,0.18)\\,0.6+0.48*(t-${R(T0)})/0.18\\,if(lt(t-${R(T0)}\\,0.28)\\,1.08-0.08*(t-${R(T0)}-0.18)/0.1\\,1)))`;

/**
 * Monta a versão. o = { trabalho, cenas: [{tipo, caminho, texto_tela, emoji, papel, gancho, abertura}], plano, voz (wav),
 * roteiro, produto, musica (arquivo|null), cfg, log, saida, capa, folha }.
 * Opções do ShoVideo (todas opcionais; sem elas a edição é a da esteira):
 *   textos: false (sem títulos) · estiloTexto: 'com_fundo' · palavraChave: true (texto normal + palavra-chave em CAIXA ALTA
 *   na cor do nicho) · legendas: false · figurinha: foto do produto no canto inferior esquerdo · fotoInicio: foto do produto em tela cheia
 *   nos primeiros 0,5 s (anti-ban) ·
 *   musicaVolume: 0–1 · abaixarMusica: false (sem ducking).
 */
export async function montarEditado(o) {
  const { trabalho, cenas, plano, cfg, log } = o;
  await garantirRecursos(cfg);
  const fps = cfg.video.fps;
  const nicho = dadosNicho(o.roteiro?.nicho);
  const n = cenas.length;
  const trans = transicoesDosBlocos(n, cfg);
  const dTrans = cfg.edicao?.transicoes?.duracao_seg ?? 0.2;
  const qTrans = Math.round(dTrans * fps);
  // filmagem real (modo vídeo do vendedor): só o look do nicho; clipes de IA ganham o acabamento de IA
  const look = [nicho.look, !o.filmagemReal && cenas.some((c) => c.tipo === 'clipe') ? LOOK_IA : ''].filter(Boolean).join(',');

  if (cenas.length) cenas[cenas.length - 1].final = true; // CTA: nunca termina com zoom no corpo (afasta até o look inteiro)
  // ---------- 1) cenas (mudas, 1080x1920, quadros exatos; a cena antes de uma transição ganha os quadros dela) ----------
  for (const [i, c] of cenas.entries()) {
    const p = plano.cenas[i];
    c.video = path.join(trabalho, `cena_${String(i + 1).padStart(2, '0')}.mp4`);
    const extra = trans[i + 1] ? qTrans : 0;
    await renderizarCena({ cena: c, indice: i, quadros: p.quadros + extra, duracao: p.duracao + extra / fps, saida: c.video, cfg, look });
  }

  // ---------- 2) gráficos: títulos (1 PNG por linha) + botão ----------
  const iBenef = cenas.findIndex((c) => c.papel === 'beneficio');
  const janelas = janelasDoBotao(plano, iBenef);
  // título fora do rosto (Parte A3): rostos de cada cena (YuNet) → faixa livre (topo, meio ou topo reduzido)
  const rostos = await detectarRostos({ cenas, plano, trabalho, cfg, log });
  // anti-ban "figurinha": foto real do produto no canto inferior esquerdo, logo acima do card da Shopee (y < 1340).
  // Com ela, a legenda fica na posição alta (y ≈ 1080) o vídeo todo e o botão de compra anda 200 px para a direita.
  const figurinha = o.figurinha && existsSync(o.figurinha) ? o.figurinha : null;
  const posicoes = cenas.map((c, i) => {
    const tam = i === 0 ? 84 : i === n - 1 ? 64 : 70;
    if (c.titulo_y != null) return { y: c.titulo_y, tamanho: tam, rostos: rostos[i] ?? [], manual: true };
    const ini = plano.cenas[i].inicio;
    const fim = ini + plano.cenas[i].duracao;
    const comBotao = !!figurinha || janelas.some((j) => j.ini < fim && j.fim > ini);
    // o botão cobre a cena inteira? então a legenda normal (y ≈ 1290) não aparece nela
    const soComBotao = !!figurinha || janelas.some((j) => j.ini <= ini + 0.05 && j.fim >= fim - 0.05);
    const obstaculos = [...obstaculosTexto({ comBotao, soComBotao }), ...(figurinha ? [CAIXA_FIGURINHA] : [])];
    return { ...escolherFaixaTitulo({ rostos: rostos[i] ?? [], texto: c.texto_tela, tamanho: tam, comBotao, vestivel: o.roteiro?.formato === 'pessoa', obstaculos }), rostos: rostos[i] ?? [] };
  });
  writeFileSync(path.join(trabalho, 'titulos.json'), JSON.stringify(posicoes.map((p, i) => ({ cena: i + 1, ...p })), null, 1), 'utf8');
  const itens = cenas.map((c, i) => (o.textos !== false && String(c.texto_tela ?? '').trim()
    ? { tipo: 'titulo', prefixo: path.join(trabalho, `titulo_${i + 1}`), texto: c.texto_tela, emoji: c.emoji || null,
      tamanho: posicoes[i].tamanho, destaque: nicho.cor, y: posicoes[i].y, cx: posicoes[i].cx ?? 540, largura: posicoes[i].largura ?? 900,
      ...(o.estiloTexto === 'com_fundo' ? { fundo: true } : {}), ...(o.palavraChave ? { cor_chave: nicho.cor } : {}) }
    : null));
  const pedidos = itens.filter(Boolean);
  const { l1, l2 } = textoBotao(o.produto);
  const respostas = await gerarGraficos({ itens: [...pedidos, { tipo: 'botao', saida: path.join(trabalho, 'botao.png'), l1, l2 }], pasta: trabalho, cfg });
  const botao = respostas.pop()[0];
  let r = 0;
  const titulos = itens.map((it) => (it ? respostas[r++] : []));

  // ---------- 3) legendas da fala ----------
  writeFileSync(path.join(trabalho, 'fala.ass'), gerarAssFala(plano.palavras, { cor: nicho.cor, janelasBotao: figurinha ? [[0, plano.total + 1]] : janelas.map((j) => [j.ini, j.fim]) }), 'utf8');
  mkdirSync(path.join(trabalho, 'fontes'), { recursive: true });
  for (const f of readdirSync(PASTA_FONTES).filter((x) => /\.ttf$/i.test(x))) copyFileSync(path.join(PASTA_FONTES, f), path.join(trabalho, 'fontes', f));

  // ---------- 4) vídeo: cortes + transições + legendas + títulos + botão ----------
  const total = plano.total;
  const entradas = [];
  const filtros = [];
  cenas.forEach((c, i) => {
    entradas.push('-i', path.basename(c.video));
    filtros.push(`[${i}:v]settb=AVTB,setpts=PTS-STARTPTS[s${i}]`);
  });
  let atual = '[s0]';
  for (let k = 1; k < n; k++) {
    const saida = `[j${k}]`;
    if (trans[k]) filtros.push(`${atual}[s${k}]xfade=transition=${trans[k]}:duration=${dTrans}:offset=${R(plano.cenas[k].inicio)}${saida}`);
    else filtros.push(`${atual}[s${k}]concat=n=2:v=1:a=0${saida}`);
    atual = saida;
  }
  let idx = n;
  // anti-ban "foto no primeiro quadro": a foto real do produto em tela cheia (corte 9:16) nos primeiros 0,5 s
  if (o.fotoInicio && existsSync(o.fotoInicio)) {
    entradas.push('-loop', '1', '-framerate', String(fps), '-t', R(total), '-i', o.fotoInicio);
    filtros.push(`[${idx}:v]scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,format=yuv420p[fotoini]`);
    filtros.push(`${atual}[fotoini]overlay=0:0:enable='lt(t,0.5)'[comfoto]`);
    atual = '[comfoto]';
    idx++;
  }
  if (o.legendas !== false) {
    filtros.push(`${atual}ass=fala.ass:fontsdir=fontes[vl]`);
    atual = '[vl]';
  }
  let ov = 0;
  const sobrepor = (arquivo, bbox, T0, T1, extra = '', dx = 0) => {
    const [x0, y0, x1, y1] = bbox;
    const w = Math.max(2, Math.ceil((x1 - x0) / 2) * 2);
    const h = Math.max(2, Math.ceil((y1 - y0) / 2) * 2);
    const cx = x0 + w / 2 + dx;
    const cy = y0 + h / 2;
    entradas.push('-loop', '1', '-framerate', String(fps), '-t', R(total), '-i', path.basename(arquivo));
    const S = escalaPop(T0);
    const escala = extra || S;
    filtros.push(`[${idx}:v]crop=${w}:${h}:${x0}:${y0},format=rgba,fade=t=in:st=${R(T0)}:d=0.12:alpha=1,scale=w='max(2\\,trunc(${w}*${escala}/2)*2)':h=-2:eval=frame[g${ov}]`);
    filtros.push(`${atual}[g${ov}]overlay=x='${R(cx)}-w/2':y='${R(cy)}-h/2':eval=frame:enable='between(t,${R(T0)},${R(T1)})'[o${ov}]`);
    atual = `[o${ov}]`;
    idx++;
    ov++;
  };
  titulos.forEach((linhas, i) => {
    const ini = plano.cenas[i].inicio + (i === 0 ? 0 : 0.05);
    const fim = plano.cenas[i].inicio + plano.cenas[i].duracao;
    linhas.forEach((l, j) => sobrepor(l.saida, l.bbox, ini + 0.15 * j, fim));
  });
  // botão: recorte do corpo, pop na entrada e, na janela final, pulso 100 ↔ 108 % a cada 0,8 s
  const bb = [37, 1139, 657, 1339];
  for (const j of janelas) {
    const pop = escalaPop(j.ini);
    const pulso = `if(gt(t\\,${R(j.ini + 0.3)})\\,1+0.04*(1-cos(2*PI*(t-${R(j.ini + 0.3)})/0.8))\\,${pop})`;
    sobrepor(botao.saida, bb, j.ini, j.fim, j.pulso ? pulso : pop, figurinha ? DESLOCA_BOTAO : 0);
  }
  // figurinha anti-ban: a foto real do produto num cartão branco arredondado, o vídeo todo, canto inferior esquerdo
  if (figurinha) {
    const [fx0, fy0, fx1] = CAIXA_FIGURINHA;
    const lado = fx1 - fx0;
    entradas.push('-loop', '1', '-framerate', String(fps), '-t', R(total), '-i', figurinha);
    filtros.push(`[${idx}:v]scale=${lado - 16}:${lado - 16}:force_original_aspect_ratio=decrease,pad=${lado}:${lado}:(ow-iw)/2:(oh-ih)/2:color=white,format=rgba,` +
      `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(gt(hypot(max(0,abs(X-${lado / 2})-${lado / 2 - 28}),max(0,abs(Y-${lado / 2})-${lado / 2 - 28})),28),0,255)'[fig]`);
    filtros.push(`${atual}[fig]overlay=x=${fx0}:y=${fy0}[comfig]`);
    atual = '[comfig]';
    idx++;
  }
  filtros.push(`${atual}format=yuv420p[v]`);

  // ---------- 5) áudio: voz (trechos por cena) + efeitos + música → master −14 LUFS ----------
  const audio = await mixar({ ...o, trans, total });

  // ---------- 6) exportação ----------
  const ex = { preset: 'slow', crf: 18, maxrate: '14M', bufsize: '28M', audio_bitrate: '256k', ...(cfg.edicao?.exportacao ?? {}) };
  const tmp = path.join(trabalho, 'final_tmp.mp4');
  await ffmpeg([
    ...entradas, '-i', path.basename(audio),
    '-filter_complex', filtros.join(';'),
    '-map', '[v]', '-map', `${idx}:a`,
    '-r', String(fps), '-c:v', 'libx264', '-preset', ex.preset, '-crf', String(ex.crf), '-maxrate', ex.maxrate, '-bufsize', ex.bufsize,
    '-profile:v', 'high', '-level', '4.2', '-pix_fmt', 'yuv420p', '-g', String(fps * 2), '-keyint_min', String(fps), '-sc_threshold', '0', '-bf', '2',
    '-x264-params', 'colorprim=bt709:transfer=bt709:colormatrix=bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
    '-c:a', 'aac', '-b:a', ex.audio_bitrate, '-ar', '48000', '-ac', '2',
    '-t', R(total), '-movflags', '+faststart', tmp,
  ], { cwd: trabalho });

  // ---------- 7) capa (quadro do gancho + título, sem botão) e folha de contato ----------
  if (o.capa) await gerarCapa({ trabalho, cena: cenas[0], titulo: titulos[0], duracao: plano.cenas[0].duracao, saida: o.capa });
  if (o.folha) await folhaDeContato(tmp, o.folha, { total });
  log?.info(`Montagem: ${n} cena(s), ${Object.keys(trans).length} transição(ões) entre blocos, atempo ${plano.atempo}, ${R(total)} s`);
  return tmp;
}

/** Mixagem (passo separado, só áudio): voz tratada + efeitos + música com ducking → loudnorm 2 passagens + limitador. */
async function mixar({ trabalho, plano, voz, musica, cenas, cfg, trans, total, musicaVolume = null, abaixarMusica = true }) {
  const bruto = path.join(trabalho, 'mix_bruto.wav');
  const final = path.join(trabalho, 'mix.wav');
  const ent = ['-i', voz];
  const f = [];
  // voz: 1 trecho por cena, cada um no início da sua cena
  const comFala = plano.cenas.map((c, k) => ({ c, k })).filter(({ c }) => c.audio.ate - c.audio.de >= 0.05);
  if (!comFala.length) {
    // vídeo "só música" (ShoVideo): sem narração — a faixa de voz vira silêncio do tamanho do vídeo
    f.push(`[0:a]aresample=48000,aformat=channel_layouts=stereo,volume=0,apad=whole_dur=${R(total)},atrim=0:${R(total)}[voz]`);
  } else f.push(`[0:a]asplit=${comFala.length}${comFala.map(({ k }) => `[v${k}]`).join('')}`);
  const trechos = comFala.map(({ c, k }) => {
    const { de, ate } = c.audio;
    f.push(`[v${k}]atrim=${R(de)}:${R(ate)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=mono,${plano.atempo !== 1 ? `atempo=${plano.atempo},` : ''}afade=t=in:d=0.01,afade=t=out:st=${R(Math.max(0, (ate - de) / plano.atempo - 0.012))}:d=0.01,adelay=${Math.round(c.inicio * 1000)}:all=1[t${k}]`);
    return `[t${k}]`;
  });
  const cadeiaVoz = 'highpass=f=80,afftdn=nf=-25,equalizer=f=300:t=q:w=1:g=-2,equalizer=f=4000:t=q:w=1.2:g=2,deesser=i=0.4,acompressor=threshold=0.1:ratio=3:attack=8:release=120:makeup=2';
  if (trechos.length) f.push(`${trechos.join('')}amix=inputs=${trechos.length}:normalize=0:dropout_transition=0,${cadeiaVoz},aformat=channel_layouts=stereo,apad=whole_dur=${R(total)}[voz]`);
  // efeitos (com motivo visual; no máx. 1 a cada ~1,5 s)
  const sfx = [];
  if (cfg.edicao?.efeitos !== false) {
    const iB = cenas.findIndex((c) => c.papel === 'beneficio');
    const marcas = [];
    // whoosh no corte gancho → problema (pico no corte: começa 0,12 s antes)
    marcas.push({ nome: 'whoosh', t: Math.max(0, plano.cenas[1].inicio - 0.12), vol: 0.7 });
    if (iB > 0) marcas.push({ nome: 'pop', t: plano.cenas[iB].inicio + 0.05, vol: 0.6 });
    marcas.push({ nome: 'caixa', t: plano.cenas.at(-1).inicio, vol: 0.7 }); // no corte para o CTA
    let ultimo = -10;
    for (const m of marcas.sort((a, b) => a.t - b.t)) {
      if (m.t - ultimo < 1.5) continue;
      ultimo = m.t;
      sfx.push(m);
    }
  }
  let idx = 1;
  const camadas = ['[voz]'];
  for (const m of sfx) {
    ent.push('-i', efeito(m.nome));
    f.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${m.vol},adelay=${Math.max(0, Math.round(m.t * 1000))}:all=1[e${idx}]`);
    camadas.push(`[e${idx}]`);
    idx++;
  }
  if (musica && existsSync(musica)) {
    const m = cfg.musica;
    ent.push('-stream_loop', '-1', '-t', R(total + 0.5), '-i', musica);
    f.push(`[voz]asplit=2[vozm][sc]`);
    camadas[0] = '[vozm]';
    const fade = Math.min(0.8, total / 2);
    f.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${R(total)},asetpts=PTS-STARTPTS,volume=${musicaVolume ?? m.volume ?? 0.15},afade=t=in:d=0.3,afade=t=out:st=${R(total - fade)}:d=${R(fade)}[mus]`);
    if (abaixarMusica === false) f.push('[mus]anull[musd];[sc]anullsink');
    else f.push(`[mus][sc]sidechaincompress=threshold=0.015:ratio=10:attack=10:release=300[musd]`);
    camadas.push('[musd]');
    idx++;
  }
  f.push(`${camadas.join('')}amix=inputs=${camadas.length}:normalize=0:dropout_transition=0:duration=first[a]`);
  await ffmpeg([...ent, '-filter_complex', f.join(';'), '-map', '[a]', '-t', R(total), '-c:a', 'pcm_s16le', bruto]);
  // master: −14 LUFS em 2 passagens (mede → ganho linear) + limitador 0,72 (pico ≤ −1 dBTP no AAC)
  const alvo = `I=${cfg.loudness_lufs ?? -14}:TP=-1.5:LRA=11`;
  const { stderr } = await executar('ffmpeg', ['-hide_banner', '-nostdin', '-i', bruto, '-af', `loudnorm=${alvo}:print_format=json`, '-f', 'null', '-']);
  const med = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1));
  await ffmpeg(['-i', bruto, '-af',
    `loudnorm=${alvo}:measured_I=${med.input_i}:measured_TP=${med.input_tp}:measured_LRA=${med.input_lra}:measured_thresh=${med.input_thresh}:offset=${med.target_offset}:linear=true,aresample=48000,alimiter=limit=0.72:level=disabled`,
    '-c:a', 'pcm_s16le', final]);
  return final;
}

/** Capa: quadro do gancho (≈ 60% da cena) com o título por cima, sem botão. */
async function gerarCapa({ trabalho, cena, titulo, duracao, saida }) {
  const t = Math.min(1.2, Math.max(0.2, duracao * 0.6));
  const ent = ['-ss', R(t), '-i', path.basename(cena.video)];
  const f = [];
  let atual = '[0:v]';
  (titulo ?? []).forEach((l, i) => {
    ent.push('-i', path.basename(l.saida));
    f.push(`${atual}[${i + 1}:v]overlay=0:0[c${i}]`);
    atual = `[c${i}]`;
  });
  f.push(`${atual}format=yuvj420p[v]`);
  await ffmpeg([...ent, '-filter_complex', f.join(';'), '-map', '[v]', '-frames:v', '1', '-q:v', '2', saida], { cwd: trabalho });
}

/** Folha de contato do vídeo final (4 quadros/s, faixa do card da Shopee em vermelho, tempo em cada quadro). */
export async function folhaDeContato(video, saida, { total }) {
  const quadros = Math.ceil(total * 4);
  const colunas = 10;
  const linhas = Math.ceil(quadros / colunas);
  await ffmpeg(['-i', video, '-vf',
    `fps=4,drawbox=x=35:y=1400:w=745:h=520:c=red@0.35:t=fill,scale=216:384,drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='%{pts\\:hms}':x=4:y=4:fontsize=14:fontcolor=yellow:box=1:boxcolor=black@0.6,tile=${colunas}x${linhas}:padding=4:color=white`,
    '-frames:v', '1', '-q:v', '3', saida]);
}

// ------------------------------------------------------------------ título fora do rosto (Parte A3)
/** Faixas do título (topo seguro, meio acima do botão, topo reduzido) — skill findflow-edicao 5. */
// x0/x1: faixa horizontal do título; cx: centro; largura: largura máxima do texto (títulos de lado são estreitos)
export const FAIXAS_TITULO = [
  { nome: 'topo', y: 260, escala: 1, x0: 90, x1: 990, cx: 540, largura: 900 },
  { nome: 'topo-esquerda', y: 240, escala: 0.8, x0: 50, x1: 510, cx: 280, largura: 440, lado: true },
  { nome: 'topo-direita', y: 240, escala: 0.8, x0: 570, x1: 1030, cx: 800, largura: 440, lado: true },
  { nome: 'meio', y: 950, escala: 1, x0: 90, x1: 990, cx: 540, largura: 900, meio: true },
  { nome: 'meio-alto', y: 700, escala: 0.9, x0: 90, x1: 990, cx: 540, largura: 900, meio: true, botao: true },
  { nome: 'topo-reduzido', y: 210, escala: 0.8, x0: 90, x1: 990, cx: 540, largura: 900 },
];

/** Altura estimada do título (até 3 linhas de ~16 caracteres — ou 4 de ~8 quando de lado —, entrelinha 1,18×). */
export function alturaTitulo(texto, tamanho, largura = 900) {
  const porLinha = largura >= 900 ? 16 : Math.max(8, Math.round((16 * largura) / 900));
  const linhas = Math.min(largura >= 900 ? 3 : 4, Math.max(1, Math.ceil(String(texto ?? '').trim().length / porLinha)));
  return Math.round(linhas * tamanho * 1.18);
}

const area = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * Escolhe a faixa do título que não cobre nenhum rosto (caixas em 1080x1920). Sem faixa livre: a de menor sobreposição.
 * Retorna { y, tamanho, faixa, sobreposicao } (sobreposicao = px² de título sobre rosto; 0 = livre).
 */
/** Caixas (1080x1920) dos outros textos da tela: legenda da fala (normal e alta) e botão de compra. */
export const CAIXAS_TEXTO = {
  legenda: [40, 1195, 1040, 1305], // estilo Fala: base em y ≈ 1290
  legendaAlta: [40, 985, 1040, 1095], // estilo FalaAlta: base em y ≈ 1080 (com o botão na tela)
  botao: [37, 1139, 657, 1339],
};

/** Obstáculos de TEXTO do título numa cena: a legenda (a que aparece) e, com o botão na tela, o botão e a legenda alta. */
export const obstaculosTexto = ({ comBotao = false, soComBotao = false } = {}) => [
  ...(soComBotao ? [] : [CAIXAS_TEXTO.legenda]),
  ...(comBotao ? [CAIXAS_TEXTO.legendaAlta, CAIXAS_TEXTO.botao] : []),
];

/**
 * Escolhe a faixa do título (caixas em 1080x1920): NUNCA sobre a legenda nem o botão (obstáculos de texto) e, entre
 * as faixas livres de texto, a que menos cobre rostos. Sem faixa livre de texto: tenta o título 20 % menor; se ainda
 * colidir, a de menor colisão. Retorna { y, tamanho, faixa, cx, largura, sobreposicao (rosto, px²), colisao_texto (px²) }.
 */
export function escolherFaixaTitulo({ rostos = [], texto = '', tamanho = 70, comBotao = false, vestivel = false, obstaculos = null }) {
  const textos = obstaculos ?? obstaculosTexto({ comBotao });
  const faixas = FAIXAS_TITULO.filter((x) => {
    if (x.meio && vestivel) return false; // pessoa VESTINDO o produto: o meio é a roupa (teste real: título na cintura)
    if (x.nome === 'meio' && comBotao) return false; // a legenda sobe para y ≈ 1080 com o botão na tela
    if (x.botao && !comBotao) return false;
    return true;
  });
  let melhor = null;
  for (const reducao of [1, 0.8]) {
    for (const f of faixas) {
      const tam = Math.round(tamanho * f.escala * reducao);
      const caixa = [f.x0, f.y - 10, f.x1, f.y + alturaTitulo(texto, tam, f.largura) + 10];
      const sobre = rostos.reduce((s, r) => s + area(caixa, r), 0);
      const colisao = textos.reduce((s, r) => s + area(caixa, r), 0);
      const opcao = { y: f.y, tamanho: tam, faixa: f.nome, cx: f.cx, largura: f.largura, sobreposicao: sobre, colisao_texto: colisao };
      // ordem: sem colisão de texto primeiro, depois menos rosto
      if (!melhor || colisao < melhor.colisao_texto || (colisao === melhor.colisao_texto && sobre < melhor.sobreposicao)) melhor = opcao;
      if (colisao === 0 && sobre === 0) return melhor;
    }
    if (melhor?.colisao_texto === 0) return melhor;
  }
  return melhor;
}

/** Rostos (caixas 1080x1920) de cada cena já renderizada — scripts/edicao/rostos.py (OpenCV YuNet). [] se falhar. */
async function detectarRostos({ cenas, plano, trabalho, cfg, log }) {
  const modelo = path.join(RAIZ, 'assets', 'modelos-visao', 'face_detection_yunet_2023mar.onnx');
  if (!existsSync(modelo) || cfg.edicao?.titulo_fora_do_rosto === false) return cenas.map(() => []);
  const arq = path.join(trabalho, 'rostos_pedido.json');
  writeFileSync(arq, JSON.stringify({ modelo, cenas: cenas.map((c, i) => ({ video: c.video, duracao: plano.cenas[i].duracao })) }), 'utf8');
  try {
    const { stdout } = await executar(cfg.python, [path.join(RAIZ, 'scripts', 'edicao', 'rostos.py'), arq]);
    const r = JSON.parse(stdout.trim().split(/\r?\n/).pop());
    return cenas.map((_, i) => r[i] ?? []);
  } catch (e) {
    log?.aviso(`Rostos (OpenCV): ${e.message.split(/\r?\n/).pop()} — títulos no topo`);
    return cenas.map(() => []);
  }
}
