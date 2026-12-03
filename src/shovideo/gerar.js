// SHOVIDEO (desktop) — gera de 1 a 6 vídeos do produto com as cenas reais, cada um diferente (ordem das cenas,
// abertura, roteiro, voz; a partir de 2, um "só música"), com a MESMA edição da esteira (findflow-edicao):
// narração edge-tts, legendas karaokê, títulos com emoji do produto e a palavra-chave em caixa alta, botão de compra,
// anti-ban (foto real do produto no 1º quadro e/ou figurinha no canto inferior esquerdo), música com abaixamento sob a voz, 720p ou 1080p.
// Saída no item: final_vN.mp4 + capa_vN.jpg + folha_vN.jpg + post_vN.txt (aparecem em Meus vídeos).
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { carregarConfig } from '../config.js';
import { criarLog } from '../log.js';
import { ffmpeg, infoVideo } from '../exec.js';
import { narrarEdge, temposDaFala } from '../voz.js';
import { planejarVersao } from '../edicao/tempo.js';
import { montarEditado } from '../edicao/montar.js';
import { checagemTecnica } from '../revisao.js';
import { listarBiblioteca } from '../musica.js';
import { slugDoProduto } from '../postagem.js';
import { lerProjeto, gravarProjeto } from './materiais.js';
import { gerarRoteiros, roteiroDoTexto } from './roteiro-ia.js';
import { planejarVariacoes, nomeArquivo } from '../../shovideo/nucleo/variacoes.ts';
import { textoDoPost, emojisDoProduto } from '../../shovideo/nucleo/roteiro.ts';
import { fonteDasCenas, TEXTO_FONTE } from '../../shovideo/nucleo/materiais.ts';

export const ANTI_BAN = ['foto_inicio', 'figurinha', 'as_duas', 'nenhum'];

export const OPCOES_PADRAO = {
  quantidade: 2, qualidade: 'hd', antiBan: 'as_duas', narracao: true, vozGenero: 'feminina', voz: null,
  gancho: { ativo: false, arquivo: null }, textos: { ativo: true, estilo: 'sem_fundo' }, legendas: true,
  musica: { modo: 'biblioteca', arquivo: null, volume: 0.35, abaixar: true }, duracao: 15,
};

/** Opções da tela → opções seguras (limites e valores conhecidos). */
export function normalizarOpcoes(o = {}) {
  const p = OPCOES_PADRAO;
  return {
    quantidade: Math.max(1, Math.min(6, Math.round(Number(o.quantidade) || p.quantidade))),
    qualidade: o.qualidade === 'padrao' ? 'padrao' : 'hd',
    // anti-ban: foto no 1º quadro, figurinha no canto, as duas (padrão) ou nenhum (o antigo antiPunicao:false = nenhum)
    antiBan: ANTI_BAN.includes(o.antiBan) ? o.antiBan : o.antiPunicao === false ? 'nenhum' : 'as_duas',
    narracao: o.narracao !== false,
    vozGenero: o.vozGenero === 'masculina' ? 'masculina' : 'feminina',
    voz: /^pt-BR-\w+Neural$/.test(o.voz ?? '') ? o.voz : null,
    gancho: { ativo: !!o.gancho?.ativo, arquivo: o.gancho?.arquivo ?? null, cena: o.gancho?.cena ?? null },
    textos: { ativo: o.textos?.ativo !== false, estilo: o.textos?.estilo === 'com_fundo' ? 'com_fundo' : 'sem_fundo' },
    legendas: o.legendas !== false,
    musica: {
      modo: ['nenhuma', 'biblioteca', 'arquivo'].includes(o.musica?.modo) ? o.musica.modo : p.musica.modo,
      arquivo: o.musica?.arquivo ?? null,
      volume: Math.max(0, Math.min(1, Number(o.musica?.volume ?? p.musica.volume))),
      abaixar: o.musica?.abaixar !== false,
    },
    duracao: [12, 15, 20].includes(Number(o.duracao)) ? Number(o.duracao) : 15,
  };
}

/** Arquivo da música escolhida (biblioteca ou enviado), ou null. */
function arquivoMusica(op, cfg, { obrigatoria = false } = {}) {
  const bib = listarBiblioteca(cfg);
  if (op.musica.modo === 'arquivo' && op.musica.arquivo && existsSync(op.musica.arquivo)) return op.musica.arquivo;
  if (op.musica.modo === 'biblioteca' || obrigatoria) {
    const escolhida = bib.find((m) => m.arquivo === op.musica.arquivo) ?? bib[0];
    return escolhida ? path.join(cfg.musica.pasta, escolhida.arquivo) : null;
  }
  return null;
}

/** Próximo número de versão livre no item (v1, v2…): gerar de novo nunca apaga os vídeos que você já tem. */
function proximaVersao(pasta) {
  const usados = readdirSync(pasta).map((n) => Number(n.match(/^(?:final|post|capa)_v(\d+)\./)?.[1] ?? 0));
  return Math.max(0, ...usados) + 1;
}

/** Corta e prepara um trecho 9:16 (HDR → SDR, 30 fps, sem o áudio original). */
async function prepararTrecho({ arquivo, inicio, dur, saida }) {
  let hdr = false;
  try {
    const s = (await infoVideo(arquivo)).streams.find((x) => x.codec_type === 'video');
    hdr = /arib-std-b67|smpte2084/.test(s?.color_transfer ?? '');
  } catch { /* segue sem tonemap */ }
  const sdr = hdr ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,' : '';
  await ffmpeg(['-ss', Math.max(0, inicio).toFixed(3), '-t', (dur + 0.25).toFixed(3), '-i', arquivo, '-vf',
    `${sdr}fps=30,scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,format=yuv420p`,
    '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', saida]);
}

/** Plano de tempo sem narração (vídeo "só música"): cenas de tamanho igual. */
function planoSemVoz(n, alvo, fps) {
  const quadrosTotal = Math.round(alvo * fps);
  let acum = 0;
  const cenas = Array.from({ length: n }, (_, k) => {
    const q = k === n - 1 ? quadrosTotal - acum : Math.round(quadrosTotal / n);
    const c = { inicio: acum / fps, duracao: q / fps, quadros: q, audio: { de: 0, ate: 0 } };
    acum += q;
    return c;
  });
  return { atempo: 1, total: quadrosTotal / fps, quadrosTotal, excedeu: false, cenas, palavras: [] };
}

/** Escolhe, para cada cena do roteiro, uma cena do material (na ordem da variação; a 1ª é o gancho). */
export function escolherMaterial({ variacao, cenasMaterial, duracoes, ganchoArquivo = null }) {
  const porId = new Map(cenasMaterial.map((c) => [c.id, c]));
  const ordem = variacao.ordem.map((id) => porId.get(id)).filter(Boolean);
  if (!ordem.length) throw new Error('As cenas marcadas não existem mais. Busque o produto de novo.');
  return duracoes.map((d, k) => {
    if (k === 0 && ganchoArquivo) return { tipo: 'clipe', arquivo: ganchoArquivo, inicio: 0, duracao: d, origem: 'gancho' };
    const c = ordem[k % ordem.length];
    return c.tipo === 'foto' ? { ...c } : { ...c, inicio: c.duracao >= d ? c.inicio : Math.max(0.3, c.inicio - (d - c.duracao) / 2) };
  });
}

/**
 * Gera os vídeos do projeto. aoProgresso({ video, total, texto, progresso, pronto?, arquivo?, erro? }).
 * roteiroEditado: o texto da caixa "O roteiro" (vai no vídeo 1); frasesTela: os textos na tela editados.
 */
export async function gerarVideos({ itemId, opcoes, roteiroEditado = null, frasesTela = null, cfg = carregarConfig(), aoProgresso = () => {}, deveParar = () => false }) {
  const projeto = lerProjeto(itemId);
  if (!projeto) throw new Error('Cole o link do produto primeiro.');
  const op = normalizarOpcoes(opcoes);
  const log = criarLog(path.basename(projeto.pasta));
  let selecionadas = projeto.selecionadas.filter((id) => projeto.cenas.some((c) => c.id === id && !c.descartada));
  // gancho escolhido entre as cenas do produto: o vídeo 1 abre com ela
  if (op.gancho.ativo && op.gancho.cena && projeto.cenas.some((c) => c.id === op.gancho.cena)) selecionadas = [op.gancho.cena, ...selecionadas.filter((id) => id !== op.gancho.cena)];
  if (!selecionadas.length) throw new Error('Marque pelo menos uma cena.');
  const total = op.quantidade;
  const produto = { itemId, nome: projeto.produto.nome, nicho: projeto.produto.nicho, loja: projeto.produto.loja, loja_tipo: projeto.produto.loja_tipo, link: projeto.produto.link };
  const musicaEscolhida = arquivoMusica(op, cfg);
  const musicaSo = musicaEscolhida ?? arquivoMusica(op, cfg, { obrigatoria: true });
  const ganchoArq = op.gancho.ativo && op.gancho.arquivo && existsSync(op.gancho.arquivo) ? op.gancho.arquivo : null;
  const variacoes = planejarVariacoes({
    quantidade: total, cenas: selecionadas, narracao: op.narracao, vozGenero: op.vozGenero, voz: op.voz, semente: itemId,
  }).map((v) => (v.soMusica && !musicaSo ? { ...v, soMusica: false, voz: v.voz ?? 'pt-BR-FranciscaNeural' } : v));

  for (let i = 0; i < total; i++) aoProgresso({ video: i + 1, total, texto: 'Escrevendo os roteiros', progresso: 0.03 });
  const roteiros = await gerarRoteiros({ produto, duracao: op.duracao, quantidade: total, cfg });
  if (roteiroEditado?.trim()) roteiros[0] = { ...roteiroDoTexto({ texto: roteiroEditado, frasesTela, base: roteiros[0] }), origem: 'voce' };
  else if (frasesTela?.length) roteiros[0] = { ...roteiros[0], cenas: roteiros[0].cenas.map((c, k) => ({ ...c, titulo: frasesTela[k] ?? c.titulo })) };
  projeto.roteiro = { texto: roteiros[0].texto, frases: roteiros[0].cenas.map((c) => c.titulo) };

  const feitos = [];
  for (const [i, v] of variacoes.entries()) {
    if (deveParar()) break;
    const n = i + 1;
    const avisar = (texto, progresso) => aoProgresso({ video: n, total, texto, progresso });
    try {
      const versao = `v${proximaVersao(projeto.pasta)}`;
      const trabalho = path.join(projeto.pasta, '_trabalho', `sv_${versao}`);
      rmSync(trabalho, { recursive: true, force: true });
      mkdirSync(trabalho, { recursive: true });
      const roteiro = roteiros[i] ?? roteiros[0];
      const cenasTexto = roteiro.cenas.map((c) => c.narracao);

      // narração (ou silêncio no "só música")
      let plano;
      const wav = path.join(trabalho, 'voz.wav');
      if (v.soMusica) {
        avisar('Preparando o vídeo só com música', 0.15);
        await ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', String(op.duracao), wav]);
        plano = planoSemVoz(cenasTexto.length, op.duracao, cfg.video.fps);
      } else {
        avisar('Gravando a narração', 0.15);
        await narrarEdge({ texto: cenasTexto.join(' '), voz: v.voz, saida: wav, cfg });
        const tempos = await temposDaFala({ wav, texto: cenasTexto.join(' '), cfg, log });
        plano = planejarVersao({ cenasTexto, palavras: tempos.palavras, duracaoAudio: tempos.duracao, alvo: op.duracao, fps: cfg.video.fps });
      }

      // cenas do material (a 1ª é o gancho)
      avisar('Preparando as cenas', 0.35);
      const mat = escolherMaterial({ variacao: v, cenasMaterial: projeto.cenas, duracoes: plano.cenas.map((c) => c.duracao), ganchoArquivo: i === 0 ? ganchoArq : null });
      const emoji = roteiro.emojis?.[0] ?? emojisDoProduto(produto)[0];
      const cenas = [];
      for (const [k, c] of roteiro.cenas.entries()) {
        const m = mat[k];
        const base = { ...c, texto_tela: op.textos.ativo ? c.titulo : '', emoji, numero: k + 1 };
        if (m.tipo === 'foto') cenas.push({ ...base, tipo: 'foto', caminho: m.arquivo });
        else {
          const saida = path.join(trabalho, `trecho_${k + 1}.mp4`);
          await prepararTrecho({ arquivo: m.arquivo, inicio: m.inicio, dur: plano.cenas[k].duracao, saida });
          cenas.push({ ...base, tipo: 'clipe', caminho: saida });
        }
      }
      cenas[0].abertura = true;
      if (cenas[0].tipo !== 'clipe') cenas[0].gancho = true;

      // edição
      avisar('Montando o vídeo', 0.55);
      const capa = path.join(projeto.pasta, `capa_${versao}.jpg`);
      const folha = path.join(projeto.pasta, `folha_${versao}.jpg`);
      const tmp = await montarEditado({
        trabalho, cenas, plano, voz: wav, roteiro: { nicho: produto.nicho, formato: produto.nicho === 'moda' ? 'pessoa' : 'produto' }, // roupa: o título não vai no meio do look
        produto: { nome: produto.nome, desconto_pct: 0 }, cfg, log, capa, folha, filmagemReal: true,
        musica: v.soMusica ? musicaSo : musicaEscolhida, musicaVolume: v.soMusica ? Math.max(0.5, op.musica.volume) : op.musica.volume,
        abaixarMusica: op.musica.abaixar, textos: op.textos.ativo, estiloTexto: op.textos.estilo, palavraChave: true,
        legendas: op.legendas && !v.soMusica,
        figurinha: ['figurinha', 'as_duas'].includes(op.antiBan) ? (projeto.produto.foto ?? null) : null,
        fotoInicio: ['foto_inicio', 'as_duas'].includes(op.antiBan) ? (projeto.produto.foto ?? null) : null,
      });
      avisar('Finalizando', 0.9);
      const final = path.join(projeto.pasta, `final_${versao}.mp4`);
      rmSync(final, { force: true });
      if (op.qualidade === 'padrao') {
        await ffmpeg(['-i', tmp, '-vf', 'scale=720:1280:flags=lanczos', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'copy', '-movflags', '+faststart', final]);
        rmSync(tmp, { force: true });
      } else renameSync(tmp, final);
      const revisao = await checagemTecnica(final, { duracaoEsperada: plano.total }).catch(() => ({ ok: true, problemas: [] }));
      writeFileSync(path.join(projeto.pasta, `post_${versao}.txt`), `${textoDoPost({ nome: produto.nome, emojis: roteiro.emojis, hashtags: roteiro.hashtags, link: produto.link })}\n`, 'utf8');
      rmSync(trabalho, { recursive: true, force: true });
      const nome = nomeArquivo(slugDoProduto(path.basename(projeto.pasta)), Number(versao.slice(1)));
      const fonte = fonteDasCenas(v.ordem.map((id) => projeto.cenas.find((c) => c.id === id)).filter(Boolean));
      const registro = { versao, nome, criado_em: new Date().toISOString(), fonte, anti_ban: op.antiBan, voz: v.voz, so_musica: v.soMusica, roteiro: roteiro.origem, qualidade: op.qualidade, revisao: revisao.problemas ?? [] };
      projeto.videos = [...(projeto.videos ?? []), registro];
      gravarProjeto(projeto);
      feitos.push(registro);
      log.info(`ShoVideo ${n}/${total}: ${nome} (${v.soMusica ? 'só música' : v.voz}, roteiro ${roteiro.origem}, ${TEXTO_FONTE[fonte]}, anti-ban ${op.antiBan})${revisao.ok === false ? ` — revisão: ${revisao.problemas.join('; ')}` : ''}`);
      aoProgresso({ video: n, total, texto: 'Vídeo pronto', progresso: 1, pronto: true, arquivo: nome, versao, fonte: TEXTO_FONTE[fonte] });
    } catch (e) {
      log.erro(`ShoVideo ${n}/${total}: ${e.stack ?? e.message}`);
      aoProgresso({ video: n, total, texto: 'Não saiu', progresso: 0, erro: `O vídeo ${n} não saiu: ${e.message.split(/\r?\n/)[0]}` });
    }
  }
  return { videos: feitos, pasta: projeto.pasta };
}
