// Chaves das APIs: ficam SÓ no arquivo .env (ignorado pelo git).
// Lido com o próprio Node (process.loadEnvFile) — sem dependência extra.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';

export const ARQ_ENV = path.join(RAIZ, '.env');

/** Nomes das chaves usadas e para que servem (mostrado na aba Configurações). */
export const CHAVES = {
  SHOPEE_APP_ID: 'Shopee Affiliate Open API — App ID',
  SHOPEE_APP_SECRET: 'Shopee Affiliate Open API — Secret',
  GEMINI_API_KEY: 'Google Gemini (imagens Nano Banana e vídeo Omni Flash)',
};

let carregado = false;
let doArquivo = new Set(); // variáveis que vieram do .env (as do Windows nunca são apagadas)

/** Carrega o .env uma vez (variáveis já definidas no sistema têm prioridade). */
export function carregarEnv({ recarregar = false } = {}) {
  if (carregado && !recarregar) return;
  carregado = true;
  // loadEnvFile não sobrescreve o que já existe em process.env; para "recarregar"
  // (o usuário editou o .env com o painel aberto) apaga antes só o que veio do arquivo.
  if (recarregar) for (const k of doArquivo) delete process.env[k];
  doArquivo = new Set();
  if (!existsSync(ARQ_ENV)) return;
  try {
    const antes = new Set(Object.keys(process.env));
    process.loadEnvFile(ARQ_ENV);
    for (const k of Object.keys(process.env)) if (!antes.has(k)) doArquivo.add(k);
  } catch (e) {
    console.error(`Não consegui ler o .env: ${e.message}`);
  }
}

export function chave(nome) {
  carregarEnv();
  const v = process.env[nome];
  return v && v.trim() ? v.trim() : null;
}

export const temShopee = () => !!(chave('SHOPEE_APP_ID') && chave('SHOPEE_APP_SECRET'));
export const temGemini = () => !!chave('GEMINI_API_KEY');

/** { NOME: { descricao, configurada } } — NUNCA devolve o valor da chave. */
export function statusChaves() {
  carregarEnv({ recarregar: true });
  return Object.fromEntries(Object.entries(CHAVES).map(([k, descricao]) => [k, { descricao, configurada: !!chave(k) }]));
}
