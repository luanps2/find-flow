// Fila simples com N workers: processa os itens em paralelo, no máximo N ao mesmo tempo.
// Mantém a ordem dos resultados igual à ordem dos itens.
export async function executarFila(itens, workers, tarefa) {
  const resultados = new Array(itens.length);
  let proximo = 0;
  const worker = async () => {
    while (proximo < itens.length) {
      const i = proximo++;
      resultados[i] = await tarefa(itens[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, workers), itens.length) }, worker));
  return resultados;
}
