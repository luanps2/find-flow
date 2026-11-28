// Aba MINERAR: busca produtos na Shopee (ou os exemplos do Modo teste), mostra a pontuação e
// cria os produtos escolhidos no dia (foto + link de afiliado).
import { api, esc, avisar, $, $$ } from '../app.js';

let ultimaBusca = null; // { candidatos, selecionados, teste, avisos }

const brl = (v) => `R$ ${Number(v ?? 0).toFixed(2).replace('.', ',')}`;
const milhar = (n) => Number(n ?? 0).toLocaleString('pt-BR');

function htmlResultado(r) {
  if (!r) return '';
  if (!r.candidatos.length) {
    return `<div class="cartao vazio"><strong>Nenhum produto passou nos filtros</strong>
      Ajuste as palavras-chave ou os filtros em <a href="#configuracoes">Configurações</a>.</div>`;
  }
  const sel = new Set(r.selecionados);
  return `
    <div class="cartao">
      <div class="cabecalho-aba" style="margin-bottom:10px">
        <div><h2>${r.candidatos.length} candidato(s)${r.teste ? ' <span class="etiqueta">Modo teste</span>' : ''}</h2>
          <p class="fraco">Marcados: os escolhidos pela pontuação (rodízio entre as buscas, limite por categoria). O preço é só referência — nunca vai no vídeo.</p></div>
        <button class="btn grande" id="btn-criar-minerados">Criar <span id="qtd-sel">${sel.size}</span> produto(s)</button>
      </div>
      ${r.avisos.map((a) => `<div class="aviso-linha">⚠ ${esc(a)}</div>`).join('')}
      <div class="tabela-rolagem">
        <table class="tabela">
          <thead><tr><th></th><th>Pontos</th><th>Produto</th><th>Vendas</th><th>Nota</th><th>Comissão</th><th>Preço</th><th>Busca</th></tr></thead>
          <tbody>
            ${r.candidatos.map((c, i) => `
              <tr class="${sel.has(c.item_id) ? 'marcado' : ''}">
                <td><input type="checkbox" data-i="${i}" ${sel.has(c.item_id) ? 'checked' : ''} aria-label="Escolher ${esc(c.nome)}"></td>
                <td class="mono">${c.pontos.toFixed(1)}</td>
                <td class="nome-produto" title="${esc(c.nome)}">${esc(c.nome)}</td>
                <td class="mono">${milhar(c.vendas)}</td>
                <td class="mono">${c.nota ? c.nota.toFixed(1) : '–'}</td>
                <td class="mono">${brl(c.comissao_rs)} <span class="fraco">(${c.comissao_pct}%)</span></td>
                <td class="mono fraco">${brl(c.preco)}</td>
                <td class="fraco">${esc(c.origem)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

export async function render(alvo, ctx) {
  const conf = await api('configuracoes');
  const valor = (c) => conf.campos.find((x) => x.caminho === c)?.valor;
  const temChaves = conf.chaves.SHOPEE_APP_ID.configurada && conf.chaves.SHOPEE_APP_SECRET.configurada;
  const testePadrao = valor('modo_teste') || !temChaves;

  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Minerar produtos</h1>
        <p>Busca na Shopee Affiliate API, pontua (comissão × vendas × nota, bônus na faixa de preço) e cria os produtos no dia <strong>${esc(ctx.dia)}</strong>.
        ${temChaves ? '' : '<br><span class="aviso-texto">Sem as chaves da Shopee no .env — só dá para buscar no Modo teste (produtos de exemplo).</span>'}</p></div>
    </div>
    <form id="form-minerar" class="cartao" style="margin-bottom:16px">
      <div class="campos minerar-campos">
        <label><span class="rotulo">Palavras-chave (vírgula)</span>
          <input name="palavras" value="${esc((valor('mineracao.palavras_chave') ?? []).join(', '))}"></label>
        <label><span class="rotulo">Quantidade</span>
          <input name="quantidade" type="number" min="1" max="50" value="${esc(valor('mineracao.quantidade') ?? 10)}"></label>
        <label class="check" style="align-self:end"><input type="checkbox" name="teste" ${testePadrao ? 'checked' : ''} ${temChaves ? '' : 'disabled'}> Modo teste</label>
        <button class="btn" type="submit" id="btn-buscar" style="align-self:end">Buscar</button>
      </div>
    </form>
    <div id="resultado-minerar">${htmlResultado(ultimaBusca)}</div>
    <div id="criados-minerar"></div>
  `;

  const ligarResultado = () => {
    $$('#resultado-minerar input[type=checkbox]').forEach((chk) => chk.addEventListener('change', () => {
      chk.closest('tr').classList.toggle('marcado', chk.checked);
      $('#qtd-sel').textContent = $$('#resultado-minerar input[type=checkbox]:checked').length;
    }));
    $('#btn-criar-minerados')?.addEventListener('click', async (ev) => {
      const escolhidas = $$('#resultado-minerar input[type=checkbox]:checked').map((c) => ultimaBusca.candidatos[Number(c.dataset.i)]);
      if (!escolhidas.length) {
        avisar('Marque pelo menos um produto.', 'aviso');
        return;
      }
      ev.target.disabled = true;
      ev.target.textContent = 'Criando (fotos e links)…';
      try {
        const r = await api(`dia/${ctx.dia}/minerar/criar`, { metodo: 'POST', corpo: { ofertas: escolhidas, teste: ultimaBusca.teste } });
        $('#criados-minerar').innerHTML = `
          <div class="cartao" style="margin-top:16px">
            <h2>${r.criados.length} produto(s) criado(s)</h2>
            ${r.criados.length ? `<ul>${r.criados.map((c) => `<li class="mono">${esc(c)}</li>`).join('')}</ul>` : ''}
            ${r.repetidos.length ? `<p class="fraco">Ignorados (já existiam): ${r.repetidos.map(esc).join('; ')}</p>` : ''}
            ${r.falhas.length ? `<p class="aviso-texto">${r.falhas.map(esc).join('<br>')}</p>` : ''}
            <p>Próximo passo: <a href="#hoje">Produzir o dia</a> (faz roteiros, imagens e vídeos) ou <a href="#roteiros">gerar só os roteiros</a>.</p>
          </div>`;
        avisar(`${r.criados.length} produto(s) criado(s)`, r.criados.length ? 'ok' : 'aviso');
        ultimaBusca = null;
        $('#resultado-minerar').innerHTML = '';
      } catch (e) {
        avisar(e.message, 'erro', 7000);
        ev.target.disabled = false;
        ev.target.textContent = 'Criar produtos';
      }
    });
  };
  ligarResultado();

  $('#form-minerar').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const btn = $('#btn-buscar');
    btn.disabled = true;
    btn.textContent = 'Buscando…';
    try {
      ultimaBusca = await api(`dia/${ctx.dia}/minerar/buscar`, {
        metodo: 'POST',
        corpo: { palavras: f.get('palavras'), quantidade: f.get('quantidade'), teste: f.get('teste') === 'on' || !temChaves },
      });
      $('#resultado-minerar').innerHTML = htmlResultado(ultimaBusca);
      $('#criados-minerar').innerHTML = '';
      ligarResultado();
    } catch (e) {
      avisar(e.message, 'erro', 8000);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Buscar';
    }
  });
}
