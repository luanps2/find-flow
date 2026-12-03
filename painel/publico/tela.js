// Tela principal do FindFlow (versão 1.0): links → lista → produzir → pronto. Linguagem simples, nada técnico.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function api(caminho, { metodo = 'GET', corpo } = {}) {
  const r = await fetch(`/api/tela/${caminho}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', 'x-painel': '1' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || 'Algo deu errado. Tente de novo.');
  return j;
}

let toastTempo;
function avisar(texto) {
  const t = $('#toast');
  t.textContent = texto;
  t.hidden = false;
  clearTimeout(toastTempo);
  toastTempo = setTimeout(() => { t.hidden = true; }, 4000);
}

const reais = (v) => (v ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '');
const minutos = (m) => (m < 2 ? 'cerca de 1 minuto' : m < 60 ? `cerca de ${m} minutos` : `cerca de ${Math.round((m / 60) * 10) / 10} horas`.replace('.', ','));

function linhaItem(it, produzindo) {
  const travado = it.estado === 'produzindo' || it.estado === 'pronto' || produzindo;
  const detalhe = [reais(it.preco), it.temVideo ? 'vídeo do vendedor recebido' : 'sem vídeo do vendedor'].filter(Boolean).join(' — ');
  let estado = '';
  if (it.estado === 'produzindo') estado = `<p class="estado">${esc(it.etapa || 'Produzindo')}</p>`;
  if (it.estado === 'pronto') estado = '<p class="estado pronto">Pronto</p>';
  if (it.estado === 'erro') estado = `<p class="estado erro">${esc(it.erro)}</p>`;
  const resultado = it.estado === 'pronto' ? `
    <div class="resultado">
      ${it.capa ? `<img src="${it.capa}" alt="Capa do vídeo de ${esc(it.nome)}">` : ''}
      <div class="botoes">
        <button class="botao pequeno" data-abrir="${it.id}" type="button">Abrir pasta</button>
        ${it.temPost ? `<button class="botao pequeno" data-post="${it.id}" type="button">Copiar post</button>` : ''}
      </div>
    </div>` : '';
  return `
    <li class="item" data-id="${it.id}">
      ${it.foto ? `<img class="foto" src="${esc(it.foto)}" alt="" loading="lazy">` : '<div class="foto" aria-hidden="true"></div>'}
      <div>
        <div class="nome">${esc(it.nome)}</div>
        <div class="detalhe">${esc(detalhe)}</div>
        ${estado}
      </div>
      <div class="lado">
        <div class="modo" role="group" aria-label="Como fazer o vídeo de ${esc(it.nome)}">
          <button type="button" data-modo="vendedor" aria-pressed="${it.modo === 'vendedor'}" ${travado || !it.temVideo ? 'disabled' : ''}
            title="${it.temVideo ? 'Usa o vídeo do anúncio' : 'Envie o vídeo do vendedor pela extensão na página do produto'}">Vídeo do vendedor</button>
          <button type="button" data-modo="ia" aria-pressed="${it.modo === 'ia'}" ${travado ? 'disabled' : ''}>Com IA</button>
        </div>
        <button class="icone remover" data-remover="${it.id}" type="button" aria-label="Remover ${esc(it.nome)}" title="Remover" ${travado ? 'disabled' : ''}>✕</button>
      </div>
      ${it.estado === 'produzindo' ? `<div class="progresso" aria-hidden="true"><span style="width:${Math.round((it.progresso || 0.05) * 100)}%"></span></div>` : ''}
      ${resultado}
    </li>`;
}

let ultimo = '';
async function atualizar() {
  let e;
  try { e = await api('estado'); } catch { return; }
  const chave = JSON.stringify(e);
  if (chave === ultimo) return;
  ultimo = chave;
  $('#lista').innerHTML = e.itens.map((it) => linhaItem(it, e.produzindo)).join('');
  $('#vazio').hidden = e.itens.length > 0;
  const aFazer = e.itens.filter((x) => x.estado === 'na_fila' || x.estado === 'erro').length;
  const prontos = e.itens.filter((x) => x.estado === 'pronto').length;
  $('#produzir').disabled = e.produzindo || !aFazer;
  $('#produzir').textContent = e.produzindo ? 'Produzindo…' : '▶ Produzir vídeos';
  $('#resumo').textContent = e.produzindo
    ? 'Pode deixar esta janela aberta; o progresso aparece em cada produto.'
    : aFazer ? `${aFazer} produto${aFazer > 1 ? 's' : ''} para produzir, ${minutos(e.minutos)}.` : prontos ? `${prontos} vídeo${prontos > 1 ? 's' : ''} pronto${prontos > 1 ? 's' : ''}.` : '';
}

$('#adicionar').addEventListener('click', async () => {
  const b = $('#adicionar');
  const erro = $('#erro-links');
  erro.hidden = true;
  b.disabled = true;
  b.textContent = 'Buscando os produtos…';
  try {
    const r = await api('links', { metodo: 'POST', corpo: { texto: $('#links').value } });
    $('#links').value = '';
    if (r.erros.length) { erro.textContent = `${r.erros.length} link(s) não deram certo: ${r.erros[0]}`; erro.hidden = false; }
    if (r.adicionados) avisar(`${r.adicionados} produto${r.adicionados > 1 ? 's' : ''} na lista.`);
  } catch (e) {
    erro.textContent = e.message;
    erro.hidden = false;
  } finally {
    b.disabled = false;
    b.textContent = 'Adicionar à lista';
    atualizar();
  }
});

$('#mineracao').addEventListener('click', async () => {
  try {
    const r = await api('mineracao', { metodo: 'POST' });
    avisar(r.adicionados ? `${r.adicionados} produto${r.adicionados > 1 ? 's' : ''} da mineração na lista.` : 'Os produtos da mineração já estão na lista.');
  } catch (e) { avisar(e.message); }
  atualizar();
});

$('#lista').addEventListener('click', async (ev) => {
  const alvo = ev.target.closest('button');
  if (!alvo || alvo.disabled) return;
  const id = alvo.closest('.item')?.dataset.id;
  try {
    if (alvo.dataset.modo) await api(`item/${id}/modo`, { metodo: 'POST', corpo: { modo: alvo.dataset.modo } });
    if (alvo.dataset.remover) await api(`item/${id}`, { metodo: 'DELETE' });
    if (alvo.dataset.abrir) await api(`item/${id}/abrir`, { metodo: 'POST' });
    if (alvo.dataset.post) {
      const { texto } = await api(`item/${id}/post`);
      await navigator.clipboard.writeText(texto);
      alvo.textContent = 'Copiado ✓';
      avisar('Post copiado. Cole no app junto com o vídeo.');
      setTimeout(() => { alvo.textContent = 'Copiar post'; }, 2000);
    }
  } catch (e) { avisar(e.message); }
  atualizar();
});

$('#produzir').addEventListener('click', async () => {
  try {
    await api('produzir', { metodo: 'POST' });
    avisar('Produção começou.');
  } catch (e) { avisar(e.message); }
  atualizar();
});
document.addEventListener('keydown', (ev) => { if (ev.ctrlKey && ev.key === 'Enter' && !$('#produzir').disabled) $('#produzir').click(); });

// ---------- configurações ----------
const gaveta = $('#gaveta');
let devolverFoco = null;
async function abrirAjustes() {
  devolverFoco = document.activeElement;
  const a = await api('ajustes');
  $('#voz').innerHTML = a.vozes.map((v) => `<option value="${v.id}" ${v.id === a.voz ? 'selected' : ''}>${esc(v.nome)}</option>`).join('');
  $('#noite').checked = a.noite;
  $('#premium').checked = a.premium;
  $('#codigo').textContent = a.codigoExtensao;
  gaveta.hidden = false;
  $('#voz').focus();
}
function fecharAjustes() { gaveta.hidden = true; devolverFoco?.focus(); }
async function salvar(corpo) {
  const erro = $('#erro-ajustes');
  erro.hidden = true;
  try {
    const r = await api('ajustes', { metodo: 'POST', corpo });
    if (r.aviso) { erro.textContent = r.aviso; erro.hidden = false; } else avisar('Configuração salva.');
  } catch (e) { erro.textContent = e.message; erro.hidden = false; }
}
$('#abrir-ajustes').addEventListener('click', abrirAjustes);
$('#fechar-ajustes').addEventListener('click', fecharAjustes);
$('#fechar-fundo').addEventListener('click', fecharAjustes);
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !gaveta.hidden) fecharAjustes(); });
$('#voz').addEventListener('change', (ev) => salvar({ voz: ev.target.value }));
$('#noite').addEventListener('change', (ev) => salvar({ noite: ev.target.checked }));
$('#premium').addEventListener('change', (ev) => salvar({ premium: ev.target.checked }));
$('#copiar-codigo').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('#codigo').textContent);
  avisar('Código copiado. Cole nas opções da extensão.');
});

atualizar();
setInterval(atualizar, 2500);
