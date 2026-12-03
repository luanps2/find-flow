// Botão "Enviar ao FindFlow" na página de produto. Guarda o que a captura repassou (só desta página) e, no clique,
// manda ao FindFlow deste computador. Não lê outras páginas nem pede nada à Shopee.
(() => {
  const R = globalThis.FindFlowRegras;
  if (!R) return;
  let itemAtual = null;
  let produto = null;
  let avaliacoes = [];

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.data?.fonte !== 'findflow-captura') return;
    const ids = R.idsDaUrl(location.href);
    if (!ids) return;
    if (ev.data.tipo === 'produto') produto = ev.data.dados;
    if (ev.data.tipo === 'avaliacoes') avaliacoes.push(ev.data.dados);
    atualizar();
  });

  const caixa = document.createElement('div');
  caixa.className = 'findflow-caixa';
  caixa.innerHTML = '<button type="button" class="findflow-botao">Enviar ao FindFlow</button>'
    + '<p class="findflow-dica">Role até as avaliações para incluir os vídeos delas.</p><p class="findflow-status" aria-live="polite"></p>';
  const botao = caixa.querySelector('.findflow-botao');
  const status = caixa.querySelector('.findflow-status');

  function atualizar() {
    const ids = R.idsDaUrl(location.href);
    const naPagina = R.ehPaginaProduto(location.href);
    // trocou de produto (a Shopee muda a página sem recarregar): começa do zero
    if (ids?.itemId !== itemAtual) { itemAtual = ids?.itemId ?? null; produto = null; avaliacoes = []; status.textContent = ''; }
    if (naPagina && !caixa.isConnected) document.body.appendChild(caixa);
    if (!naPagina && caixa.isConnected) caixa.remove();
    botao.disabled = !produto;
    botao.title = produto ? '' : 'Aguarde a página do produto terminar de carregar';
  }

  botao.addEventListener('click', () => {
    botao.disabled = true;
    status.textContent = 'Enviando…';
    const pacote = { url: location.href, titulo: document.title, pdp: produto, avaliacoes };
    chrome.runtime.sendMessage({ tipo: 'enviar', pacote }, (r) => {
      status.textContent = R.textoRetorno(chrome.runtime.lastError ? null : r);
      botao.disabled = false;
    });
  });

  setInterval(atualizar, 1000);
  atualizar();
})();
