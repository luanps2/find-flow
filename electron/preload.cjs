// Ponte mínima entre a janela e o app (sem acesso ao Node na página). A página sabe que está no app de desktop.
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('findflowApp', { desktop: true, plataforma: process.platform });
