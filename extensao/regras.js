// Regras puras da extensão "Enviar ao FindFlow" (usadas pela página e testadas no Node: testes/unit-link.js).
(() => {
  const RE_PRODUTO = [/-i\.(\d+)\.(\d+)/, /\/product\/(\d+)\/(\d+)/];

  /** { shopId, itemId } da URL de produto da Shopee, ou null. */
  function idsDaUrl(url) {
    const s = String(url || '');
    for (const re of RE_PRODUTO) {
      const m = s.match(re);
      if (m) return { shopId: m[1], itemId: m[2] };
    }
    return null;
  }

  /** É uma página de produto (onde o botão aparece)? */
  const ehPaginaProduto = (url) => /^https:\/\/shopee\.com\.br\//.test(String(url || '')) && !!idsDaUrl(url);

  /** Resposta que a PRÓPRIA página pediu e que interessa (só escutamos; nunca pedimos nada). */
  const ehRespostaProduto = (url) => /\/api\/v4\/pdp\/get_pc|\/api\/v4\/item\/get\b/.test(String(url || ''));
  const ehRespostaAvaliacoes = (url) => /\/api\/v\d\/item\/get_ratings|\/api\/v4\/pdp\/get_rw|get_ratings/.test(String(url || ''));

  /** Texto curto do retorno do FindFlow para o botão. */
  function textoRetorno(r) {
    if (!r || r.erro) return r?.erro || 'Não consegui falar com o FindFlow. Ele está aberto neste computador?';
    const p = [];
    p.push(r.videoVendedor ? '1 vídeo do vendedor' : 'sem vídeo do vendedor');
    p.push(`${r.fotos} foto${r.fotos === 1 ? '' : 's'}`);
    if (r.avaliacoes) p.push(`${r.avaliacoes} vídeo${r.avaliacoes === 1 ? '' : 's'} de avaliação`);
    return `Enviado: ${p.join(', ')}.`;
  }

  globalThis.FindFlowRegras = { idsDaUrl, ehPaginaProduto, ehRespostaProduto, ehRespostaAvaliacoes, textoRetorno };
})();
