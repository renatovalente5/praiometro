"""O desenho do separador Mapa: a terra de cada região, as fronteiras entre regiões e o contorno da costa.

Vem da CAOP oficial (DGT), a mesma do site:
- a terra de cada concelho é a do data/mapa.json do site (já simplificada), juntada por região;
- a região de cada concelho segue a regra do _source/gerar-regioes.js (o distrito, com as excepções escritas à mão);
- as fronteiras entre regiões e o contorno da costa tiram-se da CAOP inteira pelos segmentos partilhados
  (uma fronteira é um segmento que dois concelhos de regiões diferentes usam; a costa, um que só um concelho usa).

Três folhas, cada uma com a sua projecção (equirectangular com cos(lat0), em km): continente, Açores e Madeira.
As praias NÃO vão aqui: a app projecta-as ao abrir, com os mesmos números (src/mapa/geometria.ts), para que uma
praia nova na lista não obrigue a gerar o mapa outra vez.

Precisa do _source/caop-municipios.geojson (o _source/gerar-concelhos.py descarrega-o).
Uso, na pasta movel/: python3 scripts/gerar-mapa.py   →   src/mapa/geometria.json
"""
import json, math, pathlib, unicodedata

MOVEL = pathlib.Path(__file__).resolve().parent.parent
SITE = MOVEL.parent
SAIDA = MOVEL / 'src' / 'mapa' / 'geometria.json'

DISTRITO = {
    'AVEIRO': 'Centro', 'BEJA': 'Alentejo', 'BRAGA': 'Norte', 'BRAGANCA': 'Norte', 'CASTELO BRANCO': 'Centro',
    'COIMBRA': 'Centro', 'FARO': 'Algarve', 'GUARDA': 'Centro', 'LEIRIA': 'Centro', 'LISBOA': 'Lisboa e Setúbal',
    'PORTALEGRE': 'Alentejo', 'PORTO': 'Norte', 'SANTAREM': 'Centro', 'SETUBAL': 'Lisboa e Setúbal',
    'VIANA DO CASTELO': 'Norte', 'VILA REAL': 'Norte', 'VISEU': 'Centro', 'EVORA': 'Alentejo',
}
EXCEPCAO = {'0106': 'Norte', '0107': 'Norte', '0914': 'Norte', '1804': 'Norte', '1813': 'Norte', '1819': 'Norte',
            '1014': 'Lisboa e Setúbal', '1404': 'Lisboa e Setúbal', '1406': 'Lisboa e Setúbal', '1407': 'Lisboa e Setúbal',
            '1409': 'Lisboa e Setúbal', '1415': 'Lisboa e Setúbal', '1416': 'Lisboa e Setúbal',
            '1505': 'Alentejo', '1509': 'Alentejo', '1513': 'Alentejo'}

# Os mesmos números estão em src/mapa/geometria.ts: mudar aqui é mudar lá.
FOLHAS = {
    'continente': dict(lon0=-9.6, lat_top=42.2, lat0=39.6),
    'acores': dict(lon0=-31.35, lat_top=39.8, lat0=38.4),
    'madeira': dict(lon0=-17.35, lat_top=33.15, lat0=32.85),
}


def norm(s):
    s = unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().upper()
    return ' '.join(s.replace('-', ' ').split())


def folha_de(lon, lat):
    if lon < -20: return 'acores'
    if lon < -14: return 'madeira'
    return 'continente'


def proj(folha, lon, lat):
    f = FOLHAS[folha]; k = 111.32
    return ((lon - f['lon0']) * k * math.cos(math.radians(f['lat0'])), (f['lat_top'] - lat) * k)


def regiao_caop(p):
    dico = p['DICO']
    if dico.startswith('3'): return 'Madeira'
    if dico.startswith('4'): return 'Açores'
    if dico in EXCEPCAO: return EXCEPCAO[dico]
    return DISTRITO[norm(p['Distrito'])]


def aneis(geom):
    cs = geom['coordinates']
    return [r for poly in (cs if geom['type'] == 'MultiPolygon' else [cs]) for r in poly]


def dp(pts, tol):
    """Douglas-Peucker numa linha aberta (os anéis partem-se antes: um anel fechado degenera)."""
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy)
    imax, dmax = 0, -1
    for i in range(1, len(pts) - 1):
        px, py = pts[i]
        d = abs(dy * px - dx * py + b[0] * a[1] - b[1] * a[0]) / L if L else math.hypot(px - a[0], py - a[1])
        if d > dmax: imax, dmax = i, d
    if dmax <= tol: return [a, b]
    return dp(pts[:imax + 1], tol)[:-1] + dp(pts[imax:], tol)


def anel_simplificado(pts, tol):
    if len(pts) < 5: return pts
    # partir o anel no ponto mais longe do primeiro (um anel fechado não se simplifica inteiro)
    a = pts[0]; j = max(range(len(pts)), key=lambda i: (pts[i][0] - a[0]) ** 2 + (pts[i][1] - a[1]) ** 2)
    s = dp(pts[:j + 1], tol)[:-1] + dp(pts[j:], tol)
    return s if len(s) >= 4 else pts


def num(v):
    s = f'{v:.2f}'.rstrip('0').rstrip('.')
    return '0' if s in ('-0', '') else s


def linha_d(xy, fechar=False):
    return 'M' + 'L'.join(num(x) + ',' + num(y) for x, y in xy) + ('Z' if fechar else '')


def chave(a, b):
    return (a, b) if a < b else (b, a)


# ——— 1. a região de cada concelho da CAOP (com o DICO), e o centro, para casar com o mapa.json do site
caop = json.load(open(SITE / '_source' / 'caop-municipios.geojson', encoding='utf-8'))
ref = []
for f in caop['features']:
    p = f['properties']; nome = p.get('Concelho') or p.get('MUNICIPIO')
    xs = [c[0] for r in aneis(f['geometry']) for c in r]; ys = [c[1] for r in aneis(f['geometry']) for c in r]
    ref.append(dict(nome=norm(nome), reg=regiao_caop(p), cx=(min(xs) + max(xs)) / 2, cy=(min(ys) + max(ys)) / 2))

# ——— 2. a terra: os concelhos do site, juntados por região; o centro de cada concelho, para o toque no mapa
site = json.load(open(SITE / 'data' / 'mapa.json', encoding='utf-8'))
terra = {k: {} for k in FOLHAS}
centros = {k: [] for k in FOLHAS}
for c in site['concelhos']:
    cx, cy = (c['b'][0] + c['b'][2]) / 2, (c['b'][1] + c['b'][3]) / 2
    cand = [r for r in ref if r['nome'] == norm(c['n'])] or ref
    reg = min(cand, key=lambda r: (r['cx'] - cx) ** 2 + (r['cy'] - cy) ** 2)['reg']
    fo = folha_de(cx, cy)
    d = ''.join(linha_d([proj(fo, lon, lat) for lon, lat in anel], True) for anel in c['f'] if len(anel) >= 3)
    terra[fo][reg] = terra[fo].get(reg, '') + d
    x, y = proj(fo, cx, cy)
    centros[fo].append([round(x, 1), round(y, 1), reg])

# ——— 3. fronteiras entre regiões do continente
seg = {}
for f in caop['features']:
    reg = regiao_caop(f['properties'])
    if reg in ('Açores', 'Madeira'): continue
    for anel in aneis(f['geometry']):
        q = [(round(x, 7), round(y, 7)) for x, y in anel]
        for a, b in zip(q, q[1:]):
            seg.setdefault(chave(a, b), set()).add(reg)
fronteira = [k for k, regs in seg.items() if len(regs) == 2]
viz = {}
for a, b in fronteira:
    viz.setdefault(a, []).append(b); viz.setdefault(b, []).append(a)
usados = set(); linhas = []
for a, b in fronteira:
    if chave(a, b) in usados: continue
    linha = [a, b]; usados.add(chave(a, b))
    for ponta in (0, 1):
        while True:
            fim = linha[-1] if ponta else linha[0]
            prox = [n for n in viz[fim] if chave(fim, n) not in usados]
            if len(prox) != 1 or len(viz[fim]) != 2: break
            usados.add(chave(fim, prox[0]))
            if ponta: linha.append(prox[0])
            else: linha.insert(0, prox[0])
    linhas.append(linha)
bordas = ''.join(linha_d(dp([proj('continente', x, y) for x, y in l], 0.35)) for l in linhas)

# ——— 4. o contorno de cada folha (costa e fronteira com Espanha): os segmentos que só um concelho usa
uso = {}
for f in caop['features']:
    for anel in aneis(f['geometry']):
        q = [(round(x, 7), round(y, 7)) for x, y in anel]
        fo = folha_de(q[0][0], q[0][1])
        if fo == 'madeira' and q[0][1] < 31: continue  # as Selvagens, 300 km a sul, sem praias na lista
        for a_, b_ in zip(q, q[1:]):
            k = chave(a_, b_)
            uso.setdefault(k, [fo, 0]); uso[k][1] += 1
fora = {}
for k, (fo, n) in uso.items():
    if n == 1: fora.setdefault(fo, []).append(k)
contornos = {}
for fo, segs in fora.items():
    viz2 = {}
    for a_, b_ in segs:
        viz2.setdefault(a_, []).append(b_); viz2.setdefault(b_, []).append(a_)
    feitos = set(); ds = []
    for a_, b_ in segs:
        if chave(a_, b_) in feitos: continue
        linha = [a_, b_]; feitos.add(chave(a_, b_))
        while True:
            fim = linha[-1]
            prox = [n_ for n_ in viz2[fim] if chave(fim, n_) not in feitos]
            if not prox: break
            feitos.add(chave(fim, prox[0])); linha.append(prox[0])
        if len(linha) < 4: continue
        xy = [proj(fo, x, y) for x, y in linha]
        tol = 0.6 if fo == 'continente' else 0.15
        xy = anel_simplificado(xy, tol) if linha[0] == linha[-1] else dp(xy, tol)
        xs_ = [x for x, _ in xy]; ys_ = [y for _, y in xy]
        if max(xs_) - min(xs_) < 1.2 and max(ys_) - min(ys_) < 1.2: continue  # ilhéus e bancos de areia
        ds.append(linha_d(xy))
    contornos[fo] = ''.join(ds)

# ——— 5. a caixa do continente (a terra + 8 km) e o sítio do nome de cada região
pts = [tuple(map(float, p.split(','))) for d in terra['continente'].values() for p in d.replace('M', 'L').replace('Z', '').split('L') if p]
xs, ys = [x for x, _ in pts], [y for _, y in pts]
caixa = [round(min(xs) - 8, 1), round(min(ys) - 8, 1), round(max(xs) - min(xs) + 16, 1), round(max(ys) - min(ys) + 16, 1)]
rotulos = {}
for reg in ['Norte', 'Centro', 'Lisboa e Setúbal', 'Alentejo', 'Algarve']:
    cs = [c for c in centros['continente'] if c[2] == reg]
    x = sum(c[0] for c in cs) / len(cs); y = sum(c[1] for c in cs) / len(cs)
    if reg == 'Lisboa e Setúbal': x += 10; y += 12
    if reg == 'Algarve': y += 4
    rotulos[reg] = [round(x, 1), round(y, 1)]

SAIDA.parent.mkdir(parents=True, exist_ok=True)
json.dump(dict(fonte='CAOP (DGT), pelo data/mapa.json do site; gerado por scripts/gerar-mapa.py', folhas=FOLHAS,
               continente=caixa, terra=terra, centros={'continente': centros['continente']}, rotulos=rotulos,
               bordas=bordas, contornos=contornos),
          open(SAIDA, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('regiões', {fo: list(v) for fo, v in terra.items()}, 'concelhos', {k: len(v) for k, v in centros.items()},
      'tamanho', SAIDA.stat().st_size, 'caixa', caixa)
