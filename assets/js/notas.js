/* AS NOTAS DE TODAS AS PRAIAS, num ficheiro só.
   =============================================================
   O mapa, as listas e a procura precisam da nota de centenas de praias ao
   mesmo tempo, e nenhum telemóvel as pode pedir uma a uma à Open-Meteo. Por
   isso um Worker nosso (pasta notas/) calcula-as todas, algumas vezes por dia,
   com o MESMO modelo.js do cartão, e serve-as em /notas.json: uma semana, com
   a nota do dia, a da manhã e a da tarde, em ~15 KB comprimidos.

   Este ficheiro é o formato e o que se pede à Open-Meteo para uma nota, e é o
   MESMO nos três sítios — o site, a app (movel/src/notas.ts) e o Worker. Não
   toca no DOM nem faz pedidos.

   O FORMATO: uma cadeia por dia, com um carácter por praia, pela ordem da
   lista. Carácter 35 + nota (de «#», 0, a 100); um espaço quando não há nota.
   A cor não viaja: sai da nota, pelos cortes do modelo (o testar-notas.js
   confere-o contra o modelo).

   A ORDEM DA LISTA é a do data/praias.json que o Worker leu. Quem tem uma
   lista diferente (uma versão antiga da app) sabe-o pela `chave`, e nesse caso
   pede os ids da lista do Worker e acerta por eles. Nunca pelo índice às
   cegas: a nota de uma praia debaixo do nome de outra é o pior defeito que
   isto podia ter. */
(function (raiz) {
  'use strict';

  var CORTE_VERDE = 70, CORTE_AMARELO = 45;   /* os do modelo.js */

  function corDe(nota) {
    if (nota == null) return null;
    return nota >= CORTE_VERDE ? 'verde' : (nota >= CORTE_AMARELO ? 'amarelo' : 'vermelho');
  }

  /* A chave dos favoritos: a coordenada com 4 casas. */
  function id(p) { return Number(p.la).toFixed(4) + ',' + Number(p.lo).toFixed(4); }

  /* A impressão da lista (FNV-1a sobre os ids, pela ordem). */
  function chave(praias) {
    var h = 0x811c9dc5;
    for (var i = 0; i < praias.length; i++) {
      var s = typeof praias[i] === 'string' ? praias[i] : id(praias[i]);
      for (var j = 0; j < s.length; j++) {
        h ^= s.charCodeAt(j);
        h = Math.imul(h, 0x01000193);
      }
      h ^= 10; h = Math.imul(h, 0x01000193);
    }
    return praias.length + '-' + (h >>> 0).toString(36);
  }

  function codificar(notas) {
    var s = '';
    for (var i = 0; i < notas.length; i++) {
      var n = notas[i];
      s += n == null ? ' ' : String.fromCharCode(35 + Math.max(0, Math.min(100, Math.round(n))));
    }
    return s;
  }
  function descodificar(s, i) {
    var c = s ? s.charCodeAt(i) : NaN;
    return c >= 35 && c <= 135 ? c - 35 : null;
  }

  /* Põe o ficheiro a responder por praia e por dia. `praias` é a lista de quem
     pergunta; `ids`, a do Worker, só faz falta quando as chaves não batem.
     Devolve null se o ficheiro não serve (outra versão, ou lista diferente e
     sem ids): quem pergunta trata disso como «ainda não há notas». */
  function abrir(f, praias, ids) {
    if (!f || f.v !== 1 || !Array.isArray(f.dias) || !Array.isArray(f.n)) return null;
    var onde = null;
    if (f.k !== chave(praias)) {
      if (!Array.isArray(ids) || f.k !== chave(ids)) return null;
      onde = Object.create(null);
      ids.forEach(function (k, i) { onde[k] = i; });
    }
    function indice(i) {
      if (!onde) return i;
      var q = onde[id(praias[i])];
      return q == null ? -1 : q;
    }
    return {
      em: f.t * 1000,
      dias: f.dias,
      /* a nota do dia `iso` (AAAA-MM-DD) da praia no lugar `i` da lista de quem pergunta */
      nota: function (i, iso) {
        var d = f.dias.indexOf(iso), q = indice(i);
        return d < 0 || q < 0 ? null : descodificar(f.n[d], q);
      },
      partes: function (i, iso) {
        var d = f.dias.indexOf(iso), q = indice(i);
        if (d < 0 || q < 0) return { manha: null, tarde: null };
        return { manha: descodificar(f.m && f.m[d], q), tarde: descodificar(f.d && f.d[d], q) };
      }
    };
  }

  /* ------------------------------------------ da previsão à nota
     Os quatro centros meteorológicos cujo consenso dá a previsão (os do cartão). */
  var MODELOS = ['ecmwf_ifs025', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless'];

  /* Só o que a NOTA usa: sete variáveis em vez das dez do cartão (a temperatura
     do ar, a direção do vento e o UV só se mostram). A Open-Meteo conta
     variáveis × modelos × praias, e assim cada praia custa 2,8 chamadas. */
  function onde(ps) {
    return 'latitude=' + ps.map(function (p) { return p.la; }).join(',') + '&longitude=' + ps.map(function (p) { return p.lo; }).join(',');
  }
  function urlTempo(ps, dias) {
    return 'https://api.open-meteo.com/v1/forecast?' + onde(ps)
      + '&hourly=apparent_temperature,wind_speed_10m,wind_gusts_10m,cloud_cover,precipitation,precipitation_probability,weather_code'
      + '&timezone=auto&forecast_days=' + dias + '&models=' + MODELOS.join(',');
  }
  function urlMar(ps, dias) {
    return 'https://marine-api.open-meteo.com/v1/marine?' + onde(ps)
      + '&hourly=sea_surface_temperature,wave_height&timezone=auto&forecast_days=' + dias;
  }

  /* Uma praia: [dia, manhã, tarde] para cada data; null onde não há previsão. */
  function daPraia(praia, tempo, mar, dias) {
    if (!tempo || !tempo.hourly) return dias.map(function () { return [null, null, null]; });
    var M = raiz.Modelo, cons = M.consenso(tempo, MODELOS);
    var nota = function (v) { return v && v.nota != null ? v.nota : null; };
    return dias.map(function (d) {
      var a = M.avaliarDia(cons, mar || null, praia, d);
      var parte = function (id) {
        var p = ((a && a.partes) || []).filter(function (x) { return x.id === id; })[0];
        return p ? nota(p.v) : null;
      };
      return [nota(a && a.v), parte('manha'), parte('tarde')];
    });
  }

  /* As duas respostas de um lote (com várias coordenadas vem um array; com uma,
     um objeto) para as notas de cada praia, pela mesma ordem. O pedido do mar
     leva só as praias de mar. */
  function doLote(ps, tempo, mar, dias) {
    var lista = function (x) { return x == null ? [] : Array.isArray(x) ? x : [x]; };
    var lt = lista(tempo), lm = lista(mar), k = 0;
    return ps.map(function (p, i) { return daPraia(p, lt[i], p.m ? lm[k++] : null, dias); });
  }

  raiz.Notas = {
    CORTE_VERDE: CORTE_VERDE, CORTE_AMARELO: CORTE_AMARELO, MODELOS: MODELOS,
    corDe: corDe, id: id, chave: chave,
    codificar: codificar, descodificar: descodificar, abrir: abrir,
    urlTempo: urlTempo, urlMar: urlMar, daPraia: daPraia, doLote: doLote
  };
})(typeof window !== 'undefined' ? window : globalThis);
