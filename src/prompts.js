// Lê o prompts.md de um produto e extrai o prompt da modelo e o do clipe.
// Formato (escrito pelo Claude no "gerar roteiros do dia"):
//   ## Imagem da modelo ...      → linhas começando com ">" formam o prompt
//   ## Clipe de 6 s ...          → idem
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

function secoes(md) {
  const out = [];
  let atual = null;
  for (const linha of md.replace(/\r/g, '').split('\n')) {
    const h = linha.match(/^##\s+(.*)/);
    if (h) {
      atual = { titulo: h[1].trim(), linhas: [] };
      out.push(atual);
    } else if (atual) {
      atual.linhas.push(linha);
    }
  }
  return out;
}

function textoDoPrompt(secao) {
  if (!secao) return null;
  const citacao = secao.linhas.filter((l) => /^\s*>/.test(l)).map((l) => l.replace(/^\s*>\s?/, ''));
  const texto = (citacao.length ? citacao : secao.linhas).join('\n').replace(/\n{2,}/g, '\n').trim();
  return texto ? texto.replace(/\s*\n\s*/g, ' ') : null;
}

/** { modelo, clipe, nomeModelo, nomeClipe } ou nulls quando não há prompts.md */
export function lerPrompts(pastaProduto) {
  const arq = path.join(pastaProduto, 'prompts.md');
  if (!existsSync(arq)) return { modelo: null, clipe: null, existe: false };
  const s = secoes(readFileSync(arq, 'utf8'));
  const achar = (re) => s.find((x) => re.test(x.titulo));
  const sModelo = achar(/modelo/i);
  const sClipe = achar(/clipe|flow|v[ií]deo/i);
  const nomeSalvar = (sec) => sec?.linhas.join('\n').match(/Salve como:\s*`?([^`\n]+)`?/i)?.[1]?.trim() ?? null;
  return {
    existe: true,
    modelo: textoDoPrompt(sModelo),
    clipe: textoDoPrompt(sClipe),
    nomeModelo: nomeSalvar(sModelo),
    nomeClipe: nomeSalvar(sClipe),
  };
}
