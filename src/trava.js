// Trava entre processos (arquivo em logs/ com o pid de quem está rodando).
// Usada para não rodar duas montagens / duas produções ao mesmo tempo,
// seja pelo terminal, pelo painel ou pelo Agendador do Windows.
import { existsSync, readFileSync, writeFileSync, unlinkSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';

function processoVivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // existe, mas sem permissão
  }
}

/**
 * criarTrava("montagem") → { estado(), pegar(info, mensagemOcupada), soltar() }
 * Trava "órfã" (o processo morreu no meio) é considerada livre.
 */
export function criarTrava(nome) {
  const arquivo = path.join(RAIZ, 'logs', `.${nome}.lock`);

  function estado() {
    if (!existsSync(arquivo)) return { rodando: false };
    try {
      const t = JSON.parse(readFileSync(arquivo, 'utf8'));
      if (t.pid && processoVivo(t.pid)) return { rodando: true, ...t };
    } catch {
      /* trava corrompida: trata como livre */
    }
    return { rodando: false };
  }

  function pegar(info = {}, mensagemOcupada = null) {
    const atual = estado();
    if (atual.rodando) {
      const hora = new Date(atual.inicio).toLocaleTimeString('pt-BR');
      throw new Error(mensagemOcupada?.(atual, hora) ?? `Já existe uma ${nome} em andamento (iniciada às ${hora} pelo ${atual.origem}). Aguarde terminar.`);
    }
    mkdirSync(path.dirname(arquivo), { recursive: true });
    writeFileSync(arquivo, JSON.stringify({ pid: process.pid, inicio: new Date().toISOString(), ...info }), 'utf8');
  }

  /** Atualiza dados da trava (ex.: etapa atual da produção), mantendo o dono. */
  function atualizar(mudancas) {
    try {
      const t = JSON.parse(readFileSync(arquivo, 'utf8'));
      if (t.pid === process.pid) writeFileSync(arquivo, JSON.stringify({ ...t, ...mudancas }), 'utf8');
    } catch {
      /* sem trava */
    }
  }

  function soltar() {
    try {
      const t = JSON.parse(readFileSync(arquivo, 'utf8'));
      if (t.pid === process.pid) unlinkSync(arquivo);
    } catch {
      /* já não existe */
    }
  }

  return { estado, pegar, atualizar, soltar };
}
