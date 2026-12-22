/* O MAPA DE PORTUGAL no site: o motor (MapLibre) com o desenho do
   assets/mapa/estilo.js e as praias pintadas com a nota do dia.
   =============================================================
   Só se carrega quando há um mapa à vista (≈ 415 KB comprimidos): no computador,
   depois do cartão; no telemóvel, ao abrir o Mapa. Quem decide o que se mostra é
   o app.js — aqui só se desenha, se mexe e se diz onde tocaram.

   A PRAIA ESCOLHIDA é HTML por cima do mapa, e não um desenho do motor: é um
   botão a sério, com o nome e a nota, que se alcança com o teclado. */
(function () {
  'use strict';

  var PASTA = '/assets/mapa/';
  var MOTOR = PASTA + 'maplibre-gl-6.23.1.mjs', TRABALHADOR = PASTA + 'maplibre-gl-6.23.1-worker.mjs';
  var E = window.EstiloMapa;
  var motor = null, ficheiros = null, falhas = 0;

  function ler(nome) {
    return fetch(PASTA + nome).then(function (r) { if (!r.ok) throw new Error(nome); return r.json(); });
  }

  function carregar() {
    if (!motor) {
      /* O browser fixa a falha de um import() até a página fechar: para tentar
         outra vez, só com outro endereço. */
      motor = import(MOTOR + (falhas ? '?' + falhas : '')).then(function (m) {
        m.setWorkerUrl(new URL(TRABALHADOR, location.href).href);
        return m;
      });
      motor.catch(function () { motor = null; falhas++; });
    }
    if (!ficheiros) {
      ficheiros = Promise.all([ler('espanha.json'), ler('terras.json')]);
      ficheiros.catch(function () { ficheiros = null; });
    }
    /* As letras do mapa são desenhadas pelo browser com a Onest da página: o
       motor tira o peso do NOME da família, e por isso há duas (estilo.css). */
    var letras = document.fonts ? Promise.all([
      document.fonts.load('900 14px "Onest Bold"', 'Praia 0123'), document.fonts.load('500 14px "Onest Medium"', 'Évora')
    ]).catch(function () { }) : null;
    return Promise.all([motor, ficheiros, letras]);
  }

  function pastilha(cor, aro) {
    var P = window.EstiloMapa.PASTILHA, r = P.opcoes.pixelRatio, c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = P.largura * r; c.height = P.altura * r;
    window.EstiloMapa.pastilha(x, cor, aro);
    return [x.getImageData(0, 0, c.width, c.height), P.opcoes];
  }

  function abrir(alvo, o) {
    return carregar().then(function (tudo) {
      var ML = tudo[0], espanha = tudo[1][0], terras = tudo[1][1];
      var escuro = !!o.escuro, tipo = o.tipo || 'mar', nota = o.nota || function () { return null; };
      var margens = o.margens || { top: 24, right: 24, bottom: 24, left: 24 };
      var vistaDeCasa = o.vista || 'continente';
      var pronto = false;

      function estilo() {
        return E.estilo({ escuro: escuro, mosaicos: new URL(o.mosaicos || '/mosaicos/', location.href).href,
                          espanha: espanha, terras: terras, tipo: tipo, letra: { forte: 'Onest Bold', media: 'Onest Medium' } });
      }
      var mapa = new ML.Map({
        container: alvo, style: estilo(),
        bounds: o.centro ? undefined : E.VISTAS[vistaDeCasa], fitBoundsOptions: { padding: margens },
        center: o.centro, zoom: o.zoom,
        minZoom: 4.4, maxZoom: 16, maxBounds: [[-37, 29], [1, 47]],
        dragRotate: false, pitchWithRotate: false, touchPitch: false, rollEnabled: false,
        attributionControl: false, fadeDuration: 160, interactive: o.interativo !== false,
        cancelPendingTileRequestsWhileZooming: true,
        locale: { 'Map.Title': 'Mapa das praias de Portugal' }
      });
      if (mapa.touchZoomRotate) mapa.touchZoomRotate.disableRotation();
      if (mapa.keyboard) mapa.keyboard.disableRotation();

      function dados() { return E.praiasGeo(o.praias, nota, window.Notas.corDe, tipo); }
      function vestir() {
        var t = escuro ? E.TEMAS.escuro : E.TEMAS.claro;
        ['verde', 'amarelo', 'vermelho', 'sem'].forEach(function (k) {
          var p = pastilha(k === 'sem' ? t.vazio : t[k], t.aro);
          if (!mapa.hasImage('pastilha-' + k)) mapa.addImage('pastilha-' + k, p[0], p[1]);
        });
        ['icon-opacity', 'text-opacity'].forEach(function (k) {
          mapa.setPaintProperty('pastilhas', k, ['case', ['boolean', ['feature-state', 'etiqueta'], false], 0, 1]);
        });
        tapadas = []; tapar();
        mapa.getSource('praias').setData(dados());
      }
      mapa.on('style.load', vestir);
      /* Com a terra dos mosaicos no ecrã, o contorno leve sai: ao perto não bate
         certo com a costa. Sem rede nunca sai, e o país continua à vista. */
      mapa.on('idle', function () {
        if (mapa.getLayer('contorno') && mapa.querySourceFeatures('base', { sourceLayer: 'earth' }).length) mapa.removeLayer('contorno');
      });

      /* ------------------------------------------------ onde tocaram */
      /* Primeiro a pastilha debaixo do dedo; se não houver, o ponto mais perto
         num raio de 22 px — um dedo não acerta em 5. */
      function praiaEm(p) {
        var c = mapa.queryRenderedFeatures([[p.x - 3, p.y - 3], [p.x + 3, p.y + 3]], { layers: ['pastilhas'] })[0];
        if (c) return c.properties.i;
        var R = 22, melhor = null, d = R * R;
        mapa.queryRenderedFeatures([[p.x - R, p.y - R], [p.x + R, p.y + R]], { layers: ['pontos'] }).forEach(function (f) {
          var q = mapa.project(f.geometry.coordinates), e = (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y);
          if (e < d) { d = e; melhor = f.properties.i; }
        });
        return melhor;
      }
      mapa.on('click', function (ev) {
        var i = praiaEm(ev.point);
        if (i != null) { if (o.aoTocar) o.aoTocar(i); }
        else if (o.aoTocarFora) o.aoTocarFora();
      });
      var porCima = null;
      if (matchMedia('(hover: hover)').matches) {
        mapa.on('mousemove', function (ev) {
          var f = mapa.queryRenderedFeatures([[ev.point.x - 5, ev.point.y - 5], [ev.point.x + 5, ev.point.y + 5]], { layers: ['pastilhas', 'pontos'] })[0];
          var i = f ? f.properties.i : null;
          if (i === porCima) return;
          porCima = i;
          mapa.getCanvas().style.cursor = i == null ? '' : 'pointer';
          etiqueta('sobre', i);
        });
        mapa.on('mouseout', function () { porCima = null; etiqueta('sobre', null); });
      }

      /* ------------------------------------------- a etiqueta com nome */
      /* Duas: a da praia escolhida, que fica, e a de por onde passa o rato. */
      var etiquetas = {}, escolhida = null, tapadas = [];
      /* A praia com etiqueta não mostra a pastilha: a nota já lá está. Fica o
         ponto, para onde a etiqueta aponta. */
      function tapar() {
        function por(sim) { return function (i) { mapa.setFeatureState({ source: 'praias', id: i }, { etiqueta: sim }); }; }
        if (!mapa.getSource('praias')) return;
        tapadas.forEach(por(false));
        tapadas = [etiquetas.escolhida, etiquetas.sobre].filter(Boolean).map(function (a) { return a.i; });
        tapadas.forEach(por(true));
        darLugar();
      }
      /* E as vizinhas que lhe ficavam por baixo também não. */
      function darLugar() {
        var l = mapa.getSource('lugar');
        if (l) l.setData(E.lugarGeo([etiquetas.escolhida, etiquetas.sobre].filter(Boolean).map(function (a) {
          var p = o.praias[a.i];
          return { la: p.la, lo: p.lo, w: a.w, h: a.h, dx: a.dx };
        })));
      }
      function etiqueta(qual, i) { mudarEtiqueta(qual, i); tapar(); }
      function mudarEtiqueta(qual, i) {
        var a = etiquetas[qual];
        if (a) { a.marca.remove(); etiquetas[qual] = null; }
        if (i == null || (qual === 'sobre' && i === escolhida)) return;
        var p = o.praias[i], n = nota(i), cor = window.Notas.corDe(n);
        var deToque = qual === 'escolhida' && o.interativo !== false;
        var b = document.createElement(deToque ? 'button' : 'div');
        b.className = 'etiqueta etiqueta--' + (cor || 'sem') + (qual === 'sobre' ? ' etiqueta--sobre' : '');
        if (deToque) { b.type = 'button'; b.setAttribute('aria-label', p.n + (n == null ? '' : ', nota ' + n) + '. Abrir'); }
        else b.setAttribute('aria-hidden', 'true');
        b.innerHTML = '<span class="etiqueta__nome"></span>' + (n == null ? '' : '<b class="pas pas--' + cor + '">' + n + '</b>') +
          (deToque ? '<svg class="etiqueta__abre" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5.5 6.5 6.5L9 18.5"/></svg>' : '');
        b.firstChild.textContent = p.n;
        if (deToque) b.addEventListener('click', function (ev) { ev.stopPropagation(); if (o.aoAbrir) o.aoAbrir(i); });
        a = etiquetas[qual] = { i: i, b: b, dx: 0, marca: new ML.Marker({ element: b, anchor: 'bottom', offset: [0, -9], subpixelPositioning: true })
          .setLngLat([p.lo, p.la]).addTo(mapa) };
        a.w = a.inteira = b.offsetWidth; a.h = b.offsetHeight;
        encostar(a);
      }
      /* Num telemóvel estreito, ao lado das caixas das ilhas, um nome comprido não
         cabe: fica o nome curto («Ilha de Tavira»), e só depois as reticências. */
      function apertar(a, cabe) {
        var nome = a.b.firstChild, inteiro = o.praias[a.i].n;
        a.cabe = cabe;
        a.b.style.maxWidth = '';
        nome.textContent = inteiro;
        a.w = a.inteira;
        if (a.w <= cabe) return;
        if (o.curto) { nome.textContent = o.curto(inteiro); a.w = a.b.offsetWidth; }
        if (a.w > cabe) { a.w = cabe; a.b.style.maxWidth = cabe + 'px'; }
      }
      /* Uma praia ao canto não pode ter o nome cortado pela borda do mapa, nem por
         baixo das caixas das ilhas: a etiqueta chega-se para o lado e a ponta fica
         onde está a praia. */
      function encostar(a) {
        var p = o.praias[a.i], q = mapa.project([p.lo, p.la]), baixo = q.y - 9, cima = baixo - a.h;
        var esq = 8, dir = mapa.getContainer().clientWidth - 8;
        (o.tapado ? o.tapado() : []).forEach(function (r) {
          if (q.x > r.left && baixo > r.top && cima < r.bottom) esq = Math.max(esq, r.right + 8);
        });
        var cabe = Math.max(120, Math.floor(dir - esq)), antes = a.w;
        if (cabe !== a.cabe) apertar(a, cabe);
        var meia = a.w / 2;
        var dx = q.x - meia < esq ? esq - (q.x - meia) : q.x + meia > dir ? dir - (q.x + meia) : 0;
        dx = Math.round(Math.max(24 - meia, Math.min(meia - 24, dx)));
        if (dx === a.dx && a.w === antes) return;
        a.dx = dx;
        a.marca.setOffset([dx, -9]);
        a.b.style.setProperty('--ponta', -dx + 'px');
        darLugar();
      }
      mapa.on('move', function () {
        if (etiquetas.escolhida) encostar(etiquetas.escolhida);
        if (etiquetas.sobre) encostar(etiquetas.sobre);
      });

      /* ------------------------------------------------ o que se vê */
      /* O meio do que está destapado, em relação ao meio do mapa. Vai no `offset`
         e não no `padding`: o padding de um voo fica no mapa e somava-se ao do
         enquadramento seguinte (Portugal aparecia pela metade). */
      function meio() { return [(margens.left - margens.right) / 2, (margens.top - margens.bottom) / 2]; }
      function visiveis() {
        var c = mapa.getContainer(), W = c.clientWidth, H = c.clientHeight, r = [];
        for (var i = 0; i < o.praias.length; i++) {
          var p = o.praias[i];
          if ((p.m ? 'mar' : 'rio') !== tipo) continue;
          var q = mapa.project([p.lo, p.la]);
          if (q.x > 4 && q.y > 4 && q.x < W - 4 && q.y < H - 4) r.push(i);
        }
        return r;
      }
      function emCasa() {
        /* «em casa» = o continente cabe inteiro no ecrã, mais ou menos */
        var b = mapa.getBounds(), v = E.VISTAS.continente;
        return b.getWest() < v[0][0] + .9 && b.getEast() > v[1][0] - .9 && b.getSouth() < v[0][1] + .7 && b.getNorth() > v[1][1] - .7;
      }
      function zona() {
        var c = mapa.getCenter();
        return c.lng < -20.5 ? 'acores' : c.lng < -13 ? 'madeira' : 'continente';
      }
      /* Essa zona cabe inteira no ecrã? Os Açores e a Madeira têm tamanhos muito
         diferentes, e por isso não se pergunta pelo zoom. */
      function inteira(z) {
        var b = mapa.getBounds(), v = E.VISTAS[z], x = (v[1][0] - v[0][0]) * .06, y = (v[1][1] - v[0][1]) * .06;
        return b.getWest() < v[0][0] + x && b.getEast() > v[1][0] - x && b.getSouth() < v[0][1] + y && b.getNorth() > v[1][1] - y;
      }
      var quieto = null;
      function avisar() {
        clearTimeout(quieto);
        quieto = setTimeout(function () { if (o.aoMexer) o.aoMexer({ casa: emCasa(), zona: zona(), zoom: mapa.getZoom() }); }, 60);
      }
      mapa.on('moveend', avisar);
      /* Abre-se com o país à vista, e quem está de fora já o sabe: dizer-lho no
         primeiro movimento escondia o «‹ Portugal» acabado de aparecer. */
      var eraCasa = !o.centro;
      mapa.on('move', function () {
        var c = emCasa();
        if (c !== eraCasa) { eraCasa = c; if (o.aoSair) o.aoSair(c); }
      });

      function naVista(i, folga) {
        var p = o.praias[i], q = mapa.project([p.lo, p.la]), c = mapa.getContainer(), m = margens, f = folga == null ? 34 : folga;
        return q.x > m.left + f && q.x < c.clientWidth - m.right - f && q.y > m.top + f && q.y < c.clientHeight - m.bottom - f;
      }

      var ctrl = {
        mapa: mapa,
        pintar: function (n, novoTipo) {
          if (n) nota = n;
          if (novoTipo && novoTipo !== tipo) {
            tipo = novoTipo;
            if (mapa.getSource('cidades')) mapa.getSource('cidades').setData(E.cidadesGeo(tipo));
          }
          if (mapa.getSource('praias')) mapa.getSource('praias').setData(dados());
          if (escolhida != null) etiqueta('escolhida', escolhida);
        },
        escolher: function (i) { escolhida = i; etiqueta('escolhida', i); etiqueta('sobre', null); },
        destacar: function (i) { etiqueta('sobre', i); },
        naVista: naVista,
        visiveis: visiveis,
        zona: zona,
        inteira: inteira,
        emCasa: emCasa,
        irPara: function (i, z) {
          var p = o.praias[i];
          mapa.flyTo({ center: [p.lo, p.la], zoom: z || Math.max(9.6, Math.min(mapa.getZoom(), 12.5)), offset: meio(), speed: 1.5, curve: 1.35 });
        },
        saltar: function (la, lo, z) { mapa.jumpTo({ center: [lo, la], zoom: z }); },
        irAPonto: function (la, lo, z) { mapa.flyTo({ center: [lo, la], zoom: z || 10, offset: meio(), speed: 1.5, curve: 1.35 }); },
        irACaixa: function (cx, maxZoom) { mapa.fitBounds(cx, { padding: margens, maxZoom: maxZoom || 12, speed: 1.5, curve: 1.35 }); },
        irAVista: function (v, ja) { mapa.fitBounds(E.VISTAS[v], { padding: margens, speed: 1.6, curve: 1.3, animate: !ja }); },
        zoom: function (d) { mapa.easeTo({ zoom: mapa.getZoom() + d, duration: 220 }); },
        margens: function (m) { margens = m; },
        tema: function (e) { if (e === escuro) return; escuro = e; mapa.setStyle(estilo(), { diff: false }); },
        medir: function () { mapa.resize(); },
        aqui: function (la, lo) {
          if (etiquetas.aqui) etiquetas.aqui.marca.remove();
          var d = document.createElement('div'); d.className = 'aqui'; d.setAttribute('aria-hidden', 'true');
          etiquetas.aqui = { marca: new ML.Marker({ element: d }).setLngLat([lo, la]).addTo(mapa) };
        },
        fechar: function () { clearTimeout(quieto); mapa.remove(); }
      };
      return new Promise(function (ok, mal) {
        /* Espera-se um pouco por tudo, para o mapa aparecer de uma vez. Com pouca
           rede não se espera mais: mostra-se o país, e o resto vai chegando. O
           mapa pequeno espera sempre: ao perto, o contorno leve não serve. */
        function abriu() { if (!pronto) { pronto = true; avisar(); ok(ctrl); } }
        mapa.once('load', abriu);
        if (o.interativo !== false) mapa.once('style.load', function () { setTimeout(abriu, 600); });
        /* Um erro antes de abrir é não haver mapa (sem WebGL, sem rede). Depois,
           um mosaico que falha não é assunto de ninguém. */
        mapa.on('error', function (ev) { if (!pronto && !(ev && ev.sourceId)) mal(ev && ev.error || new Error('mapa')); });
      });
    });
  }

  /* O país em contorno, para se ver enquanto o motor não chega. As contas são as
     do enquadramento dele: o mapa aparece-lhe por cima sem nada saltar. */
  function esboco(W, H, m) {
    var D = window.Desenho, v = E.VISTAS.continente, o = v[0][0], s = D.norte(v[0][1]), l = v[1][0], n = D.norte(v[1][1]);
    var e = Math.min((W - m.left - m.right) / (l - o), (H - m.top - m.bottom) / (n - s));
    var x0 = (W + m.left - m.right - (o + l) * e) / 2, y0 = (H + m.top - m.bottom + (s + n) * e) / 2;
    x0 += Math.max(0, W - x0 - e);     /* o mapa não passa para lá do meridiano 1° leste (maxBounds) */
    return '<svg width="' + W + '" height="' + H + '" aria-hidden="true" focusable="false"><path class="desenho__terra" d="' + D.esboco(x0, y0, e) + '"/></svg>';
  }

  /* Há WebGL? Pergunta-se antes de descarregar o motor. */
  function possivel() {
    try {
      var c = document.createElement('canvas');
      return !!(window.WebGL2RenderingContext && c.getContext('webgl2'));
    } catch (e) { return false; }
  }

  window.Mapa = { abrir: abrir, possivel: possivel, esboco: esboco };
})();
