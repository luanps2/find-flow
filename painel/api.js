// Rotas /api do painel. Regra: aqui NÃO há lógica da esteira — só chamadas às funções de src/.
import express from 'express';
import { existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { carregarConfig, RAIZ } from '../src/config.js';
import { dataLocal, criarLog } from '../src/log.js';
import {
  listarProdutosDoDia, atualizarResumoDia, lerStatus, atualizarMaterial, contarMaterial,
  videosProntos, marcarPostado, listarDias,
} from '../src/status.js';
import { lerListaProdutos, criarProdutos } from '../src/novo.js';
import { validarRoteiro, estimarDuracao, lerVersoes } from '../src/roteiro.js';
import { listarMaterial, salvarMaterial, removerMaterial, SUBPASTAS, nomeSeguro } from '../src/material.js';
import { lerPrompts } from '../src/prompts.js';
import { executarMontagem, estadoMontagem } from '../src/montagem.js';
import { gerarParaPostar, lerIndicePostar, separarPost, PASTA_POSTAR } from '../src/postagem.js';
import { iniciarVigia } from '../src/organizar.js';
import { executarClaude, localizarClaude } from '../src/claude.js';
import { emitir, limparHistorico } from './eventos.js';

const log = criarLog('painel');
const SAIDA = path.join(RAIZ, 'saida');

// ---------------- estado das tarefas em andamento (só deste processo) ----------------
const tarefas = {
  montagem: null, // { dia, inicio, progresso: { "003_x": { v1: {progresso, etapa, mensagem} } } }
  claude: null, // { dia, inicio }
  vigia: null, // retorno de iniciarVigia()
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
  return path.join(SAIDA, dia);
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
  const falta = [];
  if (!roteiro) falta.push('roteiro');
  if (material.fotos === 0) falta.push('fotos');
  if (material.modelo === 0) falta.push('modelo');
  if (material.clipes === 0) falta.push('clipe');
  let etapa = status.etapa ?? 'aguardando material';
  // produto com tudo pronto mas status antigo: mostra como pronto p/ montar
  if (etapa === 'aguardando material' && roteiro && material.fotos + material.modelo > 0) etapa = 'pendente';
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
    tem_prompts: existsSync(path.join(pastaProduto, 'prompts.md')),
    versoes,
    prontos,
    postados: Object.keys(status.postados ?? {}).filter((v) => prontos.includes(v)),
    erro: status.erro ?? null,
    status_versoes: status.versoes ?? {},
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

function estadoGeral() {
  const m = estadoMontagem();
  return {
    hoje: dataLocal(),
    montagem: m.rodando
      ? { rodando: true, origem: m.origem, dia: m.dia, inicio: m.inicio, progresso: tarefas.montagem?.progresso ?? {} }
      : { rodando: false },
    claude: tarefas.claude ? { rodando: true, ...tarefas.claude } : { rodando: false, encontrado: !!localizarClaude(carregarConfig()) },
    organizador: tarefas.vigia?.ativo()
      ? { ativo: true, dia: tarefas.vigia.dia, pasta: tarefas.vigia.pastaVigiada, total: tarefas.vigia.total() }
      : { ativo: false, pasta: carregarConfig().organizar.pasta_downloads },
  };
}

const avisarMudanca = (dia) => emitir('mudanca', { dia });

// =====================================================================
export function criarApi() {
  const api = express.Router();
  api.use(express.json({ limit: '2mb' }));

  // ---------- geral ----------
  api.get('/estado', rota(() => estadoGeral()));

  api.get('/dias', rota(() => listarDias(SAIDA).map((dia) => {
    const r = atualizarResumoDia(path.join(SAIDA, dia));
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
    executarClaude({ cfg, pedido: `gerar roteiros do dia ${dia}`, aoLinha: (texto) => emitir('claude', { tipo: 'linha', texto }) })
      .then((r) => {
        emitir('claude', { tipo: 'fim', ok: r.ok, texto: r.ok ? 'Roteiros gerados.' : `O Claude terminou com erro (código ${r.codigo}).` });
        log.info(`Gerar roteiros terminou: ${r.ok ? 'ok' : 'com erro'}`);
      })
      .catch((e) => emitir('claude', { tipo: 'fim', ok: false, texto: e.message }))
      .finally(() => {
        for (const p of listarProdutosDoDia(path.join(SAIDA, dia))) atualizarMaterial(p);
        tarefas.claude = null;
        avisarMudanca(dia);
      });
    res.status(202);
    return { iniciado: true };
  }));

  // ---------- material ----------
  api.get('/produto/:dia/:pasta/material', rota((req) => {
    const p = pastaDoProduto(req.params.dia, req.params.pasta);
    return { arquivos: listarMaterial(p), prompts: lerPrompts(p) };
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
    if (!SUBPASTAS.includes(req.params.sub)) throw new ErroHttp(400, 'Subpasta inválida');
    const nome = nomeSeguro(req.params.nome);
    const arq = path.join(p, req.params.sub, nome);
    if (nome !== req.params.nome || !existsSync(arq)) throw new ErroHttp(404, 'Arquivo não encontrado');
    res.sendFile(arq);
  }));

  // ---------- organizador (Downloads) ----------
  api.post('/organizador', rota((req) => {
    const { ligar, dia } = req.body ?? {};
    if (tarefas.vigia?.ativo()) tarefas.vigia.parar();
    tarefas.vigia = null;
    if (ligar) {
      const pastaDia = validarDia(dia);
      if (!existsSync(pastaDia)) throw new ErroHttp(400, `Não há produtos em ${dia}`);
      const cfg = carregarConfig();
      tarefas.vigia = iniciarVigia({
        pastaVigiada: cfg.organizar.pasta_downloads,
        pastaDia,
        estabilidadeMs: cfg.organizar.estabilidade_ms,
        intervaloMs: cfg.organizar.intervalo_ms,
        aoMover: () => avisarMudanca(dia),
      });
    }
    emitir('estado', estadoGeral());
    return estadoGeral().organizador;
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
        };
      }),
    };
  }));

  api.get('/postar/:dia/:arquivo', rota((req, res) => {
    const pastaDia = validarDia(req.params.dia);
    const nome = nomeSeguro(req.params.arquivo);
    const arq = path.join(pastaDia, PASTA_POSTAR, nome);
    if (nome !== req.params.arquivo || !nome.endsWith('.mp4') || !existsSync(arq)) throw new ErroHttp(404, 'Vídeo não encontrado');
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

  // ---------- erro 404 da API ----------
  api.use((req, res) => res.status(404).json({ erro: `Rota não encontrada: ${req.method} ${req.path}` }));
  return { api, estadoGeral, tarefas };
}
