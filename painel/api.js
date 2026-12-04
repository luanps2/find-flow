// Rotas /api do painel. Regra: aqui NÃO há lógica da esteira — só chamadas às funções de src/.
import express from 'express';
import { rotasTela } from './tela.js';
import { rotasApp } from './rotas-app.js';
import { rotasLinkClip } from './rotas-linkclip.js';
import { recuperarFila } from '../src/fila-producao.js';
import { existsSync, readFileSync, writeFileSync, statSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { carregarConfig, RAIZ, pastaSaida } from '../src/config.js';
import { dataLocal, criarLog } from '../src/log.js';
import {
  listarProdutosDoDia, atualizarResumoDia, lerStatus, atualizarMaterial, contarMaterial,
  videosProntos, marcarPostado, listarDias,
} from '../src/status.js';
import { lerListaProdutos, criarProdutos } from '../src/novo.js';
import { validarRoteiro, estimarDuracao, lerVersoes } from '../src/roteiro.js';
import { listarMaterial, salvarMaterial, removerMaterial, SUBPASTAS, nomeSeguro } from '../src/material.js';
import { executarMontagem, estadoMontagem } from '../src/montagem.js';
import { gerarParaPostar, lerIndicePostar, separarPost, PASTA_POSTAR } from '../src/postagem.js';
import { pastaPostar, entregarPendentes, produtosPendentes, hdDisponivel } from '../src/armazenamento.js';
import { executarClaude, localizarClaude, pedidoRoteiros } from '../src/claude.js';
import { buscarCandidatos, criarProdutosMinerados } from '../src/minerar.js';
import { produzirDia, estimarProducao, estadoProducao, lerProducao, ETAPAS_PRODUCAO } from '../src/produzir.js';
import { gerarClipeQuadroFinal } from '../src/clipes.js';
import { premiumAtivo, estadoPremium, gerarFlow, montarPremium, PASTA_PREMIUM, ARQ_VIDEO_FLOW } from '../src/premium.js';
import { estadoStoryboard, refazerImagem, escolherVariacao, produtoDeTeste, ARQ_PRANCHA } from '../src/storyboard.js';
import { estadoComfy } from '../src/provedores/comfy/cliente.js';
import { espacoDisco } from '../src/disco.js';
import { mediasDeTempo, estimarNoite } from '../src/tempos.js';
import { lerConfiguracoes, salvarConfiguracoes } from '../src/configuracoes.js';
import { aplicarAgenda, estadoAgenda } from '../src/agenda.js';
import { listarBiblioteca, salvarNaBiblioteca, atualizarBiblioteca, removerDaBiblioteca, estilosMusica, musicaDoProduto, nomeSeguro as nomeSeguroMusica } from '../src/musica.js';
import { referenciaFolha } from '../src/modelos.js';
import { ultimasNoites } from '../src/noite.js';
import { emitir, limparHistorico } from './eventos.js';

const log = criarLog('painel');
// pasta dos dias de trabalho (config.json → armazenamento.trabalho), lida a cada pedido
const saida = () => pastaSaida();

// ---------------- estado das tarefas em andamento (só deste processo) ----------------
const tarefas = {
  montagem: null, // { dia, inicio, progresso: { "003_x": { v1: {progresso, etapa, mensagem} } } }
  claude: null, // { dia, inicio }
  producao: null, // { dia, inicio, etapas: { id: { estado, mensagem } } }
};

// ---------------- validação de parâmetros (nunca sair de saida/) ----------------
class ErroHttp extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}

function validarDia(dia) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia ?? '')) throw new ErroHttp(400, `Data inválida: ${dia}`);
  return path.join(saida(), dia);
}

function pastaDoProduto(dia, pasta) {
  const pastaDia = validarDia(dia);
  if (!pasta || pasta !== path.basename(pasta) || pasta.startsWith('.') || pasta.startsWith('_')) {
    throw new ErroHttp(400, 'Produto inválido');
  }
  const p = path.join(pastaDia, pasta);
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new ErroHttp(404, `Produto não encontrado: ${pasta}`);
  return p;
}

function lerJsonSeguro(arq) {
  try {
    return JSON.parse(readFileSync(arq, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

const rota = (fn) => async (req, res) => {
  try {
    const r = await fn(req, res);
    if (r !== undefined && !res.headersSent) res.json(r);
  } catch (e) {
    const status = e.status ?? 500;
    if (status >= 500) log.erro(e.stack ?? e.message);
    if (!res.headersSent) res.status(status).json({ erro: e.message });
  }
};

// ---------------- visão de um produto (para as telas) ----------------
const ROTULO_ETAPA = {
  'aguardando material': 'aguardando material',
  pendente: 'pronto p/ montar',
  'narração': 'renderizando',
  render: 'renderizando',
  'concluído': 'concluído',
  erro: 'erro',
};

function resumoProduto(pastaProduto) {
  const nomePasta = path.basename(pastaProduto);
  const produto = lerJsonSeguro(path.join(pastaProduto, 'produto.json')) ?? {};
  const roteiro = lerJsonSeguro(path.join(pastaProduto, 'roteiro.json'));
  const status = lerStatus(pastaProduto) ?? {};
  const material = contarMaterial(pastaProduto);
  const prontos = videosProntos(pastaProduto);
  const versoes = roteiro ? lerVersoes(roteiro).map((v) => v.id) : [];
  const sb = Array.isArray(roteiro?.storyboard);
  const entregue = !!status.entregue; // vídeos no HD externo; imagens e clipes já saíram do SSD
  const falta = [];
  if (!roteiro && !entregue) falta.push('roteiro');
  if (material.fotos === 0) falta.push('fotos');
  if (!entregue && sb && material.storyboard < roteiro.storyboard.length) falta.push('storyboard');
  let etapa = status.etapa ?? 'aguardando material';
  // produto com tudo pronto mas status antigo: mostra como pronto p/ montar
  if (etapa === 'aguardando material' && roteiro && material.fotos + material.storyboard > 0) etapa = 'pendente';
  const montando = tarefas.montagem?.progresso?.[nomePasta];
  return {
    pasta: nomePasta,
    numero: nomePasta.slice(0, 3),
    nome: produto.nome ?? nomePasta,
    link: produto.link_afiliado ?? '',
    observacoes: produto.observacoes ?? '',
    etapa,
    rotulo: montando ? 'renderizando' : (ROTULO_ETAPA[etapa] ?? etapa),
    material,
    falta,
    tem_roteiro: !!roteiro,
    teste: !!(produto.teste || produto.simulado),
    storyboard: sb && !entregue ? { total: roteiro.storyboard.length, prontas: material.storyboard } : null,
    entregue,
    versoes,
    prontos,
    postados: Object.keys(status.postados ?? {}).filter((v) => prontos.includes(v)),
    erro: status.erro ?? null,
    status_versoes: status.versoes ?? {},
    // aviso do storyboard (ex.: "ComfyUI indisponível: usando as fotos"), quando não está tudo pronto
    aviso: status.storyboard?.estado && !['pronto'].includes(status.storyboard.estado) && !String(status.storyboard.estado).startsWith('faltam')
      ? status.storyboard.estado : null,
  };
}

function resumoDia(dia) {
  const pastaDia = validarDia(dia);
  if (!existsSync(pastaDia)) {
    return { dia, existe: false, produtos: [], cards: { produtos: 0, videos: 0, pendentes: 0, erros: 0, postados: 0 } };
  }
  atualizarResumoDia(pastaDia);
  const produtos = listarProdutosDoDia(pastaDia).map(resumoProduto);
  return {
    dia,
    existe: true,
    produtos,
    cards: {
      produtos: produtos.length,
      videos: produtos.reduce((s, p) => s + p.prontos.length, 0),
      pendentes: produtos.filter((p) => !['concluído', 'erro'].includes(p.etapa)).length,
      erros: produtos.filter((p) => p.etapa === 'erro').length,
      postados: produtos.reduce((s, p) => s + p.postados.length, 0),
    },
  };
}

// estado do ComfyUI: consultado em segundo plano a cada 5 s no máximo (o /estado não espera a GPU)
let comfyCache = { online: false, verificando: true };
let comfyEm = 0;
function estadoComfyCache() {
  if (Date.now() - comfyEm > 5000) {
    comfyEm = Date.now();
    estadoComfy(carregarConfig(), { timeoutMs: 2000 }).then((e) => { comfyCache = e; }).catch(() => {});
  }
  return comfyCache;
}

function discos() {
  const cfg = carregarConfig();
  return {
    pendentes: cfg.armazenamento.mover_finais ? produtosPendentes(cfg).length : 0,
    ssd: espacoDisco('C:\\'),
    externo: espacoDisco(cfg.armazenamento?.final ?? 'J:\\'),
    minimo_gb: cfg.comfy?.espaco_minimo_gb ?? 30,
  };
}

function estadoGeral() {
  const m = estadoMontagem();
  const pr = estadoProducao();
  return {
    comfy: estadoComfyCache(),
    discos: discos(),
    producao: pr.rodando
      ? { rodando: true, origem: pr.origem, dia: pr.dia, inicio: pr.inicio, etapa: pr.etapa, etapas: tarefas.producao?.etapas ?? null }
      : { rodando: false },
    hoje: dataLocal(),
    montagem: m.rodando
      ? { rodando: true, origem: m.origem, dia: m.dia, inicio: m.inicio, progresso: tarefas.montagem?.progresso ?? {} }
      : { rodando: false },
    claude: tarefas.claude ? { rodando: true, ...tarefas.claude } : { rodando: false, encontrado: !!localizarClaude(carregarConfig()) },
  };
}

const avisarMudanca = (dia) => emitir('mudanca', { dia });

// =====================================================================
// vídeos que ficaram no SSD (HD externo estava desconectado): a cada minuto, se o HD
// estiver de volta e nada estiver rodando, move para o HD e refaz o _PARA_POSTAR
let entregando = false;
setInterval(async () => {
  if (entregando || estadoMontagem().rodando || estadoProducao().rodando) return;
  const cfg = carregarConfig();
  if (!hdDisponivel(cfg) || !produtosPendentes(cfg).length) return;
  entregando = true;
  try {
    const r = await entregarPendentes(cfg, { gerarParaPostar });
    for (const dia of r.dias) avisarMudanca(dia);
  } catch (e) {
    log.erro(e.message);
  } finally {
    entregando = false;
  }
}, 60000).unref();

export function criarApi() {
  const api = express.Router();
  api.use(express.json({ limit: '2mb' }));
  // tela principal (versão 1.0) — sai na Fase 4
  api.use('/tela', rotasTela());
  // interface nova (Início, Painel, Produzir, Meus vídeos, Configurações)
  const voltaram = recuperarFila();
  if (voltaram) log.info(`${voltaram} produto(s) que estavam produzindo voltaram para a fila`);
  api.use('/app', rotasApp());
  api.use('/sv', rotasLinkClip());

  // ---------- geral ----------
  api.get('/estado', rota(() => estadoGeral()));

  api.get('/dias', rota(() => listarDias(saida()).map((dia) => {
    const r = atualizarResumoDia(path.join(saida(), dia));
    return { dia, produtos: r.total, videos: r.total_videos, postados: r.total_postados, erros: r.com_erro };
  })));

  api.get('/dia/:dia', rota((req) => resumoDia(req.params.dia)));

  // ---------- novos produtos (novo.js) ----------
  api.post('/dia/:dia/produtos', rota((req) => {
    const pastaDia = validarDia(req.params.dia);
    const { texto, nome, preco, link, observacoes } = req.body ?? {};
    let conteudo = String(texto ?? '');
    if (nome && String(nome).trim()) {
      const campos = [nome, preco, link, observacoes].map((c) => String(c ?? '').replace(/\|/g, '/').replace(/\r?\n/g, ' ').trim());
      conteudo += `\n${campos.join(' | ')}`;
    }
    const { produtos, erros } = lerListaProdutos(conteudo);
    if (produtos.length === 0) throw new ErroHttp(400, erros[0] ?? 'Nenhum produto informado');
    const { criados, repetidos } = criarProdutos(produtos, pastaDia);
    for (const c of criados) log.info(`Produto criado pelo painel: ${path.basename(c)}`);
    avisarMudanca(req.params.dia);
    return { criados: criados.map((c) => path.basename(c)), repetidos, avisos: erros };
  }));

  // ---------- roteiros ----------
  api.get('/produto/:dia/:pasta/roteiro', rota((req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const roteiro = lerJsonSeguro(path.join(p, 'roteiro.json'));
    const produto = lerJsonSeguro(path.join(p, 'produto.json')) ?? {};
    if (!roteiro) return { roteiro: null, produto };
    const cfg = carregarConfig();
    const v = validarRoteiro(roteiro, cfg);
    return {
      produto,
      roteiro,
      versoes: v.versoes ?? [],
      erros: v.erros,
      avisos: v.avisos,
      duracoes: Object.fromEntries((v.versoes ?? []).map((x) => [x.id, Math.round(estimarDuracao(x, cfg) * 10) / 10])),
      vozes: cfg.vozes_variacao,
    };
  }));

  api.put('/produto/:dia/:pasta/roteiro', rota((req, res) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const roteiro = req.body;
    const cfg = carregarConfig();
    const v = validarRoteiro(roteiro, cfg);
    if (v.erros.length) {
      res.status(400).json({ erro: 'Roteiro com erros — não foi salvo', erros: v.erros, avisos: v.avisos });
      return undefined;
    }
    writeFileSync(path.join(p, 'roteiro.json'), JSON.stringify(roteiro, null, 2) + '\n', 'utf8');
    atualizarMaterial(p);
    log.info(`Roteiro salvo pelo painel: ${req.params.pasta}`);
    avisarMudanca(req.params.dia);
    return {
      ok: true,
      avisos: v.avisos,
      duracoes: Object.fromEntries(v.versoes.map((x) => [x.id, Math.round(estimarDuracao(x, cfg) * 10) / 10])),
    };
  }));

  // valida sem salvar (o editor mostra erros/avisos e a duração estimada enquanto você edita)
  api.post('/validar-roteiro', rota((req) => {
    const cfg = carregarConfig();
    const v = validarRoteiro(req.body, cfg);
    return {
      erros: v.erros,
      avisos: v.avisos,
      duracoes: Object.fromEntries((v.versoes ?? []).map((x) => [x.id, Math.round(estimarDuracao(x, cfg) * 10) / 10])),
    };
  }));

  api.post('/dia/:dia/roteiros/gerar', rota((req, res) => {
    const dia = req.params.dia;
    validarDia(dia);
    if (tarefas.claude) throw new ErroHttp(409, 'Já existe uma geração de roteiros em andamento.');
    const cfg = carregarConfig();
    if (!localizarClaude(cfg)) throw new ErroHttp(500, 'Claude Code não encontrado (defina "claude.caminho" no config.json).');
    tarefas.claude = { dia, inicio: new Date().toISOString() };
    limparHistorico('claude');
    emitir('claude', { tipo: 'inicio', dia, texto: `Gerando roteiros do dia ${dia}…` });
    log.info(`Gerar roteiros do dia ${dia} (Claude) iniciado pelo painel`);
    executarClaude({ cfg, pedido: pedidoRoteiros(cfg, dia), aoLinha: (texto) => emitir('claude', { tipo: 'linha', texto }) })
      .then((r) => {
        emitir('claude', { tipo: 'fim', ok: r.ok, texto: r.ok ? 'Roteiros gerados.' : `O Claude terminou com erro (código ${r.codigo}).` });
        log.info(`Gerar roteiros terminou: ${r.ok ? 'ok' : 'com erro'}`);
      })
      .catch((e) => emitir('claude', { tipo: 'fim', ok: false, texto: e.message }))
      .finally(() => {
        for (const p of listarProdutosDoDia(path.join(saida(), dia))) atualizarMaterial(p);
        tarefas.claude = null;
        avisarMudanca(dia);
      });
    res.status(202);
    return { iniciado: true };
  }));

  // ---------- material ----------
  api.get('/produto/:dia/:pasta/material', rota((req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    return { arquivos: listarMaterial(p) };
  }));

  api.put(
    '/produto/:dia/:pasta/material/:sub',
    express.raw({ type: () => true, limit: '1gb' }),
    rota((req) => {
      const p = pastaDoProduto(req.params.dia, req.params.pasta);
      const nome = salvarMaterial(p, req.params.sub, String(req.query.nome ?? ''), req.body);
      log.info(`Upload: ${req.params.pasta}/${req.params.sub}/${nome}`);
      avisarMudanca(req.params.dia);
      return { ok: true, nome, material: contarMaterial(p) };
    }),
  );

  api.delete('/produto/:dia/:pasta/material/:sub/:nome', rota((req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    removerMaterial(p, req.params.sub, req.params.nome);
    log.info(`Removido: ${req.params.pasta}/${req.params.sub}/${req.params.nome}`);
    avisarMudanca(req.params.dia);
    return { ok: true, material: contarMaterial(p) };
  }));

  api.get('/arquivo/:dia/:pasta/:sub/:nome', rota((req, res) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    if (![...SUBPASTAS, 'storyboard'].includes(req.params.sub)) throw new ErroHttp(400, 'Subpasta inválida');
    const nome = nomeSeguro(req.params.nome);
    const arq = path.join(p, req.params.sub, nome);
    if (nome !== req.params.nome || !existsSync(arq)) throw new ErroHttp(404, 'Arquivo não encontrado');
    res.sendFile(arq);
  }));

  // ---------- montagem ----------
  function iniciarMontagem({ dia, pastas = null, versoes = null, refazer = false }) {
    const pastaDia = validarDia(dia);
    if (estadoMontagem().rodando) throw new ErroHttp(409, 'Já existe uma montagem em andamento. Aguarde terminar.');
    const cfg = carregarConfig();
    tarefas.montagem = { dia, inicio: new Date().toISOString(), progresso: {} };
    limparHistorico('log');
    const aoProgresso = (ev) => {
      const prod = (tarefas.montagem.progresso[ev.produto] ??= {});
      prod[ev.versao] = { progresso: ev.progresso, etapa: ev.etapa, mensagem: ev.mensagem };
      emitir('progresso', ev);
    };
    const promessa = executarMontagem({
      cfg, pastaDia, pastas, versoes, refazer, origem: 'painel', aoProgresso,
      aoProdutoConcluido: () => avisarMudanca(dia),
    });
    // a trava é pega de forma síncrona logo no início; o resto roda em segundo plano
    emitir('montagem', { tipo: 'inicio', dia });
    emitir('estado', estadoGeral());
    promessa
      .then(({ resultados, postagem, ms }) => {
        const versoesR = resultados.flatMap((r) => r.versoes);
        emitir('montagem', {
          tipo: 'fim',
          dia,
          gerados: versoesR.filter((v) => v.ok && !v.pulada).length,
          pulados: versoesR.filter((v) => v.pulada).length,
          falhas: versoesR.filter((v) => !v.ok).length + resultados.filter((r) => !r.ok && !r.aguardando && r.versoes.length === 0).length,
          aguardando: resultados.filter((r) => r.aguardando).map((r) => `${r.pasta} — ${r.aguardando}`),
          para_postar: postagem?.videos ?? 0,
          segundos: Math.round(ms / 1000),
        });
      })
      .catch((e) => {
        log.erro(e.message);
        emitir('montagem', { tipo: 'fim', dia, erro: e.message });
      })
      .finally(() => {
        tarefas.montagem = null;
        avisarMudanca(dia);
        emitir('estado', estadoGeral());
      });
  }

  api.post('/dia/:dia/montar', rota((req, res) => {
    iniciarMontagem({ dia: req.params.dia, refazer: !!req.body?.refazer });
    res.status(202);
    return { iniciado: true };
  }));

  api.post('/produto/:dia/:pasta/refazer', rota((req, res) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const versao = String(req.body?.versao ?? '');
    if (!/^[\w-]+$/.test(versao)) throw new ErroHttp(400, 'Versão inválida');
    iniciarMontagem({ dia: req.params.dia, pastas: [p], versoes: [versao], refazer: true });
    res.status(202);
    return { iniciado: true };
  }));

  // ---------- postar ----------
  api.get('/dia/:dia/postar', rota((req) => {
    const pastaDia = validarDia(req.params.dia);
    if (!existsSync(pastaDia)) return { videos: [] };
    let indice = lerIndicePostar(pastaDia);
    const totalProntos = listarProdutosDoDia(pastaDia).reduce((s, p) => s + videosProntos(p).length, 0);
    // índice ausente/desatualizado (ex.: vídeos feitos antes do painel existir): refaz a pasta
    if (indice.length !== totalProntos && !estadoMontagem().rodando) indice = gerarParaPostar(pastaDia).indice;
    return {
      videos: indice.map((item) => {
        const pastaProduto = path.join(pastaDia, item.produto);
        const arqPost = path.join(pastaProduto, `post_${item.versao}.txt`);
        const texto = existsSync(arqPost) ? readFileSync(arqPost, 'utf8') : '';
        const status = lerStatus(pastaProduto) ?? {};
        const produto = lerJsonSeguro(path.join(pastaProduto, 'produto.json')) ?? {};
        const { legenda, link } = separarPost(texto);
        return {
          ...item,
          nome: produto.nome ?? item.produto,
          legenda,
          link: link || produto.link_afiliado || '',
          postado_em: status.postados?.[item.versao] ?? null,
          capa: existsSync(path.join(pastaPostar(pastaDia), item.arquivo.replace(/\.mp4$/, '_capa.jpg'))) ? item.arquivo.replace(/\.mp4$/, '_capa.jpg') : null,
        };
      }),
    };
  }));

  api.get('/postar/:dia/:arquivo', rota((req, res) => {
    const pastaDia = validarDia(req.params.dia);
    const nome = nomeSeguro(req.params.arquivo);
    const arq = path.join(pastaPostar(pastaDia), nome);
    if (nome !== req.params.arquivo || !/(\.mp4|_capa\.jpg)$/.test(nome) || !existsSync(arq)) throw new ErroHttp(404, 'Vídeo não encontrado');
    if (req.query.baixar) res.download(arq, nome);
    else res.sendFile(arq);
  }));

  api.post('/produto/:dia/:pasta/postado', rota((req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const versao = String(req.body?.versao ?? '');
    if (!videosProntos(p).includes(versao)) throw new ErroHttp(400, `Versão ${versao} não tem vídeo pronto`);
    const st = marcarPostado(p, versao, req.body?.postado !== false);
    log.info(`${req.params.pasta} ${versao}: ${req.body?.postado !== false ? 'marcado como postado' : 'desmarcado'}`);
    avisarMudanca(req.params.dia);
    return { ok: true, postados: st.postados };
  }));

  // ---------- storyboard ----------
  api.get('/produto/:dia/:pasta/storyboard', rota((req) => estadoStoryboard(pastaDoProduto(req.params.dia, req.params.pasta))));

  api.post('/produto/:dia/:pasta/storyboard/:n/variacao', rota((req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const n = parseInt(req.params.n, 10);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new ErroHttp(400, 'Cena inválida');
    try {
      escolherVariacao(p, n, nomeSeguro(String(req.body?.arquivo ?? '')));
    } catch (e) {
      throw new ErroHttp(400, e.message);
    }
    log.info(`Storyboard: variação escolhida em ${req.params.pasta} cena${n}`);
    avisarMudanca(req.params.dia);
    return { ok: true, storyboard: estadoStoryboard(p) };
  }));

  api.get('/desempenho', rota(() => {
    const cfg = carregarConfig();
    const cenas = cfg.comfy.video.cenas_animadas === 'gancho' ? 1 : cfg.storyboard.cenas;
    return {
      medias: mediasDeTempo(),
      noite: estimarNoite({ horas: cfg.noite?.horas ?? 8, imagensPorProduto: cfg.storyboard.cenas, clipesPorProduto: cenas, versoes: cfg.produzir.versoes }),
      horas: cfg.noite?.horas ?? 8,
    };
  }));

  api.get('/prancha/:dia/:pasta', rota((req, res) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const arq = [path.join(p, ARQ_PRANCHA), path.join(p, 'storyboard.jpg')].find((a) => existsSync(a));
    if (!arq) throw new ErroHttp(404, 'Prancha ainda não gerada');
    res.sendFile(arq);
  }));

  api.post('/produto/:dia/:pasta/storyboard/:n/refazer', rota(async (req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const n = parseInt(req.params.n, 10);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new ErroHttp(400, 'Cena inválida');
    if (estadoProducao().rodando) throw new ErroHttp(409, 'Há uma produção em andamento. Aguarde terminar.');
    const cfg = carregarConfig();
    // Modo teste (ou produto de exemplo): imagem de mentira, sem GPU
    const teste = !!cfg.modo_teste || produtoDeTeste(p);
    try {
      const r = await refazerImagem({ pasta: p, n, cfg, teste });
      if (r.falhas.length) throw new ErroHttp(502, r.falhas[0]);
      log.info(`Storyboard refeito pelo painel: ${req.params.pasta} cena${n}`);
      return { ok: true, storyboard: estadoStoryboard(p) };
    } catch (e) {
      throw e.status ? e : new ErroHttp(400, e.message);
    } finally {
      avisarMudanca(req.params.dia);
    }
  }));

  // ---------- Premium (Flow), C7 ----------
  api.get('/produto/:dia/:pasta/premium', rota((req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    return { ativo: premiumAtivo(carregarConfig()), premium: estadoPremium(p) };
  }));
  api.post('/produto/:dia/:pasta/premium/gerar', rota(async (req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const cfg = carregarConfig();
    if (!localizarClaude(cfg)) throw new ErroHttp(400, 'Claude Code não encontrado neste PC');
    try {
      await gerarFlow({ pasta: p, cfg });
      return { ok: true, premium: estadoPremium(p) };
    } catch (e) {
      throw new ErroHttp(502, e.message);
    } finally {
      avisarMudanca(req.params.dia);
    }
  }));
  api.put('/produto/:dia/:pasta/premium/video', express.raw({ type: () => true, limit: '1gb' }), rota(async (req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    if (!estadoPremium(p)) throw new ErroHttp(400, 'Gere o prompt do Flow primeiro');
    if (!req.body?.length) throw new ErroHttp(400, 'Arquivo vazio');
    if (estadoProducao().rodando) throw new ErroHttp(409, 'Há uma produção em andamento. Aguarde terminar.');
    const cfg = carregarConfig();
    mkdirSync(path.join(p, PASTA_PREMIUM), { recursive: true });
    writeFileSync(path.join(p, ARQ_VIDEO_FLOW), req.body);
    try {
      await montarPremium({ pasta: p, cfg });
      gerarParaPostar(validarDia(req.params.dia), cfg);
      log.info(`Premium (Flow) editado pelo painel: ${req.params.pasta}`);
      return { ok: true, premium: estadoPremium(p) };
    } catch (e) {
      throw new ErroHttp(502, `O vídeo foi salvo, mas a edição falhou: ${e.message}`);
    } finally {
      avisarMudanca(req.params.dia);
    }
  }));
  api.get('/produto/:dia/:pasta/premium/final', rota((req, res) => {
    const arq = path.join(pastaDoProduto(req.params.dia, req.params.pasta), 'final_premium.mp4');
    if (!existsSync(arq)) throw new ErroHttp(404, 'Vídeo Premium ainda não editado');
    res.sendFile(arq);
  }));

  // C1: clipe do quadro inicial ao final (opção manual, cena a cena)
  api.post('/produto/:dia/:pasta/clipe/:n/quadro-final', rota(async (req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const n = parseInt(req.params.n, 10);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new ErroHttp(400, 'Cena inválida');
    const mudanca = String(req.body?.mudanca ?? '').trim().slice(0, 300);
    if (!mudanca) throw new ErroHttp(400, 'Descreva o que muda no fim da cena');
    if (estadoProducao().rodando) throw new ErroHttp(409, 'Há uma produção em andamento. Aguarde terminar.');
    const cfg = carregarConfig();
    if (cfg.modo_teste || produtoDeTeste(p)) throw new ErroHttp(400, 'No Modo teste não há clipes de verdade');
    try {
      const r = await gerarClipeQuadroFinal({ pasta: p, n, cfg, mudanca });
      log.info(`Clipe com quadro final pelo painel: ${req.params.pasta} cena${n}`);
      return { ok: true, segundos: r.segundos, storyboard: estadoStoryboard(p) };
    } catch (e) {
      throw e.status ? e : new ErroHttp(502, e.message);
    } finally {
      avisarMudanca(req.params.dia);
    }
  }));

  // ---------- mineração ----------
  api.post('/dia/:dia/minerar/buscar', rota(async (req) => {
    validarDia(req.params.dia);
    const { palavras, quantidade, teste } = req.body ?? {};
    const cfg = carregarConfig();
    const lista = Array.isArray(palavras) ? palavras : String(palavras ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    try {
      return await buscarCandidatos({
        cfg, dia: req.params.dia, palavras: lista.length ? lista : null,
        quantidade: quantidade ? parseInt(quantidade, 10) : null, teste: teste ? true : null,
      });
    } catch (e) {
      throw new ErroHttp(502, e.message);
    }
  }));

  api.post('/dia/:dia/minerar/criar', rota(async (req) => {
    validarDia(req.params.dia);
    const { ofertas, teste } = req.body ?? {};
    if (!Array.isArray(ofertas) || !ofertas.length) throw new ErroHttp(400, 'Nenhum produto selecionado');
    // só os campos esperados, com os tipos certos (os dados vieram da busca acima)
    const limpas = ofertas.slice(0, 50).map((o) => ({
      item_id: String(o.item_id ?? '').replace(/\D/g, ''),
      nome: String(o.nome ?? '').slice(0, 200),
      preco: Number(o.preco) || 0,
      comissao_pct: Number(o.comissao_pct) || 0,
      comissao_rs: Number(o.comissao_rs) || 0,
      vendas: parseInt(o.vendas, 10) || 0,
      nota: Number(o.nota) || 0,
      imagem: /^https:\/\//.test(o.imagem ?? '') ? o.imagem : null,
      link_produto: /^https:\/\//.test(o.link_produto ?? '') ? o.link_produto : null,
      link_oferta: /^https:\/\//.test(o.link_oferta ?? '') ? o.link_oferta : null,
      categoria: String(o.categoria ?? ''),
      loja: String(o.loja ?? '').slice(0, 100),
      pontos: Number(o.pontos) || 0,
      origem: String(o.origem ?? '').slice(0, 60),
      observacoes_teste: o.teste ? String(o.observacoes_teste ?? '').slice(0, 300) : undefined,
      teste: !!o.teste,
    })).filter((o) => o.item_id && o.nome);
    const cfg = carregarConfig();
    const r = await criarProdutosMinerados({ cfg, dia: req.params.dia, ofertas: limpas, teste: !!teste });
    log.info(`Mineração pelo painel: ${r.criados.length} produto(s) criado(s)`);
    avisarMudanca(req.params.dia);
    return { criados: r.criados.map((c) => path.basename(c)), repetidos: r.repetidos, falhas: r.falhas };
  }));

  // ---------- produção do dia ----------
  api.get('/dia/:dia/producao', rota((req) => {
    validarDia(req.params.dia);
    const cfg = carregarConfig();
    const teste = req.query.teste === '1' ? true : req.query.teste === '0' ? false : null;
    return {
      etapas: ETAPAS_PRODUCAO,
      estimativa: estimarProducao({ cfg, dia: req.params.dia, teste }),
      ultima: lerProducao(req.params.dia),
      rodando: estadoProducao(),
      config: { quantidade: cfg.mineracao.quantidade, modo_teste: !!cfg.modo_teste, minerar: cfg.produzir.minerar },
    };
  }));

  api.post('/dia/:dia/produzir', rota((req, res) => {
    const dia = req.params.dia;
    validarDia(dia);
    if (estadoProducao().rodando) throw new ErroHttp(409, 'Já existe uma produção em andamento. Aguarde terminar.');
    if (estadoMontagem().rodando) throw new ErroHttp(409, 'Há uma montagem em andamento. Aguarde terminar.');
    const { teste, continuar, quantidade } = req.body ?? {};
    const cfg = carregarConfig();
    tarefas.producao = { dia, inicio: new Date().toISOString(), etapas: {} };
    tarefas.montagem = { dia, inicio: new Date().toISOString(), progresso: {} };
    limparHistorico('producao');
    limparHistorico('log');
    const aoEvento = (ev) => {
      if (ev.tipo === 'etapa') tarefas.producao.etapas[ev.etapa] = { estado: ev.estado, mensagem: ev.mensagem };
      emitir('producao', ev);
      if (ev.tipo === 'etapa' && ev.estado !== 'rodando') avisarMudanca(dia);
    };
    const aoProgresso = (ev) => {
      const prod = (tarefas.montagem.progresso[ev.produto] ??= {});
      prod[ev.versao] = { progresso: ev.progresso, etapa: ev.etapa, mensagem: ev.mensagem };
      emitir('progresso', ev);
    };
    const promessa = produzirDia({
      cfg, dia, teste: teste == null ? null : !!teste, continuar: !!continuar,
      quantidade: quantidade ? parseInt(quantidade, 10) : null, origem: 'painel', aoEvento, aoProgresso,
    });
    emitir('producao', { tipo: 'inicio', dia });
    emitir('estado', estadoGeral());
    promessa
      .catch((e) => {
        log.erro(e.message);
        emitir('producao', { tipo: 'fim', dia, erro: e.message });
      })
      .finally(() => {
        tarefas.producao = null;
        tarefas.montagem = null;
        avisarMudanca(dia);
        emitir('estado', estadoGeral());
      });
    res.status(202);
    return { iniciado: true };
  }));

  // ---------- configurações ----------
  // ---------------- música de fundo (Etapa R, 5.7) ----------------
  // biblioteca "Minhas músicas" (assets/musicas + nome e estilo)
  api.get('/musicas', rota(() => ({ musicas: listarBiblioteca(carregarConfig()), estilos: estilosMusica() })));
  api.post('/musicas', express.raw({ type: () => true, limit: '200mb' }), rota((req) => {
    if (!req.body?.length) throw new ErroHttp(400, 'Arquivo vazio');
    const item = salvarNaBiblioteca(carregarConfig(), {
      nomeArquivo: String(req.query.arquivo ?? ''), conteudo: req.body,
      nome: String(req.query.nome ?? ''), estilo: String(req.query.estilo ?? '') || null,
    });
    log.info(`Música adicionada: ${item.arquivo} (${item.estilo ?? 'sem estilo'})`);
    return { ok: true, musica: item };
  }));
  api.put('/musicas/:arquivo', rota((req) => {
    const arquivo = nomeSeguroMusica(req.params.arquivo);
    if (!listarBiblioteca(carregarConfig()).some((m) => m.arquivo === arquivo)) throw new ErroHttp(404, 'Música não encontrada');
    const estilo = req.body?.estilo || null;
    if (estilo && !estilosMusica().some((e) => e.id === estilo)) throw new ErroHttp(400, 'Estilo desconhecido');
    const nome = String(req.body?.nome ?? '').trim().slice(0, 80);
    atualizarBiblioteca(carregarConfig(), arquivo, { estilo, ...(nome ? { nome } : {}) });
    return { ok: true };
  }));
  api.delete('/musicas/:arquivo', rota((req) => {
    removerDaBiblioteca(carregarConfig(), nomeSeguroMusica(req.params.arquivo));
    return { ok: true };
  }));
  api.get('/musicas/:arquivo', rota((req, res) => {
    const arquivo = nomeSeguroMusica(req.params.arquivo);
    const arq = path.join(carregarConfig().musica.pasta, arquivo);
    if (!listarBiblioteca(carregarConfig()).some((m) => m.arquivo === arquivo) || !existsSync(arq)) throw new ErroHttp(404, 'Música não encontrada');
    res.sendFile(arq);
  }));
  // música de um produto (card): { modo: nenhuma|gerar|minhas|padrao, arquivo?, estilo? } em produto.json
  api.get('/produto/:dia/:pasta/musica', rota((req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const produto = lerJsonSeguro(path.join(p, 'produto.json')) ?? {};
    return { escolha: produto.musica ?? null, efetiva: musicaDoProduto(produto, carregarConfig()) };
  }));
  api.put('/produto/:dia/:pasta/musica', rota((req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    const arq = path.join(p, 'produto.json');
    const produto = lerJsonSeguro(arq) ?? {};
    const { modo, arquivo = null, estilo = null } = req.body ?? {};
    if (modo === 'padrao' || !modo) delete produto.musica;
    else {
      if (!['nenhuma', 'gerar', 'minhas'].includes(modo)) throw new ErroHttp(400, 'Opção de música inválida');
      if (estilo && !estilosMusica().some((e) => e.id === estilo)) throw new ErroHttp(400, 'Estilo desconhecido');
      produto.musica = { modo, ...(arquivo ? { arquivo: nomeSeguroMusica(arquivo) } : {}), ...(estilo ? { estilo } : {}) };
    }
    writeFileSync(arq, `${JSON.stringify(produto, null, 2)}\n`, 'utf8');
    avisarMudanca(req.params.dia);
    return { ok: true, efetiva: musicaDoProduto(produto, carregarConfig()) };
  }));
  // miniatura da folha de modelo (sem o painel de texto)
  api.get('/folha/:nome', rota(async (req, res) => {
    const nome = String(req.params.nome).replace(/[^\w-]/g, '');
    const arq = await referenciaFolha(carregarConfig(), nome);
    if (!arq) throw new ErroHttp(404, 'Folha não encontrada');
    res.sendFile(arq);
  }));

  api.get('/configuracoes', rota(() => lerConfiguracoes()));

  api.put('/configuracoes', rota((req) => {
    const agendaDe = (c) => JSON.stringify({ a: c.agenda, t: c.modo_teste });
    const antes = agendaDe(carregarConfig());
    let r;
    try {
      r = salvarConfiguracoes(req.body ?? {});
    } catch (e) {
      throw new ErroHttp(400, e.message);
    }
    log.info(`Configurações salvas pelo painel (${r.salvos} campo(s))`);
    // mudou a agenda noturna → registra/remove a tarefa no Agendador do Windows
    const cfg = carregarConfig();
    let agenda = null;
    if (agendaDe(cfg) !== antes) {
      agenda = aplicarAgenda(cfg);
      (agenda.ok ? log.info : log.aviso)(agenda.mensagem);
    }
    emitir('estado', estadoGeral());
    return { ok: true, ...r, agenda };
  }));

  // ---------- agenda noturna ----------
  api.get('/agenda', rota(() => ({ tarefa: estadoAgenda(), noites: ultimasNoites().slice(0, 7) })));

  // ---------- erro 404 da API ----------
  api.use((req, res) => res.status(404).json({ erro: `Rota não encontrada: ${req.method} ${req.path}` }));
  return { api, estadoGeral, tarefas };
}
