// Variações: de 1 a 6 vídeos por link, cada um diferente de verdade — ordem das cenas, cena de abertura (gancho),
// roteiro, voz — e, a partir de 2 vídeos, pelo menos um "só música" (sem narração), como o VideoShop faz.
import type { Variacao } from './tipos.ts';
import { sorteio } from './roteiro.ts';

export const VOZES = {
  feminina: ['pt-BR-FranciscaNeural', 'pt-BR-ThalitaMultilingualNeural'],
  masculina: ['pt-BR-AntonioNeural'],
};

/** Embaralha com semente (Fisher–Yates). */
function embaralhar<T>(lista: T[], semente: string): T[] {
  const pegar = sorteio(semente);
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = pegar(Array.from({ length: i + 1 }, (_, k) => k));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Plano das variações. cenas = ids marcados (na ordem escolhida). ganchoFixo = cena/arquivo de gancho escolhido
 * (o vídeo 1 abre com ele; os outros, com outras cenas). Garante que nenhum par sai igual (ordem + voz + roteiro).
 */
export function planejarVariacoes({ quantidade, cenas, narracao = true, vozGenero = 'feminina', voz = null, ganchoFixo = null, semente = 'sv' }: {
  quantidade: number; cenas: string[]; narracao?: boolean; vozGenero?: 'feminina' | 'masculina'; voz?: string | null; ganchoFixo?: string | null; semente?: string;
}): Variacao[] {
  const n = Math.max(1, Math.min(6, Math.round(quantidade)));
  if (!cenas.length) throw new Error('Marque pelo menos uma cena.');
  const ordemVozes = [...new Set([voz, ...VOZES[vozGenero], ...VOZES[vozGenero === 'feminina' ? 'masculina' : 'feminina']].filter(Boolean) as string[])];
  const vistos = new Set<string>();
  const out: Variacao[] = [];
  for (let i = 0; i < n; i++) {
    const soMusica = !narracao || (n >= 2 && i === n - 1);
    // vídeo 1: a ordem que você escolheu; os outros: a lista girada e embaralhada (abertura diferente)
    let ordem = i === 0 ? [...cenas] : embaralhar([...cenas.slice(i % cenas.length), ...cenas.slice(0, i % cenas.length)], `${semente}:${i}`);
    let tentativa = 0;
    while (vistos.has(ordem.join('|')) && cenas.length > 1 && tentativa++ < 12) ordem = embaralhar(cenas, `${semente}:${i}:${tentativa}`);
    // abertura diferente em cada vídeo (enquanto houver cenas que ainda não abriram nenhum)
    const jaAbriram = new Set(out.map((v) => v.ordem[0]));
    const k = ordem.findIndex((id) => !jaAbriram.has(id));
    if (i > 0 && k > 0) ordem = [ordem[k], ...ordem.slice(0, k), ...ordem.slice(k + 1)];
    vistos.add(ordem.join('|'));
    const gancho = i === 0 && ganchoFixo ? ganchoFixo : ordem[0];
    out.push({ numero: i + 1, ordem, gancho, voz: soMusica ? null : ordemVozes[i % ordemVozes.length], roteiro: i, soMusica });
  }
  return out;
}

/** Nome do arquivo de um vídeo do ShoVideo: shovideo_<produto>_01.mp4 */
export const nomeArquivo = (slug: string, numero: number): string => `shovideo_${slug}_${String(numero).padStart(2, '0')}.mp4`;
