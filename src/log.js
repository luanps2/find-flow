// Logger simples: console + logs/AAAA-MM-DD.log (+ ouvintes, usados pelo painel ao vivo)
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';

export function dataLocal(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function horaLocal(d = new Date()) {
  return d.toLocaleTimeString('pt-BR', { hour12: false });
}

const pastaLogs = path.join(RAIZ, 'logs');
const ouvintes = new Set();

/** Registra uma função que recebe cada linha de log ({nivel, contexto, mensagem, hora, linha}). Retorna "cancelar". */
export function ouvirLog(fn) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

function escrever(nivel, msg, contexto) {
  const agora = new Date();
  const linha = `[${dataLocal(agora)} ${horaLocal(agora)}] [${nivel}]${contexto ? ` [${contexto}]` : ''} ${msg}`;
  if (nivel === 'ERRO') console.error(linha);
  else console.log(linha);
  try {
    mkdirSync(pastaLogs, { recursive: true });
    appendFileSync(path.join(pastaLogs, `${dataLocal(agora)}.log`), linha + '\n', 'utf8');
  } catch {
    /* log em arquivo é "melhor esforço" */
  }
  for (const fn of ouvintes) {
    try {
      fn({ nivel, contexto: contexto ?? null, mensagem: msg, hora: horaLocal(agora), linha });
    } catch {
      /* um ouvinte com problema não derruba o log */
    }
  }
}

export function criarLog(contexto) {
  return {
    info: (m) => escrever('INFO', m, contexto),
    aviso: (m) => escrever('AVISO', m, contexto),
    erro: (m) => escrever('ERRO', m, contexto),
  };
}

export const log = criarLog();
