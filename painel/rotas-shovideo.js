// Rotas do ShoVideo (desktop) — /api/sv/… Só HTTP; o trabalho está em src/shovideo/.
import express from 'express';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { carregarConfig, RAIZ } from '../src/config.js';
import { criarLog } from '../src/log.js';
import { PASTA_DADOS } from '../src/dados.js';
import { listarBiblioteca, salvarNaBiblioteca } from '../src/musica.js';
import { narrarEdge } from '../src/voz.js';
import { ffmpeg } from '../src/exec.js';
import * as mat from '../src/shovideo/materiais.js';
import { gerarRoteiros, reescrever } from '../src/shovideo/roteiro-ia.js';
import { gerarVideos, OPCOES_PADRAO } from '../src/shovideo/gerar.js';
import { problemasDoRoteiro } from '../shovideo/nucleo/roteiro.ts';
import { fonteDasCenas, TEXTO_FONTE } from '../shovideo/nucleo/materiais.ts';
import { emitir } from './eventos.js';

const log = criarLog('shovideo');
const PASTA_GANCHOS = path.join(RAIZ, 'assets', 'ganchos');
const VOZES = [
  { id: 'pt-BR-FranciscaNeural', nome: 'Francisca', genero: 'feminina' },
  { id: 'pt-BR-ThalitaMultilingualNeural', nome: 'Thalita', genero: 'feminina' },
  { id: 'pt-BR-AntonioNeural', nome: 'Antonio', genero: 'masculina' },
];

// estado da busca e da geração (uma de cada por vez)
const busca = { rodando: false, texto: '', progresso: 0, erro: null, itemId: null };
const geracao = { rodando: false, itemId: null, videos: [], erro: null, cancelar: false };

/** Fonte das cenas marcadas (o que a tela mostra). */
const fonteDoProjeto = (p) => fonteDasCenas(p.selecionadas.map((id) => p.cenas.find((c) => c.id === id)).filter(Boolean));

/** Projeto para a tela: sem caminhos do disco (miniaturas e prévias viram URLs); cenas descartadas ficam de fora. */
function projetoParaTela(p) {
  if (!p) return null;
  const fonte = fonteDoProjeto(p);
  return {
    itemId: p.itemId, produto: { ...p.produto, foto: p.produto.foto ? `/api/sv/projeto/${p.itemId}/foto` : null },
    cenas: p.cenas.filter((c) => !c.descartada).map((c) => ({
      id: c.id, origem: c.origem, tipo: c.tipo, inicio: c.inicio, duracao: c.duracao,
      miniatura: c.miniatura ? `/api/sv/projeto/${p.itemId}/cena/${c.id}` : null,
      previa: c.tipo === 'clipe' ? `/api/sv/projeto/${p.itemId}/cena/${c.id}/video` : null,
    })),
    descartadas: p.cenas.filter((c) => c.descartada).reduce((m, c) => ({ ...m, [c.descartada]: (m[c.descartada] ?? 0) + 1 }), {}),
    fonte, textoFonte: TEXTO_FONTE[fonte],
    selecionadas: p.selecionadas, materiais: p.materiais, avisos: p.avisos, conectada: p.conectada, roteiro: p.roteiro ?? null,
    videos: (p.videos ?? []).map((v) => ({ ...v, revisao: undefined })),
  };
}

export function rotasShoVideo() {
  const r = express.Router();
  const rota = (fn) => async (req, res) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (e) {
      if (!res.headersSent) res.status(e.status ?? 400).json({ erro: e.message.split(/\r?\n/)[0] });
    }
  };
  const projetoOu404 = (itemId) => {
    const p = mat.lerProjeto(itemId);
    if (!p) throw Object.assign(new Error('Cole o link do produto primeiro.'), { status: 404 });
    return p;
  };

  // ---------- estado geral: Shopee conectada, vozes, músicas, ganchos, busca e geração em andamento ----------
  r.get('/estado', rota(async () => ({
    shopee: await mat.estadoShopee(),
    vozes: VOZES,
    musicas: listarBiblioteca(carregarConfig()).map((m) => ({ arquivo: m.arquivo, nome: m.nome })),
    ganchos: existsSync(PASTA_GANCHOS) ? readdirSync(PASTA_GANCHOS).filter((n) => /\.(mp4|mov|webm)$/i.test(n)) : [],
    opcoes: OPCOES_PADRAO,
    busca: { ...busca }, geracao: { ...geracao, cancelar: undefined },
  })));

  // ---------- Conectar Shopee (só no app de desktop) ----------
  r.post('/shopee/conectar', rota(async () => {
    const p = mat.ponteShopee();
    if (!p) throw new Error('Para conectar a Shopee, abra o FindFlow pelo app (atalho FindFlow na Área de Trabalho).');
    return p.conectar();
  }));
  r.post('/shopee/desconectar', rota(async () => mat.ponteShopee()?.desconectar() ?? { conectada: false }));

  // ---------- busca de materiais ----------
  r.post('/materiais', rota(async (req) => {
    if (busca.rodando) throw new Error('Já estou buscando um produto. Espere terminar.');
    Object.assign(busca, { rodando: true, texto: 'Buscando as cenas…', progresso: 0.02, erro: null, itemId: null });
    emitir('sv', { tipo: 'busca', ...busca });
    try {
      const p = await mat.buscarMateriais(String(req.body?.link ?? ''), {
        aoEtapa: (e) => { Object.assign(busca, { texto: e.texto, progresso: e.progresso }); emitir('sv', { tipo: 'busca', ...busca }); },
      });
      busca.itemId = p.itemId;
      return projetoParaTela(p);
    } catch (e) {
      busca.erro = e.message;
      throw e;
    } finally {
      busca.rodando = false;
      emitir('sv', { tipo: 'busca', ...busca });
    }
  }));

  r.get('/projeto/:id', rota((req) => projetoParaTela(projetoOu404(req.params.id))));
  r.get('/projeto/:id/cena/:cena', (req, res) => {
    const c = mat.lerProjeto(req.params.id)?.cenas.find((x) => x.id === req.params.cena);
    if (!c?.miniatura || !existsSync(c.miniatura)) return res.status(404).end();
    res.sendFile(path.resolve(c.miniatura));
  });
  // prévia da cena (o vídeo de onde ela sai; a tela toca só o trecho ao passar o mouse)
  r.get('/projeto/:id/cena/:cena/video', (req, res) => {
    const c = mat.lerProjeto(req.params.id)?.cenas.find((x) => x.id === req.params.cena);
    if (c?.tipo !== 'clipe' || !existsSync(c.arquivo)) return res.status(404).end();
    res.sendFile(path.resolve(c.arquivo));
  });
  r.get('/projeto/:id/foto', (req, res) => {
    const f = mat.lerProjeto(req.params.id)?.produto.foto;
    if (!f || !existsSync(f)) return res.status(404).end();
    res.sendFile(path.resolve(f));
  });
  // cenas marcadas, na ordem
  r.put('/projeto/:id/cenas', rota((req) => {
    const p = projetoOu404(req.params.id);
    const ids = (Array.isArray(req.body?.selecionadas) ? req.body.selecionadas : []).map(String).filter((id) => p.cenas.some((c) => c.id === id && !c.descartada));
    p.selecionadas = [...new Set(ids)];
    p.fonte = fonteDoProjeto(p);
    return projetoParaTela(mat.gravarProjeto(p));
  }));
  // Minhas cenas (enviar da galeria)
  r.post('/projeto/:id/minhas', express.raw({ type: () => true, limit: '500mb' }), rota(async (req) => {
    if (!req.body?.length) throw new Error('Arquivo vazio.');
    return projetoParaTela(await mat.adicionarMinhaCena(req.params.id, String(req.query.nome ?? ''), req.body));
  }));

  // ---------- roteiro ----------
  r.post('/projeto/:id/roteiro', rota(async (req) => {
    const p = projetoOu404(req.params.id);
    const duracao = [12, 15, 20].includes(Number(req.body?.duracao)) ? Number(req.body.duracao) : 15;
    const produto = { itemId: p.itemId, nome: p.produto.nome, nicho: p.produto.nicho, loja: p.produto.loja, loja_tipo: p.produto.loja_tipo };
    const r0 = req.body?.texto
      ? await reescrever({ produto, texto: String(req.body.texto).slice(0, 1500), duracao })
      : (await gerarRoteiros({ produto, duracao, quantidade: 1, ia: req.body?.ia !== false }))[0];
    p.roteiro = { texto: r0.texto, frases: r0.cenas.map((c) => c.titulo) };
    mat.gravarProjeto(p);
    return { ...p.roteiro, origem: r0.origem, problemas: problemasDoRoteiro(r0.texto) };
  }));
  r.post('/roteiro/conferir', rota((req) => ({ problemas: problemasDoRoteiro(String(req.body?.texto ?? '')) })));

  // ---------- amostra de voz ----------
  r.get('/voz/:voz/amostra', async (req, res) => {
    const voz = VOZES.find((v) => v.id === req.params.voz);
    if (!voz) return res.status(404).end();
    const arq = path.join(PASTA_DADOS, 'amostras', `${voz.id}.mp3`);
    try {
      if (!existsSync(arq)) {
        mkdirSync(path.dirname(arq), { recursive: true });
        const wav = arq.replace(/\.mp3$/, '.wav');
        await narrarEdge({ texto: 'Olha só que achado! Pega o seu no carrinho aqui embaixo.', voz: voz.id, saida: wav, cfg: carregarConfig() });
        await ffmpeg(['-i', wav, '-b:a', '96k', arq]);
      }
      res.sendFile(arq);
    } catch (e) { res.status(500).json({ erro: `Não consegui gerar a amostra: ${e.message}` }); }
  });

  // ---------- música e gancho (enviar arquivo) ----------
  r.post('/musica', express.raw({ type: () => true, limit: '200mb' }), rota((req) => {
    if (!req.body?.length) throw new Error('Arquivo vazio.');
    const m = salvarNaBiblioteca(carregarConfig(), { nomeArquivo: String(req.query.nome ?? 'musica.mp3'), conteudo: req.body, nome: String(req.query.nome ?? '').replace(/\.\w+$/, '') });
    return { arquivo: m.arquivo, nome: m.nome };
  }));
  r.get('/musica/:arquivo', (req, res) => {
    const m = listarBiblioteca(carregarConfig()).find((x) => x.arquivo === req.params.arquivo);
    if (!m) return res.status(404).end();
    res.sendFile(path.join(carregarConfig().musica.pasta, m.arquivo));
  });
  r.post('/gancho', express.raw({ type: () => true, limit: '300mb' }), rota((req) => {
    if (!req.body?.length) throw new Error('Arquivo vazio.');
    const nome = `${Date.now()}_${String(req.query.nome ?? 'gancho.mp4').replace(/[^\w.-]+/g, '_').slice(-50)}`;
    if (!/\.(mp4|mov|webm)$/i.test(nome)) throw new Error('Envie um vídeo (mp4, mov ou webm).');
    mkdirSync(PASTA_GANCHOS, { recursive: true });
    writeFileSync(path.join(PASTA_GANCHOS, nome), req.body);
    return { arquivo: nome };
  }));

  // ---------- gerar ----------
  r.post('/gerar', rota((req) => {
    if (geracao.rodando) throw new Error('Já estou gerando vídeos. Espere terminar.');
    const { itemId, opcoes = {}, roteiro = null, frases = null } = req.body ?? {};
    projetoOu404(itemId);
    if (roteiro && problemasDoRoteiro(roteiro).length) throw new Error(problemasDoRoteiro(roteiro)[0]);
    const op = { ...opcoes };
    if (op.gancho?.arquivo) op.gancho = { ...op.gancho, arquivo: path.join(PASTA_GANCHOS, path.basename(op.gancho.arquivo)) };
    if (op.musica?.modo === 'arquivo') op.musica = { ...op.musica, modo: 'biblioteca' }; // o envio já entra na biblioteca
    const n = Math.max(1, Math.min(6, Number(op.quantidade) || 2));
    Object.assign(geracao, { rodando: true, itemId: String(itemId), erro: null, cancelar: false,
      videos: Array.from({ length: n }, (_, i) => ({ video: i + 1, texto: 'Na fila', progresso: 0 })) });
    emitir('sv', { tipo: 'gerar', ...geracao, cancelar: undefined });
    gerarVideos({
      itemId: String(itemId), opcoes: op, roteiroEditado: roteiro, frasesTela: Array.isArray(frases) ? frases.map((f) => String(f).slice(0, 60)) : null,
      deveParar: () => geracao.cancelar,
      aoProgresso: (e) => { geracao.videos[e.video - 1] = { ...geracao.videos[e.video - 1], ...e }; emitir('sv', { tipo: 'gerar', ...geracao, cancelar: undefined }); },
    }).catch((e) => { geracao.erro = e.message.split(/\r?\n/)[0]; log.erro(e.message); })
      .finally(() => {
        geracao.rodando = false;
        if (geracao.cancelar) for (const v of geracao.videos) if (!v.pronto && !v.erro) Object.assign(v, { texto: 'Cancelado', progresso: 0 });
        emitir('sv', { tipo: 'gerar', ...geracao, cancelar: undefined });
        emitir('videos', { em: Date.now() });
      });
    return { iniciado: true };
  }));
  r.get('/gerar', rota(() => ({ ...geracao, cancelar: undefined })));
  r.post('/gerar/cancelar', rota(() => { if (geracao.rodando) geracao.cancelar = true; return { ok: true }; }));
  return r;
}
