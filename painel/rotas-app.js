// Rotas da interface nova (Início, Painel, Produzir, Meus vídeos, Configurações) — /api/app/…
// Aqui só HTTP: o trabalho está em src/vitrine.js, src/fila-producao.js, src/videos.js e src/painel-dados.js.
import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import * as vitrine from '../src/vitrine.js';
import * as fila from '../src/fila-producao.js';
import * as videos from '../src/videos.js';
import { dadosDoPainel, lerGanhos, saudeDoSistema } from '../src/painel-dados.js';
import { abrirNoExplorer } from '../src/sistema.js';
import { lerAjustes, salvarAjustes } from '../src/tela.js';
import { emitir } from './eventos.js';
import { nomeArquivo } from '@linkclip/core';
import { criarLog } from '../src/log.js';

const log = criarLog('painel');

/** Vídeo como a tela precisa: sem caminhos do disco, com as URLs da capa e do arquivo. */
const paraTela = (v) => ({
  ...v,
  capa: v.tem_capa ? `/api/app/videos/${v.id}/capa` : null,
  arquivo: v.disponivel ? `/api/app/videos/${v.id}/arquivo` : null,
});

/** Card da vitrine: a foto local (produto por link) vira uma URL da API. */
const cardParaTela = (p) => (p ? { ...p, pasta: undefined, foto: p.foto?.startsWith('local:') ? `/api/app/vitrine/${p.id}/foto` : p.foto } : p);

export function rotasApp() {
  const r = express.Router();
  const rota = (fn) => async (req, res) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (e) {
      if (!res.headersSent) res.status(e.status ?? 400).json({ erro: e.message.split(/\r?\n/)[0] });
    }
  };
  const mudou = (canal) => emitir(canal, { em: Date.now() });

  // ---------- vitrine (Início) ----------
  r.get('/vitrine', rota(() => {
    const v = vitrine.lerVitrine();
    const naFila = new Map(fila.lerFilaProducao().itens.filter((x) => ['na_fila', 'produzindo'].includes(x.estado)).map((x) => [x.item_id, x.estado]));
    vitrine.garantirLinks({ aoMudar: () => mudou('vitrine') }).catch(() => {});
    return {
      ...v,
      produtos: v.produtos.map((p) => ({ ...cardParaTela(p), fila: naFila.get(p.id) ?? null })),
      destaque: cardParaTela(v.destaque),
      busca_estado: vitrine.estadoBusca(),
    };
  }));
  r.get('/vitrine/:id/foto', (req, res) => {
    const f = vitrine.fotoManual(req.params.id);
    if (!f) return res.status(404).end();
    res.sendFile(path.resolve(f));
  });
  r.post('/vitrine/links', rota(async (req) => {
    const out = await vitrine.adicionarPorLink(String(req.body?.texto ?? ''));
    mudou('vitrine');
    return out;
  }));
  r.get('/mineracao', rota(() => {
    const v = vitrine.lerVitrine();
    return { busca: v.busca, estado: vitrine.estadoBusca(), ignorados: vitrine.listarIgnorados() };
  }));
  r.post('/vitrine/:id/ignorar', rota((req) => { const o = vitrine.ignorarProduto(req.params.id); mudou('vitrine'); return o; }));
  r.post('/vitrine/:id/voltar', rota((req) => { const o = vitrine.voltarProduto(req.params.id); mudou('vitrine'); return o; }));

  // ---------- busca de novidades (mineração sob demanda) ----------
  r.get('/busca', rota(() => vitrine.estadoBusca()));
  r.post('/busca', rota(() => vitrine.buscarNovidades({ aoMudar: (e) => { emitir('busca', e); if (!e.rodando) mudou('vitrine'); } })));

  // ---------- fila de produção ----------
  r.get('/fila', rota(() => fila.lerFilaProducao()));
  r.post('/fila', rota((req) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 50) : [];
    if (!ids.length) throw new Error('Escolha pelo menos um produto.');
    return fila.adicionarNaFila(ids);
  }));
  r.post('/fila/limpar', rota(() => fila.limparConcluidos()));
  r.post('/fila/:id/cancelar', rota((req) => fila.cancelarItem(req.params.id)));
  r.post('/fila/:id/mover', rota((req) => fila.moverItem(req.params.id, String(req.body?.para ?? ''))));
  r.post('/fila/:id/tentar', rota((req) => fila.tentarDeNovo(req.params.id)));
  r.delete('/fila/:id', rota((req) => fila.removerItem(req.params.id)));

  // ---------- meus vídeos ----------
  r.get('/videos', rota(() => ({ videos: videos.listarVideos().map(paraTela) })));
  r.get('/videos/:id/capa', (req, res) => {
    try {
      const v = videos.localizarVideo(req.params.id);
      if (!v.capa) return res.status(404).end();
      res.sendFile(path.resolve(v.capa));
    } catch { res.status(404).end(); }
  });
  r.get('/videos/:id/arquivo', (req, res) => {
    try {
      const v = videos.localizarVideo(req.params.id);
      if (!v.final || !existsSync(v.final)) return res.status(404).json({ erro: 'O vídeo está no HD externo. Conecte o HD e tente de novo.' });
      const slug = v.rel.split('/').pop().replace(/^\d+_/, '');
      const nome = v.rel.startsWith('_link/') ? nomeArquivo(slug, Number(v.versao.slice(1))) : `${slug}_${v.versao}.mp4`;
      if (req.query.baixar) res.download(path.resolve(v.final), nome);
      else res.sendFile(path.resolve(v.final));
    } catch (e) { res.status(404).json({ erro: e.message }); }
  });
  r.get('/videos/:id/post', rota((req) => ({ texto: videos.localizarVideo(req.params.id).post })));
  r.post('/videos/:id/postado', rota((req) => { const o = videos.marcarVideoPostado(req.params.id, req.body?.postado !== false); mudou('videos'); return o; }));
  r.post('/videos/:id/abrir', rota((req) => {
    const v = videos.localizarVideo(req.params.id);
    if (!v.final) throw new Error('O vídeo está no HD externo. Conecte o HD e tente de novo.');
    log.info(`Abrir pasta: ${v.final}`);
    return abrirNoExplorer(v.final);
  }));
  r.delete('/videos/:id', rota((req) => { const o = videos.apagarVideo(req.params.id); mudou('videos'); return o; }));

  // ---------- painel (dashboard) ----------
  r.get('/painel', rota((req) => {
    const periodo = [7, 30, 90].includes(Number(req.query.periodo)) ? Number(req.query.periodo) : 30;
    return dadosDoPainel({ periodo }).then((d) => ({ ...d, ultimos: d.ultimos.map(paraTela) }));
  }));
  r.get('/painel/ganhos', rota(() => lerGanhos()));
  r.get('/saude', rota(() => saudeDoSistema()));

  // ---------- configurações ----------
  r.get('/ajustes', rota(() => lerAjustes()));
  r.post('/ajustes', rota((req) => salvarAjustes(req.body ?? {})));

  // fila mudou → as telas abertas atualizam na hora
  fila.aoMudarFila(() => mudou('fila'));
  return r;
}
