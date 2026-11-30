// Aba CONFIGURAÇÕES: edita o config.json sem abrir arquivos (só os campos
// permitidos em src/configuracoes.js). Chaves de API: só o status (ficam no .env).
import { api, esc, avisar, $, $$ } from '../app.js';

function campoHtml(c, categorias = []) {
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
  } else if (c.tipo === 'hora') {
    entrada = `<input type="time" ${attrs} value="${esc(c.valor ?? '')}" step="300">`;
  } else if (c.tipo === 'categorias') {
    const marcadas = new Set((c.valor ?? []).map(String));
    if (!categorias.length) {
      entrada = `<input ${attrs} value="${esc([...marcadas].join(', '))}" disabled>
        <small class="ajuda">Os nomes das categorias aparecem depois da primeira mineração com o feed da Shopee.</small>`;
    } else {
      const grupos = [...new Set(categorias.map((x) => x.grupo))];
      entrada = `<select multiple size="7" ${attrs}>${grupos.map((g) => `<optgroup label="${esc(g)}">${categorias.filter((x) => x.grupo === g)
        .map((x) => `<option value="${esc(x.id)}" ${marcadas.has(String(x.id)) ? 'selected' : ''}>${x.nivel === 1 ? `Tudo em ${esc(x.nome)}` : esc(x.nome)}</option>`).join('')}</optgroup>`).join('')}</select>
        <small class="ajuda">Segure Ctrl para escolher várias.</small>`;
    }
  } else if (c.tipo === 'lista' || c.tipo === 'lista_int') {
    entrada = `<input ${attrs} value="${esc((c.valor ?? []).join(', '))}" ${c.sugestoes ? `placeholder="${esc(c.sugestoes.join(', '))}"` : ''}>`;
  } else {
    entrada = `<input ${attrs} value="${esc(c.valor ?? '')}">`;
  }
  const larga = c.tipo === 'lista' || c.tipo === 'lista_int' || c.tipo === 'categorias' || c.inteira ? ' inteira' : '';
  return `<label class="campo-cfg${larga}" for="${id}"><span class="rotulo">${esc(c.rotulo)}</span>${entrada}${ajuda}</label>`;
}

const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

/** Estado da tarefa no Windows + últimas noites (o que rodou). */
function htmlAgenda(a) {
  if (!a) return '';
  const t = a.tarefa ?? {};
  const estado = t.existe
    ? `<p class="ok-texto">Agendada · próxima: <b>${esc(quando(t.proxima))}</b></p>`
    : '<p class="fraco">Não agendada. Ligue "Rodar sozinho toda noite" e clique em Salvar.</p>';
  const noites = (a.noites ?? []).map((n) => {
    const m = n.mineracao ?? {};
    const p = n.producao ?? {};
    const min = m.pulada ? 'mineração não rodou' : m.erro ? 'mineração com erro' : `${(m.resumo?.novos_feed ?? 0) + (m.resumo?.novos_releitura ?? 0)} novos · ${m.finalistas ?? 0} finalistas`;
    const prod = p.pulada ? 'produção não rodou' : p.erro ? 'produção com erro' : `${p.relatorio?.videos_gerados ?? 0} vídeo(s)`;
    return `<li><span>${esc(quando(n.inicio))}${n.teste ? ' · teste' : ''}</span><small class="fraco">${esc(min)} · ${esc(prod)}</small></li>`;
  }).join('');
  return `<div class="agenda-estado">${estado}${noites ? `<h3>Últimas noites</h3><ul class="lista-tempos">${noites}</ul>` : ''}</div>`;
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
  const [conf, desempenho, agenda] = await Promise.all([api('configuracoes'), api('desempenho').catch(() => null), api('agenda').catch(() => null)]);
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
          <div class="campos duas">${conf.campos.filter((c) => c.grupo === g).map((c) => campoHtml(c, conf.categorias)).join('')}</div>
          ${g === 'Agenda noturna' ? htmlAgenda(agenda) : ''}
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
      <div class="cartao" id="minhas-musicas">
        <h2>Minhas músicas</h2>
        <p class="fraco">Usadas quando a música de fundo é "Minhas músicas". Sem uma escolhida, cada versão sorteia uma do estilo do produto.
          Use só músicas que você pode usar (sem direitos autorais de terceiros).</p>
        <div class="biblioteca">
          ${conf.musicas.length ? conf.musicas.map((m) => `
            <div class="item" data-musica="${esc(m.arquivo)}">
              <span><strong>${esc(m.nome)}</strong><br><small class="fraco">${esc(m.arquivo)}</small></span>
              <audio src="/api/musicas/${encodeURIComponent(m.arquivo)}" controls preload="none" aria-label="Ouvir ${esc(m.nome)}"></audio>
              <select data-estilo aria-label="Estilo de ${esc(m.nome)}">
                <option value="">Sem estilo</option>
                ${conf.estilos_musica.map((e) => `<option value="${e.id}" ${m.estilo === e.id ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}
              </select>
              <button type="button" class="btn fantasma pequeno" data-remover-musica aria-label="Remover ${esc(m.nome)}">Remover</button>
            </div>`).join('') : '<p class="fraco">Nenhuma música ainda.</p>'}
        </div>
        <div class="campos duas" style="margin-top:12px">
          <label class="campo-cfg">Arquivo (mp3, wav, m4a, ogg, flac)
            <input type="file" id="mus-arquivo" accept=".mp3,.wav,.m4a,.aac,.ogg,.flac,audio/*"></label>
          <label class="campo-cfg">Nome
            <input type="text" id="mus-nome" maxlength="80" placeholder="Ex.: Acústico alegre 1"></label>
          <label class="campo-cfg">Estilo
            <select id="mus-estilo"><option value="">Sem estilo</option>
              ${conf.estilos_musica.map((e) => `<option value="${e.id}">${esc(e.nome)}</option>`).join('')}</select></label>
          <div class="campo-cfg" style="align-self:end"><button type="button" class="btn secundario" id="mus-enviar">Adicionar música</button></div>
        </div>
      </div>
    </form>
  `;

  const salvar = async () => {
    const mudancas = {};
    for (const el of $$('[data-caminho]', alvo)) {
      if (el.disabled) continue;
      mudancas[el.dataset.caminho] = el.dataset.tipo === 'bool' ? el.checked
        : el.dataset.tipo === 'categorias' ? [...el.selectedOptions].map((o) => o.value) : el.value;
    }
    const btn = $('#btn-salvar-cfg');
    btn.disabled = true;
    try {
      const r = await api('configuracoes', { metodo: 'PUT', corpo: mudancas });
      avisar(`Configurações salvas (${r.salvos} campos)`, 'ok');
      if (r.agenda) avisar(r.agenda.mensagem, r.agenda.ok ? 'ok' : 'erro', 9000);
      if (r.agenda) render(alvo);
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
  ligarMusicas(alvo);
}

/** Biblioteca "Minhas músicas": enviar, trocar o estilo e remover (grava na hora). */
function ligarMusicas(alvo) {
  $('#mus-enviar', alvo)?.addEventListener('click', async () => {
    const arq = $('#mus-arquivo', alvo).files?.[0];
    if (!arq) return avisar('Escolha um arquivo de música', 'aviso');
    const btn = $('#mus-enviar', alvo);
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    try {
      const q = new URLSearchParams({ arquivo: arq.name, nome: $('#mus-nome', alvo).value.trim(), estilo: $('#mus-estilo', alvo).value });
      await api(`musicas?${q}`, { metodo: 'POST', bruto: arq });
      avisar('Música adicionada', 'ok');
      render(alvo);
    } catch (e) {
      avisar(e.message, 'erro', 7000);
      btn.disabled = false;
      btn.textContent = 'Adicionar música';
    }
  });
  $$('#minhas-musicas [data-musica]', alvo).forEach((item) => {
    const arquivo = item.dataset.musica;
    $('[data-estilo]', item).addEventListener('change', async (e) => {
      try {
        await api(`musicas/${encodeURIComponent(arquivo)}`, { metodo: 'PUT', corpo: { estilo: e.target.value || null } });
        avisar('Estilo salvo', 'ok');
      } catch (err) {
        avisar(err.message, 'erro');
      }
    });
    $('[data-remover-musica]', item).addEventListener('click', async () => {
      if (!confirm(`Remover "${arquivo}" da biblioteca? O arquivo é apagado.`)) return;
      try {
        await api(`musicas/${encodeURIComponent(arquivo)}`, { metodo: 'DELETE' });
        avisar('Música removida', 'ok');
        render(alvo);
      } catch (err) {
        avisar(err.message, 'erro');
      }
    });
  });
}
