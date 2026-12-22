/* O DESENHO DO MAPA DE PORTUGAL, igual no site e na app.
   =============================================================
   É um estilo da MapLibre (o motor do mapa, livre) escrito uma vez: o site
   lê-o em window.EstiloMapa e a app com require(). Os mosaicos são nossos —
   tirados do OpenStreetMap (Protomaps) só com o que faz falta a quem procura
   uma praia: a terra, a água, a areia, as estradas e os nomes. Quem abre o
   mapa não fala com servidor nenhum de fora.

   As regras do desenho:
   · o mar e a terra são calmos; quem tem cor são as praias;
   · o dourado é só o «dia de praia» (a areia das praias é mais pálida);
   · Espanha apaga-se: está lá a costa, sem nomes. */
(function (raiz) {
  'use strict';

  /* A água de dentro (rias, rios, albufeiras) tem o MESMO tom do mar: com um tom
     próprio via-se uma linha direita na barra do Tejo, onde uma acaba e a outra começa. */
  var TEMAS = {
    claro: {
      mar: '#cfe3ee', brilho: '#eef7fb', terra: '#fbfaf7', mata: '#eff3ea', cidade: '#f1f0ed', areia: '#f3dfae',
      agua: '#cfe3ee', via: '#e2e0db', viaMenor: '#ebeae6', fronteira: '#a9b9c4', nome: '#5b6c78', halo: '#fbfaf7',
      verde: '#ffb000', amarelo: '#e6cb90', vermelho: '#a9b8c5', vazio: '#fbfaf7', aro: '#ffffff', numero: '#0e1b24'
    },
    escuro: {
      mar: '#071c29', brilho: '#12384c', terra: '#132f3e', mata: '#15333d', cidade: '#183746', areia: '#57492a',
      agua: '#071c29', via: '#23424f', viaMenor: '#1b3946', fronteira: '#3d5c6d', nome: '#9fb6c5', halo: '#132f3e',
      verde: '#ffb000', amarelo: '#d0b67e', vermelho: '#7d93a5', vazio: '#132f3e', aro: '#0a1f2c', numero: '#0b1a24'
    }
  };

  /* Os nomes do país inteiro, à mão. Os da costa fogem das pastilhas: ficam do
     lado de terra com as praias de mar, e do lado do mar com as de rio. De perto
     entram os dos mosaicos. */
  var CIDADES = [   /* por ordem de quem fica com o lugar */
    ['Lisboa', -9.13, 38.74, 'left', 'bottom'], ['Porto', -8.62, 41.15, 'left'], ['Faro', -7.93, 37.03, 'bottom'],
    ['Aveiro', -8.65, 40.64, 'left'], ['Figueira da Foz', -8.86, 40.15, 'left'], ['Sines', -8.87, 37.956, 'left'],
    ['Viana do Castelo', -8.834, 41.694, 'left'], ['Bragança', -6.70, 41.806, 'right'], ['Viseu', -7.91, 40.657, 'center'],
    ['Castelo Branco', -7.49, 39.823, 'center'], ['Évora', -7.91, 38.571, 'center'], ['Beja', -7.863, 38.015, 'center']
  ];
  var DO_MAR = { left: 'right', bottom: 'top' };
  function cidadesGeo(tipo) {
    return { type: 'FeatureCollection', features: CIDADES.map(function (c, k) {
      return { type: 'Feature', properties: { nome: c[0], ordem: k, lado: tipo === 'rio' && DO_MAR[c[3]] || c[3], perto: tipo === 'rio' && DO_MAR[c[3]] || c[4] || c[3] }, geometry: { type: 'Point', coordinates: [c[1], c[2]] } };
    }) };
  }

  /* [oeste, sul], [leste, norte] */
  var VISTAS = {
    continente: [[-9.62, 36.93], [-6.17, 42.17]],
    acores: [[-31.38, 36.86], [-24.92, 39.80]],
    madeira: [[-17.33, 32.55], [-16.22, 33.16]]
  };

  function lin(e) { return ['interpolate', ['linear'], ['zoom']].concat(e); }
  function exp(b, e) { return ['interpolate', ['exponential', b], ['zoom']].concat(e); }
  function porCor(v, a, x, s) { return ['match', ['get', 'c'], 'verde', v, 'amarelo', a, 'vermelho', x, s]; }
  var DE_PERTO = 11.6;   /* a partir daqui a pastilha leva o nome da praia */

  /* A pastilha: uma cápsula com aro e sombra. O site desenha-a numa tela e o
     _build/pastilhas.mjs no ficheiro da app. O motor só a estica, pelo meio,
     quando leva o nome: mais estreita do que isto, a sombra somava-se na junta
     e via-se um risco. */
  var PASTILHA = { largura: 40, altura: 32, opcoes: { pixelRatio: 3, stretchX: [[57, 63]], content: [36, 0, 84, 96] } };
  function pastilha(x, cor, aro) {
    x.scale(3, 3);
    x.shadowColor = 'rgba(6,30,46,.32)'; x.shadowBlur = 3.6 * 3; x.shadowOffsetY = 1.2 * 3;
    x.fillStyle = aro; x.beginPath(); x.roundRect(4, 3, 32, 24, 12); x.fill();
    x.shadowColor = 'transparent';
    x.fillStyle = cor; x.beginPath(); x.roundRect(6, 5, 28, 20, 10); x.fill();
  }

  /* `o`: { escuro, mosaicos (endereço com a barra do fim), espanha (endereço
     ou GeoJSON), terras (o terras.json), tipo ('mar' ou 'rio'), letra: { forte,
     media } } e, só na app, glyphs, sprite (as letras e as pastilhas em
     ficheiro) e praias (o GeoJSON com que abre) */
  function estilo(o) {
    var t = o.escuro ? TEMAS.escuro : TEMAS.claro, L = o.letra;
    var terras = o.terras || [];
    var tipo = function () { return ['==', ['geometry-type'], 'Polygon']; };
    var s = {
      version: 8,
      sources: {
        base: { type: 'vector', tiles: [o.mosaicos + '{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 13, bounds: [-32.5, 31.5, 3, 47] },
        contorno: { type: 'geojson', data: raiz.Desenho ? raiz.Desenho.terra() : { type: 'FeatureCollection', features: [] } },
        espanha: { type: 'geojson', data: o.espanha },
        terras: { type: 'geojson', data: { type: 'FeatureCollection', features: terras.map(function (x) {
          return { type: 'Feature', geometry: { type: 'Point', coordinates: [x[1], x[2]] }, properties: { nome: x[0], lado: x[3], mar: x[4], peso: x[5] } }; }) } },
        cidades: { type: 'geojson', data: cidadesGeo(o.tipo) },
        praias: { type: 'geojson', data: o.praias || { type: 'FeatureCollection', features: [] } },
        lugar: { type: 'geojson', data: lugarGeo([]) }
      },
      layers: [
        { id: 'mar', type: 'background', paint: { 'background-color': t.mar } }
      ].concat([[13, .2], [8, .3], [4, .45]].map(function (b, k) {
        /* o brilho da água baixa junto à costa; de perto desvanece, que aí já há areia */
        return { id: 'brilho-' + k, type: 'line', source: 'base', 'source-layer': 'earth', maxzoom: 10.5,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': t.brilho, 'line-width': exp(1.4, [5, b[0], 10, b[0] * 3]), 'line-blur': lin([5, 2, 10, 6]),
                   'line-opacity': lin([8, b[1], 10.3, 0]) } };
      })).concat([
        /* o contorno leve, só até haver mosaicos (quem o tira é o mapa.js) */
        { id: 'contorno', type: 'fill', source: 'contorno', paint: { 'fill-color': t.terra } },
        { id: 'terra', type: 'fill', source: 'base', 'source-layer': 'earth', paint: { 'fill-color': t.terra } },
        { id: 'mata', type: 'fill', source: 'base', 'source-layer': 'landuse', minzoom: 7,
          filter: ['in', ['get', 'kind'], ['literal', ['forest', 'wood', 'park']]],
          paint: { 'fill-color': t.mata, 'fill-opacity': lin([7.5, 0, 9.5, 1]) } },
        { id: 'cidade', type: 'fill', source: 'base', 'source-layer': 'landuse', minzoom: 7,
          filter: ['in', ['get', 'kind'], ['literal', ['residential', 'industrial', 'commercial']]],
          paint: { 'fill-color': t.cidade, 'fill-opacity': lin([7.5, 0, 9.5, 1]) } },
        { id: 'areia', type: 'fill', source: 'base', 'source-layer': 'landuse', minzoom: 9,
          filter: ['in', ['get', 'kind'], ['literal', ['beach', 'sand']]], paint: { 'fill-color': t.areia } },
        { id: 'agua', type: 'fill', source: 'base', 'source-layer': 'water', filter: tipo(),
          /* com o país inteiro à vista só há mar: as albufeiras entram ao aproximar */
          paint: { 'fill-color': t.agua, 'fill-opacity': lin([6.7, ['match', ['get', 'kind'], 'ocean', 1, 0], 7.7, 1]) } },
        { id: 'rio', type: 'line', source: 'base', 'source-layer': 'water', minzoom: 7.5, filter: ['==', ['geometry-type'], 'LineString'],
          paint: { 'line-color': t.agua, 'line-width': lin([7.5, .5, 13, 2.2]) } },
        { id: 'via-menor', type: 'line', source: 'base', 'source-layer': 'roads', minzoom: 12, filter: ['==', ['get', 'kind'], 'minor_road'],
          layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': t.viaMenor, 'line-width': exp(1.5, [12, .5, 16, 6]) } },
        { id: 'via', type: 'line', source: 'base', 'source-layer': 'roads', minzoom: 8, filter: ['==', ['get', 'kind'], 'major_road'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': t.via, 'line-width': exp(1.5, [8, .4, 11, 1.3, 16, 9]), 'line-opacity': lin([8, 0, 9.5, 1]) } },
        { id: 'autoestrada', type: 'line', source: 'base', 'source-layer': 'roads', minzoom: 7, filter: ['==', ['get', 'kind'], 'highway'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': t.via, 'line-width': exp(1.5, [7, .6, 11, 2, 16, 12]), 'line-opacity': lin([7, 0, 8.4, 1]) } },
        { id: 'espanha', type: 'fill', source: 'espanha', paint: { 'fill-color': t.mar, 'fill-opacity': .66, 'fill-antialias': false } },
        { id: 'fronteira', type: 'line', source: 'base', 'source-layer': 'boundaries',
          paint: { 'line-color': t.fronteira, 'line-width': lin([5, .6, 10, 1.3]), 'line-dasharray': [3, 2.2] } },

        /* As praias todas, em pontos da cor do dia. Sem nota, um ponto oco: a
           falta de nota nunca se pode confundir com «Hoje não». O tamanho
           também muda com o veredicto, para quem não distingue as cores. */
        { id: 'pontos', type: 'circle', source: 'praias', layout: { 'circle-sort-key': ['get', 'ordem'] },
          paint: { 'circle-color': porCor(t.verde, t.amarelo, t.vermelho, t.vazio),
                   'circle-radius': lin([5.5, porCor(2.7, 2.4, 1.9, 1.7), 8, porCor(4.5, 4, 3, 2.6), 12, porCor(7, 6.5, 5.5, 5)]),
                   'circle-stroke-color': porCor(t.aro, t.aro, t.aro, t.vermelho),
                   'circle-stroke-width': lin([5.5, porCor(.5, .5, .4, .8), 8, 1.2, 12, 2]) } },
        { id: 'cidades', type: 'symbol', source: 'cidades', maxzoom: 7.6,
          layout: { 'text-field': ['get', 'nome'], 'text-font': [L.media], 'text-size': lin([5, 11, 7, 13]),
                    /* Os da costa afastam-se dela o que for preciso para não tocarem nas
                       pastilhas. O motor da app só guarda um desvio por canto: vão três
                       cantos, com o desvio a pôr o nome à mesma altura. De perto já se vê
                       a que margem pertencem, e o nome não se pode afastar da terra. */
                    'text-variable-anchor-offset': ['step', ['zoom'], ['match', ['get', 'lado'],
                      'left', ['literal', ['left', [2.6, 0], 'bottom-left', [3.4, .64], 'top-left', [4.2, -.64]]],
                      'bottom', ['literal', ['bottom', [0, -1.9], 'bottom-left', [-1.2, -2.5], 'bottom-right', [1.2, -3.1]]],
                      'right', ['literal', ['right', [0, 0], 'bottom-right', [-.8, .64], 'top-right', [-1.6, -.64]]],
                      'top', ['literal', ['top', [0, 0], 'top-left', [-1.2, .8]]],
                      ['literal', ['center', [0, 0]]]], 7, ['match', ['get', 'perto'],
                      'left', ['literal', ['left', [2.4, 0], 'bottom-left', [1.6, -.9], 'top-left', [1.6, .9]]],
                      'bottom', ['literal', ['bottom', [0, -1.6], 'bottom-right', [0, -1.6], 'bottom-left', [0, -1.6]]],
                      'right', ['literal', ['right', [-.6, 0], 'bottom-right', [-.4, -.6], 'top-right', [-.4, .6]]],
                      'top', ['literal', ['top', [0, .6]]],
                      ['literal', ['center', [0, 0]]]]],
                    'text-justify': 'auto', 'symbol-sort-key': ['get', 'ordem'], 'text-max-width': 6, 'text-padding': 4 },
          paint: { 'text-color': t.nome, 'text-halo-color': t.halo, 'text-halo-width': 1.4 } },
        { id: 'nomes', type: 'symbol', source: 'base', 'source-layer': 'places', minzoom: 7.6,
          filter: ['all', ['>=', ['get', 'population_rank'], ['step', ['zoom'], 9, 9, 8, 10, 7, 11, 6, 12, 4, 13, 0]],
                   ['!', ['in', ['get', 'name'], ['literal', terras.map(function (x) { return x[0]; })]]]],
          layout: { 'text-field': ['get', 'name'], 'text-font': [L.media], 'text-size': lin([7.6, 11.5, 11, 13, 14, 15]),
                    'text-variable-anchor': ['center', 'bottom', 'right', 'left', 'top'], 'text-radial-offset': 1.5, 'text-justify': 'auto',
                    'text-padding': 8, 'symbol-sort-key': ['-', 0, ['get', 'population_rank']], 'text-max-width': 7 },
          paint: { 'text-color': t.nome, 'text-halo-color': t.halo, 'text-halo-width': 1.4,
                   'text-opacity': ['case', ['boolean', ['get', 'fora'], false], 0, 1] } },
        /* As pastilhas: a nota e, de perto, também o nome. Quando duas se tocam
           fica a melhor (symbol-sort-key), e a outra continua em ponto. */
        { id: 'pastilhas', type: 'symbol', source: 'praias', filter: ['!=', ['get', 'n'], null],
          layout: { 'icon-image': ['concat', 'pastilha-', ['get', 'c']], 'icon-text-fit': ['step', ['zoom'], 'none', DE_PERTO, 'width'],
                    /* as letras em ficheiro (a app) assentam mais acima do que as que o browser desenha */
                    'icon-offset': [0, o.glyphs ? 0 : 1.8], 'text-font': [L.forte],
                    'text-field': ['step', ['zoom'], ['to-string', ['get', 'n']], DE_PERTO,
                                   ['concat', ['get', 'nome'], '  ', ['to-string', ['get', 'n']]]],
                    'text-size': ['step', ['zoom'], porCor(13.5, 13, 11.5, 11.5), DE_PERTO, 12.5], 'text-max-width': 40,
                    'symbol-sort-key': ['-', 0, ['get', 'n']], 'symbol-z-order': 'source',
                    'icon-padding': lin([5.5, 7.5, 7, 3.5, 9, 1.5]), 'text-padding': 0 },
          paint: { 'text-color': t.numero } },
        /* O nome da praia marcada desenha-se por cima do mapa, fora do motor, e as
           pastilhas vizinhas espreitavam por baixo dele. Esta camada não se vê, mas
           ocupa-lhe o lugar (lugarGeo), e o motor tira de lá as outras. Vai em
           último: os lugares dão-se de cima para baixo. */
        { id: 'lugar', type: 'symbol', source: 'lugar',
          layout: { 'icon-image': 'pastilha-sem', 'icon-offset': ['array', 'number', 2, ['get', 'o']], 'icon-allow-overlap': true, 'icon-padding': 0 },
          paint: { 'icon-opacity': .004 } }   /* a zero, o motor da app nem lhe dava lugar */
      ])
    };
    /* As sedes dos concelhos com praias (_build/terras.mjs): por cima das outras
       terras e por baixo das pastilhas, que têm sempre o lugar. O nome vai para o
       lado de dentro da costa e, se aí não couber, para um dos cantos do mesmo
       lado. O motor não deixa escolher os lados terra a terra: uma camada por lado. */
    var LADOS = { n: ['bottom', 'bottom-right', 'bottom-left'], s: ['top', 'top-right', 'top-left'],
                  e: ['left', 'bottom-left', 'top-left'], o: ['right', 'bottom-right', 'top-right'], '': ['center', 'bottom', 'top', 'left', 'right'] };
    Object.keys(LADOS).forEach(function (l) {
      s.layers.splice(s.layers.length - 2, 0,
        { id: 'terras-' + (l || 'c'), type: 'symbol', source: 'terras', minzoom: 7.6,
          filter: ['all', ['==', ['get', 'lado'], l], ['any', ['==', ['get', 'mar'], 1], ['>=', ['zoom'], 9]]],
          layout: { 'text-field': ['get', 'nome'], 'text-font': [L.media], 'text-size': lin([7.6, 12, 11, 13.5, 14, 15]),
                    'text-variable-anchor': LADOS[l], 'text-radial-offset': 2.1, 'text-justify': 'auto', 'text-max-width': 7,
                    'text-padding': lin([7.6, 3, 9.5, 1]), 'symbol-sort-key': ['-', 0, ['get', 'peso']] },
          paint: { 'text-color': t.nome, 'text-halo-color': t.halo, 'text-halo-width': 1.4 } });
    });
    if (o.glyphs) s.glyphs = o.glyphs;
    if (o.sprite) s.sprite = o.sprite;
    /* Sem nomes em Espanha: os sítios dos mosaicos não dizem o país. */
    if (o.espanha && typeof o.espanha === 'object') {
      s.layers.forEach(function (c) { if (c.id === 'nomes') c.filter = ['all', c.filter, ['!', ['within', o.espanha]]]; });
    }
    return s;
  }

  /* As praias em GeoJSON. `nota(i)` devolve a nota da praia i no dia escolhido. */
  function praiasGeo(praias, nota, corDe, tipo) {
    var fs = [];
    for (var i = 0; i < praias.length; i++) {
      var p = praias[i];
      if (tipo && (p.m ? 'mar' : 'rio') !== tipo) continue;
      var n = nota(i);
      fs.push({ type: 'Feature', id: i, geometry: { type: 'Point', coordinates: [p.lo, p.la] },
        properties: { i: i, nome: p.n, n: n, c: corDe(n) || 'sem', ordem: n == null ? -1 : n } });
    }
    return { type: 'FeatureCollection', features: fs };
  }

  /* O retângulo de cada etiqueta, { la, lo, w, h, dx }, coberto com pastilhas
     encostadas, em largura e em altura (a etiqueta é mais alta do que uma): ela
     acaba 9 px acima da praia e pode estar chegada para o lado (dx). */
  function lugarGeo(etiquetas) {
    function centros(todo, peca) {
      if (todo <= peca) return [todo / 2];
      var n = Math.ceil(todo / peca), r = [];
      for (var k = 0; k < n; k++) r.push(peca / 2 + k * (todo - peca) / (n - 1));
      return r;
    }
    var fs = [];
    etiquetas.forEach(function (e) {
      centros(e.w, PASTILHA.largura).forEach(function (x) {
        centros(e.h, PASTILHA.altura).forEach(function (y) {
          fs.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [e.lo, e.la] },
            properties: { o: [Math.round(e.dx - e.w / 2 + x), Math.round(-9 - e.h + y)] } });
        });
      });
    });
    return { type: 'FeatureCollection', features: fs };
  }

  raiz.EstiloMapa = { TEMAS: TEMAS, CIDADES: CIDADES, VISTAS: VISTAS, DE_PERTO: DE_PERTO, PASTILHA: PASTILHA, pastilha: pastilha, estilo: estilo, praiasGeo: praiasGeo, cidadesGeo: cidadesGeo, lugarGeo: lugarGeo };
})(typeof window !== 'undefined' ? window : globalThis);
