// Aba HOJE: cards do dia + lista de produtos com etapa e o que falta.
import { api, esc, classeEtapa } from '../app.js';

let alvoAtual = null;

function rotuloFalta(f) {
  return { fotos: 'fotos', modelo: 'modelo', clipe: 'clipe', roteiro: 'roteiro' }[f] ?? f;
}

export async function render(alvo, ctx) {
  alvoAtual = alvo;
  const d = await api(`dia/${ctx.dia}`);
  const c = d.cards;
  const dataBonita = new Date(`${ctx.dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  alvo.innerHTML = `
    <div class="cabecalho-aba">
      <div><h1>Hoje</h1><p>${esc(dataBonita)}</p></div>
      <div class="grupo-btn">
        <a class="btn secundario" href="#novos">+ Novos produtos</a>
        <a class="btn" href="#montagem">Montar vídeos</a>
      </div>
    </div>
    <div class="grade cards">
      <div class="cartao numero"><strong>${c.produtos}</strong><span>produtos do dia</span></div>
      <div class="cartao numero ok"><strong>${c.videos}</strong><span>vídeos prontos</span></div>
      <div class="cartao numero aviso"><strong>${c.pendentes}</strong><span>pendentes</span></div>
      <div class="cartao numero erro"><strong>${c.erros}</strong><span>com erro</span></div>
      <div class="cartao numero info"><strong>${c.postados}</strong><span>postados</span></div>
    </div>
    ${d.produtos.length === 0 ? `
      <div class="cartao vazio">
        <strong>Nenhum produto neste dia</strong>
        Comece cadastrando os produtos em <a href="#novos">Novos produtos</a>.
      </div>` : `
      <div class="lista">
        ${d.produtos.map((p) => `
          <div class="linha-produto">
            <div class="num">${esc(p.numero)}</div>
            <div>
              <div class="nome">${esc(p.nome)}</div>
              <div class="detalhes">
                ${p.falta.map((f) => `<span class="etiqueta falta" title="Falta ${esc(rotuloFalta(f))}">falta ${esc(rotuloFalta(f))}</span>`).join('')}
                ${p.material.fotos ? `<span class="etiqueta tem">${p.material.fotos} foto(s)</span>` : ''}
                ${p.versoes.length ? `<span class="etiqueta">${p.versoes.length} versão(ões)</span>` : ''}
                ${p.prontos.length ? `<span class="etiqueta tem">${p.prontos.length} vídeo(s)</span>` : ''}
                ${p.postados.length ? `<span class="etiqueta tem">${p.postados.length} postado(s)</span>` : ''}
              </div>
              ${p.erro ? `<div class="erro-texto">${esc(p.erro.split('\n')[0]).slice(0, 220)}</div>` : ''}
            </div>
            <span class="etapa ${classeEtapa(p.rotulo)}">${esc(p.rotulo)}</span>
          </div>`).join('')}
      </div>`}
  `;
}

export function aoMudar(ctx) {
  if (alvoAtual && ctx.aba === 'hoje') render(alvoAtual, ctx);
}
