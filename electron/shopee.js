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

let visitando = false;
/**
 * Visita a página do produto (uma só) e devolve o que ela carregou: { url, titulo, pdp, avaliacoes: [json] }.
 * Erro humano em: sem login, verificação/captcha, página que não carregou.
 */
export async function visitar(url, { aoLinha = () => {}, tempoMs = 40000 } = {}) {
  if (visitando) throw new Error('Já estou lendo outro produto. Espere terminar.');
  visitando = true;
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { partition: PARTICAO, sandbox: true, contextIsolation: true } });
  sessao();
  const dbg = win.webContents.debugger;
  const pedidos = new Map();
  const pdp = [];
  const avaliacoes = [];
  let bloqueio = null;
  try {
    await win.loadURL('about:blank'); // o depurador só liga a rede com uma página aberta
    dbg.attach('1.3');
    dbg.on('message', async (_e, metodo, p) => {
      if (metodo === 'Network.responseReceived') {
        const u = p.response?.url ?? '';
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
      dbg.sendCommand('Network.enable', { maxResourceBufferSize: 20e6, maxTotalBufferSize: 60e6 }),
      esperar(10000).then(() => { throw new Error('Não consegui preparar a leitura da página. Feche e abra o FindFlow e tente de novo.'); }),
    ]);
    const olhar = (_e, u) => { if (RE_BLOQUEIO.test(u)) bloqueio = /login/i.test(u) ? 'login' : 'verificacao'; };
    win.webContents.on('did-navigate', olhar);
    win.webContents.on('did-redirect-navigation', olhar);
    aoLinha('Abrindo a página do produto');
    win.loadURL(url).catch(() => {});
    const limite = Date.now() + tempoMs;
    while (!pdp.length && !bloqueio && Date.now() < limite) await esperar(300);
    if (bloqueio === 'login') throw new Error('A Shopee pediu login. Clique em "Conectar Shopee", entre na sua conta e tente de novo.');
    if (bloqueio) throw new Error('A Shopee pediu uma verificação. Clique em "Conectar Shopee", resolva a verificação e tente de novo.');
    if (!pdp.length) throw new Error('A página do produto não carregou. Confira o link e tente de novo.');
    const erro = pdp[0]?.error;
    if (erro && erro !== 0) throw new Error(erro === 90309999 ? 'A Shopee pediu login. Clique em "Conectar Shopee" e tente de novo.' : `A Shopee não mostrou o produto (código ${erro}).`);
    // desce a página como uma pessoa (as avaliações só carregam quando aparecem na tela)
    aoLinha('Lendo as avaliações');
    for (let i = 0; i < 10; i++) {
      await win.webContents.executeJavaScript('window.scrollBy(0, Math.round(window.innerHeight * 0.8))').catch(() => {});
      await esperar(900);
      if (avaliacoes.length && i >= 4) break;
    }
    await esperar(600);
    return { url: win.webContents.getURL(), titulo: win.webContents.getTitle(), pdp: pdp[0], avaliacoes };
  } finally {
    try { dbg.detach(); } catch { /* já saiu */ }
    win.destroy();
    visitando = false;
  }
}
