/* =============================================================
   PRAIÓMETRO — aplicação
   =============================================================
   Site estático: não há servidor nenhum. Tudo o que acontece aqui acontece no
   browser de quem visita, e as duas APIs da Open-Meteo são públicas, sem chave
   e com CORS aberto — verificado antes de escolher.

   Este ficheiro trata da interface. Quem decide se o dia é bom é o modelo.js,
   que não sabe o que é o DOM.
   ============================================================= */
(function () {
  'use strict';

  var doc = document;
  var el = function (id) { return doc.getElementById(id); };
  var M = window.Modelo, N = window.Notas;

  /* Ligar um ouvinte a um elemento que pode não existir nesta página.
     Hoje o ficheiro faz `el('perto').addEventListener(...)` quinze vezes ao
     nível de cima. Basta faltar UM desses id para dar `TypeError: null is not
     an object` — e, como isto corre tudo dentro do mesmo IIFE, nada a seguir
     chega a correr, incluindo o fetch do praias.json que está no fim. A página
     fica com o HTML e mais nada, sem erro nenhum à vista.
     As páginas de praia que aí vêm não vão ter os diálogos da conta. Replicar
     o esqueleto inteiro em cada uma delas era a outra saída, e era pior: o
     mesmo texto literal repetido em centenas de páginas é exactamente o que
     não se quer. */
  function on(id, ev, fn) {
    var n = el(id);
    if (n) n.addEventListener(ev, fn);
    return n;
  }

  var PRAIAS = [];
  var praiaActual = null;
  var dias = [];          /* dados agregados por dia */
  var veredictos = [];    /* classificação por dia */
  var avaliacoes = [];    /* {d, v, partes, media} por dia — é o que vai ao ecrã */
  var horaDesenhada = null;
  /* null | 'manha' | 'tarde'. Vive só nesta visita e NUNCA vai ao
     localStorage: um cartão que abre de maneira diferente conforme o que se
     fez há três semanas é um cartão que se aprende duas vezes. */
  var parteAberta = null;
  /* O dia que manda em TUDO o que está à vista: o cartão, as tuas praias, a
     lista, a procura e o mapa. Abre sempre em hoje. */
  var diaEscolhido = 0;
  /* A praia cujos números estão no ecrã — não a que se pediu por último
     (essa é a `praiaActual`). É o que distingue uma praia nova de uma segunda
     resposta para a mesma. */
  var praiaDesenhada = null;

  /* ------------------------------------------------------------ ícones */
  /* Cada veredicto tem uma FORMA diferente, não só uma cor: sol, sol com
     nuvem, e nuvem com chuva. Quem não distingue verde de vermelho continua a
     perceber, e a WCAG 1.4.1 exige exactamente isto. */
  var ICONES = {
    verde: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><circle cx="24" cy="24" r="9" fill="currentColor" stroke="none"/><path d="M24 5v5M24 38v5M5 24h5M38 24h5M10.6 10.6l3.5 3.5M33.9 33.9l3.5 3.5M10.6 37.4l3.5-3.5M33.9 14.1l3.5-3.5"/></svg>',
    amarelo: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><circle cx="17" cy="17" r="7" fill="currentColor" stroke="none"/><path d="M17 4v4M4 17h4M8.3 8.3l2.8 2.8"/><path d="M35 40H16a8 8 0 0 1 0-16 10 10 0 0 1 19.3-2.4A7.5 7.5 0 0 1 35 40Z" fill="var(--carta)"/></svg>',
    vermelho: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M34 29H15a8 8 0 0 1 0-16 10 10 0 0 1 19.3-2.4A7.5 7.5 0 0 1 34 29Z"/><path d="M16 35l-2 6M25 35l-2 6M34 35l-2 6"/></svg>'
  };
  /* «Hoje não» num cartão de sexta-feira é simplesmente falso — e é também o
     que o leitor de ecrã lê em voz alta. A palavra passa a depender do dia. */
  var PALAVRAS = {
    verde:    { hoje: 'Dia de praia',   outro: 'Dia de praia' },
    amarelo:  { hoje: 'Assim-assim',    outro: 'Assim-assim' },
    vermelho: { hoje: 'Hoje não',       outro: 'Não vale a pena' }
  };
  function palavra(cor, i) { return PALAVRAS[cor][i === 0 ? 'hoje' : 'outro']; }

  /* O MOSTRADOR da marca: 25 pontos num semicírculo (o caminho do sol), acesos
     até à nota, e o sol pousado nela. Os que ficam debaixo do sol não se veem.
     As cores vêm do CSS (.d-on, .d-off, .d-sol), que sabe o tema e o veredicto.
     O desenho faz-se uma vez; quando a nota muda (outro dia, outra praia) o SOL
     DESLIZA PELO ARCO até à nota nova. O número muda logo: a meio do caminho
     não há notas que não existem. */
  var DIAL_N = 25, DIAL_RP = 2.2, DIAL_RS = 6.2, dialEm = null, dialPedido = 0;
  function noArco(k) {
    var a = Math.PI * (1 - k / (DIAL_N - 1));
    return { x: 50 + 40 * Math.cos(a), y: 50 - 40 * Math.sin(a) };
  }
  function porSol(k) {
    var d = el('v-dial'), sol = d.querySelector('.d-sol'), ps = d.querySelectorAll('.d-p');
    var q = k == null ? null : noArco(k);
    sol.style.display = q ? '' : 'none';
    if (q) { sol.setAttribute('cx', q.x.toFixed(2)); sol.setAttribute('cy', q.y.toFixed(2)); }
    for (var i = 0; i < ps.length; i++) {
      var p = noArco(i), tapado = q && Math.hypot(p.x - q.x, p.y - q.y) < DIAL_RS + DIAL_RP * 1.4;
      ps[i].setAttribute('class', 'd-p ' + (q && i <= k ? 'd-on' : 'd-off'));
      ps[i].style.display = tapado ? 'none' : '';
    }
    dialEm = k;
  }
  function desenharDial(nota, palavra) {
    var d = el('v-dial');
    if (!d) return;
    if (!d.firstChild) {
      var s = '';
      for (var i = 0; i < DIAL_N; i++) {
        var p = noArco(i);
        s += '<circle class="d-p d-off" cx="' + p.x.toFixed(2) + '" cy="' + p.y.toFixed(2) + '" r="' + DIAL_RP + '"/>';
      }
      d.innerHTML = '<span class="dial__caixa"><svg class="dial__arco" viewBox="0 0 100 56" focusable="false">' + s +
        '<circle class="d-sol" r="' + DIAL_RS + '"/></svg><span class="dial__nota"></span></span><span class="dial__palavra"></span>';
    }
    d.querySelector('.dial__nota').textContent = nota == null ? '–' : nota;
    d.querySelector('.dial__palavra').textContent = palavra;
    cancelAnimationFrame(dialPedido);
    var ate = nota == null ? null : nota / 100 * (DIAL_N - 1), de = dialEm == null ? 0 : dialEm;
    if (ate == null || doc.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(ate - de) < .2) { porSol(ate); return; }
    var t0 = null, dura = 420 + 22 * Math.abs(ate - de);
    porSol(de);
    dialPedido = requestAnimationFrame(function passo(t) {
      if (t0 == null) t0 = t;
      var f = Math.min(1, (t - t0) / dura), e = 1 - Math.pow(1 - f, 3);
      porSol(de + (ate - de) * e);
      if (f < 1) dialPedido = requestAnimationFrame(passo);
    });
  }

  var ICONES_FACTOR = {
    ceu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.5 1.5M17.6 17.6l1.5 1.5M4.9 19.1l1.5-1.5M17.6 6.4l1.5-1.5"/></svg>',
    vento: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 8h11a3 3 0 1 0-3-3M3 16h14a3 3 0 1 1-3 3M3 12h7"/></svg>',
    ar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 13.5V5a2 2 0 1 1 4 0v8.5a4.5 4.5 0 1 1-4 0Z"/></svg>',
    agua: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 15c2 0 2-1.6 4-1.6s2 1.6 4 1.6 2-1.6 4-1.6 2 1.6 4 1.6M3 19c2 0 2-1.6 4-1.6s2 1.6 4 1.6 2-1.6 4-1.6 2 1.6 4 1.6"/><path d="M12 3c2.5 3.4 4 5.6 4 7.4a4 4 0 0 1-8 0C8 8.6 9.5 6.4 12 3Z"/></svg>',
    chuva: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 15H8a4.5 4.5 0 0 1 0-9 5.6 5.6 0 0 1 10.8-1.3A4.2 4.2 0 0 1 17 15Z"/><path d="M9 19l-1 3M14 19l-1 3"/></svg>'
  };

  /* ------------------------------------------------------------ ajudas */

  /* Tem de fazer EXACTAMENTE a mesma limpeza que fez o ficheiro de praias,
     senão escrever o nome tal como o site o mostra não encontra nada: em
     «Praia do Furadouro - Norte» o hífen virou espaço nos dados, e na pesquisa
     ficava um termo «-» que não existe em lado nenhum. */
  function normalizar(s) {
    return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
  }
  /* Vírgula decimal. Em português escreve-se 18,3 °C, não 18.3 °C. */
  function num(v, casas) {
    if (v == null) return '—';
    return v.toFixed(casas == null ? 0 : casas).replace('.', ',');
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function distancia(a, b, c, d) {
    var R = 6371, p = Math.PI / 180;
    var dl = (c - a) * p, dn = (d - b) * p;
    var x = Math.sin(dl / 2) * Math.sin(dl / 2) +
            Math.cos(a * p) * Math.cos(c * p) * Math.sin(dn / 2) * Math.sin(dn / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  /* AAAA-MM-DD no relógio de quem está a ver. Os seis dias dos separadores
     quando não há praia aberta; com praia, são os da previsão dela. */
  function isoDe(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function dataDoDia(i) {
    if (dias[i]) return dias[i].dia;
    var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i);
    return isoDe(d);
  }
  function diaDaSemana(iso) {
    return new Date(iso + 'T12:00:00').toLocaleDateString('pt-PT', { weekday: 'long' }).split('-')[0];
  }
  /* «quarta-feira» corta-se no hífen: o que toda a gente diz é «quarta». */
  function nomeDiaLongo(iso, i) {
    if (i === 0) return 'Hoje';
    if (i === 1) return 'Amanhã';
    var t = diaDaSemana(iso);
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  /* Nos separadores: «Hoje, Amanhã, Qui, Sex, Sáb, Dom». Cabem os seis num
     telemóvel de 320 px, e nenhum se confunde com outro. */
  function nomeDiaCurto(iso, i) {
    var t = nomeDiaLongo(iso, i);
    return i < 2 ? t : t.slice(0, 3);
  }
  function hora(ms) {
    var d = new Date(ms);
    return ('0' + d.getHours()).slice(-2) + 'h' + ('0' + d.getMinutes()).slice(-2);
  }
  function plural(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }
  var TELEMOVEL = matchMedia('(max-width: 999.98px)');

  /* ================================================= AS NOTAS DE TODAS ====
     Três fontes, da mais fresca para a mais larga:
     · `vivas`: as que se pediram agora à Open-Meteo (a praia aberta, as tuas
       praias, «Mais perto de ti»), uma por dia, durante meia hora;
     · `ficheiro`: o /notas.json, com as 1303 praias e uma semana, feito algumas
       vezes por dia por um Worker nosso (pasta notas/);
     · e, sem ficheiro, o mapa pede ao vivo uma amostra do que está à vista.
     A nota viva ganha sempre: a praia que tens aberta diz o mesmo número no
     cartão, no mapa e na lista. */
  var vivas = {};               /* id -> { t, n: { iso: nota } } */
  var ficheiro = null;          /* Notas.abrir(...) */
  var ficheiroGuardado = false; /* veio da cópia deste aparelho: a rede falhou */

  function notaEm(p, i) {
    if (!p) return null;
    var iso = dataDoDia(i == null ? diaEscolhido : i), v = vivas[F.id(p)];
    if (v && v.n[iso] !== undefined && new Date().getTime() - v.t < TTL) return v.n[iso];
    return ficheiro ? ficheiro.nota(p.i, iso) : null;
  }
  function guardarViva(p, porDia) { vivas[F.id(p)] = { t: new Date().getTime(), n: porDia }; }

  function pastilha(nota, classe) {
    var c = N.corDe(nota);
    return '<span class="pas' + (c ? ' pas--' + c : '') + (classe ? ' ' + classe : '') + '" aria-hidden="true">' + (nota == null ? '' : nota) + '</span>';
  }
  /* A nota dita por extenso, para quem ouve. */
  function notaDita(nota, i) {
    var c = N.corDe(nota);
    return c ? palavra(c, i == null ? diaEscolhido : i).toLowerCase() + ', nota ' + nota : '';
  }

  /* O ficheiro traz a data dentro, e por isso uma cópia de ontem ainda serve
     para os dias que lá estão — mas diz-se que é uma cópia. */
  function irBuscarNotas() {
    aEsperaDoFicheiro = true;
    carregarNotas().then(function (a) {
      ficheiro = a;
      aEsperaDoFicheiro = false;
      if (a) chegaram();
      if (praiaActual && praiaDesenhada !== praiaActual) adiantar(praiaActual);
      desenharDias();
      desenharMapaEListas();
      completarNotas();
    });
  }
  function carregarNotas() {
    return fetch('/notas.json').then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (f) {
      var a = N.abrir(f, PRAIAS);
      if (a || !f || f.v !== 1) return [f, a];
      /* A lista de praias mudou entre o Worker e esta página: acerta-se pelos ids. */
      return fetch('/notas/ids.json').then(function (r) { return r.json(); }).then(function (ids) { return [f, N.abrir(f, PRAIAS, ids)]; });
    }).then(function (x) {
      if (!x[1]) throw new Error('notas');
      try { localStorage.setItem('pm:notas', JSON.stringify(x[0])); } catch (e) { }
      ficheiroGuardado = false;
      return x[1];
    }).catch(function () { return navigator.onLine === false ? daCopia() : null; });
  }
  function daCopia() {
    try {
      var a = N.abrir(JSON.parse(localStorage.getItem('pm:notas') || 'null'), PRAIAS);
      ficheiroGuardado = !!a;
      return a;
    } catch (e) { return null; }
  }
  /* Com uma barra de rede o telemóvel diz-se «ligado» e nada chega. Só depois de
     falhar também o que se pede agora é que serve a cópia. */
  function usarCopia() {
    if (!ficheiro) ficheiro = daCopia();
    return !!ficheiro && ficheiroGuardado;
  }

  /* ------------------------------------------------------------ procura */

  var caixa = el('procura');
  var lista = el('sugestoes');
  var estado = el('procura-estado');
  var marcado = -1;

  /* O QUE A LINHA DE ESTADO DIZ quando ninguém tem mais nada a dizer: nada. Ou, se
     as notas vêm da cópia deste aparelho, de que horas são: uma previsão velha
     nunca se mostra sem o dizer. Com uma praia aberta di-lo o cartão. */
  var A_VER = 'A ver como está…', calado = '';
  function calar() {
    var copia = ficheiro && ficheiroGuardado && (!praiaActual || (TELEMOVEL.matches && vista() === 'mapa'));
    calado = copia ? semRede(ficheiro.em) : '';
    estado.textContent = calado;
  }
  /* Chegaram notas: «A ver como está…» já não é verdade, nem «Não consegui…», se não
     era a previsão de uma praia aberta. Outra frase que lá esteja fica. */
  function chegaram() {
    if (estado.textContent === A_VER || estado.textContent === calado || (!praiaActual && estado.querySelector('.procura__outra'))) calar();
  }

  /* Pontua cada praia contra o que foi escrito. Começar pelo nome vale mais do
     que aparecer a meio: quem escreve «carca» quer Carcavelos, não «Praia do
     Carcavelos de Baixo» de outro sítio qualquer. */
  function procurar(q) {
    var n = normalizar(q).trim();
    if (n.length < 2) return [];
    var termos = n.split(/\s+/);
    var res = [];
    for (var i = 0; i < PRAIAS.length; i++) {
      var p = PRAIAS[i], alvo = p.b, pontos = 0, falhou = false;
      /* LIMPA-SE À ENTRADA, e para todas — não só para as que casam. O `al` é
         a marca de «foi este nome oficial que te trouxe aqui» e vive no
         próprio registo, como o `d` da distância. Se só se limpasse nas que
         casam, uma praia que casou numa procura anterior guardava a marca e
         mostrava-a na procura seguinte, ao lado de uma palavra que nada tinha
         que ver com ela. */
      p.al = null;
      for (var t = 0; t < termos.length; t++) {
        var k = alvo.indexOf(termos[t]);
        if (k === -1) { falhou = true; break; }
        pontos += k === 0 ? 100 : (alvo[k - 1] === ' ' ? 60 : 20);
        pontos -= Math.min(k, 30) * 0.3;
      }
      if (falhou) continue;
      /* QUAL O NOME QUE FEZ O ENCONTRO. Se os termos todos cabem no que a linha
         mostra (o nome e, ao lado, o concelho), não há nada a explicar. Se não
         cabem, foi um nome oficial que os encontrou — e mostrar «Praia Velha» a
         quem escreveu «Esmoriz» sem dizer porquê é mostrar uma praia que ele não
         pediu. */
      if (p.a) {
        var soNome = normalizar(p.n + ' ' + (p.c || p.r));
        for (var u = 0; u < termos.length; u++) {
          if (soNome.indexOf(termos[u]) !== -1) continue;
          var outros = p.a.split(' · ');
          for (var v = 0; v < outros.length; v++) {
            if (normalizar(outros[v]).indexOf(termos[u]) !== -1) { p.al = outros[v]; break; }
          }
          if (p.al) break;
        }
      }
      /* praias de mar primeiro: é o que a esmagadora maioria procura */
      if (p.m) pontos += 12;
      pontos -= p.bl * 0.08;
      res.push({ p: p, s: pontos });
    }
    res.sort(function (a, b) { return b.s - a.s; });
    return res.slice(0, 8).map(function (x) { return x.p; });
  }

  /* O CONCELHO: quem escreve «Albufeira» quer as praias de Albufeira, e pelo
     nome só vinham as que têm a palavra no nome (2 das 41 do concelho). Devolve
     os concelhos com esse nome; ou, a meio da palavra, o ÚNICO concelho cujo
     nome (ou uma das palavras dele, como «Gaia») começa assim. Nada abaixo de 3
     letras, nem quando vários servem: com «vila» saía um ao calhas. O mesmo nome
     em duas regiões (Lagoa, no Algarve e nos Açores) são dois concelhos.
     É a mesma regra da app (movel/src/praias.ts). */
  var TERRAS = null;
  function limpo(s) { return normalizar(s).trim().replace(/\s+/g, ' '); }
  function concelhosDe(q) {
    var n = limpo(q);
    if (n.length < 3) return [];
    if (!TERRAS) {
      var porChave = Object.create(null), vezes = Object.create(null);
      TERRAS = [];
      PRAIAS.forEach(function (p) {
        if (!p.c) return;
        var k = p.c + '|' + p.r;
        if (!porChave[k]) {
          TERRAS.push(porChave[k] = { k: k, nome: p.c, regiao: p.r, praias: [], b: limpo(p.c) });
          vezes[p.c] = (vezes[p.c] || 0) + 1;
        }
        porChave[k].praias.push(p);
      });
      TERRAS.forEach(function (c) { c.repetido = vezes[c.nome] > 1; });
    }
    var iguais = TERRAS.filter(function (c) { return c.b === n; });
    if (iguais.length) return iguais;
    var comecam = TERRAS.filter(function (c) { return c.b.indexOf(n) === 0 || c.b.indexOf(' ' + n) > 0; });
    var nomes = {};
    comecam.forEach(function (c) { nomes[c.nome] = 1; });
    return Object.keys(nomes).length === 1 ? comecam : [];
  }

  /* Um listbox só pode conter `option`, e uma `option` não pode conter nada
     interactivo. Num combobox as opções não se percorrem com o Tab: o foco fica
     na caixa de escrita e é o aria-activedescendant que diz ao leitor de ecrã
     qual está marcada.
     Cada praia leva a nota do dia escolhido, se já se souber: é a pergunta do
     site respondida sem abrir as oito uma a uma. */
  var LUGAR = '<svg class="sugestao__mapa" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4.5 3.5 6.5V19.5L9 17.5l6 2 5.5-2V4.5L15 6.5ZM9 4.5v13M15 6.5v13"/></svg>';
  function linhaDePraia(p, i) {
    var n = notaEm(p), dita = notaDita(n);
    return '<li class="sugestao" role="option" id="sug-' + i + '" aria-selected="false" data-i="' + p.i + '">' +
      '<span class="sugestao__nome">' + esc(p.n) + (p.al ? '<span class="sugestao__alias">' + esc(p.al) + '</span>' : '') + '</span>' +
      '<span class="sugestao__meta">' + esc(p.c || p.r) + (p.m ? '' : ' · rio') + (p.d != null ? ' · ' + distanciaDita(p.d) : '') + '</span>' +
      '<span class="sugestao__nota">' + (n == null ? '' : pastilha(n) + '<span class="visually-hidden">, ' + dita + '</span>') + '</span></li>';
  }
  function distanciaDita(km) { return km < 1 ? 'menos de 1 km' : num(km) + ' km'; }
  function linhaDeConcelho(c, i) {
    return '<li class="sugestao" role="option" id="sug-' + i + '" aria-selected="false" data-c="' + esc(c.k) + '">' +
      '<span class="sugestao__nome">' + esc(c.nome) + '</span>' +
      '<span class="sugestao__meta">' + (c.repetido ? esc(c.regiao) + ' · ' : '') + plural(c.praias.length, 'praia', 'praias') + '</span>' + LUGAR + '</li>';
  }
  /* `arr`: praias e concelhos, pela ordem em que se mostram. */
  /* O TECLADO DO TELEMÓVEL TAPA A PÁGINA SEM A ENCOLHER, e as últimas sugestões ficavam
     por baixo dele. `--cabe` é o que se vê do topo da lista até ao fundo. Com a página
     arrastada, só o `pageTop` quer dizer o mesmo no Safari e no Chrome. */
  var janela = window.visualViewport;
  function caber() {
    if (janela && !lista.hidden) {
      lista.style.setProperty('--cabe', Math.round(janela.pageTop + janela.height - scrollY - lista.getBoundingClientRect().top) + 'px');
    }
  }
  if (janela) ['resize', 'scroll'].forEach(function (e) { janela.addEventListener(e, caber); });

  function mostrarSugestoes(arr, titulo) {
    if (!arr.length) { esconderSugestoes(); return; }
    lista.innerHTML =
      (titulo ? '<li class="sugestao sugestao--titulo" role="presentation"><span class="sugestao__meta">' + esc(titulo) + '</span></li>' : '') +
      arr.map(function (x, i) { return x.praias ? linhaDeConcelho(x, i) : linhaDePraia(x, i); }).join('');
    lista.hidden = false;
    lista.scrollTop = 0;
    caber();
    caixa.setAttribute('aria-expanded', 'true');
    desmarcar();
  }
  /* Quando as notas chegam, preenchem-se no sítio — redesenhar a lista toda
     desmarcava a opção em que a pessoa está com as setas. */
  function notasNaLista() {
    if (lista.hidden) return;
    [].forEach.call(lista.querySelectorAll('.sugestao[data-i]'), function (li) {
      var n = notaEm(PRAIAS[+li.dataset.i]), slot = li.querySelector('.sugestao__nota');
      if (slot && n != null) slot.innerHTML = pastilha(n) + '<span class="visually-hidden">, ' + notaDita(n) + '</span>';
    });
  }
  /* Apontar para uma opção que já não existe é pior do que não apontar para
     nenhuma: o leitor de ecrã fica a anunciar um id fantasma. */
  function desmarcar() {
    marcado = -1;
    caixa.removeAttribute('aria-activedescendant');
  }
  function esconderSugestoes() {
    lista.hidden = true; lista.innerHTML = '';
    caixa.setAttribute('aria-expanded', 'false');
    desmarcar();
  }
  function limparProcura() {
    caixa.value = '';
    el('limpar').hidden = true;
    calar();
    esconderSugestoes();
  }

  /* RECENTES: as últimas praias abertas, só neste aparelho, para a procura
     vazia já ter alguma coisa útil. Ficam de fora a que está aberta e as
     guardadas, que já estão à vista por baixo. */
  function lerRecentes() {
    try {
      var v = JSON.parse(localStorage.getItem('pm:recentes') || '[]');
      return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string'; }) : [];
    } catch (e) { return []; }
  }
  function juntarRecente(p) {
    var id = F.id(p);
    try {
      localStorage.setItem('pm:recentes', JSON.stringify([id].concat(lerRecentes().filter(function (x) { return x !== id; })).slice(0, 8)));
    } catch (e) { }
  }
  function mostrarRecentes() {
    var arr = lerRecentes().map(porId).filter(function (p) { return p && p !== praiaActual && !F.tem(p); }).slice(0, 5);
    arr.forEach(function (p) { p.d = null; p.al = null; });
    if (arr.length) mostrarSugestoes(arr, 'Recentes');
  }

  caixa.addEventListener('focus', function () { if (!caixa.value && lista.hidden) mostrarRecentes(); });
  caixa.addEventListener('click', function () { if (!caixa.value && lista.hidden) mostrarRecentes(); });
  caixa.addEventListener('input', function () {
    el('limpar').hidden = !caixa.value;
    if (!caixa.value.trim()) { calar(); esconderSugestoes(); mostrarRecentes(); return; }
    var r = procurar(caixa.value), terras = concelhosDe(caixa.value);
    /* Quem escreve um concelho quer as praias DELE: primeiro as que têm a palavra
       no nome, depois as melhores do dia, e só então as de fora que calham a
       chamar-se assim («Albufeira do Vilar» fica em Moimenta da Beira). */
    if (terras.length === 1) {
      var dela = terras[0].praias, nome = r.filter(function (p) { return dela.indexOf(p) >= 0; });
      var resto = dela.filter(function (p) { return r.indexOf(p) < 0; })
        .sort(function (a, b) { return (notaEm(b) || 0) - (notaEm(a) || 0) || a.bl - b.bl; }).slice(0, Math.max(0, 5 - nome.length));
      r = nome.concat(resto, r.filter(function (p) { return dela.indexOf(p) < 0; })).slice(0, 7);
    }
    r.forEach(function (p) { p.d = null; });
    /* «Nazaré» é uma praia e um concelho: quem escreve isso e carrega no Enter
       quer a Praia da Nazaré. O concelho fica logo a seguir. */
    var propria = terras.length === 1 && r[0] && limpo(r[0].n).replace(/^praia (d[aeo]s? )?/, '') === terras[0].b;
    r = propria ? [r[0]].concat(terras, r.slice(1)) : terras.concat(r);
    /* «Não encontrei» num <li role=presentation> dentro do listbox não é
       anunciado por leitor nenhum, e dizer aria-expanded="true" sobre uma lista
       sem opções é mentira. A mensagem vai para a região que já é live. */
    if (caixa.value.trim().length >= 2 && !r.length) {
      esconderSugestoes();
      estado.textContent = 'Não encontrei essa praia.';
    } else {
      calar();
      mostrarSugestoes(r);
    }
  });
  on('limpar', 'click', function () { limparProcura(); caixa.focus(); });

  function escolherSugestao(o) {
    if (o.dataset.c) {
      var c = TERRAS.filter(function (x) { return x.k === o.dataset.c; })[0];
      if (c) verConcelho(c);
    } else irAPraia(PRAIAS[+o.dataset.i]);
  }
  caixa.addEventListener('keydown', function (e) {
    var opcoes = [].slice.call(lista.querySelectorAll('.sugestao[role="option"]'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!opcoes.length) return;
      e.preventDefault();
      marcado += (e.key === 'ArrowDown' ? 1 : -1);
      if (marcado < 0) marcado = opcoes.length - 1;
      if (marcado >= opcoes.length) marcado = 0;
      opcoes.forEach(function (o, i) {
        o.setAttribute('aria-selected', i === marcado ? 'true' : 'false');
      });
      caixa.setAttribute('aria-activedescendant', opcoes[marcado].id);
      opcoes[marcado].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Home' || e.key === 'End') {
      if (!opcoes.length) return;
      e.preventDefault();
      marcado = e.key === 'Home' ? 0 : opcoes.length - 1;
      opcoes.forEach(function (o, i) { o.setAttribute('aria-selected', i === marcado ? 'true' : 'false'); });
      caixa.setAttribute('aria-activedescendant', opcoes[marcado].id);
      opcoes[marcado].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      if (!opcoes.length) return;
      e.preventDefault();
      escolherSugestao(opcoes[marcado] || opcoes[0]);
    } else if (e.key === 'Escape') {
      /* Numa caixa de procura o browser apaga o que se escreveu; aqui o primeiro
         Escape só fecha a lista. */
      e.preventDefault();
      if (!lista.hidden) esconderSugestoes(); else limparProcura();
    }
  });

  /* O RATO NÃO PODE TIRAR O FOCO DA CAIXA, e isto tem de ficar ANTES do
     `click`. Uma `<li role="option">` não é focável: ao carregar nela o foco
     sai da caixa para lado nenhum, e o `focusout` aqui em baixo — que existe
     para fechar a lista com Tab — fechava-a entre o carregar e o soltar do
     rato. O `click` chegava a seguir e já não encontrava sugestão nenhuma:
     carregar com o rato não fazia rigorosamente nada, e sem erro.
     `preventDefault` no `mousedown` é o que impede o foco de se mexer. O
     teclado não passa por aqui — chega ao mesmo sítio pelo Enter. */
  lista.addEventListener('mousedown', function (e) {
    if (e.target.closest('.sugestao')) e.preventDefault();
  });

  lista.addEventListener('click', function (e) {
    var b = e.target.closest('.sugestao[role="option"]');
    if (b) escolherSugestao(b);
  });

  /* Uma sugestão em que se carregou já saiu da página quando o clique cá chega, e
     de fora não veio: sem o `isConnected`, fechava a lista que acabou de abrir. */
  doc.addEventListener('click', function (e) {
    if (e.target.isConnected && !e.target.closest('.procura')) esconderSugestoes();
  });

  /* E FECHA QUANDO O FOCO SAI, não só com Escape ou com um clique fora. Sair da
     caixa com Tab deixava a lista aberta: um painel opaco, com z-index 30, por
     cima do que vinha a seguir — nos três Tabs seguintes, o elemento focado
     estava debaixo dela e não se via. E o combobox continuava a anunciar
     `aria-expanded="true"` e um `aria-activedescendant` que já não tinha o foco
     lá dentro. É a WCAG 2.4.11.
     O `relatedTarget` é para onde o foco VAI: se for ainda dentro da procura —
     uma sugestão, por exemplo — não se fecha nada. */
  doc.addEventListener('focusout', function (e) {
    if (!e.target.closest || !e.target.closest('.procura')) return;
    var vai = e.relatedTarget;
    if (vai && vai.closest && vai.closest('.procura')) return;
    esconderSugestoes();
  });

  /* --------------------------------------------------------- geolocalização */
  /* O ÚNICO sítio que pergunta onde estás, e só quando se carrega no alfinete.
     No Mapa do telemóvel leva o mapa até lá; nos outros mostra a lista das mais
     perto (e no computador também leva o mapa, que está ao lado). */

  on('perto', 'click', function () {
    var b = this;
    if (!navigator.geolocation) { estado.textContent = 'Sem acesso à localização.'; return; }
    b.setAttribute('aria-busy', 'true');
    calar();
    navigator.geolocation.getCurrentPosition(function (pos) {
      b.removeAttribute('aria-busy');
      var la = pos.coords.latitude, lo = pos.coords.longitude;
      /* SEM FILTRO DE MAR: quem carrega no alfinete em Bragança tem uma praia
         fluvial a três quilómetros, e mostrar-lhe praias de mar a mais de 50 é a
         única coisa que este botão não pode fazer. */
      var perto = PRAIAS
        .map(function (p) { p.d = distancia(la, lo, p.la, p.lo); p.al = null; return p; })
        .sort(function (x, y) { return x.d - y.d; })
        .slice(0, 6);
      if (!perto.length || perto[0].d > 300) { estado.textContent = 'Não há praias perto de ti.'; return; }
      limparProcura();
      var mostrada = false;
      function mostrar() {
        if (mostrada) return;
        mostrada = true;
        mostrarSugestoes(perto, 'Mais perto de ti');
        pedirNotas(perto, notasNaLista);
        caixa.focus();
      }
      /* No Mapa do telemóvel basta o mapa; se não o houver, vem a lista. */
      var chegaOMapa = TELEMOVEL.matches && mapaAVista() && !emDesenho();
      if (mapaAVista()) {
        abrirMapa().then(function (m) {
          if (m) { m.aqui(la, lo); m.irAPonto(la, lo, 10.2); }
          else if (chegaOMapa) mostrar();
        });
      }
      if (!chegaOMapa) mostrar();
    }, function (e) {
      b.removeAttribute('aria-busy');
      estado.textContent = e.code === 1 ? 'Sem acesso à localização.' : 'Não consegui saber onde estás.';
    }, { timeout: 10000, maximumAge: 300000 });
  });

  /* ------------------------------------------------------------- dados */

  /* Quatro centros meteorológicos independentes em vez de um.
     Medido no Furadouro, mesmo ponto e mesma janela: ECMWF 10,8 · ICON 11,2 ·
     KNMI 12,7 · Météo-France 13,5 · UKMO 13,8 · GFS 16,0 km/h. A dispersão
     entre modelos é de 1,6x, e o modelo por omissão calhava no extremo baixo —
     era por isso que o site dizia menos vento do que os outros sítios.
     Custa 26 KB em vez de 8, num único pedido. */
  var MODELOS = N.MODELOS;

  /* O pedido do CARTÃO: tudo o que ele mostra. As notas de várias praias de uma
     vez pedem-se com o Notas.urlTempo(), que traz só o que a conta usa — a nota
     é a mesma, provado no _source/testar-notas.js. */
  function urlTempo(pontos, dias) {
    var a = [].concat(pontos);
    return 'https://api.open-meteo.com/v1/forecast'
      + '?latitude=' + a.map(function (p) { return p.la; }).join(',')
      + '&longitude=' + a.map(function (p) { return p.lo; }).join(',')
      + '&hourly=temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,'
      + 'wind_direction_10m,cloud_cover,precipitation,precipitation_probability,uv_index,weather_code'
      + '&daily=weather_code,precipitation_sum'
      + '&timezone=auto&forecast_days=' + (dias || 6)
      + '&models=' + MODELOS.join(',');
  }

  function urlMar(pontos, dias) {
    var a = [].concat(pontos);
    return 'https://marine-api.open-meteo.com/v1/marine'
      + '?latitude=' + a.map(function (p) { return p.la; }).join(',')
      + '&longitude=' + a.map(function (p) { return p.lo; }).join(',')
      /* O `sea_level_height_msl` NÃO custa um pedido novo: entra na lista deste,
         que já se faz. Verificado que é maré a sério medindo a amplitude em
         sítios de maré conhecida: Baleares 0,20 m, Furadouro 2,84, Canal de
         Bristol 10,22. */
      + '&hourly=sea_surface_temperature,wave_height,sea_level_height_msl'
      + '&timezone=auto&forecast_days=' + (dias || 6);
  }

  /* Guarda a resposta durante meia hora. Sem isto, cada abertura da página
     eram dois pedidos, e os favoritos passariam a quatro — a Open-Meteo é
     gratuita e sem chave, mas responde 429 a quem abusa. */
  var TTL = 30 * 60 * 1000;

  /* A RESERVA, para quem está na areia com uma barra de rede. O sessionStorage
     acima morre quando o separador fecha; esta cópia fica no localStorage e
     sobrevive. Quando a rede falha, é ela que responde.

     A REGRA, e não tem excepção: uma previsão velha NUNCA é servida sem se
     dizer que é velha e de que horas é. Um site de praia que mostra o sol de
     ontem por baixo de chuva é pior do que um site que não abre. O
     `previsaoDe` guarda a hora e a interface é obrigada a mostrá-la.

     Só a ÚLTIMA praia fica guardada: uma destas respostas são centenas de KB
     (seis dias, hora a hora, quatro modelos) e o localStorage anda nos 5 MB.
     Guardar todas as praias visitadas enchia-o e partia os favoritos. */
  var previsaoDe = null;      /* hora da mais VELHA das respostas servidas da reserva */

  /* A coordenada que vive dentro do URL do pedido. É por ela que a reserva se
     poda: por PRAIA e não por relógio. */
  function coordDoUrl(u) {
    var m = /latitude=([-\d.]+)&longitude=([-\d.]+)/.exec(u || '');
    return m ? m[1] + ',' + m[2] : '';
  }

  function reservaGuardar(url, agora, d) {
    try {
      localStorage.setItem('pm:g:' + url, JSON.stringify({ t: agora, d: d }));
      /* PODA-SE POR PRAIA, e não pelas duas entradas mais recentes.
         Ficavam as duas mais novas do relógio, na ideia de que eram a previsão
         e o mar da mesma praia. Mas o desenho das cores dos favoritos usa o
         mesmo `buscar()` e arranca DEPOIS, portanto ganhava sempre a poda:
         medido, com dois favoritos a reserva da praia que se está a ver nunca
         sobrevivia, e offline dava ecrã vazio. Que é exactamente o cenário
         para que a reserva existe — quem está na areia com uma barra de rede.
         Agora só sai o que for de OUTRA praia. */
      var meu = coordDoUrl(url), fora = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('pm:g:') === 0 && coordDoUrl(k) !== meu) fora.push(k);
      }
      fora.forEach(function (k) { localStorage.removeItem(k); });
    } catch (e) { }
  }

  /* CORTA O QUE JÁ PASSOU. Uma reserva de há cinco dias tem o dia 0 em Agosto
     19, e o cartão chamava-lhe «Hoje» — o nome do dia sai do ÍNDICE, não da
     data, portanto os seis separadores diziam «Hoje, Amanhã, Sexta» sobre dias
     todos passados. A linha «Sem rede, buscada às 13h29» cumpre a regra escrita
     mas está em letra pequena por baixo de seis separadores que afirmam o
     contrário, e quem está na praia lê os separadores.
     Não se deita fora a reserva inteira: uma de ontem ainda traz cinco dias
     bons. Corta-se o que passou e o índice volta a bater certo. */
  function alinharAHoje(d) {
    if (!d || !d.hourly || !Array.isArray(d.hourly.time)) return null;
    var hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    var t = d.hourly.time, corte = 0;
    while (corte < t.length && new Date(t[corte]).getTime() < hoje.getTime()) corte++;
    if (corte >= t.length) return null;          /* está tudo no passado */
    if (!corte) return d;
    function cortar(bloco, n) {
      if (!bloco) return bloco;
      var saida = {}, ref = bloco.time ? bloco.time.length : 0;
      Object.keys(bloco).forEach(function (c) {
        saida[c] = (Array.isArray(bloco[c]) && bloco[c].length === ref)
          ? bloco[c].slice(n) : bloco[c];
      });
      return saida;
    }
    var dias = Math.floor(corte / 24);
    var novo = {};
    Object.keys(d).forEach(function (c) { novo[c] = d[c]; });
    novo.hourly = cortar(d.hourly, corte);
    if (d.daily) novo.daily = cortar(d.daily, dias);
    return novo;
  }

  function reservaLer(url) {
    try {
      var g = JSON.parse(localStorage.getItem('pm:g:' + url) || 'null');
      if (!g || !g.d) return null;
      var d = alinharAHoje(g.d);
      if (!d) { localStorage.removeItem('pm:g:' + url); return null; }
      return { t: g.t, d: d };
    } catch (e) { return null; }
  }

  /* O `semReserva` é para os pedidos que não servem de reserva nenhuma: o
     desenho das cores dos favoritos pede UM dia para várias praias de uma vez,
     e guardar isso ocupava lugar sem nunca poder alimentar um cartão. */
  function buscar(url, semReserva) {
    var agora = new Date().getTime();
    try {
      var c = JSON.parse(sessionStorage.getItem('pm:c:' + url) || 'null');
      if (c && agora - c.t < TTL) {
        /* A RESERVA ACOMPANHA O QUE SE ESTÁ A VER, e não o último pedido que
           foi à rede. Sem esta linha ela só se actualizava quando havia
           `fetch`, portanto rever uma praia que já estava na cache de sessão
           deixava lá a reserva da ANTERIOR: escolhia-se A, escolhia-se B, e ao
           voltar a A a reserva continuava com B. Depois, sem rede, o cartão de
           A abria vazio. E é o cenário para que a reserva existe — quem está na
           areia volta às mesmas duas ou três praias.
           Guarda-se com o `c.t` e não com o `agora`: a linha «Sem rede, esta
           previsão foi buscada às 09h35» tem de dizer quando FOI BUSCADA, e
           não quando alguém voltou a olhar para ela. */
        if (!semReserva) reservaGuardar(url, c.t, c.d);
        return Promise.resolve(c.d);
      }
    } catch (e) { }
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (d) {
      try { sessionStorage.setItem('pm:c:' + url, JSON.stringify({ t: agora, d: d })); } catch (e) { }
      if (!semReserva) reservaGuardar(url, agora, d);
      return d;
    }).catch(function (e) {
      var g = reservaLer(url);
      if (!g) throw e;
      previsaoDe = previsaoDe == null ? g.t : Math.min(previsaoDe, g.t);
      return g.d;
    });
  }

  /* =========================================================== ABRIR UMA ===
     `automatico` é true quando a praia vem do endereço ou da última visita — aí
     não se mexe no foco nem no histórico, porque ninguém pediu nada.

     O CARTÃO ABRE JÁ, com o nome e as notas do ficheiro, e os pormenores (os
     números de cada parte e a maré) entram quando a previsão desta praia chega.
     Sem ficheiro abre à mesma, com o nome, e espera por ela. */
  function escolher(praia, automatico, doMapa) {
    var mudou = praiaActual !== praia;
    praiaActual = praia;
    previsaoDe = null;          /* praia nova: a marca da reserva recomeça */
    semPrevisao = false;
    var focoAoPedir = doc.activeElement;
    limparProcura();
    caixa.blur();
    if (!automatico) juntarRecente(praia);
    /* Quem abriu o /mapa/ fica no /mapa/: a última praia abre-se por trás. */
    if (!automatico || !noMapa()) {
      if (mudou || !automatico) porEndereco(endereco(praia), automatico);
      doc.title = tituloDe(praia);
    }
    aCaminho = true;
    if (praiaDesenhada !== praia && !adiantar(praia)) esperar();
    mapaMostra(praia, automatico, doMapa);

    var pedidos = [buscar(urlTempo(praia))];
    /* A API marinha só responde em pontos com mar. Numa praia de rio o pedido
       nem se faz; noutras pode falhar, e isso não pode deitar a página abaixo. */
    pedidos.push(praia.m
      ? buscar(urlMar(praia)).catch(function () { return null; })
      : Promise.resolve(null));

    Promise.all(pedidos).then(function (r) {
      /* QUEM CHEGA ATRASADO NÃO ESCREVE. Escolher duas praias seguidas com a
         segunda em cache e a rede lenta deixava a resposta ANTIGA chegar por
         último e escrever por cima: título de uma praia, números de outra, e o
         endereço errado gravado para a visita seguinte. */
      if (praiaActual !== praia) return;
      aCaminho = false;
      /* A MESMA PRAIA OUTRA VEZ não é uma pergunta nova. Uma segunda resposta
         para a praia que já está no ecrã — dois toques com a rede lenta —
         voltava ao primeiro dia e fechava a parte que a pessoa tinha acabado de
         abrir, debaixo do dedo dela. Os números refrescam-se; o que a pessoa
         escolheu fica. */
      var mesma = praiaDesenhada === praia;
      var cons = M.consenso(r[0], MODELOS);
      dias = M.agregar(cons, r[1], praia);
      /* O dia e as suas partes vêm juntos do modelo, e a nota do dia JÁ É a
         média delas. Não se volta a chamar classificarDia aqui: havia duas
         fontes para a mesma nota e uma delas ficaria para trás. */
      avaliacoes = dias.map(function (d) { return M.avaliarDia(cons, r[1], praia, d.dia); });
      veredictos = avaliacoes.map(function (a) { return a.v; });
      if (diaEscolhido >= dias.length) diaEscolhido = 0;
      /* Praia nova, pergunta nova: o gesto que abriu o painel foi feito sobre
         um cartão que já não está no ecrã. Ao mudar de DIA não se toca — quem
         abriu a manhã está a comparar manhãs, e fechá-la a cada dia obrigava a
         seis toques para ver seis manhãs. */
      if (!mesma) parteAberta = null;
      praiaDesenhada = praia;
      calar();
      /* As notas destes seis dias passam a valer para o resto do ecrã: as tuas
         praias, a lista, a procura e o mapa. */
      var porDia = {};
      dias.forEach(function (d, i) { porDia[d.dia] = veredictos[i] ? veredictos[i].nota : null; });
      guardarViva(praia, porDia);
      desenhar();
      desenharReserva();
      desenharMapaEListas();
      /* Sem isto o foco ficava no <body> depois de escolher: quem anda de
         teclado tinha de percorrer a página toda outra vez para chegar ao
         resultado que acabou de pedir. Mas a resposta pode demorar segundos
         numa rede móvel, e roubar o foco a quem já está a escrever noutro
         sítio é pior do que não o mover. */
      if (!automatico && (doc.activeElement === focoAoPedir || doc.activeElement === doc.body)) {
        /* `preventScroll` porque mover o foco é para orientar quem usa teclado
           ou leitor de ecrã, não para levar a página a passear. */
        el('resultado').focus({ preventScroll: true });
      }
      guardarUltima(praia);
    }).catch(function (e) {
      if (praiaActual !== praia) return;
      aCaminho = false;
      /* Uma segunda resposta que falha não apaga a primeira, que chegou bem. */
      if (praiaDesenhada === praia && dias.length || usarCopia() && adiantar(praia)) {
        calar();
        /* O cartão está com as notas do ficheiro e a previsão não veio: fica com
           elas, e diz de que horas são. */
        if (avaliacoes[0] && avaliacoes[0].adiantada) {
          previsaoDe = ficheiro.em;
          desenharReserva();
          desenharMare(dias[diaEscolhido]);
          guardarUltima(praia);
        }
        return;
      }
      /* O CARTÃO INTEIRO SAI. Limpar só as avaliações deixava lá os `dias` e os
         `veredictos` da praia anterior: a tira continuava a responder ao clique
         e o cartão passava a dizer o NOME da praia nova por cima dos números, da
         maré e do mapa da antiga — sem nada no ecrã a dizê-lo. */
      esvaziar();
      falhou();
      desenharDias();
      desenharVazio();
    });
  }
  /* Sem previsão nenhuma para mostrar: diz-se uma vez, com o gesto que resolve. */
  var semPrevisao = false;
  function falhou() {
    semPrevisao = true;
    if (!estado.querySelector('.procura__outra')) estado.innerHTML = 'Não consegui ir buscar a previsão. <button class="procura__outra" type="button">Tentar outra vez</button>';
  }
  on('procura-estado', 'click', function (e) {
    if (!e.target.closest('.procura__outra')) return;
    estado.textContent = A_VER;
    semPrevisao = false;
    /* O botão desaparece. O foco não vai para a procura: no telemóvel abria o teclado. */
    el('principal').focus({ preventScroll: true });
    if (!ficheiro) irBuscarNotas();
    if (praiaActual) escolher(praiaActual, true);
    pedirAsTuasDeNovo();
  });

  /* As notas do ficheiro, na forma em que o modelo as daria — sem factores, e
     por isso os blocos ainda não abrem. Devolve false se não há ficheiro. */
  function adiantar(praia) {
    if (!ficheiro || notaDoFicheiro(praia, 0) == null) return false;
    var hoje = [];
    dias = []; veredictos = []; avaliacoes = [];
    for (var i = 0; i < 6; i++) hoje.push(dataDoDia(i));
    var v = function (n) { return { nota: n, cor: N.corDe(n) || 'vermelho', vetos: [], factores: [] }; };
    hoje.forEach(function (iso) {
      var ps = ficheiro.partes(praia.i, iso), vd = v(ficheiro.nota(praia.i, iso));
      dias.push({ dia: iso, mar: !!praia.m, agua: 0 });
      veredictos.push(vd);
      avaliacoes.push({ adiantada: true, v: vd, partes: M.PARTES.map(function (p) { return { id: p.id, nome: p.nome, ini: p.ini, fim: p.fim, v: v(ps[p.id]) }; }) });
    });
    parteAberta = null;
    praiaDesenhada = praia;
    calar();
    desenhar();
    desenharReserva();
    desenharMapaEListas();
    return true;
  }
  /* AINDA SEM NADA DESTA PRAIA, nem no ficheiro: o cartão já é dela, com o nome e a
     estrela, e o mostrador apagado diz que está a ver. O da anterior sai todo.
     Enquanto lá ficava, mudar de dia punha os números de uma debaixo do nome da
     outra, e a estrela guardava a que não se via. */
  var aCaminho = false;   /* a previsão completa desta praia ainda vem a caminho */
  function esperar() {
    esquecer();
    el('resultado').hidden = false;
    el('vazio').hidden = true;
    desenharDias();
    desenharQuem();
    desenharDial(null, A_VER);
    el('v-dial').querySelector('.dial__nota').textContent = '';
    el('v-partes').innerHTML = '<p class="visually-hidden">' + A_VER + '</p>';
    el('v-aviso').hidden = true;
    desenharMare(null);
    desenharSemMar();
    desenharReserva();
    vigiarOnde();
    desenharMapaEListas();
  }
  function notaDoFicheiro(p, i) { return ficheiro ? ficheiro.nota(p.i, isoDe(new Date(new Date().getTime() + i * 864e5))) : null; }

  function guardarUltima(praia) {
    try { localStorage.setItem('pm:praia', JSON.stringify({ id: F.id(praia), n: praia.n })); } catch (e) { }
  }
  /* Os números que estão no ecrã deixam de ser de alguém. */
  function esquecer() {
    dias = []; avaliacoes = []; veredictos = []; parteAberta = null; praiaDesenhada = null; dialEm = null;
    doc.body.removeAttribute('data-cor');
  }
  /* Sem praia no ecrã: nem cartão, nem números que sobrem da anterior. */
  function esvaziar() {
    esquecer();
    el('resultado').hidden = true;
    el('vazio').hidden = false;
    var f = el('v-sem-mar'); if (f) { f.textContent = ''; f.removeAttribute('data-k'); }
  }
  /* O ✕ do cartão (computador), e o Voltar para um ecrã sem praia. */
  function fechar(deVolta) {
    praiaActual = null; previsaoDe = null;
    esvaziar();
    calar();
    if (!deVolta) {
      porEndereco('/');
      try { localStorage.removeItem('pm:praia'); } catch (e) { }
    }
    doc.title = TITULO;
    desenharDias();
    desenharFavoritos();
    desenharVazio();
    mapaMostra(null);
  }
  on('v-fechar', 'click', function () {
    var i = praiaActual && praiaActual.i;
    fechar();
    (doc.querySelector('.melhor[data-i="' + i + '"]') || doc.querySelector('#melhores button') || el('principal')).focus({ preventScroll: true });
  });

  /* ======================================================= O ENDEREÇO ======
     Cada praia tem o seu (/praia-da-rocha/) e o Mapa também (/mapa/). O que a
     pessoa escolhe entra no histórico, para o Voltar desfazer o último passo; o
     que se abre sozinho substitui, para o Voltar não ficar preso. */
  var TITULO = 'Vale a pena ir à praia hoje? — Praiómetro';
  var TITULO_MAPA = 'Mapa das praias de Portugal — Praiómetro';
  function porEndereco(url, substituir, dados) {
    try {
      if (substituir || location.pathname === url) history.replaceState(dados || null, '', url);
      else history.pushState(dados || null, '', url);
    } catch (e) { }
  }
  function noMapa() { return /^\/mapa\/?$/.test(location.pathname); }
  addEventListener('popstate', function () {
    if (!PRAIAS.length) return;
    esconderSugestoes();
    if (noMapa()) { porVista('mapa'); doc.title = TITULO_MAPA; return; }
    porVista('inicio');
    var p = doCaminho();
    if (p) { if (p !== praiaActual) escolher(p, true); else doc.title = tituloDe(p); }
    else if (praiaActual) fechar(true);
    else doc.title = TITULO;
  });

  /* A LINHA DA PREVISÃO GUARDADA. Só aparece quando os números que estão no
     ecrã vieram da reserva, ou seja, quando a rede falhou. Diz a que HORAS
     foram buscados, porque é isso que permite a quem está na areia decidir se
     confia neles. Num dia diferente do de hoje diz também o dia, senão a hora
     sozinha mente por omissão sobre a idade verdadeira. */
  function horaDaPrevisao(ms) {
    var d = new Date(ms);
    return (d.toDateString() === new Date().toDateString() ? 'das ' : 'de ' + d.getDate() + '/' + (d.getMonth() + 1) + ', ') + hora(ms);
  }
  function semRede(ms) { return 'Sem rede. Previsão ' + horaDaPrevisao(ms) + '.'; }
  function desenharReserva() {
    var p = el('v-antiga');
    if (!p) return;
    p.hidden = previsaoDe == null;
    p.textContent = previsaoDe == null ? '' : semRede(previsaoDe);
  }

  /* ---------------------------------------------------------- desenhar */

  function desenhar() {
    el('resultado').hidden = false;
    el('vazio').hidden = true;
    desenharDias();
    desenharVeredicto();
    desenharSemMar();
    vigiarOnde();
  }
  /* O que muda com o dia, ou com uma nota nova, fora do cartão. */
  function desenharMapaEListas() {
    desenharFavoritos();
    desenharVazio();
    notasNaLista();
    pintarMapa();
  }

  /* DE QUEM SÃO AS NOTAS DOS DIAS: da praia aberta; no Mapa do telemóvel, da
     que está marcada nele. Sem nenhuma, os dias levam só o nome. */
  function praiaDosDias() {
    return TELEMOVEL.matches && vista() === 'mapa' ? marcada : praiaActual;
  }
  /* O que eles mudam no ecrã, para quem o ouve: o mapa, o cartão, ou o que está no
     lugar dele. */
  function painelDosDias() {
    if (TELEMOVEL.matches && vista() === 'mapa') return 'mapa';
    return !el('resultado').hidden ? 'veredicto' : TELEMOVEL.matches ? 'retrato' : 'melhores';
  }
  function desenharDias() {
    var p = praiaDosDias(), painel = painelDosDias(), s = '';
    for (var i = 0; i < 6; i++) {
      var iso = dataDoDia(i), n = p ? notaEm(p, i) : null, dela = p && p === praiaActual && veredictos[i];
      if (dela) n = veredictos[i].nota;
      var c = N.corDe(n), dita = c ? (dela ? palavraDoDia(i) : palavra(c, i)).toLowerCase() + ', nota ' + n + ' em 100' : '';
      s += '<button class="dia' + (c ? ' dia--' + c : '') + '" type="button" role="tab" data-i="' + i + '" id="dia-' + i + '"' +
        ' aria-controls="' + painel + '" tabindex="' + (i === diaEscolhido ? '0' : '-1') + '"' +
        ' aria-selected="' + (i === diaEscolhido) + '" aria-label="' + esc(nomeDiaLongo(iso, i) + (dita ? ', ' + dita : '')) + '">' +
        '<span class="dia__nome" aria-hidden="true">' + esc(nomeDiaCurto(iso, i)) + '</span>' +
        (p && !semPrevisao ? pastilha(n, 'dia__nota') : '') + '</button>';
    }
    /* As notas podem chegar com o foco num dia, e o innerHTML tirava-lho. */
    var foco = doc.activeElement && doc.activeElement.closest && doc.activeElement.closest('#dias .dia');
    el('dias').innerHTML = s;
    if (foco) el('dia-' + foco.dataset.i).focus({ preventScroll: true });
    porTopoDoMapa();
    esbocar();
  }
  /* Conta-se do topo do mapa, e não do ecrã: com o teclado do iPhone aberto a página
     sobe por baixo dele, e quem escolhia uma praia ficava sem os botões do mapa. */
  function fundoDosDias() { return Math.round(el('dias').getBoundingClientRect().bottom - el('mapa').getBoundingClientRect().top); }
  /* Os botões pousados no mapa ficam logo abaixo dos dias, e uma frase na linha de
     estado empurra-os para baixo. */
  function porTopoDoMapa() {
    if (TELEMOVEL.matches && vista() === 'mapa') el('mapa').style.setProperty('--mapa-topo', fundoDosDias() + 12 + 'px');
  }
  if (window.MutationObserver) new MutationObserver(porTopoDoMapa).observe(estado, { childList: true });

  function mudarDia(i, focar) {
    diaEscolhido = i;
    desenharDias();
    if (praiaActual && dias.length) { desenharVeredicto(); desenharSemMar(); }
    else if (praiaActual) desenharQuem();
    desenharMapaEListas();
    /* O innerHTML destrói o botão que tem o foco, que passava para o <body>: sem
       o repor, a seta seguinte não fazia nada. */
    if (focar) el('dia-' + i).focus({ preventScroll: true });
  }
  on('dias', 'click', function (e) {
    var b = e.target.closest('.dia');
    if (b) mudarDia(+b.dataset.i, doc.activeElement && doc.activeElement.closest && doc.activeElement.closest('#dias'));
  });
  on('dias', 'keydown', function (e) {
    var novo = null;
    if (e.key === 'ArrowRight') novo = (diaEscolhido + 1) % 6;
    else if (e.key === 'ArrowLeft') novo = (diaEscolhido + 5) % 6;
    else if (e.key === 'Home') novo = 0;
    else if (e.key === 'End') novo = 5;
    if (novo === null) return;
    e.preventDefault();
    mudarDia(novo, true);
  });

  /* De quem é o cartão, e de que dia. */
  function desenharQuem() {
    var iso = dataDoDia(diaEscolhido), cam = el('v-caminho');
    el('veredicto').setAttribute('aria-labelledby', 'dia-' + diaEscolhido);
    el('v-praia').textContent = praiaActual.n;
    /* «Portimão», e quando não é hoje também a data: «Portimão · sábado, 26». */
    var quando = diaEscolhido === 0 ? '' : (diaEscolhido === 1 ? 'amanhã' : diaDaSemana(iso)) + ', ' + new Date(iso + 'T12:00:00').getDate();
    el('v-dia').textContent = [praiaActual.c || praiaActual.r, quando].filter(Boolean).join(' · ');
    desenharEstrela();
    if (cam) cam.href = 'https://www.google.com/maps/dir/?api=1&destination=' + praiaActual.la + ',' + praiaActual.lo;
  }
  function desenharVeredicto() {
    var d = dias[diaEscolhido], v = veredictos[diaEscolhido], a = avaliacoes[diaEscolhido];
    if (!d) return;
    doc.body.setAttribute('data-cor', v.cor);
    desenharQuem();
    desenharDial(v.nota, v.nota == null && a.adiantada ? '' : palavraDoDia(diaEscolhido));
    desenharPartes(a);
    desenharMare(d);
    desenharAvisos(d, v);
    horaDesenhada = new Date().getHours();
  }

  /* Os nomes das partes, declinados. Em português o artigo contrai-se («da
     manhã») e o particípio concorda («a manhã está chumbada»). Uma tabela
     resolve; um corte de string dava «54 contra 40 d manhã», e deu. */
  var NOMES = {
    manha: { com: 'a manhã', de: 'da manhã', alta: 'A manhã', chumbo: 'A manhã está chumbada' },
    tarde: { com: 'a tarde', de: 'da tarde', alta: 'A tarde', chumbo: 'A tarde está chumbada' }
  };

  /* ============================================= as duas partes do dia ====
     A manhã e a tarde são SEMPRE dois blocos, com uma fenda real entre eles.
     Houve uma versão em que os dias iguais apareciam num bloco só — a forma
     mudava consoante o dia — e foi tirada a pedido: duas caixas todos os dias
     são uma coisa que se aprende uma vez e nunca mais surpreende, e a pessoa
     que abre isto de três em três semanas nunca vê o ecrã mudar de feitio.

     O que continua a depender da COR é o que se DIZ, não o que se desenha: a
     frase comparativa por cima («A manhã está melhor») só aparece quando as
     duas partes caem em cores diferentes. Um limiar em pontos seria pior —
     três pontos de diferença estão abaixo dos 5,4 de desvio-padrão do
     desacordo entre os quatro modelos, e o cartão falaria por ruído. */
  function haDados(partes) {
    return !!(partes && partes.length === 2 && partes[0].v && partes[1].v);
  }
  /* Cores diferentes é que é notícia — e é isso, e só isso, que faz o cartão
     abrir a boca por cima dos dois blocos. */
  function coresDiferem(partes) {
    if (!haDados(partes)) return false;
    var a = partes[0].v, b = partes[1].v;
    if (a.nota == null || b.nota == null) return true;
    return a.cor !== b.cor;
  }

  /* Só no dia de hoje, e só depois de a janela fechar. `>=` e não `>`: às 13h
     em ponto a manhã já acabou. */
  function jaPassou(p) {
    return diaEscolhido === 0 && new Date().getHours() >= p.fim;
  }

  function desenharPartes(a) {
    var caixa = el('v-partes');
    if (!caixa) return false;
    var partes = a && a.partes;

    if (!haDados(partes)) {
      caixa.innerHTML = '<p class="partes__sem">Não há previsão para este dia.</p>';
      return false;
    }

    caixa.innerHTML = '<ol class="partes__blocos" role="list">' + partes.map(function (p) {
      var pv = p.v, pp = jaPassou(p);
      var semNota = !pv || pv.nota == null;
      var semDados = semNota && (!pv || !pv.vetos.length);
      var c = semDados ? 'semdados' : pv.cor;
      var pal = semDados ? 'Sem previsão' : PALAVRAS[pv.cor].outro;
      var lido = p.nome + ': ' + (semDados ? 'não há previsão'
        : pal.toLowerCase() + (semNota ? ', ' + pv.vetos[0] : ', nota ' + pv.nota + ' em 100'))
        + (pp ? ', já passou' : '');
      /* Um bloco sem números NÃO é botão: sai como <div>, sem seta e sem
         painel. Não entra no Tab e não anuncia um estado que não tem. Um bloco
         CHUMBADO (sem nota, mas com factores) É botão — é exactamente onde o
         «porquê» mais interessa. */
      var abrivel = temNumeros(p);
      var tag = abrivel ? 'button' : 'div';
      return '<li class="bloco parte--' + c + (semNota ? ' bloco--sem-nota' : '') +
               (pp ? ' bloco--passou' : '') + '" data-parte="' + p.id + '">' +
        '<' + tag + ' class="bloco__cabeca"' + (abrivel
          ? ' type="button" id="cab-' + p.id + '" aria-controls="nums-' + p.id + '"'
            + ' aria-expanded="false"' : '') + '>' +
          /* O nome acessível nomeia o OBJECTO e nunca a acção: quem diz o
             estado é o aria-expanded. */
          '<span class="visually-hidden">' + esc(lido) + '.</span>' +
          '<span class="bloco__nome" aria-hidden="true">' + esc(p.nome) + '</span>' +
          (abrivel ? '<span class="bloco__seta" aria-hidden="true">' + SETA + '</span>' : '') +
          (semDados ? '' : '<span class="bloco__icone" aria-hidden="true">' + ICONES[pv.cor] + '</span>') +
          (semNota ? '' : '<b class="bloco__nota" aria-hidden="true">' + pv.nota + '</b>') +
          '<span class="bloco__palavra" aria-hidden="true">' + (pp ? 'Já passou' : esc(pal)) + '</span>' +
          (semNota && !semDados ? '<span class="bloco__razao" aria-hidden="true">' + esc(pv.vetos[0]) + '</span>' : '') +
        '</' + tag + '>' +
        /* role="group" e NÃO role="region": um region com nome é um LANDMARK, e
           ficavam dois marcos a entrar e a sair do rotor a cada toque, dentro
           de um role="tabpanel" que já é o painel de outro tablist.
           aria-live="off" não é decoração: o #veredicto inteiro é
           aria-live="polite", e sem isto abrir um bloco despejava os cinco
           factores em voz alta por cima do «expandido». */
        (abrivel
          ? '<div class="bloco__numeros" id="nums-' + p.id + '" role="group"' +
            ' aria-label="Números ' + esc(NOMES[p.id].de) + '" aria-live="off" hidden>' +
            numerosDaParte(p, a) + '</div>'
          : '') +
      '</li>';
    }).join('') + '</ol>';
    /* Na MESMA passagem, nunca em duas: senão um dia o painel mostra os
       factores de terça debaixo do cabeçalho de sexta. */
    aplicarAbertura();
    return true;
  }

  /* A palavra do dia. NUNCA repete a palavra das partes quando o dia se parte:
     aí diz «Melhor de manhã» / «Melhor de tarde», que é o que responde a «então
     quando?» sem obrigar ninguém a interpretar um 91. */
  function palavraDoDia(i) {
    var a = avaliacoes[i], v = veredictos[i];
    var partes = a && a.partes;
    /* «Melhor de manhã» só quando as cores DIFEREM. Com os dois blocos a
       aparecerem todos os dias, usar o desenho como critério punha esta
       palavra em todos os cartões, incluindo naqueles em que as duas partes
       são a mesma coisa. */
    if (coresDiferem(partes) &&
        partes[0].v && partes[1].v && partes[0].v.nota != null && partes[1].v.nota != null) {
      return partes[0].v.nota > partes[1].v.nota ? 'Melhor de manhã' : 'Melhor de tarde';
    }
    return palavra(v.cor, i);
  }

  /* A MARÉ, só as horas que caem dentro do dia de praia. Dois terços dos
     extremos acontecem fora das 9h-19h — a preia-mar das 00h27 não interessa a
     ninguém que vá à praia — e listá-los todos era encher a linha com náutica.
     As palavras são as do Instituto Hidrográfico e do curso de nadador-salvador:
     «preia-mar» e «baixa-mar», não «maré alta» e «maré baixa». */
  /* A CURVA, desenhada em SVG à mão. Sem biblioteca — este projecto não tem
     dependências e não vai ter.

     A ESCALA é dos SEIS DIAS e não do dia aberto: normalizar cada dia ao seu
     próprio máximo faria um dia de águas mortas parecer igual a um de águas
     vivas, e essa diferença é a única coisa que a maré tem de real para dizer
     ao longo da semana (a amplitude é 99,6 % do dia).

     NÃO LEVA METROS, e é a mesma razão de antes: o zero desta fonte é o
     geóide, e o Zero Hidrográfico das tabelas portuguesas está ~2,6 m abaixo.
     Uma CURVA não tem esse problema — mostra a forma sem afirmar uma altura.

     E leva o texto por baixo, escondido à vista: um desenho que só existe para
     quem vê não entra neste cartão. */
  /* A altura deixa espaço para os rótulos das horas, que ficam FORA da curva:
     em cima na preia-mar e em baixo na baixa-mar. Sem essa folga, um deles era
     cortado pela borda da tela. */
  /* A LARGURA É MEDIDA, não é uma constante. O `viewBox` era fixo em 300 e o
     `preserveAspectRatio="none"` esticava tudo até à largura do cartão — e
     esticava TAMBÉM as letras. No telemóvel a escala é 1,06 e não se nota; no
     computador é 1,8 e as horas saem deformadas. Medido nas três larguras.
     Agora o viewBox é escrito em pixéis reais: a escala fica a 1 e uma letra
     de 11 px é uma letra de 11 px em qualquer ecrã. */
  var MARE_A = 78, MARE_PAD = 14;

  function pontoMare(largura, hora, v, min, max) {
    var x = MARE_PAD + (hora / 23) * (largura - 2 * MARE_PAD);
    var f = max > min ? (v - min) / (max - min) : 0.5;
    return [x, MARE_A - 22 - f * (MARE_A - 48)];
  }

  function desenharMare(d) {
    var caixa = el('v-mare'), tela = el('v-mare-svg'), txt = el('v-mare-txt');
    if (!caixa || !tela || !txt) return;
    var c = d && d.mareCurva;
    /* TODOS os extremos que a curva mostra, e não só os da janela de praia:
       um desenho com três picos e um só ponto marcado deixa quem olha a
       perguntar porque é que os outros dois não contam. Se estão desenhados,
       são marcados. */
    var ms = (d && d.mares) || [];
    /* Enquanto a previsão completa não chega, o LUGAR da maré fica guardado: sem ele, o
       mapa e o «Como lá chegar» desciam 94 px debaixo do dedo de quem já lhes ia tocar. */
    var espera = !c && aCaminho && !!(praiaActual && praiaActual.m) && (!d || !!(avaliacoes[diaEscolhido] || {}).adiantada);
    caixa.classList.toggle('mare--espera', espera);
    if (!c || !ms.length) { caixa.hidden = !espera; tela.innerHTML = ''; txt.textContent = ''; return; }

    /* O mínimo e o máximo dos seis dias desta praia. */
    var min = Infinity, max = -Infinity;
    dias.forEach(function (x) {
      (x.mareCurva || []).forEach(function (p) {
        if (p.v < min) min = p.v; if (p.v > max) max = p.v;
      });
    });
    if (!(max > min)) { caixa.hidden = true; return; }

    /* Desesconde-se ANTES de medir: um elemento com [hidden] mede zero, e o
       desenho saía todo empilhado no canto esquerdo. */
    caixa.hidden = false;
    var L = Math.max(240, Math.round(tela.getBoundingClientRect().width));
    tela.setAttribute('viewBox', '0 0 ' + L + ' ' + MARE_A);

    var pts = c.map(function (p) { return pontoMare(L, p.h, p.v, min, max); });
    var linha = pts.map(function (p, i) {
      return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
    }).join(' ');
    var chao = MARE_A - 18;
    var area = linha + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + chao
             + ' L' + pts[0][0].toFixed(1) + ' ' + chao + ' Z';

    /* UMA faixa CONTÍNUA, do princípio da manhã ao fim da tarde. Foi pedida
       assim, depois de ter estado partida em duas.
       O que ela diz, e é preciso ser exacto: é o DIA DE PRAIA — das 9h às 19h,
       que é o intervalo de que este cartão fala. NÃO é «as horas que o modelo
       pontua»: essas são duas, 9h-13h e 15h-19h, e as 13h-15h ficam de fora de
       propósito. Essa distinção é de cálculo e vive na /metodologia/, não num
       rectângulo cinzento.
       Os extremos vêm do `Modelo.PARTES` e não de números escritos à mão: no
       dia em que as janelas mudarem, a faixa acompanha. */
    var ps = M.PARTES || [{ ini: 9, fim: 13 }, { ini: 15, fim: 19 }];
    var xIni = pontoMare(L, ps[0].ini, 0, 0, 1)[0];
    var xFim = pontoMare(L, ps[ps.length - 1].fim, 0, 0, 1)[0];
    var faixas = '<rect class="mare__janela" x="' + xIni.toFixed(1) + '" y="0" width="'
      + (xFim - xIni).toFixed(1) + '" height="' + chao + '"/>';

    var marcas = ms.map(function (m) {
      var p = pontoMare(L, m.h + m.min / 60, m.v, min, max);
      var hora = ('0' + m.h).slice(-2) + 'h' + ('0' + m.min).slice(-2);
      var ancora = p[0] < L * 0.25 ? 'start' : (p[0] > L * 0.75 ? 'end' : 'middle');
      /* A hora da BAIXA-MAR vai por baixo do bloco de água, e não em cima
         dele: sobre o azul o texto ficava com um fundo que o medidor de
         contraste não sabe resolver — em SVG não há `background-color` para
         ele subir. Fora do azul, o fundo é o do cartão e a medida é real. */
      var y = m.tipo === 'preia' ? p[1] - 8 : chao + 13;
      return '<circle class="mare__ponto" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3"/>'
        + '<text class="mare__hora" x="' + p[0].toFixed(1) + '" y="' + y.toFixed(1)
        + '" text-anchor="' + ancora + '">' + hora + '</text>';
    }).join('');

    /* A janela vai do topo ao chão e sem cantos redondos: é uma FAIXA DE
       TEMPO, e com cantos e altura própria lia-se como uma caixa pousada por
       cima do desenho. */
    tela.innerHTML = faixas
      + '<path class="mare__area" d="' + area + '"/>'
      + '<path class="mare__linha" d="' + linha + '"/>'
      + marcas;

    txt.textContent = 'Maré: ' + ms.map(function (m) {
      return (m.tipo === 'preia' ? 'preia-mar' : 'baixa-mar') + ' às '
        + ('0' + m.h).slice(-2) + 'h' + ('0' + m.min).slice(-2);
    }).join(', ') + '.';
  }

  /* A largura muda quando a janela muda, e o desenho tem de a acompanhar —
     senão redimensionar o browser deixa a curva com a escala da largura
     anterior, que é o mesmo defeito por outra porta. Adiado, para não redesenhar
     sessenta vezes durante o arrasto. */
  var mareTimer = null;
  addEventListener('resize', function () {
    clearTimeout(mareTimer);
    mareTimer = setTimeout(function () {
      if (dias && dias[diaEscolhido]) desenharMare(dias[diaEscolhido]);
    }, 150);
  });

  function desenharAvisos(d, v) {
    /* Os avisos de CONFORTO saíram do cartão a pedido: o protector solar, o
       vento que se levanta de tarde e o mar cavado a metro e meio. Eram três
       linhas a competir com os dois números que respondem à pergunta, e o
       estado do mar continua a ver-se em «Ver os números», na linha da água.

       O que FICA é o aviso de SEGURANÇA — trovoada, rajadas perigosas, mar
       muito cavado. Esse não é um comentário sobre o conforto do dia: é a
       única coisa no ecrã que pode impedir alguém de se magoar, e tem caixa,
       cor e tom próprios exactamente por isso. */
    var av = el('v-aviso');
    if (!av) return;
    /* Pode vir de um veto (o dia está chumbado) ou de um aviso (o dia está bom
       E há um risco) — desde que a trovoada deixou de vetar, o segundo caso
       existe e é o mais comum. Ler `v.vetos[0]` às cegas dava «Aviso de
       segurança: undefined» num dia de nota 86. */
    if (!v.perigo) {
      av.hidden = true; av.textContent = '';
      av.className = 'veredicto__aviso';   /* senão ficava vermelho para sempre */
      return;
    }
    /* SÓ os perigos, e TODOS eles. Lia-se `vetos[0]`, que é o primeiro veto e
       não o primeiro perigo: num dia de chuva a sério com o mar a 3,2 m, a
       caixa vermelha dizia «chuva quase certa» e escondia o mar. E nomeia-se
       mais do que um, porque quando há dois é quando mais importa. */
    var perigos = v.perigos || [];
    if (!perigos.length) { av.hidden = true; av.textContent = ''; av.className = 'veredicto__aviso'; return; }
    var lista = perigos.length > 1
      ? perigos.slice(0, -1).join(', ') + ' e ' + perigos[perigos.length - 1]
      : perigos[0];
    var texto = 'Aviso de segurança: ' + lista + '.';
    /* Um aviso que não diz o que fazer não serve de nada a quem já está na
       areia — e este aparece ao lado de «Dia de praia». */
    if ((v.avisos || []).indexOf('pode haver trovoada') >= 0) {
      texto += ' Se ouvires trovões, sai da água e da praia.';
    }
    /* A CLASSE ESTAVA MORTA. O `.veredicto__aviso--perigo` existe no CSS desde
       que o aviso de segurança foi separado do de conforto — com um comentário
       a dizer que um veto de trovoada «não pode ser dito no mesmo tom amarelo
       que a água está fria» — e o JavaScript nunca lha punha. Resultado: a
       única coisa no ecrã que pode impedir alguém de se magoar era pintada com
       a cor do desconforto. É aqui, e só aqui, que o TRIÂNGULO cabe: em
       meteorologia ▲ e ▼ já querem dizer tendência, e o triângulo com a
       exclamação é o símbolo de risco de lesão da ANSI Z535.4. Usá-lo para
       dizer «o vento é o que trava o dia» seria gastá-lo no sítio errado. */
    av.className = 'veredicto__aviso veredicto__aviso--perigo';
    av.hidden = false;
    av.innerHTML = '<span class="veredicto__aviso-icone" aria-hidden="true">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
      + ' stroke-linecap="round" stroke-linejoin="round">'
      + '<path d="M12 3.5 22 20H2Z"/><path d="M12 10v4"/><path d="M12 17.2v.1"/></svg></span>'
      + '<span>' + esc(texto) + '</span>';
  }

  /* ============================ os números, repartidos pelas três partes ==
     Uma <table> a sério, com <th scope="col"> nas partes e <th scope="row">
     nos factores: dá «Vento, Tarde, 14» a um leitor de ecrã sem um único
     aria-label escrito à mão. Foi por isso que se preferiu a uma grelha de
     <div> com rótulos escondidos. */

  var SETA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"'
    + ' stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M6 9l6 6 6-6"/></svg>';

  /* Devolve o valor JÁ COM a unidade. Devolve '' — e não '—' — quando não há
     valor, porque uma linha sem valor não chega a ser escrita.

     Precisa do agregado da parte por causa do CALOR: o ecrã mostra a
     temperatura do TERMÓMETRO (`arReal`), que é o que se pede a uma aplicação
     de tempo, enquanto o modelo continua a pontuar a APARENTE — a que inclui
     o vento e a humidade. Medido em 96 partes-dia: diferem 1 °C ou mais em
     90 % dos casos, e a real é em mediana 2 °C mais baixa.
     Por isso a PALAVRA («Calor de praia») continua a vir da aparente: é o
     veredicto do modelo sobre este factor e tem de continuar colada à nota.
     O número é o termómetro; a palavra é a nota. */
  function valorDoFactor(id, f, dp) {
    if (!f || f.valor == null) return '';
    switch (id) {
      /* «Sol: 82% de nuvens» era uma contradição em duas palavras. */
      case 'ceu':   return (100 - Math.round(f.valor)) + '%';
      case 'vento': return Math.round(f.valor) + ' km/h';
      case 'ar':    return Math.round(dp && dp.arReal != null ? dp.arReal : f.valor) + ' °C';
      case 'agua':  return num(f.valor, 1) + ' °C';
      case 'chuva': return Math.round(f.valor) + '%';
    }
    return '';
  }

  /* Os extras vêm do agregado DA PARTE e não do dia. É uma correcção de
     verdade: o painel antigo lia as rajadas, o termómetro e os milímetros do
     dia inteiro e mostrava-os por cima de colunas de manhã e de tarde — a
     mesma classe de mentira que repartir a água seria. A ondulação está aqui
     porque o avaliarDia a copiou do dia para dentro da parte ANTES de a
     pontuar: é o número que a conta usou. */
  function extraDoFactor(f, dp) {
    if (!dp) return '';
    if (f.id === 'vento' && dp.rajada) return 'rajadas até ' + Math.round(dp.rajada) + ' km/h';
    if (f.id === 'agua' && dp.ondas != null) {
      return M.palavrasOndas(dp.ondas).toLowerCase() + ' (' + num(dp.ondas, 1) + ' m)';
    }
    /* «ATÉ 2,2 mm» era mentira, e era a mentira que fazia a chuva parecer pouca:
       o `mm` do modelo é a SOMA da janela inteira (modelo.js, na agregação), não
       um tecto horário. Uma tarde com 2,2 mm ao todo é o que chega para o veto
       de «chuva a sério» — e medido contra o ERA5, quando o site prevê isso e
       diz que é pouco provável, choveu mesmo em 83% dos casos. Dizer «até»
       convidava a ler o veto como exagero. */
    if (f.id === 'chuva' && dp.mm) return num(dp.mm, 1) + ' mm ao todo';
    return '';
  }

  /* A LEI DO CARTÃO, feita ESTRUTURA e não vigilância: sem valor OU sem
     palavra, a linha inteira não sai. Não há caminho neste ficheiro que
     produza um número sem a palavra ao lado. */
  /* O TRIÂNGULO, na linha do valor mau e mais nada — pedido assim. Vai a
     `--amarelo`, que é a cor do DESCONFORTO neste cartão, e nunca a
     `--vermelho`, que é a da SEGURANÇA e vive no aviso de trovoada. São dois
     triângulos com dois significados, e o que os separa é a cor e a caixa:
     este anda solto ao lado de um nome, aquele vem dentro de uma caixa
     vermelha com texto a dizer «Aviso de segurança».
     Leva texto para quem ouve, porque um símbolo sozinho não diz nada a um
     leitor de ecrã — e a lei deste cartão é que nenhum número aparece sem a
     sua palavra. */
  var TRIANGULO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"'
    + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M12 4 21.5 20.5H2.5Z"/><path d="M12 10.5v4"/><path d="M12 17.6v.1"/></svg>';

  function linhaDoFactor(f, dp, fraco) {
    var v = valorDoFactor(f.id, f, dp);
    if (!v || !f.texto) return '';
    /* «Sem chuva à vista · 1,8 mm ao todo» é uma linha a contradizer-se, e o
       triângulo que agora a acompanha torna isso gritante. A palavra da chuva
       sai da PROBABILIDADE (abaixo de 10 % diz que não há chuva à vista) e os
       milímetros vêm de outro sítio. Se há milímetros previstos, não se pode
       dizer que não há chuva à vista. */
    var texto = f.texto;
    if (f.id === 'chuva' && dp && dp.mm > 0 && texto === 'Sem chuva à vista') {
      texto = 'Pode cair um aguaceiro';
    }
    /* Sem sufixos: «96% de céu limpo» e «0% de hipótese» eram três palavras a
       explicar um número que a linha já nomeou. A palavra por baixo diz o que
       o número quer dizer, e é para isso que ela existe. */
    var ex = extraDoFactor(f, dp);
    return '<li class="nums__linha' + (fraco ? ' nums__linha--fraco' : '') + '">'
      + '<span class="nums__icone" aria-hidden="true">' + (ICONES_FACTOR[f.id] || '') + '</span>'
      /* O texto para quem ouve fica FORA do `.nums__nome`, e é de propósito:
         dentro dele colava-se ao nome e qualquer código que lesse o nome
         recebia «Vento, ponto fraco». Apanhou-me duas vezes — a asserção da
         ordem dos factores e a guarda nova — e essas são as vezes em que dei
         por isso. O nome fica um nó limpo.
         E «ponto fraco» e não «é o que trava»: há linhas marcadas ao mesmo
         tempo, e aí o singular exclusivo seria mentira. */
      /* O TRIÂNGULO vai DENTRO do nome, para ficar na mesma linha que ele: dois
         itens de grelha na mesma coluna empilham um por baixo do outro, e foi
         o que aconteceu à primeira. Como é um SVG com aria-hidden, não
         acrescenta uma única letra ao `textContent` do nome.
         O TEXTO para quem ouve vai FORA, e é aí que está a diferença: lá
         dentro colava-se ao nome e quem lesse o nome recebia «Vento, ponto
         fraco». Apanhou-me duas vezes — a asserção da ordem dos factores e a
         guarda nova. É `position: absolute`, portanto não ocupa célula nenhuma.
         E «ponto fraco» e não «é o que trava»: há linhas marcadas ao mesmo
         tempo, e aí o singular exclusivo seria mentira. */
      + '<span class="nums__nome">' + esc(f.nome)
        + (fraco ? '<span class="nums__mau">' + TRIANGULO + '</span>' : '') + '</span>'
      + (fraco ? '<span class="visually-hidden">, ponto fraco</span>' : '')
      + '<span class="nums__valor">' + esc(v) + '</span>'
      + '<span class="nums__palavra">' + esc(texto)
        + (ex ? ' <span class="nums__extra">· ' + esc(ex) + '</span>' : '') + '</span>'
      + '</li>';
  }

  /* Um bloco só é botão se tiver mesmo alguma coisa para mostrar. Um botão que
     abre um painel vazio, ou cheio de travessões, é uma mentira. */
  function temNumeros(p) {
    return !!(p && p.v && p.v.factores && p.v.factores.some(function (f) {
      return f.valor != null && f.texto;
    }));
  }

  /* A ordem em que os factores se lêem. NÃO é a do peso na nota — o vento pesa
     34 e o sol 26 — mas é a ordem por que se pensa num dia de praia: primeiro
     olha-se para o céu, depois para o calor, e só depois para o vento.
     Por isso o painel também já não diz «por ordem do que mais pesa»: dizia-o
     quando a ordem era essa, e uma linha dessas por cima desta lista passaria
     a mentir. Quem quiser os pesos tem-nos na /metodologia/. */
  var ORDEM = ['ceu', 'ar', 'vento', 'agua', 'chuva'];

  /* QUAL DAS MÉTRICAS NÃO ESTÁ BOA. Era a pergunta que o painel não respondia:
     cinco linhas com cinco escalas diferentes — 83% de sol, 18 km/h de vento,
     30 °C — e ninguém tem de saber de cor qual é boa e qual é má.

     Houve aqui uma frase por cima da lista a nomear o culpado. Saiu a pedido: o
     que se quer é a MARCA na linha do valor mau, e mais nada.

     O corte é 0,40 e NÃO é um número novo: é o mesmo com que o modelo despromove
     um dia de verde para amarelo quando um factor sozinho está fraco de mais
     (modelo.js). Daí sai uma garantia que não é estatística, é a mesma condição
     escrita duas vezes: NUM BLOCO VERDE NUNCA APARECE MARCA NENHUMA. Um dia bom
     abre o painel exactamente como abria.

     Marcam-se TODOS os fracos e não só o pior: a pergunta é «qual dos valores
     não está bom», e num dia mau pode ser mais do que um.

     A ÁGUA entra, ao contrário do que o modelo faz no seu factor limitante —
     onde ela está de fora por uma razão que é sobre o DIA («o mar gelado impede
     o banho, não impede o dia de praia»). Aqui a marca é sobre O NÚMERO daquela
     linha, e uma água a 14 °C é um número mau, diga-se o que se disser sobre o
     dia. Medido em 11 550 partes-dia com água verdadeira: ela seria o pior dos
     cinco em 24% dos casos, e nunca era apontada. */
  var FRACO_RACIO = 0.40;

  /* E O QUE UM VETO NOMEIA, sempre. Sem isto havia um buraco que se via: o
     cartão dizia «O dia está chumbado: chuva a sério» e a linha da chuva ficava
     LIMPA. A razão é que a chuva se pontua pela PROBABILIDADE e o veto dispara
     pelos MILÍMETROS — 17% de hipótese dá rácio 0,76, muito acima do corte,
     enquanto os 2 mm acumulados chumbam o dia. Os milímetros nunca entram na
     nota, portanto o rácio nunca os podia ver.
     Entram os vetos da PARTE sempre, e os do DIA só quando esta parte contribui
     mesmo para eles. O dia pode chumbar com as duas partes sãs, porque os
     milímetros SOMAM-SE ao longo do dia — 1,2 mm de manhã e 1,2 à tarde passam
     as duas e o dia chumba nos 2 — e é justamente esse o caso em que a
     contradição aparecia. Mas se a chuva toda cair de manhã, uma tarde com
     0 mm não pode levar triângulo por cima de «Sem chuva à vista»: isso seria
     trocar uma contradição por outra.
     Os restantes vetos agregam-se por máximo ou mínimo, não por soma, portanto
     a parte que os provoca tem-nos como veto seu e já entra pela primeira via. */
  var VETO_FACTOR = {
    'chuva quase certa': 'chuva', 'chuva a sério': 'chuva',
    'vento demasiado forte': 'vento', 'rajadas perigosas': 'vento',
    'frio a mais': 'ar', 'mar muito cavado': 'agua'
  };

  function factoresVetados(p, a) {
    var fora = {};
    ((p && p.v && p.v.vetos) || []).forEach(function (t) {
      if (VETO_FACTOR[t]) fora[VETO_FACTOR[t]] = 1;
    });
    /* O VETO DO DIA SÓ DESCE ÀS PARTES SE NENHUMA JÁ O CARREGAR. É a mesma
       regra da nota, aplicada à marca: a chuva soma-se ao longo do dia, e um
       dia pode chumbar com as duas metades sãs — nesse caso a marca tem de
       aparecer algures, e desce. Mas quando UMA das partes já está vetada pela
       chuva, descer também à outra é acusar duas vezes o mesmo: dava um
       triângulo na Chuva de uma tarde verde com 0,1 mm ao todo, ao lado de uma
       manhã já vetada. Abaixo de FRACO_MM a chuva daquela parte não chega para
       a marcar por si — foi isso que os 16 128 partes-dia mediram.

       A CONDIÇÃO É SÓ `jaMarcada[id]`, e esteve mais complicada do que devia:
       tinha pendurado um `&& !(p.v.vetos.length)`, na ideia de não roubar as
       marcas a uma parte vetada. Mas isso deixava uma parte com um veto de
       VENTO herdar também o de CHUVA do dia — e a guarda apanhou-o, numa tarde
       com 0,1 mm ao lado de uma manhã com 0,5 mm. As marcas próprias da parte
       já entraram no `forEach` de cima; esta passagem só trata das do dia. */
    var jaMarcada = {};
    ((a && a.partes) || []).forEach(function (q) {
      ((q.v && q.v.vetos) || []).forEach(function (t) {
        if (VETO_FACTOR[t]) jaMarcada[VETO_FACTOR[t]] = 1;
      });
      if (q.d && q.d.mm >= FRACO_MM) jaMarcada.chuva = 1;
    });
    ((a && a.v && a.v.vetos) || []).forEach(function (t) {
      var id = VETO_FACTOR[t];
      if (!id) return;
      if (jaMarcada[id]) return;
      if (id === 'chuva' && !(p && p.d && p.d.mm > 0)) return;   /* esta parte não deu chuva nenhuma */
      fora[id] = 1;
    });
    return fora;
  }

  /* E MILÍMETROS BASTANTES, mesmo sem veto. A chuva pontua-se pela
     PROBABILIDADE, e 12% de hipótese dá rácio alto — mas «0,8 mm ao todo» é
     água a cair em cima de quem lá está. Sem isto, uma tarde com chuva prevista
     e sem veto ficava sem marca nenhuma.

     0,5 mm não é um número escolhido a gosto. Medido em 16 128 partes-dia
     (16 praias, Maio a Outubro de 2023, 2024 e 2025, previsão arquivada dos
     mesmos quatro modelos contra o que o ERA5 registou):

        mm previstos   parte-dia acabou com >= 0,5 mm
        zero                 0,7 %
        0 a 0,3             23,9 %
        0,3 a 0,8           49,8 %
        0,8 a 1,5           64,1 %
        1,5 a 2             77,4 %
        2 ou mais           93,2 %   <- é aqui que o veto dispara

     O joelho está nos 0,5: acima disso acerta 75% e marca 7,0% das partes-dia.
     A 0,2 marcaria 11,1% e acertaria 63,2% — demasiada marca para o que diz. */
  var FRACO_MM = 0.5;

  function eFraco(f, vetados, dp) {
    if (!f) return false;
    if (vetados && vetados[f.id]) return true;
    if (f.id === 'chuva' && dp && dp.mm >= FRACO_MM) return true;
    return !!(f.pontos != null && f.peso && (f.pontos / f.peso) < FRACO_RACIO);
  }

  function numerosDaParte(p, a) {
    /* Os que não estão na ORDEM vão para o fim em vez de desaparecerem. Uma
       lista de ids escrita à mão é uma armadilha: no dia em que alguém
       renomear um factor, ou acrescentar um sexto, esta linha impede que ele
       se evapore do ecrã em silêncio. */
    var fs = p.v.factores.slice().sort(function (x, y) {
      var ix = ORDEM.indexOf(x.id), iy = ORDEM.indexOf(y.id);
      return (ix < 0 ? ORDEM.length : ix) - (iy < 0 ? ORDEM.length : iy);
    });
    var vetados = factoresVetados(p, a);
    return '<ul class="nums" role="list">'
      + fs.map(function (f) { return linhaDoFactor(f, p.d, eFraco(f, vetados, p.d)); }).join('')
      + '</ul><p class="nums__ordem">'
      + '<a href="/metodologia/">Como isto decide</a></p>';
  }

  function aplicarAbertura() {
    var caixa = el('v-partes');
    if (!caixa) return;
    var cabs = caixa.querySelectorAll('button.bloco__cabeca');
    for (var i = 0; i < cabs.length; i++) {
      var li = cabs[i].parentNode;
      var painel = li.querySelector('.bloco__numeros');
      var aberto = li.getAttribute('data-parte') === parteAberta;
      cabs[i].setAttribute('aria-expanded', aberto ? 'true' : 'false');
      /* `hidden` e não altura zero nem visibility: fica fora da árvore de
         acessibilidade e fora do Tab, e o [hidden]{display:none!important}
         garante-o mesmo contra uma regra de autor. */
      if (painel) painel.hidden = !aberto;
    }
  }

  on('v-partes', 'click', function (e) {
    var b = e.target.closest && e.target.closest('button.bloco__cabeca');
    if (!b) return;
    /* NÃO se mexe no scroll da página. Houve aqui um `window.scrollBy` a
       compensar a diferença de altura, para o bloco tocado ficar no mesmo
       píxel. Fazia duas coisas erradas ao mesmo tempo, e as duas medidas:

         · atirava o ecrã inteiro. Com a manhã aberta, tocar na tarde dava
           `scrollY` −248 no telemóvel e −291 no computador, e o nome da praia
           saltava para baixo esses mesmos pixéis. Era isto que se via.
         · e nem chegava ao alvo: pedia 374 px de compensação com 248 de scroll
           acima, ficava cortado no limite, e a cabeça tocada ainda fugia 126.

       Sem ele o ecrã fica onde está, sempre. O que se move é o CONTEÚDO — o
       bloco da tarde sobe para o lugar que a manhã deixou —, que é o que um
       acordeão faz e o que toda a gente já viu fazer. */
    var id = b.parentNode.getAttribute('data-parte');
    parteAberta = (parteAberta === id) ? null : id;
    aplicarAbertura();
  });

  /* Escape com o foco no bloco ou dentro do painel (há lá um link) fecha e
     devolve o foco à cabeça. As setas NÃO são apanhadas aqui: pertencem à tira
     dos dias, e é lá que estão. */
  on('v-partes', 'keydown', function (e) {
    if (e.key !== 'Escape' || !parteAberta) return;
    var b = el('cab-' + parteAberta);
    parteAberta = null;
    aplicarAbertura();
    if (b) b.focus();
  });

  /* SÓ quando não há mar. A atribuição aos dados, que partilhava esta linha,
     passou para o rodapé da página — a licença da Open-Meteo exige que a
     atribuição exista e se veja, não que esteja dentro do cartão, e o rodapé
     leva também a referência ao DWD que a documentação marinha pede.
     O que fica é a única parte que era informação sobre ESTA praia: sem ela, a
     ausência do factor «Água do mar» lá dentro dos números lê-se como avaria. */
  function desenharSemMar() {
    /* Que é de rio sabe-se logo; que faltam os dados do mar, só com a previsão. */
    var p = el('v-sem-mar'), d = dias[diaEscolhido], rio = !!praiaActual && !praiaActual.m;
    if (!p) return;
    if (!d && !rio) { p.textContent = ''; p.removeAttribute('data-k'); return; }
    /* A chave existe porque isto vive dentro de uma região aria-live="polite":
       reescrever a mesma frase a cada mudança de dia fazia o leitor de ecrã
       repeti-la seis vezes a percorrer a semana. */
    var k = rio ? 'rio' : d.agua == null ? 'sem' : 'mar';
    if (p.getAttribute('data-k') === k) return;
    /* A mesma frase para um rio, uma ria, uma lagoa, e o mar quando os dados dele falham. */
    p.textContent = k === 'mar' ? '' : 'Sem dados da água nesta praia.';
    p.setAttribute('data-k', k);
  }

  /* ---------------------------------------------------------- favoritos */

  /* UM FICHEIRO QUE NÃO CHEGA NÃO PODE LEVAR A PÁGINA. O favoritos.js e o
     conta.js carregam antes deste, e quando um deles falhava — ligação que
     cai a meio, um bloqueador, um deploy a meio — o `F.aoMudar` e o
     `C.aoMudar` lá em baixo davam TypeError ao nível de cima: morria tudo o
     que vem depois, incluindo o fetch da lista de praias, e não havia procura
     nem previsão. Aconteceu a 28 nov com o conta.js. Cada um tem agora um
     substituto inerte, e a previsão não depende de nenhum dos dois.

     Sem um dos dois, a ESTRELA ESCONDE-SE. Sem o favoritos.js não há onde
     guardar. Sem o conta.js não se sabe se há sessão, e quem a tem marcava
     uma praia que não chegava à conta nem ficava na fila: na visita seguinte
     a conta — que manda depois da primeira fusão — desfazia-a. As praias já
     guardadas continuam na tira. A secção 5c do verificar.py bloqueia cada um. */
  var F = window.Favoritos || {
    /* A chave faz falta à mesma — as notas, o endereço e a última praia
       vivem dela — e é a do favoritos.js e do _build/lib/slug.js. */
    id: function (p) { return p ? Number(p.la).toFixed(4) + ',' + Number(p.lo).toFixed(4) : ''; },
    lista: function () { return []; },
    tem: function () { return false; },
    limite: 0,
    alternar: function () { },
    fundir: function () { return { lista: [], deixados: [] }; },
    substituir: function () { return { lista: [], deixados: [] }; },
    guardarAntesDeEntrar: function () { },
    reporDeAntesDeEntrar: function () { return false; },
    esquecerDeAntesDeEntrar: function () { },
    resolver: function () { return []; },
    aoMudar: function () { }
  };
  if (!(window.Favoritos && window.Conta) && el('v-estrela')) el('v-estrela').hidden = true;
  /* Nome curto para o chip: «Praia de Matosinhos» não cabe seis vezes numa
     tira de telemóvel, e quem a guardou sabe bem qual é. */
  function curto(n) {
    return n.replace(/^Praia (Fluvial )?(da |de |do |dos |das )?/, '').replace(/^Prainha d[ao] /, '');
  }

  function desenharEstrela() {
    var b = el('v-estrela');
    if (!praiaActual) return;
    var marcada = F.tem(praiaActual);
    b.setAttribute('aria-pressed', marcada ? 'true' : 'false');
    el('v-estrela-texto').textContent = marcada ? 'Guardada' : 'Guardar';
    /* O rótulo nomeia o OBJECTO, não a acção. Com «Remover…» mais
       aria-pressed="true" o leitor de ecrã dizia «Remover Carcavelos das tuas
       praias, botão, premido» — e ninguém percebe se acabou de guardar ou de
       apagar. Fixo no objecto, lê-se «Guardar Carcavelos…, premido». */
    b.setAttribute('aria-label', 'Guardar ' + praiaActual.n + ' nas tuas praias');
  }

  on('v-estrela', 'click', function () {
    if (!praiaActual) return;
    var r = F.alternar(praiaActual);
    /* Quando dá 'cheio' nada muda, e portanto o F.aoMudar não dispara: sem esta
       mensagem quem não vê carregava na estrela e não recebia retorno nenhum. */
    avisar(r === 'cheio'
      ? 'Já tens ' + F.limite + ' praias guardadas. Tira uma da lista para guardares esta.'
      : '');
    if (r === 'cheio') { desenharEstrela(); desenharFavoritos(); }
  });

  /* AS TUAS PRAIAS, com a nota do dia escolhido: saltar entre elas é um toque, e
     compará-las não precisa de nenhum. */
  function desenharFavoritos() {
    var arr = PRAIAS.length ? F.resolver(PRAIAS) : [];
    el('favoritos').hidden = !arr.length;
    if (!arr.length) return;
    var ul = el('favoritos-lista'), rolado = ul.scrollLeft;
    ul.innerHTML = arr.map(function (p) {
      var n = notaEm(p), dita = notaDita(n);
      return '<li><button class="fav" type="button" data-id="' + esc(F.id(p)) + '"' + (praiaActual === p ? ' aria-current="true"' : '') +
        ' aria-label="' + esc(p.n + (p.m ? '' : ', praia de rio') + (dita ? ', ' + dita : '')) + '">' +
        '<span class="fav__nome">' + esc(curto(p.n)) + '</span>' + pastilha(n, 'fav__nota') + '</button></li>';
    }).join('');
    ul.scrollLeft = rolado;
  }

  on('favoritos-lista', 'click', function (e) {
    var b = e.target.closest('.fav'), p = b && porId(b.dataset.id);
    if (!p) return;
    escolher(p);
    var novo = el('favoritos-lista').querySelector('[data-id="' + F.id(p) + '"]');
    if (novo) novo.focus({ preventScroll: true });
  });

  /* Com o Tab, a praia que recebe o foco vem inteira para o ecrã: o encaixe da tira
     (scroll-snap) desfazia o que o browser rolava. Só com o teclado: rolar debaixo
     de um dedo mudava o que ele estava a tocar. */
  on('favoritos-lista', 'focusin', function (e) {
    if (e.target.matches(':focus-visible')) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  /* ------------------------------------------- as notas pedidas agora
     A conta é a MESMA do cartão grande (avaliarDia: a média da manhã e da
     tarde): com a nota à vista, «31» no chip e «32» no cartão aberto seria um
     defeito à vista de toda a gente. Todas as que faltam vão num único par de
     pedidos, com os seis dias, e o que se guarda são só as notas. */
  var notasPedidas = {};    /* id -> true enquanto o pedido não volta */
  try { vivas = JSON.parse(sessionStorage.getItem('pm:vivas') || '{}') || {}; } catch (e) { }

  function pedirNotas(arr, depois, mesmoComFicheiro) {
    var agora = new Date().getTime(), datas = [0, 1, 2, 3, 4, 5].map(function (i) {
      var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return isoDe(d);
    });
    var falta = arr.filter(function (p) {
      var v = p && vivas[F.id(p)];
      return p && !notasPedidas[F.id(p)] && !(v && agora - v.t < TTL) && (mesmoComFicheiro || !ficheiro || ficheiro.nota(p.i, datas[0]) == null);
    }).slice(0, 60);
    if (!falta.length) return Promise.resolve(0);
    falta.forEach(function (p) { notasPedidas[F.id(p)] = true; });
    var mar = falta.filter(function (p) { return p.m; });
    function pedir(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
    return Promise.all([pedir(N.urlTempo(falta, 6)), mar.length ? pedir(N.urlMar(mar, 6)).catch(function () { return null; }) : null])
      .then(function (r) {
        N.doLote(falta, r[0], r[1], datas).forEach(function (porDia, j) {
          var n = {};
          datas.forEach(function (iso, k) { n[iso] = porDia[k][0]; });
          guardarViva(falta[j], n);
        });
        try { sessionStorage.setItem('pm:vivas', JSON.stringify(vivas)); } catch (e) { }
        return falta.length;
      }, function (erro) { return erro instanceof TypeError ? -1 : 0; })   /* -1: foi a rede, e o pedido nem saiu daqui */
      .then(function (quantas) {
        falta.forEach(function (p) { delete notasPedidas[F.id(p)]; });
        if (quantas > 0 && depois) depois();
        return quantas;
      });
  }
  function notasDosFavoritos() {
    pedirNotas(PRAIAS.length ? F.resolver(PRAIAS) : [], desenharMapaEListas, true);
  }
  /* No Mapa do telemóvel os dias são os da praia marcada: chegando notas, mudam com ele. */
  function chegaramAoMapa() {
    if (painelDosDias() === 'mapa') desenharDias();
    desenharMapaEListas();
  }
  /* A rede voltou, e as que se pedem à parte só se pediram uma vez: as guardadas e a marcada. */
  function pedirAsTuasDeNovo() {
    notasDosFavoritos();
    if (marcada && painelDosDias() === 'mapa') pedirNotas([marcada], chegaramAoMapa, true);
  }

  /* SEM O FICHEIRO (o Worker falhou, ou a cópia já não serve) o mapa pede ao vivo
     uma AMOSTRA do que está à vista: as praias mais afastadas umas das outras, 48
     de cada vez, até o ecrã estar servido. Nunca mais de 140 por minuto: a
     Open-Meteo é gratuita e dá 600 chamadas por minuto a cada endereço. */
  var aEsperaDoFicheiro = true, gastas = [], aCompletar = false;
  function aVista() {
    if (mapaGrande && mapaAVista()) {
      var v = mapaGrande.visiveis();
      /* com o país à vista, também as ilhas: a melhor nota delas está nas caixas ao lado */
      if (mapaGrande.emCasa()) PRAIAS.forEach(function (p) { if (!!p.m === (tipo === 'mar') && D.folhaDe(p) !== 'continente') v.push(p.i); });
      return v;
    }
    return PRAIAS.filter(function (p) { return p.m; }).map(function (p) { return p.i; });
  }
  function completarNotas() {
    if (ficheiro || aEsperaDoFicheiro || aCompletar || doc.hidden || !PRAIAS.length) return;
    if (!mapaAVista() && !(TELEMOVEL.matches && !praiaActual)) return;
    var agora = new Date().getTime();
    gastas = gastas.filter(function (g) { return agora - g.t < 60000; });
    var livres = 140 - gastas.reduce(function (s, g) { return s + g.n; }, 0);
    var todas = aVista(), com = [], sem = [];
    todas.forEach(function (i) { (notaEm(PRAIAS[i], 0) == null ? sem : com).push(PRAIAS[i]); });
    if (livres < 20 || !sem.length || com.length >= 120) {
      if (com.length) chegaram();
      else if (sem.length && !praiaActual) falhou();   /* já se pediu tudo o que se podia neste minuto, e não veio nada */
      return;
    }
    var kx = Math.cos(39.5 * Math.PI / 180), lote = [], quantas = Math.min(48, livres, sem.length, 120 - com.length);
    var longe = sem.map(function (p) {
      return com.reduce(function (m, q) { return Math.min(m, Math.pow((p.lo - q.lo) * kx, 2) + Math.pow(p.la - q.la, 2)); }, Infinity);
    });
    while (lote.length < quantas) {
      var k = 0;
      for (var i = 1; i < sem.length; i++) if (longe[i] > longe[k]) k = i;
      var x = sem[k];
      lote.push(x); longe[k] = -1;
      for (var j = 0; j < sem.length; j++) if (longe[j] >= 0) longe[j] = Math.min(longe[j], Math.pow((x.lo - sem[j].lo) * kx, 2) + Math.pow(x.la - sem[j].la, 2));
    }
    var gasto = { t: agora, n: lote.length };
    gastas.push(gasto);
    aCompletar = true;
    pedirNotas(lote, chegaramAoMapa).then(function (n) {
      aCompletar = false;
      /* O que não chegou à Open-Meteo não conta para o limite dela: senão, quem insistia
         sem rede ficava um minuto sem notas depois de ela voltar. */
      if (n < 0) gastas = gastas.filter(function (g) { return g !== gasto; });
      if (n > 0) { chegaram(); completarNotas(); }
      else if (PRAIAS.some(function (p) { return notaEm(p) != null; })) chegaram();
      else if (usarCopia()) { calar(); desenharDias(); desenharMapaEListas(); }
      else if (!praiaActual) falhou();
    });
  }

  /* =================================================== SEM PRAIA ABERTA ====
     No computador, as melhores do que o mapa mostra. No telemóvel, na primeira
     visita, Portugal com as notas do dia. */
  /* Sem o desenho.js (uma ligação que cai a meio) fica-se sem o desenho e sem as
     ilhas ao lado do mapa, e mais nada: a procura, o cartão e o mapa continuam. */
  var D = window.Desenho || {
    FOLHAS: { continente: { caixa: [0, 0, 1, 1] }, acores: { caixa: [0, 0, 1, 1] }, madeira: { caixa: [0, 0, 1, 1] } },
    folhaDe: function (p) { return p.r === 'Açores' ? 'acores' : p.r === 'Madeira' ? 'madeira' : 'continente'; },
    folha: function () { return { pontos: [] }; },
    svg: function () { return ''; }
  };
  var ESCURO = matchMedia('(prefers-color-scheme: dark)');

  /* Até cinco, uma por concelho, e só as que valem a viagem. */
  function melhores(indices, dia) {
    var vistos = {};
    return indices.map(function (i) { return { p: PRAIAS[i], n: notaEm(PRAIAS[i], dia) }; })
      .filter(function (x) { return x.n != null && x.n >= N.CORTE_AMARELO; })
      .sort(function (a, b) { return b.n - a.n || a.p.bl - b.p.bl || a.p.i - b.p.i; })
      .filter(function (x) { var k = x.p.c + x.p.r; if (vistos[k]) return false; vistos[k] = 1; return true; })
      .slice(0, 5);
  }
  function quandoDito(i) {
    var t = diaDaSemana(dataDoDia(i));
    return i === 0 ? 'hoje' : i === 1 ? 'amanhã' : (/^(sábado|domingo)$/.test(t) ? 'no ' : 'na ') + t;
  }
  function zonaDita() {
    if (!mapaGrande || mapaGrande.emCasa()) return 'Continente';
    var z = mapaGrande.zona();
    return z === 'continente' || !mapaGrande.inteira(z) ? 'Nesta zona' : z === 'acores' ? 'Açores' : 'Madeira';
  }
  function desenharVazio() {
    var v = el('vazio');
    if (!PRAIAS.length || v.hidden) return;
    if (TELEMOVEL.matches) { desenharRetrato(); return; }
    var zona = mapaGrande ? mapaGrande.visiveis() : PRAIAS.filter(function (p) { return D.folhaDe(p) === 'continente' && !!p.m === (tipo === 'mar'); }).map(function (p) { return p.i; });
    var caixa = el('melhores'), s = '';
    /* Ainda sem notas nenhumas para aqui: não se diz nada, em vez de se dizer mal. */
    var haNotas = zona.some(function (i) { return notaEm(PRAIAS[i]) != null; });
    if (haNotas) {
      var r = melhores(zona, diaEscolhido);
      if (r.length) {
        s = '<h2 class="melhores__titulo">As melhores ' + esc(quandoDito(diaEscolhido)) + ' <span class="melhores__zona">' + esc(zonaDita()) + '</span></h2>' +
          '<ul class="melhores__lista" role="list">' + r.map(function (x) {
            return '<li><button class="melhor" type="button" data-i="' + x.p.i + '" aria-label="' + esc(x.p.n + ', ' + x.p.c + ', ' + notaDita(x.n)) + '">' +
              '<span class="melhor__nome">' + esc(x.p.n) + '</span><span class="melhor__onde">' + esc(x.p.c) + '</span>' + pastilha(x.n) + '</button></li>';
          }).join('') + '</ul>';
      } else {
        var outro = -1;
        for (var i = 0; i < 6 && outro < 0; i++) if (i !== diaEscolhido && melhores(zona, i).length) outro = i;
        var q = quandoDito(diaEscolhido);
        s = '<h2 class="melhores__titulo">' + esc(q.charAt(0).toUpperCase() + q.slice(1)) + ', nenhuma vale a pena. <span class="melhores__zona">' + esc(zonaDita()) + '</span></h2>' +
          (outro < 0 ? '' : '<button class="melhores__outro" type="button" data-dia="' + outro + '">Ver ' + esc(outro === 0 ? 'hoje' : outro === 1 ? 'amanhã' : diaDaSemana(dataDoDia(outro))) + '</button>');
      }
    }
    if (caixa.innerHTML !== s) caixa.innerHTML = s;
  }
  on('melhores', 'click', function (e) {
    var b = e.target.closest('.melhor'), d = e.target.closest('.melhores__outro');
    if (b) escolher(PRAIAS[+b.dataset.i]);
    else if (d) mudarDia(+d.dataset.dia, true);
  });
  /* A linha por onde passa o rato (ou o foco) mostra-se no mapa. */
  function realcar(e) {
    var b = e.target.closest && e.target.closest('.melhor');
    if (mapaGrande) mapaGrande.destacar(b && e.type !== 'mouseout' && e.type !== 'focusout' ? +b.dataset.i : null);
  }
  ['mouseover', 'mouseout', 'focusin', 'focusout'].forEach(function (ev) { on('melhores', ev, realcar); });

  /* PORTUGAL NUM DESENHO: o continente com as melhores notas no seu lugar, e as
     ilhas no mar ao lado. Serve a primeira visita no telemóvel e o lugar do mapa
     quando não há WebGL. */
  function portugal(L, A, qual) {
    var nota = function (i) { return notaEm(PRAIAS[i]); }, F0 = D.FOLHAS, m = 20;
    var e = Math.min((A - 2 * m) / F0.continente.caixa[3], (L * .7 - 2 * m) / F0.continente.caixa[2]);
    var ea = Math.min(L * .23, 230) / F0.acores.caixa[2], em = ea * 3.2;
    var o = function (escala, quantas, ponto) { return { escala: escala, quantas: quantas, largura: 42, altura: 27, tipo: qual, margem: m, ponto: ponto }; };
    return '<span class="retrato__terra">' + D.svg('continente', PRAIAS, nota, N.corDe, o(e, 12, 1.4)) + '</span>' +
      '<span class="retrato__ilhas"><span>' + D.svg('acores', PRAIAS, nota, N.corDe, o(ea, 1, 0)) + '<i>Açores</i></span>' +
      '<span>' + D.svg('madeira', PRAIAS, nota, N.corDe, o(em, 1, 0)) + '<i>Madeira</i></span></span>';
  }
  function desenharRetrato() {
    var r = el('retrato'), L = r.clientWidth;
    if (!L) return;
    /* O que sobra entre os dias e a cápsula. Num iPhone SE com as barras do Safari são
       uns 240: chegam para o país inteiro, e um desenho maior ficava por baixo dela. */
    var A = Math.round(Math.max(240, Math.min(innerHeight - (r.getBoundingClientRect().top + scrollY) - 92, 640)));
    r.style.height = A + 'px';
    r.innerHTML = portugal(L, A, 'mar');
  }
  on('retrato', 'click', function (e) {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    irParaVista('mapa');
  });

  /* ================================================================ O MAPA ====
     Um só, criado da primeira vez que é preciso: no computador, logo; no
     telemóvel, ao abrir a vista Mapa. */
  var mapaGrande = null, mapaPedido = null, semMotor = false;
  var tipo = 'mar';          /* 'mar' | 'rio' */
  var marcada = null;        /* no telemóvel, a praia em que se tocou no mapa */
  var praiasProntas, avisarProntas;
  praiasProntas = new Promise(function (ok) { avisarProntas = ok; });

  function vista() { return doc.body.getAttribute('data-vista') || 'inicio'; }
  function mapaAVista() { return !TELEMOVEL.matches || vista() === 'mapa'; }
  function emDesenho() { return el('mapa').hasAttribute('data-desenho'); }   /* não há mapa: está lá Portugal desenhado */

  /* A folga à volta do que se enquadra. Com o país à vista, o continente chega-se
     para a direita se as ilhas precisarem do lugar. */
  var DEITADO = matchMedia('(max-width: 999.98px) and (max-height: 540px) and (orientation: landscape)');
  function margensDoMapa(casa) {
    var alvo = el('mapa-tela'), W = alvo.clientWidth, H = alvo.clientHeight, tel = TELEMOVEL.matches, m;
    if (tel) {
      /* Em cima cabe o nome de uma praia do Minho, que fica por cima do ponto dela. */
      m = { top: (fundoDosDias() || 130) + 36, right: 10, bottom: 92, left: 10 };
      /* Telemóvel deitado: não há altura para dar, e o mapa fica à direita da cápsula. */
      if (DEITADO.matches) {
        m.bottom = 16; m.left = Math.round(el('capsula').getBoundingClientRect().right) + 8;
        return m;
      }
      if (!casa) { m.top += 34; m.left = m.right = 30; }   /* os botões, e a pastilha de quem está à beira */
    } else m = { top: casa ? 34 : 84, right: 40, bottom: 34, left: 40 };
    if (!casa) return m;
    /* O continente tem de largura metade da altura (0,505). A costa que as caixas
       das ilhas podiam tapar é a do Alentejo, que começa a um quinto dessa
       largura; se elas chegarem à altura de Lisboa, é o Cabo Raso, mesmo à ponta. */
    var ilhas = el('ilhas'), caixa = ilhas.offsetWidth + (tel ? 24 : 34), alto = H - m.top - m.bottom;
    var largo = Math.min(alto * .505, W - m.left - m.right);
    var topoDelas = ilhas.getBoundingClientRect().top - alvo.getBoundingClientRect().top;
    var livre = topoDelas < m.top + (alto - largo / .505) / 2 + .73 * largo / .505 ? .02 : .2;
    if ((W + m.left - m.right - largo) / 2 + livre * largo < caixa) {
      if (caixa + (1 - livre) * largo > W - m.right) largo = (W - m.right - caixa) / (1 - livre);
      m.left = Math.max(m.left, Math.round(caixa - livre * largo));
    }
    /* E o Minho não fica por baixo do «Mar | Rio». */
    if (tel) {
      var minho = (W + m.left - m.right - largo) / 2 + largo * (tipo === 'mar' ? .19 : .25);
      if (minho - 24 < el('mapa-tipo').getBoundingClientRect().right) m.top += tipo === 'mar' ? 22 : 44;
    }
    return m;
  }

  /* AS MEDIDAS COM QUE O PAÍS FOI ENQUADRADO. Mudam sem ninguém mexer no mapa: a
     janela, os dias a crescer quando levam notas, e sobretudo o Safari do iPhone, que ao
     abrir de propósito para uma ligação dá primeiro a altura toda e só depois põe as
     barras. O mapa que nascia nesse meio tempo ficava grande demais para sempre, com o
     Algarve por baixo da cápsula. Se mudaram, enquadra-se outra vez. */
  var enquadrado = '', esbocado = '';
  function medidas(m) { var t = el('mapa-tela'); return [t.clientWidth, t.clientHeight, m.top, m.right, m.bottom, m.left].join(); }
  function acertarPortugal() {
    if (mapaGrande && mapaAVista() && !el('ilhas').hidden && medidas(margensDoMapa(true)) !== enquadrado) verPortugal(true);
  }
  /* O país em contorno enquanto o motor não chega, no sítio exato onde o mapa vai aparecer. */
  function esbocar() {
    var t = el('mapa-tela');
    if (mapaGrande || !mapaPedido || !t.clientWidth || emDesenho() || !window.Desenho || !window.Mapa) return;
    var m = margensDoMapa(true), q = medidas(m);
    if (q === esbocado) return;
    esbocado = q;
    el('mapa-esboco').innerHTML = window.Mapa.esboco(t.clientWidth, t.clientHeight, m);
  }

  function abrirMapa() {
    if (semMotor) return Promise.resolve(null);
    if (mapaPedido) return mapaPedido;
    mapaPedido = praiasProntas.then(function () {
      if (!window.Mapa || !window.Mapa.possivel()) { semMotor = true; throw new Error('sem-webgl'); }
      desenharIlhas();
      esbocado = '';
      esbocar();
      var margens = margensDoMapa(true);
      enquadrado = medidas(margens);
      return window.Mapa.abrir(el('mapa-tela'), {
        praias: PRAIAS, escuro: ESCURO.matches, tipo: tipo, margens: margens,
        nota: function (i) { return notaEm(PRAIAS[i]); },
        curto: curto,
        aoTocar: function (i) {
          if (TELEMOVEL.matches) marcar(PRAIAS[i]);
          else escolher(PRAIAS[i], false, true);
        },
        aoTocarFora: function () { esconderSugestoes(); if (TELEMOVEL.matches && marcada) marcar(null); },
        aoAbrir: function (i) {
          if (TELEMOVEL.matches) abrirNoInicio(PRAIAS[i]); else levar(i);
        },
        /* O que está por cima do mapa e pode tapar o nome de uma praia. */
        tapado: function () {
          var casa = el('mapa-tela').getBoundingClientRect();
          return [el('ilhas'), el('mapa-tipo')].filter(function (e) { return !e.hidden && e.offsetWidth; }).map(function (e) {
            var r = e.getBoundingClientRect();
            return { left: r.left - casa.left, right: r.right - casa.left, top: r.top - casa.top, bottom: r.bottom - casa.top };
          });
        },
        aoSair: function (casa) {
          el('mapa-voltar').hidden = casa;
          el('ilhas').hidden = !casa;
        },
        aoMexer: function () {
          desenharVazio();
          completarNotas();
        }
      });
    }).then(function (m) {
      mapaGrande = m;
      /* As notas podem ter chegado enquanto o motor se carregava. */
      m.pintar(null, tipo);
      el('mapa').setAttribute('data-pronto', '');
      setTimeout(function () { el('mapa-esboco').textContent = ''; }, 600);
      /* Da outra vez não havia rede, e ficou o desenho. */
      if (emDesenho()) {
        el('mapa').removeAttribute('data-desenho');
        el('mapa-tela').querySelector('.retrato--mapa').remove();
        verPortugal(true);
      }
      acertarPortugal();
      var p = TELEMOVEL.matches ? marcada : praiaActual;
      if (p) m.escolher(p.i);
      desenharVazio();
      completarNotas();
      return m;
    }).catch(function () {
      mapaPedido = null;
      semMapa();
      return null;
    });
    return mapaPedido;
  }
  /* Sem WebGL, ou sem rede para ir buscar o motor: Portugal desenhado, que já cá está. */
  function semMapa() {
    var t = el('mapa-tela'), L = t.clientWidth;
    if (mapaGrande || !L) return;
    el('ilhas').hidden = true;      /* o desenho já as tem */
    el('mapa-esboco').textContent = '';
    var cima = TELEMOVEL.matches ? el('mapa-tipo').getBoundingClientRect().bottom - t.getBoundingClientRect().top + 8 : 16;
    var A = Math.max(240, t.clientHeight - cima - (TELEMOVEL.matches ? 88 : 16));
    t.innerHTML = '<div class="retrato retrato--mapa" style="top:' + Math.round(cima) + 'px;height:' + Math.round(A) + 'px">' + portugal(L, A, tipo) + '</div>';
    el('mapa').setAttribute('data-pronto', ''); el('mapa').setAttribute('data-desenho', '');
  }

  function pintarMapa() {
    if (mapaGrande) mapaGrande.pintar(null, tipo);
    else if (emDesenho()) semMapa();
    if (mapaPequeno) mapaPequeno.pintar();
    if (PRAIAS.length && mapaAVista()) desenharIlhas();
  }
  function levar(i) { mapaGrande.margens(margensDoMapa(false)); mapaGrande.irPara(i); }

  /* O mapa acompanha a praia aberta. Quem tocou no próprio mapa já a tem debaixo
     do dedo: só se mexe se ela estiver fora da vista. Quem a escolheu na procura
     ou numa lista é levado até lá. Quem a reabriu sozinho fica com o país. */
  function mapaMostra(praia, automatico, doMapa) {
    marcada = praia;
    if (praia) porTipo(praia.m ? 'mar' : 'rio');
    if (!mapaGrande) return;
    mapaGrande.escolher(praia ? praia.i : null);
    if (!praia || automatico || TELEMOVEL.matches) return;
    if (!doMapa || !mapaGrande.naVista(praia.i, 60)) levar(praia.i);
  }
  /* No telemóvel, tocar numa praia escreve-lhe o nome e a nota, e os dias passam
     a ser os dela. Tocar no nome abre-a. Com `ir`, o mapa vai até ela. */
  function marcar(p, ir) {
    marcada = p;
    if (p) porTipo(p.m ? 'mar' : 'rio');
    desenharDias();
    if (p) pedirNotas([p], function () { desenharDias(); pintarMapa(); }, true);   // a nota de agora, a mesma que vai estar no cartão
    return abrirMapa().then(function (m) {
      if (!m || marcada !== p) return m;
      m.escolher(p ? p.i : null);
      if (p && ir) levar(p.i);
      return m;
    });
  }

  /* As duas ilhas ao lado do continente, com a melhor nota do dia. */
  function desenharIlhas() {
    var w = TELEMOVEL.matches ? 70 : 132, nota = function (i) { return notaEm(PRAIAS[i]); };
    var s = [['acores', 'Açores', 1], ['madeira', 'Madeira', .72]].map(function (x) {
      var f = D.folha(x[0], PRAIAS, nota, N.corDe, { escala: 1, tipo: tipo }), n = f.melhor ? f.melhor.n : null;
      if (!f.pontos.length) return '';
      return '<button class="ilha" type="button" data-ilha="' + x[0] + '" aria-label="' + x[1] + (n == null ? '' : ', a melhor praia tem ' + n) + '">' +
        '<span class="ilha__desenho">' + D.svg(x[0], [], nota, N.corDe, { escala: w * x[2] / D.FOLHAS[x[0]].caixa[2] }) + '</span>' +
        '<span class="ilha__nome">' + x[1] + '</span>' + pastilha(n) + '</button>';
    }).join('');
    var c = el('ilhas');
    if (c.innerHTML !== s) c.innerHTML = s;
  }
  on('ilhas', 'click', function (e) {
    var b = e.target.closest('.ilha');
    if (!b || !mapaGrande) return;
    if (TELEMOVEL.matches && marcada) marcar(null);
    mapaGrande.margens(margensDoMapa(false));
    mapaGrande.irAVista(b.dataset.ilha);
    /* A caixa esconde-se: o foco passa para o caminho de volta. */
    el('mapa-voltar').hidden = false;
    el('mapa-voltar').focus({ preventScroll: true });
  });
  function verPortugal(ja) {
    if (!mapaGrande) return;
    if (doc.activeElement === el('mapa-voltar')) mapaGrande.mapa.getCanvas().focus({ preventScroll: true });
    el('ilhas').hidden = false;
    var m = margensDoMapa(true);
    enquadrado = medidas(m);
    mapaGrande.margens(m);
    mapaGrande.irAVista('continente', ja === true);
  }
  on('mapa-voltar', 'click', verPortugal);
  [].forEach.call(doc.querySelectorAll('.grande__zoom button'), function (b) {
    b.addEventListener('click', function () { if (mapaGrande) mapaGrande.zoom(+b.dataset.zoom); });
  });

  function porTipo(t) {
    if (t === tipo) return false;
    tipo = t;
    [].forEach.call(doc.querySelectorAll('#mapa-tipo [data-tipo]'), function (b) {
      var sim = b.dataset.tipo === t;
      b.setAttribute('aria-checked', sim); b.tabIndex = sim ? 0 : -1;
    });
    pintarMapa();
    return true;
  }
  function mudarTipo(t, focar) {
    if (!porTipo(t)) return;
    if (TELEMOVEL.matches && marcada) marcar(null);
    desenharVazio();
    completarNotas();
    if (focar) doc.querySelector('#mapa-tipo [data-tipo="' + t + '"]').focus();
  }
  on('mapa-tipo', 'click', function (e) { var b = e.target.closest('[data-tipo]'); if (b) mudarTipo(b.dataset.tipo); });
  on('mapa-tipo', 'keydown', function (e) {
    if (/^Arrow/.test(e.key)) { e.preventDefault(); mudarTipo(tipo === 'mar' ? 'rio' : 'mar', true); }
  });

  /* ---------------------------------------------------- as duas vistas
     No telemóvel, o Início e o Mapa. No computador estão as duas à vista, e o
     `data-vista` não muda nada. */
  var roladoNoInicio = 0;
  function porVista(v, arranque) {
    if (v === vista() && !arranque) return;
    if (v === 'mapa') roladoNoInicio = scrollY;
    doc.body.setAttribute('data-vista', v);
    [].forEach.call(doc.querySelectorAll('.capsula__um'), function (a) {
      if (a.dataset.vista === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (!TELEMOVEL.matches) return;
    chegaram();      /* de que horas são as notas: no Início di-lo o cartão, no Mapa a linha de estado */
    if (v === 'mapa') {
      marcada = praiaActual;
      if (marcada) porTipo(marcada.m ? 'mar' : 'rio');
      desenharDias();
      desenharIlhas();
      abrirMapa().then(function (m) {
        if (!m) return;
        m.medir();
        acertarPortugal();
        m.pintar(null, tipo);
        m.escolher(marcada ? marcada.i : null);
      });
    } else {
      desenharDias();
      desenharMapaEListas();
      scrollTo(0, roladoNoInicio);
    }
  }
  function irParaVista(v) {
    limparProcura();
    if (v === vista()) {
      if (v === 'mapa') verPortugal(); else scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    porEndereco(v === 'mapa' ? '/mapa/' : praiaActual ? endereco(praiaActual) : '/');
    doc.title = v === 'mapa' ? TITULO_MAPA : praiaActual ? tituloDe(praiaActual) : TITULO;
    porVista(v);
  }
  on('capsula', 'click', function (e) {
    var a = e.target.closest('.capsula__um');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    irParaVista(a.dataset.vista);
  });

  /* Da procura: na vista Mapa do telemóvel, o mapa vai até à praia; em todo o
     resto, e também quando afinal não há mapa, abre-se. */
  function irAPraia(p) {
    if (!p) return;
    if (!TELEMOVEL.matches || vista() !== 'mapa') escolher(p);
    else if (emDesenho()) abrirNoInicio(p);
    else {
      limparProcura(); caixa.blur(); juntarRecente(p);
      marcar(p, true).then(function (m) { if (!m && marcada === p && vista() === 'mapa') abrirNoInicio(p); });
    }
  }
  function abrirNoInicio(p) { escolher(p); porVista('inicio'); }
  /* Um concelho mostra-se no mapa, com as praias dele no enquadramento. */
  function verConcelho(c) {
    limparProcura(); caixa.blur();
    var deMar = c.praias.filter(function (p) { return p.m; }), ps = deMar.length ? deMar : c.praias;
    if (TELEMOVEL.matches) { if (vista() !== 'mapa') irParaVista('mapa'); marcar(null); }
    else if (praiaActual) fechar();
    porTipo(deMar.length ? 'mar' : 'rio');
    abrirMapa().then(function (m) {
      if (!m) { mostrarSugestoes(ps.slice(0, 8), c.nome); return; }
      var lo = ps.map(function (p) { return p.lo; }), la = ps.map(function (p) { return p.la; }), f = .012;
      m.margens(margensDoMapa(false));
      m.irACaixa([[Math.min.apply(0, lo) - f, Math.min.apply(0, la) - f], [Math.max.apply(0, lo) + f, Math.max.apply(0, la) + f]], 12.4);
    });
  }

  /* =============================================================== ONDE FICA ====
     O mesmo mapa, pequeno e parado, no fim do cartão do telemóvel. Só se carrega
     quando se chega perto dele: quem lê a nota e fecha não paga nada. */
  var mapaPequeno = null, vigia = null;
  function vigiarOnde() {
    var a = el('onde');
    if (!a) return;
    a.hidden = semMotor;
    if (mapaPequeno) { mostrarOnde(); return; }
    if (vigia || !window.IntersectionObserver) return;
    vigia = new IntersectionObserver(function (es) {
      if (!es.some(function (x) { return x.isIntersecting; })) return;
      vigia.disconnect();
      if (!window.Mapa || !window.Mapa.possivel()) { a.hidden = semMotor = true; return; }
      window.Mapa.abrir(el('onde-tela'), {
        praias: PRAIAS, escuro: ESCURO.matches, tipo: praiaActual.m ? 'mar' : 'rio', interativo: false,
        centro: [praiaActual.lo, praiaActual.la], zoom: 10.4,
        nota: function (i) { return notaEm(PRAIAS[i]); }
      }).then(function (m) { mapaPequeno = m; mostrarOnde(); el('onde').setAttribute('data-pronto', ''); }, function () { a.hidden = true; vigia = null; });
    }, { threshold: .2, rootMargin: '0px 0px -40px 0px' });
    vigia.observe(a);
  }
  function mostrarOnde() {
    if (!praiaActual) return;
    mapaPequeno.pintar(null, praiaActual.m ? 'mar' : 'rio');
    mapaPequeno.saltar(praiaActual.la, praiaActual.lo, 10.4);
    mapaPequeno.escolher(praiaActual.i);
  }
  on('onde', 'click', function (e) {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    var p = praiaActual;
    irParaVista('mapa');
    marcar(p, true);
  });

  ESCURO.addEventListener('change', function () {
    [mapaGrande, mapaPequeno].forEach(function (m) { if (m) m.tema(ESCURO.matches); });
    /* O Safari do iPhone pinta a faixa da hora e a da barra dele com a cor do que está
       preso ao ecrã, e não a relê quando o tema muda: anoitecia com o Mapa aberto e elas
       ficavam claras. Escondê-lo dois quadros obriga-o a ler outra vez. */
    if (TELEMOVEL.matches && vista() === 'mapa' && window.CSS && CSS.supports('-webkit-touch-callout', 'none')) {
      el('mapa').style.visibility = 'hidden';
      requestAnimationFrame(function () { requestAnimationFrame(function () { el('mapa').style.visibility = ''; }); });
    }
  });
  /* Rodar o telemóvel, ou encolher a janela até ele: o que está à vista muda de
     mãos, e cada coisa volta a desenhar-se para o seu lugar. */
  TELEMOVEL.addEventListener('change', function () {
    marcada = praiaActual;
    desenharDias();
    desenharMapaEListas();
    if (mapaAVista()) abrirMapa().then(function (m) { if (m) { m.medir(); verPortugal(true); } });
  });
  /* Quem tinha o país à vista continua a tê-lo na janela nova; quem estava a ver
     uma praia de perto fica onde estava. */
  var aMedir = 0, tinhaOPais = true;
  addEventListener('resize', function () {
    if (!aMedir) tinhaOPais = !el('ilhas').hidden;
    clearTimeout(aMedir);
    aMedir = setTimeout(function () {
      aMedir = 0;
      desenharDias();
      if (!mapaGrande) { pintarMapa(); esbocar(); }
      else if (tinhaOPais && mapaAVista()) verPortugal(true);
      desenharVazio();
    }, 120);
  });

  /* -------------------------------------------------------------- conta */

  /* O substituto do conta.js (ver os favoritos, acima): ninguém tem sessão e
     o «Entrar» não aparece. Vale também quando é o favoritos.js que falta,
     com o conta.js cá: a conta existe para levar as praias guardadas, e
     contra o substituto delas a sincronização marcava o aparelho como fundido
     sem ter fundido nada — as praias marcadas antes de entrar perdiam-se na
     visita seguinte. A sessão guardada fica onde está, para a próxima visita. */
  var C = (window.Favoritos && window.Conta) || {
    disponivel: function () { return false; },
    activa: function () { return false; },
    quem: function () { return null; },
    entrar: function () { return Promise.reject(new Error('sem-conta')); },
    sair: function () { return Promise.resolve(); },
    tratarRegresso: function () { return Promise.resolve(null); },
    lerNuvem: function () { return Promise.resolve([]); },
    juntarNuvem: function () { return Promise.resolve(null); },
    apagarNuvem: function () { return Promise.resolve([]); },
    pendentes: function () { return []; },
    adiar: function () { },
    cumprido: function () { },
    esquecerRemocoes: function () { },
    jaFundiu: function () { return false; },
    marcarFundido: function () { },
    drenar: function () { return Promise.resolve([]); },
    apagarConta: function () { return Promise.reject(new Error('sem-conta')); },
    aoMudar: function () { }
  };

  /* Uma silhueta neutra, só para quando não há email nenhum — as sessões da
     Apple de antes de lhe pedirmos o email. A maçã esteve aqui e não dizia
     quem tinha entrado. */
  var SILHUETA = '<svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" data-silhueta><path fill="currentColor" d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.5-8 5.5V21h16v-1.5c0-3-3.6-5.5-8-5.5Z"/></svg>';

  function nomeDe(quem) {
    return quem.email || (quem.fornecedor === 'apple' ? 'Conta Apple' : 'Conta Google');
  }

  /* A letra do círculo é a primeira do EMAIL, na Apple e no Google: o email é
     o que diz qual das contas está aberta, e a Apple não dá nome nenhum. */
  function porLetra(n, quem) {
    var base = Array.from((quem.email || quem.nome || '').trim());
    if (base.length) n.textContent = base[0].toUpperCase();
    else n.innerHTML = SILHUETA;
  }

  function desenharConta() {
    /* As páginas de praia não vão ter a caixa da conta. Sem esta guarda, a
       primeira linha rebentava e levava atrás tudo o que corre depois. */
    if (!el('conta')) return;
    var quem = C.quem(), entrar = el('conta-entrar'), abrir = el('conta-abrir');
    entrar.hidden = !!quem || !C.disponivel();
    entrar.textContent = 'Entrar';
    entrar.removeAttribute('aria-busy');
    /* Sem nada para mostrar, não se reserva a altura: só faz sentido guardá-la
       para o caso em que algo vai mesmo aparecer. */
    el('conta').classList.toggle('conta--vazia', !quem && !C.disponivel());
    abrir.hidden = !quem;
    /* A sessão pode acabar com o Perfil aberto: terminada noutro aparelho, por exemplo. */
    if (!quem) { fecharPainel('perfil'); return; }
    porLetra(abrir, quem);
    abrir.setAttribute('aria-label', 'A tua conta: ' + nomeDe(quem));
  }

  /* ---------------------------------------------------------- os painéis */

  /* «Entrar», o Perfil e a pergunta de apagar. O showModal() prende o foco, deixa
     o resto da página inerte, fecha com o Escape e devolve o foco a quem o abriu.
     Sem ele (o Safari de antes de 2022) o painel abre à mesma, por cima de tudo. */
  var FOLHA = matchMedia('(max-width: 599.98px)');      /* a mesma medida do estilo.css */

  function aberto(id) { return !!el(id) && el(id).hasAttribute('open'); }
  function abrirPainel(id) {
    var d = el(id);
    if (!d || aberto(id)) return;
    porNoSitio(d);
    prenderPagina(true);
    if (d.showModal) d.showModal();
    else { d.classList.add('painel--solto'); d.setAttribute('open', ''); }
    d.querySelector('.painel__corpo').scrollTop = 0;
    aoRolar(d.querySelector('.painel__corpo'));
  }
  /* O que passa por trás do X desfaz-se antes de lá chegar (a máscara do .painel__corpo). */
  function aoRolar(corpo) { corpo.style.setProperty('--rolou', Math.max(0, Math.min(28, corpo.scrollTop)) + 'px'); }
  function fecharPainel(id) {
    if (!aberto(id)) return;
    if (el(id).close) el(id).close(); else { el(id).removeAttribute('open'); aoFechar(); }
  }
  function aoFechar() { if (!['entrar', 'perfil', 'confirmar'].some(aberto)) prenderPagina(false); }
  /* Com um painel aberto, nem os dedos nem a roda do rato levam a página de trás. É no
     documento, e só enquanto ele está aberto: o que se passa no fundo escurecido, o Chrome
     só o diz ao <dialog> quando já não se pode impedir. */
  function prenderPagina(sim) {
    ['touchmove', 'wheel'].forEach(function (t) { doc[sim ? 'addEventListener' : 'removeEventListener'](t, naoRolar, { passive: false }); });
  }
  function naoRolar(e) {
    var corpo = e.target.closest && e.target.closest('.painel__corpo');
    if (!e.cancelable || e.ctrlKey || (e.touches && e.touches.length > 1)) return;      /* ampliar com dois dedos continua a dar */
    if (!corpo || corpo.scrollHeight <= corpo.clientHeight) e.preventDefault();
  }
  /* No computador, encostado à direita do botão da conta e por baixo do cabeçalho
     inteiro: logo a seguir ao botão, cortava a frase dele a meio. Num telemóvel deitado
     não há altura para isso (só se via uma praia), e começa no cimo do ecrã. */
  function porNoSitio(d) {
    var b = el(C.activa() ? 'conta-abrir' : 'conta-entrar').getBoundingClientRect(),
      cabecalho = el('conta').parentNode.getBoundingClientRect(),
      cima = Math.max(16, b.bottom + 10, cabecalho.bottom + 8);
    d.style.setProperty('--cima', Math.round(innerHeight - cima < 380 ? 8 : cima) + 'px');
    d.style.setProperty('--lado', Math.round(doc.documentElement.clientWidth - b.right) + 'px');
  }
  addEventListener('resize', function () {
    ['entrar', 'perfil'].forEach(function (id) { if (aberto(id)) porNoSitio(el(id)); });
  });

  [].forEach.call(doc.querySelectorAll('.painel'), function (d) {
    var x = d.querySelector('.painel__x'), fora = false;
    /* Com o pedido de apagar a meio não se fecha: é o painel que diz como correu. */
    function fechar() { if (d.getAttribute('aria-busy') !== 'true') fecharPainel(d.id); }
    if (x) x.addEventListener('click', fechar);
    d.addEventListener('cancel', function (e) { if (d.getAttribute('aria-busy') === 'true') e.preventDefault(); });
    /* Um toque fora cai no próprio <dialog>, porque tudo o que se vê está num filho.
       Tem de começar e acabar lá: quem seleciona o email e larga o rato fora não
       quer fechar nada. */
    d.addEventListener('pointerdown', function (e) { fora = e.target === d; });
    d.addEventListener('click', function (e) { if (fora && e.target === d) fechar(); });
    d.addEventListener('close', aoFechar);
    d.querySelector('.painel__corpo').addEventListener('scroll', function () { aoRolar(this); }, { passive: true });
    puxar(d, fechar);
  });
  if (!window.HTMLDialogElement) doc.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') ['confirmar', 'perfil', 'entrar'].some(function (id) { var a = aberto(id); fecharPainel(id); return a; });
  });

  /* A FOLHA DESCE COM O DEDO, como as do telemóvel, quando o que tem dentro está no
     princípio. */
  function puxar(d, fechar) {
    var corpo = d.querySelector('.painel__corpo'), y0, x0, dy, t0, modo;
    d.addEventListener('touchstart', function (e) {
      modo = e.touches.length > 1 ? 'nada' : '';
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = e.timeStamp; dy = 0;
    }, { passive: true });
    d.addEventListener('touchmove', function (e) {
      if (modo === 'nada') return;
      dy = e.touches[0].clientY - y0;
      if (!modo) {
        var dx = Math.abs(e.touches[0].clientX - x0);
        if (Math.max(Math.abs(dy), dx) <= 4) return;
        modo = FOLHA.matches && e.target !== d && corpo.scrollTop <= 0 && dy > dx ? 'puxa' : 'nada';
        if (modo === 'nada') return;
        d.classList.add('painel--puxa');
      }
      if (e.cancelable) e.preventDefault();
      d.style.setProperty('--desce', Math.max(0, dy) + 'px');
    }, { passive: false });
    function largar(e) {
      if (modo !== 'puxa') return;
      modo = 'nada';
      d.classList.remove('painel--puxa');
      if (e.type === 'touchend' && (dy > 110 || (dy > 24 && dy / (e.timeStamp - t0) > .5))) fechar();
    }
    d.addEventListener('touchend', largar);
    d.addEventListener('touchcancel', largar);
  }

  /* O contorno do foco é de quem anda com o teclado. O Safari também o punha no que
     recebe o foco por código a seguir a um clique, e todos no que se abre sozinho ao
     voltar da Apple: o X ficava com um anel à volta. Até à primeira tecla, é rato ou dedo. */
  doc.documentElement.classList.add('ponteiro');
  doc.addEventListener('pointerdown', function () { doc.documentElement.classList.add('ponteiro'); }, true);
  doc.addEventListener('keydown', function (e) {
    if (!e.metaKey && !e.ctrlKey && !e.altKey) doc.documentElement.classList.remove('ponteiro');
  }, true);

  function dizerErro(id, texto) {
    var e = el(id);
    if (!e) return;
    e.textContent = texto || '';
    e.hidden = !texto;
  }

  /* -------------------------------------------------------------- entrar */

  on('conta-entrar', 'click', function () {
    if (this.getAttribute('aria-busy') === 'true') return;
    dizerErro('entrar-erro', '');
    abrirPainel('entrar');
  });
  /* A que se carregou fica a pulsar até a Apple ou o Google abrirem, e a outra apaga-se. */
  function botoesEntrar(aEntrar) {
    [].forEach.call(doc.querySelectorAll('[data-entrar]'), function (b) {
      b.disabled = !!aEntrar;
      if (aEntrar && b.getAttribute('data-entrar') === aEntrar) b.setAttribute('aria-busy', 'true');
      else b.removeAttribute('aria-busy');
    });
  }
  /* A falha da entrada diz-se ao lado dos botões para tentar outra vez. Na linha de
     estado da procura não durava: a previsão da praia que abre a seguir limpa-a. */
  function falhaDaEntrada(texto) {
    if (!el('conta') || C.activa()) return;
    dizerErro('entrar-erro', texto);
    abrirPainel('entrar');
  }
  [].forEach.call(doc.querySelectorAll('[data-entrar]'), function (b) {
    b.addEventListener('click', function () {
      var fornecedor = b.getAttribute('data-entrar');
      dizerErro('entrar-erro', '');
      botoesEntrar(fornecedor);
      /* Antes de sair da página, guarda a lista que existe agora: é ela que
         volta se a pessoa terminar sessão neste aparelho. */
      F.guardarAntesDeEntrar();
      C.entrar(fornecedor).catch(function (e) {
        botoesEntrar(null);
        falhaDaEntrada(e && e.message === 'armazenamento-bloqueado'
          ? 'Este browser não deixa guardar a entrada. Experimenta fora da navegação privada.'
          : 'Não conseguimos abrir ' + (fornecedor === 'apple' ? 'a Apple' : 'o Google') + '. Tenta outra vez.');
      });
    });
  });
  /* Quem volta atrás do ecrã do Google ou da Apple recebe a página da cache de
     navegação, com os botões ainda desligados do clique de ida. */
  window.addEventListener('pageshow', function (e) { if (e.persisted) botoesEntrar(null); });

  /* -------------------------------------------------------------- perfil */

  /* AS PRAIAS DA CONTA, com a estrela para as tirar. A que se tira fica na lista, com a
     estrela vazia, até o Perfil fechar: quem se enganou volta a tocar-lhe. */
  var noPerfil = [];
  var ESTRELA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8Z"/></svg>';

  function contarNoPerfil() {
    var n = F.lista().length;
    el('perfil-quantas').textContent = n ? n + ' de ' + F.limite : '';
  }
  function desenharPerfil() {
    var quem = C.quem(), apple = quem.fornecedor === 'apple';
    porLetra(el('perfil-letra'), quem);
    el('perfil-email').textContent = nomeDe(quem);
    el('perfil-com').textContent = quem.email ? 'Entraste com ' + (apple ? 'a Apple' : 'o Google') : '';
    el('perfil-mais').open = false;
    praiasNoPerfil();
  }
  function praiasNoPerfil() {
    var apple = C.quem().fornecedor === 'apple';
    noPerfil = PRAIAS.length ? F.resolver(PRAIAS) : [];
    el('perfil-lista').hidden = !noPerfil.length;
    el('perfil-lista').innerHTML = noPerfil.map(function (p) {
      var nome = curto(p.n), onde = p.c && normalizar(p.c) !== normalizar(nome) ? p.c : '';
      return '<li><button class="perfil__praia" type="button" aria-label="' + esc(p.n + (onde ? ', ' + onde : '')) + '"><b>' + esc(nome) + '</b>' +
        (onde ? '<span>' + esc(onde) + '</span>' : '') + '</button><button class="perfil__estrela" type="button" aria-pressed="true" aria-label="Guardar ' +
        esc(p.n) + ' nas tuas praias">' + ESTRELA + '</button></li>';
    }).join('');
    /* Uma conta vazia pode ser a conta errada: o mesmo email na Apple e no Google são
       duas contas, cada uma com as suas praias, e é aqui que se dá por isso. */
    el('perfil-vazio').hidden = !!F.lista().length;
    el('perfil-vazio').innerHTML = 'Toca na estrela de uma praia para a teres aqui.<span>Costumas entrar com ' + (apple ? 'o Google' : 'a Apple') +
      '? É outra conta: termina sessão e entra com ' + (apple ? 'ele' : 'ela') + '.</span>';
    contarNoPerfil();
  }

  on('conta-abrir', 'click', function () {
    if (!C.activa()) return;
    desenharPerfil();
    abrirPainel('perfil');
  });
  on('perfil-lista', 'click', function (e) {
    var b = e.target.closest('button'), p = b && noPerfil[[].indexOf.call(this.children, b.parentNode)];
    if (!p) return;
    if (b.className === 'perfil__praia') { fecharPainel('perfil'); escolher(p); return; }
    b.setAttribute('aria-pressed', F.alternar(p) === 'marcada' ? 'true' : 'false');
    contarNoPerfil();
  });
  /* O que se abre em «Definições da conta» nasce por baixo do que se vê. */
  on('perfil-mais', 'toggle', function () {
    var corpo = el('perfil').querySelector('.painel__corpo');
    if (this.open) corpo.scrollTop = corpo.scrollHeight;
  });

  /* Depois de terminar sessão, o aparelho não pode ficar com as praias da
     conta: num computador partilhado, a pessoa seguinte carregava-as para a
     conta dela sem nunca as ter marcado. Quem APAGA a conta fica com elas: foi o
     que se lhe prometeu, e já não há mais sítio nenhum onde estejam. */
  function fecharSessao(msg, apagada) {
    if (apagada) F.esquecerDeAntesDeEntrar(); else F.reporDeAntesDeEntrar();
    desenharConta();
    desenharEstrela();
    desenharFavoritos();
    notasDosFavoritos();
    estado.textContent = msg.replace('. ', '.\n');      /* uma frase por linha: a segunda não deixa uma palavra sozinha */
    (C.disponivel() ? el('conta-entrar') : el('procura')).focus({ preventScroll: true });
  }

  on('conta-sair', 'click', function () {
    var tinha = F.lista().length;
    /* Sem esperar pelo servidor: com pouca rede, as praias ficavam à vista até ele responder. */
    C.sair();
    fecharSessao('Sessão terminada.' + (tinha ? ' As tuas praias continuam na conta.' : ''));
  });

  /* Apagar é irreversível, e o texto diz o que se perde e o que fica. A
     confirmação é um painel e não o `confirm()` do browser: o nativo aparece
     desenraizado da página, no telemóvel dá-se-lhe «OK» sem ler, e em algumas
     situações o browser simplesmente não o mostra. */
  on('conta-apagar', 'click', function () {
    var n = F.lista().length;
    el('confirmar-texto').textContent = !n ? 'A conta é apagada para sempre.'
      : n === 1 ? 'A conta e a praia guardada nela são apagadas para sempre. Neste aparelho, a praia fica.'
      : 'A conta e as ' + n + ' praias guardadas nela são apagadas para sempre. Neste aparelho, as praias ficam.';
    dizerErro('confirmar-erro', '');
    abrirPainel('confirmar');
  });
  on('confirmar-nao', 'click', function () { fecharPainel('confirmar'); });
  on('confirmar-sim', 'click', function () {
    var b = this, d = el('confirmar');
    function aMeio(sim) {
      d.setAttribute('aria-busy', sim ? 'true' : 'false');
      b.disabled = el('confirmar-nao').disabled = sim;
      b.textContent = sim ? 'A apagar…' : 'Apagar para sempre';
    }
    dizerErro('confirmar-erro', '');
    aMeio(true);
    C.apagarConta().then(function () {
      aMeio(false);
      fecharPainel('confirmar');
      fecharSessao('Conta apagada.' + (F.lista().length ? ' As praias ficaram neste aparelho.' : ''), true);
    }, function () {
      aMeio(false);
      /* A falha fica dentro do painel, que é onde a pessoa está. */
      if (C.activa()) {
        dizerErro('confirmar-erro', 'Não conseguimos apagar a conta. Tenta outra vez daqui a pouco.');
        b.focus();
        return;
      }
      fecharPainel('confirmar');
      falhaDaEntrada('A tua sessão já tinha terminado, e a conta não foi apagada. Entra outra vez para a apagares.');
    });
  });

  function avisar(texto) {
    var av = el('favoritos-aviso');
    av.textContent = texto || '';
    av.hidden = !texto;
  }

  /* Entrar não substitui: junta. Quem marcou praias no telemóvel sem conta
     não as pode perder por ter entrado no computador. */
  function sincronizar() {
    if (!C.activa()) return Promise.resolve();
    /* Primeiro cumprem-se as operações que ficaram por fazer da última vez —
       sobretudo as remoções, senão a praia que a pessoa tirou reaparece. Só
       depois se lê a conta, que a esta altura já está certa. */
    var deQuem = C.quem().id;
    return C.drenar().then(function () { return C.lerNuvem(); }).then(function (naConta) {
      /* Terminou a sessão enquanto a conta respondia: as praias dela já não são
         para este aparelho, que pode ser de outra pessoa. */
      if (!C.activa() || C.quem().id !== deQuem) return null;
      naConta = naConta || [];
      /* O que ainda estiver por apagar não pode voltar a entrar pela fusão. */
      var porApagar = {};
      C.pendentes().forEach(function (o) { if (o.op === 'del') porApagar[o.id] = 1; });
      /* E o que está por apagar mas já não está na conta está cumprido: sai da
         fila, senão ficava a ser tentado em cada arranque para sempre. */
      var estaNaConta = {};
      naConta.forEach(function (x) { estaNaConta[x.praia_id] = 1; });
      C.esquecerRemocoes(Object.keys(porApagar).filter(function (id) { return !estaNaConta[id]; }));
      var nuvem = naConta.filter(function (x) { return !porApagar[x.praia_id]; });
      /* A fusão lê a lista DENTRO do then, e não antes do pedido: uma estrela
         marcada durante a ida-e-volta à rede seria escrita por cima. */
      var daConta = (nuvem || []).map(function (x) {
        return { id: x.praia_id, n: x.nome, t: Date.parse(x.criado_em) || 1 };
      });
      /* Da primeira vez nesta conta e neste aparelho, junta — é o que salva as
         praias marcadas antes de entrar. Daí para a frente manda a conta, senão
         uma praia apagada noutro aparelho era ressuscitada aqui pela união e
         voltava a subir. O que está na fila para subir é protegido: ainda não
         chegou à conta, e não é o mesmo que ter sido apagado. */
      var porSubir = C.pendentes().filter(function (o) { return o.op === 'add'; })
                                  .map(function (o) { return o.id; });
      var r;
      if (C.jaFundiu()) {
        r = F.substituir(daConta, porSubir);
      } else {
        r = F.fundir(daConta);
        C.marcarFundido();
      }
      desenharEstrela();
      desenharFavoritos();
      notasDosFavoritos();

      if (r.deixados.length) {
        avisar('Tens mais de ' + F.limite + ' praias entre este aparelho e a tua conta. '
             + (r.deixados.length === 1 ? 'Ficou de fora a mais antiga.' : 'Ficaram de fora as ' + r.deixados.length + ' mais antigas.'));
      }

      /* Sobe o que só existia aqui, sem passar do limite do lado de lá. */
      var naNuvem = {};
      (nuvem || []).forEach(function (x) { naNuvem[x.praia_id] = 1; });
      var subir = F.lista().filter(function (x) { return !naNuvem[x.id]; })
                           .slice(0, Math.max(0, F.limite - (nuvem || []).length));
      if (!subir.length) return null;
      return C.juntarNuvem(subir).catch(function () {
        avisar('Guardámos as praias neste aparelho, mas não conseguimos pô-las na tua conta.');
      });
    });
  }

  /* Dois papéis diferentes, e antes estavam colados: o desenho tem de acontecer
     SEMPRE que a lista muda — também quando muda por fusão ou por outro
     separador — senão a estrela fica a mostrar o estado anterior e o clique
     seguinte apaga onde a pessoa queria guardar. Subir para a nuvem é que só
     acontece numa mudança deliberada e com sessão aberta. */
  F.aoMudar(function (itens, mudanca) {
    desenharEstrela();
    desenharFavoritos();
    /* A lista mudou por fora com o Perfil aberto: a conta respondeu, ou foi outro separador. */
    if (!mudanca && C.activa() && aberto('perfil')) praiasNoPerfil();
    if (!mudanca || !C.activa()) return;
    var p = mudanca.tipo === 'marcada'
      ? C.juntarNuvem([{ id: mudanca.id, n: mudanca.n }])
      : C.apagarNuvem(mudanca.id);
    p.then(function () {
      /* Cumprido: o que estivesse na fila para esta praia já não faz sentido.
         Sem isto, um 'add' que ficou de uma falha de rede sobrevivia a uma
         remoção bem-sucedida, e o drenar() do arranque seguinte voltava a
         inserir a praia na conta. */
      C.cumprido(mudanca.id);
    }).catch(function () {
      /* Fica na fila em vez de se perder: tenta-se outra vez no arranque
         seguinte, e até lá a fusão respeita esta intenção. */
      C.adiar({ op: mudanca.tipo === 'marcada' ? 'add' : 'del', id: mudanca.id, n: mudanca.n });
      /* Sem aviso, de propósito: para quem marca a praia, a estrela já mudou e
         a praia já está na tira — a sincronização é problema nosso, não dela.
         A fila em cima é que garante que não se perde. */
    });
  });

  /* Sem isto, uma sessão que morre a meio da visita continuava a aparecer como
     activa no cabeçalho até alguém recarregar a página. */
  C.aoMudar(function () { desenharConta(); });

  /* ------------------------------------------------------------ arranque */

  /* O ENDEREÇO DE CADA PRAIA É UMA PÁGINA: praiometro.pt/praia-do-furadouro/.
     Até 28 nov 2026 era o fragmento, /#Praia%20do%20Furadouro — que o Google
     não lê e que o WhatsApp mostrava como a página de entrada. As páginas são
     geradas pelo _build/gerar.js a partir do cadeado (_build/dados/slugs.json);
     aqui calcula-se o mesmo slug sem o carregar, pelo nome e, quando o nome se
     repete, pelo concelho. Onde isso não chega lá (o campo `s` do ficheiro),
     manda o ficheiro. A cópia desta regra está em _build/lib/slug.js e o
     testar-slugs.js compara as duas nas praias todas. */
  var PORSLUG = Object.create(null);
  function slugificar(s) {
    return normalizar(s).trim().replace(/\s+/g, '-');
  }
  function enderecar(d) {
    var conta = Object.create(null), i, b;
    for (i = 0; i < d.length; i++) { b = slugificar(d[i].n); conta[b] = (conta[b] || 0) + 1; }
    for (i = 0; i < d.length; i++) {
      if (!d[i].s) {
        b = slugificar(d[i].n);
        d[i].s = conta[b] > 1 && d[i].c ? b + '-' + slugificar(d[i].c) : b;
      }
      PORSLUG[d[i].s] = d[i];
    }
  }
  function endereco(p) { return '/' + p.s + '/'; }
  /* O título do separador, igual ao <title> da página gerada: o concelho vai
     junto porque há quatro «Praia dos Pescadores», e não vai quando já está
     no nome. */
  function tituloDe(p) {
    var n = ' ' + normalizar(p.n).replace(/\s+/g, ' ').trim() + ' ';
    var c = normalizar(p.c || '').replace(/\s+/g, ' ').trim();
    return p.n + (c && n.indexOf(' ' + c + ' ') < 0 ? ', ' + p.c : '') + ' — Praiómetro';
  }
  function doCaminho() {
    var m = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(location.pathname);
    return (m && PORSLUG[m[1]]) || null;
  }
  /* Os endereços de antes: /#Praia%20do%20Furadouro, com @coordenada quando o
     nome se repete. Continuam por aí — em conversas do WhatsApp, nos favoritos
     do browser, no histórico — e por isso continuam a abrir a praia. */
  function doEnderecoAntigo(h) {
    if (!h) return null;
    var k = h.lastIndexOf('@'), nome;
    /* Um `%` solto no fragmento (#100%) faz o decodeURIComponent rebentar, e
       aqui dentro isso deitava abaixo a lista de praias inteira. */
    try { nome = decodeURIComponent(k > 0 ? h.slice(0, k) : h); } catch (e) { return null; }
    var coord = k > 0 ? h.slice(k + 1) : '';
    return PRAIAS.find(function (x) { return x.n === nome && (!coord || F.id(x) === coord); })
        || PRAIAS.find(function (x) { return x.n === nome; }) || null;
  }

  function porId(id) {
    if (!id || !PRAIAS.length) return null;
    return PRAIAS.find(function (x) { return F.id(x) === id; }) || null;
  }

  /* A troca do token do Google ou da Apple não depende da lista de praias para
     nada, e estava presa ao mesmo .then: se o praias.json falhasse — deploy a
     meio, cache a devolver 404 em HTML, rede fraca — o token expirava sem ser
     trocado e a entrada falhava por uma razão sem relação nenhuma. */
  /* Enquanto a troca não acaba, o botão di-lo: a página voltava com «Entrar», como se nada tivesse acontecido. */
  if (el('conta') && C.disponivel() && /[#&]id_token=/.test(location.hash)) {
    el('conta-entrar').textContent = 'A entrar…';
    el('conta-entrar').setAttribute('aria-busy', 'true');
    el('conta-entrar').hidden = false;
  }
  var regresso = C.tratarRegresso().then(desenharConta, function (e) {
    desenharConta();
    /* Desistir no ecrã do Google ou da Apple não pede mensagem nenhuma. */
    if (!e || e.message !== 'cancelado') falhaDaEntrada('Não conseguimos concluir a entrada. Tenta outra vez.');
  });

  /* Os dias aparecem logo: só dependem do relógio. */
  desenharDias();
  if (noMapa()) { porVista('mapa', true); doc.title = TITULO_MAPA; }   /* a página já vem com a vista escrita */

  /* Absoluto, e é a única linha do ficheiro com um pedido relativo. De uma
     página de praia (/praia-do-furadouro/) isto ia pedir
     /praia-do-furadouro/data/praias.json e dar 404 —
     com a agravante de o GitHub Pages devolver HTML no 404, portanto o erro
     que aparecia era um SyntaxError de JSON, que não diz nada a ninguém.
     Tem de continuar igual, letra a letra, ao href do <link rel=preload>. */
  fetch('/data/praias.json')
    .then(function (r) { return r.json(); })
    .then(function (d) {
      /* O CAMPO DE PROCURA DERIVA-SE AQUI, e não vem no ficheiro. Era
         exactamente `normalizar(n)` nos 996 registos — zero divergências,
         verificado — portanto viajava em cada visita para dizer o que esta
         linha calcula em menos de um milissegundo. Tirá-lo do ficheiro poupa
         6,1 KB comprimidos, 28 % do total, e é isso que paga acrescentar
         sítios interiores sem o ficheiro engordar.
         Tem de ser a MESMA `normalizar()` que a procura usa — é ela, está
         umas linhas acima — senão o que se escreve e o que se procura deixam
         de bater certo. E não se pode «corrigir» essa função sem regenerar
         isto: o SEO.md avisa que ela produz espaços a dobrar e que arranjá-la
         parte a procura. */
      /* E O CAMPO `a` ENTRA NA PROCURA. É a lista dos nomes oficiais da APA
         que não são o nome que o cartão mostra — «Esmoriz» na Praia Velha,
         «Rocha Baixinha» na Praia da Falésia. Sem isto, quem escreve o nome
         que está na bandeira azul e no edital não encontra nada, que foi
         exactamente o que aconteceu a quem foi procurar a Praia de Esmoriz. */
      for (var i = 0; i < d.length; i++) {
        d[i].i = i;               /* o lugar na lista: é por ele que as notas e o mapa a conhecem */
        if (d[i].b == null) d[i].b = normalizar(d[i].n + (d[i].a ? ' ' + d[i].a : ''));
        /* E O COMPRIMENTO DO NOME À PARTE. A procura desempata a favor do nome
           mais curto — quem escreve «praia» quer a «Praia» e não a «Praia
           Grande de Porto Côvo» —, e media isso pelo campo de busca inteiro.
           Com os nomes oficiais lá dentro, o campo de busca de uma praia com
           três nomes oficiais passou a ser três vezes mais comprido do que o
           nome dela, e ela caía no fim da lista por causa de palavras que nem
           sequer aparecem no ecrã. O desempate é entre NOMES. */
        if (d[i].bl == null) d[i].bl = normalizar(d[i].n).length;
      }
      enderecar(d);
      PRAIAS = d;
      avisarProntas();
      desenharFavoritos();
      if (C.activa() && aberto('perfil')) praiasNoPerfil();     /* aberto antes de a lista chegar */

      /* As notas de todas. O cartão que abriu sem elas fica com as suas, que são
         mais frescas; tudo o resto pinta-se. */
      irBuscarNotas();

      /* A troca do código já foi feita no arranque, fora desta cadeia. Aqui só
         falta juntar as listas, que precisa das praias carregadas.
         Fica ANTES da escolha da praia e nunca depois de um `return`: é o que
         sincroniza os favoritos com a conta, e não tem nada que ver com qual é
         a praia que se vai abrir. */
      regresso
        .then(function () { return sincronizar().catch(function () { }); })
        .then(function () { notasDosFavoritos(); });

      /* O ENDEREÇO MANDA: /praia-do-furadouro/ abre essa praia. Na página
         gerada e também na entrada, que é o que o service worker serve sem
         rede para qualquer página de praia. */
      var p = doCaminho();
      /* Um endereço antigo passa JÁ para o novo, antes de a previsão chegar:
         se ela falhar, o endereço fica certo à mesma. É `replaceState` e não
         uma navegação — não suja o histórico nem volta a pedir a página, e o
         Google nunca indexou fragmentos, portanto não há nada a redireccionar
         do lado dele. */
      if (!p) {
        p = doEnderecoAntigo((location.hash || '').slice(1));
        if (p) porEndereco(endereco(p), true);
      }
      /* Volta à última praia: quem abre isto abre-o quase sempre para a mesma.
         E se não houver, à primeira das guardadas. */
      if (!p && (TELEMOVEL.matches || !noMapa())) {
        try {
          var g = JSON.parse(localStorage.getItem('pm:praia') || '{}');
          /* E a que se juntou a outra (o campo `j`) volta como a que fica. */
          p = (g.id && PRAIAS.find(function (x) { return F.id(x) === g.id; }))
              || (g.id && PRAIAS.find(function (x) { return x.j && x.j.indexOf(g.id) >= 0; }))
              || (g.n && PRAIAS.find(function (x) { return x.n === g.n; })) || null;
        } catch (e) { }
        if (!p && TELEMOVEL.matches) p = F.resolver(PRAIAS)[0] || null;
      }
      if (p) escolher(p, true);
      else desenharVazio();
      /* No computador o mapa é metade do ecrã: abre logo, com o país. */
      if (!TELEMOVEL.matches) abrirMapa();
    })
    .catch(function () {
      estado.textContent = 'Não conseguimos carregar a lista de praias.';
    });

  /* Um separador aberto desde ontem não pode chamar «Hoje» ao dia de ontem, e um
     aberto desde o almoço tem de saber que a manhã já passou. Sem `setInterval`:
     acerta-se quando a pessoa volta. */
  var diaAberto = isoDe(new Date());
  doc.addEventListener('visibilitychange', function () {
    if (doc.hidden) return;
    var hoje = isoDe(new Date());
    if (hoje !== diaAberto) {
      diaAberto = hoje;
      diaEscolhido = 0;
      esquecer();
      if (praiaActual) escolher(praiaActual, true); else desenharDias();
      desenharMapaEListas();
    } else if (dias.length && new Date().getHours() !== horaDesenhada) desenhar();
    if (ficheiro && (ficheiroGuardado || new Date().getTime() - ficheiro.em > 4 * 36e5)) refrescarNotas();
  });
  function refrescarNotas() {
    carregarNotas().then(function (a) { if (a) { ficheiro = a; chegaram(); desenharDias(); desenharMapaEListas(); } });
  }
  /* A rede voltou: o que estava guardado dá lugar ao de agora, e o mapa vem. Sem
     tirar das mãos o que se está a escrever. */
  addEventListener('online', function () {
    if (!PRAIAS.length) return;
    if (ficheiroGuardado) refrescarNotas();
    else if (!ficheiro && !aEsperaDoFicheiro) irBuscarNotas();
    if (praiaActual && (previsaoDe != null || semPrevisao) && doc.activeElement !== caixa) escolher(praiaActual, true);
    pedirAsTuasDeNovo();
    if (mapaAVista() && !mapaGrande) abrirMapa();
  });
})();
