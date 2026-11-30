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

// ------------------------------------------------------------------ rodízio de modelos (B7)
/**
 * Quantas vezes cada folha foi usada nos roteiros dos últimos `dias` (pastas de dia em armazenamento.trabalho).
 * Retorna { [folha]: n }.
 */
export function usoRecenteFolhas(cfg, { dias = 7, hoje = new Date() } = {}) {
  const raiz = cfg.armazenamento?.trabalho;
  const uso = {};
  if (!raiz || !existsSync(raiz)) return uso;
  const limite = new Date(hoje.getTime() - dias * 86400000).toISOString().slice(0, 10);
  const ate = hoje.toISOString().slice(0, 10); // dias de teste (2030-…) não contam
  for (const dia of readdirSync(raiz).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= limite && d <= ate)) {
    const pastaDia = path.join(raiz, dia);
    for (const p of readdirSync(pastaDia).filter((x) => /^\d{3}_/.test(x))) {
      try {
        const r = JSON.parse(readFileSync(path.join(pastaDia, p, 'roteiro.json'), 'utf8').replace(/^﻿/, ''));
        if (r.folha && r.formato !== 'produto') uso[r.folha] = (uso[r.folha] ?? 0) + 1;
      } catch { /* sem roteiro */ }
    }
  }
  return uso;
}

/** Texto do rodízio para o pedido de roteiros. */
export function textoRodizio(cfg) {
  const uso = usoRecenteFolhas(cfg);
  const folhas = listarFolhas(cfg);
  if (folhas.length < 2) return '';
  const lista = folhas.map((f) => `${f.nome} ${uso[f.nome] ?? 0}`).join(', ');
  return `Rodízio de modelos: quando mais de uma folha servir para o perfil e o nicho, escolha a MENOS usada nos últimos 7 dias (uso: ${lista}) e não repita a mesma folha em dois produtos do mesmo dia.`;
}

/**
 * Aviso do dia (B7): a mesma folha em 2+ produtos do dia quando havia outra do mesmo gênero que serve ao nicho.
 * roteiros: [{ nome, roteiro }]. Retorna [texto].
 */
export function avisosRodizio(roteiros, cfg) {
  const folhas = listarFolhas(cfg);
  const porFolha = {};
  for (const { nome, roteiro } of roteiros) {
    if (roteiro?.folha && roteiro.formato !== 'produto') (porFolha[roteiro.folha] ??= []).push({ nome, nicho: roteiro.nicho });
  }
  const avisos = [];
  for (const [folha, usos] of Object.entries(porFolha)) {
    if (usos.length < 2) continue;
    const f = folhas.find((x) => x.nome === folha);
    const alternativas = folhas.filter((x) => x.nome !== folha && x.genero === f?.genero
      && usos.some((u) => !u.nicho || x.nichos.some((n) => String(n).includes(u.nicho) || String(u.nicho).includes(n))));
    if (alternativas.length) avisos.push(`a folha "${folha}" aparece em ${usos.length} produtos do dia (${usos.map((u) => u.nome).join(', ')}); havia ${alternativas.map((a) => a.nome).join(', ')}`);
  }
  return avisos;
}
