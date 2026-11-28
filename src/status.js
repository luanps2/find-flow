// status.json por produto e resumo.json por dia (base para o painel / interface).
import { readFileSync, writeFileSync, renameSync, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export const ETAPAS = ['aguardando material', 'pendente', 'narração', 'render', 'concluído', 'erro'];

export const EXT_IMAGEM = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp']);
export const EXT_VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv']);

function gravarJsonAtomico(arquivo, dados) {
  const tmp = `${arquivo}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(dados, null, 2), 'utf8');
  renameSync(tmp, arquivo);
}

export function lerStatus(pastaProduto) {
  const arq = path.join(pastaProduto, 'status.json');
  if (!existsSync(arq)) return null;
  try {
    return JSON.parse(readFileSync(arq, 'utf8'));
  } catch {
    return null;
  }
}

export function atualizarStatus(pastaProduto, mudancas) {
  const atual = lerStatus(pastaProduto) ?? {
    produto: path.basename(pastaProduto),
    etapa: 'pendente',
    inicio: null,
    fim: null,
    duracao_video: null,
    erro: null,
  };
  const novo = { ...atual, ...mudancas, atualizado_em: new Date().toISOString() };
  gravarJsonAtomico(path.join(pastaProduto, 'status.json'), novo);
  return novo;
}

function contar(pasta, exts) {
  if (!existsSync(pasta)) return 0;
  return readdirSync(pasta).filter((n) => exts.has(path.extname(n).toLowerCase())).length;
}

/** Quantos arquivos de cada tipo o produto tem. */
export function contarMaterial(pastaProduto) {
  return {
    fotos: contar(path.join(pastaProduto, 'fotos'), EXT_IMAGEM),
    clipes: contar(path.join(pastaProduto, 'clipes'), EXT_VIDEO),
    modelo: contar(path.join(pastaProduto, 'modelo'), EXT_IMAGEM),
    storyboard: existsSync(path.join(pastaProduto, 'storyboard'))
      ? readdirSync(path.join(pastaProduto, 'storyboard')).filter((n) => /^cena\d+\.(png|jpe?g|webp)$/i.test(n)).length
      : 0,
  };
}

export function temImagem(material) {
  return material.fotos + material.modelo + (material.storyboard ?? 0) > 0;
}

/**
 * Recalcula o material e, se o produto ainda não foi montado, a etapa:
 * "pendente" quando já tem imagem e roteiro; senão "aguardando material".
 */
export function atualizarMaterial(pastaProduto) {
  const material = contarMaterial(pastaProduto);
  const atual = lerStatus(pastaProduto);
  const mudancas = { material, tem_roteiro: existsSync(path.join(pastaProduto, 'roteiro.json')) };
  if (!atual || ['aguardando material', 'pendente'].includes(atual.etapa)) {
    mudancas.etapa = temImagem(material) && mudancas.tem_roteiro ? 'pendente' : 'aguardando material';
  }
  return atualizarStatus(pastaProduto, mudancas);
}

export function ehPastaProduto(p) {
  return existsSync(path.join(p, 'roteiro.json')) || existsSync(path.join(p, 'produto.json'));
}

export function listarProdutosDoDia(pastaDia) {
  if (!existsSync(pastaDia)) return [];
  return readdirSync(pastaDia)
    .filter((n) => !n.startsWith('_'))
    .map((n) => path.join(pastaDia, n))
    .filter((p) => statSync(p).isDirectory() && ehPastaProduto(p))
    .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

/**
 * Versões já renderizadas: ["v1", "v2", ...] — pelos arquivos final_vN.mp4 no SSD
 * ou pelos já entregues no HD externo (status.json → finais).
 */
export function videosProntos(pastaProduto) {
  if (!existsSync(pastaProduto)) return [];
  const locais = readdirSync(pastaProduto).map((n) => n.match(/^final_(v\d+)\.mp4$/i)?.[1]).filter(Boolean);
  const noHd = Object.keys(lerStatus(pastaProduto)?.finais ?? {});
  return [...new Set([...locais, ...noHd])].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

/** Marca (ou desmarca) uma versão como postada: status.json → postados { v1: "data ISO" }. */
export function marcarPostado(pastaProduto, versao, postado = true) {
  const atual = lerStatus(pastaProduto) ?? {};
  const postados = { ...(atual.postados ?? {}) };
  if (postado) postados[versao] = new Date().toISOString();
  else delete postados[versao];
  return atualizarStatus(pastaProduto, { postados });
}

/** Pastas de dia existentes em saida/ (AAAA-MM-DD), mais recentes primeiro. */
export function listarDias(pastaSaida) {
  if (!existsSync(pastaSaida)) return [];
  return readdirSync(pastaSaida)
    .filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n) && statSync(path.join(pastaSaida, n)).isDirectory())
    .sort()
    .reverse();
}

export function atualizarResumoDia(pastaDia) {
  const produtos = listarProdutosDoDia(pastaDia).map((p) => {
    const s = lerStatus(p) ?? { etapa: 'pendente' };
    const prontos = videosProntos(p);
    return {
      pasta: path.basename(p),
      etapa: s.etapa,
      videos: prontos.length,
      postados: Object.keys(s.postados ?? {}).filter((v) => prontos.includes(v)).length,
      duracao_video: s.duracao_video ?? null,
      erro: s.erro ?? null,
    };
  });
  const resumo = {
    dia: path.basename(pastaDia),
    total: produtos.length,
    concluidos: produtos.filter((p) => p.etapa === 'concluído').length,
    com_erro: produtos.filter((p) => p.etapa === 'erro').length,
    aguardando_material: produtos.filter((p) => p.etapa === 'aguardando material').length,
    pendentes: produtos.filter((p) => !['concluído', 'erro'].includes(p.etapa)).length,
    total_videos: produtos.reduce((s, p) => s + p.videos, 0),
    total_postados: produtos.reduce((s, p) => s + p.postados, 0),
    atualizado_em: new Date().toISOString(),
    produtos,
  };
  gravarJsonAtomico(path.join(pastaDia, 'resumo.json'), resumo);
  return resumo;
}
