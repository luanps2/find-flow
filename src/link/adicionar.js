// ADICIONAR POR LINK (fase L1): link colado → item em <dia>/_link/NNN_produto/ com produto.json, fotos e vídeo do
// vendedor. Função reaproveitável (o painel chama na fase L7; o cli.js usa no terminal). Um link com erro não
// derruba o lote: volta { ok: false, erro } com a mensagem humana.
import { renameSync } from 'node:fs';
import path from 'node:path';
import { configLink, pastaLinkDoDia } from './config.js';
import { resolverLink, linkLimpo } from './links.js';
import { linkCurtoTeste } from '../shopee.js';
import { lerProduto } from './fonte-shopee.js';
import { pastaDoItem, gravarItem } from './item.js';
import { produtoTeste, gerarClipesTeste } from './teste.js';
import { paginasHoje } from './coleta.js';
import { slugificar } from '../novo.js';

/**
 * @returns {Promise<{ ok: boolean, link: string, pasta?: string, produto?: object, avisos?: string[], origem?: string,
 *   tipoLink?: string, video?: object|null, coleta?: object, paginasAntes?: number, paginasDepois?: number, erro?: string }>}
 */
export async function adicionarLink(link, { pastaDia, cfg, teste = false, aoLinha = () => {}, dep = {} }) {
  const cfgLink = configLink(cfg);
  const paginasAntes = paginasHoje().paginas;
  try {
    if (teste) {
      // nunca o link colado: mesmo no teste, o link do vídeo sai do link LIMPO do produto
      const base = produtoTeste(link);
      const p = { ...base, link: linkCurtoTeste(linkLimpo({ shopId: base.shopId, itemId: base.itemId }), ['porlink']) };
      const pasta = pastaDoItem(pastaDia, p.itemId, p.nome);
      const r = await gerarClipesTeste(p, { pasta: path.join(pasta, 'videos'), quantidade: 3 });
      const dados = gravarItem(pasta, { produto: r.produto, linkColado: link, avisos: ['Modo teste: produto e vídeos de exemplo'], origem: 'teste' });
      return { ok: true, link, pasta, produto: dados, avisos: dados.avisos, origem: 'teste', tipoLink: 'teste', video: null, paginasAntes, paginasDepois: paginasAntes };
    }
    const r = await (dep.resolverLink ?? resolverLink)(link);
    let pasta = pastaDoItem(pastaDia, r.itemId, `item-${r.itemId}`);
    const lido = await lerProduto(link, {
      pasta, cfgLink, pastaCache: path.join(pastaLinkDoDia(pastaDia), '..', '..', '_cache_link'), aoLinha,
      dep: { ...dep, resolverLink: async () => r },
    });
    // a pasta nasce como NNN_item-<id>; com o nome do produto, vira NNN_<nome>
    if (path.basename(pasta).endsWith(`_item-${r.itemId}`) && lido.produto.nome) {
      const nova = path.join(path.dirname(pasta), path.basename(pasta).replace(`item-${r.itemId}`, slugificar(lido.produto.nome)));
      try {
        renameSync(pasta, nova);
        const ajustar = (a) => (a ? a.replace(pasta, nova) : a);
        lido.produto.fotos = lido.produto.fotos.map(ajustar);
        lido.produto.videoVendedor = ajustar(lido.produto.videoVendedor);
        pasta = nova;
      } catch { /* pasta aberta no Explorer: fica com o nome provisório */ }
    }
    const dados = gravarItem(pasta, { produto: lido.produto, linkColado: link, avisos: lido.avisos, origem: lido.origem, video: lido.video, coleta: lido.coleta });
    return { ok: true, link, pasta, produto: dados, avisos: lido.avisos, origem: lido.origem, tipoLink: lido.tipoLink, video: lido.video, coleta: lido.coleta, paginasAntes, paginasDepois: paginasHoje().paginas };
  } catch (e) {
    return { ok: false, link, erro: e.message, paginasAntes, paginasDepois: paginasHoje().paginas };
  }
}

/** Vários links (lote): um por vez (a coleta tem ritmo baixo), cada erro fica no item. */
export async function adicionarLinks(links, opcoes) {
  const out = [];
  for (const [i, l] of links.entries()) {
    opcoes.aoLinha?.(`(${i + 1}/${links.length}) ${l}`);
    out.push(await adicionarLink(l, opcoes));
  }
  return out;
}
