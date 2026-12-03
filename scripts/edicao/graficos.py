# Gráficos da edição (skill findflow-edicao, seções 11.0 e 13.3), em PNG 1080x1920 transparente:
#   - títulos "fofos e limpos": CAIXA ALTA, Fredoka Bold, branco com contorno ameixa + sombra suave,
#     linha-chave na cor do nicho com contorno branco, 1 emoji colorido no início da 1ª linha; 1 PNG por linha;
#   - botão de compra laranja (2 linhas, Montserrat Black, ▼).
#   python scripts/edicao/graficos.py pedido.json   →   imprime JSON com a caixa (bbox) de cada PNG
# pedido.json = { "fontes": "assets/fonts", "itens": [
#   { "tipo": "titulo", "prefixo": "out/t3", "texto": "...", "emoji": "🤖", "tamanho": 70, "destaque": "#2BB673", "y": 260 },
#   { "tipo": "botao", "saida": "out/botao.png", "l1": "COMPRE AQUI", "l2": "AQUI EMBAIXO" } ] }
import json, os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

SS = 2  # super-amostragem (bordas lisas)
EMOJI = "C:/Windows/Fonts/seguiemj.ttf"
SETA = "C:/Windows/Fonts/seguisym.ttf"
AMEIXA = "#3A2A33"
NAO_TERMINA = {"O", "A", "OS", "AS", "DE", "DA", "DO", "DAS", "DOS", "EM", "NO", "NA", "NOS", "NAS", "E", "UM", "UMA",
               "PRA", "PRO", "COM", "POR", "PARA", "AO", "À", "SEM"}

hexc = lambda c: tuple(int(c.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))

def fonte(pasta, tam, nomes=("Fredoka-Bold.ttf", "Baloo2-ExtraBold.ttf", "Nunito-Black.ttf")):
    for n in nomes:
        try:
            return ImageFont.truetype(os.path.join(pasta, n), tam)
        except OSError:
            pass
    return ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", tam)

def emoji_simples(e):
    """Sem o raqm o Pillow não junta sequências ZWJ (💇‍♀️): fica o 1º símbolo (+ seletor de variação)."""
    e = str(e or "").strip()
    if "\u200d" in e:
        e = e.split("\u200d")[0]
    # seletor de variação (U+FE0F/FE0E) sem o raqm vira quadrado vazio ao lado do emoji (visto no teste real)
    return e.replace("️", "").replace("︎", "")

def emoji_img(e, alvo):
    """Emoji colorido (Segoe UI Emoji) recortado pela parte visível e escalado para 'alvo' px de altura."""
    f = ImageFont.truetype(EMOJI, 160)
    im = Image.new("RGBA", (420, 420), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((100, 100), emoji_simples(e), font=f, embedded_color=True)
    bb = im.getbbox()
    if not bb:
        return None
    im = im.crop(bb)
    return im.resize((max(1, round(im.width * alvo / im.height)), alvo), Image.LANCZOS)

def quebrar(texto, f, largura_max, max_linhas=3, max_chars=16, manter_caixa=False):
    """Quebra em até 3 linhas de ~16 caracteres; linha nunca termina em artigo/preposição.
    manter_caixa: não passa para CAIXA ALTA (ShoVideo: texto normal com a palavra-chave em caixa alta)."""
    palavras = texto.split() if manter_caixa else texto.upper().split()
    linhas, atual = [], []
    for p in palavras:
        teste = " ".join(atual + [p])
        if atual and (len(teste) > max_chars or f.getlength(teste) > largura_max):
            linhas.append(atual); atual = [p]
        else:
            atual.append(p)
    if atual:
        linhas.append(atual)
    for i in range(len(linhas) - 1):  # artigo/preposição no fim → desce para a próxima linha
        while len(linhas[i]) > 1 and linhas[i][-1].upper() in NAO_TERMINA:
            linhas[i + 1].insert(0, linhas[i].pop())
    linhas = [" ".join(l) for l in linhas if l]
    if len(linhas) > max_linhas:
        linhas = linhas[:max_linhas - 1] + [" ".join(linhas[max_linhas - 1:])]
    return linhas

def linha_png(saida, texto, y, pasta_fontes, tamanho=70, emoji=None, destaque=None, contorno=AMEIXA, largura_max=900, cx=540,
              fundo=False, cor_chave=None):
    """1 linha = 1 PNG 1080x1920 (y = topo da linha). Retorna a bbox.
    fundo: caixa escura arredondada atrás do texto (estilo "Com fundo" do ShoVideo).
    cor_chave: palavras em CAIXA ALTA no meio de texto normal ganham esta cor (palavra-chave, ShoVideo)."""
    sz = tamanho
    while True:
        f = fonte(pasta_fontes, sz * SS)
        tw = f.getlength(texto)
        ew = int(sz * 1.2 * SS) if emoji else 0
        if tw + ew <= largura_max * SS or sz <= 40:
            break
        sz -= 2
    if destaque:
        preench, traco = hexc(destaque) + (255,), (255, 255, 255, 255)
    else:
        preench, traco = (255, 255, 255, 255), hexc(contorno) + (235,)
    x0 = cx * SS - (tw + ew) / 2  # cx: centro do título (540 = centralizado; à esquerda/direita quando há rosto)
    asc = f.getbbox("ÁGJ")[1]
    ty = y * SS
    txt = Image.new("RGBA", (1080 * SS, 1920 * SS), (0, 0, 0, 0))
    traco_w = 0 if fundo else max(3, int(sz * 0.085)) * SS
    if fundo:
        cap = f.getbbox("ÁGJ")
        pad_x, pad_y = int(sz * 0.32 * SS), int(sz * 0.18 * SS)
        ImageDraw.Draw(txt).rounded_rectangle(
            [x0 - pad_x, ty - pad_y, x0 + tw + ew + pad_x, ty + (cap[3] - cap[1]) + pad_y * 1.6],
            radius=int(sz * 0.28 * SS), fill=(18, 18, 22, 215))
    palavras = texto.split(" ")
    chaves = [w for w in palavras if cor_chave and len(w.strip(".,!?")) >= 2 and w.isupper()]
    if chaves:
        # texto normal com a palavra-chave em caixa alta: desenha palavra por palavra
        xx = x0 + ew
        esp = f.getlength(" ")
        for w in palavras:
            cor = hexc(cor_chave) + (255,) if w in chaves else (255, 255, 255, 255)
            ImageDraw.Draw(txt).text((xx, ty - asc), w, font=f, fill=cor, stroke_width=traco_w,
                                     stroke_fill=(hexc(contorno) + (235,)) if traco_w else None)
            xx += f.getlength(w) + esp
    else:
        ImageDraw.Draw(txt).text((x0 + ew, ty - asc), texto, font=f, fill=preench,
                                 stroke_width=traco_w, stroke_fill=traco if traco_w else None)
    sombra = Image.new("RGBA", txt.size, (40, 20, 30, 0))
    sombra.putalpha(txt.split()[3].point(lambda v: int(v * 0.45)))
    sombra = sombra.transform(sombra.size, Image.AFFINE, (1, 0, -3 * SS, 0, 1, -5 * SS)).filter(ImageFilter.GaussianBlur(5 * SS))
    img = Image.alpha_composite(sombra, txt)
    if emoji:
        em = emoji_img(emoji, int(sz * 1.02 * SS))
        if em is not None:
            cap = f.getbbox("A")
            img.alpha_composite(em, (int(x0), int(ty - asc + (cap[1] + cap[3]) / 2 - em.height / 2)))
    img = img.resize((1080, 1920), Image.LANCZOS)
    img.save(saida)
    return list(img.getbbox() or (0, 0, 0, 0))

def titulo(item, pasta_fontes):
    """Título inteiro → 1 PNG por linha. A última linha (linha-chave) vai na cor do nicho quando há 2+ linhas."""
    tam = int(item.get("tamanho", 70))
    if item.get("cor_chave") and not any(ch.islower() for ch in item["texto"]):
        item = {**item, "cor_chave": None}  # texto todo em caixa alta (ex.: o CTA): estilo normal, última linha em destaque
    f = fonte(pasta_fontes, tam)
    largura = int(item.get("largura", 900))
    cx = int(item.get("cx", 540))
    estreito = largura < 900  # título de lado (rosto no meio do topo): linhas mais curtas, até 4
    linhas = quebrar(item["texto"], f, largura - (tam * 1.2 if item.get("emoji") else 0),
                     max_linhas=4 if estreito else 3, max_chars=max(8, round(16 * largura / 900)) if estreito else 16,
                     manter_caixa=bool(item.get("cor_chave")))
    y = int(item.get("y", 260))
    saidas = []
    for i, l in enumerate(linhas):
        destaque = item.get("destaque") if (len(linhas) > 1 and i == len(linhas) - 1) or item.get("tudo_destaque") else None
        arq = f"{item['prefixo']}_l{i + 1}.png"
        if item.get("cor_chave"):
            destaque = None  # ShoVideo: o destaque é a palavra-chave em caixa alta, não a última linha
        bb = linha_png(arq, l, y, pasta_fontes, tamanho=tam, emoji=item.get("emoji") if i == 0 else None, destaque=destaque, largura_max=largura, cx=cx,
                       fundo=bool(item.get("fundo")), cor_chave=item.get("cor_chave"))
        saidas.append({"saida": arq, "bbox": bb, "texto": l})
        y += int(tam * 1.18)
    return saidas

def botao(item, pasta_fontes):
    """Botão de compra (13.3): laranja #F7592A, raio 26, sombra deslocada; corpo x 50–645, y 1155–1323."""
    L1, L2 = item.get("l1", "COMPRE AQUI"), item.get("l2", "AQUI EMBAIXO")
    X, Y, W, H, R = 50, 1155, 595, 168, 26
    S = 3
    s = lambda v: int(v * S)
    img = Image.new("RGBA", (1080 * S, 1920 * S), (0, 0, 0, 0))
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([s(X + 6), s(Y + 8), s(X + W + 6), s(Y + H + 8)], s(R), fill=(150, 45, 20, 190))
    img = Image.alpha_composite(img, sh.filter(ImageFilter.GaussianBlur(S * 2)))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([s(X), s(Y), s(X + W), s(Y + H)], s(R), fill=(247, 89, 42, 255))
    sz = 56
    while True:
        f = fonte(pasta_fontes, s(sz), ("Montserrat-Black.ttf",))
        fa = ImageFont.truetype(SETA if os.path.exists(SETA) else "C:/Windows/Fonts/arialbd.ttf", s(sz * 0.9))
        if max(d.textlength(L1, font=f), d.textlength(L2 + " ", font=f) + d.textlength("▼", font=fa)) <= s(W - 62) or sz <= 34:
            break
        sz -= 1
    tx = s(X + 34); y1 = s(Y + H * 0.13); y2 = s(Y + H * 0.56)
    d.text((tx, y1), L1, font=f, fill=(255, 255, 255))
    d.text((tx, y2), L2 + " ", font=f, fill=(255, 214, 31))
    d.text((tx + d.textlength(L2 + " ", font=f), y2 + f.getbbox("D")[1] - fa.getbbox("▼")[1]), "▼", font=fa, fill=(255, 255, 255))
    img = img.resize((1080, 1920), Image.LANCZOS)
    img.save(item["saida"])
    return [{"saida": item["saida"], "bbox": list(img.getbbox())}]

def main():
    pedido = json.load(open(sys.argv[1], encoding="utf-8"))
    pasta = pedido.get("fontes", "assets/fonts")
    out = []
    for item in pedido["itens"]:
        os.makedirs(os.path.dirname(os.path.abspath(item.get("saida") or item.get("prefixo"))), exist_ok=True)
        out.append(titulo(item, pasta) if item["tipo"] == "titulo" else botao(item, pasta))
    print(json.dumps(out, ensure_ascii=False))

if __name__ == "__main__":
    main()
