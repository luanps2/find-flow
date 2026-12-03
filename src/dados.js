// Arquivos de dados da aplicação em dados/ (histórico da mineração, tempos medidos…).
// Ficam fora do git. Gravação atômica (arquivo temporário + rename).
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';

// FINDFLOW_DADOS: outra pasta (testes automáticos não mexem nos seus dados)
export const PASTA_DADOS = process.env.FINDFLOW_DADOS || path.join(RAIZ, 'dados');

export function lerDados(nome, padrao) {
  const arq = path.join(PASTA_DADOS, nome);
  if (!existsSync(arq)) return structuredClone(padrao);
  try {
    return JSON.parse(readFileSync(arq, 'utf8'));
  } catch {
    return structuredClone(padrao);
  }
}

export function gravarDados(nome, valor) {
  mkdirSync(PASTA_DADOS, { recursive: true });
  const arq = path.join(PASTA_DADOS, nome);
  const tmp = `${arq}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(valor, null, 2) + '\n', 'utf8');
  renameSync(tmp, arq);
}

/** Lê o JSON de um arquivo qualquer (null se não existir / inválido). */
export function lerJson(arq) {
  try {
    return JSON.parse(readFileSync(arq, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

export function gravarJson(arq, valor) {
  mkdirSync(path.dirname(arq), { recursive: true });
  const tmp = `${arq}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(valor, null, 2) + '\n', 'utf8');
  renameSync(tmp, arq);
}

/** Espera ms milissegundos. */
export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
