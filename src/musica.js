// MÚSICA DE FUNDO (passo 5.7) — desligada por padrão (só voz + efeitos, como no /edit). Três opções
// (config musica.modo e, por produto, produto.json → "musica": { "modo", "arquivo"?, "estilo"? }):
//   "nenhuma"  sem música (padrão);
//   "gerar"    trilha instrumental gerada no ComfyUI (ACE-Step 1.5, licença MIT) no estilo do nicho e na duração exata
//              do vídeo → <produto>/musica/trilha_vN.flac. Roda na GPU depois dos clipes (nunca junto com o LTX);
//   "minhas"   biblioteca do usuário em assets/musicas/ (upload no painel, com nome e estilo em biblioteca.json):
//              uma música específica ou sorteada pelo estilo do nicho.
// A mixagem (src/edicao/montar.js) põe a música 10–12 dB abaixo da voz, com ducking, e o master fica em −14 LUFS.
import { existsSync, mkdirSync, readdirSync, writeFileSync, unlinkSync, renameSync } from 'node:fs';
import path from 'node:path';
import { lerJson } from './dados.js';
import { lerVersoes, estimarDuracao } from './roteiro.js';
import { dadosNicho, ESTILOS_MUSICA } from './edicao/nichos.js';
import { criarLog } from './log.js';
import { estadoComfy, executarWorkflow, baixarSaida, apagarDoComfy } from './provedores/comfy/cliente.js';
import { workflowMusica } from './provedores/comfy/workflows.js';
import { registrarTempo } from './tempos.js';

export const MODOS = ['nenhuma', 'gerar', 'minhas'];
const EXT = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus']);
const TOM = { maior: ['C major', 'G major', 'D major', 'F major', 'A major'], menor: ['A minor', 'E minor', 'D minor', 'C minor'] };
const MENOR = new Set(['tech', 'cinema', 'moda', 'fitness']);

// ------------------------------------------------------------------ biblioteca (Minhas músicas)
const arqBiblioteca = (cfg) => path.join(cfg.musica.pasta, 'biblioteca.json');

/** Músicas da biblioteca: [{ arquivo, nome, estilo }] (arquivos da pasta + nome/estilo do biblioteca.json). */
export function listarBiblioteca(cfg) {
  const pasta = cfg.musica.pasta;
  if (!existsSync(pasta)) return [];
  const dados = lerJson(arqBiblioteca(cfg)) ?? {};
  return readdirSync(pasta)
    .filter((n) => EXT.has(path.extname(n).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, 'pt-BR'))
    .map((n) => ({ arquivo: n, nome: dados[n]?.nome ?? path.basename(n, path.extname(n)), estilo: dados[n]?.estilo ?? null }));
}

/** Nome limpo para gravar o arquivo enviado (sem caminho, sem caracteres problemáticos). */
export function nomeSeguro(nome) {
  const extOriginal = path.extname(String(nome));
  const ext = extOriginal.toLowerCase();
  const base = path.basename(String(nome), extOriginal).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'musica';
  return `${base}${ext}`;
}

/** Guarda uma música enviada pelo painel (conteúdo em Buffer) com nome e estilo. Retorna o item. */
export function salvarNaBiblioteca(cfg, { nomeArquivo, conteudo, nome, estilo }) {
  const arquivo = nomeSeguro(nomeArquivo);
  if (!EXT.has(path.extname(arquivo))) throw new Error('Formato não aceito (use mp3, wav, m4a, ogg ou flac)');
  if (estilo && !ESTILOS_MUSICA[estilo]) throw new Error(`Estilo desconhecido: ${estilo}`);
  mkdirSync(cfg.musica.pasta, { recursive: true });
  writeFileSync(path.join(cfg.musica.pasta, arquivo), conteudo);
  atualizarBiblioteca(cfg, arquivo, { nome: String(nome || path.basename(arquivo, path.extname(arquivo))).slice(0, 80), estilo: estilo || null });
  return listarBiblioteca(cfg).find((m) => m.arquivo === arquivo);
}

export function atualizarBiblioteca(cfg, arquivo, dados) {
  const arq = arqBiblioteca(cfg);
  const atual = lerJson(arq) ?? {};
  atual[arquivo] = { ...(atual[arquivo] ?? {}), ...dados };
  writeFileSync(arq, JSON.stringify(atual, null, 2) + '\n', 'utf8');
}

export function removerDaBiblioteca(cfg, arquivo) {
  const nome = path.basename(String(arquivo));
  const alvo = path.join(cfg.musica.pasta, nome);
  if (existsSync(alvo)) unlinkSync(alvo);
  const atual = lerJson(arqBiblioteca(cfg)) ?? {};
  delete atual[nome];
  writeFileSync(arqBiblioteca(cfg), JSON.stringify(atual, null, 2) + '\n', 'utf8');
}

// ------------------------------------------------------------------ escolha por produto
/** Configuração de música de um produto: a do produto.json (card) ou a do config (gaveta). */
export function musicaDoProduto(produto, cfg) {
  const p = produto?.musica ?? {};
  const modo = MODOS.includes(p.modo) ? p.modo : MODOS.includes(cfg.musica?.modo) ? cfg.musica.modo : 'nenhuma';
  return { modo, arquivo: p.arquivo ?? null, estilo: p.estilo ?? null };
}

/** Estilo da trilha do produto: o escolhido no card ou o do nicho do roteiro. */
export const estiloDoProduto = (roteiro, escolha) => (escolha?.estilo && ESTILOS_MUSICA[escolha.estilo] ? escolha.estilo : dadosNicho(roteiro?.nicho).musica);

const arquivoTrilha = (pasta, id) => path.join(pasta, 'musica', `trilha_${id}.flac`);

/**
 * Música de uma versão (arquivo) ou null. "minhas": a escolhida ou sorteada pelo estilo (cada versão uma diferente);
 * "gerar": a trilha gerada para a versão (se a geração falhou, segue sem música).
 */
export async function escolherMusica({ pasta, roteiro, produto, versao, indice = 0, cfg, log }) {
  const escolha = musicaDoProduto(produto, cfg);
  if (escolha.modo === 'nenhuma') return null;
  if (escolha.modo === 'gerar') {
    const arq = arquivoTrilha(pasta, versao.id);
    if (existsSync(arq)) return arq;
    log?.aviso(`[${versao.id}] trilha gerada não encontrada — sem música`);
    return null;
  }
  const lista = listarBiblioteca(cfg);
  if (!lista.length) {
    log?.aviso('Minhas músicas: a biblioteca está vazia — sem música');
    return null;
  }
  if (escolha.arquivo) {
    const m = lista.find((x) => x.arquivo === escolha.arquivo);
    if (m) return path.join(cfg.musica.pasta, m.arquivo);
    log?.aviso(`Minhas músicas: "${escolha.arquivo}" não está mais na biblioteca — sorteando pelo estilo`);
  }
  const estilo = estiloDoProduto(roteiro, escolha);
  const doEstilo = lista.filter((m) => m.estilo === estilo);
  const opcoes = doEstilo.length ? doEstilo : lista;
  // sorteio estável por produto, diferente por versão
  const semente = [...path.basename(pasta)].reduce((s, c) => s + c.charCodeAt(0), 0);
  return path.join(cfg.musica.pasta, opcoes[(semente + indice) % opcoes.length].arquivo);
}

// ------------------------------------------------------------------ geração (ComfyUI, ACE-Step)
/** Produto precisa de trilha gerada? → ids das versões sem trilha. */
export function trilhasFaltando(pasta, cfg) {
  const produto = lerJson(path.join(pasta, 'produto.json')) ?? {};
  if (musicaDoProduto(produto, cfg).modo !== 'gerar') return [];
  const roteiro = lerJson(path.join(pasta, 'roteiro.json'));
  if (!roteiro) return [];
  return lerVersoes(roteiro).map((v) => v.id).filter((id) => !existsSync(arquivoTrilha(pasta, id)));
}

/**
 * Gera as trilhas que faltam de UM produto (1 por versão, seeds diferentes), no estilo do nicho e na duração exata.
 * Chamada pela produção depois de todos os clipes (o LTX já saiu da GPU). Retorna { geradas, falhas }.
 */
export async function gerarTrilhasProduto({ pasta, cfg, aoLinha = () => {} }) {
  const out = { geradas: 0, falhas: [] };
  const faltam = trilhasFaltando(pasta, cfg);
  if (!faltam.length) return out;
  const nome = path.basename(pasta);
  const log = criarLog(nome);
  const st = await estadoComfy(cfg);
  if (!st.online) {
    out.falhas.push(`ComfyUI ${st.erro ?? 'indisponível'} — sem música`);
    return out;
  }
  const roteiro = lerJson(path.join(pasta, 'roteiro.json'));
  const produto = lerJson(path.join(pasta, 'produto.json')) ?? {};
  const estilo = estiloDoProduto(roteiro, musicaDoProduto(produto, cfg));
  const e = ESTILOS_MUSICA[estilo] ?? ESTILOS_MUSICA.casa;
  const versoes = lerVersoes(roteiro);
  mkdirSync(path.join(pasta, 'musica'), { recursive: true });
  aoLinha(`${nome}: gerando ${faltam.length} trilha(s) "${e.nome}" (ACE-Step)`);
  for (const [i, id] of faltam.entries()) {
    const v = versoes.find((x) => x.id === id);
    const duracao = Math.ceil(estimarDuracao(v, cfg)) + 1;
    const tons = MENOR.has(estilo) ? TOM.menor : TOM.maior;
    try {
      const { workflow, seed, no_saida } = workflowMusica({ tags: e.tags, bpm: e.bpm, tom: tons[i % tons.length], duracao });
      const r = await executarWorkflow(cfg, workflow, { tipo: 'imagem', aoLinha });
      const saida = r.saidas.find((x) => x.no === no_saida) ?? r.saidas[0];
      if (!saida) throw new Error('o ComfyUI não devolveu o áudio');
      const tmp = `${arquivoTrilha(pasta, id)}.tmp`;
      await baixarSaida(cfg, saida, tmp);
      renameSync(tmp, arquivoTrilha(pasta, id));
      apagarDoComfy(cfg, saida);
      registrarTempo('musica', r.segundos, { duracao });
      writeFileSync(path.join(pasta, 'musica', `trilha_${id}.json`), JSON.stringify({ estilo, tags: e.tags, bpm: e.bpm, seed, duracao }, null, 2), 'utf8');
      out.geradas++;
      log.info(`Trilha ${id}: ${e.nome}, ${duracao} s (${r.segundos}s, seed ${seed})`);
    } catch (err) {
      out.falhas.push(`trilha ${id}: ${err.message} — sem música`);
      log.aviso(`Trilha ${id}: ${err.message}`);
    }
  }
  return out;
}

/** Lista de estilos para o painel: [{ id, nome }]. */
export const estilosMusica = () => Object.entries(ESTILOS_MUSICA).map(([id, e]) => ({ id, nome: e.nome }));
