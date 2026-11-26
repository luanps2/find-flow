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
  if (produto.link_afiliado) partes.push(`🛒 Link: ${produto.link_afiliado}`);

  writeFileSync(arquivo, partes.join('\n\n') + '\n', 'utf8');
}
