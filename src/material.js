// Material de um produto (fotos/, modelo/, clipes/): listar, salvar e remover arquivos.
// Usado pelo painel (upload) e pelo organizar.js.
import { existsSync, readdirSync, statSync, writeFileSync, unlinkSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { atualizarMaterial, EXT_IMAGEM, EXT_VIDEO } from './status.js';

export const SUBPASTAS = ['fotos', 'modelo', 'clipes'];

/** Extensões aceitas no upload do painel, por subpasta. */
export const ACEITOS_UPLOAD = {
  fotos: new Set(['.jpg', '.jpeg', '.png', '.webp']),
  modelo: new Set(['.jpg', '.jpeg', '.png', '.webp']),
  clipes: new Set(['.mp4']),
};

/** Caminho livre: "foto.jpg" → "foto-2.jpg" se já existir. */
export function destinoLivre(pasta, nome) {
  const ext = path.extname(nome);
  const base = path.basename(nome, ext);
  let alvo = path.join(pasta, nome);
  for (let i = 2; existsSync(alvo); i++) alvo = path.join(pasta, `${base}-${i}${ext}`);
  return alvo;
}

/** Nome de arquivo seguro (sem barras, sem caracteres proibidos no Windows); mantém acentos e espaços. */
export function nomeSeguro(nome) {
  const limpo = path.basename(String(nome ?? ''))
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return limpo || 'arquivo';
}

export function listarMaterial(pastaProduto) {
  const out = {};
  for (const sub of SUBPASTAS) {
    const pasta = path.join(pastaProduto, sub);
    const exts = sub === 'clipes' ? EXT_VIDEO : EXT_IMAGEM;
    out[sub] = existsSync(pasta)
      ? readdirSync(pasta)
        .filter((n) => exts.has(path.extname(n).toLowerCase()))
        .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
        .map((n) => ({ nome: n, tamanho: statSync(path.join(pasta, n)).size }))
      : [];
  }
  return out;
}

/** Salva um arquivo enviado na subpasta certa e atualiza o status.json. Retorna o nome final. */
export function salvarMaterial(pastaProduto, subpasta, nomeOriginal, dados) {
  if (!SUBPASTAS.includes(subpasta)) throw new Error(`Subpasta inválida: ${subpasta}`);
  const nome = nomeSeguro(nomeOriginal);
  const ext = path.extname(nome).toLowerCase();
  if (!ACEITOS_UPLOAD[subpasta].has(ext)) {
    const lista = [...ACEITOS_UPLOAD[subpasta]].join(', ');
    throw new Error(`"${nome}": tipo não aceito em ${subpasta}/ (aceitos: ${lista})`);
  }
  if (!dados || dados.length === 0) throw new Error(`"${nome}": arquivo vazio`);
  const pasta = path.join(pastaProduto, subpasta);
  mkdirSync(pasta, { recursive: true });
  const destino = destinoLivre(pasta, nome);
  writeFileSync(destino, dados);
  atualizarMaterial(pastaProduto);
  return path.basename(destino);
}

export function removerMaterial(pastaProduto, subpasta, nome) {
  if (!SUBPASTAS.includes(subpasta)) throw new Error(`Subpasta inválida: ${subpasta}`);
  const arq = path.join(pastaProduto, subpasta, nomeSeguro(nome));
  if (!existsSync(arq)) throw new Error(`Arquivo não encontrado: ${subpasta}/${nome}`);
  unlinkSync(arq);
  atualizarMaterial(pastaProduto);
}
