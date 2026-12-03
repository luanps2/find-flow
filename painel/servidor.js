#!/usr/bin/env node
// Painel web local da esteira.  npm run painel  →  http://localhost:3333
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarConfig, pastaDoDia } from '../src/config.js';
import { ouvirLog, criarLog, dataLocal } from '../src/log.js';
import { receberDaExtensao, tokenConfere } from '../src/link/extensao.js';
import { conectarSSE, emitir } from './eventos.js';
import { criarApi } from './api.js';

const log = criarLog('painel');
const cfg = carregarConfig();
const PORTA = Number(process.env.PORTA_PAINEL) || cfg.painel?.porta || 3333;
const HOST = '127.0.0.1'; // acesso só deste computador

const app = express();
app.disable('x-powered-by');

// ---- segurança: só aceita pedidos da própria página do painel ----
const hostsOk = new Set([`localhost:${PORTA}`, `127.0.0.1:${PORTA}`]);

// ---- extensão "Enviar ao FindFlow" (fase L1b): porta única, estreita, só com o token de pareamento ----
// Vem de chrome-extension:// (outra origem), por isso fica ANTES da trava geral; confere host e token por conta própria.
app.use('/api/extensao', express.json({ limit: '8mb' }), (req, res, next) => {
  if (!hostsOk.has(req.headers.host)) return res.status(403).send('Acesso negado');
  if (!tokenConfere(req.headers['x-findflow-token'])) return res.status(401).json({ erro: 'Código do FindFlow errado. Copie de novo na engrenagem → Extensão do navegador.' });
  next();
});
app.get('/api/extensao/ping', (_req, res) => res.json({ ok: true }));
app.post('/api/extensao/receber', async (req, res) => {
  try {
    const cfg = carregarConfig();
    const r = await receberDaExtensao(req.body, { pastaDia: pastaDoDia(dataLocal(), cfg) });
    emitir('mudanca', { dia: dataLocal() });
    res.json({ ok: true, nome: r.produto.nome, ...r.resumo, avisos: r.avisos });
  } catch (e) {
    res.status(400).json({ erro: e.message });
  }
});
const origensOk = new Set([...hostsOk].map((h) => `http://${h}`));
app.use((req, res, next) => {
  // Host errado = possível "DNS rebinding" (site externo apontando para 127.0.0.1)
  if (!hostsOk.has(req.headers.host)) return res.status(403).send('Acesso negado');
  const mutacao = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (mutacao) {
    const origem = req.headers.origin;
    // Origin de outro site = tentativa de outro site acionar a esteira
    if (origem && !origensOk.has(origem)) return res.status(403).json({ erro: 'Origem não permitida' });
    // cabeçalho próprio: força o "preflight" do navegador para outros sites (que nunca é aprovado)
    if (req.headers['x-painel'] !== '1') return res.status(403).json({ erro: 'Pedido sem o cabeçalho do painel' });
  }
  next();
});

// ---- tempo real ----
app.get('/api/eventos', conectarSSE);
ouvirLog((linha) => emitir('log', linha));

// ---- API + página ----
const { api } = criarApi();
app.use('/api', api);
const publico = path.join(path.dirname(fileURLToPath(import.meta.url)), 'publico');
app.use(express.static(publico, { index: 'index.html', extensions: ['html'] }));

const servidor = app.listen(PORTA, HOST, () => {
  log.info(`Painel no ar: http://localhost:${PORTA}  (Ctrl+C para fechar)`);
});
servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    log.erro(`A porta ${PORTA} já está em uso. O painel já está aberto em outra janela? Feche-a ou mude "painel.porta" no config.json.`);
  } else {
    log.erro(e.message);
  }
  process.exit(1);
});
process.on('SIGINT', () => {
  log.info('Painel encerrado.');
  process.exit(0);
});
