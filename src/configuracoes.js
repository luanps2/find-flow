// Configurações editáveis pela interface (aba "Configurações" do painel).
// Só os campos listados aqui podem ser alterados; cada um é validado antes de
// gravar no config.json. As chaves de API NÃO passam por aqui (ficam no .env).
import { writeFileSync, renameSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ARQ_CONFIG, lerConfigUsuario, carregarConfig } from './config.js';
import { statusChaves } from './env.js';

const VOZES = ['pt-BR-FranciscaNeural', 'pt-BR-AntonioNeural', 'pt-BR-ThalitaMultilingualNeural'];

/** Campos editáveis: caminho no config, tipo, limites e textos da tela. */
export const CAMPOS = [
  // ---- mineração ----
  { grupo: 'Mineração', caminho: 'produzir.minerar', tipo: 'bool', rotulo: 'Minerar produtos automaticamente', ajuda: 'Desligado: a produção usa só os produtos que você cadastrou no dia.' },
  { grupo: 'Mineração', caminho: 'mineracao.quantidade', tipo: 'int', min: 1, max: 50, rotulo: 'Produtos por dia' },
  { grupo: 'Mineração', caminho: 'mineracao.palavras_chave', tipo: 'lista', rotulo: 'Palavras-chave', ajuda: 'Separadas por vírgula. Cada uma é uma busca; a escolha alterna entre elas.' },
  { grupo: 'Mineração', caminho: 'mineracao.categorias', tipo: 'lista_int', rotulo: 'Categorias da Shopee (ids)', ajuda: 'Opcional. Números de categoria (productCatId), separados por vírgula.' },
  { grupo: 'Mineração', caminho: 'mineracao.faixa_preco.min', tipo: 'num', min: 0, rotulo: 'Faixa de preço: mínimo (R$)' },
  { grupo: 'Mineração', caminho: 'mineracao.faixa_preco.max', tipo: 'num', min: 0, rotulo: 'Faixa de preço: máximo (R$)' },
  { grupo: 'Mineração', caminho: 'mineracao.faixa_preco.bonus', tipo: 'num', min: 1, max: 5, passo: 0.1, rotulo: 'Bônus para quem está na faixa', ajuda: '1,3 = 30% a mais de pontos.' },
  { grupo: 'Mineração', caminho: 'mineracao.faixa_preco.filtrar_fora', tipo: 'bool', rotulo: 'Descartar produtos fora da faixa' },
  { grupo: 'Mineração', caminho: 'mineracao.nota_minima', tipo: 'num', min: 0, max: 5, passo: 0.1, rotulo: 'Nota mínima' },
  { grupo: 'Mineração', caminho: 'mineracao.vendas_minimas', tipo: 'int', min: 0, rotulo: 'Vendas mínimas' },
  { grupo: 'Mineração', caminho: 'mineracao.comissao_minima_pct', tipo: 'num', min: 0, max: 100, rotulo: 'Comissão mínima (%)' },
  { grupo: 'Mineração', caminho: 'mineracao.max_por_categoria', tipo: 'int', min: 1, max: 50, rotulo: 'Máximo por categoria' },
  { grupo: 'Mineração', caminho: 'mineracao.dias_sem_repetir', tipo: 'int', min: 0, max: 90, rotulo: 'Não repetir produto por (dias)' },
  { grupo: 'Mineração', caminho: 'mineracao.ordenar_por', tipo: 'opcao', opcoes: ['vendas', 'comissao', 'relevancia'], rotulo: 'Buscar primeiro por' },
  { grupo: 'Mineração', caminho: 'mineracao.link_por_versao', tipo: 'bool', rotulo: 'Um link por versão (subId)', ajuda: 'O relatório da Shopee mostra qual versão do vídeo vendeu.' },
  // ---- produção ----
  { grupo: 'Produção', caminho: 'produzir.versoes', tipo: 'int', min: 1, max: 3, rotulo: 'Versões por produto' },
  { grupo: 'Produção', caminho: 'produzir.pausar_no_storyboard', tipo: 'bool', rotulo: 'Pausar para revisar o storyboard', ajuda: 'Para depois das imagens; você revisa as pranchas e clica em Continuar. Não vale no agendamento.' },
  { grupo: 'Produção', caminho: 'simulado', tipo: 'bool', rotulo: 'Modo simulado (não gasta nada)', ajuda: 'Shopee, Claude, imagens e vídeo simulados — para testar a esteira.' },
  // ---- imagens e vídeo ----
  { grupo: 'Imagens e vídeo', caminho: 'provedores.imagem', inteira: true, tipo: 'opcao', opcoes: ['local', 'gemini', 'fotos'], rotulo: 'Quem cria as imagens',
    rotulos: { local: 'Meu PC (ComfyUI), grátis', gemini: 'Google Gemini, pago', fotos: 'Só as fotos do produto' },
    ajuda: 'Se o ComfyUI estiver desligado, o vídeo usa as fotos do produto.' },
  { grupo: 'Imagens e vídeo', caminho: 'provedores.video', inteira: true, tipo: 'opcao', opcoes: ['local', 'flow_manual', 'api', 'kenburns'], rotulo: 'Quem anima as cenas',
    rotulos: { local: 'Meu PC (ComfyUI), grátis', flow_manual: 'Eu envio os clipes (Google Flow)', api: 'Gemini Omni, pago', kenburns: 'Só zoom nas imagens' },
    ajuda: 'Cena sem clipe fica com zoom suave na imagem.' },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.video.cenas_animadas', inteira: true, tipo: 'opcao', opcoes: ['todas', 'gancho'], rotulo: 'Cenas animadas',
    rotulos: { todas: 'Todas as 6 cenas', gancho: 'Só o gancho (cena 1)' } },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.imagem.qualidade', tipo: 'opcao', opcoes: ['padrao', 'alta'], rotulo: 'Qualidade das imagens',
    rotulos: { padrao: 'Padrão (768×1344)', alta: 'Alta (1024×1792, mais lenta)' } },
  { grupo: 'Imagens e vídeo', caminho: 'comfy.video.qualidade', tipo: 'opcao', opcoes: ['padrao', 'rapida'], rotulo: 'Qualidade dos clipes',
    rotulos: { padrao: 'Padrão (704×1216)', rapida: 'Rápida (512×896)' } },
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
  // ---- APIs pagas (avançado) ----
  { grupo: 'Avançado: APIs pagas', caminho: 'video_ia.modo', tipo: 'opcao', opcoes: ['equilibrado', 'completo'], rotulo: 'Cenas animadas pela API',
    rotulos: { equilibrado: 'Só o gancho', completo: 'Todas as cenas' } },
  { grupo: 'Avançado: APIs pagas', caminho: 'video_ia.resolucao', tipo: 'opcao', opcoes: ['360p', '720p', '1080p'], rotulo: 'Resolução do clipe (API)' },
  { grupo: 'Avançado: APIs pagas', caminho: 'video_ia.duracao_seg', tipo: 'int', min: 3, max: 15, rotulo: 'Duração do clipe (API, s)' },
  { grupo: 'Avançado: APIs pagas', caminho: 'video_ia.modelo', inteira: true, tipo: 'texto', rotulo: 'Modelo de vídeo (API)', ajuda: 'Padrão: gemini-omni-1.2-flash.' },
  { grupo: 'Avançado: APIs pagas', caminho: 'imagem_ia.modelo', inteira: true, tipo: 'opcao', opcoes: ['gemini-nano-banana-2.1', 'gemini-3.1-flash-lite-image', 'gemini-3.1-flash-image', 'gemini-3-pro-image'], rotulo: 'Modelo de imagem (Gemini)' },
  { grupo: 'Avançado: APIs pagas', caminho: 'imagem_ia.tamanho', tipo: 'opcao', opcoes: ['1K', '2K', '4K'], rotulo: 'Tamanho da imagem (Gemini)' },
  { grupo: 'Avançado: APIs pagas', caminho: 'imagem_ia.batch', inteira: true, tipo: 'opcao', opcoes: ['auto', 'sempre', 'nunca'], rotulo: 'Lote barato (-50%)',
    rotulos: { auto: 'Só na produção agendada', sempre: 'Sempre', nunca: 'Nunca' } },
  // ---- custo ----
  { grupo: 'Avançado: APIs pagas', caminho: 'custo.limite_diario_usd', tipo: 'num', min: 0, passo: 0.5, rotulo: 'Limite de gasto por dia (US$)', ajuda: 'Só vale para as APIs pagas. Ao atingir, o restante sai com as fotos reais. 0 = sem limite.' },
  // ---- vozes e música ----
  { grupo: 'Vozes e música', caminho: 'vozes_variacao', tipo: 'lista', sugestoes: VOZES, rotulo: 'Vozes das versões (v1, v2, v3)', ajuda: 'Separadas por vírgula, na ordem das versões.' },
  { grupo: 'Vozes e música', caminho: 'voz_padrao', inteira: true, tipo: 'opcao', opcoes: VOZES, rotulo: 'Voz padrão' },
  { grupo: 'Vozes e música', caminho: 'musica.ativa', tipo: 'bool', rotulo: 'Música de fundo' },
  { grupo: 'Vozes e música', caminho: 'musica.volume', tipo: 'num', min: 0, max: 1, passo: 0.01, rotulo: 'Volume da música (0 a 1)' },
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
    default:
      throw new Error(`${nome}: tipo desconhecido`);
  }
}

/** Campos com o valor atual (já com os padrões) + status das chaves + músicas. */
export function lerConfiguracoes() {
  const cfg = carregarConfig();
  let musicas = [];
  if (existsSync(cfg.musica.pasta)) {
    musicas = readdirSync(cfg.musica.pasta).filter((n) => /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(n)).sort();
  }
  return {
    campos: CAMPOS.map((c) => ({ ...c, valor: pegar(cfg, c.caminho) })),
    chaves: statusChaves(),
    musicas,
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
  const min = valor('mineracao.faixa_preco.min');
  const max = valor('mineracao.faixa_preco.max');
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
