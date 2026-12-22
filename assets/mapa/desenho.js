/* PORTUGAL EM TRAÇO LEVE, para onde o mapa a sério seria demais: a primeira
   visita no telemóvel, as caixas das ilhas ao lado do continente e os browsers
   sem WebGL. São os contornos da CAOP (os da app) simplificados a ~1 km, em km
   a contar do canto de cada folha: 7 KB, e nenhum pedido.

   É igual no site e na app: aqui só há contas (não toca no DOM). O site faz
   dele um SVG com o svg(); a app desenha os mesmos números com o seu. */
(function (raiz) {
  'use strict';

  var KM = 111.32;
  var FOLHAS = {
    continente: { lon0: -9.6, latTop: 42.2, lat0: 39.6, caixa: [8.5, 5.2, 284.0, 577.8],
      d: 'M72.7 173.1L64.9 207.6L59.2 224.2L62.2 226.9L63.1 231.2L47.1 276.2L44.1 287.7L45 290.3L39 298.2L39.6 300.1L36.7 300.5L29 310.6L23.8 314.4L22.2 314L21.4 315.9L18.9 314.4L16.3 316.2L20.5 318.3L22.6 325L22.3 330.7L15.3 347.9L15.8 362.3L8.5 380.6L11 384.1L9.7 388.6L14.8 390.8L17.8 389.4L23.7 392.6L27.3 389.8L31.5 390.1L31.8 391.8L39.4 390.1L42.9 386.9L44.1 378.9L49.3 371.8L51.8 379.2L54.2 375.4L55.4 376.8L54.3 375.6L52.5 379.4L54.6 378.6L53.6 379.9L55.4 380.2L53.4 380.2L52.3 381.7L52.5 380.1L50.6 382.4L55.4 382.9L49.9 383.4L48.8 385.1L50.7 384.9L47.6 387.8L47.6 391.4L42.9 395.4L38.9 393.4L38.9 390.9L28.9 393.8L33.1 399.8L35.8 408.8L35.3 414.8L32.4 421.5L34.6 422L37 419.7L42.2 418.3L46 419.1L49 417.9L53.1 414.2L57.1 413.2L58.5 410.7L59.2 413.3L66.4 420.9L69.7 430L70.7 442.7L69.1 454L60.9 473.1L61 474.1L61.1 472.9L63.1 473.1L64.5 475.8L64.1 474.7L67.2 475.1L68.7 478.2L69.5 485.6L67.5 495.5L69.8 499.4L66.9 512.1L69.8 519.5L68.9 529.6L64.8 539.7L61.9 543.1L63.5 548.9L60.4 555.9L58.5 557L59.8 560.5L51.7 576.4L54.6 576L55.9 579.6L60.5 574.1L63.1 574.2L65.2 572.1L69.6 571.9L74.9 569.2L80 570.1L80.7 566.5L85.6 565.2L91.4 565.8L99.8 569.4L106.4 567.7L111.7 570.8L121.9 568.9L129.2 571.9L142.9 582.1L148.5 583L173.8 563.1L183.2 559.2L189.3 560.4L185.8 551.1L186.8 548.4L185.1 544.2L185.2 535.3L183.3 533.3L184.8 532.2L183.3 524.8L180.8 520.7L179.2 520.5L178.2 517.3L179.5 516.9L179.8 511.5L181.1 511.6L182.9 506.6L184 506.9L185 504.9L184.6 501.2L186.9 494.3L195.2 488.1L198.7 482.1L201.7 472.6L200.5 469.8L205.7 467.2L208.1 468.3L212.7 467L212 464.3L214.6 462.7L219 466L222.8 465.1L224.1 456.2L227.1 450.5L225.7 449L228.9 444.4L228.4 443L225.4 445L224.7 444L222.1 444.8L221.1 446.9L217.9 447.8L217.3 446.8L215.7 448.7L213.4 446.8L210.1 436.8L208.5 436.4L199 420.8L195.8 418.5L194.1 419.2L197.4 415.3L197.2 413.8L195.4 414.3L196 410.3L202.1 398.1L199.6 396.5L200.8 386.9L204.6 384.7L212 377L214.7 376.7L217.1 372.4L219.7 371.3L218.5 366.6L227.2 353.6L225.8 351.8L226.5 350.2L224.7 346.4L220.2 343.2L214 345.2L210.7 344.1L211.5 337.2L205.2 335.4L202.3 333L201.3 333.8L203.2 325.2L196.6 318.7L195.3 313.8L197.8 305.4L193.2 301.9L190.3 301.5L189.5 297.3L186.1 296.7L183.4 292.5L180.2 290.6L176.6 282.3L194.4 284.9L201.4 282L210 283.5L221.7 281.6L225 270.2L224.1 266.1L231.3 259.3L231 253.4L232.9 251.5L232.7 247.2L234.7 243.6L228.1 232.4L223.6 232.4L221.9 230.9L220.4 224.2L223.1 218.7L226.2 218.4L227.2 216.2L234.3 215.5L234.9 211.6L240.7 208.3L241.8 204.3L237.2 199.5L235.9 194.6L240.6 188L240.1 183.6L236.3 181.9L240.7 171.3L237.5 161.1L238.7 156.2L237.9 151.4L240 150.8L240 149.1L239.4 146.7L235.9 144.4L235.1 139.2L229.7 133.3L228.9 130.3L239.4 129.5L244.1 122L242.9 118.6L248 114.4L249.7 111.3L249 110.5L253.2 106L257.3 106.5L258 105.2L259.8 107L264 102.9L266.2 104L267.8 102.9L267 101.2L271.2 99.6L273.2 94.8L276.5 93.6L275 92.4L275.5 90.7L281.5 90.6L280.2 87.9L283.1 85.9L282.6 83.5L287.3 77.9L286.7 76.3L292.6 69.6L282.9 59.9L270.6 57.4L269.6 59.4L265.9 60.4L261.8 57.3L261.7 52.8L260 50.8L264.6 36.5L259.8 35.2L261.9 29L258.3 25.9L255.5 29L248.7 29.7L244.4 28.5L242.8 24L239.2 23.1L238.3 28.3L232.3 29L227.8 28.4L226.6 25.7L224.8 25.2L222.5 27.8L216.8 27.9L215.5 25.2L210.9 23.3L207.1 25.3L206.8 28.8L208.1 31.3L206.1 35.6L196 39.8L192.4 40L191.6 38.6L186.3 43.7L186.5 41.2L184.2 37.3L179.9 36.8L178.3 39.9L170.6 41.4L172.8 35.4L166.9 35.5L162.9 32.5L160.1 34.3L157.5 33.5L155.5 35.2L150.5 35.5L150.8 37.1L148.2 39.5L146.5 37.9L147.1 30.7L145.3 30.4L144 35.9L138.3 36.8L136 41.3L126.5 43.6L123.1 42.5L122.7 36L120.1 36.3L118.6 31.9L123.2 24.2L129.9 20.4L130 17L127.1 13.1L121.6 15L120.3 5.2L118.2 7.3L116.2 6.7L115 8.8L110 10.6L108.8 12.9L106.1 12.2L104.5 13.8L100.5 14.2L99.2 13.1L92.7 13.4L90.3 16.2L83.2 16.7L80.8 18.9L80.4 22L73.2 26.2L72.4 29.7L66.8 32.4L62.5 37.4L62 40.5L63.1 43.1L61.7 50.1L64.8 58.6L65.2 57.5L66.4 59L70.6 80.1L69.7 87.7L73.7 96.4L76.5 114.4L76.7 112.8L77.8 114L80 117.9L82.4 131.8L71.7 173.3Z' },
    acores: { lon0: -31.35, latTop: 39.8, lat0: 38.4, caixa: [7.2, 8.2, 545.5, 311.5],
      d: 'M8.2 34.6L10.1 32.3L9.9 31.1L12.3 30.6L13.5 33L17.2 33.5L17.6 36.2L19.7 38.4L18 40.5L18.7 41.7L17.6 41.9L17.7 43.6L15.8 47L10.4 47.7L8.2 46.3L8.6 43.9L7.2 38.8L8.1 37.5ZM20.6 14.6L19.9 14.3L20.4 13.3L19.4 10.9L20 8.3L21.2 8.2L22.9 9L23.4 11.2L23 12.7ZM546.2 309.9L549.5 310.4L549.2 313L552.7 316.2L552.4 319.8L551.5 319.1L547.9 319.6L545 317L541.7 318.5L541.1 317.7L540.2 318.4L539.3 317.8L537.8 313.4L538.2 312L541.3 310.3L542.2 311.5ZM511.7 231.7L509.5 233.1L504.6 228.9L503 229.3L500 228.2L496.4 229.1L495.4 229.6L496.7 229.7L496.1 230L493.3 229.9L480.6 219.5L479.4 215.9L482.1 213.1L482.3 211.5L483.9 211.9L485.8 210.3L491.3 212.9L493.5 217.7L494.6 217.6L494.7 218.5L498.1 219.5L499.1 218.9L500.2 219.5L499.8 220.2L501.2 219.9L503 221.1L508.1 220L511.3 217.3L512.9 219.8L515.5 220.1L516.2 219L516.7 220.1L518.7 219.7L524.5 217.2L526.4 215.2L528 216.5L531.2 215.7L532.8 216.7L537 216L541 217L542.3 221.8L541.5 223.4L541.6 225.9L539.3 229L536.1 229.8L530.6 228.7L521.5 232.3L513.3 232.4ZM355.6 111.1L359.1 111.5L359.6 112.3L362.1 111.2L368.2 113.4L370.5 112.9L374.1 115.7L374.4 117.5L375.7 118.4L375.1 119.6L374.3 119.1L374.1 120.7L374.9 121.2L375.3 120.1L375.9 122.9L374.7 125L372.9 125.7L372.8 128.7L361.5 127.5L360.2 127.6L360.6 128.8L359.7 129.2L359.1 128.7L359.5 127.4L355.4 127.8L348.9 123.9L346.5 119L347.1 115.8L346.6 115L350.5 112ZM289.7 78.3L292.8 79.5L296.1 84.6L296.7 87.6L292.7 87.7L291.6 86.4L289.2 86.5L288.2 85.3L285.9 81.6L287.9 78.5ZM291.4 126.5L298.5 130.5L299.5 131.8L309.9 136.4L313.4 138.9L313.9 139.4L312 140.8L307.2 141L297.3 134.8L290.1 133.4L286.5 130.6L283.1 130.1L275.6 126.1L274.8 124.7L272.9 124.7L273.2 123.5L272.3 123.4L272.2 122.3L268.8 120.7L264.6 116.2L269.3 117.4L285.4 124.5L287.1 125.1L287.9 124.5L288.3 125.5ZM281.6 150.2L287.3 151.1L289.2 152.6L289.8 154.5L285.2 155.9L276.8 154.8L275.1 156.4L271.3 157.8L270.2 157.4L269.9 155.4L268.5 154.5L260.2 154.5L256.4 152.8L253.5 153.6L247.2 150L245 145.6L245.5 141.2L247.5 139.2L250.7 138L258.3 138.2L264.4 141.3L266.6 144.1L271.1 144.8L275.6 148.9ZM229.9 128.7L233.6 129.7L240.1 134.2L238.9 137.9L239.7 139.5L237.7 140.6L237.9 143L237.1 142.8L237.5 141.8L230.1 142.8L226.6 142.3L227 141.6L225.9 137.8L224.1 137.5L220 134.6L219.6 133.2L226.4 132.4Z' },
    madeira: { lon0: -17.35, latTop: 33.15, lat0: 32.85, caixa: [7.9, 4.8, 91.3, 78.3],
      d: 'M35.5 56.2L36.9 56.6L38 57.6L40.1 56.6L41.4 56.6L40.5 56.6L41.5 56L44.1 56.2L46.8 57.2L47 56.8L48.5 56.7L51.1 54.2L51.3 53L52.2 51.6L53.9 51.1L55 49.3L54.8 48.2L55.5 47.9L56.5 46.2L58 45.9L57.5 46.4L58.4 45.4L60.5 45.8L61 45.5L61.3 44.8L62 45.1L62.4 46L62.6 45.2L61.8 44.9L61.7 44.2L60.9 44.7L60 44.3L59.3 44.8L58.4 44.8L58.2 44.4L57.4 44.7L56.6 43.9L53.5 43.7L52.4 42.7L51.6 43.1L49.9 42.4L49.5 42.6L48.1 40.4L47.2 40.3L46.9 39.5L46.3 39.6L45.9 39.1L46.3 38.1L45.5 38.1L43.6 36L42.3 35.6L41.7 34.8L36.2 36L34.3 36L33.6 35.6L31.2 37.2L28 38L24 37.2L22.8 36L21.2 36L20.3 35.4L18.8 33.7L18.6 32.9L17.4 32L17.3 31.3L14.1 31.3L11.2 34.6L7.9 37.3L9.2 38.8L10 41L9.8 41.9L12.5 45L12.8 46L14.8 47.4L19.6 49.6L23 52.5L24.7 52.4L26 52.9L26.8 53.7L29.5 54.4L30.7 55.2L34 55.5ZM76.1 65.8L76 67.8L78 69.4L80.3 75L80.5 73.6L79.5 70.1L76.2 64.5L75.7 64.3L75.7 65.1ZM80.1 78.3L80.4 76.4L80.9 80.3L82.9 83.1L81.4 82.3ZM90.9 14L95.5 10L96.5 9.7L96.8 10.1L96.6 9.7L96.9 9.7L97.2 10.1L96.8 10.2L97.5 9.7L98.8 10L98.4 8.9L99.2 8.2L98.2 7.3L98.8 6.6L98.7 5.6L97.4 5.9L96.1 4.8L94.9 5.8L93.2 6.4L92.6 7.5L91.5 7.7L91.7 8.1L91 8.4L91.3 8.9L90.9 10.6L90.1 11.2L89.9 12.1L89 12.2L89.5 13.1L90 13.1ZM90.5 17.1L90.4 14.4L89.4 16L89.6 16.4L90.2 16.3L90.1 17Z' }
  };

  function folhaDe(p) { return p.r === 'Açores' ? 'acores' : p.r === 'Madeira' ? 'madeira' : 'continente'; }
  function projetar(f, la, lo) {
    var F = FOLHAS[f];
    return { x: (lo - F.lon0) * KM * Math.cos(F.lat0 * Math.PI / 180), y: (F.latTop - la) * KM };
  }

  /* As praias de uma folha, cada uma no seu lugar e com a nota do dia; e, delas,
     as que levam pastilha: da melhor para a pior, sem se tocarem. As medidas da
     pastilha vêm em píxeis e `escala` é píxeis por km. */
  function folha(f, praias, nota, corDe, o) {
    var F = FOLHAS[f], c = F.caixa, e = o.escala, pontos = [], pastilhas = [];
    for (var i = 0; i < praias.length; i++) {
      var p = praias[i];
      if (folhaDe(p) !== f || (o.tipo && (p.m ? 'mar' : 'rio') !== o.tipo)) continue;
      var q = projetar(f, p.la, p.lo), n = nota(i);
      pontos.push({ i: i, n: n, c: corDe(n) || 'sem', x: (q.x - c[0]) * e, y: (q.y - c[1]) * e });
    }
    pontos.sort(function (a, b) { return (a.n == null ? -1 : a.n) - (b.n == null ? -1 : b.n); });
    for (var k = pontos.length - 1; k >= 0 && pastilhas.length < (o.quantas || 0); k--) {
      var a = pontos[k];
      if (a.n == null) break;
      var livre = pastilhas.every(function (b) { return Math.abs(a.x - b.x) > o.largura || Math.abs(a.y - b.y) > o.altura; });
      if (livre) pastilhas.push(a);
    }
    return { l: c[2] * e, h: c[3] * e, pontos: pontos, pastilhas: pastilhas,
             melhor: pontos.length && pontos[pontos.length - 1].n != null ? pontos[pontos.length - 1] : null };
  }

  /* A folha em SVG. `margem` é a folga à volta, para nenhuma pastilha ficar cortada. */
  function svg(f, praias, nota, corDe, o) {
    var r = folha(f, praias, nota, corDe, o), F = FOLHAS[f], c = F.caixa, m = o.margem || 0;
    var W = r.l + 2 * m, H = r.h + 2 * m, n1 = function (v) { return v.toFixed(1); };
    return '<svg class="desenho" viewBox="' + n1(-m) + ' ' + n1(-m) + ' ' + n1(W) + ' ' + n1(H) + '" width="' + n1(W) + '" height="' + n1(H) + '" aria-hidden="true" focusable="false">'
      + '<path class="desenho__terra" transform="scale(' + o.escala.toFixed(4) + ') translate(' + (-c[0]) + ' ' + (-c[1]) + ')" d="' + F.d + '"/>'
      + (o.ponto === 0 ? [] : r.pontos).map(function (q) { return '<circle class="p p--' + q.c + '" cx="' + n1(q.x) + '" cy="' + n1(q.y) + '" r="' + (o.ponto || 1.6) + '"/>'; }).join('')
      + r.pastilhas.map(function (q) {
        return '<g class="pas pas--' + q.c + '" transform="translate(' + n1(q.x) + ' ' + n1(q.y) + ')"><rect x="-17" y="-11.5" width="34" height="23" rx="11.5"/><text y="4.8">' + q.n + '</text></g>';
      }).join('') + '</svg>';
  }

  /* O mesmo contorno em coordenadas: é a terra do mapa a sério enquanto os
     mosaicos não chegam, e a que fica se não chegarem. */
  function terra() {
    var poligonos = [];
    Object.keys(FOLHAS).forEach(function (k) {
      var f = FOLHAS[k], kx = KM * Math.cos(f.lat0 * Math.PI / 180);
      f.d.split('M').slice(1).forEach(function (anel) {
        var a = anel.replace(/[Zz]/g, '').split('L').map(function (q) {
          var v = q.trim().split(/[ ,]+/);
          return [+(f.lon0 + v[0] / kx).toFixed(4), +(f.latTop - v[1] / KM).toFixed(4)];
        });
        if (a.length < 3) return;
        a.push(a[0]);
        poligonos.push([a]);
      });
    });
    return { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: poligonos } };
  }

  /* E desenhado tal como o mapa a sério o mostra (Mercator), para se ver o país
     enquanto ele não está pronto sem nada saltar quando aparece. `e` é píxeis
     por grau de longitude; x0 e y0, o sítio do ecrã onde cai o ponto 0° N, 0° E. */
  function norte(la) { return Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360)) * 180 / Math.PI; }
  function esboco(x0, y0, e) {
    return terra().geometry.coordinates.map(function (p) {
      return 'M' + p[0].map(function (q) { return (x0 + q[0] * e).toFixed(1) + ' ' + (y0 - norte(q[1]) * e).toFixed(1); }).join('L') + 'Z';
    }).join('');
  }

  raiz.Desenho = { FOLHAS: FOLHAS, folhaDe: folhaDe, projetar: projetar, folha: folha, svg: svg, terra: terra, norte: norte, esboco: esboco };
})(typeof window !== 'undefined' ? window : globalThis);
