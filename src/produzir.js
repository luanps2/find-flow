#!/usr/bin/env node
// "PRODUZIR O DIA": a esteira inteira em 1 comando (ou 1 clique no painel), tudo no seu PC.
//   minerar (+ fotos) → roteiros/storyboard (claude -p) → imagens (ComfyUI) → clipes (ComfyUI) → montar → _PARA_POSTAR
// Se o ComfyUI falhar, o vídeo sai com as fotos do produto (Ken Burns) — nunca trava.
//
//   node src/produzir.js                 mostra a estimativa de tempo e pergunta antes
//   node src/produzir.js --auto          sem perguntas (Agendador do Windows)
//   node src/produzir.js --estimar       só mostra a estimativa
//   node src/produzir.js --teste         Modo teste: produtos de exemplo, imagens/clipes de mentira (sem GPU)
//   node src/produzir.js --noite         lote completo sem perguntas; no fim, relatório e
//                                        (se configurado) hiberna/desliga o PC
//   opções: --dia AAAA-MM-DD  --quantidade N (ou --qtd N)  --sim (não perguntar)  --continuar
//
// Retomada: cada etapa pula o que já está pronto. Se cair no meio, rode de novo.
import { existsSync, writeFileSync, renameSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { carregarConfig, pastaDoDia } from './config.js';
import { dataLocal, criarLog } from './log.js';
import { temShopee, carregarEnv } from './env.js';
import { lerJson, gravarJson } from './dados.js';
import { criarTrava } from './trava.js';
import { listarProdutosDoDia, atualizarMaterial, atualizarResumoDia, videosProntos, lerStatus, atualizarStatus } from './status.js';
import { minerarDia } from './minerar.js';
import { executarClaude, localizarClaude, pedidoRoteiros, limitesVistos, textoLimite } from './claude.js';
import { escreverRoteiroTeste } from './roteiro_teste.js';
import { validarRoteiro, ehStoryboard } from './roteiro.js';
import { imagensFaltando, gerarImagensProduto, lerRoteiro, produtoDeTeste, gravarAjuste, apagarCena, acharImagemCena } from './storyboard.js';
import { gerarClipesProduto, clipesFaltando, cenasAnimadas, clipesPorProduto } from './clipes.js';
import { julgarProduto, cenasParaJulgar, jaJulgado, julgarAmbiente, esquecerJuiz } from './juiz.js';
import { garantirComfy } from './provedores/comfy/cliente.js';
import { espacoDisco } from './disco.js';
import { mediasDeTempo } from './tempos.js';
import { entregarPendentes, arquivarDiasAntigos } from './armazenamento.js';
import { gerarParaPostar } from './postagem.js';
import { executarMontagem } from './montagem.js';
import { atualizarDesconto } from './desconto.js';
import { julgarClipes } from './juiz_video.js';
import { rostoParaFala, ganchoPrecisaClose } from './fala.js';
import { premiumAtivo, escolherPremium, estadoPremium, gerarFlow, montarPremium } from './premium.js';
import { gerarTrilhasProduto, trilhasFaltando } from './musica.js';

const log = criarLog('produzir');
const trava = criarTrava('producao');

/**
 * MODO NOITE: pacote mais leve para caber 10–11 produtos em 4 h — 1 imagem por cena, só 3 cenas animadas (gancho,
 * benefício e prova), juiz de vídeo com 2 rodadas e fala só no gancho e na prova. Muda o cfg recebido e o devolve.
 */
export function aplicarModoNoite(cfg, { fimJanela = Date.now() + 4 * 3600000 } = {}) {
  // limite do Claude no meio da produção: espera a volta se couber até o fim da janela
  cfg.claude = { ...(cfg.claude ?? {}), esperar_limite_ate: fimJanela };
  const n = cfg.modo_noite;
  if (!n?.ativo) return cfg;
  cfg.comfy.imagem.variacoes_por_cena = n.variacoes_por_cena ?? 1;
  cfg.comfy.video.cenas_animadas = n.cenas_animadas ?? 'principais';
  if (cfg.comfy.video.juiz) cfg.comfy.video.juiz.rodadas = n.juiz_rodadas ?? 2;
  if (cfg.comfy.video.fala) cfg.comfy.video.fala.papeis = n.fala_papeis ?? ['gancho', 'prova'];
  return cfg;
}

export const ETAPAS_PRODUCAO = [
  { id: 'minerar', titulo: 'Minerar produtos e baixar fotos' },
  { id: 'roteiros', titulo: 'Roteiros e storyboard (Claude)' },
  { id: 'imagens', titulo: 'Imagens do storyboard' },
  { id: 'clipes', titulo: 'Clipes (animação das cenas)' },
  { id: 'montar', titulo: 'Montar os vídeos' },
  { id: 'postar', titulo: 'Separar para postar' },
];

export const estadoProducao = () => trava.estado();

const arqEstado = (dia) => path.join(pastaDoDia(dia), 'producao.json');
export const lerProducao = (dia) => lerJson(arqEstado(dia));

/** Aviso de pouco espaço no SSD (C:), onde ficam o ComfyUI e o trabalho temporário. */
export function avisoDeEspaco(cfg) {
  const minimo = cfg.comfy?.espaco_minimo_gb ?? 30;
  const c = espacoDisco('C:\\');
  return c.conectado && c.livre_gb < minimo
    ? `Pouco espaço no C: (${c.livre_gb} GB livres; o recomendado é ${minimo} GB) — libere espaço para o lote não falhar.`
    : null;
}

// ------------------------------------------------------------------ estimativa
/**
 * Quanto tempo o lote deve levar, antes de rodar (pelos tempos medidos de imagem,
 * clipe e montagem). Produtos que ainda não têm roteiro contam como 6 imagens e 6 (ou 1) clipes.
 */
export function estimarProducao({ cfg, dia, quantidade = null, teste = null }) {
  const sim = !!(teste ?? cfg.modo_teste);
  const pastaDia = pastaDoDia(dia, cfg);
  const existentes = listarProdutosDoDia(pastaDia);
  const alvo = quantidade ?? cfg.mineracao.quantidade;
  const novos = cfg.produzir.minerar && (sim || temShopee()) ? Math.max(0, alvo - existentes.length) : 0;
  const quais = cenasAnimadas(cfg);
  const porProdutoClipes = clipesPorProduto(quais, cfg.storyboard.cenas);
  const porProdutoImagens = cfg.storyboard.cenas;

  let imagens = novos * porProdutoImagens;
  let clipes = novos * porProdutoClipes;
  let montagens = novos;
  for (const p of existentes) {
    const roteiro = lerRoteiro(p);
    if (!roteiro) {
      imagens += porProdutoImagens;
      clipes += porProdutoClipes;
      montagens++;
    } else if (ehStoryboard(roteiro)) {
      imagens += imagensFaltando(p, roteiro).length;
      clipes += clipesFaltando(p, quais, roteiro).length;
      if (!videosProntos(p).length) montagens++;
    }
  }
  const medias = mediasDeTempo();
  const versoes = cfg.produzir.versoes;
  // cada imagem do storyboard sai em N variações (o juiz escolhe a melhor)
  const variacoes = Math.max(1, Math.min(3, Number(cfg.comfy.imagem.variacoes_por_cena) || 1));
  const segGpu = sim ? 0 : imagens * variacoes * (medias.imagem?.media_seg ?? 20) + clipes * (medias.video?.media_seg ?? 70);
  const segMontagem = montagens * versoes * (medias.montagem?.media_seg ?? 20);
  const avisos = [];
  if (!sim) {
    const espaco = avisoDeEspaco(cfg);
    if (espaco) avisos.push(espaco);
    if (!temShopee() && cfg.produzir.minerar) avisos.push('Sem a chave da Shopee: a mineração fica de fora e entram só os produtos que você cadastrar.');
  }
  return {
    dia,
    teste: sim,
    cenas_animadas: quais,
    produtos_existentes: existentes.length,
    produtos_novos: novos,
    imagens,
    clipes,
    minutos_gpu: Math.round(segGpu / 6) / 10,
    minutos: Math.max(1, Math.round((segGpu + segMontagem) / 60)),
    avisos,
  };
}

// ------------------------------------------------------------------ produção
/**
 * Roda a produção do dia. Eventos em aoEvento({ tipo: 'etapa'|'linha'|'fim', ... }).
 * aoProgresso: progresso da montagem (mesmo formato do executarMontagem).
 * Retorna o relatório final.
 */
export async function produzirDia({
  cfg = carregarConfig(), dia = dataLocal(), teste = null, auto = false, quantidade = null,
  continuar = false, origem = 'terminal', aoEvento = () => {}, aoProgresso = () => {},
  somente = null, // [pastas]: produz só estes produtos (fila da tela "Produzir"); pula a mineração
  deveParar = () => false, // cancelamento: conferido entre as etapas (a etapa em andamento termina antes)
}) {
  carregarEnv({ recarregar: true }); // pega chaves novas do .env (painel aberto há horas)
  const sim = !!(teste ?? cfg.modo_teste);
  trava.pegar({ origem, dia, etapa: 'início' }, (a, hora) => `Já existe uma produção em andamento (iniciada às ${hora} pelo ${a.origem}). Aguarde terminar.`);

  const pastaDia = pastaDoDia(dia, cfg);
  const inicio = Date.now();
  const anterior = lerProducao(dia);
  const estado = {
    dia,
    teste: sim,
    auto: !!auto,
    inicio: new Date().toISOString(),
    fim: null,
    estado: 'rodando',
    revisado: !!(continuar || anterior?.revisado),
    etapas: Object.fromEntries(ETAPAS_PRODUCAO.map((e) => [e.id, { estado: 'pendente', mensagem: '' }])),
    falhas: [],
    contagem: { imagens: 0, clipes: 0 },
    relatorio: null,
  };
  const gravar = () => gravarJson(arqEstado(dia), estado);
  const linha = (texto) => {
    log.info(texto);
    aoEvento({ tipo: 'linha', texto });
  };
  const etapa = (id, novoEstado, mensagem = '') => {
    const e = estado.etapas[id];
    e.estado = novoEstado;
    e.mensagem = mensagem;
    if (novoEstado === 'rodando') e.inicio = new Date().toISOString();
    else e.fim = new Date().toISOString();
    trava.atualizar({ etapa: id });
    gravar();
    aoEvento({ tipo: 'etapa', etapa: id, estado: novoEstado, mensagem });
    if (novoEstado !== 'rodando') log.info(`[${id}] ${novoEstado}${mensagem ? `: ${mensagem}` : ''}`);
  };
  const falha = (texto) => {
    estado.falhas.push(texto);
    log.aviso(texto);
  };
  const ehTeste = (p) => sim || produtoDeTeste(p);
  const conferirParada = () => {
    if (deveParar()) throw Object.assign(new Error('Produção cancelada.'), { cancelado: true });
  };
  const doLote = (lista) => (somente ? lista.filter((p) => somente.some((s) => path.resolve(s) === path.resolve(p))) : lista);

  let videosAntes = 0;
  try {
    gravar();
    log.info(`Produção do dia ${dia} iniciada${sim ? ' (MODO TESTE)' : ''}${auto ? ' (automática)' : ''}`);
    videosAntes = listarProdutosDoDia(pastaDia).reduce((s, p) => s + videosProntos(p).length, 0);
    // armazenamento: o que ficou no SSD (HD estava desconectado) vai para o HD; dias antigos são arquivados
    try {
      const pend = await entregarPendentes(cfg, { gerarParaPostar });
      if (pend.movidos) linha(`${pend.movidos} vídeo(s) pendente(s) movido(s) para o HD externo`);
      if (cfg.armazenamento.arquivar_automatico) {
        const arq = arquivarDiasAntigos(cfg, { hoje: dia });
        if (arq.length) linha(`Dias antigos arquivados no HD: ${arq.join(', ')}`);
      }
    } catch (e) {
      falha(`armazenamento: ${e.message}`);
    }

    // ---------------- 1) minerar ----------------
    etapa('minerar', 'rodando');
    if (somente) {
      etapa('minerar', 'pulada', `${somente.length} produto(s) da fila`);
    } else if (!cfg.produzir.minerar) {
      etapa('minerar', 'pulada', 'mineração desligada (usa os produtos cadastrados)');
    } else if (!sim && !temShopee()) {
      // sem as chaves, uma produção de verdade não cria produtos falsos: usa os cadastrados
      etapa('minerar', 'pulada', 'sem a chave da Shopee: usando os produtos cadastrados');
    } else {
      const existentes = listarProdutosDoDia(pastaDia).length;
      const alvo = quantidade ?? cfg.mineracao.quantidade;
      const falta = alvo - existentes;
      if (falta <= 0) {
        etapa('minerar', 'ok', `o dia já tem ${existentes} produto(s)`);
      } else {
        try {
          const r = await minerarDia({ cfg, dia, quantidade: falta, teste: sim, aoLinha: linha });
          for (const f of r.falhas) falha(`minerar: ${f}`);
          etapa('minerar', 'ok', `${r.criados.length} produto(s) criado(s)${r.teste ? ' (exemplos do Modo teste)' : ''}`);
        } catch (e) {
          falha(`minerar: ${e.message}`);
          etapa('minerar', 'erro', e.message);
        }
      }
    }
    const produtos = doLote(listarProdutosDoDia(pastaDia));
    if (!produtos.length) throw new Error(somente ? 'O produto da fila não foi encontrado na pasta do dia.' : 'Nenhum produto no dia (a mineração não criou nada).');
    conferirParada();

    // ---------------- 2) roteiros ----------------
    etapa('roteiros', 'rodando');
    const semRoteiro = produtos.filter((p) => !existsSync(path.join(p, 'roteiro.json')));
    if (!semRoteiro.length) {
      etapa('roteiros', 'ok', 'todos os produtos já têm roteiro');
    } else if (sim) {
      for (const p of semRoteiro) escreverRoteiroTeste(p, cfg.produzir.versoes);
      etapa('roteiros', 'ok', `${semRoteiro.length} roteiro(s) de teste`);
    } else if (!localizarClaude(cfg)) {
      falha('roteiros: Claude Code não encontrado (defina "claude.caminho" no config.json)');
      etapa('roteiros', 'erro', 'Claude Code não encontrado');
    } else {
      linha(`Claude: gerando ${semRoteiro.length} roteiro(s)…`);
      const r = await executarClaude({
        cfg,
        pedido: pedidoRoteiros(cfg, dia),
        aoLinha: (t) => aoEvento({ tipo: 'linha', texto: t }),
      });
      const aindaSem = semRoteiro.filter((p) => !existsSync(path.join(p, 'roteiro.json')));
      for (const p of aindaSem) falha(`${path.basename(p)}: o Claude não escreveu o roteiro`);
      etapa('roteiros', r.ok && !aindaSem.length ? 'ok' : 'erro',
        `${semRoteiro.length - aindaSem.length} de ${semRoteiro.length} roteiro(s)${r.ok ? '' : ` — Claude terminou com erro (código ${r.codigo})`}`);
    }
    // roteiro inválido: o Claude tenta mais uma vez (o inválido fica como roteiro.invalido.json)
    const invalidos = (lista) => lista.filter((p) => {
      const r = lerRoteiro(p);
      return r && validarRoteiro(r, cfg).erros.length;
    });
    const ruins = invalidos(produtos);
    if (ruins.length && !sim && localizarClaude(cfg)) {
      for (const p of ruins) renameSync(path.join(p, 'roteiro.json'), path.join(p, 'roteiro.invalido.json'));
      linha(`Claude: refazendo ${ruins.length} roteiro(s) com erro…`);
      await executarClaude({ cfg, pedido: pedidoRoteiros(cfg, dia), aoLinha: (t) => aoEvento({ tipo: 'linha', texto: t }) });
      // não refez: volta o roteiro antigo (com o erro), para você corrigir na aba Roteiros
      for (const p of ruins) if (!existsSync(path.join(p, 'roteiro.json'))) renameSync(path.join(p, 'roteiro.invalido.json'), path.join(p, 'roteiro.json'));
    }
    // roteiros inválidos não seguem (o montar.js também recusaria); o resto do lote continua
    const validos = [];
    for (const p of produtos) {
      const roteiro = lerRoteiro(p);
      if (!roteiro) continue;
      const v = validarRoteiro(roteiro, cfg);
      if (v.erros.length) {
        falha(`${path.basename(p)}: precisa de roteiro — ${v.erros[0]}`);
        atualizarStatus(p, { roteiro: { estado: 'precisa de roteiro', erro: v.erros[0] } });
      } else validos.push(p);
      atualizarMaterial(p);
    }

    // ---------------- 3) imagens ----------------
    conferirParada();
    etapa('imagens', 'rodando');
    // produtos já entregues no HD (SSD limpo) não geram nada de novo
    const ativos = validos.filter((p) => !lerStatus(p)?.entregue);
    const precisam = ativos.filter((p) => imagensFaltando(p).length);
    // ComfyUI: confere (e, se configurado, inicia) uma vez antes de TODAS as imagens
    const precisaGpu = ativos.some((p) => !ehTeste(p) && (imagensFaltando(p).length || clipesFaltando(p, cfg).length));
    let comfyOk = false;
    if (precisaGpu) {
      const espaco = avisoDeEspaco(cfg);
      if (espaco) falha(espaco);
      const st = await garantirComfy(cfg, { aoLinha: linha });
      comfyOk = st.online;
      if (comfyOk) linha(`ComfyUI pronto: ${st.gpu}, ${st.vram_livre_gb} GB de VRAM livre`);
      else falha(`ComfyUI ${st.erro ?? 'indisponível'} — vídeos com as fotos do produto (Ken Burns)`);
    }
    const podeGerar = (p) => ehTeste(p) || comfyOk;
    if (!precisam.length) {
      etapa('imagens', 'ok', ativos.length ? 'todas as imagens já existem' : 'nenhum roteiro válido');
    } else if (!precisam.some(podeGerar)) {
      etapa('imagens', 'pulada', 'ComfyUI indisponível — usando as fotos do produto');
    } else {
      let geradas = 0;
      const alvos = precisam.filter(podeGerar);
      for (const [i, p] of alvos.entries()) {
        conferirParada();
        aoEvento({ tipo: 'etapa', etapa: 'imagens', estado: 'rodando', mensagem: `produto ${i + 1}/${alvos.length}` });
        // placa de ambiente (cômodo vazio): o Claude confere se ficou vazia antes de virar a referência das cenas
        const julgarPlaca = cfg.storyboard.juiz?.ativo && !ehTeste(p) && localizarClaude(cfg)
          ? (arquivo) => julgarAmbiente({ arquivo, roteiro: lerRoteiro(p), cfg })
          : null;
        const r = await gerarImagensProduto({ pasta: p, cfg, teste: ehTeste(p), aoLinha: linha, julgarAmbiente: julgarPlaca });
        geradas += r.geradas;
        estado.contagem.imagens += r.geradas;
        for (const f of r.falhas) falha(`${path.basename(p)}: imagem ${f}`);
      }
      etapa('imagens', 'ok', `${geradas} imagem(ns) gerada(s)${alvos.length < precisam.length ? ` · ${precisam.length - alvos.length} produto(s) com as fotos (ComfyUI indisponível)` : ''}`);
    }
    // juiz: com 2+ variações por cena, o Claude escolhe a melhor (1 chamada por produto)
    if (cfg.storyboard.juiz?.ativo) {
      const paraJulgar = ativos.filter((p) => cenasParaJulgar(p).length && !jaJulgado(p));
      for (const [i, p] of paraJulgar.entries()) {
        aoEvento({ tipo: 'etapa', etapa: 'imagens', estado: 'rodando', mensagem: `escolhendo as melhores imagens ${i + 1}/${paraJulgar.length}` });
        let j = await julgarProduto({ pasta: p, cfg, teste: ehTeste(p) || !localizarClaude(cfg), aoLinha: linha });
        // imagem escolhida ainda com defeito (pessoa diferente, figurino, espelho, mãos no POV, produto): gera a cena de
        // novo (até 2 vezes); espelho na 2ª vez troca por um enquadramento sem espelho
        for (let tentativa = 1; tentativa <= 2 && j.refazer?.length && !ehTeste(p); tentativa++) {
          const cenasRuins = j.refazer.map((x) => x.n);
          linha(`${path.basename(p)}: imagem com defeito (${j.refazer.map((x) => `cena ${x.n}: ${x.tipo}`).join(', ')}) — gerando de novo`);
          for (const { n, tipo } of j.refazer) {
            if (tentativa === 2 && tipo === 'espelho') gravarAjuste(p, n, 'sem_espelho');
            apagarCena(p, n);
            esquecerJuiz(p, n);
          }
          await gerarImagensProduto({ pasta: p, cfg, somente: cenasRuins, aoLinha: linha });
          j = await julgarProduto({ pasta: p, cfg, somente: cenasRuins, aoLinha: linha });
        }
        if (j.erro) falha(`${path.basename(p)}: juiz das imagens — ${j.erro} (fica a variação 1)`);
        else if (j.julgadas) linha(`${path.basename(p)}: juiz escolheu ${j.julgadas} cena(s), ${j.trocadas} trocada(s)`);
        estado.contagem.julgados = (estado.contagem.julgados ?? 0) + 1;
      }
    }

    // gancho que vai FALAR (formato pessoa) saiu aberto demais (rosto pequeno): regera até 2x com close mais forte;
    // se ainda falhar, o gancho fica sem fala (decisão do usuário, 2026-12-02)
    for (const p of ativos.filter((x) => !ehTeste(x))) {
      const roteiro = lerRoteiro(p);
      for (let tentativa = 1; tentativa <= 3; tentativa++) {
        const nG = (roteiro?.storyboard ?? []).findIndex((s) => s.papel === 'gancho') + 1;
        const img = nG ? acharImagemCena(p, nG) : null;
        if (!img) break;
        const rosto = await rostoParaFala(img, cfg);
        const n = ganchoPrecisaClose({ roteiro, cfg, rosto, tentativa });
        if (!n) {
          if (!rosto.ok && tentativa > 2 && roteiro?.formato === 'pessoa') linha(`${path.basename(p)}: gancho continuou aberto depois de 2 tentativas — fica sem fala`);
          break;
        }
        linha(`${path.basename(p)}: gancho em plano aberto (rosto ${Math.round(rosto.altura * 100)}% da altura) — gerando de novo com close mais forte (${tentativa}/2)`);
        gravarAjuste(p, n, 'close_forte');
        apagarCena(p, n);
        esquecerJuiz(p, n);
        await gerarImagensProduto({ pasta: p, cfg, somente: [n], aoLinha: linha });
        await julgarProduto({ pasta: p, cfg, somente: [n], aoLinha: linha });
      }
    }

    // Premium (Flow, C7): prompt do Flow para os melhores produtos (desligado por padrão)
    if (premiumAtivo(cfg) && localizarClaude(cfg)) {
      for (const p of escolherPremium(ativos.filter((x) => !ehTeste(x)), cfg).filter((x) => !estadoPremium(x))) {
        aoEvento({ tipo: 'etapa', etapa: 'imagens', estado: 'rodando', mensagem: `prompt do Flow (Premium): ${path.basename(p)}` });
        try {
          await gerarFlow({ pasta: p, cfg });
          linha(`${path.basename(p)}: prompt do Flow pronto (aba Material → Premium)`);
        } catch (e) {
          falha(`${path.basename(p)}: Premium (Flow) — ${e.message}`);
        }
      }
    }

    // pausa opcional para revisar a prancha antes dos clipes (que demoram mais)
    if (cfg.produzir.pausar_no_storyboard && !auto && !estado.revisado) {
      estado.estado = 'pausado';
      for (const id of ['clipes', 'montar', 'postar']) estado.etapas[id].mensagem = 'aguardando sua revisão do storyboard';
      gravar();
      linha('Pausado: revise as pranchas (aba Material) e clique em "Continuar" para gerar os clipes e montar.');
      const relatorio = montarRelatorio({ estado, pastaDia, inicio, videosAntes });
      aoEvento({ tipo: 'fim', relatorio, pausado: true });
      return relatorio;
    }

    // ---------------- 4) clipes ----------------
    // (todas as imagens de todos os produtos já foram feitas: agora só o modelo de vídeo fica na GPU)
    conferirParada();
    etapa('clipes', 'rodando');
    const comClipe = ativos.filter((p) => clipesFaltando(p, cfg).length);
    const alvosClipe = comClipe.filter(podeGerar);
    if (!comClipe.length) {
      etapa('clipes', 'ok', 'todos os clipes já existem');
    } else if (!alvosClipe.length) {
      etapa('clipes', 'pulada', 'ComfyUI indisponível — cenas com Ken Burns');
    } else {
      let gerados = 0;
      for (const [i, p] of alvosClipe.entries()) {
        conferirParada();
        aoEvento({ tipo: 'etapa', etapa: 'clipes', estado: 'rodando', mensagem: `produto ${i + 1}/${alvosClipe.length}` });
        const r = await gerarClipesProduto({ pasta: p, cfg, teste: ehTeste(p), aoLinha: linha });
        gerados += r.gerados;
        estado.contagem.clipes += r.gerados;
        for (const f of r.falhas) falha(`${path.basename(p)}: clipe ${f}`);
      }
      etapa('clipes', 'ok', `${gerados} clipe(s) gerado(s)`);
    }

    // juiz de vídeo: 3 quadros de cada clipe contra a foto real (1 chamada por produto por rodada);
    // nota de realismo < mínima → outro seed (até 2 vezes); reprovado na última rodada → a foto real com zoom suave
    if (cfg.comfy.video.juiz?.ativo && localizarClaude(cfg)) {
      const maxRodadas = Math.max(1, Number(cfg.comfy.video.juiz.rodadas) || 3);
      for (const p of ativos.filter((x) => !ehTeste(x))) {
        for (let rodada = 1; rodada <= maxRodadas; rodada++) {
          aoEvento({ tipo: 'etapa', etapa: 'clipes', estado: 'rodando', mensagem: `conferindo os clipes (rodada ${rodada})` });
          const j = await julgarClipes({ pasta: p, cfg, rodada, aoLinha: linha });
          if (j.erro) { falha(`${path.basename(p)}: juiz de vídeo — ${j.erro}`); break; }
          if (j.trocadosPorImagem.length) linha(`${path.basename(p)}: cena(s) ${j.trocadosPorImagem.join(', ')} com a foto real ou a imagem (clipe reprovado ${maxRodadas} vezes)`);
          if (j.removidas.length) linha(`${path.basename(p)}: cena(s) ${j.removidas.join(', ')} removida(s) (reprovada(s) ${maxRodadas} vezes; a fala vai para a cena vizinha)`);
          // o defeito estava na IMAGEM (pessoa, figurino, reflexo…): gera a imagem de novo antes do clipe
          if (j.refazerImagem.length) {
            linha(`${path.basename(p)}: refazendo a imagem da(s) cena(s) ${j.refazerImagem.join(', ')} (o defeito estava na imagem)`);
            for (const n of j.refazerImagem) { apagarCena(p, n); esquecerJuiz(p, n); }
            await gerarImagensProduto({ pasta: p, cfg, somente: j.refazerImagem, aoLinha: linha });
            await julgarProduto({ pasta: p, cfg, somente: j.refazerImagem, aoLinha: linha });
          }
          if (!j.reprovados.length && !j.refazerImagem.length) break;
          linha(`${path.basename(p)}: refazendo ${j.reprovados.length + j.refazerImagem.length} clipe(s) reprovado(s) com outro seed`);
          const r = await gerarClipesProduto({ pasta: p, cfg, aoLinha: linha });
          estado.contagem.clipes += r.gerados;
        }
      }
    }

    // trilha gerada (música "Gerar trilha"): ACE-Step no ComfyUI, depois dos clipes (o LTX já saiu da GPU)
    for (const p of ativos.filter((x) => !ehTeste(x) && trilhasFaltando(x, cfg).length)) {
      aoEvento({ tipo: 'etapa', etapa: 'clipes', estado: 'rodando', mensagem: 'gerando a trilha' });
      const r = await gerarTrilhasProduto({ pasta: p, cfg, aoLinha: linha });
      for (const f of r.falhas) falha(`${path.basename(p)}: ${f}`);
    }

    // ---------------- 5) montar + 6) postar ----------------
    conferirParada();
    etapa('montar', 'rodando');
    // desconto real (texto do botão de compra): só o priceDiscountRate de cada produto, na API (não é mineração)
    for (const p of ativos.filter((x) => !ehTeste(x))) {
      try {
        await atualizarDesconto(p);
      } catch (e) {
        log.aviso(`${path.basename(p)}: desconto não consultado (${e.message.split(/\r?\n/)[0]}) — botão "COMPRE AQUI"`);
      }
    }
    // vídeos do Flow já soltos no painel e ainda não editados (Premium)
    for (const p of ativos.filter((x) => estadoPremium(x)?.video && !estadoPremium(x).final)) {
      try {
        await montarPremium({ pasta: p, cfg });
      } catch (e) {
        falha(`${path.basename(p)}: Premium (Flow) — ${e.message}`);
      }
    }
    try {
      const montagem = await executarMontagem({ cfg, pastaDia, pastas: somente ? ativos : null, origem: 'produção', aoProgresso });
      const vs = montagem.resultados.flatMap((r) => r.versoes);
      const falhasM = vs.filter((v) => !v.ok);
      for (const r of montagem.resultados) {
        if (r.aguardando) falha(`${r.pasta}: não montado (${r.aguardando})`);
        if (r.erro) falha(`${r.pasta}: ${r.erro}`);
        for (const v of r.versoes.filter((x) => !x.ok)) falha(`${r.pasta} ${v.id}: ${v.erro}`);
      }
      etapa('montar', falhasM.length ? 'erro' : 'ok',
        `${vs.filter((v) => v.ok && !v.pulada).length} vídeo(s) gerado(s), ${vs.filter((v) => v.pulada).length} já pronto(s)${falhasM.length ? `, ${falhasM.length} falha(s)` : ''}`);
      etapa('postar', montagem.postagem ? 'ok' : 'erro', montagem.postagem ? `${montagem.postagem.videos} vídeo(s) em _PARA_POSTAR` : 'não gerou a pasta');
    } catch (e) {
      falha(`montar: ${e.message}`);
      etapa('montar', 'erro', e.message);
      etapa('postar', 'pulada', 'montagem não rodou');
    }
    estado.estado = 'concluído';
  } catch (e) {
    estado.estado = e.cancelado ? 'cancelado' : 'erro';
    falha(e.message);
  } finally {
    estado.fim = new Date().toISOString();
    for (const e of Object.values(estado.etapas)) if (e.estado === 'rodando') e.estado = 'erro';
    if (estado.estado !== 'pausado') {
      estado.relatorio = montarRelatorio({ estado, pastaDia, inicio, videosAntes });
      gravar();
      escreverRelatorioTxt(pastaDia, estado.relatorio);
      if (existsSync(pastaDia)) atualizarResumoDia(pastaDia);
    }
    trava.soltar();
  }
  for (const x of limitesVistos()) if (!estado.falhas.includes(textoLimite(x))) estado.falhas.push(textoLimite(x));
  log.info(`Produção terminada: ${estado.relatorio.videos_gerados} vídeo(s) novo(s), ${estado.falhas.length} aviso(s)/falha(s), ${estado.relatorio.minutos} min`);
  aoEvento({ tipo: 'fim', relatorio: estado.relatorio });
  return estado.relatorio;
}

function montarRelatorio({ estado, pastaDia, inicio, videosAntes }) {
  const produtos = listarProdutosDoDia(pastaDia);
  const videosTotal = produtos.reduce((s, p) => s + videosProntos(p).length, 0);
  return {
    dia: estado.dia,
    teste: estado.teste,
    estado: estado.estado,
    produtos: produtos.length,
    videos_total: videosTotal,
    videos_gerados: Math.max(0, videosTotal - videosAntes),
    imagens_geradas: estado.contagem?.imagens ?? 0,
    clipes_gerados: estado.contagem?.clipes ?? 0,
    falhas: estado.falhas,
    minutos: Math.round((Date.now() - inicio) / 6000) / 10,
    etapas: Object.fromEntries(Object.entries(estado.etapas).map(([k, v]) => [k, `${v.estado}${v.mensagem ? ` — ${v.mensagem}` : ''}`])),
    terminou_em: new Date().toISOString(),
  };
}

function escreverRelatorioTxt(pastaDia, r) {
  if (!existsSync(pastaDia)) return;
  const linhas = [
    `Relatório da produção — ${r.dia}${r.teste ? ' (MODO TESTE)' : ''}`,
    `Situação: ${r.estado} · ${r.minutos} min`,
    `Produtos: ${r.produtos} · imagens: ${r.imagens_geradas} · clipes: ${r.clipes_gerados} · vídeos novos: ${r.videos_gerados} · vídeos no dia: ${r.videos_total}`,
    '',
    'Etapas:',
    ...ETAPAS_PRODUCAO.map((e) => `  ${e.titulo}: ${r.etapas[e.id]}`),
    '',
    r.falhas.length ? `Avisos e falhas (${r.falhas.length}):` : 'Sem falhas.',
    ...r.falhas.map((f) => `  - ${f}`),
  ];
  writeFileSync(path.join(pastaDia, 'relatorio.txt'), linhas.join('\n') + '\n', 'utf8');
}

// ------------------------------------------------------------------ terminal
const formatarMinutos = (m) => (m < 60 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1).replace('.', ',')} h`);

function mostrarEstimativa(e) {
  console.log(`\nEstimativa para ${e.dia}${e.teste ? ' (MODO TESTE — sem GPU)' : ''}:`);
  console.log(`  produtos: ${e.produtos_existentes} no dia + ${e.produtos_novos} a minerar`);
  console.log(`  imagens: ${e.imagens} · clipes: ${e.clipes} (${{ gancho: 'só o gancho', principais: 'gancho, benefício e prova' }[e.cenas_animadas] ?? 'todas as cenas'})`);
  console.log(`  → deve levar ~${formatarMinutos(e.minutos)} no seu PC`);
  for (const a of e.avisos) console.log(`  ⚠ ${a}`);
}

/**
 * Modo noite: ao terminar, hiberna ou desliga o PC se configurado (noite.ao_terminar).
 * Desligar dá 2 minutos de aviso (cancele com "shutdown /a").
 */
export function desligarAoTerminar(cfg) {
  const acao = cfg.noite?.ao_terminar ?? 'nada';
  if (acao === 'hibernar') {
    log.info('Modo noite: hibernando o PC em 60 s (cancele fechando esta janela).');
    spawn('cmd.exe', ['/c', 'timeout /t 60 /nobreak >nul && shutdown /h'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else if (acao === 'desligar') {
    log.info('Modo noite: desligando o PC em 2 minutos (para cancelar: shutdown /a).');
    spawn('shutdown', ['/s', '/t', '120', '/c', 'FindFlow terminou a producao da noite. Para cancelar: shutdown /a'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
  return acao;
}

async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const dia = valor('--dia') ?? dataLocal();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error(`Data inválida: "${dia}". Use AAAA-MM-DD.`);
  const cfg = carregarConfig();
  const noite = args.includes('--noite');
  const auto = args.includes('--auto') || noite;
  if (noite) {
    cfg.comfy.auto_iniciar = true; // de madrugada, abre o ComfyUI sozinho
    aplicarModoNoite(cfg);
  }
  const teste = args.includes('--teste') ? true : null;
  const qtd = valor('--quantidade') ?? valor('--qtd');
  const quantidade = qtd ? parseInt(qtd, 10) : null;

  const est = estimarProducao({ cfg, dia, quantidade, teste });
  mostrarEstimativa(est);
  if (args.includes('--estimar')) return 0;
  if (!auto && !args.includes('--sim') && process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const resp = await rl.question('\nContinuar? (s/N) ');
    rl.close();
    if (!/^s/i.test(resp.trim())) {
      console.log('Cancelado.');
      return 0;
    }
  }
  const r = await produzirDia({ cfg, dia, teste, auto, quantidade, continuar: args.includes('--continuar'), origem: noite ? 'modo noite' : auto ? 'agendador' : 'terminal' });
  console.log(`\n${r.estado === 'pausado' ? 'PAUSADO para revisão' : 'Pronto'}: ${r.videos_gerados} vídeo(s) novo(s) · ${r.minutos} min`);
  console.log(`Relatório: ${path.join(pastaDoDia(dia, cfg), 'relatorio.txt')} · vídeos em _PARA_POSTAR/`);
  if (noite) desligarAoTerminar(cfg);
  return r.estado === 'erro' ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((c) => process.exit(c)).catch((e) => {
    log.erro(e.stack ?? e.message);
    process.exit(1);
  });
}
