// CONECTAR SHOPEE (app de desktop): login dentro do app, numa sessão própria que fica guardada (persist:shopee),
// e a visita a UMA página de produto por link, como uma visita normal, ouvindo só o que a própria página carrega
// (dados do produto com fotos e vídeo do vendedor; avaliações com fotos e vídeos). Nunca varre outras páginas,
// nunca faz pedido próprio à Shopee. Captcha/verificação ou pedido de login → para e avisa.
import { BrowserWindow, session } from 'electron';

const PARTICAO = 'persist:shopee';
const RE_PRODUTO = /\/api\/v4\/pdp\/get_pc|\/api\/v4\/item\/get\b/;
const RE_AVALIACOES = /\/api\/v\d\/item\/get_ratings|\/api\/v4\/pdp\/get_rw|get_ratings/;
const RE_BLOQUEIO = /\/verify\/|captcha|\/buyer\/login/i;

const sessao = () => {
  const s = session.fromPartition(PARTICAO);
  // o Chromium do app se apresenta como um Chrome comum (sem o "Electron/xx" no fim)
  const ua = s.getUserAgent().replace(/\s?(Electron|findflow)\/[\d.]+/gi, '');
  if (ua !== s.getUserAgent()) s.setUserAgent(ua);
  return s;
};

/** Conectada? (a Shopee guarda o id da conta no cookie SPC_U quando você está logado) */
export async function estado() {
  const cookies = await sessao().cookies.get({ domain: 'shopee.com.br' });
  const u = cookies.find((c) => c.name === 'SPC_U')?.value ?? '';
  return { conectada: /^\d+$/.test(u), disponivel: true };
}

let janelaLogin = null;
/** Abre a tela de login da Shopee; fecha sozinha quando o login dá certo (ou quando você fecha). */
export function conectar() {
  if (janelaLogin && !janelaLogin.isDestroyed()) { janelaLogin.focus(); return Promise.resolve({ aberta: true }); }
  return new Promise((resolve) => {
    janelaLogin = new BrowserWindow({
      width: 480, height: 760, title: 'Conectar Shopee', autoHideMenuBar: true,
      webPreferences: { partition: PARTICAO, sandbox: true, contextIsolation: true },
    });
    sessao();
    janelaLogin.loadURL('https://shopee.com.br/buyer/login?next=https%3A%2F%2Fshopee.com.br%2F');
    const vigia = setInterval(async () => {
      if ((await estado()).conectada) { clearInterval(vigia); janelaLogin?.close(); }
    }, 1500);
    janelaLogin.on('closed', async () => { clearInterval(vigia); janelaLogin = null; resolve(await estado()); });
  });
}

/** Desconecta: apaga a sessão da Shopee do app. */
export async function desconectar() {
  await sessao().clearStorageData();
  return estado();
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const pausaHumana = (min = 1200, max = 2200) => esperar(min + Math.random() * (max - min));

// trechos que rodam DENTRO da página (cliques e rolagem como uma pessoa faria)
const JS = {
  // há verificação/captcha na tela?
  // só conta uma verificação VISÍVEL e grande na tela (a página sempre carrega scripts antifraude escondidos)
  captcha: `[...document.querySelectorAll('iframe, [id*="captcha" i], [class*="captcha" i]')].some((e) => {
    if (e.tagName === 'IFRAME' && !/captcha|verify/i.test(e.src || '')) return false;
    const r = e.getBoundingClientRect(); const st = getComputedStyle(e);
    return r.width > 200 && r.height > 120 && st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.1;
  })`,
  // a seção de avaliações já apareceu? (rola até ela)
  irAvaliacoes: `(() => {
    const t = [...document.querySelectorAll('.product-ratings, [class*="product-rating"]')][0]
      || [...document.querySelectorAll('div,h2,span')].find((e) => e.children.length === 0 && /AVALIA[ÇC][ÕO]ES DO PRODUTO/i.test(e.textContent));
    if (!t) { window.scrollBy(0, Math.round(window.innerHeight * 0.7)); return false; }
    t.scrollIntoView({ block: 'start' }); return true;
  })()`,
  // clica no filtro "Com Mídia (N)" (fotos/vídeos) → devolve N, ou -1 se não existe
  filtroMidia: `(() => {
    const f = [...document.querySelectorAll('.product-rating-overview__filter')].find((e) => /m[ií]dia|fotos?\\s*\\/\\s*v[ií]deos?/i.test(e.textContent));
    if (!f) return -1;
    f.click();
    return Number((f.textContent.match(/\\((\\d+)/) || [])[1] || 0);
  })()`,
  // próxima página das avaliações → true se clicou
  proximaPagina: `(() => {
    const b = document.querySelector('.product-ratings__page-controller .shopee-icon-button--right');
    if (!b || b.disabled || b.classList.contains('shopee-icon-button--disabled')) return false;
    b.scrollIntoView({ block: 'center' }); b.click(); return true;
  })()`,
};

const videosNas = (respostas) => respostas.reduce((s, r) => s + (r?.data?.ratings ?? []).reduce((k, a) => k + (a.videos?.length ?? 0), 0), 0);

let visitando = false;
/**
 * Visita a página do produto (uma só, na sessão conectada) e devolve o que ELA carregou:
 * { url, titulo, pdp, avaliacoes: [json], paginas, aviso, chamadas }.
 * Nas avaliações: rola até a seção, aplica o filtro "Com Mídia" e passa as páginas (como uma pessoa, com pausas)
 * até ~alvoVideos vídeos. Captcha/verificação → para (antes do produto: erro; nas avaliações: fica com o que já veio + aviso).
 * A janela aparece sem roubar o foco: a página da Shopee só monta com a janela visível.
 */
export async function visitar(url, { aoLinha = () => {}, tempoMs = 45000, alvoVideos = 30, maxPaginas = 10 } = {}) {
  if (visitando) throw new Error('Já estou lendo outro produto. Espere terminar.');
  visitando = true;
  const win = new BrowserWindow({
    show: false, width: 1100, height: 860, title: 'FindFlow · lendo a página do produto', autoHideMenuBar: true,
    webPreferences: { partition: PARTICAO, sandbox: true, contextIsolation: true, backgroundThrottling: false },
  });
  sessao();
  const dbg = win.webContents.debugger;
  const pedidos = new Map();
  const pdp = [];
  const avaliacoes = [];
  const chamadas = [];
  let bloqueio = null;
  const rodar = (js) => win.webContents.executeJavaScript(js).catch(() => null);
  try {
    await win.loadURL('about:blank'); // o depurador só liga a rede com uma página aberta
    dbg.attach('1.3');
    dbg.on('message', async (_e, metodo, p) => {
      if (metodo === 'Network.responseReceived') {
        const u = p.response?.url ?? '';
        if (/\/api\/v\d\//.test(u)) chamadas.push(u.split('?')[0]);
        if (RE_PRODUTO.test(u)) pedidos.set(p.requestId, 'produto');
        else if (RE_AVALIACOES.test(u)) pedidos.set(p.requestId, 'avaliacoes');
      }
      if (metodo === 'Network.loadingFinished' && pedidos.has(p.requestId)) {
        const tipo = pedidos.get(p.requestId);
        try {
          const { body, base64Encoded } = await dbg.sendCommand('Network.getResponseBody', { requestId: p.requestId });
          const json = JSON.parse(base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body);
          (tipo === 'produto' ? pdp : avaliacoes).push(json);
        } catch { /* resposta que não é JSON */ }
      }
    });
    await Promise.race([
      dbg.sendCommand('Network.enable', { maxResourceBufferSize: 20e6, maxTotalBufferSize: 80e6 }),
      esperar(10000).then(() => { throw new Error('Não consegui preparar a leitura da página. Feche e abra o FindFlow e tente de novo.'); }),
    ]);
    const olhar = (_e, u) => { if (RE_BLOQUEIO.test(u)) bloqueio = /login/i.test(u) ? 'login' : 'verificacao'; };
    win.webContents.on('did-navigate', olhar);
    win.webContents.on('did-redirect-navigation', olhar);
    win.showInactive();
    aoLinha('Abrindo a página do produto');
    win.loadURL(url).catch(() => {});
    const limite = Date.now() + tempoMs;
    while (!pdp.length && !bloqueio && Date.now() < limite) await esperar(300);
    if (bloqueio === 'login') throw new Error('A Shopee pediu login. Clique em "Conectar Shopee", entre na sua conta e tente de novo.');
    if (bloqueio) throw new Error('A Shopee pediu uma verificação (captcha). Clique em "Conectar Shopee", resolva a verificação e tente de novo.');
    if (!pdp.length) throw new Error('A página do produto não carregou. Confira o link e tente de novo.');
    const erro = pdp[0]?.error;
    if (erro && erro !== 0) throw new Error(erro === 90309999 ? 'A Shopee pediu login. Clique em "Conectar Shopee" e tente de novo.' : `A Shopee não mostrou o produto (código ${erro}).`);

    // ---- avaliações com fotos/vídeos ----
    let aviso = null;
    let paginas = 0;
    aoLinha('Indo até as avaliações');
    let achou = false;
    for (let i = 0; i < 18 && !achou; i++) {
      if (bloqueio || await rodar(JS.captcha)) { bloqueio = 'verificacao'; break; }
      achou = !!(await rodar(JS.irAvaliacoes));
      await esperar(achou ? 1500 : 700);
    }
    const comMidia = achou && !bloqueio ? await rodar(JS.filtroMidia) : -1;
    if (comMidia === 0) aviso = 'Este produto não tem avaliações com fotos ou vídeos.';
    if (comMidia > 0) {
      const antes = avaliacoes.length;
      paginas = 1;
      aoLinha(`Lendo as avaliações com fotos e vídeos (${comMidia})`);
      for (let k = 0; k < 20 && avaliacoes.length === antes; k++) await esperar(300);
      while (paginas < maxPaginas) {
        const nVideos = videosNas(avaliacoes);
        aoLinha(`Avaliações com vídeo: página ${paginas}, ${nVideos} vídeo(s)`);
        if (nVideos >= alvoVideos) break;
        const ultima = avaliacoes.at(-1);
        if (ultima?.data && ultima.data.has_more === false) break;
        await pausaHumana();
        if (bloqueio || await rodar(JS.captcha)) { bloqueio = 'verificacao'; break; }
        const n = avaliacoes.length;
        if (!(await rodar(JS.proximaPagina))) break;
        for (let k = 0; k < 30 && avaliacoes.length === n && !bloqueio; k++) await esperar(300);
        if (avaliacoes.length === n) break;
        paginas++;
      }
    } else if (comMidia < 0 && !bloqueio) {
      aviso = 'Não achei o filtro de avaliações com mídia nesta página: usei as avaliações que apareceram.';
    }
    if (bloqueio) aviso = 'A Shopee pediu uma verificação (captcha) no meio das avaliações: parei e fiquei com o que já tinha. Para buscar mais, clique em "Conectar Shopee", resolva a verificação e busque de novo.';
    await esperar(500);
    // print da janela quando algo não saiu como esperado (fica no item como pagina.png, para conferir)
    const print = aviso ? await win.webContents.capturePage().then((im) => im.toPNG()).catch(() => null) : null;
    return {
      url: win.webContents.getURL(), titulo: win.webContents.getTitle(), pdp: pdp[0], avaliacoes, paginas, aviso, print,
      diagnostico: { achouAvaliacoes: achou, comMidia, bloqueio, url: win.webContents.getURL() }, chamadas: [...new Set(chamadas)],
    };
  } finally {
    try { dbg.detach(); } catch { /* já saiu */ }
    win.destroy();
    visitando = false;
  }
}
