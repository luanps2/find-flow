// Leitura e validação do roteiro.json — formato STORYBOARD (o único aceito). Regras completas em
// .claude/skills/findflow-storyboard/SKILL.md. Resumo do formato:
//   { "produto_en", "texto_logo", "nicho", "formato", "formato_motivo", "publico", "perfil_pt", "perfil_en", "folha",
//     "complexidade", "duracao_seg" (12|15), "duracao_motivo", "objecao", "cena_mestre",
//     "storyboard": [ { "cena", "papel", "estado_produto", "prompt_imagem", "prompt_movimento", "legenda_cena" } ×6 ],
//     "versoes": [ { "id", "cenas": [ { "imagem", "texto_tela", "emoji", "narracao" } ×6 ], "post": { "emojis", "hashtags" } } ] }
import { verificarValores, encontrarValores } from './validacao.js';
import { validarPostRoteiro, ehEmoji, EMOJIS_GENERICOS } from './post.js';
import { listarFolhas } from './modelos.js';

/** Papéis fixos das 6 cenas do storyboard premium. */
export const PAPEIS = ['gancho', 'problema', 'detalhe', 'beneficio', 'prova', 'cta'];
/** C6: cenas que podem usar a foto real do anúncio (campo foto_real da cena da versão). */
export const PAPEIS_FOTO_REAL = ['detalhe', 'beneficio', 'prova'];
export const MAX_FOTO_REAL = 2;
/** Palavras da fala do gancho e da prova no formato pessoa (a modelo fala na câmera por 3–4 s). */
export const FALA_CAMERA = [8, 12];
/** Fotos do anúncio conferidas como limpas (sem preço, %, selo, texto promocional ou colagem): números em fotos/. */
export const fotosLimpas = (roteiro) => (Array.isArray(roteiro?.fotos_limpas) ? roteiro.fotos_limpas.map(Number).filter((n) => Number.isInteger(n) && n >= 1) : []);
export const MAX_LEGENDA_CENA = 70; // caracteres (cabe em 3 linhas na prancha)
export const FORMATOS = ['pessoa', 'ugc_pov', 'produto'];
export const NICHOS = ['papelaria', 'infantil', 'beleza', 'moda', 'casa', 'organizacao', 'tech', 'fitness', 'pet', 'alimentos'];
/** Duração exata por complexidade e faixa de palavras da narração (soma das 6 cenas). */
export const DURACOES = { simples: 12, complexo: 15 };
// faixas medidas com as vozes edge (Thalita é a mais lenta: no teste real 32 palavras deram 12,7 s a 1,15×)
export const PALAVRAS_FAIXA = { 12: [26, 32], 15: [34, 40] };
export const MAX_PALAVRAS_TITULO = 5;

/** Palavras por segundo da voz natural (inclui as pausas entre frases). Ajustado no teste das vozes. */
export const PALAVRAS_POR_SEGUNDO = 2.9;

// depoimento em 1ª pessoa (a narração é de uma voz de IA: não pode fingir ser cliente)
export const PRIMEIRA_PESSOA = /\b(eu\s+(comprei|testei|uso|usei|amei|adorei|recomendo|indico|n[aã]o\s+sabia|tenho|ganhei|achei)|comprei|testei|recomendo|indico\s+demais|minha\s+(casa|vida|rotina|pele|filha)|meu\s+(filho|marido|cabelo|carro|quarto))\b/i;
// redirecionar para fora da Shopee é proibido (o CTA é o carrinho/card do produto)
const PARA_FORA = /(\blink\b[^.!?]{0,25}(descri|bio)|\bna\s+(bio|descri[cç][aã]o)\b|\bwhats\s?app\b|\bzap\b|\bsite\b|\binstagram\b|@\w)/i;
export const PROMESSA = /\b(cura|100\s*%|garantid[oa]|milagr|nunca\s+mais|o\s+melhor\s+do\s+(brasil|mundo)|resultado\s+imediato)\b/i;
const ESTUDIO = /\b(white|plain|seamless|infinite|studio)\s+(studio\s+)?(background|backdrop|sweep|cyclorama)\b|\bstudio\s+(shot|photo|lighting\s+on\s+white)\b/i;

const STOP = new Set(['para', 'com', 'que', 'uma', 'umas', 'uns', 'dos', 'das', 'nos', 'nas', 'pelo', 'pela', 'esse', 'essa', 'isso', 'este', 'esta', 'isto', 'aqui', 'você', 'voce', 'seu', 'sua', 'seus', 'suas', 'mais', 'muito', 'muita', 'tudo', 'todo', 'toda', 'ele', 'ela', 'eles', 'elas', 'tem', 'são', 'sao', 'está', 'olha', 'até', 'ate', 'sem', 'por', 'como', 'quando', 'onde', 'bem', 'só', 'pra', 'pro']);
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const palavrasDe = (t) => String(t ?? '').split(/\s+/).filter(Boolean);
const conteudo = (t) => semAcento(t).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w));

/** Fração das palavras de conteúdo do título que aparecem na fala (0 a 1). */
export function sobreposicaoTituloFala(titulo, fala) {
  const t = conteudo(titulo);
  if (!t.length) return 0;
  const f = new Set(conteudo(fala));
  return t.filter((w) => f.has(w)).length / t.length;
}

/** O roteiro está no formato storyboard? */
export const ehStoryboard = (roteiro) => Array.isArray(roteiro?.storyboard);

/** Normaliza o roteiro em uma lista de versões. Campos de fora valem como padrão. */
export function lerVersoes(roteiro) {
  const base = { ...roteiro };
  delete base.versoes;
  delete base.storyboard;
  const lista = Array.isArray(roteiro.versoes) && roteiro.versoes.length ? roteiro.versoes : [roteiro];
  const multiplas = lista.length > 1;
  return lista.map((v, i) => ({
    ...base,
    ...v,
    // com várias versões, a voz de fora NÃO vale para todas (cada versão varia a voz)
    voz: v.voz ?? (multiplas ? null : base.voz ?? null),
    id: String(v.id ?? `v${i + 1}`).replace(/[^\w-]/g, ''),
    cenas: v.cenas ?? base.cenas ?? [],
  }));
}

/** Total de palavras da narração de uma versão. */
export const palavrasNarracao = (versao) => (versao.cenas ?? []).reduce((s, c) => s + palavrasDe(c.narracao).length, 0);

/** Duração da fala (s) estimada pelo nº de palavras. */
export const estimarFala = (versao) => palavrasNarracao(versao) / PALAVRAS_POR_SEGUNDO;

/** Duração do vídeo (s): a do roteiro (12/15, exata) ou, em roteiro antigo, a estimativa pela fala. */
export function estimarDuracao(versao, cfg) {
  const d = Number(versao.duracao_seg);
  if (d === 12 || d === 15) return d;
  return (versao.cenas ?? []).reduce((s, c) => {
    const palavras = palavrasDe(c.narracao).length;
    const fala = palavras ? palavras / 3.3 + 0.26 : cfg.duracao_cena_sem_narracao_seg;
    return s + Math.max(fala + cfg.folga_cena_seg, cfg.duracao_minima_cena_seg);
  }, 0);
}

/**
 * Valida o roteiro. Retorna { erros, avisos, versoes }.
 * Erros impedem a montagem (e fazem o Claude refazer o roteiro); avisos são recomendações.
 * opcoes.folhas: nomes das folhas de modelo disponíveis (para conferir o campo "folha").
 */
export function validarRoteiro(roteiro, cfg, { folhas = null } = {}) {
  // folhas disponíveis (C:\FindFlow\modelos): sem a pasta, o nome da folha não é conferido
  if (folhas === null) {
    const lista = listarFolhas(cfg).map((f) => f.nome);
    folhas = lista.length ? lista : null;
  }
  const erros = [];
  const avisos = [];
  if (!roteiro || typeof roteiro !== 'object') return { erros: ['roteiro vazio'], avisos };

  const versoes = lerVersoes(roteiro);
  if (versoes.length > 3) avisos.push(`${versoes.length} versões (o recomendado é 2 ou 3)`);
  const ids = new Set();
  const valores = (onde, texto) => {
    if (!cfg.bloqueio_valores.ativo) return;
    const v = encontrarValores(texto, cfg.bloqueio_valores.padroes);
    if (v.length) (cfg.bloqueio_valores.acao === 'aviso' ? avisos : erros).push(`${onde} contém valor: ${v.map((x) => `"${x}"`).join(', ')}`);
  };

  // ---------- storyboard (imagens do produto) ----------
  if (!ehStoryboard(roteiro)) {
    return { erros: ['roteiro sem "storyboard" (o formato antigo, com cenas clipe/foto/modelo, não é mais aceito)'], avisos, versoes };
  }

  // ---------- decisão criativa (formato, perfil, folha, duração) ----------
  const formato = roteiro.formato;
  if (!FORMATOS.includes(formato)) erros.push(`"formato" deve ser ${FORMATOS.join(' | ')} (veio "${formato ?? ''}")`);
  if (!String(roteiro.formato_motivo ?? '').trim()) avisos.push('sem "formato_motivo" (1 linha explicando o formato)');
  if (!String(roteiro.publico ?? '').trim()) avisos.push('sem "publico"');
  if (formato && formato !== 'produto' && !String(roteiro.perfil_en ?? '').trim()) erros.push(`formato "${formato}" sem "perfil_en" (a pessoa/mãos em inglês)`);
  if (roteiro.folha) {
    if (formato === 'produto') avisos.push('formato "produto" não usa folha de modelo (a folha será ignorada)');
    else if (folhas && !folhas.includes(roteiro.folha)) erros.push(`folha "${roteiro.folha}" não existe (disponíveis: ${folhas.join(', ') || 'nenhuma'})`);
  }
  if (roteiro.nicho != null && !NICHOS.includes(roteiro.nicho)) avisos.push(`"nicho" "${roteiro.nicho}" desconhecido (${NICHOS.join(', ')})`);
  if (roteiro.nicho == null) avisos.push('sem "nicho" (cor dos títulos e look ficam no padrão "casa")');
  const duracao = Number(roteiro.duracao_seg);
  if (duracao !== 12 && duracao !== 15) erros.push(`"duracao_seg" deve ser 12 (produto simples) ou 15 (complexo) — veio ${roteiro.duracao_seg ?? 'vazio'}`);
  else if (roteiro.formato === 'pessoa' && duracao !== 15) avisos.push('formato "pessoa" usa 15 s (gancho e prova com 3–4 s de fala na câmera)');
  else if (roteiro.formato !== 'pessoa' && roteiro.complexidade && DURACOES[roteiro.complexidade] && DURACOES[roteiro.complexidade] !== duracao) {
    avisos.push(`complexidade "${roteiro.complexidade}" pede ${DURACOES[roteiro.complexidade]} s (o roteiro diz ${duracao} s)`);
  }

  if (!String(roteiro.ambiente_en ?? '').trim()) avisos.push('sem "ambiente_en" (o cômodo vazio, em inglês, para a placa de ambiente): usa o prompt da cena-mestre');
  const totalImagens = roteiro.storyboard.length;
  const esperadas = cfg.storyboard?.cenas ?? 6;
  if (totalImagens !== esperadas) erros.push(`storyboard com ${totalImagens} imagem(ns) (são ${esperadas})`);
  const mestre = Number(roteiro.cena_mestre);
  if (!Number.isInteger(mestre) || mestre < 1 || mestre > totalImagens) avisos.push(`"cena_mestre" inválida (${roteiro.cena_mestre ?? 'vazia'}): a cena 1 vira a referência do ambiente`);
  roteiro.storyboard.forEach((img, i) => {
    const n = i + 1;
    if (Number(img.cena ?? n) !== n) avisos.push(`storyboard item ${n}: "cena" deveria ser ${n}`);
    if (!String(img.prompt_imagem ?? '').trim()) erros.push(`storyboard cena ${n}: sem prompt_imagem`);
    if (esperadas === PAPEIS.length && img.papel !== PAPEIS[i]) avisos.push(`storyboard cena ${n}: papel "${img.papel ?? ''}" (deveria ser "${PAPEIS[i]}")`);
    if (!String(img.estado_produto ?? '').trim()) avisos.push(`storyboard cena ${n}: sem estado_produto (estado do produto coerente com a fala)`);
    if (formato && formato !== 'produto' && ESTUDIO.test(`${img.prompt_imagem ?? ''} ${img.prompt_movimento ?? ''}`)) {
      erros.push(`storyboard cena ${n}: fundo de estúdio só no formato "produto" (use o ambiente real da cena-mestre)`);
    }
    const legenda = String(img.legenda_cena ?? '').trim();
    if (!legenda) avisos.push(`storyboard cena ${n}: sem legenda_cena`);
    else if (legenda.length > MAX_LEGENDA_CENA) avisos.push(`storyboard cena ${n}: legenda_cena com ${legenda.length} caracteres (máx. ${MAX_LEGENDA_CENA})`);
    for (const campo of ['prompt_imagem', 'prompt_movimento', 'prompt_video', 'legenda_cena']) valores(`storyboard cena ${n} ${campo}`, img[campo]);
  });
  const imgProblema = PAPEIS.indexOf('problema') + 1;
  if ((formato === 'pessoa' || formato === 'ugc_pov') && !String(roteiro.figurino_en ?? '').trim()) {
    avisos.push(`formato "${formato}" sem "figurino_en" (a roupa completa da pessoa, igual em todas as cenas)`);
  }

  for (const v of versoes) {
    const p = `versão ${v.id}`;
    if (ids.has(v.id)) erros.push(`${p}: id repetido`);
    ids.add(v.id);
    if (!Array.isArray(v.cenas) || v.cenas.length === 0) {
      erros.push(`${p}: sem "cenas"`);
      continue;
    }
    if (v.cenas.length !== esperadas) avisos.push(`${p}: ${v.cenas.length} cenas (o storyboard pede ${esperadas})`);
    v.cenas.forEach((c, i) => {
      const n = i + 1;
      if (c.imagem == null) {
        erros.push(`${p} cena ${n}: sem "imagem" (número da imagem do storyboard)`);
      } else {
        const img = Number(c.imagem);
        if (!Number.isInteger(img) || img < 1 || img > totalImagens) erros.push(`${p} cena ${n}: "imagem" ${c.imagem} não existe no storyboard (1 a ${totalImagens})`);
      }
      // C6: foto real do anúncio no lugar da imagem gerada (só detalhe/benefício/prova; máx. MAX_FOTO_REAL por versão)
      if (c.foto_real != null) {
        const f = Number(c.foto_real);
        const papel = PAPEIS[Number(c.imagem) - 1];
        if (!Number.isInteger(f) || f < 1) erros.push(`${p} cena ${n}: "foto_real" ${c.foto_real} inválida (número da foto em fotos/, a partir de 1)`);
        else if (formato !== 'produto') erros.push(`${p} cena ${n}: foto real só no formato "produto" (vídeo sem pessoa) — a foto do anúncio traz outra pessoa`);
        else if (!PAPEIS_FOTO_REAL.includes(papel)) erros.push(`${p} cena ${n}: foto real só em detalhe, benefício ou prova (esta é ${papel ?? '?'})`);
        else if (!fotosLimpas(roteiro).includes(f)) erros.push(`${p} cena ${n}: a foto ${f} não está em "fotos_limpas" (só foto sem preço, %, selo ou texto promocional)`);
      }
      const fala = String(c.narracao ?? '').trim();
      if (!fala) avisos.push(`${p} cena ${n}: sem narração`);
      if (PRIMEIRA_PESSOA.test(fala)) erros.push(`${p} cena ${n}: depoimento em 1ª pessoa ("${fala.match(PRIMEIRA_PESSOA)[0]}") — a voz é de IA, fale com o espectador`);
      if (PROMESSA.test(fala)) avisos.push(`${p} cena ${n}: promessa exagerada ("${fala.match(PROMESSA)[0]}")`);
      for (const [campo, texto] of [['narração', fala], ['texto_tela', c.texto_tela]]) {
        if (PARA_FORA.test(String(texto ?? ''))) erros.push(`${p} cena ${n} ${campo}: redireciona para fora ("${String(texto).match(PARA_FORA)[0]}") — o CTA é o carrinho`);
      }
      const titulo = String(c.texto_tela ?? '').trim();
      const palavrasTela = palavrasDe(titulo).length;
      if (palavrasTela > MAX_PALAVRAS_TITULO) avisos.push(`${p} cena ${n}: texto_tela com ${palavrasTela} palavras (máx. ${MAX_PALAVRAS_TITULO})`);
      if (titulo && fala) {
        const s = sobreposicaoTituloFala(titulo, fala);
        if (semAcento(titulo).replace(/[^a-z0-9]/g, '') === semAcento(fala).replace(/[^a-z0-9]/g, '') || s >= 0.75) {
          erros.push(`${p} cena ${n}: o título repete a fala ("${titulo}") — título resume a ideia com outras palavras`);
        }
      }
      if (c.emoji == null || c.emoji === '') avisos.push(`${p} cena ${n}: sem "emoji" do título`);
      else if (!ehEmoji(c.emoji)) erros.push(`${p} cena ${n}: "${c.emoji}" não é um emoji`);
      else if (EMOJIS_GENERICOS.has(String(c.emoji).trim()) || EMOJIS_GENERICOS.has(String(c.emoji).replace(/️/g, '').trim())) {
        erros.push(`${p} cena ${n}: emoji genérico "${c.emoji}" no título (use um ligado ao produto)`);
      }
    });
    const comFoto = v.cenas.filter((c) => c.foto_real != null).length;
    if (comFoto > MAX_FOTO_REAL) erros.push(`${p}: ${comFoto} cenas com foto real (máx. ${MAX_FOTO_REAL} por versão)`);
    // fala na câmera (C2): gancho e prova com 3–4 s de fala (≈ 8 a 12 palavras) no formato pessoa
    if (formato === 'pessoa') {
      for (const [k, c] of v.cenas.entries()) {
        const papel = PAPEIS[Number(c.imagem) - 1];
        const pal = palavrasDe(c.narracao).length;
        if ((papel === 'gancho' || papel === 'prova') && pal < FALA_CAMERA[0]) {
          avisos.push(`${p} cena ${k + 1} (${papel}): ${pal} palavras — a modelo fala esta cena na câmera, use ${FALA_CAMERA[0]} a ${FALA_CAMERA[1]} (3–4 s)`);
        }
      }
    }
    // ordem: gancho abre, problema em 2º (antes da solução), CTA fecha
    const ordem = v.cenas.map((c) => Number(c.imagem));
    if (esperadas === PAPEIS.length && ordem.length === esperadas) {
      if (ordem[0] !== 1) erros.push(`${p}: a 1ª cena deve ser a imagem 1 (gancho)`);
      if (ordem.at(-1) !== esperadas) erros.push(`${p}: a última cena deve ser a imagem ${esperadas} (CTA)`);
      if (ordem.indexOf(imgProblema) !== 1) erros.push(`${p}: o problema (imagem ${imgProblema}) deve vir em 2º, antes da solução (ordem ${ordem.join(',')})`);
    }
    // CTA: carrinho/card do produto
    const ultima = v.cenas.at(-1) ?? {};
    if (!/carrinho|aqui embaixo|card/i.test(`${ultima.narracao ?? ''} ${ultima.texto_tela ?? ''}`)) {
      avisos.push(`${p}: a última cena deveria chamar para o carrinho ("Toca no carrinho aqui embaixo")`);
    }
    // duração exata pela fala
    if (duracao === 12 || duracao === 15) {
      const pal = palavrasNarracao(v);
      const [min, max] = PALAVRAS_FAIXA[duracao];
      if (pal < min || pal > max) {
        const muito = pal > max * 1.15 || pal < min * 0.8;
        (muito ? erros : avisos).push(`${p}: ${pal} palavras na narração (para ${duracao} s: ${min} a ${max})`);
      }
    }
    // post (emojis + hashtags)
    if (!v.post) avisos.push(`${p}: sem "post" (2 emojis do produto e 3 a 6 hashtags)`);
    else {
      const r = validarPostRoteiro(v.post, cfg);
      erros.push(...r.erros.map((e) => `${p}: ${e}`));
      avisos.push(...r.avisos.map((e) => `${p}: ${e}`));
    }

    const cenasNumeradas = v.cenas.map((c, i) => ({ ...c, numero: i + 1 }));
    for (const prob of verificarValores(v, cenasNumeradas, cfg)) {
      (cfg.bloqueio_valores.acao === 'aviso' ? avisos : erros).push(`${p}: ${prob}`);
    }
  }
  return { erros, avisos, versoes };
}
