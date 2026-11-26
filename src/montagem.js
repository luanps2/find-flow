// Montagem de vários produtos (fila paralela) + trava global.
// Usado pelo terminal (montar.js) e pelo painel — a mesma lógica nos dois.
import { existsSync, readFileSync, writeFileSync, unlinkSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';
import { montarProduto } from './pipeline.js';
import { executarFila } from './fila.js';
import { gerarParaPostar } from './postagem.js';
import { listarProdutosDoDia, atualizarResumoDia } from './status.js';
import { criarLog } from './log.js';

const log = criarLog();
const ARQ_TRAVA = path.join(RAIZ, 'logs', '.montagem.lock');

function processoVivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // existe, mas sem permissão
  }
}

/** Há uma montagem rodando (neste ou em outro processo)? */
export function estadoMontagem() {
  if (!existsSync(ARQ_TRAVA)) return { rodando: false };
  try {
    const t = JSON.parse(readFileSync(ARQ_TRAVA, 'utf8'));
    if (t.pid && processoVivo(t.pid)) return { rodando: true, ...t };
  } catch {
    /* trava corrompida: trata como livre */
  }
  return { rodando: false }; // trava "órfã" (processo morreu): considera livre
}

function pegarTrava(info) {
  const atual = estadoMontagem();
  if (atual.rodando) {
    throw new Error(`Já existe uma montagem em andamento (iniciada às ${new Date(atual.inicio).toLocaleTimeString('pt-BR')} pelo ${atual.origem}). Aguarde terminar.`);
  }
  mkdirSync(path.dirname(ARQ_TRAVA), { recursive: true });
  writeFileSync(ARQ_TRAVA, JSON.stringify({ pid: process.pid, inicio: new Date().toISOString(), ...info }), 'utf8');
}

function soltarTrava() {
  try {
    const t = JSON.parse(readFileSync(ARQ_TRAVA, 'utf8'));
    if (t.pid === process.pid) unlinkSync(ARQ_TRAVA);
  } catch {
    /* já não existe */
  }
}

/**
 * Monta produtos com N workers, atualiza resumo.json e _PARA_POSTAR.
 * @param pastaDia  pasta do dia (para resumo/postagem); pode ser null
 * @param pastas    produtos a montar (padrão: todos do dia)
 * @param versoes   só essas versões (ex.: ["v2"]) — usado pelo "Refazer" do painel
 * @param origem    "terminal" ou "painel" (aparece na mensagem da trava)
 */
export async function executarMontagem({
  cfg, pastaDia = null, pastas = null, workers = cfg.workers, refazer = false, versoes = null,
  origem = 'terminal', aoProgresso = () => {}, aoProdutoConcluido = () => {},
}) {
  const produtos = pastas ?? listarProdutosDoDia(pastaDia);
  if (produtos.length === 0) throw new Error(`Nenhum produto encontrado${pastaDia ? ` em ${pastaDia}` : ''}`);

  pegarTrava({ origem, dia: pastaDia ? path.basename(pastaDia) : null, produtos: produtos.length });
  const inicio = Date.now();
  try {
    log.info(`Montagem: ${produtos.length} produto(s), ${Math.min(workers, produtos.length)} worker(s)${refazer ? ', refazendo' : ''}`);
    const resultados = await executarFila(produtos, workers, async (p) => {
      const r = await montarProduto(p, cfg, { refazer, versoes, aoProgresso });
      if (pastaDia) atualizarResumoDia(pastaDia);
      aoProdutoConcluido(r);
      return r;
    });
    let postagem = null;
    if (pastaDia) {
      atualizarResumoDia(pastaDia);
      try {
        postagem = gerarParaPostar(pastaDia);
      } catch (e) {
        log.erro(e.message);
      }
    }
    return { resultados, postagem, ms: Date.now() - inicio };
  } finally {
    soltarTrava();
  }
}
