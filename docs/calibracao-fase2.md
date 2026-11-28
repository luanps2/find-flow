# Calibração da mineração (v2, Fase 2) — por lojas oficiais

Gerada em 2026-11-28. Estratégia: lista de lojas oficiais (`shopOfferV2`, `shopType: [1]`, `sortType: 2` = maior comissão;
300 lojas em `dados/lojas_oficiais.json`, do cache em 2026-11-28)
→ produtos das 40 lojas de maior comissão (`productOfferV2` com `shopId`, primeiro `isAMSOffer: true`,
até 4 páginas de 50 por loja) → posição do itemId dentro da loja → filtros.

- Produtos lidos: **5089** · passaram nos filtros: **3569** · lançamentos entre eles: **327**
- Filtros: loja oficial · vendas ≤ 30 (0 permitido) · comissão total ≥ 10% · nota ≥ 4,5 ou sem nota · sem título curto/repetitivo · fora do histórico
- Recusados por motivo: mais de 30 vendas: 758 · comissão abaixo de 10%: 561 · nota abaixo de 4.5: 126 · título repetitivo: 70 · título curto: 5
- "Lançamento" = itemId no **top 10% mais recentes da loja** e ≤ 30 vendas.
  A posição é entre os produtos **lidos** da loja (até 200 por loja, dos dois modos de busca), não do catálogo inteiro.
- 5 página(s) não vieram (a API devolveu "System Error" intermitente) e foram puladas.
- O **bônus para comissão extra do vendedor** entra na pontuação (próximo passo); aqui ela só aparece na tabela.

**Como conferir:** abra os links e anote na última coluna: quantas avaliações/vendas a página mostra, se parece
lançamento recente da loja, se a página tem vídeos do produto e se é mesmo a loja oficial.

| # | Loja | itemId | Posição na loja | Lanç. | Vendas | Nota | Comissão total | Extra do vendedor | Produto | Link | Sua conferência |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | semcostura (Loja oficial) | 58261838084 | top 1% mais recentes (1º de 100) | sim | 0 | sem nota | 33% | 30% | Kit com 3 Calcinhas Shorts Sem Costura Segunda Pele | [abrir](https://shopee.com.br/product/1571987839/58261838084) | |
| 2 | GQ Decoração (Loja oficial) | 58255350721 | top 1% mais recentes (1º de 197) | sim | 21 | 4,9 | 25,6% | 22,6% | Quadro Brasilidades Grande Para Sala Kit Quadros Decorativos… | [abrir](https://shopee.com.br/product/1452488394/58255350721) | |
| 3 | Atlanta Auto Peças (Loja oficial) | 58255682336 | top 1% mais recentes (1º de 200) | sim | 3 | 5 | 23% | 20% | Moldura 2 Din Corolla 2003 A 2007 Hilux 2005 A 2011 Preto | [abrir](https://shopee.com.br/product/779076938/58255682336) | |
| 4 | IMPERADOR ACESSORIO (Loja oficial) | 58267505474 | top 1% mais recentes (1º de 200) | sim | 0 | sem nota | 23% | 20% | Volante Five Balls Volkswagen Fusca Brasília Variant Kombi B… | [abrir](https://shopee.com.br/product/954535653/58267505474) | |
| 5 | IMPERADOR ACESSORIO (Loja oficial) | 58267487236 | top 1% mais recentes (2º de 200) | sim | 0 | sem nota | 23% | 20% | Volante Orion Fusca Brasilia Kombi Puma Variant Bugre Buggy … | [abrir](https://shopee.com.br/product/954535653/58267487236) | |
| 6 | Criatema (Loja oficial) | 56752827051 | top 1% mais recentes (2º de 200) | sim | 13 | 5 | 20,5% | 17,5% | Mini Painel Redondo 50x50 Natal Decoração Natalina para Mesa… | [abrir](https://shopee.com.br/product/776725570/56752827051) | |
| 7 | Urbaninos Calçados Infantis (Loja oficial) | 58200135316 | top 1% mais recentes (1º de 200) | sim | 7 | 4,9 | 19% | 16% | Sandalia Infantil Meninos Papete Conforto Molekinho Original | [abrir](https://shopee.com.br/product/710078531/58200135316) | |
| 8 | sonn_live (Loja oficial) | 58121122008 | top 1% mais recentes (1º de 162) | sim | 1 | 5 | 18% | 15% | Guitarra Elétrica Classic Stratocaster Sonn SG 22 Trastes Ju… | [abrir](https://shopee.com.br/product/1418840072/58121122008) | |
| 9 | Edaus (Loja oficial) | 58261877700 | top 1% mais recentes (1º de 193) | sim | 14 | 4,9 | 18% | 15% | Tênis Via Marte Feminino 225-007 Fashion Casual Confortável … | [abrir](https://shopee.com.br/product/1191965739/58261877700) | |
| 10 | Rei autopecas (Loja oficial) | 23998795075 | top 1% mais recentes (1º de 192) | sim | 11 | 5 | 15% | 12% | Graxa Unigrax Para Chassis Ca-2 Com 500g Ingrax | [abrir](https://shopee.com.br/product/1477618484/23998795075) | |
| 11 | Editora Yumi (Loja oficial) | 57708069094 | top 1% mais recentes (1º de 199) | sim | 22 | 4,9 | 15% | 12% | Livro Infantil Adesivos Reutilizáveis Cenários para Montar e… | [abrir](https://shopee.com.br/product/313968882/57708069094) | |
| 12 | TOM UTILIDADES (Loja oficial) | 58102296731 | top 1% mais recentes (1º de 100) | sim | 0 | 4,8 | 13% | 10% | Controle Portão Eletrônico Universal 433MHz Chaveiro Mini 4 … | [abrir](https://shopee.com.br/product/506112052/58102296731) | |
| 13 | Bruno Acabamentos (Loja oficial) | 56918604884 | top 1% mais recentes (1º de 199) | sim | 26 | 5 | 13% | 10% | Torneira de Cozinha de Parede C22 Bica Móvel Metal Cromado R… | [abrir](https://shopee.com.br/product/305108896/56918604884) | |
| 14 | Bodybuilders Oficial (Loja oficial) | 23997642749 | top 1% mais recentes (1º de 117) | sim | 6 | 4,9 | 13% | 10% | Kit 2x Whey Protein Waxy Whey 900g +  Creatina Power 100g Bo… | [abrir](https://shopee.com.br/product/667636637/23997642749) | |
| 15 | GP TECH  (Loja oficial) | 58268119077 | top 1% mais recentes (1º de 191) | sim | 1 | sem nota | 13% | 10% | CALÇA MOTOQUEIRO DE PROTEÇÃO GP TECH HIGHWAY | [abrir](https://shopee.com.br/product/1025296952/58268119077) | |
| 16 | Pet Charm (Loja oficial) | 58155912517 | top 1% mais recentes (1º de 199) | sim | 8 | 5 | 13% | 10% | Kit Sanitário Canino Educador Xixi Sim com Grade KIT 2 unida… | [abrir](https://shopee.com.br/product/908280603/58155912517) | |
| 17 | Plié_Oficial (Loja oficial) | 58273083833 | top 1% mais recentes (1º de 150) | sim | 0 | sem nota | 13% | 10% | Calcinha Plie Ajustável Fio Dental Com Renda Self Black | [abrir](https://shopee.com.br/product/1550875025/58273083833) | |
| 18 | GA.MA ITALY OFICIAL (Loja oficial) | 58266797843 | top 1% mais recentes (1º de 114) | sim | 17 | 5 | 13% | 10% | Modelador de Cachos GA.MA Gold Ion 19MM Bivolt | [abrir](https://shopee.com.br/product/964602453/58266797843) | |
| 19 | BJB Equipamentos (Loja oficial) | 58109114218 | top 1% mais recentes (1º de 199) | sim | 22 | 4,8 | 13% | 10% | Engate Rapido Rosca 1/4 Para Snow Foam Pistola e Bicos | [abrir](https://shopee.com.br/product/801682840/58109114218) | |
| 20 | Verde Garden (Loja oficial) | 57418780978 | top 1% mais recentes (2º de 200) | sim | 0 | sem nota | 11% | 8% | 2 Jardineira para Plantas 80cm Vaso Floreira Polietileno Can… | [abrir](https://shopee.com.br/product/306698991/57418780978) | |

## Exemplos de títulos recusados (para conferir o filtro)

**título repetitivo:**
- Quadro Minimalista Com Moldura E Vidro Quadro Decorativo Sala Grande Quadro Abstrato Brasilidades
- Quadro De Fotos Parede Moldura Quadro Certificado A4 Moldura Para Quadro A4 Moldura Parede Diploma
- Quadro Abstrato Massa De Tinta Tons Terra Quadro Decorativo Sala Com Moldura Quadro De Parede
- Kit Quadros Decorativos Sala Quadro Abstrato Para Sala Quadros Grandes Decorativos Sala Duo Camadas
- Quadro Decorativo Sala Com Moldura Quadro Planta Verde Floral Quadro Matisse Com Moldura Duo

**mais de 30 vendas:**
- Kit 5 Moldura Quadro De Fotos Parede A5 15x21 Cm Quadro Certificado Diploma Moldura Parede
- Moldura Para Quadro A3 30x42 Cm Quadro De Fotos Parede Moldura Quadro Certificado Diploma Fotos
- Kit 4 Moldura Para Quadro De Fotos Parede Quadro Para Certificado Diploma A6 10x15 Quadro Moldura
- Kit 2 Molduras Para Quadro A4 21x30 Quadro De Fotos Parede Moldura Quadro Certificado A4 Diploma
- Moldura A3 Kit 2 Molduras 30x42 Quadro Moldura Quadro Certificado Diploma Quadro De Fotos Parede

**nota abaixo de 4.5:**
- Kit 3 Moldura Para Quadro A4 21x30 Cm Quadro Para Certificado A4 Diploma Quadro De Fotos Parede
- Kit 3 Molduras Para Quadro De Fotos Parede 10x15 A6 Quadro Para Certificado Diploma Moldura Quadro
- Quadro Decorativo Sala Com Moldura Quadro Sala Abstrato Grande Moldura Rosto Feminino Desenho Bege
- Quadro Abstrato Para Sala Com Moldura Quadro Decorativo Sala Marrom Bege Duo 2 Quadros Pintura
- Moldura Para Quadro De Madeira Kit 2 Molduras A6 10x15 Quadro De Fotos Parede Quadro Certificado

**comissão abaixo de 10%:**
- Relógio Feminino Champion Dourado Original 1 Ano De Garantia
- Relógio Feminino Condor Dourado Analógico Garantia 1 Ano Top
- Relógio Technos Feminino Dourado Analógico Aço Inoxidável
- Relógio Champion Feminino Led Digital 1 Ano De Garantia Luxo
- Relógio Masculino Casio Digital Esportivo Original Garantia

**título curto:**
- Ômega 3 - 30 Cápsulas
- Total Reset
- Cellsens Caps
- Vitren Serum
- CELLSENSE SERUM

_A comissão é só para a pontuação da mineração — nunca aparece nos vídeos._
