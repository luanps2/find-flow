// FindFlow para Windows (Electron): abre o painel numa janela própria. O servidor Node do painel roda aqui dentro
// (ou, se já estiver aberto em outro terminal, a janela só se conecta a ele). Links da Shopee abrem no navegador.
//   npm run app
import { app, BrowserWindow, shell, nativeTheme } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
process.chdir(path.join(AQUI, '..')); // atalho do Windows abre em outra pasta; a esteira usa a pasta do projeto
const PORTA = Number(process.env.PORTA_PAINEL) || 3333;
const URL_PAINEL = `http://localhost:${PORTA}/`;

async function painelNoAr(tentativas = 1) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(`${URL_PAINEL}api/estado`, { signal: AbortSignal.timeout(1500) });
      if (r.ok) return true;
    } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

// ponte para o servidor (que roda neste processo): Conectar Shopee e visita à página do produto
import * as shopee from './shopee.js';
globalThis.findflowDesktop = { shopee };

async function garantirPainel() {
  if (await painelNoAr()) return;
  await import('../painel/servidor.js'); // sobe o servidor neste processo
  if (!(await painelNoAr(60))) throw new Error('O painel não respondeu.');
}

const ehDoPainel = (url) => url.startsWith(URL_PAINEL) || url.startsWith(`http://127.0.0.1:${PORTA}/`);

function criarJanela() {
  const janela = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 640,
    title: 'FindFlow',
    icon: path.join(AQUI, 'icone.ico'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#121417' : '#F7F7F8',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(AQUI, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  janela.once('ready-to-show', () => janela.show());
  // links externos (Shopee, Google Flow…) abrem no navegador; o painel fica na janela
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !ehDoPainel(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  janela.webContents.on('will-navigate', (ev, url) => {
    if (!ehDoPainel(url)) { ev.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); }
  });
  janela.loadURL(URL_PAINEL);
  return janela;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('br.findflow.app');
  app.on('second-instance', () => {
    const j = BrowserWindow.getAllWindows()[0];
    if (j) { if (j.isMinimized()) j.restore(); j.focus(); }
  });
  app.whenReady().then(async () => {
    try {
      await garantirPainel();
    } catch (e) {
      const { dialog } = await import('electron');
      dialog.showErrorBox('FindFlow', `Não consegui abrir o FindFlow: ${e.message}\nFeche outros FindFlow abertos e tente de novo.`);
      app.quit();
      return;
    }
    criarJanela();
  });
  app.on('window-all-closed', () => app.quit());
}
