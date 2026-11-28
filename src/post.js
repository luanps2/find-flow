// Gera o post.txt (legenda + hashtags + link de afiliado).
import { writeFileSync } from 'node:fs';

export function gerarPost({ produto, roteiro, arquivo }) {
  let tags = roteiro.hashtags ?? [];
  if (typeof tags === 'string') tags = tags.split(/[\s,]+/);
  tags = tags
    .map((t) => String(t).trim())
    .filter(Boolean)
    .map((t) => (t.startsWith('#') ? t : `#${t}`));

  const partes = [];
  if (roteiro.legenda_post) partes.push(String(roteiro.legenda_post).trim());
  if (tags.length) partes.push(tags.join(' '));
  // link próprio da versão (mineração com subIds) → dá para ver no relatório da Shopee qual versão vendeu
  const link = produto.links_versao?.[roteiro.id] ?? produto.link_afiliado;
  if (link) partes.push(`🛒 Link: ${link}`);

  writeFileSync(arquivo, partes.join('\n\n') + '\n', 'utf8');
}
