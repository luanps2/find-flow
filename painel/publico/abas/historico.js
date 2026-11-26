// Aba HISTÓRICO: vídeos feitos e postados por dia; clicar abre o dia na aba Hoje.
import { api, esc, $$ } from '../app.js';

export async function render(alvo, ctx) {
  const dias = await api('dias');
  const total = dias.reduce((s, d) => ({ videos: s.videos + d.videos, postados: s.postados + d.postados }), { videos: 0, postados: 0 });
  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Histórico</h1><p>${dias.length} dia(s) · ${total.videos} vídeo(s) feitos · ${total.postados} postado(s)</p></div>
      <p class="fraco">Use o seletor de data no topo para abrir qualquer dia.</p>
    </div>
    ${dias.length === 0 ? '<div class="cartao vazio"><strong>Ainda não há dias registrados</strong></div>' : `
    <div class="cartao" style="padding:0;overflow:auto">
      <table>
        <thead><tr><th>Dia</th><th>Produtos</th><th>Vídeos feitos</th><th>Postados</th><th>Com erro</th><th></th></tr></thead>
        <tbody>
          ${dias.map((d) => `
            <tr class="clicavel" data-dia="${esc(d.dia)}" tabindex="0">
              <td><strong>${esc(new Date(`${d.dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }))}</strong>
                ${d.dia === ctx.dia ? '<span class="etiqueta tem" style="margin-left:6px">selecionado</span>' : ''}</td>
              <td>${d.produtos}</td>
              <td>${d.videos}</td>
              <td>${d.postados}${d.videos ? ` <span class="fraco">(${Math.round((d.postados / d.videos) * 100)}%)</span>` : ''}</td>
              <td>${d.erros ? `<span style="color:var(--erro)">${d.erros}</span>` : '0'}</td>
              <td><div class="grupo-btn">
                <button class="btn fantasma pequeno" data-ir="hoje">Abrir</button>
                <button class="btn fantasma pequeno" data-ir="postar">Vídeos</button></div></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`}
  `;
  $$('tr[data-dia]', alvo).forEach((tr) => {
    const abrir = (aba) => ctx.irPara(aba, tr.dataset.dia);
    tr.addEventListener('click', (e) => abrir(e.target.closest('[data-ir]')?.dataset.ir ?? 'hoje'));
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') abrir('hoje'); });
  });
}
