// Tela Configurações: voz, busca e produção à noite (agendador do Windows) e modo premium. Salva na hora.
import { montarMoldura } from './moldura.js';
import { $, api, esc, avisar } from './comum.js';

montarMoldura();

function desenhar(a) {
  $('#voz').innerHTML = a.vozes.map((v) => `<option value="${esc(v.id)}"${v.id === a.voz ? ' selected' : ''}>${esc(v.nome)}</option>`).join('');
  $('#buscar-noite').checked = a.buscar_noite;
  $('#produzir-noite').checked = a.produzir_noite;
  $('#premium').checked = a.premium;
  $('#txt-buscar').textContent = `Toda noite às ${a.hora_noite} o FindFlow busca lançamentos das lojas oficiais sozinho. O computador precisa ficar ligado.`;
}

async function salvar(corpo) {
  $('#erro').hidden = true;
  try {
    const r = await api('ajustes', { metodo: 'POST', corpo });
    desenhar(r);
    if (r.aviso) { $('#erro').textContent = r.aviso; $('#erro').hidden = false; } else avisar('Salvo.');
  } catch (e) { $('#erro').textContent = e.message; $('#erro').hidden = false; }
}

$('#voz').addEventListener('change', (e) => salvar({ voz: e.target.value }));
$('#buscar-noite').addEventListener('change', (e) => salvar({ buscar_noite: e.target.checked }));
$('#produzir-noite').addEventListener('change', (e) => salvar({ produzir_noite: e.target.checked }));
$('#premium').addEventListener('change', (e) => salvar({ premium: e.target.checked }));
api('ajustes').then(desenhar).catch((e) => avisar(e.message, { erro: true }));
