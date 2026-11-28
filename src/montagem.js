// Montagem de vários produtos (fila paralela) + trava global.
// Usado pelo terminal (montar.js) e pelo painel — a mesma lógica nos dois.
import path from 'node:path';
import { montarProduto } from './pipeline.js';
import { executarFila } from './fila.js';
import { gerarParaPostar } from './postagem.js';
import { listarProdutosDoDia, atualizarResumoDia } from './status.js';
import { criarLog } from './log.js';
import { criarTrava } from './trava.js';
import { entregarProduto } from './armazenamento.js';

const log = criarLog();
const trava = criarTrava('montagem');

/** Há uma montagem rodando (neste ou em outro processo)? */
export const estadoMontagem = () => trava.estado();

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

  trava.pegar({ origem, dia: pastaDia ? path.basename(pastaDia) : null, produtos: produtos.length });
  const inicio = Date.now();
  try {
    log.info(`Montagem: ${produtos.length} produto(s), ${Math.min(workers, produtos.length)} worker(s)${refazer ? ', refazendo' : ''}`);
    const resultados = await executarFila(produtos, workers, async (p) => {
      const r = await montarProduto(p, cfg, { refazer, versoes, aoProgresso });
      // vídeos prontos → HD externo (conferidos) e limpeza do SSD
      if (r.versoes.some((v) => v.ok && !v.pulada)) {
        try {
          await entregarProduto(p, cfg);
        } catch (e) {
          log.erro(`${path.basename(p)}: ${e.message}`);
        }
      }
      if (pastaDia) atualizarResumoDia(pastaDia);
      aoProdutoConcluido(r);
      return r;
    });
    let postagem = null;
    if (pastaDia) {
      atualizarResumoDia(pastaDia);
      try {
        postagem = gerarParaPostar(pastaDia, cfg);
      } catch (e) {
        log.erro(e.message);
      }
    }
    return { resultados, postagem, ms: Date.now() - inicio };
  } finally {
    trava.soltar();
  }
}
