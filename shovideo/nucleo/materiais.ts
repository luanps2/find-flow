// Materiais do produto a partir do que a PRÓPRIA página da Shopee carregou (dados do produto e avaliações) e
// divisão dos vídeos em cenas. Funções puras (sem rede, sem disco): servem ao desktop e ao Android.
import type { Cena, Fonte, OrigemCena } from './tipos.ts';

const urlImagem = (h: string): string => (/^https?:/.test(h) ? h : `https://down-br.img.susercontent.com/file/${h}`);

export interface Midia {
  nome: string | null;
  fotos: string[];
  videos: { url: string; duracao: number | null }[];
}

/** Duração em segundos (a Shopee manda segundos no vídeo do vendedor e MILISSEGUNDOS nas avaliações). */
export const segundos = (x: unknown): number | null => {
  const n = Number(x);
  if (!(n > 0)) return null;
  return Math.round((n > 600 ? n / 1000 : n) * 100) / 100;
};

/** Melhor arquivo de um vídeo da Shopee (maior resolução em H.264/MP4; senão o padrão). */
function melhorFormato(v: any): { url: string | null; duracao: number | null } {
  const formatos = [...(v?.formats ?? [])].filter((f: any) => f?.url && !/H265|HEVC/i.test(String(f.codec ?? f.profile ?? '')));
  formatos.sort((a: any, b: any) => (Number(b.height) || 0) - (Number(a.height) || 0));
  const f = formatos[0] ?? v?.default_format ?? {};
  return { url: f.url ?? v?.url ?? v?.video_url ?? null, duracao: segundos(v?.duration ?? f.duration) };
}

/**
 * Fotos e vídeo do vendedor da resposta de produto da página. Formato atual (pdp/get_pc): data.product_images
 * { images: [hash], video: {formats, default_format, duration} }; formatos antigos (item.images/video_info_list) também.
 */
export function midiaDoProduto(resposta: any): Midia {
  const d = resposta?.data ?? resposta ?? {};
  const item = d.item ?? resposta?.item ?? d;
  const pi = d.product_images ?? {};
  const hashes = [...(Array.isArray(pi.images) ? pi.images : []), ...(Array.isArray(item.images) ? item.images : [])];
  const fotos = [...new Set(hashes.filter(Boolean).map(urlImagem))];
  if (!fotos.length && item.image) fotos.push(urlImagem(item.image));
  const brutos = [pi.video, ...(Array.isArray(pi.videos) ? pi.videos : []), ...(Array.isArray(item.video_info_list) ? item.video_info_list : [])].filter(Boolean);
  const vistos = new Set<string>();
  const videos = brutos.map(melhorFormato).filter((v) => v.url && !vistos.has(v.url) && vistos.add(v.url)) as { url: string; duracao: number | null }[];
  return { nome: item.title ?? item.name ?? null, fotos, videos };
}

/** Vídeos e fotos das avaliações (respostas get_ratings que a página recebeu), sem repetir. */
export function midiaDasAvaliacoes(respostas: any[] = []): { videos: { url: string; duracao: number | null; capa?: string | null }[]; fotos: string[] } {
  const videos: { url: string; duracao: number | null; capa?: string | null }[] = [];
  const fotos: string[] = [];
  const vistos = new Set<string>();
  for (const r of ([] as any[]).concat(respostas)) {
    const lista = r?.data?.ratings ?? r?.data?.items ?? r?.ratings ?? [];
    for (const av of Array.isArray(lista) ? lista : []) {
      for (const v of av.videos ?? []) {
        const { url, duracao } = v.url ? { url: v.url, duracao: segundos(v.duration) } : melhorFormato(v);
        if (url && !vistos.has(url)) { vistos.add(url); videos.push({ url, duracao, capa: v.cover ?? null }); }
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

/** Uma amostra de quadro do vídeo: tempo (s), brilho médio (YAVG, 0–255) e diferença para o quadro anterior (YDIF); blur = desfoque (blurdetect, maior = mais borrado). */
export interface Amostra { t: number; yavg: number; ydif: number; blur?: number }

export const LIMITES_QUALIDADE = { minimo: 1, preta: 18, escura: 42, tremida: 16, desfocada: 14 };

/**
 * Qualidade de um trecho: { descartada: motivo | null, nota }. Descarta curto (< 1 s), tela preta (metade dos quadros
 * quase pretos), escuro (brilho médio baixo) tremido (muita diferença entre quadros: câmera chacoalhando) e desfocado.
 */
export function qualidadeDoTrecho(amostras: Amostra[], inicio: number, duracao: number, limites = LIMITES_QUALIDADE): { descartada: string | null; nota: number } {
  if (duracao < limites.minimo) return { descartada: 'curta', nota: 0 };
  const q = amostras.filter((a) => a.t >= inicio && a.t < inicio + duracao);
  if (!q.length) return { descartada: null, nota: 50 };
  const media = (k: 'yavg' | 'ydif') => q.reduce((s, a) => s + a[k], 0) / q.length;
  const pretos = q.filter((a) => a.yavg < limites.preta).length / q.length;
  const brilho = media('yavg');
  const movimento = media('ydif');
  if (pretos >= 0.5) return { descartada: 'tela preta', nota: 0 };
  if (brilho < limites.escura) return { descartada: 'escura', nota: 0 };
  if (movimento > limites.tremida) return { descartada: 'tremida', nota: 0 };
  if (q.reduce((s, a) => s + (a.blur ?? 0), 0) / q.length > limites.desfocada) return { descartada: 'desfocada', nota: 0 };
  // nota: brilho perto do ideal (~120) e pouca trepidação
  const nota = Math.round(100 - Math.min(60, Math.abs(brilho - 120) / 2) - movimento * 2);
  return { descartada: null, nota: Math.max(1, nota) };
}

const ehClipeReal = (c: Cena) => c.tipo === 'clipe' && (c.origem === 'vendedor' || c.origem === 'avaliacao');

/**
 * Cenas marcadas por padrão, na ordem de prioridade das fontes:
 *   a) suas cenas + vídeos (vendedor e avaliações), um trecho de cada vídeo por vez (o melhor primeiro), para variar;
 *   b) sem vídeos: fotos animadas com IA; c) último caso: fotos (com movimento suave).
 */
export function cenasPadrao(cenas: Cena[], { maximo = 12 } = {}): string[] {
  const boas = cenas.filter((c) => !c.descartada);
  const minhas = boas.filter((c) => c.origem === 'minha');
  const porVideo = new Map<string, Cena[]>();
  for (const c of boas.filter(ehClipeReal).sort((a, b) => (a.origem === b.origem ? 0 : a.origem === 'vendedor' ? -1 : 1))) {
    if (!porVideo.has(c.arquivo)) porVideo.set(c.arquivo, []);
    porVideo.get(c.arquivo)!.push(c);
  }
  for (const l of porVideo.values()) l.sort((a, b) => (b.nota ?? 0) - (a.nota ?? 0));
  const escolhidas: Cena[] = [...minhas];
  const filas = [...porVideo.values()];
  for (let rodada = 0; escolhidas.length < maximo && filas.some((f) => f.length > rodada); rodada++) {
    for (const f of filas) if (f[rodada] && escolhidas.length < maximo) escolhidas.push(f[rodada]);
  }
  if (!porVideo.size) {
    const ia = boas.filter((c) => c.origem === 'ia');
    const fotos = boas.filter((c) => c.origem === 'foto');
    const fotosAval = boas.filter((c) => c.origem === 'avaliacao' && c.tipo === 'foto');
    for (const c of [...ia, ...(ia.length ? [] : fotos), ...fotosAval]) if (escolhidas.length < maximo) escolhidas.push(c);
    if (ia.length) for (const c of fotos) if (escolhidas.length < Math.min(maximo, Math.max(6, ia.length))) escolhidas.push(c);
  }
  return escolhidas.map((c) => c.id);
}

/** De onde vêm as cenas marcadas (o que a tela mostra como "fonte"). */
export function fonteDasCenas(cenas: Cena[]): Fonte {
  if (cenas.some(ehClipeReal)) return 'videos';
  if (cenas.some((c) => c.origem === 'ia')) return 'ia';
  if (cenas.length && cenas.every((c) => c.origem === 'minha')) return 'minhas';
  return 'fotos';
}

export const TEXTO_FONTE: Record<Fonte, string> = {
  videos: 'Vídeos das avaliações e do vendedor',
  ia: 'Fotos do produto animadas com IA',
  fotos: 'Fotos do produto com movimento suave',
  minhas: 'Suas cenas',
};
