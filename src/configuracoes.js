// Configurações editáveis pela interface (aba "Configurações" do painel).
// Só os campos listados aqui podem ser alterados; cada um é validado antes de
// gravar no config.json. As chaves de API NÃO passam por aqui (ficam no .env).
import { writeFileSync, renameSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ARQ_CONFIG, lerConfigUsuario, carregarConfig } from './config.js';
import { statusChaves } from './env.js';
import { validarAgenda } from './agenda.js';
import { categoriasGuardadas } from './feeds.js';

import { listarBiblioteca, estilosMusica } from './musica.js';

/** Campos editáveis: caminho no config, tipo, limites e textos da tela. */
export const CAMPOS = [
  // ---- mineração (v2: lojas oficiais) ----
  { grupo: 'Mineração', caminho: 'produzir.minerar', tipo: 'bool', rotulo: 'Minerar produtos automaticamente', ajuda: 'Só lojas oficiais. Desligado: a produção usa só os produtos que você cadastrou no dia.' },
  { grupo: 'Mineração', caminho: 'mineracao.quantidade', tipo: 'int', min: 1, max: 50, rotulo: 'Produtos por dia' },
  { grupo: 'Mineração', caminho: 'mineracao.oportunidade.vendas_maximas', tipo: 'int', min: 0, max: 1000, rotulo: 'Vendas máximas', ajuda: 'Produtos novos têm poucas vendas; 0 vendas tem a maior prioridade.' },
  { grupo: 'Mineração', caminho: 'mineracao.oportunidade.comissao_minima_total_pct', tipo: 'num', min: 0, max: 100, rotulo: 'Comissão mínima (%)', ajuda: 'Comissão total: Shopee + extra do vendedor.' },
  { grupo: 'Mineração', caminho: 'mineracao.oportunidade.nota_minima', tipo: 'num', min: 0, max: 5, passo: 0.1, rotulo: 'Nota mínima', ajuda: 'Produto sem nota também entra (é lançamento).' },
  { grupo: 'Mineração', caminho: 'mineracao.pontuacao_oportunidade.faixa_preco.min', tipo: 'num', min: 0, rotulo: 'Preço preferido: mínimo (R$)' },
  { grupo: 'Mineração', caminho: 'mineracao.pontuacao_oportunidade.faixa_preco.max', tipo: 'num', min: 0, rotulo: 'Preço preferido: máximo (R$)', ajuda: 'Fora da faixa o produto perde um pouco de pontos.' },
  { grupo: 'Mineração', caminho: 'mineracao.catalogo.por_rodada', tipo: 'int', min: 1, max: 1000, rotulo: 'Lojas lidas por noite', ajuda: 'Cada loja leva cerca de 1 minuto e meio.' },
  { grupo: 'Mineração', caminho: 'mineracao.pontuacao_oportunidade.max_por_loja', tipo: 'int', min: 1, max: 20, rotulo: 'Máximo de produtos por loja' },
  { grupo: 'Mineração', caminho: 'mineracao.feeds.ativo', tipo: 'bool', rotulo: 'Usar o feed da Shopee para achar produtos novos', ajuda: 'Também dá nome às categorias.' },
  { grupo: 'Mineração', caminho: 'mineracao.pontuacao_oportunidade.potencial.ativo', tipo: 'bool', rotulo: 'Claude avalia o potencial de vídeo dos melhores', ajuda: 'Fácil de mostrar, resolve um problema, compra por impulso, apelo visual.' },
  { grupo: 'Mineração', caminho: 'mineracao.oportunidade.categorias_preferidas', tipo: 'categorias', rotulo: 'Categorias preferidas', ajuda: 'Ganham pontos a mais.' },
  { grupo: 'Mineração', caminho: 'mineracao.oportunidade.categorias_bloqueadas', tipo: 'categorias', rotulo: 'Categorias bloqueadas', ajuda: 'Nunca entram.' },
  { grupo: 'Mineração', caminho: 'mineracao.link_por_versao', tipo: 'bool', rotulo: 'Um link por versão (subId)', ajuda: 'O relatório da Shopee mostra qual versão do vídeo vendeu.' },
  // ---- agenda noturna ----
  { grupo: 'Agenda noturna', caminho: 'agenda.ativa', tipo: 'bool', rotulo: 'Rodar sozinho toda noite', ajuda: 'Primeiro a mineração, depois a produção. O PC não hiberna durante as tarefas.' },
  { grupo: 'Agenda noturna', caminho: 'agenda.mineracao.inicio', tipo: 'hora', rotulo: 'Mineração: início' },
  { grupo: 'Agenda noturna', caminho: 'agenda.mineracao.fim', tipo: 'hora', rotulo: 'Mineração: fim' },
  { grupo: 'Agenda noturna', caminho: 'agenda.producao.inicio', tipo: 'hora', rotulo: 'Produção: início' },
  { grupo: 'Agenda noturna', caminho: 'agenda.producao.fim', tipo: 'hora', rotulo: 'Produção: fim' },
  // ---- produção ----
  { grupo: 'Produção', caminho: 'produzir.versoes', tipo: 'int', min: 1, max: 3, rotulo: 'Versões por produto' },
  { grupo: 'Produção', caminho: 'produzir.pausar_no_storyboard', tipo: 'bool', rotulo: 'Pausar para revisar o storyboard', ajuda: 'Para depois das imagens; você revisa as pranchas e clica em Continuar. Não vale no agendamento.' },
  { grupo: 'Produção', caminho: 'modo_teste', tipo: 'bool', rotulo: 'Modo teste', ajuda: 'Produtos de exemplo e imagens/clipes de mentira, sem usar a placa de vídeo. Não entra no histórico.' },
  // ---- imagens e vídeo ----
  { grupo: 'Imagens e vídeo', caminho: 'comfy.video.cenas_animadas', inteira: true, tipo: 'opcao', opcoes: ['todas', 'principais', 'gancho'], rotulo: 'Cenas animadas',
    rotulos: { todas: 'Todas as 6 cenas', gancho: 'Só o gancho (cena 1)' } },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.imagem.qualidade', tipo: 'opcao', opcoes: ['padrao', 'rapida'], rotulo: 'Qualidade das imagens',
    rotulos: { padrao: 'Padrão (1024×1792)', rapida: 'Rápida (768×1344)' } },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.video.juiz.ativo', tipo: 'bool', rotulo: 'Claude confere os clipes', ajuda: 'Dá nota de realismo (1–10) olhando 8 quadros e o mapa de movimento de cada clipe. Abaixo de 7 é refeito (até 2 vezes); depois a cena usa uma foto real limpa do anúncio.' },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.video.modelo', tipo: 'opcao', opcoes: ['wan', 'ltx'], rotulo: 'Modelo dos clipes',
    rotulos: { wan: 'Wan 2.2 (padrão: movimento mais natural)', ltx: 'LTX-2.3' } },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.video.qualidade', tipo: 'opcao', opcoes: ['padrao', 'rapida'], rotulo: 'Qualidade dos clipes',
    rotulos: { padrao: 'Padrão (Wan 576×1024 · LTX 704×1216)', rapida: 'Rápida (Wan 480×832 · LTX 512×896)' } },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.video.duracao_seg', tipo: 'int', min: 2, max: 6, rotulo: 'Duração de cada clipe (s)', ajuda: 'Clipes curtos (2–3 s) deixam o vídeo mais dinâmico.' },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.imagem.variacoes_por_cena', tipo: 'int', min: 1, max: 3, rotulo: 'Opções de imagem por cena', ajuda: 'Com 2 ou 3, você escolhe a melhor na aba Material (leva mais tempo).' },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.auto_iniciar', tipo: 'bool', rotulo: 'Abrir o ComfyUI sozinho quando estiver fechado' },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.pasta', inteira: true, tipo: 'texto', rotulo: 'Pasta do ComfyUI', ajuda: 'Onde fica o run_nvidia_gpu.bat.' },
  // ---- armazenamento ----
  { grupo: 'Armazenamento', caminho: 'armazenamento.trabalho', inteira: true, tipo: 'texto', rotulo: 'Pasta de trabalho (SSD)', ajuda: 'Onde o lote é produzido. Use o disco mais rápido.' },
  { grupo: 'Armazenamento', caminho: 'armazenamento.final', inteira: true, tipo: 'texto', rotulo: 'Pasta dos vídeos prontos (HD)', ajuda: 'Os vídeos prontos e a pasta "para postar" vão para cá, por data.' },
  { grupo: 'Armazenamento', caminho: 'armazenamento.mover_finais', tipo: 'bool', rotulo: 'Mover os vídeos prontos para o HD e limpar o SSD', ajuda: 'Só apaga do SSD depois de conferir a cópia.' },
  { grupo: 'Armazenamento', caminho: 'armazenamento.arquivo', inteira: true, tipo: 'texto', rotulo: 'Pasta de arquivo (dias antigos)' },
  { grupo: 'Armazenamento', caminho: 'armazenamento.arquivar_automatico', tipo: 'bool', rotulo: 'Arquivar os dias antigos automaticamente' },
  { grupo: 'Armazenamento', caminho: 'armazenamento.arquivar_apos_dias', tipo: 'int', min: 1, max: 90, rotulo: 'Arquivar depois de (dias)' },
  // ---- modo noite ----
  { grupo: 'Modo noite', caminho: 'noite.ao_terminar', inteira: true, tipo: 'opcao', opcoes: ['nada', 'hibernar', 'desligar'], rotulo: 'Quando terminar a produção da noite',
    rotulos: { nada: 'Deixar o PC ligado', hibernar: 'Hibernar o PC', desligar: 'Desligar o PC' } },
  { grupo: 'Modo noite', caminho: 'noite.horas', tipo: 'int', min: 1, max: 14, rotulo: 'Horas disponíveis à noite', ajuda: 'Usado para estimar quantos produtos cabem.' },
  // ---- vozes e música ----
  { grupo: 'Vozes e música', caminho: 'voz.padrao', inteira: true, tipo: 'opcao', opcoes: ['pt-BR-FranciscaNeural', 'pt-BR-ThalitaMultilingualNeural', 'pt-BR-AntonioNeural'], rotulo: 'Voz quando não há pessoa no vídeo',
    rotulos: { 'pt-BR-FranciscaNeural': 'Francisca', 'pt-BR-ThalitaMultilingualNeural': 'Thalita', 'pt-BR-AntonioNeural': 'Antonio' },
    ajuda: 'Com pessoa no vídeo, a voz combina com a modelo (definida na folha de modelo).' },
  { grupo: 'Vozes e música', caminho: 'musica.modo', inteira: true, tipo: 'opcao', opcoes: ['nenhuma', 'gerar', 'minhas'], rotulo: 'Música de fundo',
    rotulos: { nenhuma: 'Sem música (só voz e efeitos)', gerar: 'Gerar trilha no PC (no estilo do produto)', minhas: 'Minhas músicas (sorteia pelo estilo)' },
    ajuda: 'Vale para todos os produtos; dá para mudar por produto na aba Material.' },
  { grupo: 'Vozes e música', caminho: 'musica.volume', tipo: 'num', min: 0, max: 1, passo: 0.01, rotulo: 'Volume da música (0 a 1)', ajuda: 'A música sempre abaixa sob a voz.' },
  { grupo: 'Vozes e música', caminho: 'edicao.efeitos', tipo: 'bool', rotulo: 'Efeitos sonoros', ajuda: 'Whoosh no gancho, pop no benefício e caixa registradora no final.' },
  { grupo: 'Vozes e música', caminho: 'edicao.revisao.claude', tipo: 'bool', rotulo: 'Claude revisa o vídeo pronto', ajuda: 'Confere títulos, emojis e a área do card; corrige e exporta de novo quando dá.' },
];

const pegar = (obj, caminho) => caminho.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

function definir(obj, caminho, valor) {
  const partes = caminho.split('.');
  let o = obj;
  for (const k of partes.slice(0, -1)) {
    if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {};
    o = o[k];
  }
  o[partes.at(-1)] = valor;
}

/** Converte e valida o valor de um campo. Lança erro com mensagem legível. */
export function converter(campo, bruto) {
  const nome = campo.rotulo;
  switch (campo.tipo) {
    case 'bool':
      return bruto === true || bruto === 'true' || bruto === 'on' || bruto === 1;
    case 'int':
    case 'num': {
      const n = Number(String(bruto).replace(',', '.'));
      if (!Number.isFinite(n)) throw new Error(`${nome}: número inválido`);
      if (campo.tipo === 'int' && !Number.isInteger(n)) throw new Error(`${nome}: use um número inteiro`);
      if (campo.min != null && n < campo.min) throw new Error(`${nome}: mínimo ${campo.min}`);
      if (campo.max != null && n > campo.max) throw new Error(`${nome}: máximo ${campo.max}`);
      return n;
    }
    case 'opcao':
      if (!campo.opcoes.includes(bruto)) throw new Error(`${nome}: opção inválida "${bruto}"`);
      return bruto;
    case 'texto': {
      const t = String(bruto ?? '').trim();
      if (!t || t.length > 260) throw new Error(`${nome}: texto inválido`);
      return t;
    }
    case 'lista':
    case 'lista_int': {
      const itens = (Array.isArray(bruto) ? bruto : String(bruto ?? '').split(','))
        .map((s) => String(s).trim()).filter(Boolean);
      if (campo.tipo === 'lista_int') {
        const nums = itens.map(Number);
        if (nums.some((n) => !Number.isInteger(n) || n <= 0)) throw new Error(`${nome}: use só números inteiros`);
        return nums;
      }
      if (itens.some((s) => s.length > 80)) throw new Error(`${nome}: item longo demais`);
      return itens;
    }
    case 'hora': {
      const h = String(bruto ?? '').trim();
      if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(h)) throw new Error(`${nome}: use o formato HH:MM`);
      return h.padStart(5, '0');
    }
    case 'categorias': {
      const ids = (Array.isArray(bruto) ? bruto : String(bruto ?? '').split(',')).map((s) => String(s).trim()).filter(Boolean);
      if (ids.some((s) => !/^\d{1,12}$/.test(s))) throw new Error(`${nome}: categoria inválida`);
      return [...new Set(ids)];
    }
    default:
      throw new Error(`${nome}: tipo desconhecido`);
  }
}

/** Categorias com nome (do feed da Shopee), níveis 1 e 2: [{ id, nome, grupo }]. */
function listaCategorias() {
  const mapa = categoriasGuardadas().categorias;
  return Object.entries(mapa)
    .filter(([, c]) => c.nivel <= 2)
    .map(([id, c]) => ({ id, nome: c.nome, grupo: c.nivel === 1 ? c.nome : mapa[c.pai]?.nome ?? '', nivel: c.nivel }))
    .sort((a, b) => a.grupo.localeCompare(b.grupo) || a.nivel - b.nivel || a.nome.localeCompare(b.nome));
}

/** Campos com o valor atual (já com os padrões) + status das chaves + músicas. */
export function lerConfiguracoes() {
  const cfg = carregarConfig();
  return {
    campos: CAMPOS.map((c) => ({ ...c, valor: pegar(cfg, c.caminho) })),
    categorias: listaCategorias(),
    chaves: statusChaves(),
    musicas: listarBiblioteca(cfg), // "Minhas músicas": [{ arquivo, nome, estilo }]
    estilos_musica: estilosMusica(),
    pasta_musicas: path.relative(path.dirname(ARQ_CONFIG), cfg.musica.pasta) || cfg.musica.pasta,
  };
}

/**
 * Grava as mudanças { "mineracao.quantidade": 12, ... } no config.json.
 * Só aceita os caminhos de CAMPOS. Valida tudo antes de gravar (tudo ou nada).
 */
export function salvarConfiguracoes(mudancas) {
  const porCaminho = new Map(CAMPOS.map((c) => [c.caminho, c]));
  const convertidos = [];
  const erros = [];
  for (const [caminho, bruto] of Object.entries(mudancas ?? {})) {
    const campo = porCaminho.get(caminho);
    if (!campo) {
      erros.push(`Campo não editável: ${caminho}`);
      continue;
    }
    try {
      convertidos.push([caminho, converter(campo, bruto)]);
    } catch (e) {
      erros.push(e.message);
    }
  }
  const valor = (c) => convertidos.find(([k]) => k === c)?.[1];
  const min = valor('mineracao.pontuacao_oportunidade.faixa_preco.min');
  const max = valor('mineracao.pontuacao_oportunidade.faixa_preco.max');
  const atual = carregarConfig();
  const agenda = {
    mineracao: { inicio: valor('agenda.mineracao.inicio') ?? atual.agenda.mineracao.inicio, fim: valor('agenda.mineracao.fim') ?? atual.agenda.mineracao.fim },
    producao: { inicio: valor('agenda.producao.inicio') ?? atual.agenda.producao.inicio, fim: valor('agenda.producao.fim') ?? atual.agenda.producao.fim },
  };
  if (!erros.length) {
    try { validarAgenda(agenda); } catch (e) { erros.push(e.message); }
  }
  if (min != null && max != null && min > max) erros.push('Faixa de preço: o mínimo é maior que o máximo');
  if (erros.length) {
    const e = new Error(erros.join(' · '));
    e.erros = erros;
    throw e;
  }
  const usuario = lerConfigUsuario();
  for (const [caminho, v] of convertidos) definir(usuario, caminho, v);
  const tmp = `${ARQ_CONFIG}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(usuario, null, 2) + '\n', 'utf8');
  renameSync(tmp, ARQ_CONFIG);
  carregarConfig(); // confere que o arquivo continua válido
  return { salvos: convertidos.length };
}
