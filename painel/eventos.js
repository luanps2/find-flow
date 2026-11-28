// Server-Sent Events: o servidor "empurra" logs, progresso e mudanças para a página.
// Guarda as últimas linhas de cada canal para quem abrir/recarregar a página no meio de uma tarefa.

const clientes = new Set();
const historico = { log: [], claude: [], producao: [] };
const LIMITE = 400;

export function conectarSSE(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('retry: 2000\n\n');
  // envia o que já aconteceu (log recente) para a página não começar vazia
  res.write(`event: historico\ndata: ${JSON.stringify(historico)}\n\n`);
  clientes.add(res);
  const pulso = setInterval(() => res.write(': pulso\n\n'), 20000);
  req.on('close', () => {
    clearInterval(pulso);
    clientes.delete(res);
  });
}

export function emitir(tipo, dados) {
  if (historico[tipo]) {
    historico[tipo].push(dados);
    if (historico[tipo].length > LIMITE) historico[tipo].splice(0, historico[tipo].length - LIMITE);
  }
  const msg = `event: ${tipo}\ndata: ${JSON.stringify(dados)}\n\n`;
  for (const c of clientes) c.write(msg);
}

export function limparHistorico(tipo) {
  if (historico[tipo]) historico[tipo].length = 0;
}
