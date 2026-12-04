// LINKCLIP no FindFlow (casca): a tela do FindFlow chama estas funções; todo o trabalho é do @linkclip/core,
// com os provedores do meu uso pessoal (provedores.js).
import path from 'node:path';
import * as core from '@linkclip/core';
import { carregarConfig } from '../config.js';
import { dataLocal } from '../log.js';
import { lerProjeto, gravarProjeto, ponteShopee, logDoFindFlow, provedoresCaptura, provedoresGeracao, roteiroClaude, armazenamento, analiseFfmpeg } from './provedores.js';

export { lerProjeto, gravarProjeto, ponteShopee, ARQ_PROJETO } from './provedores.js';
export const { OPCOES_PADRAO, normalizarOpcoes, escolherMaterial, problemasDoRoteiro, fonteDasCenas, TEXTO_FONTE, MARCA } = core;

const logGeral = logDoFindFlow('linkclip');

export async function estadoShopee() {
  const p = ponteShopee();
  if (!p) return { disponivel: false, conectada: false };
  try { return await p.estado(); } catch { return { disponivel: true, conectada: false }; }
}

/** Link → projeto com as cenas. Com a Shopee conectada no app, as fotos animadas com IA (Wan) entram se não houver vídeo. */
export function buscarMateriais(texto, { cfg = carregarConfig(), dia = dataLocal(), aoEtapa = () => {}, ponte = ponteShopee(), animar = !!ponte } = {}) {
  return core.buscarMateriais(texto, { provedores: provedoresCaptura({ cfg, dia, ponte, log: logGeral }), aoEtapa, animar });
}

export function adicionarMinhaCena(itemId, nomeArquivo, conteudo) {
  return core.adicionarMinhaCena(itemId, nomeArquivo, conteudo, { provedores: { armazenamento, analise: analiseFfmpeg } });
}

export function gerarRoteiros({ produto, duracao = 15, quantidade = 1, cfg = carregarConfig(), ia = true, base = null }) {
  return core.gerarRoteiros({ produto, duracao, quantidade, base, ia: ia ? roteiroClaude(cfg) : null, log: logGeral });
}

export function reescrever({ produto, texto, duracao = 15, cfg = carregarConfig() }) {
  return core.reescrever({ produto, texto, duracao, ia: roteiroClaude(cfg), log: logGeral });
}

export function gerarVideos({ itemId, opcoes, roteiroEditado = null, frasesTela = null, cfg = carregarConfig(), aoProgresso = () => {}, deveParar = () => false }) {
  const projeto = lerProjeto(itemId);
  const log = logDoFindFlow(projeto ? path.basename(projeto.pasta) : 'linkclip');
  return core.gerarVideos({ itemId, opcoes, roteiroEditado, frasesTela, provedores: provedoresGeracao({ cfg, log }), aoProgresso, deveParar });
}
