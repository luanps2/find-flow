# Prepara os recursos da edição (uma vez; a montagem chama sozinha se faltar algo):
#   - fontes estáticas em assets/fonts/ a partir das fontes variáveis OFL do repositório google/fonts
#     (Fredoka Bold, Baloo 2 ExtraBold, Nunito Black, Montserrat Black) + licenças OFL;
#   - kit de efeitos sonoros em assets/sfx/ (seção 14.3 do editor: whoosh, pop, ding, riser, boom, caixa, click).
#   python scripts/edicao/preparar.py <raiz do projeto>
import json, os, sys, urllib.request, wave
import numpy as np

RAIZ = sys.argv[1] if len(sys.argv) > 1 else os.getcwd()
FONTES = os.path.join(RAIZ, "assets", "fonts")
SFX = os.path.join(RAIZ, "assets", "sfx")
BASE = "https://raw.githubusercontent.com/google/fonts/main/ofl"
# (pasta no google/fonts, arquivo variável, eixos fixados, nome do arquivo estático)
LISTA = [
    ("fredoka", "Fredoka%5Bwdth,wght%5D.ttf", {"wght": 700, "wdth": 100}, "Fredoka-Bold.ttf"),
    ("baloo2", "Baloo2%5Bwght%5D.ttf", {"wght": 800}, "Baloo2-ExtraBold.ttf"),
    ("nunito", "Nunito%5Bwght%5D.ttf", {"wght": 900}, "Nunito-Black.ttf"),
    ("montserrat", "Montserrat%5Bwght%5D.ttf", {"wght": 900}, "Montserrat-Black.ttf"),
]

def baixar(url, destino):
    if not os.path.exists(destino):
        with urllib.request.urlopen(url, timeout=60) as r, open(destino, "wb") as f:
            f.write(r.read())
    return destino

def fontes():
    from fontTools.ttLib import TTFont
    from fontTools.varLib import instancer
    os.makedirs(FONTES, exist_ok=True)
    feitos = []
    for pasta, arq, eixos, nome in LISTA:
        destino = os.path.join(FONTES, nome)
        baixar(f"{BASE}/{pasta}/OFL.txt", os.path.join(FONTES, f"OFL-{pasta}.txt"))
        if os.path.exists(destino):
            continue
        var = baixar(f"{BASE}/{pasta}/{arq}", os.path.join(FONTES, f"_{pasta}_variavel.ttf"))
        fonte = TTFont(var)
        eixos_ok = {k: v for k, v in eixos.items() if k in [a.axisTag for a in fonte["fvar"].axes]}
        estatica = instancer.instantiateVariableFont(fonte, eixos_ok, updateFontNames=True)
        estatica.save(destino)
        os.remove(var)
        feitos.append(nome)
    return feitos

# ---------------- kit de efeitos (14.3) ----------------
SR = 48000
def salvar(nome, x):
    x = np.clip(x / (np.max(np.abs(x)) + 1e-9) * 0.9, -1, 1)
    d = (x * 32767).astype(np.int16)
    with wave.open(os.path.join(SFX, nome), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(np.stack([d, d], 1).tobytes())
t = lambda d: np.linspace(0, d, int(SR * d), endpoint=False)
def env(n, a=0.005, r=6):
    e = np.ones(n); na = max(1, int(a * SR)); e[:na] = np.linspace(0, 1, na); return e * np.exp(-np.linspace(0, r, n))
def whoosh(d=0.45):
    rng = np.random.default_rng(3); n = int(SR * d); x = rng.standard_normal(n); o = np.zeros(n); y = 0.0; c = np.linspace(0.02, 0.35, n) ** 1.5
    for i in range(n):
        y += c[i] * (x[i] - y); o[i] = y
    return o * np.sin(np.linspace(0, np.pi, n)) ** 2
def pop(d=0.12): tt = t(d); return np.sin(2 * np.pi * np.cumsum(900 * np.exp(-tt * 40) + 200) / SR) * env(len(tt), 0.001, 12)
def ding(d=0.9): tt = t(d); return (np.sin(2 * np.pi * 1760 * tt) + .5 * np.sin(2 * np.pi * 2640 * tt) + .25 * np.sin(2 * np.pi * 3520 * tt)) * env(len(tt), 0.002, 7)
def riser(d=1.2): tt = t(d); rng = np.random.default_rng(5); return (np.sin(2 * np.pi * np.cumsum(200 + 1800 * (tt / d) ** 2) / SR) + .3 * rng.standard_normal(len(tt)) * (tt / d)) * (tt / d) ** 1.5
def boom(d=0.8): tt = t(d); return np.sin(2 * np.pi * np.cumsum(110 * np.exp(-tt * 6) + 38) / SR) * env(len(tt), 0.002, 5)
def caixa(d=0.7):
    a = ding(d) * .6; tt = t(d); b = np.zeros_like(tt); k = int(.08 * SR)
    b[k:] = (np.sin(2 * np.pi * 2350 * tt[:-k]) + np.sin(2 * np.pi * 3100 * tt[:-k])) * env(len(tt) - k, 0.001, 8); return a + b
def click(d=0.05): tt = t(d); rng = np.random.default_rng(7); return rng.standard_normal(len(tt)) * env(len(tt), 0.0005, 25)

def efeitos():
    os.makedirs(SFX, exist_ok=True)
    feitos = []
    for nome, f in dict(whoosh=whoosh, pop=pop, ding=ding, riser=riser, boom=boom, caixa=caixa, click=click).items():
        arq = f"sfx_{nome}.wav"
        if not os.path.exists(os.path.join(SFX, arq)):
            salvar(arq, f()); feitos.append(arq)
    return feitos

if __name__ == "__main__":
    print(json.dumps({"fontes": fontes(), "efeitos": efeitos()}))
