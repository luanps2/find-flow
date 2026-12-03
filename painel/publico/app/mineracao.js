// Tela Mineração: última busca (números reais), buscar agora com progresso, agendamento e os produtos ignorados.
import { montarMoldura } from './moldura.js';
import { $, api, esc, icone, avisar, ouvir, juntar, quando, hora, numero } from './comum.js';

montarMoldura();

const kpi = (ic, rotulo, valor, rodape) => `<div class="cartao kpi"><div class="kpi-rotulo">${icone(ic, 16)}${rotulo}</div><div class="kpi-valor num">${valor}</div><div class="kpi-rodape">${rodape}</div></div>`;

function desenharBusca(e) {
  const rodando = !!e?.rodando;
  $('#busca-andamento').hidden = !rodando;
  $('#buscar').disabled = rodando;
  if (rodando) {
    $('#busca-texto').textContent = e.texto || 'Buscando novidades';
    $('#busca-pct').textContent = `${Math.round((e.progresso ?? 0) * 100)}% · até ${hora(e.prazo)}`;
    $('#busca-barra').style.width = `${Math.max(2, Math.round((e.progresso ?? 0) * 100))}%`;
  }
  $('#erro').hidden = !e?.erro;
  if (e?.erro) $('#erro').textContent = `${e.erro} Tente de novo.`;
}

async function carregar() {
  const [m, aj] = await Promise.all([api('mineracao'), api('ajustes')]);
  const r = m.busca.resumo;
  $('#resumo').innerHTML = m.busca.em ? [
    kpi('store', 'Lojas oficiais lidas', numero(r?.lojas), r?.lojas_completas != null ? `${numero(r.lojas_completas)} lidas por inteiro` : ''),
    kpi('scan-search', 'Produtos conferidos', numero(r?.lidos), `${numero(r?.aprovados)} passaram nos filtros`),
    kpi('star', 'Na vitrine', numero(m.busca.total), `${(r?.novos_feed ?? 0) + (r?.novos_releitura ?? 0)} lançamentos novos · ${quando(m.busca.em)}`),
  ].join('') : `<div class="vazio-estado" style="grid-column:1/-1">${icone('scan-search', 32)}<b>Nenhuma busca ainda</b><span>Clique em "Buscar novidades agora".</span></div>`;
  $('#agenda').textContent = aj.buscar_noite
    ? `Ligada: toda noite às ${aj.hora_noite} o FindFlow busca novidades sozinho${aj.produzir_noite ? ' e depois produz os vídeos' : ''}. O computador precisa ficar ligado.`
    : 'Desligada: a busca só roda quando você clica em "Buscar novidades agora". Para buscar sozinho toda noite, ligue nas Configurações.';
  $('#n-ign').textContent = m.ignorados.length ? String(m.ignorados.length) : '';
  $('#ignorados').innerHTML = m.ignorados.length
    ? m.ignorados.slice(0, 50).map((x) => `<li><span title="${esc(x.nome ?? '')}" class="ign-nome">${esc(x.nome ?? `Produto ${x.item_id}`)}</span><span class="valor">${x.em ? quando(x.em) : ''}</span><button class="botao pequeno" type="button" data-voltar="${esc(x.item_id)}">${icone('eye', 16)}Voltar para a vitrine</button></li>`).join('')
    : '<li class="texto-2">Nenhum produto ignorado. No Início, o botão com o olho cortado tira um produto da vitrine.</li>';
  desenharBusca(m.estado);
}

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button');
  if (!b || b.disabled) return;
  try {
    if (b.id === 'buscar') desenharBusca(await api('busca', { metodo: 'POST' }));
    if (b.dataset.voltar) { await api(`vitrine/${b.dataset.voltar}/voltar`, { metodo: 'POST' }); avisar('O produto voltou para a vitrine.'); carregar(); }
  } catch (e) { avisar(e.message, { erro: true }); }
});
ouvir('busca', (e) => { desenharBusca(e); if (!e?.rodando) carregar(); });
ouvir('vitrine', juntar(carregar, 800));
setInterval(async () => { if (!$('#busca-andamento').hidden) desenharBusca(await api('busca').catch(() => null)); }, 5000);
carregar().catch((e) => avisar(e.message, { erro: true }));
