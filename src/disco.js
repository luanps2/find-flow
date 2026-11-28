// Espaço livre nos discos (SSD C: e HD externo J:).
import { statfsSync, existsSync } from 'node:fs';
import path from 'node:path';

/** Raiz do disco de um caminho ("J:\\FindFlow\\videos" → "J:\\"). */
export const raizDoDisco = (caminho) => path.parse(path.resolve(caminho)).root;

/** { conectado, livre_gb, total_gb } do disco onde fica `caminho`. */
export function espacoDisco(caminho) {
  const raiz = raizDoDisco(caminho);
  if (!existsSync(raiz)) return { disco: raiz, conectado: false, livre_gb: null, total_gb: null };
  try {
    const s = statfsSync(raiz);
    const gb = (n) => Math.round((n * s.bsize) / 1073741824 * 10) / 10;
    return { disco: raiz, conectado: true, livre_gb: gb(s.bavail), total_gb: gb(s.blocks) };
  } catch {
    return { disco: raiz, conectado: false, livre_gb: null, total_gb: null };
  }
}
