// MONTAGEM "VÍDEO DO VENDEDOR" (fases L2 + L3 da versão 1.0): o vídeo do anúncio (e as fotos) do item em
// <dia>/_link/NNN_produto/ vira um vídeo de venda 9:16 de 12 s, com a MESMA edição da esteira (findflow-edicao):
// narração edge-tts com os tempos das palavras, legendas karaokê, títulos com emoji, botão de compra, efeitos,
// loudness e exportação 1080x1920. Vídeos de avaliação (referencia/) ficam FORA. Sem vídeo do vendedor: as fotos
// com movimento suave (Ken Burns). Saída: final_v1.mp4, capa_v1.jpg, folha_v1.jpg, post_v1.txt, roteiro.json.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ffmpeg, infoVideo } from '../exec.js';
import { lerJson } from '../dados.js';
import { criarLog } from '../log.js';
import { escolherVoz, narrarEdge, temposDaFala } from '../voz.js';
import { planejarVersao } from '../edicao/tempo.js';
import { montarEditado } from '../edicao/montar.js';
import { checagemTecnica } from '../revisao.js';
import { gerarPost } from '../post.js';
import { roteiroPorModelos } from './roteiro-modelos.js';

const EXT_FOTO = /\.(jpe?g|png|webp)$/i;

/** Vídeos usáveis na montagem: o do anúncio primeiro, depois os enviados (nunca os de avaliação/referência). */
export function videosDoItem(pasta) {
  const dir = path.join(pasta, 'videos');
  if (!existsSync(dir)) return [];
  const todos = readdirSync(dir).filter((n) => /\.(mp4|mov|webm|m4v|mkv)$/i.test(n) && !/\.baixando/.test(n));
  return [...todos.filter((n) => /^anuncio/i.test(n)), ...todos.filter((n) => !/^anuncio/i.test(n))].map((n) => path.join(dir, n));
}

/** Fotos do item (oficiais e enviadas). */
export function fotosDoItem(pasta) {
  const dir = path.join(pasta, 'fotos');
  return existsSync(dir) ? readdirSync(dir).filter((n) => EXT_FOTO.test(n)).sort().map((n) => path.join(dir, n)) : [];
}

/**
 * Onde começa o trecho de cada cena dentro do(s) vídeo(s): espalha as cenas pela duração (pulando 0,3 s do início,
 * onde costuma haver quadro parado) e alterna entre vídeos quando houver mais de um. Retorna [{ arquivo, inicio }].
 */
export function trechosDasCenas(fontes, duracoesCenas) {
  const n = duracoesCenas.length;
  return duracoesCenas.map((d, k) => {
    const f = fontes[k % fontes.length];
    const util = Math.max(0, f.duracao - 0.3 - d);
    const frac = n > 1 ? Math.floor(k / fontes.length) / Math.max(1, Math.ceil(n / fontes.length) - 1) : 0;
    return { arquivo: f.arquivo, inicio: Math.round((0.3 + util * Math.min(1, frac)) * 100) / 100 };
  });
}

/** Corta e prepara um trecho: HDR → SDR, 30 fps constantes, 9:16 em tela cheia, sem o áudio original. */
async function prepararTrecho({ arquivo, inicio, dur, saida, hdr }) {
  const sdr = hdr ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,' : '';
  await ffmpeg(['-ss', inicio.toFixed(3), '-t', (dur + 0.25).toFixed(3), '-i', arquivo, '-vf',
    `${sdr}fps=30,scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,format=yuv420p`,
    '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', saida]);
}

/**
 * Monta o vídeo do item. Retorna { final, capa, folha, post, roteiro, fonte: 'video'|'fotos', revisao }.
 */
export async function montarVendedor({ pasta, cfg, aoLinha = () => {}, duracao = 12 }) {
  const log = criarLog(path.basename(pasta));
  const produto = lerJson(path.join(pasta, 'produto.json'));
  if (!produto) throw new Error('o item não tem produto.json');
  const trabalho = path.join(pasta, '_trabalho');
  rmSync(trabalho, { recursive: true, force: true });
  mkdirSync(trabalho, { recursive: true });

  // 1) roteiro (modelos) + narração com os tempos das palavras
  aoLinha('Escrevendo o roteiro');
  const roteiro = roteiroPorModelos(produto, { duracao });
  writeFileSync(path.join(pasta, 'roteiro.json'), `${JSON.stringify(roteiro, null, 2)}\n`, 'utf8');
  aoLinha('Gravando a narração');
  const voz = cfg.link_video?.voz || escolherVoz({ formato: 'produto' }, 0, cfg).voz;
  const cenasTexto = roteiro.cenas.map((c) => c.narracao);
  const wav = path.join(trabalho, 'voz.wav');
  await narrarEdge({ texto: cenasTexto.join(' '), voz, saida: wav, cfg });
  const tempos = await temposDaFala({ wav, texto: cenasTexto.join(' '), cfg, log });
  const plano = planejarVersao({ cenasTexto, palavras: tempos.palavras, duracaoAudio: tempos.duracao, alvo: duracao, fps: cfg.video.fps });

  // 2) imagens das cenas: trechos do vídeo do vendedor; sem vídeo, as fotos
  aoLinha('Preparando as cenas');
  const videos = videosDoItem(pasta);
  const fontes = [];
  for (const v of videos) {
    try {
      const info = await infoVideo(v);
      const s = info.streams.find((x) => x.codec_type === 'video');
      const d = Number(info.format?.duration ?? s?.duration ?? 0);
      if (d > 1) fontes.push({ arquivo: v, duracao: d, hdr: /arib-std-b67|smpte2084/.test(s?.color_transfer ?? '') });
    } catch { /* vídeo que não abre fica de fora */ }
  }
  const fotos = fotosDoItem(pasta);
  if (!fontes.length && !fotos.length) throw new Error('este produto não tem vídeo nem foto — envie o vídeo do vendedor pela extensão ou coloque fotos na pasta do item');
  const cenas = [];
  if (fontes.length) {
    const t = trechosDasCenas(fontes, plano.cenas.map((c) => c.duracao));
    for (const [k, c] of roteiro.cenas.entries()) {
      const saida = path.join(trabalho, `trecho_${k + 1}.mp4`);
      await prepararTrecho({ ...t[k], dur: plano.cenas[k].duracao, saida, hdr: fontes.find((f) => f.arquivo === t[k].arquivo)?.hdr });
      cenas.push({ ...c, texto_tela: c.titulo, tipo: 'clipe', caminho: saida, numero: k + 1 });
    }
  } else {
    roteiro.cenas.forEach((c, k) => cenas.push({ ...c, texto_tela: c.titulo, tipo: 'foto', caminho: fotos[k % fotos.length], numero: k + 1 }));
  }
  if (cenas.length) cenas[0].abertura = true;
  if (cenas[0]?.tipo !== 'clipe') cenas[0].gancho = true;

  // 3) edição completa (a mesma da esteira), exportação 1080x1920
  aoLinha('Montando o vídeo');
  const capa = path.join(pasta, 'capa_v1.jpg');
  const folha = path.join(pasta, 'folha_v1.jpg');
  const tmp = await montarEditado({
    trabalho, cenas, plano, voz: wav, roteiro: { nicho: roteiro.nicho, formato: 'produto' },
    produto: { ...produto, desconto_pct: produto.desconto ?? 0 }, musica: null, cfg, log, capa, folha, filmagemReal: !!fontes.length,
  });
  const revisao = await checagemTecnica(tmp, { duracaoEsperada: plano.total });
  const final = path.join(pasta, 'final_v1.mp4');
  rmSync(final, { force: true });
  renameSync(tmp, final);
  const post = path.join(pasta, 'post_v1.txt');
  gerarPost({ produto: { nome: produto.nome, link_afiliado: produto.link }, roteiro: { id: 'v1', post: roteiro.post }, arquivo: post });
  log.info(`Vídeo do vendedor: final_v1.mp4 (${plano.total.toFixed(1)} s, ${fontes.length ? 'vídeo do anúncio' : 'fotos'})${revisao.ok ? '' : ` — revisão: ${revisao.problemas.join('; ')}`}`);
  return { final, capa, folha, post, roteiro, fonte: fontes.length ? 'video' : 'fotos', revisao };
}
