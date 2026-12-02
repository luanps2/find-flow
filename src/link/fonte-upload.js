// FONTE UPLOAD (fase L1): arquivos enviados pelo usuário (arrastar e soltar no painel, ou a pasta do item).
// É também o plano B de qualquer fonte que falhar ("envie os vídeos manualmente").
// Vídeos viram Clipe (origem "enviado", conferidos no ffprobe); imagens viram fotos do produto.
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { conferirVideo } from './baixar.js';
import { criarClipe } from './tipos.js';

export const EXT_VIDEO = /\.(mp4|mov|webm|m4v|mkv)$/i;
export const EXT_FOTO = /\.(jpe?g|png|webp)$/i;

/**
 * Copia os arquivos para a pasta do item (videos/ e fotos/) e devolve { clipes, fotos, recusados }.
 * Vídeo que não abre ou sem imagem vai para `recusados` com o motivo (não quebra o resto).
 */
export async function importarArquivos(lista, pasta) {
  const clipes = [];
  const fotos = [];
  const recusados = [];
  for (const [i, arq] of lista.entries()) {
    const nome = path.basename(arq);
    if (EXT_FOTO.test(nome)) {
      const destino = path.join(pasta, 'fotos', `enviada_${String(i + 1).padStart(2, '0')}${path.extname(nome).toLowerCase()}`);
      mkdirSync(path.dirname(destino), { recursive: true });
      copyFileSync(arq, destino);
      fotos.push(destino);
      continue;
    }
    if (!EXT_VIDEO.test(nome)) { recusados.push({ arquivo: nome, motivo: 'tipo não aceito (use mp4, mov, webm, m4v ou jpg/png/webp)' }); continue; }
    try {
      const info = await conferirVideo(arq);
      const id = `enviado_${String(i + 1).padStart(2, '0')}`;
      const destino = path.join(pasta, 'videos', `${id}${path.extname(nome).toLowerCase()}`);
      mkdirSync(path.dirname(destino), { recursive: true });
      copyFileSync(arq, destino);
      clipes.push(criarClipe({ id, origem: 'enviado', arquivo: destino, inicio: 0, fim: info.duracao, largura: info.largura, altura: info.altura }));
    } catch (e) {
      recusados.push({ arquivo: nome, motivo: e.message });
    }
  }
  return { clipes, fotos, recusados };
}
