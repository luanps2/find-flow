// Roda DENTRO da página da Shopee (mundo principal). É PASSIVA: só escuta as respostas que a própria página pediu
// (dados do produto e avaliações) e as repassa ao botao.js. Nunca faz requisição, nunca navega.
(() => {
  const R = globalThis.FindFlowRegras;
  if (!R || window.__findflowCaptura) return;
  window.__findflowCaptura = true;

  const repassar = (url, dados) => {
    const tipo = R.ehRespostaProduto(url) ? 'produto' : R.ehRespostaAvaliacoes(url) ? 'avaliacoes' : null;
    if (!tipo || !dados) return;
    window.postMessage({ fonte: 'findflow-captura', tipo, url: String(url), dados }, window.location.origin);
  };

  // fetch: lê uma CÓPIA da resposta que a página já recebeu (não pede nada de novo)
  const fetchOriginal = window.fetch;
  window.fetch = async function (...args) {
    const resposta = await fetchOriginal.apply(this, args);
    try {
      const url = resposta.url || (args[0] && args[0].url) || String(args[0]);
      if (R.ehRespostaProduto(url) || R.ehRespostaAvaliacoes(url)) resposta.clone().json().then((d) => repassar(url, d)).catch(() => {});
    } catch { /* nunca atrapalhar a página */ }
    return resposta;
  };

  // XMLHttpRequest: idem, ao terminar
  const abrir = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (metodo, url, ...resto) {
    this.__findflowUrl = url;
    return abrir.call(this, metodo, url, ...resto);
  };
  const enviar = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', () => {
      try {
        const url = this.responseURL || this.__findflowUrl;
        if (!(R.ehRespostaProduto(url) || R.ehRespostaAvaliacoes(url))) return;
        const d = this.responseType === 'json' ? this.response : JSON.parse(this.responseText);
        repassar(url, d);
      } catch { /* resposta que não é JSON */ }
    });
    return enviar.apply(this, args);
  };
})();
