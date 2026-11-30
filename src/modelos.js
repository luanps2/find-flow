// FOLHAS DE MODELO (character sheets) do usuário — C:\FindFlow\modelos\<nome>.png + modelos.json (perfis).
// Com pessoa no vídeo, a folha do perfil vai ao Qwen como image_2 ("the person is exactly the model from image 2").
// A folha tem um painel de texto à direita (nome, idade, nicho…): a referência enviada é RECORTADA sem ele,
// para nenhum texto vazar para a imagem gerada. O recorte fica em modelos/_ref/<nome>.jpg.
import { existsSync, readdirSync, readFileSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { ffmpeg } from './exec.js';

const EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
/** Fração da largura da folha ocupada pelas fotos (o resto é o painel de texto). Medido nas 9 folhas. */
export const FRACAO_FOTOS = 0.826;

export const pastaModelos = (cfg) => cfg.armazenamento?.modelos ?? 'C:/FindFlow/modelos';

function lerPerfis(pasta) {
  const arq = path.join(pasta, 'modelos.json');
  if (!existsSync(arq)) return {};
  try {
    return JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, '')).folhas ?? {};
  } catch {
    return {};
  }
}

/** Folhas disponíveis: [{ nome, arquivo, genero, perfil_pt, perfil_en, nichos, voz_edge, descrita }]. */
export function listarFolhas(cfg) {
  const pasta = pastaModelos(cfg);
  if (!existsSync(pasta)) return [];
  const perfis = lerPerfis(pasta);
  return readdirSync(pasta)
    .filter((n) => EXT.has(path.extname(n).toLowerCase()) && !n.startsWith('_'))
    .sort((a, b) => a.localeCompare(b, 'pt-BR'))
    .map((n) => {
      const nome = path.basename(n, path.extname(n));
      const p = perfis[nome] ?? {};
      return {
        nome,
        arquivo: path.join(pasta, n),
        genero: p.genero ?? (/^homem/i.test(nome) ? 'homem' : /^mulher/i.test(nome) ? 'mulher' : null),
        perfil_pt: p.perfil_pt ?? '',
        perfil_en: p.perfil_en ?? '',
        nichos: p.nichos ?? [],
        voz_edge: p.voz_edge ?? '', // voz do edge-tts que combina com a pessoa
        descrita: !!perfis[nome],
      };
    });
}

export const acharFolha = (cfg, nome) => (nome ? listarFolhas(cfg).find((f) => f.nome === nome) ?? null : null);

/** Referência da folha para o Qwen (sem o painel de texto), em cache. Retorna o caminho ou null. */
export async function referenciaFolha(cfg, nome) {
  const folha = acharFolha(cfg, nome);
  if (!folha) return null;
  const pastaRef = path.join(pastaModelos(cfg), '_ref');
  mkdirSync(pastaRef, { recursive: true });
  const destino = path.join(pastaRef, `${nome}.jpg`);
  if (!existsSync(destino) || statSync(destino).mtimeMs < statSync(folha.arquivo).mtimeMs) {
    await ffmpeg(['-i', folha.arquivo, '-vf',
      `crop=trunc(iw*${FRACAO_FOTOS}/2)*2:ih:0:0,scale='min(1536,iw)':-2:flags=lanczos`, '-q:v', '2', destino]);
  }
  return destino;
}

/** Lista das folhas para o pedido de roteiros (o Claude escolhe pelo perfil e pelo nicho). */
export function textoFolhas(cfg) {
  const folhas = listarFolhas(cfg);
  if (!folhas.length) return 'nenhuma folha de modelo disponível (use "folha": null)';
  return folhas.map((f) => `${f.nome} — ${f.perfil_pt || 'sem descrição'}${f.nichos.length ? ` (nicho: ${f.nichos.join(', ')})` : ''}`).join('; ');
}
