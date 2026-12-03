// Materiais do produto a partir do que a PRÓPRIA página da Shopee carregou (dados do produto e avaliações) e
// divisão dos vídeos em cenas. Funções puras (sem rede, sem disco): servem ao desktop e ao Android.
import type { Cena, OrigemCena } from './tipos.ts';

const urlImagem = (h: string): string => (/^https?:/.test(h) ? h : `https://down-br.img.susercontent.com/file/${h}`);

export interface Midia {
  nome: string | null;
  fotos: string[];
  videos: { url: string; duracao: number | null }[];
}

/** Fotos e vídeo do vendedor da resposta de produto da página (pdp/get_pc ou item/get). Formato tolerante. */
export function midiaDoProduto(resposta: any): Midia {
  const item = resposta?.data?.item ?? resposta?.item ?? resposta?.data ?? {};
  const fotos = (Array.isArray(item.images) ? item.images : []).filter(Boolean).map(urlImagem);
  const videos = (Array.isArray(item.video_info_list) ? item.video_info_list : []).map((v: any) => {
    const f = v.default_format ?? (v.formats ?? [])[0] ?? {};
    return { url: f.url ?? v.video_url ?? null, duracao: Number(v.duration ?? f.duration ?? 0) || null };
  }).filter((v: any) => v.url);
  return { nome: item.title ?? item.name ?? null, fotos, videos };
}

/** Vídeos e fotos das avaliações (respostas get_ratings que a página recebeu), sem repetir. */
export function midiaDasAvaliacoes(respostas: any[] = []): { videos: { url: string; duracao: number | null }[]; fotos: string[] } {
  const videos: { url: string; duracao: number | null }[] = [];
  const fotos: string[] = [];
  const vistos = new Set<string>();
  for (const r of ([] as any[]).concat(respostas)) {
    const lista = r?.data?.ratings ?? r?.data?.items ?? r?.ratings ?? [];
    for (const av of Array.isArray(lista) ? lista : []) {
      for (const v of av.videos ?? []) {
        const url = v.url ?? v.video_url ?? v.default_format?.url ?? null;
        if (url && !vistos.has(url)) { vistos.add(url); videos.push({ url, duracao: Number(v.duration) || null }); }
      }
      for (const h of av.images ?? []) {
        const url = urlImagem(h);
        if (!vistos.has(url)) { vistos.add(url); fotos.push(url); }
      }
    }
  }
  return { videos, fotos };
}

/**
 * Divide um vídeo em cenas pelos cortes detectados (segundos). Trechos longos viram pedaços de até `max` s;
 * trechos curtos (< `min`) se juntam ao vizinho. Pula 0,3 s do começo (quadro parado) e o finalzinho.
 */
export function cortarEmCenas(cortes: number[], duracao: number, { min = 1.2, max = 3.5 } = {}): { inicio: number; duracao: number }[] {
  const pontos = [0.3, ...cortes.filter((c) => c > 0.5 && c < duracao - 0.5).sort((a, b) => a - b), Math.max(0.6, duracao - 0.15)];
  const blocos: { inicio: number; fim: number }[] = [];
  for (let i = 0; i < pontos.length - 1; i++) {
    const ini = pontos[i];
    const fim = pontos[i + 1];
    if (fim - ini < min && blocos.length) { blocos[blocos.length - 1].fim = fim; continue; }
    blocos.push({ inicio: ini, fim });
  }
  const out: { inicio: number; duracao: number }[] = [];
  for (const b of blocos) {
    const total = b.fim - b.inicio;
    if (total < min) continue;
    const partes = Math.max(1, Math.ceil(total / max));
    const d = total / partes;
    for (let k = 0; k < partes; k++) out.push({ inicio: round2(b.inicio + k * d), duracao: round2(d) });
  }
  return out;
}

const round2 = (x: number): number => Math.round(x * 100) / 100;

/** Monta a lista de cenas (ids estáveis) de um vídeo já dividido. */
export function cenasDoVideo(arquivo: string, origem: OrigemCena, trechos: { inicio: number; duracao: number }[], prefixo: string): Cena[] {
  return trechos.map((t, i) => ({ id: `${prefixo}${String(i + 1).padStart(2, '0')}`, origem, tipo: 'clipe', arquivo, inicio: t.inicio, duracao: t.duracao }));
}

/** Cenas padrão marcadas: as do vendedor primeiro; avaliações e fotos só se faltar material. */
export function cenasPadrao(cenas: Cena[], { minimo = 6 } = {}): string[] {
  const vend = cenas.filter((c) => c.origem === 'vendedor');
  const minhas = cenas.filter((c) => c.origem === 'minha');
  const aval = cenas.filter((c) => c.origem === 'avaliacao');
  const fotos = cenas.filter((c) => c.origem === 'foto');
  const escolhidas = [...minhas, ...vend];
  for (const grupo of [aval, fotos]) for (const c of grupo) if (escolhidas.length < minimo) escolhidas.push(c);
  return escolhidas.map((c) => c.id);
}
