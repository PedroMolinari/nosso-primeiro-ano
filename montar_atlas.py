"""Monta o atlas de sprites de cada personagem a partir da folha de poses (com rótulos).
Uso: python3 montar_atlas.py folha.png [ele|ela|todos]
Gera: atlas_<quem>.png (PNG indexado), sprites.js (base64 + metadados), metricas.json, prévias.
Cada LINHA do atlas = 1 animação; cada CÉLULA = 1 frame (todas do mesmo tamanho).
Nenhum frame é inventado ou duplicado: o que existe na folha é o que entra."""
import sys, io, json, base64
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

SRC = sys.argv[1]; QUEM = sys.argv[2] if len(sys.argv) > 2 else "todos"
ANIMS = ["idle", "walk", "jump", "fall", "land"]            # linhas do atlas (RUN existe na folha, mas não está na configuração)
NA_FOLHA = ["idle", "walk", "run", "jump", "fall", "land"]  # ordem de leitura dos rótulos de cada personagem
ALTURA_IDLE_ELE = 60      # altura (px) do 1º frame idle DELE; mesma escala para os dois (proporção entre eles preservada)
OUTLINE = (43, 29, 43); PALETA = 220

arr = np.array(Image.open(SRC).convert("RGBA")); mask = arr[..., 3] >= 200
l0, _ = ndi.label(mask); rotulos = []
for i, sl in enumerate(ndi.find_objects(l0), 1):
    h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
    if h < 48 and w > 60 and w / h > 2.2:
        rotulos.append(dict(x0=sl[1].start, y0=sl[0].start, y1=sl[0].stop)); mask[sl] &= ~(l0[sl] == i)
rotulos.sort(key=lambda r: (round(r["y0"] / 100), r["x0"]))
assert len(rotulos) == 12, "esperava 12 rótulos (6 por personagem)"
lab, _ = ndi.label(ndi.binary_dilation(mask, iterations=2))
comps = []
for i, sl in enumerate(ndi.find_objects(lab), 1):
    m = mask[sl] & (lab[sl] == i)
    if m.sum() >= 600:
        comps.append(dict(i=i, sl=sl, y0=sl[0].start, cx=(sl[1].start + sl[1].stop) / 2, cy=(sl[0].start + sl[0].stop) / 2, x0=sl[1].start))
def rotulo_de(c):
    acima = [r for r in rotulos if r["y1"] <= c["y0"] + 25]; ym = max(r["y1"] for r in acima)
    return max([r for r in acima if abs(r["y1"] - ym) < 30 and r["x0"] <= c["cx"] + 10], key=lambda r: r["x0"])
frames = {"ela": {}, "ele": {}}
for c in comps:
    r = rotulos.index(rotulo_de(c)); quem = "ela" if r < 6 else "ele"
    frames[quem].setdefault(NA_FOLHA[r % 6], []).append(c)
for q in frames:
    for a in frames[q]: frames[q][a].sort(key=lambda c: c["x0"])

def recorte(c):
    m = (mask[c["sl"]] & (lab[c["sl"]] == c["i"])); rgb = arr[c["sl"]][..., :3]
    ys, xs = np.where(m); s = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
    return rgb[s], m[s]
h0 = recorte(frames["ele"]["idle"][0])[1].shape[0]; ESC = ALTURA_IDLE_ELE / h0

def reduzir(c):
    """Redução por cor dominante do bloco (a média desbota o pixel art)."""
    rgb, m = recorte(c); h, w = m.shape; W, H = max(1, round(w * ESC)), max(1, round(h * ESC))
    cor = np.zeros((H, W, 3), np.uint8); mk = np.zeros((H, W), bool)
    ye = np.linspace(0, h, H + 1).round().astype(int); xe = np.linspace(0, w, W + 1).round().astype(int)
    for oy in range(H):
        for ox in range(W):
            ys_, xs_ = slice(ye[oy], max(ye[oy + 1], ye[oy] + 1)), slice(xe[ox], max(xe[ox + 1], xe[ox] + 1))
            bm = m[ys_, xs_]
            if bm.mean() <= 0.5: continue
            px = rgb[ys_, xs_][bm].astype(int); ch = (px[:, 0] >> 4) << 8 | (px[:, 1] >> 4) << 4 | (px[:, 2] >> 4)
            v, n = np.unique(ch, return_counts=True); cor[oy, ox] = px[ch == v[np.argmax(n)]].mean(0).round(); mk[oy, ox] = True
    ys, xs = np.where(mk); s = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
    return cor[s], mk[s]

def ancora(mk):   # âncora horizontal = centro de massa da cabeça/ombros (45% de cima); estável entre os frames
    topo = mk[: max(1, int(mk.shape[0] * 0.45))]; ys, xs = np.where(topo); return xs.mean() + 0.5

quem_lista = ["ela", "ele"] if QUEM == "todos" else [QUEM]
proc = {}
for q in ["ela", "ele"]:                     # os dois são processados para termos a célula em comum
    proc[q] = {a: [reduzir(c) for c in frames[q][a]] for a in ANIMS}
    flat = [(a, k) for a in ANIMS for k in range(len(proc[q][a]))]
    alt = max(proc[q][a][k][0].shape[0] for a, k in flat)
    tira = np.concatenate([np.pad(proc[q][a][k][0], ((0, alt - proc[q][a][k][0].shape[0]), (0, 0), (0, 0))) for a, k in flat], 1)
    pal = np.array(Image.fromarray(tira).quantize(colors=PALETA, method=Image.MEDIANCUT, dither=Image.NONE).convert("RGB")); x = 0
    for a, k in flat:
        cor, mk = proc[q][a][k]; w = cor.shape[1]; proc[q][a][k] = (pal[:cor.shape[0], x:x + w], mk); x += w
meia = alt_max = 0
for q in proc:
    for a in ANIMS:
        for cor, mk in proc[q][a]:
            ax = ancora(mk); meia = max(meia, ax, mk.shape[1] - ax); alt_max = max(alt_max, mk.shape[0])
CW, CH = int(2 * np.ceil(meia)), int(alt_max); COLS = max(len(proc[q][a]) for q in proc for a in ANIMS)
print("célula (igual para os dois):", CW, "x", CH, "| colunas:", COLS, "| linhas:", ANIMS)

metricas = {}
for q in quem_lista:
    atlas = np.zeros((CH * len(ANIMS), CW * COLS, 4), np.uint8); fr = {}
    for r, a in enumerate(ANIMS):
        fr[a] = len(proc[q][a])
        for k, (cor, mk) in enumerate(proc[q][a]):
            h, w = mk.shape; ox = int(round(CW / 2 - ancora(mk))); oy = CH - h; ox = max(0, min(CW - w, ox))
            pad = np.pad(mk, 1); borda = (pad & ~ndi.binary_erosion(pad, structure=ndi.generate_binary_structure(2, 1)))[1:-1, 1:-1]
            cel = np.zeros((h, w, 4), np.uint8); cel[..., :3] = cor; cel[mk, 3] = 255; cel[borda & mk, :3] = OUTLINE
            atlas[r * CH + oy: r * CH + oy + h, k * CW + ox: k * CW + ox + w] = cel
    opaco = atlas[..., 3] > 0; cores = np.unique(atlas[opaco][:, :3], axis=0); assert len(cores) < 255
    idx = np.zeros(atlas.shape[:2], np.uint8); chave = {tuple(c): n + 1 for n, c in enumerate(cores)}
    for (y, x) in zip(*np.where(opaco)): idx[y, x] = chave[tuple(atlas[y, x, :3])]
    pimg = Image.fromarray(idx, "P"); pimg.putpalette(np.concatenate([[0, 0, 0], cores.flatten()]).astype(np.uint8).tolist())
    pimg.save(f"atlas_{q}.png", optimize=True, transparency=0)
    metricas[q] = dict(frames=fr, cores=len(cores))
    print(q, fr, len(cores), "cores")

meta = dict(cell=dict(w=CW, h=CH), rows=ANIMS, cols=COLS, frames={q: metricas[q]["frames"] for q in metricas})
json.dump(meta, open("meta.json", "w"))
if QUEM == "todos":
    js = ("// Atlas de sprites (PNG em base64). 1 imagem por personagem: cada linha = 1 animação, cada célula = 1 frame (%dx%d px).\n"
          "// Linhas: %s. Gerado por montar_atlas.py a partir da folha de poses. Nenhum frame foi duplicado ou inventado.\n"
          "const SPRITE_CELL = { w: %d, h: %d };\nconst SPRITE_FRAMES = %s; // frames reais de cada animação\nconst SPRITES = {\n"
          % (CW, CH, ", ".join(ANIMS), CW, CH, json.dumps(meta["frames"])))
    js += ",\n".join('  %s: "data:image/png;base64,%s"' % (q, base64.b64encode(open(f"atlas_{q}.png", "rb").read()).decode()) for q in ["ele", "ela"]) + "\n};\n"
    open("sprites.js", "w").write(js)
sc = 5
for q in quem_lista:
    at = Image.open(f"atlas_{q}.png").convert("RGBA"); S = Image.new("RGB", (at.width * sc, at.height * sc), (207, 232, 247))
    S.paste(at.resize((at.width * sc, at.height * sc), Image.NEAREST), (0, 0), at.resize((at.width * sc, at.height * sc), Image.NEAREST)); S.save(f"previa_{q}.png")
