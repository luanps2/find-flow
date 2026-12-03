// Rotas da TELA PRINCIPAL (versão 1.0) — /api/tela/… (src/tela.js faz o trabalho; aqui só HTTP).
import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import * as tela from '../src/tela.js';
import { tokenExtensao } from '../src/link/extensao.js';

/** Item como a tela precisa (sem caminhos nem nada técnico). */
function paraTela(it) {
  const local = (p) => p && !/^https?:/.test(p);
  return {
    id: it.id, nome: it.nome, preco: it.preco ?? null, modo: it.modo, temVideo: !!it.temVideo, estado: it.estado,
    etapa: it.etapa ?? '', progresso: it.progresso ?? 0, erro: it.erro ?? null,
    foto: it.foto ? (local(it.foto) ? `/api/tela/arquivo/${it.id}/foto` : it.foto) : null,
    capa: it.capa && existsSync(it.capa) ? `/api/tela/arquivo/${it.id}/capa` : null,
    temPost: !!(it.post && existsSync(it.post)),
  };
}

export function rotasTela() {
  const r = express.Router();
  const rota = (fn) => async (req, res) => {
    try {
      res.json((await fn(req, res)) ?? { ok: true });
    } catch (e) {
      res.status(400).json({ erro: e.message.split(/\r?\n/)[0] });
    }
  };

  r.get('/estado', rota(() => {
    const f = tela.sincronizarFila();
    return { itens: f.itens.map(paraTela), produzindo: tela.produzindo(), minutos: tela.estimativa(f.itens), ajustes: tela.lerAjustes() };
  }));
  r.post('/links', rota((req) => tela.adicionarLinks(String(req.body?.texto ?? ''))));
  r.post('/mineracao', rota(() => tela.adicionarDaMineracao()));
  r.post('/item/:id/modo', rota((req) => paraTela(tela.mudarModo(req.params.id, req.body?.modo))));
  r.delete('/item/:id', rota((req) => tela.removerItem(req.params.id)));
  r.post('/produzir', rota(() => tela.produzirFila()));
  r.post('/item/:id/abrir', rota((req) => tela.abrirPasta(tela.lerFila().itens.find((x) => x.id === req.params.id))));
  r.get('/item/:id/post', rota((req) => ({ texto: tela.textoPost(tela.lerFila().itens.find((x) => x.id === req.params.id)) })));
  r.get('/arquivo/:id/:tipo', (req, res) => {
    const it = tela.lerFila().itens.find((x) => x.id === req.params.id);
    const arq = req.params.tipo === 'capa' ? it?.capa : req.params.tipo === 'foto' ? it?.foto : null;
    if (!arq || /^https?:/.test(arq) || !existsSync(arq)) return res.status(404).end();
    res.sendFile(path.resolve(arq));
  });
  r.get('/ajustes', rota(() => ({ ...tela.lerAjustes(), codigoExtensao: tokenExtensao() })));
  r.post('/ajustes', rota((req) => tela.salvarAjustes(req.body ?? {})));
  return r;
}
