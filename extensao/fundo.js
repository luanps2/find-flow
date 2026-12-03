// Recebe o pacote do botão e manda ao FindFlow deste computador (painel em http://127.0.0.1:3333), com o token.
chrome.runtime.onMessage.addListener((msg, _remetente, responder) => {
  if (msg?.tipo !== 'enviar') return false;
  chrome.storage.local.get('token').then(async ({ token }) => {
    if (!token) return responder({ erro: 'Cole o código do FindFlow nas opções da extensão (clique com o botão direito no ícone → Opções).' });
    try {
      const r = await fetch('http://127.0.0.1:3333/api/extensao/receber', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FindFlow-Token': token }, body: JSON.stringify(msg.pacote),
      });
      const j = await r.json().catch(() => ({}));
      responder(r.ok ? j : { erro: j.erro || 'O FindFlow recusou o envio.' });
    } catch {
      responder({ erro: 'Não consegui falar com o FindFlow. Abra o painel do FindFlow neste computador e tente de novo.' });
    }
  });
  return true; // resposta assíncrona
});
