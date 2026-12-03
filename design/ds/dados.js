// Dados de exemplo só para o protótipo (Fase 0). Fotos reais de produtos já testados na esteira.
window.DADOS = {
  produtos: [
    { id: 8, nome: 'Robô Aspirador e Passa Pano Idali Life com Base Autoesvaziante', loja: 'Idali Life Oficial', nicho: 'Casa', foto: 'img/produto8.jpg', preco: 1299.0, comissao: 7, vendas: 22, nota: 4.9, potencial: 91, dias: 2, link: 's.shopee.com.br/8KfP2aQx' },
    { id: 1, nome: 'Camisa Cropped Feminina Manga com Babado em Viscolinho', loja: 'Malwee Oficial', nicho: 'Moda', foto: 'img/produto1.jpg', preco: 71.9, comissao: 12, vendas: 38, nota: 4.8, potencial: 87, dias: 3, link: 's.shopee.com.br/4Lq9ZtRm' },
    { id: 4, nome: 'Kit Apice Cachos Shampoo + Condicionador 300 ml', loja: 'Apice Cosméticos Oficial', nicho: 'Beleza', foto: 'img/produto4.jpg', preco: 49.9, comissao: 14, vendas: 27, nota: 4.9, potencial: 82, dias: 5, link: 's.shopee.com.br/1Bv7HcWe' },
    { id: 2, nome: 'Kit Itallian Trivitt Violet Shampoo e Máscara Matizadora', loja: 'Itallian Hairtech Oficial', nicho: 'Beleza', foto: 'img/produto2.jpg', preco: 130.6, comissao: 10, vendas: 54, nota: 4.9, potencial: 79, dias: 6, link: 's.shopee.com.br/9TnX4kLp' },
    { id: 6, nome: 'Espelho Orgânico Decorativo com Borda em MDF 60 cm', loja: 'Decora Lar Oficial', nicho: 'Casa', foto: 'img/produto6.jpg', preco: 159.9, comissao: 11, vendas: 16, nota: 4.7, potencial: 76, dias: 4, link: 's.shopee.com.br/6PmR8sDa' },
    { id: 5, nome: 'Espelho Retangular com LED Touch 50 × 70 cm', loja: 'Espelhos JB Oficial', nicho: 'Casa', foto: 'img/produto5.jpg', preco: 289.0, comissao: 9, vendas: 9, nota: 5.0, potencial: 71, dias: 1, link: 's.shopee.com.br/2XcV5nGh' },
    { id: 3, nome: 'iPhone 17 Pro 256 GB Laranja Cósmico', loja: 'iPlace Oficial', nicho: 'Eletrônicos', foto: 'img/produto3.jpg', preco: 8999.0, comissao: 3, vendas: 12, nota: 5.0, potencial: 64, dias: 7, link: 's.shopee.com.br/3ZyQ1wEr' },
    { id: 7, nome: 'Palito Dental Freegrin Sabor Pêssego 100 unidades', loja: 'Freegrin Oficial', nicho: 'Saúde', foto: 'img/produto7.jpg', preco: 24.9, comissao: 8, vendas: 41, nota: 4.8, potencial: 58, dias: 9, link: 's.shopee.com.br/5JhD6uTy' },
  ],
  nichos: [['Todos', 48], ['Casa', 14], ['Moda', 12], ['Beleza', 9], ['Eletrônicos', 6], ['Saúde', 4], ['Pets', 3]],
  videos: [
    { capa: 'img/capa1.jpg', produto: 1, origem: 'FindFlow', quando: 'Hoje, 00:51', postado: false, dur: '15 s' },
    { capa: 'img/capa2.jpg', produto: 8, origem: 'FindFlow', quando: 'Hoje, 00:12', postado: false, dur: '15 s' },
    { capa: 'img/capa4.jpg', produto: 1, origem: 'ShoVideo', quando: 'Ontem, 22:40', postado: false, dur: '15 s' },
    { capa: 'img/capa6.jpg', produto: 1, origem: 'ShoVideo', quando: 'Ontem, 22:40', postado: true, dur: '12 s' },
    { capa: 'img/capa3.jpg', produto: 8, origem: 'FindFlow', quando: 'Ontem, 03:18', postado: true, dur: '15 s' },
    { capa: 'img/capa8.jpg', produto: 8, origem: 'ShoVideo', quando: '01/12, 19:05', postado: false, dur: '20 s' },
    { capa: 'img/capa5.jpg', produto: 1, origem: 'FindFlow', quando: '01/12, 02:47', postado: true, dur: '15 s' },
    { capa: 'img/capa7.jpg', produto: 1, origem: 'ShoVideo', quando: '30/11, 18:22', postado: false, dur: '15 s' },
  ],
};
window.reais = function (v) { return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); };
window.produto = function (id) { return window.DADOS.produtos.find(function (p) { return p.id === id; }); };
window.esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
// anel de potencial (0–100): o elemento marcante do FindFlow
window.anelPotencial = function (n, tam) {
  tam = tam || 44; var r = tam / 2 - 3, c = 2 * Math.PI * r, f = c * n / 100;
  return '<span class="anel" style="width:' + tam + 'px;height:' + tam + 'px" role="img" aria-label="Potencial ' + n + ' de 100">' +
    '<svg width="' + tam + '" height="' + tam + '" viewBox="0 0 ' + tam + ' ' + tam + '" aria-hidden="true"><circle cx="' + tam / 2 + '" cy="' + tam / 2 + '" r="' + r + '" fill="none" stroke="var(--superficie-2)" stroke-width="3"/>' +
    '<circle cx="' + tam / 2 + '" cy="' + tam / 2 + '" r="' + r + '" fill="none" stroke="var(--laranja)" stroke-width="3" stroke-linecap="round" stroke-dasharray="' + f.toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 ' + tam / 2 + ' ' + tam / 2 + ')"/></svg>' +
    '<b class="num">' + n + '</b></span>';
};
