// Moldura comum: barra lateral (desktop), barra do topo + navegação inferior (celular), troca FindFlow | ShoVideo e tema.
// Uso: <body data-app="findflow|shovideo" data-pagina="inicio|painel|...">  +  <div id="moldura"><main>…</main></div>
(function () {
  // ---- tema: ?tema= (prints) > escolha salva > sistema ----
  var raiz = document.documentElement;
  var q = new URLSearchParams(location.search).get('tema');
  var salvo = null;
  try { salvo = localStorage.getItem('ff-tema'); } catch (e) { /* sem armazenamento: segue o sistema */ }
  var tema = q || salvo;
  if (tema === 'claro' || tema === 'escuro') raiz.dataset.tema = tema;
  function temaAtual() {
    return raiz.dataset.tema || (matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro');
  }
  function alternarTema() {
    var novo = temaAtual() === 'escuro' ? 'claro' : 'escuro';
    raiz.dataset.tema = novo;
    try { localStorage.setItem('ff-tema', novo); } catch (e) { /* ok */ }
    desenharBotoesTema();
  }
  function desenharBotoesTema() {
    document.querySelectorAll('[data-tema-botao]').forEach(function (b) {
      var escuro = temaAtual() === 'escuro';
      b.innerHTML = window.icone(escuro ? 'sun' : 'moon') + (b.dataset.temaBotao === 'texto' ? '<span>' + (escuro ? 'Tema claro' : 'Tema escuro') + '</span>' : '');
      b.setAttribute('aria-label', escuro ? 'Usar tema claro' : 'Usar tema escuro');
      b.title = b.getAttribute('aria-label');
    });
  }

  var MENUS = {
    findflow: [
      ['inicio', 'Início', 'house', 'inicio.html'],
      ['painel', 'Painel', 'layout-dashboard', 'painel.html'],
      ['produzir', 'Produzir', 'clapperboard', 'produzir.html', '3'],
      ['videos', 'Meus vídeos', 'film', 'meus-videos.html'],
      ['mineracao', 'Mineração', 'pickaxe', '#'],
      ['config', 'Configurações', 'settings', '#'],
    ],
    shovideo: [
      ['novo', 'Novo vídeo', 'plus', 'shovideo.html'],
      ['videos', 'Meus vídeos', 'film', 'shovideo-videos.html'],
      ['config', 'Ajustes', 'settings', '#'],
    ],
  };
  // no celular a navegação de baixo tem no máximo 5 itens
  var INFERIOR = { findflow: ['inicio', 'painel', 'produzir', 'videos', 'config'], shovideo: ['novo', 'videos', 'config'] };

  function trocaApp(app) {
    return '<nav class="troca-app" aria-label="Trocar de app">' +
      '<a href="inicio.html" aria-current="' + (app === 'findflow') + '">FindFlow</a>' +
      '<a href="shovideo.html" aria-current="' + (app === 'shovideo') + '">ShoVideo</a></nav>';
  }

  function montar() {
    var app = document.body.dataset.app || 'findflow';
    var pagina = document.body.dataset.pagina;
    var menu = MENUS[app];
    var moldura = document.getElementById('moldura');
    var principal = moldura.innerHTML;
    var nav = menu.map(function (m) {
      return '<a href="' + m[3] + '"' + (m[0] === pagina ? ' aria-current="page"' : '') + '>' + window.icone(m[2]) + '<span>' + m[1] + '</span>' + (m[4] ? '<span class="contador">' + m[4] + '</span>' : '') + '</a>';
    }).join('');
    var inferior = menu.filter(function (m) { return INFERIOR[app].indexOf(m[0]) >= 0; }).map(function (m) {
      return '<a href="' + m[3] + '"' + (m[0] === pagina ? ' aria-current="page"' : '') + '>' + window.icone(m[2], 22) + '<span>' + (m[0] === 'config' ? 'Ajustes' : m[1]) + '</span></a>';
    }).join('');
    var status = app === 'findflow'
      ? '<div class="status-mini" aria-label="Situação do computador"><div><span class="ponto"></span>ComfyUI<b>ligado</b></div><div><span class="ponto"></span>Claude<b>disponível</b></div><div><span class="ponto alerta"></span>Disco C:<b class="num">41 GB</b></div></div>'
      : '<div class="status-mini"><div><span class="ponto"></span>Shopee<b>conectada</b></div><div><span class="ponto desl"></span>Gemini<b>sem chave</b></div></div>';
    moldura.className = 'app';
    moldura.innerHTML =
      '<aside class="lateral" aria-label="Menu">' + trocaApp(app) + '<nav class="nav">' + nav + '</nav>' +
        '<div class="lateral-rodape">' + status + '<button class="botao fantasma" type="button" data-tema-botao="texto" style="justify-content:flex-start"></button></div></aside>' +
      '<div class="conteudo">' +
        '<header class="barra-movel">' + trocaApp(app) + '<button class="botao-icone" type="button" data-tema-botao></button></header>' +
        principal +
      '</div>' +
      '<nav class="nav-inferior" aria-label="Menu">' + inferior + '</nav>';
    window.trocarIcones();
    desenharBotoesTema();
    document.querySelectorAll('[data-tema-botao]').forEach(function (b) { b.addEventListener('click', alternarTema); });
    document.dispatchEvent(new Event('moldura')); // a página liga os eventos dela depois daqui
  }
  window.addEventListener('DOMContentLoaded', montar);
})();
