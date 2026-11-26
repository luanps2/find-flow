// Trava de valores: preços/descontos variam de anúncio para anúncio, então
// não podem aparecer fixos no vídeo (texto na tela, narração/legenda) nem no post.
// Configurável em config.json → "bloqueio_valores".

export function encontrarValores(texto, padroes) {
  const achados = [];
  for (const p of padroes) {
    const re = new RegExp(p, 'giu');
    for (const m of String(texto ?? '').matchAll(re)) achados.push(m[0].trim());
  }
  return [...new Set(achados)];
}

/** Retorna a lista de problemas encontrados (vazia = ok). */
export function verificarValores(roteiro, cenas, cfg) {
  const { ativo, padroes } = cfg.bloqueio_valores;
  if (!ativo) return [];
  const problemas = [];
  const checar = (onde, texto) => {
    const v = encontrarValores(texto, padroes);
    if (v.length) problemas.push(`${onde} contém valor: ${v.map((x) => `"${x}"`).join(', ')}`);
  };
  for (const c of cenas) {
    checar(`cena ${c.numero} texto_tela`, c.texto_tela);
    checar(`cena ${c.numero} narração`, c.narracao);
  }
  checar('legenda_post', roteiro.legenda_post);
  return problemas;
}
