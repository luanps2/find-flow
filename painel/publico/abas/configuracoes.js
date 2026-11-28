// Aba CONFIGURAÇÕES: edita o config.json sem abrir arquivos (só os campos
// permitidos em src/configuracoes.js). Chaves de API: só o status (ficam no .env).
import { api, esc, avisar, $, $$ } from '../app.js';

function campoHtml(c) {
  const id = `cfg-${c.caminho.replace(/\./g, '-')}`;
  const ajuda = c.ajuda ? `<small class="ajuda">${esc(c.ajuda)}</small>` : '';
  const attrs = `id="${id}" data-caminho="${esc(c.caminho)}" data-tipo="${c.tipo}"`;
  if (c.tipo === 'bool') {
    return `<label class="check campo-cfg inteira"><input type="checkbox" ${attrs} ${c.valor ? 'checked' : ''}> ${esc(c.rotulo)} ${ajuda}</label>`;
  }
  let entrada;
  if (c.tipo === 'opcao') {
    entrada = `<select ${attrs}>${c.opcoes.map((o) => `<option value="${esc(o)}" ${o === c.valor ? 'selected' : ''}>${esc(c.rotulos?.[o] ?? o)}</option>`).join('')}</select>`;
  } else if (c.tipo === 'int' || c.tipo === 'num') {
    const passo = c.passo ?? (c.tipo === 'int' ? 1 : 'any');
    entrada = `<input type="number" ${attrs} value="${esc(c.valor)}" step="${passo}" ${c.min != null ? `min="${c.min}"` : ''} ${c.max != null ? `max="${c.max}"` : ''}>`;
  } else if (c.tipo === 'lista' || c.tipo === 'lista_int') {
    entrada = `<input ${attrs} value="${esc((c.valor ?? []).join(', '))}" ${c.sugestoes ? `placeholder="${esc(c.sugestoes.join(', '))}"` : ''}>`;
  } else {
    entrada = `<input ${attrs} value="${esc(c.valor ?? '')}">`;
  }
  const larga = c.tipo === 'lista' || c.tipo === 'lista_int' || c.inteira ? ' inteira' : '';
  return `<label class="campo-cfg${larga}" for="${id}"><span class="rotulo">${esc(c.rotulo)}</span>${entrada}${ajuda}</label>`;
}

const seg = (s) => (s == null ? '—' : s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);

function htmlDesempenho(d) {
  const m = d.medias;
  const linha = (rotulo, x) => `<li><span>${rotulo}</span><b>${seg(x?.media_seg)}</b><small class="fraco">${x?.n ? `${x.n} medição(ões)` : 'ainda sem medição'}</small></li>`;
  return `
    <div class="cartao">
      <h2>Desempenho do PC</h2>
      <ul class="lista-tempos">
        ${linha('Cada imagem', m.imagem)}
        ${linha('Cada clipe', m.video)}
        ${linha('Montar cada vídeo', m.montagem)}
      </ul>
      <p class="destaque-noite">Cabem cerca de <b>${d.noite.produtos} produtos</b> numa noite de ${d.horas} h
        <small class="fraco">(~${seg(d.noite.segundos_por_produto)} por produto${d.noite.medido ? '' : ', estimativa inicial'})</small></p>
    </div>`;
}

export async function render(alvo) {
  const [conf, desempenho] = await Promise.all([api('configuracoes'), api('desempenho').catch(() => null)]);
  const grupos = [...new Set(conf.campos.map((c) => c.grupo))];

  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Configurações</h1><p>Gravadas no <span class="mono">config.json</span>. Valem para a próxima produção ou montagem.</p></div>
      <button class="btn grande" id="btn-salvar-cfg">Salvar</button>
    </div>
    <form id="form-cfg" class="grade duas" style="align-items:start">
      ${grupos.map((g) => `
        <div class="cartao">
          <h2>${esc(g)}</h2>
          <div class="campos duas">${conf.campos.filter((c) => c.grupo === g).map(campoHtml).join('')}</div>
        </div>`).join('')}
      ${desempenho ? htmlDesempenho(desempenho) : ''}
      <div class="cartao">
        <h2>Chaves de API</h2>
        <p class="fraco">Ficam só no arquivo <span class="mono">.env</span> da pasta do projeto (nunca no git). Use o
          <span class="mono">.env.exemplo</span> como modelo. Não precisa reiniciar: o painel relê o .env sozinho.</p>
        <ul class="lista-chaves">
          ${Object.entries(conf.chaves).map(([k, v]) => `
            <li><span class="${v.configurada ? 'ok-texto' : 'aviso-texto'}">${v.configurada ? '✔ configurada' : '✖ faltando'}</span>
              <span class="mono">${esc(k)}</span> <small class="fraco">${esc(v.descricao)}</small></li>`).join('')}
        </ul>
      </div>
      <div class="cartao">
        <h2>Músicas</h2>
        <p class="fraco">Pasta <span class="mono">${esc(conf.pasta_musicas)}</span> — cada versão sorteia uma diferente.</p>
        ${conf.musicas.length ? `<ul class="lista-musicas">${conf.musicas.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`
          : '<p class="aviso-texto">Nenhuma música na pasta: os vídeos saem só com a narração.</p>'}
      </div>
      <div class="cartao">
        <h2>Agendamento (vídeos prontos de manhã)</h2>
        <p class="fraco">No PowerShell, na pasta do projeto:</p>
        <pre class="mono bloco-cmd">powershell -ExecutionPolicy Bypass -File scripts\\agendar.ps1 -Hora 03:00</pre>
        <p class="fraco">Remover: <span class="mono">scripts\\desagendar.ps1</span>. Detalhes no README (passo "Agendar").</p>
      </div>
    </form>
  `;

  const salvar = async () => {
    const mudancas = {};
    for (const el of $$('[data-caminho]', alvo)) {
      mudancas[el.dataset.caminho] = el.dataset.tipo === 'bool' ? el.checked : el.value;
    }
    const btn = $('#btn-salvar-cfg');
    btn.disabled = true;
    try {
      const r = await api('configuracoes', { metodo: 'PUT', corpo: mudancas });
      avisar(`Configurações salvas (${r.salvos} campos)`, 'ok');
    } catch (e) {
      avisar(e.message, 'erro', 9000);
    } finally {
      btn.disabled = false;
    }
  };
  $('#btn-salvar-cfg').addEventListener('click', salvar);
  $('#form-cfg').addEventListener('submit', (e) => {
    e.preventDefault();
    salvar();
  });
}
