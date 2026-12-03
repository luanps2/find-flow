// Monta saida/AAAA-MM-DD/_PARA_POSTAR/ com todos os vídeos prontos do dia,
// numerados na ordem (01_produto_v1.mp4, 02_produto_v2.mp4…), e um postar.txt
// único com legenda + hashtags + link de cada vídeo, na mesma ordem.
import { existsSync, mkdirSync, readdirSync, rmSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { listarProdutosDoDia, videosProntos } from './status.js';
import { listarItensLink } from './link/item.js';
import { pastaPostar, arquivoFinal } from './armazenamento.js';

export const PASTA_POSTAR = '_PARA_POSTAR';

/** "003_garrafa térmica ação" → "garrafa-termica-acao" (nome seguro para upload) */
export function slugDoProduto(nomePasta) {
  return nomePasta
    .replace(/^\d+_/, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'produto';
}

export function gerarParaPostar(pastaDia, cfg = undefined) {
  // no HD externo (armazenamento.final/<dia>/_PARA_POSTAR) quando ligado e conectado; senão no SSD
  const destino = pastaPostar(pastaDia, cfg);
  mkdirSync(destino, { recursive: true });
  for (const n of readdirSync(destino)) {
    try {
      rmSync(path.join(destino, n), { force: true, maxRetries: 3, retryDelay: 300 });
    } catch (e) {
      throw new Error(`Não consegui limpar ${PASTA_POSTAR}/${n} (aberto em outro programa?): ${e.code ?? e.message}`);
    }
  }

  const blocos = [];
  const indice = [];
  let n = 0;
  // produtos da esteira + itens do modo "vídeo do vendedor" (<dia>/_link/NNN_produto) com vídeo pronto
  const itensLink = listarItensLink(pastaDia).map((x) => x.pasta).filter((p) => videosProntos(p).length);
  for (const pastaProduto of [...listarProdutosDoDia(pastaDia), ...itensLink]) {
    const slug = slugDoProduto(path.basename(pastaProduto));
    for (const v of videosProntos(pastaProduto)) {
      const origem = arquivoFinal(pastaProduto, v);
      if (!origem) continue; // está num HD desconectado
      n++;
      const nome = `${String(n).padStart(2, '0')}_${slug}_${v}.mp4`;
      copyFileSync(origem, path.join(destino, nome));
      // capa da versão (quadro do gancho + título), ao lado do vídeo — para escolher a capa no app
      for (const pasta of [path.dirname(origem), pastaProduto]) {
        const capa = path.join(pasta, `capa_${v}.jpg`);
        if (existsSync(capa)) { copyFileSync(capa, path.join(destino, nome.replace(/\.mp4$/, '_capa.jpg'))); break; }
      }
      const arqPost = path.join(pastaProduto, `post_${v}.txt`);
      const post = existsSync(arqPost) ? readFileSync(arqPost, 'utf8').trim() : '(sem post)';
      blocos.push(`========== ${nome} ==========\n${post}`);
      indice.push({ arquivo: nome, produto: path.basename(pastaProduto), versao: v });
    }
  }
  writeFileSync(path.join(destino, 'postar.txt'), blocos.join('\n\n') + (blocos.length ? '\n' : ''), 'utf8');
  // qual vídeo é de qual produto/versão (usado pelo painel para "marcar como postado")
  writeFileSync(path.join(destino, 'indice.json'), JSON.stringify(indice, null, 2), 'utf8');
  return { videos: n, pasta: destino, indice };
}

/** Lê _PARA_POSTAR/indice.json (ou [] se ainda não existe). */
export function lerIndicePostar(pastaDia) {
  try {
    return JSON.parse(readFileSync(path.join(pastaPostar(pastaDia), 'indice.json'), 'utf8'));
  } catch {
    return [];
  }
}

/** Separa o texto do post em legenda (texto + hashtags) e link de afiliado. */
export function separarPost(textoPost) {
  const linhas = String(textoPost ?? '').split(/\r?\n/);
  const iLink = linhas.findIndex((l) => /https?:\/\//.test(l));
  const link = iLink >= 0 ? (linhas[iLink].match(/https?:\/\/\S+/)?.[0] ?? '') : '';
  const legenda = linhas.filter((_, i) => i !== iLink).join('\n').trim();
  return { legenda, link };
}
