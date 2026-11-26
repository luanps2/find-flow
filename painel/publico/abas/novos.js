// Aba NOVOS PRODUTOS: formulário + colar várias linhas (mesma lógica do novo.js).
import { api, esc, avisar, $ } from '../app.js';

export async function render(alvo, ctx) {
  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Novos produtos</h1><p>Os produtos são criados no dia <strong>${esc(ctx.dia)}</strong> (mude no topo).</p></div>
    </div>
    <form id="form-novos" class="grade duas">
      <div class="cartao">
        <h2>Um produto</h2>
        <div class="campos duas">
          <label class="inteira"><span class="rotulo">Nome *</span><input name="nome" placeholder="Mini Liquidificador Portátil USB" autocomplete="off"></label>
          <label><span class="rotulo">Preço (só registro, não vai no vídeo)</span><input name="preco" placeholder="R$ 59,90"></label>
          <label><span class="rotulo">Link de afiliado</span><input name="link" type="url" placeholder="https://s.shopee.com.br/..."></label>
          <label class="inteira"><span class="rotulo">Observações (ajudam o roteiro: diferenciais, vendas, nota)</span>
            <textarea name="observacoes" rows="3" placeholder="6 lâminas, recarrega no USB, +10 mil vendidos, nota 4.8"></textarea></label>
        </div>
      </div>
      <div class="cartao">
        <h2>Vários de uma vez</h2>
        <label><span class="rotulo">Uma linha por produto: <span class="mono">nome | preço | link | observações</span></span>
          <textarea name="texto" rows="9" class="mono" placeholder="Mini Liquidificador | R$ 59,90 | https://s.shopee.com.br/XXXX | 6 lâminas, USB
Organizador de Gaveta Kit 6 | R$ 24,90 | https://s.shopee.com.br/YYYY"></textarea></label>
      </div>
      <div class="inteira" style="grid-column: 1 / -1">
        <button class="btn grande" type="submit" id="btn-criar">Criar produtos</button>
      </div>
    </form>
    <div id="resultado-novos" style="margin-top:16px"></div>
  `;

  $('#form-novos').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const corpo = Object.fromEntries(f.entries());
    if (!corpo.nome?.trim() && !corpo.texto?.trim()) {
      avisar('Preencha o nome ou cole as linhas dos produtos.', 'aviso');
      return;
    }
    const btn = $('#btn-criar');
    btn.disabled = true;
    try {
      const r = await api(`dia/${ctx.dia}/produtos`, { metodo: 'POST', corpo });
      $('#resultado-novos').innerHTML = `
        <div class="cartao">
          <h2>${r.criados.length} produto(s) criado(s)</h2>
          ${r.criados.length ? `<ul>${r.criados.map((c) => `<li class="mono">${esc(c)}</li>`).join('')}</ul>` : ''}
          ${r.repetidos.length ? `<p class="fraco">Ignorados (já existiam): ${r.repetidos.map(esc).join('; ')}</p>` : ''}
          ${r.avisos?.length ? `<p class="fraco">Avisos: ${r.avisos.map(esc).join('; ')}</p>` : ''}
          <p>Próximo passo: <a href="#roteiros">gerar os roteiros</a>.</p>
        </div>`;
      avisar(`${r.criados.length} produto(s) criado(s)`, r.criados.length ? 'ok' : 'aviso');
      if (r.criados.length) ev.target.reset();
    } catch (e) {
      avisar(e.message, 'erro', 6000);
    } finally {
      btn.disabled = false;
    }
  });
}
