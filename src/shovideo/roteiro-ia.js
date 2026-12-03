// SHOVIDEO (desktop) — roteiro escrito por IA (claude -p), com as regras da casa. Sem o Claude, ou se a resposta vier
// fora das regras, entram os modelos prontos do núcleo (roteiroModelo). No Android, a mesma ideia usa o Gemini.
import { carregarConfig } from '../config.js';
import { localizarClaude, perguntarClaude } from '../claude.js';
import { criarLog } from '../log.js';
import { roteiroModelo, problemasDoRoteiro, dividirEmCenas, destacarPalavra, MAX_ROTEIRO, CTA_TELA } from '../../shovideo/nucleo/roteiro.ts';

const log = criarLog('shovideo');
const PALAVRAS = { 12: 30, 15: 38, 20: 50 };
const PAPEIS = ['gancho', 'detalhe', 'beneficio', 'prova', 'cta'];

function pedido({ produto, duracao, quantidade, base = null }) {
  return [
    `Você escreve roteiros curtos de vídeo de venda (Shopee Vídeo/TikTok) em português do Brasil, falados por um narrador.`,
    `Produto: "${produto.nome}"${produto.loja ? ` · loja ${produto.loja_tipo === 'oficial' ? 'oficial ' : ''}${produto.loja}` : ''}.`,
    base ? `Reescreva este roteiro com outras palavras, mantendo a ideia: """${base}"""` : '',
    `Escreva ${quantidade} roteiro(s) DIFERENTES entre si (ganchos e frases diferentes), cada um com cerca de ${PALAVRAS[duracao] ?? 38} palavras (${duracao} s falados).`,
    `Cada roteiro tem 5 partes, nesta ordem: gancho (prende em 2 s), detalhe (algo visível do produto), benefício, prova (algo verdadeiro: loja oficial, o que aparece no vídeo), chamada final.`,
    `Regras: NUNCA preço, valor, "R$", "%" ou desconto; NUNCA "link na bio" ou "link na descrição"; nada de depoimento em 1ª pessoa ("eu comprei", "eu uso");`,
    `não invente funções que o nome do produto não diz; a chamada final convida para o carrinho (ex.: "Pega o seu no carrinho aqui embaixo!").`,
    `Para cada parte, um texto curto para a tela (2 a 4 palavras, com OUTRAS palavras que a fala) com UMA palavra-chave em CAIXA ALTA (ex.: "Manga com BABADO"). Na chamada final, o texto da tela é "${CTA_TELA}".`,
    `Responda SÓ com JSON, sem comentários: {"roteiros":[{"partes":[{"fala":"...","tela":"..."}, ... 5 partes]}]}`,
  ].filter(Boolean).join('\n');
}

function lerJson(texto) {
  const i = texto.indexOf('{');
  const f = texto.lastIndexOf('}');
  return JSON.parse(texto.slice(i, f + 1));
}

/** Roteiro (formato do núcleo) a partir das partes da IA; null se quebrar as regras. */
function doIa(r, modelo) {
  const partes = (r?.partes ?? []).slice(0, 5);
  if (partes.length !== 5) return null;
  const cenas = partes.map((p, i) => ({
    papel: PAPEIS[i], narracao: String(p.fala ?? '').trim(),
    titulo: i === 4 ? CTA_TELA : destacarPalavra(String(p.tela ?? '').trim()),
  }));
  const texto = cenas.map((c) => c.narracao).join(' ');
  if (!texto || texto.length > MAX_ROTEIRO || problemasDoRoteiro(texto).length || cenas.some((c) => !c.narracao || !c.titulo)) return null;
  return { texto, cenas, emojis: modelo.emojis, hashtags: modelo.hashtags };
}

/**
 * `quantidade` roteiros diferentes. Usa o Claude quando ele está neste PC (e `ia` não é false); o que faltar ou vier
 * fora das regras sai dos modelos. Retorna [{ ...Roteiro, origem: 'ia'|'modelo' }].
 */
export async function gerarRoteiros({ produto, duracao = 15, quantidade = 1, cfg = carregarConfig(), ia = true, base = null }) {
  const modelos = Array.from({ length: quantidade }, (_, i) => roteiroModelo(produto, { duracao, variante: i }));
  let daIa = [];
  if (ia && localizarClaude(cfg)) {
    try {
      const r = lerJson(await perguntarClaude({ cfg, pedido: pedido({ produto, duracao, quantidade, base }), timeoutMs: 180000 }));
      daIa = (r.roteiros ?? []).map((x, i) => doIa(x, modelos[i] ?? modelos[0]));
    } catch (e) {
      log.aviso(`ShoVideo: roteiro com IA não saiu (${e.message.split(/\r?\n/)[0]}) — usando os modelos`);
    }
  }
  return modelos.map((m, i) => (daIa[i] ? { ...daIa[i], origem: 'ia' } : { ...m, origem: 'modelo' }));
}

/** "Reescrever com IA": um roteiro novo a partir do texto atual. */
export async function reescrever({ produto, texto, duracao = 15, cfg = carregarConfig() }) {
  const [r] = await gerarRoteiros({ produto, duracao, quantidade: 1, cfg, base: texto });
  return r;
}

/** Roteiro livre (editado por você) → cenas, com os textos da tela informados (ou os do roteiro de base). */
export function roteiroDoTexto({ texto, frasesTela, base }) {
  const n = base.cenas.length;
  const falas = dividirEmCenas(texto, n);
  const cenas = base.cenas.map((c, i) => ({ ...c, narracao: falas[i] || c.narracao, titulo: frasesTela?.[i] ?? c.titulo }));
  return { ...base, texto: cenas.map((c) => c.narracao).join(' '), cenas };
}
