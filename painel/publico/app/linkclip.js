// Tela LinkClip · Novo vídeo: link → materiais (cenas reais) → opções → gerar de 1 a 6 vídeos, com progresso.
import { montarMoldura } from './moldura.js';
import { $, $$, esc, icone, trocarIcones, avisar, copiar, linkCurto, ouvir } from './comum.js';

montarMoldura();

const sv = async (caminho, { metodo = 'GET', corpo, bruto } = {}) => {
  const r = await fetch(`/api/sv/${caminho}`, {
    method: metodo,
    headers: bruto ? { 'x-painel': '1' } : { 'Content-Type': 'application/json', 'x-painel': '1' },
    body: bruto ?? (corpo ? JSON.stringify(corpo) : undefined),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || 'Algo deu errado. Tente de novo.');
  return j;
};
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };
const lembrar = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

let estado = null; // /api/sv/estado
let projeto = null;
let aba = 'produto';
let filtroOrigem = 'todas';
let op = null;

// ---------------------------------------------------------------- opções
function opcoesIniciais(padrao) {
  const salvas = lembrar('sv-opcoes') ?? {};
  return { ...padrao, ...salvas, gancho: { ...padrao.gancho, ...(salvas.gancho ?? {}) }, textos: { ...padrao.textos, ...(salvas.textos ?? {}) }, musica: { ...padrao.musica, ...(salvas.musica ?? {}) } };
}
function desenharOpcoes() {
  const marcar = (opcao, valor) => { for (const b of $$(`[data-opcao="${opcao}"] button`)) b.setAttribute('aria-pressed', String(b.dataset.valor === String(valor))); };
  marcar('qualidade', op.qualidade);
  marcar('quantidade', op.quantidade);
  marcar('vozGenero', op.vozGenero);
  marcar('estilo', op.textos.estilo);
  marcar('musicaModo', op.musica.modo);
  marcar('duracao', op.duracao);
  marcar('antiBan', op.antiBan);
  $('#narracao').checked = op.narracao;
  $('#gancho').checked = op.gancho.ativo;
  $('#textos').checked = op.textos.ativo;
  $('#legendas').checked = op.legendas;
  $('#abaixar').checked = op.musica.abaixar;
  $('#vol').value = Math.round(op.musica.volume * 100);
  $('#vol-txt').textContent = `${$('#vol').value}%`;
  const vozes = estado.vozes.filter((v) => v.genero === op.vozGenero);
  if (!vozes.some((v) => v.id === op.voz)) op.voz = vozes[0]?.id ?? null;
  $('#voz').innerHTML = vozes.map((v) => `<option value="${v.id}"${v.id === op.voz ? ' selected' : ''}>${esc(v.nome)}</option>`).join('');
  $('#faixa').innerHTML = estado.musicas.length
    ? estado.musicas.map((m) => `<option value="${esc(m.arquivo)}"${m.arquivo === op.musica.arquivo ? ' selected' : ''}>${esc(m.nome)}</option>`).join('')
    : '<option value="">Nenhuma música na biblioteca: envie a sua</option>';
  $('#linha-musica').hidden = op.musica.modo === 'nenhuma';
  $('#enviar-musica-rotulo').hidden = op.musica.modo !== 'arquivo';
  $('#faixa').hidden = op.musica.modo === 'arquivo' && !estado.musicas.length;
  for (const id of ['#voz', '#ouvir']) $(id).disabled = !op.narracao;
  $('#gancho-escolha').disabled = !op.gancho.ativo;
  const cenasGancho = (projeto?.cenas ?? []).filter((c) => c.tipo === 'clipe');
  $('#gancho-escolha').innerHTML = [
    ...cenasGancho.map((c, i) => `<option value="cena:${c.id}"${op.gancho.cena === c.id ? ' selected' : ''}>Cena ${i + 1} do produto (${c.origem === 'avaliacao' ? 'avaliação' : c.origem === 'minha' ? 'sua' : 'vendedor'}, ${String(c.duracao).replace('.', ',')} s)</option>`),
    ...estado.ganchos.map((g) => `<option value="arq:${esc(g)}"${op.gancho.arquivo === g ? ' selected' : ''}>Biblioteca: ${esc(g.replace(/^\d+_/, ''))}</option>`),
  ].join('') || '<option value="">Cole o link para escolher</option>';
  guardar('sv-opcoes', { ...op, gancho: { ...op.gancho, cena: null } });
  desenharResumo();
}
function desenharResumo() {
  const n = op.quantidade;
  $('#gerar span').textContent = `Gerar ${n} vídeo${n > 1 ? 's' : ''}`;
  const min = Math.max(1, Math.round(n * (op.qualidade === 'hd' ? 0.6 : 0.5)));
  $('#gerar-resumo').innerHTML = projeto
    ? `<b>${n} vídeo${n > 1 ? 's' : ''} em ${op.qualidade === 'hd' ? 'HD 1080p' : 'padrão 720p'}, ${op.duracao} s</b>Cerca de ${min} minuto${min > 1 ? 's' : ''} neste computador. Sem limite de uso.`
    : '<b>Cole o link para começar</b>Sem limite de uso: tudo roda neste computador.';
  $('#gerar').disabled = !projeto || !projeto.selecionadas.length || !!estado?.geracao?.rodando;
}

// ---------------------------------------------------------------- Shopee
function desenharShopee() {
  const s = estado.shopee;
  const b = $('#shopee-botao');
  b.hidden = !s.disponivel;
  if (!s.disponivel) {
    $('#shopee-texto').innerHTML = 'Para trazer o vídeo do vendedor e as avaliações, abra pelo app FindFlow (atalho na Área de Trabalho).';
  } else if (s.conectada) {
    $('#shopee-texto').innerHTML = `<span class="sv-conectada">${icone('circle-check', 14)}Shopee conectada</span>`;
    b.className = 'botao pequeno fantasma';
    b.innerHTML = `${icone('log-out', 16)}Desconectar`;
    b.dataset.acao = 'desconectar';
  } else {
    $('#shopee-texto').textContent = 'Entre na sua conta para trazer o vídeo do vendedor e as avaliações.';
    b.className = 'botao pequeno primario';
    b.innerHTML = `${icone('key-round', 16)}Conectar Shopee`;
    b.dataset.acao = 'conectar';
  }
}
$('#shopee-botao').addEventListener('click', async (ev) => {
  const b = ev.currentTarget;
  b.disabled = true;
  try {
    if (b.dataset.acao === 'conectar') { $('#shopee-texto').textContent = 'Entre na sua conta na janela da Shopee que abriu.'; estado.shopee = { ...estado.shopee, ...(await sv('shopee/conectar', { metodo: 'POST' })) }; }
    else estado.shopee = { ...estado.shopee, ...(await sv('shopee/desconectar', { metodo: 'POST' })) };
    if (estado.shopee.conectada) avisar('Shopee conectada.');
  } catch (e) { avisar(e.message, { erro: true }); }
  b.disabled = false;
  desenharShopee();
});

// ---------------------------------------------------------------- produto e cenas
function desenharProduto() {
  const el = $('#produto');
  el.hidden = !projeto;
  if (!projeto) return;
  const m = projeto.materiais;
  const pl = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const partes = [m.videos_vendedor ? pl(m.videos_vendedor, 'vídeo do vendedor', 'vídeos do vendedor') : null,
    m.videos_avaliacoes ? pl(m.videos_avaliacoes, 'vídeo de avaliação', 'vídeos de avaliações') : null,
    m.ia ? pl(m.ia, 'cena animada com IA', 'cenas animadas com IA') : null,
    m.fotos ? pl(m.fotos, 'foto', 'fotos') : null, m.minhas ? pl(m.minhas, 'cena sua', 'cenas suas') : null].filter(Boolean);
  el.innerHTML = `<div class="sv-produto">
      ${projeto.produto.foto ? `<img src="${projeto.produto.foto}" alt="">` : ''}
      <div class="sv-produto-info">
        <span class="nome" title="${esc(projeto.produto.nome)}">${esc(projeto.produto.nome)}</span>
        <span class="texto-2" style="font-size:13px">${esc(projeto.produto.loja ?? '')}${projeto.produto.loja_tipo === 'oficial' ? ' · loja oficial' : ''}</span>
        <div class="link-afiliado">${icone('link', 14)}<code>${esc(linkCurto(projeto.produto.link))}</code><button class="botao-icone pequeno" type="button" data-copiar="${esc(projeto.produto.link)}" aria-label="Copiar link" title="Copiar link">${icone('copy', 16)}</button></div>
      </div></div>
    <p class="sv-status" role="status">${icone('circle-check', 18)}Pronto para gerar <span>${partes.join(', ')}</span></p>
    ${projeto.avisos?.length ? `<ul class="sv-avisos">${projeto.avisos.map((a) => `<li>${icone('info', 14)}${esc(a)}</li>`).join('')}</ul>` : ''}`;
}

const ROTULO_ORIGEM = { vendedor: 'Vendedor', avaliacao: 'Avaliação', foto: 'Foto', ia: 'IA', minha: 'Sua' };
const FILTROS = [['todas', 'Todas'], ['vendedor', 'Vendedor'], ['avaliacao', 'Avaliações'], ['ia', 'Animadas com IA'], ['foto', 'Fotos']];
const ICONE_FONTE = { videos: 'film', ia: 'wand-sparkles', fotos: 'image', minhas: 'upload' };
const MOTIVOS = { tremida: ['tremida', 'tremidas'], escura: ['escura', 'escuras'], 'tela preta': ['com tela preta', 'com tela preta'], curta: ['curta demais', 'curtas demais'], desfocada: ['desfocada', 'desfocadas'] };
/** A cena entra no filtro de origem `k`? (fotos de avaliação contam como "Fotos") */
function noFiltro(c, k) {
  if (k === 'todas') return true;
  if (k === 'foto') return c.tipo === 'foto' && c.origem !== 'minha';
  if (k === 'avaliacao') return c.origem === 'avaliacao' && c.tipo === 'clipe';
  return c.origem === k;
}
function desenharCenas() {
  const grade = $('#cenas');
  $('#bloco-cenas').hidden = !projeto;
  if (!projeto) return;
  const doProduto = projeto.cenas.filter((c) => c.origem !== 'minha');
  // fonte usada (das marcadas) e o que ficou de fora
  const desc = Object.entries(projeto.descartadas ?? {});
  const nDesc = desc.reduce((s, [, n]) => s + n, 0);
  $('#fonte').innerHTML = `${icone(ICONE_FONTE[projeto.fonte] ?? 'film', 16)}<span>Fonte: <b>${esc(projeto.textoFonte ?? '')}</b></span>`
    + (nDesc ? `<span class="texto-2">${nDesc} ${nDesc === 1 ? 'trecho ficou' : 'trechos ficaram'} de fora (${desc.map(([m, n]) => `${n} ${(MOTIVOS[m] ?? [m, m])[n === 1 ? 0 : 1]}`).join(', ')})</span>` : '');
  // filtros por origem (só os que têm cenas)
  const filtros = FILTROS.map(([k, t]) => [k, t, doProduto.filter((c) => noFiltro(c, k)).length]).filter(([k, , n]) => k === 'todas' || n);
  if (!filtros.some(([k]) => k === filtroOrigem)) filtroOrigem = 'todas';
  $('#filtros-origem').hidden = aba !== 'produto' || filtros.length < 3;
  $('#filtros-origem').innerHTML = filtros.map(([k, t, n]) => `<button type="button" class="chip" data-filtro="${k}" aria-pressed="${k === filtroOrigem}">${t} <span class="num">${n}</span></button>`).join('');
  const todas = aba === 'minhas' ? projeto.cenas.filter((c) => c.origem === 'minha') : doProduto.filter((c) => noFiltro(c, filtroOrigem));
  // marcadas primeiro, na ordem escolhida; depois as desmarcadas
  const ordem = [...projeto.selecionadas.map((id) => todas.find((c) => c.id === id)).filter(Boolean), ...todas.filter((c) => !projeto.selecionadas.includes(c.id))];
  $('#n-cenas').textContent = doProduto.length;
  $('#n-minhas').textContent = projeto.cenas.filter((c) => c.origem === 'minha').length || '';
  $('#aba-minhas').hidden = aba !== 'minhas';
  $('#aviso-avaliacoes').hidden = !(aba === 'produto' && projeto.cenas.some((c) => c.origem === 'avaliacao') && !lembrar('sv-aviso-avaliacoes'));
  $('#desmarcar').hidden = !projeto.selecionadas.length;
  const nm = projeto.selecionadas.length;
  $('#dica-cenas').textContent = `${nm} marcada${nm === 1 ? '' : 's'}. Toque para marcar ou desmarcar; arraste para mudar a ordem (a 1ª abre o vídeo 1). Só as marcadas entram no vídeo.`;
  grade.innerHTML = ordem.length ? ordem.map((c) => {
    const marcada = projeto.selecionadas.includes(c.id);
    const pos = projeto.selecionadas.indexOf(c.id);
    const rotulo = c.tipo === 'foto' && c.origem === 'avaliacao' ? 'Foto de avaliação' : ROTULO_ORIGEM[c.origem];
    return `<div class="cena${marcada ? ' marcada' : ''}" draggable="${marcada}" data-cena="${c.id}"${c.previa ? ` data-previa="${c.previa}" data-inicio="${c.inicio}" data-dur="${c.duracao}"` : ''}>
      ${c.miniatura ? `<img src="${c.miniatura}" alt="" loading="lazy">` : ''}
      <label><span class="sr">Usar a cena</span><input type="checkbox" class="marcar" data-marcar="${c.id}"${marcada ? ' checked' : ''}></label>
      ${marcada ? `<span class="cena-pos num">${pos + 1}</span>` : ''}
      <span class="arrastar" aria-hidden="true">${icone('grip-vertical', 18)}</span>
      <span class="rodape-cena"><span>${rotulo}</span><span class="num">${c.tipo === 'foto' ? '' : `${String(c.duracao).replace('.', ',')} s`}</span></span></div>`;
  }).join('') : `<p class="texto-2">${aba === 'minhas' ? 'Envie vídeos ou fotos da sua galeria.' : 'Nenhuma cena do produto.'}</p>`;
}
// prévia: com o mouse em cima, a cena toca o trecho dela (sem som, em repetição)
$('#cenas').addEventListener('pointerover', (ev) => {
  if (ev.pointerType !== 'mouse') return;
  const el = ev.target.closest('.cena[data-previa]');
  if (!el || el.querySelector('video')) return;
  const ini = Number(el.dataset.inicio) || 0;
  const fim = ini + (Number(el.dataset.dur) || 2);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.className = 'cena-previa';
  v.src = `${el.dataset.previa}#t=${ini}`;
  v.addEventListener('loadedmetadata', () => { v.currentTime = ini; v.play().catch(() => {}); });
  v.addEventListener('timeupdate', () => { if (v.currentTime >= fim) v.currentTime = ini; });
  (el.querySelector('img') ?? el.firstElementChild)?.after(v);
  el.addEventListener('pointerleave', () => { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); }, { once: true });
});
$('#filtros-origem').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-filtro]');
  if (!b) return;
  filtroOrigem = b.dataset.filtro;
  desenharCenas();
});
$('#desmarcar').addEventListener('click', () => { projeto.selecionadas = []; salvarCenas(); });
async function salvarCenas() {
  try { projeto = await sv(`projeto/${projeto.itemId}/cenas`, { metodo: 'PUT', corpo: { selecionadas: projeto.selecionadas } }); } catch (e) { avisar(e.message, { erro: true }); }
  desenharCenas();
  desenharResumo();
}
$('#cenas').addEventListener('change', (ev) => {
  const id = ev.target.dataset.marcar;
  if (!id) return;
  projeto.selecionadas = ev.target.checked ? [...projeto.selecionadas, id] : projeto.selecionadas.filter((x) => x !== id);
  salvarCenas();
});
let arrastando = null;
$('#cenas').addEventListener('dragstart', (ev) => { arrastando = ev.target.closest('.cena')?.dataset.cena; ev.dataTransfer.effectAllowed = 'move'; });
$('#cenas').addEventListener('dragover', (ev) => { if (arrastando) ev.preventDefault(); });
$('#cenas').addEventListener('drop', (ev) => {
  ev.preventDefault();
  const alvo = ev.target.closest('.cena')?.dataset.cena;
  if (!arrastando || !alvo || alvo === arrastando || !projeto.selecionadas.includes(alvo)) return;
  const sem = projeto.selecionadas.filter((x) => x !== arrastando);
  sem.splice(sem.indexOf(alvo), 0, arrastando);
  projeto.selecionadas = sem;
  arrastando = null;
  salvarCenas();
});
for (const b of $$('[data-aba]')) b.addEventListener('click', () => {
  aba = b.dataset.aba;
  for (const x of $$('[data-aba]')) x.setAttribute('aria-selected', String(x === b));
  desenharCenas();
});
$('#ok-avaliacoes').addEventListener('click', () => { guardar('sv-aviso-avaliacoes', true); desenharCenas(); });
$('#enviar-cena').addEventListener('change', async (ev) => {
  if (!projeto) return avisar('Cole o link do produto primeiro.', { erro: true });
  for (const f of ev.target.files) {
    avisar(`Enviando ${f.name}…`);
    try { projeto = await sv(`projeto/${projeto.itemId}/minhas?nome=${encodeURIComponent(f.name)}`, { metodo: 'POST', bruto: f }); } catch (e) { avisar(e.message, { erro: true }); }
  }
  ev.target.value = '';
  desenharProduto();
  desenharCenas();
  desenharOpcoes();
});

// ---------------------------------------------------------------- roteiro e textos
function desenharFrases(frases) {
  $('#frases').innerHTML = (frases ?? []).map((f, i) => `<li><span class="tempo">${i + 1}</span><label class="campo"><span class="sr">Texto ${i + 1}</span><input data-frase="${i}" value="${esc(f)}" maxlength="60"></label></li>`).join('');
}
function contar() {
  $('#contador').textContent = `${$('#roteiro').value.length} / 1500`;
}
let conferirTempo;
$('#roteiro').addEventListener('input', () => {
  contar();
  clearTimeout(conferirTempo);
  conferirTempo = setTimeout(async () => {
    const { problemas } = await sv('roteiro/conferir', { metodo: 'POST', corpo: { texto: $('#roteiro').value } }).catch(() => ({ problemas: [] }));
    $('#roteiro-problema').hidden = !problemas.length;
    $('#roteiro-problema').textContent = problemas[0] ?? '';
  }, 500);
});
async function escreverRoteiro({ base = null } = {}) {
  if (!projeto) return;
  const b = $('#reescrever');
  b.disabled = true;
  b.innerHTML = `${icone('loader-circle', 16)}Escrevendo…`;
  b.querySelector('.ic')?.classList.add('girando');
  try {
    const r = await sv(`projeto/${projeto.itemId}/roteiro`, { metodo: 'POST', corpo: { duracao: op.duracao, texto: base } });
    $('#roteiro').value = r.texto;
    desenharFrases(r.frases);
    contar();
    $('#roteiro').dataset.original = r.texto;
    if (base) avisar(r.origem === 'ia' ? 'Roteiro reescrito.' : 'A IA não respondeu agora: usei um modelo pronto.');
  } catch (e) { avisar(e.message, { erro: true }); }
  b.disabled = false;
  b.innerHTML = `${icone('wand-sparkles', 16)}Reescrever com IA`;
}
$('#reescrever').addEventListener('click', () => escreverRoteiro({ base: $('#roteiro').value || null }));

// ---------------------------------------------------------------- busca do link
async function buscar() {
  const link = $('#link').value.trim();
  if (!link) { $('#link').focus(); return; }
  $('#erro-link').hidden = true;
  $('#buscando').hidden = false;
  $('#produto').hidden = true;
  $('#buscando-texto').textContent = 'Buscando as cenas…';
  $('#buscando-barra').style.width = '3%';
  try {
    projeto = await sv('materiais', { metodo: 'POST', corpo: { link } });
    guardar('sv-ultimo', projeto.itemId);
    desenharProduto();
    desenharCenas();
    desenharOpcoes();
    if (projeto.roteiro?.texto) { $('#roteiro').value = projeto.roteiro.texto; desenharFrases(projeto.roteiro.frases); contar(); } else escreverRoteiro();
  } catch (e) {
    $('#erro-link').textContent = e.message;
    $('#erro-link').hidden = false;
  }
  $('#buscando').hidden = true;
}
$('#form-link').addEventListener('submit', (ev) => { ev.preventDefault(); buscar(); });
$('#link').addEventListener('paste', () => setTimeout(buscar, 50));
$('#colar').addEventListener('click', async () => {
  try {
    $('#link').value = (await navigator.clipboard.readText()).trim();
    buscar();
  } catch { avisar('Não consegui ler a área de transferência. Cole com Ctrl+V.', { erro: true }); $('#link').focus(); }
});
$('#limpar').addEventListener('click', () => { $('#link').value = ''; $('#link').focus(); });

// ---------------------------------------------------------------- opções (cliques)
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-opcao] button');
  if (b) {
    const k = b.closest('[data-opcao]').dataset.opcao;
    const v = b.dataset.valor;
    if (k === 'qualidade') op.qualidade = v;
    if (k === 'antiBan') op.antiBan = v;
    if (k === 'quantidade') op.quantidade = Number(v);
    if (k === 'vozGenero') { op.vozGenero = v; op.voz = null; }
    if (k === 'estilo') op.textos.estilo = v;
    if (k === 'musicaModo') op.musica.modo = v;
    if (k === 'duracao') {
      op.duracao = Number(v);
      if (projeto && $('#roteiro').value === $('#roteiro').dataset.original) escreverRoteiro(); // ainda não editado: reescreve no tamanho novo
    }
    desenharOpcoes();
    return;
  }
  const c = ev.target.closest('[data-copiar]');
  if (c) copiar(c.dataset.copiar, c, 'Link copiado.');
});
$('#narracao').addEventListener('change', (e) => { op.narracao = e.target.checked; desenharOpcoes(); });
$('#gancho').addEventListener('change', (e) => { op.gancho.ativo = e.target.checked; lerGancho(); desenharOpcoes(); });
function lerGancho() {
  const v = $('#gancho-escolha').value;
  op.gancho.cena = v.startsWith('cena:') ? v.slice(5) : null;
  op.gancho.arquivo = v.startsWith('arq:') ? v.slice(4) : null;
}
$('#gancho-escolha').addEventListener('change', () => { lerGancho(); desenharOpcoes(); });
$('#textos').addEventListener('change', (e) => { op.textos.ativo = e.target.checked; desenharOpcoes(); });
$('#legendas').addEventListener('change', (e) => { op.legendas = e.target.checked; desenharOpcoes(); });
$('#abaixar').addEventListener('change', (e) => { op.musica.abaixar = e.target.checked; desenharOpcoes(); });
$('#vol').addEventListener('input', (e) => { op.musica.volume = Number(e.target.value) / 100; $('#vol-txt').textContent = `${e.target.value}%`; });
$('#vol').addEventListener('change', desenharOpcoes);
$('#voz').addEventListener('change', (e) => { op.voz = e.target.value; desenharOpcoes(); });
$('#faixa').addEventListener('change', (e) => { op.musica.arquivo = e.target.value; desenharOpcoes(); });
$('#ouvir').addEventListener('click', () => { const a = $('#audio'); a.src = `/api/sv/voz/${op.voz}/amostra`; a.play().catch(() => avisar('Não consegui tocar a amostra.', { erro: true })); });
$('#ouvir-musica').addEventListener('click', () => {
  const a = $('#audio');
  if (!a.paused && a.dataset.musica) { a.pause(); delete a.dataset.musica; return; }
  if (!$('#faixa').value) return;
  a.src = `/api/sv/musica/${encodeURIComponent($('#faixa').value)}`;
  a.dataset.musica = '1';
  a.volume = Math.max(0.1, op.musica.volume);
  a.play().catch(() => {});
});
$('#enviar-musica').addEventListener('change', async (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  try {
    const m = await sv(`musica?nome=${encodeURIComponent(f.name)}`, { metodo: 'POST', bruto: f });
    estado.musicas.push(m);
    op.musica = { ...op.musica, modo: 'biblioteca', arquivo: m.arquivo };
    avisar('Música adicionada à biblioteca.');
  } catch (e) { avisar(e.message, { erro: true }); }
  ev.target.value = '';
  desenharOpcoes();
});
$('#enviar-gancho').addEventListener('change', async (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  try {
    const g = await sv(`gancho?nome=${encodeURIComponent(f.name)}`, { metodo: 'POST', bruto: f });
    estado.ganchos.push(g.arquivo);
    op.gancho = { ativo: true, arquivo: g.arquivo, cena: null };
    avisar('Gancho adicionado.');
  } catch (e) { avisar(e.message, { erro: true }); }
  ev.target.value = '';
  desenharOpcoes();
});
$('#abrir-avancado').addEventListener('click', (ev) => {
  const aberto = ev.currentTarget.getAttribute('aria-expanded') === 'true';
  ev.currentTarget.setAttribute('aria-expanded', String(!aberto));
  $('#avancado').hidden = aberto;
  guardar('sv-avancado', !aberto);
});

// ---------------------------------------------------------------- gerar e progresso
function desenharGeracao(g) {
  estado.geracao = g;
  const mostrar = g && (g.rodando || g.videos?.some((v) => v.pronto || v.erro)) && (!projeto || g.itemId === projeto.itemId);
  $('#progresso').hidden = !mostrar;
  if (mostrar) {
    const prontos = g.videos.filter((v) => v.pronto).length;
    $('#t-progresso').textContent = g.rodando ? `Gerando ${g.videos.length} vídeo${g.videos.length > 1 ? 's' : ''}` : `${prontos} de ${g.videos.length} vídeo${g.videos.length > 1 ? 's' : ''} pronto${prontos > 1 ? 's' : ''}`;
    $('#lista-progresso').innerHTML = g.videos.map((v) => `<li>
        <b>Vídeo ${v.video}</b><span class="etapa num${v.pronto ? ' pronto' : ''}">${v.erro ? '' : esc(v.texto)}${!v.pronto && !v.erro && v.progresso ? ` ${Math.round(v.progresso * 100)}%` : ''}</span>
        <div class="barra-prog"><span style="width:${v.pronto ? 100 : Math.max(2, Math.round((v.progresso ?? 0) * 100))}%${v.pronto ? ';background:var(--ok)' : ''}"></span></div>
        ${v.pronto ? `<div class="pronto-arquivo">${icone('film', 16)}<span>${esc(v.arquivo)}${v.fonte ? ` <span class="texto-2">· ${esc(v.fonte)}</span>` : ''}</span><a href="/sv-videos.html" style="margin-left:auto">Ver nos Meus vídeos</a></div>` : ''}
        ${v.erro ? `<p class="aviso-erro" style="grid-column:1/-1;margin:0">${esc(v.erro)}</p>` : ''}</li>`).join('');
    if (g.erro) $('#lista-progresso').insertAdjacentHTML('beforeend', `<li><p class="aviso-erro" style="margin:0">${esc(g.erro)}</p></li>`);
  }
  const barra = $('#gerar-barra');
  if (g?.rodando) {
    barra.querySelector('p').innerHTML = '<b>Gerando os vídeos</b>Pode sair desta tela; os vídeos aparecem em Meus vídeos.';
    $('#gerar').hidden = true;
    if (!$('#cancelar')) barra.insertAdjacentHTML('beforeend', `<button class="botao grande" type="button" id="cancelar">${icone('x')}Cancelar</button>`);
  } else {
    $('#cancelar')?.remove();
    $('#gerar').hidden = false;
    desenharResumo();
  }
}
$('#gerar').addEventListener('click', async () => {
  if (!projeto) return;
  const texto = $('#roteiro').value.trim();
  const editado = texto && texto !== $('#roteiro').dataset.original ? texto : (texto || null);
  try {
    await sv('gerar', {
      metodo: 'POST',
      corpo: { itemId: projeto.itemId, opcoes: op, roteiro: editado, frases: $$('#frases [data-frase]').map((i) => i.value.trim()).filter(Boolean) },
    });
    desenharGeracao((await sv('gerar')));
    $('#progresso').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { avisar(e.message, { erro: true }); }
});
document.addEventListener('click', async (ev) => {
  if (ev.target.closest('#cancelar')) {
    await sv('gerar/cancelar', { metodo: 'POST' }).catch(() => {});
    avisar('Cancelando: o vídeo que está sendo montado termina e os outros não começam.');
  }
});

ouvir('sv', (d) => {
  if (d?.tipo === 'gerar') desenharGeracao(d);
  if (d?.tipo === 'busca' && d.rodando) {
    $('#buscando-texto').textContent = d.texto;
    $('#buscando-barra').style.width = `${Math.max(3, Math.round((d.progresso ?? 0) * 100))}%`;
  }
});

// ---------------------------------------------------------------- início
(async () => {
  estado = await sv('estado');
  op = opcoesIniciais(estado.opcoes);
  desenharShopee();
  if (lembrar('sv-avancado')) $('#abrir-avancado').click();
  const veio = new URLSearchParams(location.search).get('link');
  const ultimo = lembrar('sv-ultimo');
  if (veio) { $('#link').value = veio; buscar(); }
  else if (ultimo) {
    projeto = await sv(`projeto/${ultimo}`).catch(() => null);
    if (projeto) {
      desenharProduto();
      desenharCenas();
      if (projeto.roteiro?.texto) { $('#roteiro').value = projeto.roteiro.texto; $('#roteiro').dataset.original = projeto.roteiro.texto; desenharFrases(projeto.roteiro.frases); contar(); }
    }
  }
  desenharOpcoes();
  desenharGeracao(estado.geracao);
  trocarIcones(document);
})().catch((e) => avisar(e.message, { erro: true }));
