#!/usr/bin/env node
// Vigia a pasta Downloads e distribui os arquivos para os produtos do dia.
//   node src/organizar.js [--dia AAAA-MM-DD] [--pasta <pasta-vigiada>] [--uma-vez]
//
// Um arquivo "003_qualquer.jpg" vai para o produto 003 do dia:
//   nome com "modelo" (imagem) → modelo/     vídeo → clipes/     imagem → fotos/
import { existsSync, readdirSync, statSync, renameSync, copyFileSync, unlinkSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarConfig, RAIZ, pastaDoDia, pastaSaida } from './config.js';
import { dataLocal, criarLog } from './log.js';
import { listarProdutosDoDia, atualizarMaterial, atualizarResumoDia, EXT_IMAGEM, EXT_VIDEO } from './status.js';
import { destinoLivre } from './material.js';

import { ffmpeg } from './exec.js';

const log = criarLog('organizar');
const EXT_INCOMPLETO = new Set(['.crdownload', '.part', '.tmp', '.download', '.partial']);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Para qual subpasta vai o arquivo? (null = não é material) */
export function classificar(nomeArquivo) {
  const ext = path.extname(nomeArquivo).toLowerCase();
  const semPrefixo = nomeArquivo.replace(/^\d{3}_/, '').toLowerCase();
  if (EXT_IMAGEM.has(ext)) return semPrefixo.includes('modelo') ? 'modelo' : 'fotos';
  if (EXT_VIDEO.has(ext)) return 'clipes';
  return null;
}

/** Move entre discos diferentes também (C: → J: não aceita rename). */
function mover(origem, destino) {
  try {
    renameSync(origem, destino);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    copyFileSync(origem, destino);
    unlinkSync(origem);
  }
}

/** O arquivo terminou de baixar? (tamanho parou de mudar) */
async function estavel(arquivo, ms) {
  try {
    const a = statSync(arquivo).size;
    await espera(ms);
    const b = statSync(arquivo).size;
    return a === b && b > 0;
  } catch {
    return false;
  }
}

/**
 * Uma passada: organiza tudo o que estiver pronto na pasta vigiada.
 * Retorna a lista de movimentos [{ arquivo, produto, subpasta }].
 */
export async function organizarUmaVez({ pastaVigiada, pastaDia, estabilidadeMs, avisados = new Set() }) {
  if (!existsSync(pastaVigiada)) throw new Error(`Pasta vigiada não existe: ${pastaVigiada}`);
  const produtos = listarProdutosDoDia(pastaDia);
  const movidos = [];

  const candidatos = readdirSync(pastaVigiada).filter((n) => {
    if (!/^\d{3}_/.test(n)) return false;
    if (EXT_INCOMPLETO.has(path.extname(n).toLowerCase())) return false;
    try {
      return statSync(path.join(pastaVigiada, n)).isFile();
    } catch {
      return false;
    }
  });

  for (const nome of candidatos) {
    const prefixo = nome.slice(0, 3);
    const subpasta = classificar(nome);
    const produto = produtos.find((p) => path.basename(p).startsWith(`${prefixo}_`));
    const chaveAviso = `${nome}`;
    if (!subpasta || !produto) {
      if (!avisados.has(chaveAviso)) {
        log.aviso(`${nome}: ${!subpasta ? 'tipo de arquivo não reconhecido' : `não existe produto ${prefixo} em saida/${path.basename(pastaDia)}/`} — deixado em Downloads`);
        avisados.add(chaveAviso);
      }
      continue;
    }
    const origem = path.join(pastaVigiada, nome);
    if (!(await estavel(origem, estabilidadeMs))) continue; // ainda baixando: tenta na próxima passada
    try {
      mkdirSync(path.join(produto, subpasta), { recursive: true });
      // "003_cena2.mp4" (clipe do Flow para a cena 2) → clipes/cena2.mp4 (substitui o anterior)
      const cena = subpasta === 'clipes' ? nome.match(/^\d{3}_cena(\d+)\.[a-z0-9]+$/i)?.[1] : null;
      const destino = cena ? path.join(produto, subpasta, `cena${cena}.mp4`) : destinoLivre(path.join(produto, subpasta), nome);
      if (cena && path.extname(nome).toLowerCase() !== '.mp4') {
        await ffmpeg(['-i', origem, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', destino]);
        unlinkSync(origem);
      } else {
        mover(origem, destino);
      }
      const st = atualizarMaterial(produto);
      log.info(`${nome} → ${path.basename(produto)}/${subpasta}/  (fotos ${st.material.fotos}, clipes ${st.material.clipes}, modelo ${st.material.modelo} — ${st.etapa})`);
      movidos.push({ arquivo: nome, produto: path.basename(produto), subpasta });
    } catch (e) {
      // arquivo ainda em uso pelo navegador, por exemplo: tenta de novo depois
      if (!avisados.has(`erro:${nome}`)) {
        log.aviso(`${nome}: não consegui mover agora (${e.code ?? e.message}) — vou tentar de novo`);
        avisados.add(`erro:${nome}`);
      }
    }
  }
  if (movidos.length) atualizarResumoDia(pastaDia);
  return movidos;
}

/**
 * Vigia contínuo (usado pelo terminal e pelo painel).
 * Retorna { parar(), ativo(), total() }. aoMover(movidos) é chamado a cada passada com arquivos movidos.
 */
export function iniciarVigia({ pastaVigiada, pastaDia, estabilidadeMs, intervaloMs, aoMover = () => {} }) {
  const opcoes = { pastaVigiada, pastaDia, estabilidadeMs, avisados: new Set() };
  let ativo = true;
  let total = 0;
  let timer = null;
  const ciclo = async () => {
    if (!ativo) return;
    try {
      const m = await organizarUmaVez(opcoes);
      if (m.length) {
        total += m.length;
        aoMover(m);
      }
    } catch (e) {
      log.erro(e.message);
    }
    if (ativo) timer = setTimeout(ciclo, intervaloMs);
  };
  log.info(`Vigiando ${pastaVigiada} → produtos de saida/${path.basename(pastaDia)}/`);
  ciclo();
  return {
    parar() {
      ativo = false;
      clearTimeout(timer);
      log.info(`Organizador parado. ${total} arquivo(s) organizado(s).`);
    },
    ativo: () => ativo,
    total: () => total,
    pastaVigiada,
    dia: path.basename(pastaDia),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const cfg = carregarConfig();
  const dia = valor('--dia') ?? dataLocal();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) {
    console.error(`Data inválida: "${dia}". Use AAAA-MM-DD.`);
    process.exit(1);
  }
  const pastaDia = pastaDoDia(dia);
  const pastaVigiada = path.resolve(valor('--pasta') ?? cfg.organizar.pasta_downloads);
  if (!existsSync(pastaDia)) {
    console.error(`Não há produtos em saida/${dia}/. Rode primeiro: node src/novo.js`);
    process.exit(1);
  }
  const opcoes = { pastaVigiada, pastaDia, estabilidadeMs: cfg.organizar.estabilidade_ms, avisados: new Set() };

  if (args.includes('--uma-vez')) {
    const m = await organizarUmaVez(opcoes);
    console.log(`${m.length} arquivo(s) organizado(s).`);
    return;
  }

  log.info('Nomeie os arquivos com o número do produto: 003_foto1.jpg, 003_modelo.png, 003_clipe.mp4  (Ctrl+C para parar)');
  const vigia = iniciarVigia({ ...opcoes, intervaloMs: cfg.organizar.intervalo_ms });
  process.on('SIGINT', () => {
    vigia.parar();
    process.exit(0);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    log.erro(e.stack ?? e.message);
    process.exit(1);
  });
}
