// DADOS DO PAINEL (dashboard): tudo real — vídeos das pastas, vitrine da última busca, discos, GPU (nvidia-smi),
// ComfyUI, limite do Claude, fila e as vendas da Shopee Afiliados (conversionReport). Nada inventado: o que não
// existe ainda aparece vazio, com o motivo.
import { carregarConfig } from './config.js';
import { dataLocal } from './log.js';
import { listarVideos } from './videos.js';
import { lerVitrine } from './vitrine.js';
import { lerFilaProducao } from './fila-producao.js';
import { espacoDisco } from './disco.js';
import { lerGpu } from './sistema.js';
import { estadoComfy } from './provedores/comfy/cliente.js';
import { localizarClaude, ultimoLimite } from './claude.js';
import { estimarNoite } from './tempos.js';
import { clipesPorProduto, cenasAnimadas } from './clipes.js';
import { temShopee } from './env.js';
import { consultar } from './shopee.js';

const diaDe = (iso) => dataLocal(new Date(iso));
const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Dias AAAA-MM-DD dos últimos `n` dias (o último é hoje). */
export function ultimosDias(n, hoje = dataLocal()) {
  const base = new Date(`${hoje}T12:00:00`);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(base);
    d.setDate(base.getDate() - (n - 1 - i));
    return dataLocal(d);
  });
}

/** Vídeos por dia (contagem pela data em que ficaram prontos). */
export function serieDiaria(videos, dias) {
  const conta = Object.fromEntries(dias.map((d) => [d, 0]));
  for (const v of videos) {
    const d = diaDe(v.criado_em);
    if (d in conta) conta[d]++;
  }
  return dias.map((d) => ({ dia: d, videos: conta[d] }));
}

/** Tempo por vídeo: média real da fila; senão, a estimativa pelos tempos medidos de imagem, clipe e edição. */
function tempoPorVideo(cfg, fila) {
  const feitos = fila.itens.filter((x) => x.estado === 'pronto' && x.inicio && x.fim);
  if (feitos.length) return { minutos: Math.round(media(feitos.map((x) => (new Date(x.fim) - new Date(x.inicio)) / 60000))), medido: true, n: feitos.length };
  const variacoes = Math.max(1, Number(cfg.comfy?.imagem?.variacoes_por_cena) || 1);
  const e = estimarNoite({ horas: 1, imagensPorProduto: cfg.storyboard.cenas * variacoes, clipesPorProduto: clipesPorProduto(cenasAnimadas(cfg), cfg.storyboard.cenas), versoes: cfg.produzir.versoes });
  return { minutos: Math.round(e.segundos_por_produto / 60), medido: false, n: 0 };
}

// ------------------------------------------------------------------ vendas (Shopee Afiliados)
let ganhosCache = { em: 0, valor: null };
/**
 * Vendas e comissão dos últimos `dias` pelo relatório de conversões da Shopee Afiliados (guardado por 10 min).
 * { disponivel, vendas, comissao, por_produto: [{ item_id, nome, vendas, comissao }], erro? }. Cliques: a API não informa.
 */
export async function lerGanhos({ dias = 30, consulta = consultar, agora = Date.now() } = {}) {
  if (agora - ganhosCache.em < 600000 && ganhosCache.valor) return ganhosCache.valor;
  if (!temShopee()) return { disponivel: false, erro: 'Falta a chave da Shopee Afiliados no .env.' };
  const fim = Math.floor(agora / 1000);
  const ini = fim - dias * 86400;
  const porItem = new Map();
  let vendas = 0;
  let comissao = 0;
  try {
    let scroll = '';
    for (let pagina = 0; pagina < 10; pagina++) {
      const d = await consulta(`{ conversionReport(purchaseTimeStart: ${ini}, purchaseTimeEnd: ${fim}, limit: 500${scroll ? `, scrollId: ${JSON.stringify(scroll)}` : ''}) { nodes { orders { orderStatus items { itemId itemName qty itemTotalCommission } } } pageInfo { hasNextPage scrollId } } }`, { tentativas: 2 });
      const r = d?.conversionReport;
      for (const n of r?.nodes ?? []) {
        for (const o of n.orders ?? []) {
          if (/cancel/i.test(o.orderStatus ?? '')) continue;
          for (const it of o.items ?? []) {
            const q = Number(it.qty) || 1;
            const c = Number(it.itemTotalCommission) || 0;
            vendas += q;
            comissao += c;
            const atual = porItem.get(String(it.itemId)) ?? { item_id: String(it.itemId), nome: it.itemName, vendas: 0, comissao: 0 };
            atual.vendas += q;
            atual.comissao += c;
            porItem.set(atual.item_id, atual);
          }
        }
      }
      if (!r?.pageInfo?.hasNextPage || !r.pageInfo.scrollId) break;
      scroll = r.pageInfo.scrollId;
    }
  } catch (e) {
    return { disponivel: false, erro: `A Shopee não respondeu agora (${e.message.split(/\r?\n/)[0]}).` };
  }
  const valor = {
    disponivel: true, dias, vendas, comissao: Math.round(comissao * 100) / 100,
    por_produto: [...porItem.values()].sort((a, b) => b.comissao - a.comissao).slice(0, 10).map((x) => ({ ...x, comissao: Math.round(x.comissao * 100) / 100 })),
  };
  ganhosCache = { em: agora, valor };
  return valor;
}

// ------------------------------------------------------------------ saúde
let comfyCache = { em: 0, valor: { online: false } };
async function comfyRapido(cfg) {
  if (Date.now() - comfyCache.em > 5000) {
    comfyCache.em = Date.now();
    comfyCache.valor = await estadoComfy(cfg, { timeoutMs: 2000 }).catch(() => ({ online: false }));
  }
  return comfyCache.valor;
}

/** Saúde do sistema: ComfyUI, GPU, Claude (limite), fila, discos. */
export async function saudeDoSistema({ cfg = carregarConfig(), fila = lerFilaProducao() } = {}) {
  const [gpu, comfy] = await Promise.all([lerGpu(), comfyRapido(cfg)]);
  const limite = ultimoLimite();
  const reset = limite?.reset ? new Date(limite.reset) : null;
  const limiteAtivo = !!(reset && reset > new Date());
  const minimo = cfg.comfy?.espaco_minimo_gb ?? 30;
  return {
    comfy: { online: !!comfy.online },
    gpu,
    claude: { encontrado: !!localizarClaude(cfg), limite: limiteAtivo, volta: limiteAtivo ? reset.toISOString() : null },
    fila: { produzindo: fila.itens.filter((x) => x.estado === 'produzindo').length, na_fila: fila.itens.filter((x) => x.estado === 'na_fila').length, minutos: fila.minutos_restantes },
    disco_c: { ...espacoDisco('C:\\'), minimo_gb: minimo },
    hd: cfg.armazenamento?.final ? espacoDisco(cfg.armazenamento.final) : null,
  };
}

/** Tudo do Painel de uma vez (a tela pede a cada 15 s). periodo = 7 | 30 | 90 dias. */
export async function dadosDoPainel({ cfg = carregarConfig(), periodo = 30, hoje = dataLocal() } = {}) {
  const videos = listarVideos({ cfg, hoje });
  const vitrine = lerVitrine();
  const fila = lerFilaProducao();
  const semana = new Set(ultimosDias(7, hoje));
  const dias = ultimosDias(periodo, hoje);
  const doPeriodo = videos.filter((v) => dias.includes(diaDe(v.criado_em)));
  const nichos = {};
  for (const v of doPeriodo) {
    const n = v.nicho_nome ?? 'Sem nicho';
    nichos[n] = (nichos[n] ?? 0) + 1;
  }
  const comissoes = vitrine.produtos.map((p) => p.comissao_pct).filter((x) => x > 0);
  const comissoesRs = vitrine.produtos.map((p) => p.comissao_rs).filter((x) => x > 0);
  const novos = vitrine.busca.resumo ? (vitrine.busca.resumo.novos_feed ?? 0) + (vitrine.busca.resumo.novos_releitura ?? 0) : null;
  return {
    hoje,
    kpis: {
      videos_hoje: videos.filter((v) => diaDe(v.criado_em) === hoje).length,
      videos_semana: videos.filter((v) => semana.has(diaDe(v.criado_em))).length,
      vitrine: vitrine.produtos.length,
      novos_ultima_busca: novos,
      ultima_busca: vitrine.busca.em,
      comissao_media_pct: comissoes.length ? Math.round(media(comissoes) * 10) / 10 : null,
      comissao_media_rs: comissoesRs.length ? Math.round(media(comissoesRs) * 100) / 100 : null,
      tempo_por_video: tempoPorVideo(cfg, fila),
      para_postar: videos.filter((v) => !v.postado_em).length,
    },
    serie: serieDiaria(videos, dias),
    total_periodo: doPeriodo.length,
    nichos: Object.entries(nichos).sort((a, b) => b[1] - a[1]).map(([nome, n]) => ({ nome, n })),
    ultimos: videos.slice(0, 8),
    fila_problemas: fila.itens.filter((x) => ['produzindo', 'erro'].includes(x.estado)),
    saude: await saudeDoSistema({ cfg, fila }),
  };
}
