#!/usr/bin/env node
// Confere os roteiros sem montar nada (formato, preço, duração estimada, textos).
//   node src/validar.js <pasta-do-produto>
//   node src/validar.js --dia AAAA-MM-DD
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { carregarConfig, RAIZ, pastaDoDia, pastaSaida } from './config.js';
import { validarRoteiro, estimarDuracao } from './roteiro.js';
import { avisosRodizio } from './modelos.js';
import { listarProdutosDoDia } from './status.js';
import { dataLocal } from './log.js';

const args = process.argv.slice(2);
const cfg = carregarConfig();
let pastas;
if (args.includes('--dia') || args.length === 0) {
  const dia = args.includes('--dia') ? args[args.indexOf('--dia') + 1] : dataLocal();
  pastas = listarProdutosDoDia(pastaDoDia(dia, cfg));
} else {
  pastas = [path.resolve(args[0])];
}

let comErro = 0;
for (const pasta of pastas) {
  const nome = path.basename(pasta);
  const arq = path.join(pasta, 'roteiro.json');
  if (!existsSync(arq)) {
    console.log(`…  ${nome}: sem roteiro.json`);
    continue;
  }
  let roteiro;
  try {
    roteiro = JSON.parse(readFileSync(arq, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    console.log(`✘  ${nome}: JSON inválido — ${e.message}`);
    comErro++;
    continue;
  }
  const { erros, avisos, versoes } = validarRoteiro(roteiro, cfg);
  const durs = (versoes ?? []).map((v) => `${v.id} ~${estimarDuracao(v, cfg).toFixed(1)}s`).join(', ');
  console.log(`${erros.length ? '✘ ' : avisos.length ? '⚠ ' : '✔ '} ${nome}: ${versoes?.length ?? 0} versão(ões) — ${durs}`);
  for (const e of erros) console.log(`     ERRO: ${e}`);
  for (const a of avisos) console.log(`     aviso: ${a}`);
  if (erros.length) comErro++;
}
// rodízio de modelos (B7): a mesma pessoa em vários produtos do dia, havendo outra folha que serviria
const roteirosDia = pastas.map((p) => {
  try {
    return { nome: path.basename(p), roteiro: JSON.parse(readFileSync(path.join(p, 'roteiro.json'), 'utf8').replace(/^﻿/, '')) };
  } catch {
    return null;
  }
}).filter(Boolean);
for (const a of avisosRodizio(roteirosDia, cfg)) console.log(`⚠  rodízio de modelos: ${a}`);
process.exit(comErro ? 1 : 0);
