# -*- coding: utf-8 -*-
"""Bateria de browser do Praiómetro: abre o site num Chrome a sério e mede-o.

    node _build/gerar.js                            primeiro: mede-se também o _site/
    python3 _source/verificar.py                    a bateria toda
    SECCOES=2,4,6g python3 _source/verificar.py     só estas secções

SAI COM 0 (mediu e está bem), 1 (encontrou defeitos) ou 2 (não conseguiu medir).
O 2 existe para a falta de rede de terceiros não passar por defeito do site.

O TEMPO É DE ENSAIO em todas as secções menos na 0: quem responde pela
Open-Meteo é o `_ENSAIO`, aqui em baixo, dentro do próprio browser. A quota
dela é por IP, e com tempo a sério não se consegue pedir chuva só à tarde. A
secção 0 é a que prova que a API verdadeira ainda responde como o site espera.
"""
import atexit, base64, html as _html, http.server, json, math, os, re, subprocess, sys
import threading, time, traceback, urllib.parse as _up
from datetime import datetime, timedelta
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(RAIZ, '_site')
sys.path.insert(0, os.path.join(RAIZ, '_source'))
from cdp import Chrome, descodificar_png, porta_livre


def ler_ficheiro(*partes):
    with open(os.path.join(*partes), encoding='utf8') as f:
        return f.read()


PRAIAS = json.loads(ler_ficheiro(RAIZ, 'data', 'praias.json'))
for _i, _p in enumerate(PRAIAS):
    _p['i'], _p['id'] = _i, '%.4f,%.4f' % (_p['la'], _p['lo'])
PORID = {p['id']: p for p in PRAIAS}
# O cadeado dos endereços: slug -> coordenada, e coordenada -> slug.
CADEADO = json.loads(ler_ficheiro(RAIZ, '_build', 'dados', 'slugs.json'))
SLUG_ID = {v['slug']: k for k, v in CADEADO.items()}
ID_SLUG = {k: v['slug'] for k, v in CADEADO.items()}
# As praias de que as secções se servem.
FURADOURO, MATOSINHOS, NAZARE = '40.8752,-8.6768', '41.1765,-8.6936', '39.5971,-9.0749'

# ------------------------------------------------------------- resultados
falhas, naoMedido = [], []


def erro(m):
    falhas.append(m)
    print('   ✗ ' + m, flush=True)


def semMedida(m):
    """O que não se conseguiu medir não é um defeito, e não conta como tal."""
    naoMedido.append(m)
    print('   · ' + m, flush=True)


def ver(verdade, bem, mal):
    """Uma verificação: diz o que ficou provado, ou então o defeito."""
    if verdade:
        print('  ✓ ' + bem, flush=True)
    else:
        erro(mal)
    return bool(verdade)


# --------------------------------------------------------------- servidor
def _ler_redirects():
    """O _site/_redirects, que é o que a Cloudflare lê: o primeiro que casa vale."""
    r, f = {}, os.path.join(SITE, '_redirects')
    for l in (ler_ficheiro(f).splitlines() if os.path.exists(f) else []):
        c = l.split()
        if len(c) >= 2 and not l.startswith('#') and c[0] not in r:
            r[c[0]] = (c[1], int(c[2]) if len(c) > 2 else 302)
    return r


REENCAMINHAR = _ler_redirects()


class Pedido(http.server.SimpleHTTPRequestHandler):
    """O que a Cloudflare faz com esta pasta: /<slug>/ e /mapa/ são páginas, os
    endereços antigos são um 301 e o /notas.json é o que a secção mandar.

    O `timeout` solta as ligações mudas: o Chrome abre-as adiantadas, sem mandar
    pedido, e uma só prendia o servidor."""
    timeout = 20
    protocol_version = 'HTTP/1.0'
    notas = None            # None: não há (404). Bytes: é isto que se serve.
    presos = {}             # {começo do caminho: Event}: fica por responder até ele se soltar.
    recusar = None          # os caminhos que começam assim levam um 503.
    pedidos = []

    def log_message(self, *a):
        pass

    def translate_path(self, path):
        p = path.split('?', 1)[0].split('#', 1)[0]
        m = re.match(r'^/([a-z0-9]+(?:-[a-z0-9]+)*)/?$', p)
        if m and self.directory == RAIZ:
            if m.group(1) in SLUG_ID:           # as páginas de praia só existem no _site/
                return os.path.join(RAIZ, 'index.html')
            if m.group(1) == 'mapa':
                return os.path.join(SITE, 'mapa', 'index.html')
        return super().translate_path(path)

    def _responder(self, codigo, corpo=b'', tipo='text/plain', **mais):
        self.send_response(codigo)
        self.send_header('Content-Type', tipo)
        self.send_header('Content-Length', str(len(corpo)))
        for k, v in mais.items():
            self.send_header(k.replace('_', '-'), v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(corpo)

    def send_head(self):
        p = self.path.split('?', 1)[0].split('#', 1)[0]
        Pedido.pedidos.append(p)
        if p in REENCAMINHAR:
            destino, codigo = REENCAMINHAR[p]
            return self._responder(codigo, Location=destino)
        for comeco, evento in list(Pedido.presos.items()):
            if p.startswith(comeco):
                evento.wait(300)
        if Pedido.recusar and p.startswith(Pedido.recusar):
            return self._responder(503)
        if p == '/notas.json' and Pedido.notas is not None:
            return self._responder(200, Pedido.notas, 'application/json', Cache_Control='no-store')
        return super().send_head()


class Servidor(http.server.ThreadingHTTPServer):
    # A fila por omissão é de 5, e uma página abre mais ligações do que isso: as
    # que não cabiam levavam reset, e o site arrancava sem o app.js.
    request_queue_size = 64
    daemon_threads = True

    def handle_error(self, pedido, quem):
        pass            # o browser fechou a ligação a meio: não interessa a ninguém


def servir(pasta, porta=None):
    s = Servidor(('127.0.0.1', porta or porta_livre()),
                 lambda *a, **k: Pedido(*a, directory=pasta, **k))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


srv = servir(RAIZ)
BASE = 'http://127.0.0.1:%d' % srv.server_address[1]

# ------------------------------------------------------- o tempo de ensaio
# Corre no browser (antes da página, no lugar do `fetch` para a Open-Meteo) e no
# Node (para escrever o /notas.json). O tempo de cada praia sai da coordenada e
# do dia: as duas contas dão o mesmo, e a lista e o cartão têm de bater certo.
#
# `window.__forcar = {'<la,lo>' ou '*': {<dia> ou '*': {manha:{…}, tarde:{…}} ou {…}}}`
# escolhe o tempo; `window.__rede = {atraso, falhar}` faz de rede lenta ou morta.
_ENSAIO = r"""(function (g) {
  'use strict';
  var BASE = '%(base)s', DIA = 864e5, desvio = %(desvio)d;
  if (desvio && g.document) {
    var D = g.Date, F = function () { return arguments.length ? new (D.bind.apply(D, [null].concat([].slice.call(arguments))))() : new D(D.now() + desvio); };
    F.prototype = D.prototype; F.parse = D.parse; F.UTC = D.UTC; F.now = function () { return D.now() + desvio; };
    g.Date = F;
  }
  function meioDia(iso) { return Date.parse(iso + 'T12:00:00Z'); }
  function acaso(s) {
    for (var h = 0x811c9dc5, i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  var CLIMA = {
    bom:  { ceu: [5, 28],  vento: [7, 15],  ar: [25, 31], prob: [0, 6],   mm: 0 },
    meio: { ceu: [45, 60], vento: [19, 23], ar: [22, 24], prob: [8, 18],  mm: 0 },
    mau:  { ceu: [85, 99], vento: [29, 35], ar: [17, 19], prob: [45, 65], mm: .6 }
  };
  var PARES = [[.40, 'bom', 'bom'], [.55, 'bom', 'meio'], [.65, 'bom', 'mau'], [.80, 'meio', 'meio'], [.90, 'meio', 'mau'], [2, 'mau', 'mau']];
  /* O tempo de uma parte do dia; `k` são os dias desde BASE. */
  function parte(id, k, qual) {
    var f = g.__forcar || {}, de = f[id] || f['*'], d = de && (de[k] || de['*']);
    var x = (d && (d.manha || d.tarde ? d[qual] : d)) || {};
    var r = acaso(id + '|' + k), par = PARES.filter(function (q) { return r < q[0]; })[0];
    var c = CLIMA[x.clima || par[qual === 'manha' ? 1 : 2]];
    var s = function (n, v) { return v[0] + (v[1] - v[0]) * acaso(id + '|' + k + '|' + qual + '|' + n); };
    var p = { ceu: s('c', c.ceu), vento: s('v', c.vento), ar: s('a', c.ar), prob: s('p', c.prob), mm: c.mm, codigo: 0 };
    for (var n in x) p[n] = x[n];
    if (p.rajada == null) p.rajada = p.vento * 1.7;
    if (!p.codigo) p.codigo = p.mm > 0 ? 61 : p.ceu > 80 ? 3 : p.ceu > 30 ? 2 : 0;
    return p;
  }
  var d1 = function (v) { return Math.round(v * 10) / 10; };
  var feitas = {};
  function horas(dia0, nd) {
    if (feitas[dia0 + nd]) return feitas[dia0 + nd];
    var r = [];
    for (var k = 0; k < nd; k++) {
      var d = new Date(meioDia(dia0) + k * DIA).toISOString().slice(0, 10);
      for (var h = 0; h < 24; h++) r.push(d + 'T' + ('0' + h).slice(-2) + ':00');
    }
    return feitas[dia0 + nd] = r;
  }
  function oTempo(id, k0, dia0, nd, hs, ds, mod) {
    var h = { time: horas(dia0, nd) }, d = { time: [] };
    var VAR = {
      temperature_2m: function (p) { return p.ar - 1.4; }, apparent_temperature: function (p) { return p.ar; },
      wind_speed_10m: function (p) { return p.vento; }, wind_gusts_10m: function (p) { return p.rajada; },
      cloud_cover: function (p) { return Math.min(100, p.ceu); }, precipitation_probability: function (p) { return Math.min(100, p.prob); },
      precipitation: function (p, hora) { return (hora >= 9 && hora <= 13) || (hora >= 15 && hora <= 19) ? p.mm / 5 : 0; },
      wind_direction_10m: function () { return 340; }, weather_code: function (p) { return p.codigo; },
      uv_index: function (p, hora) { return Math.max(0, 7 - Math.abs(13 - hora)); }
    };
    var FIXAS = /direction|code|probability|precipitation|cloud/;
    var partes = [];
    for (var k = 0; k < nd; k++) partes.push([parte(id, k0 + k, 'manha'), parte(id, k0 + k, 'tarde')]);
    mod.forEach(function (m, j) {
      hs.forEach(function (v) {
        var f = VAR[v], casas = v === 'precipitation' ? 100 : 10, vezes = (FIXAS.test(v) ? 1 : 1 + (j - 1.5) * .02) * casas;
        h[v + '_' + m] = h.time.map(function (_, i) {
          var hora = i %% 24;
          if (v === 'uv_index' && !/^gfs/.test(m)) return null;      /* a verdadeira também só o tem do GFS */
          return Math.round(f(partes[(i - hora) / 24][hora < 14 ? 0 : 1], hora) * vezes) / casas;
        });
      });
      ds.forEach(function (v) {
        d[v + '_' + m] = partes.map(function (p) { return v === 'precipitation_sum' ? d1(p[0].mm + p[1].mm) : Math.max(p[0].codigo, p[1].codigo); });
      });
    });
    partes.forEach(function (_, i) { d.time.push(h.time[i * 24].slice(0, 10)); });
    return { timezone: 'Europe/Lisbon', utc_offset_seconds: 0, hourly: h, daily: d };
  }
  function oMar(id, la, k0, dia0, nd, hs) {
    var h = { time: horas(dia0, nd) };
    hs.forEach(function (v) {
      h[v] = h.time.map(function (_, i) {
        var k = k0 + Math.floor(i / 24), t = k0 * 24 + i;
        if (v === 'sea_surface_temperature') return d1(Math.min(21, 15 + (42.2 - la) * .9));
        if (v === 'wave_height') { var p = parte(id, k, i %% 24 < 14 ? 'manha' : 'tarde'); return d1(p.ondas != null ? p.ondas : .6 + .8 * acaso(id + '|' + k + '|o')); }
        return Math.round((1.25 + .35 * Math.sin(t / 56)) * Math.cos(2 * Math.PI * (t - la) / 12.4206) * 100) / 100;
      });
    });
    return { timezone: 'Europe/Lisbon', utc_offset_seconds: 0, hourly: h };
  }
  function responder(url) {
    var u = new URL(url), q = u.searchParams, lista = function (n) { return (q.get(n) || '').split(',').filter(Boolean); };
    var las = lista('latitude'), los = lista('longitude'), nd = +(q.get('forecast_days') || 7), mar = /^marine/.test(u.hostname);
    /* no Node o relógio é o da máquina, e a bateria pode passar da meia-noite */
    var a = new Date(), hoje = g.document ? a.getFullYear() + '-' + ('0' + (a.getMonth() + 1)).slice(-2) + '-' + ('0' + a.getDate()).slice(-2) : BASE;
    var k0 = Math.round((meioDia(hoje) - meioDia(BASE)) / DIA);
    var r = las.map(function (la, i) {
      var id = (+la).toFixed(4) + ',' + (+los[i]).toFixed(4);
      return mar ? oMar(id, +la, k0, hoje, nd, lista('hourly')) : oTempo(id, k0, hoje, nd, lista('hourly'), lista('daily'), lista('models'));
    });
    return r.length === 1 ? r[0] : r;
  }
  if (!g.document) { g.Ensaio = { responder: responder }; return; }

  /* O controlo dos mapas não sai do app.js: apanha-se à passagem, para se poder
     perguntar onde está cada praia e tocar-lhe. */
  var M;
  Object.defineProperty(g, 'Mapa', { configurable: true, get: function () { return M; }, set: function (v) {
    var abrir = v.abrir;
    v.abrir = function (alvo, o) { return abrir.call(v, alvo, o).then(function (m) { g[alvo.id === 'mapa-tela' ? '__mapa' : '__onde'] = m; return m; }); };
    M = v;
  } });
  var rede = g.fetch.bind(g);
  g.__pedidos = [];                                /* {u, n: quantas praias, t} */
  g.__rede = { atraso: 25, falhar: false };        /* valores, ou funções do endereço */
  g.fetch = function (u, o) {
    var url = String(u && u.url || u);
    if (url.indexOf('open-meteo.com') < 0) {
      var r = rede(u, o);
      if (/\/data\/praias\.json/.test(url)) r.then(function (x) { return x.clone().json(); }).then(function () { setTimeout(function () { g.__lista = true; }, 0); }, function () { });
      return r;
    }
    var R = g.__rede, vale = function (x) { return typeof x === 'function' ? x(url) : x; }, falha = vale(R.falhar) || navigator.onLine === false;
    g.__pedidos.push({ u: url, n: new URL(url).searchParams.get('latitude').split(',').length, t: Date.now() });
    return new Promise(function (ok, mal) {
      setTimeout(function () {
        if (falha) mal(new TypeError('Failed to fetch'));
        else ok(new Response(JSON.stringify(responder(url)), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }, vale(R.atraso));
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);"""

try:
    from zoneinfo import ZoneInfo
    _LISBOA = ZoneInfo('Europe/Lisbon')
except Exception:                       # sem a base dos fusos: vale o relógio da máquina
    _LISBOA = None
AGORA = datetime.now(_LISBOA)
HOJE = AGORA.strftime('%Y-%m-%d')


def dia(k):
    """A data de hoje a `k` dias, como o site a escreve."""
    return (datetime.strptime(HOJE, '%Y-%m-%d') + timedelta(days=k)).strftime('%Y-%m-%d')


def ensaio(hora=10):
    """O script de ensaio, com o relógio da página posto às `hora`h05 de hoje: o que
    se mede não pode depender da hora a que se corre a bateria."""
    alvo = AGORA.replace(hour=hora, minute=5, second=0, microsecond=0)
    return _ENSAIO % {'base': HOJE, 'desvio': round((alvo - AGORA).total_seconds() * 1000)}


def node(codigo):
    """Corre JavaScript no Node, com o modelo, as notas e o tempo de ensaio à mão."""
    antes = ("require(%s);require(%s);" % (json.dumps(os.path.join(RAIZ, 'assets/js/modelo.js')),
                                         json.dumps(os.path.join(RAIZ, 'assets/js/notas.js'))))
    r = subprocess.run(['node', '-e', antes + _ENSAIO % {'base': HOJE, 'desvio': 0} + ';' + codigo],
                       capture_output=True, text=True, env=dict(os.environ, TZ='Europe/Lisbon'))
    if r.returncode:
        raise RuntimeError('o Node falhou: ' + r.stderr.strip()[-600:])
    return r.stdout


_guardadas = {}


def notas(como='boas'):
    """O que o servidor responde em /notas.json.

    'boas': as notas do tempo de ensaio, as mesmas do cartão. 'outras': notas que
    não são as do cartão, para se ver qual das duas manda. None: não há ficheiro."""
    if como is None:
        Pedido.notas = None
        return None
    if 'boas' not in _guardadas:
        _guardadas['boas'] = json.loads(node(r"""
          var P = JSON.parse(require('fs').readFileSync(%s, 'utf8')), N = globalThis.Notas, dias = %s, n = [], m = [], d = [];
          var linhas = P.map(function (p) {
            return N.daPraia(p, Ensaio.responder(N.urlTempo([p], 6)), p.m ? Ensaio.responder(N.urlMar([p], 6)) : null, dias);
          });
          dias.forEach(function (_, k) {
            [n, m, d].forEach(function (s, q) { s.push(N.codificar(linhas.map(function (l) { return l[k][q]; }))); });
          });
          process.stdout.write(JSON.stringify({ v: 1, t: 0, k: N.chave(P), dias: dias, n: n, m: m, d: d }));
        """ % (json.dumps(os.path.join(RAIZ, 'data', 'praias.json')), json.dumps([dia(k) for k in range(6)]))))
    f = json.loads(json.dumps(_guardadas['boas']))
    # Feitas às 9h de hoje: o relógio da página anda pelas 10.
    f['t'] = int(AGORA.replace(hour=9, minute=0, second=0, microsecond=0).timestamp())
    if como == 'outras':
        for s in ('n', 'm', 'd'):
            f[s] = [''.join(' ' if x == ' ' else chr(35 + (ord(x) - 35 + 41) % 101) for x in l) for l in f[s]]
    Pedido.notas = json.dumps(f).encode()
    return f


def contas(id, forcar=None):
    """O que o modelo diz desta praia nos seis dias, com o tempo de ensaio (ou o
    `forcar`): as notas, os vetos, e que linhas de cada parte têm de levar marca.

    Leva marca o fator abaixo de 0,40 do que vale, o que um veto nomeia, e a chuva
    a partir de 0,5 mm. O veto do dia só desce às partes se nenhuma o carregar."""
    return json.loads(node(r"""
      globalThis.__forcar = %s;
      var N = globalThis.Notas, M = globalThis.Modelo, p = %s;
      var VETO = { 'chuva quase certa': 'chuva', 'chuva a sério': 'chuva', 'vento demasiado forte': 'vento', 'rajadas perigosas': 'vento', 'frio a mais': 'ar', 'mar muito cavado': 'agua' };
      var cons = M.consenso(Ensaio.responder(N.urlTempo([p], 6)), N.MODELOS), mar = p.m ? Ensaio.responder(N.urlMar([p], 6)) : null;
      process.stdout.write(JSON.stringify(%s.map(function (iso) {
        var a = M.avaliarDia(cons, mar, p, iso), tem = function (v, id) { return v.vetos.some(function (t) { return VETO[t] === id; }); };
        var molhada = a.partes.some(function (q) { return tem(q.v, 'chuva') || q.d.mm >= .5; });
        return { n: a.v.nota, vetos: a.v.vetos, perigos: a.v.perigos, partes: a.partes.map(function (q) {
          return { n: q.v.nota, mm: q.d.mm, marcas: q.v.factores.filter(function (x) {
            return (x.pontos != null && x.pontos / x.peso < .4) || tem(q.v, x.id) || (x.id === 'chuva' && (q.d.mm >= .5 || (!molhada && tem(a.v, 'chuva') && q.d.mm > 0)));
          }).map(function (x) { return x.nome; }) }; }) };
      })));""" % (json.dumps(forcar or {}), json.dumps(PORID[id]), json.dumps([dia(k) for k in range(6)]))))


def nota(f, id, k=0, qual='n'):
    """A nota da praia `id` no dia `k`, lida de um ficheiro de notas."""
    x = ord(f[qual][k][PORID[id]['i']]) - 35
    return x if x >= 0 else None


def cor(n):
    return None if n is None else 'verde' if n >= 70 else 'amarelo' if n >= 45 else 'vermelho'


def palavra(f, id, k=0):
    """O que o cartão tem de dizer: a palavra do dia, ou a parte melhor se as cores das duas diferirem."""
    m, d = nota(f, id, k, 'm'), nota(f, id, k, 'd')
    if cor(m) != cor(d):
        return 'Melhor de manhã' if m > d else 'Melhor de tarde'
    return {'verde': 'Dia de praia', 'amarelo': 'Assim-assim',
            'vermelho': 'Não vale a pena' if k else 'Hoje não'}[cor(nota(f, id, k))]


# --------------------------------------------------------------- o browser
class Saltar(Exception):
    """A secção não tem como continuar: o porquê já foi dito."""


_abertos, _comWebGL = [], []


def novo(larg=1280, alt=900, tema='light', webgl=False, hora=10, real=False, antes='', pagina='/', base=None):
    """Um Chrome novo, já na página. Com `real`, a rede e o relógio são os verdadeiros.

    Sem `webgl` o mapa é o desenho em SVG, que é leve: só o leva quem mede o mapa."""
    c = Chrome(porta=porta_livre(), webgl=webgl)
    _abertos.append(c)
    c.base, c.real = base or BASE, real
    c.cmd('Page.enable')
    c.cmd('Network.enable')
    c.cmd('Emulation.setTimezoneOverride', timezoneId='Europe/Lisbon')
    if webgl and not _comWebGL:         # sem ele o mapa não abre, e a culpa é desta máquina
        if not c.js("!!document.createElement('canvas').getContext('webgl2')"):
            semMedida('este Chrome não tem WebGL, e o que precisa do mapa a sério fica por medir')
            raise Saltar()
        _comWebGL.append(1)
    tamanho(c, larg, alt)
    vestir(c, tema)
    if not real:
        c.cmd('Page.addScriptToEvaluateOnNewDocument', source=ensaio(hora))
    if antes:
        c.cmd('Page.addScriptToEvaluateOnNewDocument', source=antes)
    if pagina:
        ir(c, pagina)
    return c


def fechar(c):
    if c in _abertos:
        _abertos.remove(c)
    c.fechar()


def tamanho(c, larg, alt):
    """Abaixo de 1000 px é um telemóvel, com toque; daí para cima, um computador."""
    c.larg, c.alt, c.movel = larg, alt, larg < 1000
    c.cmd('Emulation.setDeviceMetricsOverride', width=larg, height=alt, deviceScaleFactor=1, mobile=c.movel)
    c.cmd('Emulation.setTouchEmulationEnabled', enabled=c.movel, **({'maxTouchPoints': 5} if c.movel else {}))


def vestir(c, tema):
    """O tema do sistema: light ou dark."""
    c.cmd('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': tema}])


def folga():
    """Quanto se esticam os prazos com a máquina ocupada: um processador à espera
    de vez não pode passar por um defeito do site."""
    return max(1.0, min(8.0, os.getloadavg()[0] / (os.cpu_count() or 1)))


def esperar(c, expr, prazo=12.0, cada=.05):
    """Espera pelo que interessa, e nunca um tempo à sorte: devolve o valor, ou None."""
    fim = time.time() + prazo * folga()
    while True:
        try:
            v = c.js(expr)
        except RuntimeError as e:
            if 'SyntaxError' in str(e):
                raise                   # uma gralha na expressão não é «ainda não»
            v = None                    # a página está a mudar por baixo
        if v:
            return v
        if time.time() > fim:
            return None
        time.sleep(cada)


_PRONTA = ("!window.__velha && document.readyState === 'complete' && (window.__lista || (!window.__rede &&"
           " performance.getEntriesByType('resource').some(function(e){ return /praias\\.json/.test(e.name) && e.responseEnd > 0; })))")


def ir(c, caminho='/', pronta=_PRONTA):
    """Abre a página e espera que ela tenha a lista das praias."""
    c.js('window.__velha = 1')
    c.cmd('Page.navigate', url=caminho if '://' in caminho else c.base + caminho)
    if pronta and not esperar(c, pronta, 30):
        erro('%s não acabou de abrir em 30 s' % caminho)
        raise Saltar()


def ponto(c, alvo, n=0):
    """O meio de um elemento no ecrã, com a certeza de que é ele que lá está.

    Rola-se até ele só pelo que uma pessoa consegue rolar: o `scrollIntoView` também
    mexe no que tem `overflow: hidden`, e dava por bom um botão fora do alcance."""
    r = c.js(r"""(function(s, n){
      var e = document.querySelectorAll(s)[n]; if(!e) return {porque: 'não existe'};
      function onde(){
        var r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        if(!r.width || !r.height) return {porque: 'não se vê'};
        var t = document.elementFromPoint(x, y);
        if(t && (t === e || e.contains(t))) return {x: x, y: y};
        return {porque: t ? 'está tapado por <' + t.tagName.toLowerCase() + (t.id ? '#' + t.id : '') + ' class="' + (t.getAttribute('class') || '') + '">' : 'está fora do ecrã'};
      }
      var o = onde();
      if(o.porque){
        var presos = [];
        for(var p = e.parentElement; p; p = p.parentElement){ var cs = getComputedStyle(p);
          if(/hidden|clip/.test(cs.overflowX + cs.overflowY)) presos.push([p, p.scrollLeft, p.scrollTop, cs]); }
        e.scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'});
        presos.forEach(function(x){ if(/hidden|clip/.test(x[3].overflowX)) x[0].scrollLeft = x[1]; if(/hidden|clip/.test(x[3].overflowY)) x[0].scrollTop = x[2]; });
        o = onde(); }
      return o;})(%s, %d)""" % (json.dumps(alvo), n))
    if r.get('porque'):
        erro('não se consegue carregar em %s: %s' % (alvo, r['porque']))
        raise Saltar()
    return r['x'], r['y']


def clicar(c, alvo, n=0):
    """Carrega a sério: com o dedo no telemóvel, com o rato no computador.

    Um `.click()` em JavaScript não move o foco nem repara no que está por cima."""
    x, y = alvo if isinstance(alvo, tuple) else ponto(c, alvo, n)
    c.js("window.__clique = 0; addEventListener('click', function(){ window.__clique = 1; }, {capture: true, once: true})")
    if c.movel:
        c.cmd('Input.dispatchTouchEvent', type='touchStart', touchPoints=[{'x': x, 'y': y}])
        c.cmd('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
    else:
        c.cmd('Input.dispatchMouseEvent', type='mouseMoved', x=x, y=y)
        for t in ('mousePressed', 'mouseReleased'):
            c.cmd('Input.dispatchMouseEvent', type=t, x=x, y=y, button='left', clickCount=1)
    esperar(c, 'window.__clique !== 0', 2)      # o toque só vira clique um instante depois
    time.sleep(.05)


_TECLAS = {'Enter': 13, 'Tab': 9, 'Escape': 27, 'Backspace': 8, 'End': 35, 'Home': 36,
           'ArrowLeft': 37, 'ArrowUp': 38, 'ArrowRight': 39, 'ArrowDown': 40}


def tecla(c, nome, vezes=1, shift=False):
    k = dict(key=nome, code=nome, windowsVirtualKeyCode=_TECLAS[nome], modifiers=8 if shift else 0)
    if nome != 'Escape':        # com o código nativo, o Escape esconde a janela no Chrome do Mac
        k['nativeVirtualKeyCode'] = _TECLAS[nome]
    for _ in range(vezes):
        if nome == 'Enter':             # sem o texto, o Enter não carrega num botão
            c.cmd('Input.dispatchKeyEvent', type='keyDown', text='\r', **k)
        else:
            c.cmd('Input.dispatchKeyEvent', type='rawKeyDown', **k)
        c.cmd('Input.dispatchKeyEvent', type='keyUp', **k)
        time.sleep(.03)


def escrever(c, texto):
    """Escreve na procura, no lugar do que lá estiver."""
    if c.js("document.activeElement.id") != 'procura':
        clicar(c, '#procura')
    c.js("document.getElementById('procura').select()")
    if texto:
        c.cmd('Input.insertText', text=texto)
    else:
        tecla(c, 'Backspace')
    time.sleep(.05)


def foco(c):
    """Quem tem o foco: o id, senão a classe, senão a etiqueta."""
    return c.js("(function(a){ return a.id ? '#' + a.id : a.className ? '.' + String(a.className).trim().split(/\\s+/)[0]"
                " : a.tagName.toLowerCase(); })(document.activeElement)")


_CARTAO = r"""(function(id, nome){ var g = {};
  try { g = JSON.parse(localStorage.getItem('pm:praia') || '{}'); } catch(e) {}
  return (!id || g.id === id) && !document.getElementById('resultado').hidden
    && (!nome || document.getElementById('v-praia').textContent === nome)
    && !!document.querySelector('#v-partes button.bloco__cabeca, #v-partes .partes__sem');})(%s, %s)"""


def cartao(c, id=None, prazo=15.0):
    """Espera pelo cartão DESTA praia já com a previsão dela, e devolve o que ele diz."""
    if not esperar(c, _CARTAO % (json.dumps(id), json.dumps(id and PORID[id]['n'])), prazo):
        (semMedida if c.real else erro)('a previsão de %s não chegou ao cartão: %s'
                                        % (id and PORID[id]['n'] or 'uma praia', ler(c)))
        raise Saltar()
    parado(c)
    return ler(c)


def parado(c):
    """Espera pelo fim das animações (o sol do mostrador, o seletor dos dias)."""
    esperar(c, "!document.getAnimations().some(function(a){ return a.playState === 'running' && a.effect"
               " && a.effect.getComputedTiming().iterations !== Infinity; })", 3)
    esperar(c, "(function(){ var n = (document.querySelector('.dial__nota') || {}).textContent || '', v = window.__visto;"
               " window.__visto = n; return v === n; })()", 3, .12)


def ler(c):
    """O que a página diz, num dicionário."""
    return c.js(r"""(function(){
      var $ = function(s){ return document.querySelector(s); }, S = function(s, d){ return [].slice.call((d || document).querySelectorAll(s)); };
      var limpo = function(e){ return e ? e.textContent.trim().replace(/\s+/g, ' ') : null; };
      var t = function(s, d){ var e = (d || document).querySelector(s); return e && !e.closest('[hidden]') ? limpo(e) : null; };
      var num = function(x){ return x == null || x === '' ? null : +x; }, g = '';
      try { g = JSON.parse(localStorage.getItem('pm:praia') || '{}').id || ''; } catch(e) {}
      var r = $('#resultado');
      return { caminho: location.pathname + location.hash, titulo: document.title, vista: document.body.dataset.vista,
        aberto: !!r && !r.hidden, praia: t('#v-praia'), dia: t('#v-dia'), nota: num(t('.dial__nota')), palavra: t('.dial__palavra'),
        cor: document.body.dataset.cor || null, estado: t('#procura-estado') || '', antiga: t('#v-antiga'), aviso: t('#v-aviso'), semMar: t('#v-sem-mar'),
        partes: S('#v-partes .bloco').map(function(b){ return { id: b.dataset.parte, nota: num(t('.bloco__nota', b)), palavra: t('.bloco__palavra', b),
          cor: ((b.className.match(/parte--(\w+)/) || [])[1]) || null, passou: b.classList.contains('bloco--passou'),
          aberto: ($('#cab-' + b.dataset.parte) || document.body).getAttribute('aria-expanded') === 'true' }; }),
        dias: S('#dias .dia').map(function(d){ return { nome: t('.dia__nome', d), nota: num(t('.dia__nota', d)), lido: d.getAttribute('aria-label'), sel: d.getAttribute('aria-selected') === 'true' }; }),
        guardada: g };})()""")


def sugestoes(c):
    """As sugestões à vista: {i, c, nome, meta, nota, alias, marcada}."""
    return c.js(r"""(function(){ var l = document.getElementById('sugestoes'); if(l.hidden) return [];
      return [].slice.call(l.children).map(function(s){ var t = function(q){ var e = s.querySelector(q); return e ? e.textContent.trim() : null; };
        return { i: s.dataset.i == null ? null : +s.dataset.i, c: s.dataset.c || null, titulo: s.classList.contains('sugestao--titulo'),
          nome: (t('.sugestao__nome') || '').slice(0, (t('.sugestao__nome') || '').length - (t('.sugestao__alias') || '').length) || null, alias: t('.sugestao__alias'), meta: t('.sugestao__meta'), nota: t('.sugestao__nota .pas'),
          marcada: s.getAttribute('aria-selected') === 'true' }; });})()""")


def escolher(c, id):
    """Escolhe a praia como uma pessoa: escreve-lhe o nome e carrega nela."""
    escrever(c, PORID[id]['n'])
    alvo = '#sugestoes [data-i="%d"]' % PORID[id]['i']
    if not esperar(c, 'document.querySelector(%s)' % json.dumps(alvo) + ' && 1', 5):
        erro('escrever «%s» não mostra essa praia: %s' % (PORID[id]['n'], [s['nome'] for s in sugestoes(c)]))
        raise Saltar()
    clicar(c, alvo)
    return cartao(c, id)


def autorizar(c, la, lo):
    """Dá a localização à página, e põe a pessoa ali."""
    c.cmd('Browser.grantPermissions', origin=c.base, permissions=['geolocation'])
    c.cmd('Emulation.setGeolocationOverride', latitude=la, longitude=lo, accuracy=20)


# ---------------------------------------------------------------- contraste
# MEDE-SE O PÍXEL, E NÃO O CSS: subir pelos antepassados à procura de um
# `background-color` é cego a gradientes, a transparências e a tudo o que está
# por cima. Pinta-se o texto de transparente, tira-se uma fotografia, e lê-se o
# fundo nos pontos onde a letra estava. Fica o pior de cada elemento.
_MARCAR = r"""(function(dentro){
  var nos = [];
  /* Sem transições: uma cor a meio do caminho não é a cor de coisa nenhuma. */
  if(!document.getElementById('medir-quieto')){ var q = document.createElement('style'); q.id = 'medir-quieto';
    q.textContent = '*,*::before,*::after{transition:none!important}'; document.head.appendChild(q); }
  document.querySelectorAll('body *').forEach(function(n){
    if(dentro && !n.closest(dentro)) return;
    var t = [...n.childNodes].filter(function(k){return k.nodeType===3;}).map(function(k){return k.textContent;}).join('').trim();
    if(!t) return;
    var cs = getComputedStyle(n);
    if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity===0) return;
    var r = n.getBoundingClientRect();
    if(!r.width||!r.height) return;
    /* Texto só para leitores de ecrã: ninguém o vê. */
    if(r.width<=2&&r.height<=2) return;
    if(cs.clipPath&&cs.clipPath.indexOf('inset(50%%')===0) return;
    /* Os pontos saem das LINHAS do texto, e só vale o ponto onde o browser diz
       que é este elemento que lá está (nem cortado, nem tapado por outro). */
    var pontos = [];
    [...n.childNodes].forEach(function(k){
      if(k.nodeType!==3 || !k.textContent.trim()) return;
      var rg = document.createRange(); rg.selectNodeContents(k);
      [...rg.getClientRects()].forEach(function(b){
        if(b.width<=1 || b.height<=1) return;
        var nx = Math.max(2, Math.min(5, Math.floor(b.width/12)+2)), ny = Math.max(2, Math.min(3, Math.floor(b.height/6)+1));
        for(var ix=0; ix<nx; ix++) for(var iy=0; iy<ny; iy++){
          var x = b.left+1 + (b.width-2)*ix/(nx-1), y = b.top+1 + (b.height-2)*iy/(ny-1);
          if(x<0||y<0||x>=innerWidth||y>=innerHeight) continue;
          var alvo = document.elementFromPoint(x, y);
          if(alvo && (alvo===n || n.contains(alvo))) pontos.push([Math.round(x), Math.round(y)]);
        }
      });
    });
    if(!pontos.length) return;
    var svg = n.ownerSVGElement != null;       /* no SVG quem pinta o texto é o `fill` */
    var quem = n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + '.'
      + String(n.className.baseVal !== undefined ? n.className.baseVal : n.className).trim().split(/\s+/).filter(Boolean).slice(0,2).join('.');
    nos.push({ t: t.slice(0,24), quem: quem.replace(/\.$/, ''), cor: (svg && cs.fill && cs.fill !== 'none') ? cs.fill : cs.color,
               px: parseFloat(cs.fontSize), peso: +cs.fontWeight, pontos: pontos });
    n.setAttribute('data-medir','1');
  });
  var st = document.createElement('style'); st.id = 'medir-fundo';
  st.textContent = '[data-medir]{color:transparent!important;fill:transparent!important;'
                 + 'text-shadow:none!important;-webkit-text-stroke-color:transparent!important;}';
  document.head.appendChild(st);
  return { nos: nos, larg: innerWidth, alt: innerHeight };})(%s)"""

_DESMARCAR = r"""(function(){
  var s = document.getElementById('medir-fundo'); if(s) s.remove();
  document.querySelectorAll('[data-medir]').forEach(function(n){ n.removeAttribute('data-medir'); });
  return 1;})()"""

# Onde está tudo, e quanto rolou cada rolo: se isto mudar entre ler os pontos e
# tirar a fotografia, os pontos apontam para outro sítio.
_ASSINATURA = r"""(function(){
  var cx = function(s){ var e = document.querySelector(s); if(!e) return '-'; var b = e.getBoundingClientRect(); return Math.round(b.top) + ',' + Math.round(b.height); };
  return [document.querySelectorAll('body *').length, Math.round(document.body.getBoundingClientRect().height), scrollY, cx('.dias'), cx('#v-partes'), cx('#melhores')]
    .concat(['#lado', '.favoritos__lista', '.sugestoes'].map(function(s){ var e = document.querySelector(s); return e ? e.scrollLeft + ',' + e.scrollTop : '-'; })).join('|');})()"""


def _lum(c):
    def f(v):
        v /= 255.0
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2])


def _rgba(txt):
    n = [float(x) for x in re.findall(r'[\d.]+', txt or '')]
    if len(n) < 3:
        return None
    return (n[0], n[1], n[2], n[3] if len(n) > 3 else 1.0)


def razao(a, b):
    """O contraste entre duas cores, como a WCAG o conta."""
    a, b = _lum(a), _lum(b)
    return (max(a, b) + .05) / (min(a, b) + .05)


def fotografar(c):
    """(largura, altura, ler(x, y)) do que está no ecrã, e os bytes do PNG."""
    png = base64.b64decode(c.cmd('Page.captureScreenshot', format='png', optimizeForSpeed=True)['data'])
    return descodificar_png(png), png


def contraste(c, dentro='', tentativa=0):
    """Os textos no ecrã (ou só os que estão `dentro` de um elemento) abaixo do mínimo
    da WCAG: 4,5:1, e 3:1 nas letras grandes."""
    antes = c.js(_ASSINATURA)
    d = c.js(_MARCAR % json.dumps(dentro))
    (larguraPx, _, pixel), png = fotografar(c)
    c.js(_DESMARCAR)
    if c.js(_ASSINATURA) != antes:
        if tentativa < 2:
            time.sleep(1.0)
            return contraste(c, dentro, tentativa + 1)
        erro('a página não parou quieta o tempo suficiente para medir o contraste')
        return []
    escala = larguraPx / float(d['larg'])
    maus = []
    for n in d['nos']:
        f = _rgba(n['cor'])
        if not f:
            continue
        pior, piorFundo = None, None
        for (x, y) in n['pontos']:
            fundo = pixel(int(x * escala), int(y * escala))
            if fundo is None:
                continue
            r = razao([f[i] * f[3] + fundo[i] * (1 - f[3]) for i in range(3)], fundo)
            if pior is None or r < pior:
                pior, piorFundo = r, fundo
        if pior is None:
            continue
        grande = n['px'] >= 24 or (n['px'] >= 18.66 and n['peso'] >= 700)
        if pior < (3 if grande else 4.5):
            maus.append('%s <%s> @%dpx %.2f sobre rgb%s' % (n['t'], n['quem'], round(n['px']), pior, tuple(piorFundo)))
    if maus:
        # A fotografia sem texto, que é o que o medidor viu: a Action guarda-a.
        try:
            os.makedirs('/tmp/contraste', exist_ok=True)
            nome = '/tmp/contraste/%d.png' % (len(os.listdir('/tmp/contraste')) + 1)
            with open(nome, 'wb') as f:
                f.write(png)
            maus[0] += '  [%s]' % nome
        except OSError:
            pass
    c.medidos = len(d['nos'])
    return maus[:8]


def rolar(c, y):
    """Rola o que rola: a página no telemóvel, o painel no computador."""
    c.js("(function(e){ e.scrollTo ? e.scrollTo({top: %d, behavior: 'instant'}) : 0; })(%s)"
         % (y, 'window' if c.movel else "document.getElementById('lado')"))


def altura_rolavel(c):
    return c.js("(function(e){ return [e.scrollHeight, e.clientHeight]; })(%s)"
                % ('document.documentElement' if c.movel else "document.getElementById('lado')"))


def contraste_todo(c, onde):
    """O contraste da página inteira, ecrã a ecrã até ao fundo."""
    alto, janela = altura_rolavel(c)
    y, maus, vistos = 0, [], 0
    while True:
        rolar(c, y)
        time.sleep(.05)
        maus += [m for m in contraste(c) if m not in maus]
        vistos += c.medidos
        if y + janela >= alto - 1:
            break
        y += int(janela * .8)
    rolar(c, 0)
    return ver(not maus and vistos > 8, 'contraste, %s: %d textos medidos, todos se leem' % (onde, vistos),
               'contraste, %s: %s' % (onde, maus or 'só %d textos medidos' % vistos))


# ----------------------------------------------------------------- secções
_SECCOES = []


def seccao(nome, titulo):
    def guardar(f):
        _SECCOES.append((nome, titulo, f))
        return f
    return guardar


# As partes do dia e as horas delas, lidas do modelo: escritas aqui à mão
# passavam a mentir no dia em que ele mudasse.
PARTES = json.loads(node("process.stdout.write(JSON.stringify(globalThis.Modelo.PARTES))"))


# =========================================================================
@seccao('1', 'arranque, procura e escolha')
def _():
    f = notas()
    for larg, alt, tema in ((375, 812, 'light'), (1280, 900, 'light')):
        rot = '%d px' % larg
        c = novo(larg, alt, tema)
        d = escolher(c, FURADOURO)
        certo = [nota(f, FURADOURO, k) for k in range(6)]
        ver([x['nota'] for x in d['dias']] == certo and d['nota'] == certo[0] and d['palavra'] == palavra(f, FURADOURO),
            '%s: o cartão diz %s, «%s», e os seis dias levam a nota' % (rot, d['nota'], d['palavra']),
            '%s: o cartão devia dizer %s «%s» com os dias %s, e diz %s «%s» com %s'
            % (rot, certo[0], palavra(f, FURADOURO), certo, d['nota'], d['palavra'], [x['nota'] for x in d['dias']]))
        ver([(p['nota'], p['cor']) for p in d['partes']] == [(nota(f, FURADOURO, 0, q), cor(nota(f, FURADOURO, 0, q))) for q in 'md'],
            '%s: a manhã e a tarde com a nota e a cor delas' % rot, '%s: as partes dizem %s' % (rot, d['partes']))
        antes = contraste(c)
        clicar(c, '#cab-manha')
        time.sleep(.3)
        depois = contraste(c)
        ver(not antes and not depois, '%s: contraste, com os números fechados e abertos' % rot,
            '%s: contraste %s' % (rot, antes + depois))
        fechar(c)


# O ENDEREÇO DE CADA PRAIA. Abrir /<slug>/ abre ESSA praia e não a última; os
# endereços de antes (/#Praia%20do%20Furadouro) passam para o novo sem esperar
# pela previsão; e o título do separador é o <title> da página gerada.
def titulo_gerado(caminho):
    m = re.search(r'<title>([^<]*)</title>', ler_ficheiro(SITE, caminho.strip('/'), 'index.html'))
    return _html.unescape(m.group(1))


@seccao('1b', 'o endereço de cada praia')
def _():
    notas()
    c = novo(pagina='/%s/' % ID_SLUG[MATOSINHOS])
    cartao(c, MATOSINHOS)
    slug = '/%s/' % ID_SLUG[FURADOURO]
    ir(c, slug)
    d = cartao(c, FURADOURO)
    ver(d['caminho'] == slug and d['titulo'] == titulo_gerado(slug),
        '%s abre a Praia do Furadouro, e não a última vista, com o título «%s»' % (slug, d['titulo']),
        '%s ficou em %s com o título «%s», e o da página gerada é «%s»' % (slug, d['caminho'], d['titulo'], titulo_gerado(slug)))
    d = escolher(c, NAZARE)
    esp = '/%s/' % ID_SLUG[NAZARE]
    ver(d['caminho'] == esp and d['titulo'] == titulo_gerado(esp), 'escolher escreve o endereço %s e o título dele' % esp,
        'escolher a Nazaré deixou %s, «%s»' % (d['caminho'], d['titulo']))

    # O antigo passa para o novo mesmo sem previsão nenhuma. Sem notas e com a
    # Open-Meteo morta, só a conversão do arranque pode mudar o endereço.
    notas(None)
    c = novo(antes='__rede.falhar = true;', pagina='/#Praia%20do%20Furadouro')
    esperar(c, "/consegui/.test(document.getElementById('procura-estado').textContent)")
    d = ler(c)
    ver(d['caminho'] == slug and 'consegui' in d['estado'], '/#Praia%%20do%%20Furadouro passa para %s, mesmo sem previsão' % slug,
        '/#Praia%%20do%%20Furadouro ficou em %s, e o ecrã diz «%s»' % (d['caminho'], d['estado']))
    # Nome repetido: a coordenada desempata. Usa-se a última do ficheiro, para o
    # nome sozinho (que cai na primeira) não acertar por acaso.
    alvo = [p for p in PRAIAS if p['n'] == 'Praia dos Pescadores'][-1]
    ir(c, '/#%s@%s' % (_up.quote(alvo['n']), alvo['id']))
    d = ler(c)
    ver(d['caminho'] == '/%s/' % ID_SLUG[alvo['id']], 'num nome repetido, a coordenada leva a /%s/' % ID_SLUG[alvo['id']],
        '/#%s@%s devia ir para /%s/ e foi para %s' % (alvo['n'], alvo['id'], ID_SLUG[alvo['id']], d['caminho']))
    # Um `%` solto rebentava o decodeURIComponent, e com ele a lista toda.
    c.js("localStorage.clear()")
    ir(c, '/#100%')
    escrever(c, 'furadouro')
    ver(any(s['i'] is not None for s in sugestoes(c)), 'um endereço estragado (/#100%) não deita a lista abaixo',
        '/#100%% deitou a lista de praias abaixo: o ecrã diz «%s»' % ler(c)['estado'])
    fechar(c)

    # Duas praias com o mesmo nome no mesmo concelho.
    notas()
    leste = '37.0852,-7.6633'
    c = novo(pagina='/%s/' % ID_SLUG[leste])
    cartao(c, leste)
    print('  ✓ /%s/ abre a Praia do Barril de %s, e não a outra' % (ID_SLUG[leste], leste))
    # Os endereços de praias que mudaram de nome: o primeiro e o último do
    # cadeado, com e sem a barra do fim. Quem responde é o _site/_redirects.
    antigos = sorted((a, v['slug'], k) for k, v in CADEADO.items() for a in v.get('antigos', []))
    for (a, s, id), barra in zip((antigos[0], antigos[-1]) if antigos else (), ('/', '')):
        ir(c, '/%s%s' % (a, barra))
        d = cartao(c, id)
        ver(d['caminho'] == '/%s/' % s, '/%s%s leva a /%s/ e abre «%s»' % (a, barra, s, d['praia']),
            '/%s%s devia levar a /%s/ e ficou em %s' % (a, barra, s, d['caminho']))


# O COMPUTADOR: o painel à esquerda, o mapa à direita, e os dois sempre à vista.
_CAIXAS = r"""(function(){ var r = {}, q = {lado: '#lado', mapa: '#mapa', capsula: '#capsula', retrato: '#retrato', onde: '#onde',
    melhores: '#melhores', fechar: '#v-fechar', topo: '.topo', rodape: '.rodape', dias: '#dias', procura: '.procura__caixa', resultado: '#resultado'};
  Object.keys(q).forEach(function(k){ var e = document.querySelector(q[k]), b = e && e.getBoundingClientRect();
    r[k] = b && b.width && b.height ? {x: Math.round(b.left), y: Math.round(b.top), l: Math.round(b.width), a: Math.round(b.height)} : null; });
  r.W = innerWidth; r.H = innerHeight; r.Y = Math.round(scrollY); r.alto = document.documentElement.scrollHeight; return r;})()"""
_LISTA = r"""[].slice.call(document.querySelectorAll('#melhores .melhor')).map(function(b){ var t = function(s){ return b.querySelector(s).textContent; };
  return {i: +b.dataset.i, nome: t('.melhor__nome'), onde: t('.melhor__onde'), nota: +t('.pas'), cor: b.querySelector('.pas').className.replace(/.*pas--(\w+).*/, '$1'), lido: b.getAttribute('aria-label')}; })"""


def mapa_pronto(c, prazo=45):
    """Espera pelo mapa a sério, parado e todo pintado: o `data-pronto` vem antes disso."""
    if not esperar(c, "document.getElementById('mapa').hasAttribute('data-pronto') && !!window.__mapa && !__mapa.mapa.isMoving() && __mapa.mapa.loaded()", prazo):
        d = c.js("[Mapa.possivel(), document.getElementById('mapa').hasAttribute('data-pronto'), document.getElementById('mapa').hasAttribute('data-desenho'), window.__mapa ? __mapa.mapa.isMoving() : null, window.__mapa ? __mapa.mapa.loaded() : null]")
        quadros = c.js("new Promise(function(ok){ var n = 0; (function f(){ n++; requestAnimationFrame(f); })(); setTimeout(function(){ ok(n); }, 3000); })")
        # Um Chrome que deixou de pintar não mede nada: isso não é defeito do site.
        (erro if quadros > 2 else semMedida)('o mapa não abriu em %d s (há WebGL, pronto, em desenho, a mexer, todo pintado: %s; %d quadros em 3 s)' % (prazo, d, quadros))
        raise Saltar()


def mapa_parado(c):
    """Espera que o mapa acabe o voo que tem em curso."""
    time.sleep(.15)
    esperar(c, "!__mapa.mapa.isMoving()", 15)
    time.sleep(.15)


def etiqueta(c):
    """A praia com o nome escrito no mapa: {nome, nota, lido}, ou None."""
    return c.js(r"""(function(){ var e = document.querySelector('#mapa .etiqueta:not(.etiqueta--sobre)'); if(!e) return null;
      var n = e.querySelector('.pas'); return {nome: e.querySelector('.etiqueta__nome').textContent, nota: n ? +n.textContent : null, lido: e.getAttribute('aria-label')}; })()""")


def as_melhores(f, k=0, regiao=lambda p: p['r'] not in ('Açores', 'Madeira') and p['m']):
    """As notas que «As melhores» tem de mostrar: a melhor de cada concelho, até 5, de 45 para cima."""
    melhor = {}
    for p in PRAIAS:
        n = nota(f, p['id'], k)
        if regiao(p) and n is not None and n >= 45:
            melhor[p['c']] = max(melhor.get(p['c'], 0), n)
    return sorted(melhor.values(), reverse=True)[:5]


@seccao('1c', 'o computador: o painel e o mapa')
def _():
    f = notas()
    c = novo(1280, 900, webgl=True)
    esperar(c, _LISTA + '.length')
    b = c.js(_CAIXAS)
    ver(b['lado'] and b['mapa'] and b['lado']['x'] == 0 and 400 <= b['lado']['l'] <= 540 and b['mapa']['x'] >= b['lado']['l']
        and b['mapa']['x'] + b['mapa']['l'] <= b['W'] and b['mapa']['y'] >= 0 and b['mapa']['y'] + b['mapa']['a'] <= b['H'] and b['mapa']['a'] > .9 * b['H'],
        'o painel (%s px) e o mapa lado a lado, os dois inteiros no ecrã' % b['lado']['l'], 'o painel e o mapa não estão lado a lado: %s' % b)
    ver(not b['capsula'] and not b['retrato'] and not b['onde'], 'nem cápsula, nem retrato, nem mapa pequeno: isso é do telemóvel',
        'no computador vê-se o que é do telemóvel: %s' % {k: b[k] for k in ('capsula', 'retrato', 'onde') if b[k]})
    mapa_pronto(c)
    l = c.js(_LISTA)
    titulo = c.js("document.querySelector('.melhores__titulo').textContent")
    ver(titulo == 'As melhores hoje Continente' and [x['nota'] for x in l] == as_melhores(f)
        and len({x['onde'] for x in l}) == len(l) and all(x['nota'] == nota(f, PRAIAS[x['i']]['id']) and x['cor'] == cor(x['nota'])
                                                         and x['onde'] == PRAIAS[x['i']]['c'] for x in l),
        '«As melhores hoje»: %s, uma por concelho' % ', '.join('%s %d' % (x['nome'], x['nota']) for x in l),
        '«As melhores» diz «%s» com %s, e as notas certas são %s' % (titulo, l, as_melhores(f)))
    ver(all(x['lido'].startswith(x['nome'] + ', ' + x['onde'] + ', ') and x['lido'].endswith('nota %d' % x['nota']) for x in l),
        'e cada uma lê-se inteira: «%s»' % l[0]['lido'], 'os botões das melhores leem-se %s' % [x['lido'] for x in l])

    # Escolher uma: o cartão no lugar da lista, e o mapa vai até lá.
    segunda = l[1]
    clicar(c, '.melhor[data-i="%d"]' % segunda['i'])
    d = cartao(c, PRAIAS[segunda['i']]['id'])
    b = c.js(_CAIXAS)
    ver(d['praia'] == segunda['nome'] and d['nota'] == segunda['nota'] and b['resultado'] and not b['melhores'] and b['fechar'],
        'escolher a 2.ª põe o cartão dela no lugar da lista', 'escolher %s deu %s, com a lista %s' % (segunda, d, b['melhores']))
    ver(foco(c) == '#resultado', 'o foco passa para o cartão', 'depois de escolher, o foco ficou em %s' % foco(c))
    mapa_parado(c)
    e = etiqueta(c)
    ver(e and e['nome'] == segunda['nome'] and e['nota'] == segunda['nota'] and c.js("__mapa.naVista(%d)" % segunda['i']) and not c.js("__mapa.emCasa()"),
        'e o mapa foi até ela, com o nome e a nota escritos', 'o mapa devia estar em %s: etiqueta %s, à vista %s'
        % (segunda['nome'], e, c.js("__mapa.naVista(%d)" % segunda['i'])))

    # Só o painel rola: com a roda em cima dele, e nunca a página.
    clicar(c, '#cab-manha')
    antes = c.js(_CAIXAS)
    c.cmd('Input.dispatchMouseEvent', type='mouseWheel', x=200, y=700, deltaX=0, deltaY=600)
    esperar(c, "document.getElementById('lado').scrollTop > 0", 8)
    time.sleep(.3)
    b, rolou = c.js(_CAIXAS), c.js("document.getElementById('lado').scrollTop")
    ver(rolou > 0 and b['Y'] == 0 and b['alto'] <= b['H'] and b['mapa'] == antes['mapa'], 'só o painel rola (%d px): a página e o mapa não se mexem' % rolou,
        'a rolar o painel: painel %s px, página %s px, altura da página %s em %s, mapa %s -> %s' % (rolou, b['Y'], b['alto'], b['H'], antes['mapa'], b['mapa']))
    fundo = c.js("(function(l){ l.scrollTop = 1e6; var r = document.querySelector('.rodape').getBoundingClientRect(); return [Math.round(r.bottom), innerHeight]; })(document.getElementById('lado'))")
    ver(fundo[0] == fundo[1], 'e chega-se ao rodapé, que acaba no fundo do ecrã', 'no fim do painel o rodapé acaba a %s px, e o ecrã a %s' % tuple(fundo))

    # O ✕ devolve a lista, com o foco na praia de onde se veio.
    clicar(c, '#v-fechar')
    esperar(c, _LISTA + '.length', 5)
    d = ler(c)
    ver(not d['aberto'] and d['caminho'] == '/' and not d['guardada'] and c.js(_CAIXAS)['melhores'] and not etiqueta(c),
        'o ✕ devolve a lista, o endereço / e tira o nome do mapa', 'depois do ✕: %s, etiqueta %s' % (d, etiqueta(c)))
    ver(c.js("document.activeElement.dataset.i") == str(segunda['i']), 'com o foco na praia de onde se veio',
        'depois do ✕ o foco ficou em %s' % foco(c))
    # Vinda da procura, a praia não está na lista: o foco vai para a primeira.
    longe = next(p for p in PRAIAS if p['m'] and (nota(f, p['id']) or 99) < 45 and p['r'] == 'Norte' and len([1 for q in PRAIAS if q['n'] == p['n']]) == 1)
    escolher(c, longe['id'])
    mapa_parado(c)
    clicar(c, '#v-fechar')
    esperar(c, _LISTA + '.length', 5)
    ver(c.js("!!document.activeElement.closest('#melhores') || document.activeElement.id === 'principal'"),
        'e, se ela não está na lista, o foco fica na lista à mesma', 'fechar a %s deixou o foco em %s' % (longe['n'], foco(c)))
    fechar(c)


# O TELEMÓVEL: uma vista de cada vez, e os botões do browser andam por elas.
@seccao('1d', 'o telemóvel: Início, Mapa, Voltar e Avançar')
def _():
    f = notas()
    c = novo(390, 844, webgl=True)

    def onde(oque, caminho, vista, titulo):
        """O endereço, a vista, o título e o que está no ecrã, de uma vez."""
        esperar(c, "location.pathname === %s && document.body.dataset.vista === %s" % (json.dumps(caminho), json.dumps(vista)), 5)
        time.sleep(.1)
        d, b = ler(c), c.js(_CAIXAS)
        cur = c.js("[].slice.call(document.querySelectorAll('.capsula__um')).map(function(a){ return a.dataset.vista + ':' + a.getAttribute('aria-current'); })")
        certo = ['inicio:%s' % ('page' if vista == 'inicio' else None), 'mapa:%s' % ('page' if vista == 'mapa' else None)]
        enche = b['mapa'] and b['mapa']['l'] == 390 and b['mapa']['a'] == 844
        so = (enche and not b['topo'] and not b['rodape'] and not b['resultado'] and b['procura'] and b['dias']) if vista == 'mapa' else (not b['mapa'] and b['topo'] and b['rodape'])
        return ver(d['caminho'] == caminho and d['vista'] == vista and d['titulo'] == titulo and [str(x).replace('null', 'None') for x in cur] == certo and so and b['capsula'],
                   '%s: %s, vista %s, «%s»' % (oque, caminho, vista, titulo),
                   '%s devia dar %s, vista %s, «%s», e deu %s, %s, «%s»; cápsula %s; à vista %s'
                   % (oque, caminho, vista, titulo, d['caminho'], d['vista'], d['titulo'], cur, {k: v for k, v in b.items() if v}))
    INICIO, MAPA = 'Vale a pena ir à praia hoje? — Praiómetro', titulo_gerado('/mapa/')
    onde('a primeira visita', '/', 'inicio', INICIO)
    r = c.js(r"""(function(){ var r = document.querySelector('#retrato'), S = function(s){ return r.querySelectorAll(s).length; }, b = r.getBoundingClientRect();
      return {terra: S('.retrato__terra svg path'), ilhas: S('.retrato__ilhas svg path'), notas: [].map.call(r.querySelectorAll('.retrato__terra .pas text'), function(t){ return +t.textContent; }),
              alto: Math.round(b.height), l: Math.round(b.width), href: r.getAttribute('href'), nome: r.getAttribute('aria-label')}; })()""")
    todas = {nota(f, p['id']) for p in PRAIAS if p['m']}
    ver(r['terra'] == 1 and r['ilhas'] == 2 and len(r['notas']) >= 8 and set(r['notas']) <= todas and r['alto'] >= 300 and r['href'] == '/mapa/' and r['nome'],
        'com Portugal desenhado e %d notas no lugar delas' % len(r['notas']), 'o desenho de Portugal: %s' % r)
    # Um iPhone SE com as barras do Safari, e um Android pequeno com as do Chrome.
    cabe = []
    for l, a in ((375, 549), (360, 560)):
        antes = c.js("document.getElementById('retrato').style.height")
        tamanho(c, l, a)
        esperar(c, "document.getElementById('retrato').style.height !== '%s'" % antes, 5)
        cabe.append(c.js("[Math.round(document.getElementById('capsula').getBoundingClientRect().top - document.getElementById('retrato').getBoundingClientRect().bottom), document.querySelectorAll('.retrato__terra .pas').length]"))
    tamanho(c, 390, 844)
    esperar(c, "document.getElementById('retrato').getBoundingClientRect().height >= 300", 5)
    ver(all(folga >= 8 and n >= 5 for folga, n in cabe), 'e cabe inteiro por cima da cápsula em 375×549 e 360×560 (sobram %s px)' % ' e '.join(str(x[0]) for x in cabe),
        'em 375×549 e 360×560 o desenho fica a %s px da cápsula, com %s notas' % (' e '.join(str(x[0]) for x in cabe), ' e '.join(str(x[1]) for x in cabe)))
    painel = "(function(){ var i = document.querySelector('#dias [aria-selected=true]').getAttribute('aria-controls'), p = document.getElementById(i); return [i, !!p && !!p.getClientRects().length]; })()"
    a = c.js(painel)
    clicar(c, '#retrato')
    onde('tocar no desenho', '/mapa/', 'mapa', MAPA)
    b = c.js(painel)
    ver(a[1] and b[1], 'os dias dizem ao leitor de ecrã o que mudam (#%s, #%s)' % (a[0], b[0]), 'os dias apontam (aria-controls) para #%s na primeira visita e para #%s no Mapa, e no telemóvel %s' % (a[0], b[0],
        'nenhum está à vista' if not a[1] and not b[1] else 'um deles não está à vista'))
    mapa_pronto(c)
    c.js('history.back()')
    onde('Voltar', '/', 'inicio', INICIO)
    c.js('history.forward()')
    onde('Avançar', '/mapa/', 'mapa', MAPA)

    # Procurar no Mapa leva o mapa à praia e escreve-lhe o nome; tocar no nome abre-a.
    mapa_pronto(c)
    escrever(c, PORID[FURADOURO]['n'])
    clicar(c, '#sugestoes [data-i="%d"]' % PORID[FURADOURO]['i'])
    esperar(c, "!!document.querySelector('#mapa .etiqueta')", 5)
    mapa_parado(c)
    e = etiqueta(c)
    ver(e and e['nome'] == 'Praia do Furadouro' and e['nota'] == nota(f, FURADOURO) and ler(c)['caminho'] == '/mapa/',
        'procurar no Mapa escreve lá «%s» e fica no Mapa' % (e or {}).get('lido'), 'procurar no Mapa deu a etiqueta %s em %s' % (e, ler(c)['caminho']))
    ver([x['nota'] for x in ler(c)['dias']] == [nota(f, FURADOURO, k) for k in range(6)], 'e os dias passam a ser os dela', 'os dias dizem %s' % ler(c)['dias'])
    clicar(c, '#mapa .etiqueta')
    cartao(c, FURADOURO)
    slug = '/%s/' % ID_SLUG[FURADOURO]
    onde('tocar no nome', slug, 'inicio', titulo_gerado(slug))
    c.js('history.back()')
    onde('Voltar', '/mapa/', 'mapa', MAPA)
    c.js('history.back()')
    onde('Voltar outra vez', '/', 'inicio', INICIO)

    # A cápsula, e quem volta: vê a última praia, sem uma entrada a mais no histórico.
    c.js('history.go(2)')
    cartao(c, FURADOURO)
    clicar(c, '.capsula__um[data-vista="mapa"]')
    onde('a cápsula, Mapa', '/mapa/', 'mapa', MAPA)
    clicar(c, '.capsula__um[data-vista="inicio"]')
    onde('a cápsula, Início', slug, 'inicio', titulo_gerado(slug))
    ir(c, '/')
    n = c.js('history.length')
    d = cartao(c, FURADOURO)
    ver(d['praia'] == 'Praia do Furadouro' and d['caminho'] == slug and c.js('history.length') == n and not c.js(_CAIXAS)['retrato'],
        'quem volta vê a última praia', 'quem volta vê %s em %s' % (d['praia'], d['caminho']))
    fechar(c)
    # O endereço do mapa aberto de fresco, nas duas larguras.
    c = novo(390, 844, pagina='/mapa/', webgl=True)
    onde('abrir /mapa/', '/mapa/', 'mapa', MAPA)
    mapa_pronto(c)
    fechar(c)
    c = novo(1280, 900, pagina='/mapa/')
    b = c.js(_CAIXAS)
    ver(b['lado'] and b['mapa'] and b['topo'] and b['procura'] and ler(c)['titulo'] == MAPA, 'no computador, /mapa/ mostra o painel e o mapa',
        '/mapa/ no computador: %s' % b)


# OS DIAS: um seletor só, que manda no cartão, nas listas e no mapa.
_SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']


@seccao('1e', 'os seis dias')
def _():
    f = notas()
    c = novo(1280, 900, webgl=True)
    esperar(c, _LISTA + '.length')
    nomes = ['Hoje', 'Amanhã'] + [_SEMANA[(datetime.strptime(HOJE, '%Y-%m-%d') + timedelta(days=k)).weekday()] for k in range(2, 6)]
    t = c.js(r"""(function(){ var l = document.querySelectorAll('[role=tablist]'), d = [].slice.call(document.querySelectorAll('#dias [role=tab]'));
      return {listas: l.length, nomes: d.map(function(x){ return x.querySelector('.dia__nome').textContent; }), sel: d.map(function(x){ return x.getAttribute('aria-selected'); }),
        tab: d.map(function(x){ return x.tabIndex; }), painel: d.map(function(x){ var p = document.getElementById(x.getAttribute('aria-controls')); return !!p && !!p.getClientRects().length; }),
        notas: d.map(function(x){ return !!x.querySelector('.dia__nota'); }), nome: l[0] && l[0].getAttribute('aria-label')}; })()""")
    ver(t['listas'] == 1 and t['nomes'] == nomes and t['sel'] == ['true'] + ['false'] * 5 and t['tab'] == [0] + [-1] * 5 and all(t['painel']) and t['nome'],
        'um só seletor: %s' % ' '.join(nomes), 'os dias estão assim: %s, e deviam ser %s' % (t, nomes))
    ver(not any(t['notas']), 'sem praia aberta não levam nota', 'sem praia aberta os dias trazem notas: %s' % t['notas'])
    clicar(c, '#dia-1')
    esperar(c, "/amanhã/.test(document.querySelector('.melhores__titulo').textContent)", 5)
    l = c.js(_LISTA)
    ver([x['nota'] for x in l] == as_melhores(f, 1), 'amanhã, «As melhores» passam a ser as de amanhã', 'amanhã a lista diz %s, e devia dizer %s' % (l, as_melhores(f, 1)))
    mapa_pronto(c)
    # Com uma praia: cada dia leva a nota dela, e o dia manda em tudo.
    d = escolher(c, NAZARE)
    ver(d['dia'].endswith('amanhã, %d' % (AGORA + timedelta(days=1)).day) and d['nota'] == nota(f, NAZARE, 1), 'a praia abre no dia que estava escolhido («%s»)' % d['dia'],
        'com amanhã escolhido a praia abriu em «%s» com %s, e a nota de amanhã é %s' % (d['dia'], d['nota'], nota(f, NAZARE, 1)))
    clicar(c, '#v-estrela')
    maus, vistos = [], []
    for k, tec, esp in ((1, None, 1), (2, 'ArrowRight', 2), (3, 'ArrowRight', 3), (5, 'End', 5), (0, 'ArrowRight', 0), (5, 'ArrowLeft', 5), (0, 'Home', 0), (4, 'clique', 4)):
        if tec == 'clique':
            clicar(c, '#dia-4')
        elif tec:
            if foco(c)[:4] != '#dia':
                clicar(c, '#dia-1')
            tecla(c, tec)
        mapa_parado(c)
        parado(c)
        d, e = ler(c), etiqueta(c)
        fav = c.js("+document.querySelector('.fav .pas').textContent")
        esperado = [nota(f, NAZARE, esp, q) for q in 'nmd']
        visto = [d['nota']] + [p['nota'] for p in d['partes']]
        sel = [i for i, x in enumerate(d['dias']) if x['sel']]
        if visto != esperado or sel != [esp] or fav != esperado[0] or not e or e['nota'] != esperado[0] or d['palavra'] != palavra(f, NAZARE, esp) \
                or [x['nota'] for x in d['dias']] != [nota(f, NAZARE, j) for j in range(6)] or (tec and foco(c) != '#dia-%d' % esp):
            maus.append('%s: esperava o dia %d com %s «%s», e está o %s com %s «%s», favorita %s, mapa %s, foco %s'
                        % (tec, esp, esperado, palavra(f, NAZARE, esp), sel, visto, d['palavra'], fav, e and e['nota'], foco(c)))
        vistos.append(esp)
    ver(not maus, 'setas, Home, End e o rato: o dia muda a nota do cartão, das partes, das tuas praias e do mapa', 'os dias: %s' % maus)
    ditos = [x['lido'] for x in ler(c)['dias']]
    ver(all(x.lower().endswith('%s, nota %d em 100' % (palavra(f, NAZARE, k).lower(), nota(f, NAZARE, k))) for k, x in enumerate(ditos)),
        'e cada dia lê-se inteiro: «%s»' % ditos[0], 'os dias leem-se %s' % ditos)
    escrever(c, 'furadouro')
    s = [x for x in sugestoes(c) if x['i'] == PORID[FURADOURO]['i']]
    ver(s and s[0]['nota'] == str(nota(f, FURADOURO, 4)), 'a procura também mostra as notas do dia escolhido', 'no dia 4 a procura diz %s, e a nota é %s' % (s, nota(f, FURADOURO, 4)))


# RODAR O TABLET passa a fronteira dos 1000 px com a página aberta: a cápsula e as
# vistas dão lugar ao painel com o mapa, e outra vez ao contrário.
@seccao('1f', 'rodar o tablet')
def _():
    f = notas()
    c = novo(820, 1180, webgl=True, antes="window.__erros = []; addEventListener('error', function(e){ if(e.message) __erros.push(e.message); }); addEventListener('unhandledrejection', function(e){ __erros.push(String(e.reason)); });")

    def esta(oque, quer, praia=None):
        """O que tem de estar à vista (`quer`), e nada do que é da outra largura."""
        time.sleep(.3)
        esperar(c, "!document.getAnimations().some(function(a){ return a.playState === 'running'; })", 3)
        b, d = c.js(_CAIXAS), ler(c)
        vistos = [k for k in ('capsula', 'retrato', 'melhores', 'resultado', 'onde', 'mapa', 'topo') if b.get(k)]
        e = etiqueta(c) if b.get('mapa') and praia else None
        ver(vistos == quer and (praia == d['praia'] or 'resultado' not in quer) and (not praia or 'mapa' not in quer or (e and e['nome'] == praia)),
            '%s: %s' % (oque, ', '.join(quer)), '%s: devia ver-se %s%s, e vê-se %s, com o cartão de %s e a etiqueta %s' % (oque, quer, ' com ' + praia if praia else '', vistos, d['praia'], e))
    esperar(c, "document.querySelectorAll('#retrato .pas').length > 3", 8)
    esta('ao alto, na primeira visita', ['capsula', 'retrato', 'topo'])
    tamanho(c, 1180, 820)
    mapa_pronto(c)
    esperar(c, _LISTA + '.length', 5)
    esta('deitado', ['melhores', 'mapa', 'topo'])
    ver(c.js('__mapa.emCasa()') and [x['nota'] for x in c.js(_LISTA)] == as_melhores(f), '  com o país inteiro e as melhores do continente', 'ao deitar o tablet a lista diz %s, e o mapa está no zoom %s' % (c.js(_LISTA), c.js('__mapa.mapa.getZoom()')))
    escolher(c, FURADOURO)
    mapa_parado(c)
    tamanho(c, 820, 1180)
    esta('ao alto outra vez, com uma praia aberta', ['capsula', 'resultado', 'onde', 'topo'], 'Praia do Furadouro')
    clicar(c, '.capsula__um[data-vista=mapa]')
    mapa_parado(c)
    esta('no Mapa', ['capsula', 'mapa'], 'Praia do Furadouro')
    tamanho(c, 1180, 820)
    mapa_parado(c)
    esta('e deitado a partir do Mapa', ['resultado', 'mapa', 'topo'], 'Praia do Furadouro')
    ver(not c.js('__erros'), '  sem nenhum erro', 'a rodar o tablet houve erros: %s' % c.js('__erros'))


# =========================================================================
# A PROCURA. Praias e concelhos na mesma lista, com o teclado, o rato e o dedo.
@seccao('2', 'teclado na procura')
def _():
    notas()
    c = novo(1280, 900)
    escrever(c, 'nazare')
    s = sugestoes(c)
    ver(any(x['nome'] == 'Praia da Nazaré' for x in s), 'sem acentos encontra-se a Nazaré (%d sugestões)' % len(s), '«nazare» deu %s' % s)

    # As setas marcam UMA, ela vê-se (3:1 contra a vizinha, WCAG 1.4.11) e o
    # leitor de ecrã sabe qual é. O Enter abre essa, e não a primeira.
    tecla(c, 'ArrowDown', 2)
    m = c.js(r"""(function(){ var sel = document.querySelectorAll('.sugestao[aria-selected="true"]'), cx = document.getElementById('procura');
      if(sel.length !== 1) return {n: sel.length}; var m = sel[0], cs = getComputedStyle(m), v = m.nextElementSibling || m.previousElementSibling;
      var r = m.getBoundingClientRect(), p = m.parentNode.getBoundingClientRect();
      return {n: 1, ad: cx.getAttribute('aria-activedescendant'), id: m.id, i: m.dataset.i, exp: cx.getAttribute('aria-expanded'),
        linha: cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth), cor: cs.outlineColor, fundo: getComputedStyle(v).backgroundColor,
        vista: r.top >= p.top - 1 && r.bottom <= p.bottom + 1, lugar: [].indexOf.call(m.parentNode.children, m)}; })()""")
    r = razao(_rgba(m['cor'])[:3], _rgba(m['fundo'])[:3]) if m.get('linha') else 0
    ver(m['n'] == 1 and m['ad'] == m['id'] and m['exp'] == 'true' and m['vista'] and m['lugar'] == 1 and m['linha'] >= 1 and r >= 3,
        'duas setas marcam a 2.ª, com um contorno de %.1f:1' % r, 'as setas: %s, contorno %.2f:1' % (m, r))
    segunda = sugestoes(c)[1]
    if segunda['i'] is None:            # a 2.ª é o concelho: desce-se até uma praia
        tecla(c, 'ArrowDown')
        segunda = sugestoes(c)[2]
    tecla(c, 'Enter')
    d = cartao(c, PRAIAS[segunda['i']]['id'])
    ver(d['praia'] == segunda['nome'] and c.js("document.getElementById('procura').value") == '' and not sugestoes(c),
        'o Enter abre a marcada (%s) e a caixa fica limpa' % d['praia'], 'o Enter abriu %s, e a marcada era %s' % (d['praia'], segunda))
    escrever(c, 'praia')
    tecla(c, 'End')
    fim = [x['marcada'] for x in sugestoes(c)]
    tecla(c, 'Home')
    ini = [x['marcada'] for x in sugestoes(c)]
    ver(fim[-1:] == [True] and ini[:1] == [True] and sum(fim) == sum(ini) == 1, 'End e Home vão à última e à primeira', 'End e Home: %s e %s' % (fim, ini))

    # Três letras e Enter chegam para a Nazaré.
    escrever(c, 'naz')
    s = sugestoes(c)
    tecla(c, 'Enter')
    d = cartao(c, NAZARE)
    ver(s[0]['nome'] == 'Praia da Nazaré' and s[1]['c'] and s[1]['nome'] == 'Nazaré', '«naz» e Enter abrem a Praia da Nazaré; o concelho vem a seguir',
        '«naz» deu %s, e o Enter abriu %s' % (s[:2], d['praia']))

    # Sem resultados: diz-se, e a lista não fica «aberta» sobre nada.
    escrever(c, 'zzzznaoexiste')
    e = c.js("(function(p){ return [document.getElementById('procura-estado').textContent, p.getAttribute('aria-expanded'), document.getElementById('sugestoes').hidden,"
             " p.getAttribute('aria-activedescendant'), document.getElementById('procura-estado').getAttribute('role')]; })(document.getElementById('procura'))")
    ver(e == ['Não encontrei essa praia.', 'false', True, None, 'status'], 'sem resultados: «%s»' % e[0], 'sem resultados a página diz %s' % e)

    # O RATO. Uma <li role=option> não recebe foco: o mousedown tirava-o da caixa,
    # a lista fechava-se, e o clique já não apanhava nada. Só um rato a sério o vê.
    escrever(c, 'praia grande')
    terceira = [x for x in sugestoes(c) if x['i'] is not None][2]
    clicar(c, '#sugestoes [data-i="%d"]' % terceira['i'])
    d = cartao(c, PRAIAS[terceira['i']]['id'])
    ver(d['praia'] == terceira['nome'], 'o rato abre aquela em que carregou (a 3.ª, %s)' % d['praia'], 'o rato em %s abriu %s' % (terceira, d['praia']))

    # A lista fecha quando o foco sai com Tab: aberta, tapava o que vem a seguir.
    escrever(c, 'praia')
    abertas = len(sugestoes(c))
    for _i in range(4):
        tecla(c, 'Tab')
        if not c.js("!!document.activeElement.closest('.procura')"):
            break
    ver(abertas and not sugestoes(c) and c.js("document.getElementById('procura').getAttribute('aria-expanded')") == 'false',
        'sair com Tab (para %s) fecha a lista' % foco(c), 'com o foco em %s a lista continua aberta (%d sugestões)' % (foco(c), len(sugestoes(c))))
    # Escape: primeiro a lista, depois o que se escreveu.
    escrever(c, 'praia')
    tecla(c, 'Escape')
    s, v = sugestoes(c), c.js("document.getElementById('procura').value")
    tecla(c, 'Escape')
    ver(not s and v == 'praia' and c.js("document.getElementById('procura').value") == '', 'o Escape fecha a lista, e outro limpa a caixa',
        'um Escape com a lista aberta devia só fechá-la: a caixa ficou com «%s» e a lista com %s' % (v, [x['nome'] or x['meta'] for x in s] or 'nada'))

    # A caixa vazia lembra as últimas, da mais recente para a mais antiga, sem a
    # que está aberta nem as guardadas.
    escolher(c, MATOSINHOS)
    escolher(c, FURADOURO)
    clicar(c, '#v-estrela')
    escolher(c, NAZARE)
    clicar(c, '#procura')
    s = sugestoes(c)
    nomes = [x['nome'] for x in s if x['i'] is not None]
    ver(s and s[0]['titulo'] and s[0]['meta'] == 'Recentes' and nomes[:1] == ['Praia de Matosinhos'] and len(nomes) <= 5
        and 'Praia da Nazaré' not in nomes and 'Praia do Furadouro' not in nomes, 'a caixa vazia mostra as «Recentes»: %s' % ', '.join(nomes),
        'a caixa vazia mostra %s' % s)
    tecla(c, 'ArrowDown')
    tecla(c, 'Enter')
    ver(cartao(c, MATOSINHOS)['praia'] == 'Praia de Matosinhos', 'e chega-se lá com a seta e o Enter', 'a seta e o Enter nas recentes não abriram Matosinhos')
    fechar(c)
    c = novo(1280, 900)
    clicar(c, '#procura')
    ver(not sugestoes(c), 'a quem chega pela primeira vez, a caixa vazia não mostra nada', 'numa primeira visita a caixa vazia mostra %s' % sugestoes(c))


def dentro_da_vista(c, ids):
    """Quantas destas praias o mapa tem no ecrã."""
    return c.js("(function(v){ return %s.filter(function(i){ return v.indexOf(i) >= 0; }).length; })(__mapa.visiveis())" % json.dumps([PORID[i]['i'] for i in ids]))


# OS CONCELHOS. Escrever um mostra-o, com as praias dele por baixo; escolhê-lo
# leva o mapa até elas.
@seccao('2c', 'os concelhos na procura')
def _():
    f = notas()

    def de(concelho):
        return [p for p in PRAIAS if p['c'] == concelho and p['m']]
    todas = lambda conc: [p for p in PRAIAS if p['c'] == conc]
    for larg, alt in ((1280, 900), (390, 844)):
        rot = '%d px' % larg
        c = novo(larg, alt, webgl=True)
        if not c.movel:
            mapa_pronto(c)
        escrever(c, 'aljezur')
        s = sugestoes(c)
        praias = [x for x in s if x['i'] is not None]
        certo = sorted((nota(f, p['id']) for p in todas('Aljezur')), reverse=True)[:5]
        ver(s[0]['nome'] == 'Aljezur' and s[0]['c'] and s[0]['meta'] == '%d praias' % len(todas('Aljezur')) and all(PRAIAS[x['i']]['c'] == 'Aljezur' for x in praias)
            and [int(x['nota']) for x in praias] == certo, '%s: «aljezur» dá o concelho («%s») e as melhores praias dele (%s)' % (rot, s[0]['meta'], ', '.join(map(str, certo))),
            '%s: «aljezur» deu %s' % (rot, [(x['nome'], x['meta'], x['nota']) for x in s]))
        clicar(c, '#sugestoes [data-c]')
        mapa_pronto(c)
        esperar(c, "!document.getElementById('mapa-voltar').hidden", 8)
        mapa_parado(c)
        ids = [p['id'] for p in de('Aljezur')]
        quantas = dentro_da_vista(c, ids)
        ver(quantas == len(ids) and c.js("document.body.dataset.vista") == ('mapa' if c.movel else 'inicio') and c.js("document.getElementById('ilhas').hidden"),
            '%s: escolher o concelho leva o mapa às %d praias dele' % (rot, len(ids)), '%s: depois de escolher Aljezur o mapa mostra %d das %d praias; vista %s'
            % (rot, quantas, len(ids), c.js("document.body.dataset.vista")))
        if not c.movel:
            l, z = c.js(_LISTA), c.js("document.querySelector('.melhores__zona').textContent")
            ver(z == 'Nesta zona' and l and l[0]['nota'] == max(nota(f, PRAIAS[i]['id']) for i in c.js('__mapa.visiveis()')), 'e «As melhores» passam a ser as desta zona',
                'com Aljezur no mapa a lista diz «%s»: %s' % (z, l))
        clicar(c, '#mapa-voltar')
        mapa_parado(c)
        esperar(c, "document.getElementById('mapa-voltar').hidden", 5)
        ver(c.js("__mapa.emCasa() && document.getElementById('mapa-voltar').hidden && !document.getElementById('ilhas').hidden"), '%s: «Portugal» volta ao país todo' % rot,
            '%s: o botão Portugal não voltou ao país' % rot)
        if c.movel:
            fechar(c)
            continue
        # Há duas Lagoas (Algarve e Açores): aparecem as duas, e distinguem-se.
        escrever(c, 'lagoa')
        lag = [x for x in sugestoes(c) if x['c']]
        ver(len(lag) == 2 and lag[0]['meta'] != lag[1]['meta'], 'dois concelhos com o mesmo nome aparecem os dois: %s' % ', '.join(x['meta'] for x in lag),
            '«lagoa» deu os concelhos %s' % lag)
        fechar(c)
    # Sem WebGL não há mapa para mostrar: mostra-se a lista, com o Enter e com o rato.
    c = novo(1280, 900)
    esperar(c, "document.getElementById('mapa').hasAttribute('data-desenho')", 8)
    certo = [nota(f, p['id']) for p in de('Aljezur')][:8]
    for como in ('o Enter', 'o rato'):
        escrever(c, 'aljezur')
        if como == 'o rato':
            clicar(c, '#sugestoes [data-c]')
        else:
            tecla(c, 'Enter')
        esperar(c, "document.querySelectorAll('#sugestoes [data-i]').length", 3)
        s = sugestoes(c)
        ver(s and s[0]['meta'] == 'Aljezur' and [int(x['nota']) for x in s[1:]] == certo, 'sem WebGL, escolher o concelho com %s lista-lhe as praias' % como,
            'sem WebGL (ou sem rede para o mapa), escolher o concelho de Aljezur na procura com %s %s' % (como, 'mostra %s' % [x['nome'] or x['meta'] for x in s] if s else 'não mostra nada: a lista das praias dele abre e fecha no mesmo clique'))


# OS NOMES OFICIAIS. Escrever o nome de cada uma das 761 águas balneares da APA —
# o que está na bandeira azul e no edital — tem de levar àquela areia, mesmo que
# o OpenStreetMap lhe chame outra coisa («Esmoriz» é a Praia Velha).
@seccao('2b', 'os nomes oficiais encontram-se')
def _():
    notas()
    aguas = json.loads(ler_ficheiro(RAIZ, '_source', 'aguas-balneares.json'))['aguas']
    c = novo(1280, 900)
    # A lista de referência vem do disco, e não da página: uma página sem lista
    # não se pode conferir contra si própria.
    ref = [{'n': p['n'], 'a': p.get('a') or '', 'c': p['c'], 'la': p['la'], 'lo': p['lo']} for p in PRAIAS]
    alvos = [{'n': a.get('ne') or a['n'], 'co': a['co'], 'la': a['la'], 'lo': a['lo']} for a in aguas]
    clicar(c, '#procura')
    r = c.js(r"""(function(praias, aguas){
      var caixa = document.getElementById('procura'), lista = document.getElementById('sugestoes');
      function limpa(s){ return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim(); }
      function procura(q){ caixa.value = q; caixa.dispatchEvent(new Event('input', {bubbles: true}));
        return {ps: [].slice.call(lista.querySelectorAll('[data-i]')), cs: lista.querySelectorAll('[data-c]').length}; }
      var res = aguas.map(function(a){
        var s = procura(a.n), perto = Infinity, alias = false, termos = limpa(a.n).split(' ');
        s.ps.forEach(function(e){ var p = praias[+e.dataset.i], d = Math.hypot((a.la-p.la)*111.32, (a.lo-p.lo)*84.5);
          if(d < perto){ perto = d; alias = !!e.querySelector('.sugestao__alias'); } });
        return {n: a.n, co: a.co, quantas: s.ps.length + s.cs, perto: perto, alias: alias, deu: s.ps.slice(0, 3).map(function(e){ return praias[+e.dataset.i].n; }),
          homonimas: s.ps.length > 0 && s.ps.every(function(e){ var q = praias[+e.dataset.i], b = limpa(q.n + ' ' + q.a + ' ' + q.c); return termos.every(function(t){ return b.indexOf(t) >= 0; }); })}; });
      /* 4 km é a medida com que o actualizar-balneares.js diz que uma água
         balnear «já está no site». E uma lista cheia de praias que casam com a
         palavra, no nome ou no concelho («Prainha», «Porto»), é nome a menos de
         quem procura, e não praia a menos no site. */
      var tecto = Math.max.apply(0, res.map(function(x){ return x.quantas; })), maus = [], comuns = [], comAlias = 0;
      res.forEach(function(x){ if(x.perto < 4){ if(x.alias) comAlias++; } else (tecto > 0 && x.quantas >= Math.min(8, tecto) && x.homonimas ? comuns : maus).push(x); });
      /* Quem escreve o nome certo tem de a ter em primeiro, tenha ela os nomes
         oficiais que tiver. */
      var conta = {}; praias.forEach(function(p){ conta[limpa(p.n)] = (conta[limpa(p.n)] || 0) + 1; });
      var ricas = praias.filter(function(p){ return p.a && p.a.split(' · ').length >= 2 && conta[limpa(p.n)] === 1; });
      var perdem = ricas.map(function(p){ var e = procura(p.n).ps[0]; return [p.n, e ? praias[+e.dataset.i].n : null]; }).filter(function(x){ return x[0] !== x[1]; });
      /* E o nome oficial que fez o encontro tem de aparecer: senão, quem escreve
         «Esmoriz» vê uma «Praia Velha» que não pediu. */
      var q = praias.filter(function(x){ return x.a && limpa(x.n).indexOf(limpa(x.a.split(' · ')[0])) < 0; })[0], e = procura(q.a.split(' · ')[0]).ps[0], al = e && e.querySelector('.sugestao__alias');
      return {tecto: tecto, maus: maus, comuns: comuns.map(function(x){ return x.n + ' (' + x.co + ')'; }), comAlias: comAlias, ricas: ricas.length, perdem: perdem,
        porque: [q.a.split(' · ')[0], e && e.querySelector('.sugestao__nome').firstChild.textContent, al && al.getClientRects().length ? al.textContent : null]}; })(%s, %s)"""
             % (json.dumps(ref), json.dumps(alvos)))
    ver(r['tecto'] >= 7 and not r['maus'], 'os %d nomes oficiais encontram a praia certa (%d por um nome que o cartão não mostra)' % (len(aguas), r['comAlias']),
        '%d dos %d nomes oficiais não encontram a praia (a lista chega às %d): %s' % (len(r['maus']), len(aguas), r['tecto'], json.dumps(r['maus'][:8], ensure_ascii=False)))
    ver(len(r['comuns']) <= 10, 'e só %d são palavras comuns, que enchem a lista antes de lá chegar: %s' % (len(r['comuns']), ', '.join(r['comuns'])),
        '%d nomes oficiais perdem-se numa lista cheia: %s' % (len(r['comuns']), r['comuns']))
    ver(r['ricas'] > 20 and not r['perdem'], 'as %d praias com vários nomes oficiais ganham a procura pelo seu' % r['ricas'], 'não ganham a procura pelo seu próprio nome: %s' % r['perdem'][:6])
    ver(r['porque'][2], 'escrever «%s» mostra «%s» com «%s» ao lado' % tuple(r['porque']), 'escrever «%s» mostra «%s», e nada diz porquê' % tuple(r['porque'][:2]))


# A PRAIA DE RIO escolhe-se pelo campo `m`, que é o que o site usa: o nome engana
# (a «Praia fluvial do Negrito» é de mar).
@seccao('3', 'praia de rio (sem dados de mar)')
def _():
    f = notas()
    rio = next(p for p in PRAIAS if not p['m'] and len([1 for q in PRAIAS if q['n'] == p['n']]) == 1)
    c = novo(1280, 900)
    d = escolher(c, rio['id'])
    clicar(c, '#cab-manha')
    x = c.js("""[[].map.call(document.querySelectorAll('#nums-manha .nums__nome'), function(e){ return e.textContent; }), document.getElementById('v-mare').hidden,
      __pedidos.filter(function(p){ return /marine/.test(p.u); }).length, document.querySelector('#mapa-tipo [aria-checked="true"]').dataset.tipo]""")
    ver(d['nota'] == nota(f, rio['id']) and 'Água do mar' not in x[0] and len(x[0]) == 4, '%s: nota %s com %s' % (d['praia'], d['nota'], ', '.join(x[0])),
        'a praia de rio %s diz %s, com os fatores %s' % (d['praia'], d['nota'], x[0]))
    ver(d['semMar'] == 'Sem dados da água nesta praia.' and x[1] and not x[2], 'explica-se («%s»), sem maré e sem pedir o mar' % d['semMar'],
        'a praia de rio diz «%s», maré escondida %s, pedidos do mar %s' % (d['semMar'], x[1], x[2]))
    ver(x[3] == 'rio', 'e o mapa passa para as de rio', 'com uma praia de rio aberta, o mapa está em «%s»' % x[3])
    escrever(c, rio['n'])
    m = next(y['meta'] for y in sugestoes(c) if y['i'] == rio['i'])
    ver(' · rio' in m, 'e a procura diz que é de rio («%s»)' % m, 'na procura, %s diz só «%s»' % (rio['n'], m))


@seccao('4', 'as tuas praias')
def _():
    f = notas()
    c = novo(375, 812)
    escolher(c, FURADOURO)
    _FAV = r"""(function(){ var e = document.getElementById('v-estrela'); return {marcada: e.getAttribute('aria-pressed'), texto: document.getElementById('v-estrela-texto').textContent,
      vista: !document.getElementById('favoritos').hidden, guardado: localStorage.getItem('pm:favoritos'),
      tira: [].map.call(document.querySelectorAll('.fav'), function(b){ var p = b.querySelector('.pas'); return {id: b.dataset.id, nome: b.querySelector('.fav__nome').textContent, nota: p.textContent,
        cor: (p.className.match(/pas--(\w+)/) || [])[1] || null, lido: b.getAttribute('aria-label'), aberta: b.getAttribute('aria-current')}; })}; })()"""
    ver(c.js(_FAV)['marcada'] == 'false' and not c.js(_FAV)['vista'], 'sem praias guardadas não há tira', 'antes de marcar: %s' % c.js(_FAV))
    clicar(c, '#v-estrela')
    d = c.js(_FAV)
    n = nota(f, FURADOURO)
    ver(d['marcada'] == 'true' and d['texto'] == 'Guardada' and d['vista'] and len(d['tira']) == 1 and d['tira'][0]['aberta'] == 'true',
        'a estrela guarda-a, e ela aparece nas tuas praias', 'depois da estrela: %s' % d)
    # A chave é a coordenada: há 50 nomes repetidos no ficheiro.
    ver([x['id'] for x in json.loads(d['guardado'])] == [FURADOURO], 'guardada pela coordenada, e não pelo nome', 'ficou guardado %s' % d['guardado'])
    # A cor não chega (WCAG 1.4.1): vai com o número e com a palavra dita.
    t = d['tira'][0]
    ver(t['nota'] == str(n) and t['cor'] == cor(n) and t['lido'].endswith('%s, nota %d' % (palavra(f, FURADOURO).lower(), n)), 'com a cor, o número e a palavra: «%s»' % t['lido'],
        'a pastilha da tira diz %s, e a nota é %s (%s)' % (t, n, cor(n)))
    # Recarregar sem o ficheiro das notas: a tira pinta-se à mesma, e nenhuma
    # previsão se pede duas vezes.
    escolher(c, NAZARE)
    clicar(c, '#v-estrela')
    c.js("sessionStorage.clear()")
    notas(None)
    ir(c, '/')
    cartao(c, NAZARE)
    esperar(c, "[].every.call(document.querySelectorAll('.fav .pas'), function(p){ return p.textContent; })", 8)
    d, p = c.js(_FAV), c.js('__pedidos')
    ver({x['id']: x['nota'] for x in d['tira']} == {i: str(nota(f, i)) for i in (FURADOURO, NAZARE)}, 'sem o ficheiro das notas, a tira tem as notas à mesma',
        'sem o ficheiro das notas a tira diz %s' % d['tira'])
    ver(len(p) <= 4 and len({x['u'] for x in p}) == len(p), 'com %d pedidos à Open-Meteo, e nenhum repetido' % len(p), 'para um cartão e duas guardadas fizeram-se os pedidos %s' % p)
    clicar(c, '.fav[data-id="%s"]' % FURADOURO)
    d = cartao(c, FURADOURO)
    ver([x['aberta'] for x in c.js(_FAV)['tira'] if x['id'] == FURADOURO] == ['true'], 'tocar numa abre-a, e ela fica marcada', 'a tira, depois de abrir o Furadouro: %s' % c.js(_FAV))
    for i in (FURADOURO, NAZARE):
        if ler(c)['guardada'] != i:
            clicar(c, '.fav[data-id="%s"]' % i)
            cartao(c, i)
        clicar(c, '#v-estrela')
    d = c.js(_FAV)
    ver(d['marcada'] == 'false' and not d['vista'] and d['guardado'] == '[]', 'desmarcar tira-as, e a tira desaparece', 'depois de desmarcar: %s' % d)
    # Mais larga do que a coluna, a janela não tem onde a tira continuar: as praias quebram de linha dentro dela.
    sete = json.dumps(json.dumps([{'id': p['id'], 'n': p['n'], 't': 1} for p in PRAIAS[:7]]))
    c = novo(768, 1024, antes="localStorage.setItem('pm:favoritos', %s);" % sete)
    fora = {}
    for larg, alt in ((768, 1024), (960, 860), (1280, 800)):
        tamanho(c, larg, alt)
        esperar(c, "document.querySelectorAll('.fav').length === 7", 5)
        n = c.js("""(function(){ var d = document.querySelector('.procura__caixa').getBoundingClientRect().right;
          return [].filter.call(document.querySelectorAll('.fav'), function(b){ return b.getBoundingClientRect().right > d + 1; }).length; })()""")
        if n:
            fora[larg] = n
    ver(not fora, 'num ecrã mais largo do que a coluna, sete praias quebram de linha dentro dela', 'saem da coluna (por largura): %s' % fora)


# =========================================================================
# A CONTA é outro Worker (a pasta conta/), e aqui não se fala com ele: prova-se o
# que o site faz. Com sessão, a conta aponta para uma porta morta (`pm:api`, que
# só vale em localhost): uma falha de rede não pode fechar a sessão de ninguém.
API_MORTA = 'http://127.0.0.1:9'


def sessao(fornecedor='google', email='a@b.pt', nome='Zé Teste'):
    return "localStorage.setItem('pm:api', '%s'); localStorage.setItem('pm:sessao', %s);" % (API_MORTA, json.dumps(json.dumps(
        {'token': 'TOKENDEENSAIOcomQUARENTAeTRESletras_abcdefg', 'id': '00000000-0000-4000-8000-000000000009',
         'fornecedor': fornecedor, 'email': email, 'nome': nome})))


_CONTA = r"""(function(){ var $ = function(i){ return document.getElementById(i); }, v = function(e){ return !!e.getClientRects().length; }, erro = $('entrar-erro');
  return {entrar: v($('conta-entrar')), circulo: v($('conta-abrir')), letra: $('conta-abrir').textContent, silhueta: document.querySelectorAll('#conta-abrir svg[data-silhueta]').length,
    rotulo: $('conta-abrir').getAttribute('aria-label'), ativa: Conta.activa(),
    disponivel: Conta.disponivel(), pedidos: performance.getEntriesByType('resource').filter(function(r){ return /praiometro-conta|127\.0\.0\.1:9\//.test(r.name); }).length,
    guardada: localStorage.getItem('pm:sessao'), erro: erro.hidden ? '' : erro.textContent, aberto: $('entrar').open}; })()"""

# O que o Perfil diz: de quem é a conta, e as praias com a estrela de cada uma.
_PERFIL = r"""(function(){ var $ = function(i){ return document.getElementById(i); }, v = function(e){ return e.checkVisibility(); };
  return {aberto: $('perfil').open, letra: $('perfil-letra').textContent, email: $('perfil-email').textContent, com: $('perfil-com').textContent, quantas: $('perfil-quantas').textContent,
    praias: v($('perfil-lista')) ? [].map.call($('perfil-lista').children, function(l){ var o = l.querySelector('span'); return [l.querySelector('b').textContent, o ? o.textContent : '', l.lastChild.getAttribute('aria-pressed')]; }) : [],
    vazio: v($('perfil-vazio')) ? $('perfil-vazio').textContent : '', apagar: v($('conta-apagar'))}; })()"""

# UMA CONTA DE ENSAIO, dentro da página e no lugar do Worker: as praias dela ficam no
# sessionStorage, para passarem de uma página para a outra. `__conta.falha` põe-na a
# responder com esse erro; aberta com name = 'prende', não responde até ao `soltar()`.
_CONTA_VIVA = r"""(function(){
  var rede = window.fetch, K = 'ensaio:conta', A = '%s', q = window.__conta = {pedidos: [], falha: 0, presa: /prende/.test(name)};
  try { localStorage.setItem('pm:api', A); } catch(e) {}
  var ler = function(){ return JSON.parse(sessionStorage.getItem(K) || '[]'); }, por = function(v){ sessionStorage.setItem(K, JSON.stringify(v)); };
  var ok = function(v, n){ return new Response(v === undefined ? '' : JSON.stringify(v), {status: n || 200}); };
  window.fetch = function(u, o){
    var url = String(u && u.url || u), m = (o || {}).method || 'GET';
    if(url.indexOf(A) !== 0) return rede(u, o);
    var c = new URL(url).pathname;
    q.pedidos.push(m + ' ' + c);
    return new Promise(function(r){ if(q.presa) q.soltar = function(){ q.presa = false; r(); }; else setTimeout(r, 20); }).then(function(){
      if(q.falha) return ok({erro: 'ensaio'}, q.falha);
      if(c === '/entrar') return ok({token: new Array(44).join('T'), id: '00000000-0000-4000-8000-000000000009', fornecedor: JSON.parse(o.body).fornecedor, nome: '', email: 'maria.santos@exemplo.pt'});
      if(c === '/conta/apagar') por([]);
      if(c !== '/favoritos') return ok({});
      if(m === 'GET') return ok(ler());
      if(m === 'POST') { por(JSON.parse(o.body).map(function(x, i){ return {praia_id: x.praia_id, nome: x.nome, criado_em: new Date(Date.now() - i).toISOString()}; }).concat(ler())); return ok(undefined, 201); }
      var id = new URL(url).searchParams.get('praia_id'), v = ler();
      por(v.filter(function(x){ return x.praia_id !== id; }));
      return ok(v.filter(function(x){ return x.praia_id === id; })); }); };
})();""" % API_MORTA


@seccao('5', 'conta')
def _():
    notas()
    c = novo(375, 812)
    d = c.js(_CONTA)
    ver(d['entrar'] and d['disponivel'] and not d['circulo'] and not d['ativa'] and not d['pedidos'], 'sem sessão: «Entrar» à vista, e nem um pedido à conta',
        'sem sessão a conta está assim: %s' % d)
    clicar(c, '#conta-entrar')
    parado(c)
    b = c.js("""[].map.call(document.querySelectorAll('#entrar[open] [data-entrar]'), function(b){ var r = b.getBoundingClientRect();
      return [b.dataset.entrar, Math.round(r.height), Math.round(r.width), b.textContent.trim()]; })""")
    ver([x[0] for x in b] == ['apple', 'google'] and min(x[1] for x in b) >= 44 and b[0][1:3] == b[1][1:3] and 'Apple' in b[0][3] and 'Google' in b[1][3],
        'os dois botões, Apple e Google, do mesmo tamanho (%d px de altura)' % b[0][1], 'os botões de entrar: %s' % b)

    # Com sessão, um círculo com a letra do EMAIL; sem email nenhum, uma silhueta. O
    # toque abre logo o Perfil, que diz de quem é a conta e com quem se entrou.
    for f, email, nome, esp in (('google', 'a@b.pt', 'Zé Teste', ('A', 0, 'a@b.pt', 'Entraste com o Google')),
                                ('apple', 'x7k2@privaterelay.appleid.com', '', ('X', 0, 'x7k2@privaterelay.appleid.com', 'Entraste com a Apple')),
                                ('apple', '', '', ('', 1, 'Conta Apple', ''))):
        c.js(sessao(f, email, nome))
        ir(c, '/')
        clicar(c, '#conta-abrir')
        d, p = c.js(_CONTA), c.js(_PERFIL)
        ver(not d['entrar'] and d['circulo'] and d['ativa'] and p['aberto'] and (d['letra'], d['silhueta'], p['email'], p['com']) == esp and d['rotulo'] == 'A tua conta: ' + esp[2],
            'com sessão (%s, %s): «%s» no círculo, e a conta inalcançável não a fecha' % (f, email or 'sem email', d['letra'] or 'silhueta'),
            'com sessão (%s, %s) a conta está assim: %s; e o Perfil: %s' % (f, email, d, p))
        outra = 'a Apple' if f == 'google' else 'o Google'
        if not (p['vazio'].startswith('Toca na estrela de uma praia') and 'entrar com %s?' % outra in p['vazio'] and not p['quantas'] and not p['apagar']):
            erro('o Perfil de uma conta sem praias (%s) está assim: %s' % (f, p))
    # Uma sessão do tempo do Supabase já não abre nada, e sai.
    c.js("localStorage.setItem('pm:sessao', JSON.stringify({access_token: 'x', refresh_token: 'y', expira: 4102444800000, id: '0', email: 'a@b.pt', nome: 'Z'}))")
    ir(c, '/')
    d = c.js(_CONTA)
    ver(not d['ativa'] and d['guardada'] is None and d['entrar'], 'uma sessão do tempo do Supabase sai sozinha', 'a sessão do Supabase ficou: %s' % d)

    # A IDA: carrega-se no botão e lê-se para onde o browser quis ir. Sem rede, e
    # é de propósito: a prova está no endereço pedido, e não se incomoda ninguém.
    volta = _up.quote(BASE + '/', safe='')
    for f, inicio, partes in (
            ('google', 'https://accounts.google.com/o/oauth2/v2/auth?',
             ['client_id=386144876229-8sfn5rv0fdp3622l760nqkrg5jvouggq.apps.googleusercontent.com', 'redirect_uri=' + volta,
              'response_type=id_token', 'scope=openid%20email%20profile']),
            # A Apple, com o email pedido, responde por POST: volta à conta, que
            # devolve ao site com o token no fragmento.
            ('apple', 'https://appleid.apple.com/auth/authorize?',
             ['client_id=pt.praiometro.site', 'redirect_uri=https%3A%2F%2Fpraiometro-conta.renato-lima-valente-dcb.workers.dev%2Fentrar%2Fapple',
              'response_type=code%20id_token', 'response_mode=form_post', 'scope=email'])):
        # A ida anterior acabou numa página de erro do Chrome, que não tem armazenamento.
        ir(c, '/privacidade.html', "!window.__velha && document.readyState === 'complete'")
        c.js("localStorage.clear(); sessionStorage.clear()")
        ir(c, '/praia-de-carcavelos/')
        c.documentos[:] = []
        clicar(c, '#conta-entrar')
        c.cmd('Network.emulateNetworkConditions', offline=True, latency=0, downloadThroughput=0, uploadThroughput=0)
        mala = json.loads(c.js("document.querySelector('[data-entrar=%s]').click(), sessionStorage.getItem('pm:entrada') || 'null'" % f))
        for _i in range(100):
            time.sleep(.1)
            c.cmd('Runtime.evaluate', expression='1')       # traz os eventos que chegaram
            if any(u.startswith('https://') for u in c.documentos):
                break
        c.cmd('Network.emulateNetworkConditions', offline=False, latency=0, downloadThroughput=-1, uploadThroughput=-1)
        foi = next((u for u in c.documentos if u.startswith('https://')), 'nada')
        ver(mala and mala.get('fornecedor') == f and len(mala.get('nonce', '')) >= 40 and len(mala.get('estado', '')) >= 24 and mala.get('volta') == '/praia-de-carcavelos/'
            and foi.startswith(inicio) and all(p in foi for p in partes + ['nonce=' + mala['nonce'], 'state=' + mala['estado']]),
            '«Entrar» com %s vai para %s, com a mala guardada' % (f, inicio.split('?')[0]), 'a entrada com %s: mala %s, endereço %s' % (f, mala, foi[:300]))

    # O REGRESSO, com a conta numa porta morta: o endereço tem de ficar logo limpo
    # (o token não pode ficar no histórico), na praia de antes; e um regresso que
    # não é nosso não entra.
    def regresso(mala, fragmento, noAparelho=False, avisa=True):
        ir(c, '/')
        c.js("localStorage.clear(); sessionStorage.clear(); localStorage.setItem('pm:api', '%s')" % API_MORTA)
        if noAparelho:
            c.js("(function(m){ m.criada = Date.now(); localStorage.setItem('pm:entrada:' + m.estado, JSON.stringify(m)); })(%s)" % json.dumps(mala))
        elif mala:
            c.js("sessionStorage.setItem('pm:entrada', %s)" % json.dumps(json.dumps(mala)))
        ir(c, '/privacidade.html', "!window.__velha && document.readyState === 'complete'")    # só mudar o # não recarregava a página
        ir(c, '/#' + fragmento)
        esperar(c, "location.hash.indexOf('state=') < 0", 5)
        if avisa:
            esperar(c, _CONTA + '.erro', 5)
        else:
            time.sleep(.6)
        d = c.js(_CONTA)
        d.update(caminho=c.js("location.pathname + location.hash"), mala=c.js("sessionStorage.getItem('pm:entrada')"),
                 diag=c.js("sessionStorage.getItem('pm:entrada-falha')"), sobra=c.js("Object.keys(localStorage).filter(function(k){ return k.indexOf('pm:entrada:') === 0; }).length"))
        return d
    E, praia = 'E' * 32, '/praia-de-carcavelos/'
    mala = {'fornecedor': 'apple', 'estado': E, 'nonce': 'N' * 43, 'volta': praia}
    bom = 'code=c.1&id_token=a.b.c&state='
    d = regresso(mala, bom + E)
    ver(d['caminho'] == praia and d['mala'] is None and not d['ativa'] and 'entrada' in d['erro'] and d['aberto'], 'o regresso limpa o endereço e, sem conta, diz «%s»' % d['erro'],
        'o regresso não limpou o endereço ou não avisou: %s' % d)
    d = regresso(dict(mala, volta='#Praia%20de%20Carcavelos'), bom + E)
    ver(d['caminho'] == praia and d['mala'] is None, 'uma mala do tempo do #praia volta à praia', 'a mala do tempo do #praia ficou em %s' % d)
    d = regresso(mala, 'id_token=a.b.c&state=OUTRO')
    diag = json.loads(d['diag'] or '{}')
    ver('id_token' not in d['caminho'] and not d['ativa'] and 'entrada' in d['erro'] and diag.get('motivo') == 'regresso-desconhecido'
        and diag.get('parametros') == 'id_token,state' and 'a.b.c' not in d['diag'], 'um regresso que não é nosso não entra, e fica escrito porquê, sem o token',
        'um regresso com outro state: %s' % d)
    d = regresso(dict(mala, volta='/\\exemplo.com/'), bom + E)
    ver(d['caminho'] == '/' and d['mala'] is None, 'uma volta para outro domínio (/\\exemplo.com/) fica na raiz', 'a volta «/\\exemplo.com/» foi para %s' % d['caminho'])
    d = regresso(dict(mala, estado='F' * 32, volta='#Praia%20de%20Carcavelos'), bom + 'F' * 32, noAparelho=True)
    ver(d['caminho'] == praia and not d['sobra'] and d['diag'] is None, 'a mala perdida no separador encontra-se no aparelho', 'a mala do aparelho não serviu: %s' % d)
    d = regresso(mala, 'state=' + E + '&error=user_cancelled_authorize', avisa=False)
    ver(d['caminho'] == praia and not d['ativa'] and not d['erro'] and not d['aberto'], 'desistir no ecrã da Apple não é um erro', 'desistir deu: %s' % d)

    # A fila do que a rede não deixou cumprir: na mesma praia manda a última ação.
    d = c.js("""(function(){ localStorage.removeItem('pm:pendentes'); Conta.adiar({op: 'del', id: '40.1000,-8.1000', n: 'A'}); Conta.adiar({op: 'add', id: '41.2000,-8.2000', n: 'B'});
      Conta.adiar({op: 'add', id: '40.1000,-8.1000', n: 'A'}); return Conta.pendentes().map(function(x){ return x.op + x.id; }).sort(); })()""")
    ver(d == ['add40.1000,-8.1000', 'add41.2000,-8.2000'], 'na fila por cumprir, a última ação sobre a mesma praia manda', 'a fila de pendentes ficou %s' % d)

    # Os dois painéis fecham no X, com um toque fora (que não chega ao que está por
    # trás: ali é a caixa da procura) e com Escape, que devolve o foco ao botão.
    for qual, botao in (('perfil', '#conta-abrir'), ('entrar', '#conta-entrar')):
        c.js("localStorage.clear(); sessionStorage.clear();" + (sessao() if qual == 'perfil' else ''))
        ir(c, '/')
        d = []
        for fecha in ('#%s .painel__x' % qual, (150.0, 115.0), 'Escape'):
            if fecha == 'Escape':
                c.js("document.querySelector('%s').focus()" % botao)
                tecla(c, 'Enter')
            else:
                clicar(c, botao)
            parado(c)
            d.append(c.js("document.getElementById('%s').open" % qual))
            tecla(c, fecha) if fecha == 'Escape' else clicar(c, fecha)
            parado(c)
            d.append(c.js("document.getElementById('%s').open" % qual))
            d.append(foco(c))
        ver(d == [True, False, botao] * 3, '#%s fecha no X, com um toque fora e com Escape, e o foco volta ao botão' % qual,
            '#%s, com o X, com um toque fora e com Escape: abre, continua aberto, foco = %s' % (qual, d))


# NAVEGAÇÃO PRIVADA, e browsers com o armazenamento desligado: atira tudo, ao
# usar ou logo ao pegar nele. O site tem de abrir uma praia à mesma.
@seccao('5b', 'armazenamento bloqueado (modo privado)')
def _():
    f = notas()
    erros = """window.__erros = []; addEventListener('error', function(e){ __erros.push(String(e.message)); });
      addEventListener('unhandledrejection', function(e){ __erros.push('promessa: ' + e.reason); });"""
    for rot, mau in (('atira ao usar', "var x = function(){ throw new DOMException('QuotaExceededError'); }, m = {getItem: x, setItem: x, removeItem: x, clear: x, key: x, length: 0};"
                      " ['localStorage', 'sessionStorage'].forEach(function(n){ Object.defineProperty(window, n, {configurable: true, value: m}); });"),
                     ('atira ao pegar', "['localStorage', 'sessionStorage'].forEach(function(n){ Object.defineProperty(window, n, {configurable: true, get: function(){ throw new DOMException('SecurityError'); }}); });")):
        c = novo(375, 812, antes=erros + mau)
        escrever(c, 'furadouro')
        tecla(c, 'Enter')
        ok = esperar(c, "!!document.querySelector('button.bloco__cabeca') && document.getElementById('v-praia').textContent === 'Praia do Furadouro'", 10)
        if ok:
            clicar(c, '#v-estrela')
        d = ler(c)
        e = c.js("[document.getElementById('v-estrela').getAttribute('aria-pressed'), document.querySelectorAll('.fav').length, __erros]")
        ver(ok and [x['nota'] for x in d['dias']] == [nota(f, FURADOURO, k) for k in range(6)] and e == ['true', 1, []],
            '%s: abre a praia e guarda-a enquanto a página está aberta, sem erros' % rot, 'armazenamento que %s: %s; estrela, tira e erros: %s' % (rot, d, e))
        fechar(c)


# UM FICHEIRO QUE NÃO CHEGA NÃO PODE LEVAR A PÁGINA (uma rede que cai a meio, um
# bloqueador). A procura e a previsão continuam; o que esse ficheiro fazia sai de
# cena. A página arranca COM sessão e com Carcavelos guardada.
@seccao('5c', 'sem um dos ficheiros de JavaScript')
def _():
    f = notas()
    carcavelos = next(p['id'] for p in PRAIAS if p['n'] == 'Praia de Carcavelos')
    arranque = """window.__erros = []; addEventListener('error', function(e){ if(e.message) __erros.push(String(e.message)); });
      addEventListener('unhandledrejection', function(e){ __erros.push('promessa: ' + e.reason); });
      %s localStorage.setItem('pm:favoritos', JSON.stringify([{id: '%s', n: 'Praia de Carcavelos', t: 1}]));""" % (sessao(), carcavelos)
    for falta, glob, tira, estrela in (('js/conta.js', 'Conta', 1, False), ('js/favoritos.js', 'Favoritos', 0, False),
                                       ('js/mapa.js', 'Mapa', 1, True), ('mapa/estilo.js', 'EstiloMapa', 1, True), ('mapa/desenho.js', 'Desenho', 1, True)):
        c = novo(1280, 900, webgl=True, pagina=None)
        c.cmd('Network.setBlockedURLs', urls=['*/assets/' + falta + '*'])
        c.cmd('Page.addScriptToEvaluateOnNewDocument', source=arranque)
        ir(c, '/')
        if not c.js("typeof window.%s === 'undefined' && Array.isArray(window.__erros) && !!localStorage.getItem('pm:sessao')" % glob):
            erro('sem o %s: o ensaio não pegou, e não mediu nada' % falta)
            continue
        lista = bool(esperar(c, "document.querySelectorAll('#melhores .melhor').length", 3))
        escrever(c, 'carcavelos')
        n = len([s for s in sugestoes(c) if s['i'] is not None])
        tecla(c, 'Enter')
        veio = bool(esperar(c, _CARTAO % (json.dumps(carcavelos), 'null'), 10))
        d, u = ler(c), c.js("""(function(){ var v = function(i){ return !!document.getElementById(i).getClientRects().length; };
          return {estrela: v('v-estrela'), entrar: v('conta-entrar'), circulo: v('conta-abrir'), tira: document.querySelectorAll('#favoritos:not([hidden]) .fav').length, erros: __erros}; })()""")
        ver(lista and n and veio and d['praia'] == 'Praia de Carcavelos' and d['nota'] == nota(f, carcavelos) and len(d['partes']) == 2 and not u['erros'],
            'sem o %s a lista, a procura e a previsão continuam' % falta, 'sem o %s: «As melhores hoje» %s, %d sugestões, a previsão de %s %s, nota %s, o ecrã diz «%s», erros %s'
            % (falta, 'aparece' if lista else 'não aparece', n, d['praia'], 'chega' if veio else 'não chega ao cartão', d['nota'], d['estado'], u['erros'][:3]))
        if glob in ('Conta', 'Favoritos'):
            ver(u['tira'] == tira and u['estrela'] == estrela and not u['entrar'] and not u['circulo'], '  e saem a estrela e a conta; ficam %d praias guardadas' % tira,
                'sem o %s, o que sobra está assim: %s' % (falta, u))
        fechar(c)


# OS PAINÉIS DA CONTA NUM ECRÃ BAIXO. O topo fica e o corpo rola: com ele no fim, o
# último botão tem de estar inteiro dentro do painel. O painel em si não se rola
# daqui: um dedo também não o rola, e era assim que o defeito se escondia.
_JANELA = r"""(function(id, ultimo){
  var p = document.getElementById(id), k = p.querySelector('.painel__corpo'), b = document.querySelector(ultimo), x = p.querySelector('.painel__x');
  var topo = function(){ return x ? Math.round(x.getBoundingClientRect().top - p.getBoundingClientRect().top) : 1; }, antes = topo();
  k.scrollTop = 1e6;
  var P = p.getBoundingClientRect(), B = b.getBoundingClientRect(), z = document.elementFromPoint(B.left + B.width / 2, B.bottom - 3);
  return {aberta: p.open, noEcra: P.top >= 0 && P.left >= 0 && P.bottom <= innerHeight && P.right <= innerWidth, falta: Math.max(0, Math.round(B.bottom - P.bottom)),
    toca: !!z && b.contains(z), topoFica: antes > 0 && topo() === antes, rolada: p.scrollTop}; })('%s', '%s')"""

# Quem tem o foco tem de se ver inteiro, e não por trás do que fica preso ao fundo.
_FOCO_A_VISTA = r"""(function(a){ var b = a.getBoundingClientRect(), x = b.left + b.width / 2;
  return [b.top + 4, b.bottom - 4].every(function(y){ var t = document.elementFromPoint(x, y); return !!t && (t === a || a.contains(t)); }) ? '' : (a.getAttribute('aria-label') || a.textContent).trim(); })(document.activeElement)"""


@seccao('5d', 'os painéis da conta, num ecrã baixo e com o teclado')
def _():
    notas()
    quinze = json.dumps(json.dumps([{'id': p['id'], 'n': p['n'], 't': 1} for p in PRAIAS[:15]]))
    com = sessao() + "localStorage.setItem('pm:favoritos', %s);" % quinze
    c = novo(375, 667)
    maus, vistas = [], 0
    for larg, alt in ((375, 667), (844, 390), (320, 568)):
        tamanho(c, larg, alt)
        for arranque, passos in (('', (('#conta-entrar', 'entrar', '#entrar [data-entrar=google]'),)),
                                 (com, (('#conta-abrir', 'perfil', '#perfil-mais summary'), ('#perfil-mais summary', 'perfil', '#conta-apagar'), ('#conta-apagar', 'confirmar', '#confirmar-sim')))):
            c.js('localStorage.clear();' + arranque)
            ir(c, '/')
            for carrega, janela, ultimo in passos:
                clicar(c, carrega)
                parado(c)
                d = c.js(_JANELA % (janela, ultimo))
                vistas += 1
                if d != {'aberta': True, 'noEcra': True, 'falta': 0, 'toca': True, 'topoFica': True, 'rolada': 0}:
                    maus.append('%d×%d, #%s, rolado até ao fim: %s' % (larg, alt, janela, 'faltam %d px de «%s»' % (d['falta'], c.js("document.querySelector('%s').textContent.trim()" % ultimo)) if d['falta'] else d))
    ver(not maus and vistas == 12, '«Entrar», o Perfil com 15 praias e a pergunta de apagar cabem no ecrã, e chega-se ao último botão de todos (375×667, 844×390 e 320×568)', 'os painéis da conta: %s' % ' | '.join(maus))

    # Com o teclado, no computador: o foco nunca fica escondido, há contorno à volta dele,
    # e Escape fecha um painel de cada vez, sem se perder o lugar.
    tamanho(c, 1280, 700)
    ir(c, '/')
    c.js("document.getElementById('conta-abrir').focus()")
    tecla(c, 'Enter')
    parado(c)
    escondidos, vistos = [], set()
    for _i in range(34):
        x = c.js(_FOCO_A_VISTA)
        vistos.add(c.js("[].indexOf.call(document.querySelectorAll('#perfil *'), document.activeElement)"))
        if x:
            escondidos.append(x)
        tecla(c, 'Tab')
    ver(not escondidos and len(vistos - {-1}) == 33, 'com o Tab passa-se pelo Perfil todo (%d comandos), e o que tem o foco está sempre à vista' % len(vistos),
        'no Perfil, com o Tab, passou-se por %d comandos e ficaram escondidos: %s' % (len(vistos), escondidos[:4]))
    for q in ('#perfil-mais summary', '#conta-apagar'):
        c.js("document.querySelector('%s').focus()" % q)
        tecla(c, 'Enter')
        parado(c)
    d = c.js("[document.getElementById('confirmar').open && document.activeElement.id, getComputedStyle(document.activeElement).outlineStyle]")
    ver(d[0] == 'confirmar-nao' and d[1] != 'none', 'com o teclado chega-se à pergunta, já em «Cancelar», e vê-se o contorno do foco', 'com o teclado, a pergunta de apagar abre com o foco e o contorno: %s' % d)
    v = []
    for janela in ('confirmar', 'perfil'):
        tecla(c, 'Escape')
        esperar(c, "!document.getElementById('%s').open" % janela, 3)
        v.append([c.js("document.getElementById('confirmar').open"), c.js("document.getElementById('perfil').open"), foco(c)])
    ver(v == [[False, True, '#conta-apagar'], [False, False, '#conta-abrir']], 'Escape fecha a pergunta e volta ao «Apagar a conta»; outro fecha o Perfil e volta ao círculo', 'com dois Escapes: pergunta aberta, Perfil aberto, foco = %s' % v)
    # Com o rato não há contorno nenhum, nem no que recebe o foco por código (Safari).
    clicar(c, '#conta-abrir')
    parado(c)
    d = c.js("[document.getElementById('perfil').open, document.documentElement.classList.contains('ponteiro'), getComputedStyle(document.activeElement).outlineStyle]")
    ver(d == [True, True, 'none'], 'com o rato, o painel abre sem contornos à volta dos botões', 'com o rato: aberto, marcado como rato, contorno = %s' % d)
    # O X tem a cor da caixa das praias: ao rolar, o que passa por trás dele já se desfez. Ao reabrir, a letra do
    # cimo está inteira outra vez.
    cimo = """(function(p){ var k = p.querySelector('.painel__corpo'), m = getComputedStyle(k); m = (m.maskImage || m.webkitMaskImage).match(/([\\d.]+)px/g).map(parseFloat), t = k.getBoundingClientRect().top;
      return {some: t + m[0], cheio: t + m[1], x: p.querySelector('.painel__x').getBoundingClientRect().bottom - 5, letra: document.getElementById('perfil-letra').getBoundingClientRect().top}; })(document.getElementById('perfil'))"""
    e0 = c.js(cimo)
    c.js("document.querySelector('#perfil .painel__corpo').scrollTop = 200")
    esperar(c, "document.querySelector('#perfil .painel__corpo').style.getPropertyValue('--rolou') === '28px'", 2)
    e1 = c.js(cimo)
    tecla(c, 'Escape')
    esperar(c, "!document.getElementById('perfil').open", 3)
    clicar(c, '#conta-abrir')
    parado(c)
    e2 = c.js(cimo)
    ver(all(e['cheio'] <= e['letra'] + .5 for e in (e0, e2)) and e1['some'] >= e1['x'] - .5, 'ao rolar, as praias desfazem-se antes do X; no princípio e ao reabrir, o cimo está inteiro',
        'o cimo do Perfil parado, rolado e reaberto: %s' % [e0, e1, e2])


def arrastar(c, x, y, dy, passos=8, ms=16):
    """Um dedo a descer (ou a subir) devagar, e a largar."""
    c.cmd('Input.dispatchTouchEvent', type='touchStart', touchPoints=[{'x': x, 'y': y}])
    for i in range(1, passos + 1):
        c.cmd('Input.dispatchTouchEvent', type='touchMove', touchPoints=[{'x': x, 'y': y + dy * i / passos}])
        time.sleep(ms / 1000)
    c.cmd('Input.dispatchTouchEvent', type='touchEnd', touchPoints=[])
    time.sleep(.05)
    parado(c)


# DO PRINCÍPIO AO FIM, num telemóvel: entra-se, veem-se as praias da conta, tira-se uma,
# abre-se outra, termina-se a sessão e apaga-se a conta.
@seccao('5e', 'a conta, do princípio ao fim')
def _():
    notas()
    CARCAVELOS = next(p['id'] for p in PRAIAS if p['n'] == 'Praia de Carcavelos')
    c = novo(390, 844, antes=_CONTA_VIVA)
    na_conta = lambda: [x['praia_id'] for x in c.js("JSON.parse(sessionStorage.getItem('ensaio:conta') || '[]')")]
    guardadas = lambda: [x['id'] for x in json.loads(c.js("localStorage.getItem('pm:favoritos') || '[]'"))]
    fav = lambda *ids: json.dumps(json.dumps([{'id': i, 'n': PORID[i]['n'], 't': 1} for i in ids]))

    # A VOLTA da Apple. Enquanto a conta não responde, o botão di-lo; quando responde, as
    # praias dela juntam-se às que já cá estavam.
    E = 'E' * 32
    c.js("localStorage.setItem('pm:favoritos', %s); Favoritos.guardarAntesDeEntrar();" % fav(FURADOURO))
    ir(c, '/')
    c.js("Favoritos.guardarAntesDeEntrar(); sessionStorage.setItem('ensaio:conta', %s); sessionStorage.setItem('pm:entrada', %s); name = 'prende'"
         % (json.dumps(json.dumps([{'praia_id': i, 'nome': PORID[i]['n'], 'criado_em': '2026-12-0%dT10:00:00Z' % k} for k, i in ((2, NAZARE), (1, CARCAVELOS))])),
            json.dumps(json.dumps({'fornecedor': 'apple', 'estado': E, 'nonce': 'N' * 43, 'volta': '/'}))))
    ir(c, '/privacidade.html', "!window.__velha && document.readyState === 'complete'")
    ir(c, '/#code=c.1&id_token=a.b.c&state=' + E)
    d = c.js("(function(b){ return [b.textContent, b.getAttribute('aria-busy'), !!b.getClientRects().length, location.hash]; })(document.getElementById('conta-entrar'))")
    clicar(c, '#conta-entrar')
    ver(d == ['A entrar…', 'true', True, ''] and not c.js(_CONTA)['aberto'], 'de volta da Apple, enquanto a conta não responde: «A entrar…»', 'de volta da Apple, com a conta por responder, o botão está assim: %s' % d)
    c.js("name = ''; __conta.soltar()")
    esperar(c, "Conta.activa() && Favoritos.lista().length === 3 && document.querySelectorAll('.fav').length === 3", 8)
    d = c.js(_CONTA)
    ver(d['circulo'] and not d['entrar'] and d['letra'] == 'M' and not d['aberto'] and guardadas() == [NAZARE, CARCAVELOS, FURADOURO] and esperar(c, "JSON.parse(sessionStorage.getItem('ensaio:conta')).length === 3", 5),
        'e entra: o círculo com a letra, e as praias da conta juntas às deste aparelho', 'depois de entrar: %s; guardadas %s; na conta %s' % (d, guardadas(), na_conta()))

    # O PERFIL: quem entrou e as praias, com a estrela de cada uma.
    clicar(c, '#conta-abrir')
    parado(c)
    p = c.js(_PERFIL)
    ver(p == {'aberto': True, 'letra': 'M', 'email': 'maria.santos@exemplo.pt', 'com': 'Entraste com a Apple', 'quantas': '3 de 15', 'vazio': '', 'apagar': False,
              'praias': [['Nazaré', '', 'true'], ['Carcavelos', 'Cascais', 'true'], ['Furadouro', 'Ovar', 'true']]},
        'o Perfil diz quem entrou, com quem e as praias, e não deixa o «Apagar a conta» à vista', 'o Perfil diz: %s' % p)
    clicar(c, '.perfil__estrela', 1)
    p, foi = c.js(_PERFIL), esperar(c, "JSON.parse(sessionStorage.getItem('ensaio:conta')).length === 2", 5)
    ver(foi and p['quantas'] == '2 de 15' and [x[2] for x in p['praias']] == ['true', 'false', 'true'] and CARCAVELOS not in guardadas() + na_conta(),
        'a estrela tira a praia do aparelho e da conta, e a linha fica para se voltar atrás', 'depois de tirar Carcavelos: %s; guardadas %s; na conta %s' % (p, guardadas(), na_conta()))
    clicar(c, '.perfil__estrela', 1)
    p, foi = c.js(_PERFIL), esperar(c, "JSON.parse(sessionStorage.getItem('ensaio:conta')).length === 3", 5)
    ver(foi and p['quantas'] == '3 de 15' and [x[2] for x in p['praias']] == ['true'] * 3 and CARCAVELOS in guardadas(), 'outro toque volta a guardá-la', 'depois de voltar a guardar Carcavelos: %s; guardadas %s; na conta %s' % (p, guardadas(), na_conta()))

    # A FOLHA DESCE COM O DEDO; um puxão pequeno não a fecha, e a página de trás não anda.
    d = []
    for dy in (60, 220):
        arrastar(c, 120, c.js("document.getElementById('perfil-email').getBoundingClientRect().top"), dy, ms=40 if dy == 60 else 16)
        d.append([c.js("document.getElementById('perfil').open"), c.js("document.getElementById('perfil').style.transform")])
    ver(d == [[True, ''], [False, '']], 'a folha fecha-se puxando-a para baixo, e um puxão pequeno não chega', 'puxar 60 e depois 220 px: %s' % d)
    clicar(c, '#conta-abrir')
    parado(c)
    c.cmd('Input.synthesizeScrollGesture', x=195, y=60, yDistance=-40, xDistance=0, gestureSourceType='touch', speed=600)
    c.cmd('Input.synthesizeScrollGesture', x=195, y=400, yDistance=-300, xDistance=0, gestureSourceType='touch', speed=1200)
    d = c.js("[scrollY, document.getElementById('perfil').open]")
    ver(d == [0, True], 'com ela aberta, os dedos não rolam a página de trás', 'com a folha aberta, a página de trás rolou %s px; continua aberta: %s' % tuple(d))
    clicar(c, '.perfil__praia', guardadas().index(CARCAVELOS))
    d = cartao(c, CARCAVELOS)
    ver(d['praia'] == 'Praia de Carcavelos' and not c.js("document.getElementById('perfil').open"), 'tocar numa praia fecha o Perfil e abre-a', 'depois de tocar em Carcavelos: %s, Perfil aberto: %s' % (d['praia'], c.js("document.getElementById('perfil').open")))

    # TERMINAR SESSÃO devolve o aparelho ao que era antes de entrar.
    clicar(c, '#conta-abrir')
    parado(c)
    clicar(c, '#conta-sair')
    parado(c)
    d = c.js(_CONTA)
    x = [c.js("document.getElementById('perfil').open"), foco(c), guardadas(), sorted(na_conta()), ler(c)['estado']]
    ver(d['entrar'] and not d['circulo'] and d['guardada'] is None and x == [False, '#conta-entrar', [FURADOURO], sorted([FURADOURO, NAZARE, CARCAVELOS]), 'Sessão terminada. As tuas praias continuam na conta.'],
        'terminar sessão: «%s», e o aparelho fica com as praias de antes' % x[4], 'depois de terminar sessão: %s; Perfil aberto, foco, guardadas, na conta e frase: %s' % (d, x))

    # APAGAR pergunta primeiro; se falhar, di-lo ali; e as praias ficam no aparelho, que é
    # o que a pergunta promete, mesmo a quem entrou num aparelho sem nenhuma.
    c.js("localStorage.setItem('pm:favoritos', '[]')")
    ir(c, '/')
    c.js("Favoritos.guardarAntesDeEntrar(); localStorage.setItem('pm:sessao', JSON.stringify({token: 'T', id: '9', fornecedor: 'google', nome: '', email: 'maria.santos@exemplo.pt'}))")
    ir(c, '/')
    esperar(c, "document.querySelectorAll('.fav').length === 3", 8)
    for q in ('#conta-abrir', '#perfil-mais summary', '#conta-apagar'):
        clicar(c, q)
        parado(c)
    pergunta = c.js("document.getElementById('confirmar-texto').textContent")
    clicar(c, '#confirmar-nao')
    parado(c)
    ver(pergunta == 'A conta e as 3 praias guardadas nela são apagadas para sempre. Neste aparelho, as praias ficam.' and c.js("[document.getElementById('confirmar').open, document.getElementById('perfil').open]") == [False, True]
        and 'POST /conta/apagar' not in c.js('__conta.pedidos'), 'a pergunta diz o que se perde e o que fica, e «Cancelar» não apaga nada', 'a pergunta diz «%s»; pedidos depois de «Cancelar»: %s' % (pergunta, c.js('__conta.pedidos')))
    clicar(c, '#conta-apagar')
    parado(c)
    c.js('__conta.falha = 500')
    clicar(c, '#confirmar-sim')
    esperar(c, "!document.getElementById('confirmar-erro').hidden", 5)
    d = c.js("[document.getElementById('confirmar').open, document.getElementById('confirmar-erro').textContent, document.getElementById('confirmar-sim').textContent, document.getElementById('confirmar-sim').disabled, Conta.activa()]")
    ver(d == [True, 'Não conseguimos apagar a conta. Tenta outra vez daqui a pouco.', 'Apagar para sempre', False, True], 'se a conta não responde, a pergunta fica e di-lo', 'com a conta a falhar: %s' % d)
    c.js('__conta.falha = 0')
    clicar(c, '#confirmar-sim')
    esperar(c, '!Conta.activa()', 5)
    parado(c)
    d = [c.js("[].map.call(document.querySelectorAll('dialog'), function(x){ return x.open; }).indexOf(true)"), foco(c), sorted(guardadas()), na_conta(), ler(c)['estado']]
    tres = sorted([FURADOURO, NAZARE, CARCAVELOS])
    ver(d == [-1, '#conta-entrar', tres, [], 'Conta apagada. As praias ficaram neste aparelho.'], 'e apaga: «%s», e ficaram' % d[4], 'depois de apagar: painel aberto, foco, guardadas, na conta e frase = %s' % d)
    ir(c, '/')
    d = [sorted(guardadas()), c.js("localStorage.getItem('pm:favoritos-antes')"), c.js(_CONTA)['entrar']]
    ver(d == [tres, None, True], 'e continuam lá depois de recarregar', 'depois de recarregar: guardadas, lista de antes e «Entrar» = %s' % d)


# AS PÁGINAS DE TEXTO: nada a rolar para o lado, e tudo legível até ao fundo. A janela
# é muito alta de propósito: cabe mais em cada fotografia, e o texto é o mesmo.
@seccao('6', 'as páginas de texto')
def _():
    lida = "!window.__velha && document.readyState === 'complete'"
    for larg in (375, 1280):
        c = novo(larg, 2600, pagina=None)
        for pag in ('/privacidade.html', '/metodologia/', '/nortada/', '/praias/', '/praias/norte/'):
            ir(c, pag, lida)
            largos = []
            for l in (320, 768, larg) if larg < 1000 else (larg,):
                tamanho(c, l, 2600)
                sai = c.js("document.documentElement.scrollWidth - innerWidth")
                if sai > 0:
                    largos.append('a %d px rola %d px para o lado' % (l, sai))
            maus, textos = [], 0
            for tema in ('light', 'dark'):
                vestir(c, tema)
                y = 0
                while y == 0 or y < c.js('document.documentElement.scrollHeight'):
                    c.js("scrollTo({top: %d, behavior: 'instant'})" % y)
                    maus += ['%s: %s' % (tema, m) for m in contraste(c)]
                    textos += c.medidos
                    y += 2400
            volta = c.js("[!!document.querySelector('.texto__voltar a, .migalhas a'), document.querySelectorAll('.texto__pendente').length, document.querySelectorAll('h2').length]")
            ver(not largos and not maus and textos > 40 and volta[:2] == [True, 0] and volta[2] >= (4 if 'privacidade' in pag else 0), '%s, %d px: cabe, lê-se até ao fundo nos dois temas (%d textos), e tem o caminho de volta' % (pag, larg, textos),
                '%s, %d px: %s' % (pag, larg, '; '.join(largos + maus[:5]) or 'textos medidos, caminho de volta, coisas por preencher e títulos: %s' % ([textos] + volta)))
        fechar(c)


# =========================================================================
# O MAPA A SÉRIO (WebGL por software). Pergunta-se-lhe onde está cada praia e
# carrega-se aí. Os mosaicos dão 404 neste servidor: fica o contorno, e chega.
def no_mapa(c):
    """As pastilhas do mapa em que se pode tocar: [{i, n, x, y}], da melhor nota para a pior."""
    return c.js(r"""(function(){ var m = __mapa.mapa, t = document.getElementById('mapa-tela').getBoundingClientRect(), vistas = {};
      return m.queryRenderedFeatures({layers: ['pastilhas']}).filter(function(f){ return !vistas[f.properties.i] && (vistas[f.properties.i] = 1); })
        .map(function(f){ var q = m.project(f.geometry.coordinates); return {i: f.properties.i, n: f.properties.n, x: q.x + t.left, y: q.y + t.top}; })
        .filter(function(q){ var e = document.elementFromPoint(q.x, q.y); return e && e.tagName === 'CANVAS'; }).sort(function(a, b){ return b.n - a.n || a.i - b.i; }); })()""")


def pintado(c, minimo=6):
    """Espera pelas pastilhas: o motor pinta-as uns quadros depois de as receber."""
    esperar(c, "__mapa.mapa.loaded() && __mapa.mapa.queryRenderedFeatures({layers: ['pastilhas']}).length >= %d" % minimo, 20)
    return no_mapa(c)


def cheias(c, xs):
    """Que parte do lugar de cada pastilha tem a cor da nota dela, no ecrã: de 0 a 1.

    A cor certa é a das pastilhas das listas: o mapa pinta com um ficheiro só dele."""
    (_, _, px), _ = fotografar(c)
    cores, r = c.js("(function(s){ var r = {}; ['verde', 'amarelo', 'vermelho'].forEach(function(k){ r[k] = s.getPropertyValue('--pas-' + k).trim(); }); return r; })(getComputedStyle(document.documentElement))"), []
    for x in xs:
        alvo = [int(cores[cor(x['n'])][j:j + 2], 16) for j in (1, 3, 5)]
        q = [px(int(round(x['x'])) + a, int(round(x['y'])) + 1 + b) for a in range(-12, 13, 2) for b in range(-8, 9, 2)]
        r.append(sum(1 for v in q if v and max(abs(v[j] - alvo[j]) for j in range(3)) <= 12) / float(len(q)))
    return r


# O motor já deu pelo tamanho novo do ecrã.
_AJUSTADO = "(function(q, m){ return Math.abs(q.width - m.clientWidth) < 1 && Math.abs(q.height - m.clientHeight) < 1; })(__mapa.mapa.getCanvas().getBoundingClientRect(), __mapa.mapa.getContainer())"


def terra(c, px=None):
    """Em quantos de seis sítios do interior se vê a cor da terra (no ecrã, ou numa
    fotografia tirada antes). A etiqueta da praia escolhida pode tapar um."""
    px = px or fotografar(c)[0][2]
    t, q = c.js("(function(m, t){ var b = t.getBoundingClientRect(); return [EstiloMapa.TEMAS.claro.terra, [[-8.1, 39.2], [-7.5, 41.2], [-8.3, 38.2], [-7.45, 38.75], [-7.15, 40.6], [-7.9, 37.7]].map(function(x){ var p = m.project(x);"
                " return [Math.round(p.x + b.left), Math.round(p.y + b.top)]; })]; })(__mapa.mapa, document.getElementById('mapa-tela'))")
    certa = [int(t[i:i + 2], 16) for i in (1, 3, 5)]
    return sum(1 for x, y in q if max(abs(a - b) for a, b in zip(px(x, y) or (0, 0, 0), certa)) <= 6)


# O que espreita por baixo do nome da praia escolhida: pastilhas das outras e nomes de terras.
_ESPREITAM = r"""(function(){ var m = __mapa.mapa, t = document.getElementById('mapa-tela').getBoundingClientRect(), e = document.querySelector('#mapa .etiqueta').getBoundingClientRect(), v = {};
  var letras = m.getStyle().layers.filter(function(l){ return l.type === 'symbol' && l.id !== 'lugar'; }).map(function(l){ return l.id; });
  m.queryRenderedFeatures([[e.left - t.left + 1.5, e.top - t.top + 1.5], [e.right - t.left - 1.5, e.bottom - t.top - 1.5]], {layers: letras}).forEach(function(f){
    var p = f.properties; v[(p.nome || p.name) + (p.n == null ? '' : ', ' + p.n)] = 1; }); return Object.keys(v); })()"""


# A etiqueta da praia escolhida (o nome, a nota e a seta) não pode sair do mapa nem
# ficar por baixo do que está em cima dele. Uma a uma, com o país à vista.
_ETIQUETAS = r"""(function(ids){
  var t = document.getElementById('mapa-tela').getBoundingClientRect(), r = {nome: [], nota: [], seta: [], tapada: []};
  ids.forEach(function(i){ __mapa.escolher(i);
    var e = document.querySelector('#mapa .etiqueta'), nome = e.querySelector('.etiqueta__nome').textContent, tapa = false;
    [['nome', '.etiqueta__nome'], ['nota', '.pas'], ['seta', 'svg']].forEach(function(q){
      var x = e.querySelector(q[1]), b = x && x.getBoundingClientRect(); if(!b || !b.width) return;
      if(Math.max(t.left - b.left, b.right - t.right, t.top - b.top, b.bottom - t.bottom) > 1) r[q[0]].push(nome);
      for(var h = b.left + 1; h < b.right && !tapa && q[0] !== 'seta'; h += 5) for(var j = 0; j < 3; j++){
        var z = document.elementFromPoint(h, b.top + 2 + (b.height - 4) * j / 2); if(z && !z.closest('#mapa-tela')) tapa = true; } });
    if(tapa) r.tapada.push(nome); });
  __mapa.escolher(null); return r; })(%s)"""


@seccao('6b', 'o mapa: tocar numa praia, ilhas, mar e rio')
def _():
    f = notas()
    erros = "window.__erros = []; addEventListener('error', function(e){ if(e.message) __erros.push(e.message); }); addEventListener('unhandledrejection', function(e){ __erros.push(String(e.reason)); });"
    for larg, alt in ((1280, 900), (390, 844)):
        rot = '%d px' % larg
        c = novo(larg, alt, webgl=True, antes=erros, pagina='/' if larg > 1000 else '/mapa/')
        mapa_pronto(c)
        p = pintado(c)
        ver(len(p) >= 6 and all(PRAIAS[x['i']]['m'] and x['n'] == nota(f, PRAIAS[x['i']]['id']) for x in p) and c.js('__mapa.emCasa()') and terra(c) >= 5,
            '%s: o país todo, com a terra pintada e %d pastilhas com a nota da praia delas' % (rot, len(p)), '%s: no mapa estão as pastilhas %s, e a terra vê-se em %d de 6 sítios' % (rot, p[:6], terra(c)))
        # E estão mesmo pintadas: a cor de cada uma, no ecrã, e não só nos dados.
        maus = [x for x, q in zip(p[:8], cheias(c, p[:8])) if q < .4]
        ver(not maus, '%s: pintadas com a cor da nota' % rot, '%s: no mapa não estão com a cor da nota: %s' % (rot, [(PRAIAS[x['i']]['n'], x['n']) for x in maus]))
        # A praia com etiqueta não leva também a pastilha (era a nota duas vezes), e as
        # vizinhas que lhe ficavam por baixo saem.
        com, sem, maus = cheias(c, p[:1])[0], None, []
        # Na Costa Nova eram o Porto e Aveiro que ficavam a meio (22 dez 2026).
        for i in [x['i'] for x in p[:4]] + [q['i'] for q in PRAIAS if q['n'] == 'Praia da Costa Nova']:
            c.js('__mapa.escolher(%d)' % i)
            time.sleep(.5)
            if not esperar(c, _ESPREITAM + '.length === 0', 4):
                maus.append('%s: %s' % (PRAIAS[i]['n'], c.js(_ESPREITAM)))
            sem = cheias(c, p[:1])[0] if sem is None else sem
        c.js('__mapa.escolher(null)')
        ver(not maus, '%s: por baixo do nome da escolhida não espreita nada' % rot, '%s: por baixo do nome da praia escolhida espreita: %s' % (rot, maus))
        ver(com > .4 and sem < .2, '%s: e a que tem o nome escrito fica só com o ponto' % rot, '%s: com a etiqueta por cima, a pastilha de %s continua lá (%.0f %% da cor dela, e sem etiqueta %.0f %%)' % (rot, PRAIAS[p[0]['i']]['n'], sem * 100, com * 100))
        # Todas as praias de mar do continente, uma a uma, com o país à vista.
        ids = [q['i'] for q in PRAIAS if q['m'] and q['r'] not in ('Açores', 'Madeira')]
        for l, a in ((larg, alt),) if not c.movel else ((390, 844), (375, 667), (360, 740), (320, 568)):
            if l != c.larg:
                tamanho(c, l, a)
                esperar(c, _AJUSTADO, 8)
                mapa_parado(c)
            m = c.js(_ETIQUETAS % json.dumps(ids))
            ver(not any(m.values()), '%d px: a etiqueta de qualquer das %d praias cabe no mapa, sem nada por cima' % (l, len(ids)), '%d px: a etiqueta da praia escolhida sai do ecrã ou fica tapada: %s'
                % (l, '; '.join('%s em %d praias (%s)' % ({'nome': 'o nome cortado', 'nota': 'a nota cortada', 'seta': 'a seta de fora', 'tapada': 'o nome ou a nota por baixo dos comandos'}[k], len(v), ', '.join(v[:2])) for k, v in m.items() if v)))
        if c.larg != larg:
            tamanho(c, larg, alt)
            esperar(c, _AJUSTADO, 8)
            mapa_parado(c)

        # Tocar numa pastilha.
        alvo = p[2]
        nome, nid = PRAIAS[alvo['i']]['n'], PRAIAS[alvo['i']]['id']
        clicar(c, (alvo['x'], alvo['y']))
        if c.movel:
            esperar(c, "!!document.querySelector('#mapa .etiqueta')", 5)
            e, d = etiqueta(c), ler(c)
            ver(e and e['nome'] == nome and e['nota'] == alvo['n'] and e['lido'] == '%s, nota %d. Abrir' % (nome, alvo['n']) and d['caminho'] == '/mapa/'
                and [x['nota'] for x in d['dias']] == [nota(f, nid, k) for k in range(6)], '%s: tocar numa praia escreve-lhe o nome («%s»), e os dias passam a ser os dela' % (rot, e and e['lido']),
                '%s: tocar em %s deu a etiqueta %s, em %s, com os dias %s' % (rot, nome, e, d['caminho'], [x['nota'] for x in d['dias']]))
            clicar(c, '#dia-2')
            mapa_parado(c)
            ver((etiqueta(c) or {}).get('nota') == nota(f, nid, 2), '%s: e o dia muda a nota no mapa' % rot, '%s: no dia 2 o mapa diz %s, e a nota é %s' % (rot, etiqueta(c), nota(f, nid, 2)))
            clicar(c, '#dia-0')
            clicar(c, (28.0, 330.0))        # o mar, longe de tudo
            esperar(c, "!document.querySelector('#mapa .etiqueta')", 5)
            ver(not etiqueta(c) and [x['nota'] for x in ler(c)['dias']] == [None] * 6, '%s: tocar no mar tira-o' % rot, '%s: depois de tocar no mar ficou %s' % (rot, etiqueta(c)))
        else:
            d = cartao(c, nid)
            mapa_parado(c)
            e = etiqueta(c)
            ver(d['praia'] == nome and d['nota'] == alvo['n'] and e and e['nome'] == nome, '%s: tocar numa praia abre-lhe o cartão (%s, %d)' % (rot, nome, alvo['n']),
                '%s: tocar em %s no mapa abriu %s, com a etiqueta %s' % (rot, nome, d['praia'], e))
            clicar(c, '#v-fechar')
            esperar(c, _LISTA + '.length', 5)
            l = c.js(_LISTA)
            x, y = ponto(c, '.melhor', 1)
            c.cmd('Input.dispatchMouseEvent', type='mouseMoved', x=x, y=y)
            s = esperar(c, "(document.querySelector('#mapa .etiqueta--sobre .etiqueta__nome') || {}).textContent", 5)
            ver(s == l[1]['nome'], '%s: passar o rato por uma das melhores mostra-a no mapa' % rot, '%s: com o rato em %s o mapa mostra %s' % (rot, l[1]['nome'], s))
            if not c.js("document.getElementById('mapa-voltar').hidden"):
                clicar(c, '#mapa-voltar')
                mapa_parado(c)

        # As ilhas: a melhor nota de cada arquipélago, e um toque leva lá.
        for nome, chave in (('Açores', 'acores'), ('Madeira', 'madeira')):
            esperar(c, "!document.getElementById('ilhas').hidden", 5)
            de = [q for q in PRAIAS if q['r'] == nome and q['m']]
            melhor = max(nota(f, q['id']) for q in de)
            lido = c.js("document.querySelector('[data-ilha=%s]').getAttribute('aria-label')" % chave)
            # Num aparelho rápido, o primeiro quadro do voo ainda está em casa; com o
            # WebGL por software já vai longe, e o que ele estraga não se via.
            c.js("(function(m, f){ m.fitBounds = function(){ m.fitBounds = f; f.apply(m, arguments); Promise.resolve().then(function(){ m.fire('move'); }); return m; }; })(__mapa.mapa, __mapa.mapa.fitBounds)")
            clicar(c, '[data-ilha=%s]' % chave)
            mapa_parado(c)
            esperar(c, "__mapa.zona() === '%s'" % chave, 8)
            d = c.js("[__mapa.zona(), document.getElementById('ilhas').hidden, document.getElementById('mapa-voltar').hidden]")
            ver(lido == '%s, a melhor praia tem %d' % (nome, melhor) and d == [chave, True, False] and dentro_da_vista(c, [q['id'] for q in de]) == len(de) and foco(c) == '#mapa-voltar',
                '%s: «%s», e o mapa vai às %d praias de lá' % (rot, lido, len(de)), '%s: a caixa diz «%s» (a melhor tem %d); depois do toque %s, %d de %d praias à vista, foco em %s'
                % (rot, lido, melhor, d, dentro_da_vista(c, [q['id'] for q in de]), len(de), foco(c)))
            if not c.movel:
                esperar(c, "document.querySelector('.melhores__zona').textContent === %s" % json.dumps(nome), 5)
                l, z = c.js(_LISTA), c.js("document.querySelector('.melhores__zona').textContent")
                certo = as_melhores(f, 0, lambda q: q['r'] == nome and q['m'])
                ver(z == nome and [x['nota'] for x in l] == certo, '%s: e «As melhores» são as de lá (%s)' % (rot, certo), '%s: depois de tocar em «%s», a lista tem as praias de lá mas chama-lhes «%s» (zoom %.2f); notas %s, e as certas são %s'
                    % (rot, nome, z, c.js('__mapa.mapa.getZoom()'), [x['nota'] for x in l], certo))
            clicar(c, '#mapa-voltar')
            mapa_parado(c)
            esperar(c, "__mapa.emCasa()", 8)
            ver(c.js("__mapa.emCasa()") and c.js("document.activeElement.tagName") == 'CANVAS', '%s: e «Portugal» volta, com o foco no mapa' % rot, '%s: voltar das ilhas deixou o foco em %s' % (rot, foco(c)))

        # Mar | Rio.
        clicar(c, '[data-tipo=rio]')
        mapa_parado(c)
        # As pastilhas de mar ficam no ecrã até o motor pintar as de rio.
        esperar(c, "(function(rio, q){ return q.length > 5 && q.every(function(x){ return rio.indexOf(x.properties.i) >= 0; }); })(%s, __mapa.mapa.queryRenderedFeatures({layers: ['pastilhas']}))" % json.dumps([p['i'] for p in PRAIAS if not p['m']]), 8)
        rios, q = c.js('__mapa.visiveis()'), pintado(c)
        s = c.js("[].map.call(document.querySelectorAll('#mapa-tipo [role=radio]'), function(b){ return b.dataset.tipo + b.getAttribute('aria-checked') + b.tabIndex; }).join(' ')")
        maus = [(PRAIAS[x['i']]['n'], x['n']) for x in q if x['n'] != nota(f, PRAIAS[x['i']]['id']) or PRAIAS[x['i']]['m']]
        ver(len(rios) > 20 and not any(PRAIAS[i]['m'] for i in rios) and q and not maus and s == 'marfalse-1 riotrue0', '%s: «Rio» deixa só as %d de rio' % (rot, len(rios)),
            '%s: em «Rio» o mapa tem %d praias, %d delas de mar; pastilhas a mais ou com outra nota: %s; o seletor diz %s' % (rot, len(rios), len([i for i in rios if PRAIAS[i]['m']]), maus or len(q), s))
        if not c.movel:
            certo = as_melhores(f, 0, lambda p: not p['m'] and p['r'] not in ('Açores', 'Madeira'))
            ver([x['nota'] for x in c.js(_LISTA)] == certo, '%s: e «As melhores» também (%s)' % (rot, certo), '%s: em «Rio» a lista diz %s, e as certas são %s' % (rot, c.js(_LISTA), certo))
        c.js("document.querySelector('[data-tipo=rio]').focus()")
        tecla(c, 'ArrowLeft')
        ver(c.js("document.activeElement.dataset.tipo") == 'mar' and c.js("document.querySelector('[data-tipo=mar]').getAttribute('aria-checked')") == 'true',
            '%s: com as setas volta-se ao mar, e o foco vai atrás' % rot, '%s: a seta em «Rio» deixou o foco em %s' % (rot, foco(c)))
        if not c.movel:
            z = c.js('__mapa.mapa.getZoom()')
            clicar(c, '[data-zoom="1"]')
            mapa_parado(c)
            z1 = c.js('__mapa.mapa.getZoom()')
            clicar(c, '[data-zoom="-1"]')
            mapa_parado(c)
            z2 = c.js('__mapa.mapa.getZoom()')
            ver(z1 > z + .4 and abs(z2 - z) < .1, '%s: + e − aproximam e afastam' % rot, '%s: o zoom foi de %.2f para %.2f e %.2f' % (rot, z, z1, z2))
            # Anoitece com o mapa aberto: muda de cores, e continua lá tudo.
            c.js('__mapa.escolher(%d)' % p[1]['i'])
            vestir(c, 'dark')
            fim = time.time() + 15 * folga()
            while True:
                q = [x for x in no_mapa(c) if x['i'] != p[1]['i']][:6]
                noite = cheias(c, q)
                if len(q) == 6 and min(noite) >= .4 or time.time() > fim:
                    break
                time.sleep(.2)
            e = etiqueta(c)
            ver(len(q) == 6 and min(noite) >= .4 and e and e['nota'] == p[1]['n'], '%s: ao mudar para o tema escuro, o mapa muda de cores e fica com as notas e o nome' % rot,
                '%s: depois de mudar para o tema escuro o mapa tem a etiqueta %s, e as pastilhas %s' % (rot, e, [(PRAIAS[x['i']]['n'], x['n'], round(n, 2)) for x, n in zip(q, noite)]))
        # NADA A TERCEIROS: nem mosaicos, nem letras, nem contadores. Quem abre
        # isto só fala connosco e com a Open-Meteo (que aqui não chega a sair).
        fora = c.js("performance.getEntriesByType('resource').map(function(r){ return new URL(r.name).host; }).filter(function(h){ return h !== location.host; })")
        meteo = {_up.urlparse(x['u']).netloc for x in c.js('__pedidos')}
        ver(not fora and meteo <= {'api.open-meteo.com', 'marine-api.open-meteo.com'} and not c.js('__erros'), '%s: nenhum pedido a terceiros, e nenhum erro' % rot,
            '%s: pedidos a %s e a %s; erros: %s' % (rot, fora, meteo, c.js('__erros')))
        fechar(c)


# O TECLADO DO TELEMÓVEL tapa a página sem a encolher. No Safari do iPhone, com ele aberto,
# a página ainda se arrasta por baixo (sobe tudo, até o que é fixo) e volta ao sítio quando
# ele fecha. Viu-se no simulador a 22 dez 2026: as últimas sugestões ficavam por baixo do
# teclado, e a praia escolhida com a página subida ia parar 160 px acima do lugar dela.
# Aqui não há teclado: diz-se à página que só se vê uma parte, e sobe-se a página à mão.
@seccao('6b-teclado', 'a procura com o teclado aberto')
def _():
    falso = """(function(v){ v.tapado = 0; v.scale = 1; v.offsetTop = 0;
      Object.defineProperty(v, 'height', {get: function(){ return innerHeight - v.tapado; }});
      Object.defineProperty(v, 'pageTop', {get: function(){ return scrollY; }});
      Object.defineProperty(window, 'visualViewport', {value: v, configurable: true}); })(new EventTarget());"""
    for alt, tapado in ((844, 360), (549, 245)):
        c = novo(390, alt, webgl=True, antes=falso, pagina='/mapa/')
        mapa_pronto(c)
        for onde in ('Mapa', 'Início'):
            escrever(c, 'por')
            esperar(c, "document.querySelectorAll('#sugestoes .sugestao').length === 8", 5)
            c.js("visualViewport.tapado = %d; visualViewport.dispatchEvent(new Event('resize'))" % tapado)
            fundo, topo, ultima, cabem = c.js("""(function(l){ l.scrollTop = 0; var r = l.getBoundingClientRect(), s = [].slice.call(l.children);
              var c = s.filter(function(x){ return x.getBoundingClientRect().bottom <= r.bottom; }).length; l.scrollTop = 9999;
              return [r.bottom, r.top, s[s.length - 1].getBoundingClientRect().bottom, c]; })(document.getElementById('sugestoes'))""")
            ver(fundo <= alt - tapado and ultima <= alt - tapado and cabem >= 2, '%s, com %d px à vista: a lista acaba antes do teclado (%d sugestões) e chega-se à última' % (onde, alt - tapado, cabem),
                '%s, com %d px à vista: a lista vai de %d a %d, a última acaba em %d, e cabem %d' % (onde, alt - tapado, topo, fundo, ultima, cabem))
            c.js("visualViewport.tapado = 0; visualViewport.dispatchEvent(new Event('resize'))")
            escrever(c, '')
            if onde == 'Mapa':
                clicar(c, '.capsula [data-vista=inicio]')
                esperar(c, "document.body.dataset.vista === 'inicio'", 5)
        clicar(c, '.capsula [data-vista=mapa]')
        mapa_parado(c)
        p, y = next(q for q in PRAIAS if q['n'] == 'Praia da Rocha' and q['c'] == 'Portimão'), []
        for subida in (0, 246):
            escrever(c, p['n'])
            esperar(c, "document.querySelector('#sugestoes [data-i=\"%d\"]')" % p['i'], 5)
            c.js("document.documentElement.style.transform = 'translateY(-%dpx)'" % subida)
            c.js("document.querySelector('#sugestoes [data-i=\"%d\"]').click()" % p['i'])
            mapa_parado(c)
            y.append(round(c.js('__mapa.mapa.project(%s).y' % json.dumps([p['lo'], p['la']]))))
            c.js("document.documentElement.style.transform = ''")
            clicar(c, '#mapa-voltar')
            mapa_parado(c)
        ver(abs(y[0] - y[1]) <= 2, '%d px: com a página subida pelo teclado, a praia vai para o mesmo sítio (%d)' % (alt, y[0]),
            '%d px: a praia fica a %d px do topo do mapa, e com a página subida pelo teclado a %d' % (alt, y[0], y[1]))
        fechar(c)
    # Num telemóvel, o `:hover` fica colado ao último sítio tocado: a linha por onde se
    # arrastou a lista parecia escolhida.
    c = novo(1280, 480)
    soltos = c.js("""(function(m){ [].forEach.call(document.styleSheets, function(f){ (function anda(rs, rato){ [].forEach.call(rs, function(r){
      if (!rato && /:hover/.test(r.selectorText || '')) m.push(r.selectorText);
      if (r.cssRules) anda(r.cssRules, rato || /hover: ?hover/.test(r.conditionText || '')); }); })(f.cssRules, false); }); return m; })([])""")
    ver(not soltos, 'as cores de passar o rato são só para quem tem rato', 'estes ficam pintados depois de um toque: %s' % soltos)
    # E numa janela baixa do computador, a lista também não passa do fundo.
    escrever(c, 'por')
    esperar(c, "document.querySelectorAll('#sugestoes .sugestao').length === 8", 5)
    b = c.js("document.getElementById('sugestoes').getBoundingClientRect().bottom")
    ver(b <= 480, 'numa janela de 480 px a lista acaba dentro dela (%d)' % b, 'numa janela de 480 px a lista vai até %d' % b)
    fechar(c)


# COM POUCA REDE. Enquanto o motor do mapa não chega vê-se o contorno do país, no sítio
# onde o mapa o vai pôr; com o motor e sem os mosaicos, o mapa abre à mesma. Aqui o
# servidor fica com os pedidos na mão. SEM REDE fica o desenho, até ela voltar.
_ESBOCO = r"""(function(d){ var v = (d.match(/-?[\d.]+ -?[\d.]+/g) || []).map(function(x){ return x.split(' ').map(Number); }), g = [], pior = 0;
  Desenho.terra().geometry.coordinates.forEach(function(p){ p[0].forEach(function(q){ g.push(q); }); });
  if(!v.length || v.length !== g.length) return 999;
  g.forEach(function(q, i){ var p = __mapa.mapa.project(q); pior = Math.max(pior, Math.abs(p.x - v[i][0]), Math.abs(p.y - v[i][1])); }); return Math.round(pior * 10) / 10; })(%s)"""


@seccao('6b-rede', 'o mapa com pouca rede, e sem ela')
def _():
    f = notas()
    erros = "window.__erros = []; addEventListener('error', function(e){ if(e.message) __erros.push(e.message); });"
    for larg, alt in ((1920, 1080), (390, 844)):
        rot, motor, mosaicos, antes = '%d px' % larg, threading.Event(), threading.Event(), len(Pedido.pedidos)
        Pedido.presos = {'/assets/mapa/maplibre': motor, '/mosaicos/': mosaicos}
        try:
            c = novo(larg, alt, webgl=True, pagina='/mapa/', antes=erros)
            esboco = esperar(c, "(document.querySelector('#mapa-esboco path') || document.body).getAttribute('d')", 10)
            (_, _, px), _ = fotografar(c)
            motor.set()
            abriu = esperar(c, "document.getElementById('mapa').hasAttribute('data-pronto') && !!window.__mapa", 15)
            falta = len([x for x in Pedido.pedidos[antes:] if x.startswith('/mosaicos/')])
            if not abriu:
                erro('%s: com os mosaicos por chegar, o mapa não abre: fica só o contorno, sem notas (%d pedidos à espera)' % (rot, falta))
                continue
            t, desvio = terra(c, px), c.js(_ESBOCO % json.dumps(esboco or ''))
            ver(t >= 5 and desvio <= 2, '%s: antes de o motor chegar já se vê o país, no sítio onde o mapa o põe (a %.1f px)' % (rot, desvio),
                '%s: antes de o motor chegar, a terra vê-se em %d de 6 sítios, a %s px de onde o mapa a põe' % (rot, t, desvio))
            if not c.movel:
                fechar(c)
                continue
            esperar(c, "__mapa.mapa.queryRenderedFeatures({layers: ['pastilhas']}).length >= 6", 10)
            for _i in range(20):
                if terra(c) >= 5:
                    break
                time.sleep(.2)
            p, t, falta = no_mapa(c), terra(c), falta and not c.js('__mapa.mapa.areTilesLoaded()')
            ver(falta and t >= 5 and len(p) >= 6 and all(x['n'] == nota(f, PRAIAS[x['i']]['id']) for x in p), 'com os mosaicos por chegar abre à mesma, com o país e %d notas' % len(p),
                'com os mosaicos por chegar (%s), a terra vê-se em %d de 6 sítios, com as pastilhas %s' % ('e estão' if falta else 'mas não estão', t, p[:6]))
        finally:
            motor.set()
            mosaicos.set()
            Pedido.presos = {}
    # Respondem por fim (aqui, que não existem), e fica tudo como estava.
    mapa_pronto(c)
    ver(len(pintado(c)) >= 6 and terra(c) >= 5 and not c.js('__erros') and esperar(c, "!document.getElementById('mapa-esboco').firstChild", 3), 'e quando eles respondem não se perde nada',
        'depois de os mosaicos responderem ficaram %d notas, a terra em %d de 6 sítios, e os erros %s' % (len(no_mapa(c)), terra(c), c.js('__erros')))
    fechar(c)

    # A JANELA MUDA ANTES DE O MOTOR CHEGAR. O Safari do iPhone, quando abre de propósito
    # para uma ligação, dá primeiro a altura toda e só depois põe as barras dele: o mapa
    # ficava com as medidas de antes, com o Algarve por baixo da cápsula.
    motor = threading.Event()
    Pedido.presos = {'/assets/mapa/maplibre': motor}
    try:
        c = novo(390, 844, webgl=True, pagina='/mapa/')
        esperar(c, "!!document.querySelector('#mapa-esboco path')", 10)
        tamanho(c, 390, 664)
        time.sleep(.6)
        esboco = c.js("document.querySelector('#mapa-esboco path').getAttribute('d')")
    finally:
        motor.set()
        Pedido.presos = {}
    mapa_pronto(c)
    norte, sul = c.js("""(function(){ var m = __mapa.mapa, y = m.getContainer().getBoundingClientRect().top, r = function(s){ return document.querySelector(s).getBoundingClientRect(); };
      return [Math.round(y + m.project([-8.2, 42.154]).y - r('#dias').bottom), Math.round(r('#capsula').top - y - m.project([-7.89, 36.96]).y)]; })()""")
    desvio = c.js(_ESBOCO % json.dumps(esboco or ''))
    ver(norte > 0 and sul > 0 and desvio <= 2, 'a janela encolhe enquanto o motor não chega: o país fica inteiro, a %d px dos dias e a %d da cápsula, e o esboço também' % (norte, sul),
        'a janela encolheu enquanto o motor não chegava: o norte ficou a %d px dos dias, o sul a %d da cápsula, e o esboço a %.1f px do mapa' % (norte, sul, desvio))
    fechar(c)

    # Sem o motor (o servidor recusa-o) fica Portugal desenhado, e o resto da página
    # funciona. Quando a rede volta, o mapa vem sem se carregar em nada.
    Pedido.recusar = '/assets/mapa/maplibre'
    c = novo(390, 844, webgl=True)
    d = escolher(c, FURADOURO)
    clicar(c, '.capsula__um[data-vista=mapa]')
    esperar(c, "!!document.querySelector('.retrato--mapa')", 10)
    a = c.js(_DESENHO)
    ver(a and len(a['notas']) >= 6 and not c.js("document.getElementById('mapa-esboco').innerHTML") and [x['nota'] for x in d['dias']] == [nota(f, FURADOURO, k) for k in range(6)], 'sem o motor fica Portugal desenhado, e o resto da página funciona',
        'sem o motor o Mapa mostra %s, e o Furadouro abriu com %s' % (a, d))
    Pedido.recusar = None
    c.js("dispatchEvent(new Event('online'))")
    veio = esperar(c, "!!window.__mapa && !document.getElementById('mapa').hasAttribute('data-desenho')", 20)
    if ver(veio, 'e quando a rede volta vem o mapa', 'a rede voltou, e em vez do mapa continua o desenho'):
        mapa_pronto(c)
        d = c.js("[!!document.querySelector('.retrato--mapa'), document.getElementById('ilhas').hidden, __mapa.emCasa()]")
        ver(d == [False, False, True] and len(pintado(c)) >= 6 and terra(c) >= 5, 'no lugar do desenho, com as ilhas e as notas', 'quando a rede volta (ainda o desenho, sem ilhas, em casa) = %s, com %d pastilhas e a terra em %d de 6 sítios' % (d, len(no_mapa(c)), terra(c)))


# SEM WEBGL (ou sem rede para o motor) o lugar do mapa leva o desenho, com as
# mesmas notas, o mesmo dia e o mesmo Mar | Rio.
_DESENHO = r"""(function(){ var r = document.querySelector('#mapa-tela .retrato--mapa'); if(!r) return null; var b = r.getBoundingClientRect(), m = document.getElementById('mapa').getBoundingClientRect();
  var v = function(s){ var e = document.querySelector(s); return !!e && !!e.getClientRects().length; };
  return {terra: r.querySelectorAll('svg path').length, notas: [].map.call(r.querySelectorAll('.retrato__terra .pas text'), function(t){ return +t.textContent; }),
    onde: [].map.call(r.querySelectorAll('.retrato__terra .pas'), function(p){ return p.getAttribute('transform') + p.textContent; }).sort().join(), dentro: b.left >= m.left - 1 && b.right <= m.right + 1 && b.top >= m.top - 1 && b.bottom <= m.bottom + 1 && b.height > 230,
    ilhas: v('#ilhas'), zoom: v('.grande__zoom'), tipo: v('#mapa-tipo'), sai: [].some.call(r.querySelectorAll('.pas'), function(p){ var q = p.getBoundingClientRect(); return q.left < m.left || q.right > m.right || q.top < m.top || q.bottom > m.bottom; })}; })()"""


@seccao('6b-bis', 'sem WebGL, o mapa é um desenho')
def _():
    f = notas()
    for larg, alt in ((1280, 900), (390, 844)):
        rot = '%d px' % larg
        c = novo(larg, alt, pagina='/mapa/')
        esperar(c, _DESENHO + ' && ' + _DESENHO + '.notas.length', 10)
        d, mar = c.js(_DESENHO), {nota(f, p['id']) for p in PRAIAS if p['m']}
        ver(d and d['terra'] == 3 and len(d['notas']) >= 8 and set(d['notas']) <= mar and d['dentro'] and not d['sai'] and not d['ilhas'] and not d['zoom'] and d['tipo'],
            '%s: Portugal desenhado com %d notas, dentro do lugar do mapa, e sem os botões que não serviam' % (rot, len((d or {}).get('notas', []))), '%s: sem WebGL o mapa é %s' % (rot, d))
        clicar(c, '[data-tipo=rio]')
        r = c.js(_DESENHO)
        rio = {nota(f, p['id'], 1) for p in PRAIAS if not p['m']}
        clicar(c, '#dia-1')
        r1 = c.js(_DESENHO)
        # Pelo lugar e não só pelo número: as doze melhores de rio, hoje e amanhã, podem ser as mesmas doze notas em praias diferentes.
        ver(r['onde'] != d['onde'] and r1['onde'] != r['onde'] and set(r1['notas']) <= rio, '%s: «Rio» e o dia mudam-lhe as notas' % rot, '%s: o desenho disse %s, em «Rio» %s e amanhã %s' % (rot, d['notas'], r['notas'], r1['notas']))
        if c.movel:
            # Aqui não há mapa para levar até à praia: escolher uma tem de dar
            # nalguma coisa, e o alfinete também.
            clicar(c, '[data-tipo=mar]')
            clicar(c, '#dia-0')
            escrever(c, PORID[FURADOURO]['n'])
            clicar(c, '#sugestoes [data-i="%d"]' % PORID[FURADOURO]['i'])
            nome = esperar(c, "(function(){ var t = document.body.innerText; return t.indexOf('Furadouro') >= 0 && 'sim'; })()", 3)
            ver(nome, '%s: procurar uma praia no Mapa mostra-a à mesma' % rot, '%s: no Mapa, sem WebGL, escolher o Furadouro na procura não mostra a praia nem o nome dela em lado nenhum (vista %s, %s)'
                % (rot, ler(c)['vista'], ler(c)['caminho']))
            autorizar(c, 41.1765, -8.6936)
            clicar(c, '#perto')
            esperar(c, "!document.getElementById('perto').hasAttribute('aria-busy')", 8)
            esperar(c, "document.querySelectorAll('#sugestoes [data-i]').length || document.getElementById('procura-estado').textContent", 3)
            s, e = sugestoes(c), ler(c)['estado']
            ver(s or e, '%s: e «perto de mim» também responde' % rot, '%s: no Mapa, sem WebGL, «perto de mim» não faz nada: nem lista, nem mensagem' % rot)
        fechar(c)


# «ONDE FICA»: no telemóvel, um mapa pequeno e parado no fim do cartão, que só se
# carrega quando se chega a ele, e que leva ao Mapa.
@seccao('6b-ter', 'onde fica, no fim do cartão')
def _():
    f = notas()
    c = novo(375, 667, webgl=True)
    escolher(c, FURADOURO)
    antes = c.js("performance.getEntriesByType('resource').some(function(r){ return /maplibre/.test(r.name); })")
    c.js("document.getElementById('onde').scrollIntoView({block: 'center', behavior: 'instant'})")
    pronto = esperar(c, "document.getElementById('onde').hasAttribute('data-pronto') && !!document.querySelector('#onde .etiqueta')", 45)
    d = c.js(r"""(function(){ var a = document.getElementById('onde'), r = a.getBoundingClientRect(), e = a.querySelector('.etiqueta'), t = document.getElementById('onde-tela').getBoundingClientRect();
      if(!e || !window.__onde) return null; var q = __onde.mapa.project([%s, %s]);
      return {nome: e.querySelector('.etiqueta__nome').textContent, nota: +e.querySelector('.pas').textContent, tag: e.tagName, href: a.getAttribute('href'), lido: [].filter.call(a.children, function(x){ return x.getAttribute('aria-hidden') !== 'true'; }).map(function(x){ return x.textContent.trim(); }).join(' '),
        alto: Math.round(r.height), meio: Math.abs(q.x - t.width / 2) < 3 && Math.abs(q.y - t.height / 2) < 3}; })()""" % (PORID[FURADOURO]['lo'], PORID[FURADOURO]['la']))
    ver(not antes and pronto and d and d['nome'] == 'Praia do Furadouro' and d['nota'] == nota(f, FURADOURO) and d['meio'] and d['href'] == '/mapa/' and d['lido'] == 'Ver no mapa' and d['tag'] != 'BUTTON' and d['alto'] >= 120,
        'só se carrega ao chegar lá, e mostra a praia ao meio com o nome e a nota (%s, %s)' % ((d or {}).get('nome'), (d or {}).get('nota')), 'o mapa pequeno: já carregado antes %s, pronto %s, %s' % (antes, pronto, d))
    y = c.js('scrollY')
    clicar(c, '#onde')
    mapa_pronto(c)
    mapa_parado(c)
    e = etiqueta(c)
    ver(ler(c)['caminho'] == '/mapa/' and ler(c)['vista'] == 'mapa' and e and e['nome'] == 'Praia do Furadouro' and c.js('__mapa.naVista(%d)' % PORID[FURADOURO]['i']), 'tocar nele abre o Mapa nessa praia',
        'tocar no mapa pequeno deu %s, com a etiqueta %s' % (ler(c)['caminho'], e))
    c.js('history.back()')
    esperar(c, "document.body.dataset.vista === 'inicio'", 5)
    esperar(c, 'Math.abs(scrollY - %d) < 4' % y, 3)
    ver(abs(c.js('scrollY') - y) < 4, 'e Voltar devolve o cartão no sítio em que estava', 'Voltar deixou a página a %s px, e estava a %s' % (c.js('scrollY'), y))
    fechar(c)
    c = novo(390, 844)
    escolher(c, FURADOURO)
    c.js("scrollTo(0, 1e6)")
    ver(esperar(c, "document.getElementById('onde').hidden", 5), 'sem WebGL não fica lá um quadro vazio', 'sem WebGL o quadro do «onde fica» continua à vista, vazio')


# =========================================================================
# O CARTÃO. Tempo escolhido à mão, para haver sempre dias bons, maus e assim-assim.
BOM, MEIO, MAU = {'clima': 'bom'}, {'clima': 'meio'}, {'clima': 'mau'}


def forcar(dias):
    """O script que manda este tempo a todas as praias: {dia: {'manha': …, 'tarde': …}}."""
    return 'window.__forcar = %s;' % json.dumps({'*': dias})


# O anel do foco não pode ser cortado por quem o contém: devolve o que falta (px)
# de cada lado, em cada antepassado que corta.
_ANEL = r"""(function(e){ var cs = getComputedStyle(e), f = cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset), r = e.getBoundingClientRect(), maus = [];
  for(var p = e.parentElement; p && p !== document.body; p = p.parentElement){ var s = getComputedStyle(p); if(s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    var b = p.getBoundingClientRect(), x = b.left + p.clientLeft, y = b.top + p.clientTop;
    var falta = Math.max(x - (r.left - f), r.right + f - (x + p.clientWidth), y - (r.top - f), r.bottom + f - (y + p.clientHeight));
    if(falta > .6) maus.push((p.id ? '#' + p.id : '.' + p.className.split(' ')[0]) + ' corta-lhe ' + falta.toFixed(1) + ' px'); }
  return {anel: f, maus: maus}; })(document.activeElement)"""

_CARTAO_INTEIRO = r"""(function(){
  var S = function(s, d){ return [].slice.call((d || document).querySelectorAll(s)); }, copia = document.getElementById('resultado').cloneNode(true);
  S('#v-mare, #v-dia, #onde', copia).forEach(function(e){ e.remove(); });
  var cel = S('#dias .dia').map(function(b){ var r = b.getBoundingClientRect();
    return {y: Math.round(r.top), a: Math.round(r.height), l: Math.round(r.width), sai: S('*', b).some(function(e){ var q = e.getBoundingClientRect(); return q.width > 2 && (q.left < r.left - .5 || q.right > r.right + .5 || q.top < r.top - .5 || q.bottom > r.bottom + .5); })}; });
  return { blocos: S('#v-partes .bloco').map(function(b){ var t = function(s){ return (b.querySelector(s) || {}).textContent; }; return [t('.bloco__nome'), t('.bloco__nota'), t('.bloco__palavra'), S('.bloco__icone svg', b).length, t('.visually-hidden')]; }),
    horas: copia.textContent.match(/\b\d{1,2}\s?h(?:\d\d)?\b/g), cruz: (copia.textContent.match(/[✕✖✗×]/g) || []).join(''), cel: cel,
    lado: document.documentElement.scrollWidth - innerWidth, painel: document.getElementById('lado').scrollWidth - document.getElementById('lado').clientWidth}; })()"""


@seccao('6c', 'os seis dias no cartão: sempre a manhã e a tarde')
def _():
    f = notas()
    for larg, alt, hora in ((375, 812, 10), (320, 640, 14), (1280, 900, 20)):
        rot = '%d px, às %dh' % (larg, hora)
        c = novo(larg, alt, hora=hora)
        escolher(c, FURADOURO)
        maus, conta = [], contas(FURADOURO)
        for k in range(6):
            clicar(c, '#dia-%d' % k)
            parado(c)
            d, x = ler(c), c.js(_CARTAO_INTEIRO)
            certo = []
            for j, q in enumerate('md'):
                n, fim = nota(f, FURADOURO, k, q), PARTES[j]['fim']
                pal = {'verde': 'Dia de praia', 'amarelo': 'Assim-assim', 'vermelho': 'Não vale a pena'}[cor(n)]
                passou = k == 0 and hora >= fim
                certo.append([PARTES[j]['nome'], str(n), 'Já passou' if passou else pal, 1,
                              '%s: %s, nota %d em 100%s.' % (PARTES[j]['nome'], pal.lower(), n, ', já passou' if passou else '')])
            if x['blocos'] != certo:
                maus.append('dia %d: os blocos dizem %s, e deviam dizer %s' % (k, x['blocos'], certo))
            if d['nota'] != conta[k]['n'] or d['nota'] > round(sum(p['n'] for p in conta[k]['partes']) / 2.0 + .01):
                maus.append('dia %d: a nota %s não é a das partes %s' % (k, d['nota'], [p['n'] for p in conta[k]['partes']]))
            if x['horas'] or x['cruz']:
                maus.append('dia %d: o cartão tem horas (%s) ou uma cruz (%s), que saíram' % (k, x['horas'], x['cruz']))
            if x['lado'] > 0 or x['painel'] > 0:
                maus.append('dia %d: rola para o lado (%s px, o painel %s px)' % (k, x['lado'], x['painel']))
            cel = x['cel']
            # «Amanhã» é a palavra mais comprida, e a casa dele é maior; as outras são iguais.
            if len({(q['y'], q['a']) for q in cel}) != 1 or len({q['l'] for q in cel[:1] + cel[2:]}) > 2 or min(q['l'] for q in cel) < 44 or any(q['sai'] for q in cel):
                maus.append('dia %d: os seis dias não ficam em fila, com 44 px e o texto dentro: %s' % (k, cel))
        ver(not maus, '%s: nos seis dias, a manhã e a tarde com nota, palavra e desenho; os dias em fila, com tudo dentro' % rot, '%s: %s' % (rot, ' | '.join(maus[:4])))
        tecla(c, 'Tab')
        aneis = []
        for k in (0, 5):
            c.js("document.getElementById('dia-%d').focus()" % k)
            aneis.append(c.js(_ANEL))
        ver(all(a['anel'] >= 2 and not a['maus'] for a in aneis), '%s: e o anel do foco vê-se inteiro nos dias' % rot, '%s: o anel do foco nos dias: %s' % (rot, aneis))
        fechar(c)
    # Nas tuas praias, que rolam para o lado, o anel também tem de caber, e o Tab tem
    # de trazer para o ecrã a praia a que chega.
    c = novo(375, 812, antes="localStorage.setItem('pm:favoritos', JSON.stringify([%s].map(function(i){ return {id: i, n: '', t: 1}; })));" % ', '.join(map(json.dumps, (FURADOURO, NAZARE, MATOSINHOS))))
    esperar(c, "document.querySelectorAll('.fav').length === 3", 8)
    c.js("document.getElementById('perto').focus()")
    aneis, fora = [], []
    for k in (0, 1, 2):
        tecla(c, 'Tab')
        esperar(c, "(function(r){ return r.left >= 0 && r.right <= innerWidth; })(document.activeElement.getBoundingClientRect())", 1.5)
        x = c.js("(function(e){ var r = e.getBoundingClientRect(); return [e.className, Math.round(Math.max(-r.left, r.right - innerWidth))]; })(document.activeElement)")
        if x[0] != 'fav' or x[1] > 0:
            fora.append('a %d.ª fica %d px fora do ecrã' % (k + 1, x[1]))
        c.js("document.activeElement.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'instant'})")
        time.sleep(.1)
        aneis.append(c.js(_ANEL))
    ver(all(a['anel'] >= 2 and not a['maus'] for a in aneis), 'e nas tuas praias', 'o anel do foco nas tuas praias não se vê inteiro: %s' % sorted({m for a in aneis for m in a['maus']}))
    ver(not fora, 'e o Tab traz para o ecrã a praia a que chega', 'nas tuas praias, com o Tab, o foco vai para uma que não está à vista: %s' % ', '.join(fora))


# O DIA PODE CHUMBAR COM AS DUAS PARTES SÃS: a chuva soma-se (1,2 mm de manhã e
# 1,2 à tarde passam as duas, e o dia chumba nos 2). A nota tem de dizer o dia, e
# as linhas da chuva têm de dizer porquê.
@seccao('6d', 'o dia chumbado com as partes sãs')
def _():
    notas(None)
    tempo = {0: {'manha': dict(BOM, mm=1.2, prob=5), 'tarde': dict(BOM, mm=1.2, prob=5)}, 1: BOM}
    x = contas(FURADOURO, {'*': tempo})[0]
    if not (x['vetos'] == ['chuva a sério'] and all(p['n'] >= 70 for p in x['partes'])):
        erro('o tempo deste ensaio já não chumba o dia com as partes sãs: %s' % x)
        return
    c = novo(375, 812, antes=forcar(tempo))
    d = escolher(c, FURADOURO)
    ver(d['nota'] == x['n'] < 45 and d['cor'] == 'vermelho' and d['palavra'] == 'Hoje não' and [p['nota'] for p in d['partes']] == [p['n'] for p in x['partes']],
        'o dia diz %s, «%s», com a manhã a %s e a tarde a %s' % (d['nota'], d['palavra'], d['partes'][0]['nota'], d['partes'][1]['nota']),
        'o dia chumbado diz %s «%s» (%s), e devia dizer %s' % (d['nota'], d['palavra'], d['cor'], x['n']))
    l = numeros(c, 'manha') + numeros(c, 'tarde')
    ver([q['marca'] for q in l if q['nome'] == 'Chuva'] == [True, True], 'e a linha da chuva leva marca nas duas partes', 'o dia chumbou por chuva, e as linhas dela são %s' % [q for q in l if q['nome'] == 'Chuva'])


def numeros(c, parte):
    """Abre a parte (se não estiver aberta) e lê-lhe as linhas."""
    if c.js("document.getElementById('cab-%s').getAttribute('aria-expanded')" % parte) != 'true':
        clicar(c, '#cab-' + parte)
    return c.js(r"""[].map.call(document.querySelectorAll('#nums-%s .nums__linha'), function(l){ var t = function(s){ var e = l.querySelector(s); return e ? e.textContent.trim().replace(/\s+/g, ' ') : null; }, m = l.querySelector('.nums__mau');
      return {nome: t('.nums__nome'), valor: t('.nums__valor'), palavra: t('.nums__palavra'), extra: t('.nums__extra'), icone: l.querySelectorAll('.nums__icone svg').length, vista: l.getClientRects().length > 0,
        marca: !!m && !!m.querySelector('svg') && !!m.getClientRects().length, dita: t('.visually-hidden')}; })""" % parte)


@seccao('6d-bis', 'a chuva marca a linha dela')
def _():
    notas(None)
    casos = ((1.8, None, 'chove de manhã'), (None, 2.4, 'chove só à tarde'), (.3, None, 'uma ameaça de 0,3 mm'), (.8, None, '0,8 mm sem veto nenhum'))
    c = novo(375, 812, antes='window.__forcar = {};')
    for m, t, rot in casos:
        tempo = {0: {'manha': dict(BOM, mm=m or 0, prob=5), 'tarde': dict(BOM, mm=t or 0, prob=5)}, '*': BOM}
        x = contas(FURADOURO, {'*': tempo})[0]
        c.js("localStorage.clear(); sessionStorage.clear(); window.__forcar = {}")
        c.cmd('Page.addScriptToEvaluateOnNewDocument', source=forcar(tempo))
        ir(c, '/')
        escolher(c, FURADOURO)
        l = [[q for q in numeros(c, p) if q['nome'] == 'Chuva'][0] for p in ('manha', 'tarde')]
        esp = ['Chuva' in p['marcas'] for p in x['partes']]
        mm = [round(p['mm'], 1) for p in x['partes']]
        # E a palavra não desmente os milímetros: «Sem chuva à vista · 1,8 mm» não pode sair.
        ver([q['marca'] for q in l] == esp and all((q['extra'] == '· %s mm ao todo' % str(n).replace('.', ',')) == (n > 0) and (n == 0 or 'Sem chuva' not in q['palavra']) for q, n in zip(l, mm)),
            '%s: marca %s; «%s» e «%s»' % (rot, ' e '.join(n for n, s in zip(('na manhã', 'na tarde'), esp) if s) or 'nenhuma', l[0]['palavra'], l[1]['palavra']),
            '%s: com %s mm as linhas da chuva são %s, e deviam ter marca %s' % (rot, mm, l, esp))


# OS NÚMEROS, dentro de cada parte: fechados à chegada, uma de cada vez, e nenhum
# número sem a palavra ao lado.
@seccao('6c-bis', 'os números de cada parte')
def _():
    notas()
    for larg, alt in ((375, 812), (1280, 900)):
        rot = '%d px' % larg
        c = novo(larg, alt)
        escolher(c, NAZARE)
        d = c.js(r"""(function(){ var b = [].slice.call(document.querySelectorAll('button.bloco__cabeca')), p = document.getElementById('nums-manha');
          return {altos: b.map(function(x){ return Math.round(x.getBoundingClientRect().height); }), exp: b.map(function(x){ return x.getAttribute('aria-expanded'); }), abertos: document.querySelectorAll('.bloco__numeros:not([hidden])').length,
            papel: p.getAttribute('role'), nome: p.getAttribute('aria-label'), viva: p.getAttribute('aria-live'), manda: b[0].getAttribute('aria-controls'),
            fontes: [].map.call(document.querySelectorAll('.rodape__fontes a'), function(a){ return a.textContent + ' ' + a.href; }).join(' | ') + ' ' + document.querySelector('.rodape__fontes').textContent}; })()""")
        ver(d['exp'] == ['false', 'false'] and not d['abertos'] and min(d['altos']) >= 44 and [d['papel'], d['nome'], d['viva'], d['manda']] == ['group', 'Números da manhã', 'off', 'nums-manha'],
            '%s: à chegada estão fechados, com cabeças de %s px' % (rot, d['altos']), '%s: os números à chegada: %s' % (rot, d))
        ver('Open-Meteo' in d['fontes'] and 'open-meteo.com' in d['fontes'] and 'DWD' in d['fontes'], '%s: no rodapé, de onde vêm (Open-Meteo e DWD)' % rot, '%s: o rodapé não diz de onde vêm os dados: %s' % (rot, d['fontes']))

        maus, conta, agua, ordem = [], contas(NAZARE), [], ['Sol', 'Calor', 'Vento', 'Água do mar', 'Chuva']
        for k in range(6):
            clicar(c, '#dia-%d' % k)
            for j, p in enumerate(('manha', 'tarde')):
                l = numeros(c, p)
                if [q['nome'] for q in l] != ordem:
                    maus.append('dia %d, %s: as linhas são %s' % (k, p, [q['nome'] for q in l]))
                    continue
                for q in l:
                    if not (re.search(r'\d.*(%|°C|km/h)$', q['valor'] or '') and (q['palavra'] or '').strip(' ·') and q['icone'] == 1 and q['vista']) or '—' in str(q):
                        maus.append('dia %d, %s: a linha %s está incompleta: %s' % (k, p, q['nome'], q))
                    if q['marca'] != (q['nome'] in conta[k]['partes'][j]['marcas']) or q['marca'] != (q['dita'] == ', ponto fraco'):
                        maus.append('dia %d, %s: a marca em %s está %s, e devia estar %s' % (k, p, q['nome'], q['marca'], q['nome'] in conta[k]['partes'][j]['marcas']))
                agua.append(l[3]['valor'])
            e = c.js("[document.querySelectorAll('.bloco__numeros:not([hidden])').length, document.getElementById('cab-manha').getAttribute('aria-expanded'), document.getElementById('cab-tarde').getAttribute('aria-expanded')]")
            if e != [1, 'false', 'true']:
                maus.append('dia %d: abrir a tarde não fechou a manhã: %s' % (k, e))
            if agua[-1] != agua[-2]:
                maus.append('dia %d: a água é do dia, e as partes dizem %s e %s' % (k, agua[-2], agua[-1]))
        marcas = sum(len(p['marcas']) for x in conta for p in x['partes'])
        ver(not maus and marcas > 5, '%s: nos seis dias, cinco linhas em ordem, cada uma com número, palavra e desenho, e as %d marcas no sítio' % (rot, marcas),
            '%s: %d defeitos nos números: %s' % (rot, len(maus), maus[:4]))
        g = c.js("(function(a){ return [a.textContent, a.getAttribute('href'), /mais pesa/.test(document.getElementById('v-partes').textContent)]; })(document.querySelector('#nums-tarde .nums__ordem a'))")
        ver(g == ['Como isto decide', '/metodologia/', False], '%s: e o caminho para «%s»' % (rot, g[0]), '%s: a ligação do fim dos números é %s' % (rot, g))

        # Fechar, com um segundo toque e com Escape; e mudar de dia não fecha.
        clicar(c, '#cab-tarde')
        fechou = c.js("document.querySelectorAll('.bloco__numeros:not([hidden])').length") == 0
        clicar(c, '#cab-manha')
        tecla(c, 'Tab')
        tecla(c, 'Escape')
        ver(fechou and c.js("document.querySelectorAll('.bloco__numeros:not([hidden])').length") == 0 and foco(c) == '#cab-manha', '%s: fecham com outro toque e com Escape, que devolve o foco' % rot,
            '%s: o segundo toque fechou: %s; depois do Escape o foco está em %s' % (rot, fechou, foco(c)))
        clicar(c, '#dia-2')
        clicar(c, '#cab-tarde')
        clicar(c, '#dia-3')
        a = ler(c)
        # A mesma praia outra vez não é um pedido novo: fica o dia e a parte.
        escolher(c, NAZARE)
        b = ler(c)
        ver(a['partes'][1]['aberto'] and b['partes'][1]['aberto'] and [x['sel'] for x in b['dias']].index(True) == 3, '%s: mudar de dia, ou escolher a mesma praia, deixa a tarde aberta' % rot,
            '%s: depois de mudar de dia a tarde está %s; depois de escolher a mesma praia %s, no dia %s' % (rot, a['partes'][1]['aberto'], b['partes'][1]['aberto'], [x['sel'] for x in b['dias']].index(True)))
        escolher(c, MATOSINHOS)
        ver(not any(p['aberto'] for p in ler(c)['partes']), '%s: e outra praia abre com eles fechados' % rot, '%s: outra praia abriu com os números da anterior abertos' % rot)
        # O ecrã não salta: abrir, trocar e fechar não rola nada.
        rolado = "%s" % ('Math.round(scrollY)' if c.movel else "Math.round(document.getElementById('lado').scrollTop)")
        clicar(c, '#cab-manha')
        c.js("document.getElementById('cab-tarde').scrollIntoView({block: 'center', behavior: 'instant'})")
        ys = [c.js(rolado)]
        for alvo in ('#cab-tarde', '#cab-tarde', '#cab-manha'):
            c.js("document.querySelector('%s').click()" % alvo)
            time.sleep(.12)
            ys.append(c.js(rolado))
        teto = c.js("(function(e){ return Math.round(e.scrollHeight - e.clientHeight); })(%s)" % ('document.documentElement' if c.movel else "document.getElementById('lado')"))
        ver(all(abs(y - min(ys[0], max(teto, y))) <= 1 for y in ys[1:]), '%s: abrir e fechar não faz a página saltar' % rot, '%s: a abrir e a fechar, a página foi de %s para %s' % (rot, ys[0], ys[1:]))
        fechar(c)


# A MARÉ: só horas (o zero desta fonte não é o das tabelas), nas palavras do
# Instituto Hidrográfico, e o desenho à escala do ecrã.
@seccao('6g', 'a maré')
def _():
    notas()
    c = novo(390, 900)
    escolher(c, FURADOURO)
    maus, vistos = [], 0
    # A maré de ensaio enche de 12,4206 em 12,4206 horas, a contar da latitude, e o
    # modelo soma-lhe meia hora (a fonte carimba o início de cada hora): sabe-se a
    # que horas tem de estar cheia.
    la, ciclo = PORID[FURADOURO]['la'] + .5, 12.4206
    for k in range(6):
        clicar(c, '#dia-%d' % k)
        d = c.js(r"""(function(){ var s = document.getElementById('v-mare-svg'), S = function(q){ return [].slice.call(s.querySelectorAll(q)); }, r = s.getBoundingClientRect(), vb = s.getAttribute('viewBox').split(' ').map(Number);
          var h = S('.mare__hora').map(function(t){ var b = t.getBoundingClientRect(); return {t: t.textContent, e: b.left, d: b.right, c: b.top, f: b.bottom}; }), ch = [];
          h.forEach(function(a, i){ h.slice(i + 1).forEach(function(b){ if(a.d > b.e && b.d > a.e && a.f > b.c && b.f > a.c) ch.push(a.t + ' x ' + b.t); }); });
          return {visivel: !document.getElementById('v-mare').hidden, texto: document.getElementById('v-mare-txt').textContent, pontos: S('.mare__ponto').length, horas: h.map(function(x){ return x.t; }), curva: (S('.mare__linha')[0] || s).getAttribute('d') || '',
            rotulo: s.getAttribute('aria-labelledby'), janelas: S('.mare__janela').map(function(x){ return +x.getAttribute('width'); }), util: vb[2] - 28, ex: r.width / vb[2], ey: r.height / vb[3], choques: ch,
            fora: h.filter(function(x){ return x.e < r.left - 1 || x.d > r.right + 1 || x.c < r.top - 1 || x.f > r.bottom + 1; }).length, largura: Math.round(r.width), blocos: Math.round(document.querySelector('.partes__blocos').getBoundingClientRect().width)}; })()""")
        t = d['texto']
        ext = re.findall(r'(preia|baixa)-mar às (\d\d)h(\d\d)', t)
        certos = sorted([(la + ciclo * n / 2.0 - 24 * k, 'baixa' if n % 2 else 'preia') for n in range(-10, 30) if 0.6 < la + ciclo * n / 2.0 - 24 * k < 22.4])
        dita = [(int(h) + int(m) / 60.0, q) for q, h, m in ext if .6 < int(h) + int(m) / 60.0 < 22.4]
        vistos += 1
        for mau, porque in ((not d['visivel'], 'não aparece'), (re.search(r'\d\s*m\b|maré alta|maré baixa', t), 'fala em metros, ou em maré alta: %r' % t),
                            (not t.startswith('Maré: ') or len(ext) < 3, 'o texto é %r' % t), (any(a[0] == b[0] for a, b in zip(ext, ext[1:])), 'duas seguidas do mesmo lado: %r' % t),
                            (len(dita) != len(certos) or any(a[1] != b[1] or abs(a[0] - b[0]) > .25 for a, b in zip(dita, certos)), 'as horas são %r, e a maré de ensaio pede %s' % (t, [(round(a, 1), q) for a, q in certos])),
                            (len(d['curva']) < 200, 'a curva está vazia'), (d['pontos'] != len(ext) or d['horas'] != ['%sh%s' % x[1:] for x in ext], 'o desenho tem %s pontos e as horas %s, para %r' % (d['pontos'], d['horas'], t)),
                            (d['rotulo'] != 'v-mare-txt', 'o desenho não aponta para o texto'), (d['choques'] or d['fora'], 'horas umas por cima das outras (%s) ou fora do desenho (%s)' % (d['choques'], d['fora'])),
                            (abs(d['ex'] - 1) > .02 or abs(d['ey'] - 1) > .02, 'o desenho está esticado (x%.2f, y%.2f)' % (d['ex'], d['ey'])), (abs(d['largura'] - d['blocos']) > 1, 'mede %d px e as partes %d' % (d['largura'], d['blocos'])),
                            (len(d['janelas']) != 1 or abs(d['janelas'][0] - d['util'] * (PARTES[-1]['fim'] - PARTES[0]['ini']) / 23.0) > 1.5, 'a faixa do dia de praia mede %s px' % d['janelas'])):
            if mau:
                maus.append('dia %d: a maré %s' % (k, porque))
    ver(not maus and vistos == 6, 'nos seis dias, à hora certa, a alternar, sem metros, e com o desenho a condizer («%s»)' % t, '%s' % maus[:4])
    tamanho(c, 1280, 900)
    e = esperar(c, r"""(function(){ var s = document.getElementById('v-mare-svg'), r = s.getBoundingClientRect(), vb = s.getAttribute('viewBox').split(' ').map(Number); return Math.abs(r.width / vb[2] - 1) < .02 && r.width; })()""", 5)
    ver(e, 'e ao mudar a largura do ecrã volta a desenhar-se à escala (%s px)' % round(e or 0), 'a 1280 px o desenho da maré ficou à escala da largura de antes')


# O AVISO DE SEGURANÇA é a única coisa no ecrã que pode impedir alguém de se
# magoar: nomeia os perigos, e só eles, e sai quando o perigo sai.
@seccao('6e', 'o aviso de segurança')
def _():
    notas(None)
    tempo = {0: dict(BOM, codigo=95, prob=85, mm=2.6), 1: dict(BOM, codigo=95, ondas=3.2), 2: dict(BOM, codigo=95), '*': BOM}
    x = contas(FURADOURO, {'*': tempo})
    c = novo(375, 812, antes=forcar(tempo))
    escolher(c, FURADOURO)
    _AV = r"""(function(a){ var cs = getComputedStyle(a), b = a.getBoundingClientRect(); return {visto: !a.hidden && b.height > 20, classe: a.className, texto: a.innerText.replace(/\s+/g, ' ').trim(), svg: a.querySelectorAll('svg').length, fundo: cs.backgroundColor, cor: cs.color}; })(document.getElementById('v-aviso'))"""
    for k, dizer, calar in ((0, ['trovoada', 'sai da água'], ['chuva']), (1, ['mar muito cavado e pode haver trovoada', 'sai da água'], []), (2, ['trovoada', 'sai da água'], ['mar'])):
        clicar(c, '#dia-%d' % k)
        a = c.js(_AV)
        ver(x[k]['perigos'] and a['visto'] and 'veredicto__aviso--perigo' in a['classe'] and a['svg'] == 1 and a['texto'].startswith('Aviso de segurança: ') and all(p in a['texto'] for p in dizer) and not any(p in a['texto'] for p in calar),
            'com %s: «%s»' % (', '.join(x[k]['vetos'] + x[k]['perigos']), a['texto']), 'com %s o aviso está %s' % (x[k]['vetos'] + x[k]['perigos'], a))
    vermelho = c.js("getComputedStyle(document.getElementById('v-aviso')).backgroundColor")
    ver(vermelho != 'rgba(0, 0, 0, 0)' and vermelho != a['cor'], 'dentro de uma caixa só dele', 'a caixa do aviso não tem cor: %s' % a)
    # Trovoada num dia que, de resto, é bom: o aviso aparece ao lado de «Dia de praia».
    ver(ler(c)['palavra'] == 'Dia de praia', 'e aparece mesmo num dia de praia', 'com trovoada e bom tempo o cartão diz «%s»' % ler(c)['palavra'])
    clicar(c, '#dia-3')
    a = c.js(_AV)
    ver(not a['visto'] and not a['texto'] and 'perigo' not in a['classe'], 'no dia seguinte, sem perigo, sai por completo', 'num dia sem perigo o aviso ficou: %s' % a)


# =========================================================================
# «PERTO DE MIM». Quem está em Bragança tem uma praia de rio a poucos quilómetros:
# mostrar-lhe só mar era a única coisa que este botão não podia fazer.
def _a_km(la, lo, p):
    r = math.radians
    h = math.sin(r(p['la'] - la) / 2) ** 2 + math.cos(r(la)) * math.cos(r(p['la'])) * math.sin(r(p['lo'] - lo) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


@seccao('6j', '«perto de mim»')
def _():
    f = notas()
    for larg, alt in ((390, 844), (1280, 900)):
        rot = '%d px' % larg
        c = novo(larg, alt, webgl=True)
        if not c.movel:
            mapa_pronto(c)
        autorizar(c, 41.8061, -6.7567)
        clicar(c, '#perto')
        esperar(c, "document.querySelectorAll('#sugestoes [data-i]').length", 10)
        s = sugestoes(c)
        certos = sorted(PRAIAS, key=lambda p: _a_km(41.8061, -6.7567, p))[:6]
        km = _a_km(41.8061, -6.7567, certos[0])
        ver(len(s) == 7 and s[0]['titulo'] and s[0]['meta'] == 'Mais perto de ti' and {x['i'] for x in s[1:]} == {p['i'] for p in certos} and s[1]['i'] == certos[0]['i'] and km < 60
            and re.search(r' · %d km$' % round(km), s[1]['meta']) and all(x['nota'] == str(nota(f, PRAIAS[x['i']]['id'])) for x in s[1:]) and foco(c) == '#procura',
            '%s: em Bragança, as seis mais perto, a primeira a %d km (%s), cada uma com a nota' % (rot, km, certos[0]['n']), '%s: em Bragança «perto de mim» deu %s, com o foco em %s' % (rot, s, foco(c)))
        if not c.movel:
            mapa_parado(c)
            ver(c.js("__mapa.visiveis().length === 0 || !__mapa.emCasa()") and c.js("(function(e, m){ if(!e) return false; var a = e.getBoundingClientRect(), b = m.getBoundingClientRect(); return a.left > b.left && a.right < b.right && a.top > b.top && a.bottom < b.bottom; })(document.querySelector('#mapa .aqui'), document.getElementById('mapa'))"),
                '%s: e o mapa vai lá, com o sítio marcado' % rot, '%s: o mapa não foi até quem carregou no alfinete' % rot)
        tecla(c, 'Enter')
        ver(cartao(c, certos[0]['id'])['praia'] == certos[0]['n'], '%s: e o Enter abre a primeira' % rot, '%s: o Enter não abriu a mais perto' % rot)
        # Longe de tudo, sem posição e sem autorização: diz-se, e a lista não se abre. De página
        # nova, porque o site aceita uma posição com cinco minutos.
        c.js("localStorage.clear()")
        ir(c, '/')
        c.cmd('Emulation.setGeolocationOverride', latitude=48.8566, longitude=2.3522, accuracy=20)
        clicar(c, '#perto')
        esperar(c, "document.getElementById('procura-estado').textContent", 8)
        ver(ler(c)['estado'] == 'Não há praias perto de ti.' and not sugestoes(c), '%s: em Paris, «%s»' % (rot, ler(c)['estado']), '%s: em Paris diz «%s», com %d sugestões' % (rot, ler(c)['estado'], len(sugestoes(c))))
        # Autorizada, mas o aparelho não a soube dar: não é falta de autorização.
        c.cmd('Emulation.setGeolocationOverride')
        ir(c, '/')
        clicar(c, '#perto')
        esperar(c, "document.getElementById('procura-estado').textContent", 12)
        ver(ler(c)['estado'] == 'Não consegui saber onde estás.' and not sugestoes(c), '%s: sem posição, «%s»' % (rot, ler(c)['estado']), '%s: sem posição diz «%s»' % (rot, ler(c)['estado']))
        c.cmd('Browser.setPermission', permission={'name': 'geolocation'}, setting='denied', origin=c.base)
        ir(c, '/')
        clicar(c, '#perto')
        esperar(c, "/Sem acesso/.test(document.getElementById('procura-estado').textContent)", 8)
        ver(ler(c)['estado'] == 'Sem acesso à localização.' and not sugestoes(c) and not c.js("document.getElementById('perto').hasAttribute('aria-busy')"), '%s: sem autorização, «%s»' % (rot, ler(c)['estado']),
            '%s: sem autorização diz «%s»' % (rot, ler(c)['estado']))
        if c.movel:
            # No Mapa do telemóvel não há lista: leva-se o mapa até lá.
            ir(c, '/mapa/')
            mapa_pronto(c)
            autorizar(c, 41.17, -8.68)
            clicar(c, '#perto')
            esperar(c, "!!document.querySelector('#mapa .aqui')", 10)
            mapa_parado(c)
            x = c.js("[__mapa.visiveis().indexOf(%d) >= 0, __mapa.mapa.getZoom() > 9, location.pathname]" % PORID[MATOSINHOS]['i'])
            ver(x == [True, True, '/mapa/'] and not sugestoes(c), '%s: no Mapa, leva o mapa até lá, sem lista por cima' % rot,
                '%s: no Mapa, «perto de mim» em Matosinhos (tem a praia à vista, está de perto, e onde): %s, com %d sugestões' % (rot, x, len(sugestoes(c))))
        fechar(c)


# A NOTA DA LISTA É A DO CARTÃO. O ficheiro das notas tem horas; o que se pede
# agora manda. Aqui o ficheiro diz OUTRAS notas de propósito.
@seccao('6k', 'a nota das listas é a do cartão')
def _():
    f, outras = notas('boas'), notas('outras')
    # Espalhadas: rio, ilhas, norte e sul.
    favs = ['40.3273,-7.6784', '41.0263,-8.2323', '37.6462,-7.6521', '32.6795,-17.1053', '33.0246,-16.3796', '37.8167,-25.5484', MATOSINHOS, '37.0752,-8.1323']
    favs = [i for i in favs if i in PORID]
    c = novo(1280, 900, antes="if(!localStorage.getItem('pm:favoritos')) localStorage.setItem('pm:favoritos', %s);" % json.dumps(json.dumps([{'id': i, 'n': PORID[i]['n'], 't': 1} for i in favs])))
    _T = "[].map.call(document.querySelectorAll('.fav'), function(b){ return [b.dataset.id, +b.querySelector('.pas').textContent, (b.querySelector('.pas').className.match(/pas--(\\w+)/) || [])[1], b.getAttribute('aria-label')]; })"
    certo = [[i, nota(f, i), cor(nota(f, i))] for i in favs]
    esperar(c, '%s.every(function(x, i){ return x[1] === %s[i]; })' % (_T, json.dumps([x[1] for x in certo])), 12)
    t = c.js(_T)
    ver([x[:3] for x in t] == certo and all(x[3].endswith('nota %d' % x[1]) for x in t) and len(favs) >= 6, 'as %d guardadas têm a nota pedida agora, e não a do ficheiro' % len(favs), 'as tuas praias dizem %s, e a previsão de agora é %s' % (t, certo))
    # A lista, ao abrir: as do ficheiro, que é o que há para as outras.
    l = c.js(_LISTA)
    ver(l and all(x['nota'] == nota(f if PRAIAS[x['i']]['id'] in favs else outras, PRAIAS[x['i']]['id']) for x in l), 'e em «As melhores», as que não se pediram levam a do ficheiro', 'a lista diz %s' % l)
    maus = []
    for i, n, k in certo:
        clicar(c, '.fav[data-id="%s"]' % i)
        d = cartao(c, i)
        if (d['nota'], d['cor']) != (n, k):
            maus.append('%s: na lista %s (%s), no cartão %s (%s)' % (d['praia'], n, k, d['nota'], d['cor']))
    ver(not maus, 'e cada uma abre com a mesma nota e a mesma cor no cartão', ' | '.join(maus))
    # Na procura: antes de a abrir, a do ficheiro; depois, a do cartão.
    escrever(c, PORID[NAZARE]['n'])
    antes = [x['nota'] for x in sugestoes(c) if x['i'] == PORID[NAZARE]['i']]
    d = escolher(c, NAZARE)
    escrever(c, PORID[NAZARE]['n'])
    depois = [x['nota'] for x in sugestoes(c) if x['i'] == PORID[NAZARE]['i']]
    ver(antes == [str(nota(outras, NAZARE))] and d['nota'] == nota(f, NAZARE) and depois == [str(d['nota'])], 'na procura, a nota passa à do cartão assim que se abre (%s, e era %s)' % (depois[0], antes[0]),
        'na procura a Nazaré tinha %s, o cartão diz %s, e a procura depois %s' % (antes, d['nota'], depois))
    fechar(c)
    # No Mapa do telemóvel, a praia em que se toca passa à nota de agora: é a que o
    # cartão vai dizer a seguir.
    c = novo(390, 844, webgl=True, pagina='/mapa/')
    mapa_pronto(c)
    escrever(c, PORID[FURADOURO]['n'])
    clicar(c, '#sugestoes [data-i="%d"]' % PORID[FURADOURO]['i'])
    certas = [nota(f, FURADOURO, k) for k in range(6)]
    esperar(c, "(document.querySelector('#mapa .etiqueta .pas') || {}).textContent === '%d'" % certas[0], 8)
    mapa_parado(c)
    e, dias = etiqueta(c) or {}, [x['nota'] for x in ler(c)['dias']]
    clicar(c, '#mapa .etiqueta')
    d = cartao(c, FURADOURO)
    ver(e.get('nota') == certas[0] and dias == certas and d['nota'] == certas[0], 'e no Mapa do telemóvel, a etiqueta e os dias dizem o mesmo que o cartão (%d)' % certas[0],
        'no Mapa do telemóvel, o Furadouro tem %s e os dias %s; o cartão diz %s, e a previsão de agora é %s' % (e.get('nota'), dias, d['nota'], certas))


# DUAS PRAIAS SEGUIDAS, com a rede lenta. O nome, os números, o endereço e a praia
# guardada têm de ser sempre todos da mesma.
def coerente(c, f):
    """O cartão à vista tem os números da praia e do dia que ele próprio diz? Devolve o que está mal."""
    d = ler(c)
    if not d['aberto'] or d['nota'] is None:
        return None
    # O dia vem escrito a seguir ao concelho («Ovar · amanhã, 23»); hoje não se escreve.
    k = next((j for j in range(6) if d['dia'].endswith(', %d' % (AGORA + timedelta(days=j)).day)), None if ' · ' in d['dia'] else 0)
    certas = next([nota(f, p['id'], j) for j in range(6)] for p in PRAIAS if p['n'] == d['praia'])
    dias = [x['nota'] for x in d['dias']]
    if k is None or d['nota'] != certas[k] or dias not in (certas, [None] * 6):
        de = [p['n'] for p in (PORID[FURADOURO], PORID[NAZARE], PORID[MATOSINHOS]) if d['nota'] in [nota(f, p['id'], j) for j in range(6)]]
        return 'o cartão diz «%s», «%s», com a nota %s (é de %s), e a dela é %s; os dias %s' % (d['praia'], d['dia'], d['nota'], ' ou de '.join(de) or 'ninguém', None if k is None else certas[k], dias)
    return None


@seccao('6h', 'duas praias seguidas, com a rede lenta')
def _():
    f = notas()
    so = lambda id: "function(u){ return u.indexOf('latitude=%s&') > 0; }" % PORID[id]['la']
    for rot, como in (('com as notas do servidor', 'boas'), ('sem as notas do servidor', None)):
        notas(como)
        c = novo(1280, 900)
        i, j = PORID[FURADOURO], PORID[MATOSINHOS]
        escolher(c, NAZARE)

        def pede(p):
            escrever(c, p['n'])
            clicar(c, '#sugestoes [data-i="%d"]' % p['i'])
        # A resposta da primeira chega depois da da segunda.
        c.js("__rede.atraso = function(u){ return (%s)(u) ? 2500 : 25; }" % so(FURADOURO))
        pede(i)
        pede(j)
        cartao(c, MATOSINHOS)
        esperar(c, "Date.now() - Math.max.apply(0, __pedidos.filter(function(p){ return (%s)(p.u); }).map(function(p){ return p.t; })) > 3000" % so(FURADOURO), 8)
        d = ler(c)
        ver(d['praia'] == j['n'] and [x['nota'] for x in d['dias']] == [nota(f, MATOSINHOS, k) for k in range(6)] and d['guardada'] == MATOSINHOS and d['caminho'] == '/%s/' % ID_SLUG[MATOSINHOS],
            '%s: a resposta atrasada da praia abandonada não escreve por cima' % rot, '%s: escolheu-se o Furadouro e logo Matosinhos, e ficou %s com %s, guardada %s, em %s'
            % (rot, d['praia'], [x['nota'] for x in d['dias']], d['guardada'], d['caminho']))
        # Enquanto a nova não chega, muda-se de dia: os números não podem passar a
        # ser de uma com o nome da outra.
        c.js("Object.keys(sessionStorage).forEach(function(k){ sessionStorage.removeItem(k); }); __rede.atraso = 2500;")
        pede(i)
        clicar(c, '#dia-1')
        time.sleep(.2)
        mal = coerente(c, f)
        ver(not mal, '%s: mudar de dia à espera da nova não troca os números' % rot, '%s: com Matosinhos aberta escolheu-se o Furadouro e, à espera da previsão, carregou-se em amanhã: %s' % (rot, mal))
        # Sem nota nenhuma dela, o cartão já é da nova, a dizer que espera: nem
        # os números da anterior, nem a estrela a guardar a praia errada.
        if not como:
            d = ler(c)
            ver(d['praia'] == i['n'] and d['nota'] is None and d['palavra'] == 'A ver como está…' and not d['partes'] and not d['cor'] and not d['estado'],
                '%s: à espera, o cartão já é da nova, e diz «%s»' % (rot, d['palavra']), '%s: à espera do Furadouro, o cartão é %s, com %s, «%s», as partes %s e a cor %s; por cima diz «%s»'
                % (rot, d['praia'], d['nota'], d['palavra'], d['partes'], d['cor'], d['estado']))
        d = cartao(c, FURADOURO)
        ver(d['nota'] == nota(f, FURADOURO, 1), '%s: e quando chega é a do dia escolhido' % rot, '%s: quando chegou, o cartão ficou com %s, e a nota de amanhã é %s' % (rot, d['nota'], nota(f, FURADOURO, 1)))
        # Fechar antes de a resposta chegar: ela não pode reabrir o cartão.
        if como:
            c.js("Object.keys(sessionStorage).forEach(function(k){ sessionStorage.removeItem(k); })")
            pede(j)
            clicar(c, '#v-fechar')
            time.sleep(3)
            d = ler(c)
            ver(not d['aberto'] and d['caminho'] == '/' and not d['guardada'], '%s: fechar antes de ela chegar não a reabre' % rot, '%s: fechou-se o cartão antes da resposta, e ficou %s em %s' % (rot, d['praia'], d['caminho']))
        fechar(c)

        # A NOVA FALHA: a antiga não pode ficar no ecrã a fazer-se passar por ela.
        c = novo(1280, 900)
        escolher(c, NAZARE)
        c.js("Object.keys(sessionStorage).forEach(function(k){ sessionStorage.removeItem(k); }); __rede = {atraso: 25, falhar: true};")
        pede(i)
        esperar(c, "/rede|consegui/.test(document.getElementById('procura-estado').textContent + document.getElementById('v-antiga').textContent)", 8)
        d = ler(c)
        if como:
            vazio = c.js("!document.getElementById('v-mare').hidden")
            ver(d['praia'] == i['n'] and d['nota'] == nota(f, FURADOURO, 0) and re.match(r'Sem rede\. Previsão das 09h00\.$', d['antiga'] or '') and not vazio, '%s: se a nova falha, fica com as do servidor, e diz «%s»' % (rot, d['antiga']),
                '%s: a nova falhou, e o cartão é %s com %s, a dizer «%s»%s' % (rot, d['praia'], d['nota'], d['antiga'], ', com o lugar da maré vazio' if vazio else ''))
        else:
            ver(not d['aberto'] and 'Não consegui' in d['estado'] and [x['nota'] for x in d['dias']] == [None] * 6, '%s: se a nova falha, a antiga sai e diz-se porquê' % rot, '%s: a nova falhou, e no ecrã ficou %s com %s; diz «%s»'
                % (rot, d['praia'], d['nota'], d['estado']))
        # A FALHA ATRASADA da que se abandonou não toca na que está bem.
        c.js("localStorage.clear(); __rede = {atraso: function(u){ return (%s)(u) ? 1500 : 25; }, falhar: %s};" % (so(FURADOURO), so(FURADOURO)))
        pede(i)
        pede(j)
        cartao(c, MATOSINHOS)
        time.sleep(2)
        d = ler(c)
        ver(d['praia'] == j['n'] and d['nota'] == nota(f, MATOSINHOS) and not d['estado'] and not d['antiga'], '%s: o erro atrasado da abandonada não toca no cartão' % rot, '%s: depois do erro atrasado ficou %s com %s, a dizer «%s» «%s»'
            % (rot, d['praia'], d['nota'], d['estado'], d['antiga']))
        fechar(c)

    # QUANDO A PREVISÃO COMPLETA CHEGA nada muda de sítio: a maré entra no lugar que
    # lhe estava guardado, e o «Como lá chegar» não foge debaixo do dedo.
    rio = next(p for p in PRAIAS if not p['m'] and len([1 for q in PRAIAS if q['n'] == p['n']]) == 1)
    sitios = """[].concat(['#v-dial', '#v-partes', '#v-caminho', '.bloco .bloco__icone', '.bloco .bloco__nota'].map(function(s){
      var e = document.querySelector(s), r = e && e.getBoundingClientRect(); return r && r.width ? [Math.round(r.left), Math.round(r.top + scrollY)] : null; }))"""
    # A resposta fica à porta até se ter medido, seja a máquina rápida ou lenta.
    porta = """(function(f){ var p = new Promise(function(ok){ window.__abre = ok; });
      window.fetch = function(u, o){ var r = f(u, o); return /open-meteo/.test(String(u && u.url || u)) ? p.then(function(){ return r; }) : r; }; })(window.fetch);"""
    for larg, alt in ((390, 844), (1280, 900)):
        for rot, como in (('com as notas do servidor', 'boas'), ('sem elas', None)):
            notas(como)
            c, mal = novo(larg, alt, antes=porta, pagina=None), []
            for p in (PORID[FURADOURO], rio):
                ir(c, '/%s/' % ID_SLUG[p['id']])
                esperar(c, "!document.getElementById('resultado').hidden" + (" && document.querySelector('#v-partes .bloco__nota')" if como else ''), 8)
                antes = c.js(sitios)
                c.js('__abre()')
                cartao(c, p['id'])
                depois = c.js(sitios)
                mal += ['%s: %s → %s' % (p['n'], a, b) for a, b in zip(antes, depois) if a and (not b or abs(a[0] - b[0]) > 1 or abs(a[1] - b[1]) > 1)]
            ver(not mal, '%d px, %s: quando a previsão chega, nada muda de sítio' % (larg, rot), '%d px, %s: ao chegar a previsão mudou de sítio %s' % (larg, rot, '; '.join(mal)))
            fechar(c)


# SEM AS NOTAS DO SERVIDOR (o Worker falhou) tudo continua, com notas pedidas na
# hora; SEM REDE diz-se, com o botão que resolve; COM RESERVA mostra-se, e diz-se
# de que horas é. Uma previsão velha nunca passa por nova.
@seccao('6l', 'sem as notas do servidor, sem rede, e com reserva')
def _():
    f = notas()
    notas(None)
    for larg, alt in ((390, 844), (1280, 900)):
        rot = '%d px' % larg
        lista = "document.querySelectorAll('%s').length" % ('#retrato .pas' if larg < 1000 else '#melhores .melhor')
        c = novo(larg, alt)
        ok = esperar(c, lista + ' >= 5', 15)
        time.sleep(1)
        n = c.js("__pedidos.filter(function(p){ return /^https:\\/\\/api/.test(p.u); }).reduce(function(s, p){ return s + p.n; }, 0)")
        vistas = c.js("[].map.call(document.querySelectorAll('%s'), function(e){ return +e.textContent; })" % ('#retrato .pas text' if larg < 1000 else '#melhores .pas'))
        ver(ok and 40 <= n <= 144 and set(vistas) <= {nota(f, p['id']) for p in PRAIAS if p['m']}, '%s: sem o ficheiro das notas pede uma amostra (%d praias) e mostra %s' % (rot, n, vistas),
            '%s: sem o ficheiro das notas pediu %s praias e mostra %s; diz «%s»' % (rot, n, vistas, ler(c)['estado']))
        d = escolher(c, FURADOURO)
        ver(d['nota'] == nota(f, FURADOURO) and [x['nota'] for x in d['dias']] == [nota(f, FURADOURO, k) for k in range(6)], '%s: e uma praia abre à mesma' % rot, '%s: sem o ficheiro das notas o Furadouro diz %s' % (rot, d))
        fechar(c)

        # Sem rede nenhuma, à primeira visita: a mensagem, e o botão que resolve.
        c = novo(larg, alt, antes='__rede.falhar = true;')
        esperar(c, "!!document.querySelector('.procura__outra')", 15)
        d = ler(c)
        ver(d['estado'] == 'Não consegui ir buscar a previsão. Tentar outra vez' and c.js("document.querySelector('.procura__outra').tagName") == 'BUTTON', '%s: sem rede: «%s»' % (rot, d['estado']), '%s: sem rede nenhuma o ecrã diz «%s»' % (rot, d['estado']))
        clicar(c, '.procura__outra')
        esperar(c, "!!document.querySelector('.procura__outra')", 15)
        ver('Não consegui' in ler(c)['estado'], '%s: e se continua sem rede, volta a dizê-lo' % rot, '%s: carregou-se em «Tentar outra vez» ainda sem rede, e o ecrã ficou a dizer «%s»' % (rot, ler(c)['estado']))
        c.js('__rede.falhar = false')
        if c.js("!!document.querySelector('.procura__outra')"):
            clicar(c, '.procura__outra')
        ok = esperar(c, lista + ' >= 5', 15)
        esperar(c, "!document.getElementById('procura-estado').textContent", 3)
        ver(ok and not ler(c)['estado'], '%s: quando a rede volta, o botão resolve' % rot, '%s: a rede voltou, carregou-se em «Tentar outra vez», e ficaram %s notas no ecrã com a mensagem «%s»' % (rot, c.js(lista), ler(c)['estado']))
        # Com uma praia escolhida, o mesmo.
        c.js("localStorage.clear(); sessionStorage.clear(); __rede.falhar = true")
        escrever(c, PORID[NAZARE]['n'])
        clicar(c, '#sugestoes [data-i="%d"]' % PORID[NAZARE]['i'])
        esperar(c, "!!document.querySelector('.procura__outra')", 15)
        d = ler(c)
        ver(not d['aberto'] and 'Não consegui' in d['estado'] and d['caminho'] == '/%s/' % ID_SLUG[NAZARE], '%s: uma praia sem rede e sem reserva diz o mesmo' % rot, '%s: a Nazaré sem rede: %s' % (rot, d))
        c.js('__rede.falhar = false')
        clicar(c, '.procura__outra')
        d = cartao(c, NAZARE)
        ver(d['nota'] == nota(f, NAZARE) and not d['estado'] and not d['antiga'], '%s: e o botão traz o cartão dela' % rot, '%s: depois de «Tentar outra vez»: %s' % (rot, d))
        fechar(c)

        # Quem insiste sem rede não gasta o limite por minuto da Open-Meteo, porque nada lá chega:
        # quando a rede volta, as notas vêm sozinhas, sem esperar que o minuto acabe.
        c = novo(larg, alt, antes='__rede.falhar = true;')
        for _vez in range(5):
            esperar(c, "!!document.querySelector('.procura__outra')", 15)
            clicar(c, '.procura__outra')
        esperar(c, "!!document.querySelector('.procura__outra')", 15)
        c.js("__rede.falhar = false; dispatchEvent(new Event('online'))")
        ok = esperar(c, lista + ' >= 5', 10)
        esperar(c, "!document.getElementById('procura-estado').textContent", 3)
        ver(ok and not ler(c)['estado'], '%s: e depois de insistir sem rede, as notas vêm logo que ela volta' % rot,
            '%s: insistiu-se cinco vezes sem rede, ela voltou, e ficaram %s notas no ecrã com a mensagem «%s»' % (rot, c.js(lista), ler(c)['estado']))
        fechar(c)

    # As guardadas e a que está marcada no Mapa pedem a nota à parte. Se a rede faltar nesse
    # instante, voltam a pedi-la quando ela volta: pelo aviso do browser, ou pelo botão.
    tuas = [NAZARE, MATOSINHOS]
    guardadas = "localStorage.setItem('pm:favoritos', JSON.stringify(%s.map(function(i){ return {id: i, n: '', t: 1}; })));" % json.dumps(tuas)
    _TUAS = "[].map.call(document.querySelectorAll('.fav .pas'), function(e){ return e.textContent ? +e.textContent : null; })"
    for como, voltar in (('sozinhas', "dispatchEvent(new Event('online'))"), ('com «Tentar outra vez»', "document.querySelector('.procura__outra').click()")):
        c = novo(390, 844, webgl=True, antes=guardadas + '__rede.falhar = true;')
        esperar(c, "!!document.querySelector('.procura__outra')", 15)
        sem = c.js(_TUAS)
        c.js('__rede.falhar = false; ' + voltar)
        certas = [nota(f, i) for i in tuas]
        esperar(c, 'JSON.stringify(%s) === %s' % (_TUAS, json.dumps(json.dumps(certas, separators=(',', ':')))), 10)
        ver(sem == [None, None] and c.js(_TUAS) == certas, 'a rede volta e as guardadas ganham a nota, %s (%s)' % (como, certas),
            'as guardadas, %s: sem rede %s, e com ela de volta %s em vez de %s' % (como, sem, c.js(_TUAS), certas))
        # No Mapa, marca-se sem rede uma praia que não veio na amostra: fica só com o nome,
        # e os dias em branco.
        clicar(c, '.capsula__um[data-vista=mapa]')
        mapa_pronto(c)
        time.sleep(1)
        c.js('__rede.falhar = true')
        ja = set(c.js("Object.keys(JSON.parse(sessionStorage.getItem('pm:vivas') || '{}'))"))
        nomes = [p['n'] for p in PRAIAS]
        p = next(p for p in PRAIAS if p['m'] and p['id'] not in ja and nomes.count(p['n']) == 1 and nota(f, p['id']) is not None)
        escrever(c, p['n'])
        esperar(c, "!!document.querySelector('#sugestoes [data-i=\"%d\"]')" % p['i'], 5)
        clicar(c, '#sugestoes [data-i="%d"]' % p['i'])
        mapa_parado(c)
        sem = [x['nota'] for x in ler(c)['dias']]
        c.js("__rede.falhar = false; dispatchEvent(new Event('online'))")
        certas = [nota(f, p['id'], k) for k in range(6)]
        esperar(c, "[].map.call(document.querySelectorAll('#dias .dia__nota'), function(e){ return e.textContent; }).join() === '%s'" % ','.join(map(str, certas)), 10)
        d, e = [x['nota'] for x in ler(c)['dias']], etiqueta(c)
        ver(sem == [None] * 6 and d == certas and e and e['nota'] == certas[0], 'e a marcada no Mapa também, com os seis dias (%s: %s)' % (p['n'], d),
            'a marcada no Mapa (%s): sem rede %s; com ela de volta os dias dizem %s em vez de %s, e o nome no mapa %s' % (p['n'], sem, d, certas, e))
        fechar(c)

    # COM RESERVA. A página volta a abrir sem rede: a previsão é a que ficou, e diz-se
    # de que horas; no dia seguinte diz-se também o dia, e os dias acertam-se.
    c = novo(390, 844)
    escolher(c, FURADOURO)
    c.js('sessionStorage.clear()')
    c.cmd('Page.addScriptToEvaluateOnNewDocument', source='window.__rede.falhar = true;')
    ir(c, '/')
    d = cartao(c, FURADOURO)
    ver(re.match(r'Sem rede\. Previsão das 10h\d\d\.$', d['antiga'] or '') and [x['nota'] for x in d['dias']] == [nota(f, FURADOURO, k) for k in range(6)] and len(numeros(c, 'manha')) == 5,
        'com reserva: «%s», com o cartão inteiro' % d['antiga'], 'com reserva o cartão diz «%s» e %s' % (d['antiga'], [x['nota'] for x in d['dias']]))
    c.cmd('Page.addScriptToEvaluateOnNewDocument', source='(function(D){ var F = function(){ return arguments.length ? new (D.bind.apply(D, [null].concat([].slice.call(arguments))))() : new D(D.now() + 864e5); };'
          ' F.prototype = D.prototype; F.parse = D.parse; F.UTC = D.UTC; F.now = function(){ return D.now() + 864e5; }; window.Date = F; })(window.Date);')
    ir(c, '/')
    d = cartao(c, FURADOURO)
    hoje = datetime.strptime(HOJE, '%Y-%m-%d')
    ver(re.match(r'Sem rede\. Previsão de %d/%d, 10h\d\d\.$' % (hoje.day, hoje.month), d['antiga'] or '') and [x['nota'] for x in d['dias']][:5] == [nota(f, FURADOURO, k) for k in range(1, 6)],
        'no dia seguinte: «%s», e «Hoje» já é o dia certo' % d['antiga'], 'a reserva de ontem diz «%s», com %s; as notas de hoje em diante são %s' % (d['antiga'], [x['nota'] for x in d['dias']], [nota(f, FURADOURO, k) for k in range(1, 6)]))
    # A rede volta com a página aberta, e o tempo entretanto mudou: o aviso sai e os
    # números passam aos de agora, sem se carregar em nada.
    mudou = {FURADOURO: {'*': MAU}}
    novas = [x['n'] for x in contas(FURADOURO, mudou)][1:]
    c.js("__rede.falhar = false; __forcar = %s; dispatchEvent(new Event('online'))" % json.dumps(mudou))
    esperar(c, "document.getElementById('v-antiga').hidden", 10)
    parado(c)
    d = ler(c)
    ver(not d['antiga'] and [x['nota'] for x in d['dias']][:5] == novas and d['nota'] == novas[0], 'e quando a rede volta, o cartão passa sozinho à previsão de agora (%s)' % novas[0],
        'a rede voltou, e o cartão diz «%s», com %s; a previsão de agora é %s' % (d['antiga'], [x['nota'] for x in d['dias']], novas))
    fechar(c)


# =========================================================================
# NADA ROLA PARA O LADO, do telemóvel mais estreito ao ecrã grande, e nada fica de
# fora. E, no telemóvel, o que se carrega tem o tamanho de um dedo.
_PARA_O_LADO = r"""(function(larg){
  var l = document.getElementById('lado'), fora = [];
  document.querySelectorAll('.app *, .capsula *, dialog[open], dialog[open] *').forEach(function(e){
    var b = e.getBoundingClientRect(); if(b.width < 3 || b.height < 3 || (b.left >= -1 && b.right <= larg + 1)) return;
    for(var p = e.parentElement; p && p !== document.body; p = p.parentElement) if(getComputedStyle(p).overflowX !== 'visible') return;
    fora.push('<' + e.tagName.toLowerCase() + '> «' + e.textContent.trim().slice(0, 30) + '»'); });
  var r = [];
  if(document.documentElement.scrollWidth > larg) r.push('a página mede ' + document.documentElement.scrollWidth);
  if(l.scrollWidth > l.clientWidth) r.push('o painel mede ' + l.scrollWidth + ' em ' + l.clientWidth);
  if(fora.length) r.push('fora do ecrã: ' + fora.slice(0, 3).join(', '));
  return r.join('; '); })(%d)"""

# O que está em cima do mapa cabe nele, e nada se tapa.
_SOBRE_O_MAPA = r"""(function(){
  var m = document.getElementById('mapa').getBoundingClientRect(), r = [], v = [].filter.call(document.querySelectorAll('.procura__caixa, .dias, #mapa-voltar, #mapa-tipo, .ilha, .grande__zoom, .grande__fonte, .capsula'), function(e){ return e.getClientRects().length && (innerWidth < 1000 || e.closest('#mapa')); })
    .map(function(e){ var b = e.getBoundingClientRect(); return {n: e.id || e.dataset.ilha || e.className, e: b.left, d: b.right, c: b.top, f: b.bottom}; });
  v.forEach(function(a, i){ if(a.e < m.left - 1 || a.d > m.right + 1 || a.c < m.top - 1 || a.f > m.bottom + 1) r.push(a.n + ' sai do mapa');
    v.slice(i + 1).forEach(function(b){ if(a.d > b.e + 1 && b.d > a.e + 1 && a.f > b.c + 1 && b.f > a.c + 1) r.push(a.n + ' por cima de ' + b.n); }); });
  return [v.length, r.join('; ')]; })()"""

# Mede-se onde o toque pega, ponto a ponto, e não a caixa do CSS. Ficam de fora as
# ligações do rodapé e as que vão no meio de uma frase.
_DEDO = r"""(function(){
  var maus = [], vistos = 0, janela = [].slice.call(document.querySelectorAll('dialog[open]')).pop();
  [].forEach.call((janela || document).querySelectorAll('button, summary, input, [role=option]:not(.sugestao--titulo), a[href]'), function(e){
    if(!e.getClientRects().length || (e.tagName === 'A' && (e.closest('.rodape, .texto') || e.matches('.salta, .grande__fonte') || getComputedStyle(e).display === 'inline'))) return;
    e.scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'});
    var b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    var meu = function(x, y){ var t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t)); };
    var anda = function(h, v){ for(var n = 0; n < 60 && meu(x + h * (n + 1), y + v * (n + 1)); n++); return n; };
    if(!meu(x, y)) return;
    vistos++;
    var l = anda(-1, 0) + anda(1, 0) + 1, a = anda(0, -1) + anda(0, 1) + 1;
    if(l < 44 || a < 44) maus.push('«' + (e.getAttribute('aria-label') || e.textContent.trim() || e.placeholder).replace(/\s+/g, ' ').slice(0, 40) + '» ' + l + '×' + a);
  });
  scrollTo(0, 0); return [vistos, maus]; })()"""


@seccao('6m', 'nada rola para o lado, e os comandos têm tamanho de dedo')
def _():
    notas()
    # As praias de nome mais comprido, que são as que mais apertam.
    longas = sorted(PRAIAS, key=lambda p: -len(p['n'] + (p['c'] or '')))[:6]
    guardadas = json.dumps(json.dumps([{'id': p['id'], 'n': p['n'], 't': 1} for p in longas]))
    largos, dedos, mapas, c = [], {}, [], None

    def medir(onde, tamanhos, dedo=()):
        for larg, alt in tamanhos:
            tamanho(c, larg, alt)
            c.js('new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r); }); }).then(function(){ return 1; })')
            m = c.js(_PARA_O_LADO % larg)
            largos.append((larg, onde, m))
            if larg in dedo:
                vistos, maus = c.js(_DEDO)
                dedos.setdefault('todos', []).append(vistos)
                for x in maus:
                    dedos.setdefault('maus', {}).setdefault(x, '%s, %d px' % (onde, larg))
            if onde == 'o Mapa' or larg >= 1000:
                mapas.append((larg, c.js(_SOBRE_O_MAPA)))

    TEL = ((320, 568), (375, 667), (390, 844), (768, 1024), (844, 390))
    PC = ((1000, 700), (1280, 800), (1920, 1080))

    def percurso():
        nonlocal c
        for telas, dedo in ((TEL, (320, 390)), (PC, ())):
            c = novo(*telas[0], webgl=True)
            esperar(c, "document.querySelectorAll('#retrato .pas, .melhor').length > 3", 8)
            medir('a primeira visita', telas, dedo)
            tamanho(c, *telas[0])
            mapa_pronto(c) if not c.movel else None
            escrever(c, 'praia de sao')
            medir('a lista da procura', telas, dedo)
            tecla(c, 'Escape')
            # Uma praia de nome comprido, com os números abertos e seis guardadas.
            c.js("localStorage.setItem('pm:favoritos', %s); localStorage.setItem('pm:praia', JSON.stringify({id: '%s', n: ''}))" % (guardadas, longas[0]['id']))
            tamanho(c, *telas[0])
            ir(c, '/%s/' % ID_SLUG[longas[0]['id']])
            cartao(c, longas[0]['id'])
            clicar(c, '#cab-manha')
            esperar(c, "document.getElementById('onde').hidden || document.querySelectorAll('.fav').length === 6", 5)
            medir('o cartão', telas, dedo)
            if telas is TEL:
                tamanho(c, *telas[0])
                clicar(c, '.capsula__um[data-vista=mapa]')
                mapa_pronto(c)
                mapa_parado(c)
                medir('o Mapa', telas, dedo)
                c.js("history.back()")
                tamanho(c, 390, 844)
                # Os painéis da conta, com as praias de nome mais comprido e um email que não acaba.
                comprido = sessao('apple', 'uma.pessoa.com.um.email.mesmo.muito.comprido@privaterelay.appleid.com', '') + "localStorage.setItem('pm:favoritos', %s);" % guardadas
                for tam in ((390, 844), (320, 568)):
                    tamanho(c, *tam)
                    for com, abre in ((None, ('#conta-entrar',)), (comprido, ('#conta-abrir', '#perfil-mais summary', '#conta-apagar'))):
                        c.js('localStorage.clear();' + (com or ''))
                        ir(c, '/')
                        for q in abre:
                            clicar(c, q)
                            parado(c)
                            medir('a conta', (tam,), (tam[0],))
            fechar(c)

    # O que já se mediu diz-se, mesmo que uma página larga demais tenha estragado o resto.
    acabou = False
    try:
        percurso()
        acabou = True
    finally:
        maus = ['%d px, %s: %s' % x for x in largos if x[2]]
        if maus or acabou:
            ver(not maus and len(largos) >= 30, 'nada rola para o lado nem fica de fora, de 320 a 1920 px (%d ecrãs)' % len(largos), 'rola para o lado ou fica de fora: %s' % maus[:6])
        maus = sorted({'%d px: %s' % (l, m[1]) for l, m in mapas if m[1]})
        if maus or acabou:
            ver(not maus and len(mapas) >= 8 and min(m[0] for _, m in mapas) >= 3, 'o que está em cima do mapa cabe lá, e nada se tapa', 'em cima do mapa: %s' % maus[:6])
        maus = ['%s (%s)' % x for x in dedos.get('maus', {}).items()]
        if maus or acabou:
            ver(not maus and sum(dedos['todos']) > 60, 'os comandos do telemóvel têm todos 44 px ou mais (%d medidos)' % sum(dedos['todos']), 'comandos do telemóvel com menos de 44 px onde o dedo pega (largura×altura): %s' % ' | '.join(maus))


# O CONTRASTE, de tudo o que se lê, no claro e no escuro: a página até ao fundo, as
# três cores, os avisos, a procura, a conta, o Mapa e o desenho que o substitui.
@seccao('6i', 'contraste, nos dois temas e nas duas vistas')
def _():
    notas()
    tempo = {0: {'manha': BOM, 'tarde': MEIO}, 1: dict(MAU, codigo=95, ondas=3.2), '*': MEIO}

    def aqui(onde, dentro=''):
        # O que está à sombra de uma janela aberta não é para ler: mede-se só a janela.
        parado(c)
        maus = contraste(c, dentro)
        ver(not maus and c.medidos >= 4, 'contraste, %s: %d textos medidos, todos se leem' % (onde, c.medidos), 'contraste, %s: %s' % (onde, maus or 'só %d textos medidos' % c.medidos))

    for larg, alt in ((390, 844), (1280, 900)):
        for tema in ('light', 'dark'):
            rot = '%d px, %s' % (larg, tema)
            c = novo(larg, alt, tema, webgl=True, hora=14, antes=forcar(tempo))
            esperar(c, "document.querySelectorAll('#retrato .pas, .melhor').length > 3", 8)
            if not c.movel:
                mapa_pronto(c)
            contraste_todo(c, rot + ', a primeira visita')
            # O que o motor do mapa pinta não é texto que se possa medir na página:
            # medem-se as cores com que o pinta, e têm de ser as das pastilhas do resto.
            t = c.js("(function(t, s){ return [t, ['verde', 'amarelo', 'vermelho', 'tinta'].map(function(x){ return s.getPropertyValue('--pas-' + x).trim(); })]; })(EstiloMapa.TEMAS.%s, getComputedStyle(document.documentElement))" % ('claro' if tema == 'light' else 'escuro'))
            rgb = {k: tuple(int(v[i:i + 2], 16) for i in (1, 3, 5)) for k, v in t[0].items()}
            pares = {'%s sobre %s' % x: razao(rgb[x[0]], rgb[x[1]]) for x in (('numero', 'verde'), ('numero', 'amarelo'), ('numero', 'vermelho'), ('nome', 'terra'), ('nome', 'mata'), ('nome', 'cidade'))}
            ver(min(pares.values()) >= 4.5 and [t[0][x] for x in ('verde', 'amarelo', 'vermelho', 'numero')] == t[1], 'contraste, %s, o que se lê dentro do mapa: de %.1f para cima' % (rot, min(pares.values())),
                'contraste, %s, no mapa: %s; cores do mapa %s, das pastilhas %s' % (rot, {k: round(v, 2) for k, v in pares.items() if v < 4.5}, [t[0][x] for x in ('verde', 'amarelo', 'vermelho', 'numero')], t[1]))
            clicar(c, '#conta-entrar')
            aqui(rot + ', «Entrar»', '#entrar')
            tecla(c, 'Escape')
            escrever(c, 'lagos')
            tecla(c, 'ArrowDown')
            aqui(rot + ', a lista da procura', '.procura')
            escolher(c, FURADOURO)
            clicar(c, '#v-estrela')
            clicar(c, '#cab-tarde')
            if not c.movel:
                mapa_parado(c)
            contraste_todo(c, rot + ', o cartão assim-assim, com a manhã passada')
            clicar(c, '#dia-1')
            clicar(c, '#cab-manha')
            contraste_todo(c, rot + ', o cartão a vermelho, com o aviso de segurança')
            if c.movel:
                clicar(c, '.capsula__um[data-vista=mapa]')
                mapa_pronto(c)
                mapa_parado(c)
                aqui(rot + ', o Mapa com a praia escolhida')
            c.js("document.querySelector('.salta').focus()")
            parado(c)
            aqui(rot + ', «Saltar para o conteúdo»')
            fechar(c)
            # A conta aberta, o desenho em vez do mapa, e a mensagem de falta de rede.
            c = novo(larg, alt, tema, pagina='/mapa/', antes=sessao() + '__rede.falhar = /mal/.test(name);')
            esperar(c, "document.querySelectorAll('.retrato--mapa .pas').length > 3", 8)
            aqui(rot + ', o desenho em vez do mapa')
            c.js("name = 'mal'; localStorage.removeItem('pm:notas')")
            notas(None)
            ir(c, '/')
            esperar(c, "!!document.querySelector('.procura__outra')", 15)
            aqui(rot + ', «Tentar outra vez»')
            # O Perfil com uma praia guardada e outra acabada de tirar, e com as definições abertas.
            c.js("localStorage.setItem('pm:favoritos', %s)" % json.dumps(json.dumps([{'id': i, 'n': PORID[i]['n'], 't': 1} for i in (FURADOURO, NAZARE)])))
            ir(c, '/')
            for q in ('#conta-abrir', '.perfil__estrela', '#perfil-mais summary'):
                clicar(c, q)
                parado(c)
            aqui(rot + ', o Perfil', '#perfil')
            clicar(c, '#conta-apagar')
            c.js("var e = document.getElementById('confirmar-erro'); e.textContent = 'Não conseguimos apagar a conta.'; e.hidden = false")
            aqui(rot + ', a pergunta de apagar a conta', '#confirmar')
            notas()
            fechar(c)


# =========================================================================
# NA AREIA, SEM REDE. No _site/, que é o que vai para o ar, com o service worker a
# correr: o site abre com o servidor morto, e o que ele guarda é o esqueleto e
# nunca uma previsão.
_CACHES = """(async function(){ var r = await navigator.serviceWorker.getRegistration(), ns = await caches.keys(), u = [];
  for(const n of ns) for(const q of await (await caches.open(n)).keys()) u.push(q.url);
  return {activo: !!(r && r.active), caches: ns, urls: u}; })()"""


@seccao('6f', 'abre sem rede, e não guarda previsão')
def _():
    f = notas()
    s = servir(SITE)
    porta = s.server_address[1]
    vivo = [s]

    def rede(ha):
        """Com o servidor fechado: o corte que o Chrome finge não chega ao service worker."""
        if ha and not vivo:
            vivo.append(servir(SITE, porta))
        elif not ha and vivo:
            v = vivo.pop()
            v.shutdown()
            v.server_close()
        c.cmd('Network.setCacheDisabled', cacheDisabled=not ha)
        c.cmd('Network.emulateNetworkConditions', offline=not ha, latency=0, downloadThroughput=-1 if ha else 0, uploadThroughput=-1 if ha else 0)

    slug, url = ID_SLUG[FURADOURO], 'https://praiometro.pt/%s/' % ID_SLUG[FURADOURO]
    try:
        c = novo(375, 812, base='http://127.0.0.1:%d' % porta)
        esperar(c, "navigator.serviceWorker.ready.then(function(r){ return !!r.active; })", 15)
        ir(c, '/')          # à segunda já é ele quem responde
        # De um lado, a página gerada: o <head> dela, e a praia aberta.
        ir(c, '/%s/' % slug)
        d = cartao(c, FURADOURO)
        g = c.js("""(function(){ var v = function(s, a){ var e = document.querySelectorAll(s); return e.length === 1 ? e[0].getAttribute(a) : e.length + ' vezes'; };
          return [v('link[rel=canonical]', 'href'), v('meta[property="og:url"]', 'content'), v('meta[name=robots]', 'content')]; })()""")
        ver(g == [url, url, 'noindex, follow'] and d['praia'] == 'Praia do Furadouro' and d['nota'] == nota(f, FURADOURO), '/%s/ traz o canonical e o cartão de partilha dela, e abre a praia' % slug, '/%s/: %s, com %s aberta' % (slug, g, d['praia']))
        clicar(c, '#v-estrela')
        escolher(c, NAZARE)
        clicar(c, '#v-estrela')
        # Uma previsão pedida por um caminho que o ensaio não apanha, e o mapa.
        c.js("Promise.all([fetch('%s/robots.txt?hourly=apparent_temperature', {mode: 'no-cors'}), fetch('/mosaicos/6/30/23.pbf'), fetch('/notas.json')]).then(function(){ return 1; })" % BASE)
        clicar(c, '.capsula__um[data-vista=mapa]')
        clicar(c, '.capsula__um[data-vista=inicio]')
        x = c.js(_CACHES)
        esqueleto = [u.replace("' + VERSAO", '') for u in re.findall(r"^  '(/[^']*(?:' \+ VERSAO)?)'?,", ler_ficheiro(SITE, 'sw.js'), re.M)]
        versao = re.search(r"VERSAO = '(\w+)'", ler_ficheiro(SITE, 'sw.js')).group(1)
        certos = sorted(c.base + (u + versao if u.endswith('?v=') else u) for u in esqueleto)
        novos = ['/assets/js/notas.js', '/assets/js/mapa.js', '/assets/mapa/desenho.js', '/assets/mapa/estilo.js']
        guardados = [_up.urlparse(u).path for u in x['urls']]
        intrusos = [u for u in x['urls'] if not u.startswith(c.base + '/') or re.search(r'open-meteo|praiometro-conta|/notas|/mosaicos/|hourly', u.replace('/assets/js/notas.js', ''))]
        ver(x['activo'] and len(x['caches']) == 1 and x['caches'][0] == 'praiometro-' + versao and not intrusos, 'o service worker está ativo, com uma cache só, e sem previsão, notas, mosaicos nem conta',
            'o service worker: ativo %s, caches %s, e guardou o que não devia: %s' % (x['activo'], x['caches'], intrusos[:4]))
        falta = [u for u in certos if u not in x['urls']]
        ver(len(certos) >= 16 and not falta and all(n in guardados for n in novos), 'e tem os %d ficheiros do esqueleto, com o notas.js, o mapa.js, o desenho.js e o estilo.js' % len(certos), 'no esqueleto faltam %s (e dos novos %s)' % (falta, [n for n in novos if n not in guardados]))
        # Só fica guardada a previsão da praia que está no ecrã, e não a das outras.
        de = c.js("Object.keys(localStorage).filter(function(k){ return k.indexOf('pm:g:') === 0; }).map(function(k){ return /latitude=([-\\d.,]+)&longitude=([-\\d.,]+)/.exec(k).slice(1).join(','); })")
        ver(de and set(de) == {'%s,%s' % (PORID[NAZARE]['la'], PORID[NAZARE]['lo'])} and ler(c)['antiga'] is None, 'no aparelho fica só a previsão da praia aberta; e com rede não se fala em reserva', 'a reserva tem %s, com a Nazaré aberta; o cartão diz «%s»' % (de, ler(c)['antiga']))

        # O SERVIDOR MORRE.
        c.js('sessionStorage.clear()')
        rede(False)
        ir(c, '/')
        d = cartao(c, NAZARE)
        fundo = c.js("getComputedStyle(document.body).backgroundColor")
        ver(d['praia'] == PORID[NAZARE]['n'] and [p['nota'] for p in d['partes']] == [nota(f, NAZARE, 0, q) for q in 'md'] and re.match(r'Sem rede\. Previsão das \d+h\d\d\.$', d['antiga'] or ''), 'com o servidor morto abre na última praia: «%s»' % d['antiga'],
            'MOSTROU A PREVISÃO SEM DIZER QUE É VELHA, ou não a mostrou: %s, partes %s, aviso «%s»' % (d['praia'], d['partes'], d['antiga']))
        ver(fundo not in ('rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)') and c.js("document.querySelector('.marca__logo').naturalWidth > 0 && document.fonts.check('700 16px Onest')"), 'e com o estilo, o logótipo e a letra', 'sem rede abriu sem estilo (fundo %s), sem logótipo ou sem a letra' % fundo)
        ir(c, '/%s/' % slug)
        esperar(c, "document.getElementById('v-praia').textContent === 'Praia do Furadouro' && !document.getElementById('v-antiga').hidden", 8)
        d = ler(c)
        ver(d['caminho'] == '/%s/' % slug and d['praia'] == 'Praia do Furadouro' and d['nota'] == nota(f, FURADOURO) and re.search(r'\d+h\d\d', d['antiga'] or ''), '/%s/ também abre, com a nota que o aparelho guardou: «%s»' % (slug, d['antiga']),
            'sem rede, /%s/ deu %s com a nota %s, a dizer «%s» «%s»' % (slug, d['praia'], d['nota'], d['antiga'], d['estado']))
        ir(c, '/mapa/')
        ok = esperar(c, "document.body.dataset.vista === 'mapa' && document.querySelectorAll('#mapa-tela .retrato--mapa .pas').length > 5", 10)
        ver(ok, 'e /mapa/ abre com Portugal desenhado e as notas guardadas', 'sem rede, /mapa/ ficou na vista %s, com %s notas' % (ler(c)['vista'], c.js("document.querySelectorAll('#mapa-tela .pas').length")))
        # E DIZ QUE SÃO GUARDADAS. É a regra do site: uma previsão velha nunca se
        # mostra sem se dizer que o é, e isto vale também sem praia aberta.
        c.js("localStorage.removeItem('pm:praia'); localStorage.removeItem('pm:favoritos')")
        for onde, conta in (('/mapa/', '#mapa-tela .pas'), ('/', '#retrato .pas')):
            ir(c, onde)
            n = esperar(c, "document.querySelectorAll('%s').length" % conta, 8)
            ver(n and esperar(c, r"/[Ss]em rede|\d+h\d\d/.test(document.body.innerText)", 3), 'sem praia aberta, em %s, as %s notas dizem que são guardadas' % (onde, n), 'sem rede e sem praia aberta, %s mostra %s notas da última visita sem dizer em lado nenhum que são de antes' % (onde, n))

        # A rede volta, com outras notas: as guardadas dão-lhes o lugar sem se carregar em
        # nada, e ficam as mesmas que se veem ao abrir a página de novo.
        vistas = "[].map.call(document.querySelectorAll('#retrato .pas text'), function(e){ return +e.textContent; })"
        velhas = c.js(vistas)
        notas('outras')
        rede(True)
        esperar(c, 'JSON.stringify(%s) !== %s' % (vistas, json.dumps(json.dumps(velhas, separators=(',', ':')))), 10)
        novas = c.js(vistas)
        ir(c, '/')
        esperar(c, "document.querySelectorAll('#retrato .pas').length > 5", 8)
        ver(len(novas) > 5 and novas != velhas and novas == c.js(vistas), 'e quando a rede volta, as guardadas dão o lugar às de agora', 'a rede voltou, e as notas guardadas %s ficaram %s; as de agora são %s' % (velhas, novas, c.js(vistas)))
        notas()

        # A ENTRADA NÃO SE ENVENENA: visitar uma página de região e um endereço que
        # não existe não pode mudar o que `/` abre sem rede.
        ir(c, '/praias/norte/', "!window.__velha && document.readyState === 'complete'")
        regiao = c.js('document.title')
        ir(c, '/nao-existe-de-todo', "!window.__velha && document.readyState === 'complete'")
        time.sleep(.3)
        rede(False)
        ir(c, '/')
        t = c.js("[document.title, !!document.getElementById('procura')]")
        ver(t == ['Vale a pena ir à praia hoje? — Praiómetro', True], '`/` continua a ser a entrada depois de visitar «%s» e um endereço que não existe' % regiao, 'sem rede, `/` abriu «%s», depois de se visitar «%s»' % (t[0], regiao))
    finally:
        for v in vivo:
            v.shutdown()
            v.server_close()


# A APP NA APP STORE: um botão no topo do rodapé, para a app certa e num separador
# novo. Num Android não serve de nada, e sai antes de se pintar.
@seccao('6n', 'o botão da App Store')
def _():
    app = re.search(r"const APP = '(\d+)'", ler_ficheiro(RAIZ, 'movel/loja/enviar-app-store.mjs')).group(1)
    agentes = {'iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
               'computador': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
               'Android': 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'}
    notas()
    for quem, larg, alt in (('iPhone', 320, 568), ('iPhone', 390, 844), ('computador', 1280, 800), ('Android', 412, 915)):
        c = novo(larg, alt, pagina=None)
        c.cmd('Emulation.setUserAgentOverride', userAgent=agentes[quem])
        ir(c, '/')
        d = c.js("""(function(){ var a = document.querySelectorAll('.loja'), e = a[0]; if(!e) return {n: 0};
          e.scrollIntoView({block: 'center', behavior: 'instant'});
          var b = e.getBoundingClientRect(), i = e.querySelector('img'), t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return {n: a.length, texto: e.textContent.trim(), href: e.href, alvo: e.target, rel: e.rel, alto: Math.round(b.height), cabe: b.left >= 0 && b.right <= innerWidth,
                  toca: !!t && (t === e || e.contains(t)), icone: !!i && i.naturalWidth > 0 && i.alt === '', rodape: !!e.closest('.rodape'), antes: !!(e.compareDocumentPosition(document.querySelector('.rodape__nav')) & 4)}; })()""")
        rot = '%s, %d px' % (quem, larg)
        if quem == 'Android':
            ver(d == {'n': 0}, '%s: não aparece' % rot, '%s: aparece um botão da App Store: %s' % (rot, d))
        else:
            ver(d['n'] == 1 and d['texto'] == 'Descarregar na App Store' and d['href'] == 'https://apps.apple.com/app/id' + app and d['alvo'] == '_blank' and 'noopener' in d['rel']
                and d['rodape'] and d['antes'], '%s: um só, no topo do rodapé, para a app %s num separador novo' % (rot, app), '%s: o botão da App Store: %s' % (rot, d))
            ver(d['n'] == 1 and 44 <= d['alto'] <= 60 and d['cabe'] and d['toca'] and d['icone'], '%s: numa linha, com o ícone e tamanho de dedo' % rot, '%s: o botão mede mal: %s' % (rot, d))
        fechar(c)


# SEM JAVASCRIPT não há previsão, mas há o aviso das bandeiras e o caminho para a
# conta que o site faz.
@seccao('7', 'sem JavaScript')
def _():
    c = novo(375, 812, pagina=None)
    c.cmd('Emulation.setScriptExecutionDisabled', value=True)
    simples = "document.readyState === 'complete'"
    ir(c, '/', simples)
    d = c.js("""(function(){ var a = document.querySelector('.rodape a[href="/metodologia/"]'), b = a && a.getBoundingClientRect();
      return {js: !!window.__lista || !!window.Modelo, bandeira: /manda a bandeira/.test(document.body.textContent), caminho: !!b && b.width > 20 && b.height > 10, marca: document.querySelector('h1').innerText.replace(/\\s+/g, ' ')}; })()""")
    ver(not d['js'] and d['bandeira'] and d['caminho'], 'a entrada tem o aviso das bandeiras e o caminho para a metodologia', 'sem JavaScript a entrada ficou assim: %s' % d)
    ir(c, '/metodologia/', simples)
    pesos = {x['nome']: x['peso'] for x in json.loads(node("process.stdout.write(JSON.stringify(Object.keys(globalThis.Modelo.PESOS).map(function(k){ return {nome: k, peso: globalThis.Modelo.PESOS[k]}; })))"))}
    texto = c.js("document.querySelector('main').innerText")
    # Os cortes que a página explica são os do modelo, com as palavras do cartão.
    cores = json.loads(node("process.stdout.write(JSON.stringify(Array.from({length: 101}, function(_, n){ return globalThis.Notas.corDe(n); })))"))
    a, v = cores.index('amarelo'), cores.index('verde')
    linhas = c.js("[].map.call(document.querySelectorAll('#cortes + .rolo tbody tr'), function(l){ return [].map.call(l.children, function(x){ return x.textContent.trim(); }); })")
    ver(len(pesos) == 5 and all(re.search(r'\b%d\b' % p, texto) for p in pesos.values()) and 'Vento' in texto, 'e a metodologia mostra os cinco pesos (%s)' % ', '.join(str(p) for p in pesos.values()), 'sem JavaScript a metodologia não mostra os pesos %s' % pesos)
    ver(linhas == [['≥ %d' % v, 'Dia de praia'], ['%d a %d' % (a, v - 1), 'Assim-assim'], ['< %d' % a, 'Hoje não']], 'e os três veredictos com os cortes do modelo (%d e %d)' % (v, a), 'a metodologia diz %s, e os cortes do modelo são %d e %d' % (linhas, v, a))


# =========================================================================
# OS FICHEIROS: o que se desfaz numa arrumação sem partir nada à vista, e que só
# se descobria meses depois, no Search Console.
def pagina(*partes):
    """O HTML sem os comentários, que explicam o que ficou para trás e o citam."""
    return re.sub(r'<!--.*?-->', '', ler_ficheiro(*partes), flags=re.S)


def paginas():
    """As páginas do site no repositório: {caminho: HTML}. As outras pastas não são site."""
    r = {}
    for pasta, subs, ficheiros in os.walk(RAIZ):
        subs[:] = sorted(s for s in subs if s not in ('_site', '_source', '_build', 'node_modules', 'movel', 'notas', 'conta') and not s.startswith('.'))
        for f in sorted(ficheiros):
            if f.endswith('.html'):
                r[os.path.relpath(os.path.join(pasta, f), RAIZ)] = pagina(pasta, f)
    return r


def meta(h, padrao):
    """O valor único de uma etiqueta do <head>: None se faltar, ou se vier repetida."""
    m = re.findall(padrao, h[:h.index('</head>')])
    return m[0] if len(m) == 1 else None


_CANONICO, _ROBOTS = r'<link rel="canonical" href="([^"]+)"', r'<meta name="robots" content="([^"]*)"'
_OGURL, _OGTITULO = r'<meta property="og:url" content="([^"]+)"', r'<meta property="og:title" content="([^"]+)"'


@seccao('8', 'o que o Google e as partilhas leem')
def _():
    P, dominio = paginas(), 'https://praiometro.pt'
    falta = [n for n in ('robots.txt', 'sitemap.xml', '404.html', '_config.yml') if not os.path.exists(os.path.join(RAIZ, n))]
    ver(not falta, 'robots.txt, sitemap.xml, 404.html e _config.yml existem', 'faltam %s' % falta)

    # O canonical de cada página é ela própria. A 404 não tem: não é uma página.
    maus = []
    for n, h in P.items():
        certo = dominio + '/' + (n[:-len('index.html')] if n.endswith('index.html') else n)
        if n != '404.html' and meta(h, _CANONICO) != certo:
            maus.append('%s: canonical %s' % (n, meta(h, _CANONICO)))
        # Os robôs do WhatsApp e do LinkedIn não seguem o 301 do domínio antigo.
        if 'renatovalente5.github.io' in h or [x for x in re.findall(r'property="og:image" content="([^"]+)"', h) if not x.startswith(dominio + '/')]:
            maus.append('%s: aponta para o domínio antigo' % n)
        # Uma página servida em /<slug>/ não pode ter caminhos relativos.
        if re.search(r'(?:href|src)="(?!https?:|/|#|mailto:|data:)([^"]+)"', h):
            maus.append('%s: caminhos relativos' % n)
        if ('property="og:image"' in h) != ('name="twitter:card"' in h):
            maus.append('%s: og:image sem twitter:card, ou ao contrário: o cartão de partilha sai pequeno' % n)
        # Um <h1>, o primeiro de todos, e nenhum nível saltado.
        niveis = [int(x) for x in re.findall(r'<h([1-6])[\s>]', h)]
        if niveis and (niveis[0] != 1 or niveis.count(1) != 1 or any(b > a + 1 for a, b in zip(niveis, niveis[1:]))):
            maus.append('%s: os cabeçalhos são %s' % (n, niveis[:8]))
        if n != 'privacidade.html' and 'href="/privacidade.html"' not in h:
            maus.append('%s: não liga para a privacidade' % n)
    ver(not maus and len(P) >= 12, '%d páginas, cada uma com o seu canonical, o cartão de partilha, os cabeçalhos por ordem e o caminho para a privacidade' % len(P), '%d defeitos nas páginas: %s' % (len(maus), maus[:5]))

    # O preload e o fetch do praias.json iguais letra a letra, ou o ficheiro vem duas vezes.
    pre = re.search(r'<link rel="preload" href="([^"]+)" as="fetch"([^>]*)>', P['index.html'])
    fet = re.search(r"fetch\('([^']+praias\.json)'\)", ler_ficheiro(RAIZ, 'assets/js/app.js'))
    ver(pre and fet and pre.group(1) == fet.group(1) and 'crossorigin' in pre.group(2), 'o praias.json vem uma vez só (%s)' % (fet and fet.group(1)), 'o preload (%s) e o fetch (%s) do praias.json não batem certo' % (pre and pre.groups(), fet and fet.group(1)))

    # O sitemap: só páginas que existem e que se querem no Google. Um `noindex` lá
    # dentro, ou fora dele sem o ser, são sinais ao contrário.
    locs = re.findall(r'<loc>([^<]+)</loc>', ler_ficheiro(RAIZ, 'sitemap.xml'))
    no = {n: dominio + '/' + (n[:-len('index.html')] if n.endswith('index.html') else n) for n in P if n != '404.html'}
    diretivas = {n: [d.strip().lower() for d in (meta(P[n], _ROBOTS) or '').split(',')] for n in no}
    maus = ['%s não existe' % l for l in locs if l not in no.values()] + ['%s: noindex=%s, no sitemap=%s' % (n, 'noindex' in diretivas[n], u in locs) for n, u in no.items() if ('noindex' in diretivas[n]) == (u in locs)]
    ver(not maus and len(locs) >= 10 and dominio + '/sitemap.xml' in ler_ficheiro(RAIZ, 'robots.txt'), 'o sitemap tem %d endereços, todos existem, e nenhum é noindex' % len(locs), 'o sitemap: %s' % maus[:5])
    ver(diretivas['privacidade.html'] == ['noindex', 'follow'], 'a privacidade fica fora do Google, e deixa passar as ligações', 'a privacidade tem robots %s' % diretivas['privacidade.html'])

    # O _site/: uma página por praia, e a do mapa. Só muda o <head>, e nascem fora
    # do Google. Um canonical da entrada em 1300 páginas dizia-lhe que são todas a mesma.
    entrada = ler_ficheiro(SITE, 'index.html')
    corpo, maus = entrada[entrada.index('</head>'):], []
    for slug, i in SLUG_ID.items():
        try:
            h = ler_ficheiro(SITE, slug, 'index.html')
        except OSError:
            maus.append('%s: não foi gerada' % slug)
            continue
        u, t = '%s/%s/' % (dominio, slug), meta(h, r'<title>([^<]+)</title>') or ''
        if [meta(h, x) for x in (_CANONICO, _OGURL, _ROBOTS, _OGTITULO)] != [u, u, 'noindex, follow', t] or h[h.index('</head>'):] != corpo or u in locs \
                or not re.match(re.escape(PORID[i]['n']) + r'(, .+)? — Praiómetro$', _html.unescape(t)):
            maus.append(slug)
    ver(not maus and len(SLUG_ID) == len(PRAIAS), 'as %d páginas de praia: título, canonical e partilha de cada uma, noindex, e fora do sitemap' % len(SLUG_ID), '%d páginas de praia com defeito: %s' % (len(maus), maus[:4]))
    h = ler_ficheiro(SITE, 'mapa', 'index.html')
    u = dominio + '/mapa/'
    d = [meta(h, x) for x in (r'<title>([^<]+)</title>', _CANONICO, _OGURL, _ROBOTS)] + [u in locs, len(re.findall(r'<body class="tem-app" data-vista="mapa">', h)), re.findall(r'<a class="capsula__um" href="([^"]+)"[^>]*aria-current="page"', h)]
    ver(d == ['Mapa das praias de Portugal — Praiómetro', u, u, 'noindex, follow', False, 1, ['/mapa/']] and meta(h, _OGTITULO) == d[0], 'e /mapa/: o título e o canonical dela, noindex, fora do sitemap, já na vista do Mapa', 'a página /mapa/ traz %s' % d)

    # Os endereços antigos: os do cadeado, cada um com um 301 (com e sem a barra) para
    # uma página que existe. O _redirects ganha às páginas: uma por trás dele sumia-se.
    certos = {}
    for v in CADEADO.values():
        for a in v.get('antigos', []):
            for b in ('/%s/' % a, '/%s' % a):
                certos[b] = ('/%s/' % v['slug'], 301)
    maus = [o for o, (destino, _) in REENCAMINHAR.items() if os.path.exists(os.path.join(SITE, o.strip('/'), 'index.html')) or not os.path.exists(os.path.join(SITE, destino.strip('/'), 'index.html'))]
    ver(REENCAMINHAR == certos and not maus, 'os %d endereços antigos vão dar a uma página que existe, e nenhum tapa uma' % (len(certos) // 2), 'os endereços antigos: %d regras para %d esperadas; más: %s' % (len(REENCAMINHAR), len(certos), maus[:4]))

    # O _headers: o tipo dos mosaicos e das letras (sem ele o mapa não os lê) e a cache do motor.
    regras, onde = {}, None
    for l in ler_ficheiro(SITE, '_headers').splitlines():
        if l and not l.startswith((' ', '#')):
            onde = regras.setdefault(l.strip(), {})
        elif ':' in l:
            k, v = l.strip().split(':', 1)
            onde[k.lower()] = v.strip()
    motor = [f for f in os.listdir(os.path.join(SITE, 'assets', 'mapa')) if f.startswith('maplibre-gl-')]
    maus = [x for x in ('/mosaicos/*', '/assets/mapa/letras/*') if regras.get(x, {}).get('content-type') != 'application/x-protobuf'] + [x for x in regras if 'max-age=' not in regras[x].get('cache-control', '')]
    ver(not maus and 'immutable' in regras.get('/assets/mapa/maplibre-gl-*', {}).get('cache-control', '') and motor,
        'o _headers dá o tipo aos mosaicos e às letras, e a cache ao motor do mapa (%s)' % ', '.join(sorted(motor)), 'o _headers falha em %s: %s; o motor é %s' % (maus, regras, motor))

    # O QUE A PÁGINA CARREGA ESTÁ NO ESQUELETO do service worker, com a mesma versão no
    # endereço: um ficheiro novo que lá falte só se nota na areia, sem rede.
    sw = ler_ficheiro(SITE, 'sw.js')
    versao = re.search(r"VERSAO = '(\w+)'", sw).group(1)
    esqueleto = {a + (versao if b else '') for a, b in re.findall(r"^  '(/[^']*)'( \+ VERSAO)?,", sw, re.M)}
    pede = set(re.findall(r'(?:src|href)="(/assets/[^"]+\.(?:js|css|woff2|svg)(?:\?[^"]*)?)"', entrada))
    ver(not pede - esqueleto and len([x for x in pede if '.js' in x]) == 8 and all(os.path.exists(os.path.join(SITE, x.split('?')[0].lstrip('/') or 'index.html')) for x in esqueleto),
        'os %d ficheiros que a página pede estão no esqueleto do service worker (versão %s)' % (len(pede), versao), 'fora do esqueleto ficam %s; e lá estão, sem existir, %s' % (sorted(pede - esqueleto), [x for x in esqueleto if not os.path.exists(os.path.join(SITE, x.split('?')[0].lstrip('/') or 'index.html'))]))
    # Só vai para o ar o que é site.
    intrusos = [os.path.relpath(os.path.join(a, f), SITE) for a, _, fs in os.walk(SITE) for f in fs if re.search(r'\.(md|py|yml|yaml|sh|toml)$|^LICENSE$|^\.', f)]
    ver(not intrusos, 'e no _site/ não vai nada que não seja site', 'o _site/ leva %s' % intrusos[:5])


# =========================================================================
# A OPEN-METEO A SÉRIO. É a única secção que lhe fala, e gasta uma dúzia de
# pedidos: abre-se uma praia e guarda-se outra, no _site/ e com o service worker.
# Prova que ela ainda responde como o site espera, que o cartão se faz com a
# resposta, e que ninguém a guarda. Se ela não responder, não se mediu nada (2).
@seccao('0', 'a Open-Meteo verdadeira')
def _():
    notas()             # as das listas são de ensaio: pedi-las todas era gastar a quota
    s = servir(SITE)
    try:
        # Aponta o código de cada resposta: a página não distingue um 429 de um corte.
        c = novo(390, 844, real=True, base='http://127.0.0.1:%d' % s.server_address[1], antes="""window.__api = []; (function(f){ window.fetch = function(u, o){ var url = String(u && u.url || u), p = f(u, o);
          if(/open-meteo/.test(url)) p.then(function(r){ __api.push([url, r.status]); }, function(e){ __api.push([url, 0]); }); return p; }; })(window.fetch.bind(window));""")
        esperar(c, "navigator.serviceWorker.ready.then(function(r){ return !!r.active; })", 15)
        escrever(c, PORID[FURADOURO]['n'])
        clicar(c, '#sugestoes [data-i="%d"]' % PORID[FURADOURO]['i'])
        for vez in range(4):
            if vez:
                time.sleep(10 * vez)
                if c.js("!!document.querySelector('.procura__outra')"):
                    clicar(c, '.procura__outra')
                else:
                    ir(c, '/')
            if esperar(c, _CARTAO % (json.dumps(FURADOURO), 'null'), 15):
                break
            print('  … sem resposta à %d.ª: %s %s' % (vez + 1, [x[1] for x in c.js('__api')], [x['erro'] for x in c.falhas_de_rede[-3:]]), flush=True)
        api = c.js('__api')
        if not c.js(_CARTAO % (json.dumps(FURADOURO), 'null')):
            if len(api) >= 2 and all(x[1] == 200 for x in api[-2:]):
                erro('a Open-Meteo respondeu 200 e o site não percebeu a resposta: %s' % ler(c)['estado'])
            else:
                semMedida('a Open-Meteo não respondeu em quatro tentativas (%s, %s)' % ([x[1] for x in api], [x['erro'] for x in c.falhas_de_rede[-3:]]))
            return

        # A FORMA DA RESPOSTA, lida do que o site guardou na sessão.
        g = c.js("Object.keys(sessionStorage).filter(function(k){ return k.indexOf('pm:c:') === 0; }).map(function(k){ return [k.slice(5), JSON.parse(sessionStorage.getItem(k)).d]; })")
        tempo = next((d for u, d in g if u.startswith('https://api.open-meteo.com/')), None)
        mar = next((d for u, d in g if u.startswith('https://marine-api.open-meteo.com/')), None)
        url = next((u for u, _ in g if u.startswith('https://api.')), '')
        q = _up.parse_qs(_up.urlparse(url).query)
        modelos, variaveis = q.get('models', [''])[0].split(','), q.get('hourly', [''])[0].split(',')
        maus, h = [], (tempo or {}).get('hourly', {})
        if len(h.get('time', [])) != 144 or h['time'][0][:10] != datetime.now(_LISBOA).strftime('%Y-%m-%d') or (tempo or {}).get('timezone') != 'Europe/Lisbon':
            maus.append('as horas são %d, a começar em %s, em %s' % (len(h.get('time', [])), h.get('time', ['?'])[0], (tempo or {}).get('timezone')))
        for v in variaveis:
            # Um modelo pode falhar um dia; as quatro séries têm de vir, e hoje com números.
            # O UV é à parte: só o GFS o dá, e as outras três vêm vazias.
            series = [h.get('%s_%s' % (v, m)) for m in modelos]
            cheias = [x for x in series if x and len(x) == 144 and all(isinstance(y, (int, float)) for y in x[9:19])]
            if None in series or len(cheias) < (1 if v == 'uv_index' else 2):
                maus.append('%s: %d séries, %d com números hoje' % (v, len([x for x in series if x]), len(cheias)))
        m = (mar or {}).get('hourly', {})
        for v in _up.parse_qs(_up.urlparse(next((u for u, _ in g if 'marine' in u), '')).query).get('hourly', [''])[0].split(','):
            if len([x for x in m.get(v) or [] if isinstance(x, (int, float))]) < 48:
                maus.append('mar, %s: %s' % (v, (m.get(v) or ['não vem'])[:3]))
        ver(tempo and mar and not maus and len(modelos) == 4 and len(variaveis) >= 7, 'responde como o site espera: %d variáveis × %d modelos × 144 horas, e o mar' % (len(variaveis), len(modelos)), 'a resposta da Open-Meteo mudou: %s' % (maus or [bool(tempo), bool(mar), modelos, variaveis]))

        # E o cartão faz-se com ela.
        parado(c)
        d = ler(c)
        l = numeros(c, 'manha')
        mare = c.js("document.getElementById('v-mare').hidden ? '' : document.getElementById('v-mare-txt').textContent")
        agua = next((float(re.sub(r'[^\d,]', '', x['valor']).replace(',', '.')) for x in l if x['nome'] == 'Água do mar'), 0)
        ver(all(x['nota'] is not None and 0 <= x['nota'] <= 100 for x in d['dias']) and len(d['partes']) == 2 and [x['nome'] for x in l] == ['Sol', 'Calor', 'Vento', 'Água do mar', 'Chuva'] and all(re.search(r'\d', x['valor']) for x in l)
            and 9 < agua < 26 and len(re.findall(r'(?:preia|baixa)-mar às \d\dh\d\d', mare)) >= 3 and not d['antiga'] and not d['estado'],
            'o cartão do Furadouro sai dela: %s, água a %s °C, «%s»' % ([x['nota'] for x in d['dias']], agua, mare), 'com a resposta verdadeira o cartão diz %s; números %s; maré «%s»; «%s» «%s»' % ([x['nota'] for x in d['dias']], l, mare, d['antiga'], d['estado']))

        # As guardadas pedem-se todas num pedido só (a resposta passa a ser uma lista), e
        # cada uma leva a nota que o cartão dela vai dizer.
        c.js("localStorage.setItem('pm:favoritos', %s)" % json.dumps(json.dumps([{'id': i, 'n': PORID[i]['n'], 't': 1} for i in (FURADOURO, NAZARE, MATOSINHOS)])))
        ir(c, '/')
        cartao(c, FURADOURO)
        # As notas do servidor já lá estão antes, e o pedido são dois (o tempo e o mar): só
        # depois de os dois chegarem é que o site as dá por suas.
        juntas = esperar(c, "(function(v){ return v[%s] && v[%s]; })(JSON.parse(sessionStorage.getItem('pm:vivas') || '{}')) && __api.some(function(x){ return /latitude=[^&]*,/.test(decodeURIComponent(x[0])); })" % (json.dumps(NAZARE), json.dumps(MATOSINHOS)), 15)
        t = {x[0]: x[1] for x in c.js("[].map.call(document.querySelectorAll('.fav'), function(b){ return [b.dataset.id, +b.querySelector('.pas').textContent]; })")}
        clicar(c, '.fav[data-id="%s"]' % NAZARE)
        n = cartao(c, NAZARE)['nota']
        falharam = [x for x in c.js('__api') if x[1] != 200]
        if falharam:
            semMedida('a Open-Meteo deixou de responder a meio: %s' % falharam[:2])
        else:
            ver(juntas and len(t) == 3 and n is not None and t.get(NAZARE) == n, 'um pedido só traz as praias guardadas %s, com a nota que o cartão diz (%s)' % (sorted(t.values()), n),
                'nas guardadas as notas são %s, e o cartão da Nazaré diz %s; os pedidos foram %s' % (t, n, [re.sub(r'&(?:hourly|daily|timezone).*', '', _up.unquote(x[0])) for x in c.js('__api')]))

        # NINGUÉM GUARDA A PREVISÃO sem dizer que é guardada, e não se fala com mais ninguém.
        x = c.js(_CACHES)
        fora = c.js("performance.getEntriesByType('resource').map(function(r){ return new URL(r.name).hostname; }).filter(function(h, i, a){ return h !== location.hostname && a.indexOf(h) === i; })")
        ver(x['activo'] and x['urls'] and not [u for u in x['urls'] if 'open-meteo' in u] and set(fora) <= {'api.open-meteo.com', 'marine-api.open-meteo.com'}, 'o service worker deixa-a passar sem a guardar, e não se fala com mais ninguém', 'o service worker guardou %s; a página falou com %s'
            % ([u for u in x['urls'] if 'open-meteo' in u][:2], fora))
    finally:
        s.shutdown()
        s.server_close()




# ------------------------------------------------------------------ correr
def verificar_producao():
    """O que só se mede no ar, depois de publicar (corre-se à mão):
    python3 -c "import sys; sys.path.insert(0, '_source'); import verificar; verificar.verificar_producao()" """
    import urllib.error, urllib.request

    def codigo(caminho):
        # com o nome que o urllib se dá («Python-urllib»), a Cloudflare responde 403 a tudo
        pedido = urllib.request.Request('https://praiometro.pt' + caminho, method='HEAD', headers={'User-Agent': 'Mozilla/5.0 (verificar.py)'})
        try:
            return urllib.request.urlopen(pedido, timeout=15).status
        except urllib.error.HTTPError as e:
            return e.code
    for caminho, certo in [(x, 404) for x in ('/MODELO.md', '/MONETIZACAO.md', '/README.md', '/LICENSE', '/_source/verificar.py',
                                              '/_headers', '/nao-existe-xpto')] \
            + [(x, 200) for x in ('/', '/mapa/', '/praia-do-furadouro/', '/robots.txt', '/sitemap.xml', '/notas.json', '/mosaicos/0/0/0.pbf')]:
        r = codigo(caminho)
        print('  %-24s %s %s' % (caminho, r, '✓' if r == certo else '✗ TINHA DE DAR %d' % certo))


_resumido = []


def _resumo():
    """Sai sempre, por qualquer dos caminhos por onde a corrida acabe."""
    if _resumido:
        return
    _resumido.append(1)
    print('\n' + '=' * 54)
    print('FALHAS: %d' % len(falhas))
    for f in falhas:
        print('  - ' + f)
    if naoMedido:
        print('NÃO MEDIDO: %d' % len(naoMedido))
        for f in naoMedido:
            print('  · ' + f[:300])
    print('=' * 54, flush=True)


def por_refazer():
    """Os ficheiros que mudaram depois de o _site/ ser montado. Há secções a medir
    um e outras o outro: desencontrados, media-se um site que não existe."""
    pares = [(os.path.join(RAIZ, os.path.relpath(p, SITE), f), os.path.join(p, f)) for p, _, fs in os.walk(SITE) for f in fs]
    pares += [(os.path.join(p, f), os.path.join(SITE, 'index.html')) for p, _, fs in os.walk(os.path.join(RAIZ, '_build')) for f in fs if f.endswith('.js')]
    return sorted(os.path.relpath(f, RAIZ) for f, copia in pares if os.path.exists(f) and os.path.getmtime(f) > os.path.getmtime(copia))


def correr():
    """Corre as secções pela ordem do ficheiro e devolve o código de saída."""
    nomes = [n for n, _, _ in _SECCOES]
    pedidas = [x for x in re.split(r'[\s,]+', os.environ.get('SECCOES', '')) if x]
    fora = [x for x in pedidas if x not in nomes]
    if fora:        # uma gralha não pode passar por «está tudo bem»
        print('Não há a secção %s. Há estas: %s' % (', '.join(fora), ' '.join(nomes)))
        return 2
    velhos = por_refazer()
    if velhos or not os.path.isdir(SITE):
        print('O _site/ %s: corre primeiro `node _build/gerar.js`.' % ('é de antes de mudar %s' % ', '.join(velhos[:4]) if velhos else 'não existe'))
        return 2
    atexit.register(_resumo)
    t0 = time.time()
    for nome, titulo, f in _SECCOES:
        if pedidas and nome not in pedidas:
            continue
        print('\n== %s. %s ==' % (nome, titulo), flush=True)
        t = time.time()
        try:
            f()
        except Saltar:
            pass
        except Exception:
            # Uma secção que rebenta conta como falha, e não leva as outras.
            erro('a secção %s rebentou: %s' % (nome, traceback.format_exc().strip()[-900:]))
        finally:
            for c in list(_abertos):
                fechar(c)
            Pedido.notas = Pedido.recusar = None
            Pedido.presos = {}
        print('  (%.0f s)' % (time.time() - t), flush=True)
    print('\nAo todo: %.0f s' % (time.time() - t0))
    if por_refazer():
        print('ATENÇÃO, o site mudou a meio da corrida (%s): repete-a.' % ', '.join(por_refazer()[:4]))
    _resumo()
    return 1 if falhas else 2 if naoMedido else 0


if __name__ == '__main__':
    sys.exit(correr())
