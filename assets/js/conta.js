/* =============================================================
   CONTA — entrar com a Apple ou com o Google e sincronizar as praias
   =============================================================
   Fala com a conta do Praiómetro — um Worker da Cloudflare, na pasta
   conta/ do repositório — por HTTP, sem SDK nenhum.

   ENTRAR SEM SEGREDOS. O Google devolve um id_token (response_type=id_token)
   no FRAGMENTO do endereço (#…), que nunca sai do browser — nem o GitHub
   Pages o vê. A Apple só dá o email a quem o pede (scope=email), e então só
   responde por POST: a resposta vai ao Worker (/entrar/apple), que a
   devolve aqui no fragmento, igual à do Google. Este ficheiro manda o
   id_token ao Worker com o nonce que gerou ao sair, e é o Worker que
   confere a assinatura do Google ou da Apple. O «state» impede que um
   regresso forjado entre por aqui; o nonce amarra o token a esta ida; e o
   Worker só aceita cada token uma vez.

   A SESSÃO é um código ao acaso que o Worker dá e de que só guarda o
   resumo. O email (e o nome, que só o Google dá) ficam neste browser, para
   o menu da conta.
   ============================================================= */
(function () {
  'use strict';

  var API = 'https://praiometro-conta.renato-lima-valente-dcb.workers.dev';
  /* Nos ensaios (a bateria, o wrangler dev) a conta pode estar noutro sítio —
     mas só nesta máquina: em praiometro.pt esta linha não muda nada. */
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    try { API = localStorage.getItem('pm:api') || API; } catch (e) { }
  }

  /* Os identificadores são públicos por natureza: vão no endereço que se abre.
     O Google só aceita voltar a https://praiometro.pt/ (e a
     http://localhost:4182/, para ensaios); a Apple, com o email pedido, volta
     ao Worker (/entrar/apple), que reencaminha para https://praiometro.pt/. */
  var FORNECEDORES = {
    apple: function (volta, estado, nonce) {
      return 'https://appleid.apple.com/auth/authorize'
        + '?client_id=pt.praiometro.site'
        + '&redirect_uri=' + encodeURIComponent(API + '/entrar/apple')
        + '&response_type=' + encodeURIComponent('code id_token')
        + '&response_mode=form_post'
        + '&scope=email'
        + '&state=' + estado + '&nonce=' + nonce;
    },
    google: function (volta, estado, nonce) {
      return 'https://accounts.google.com/o/oauth2/v2/auth'
        + '?client_id=386144876229-8sfn5rv0fdp3622l760nqkrg5jvouggq.apps.googleusercontent.com'
        + '&redirect_uri=' + encodeURIComponent(volta)
        + '&response_type=id_token'
        + '&scope=' + encodeURIComponent('openid email profile')
        + '&prompt=select_account'
        + '&state=' + estado + '&nonce=' + nonce;
    }
  };

  /* Prefixadas: renatovalente5.github.io é uma origem só, partilhada com todos
     os outros sites que lá vivem, e portanto um localStorage só. */
  var CHAVE_SESSAO = 'pm:sessao';
  var CHAVE_IDA = 'pm:entrada';
  /* A mala da ida também fica no localStorage, com o state no nome: se o
     separador perder o sessionStorage na ida e volta à Apple ou ao Google,
     o regresso encontra-a na mesma. Vale 15 minutos e sai ao ser usada. */
  var PREFIXO_IDA = 'pm:entrada:';
  var IDA_VALE = 15 * 60 * 1000;
  var sessao = null;
  var ouvintes = [];

  /* ------------------------------------------------------------ ajudas */

  function b64url(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function aleatorio(n) {
    var a = new Uint8Array(n);
    crypto.getRandomValues(a);
    return b64url(a);
  }

  function guardarSessao(s) {
    sessao = s;
    try {
      if (s) localStorage.setItem(CHAVE_SESSAO, JSON.stringify(s));
      else localStorage.removeItem(CHAVE_SESSAO);
    } catch (e) { }
    ouvintes.forEach(function (f) { try { f(s); } catch (e) { } });
  }

  function lerSessao() {
    try {
      var s = JSON.parse(localStorage.getItem(CHAVE_SESSAO) || 'null');
      if (s && typeof s.token === 'string' && s.id) return s;
      /* Uma sessão do tempo do Supabase (access_token/refresh_token) já não
         abre nada: sai, e o «Entrar» volta a aparecer. As praias do aparelho
         ficam onde estão. */
      if (s) localStorage.removeItem(CHAVE_SESSAO);
    } catch (e) { }
    return null;
  }

  /* --------------------------------------------------------- o servidor */

  function pedir(caminho, opcoes) {
    if (!sessao) return Promise.reject(new Error('sem sessão'));
    var o = opcoes || {};
    var h = { 'Authorization': 'Bearer ' + sessao.token };
    if (o.body) h['Content-Type'] = 'application/json';
    o.headers = h;
    return fetch(API + caminho, o).then(function (r) {
      /* Só se apaga a sessão quando o servidor DIZ que ela já não existe —
         terminada noutro aparelho, conta apagada, um ano sem uso. Uma falha
         de rede (wifi de hotel, avião, túnel) nem chega aqui: não pode
         obrigar ninguém a entrar outra vez. */
      if (r.status === 401) guardarSessao(null);
      if (!r.ok) return r.text().then(function (t) { throw new Error(r.status + ' ' + t); });
      /* Ler o texto e só depois decidir: o juntar responde 201 SEM corpo. */
      return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    });
  }

  /* ------------------------------------------------------------ entrar */

  function entrar(fornecedor) {
    var ir = Object.prototype.hasOwnProperty.call(FORNECEDORES, fornecedor) && FORNECEDORES[fornecedor];
    if (!ir) return Promise.reject(new Error('fornecedor'));
    if (!(window.crypto && crypto.getRandomValues)) return Promise.reject(new Error('contexto-inseguro'));
    /* A página que está aberta vai na mala e volta no regresso: os dois só
       aceitam voltar à raiz. Desde 28 nov 2026 a praia é um CAMINHO
       (/praia-do-furadouro/) e já não o #praia de antes, por isso vai o
       endereço inteiro, menos o domínio. */
    var ida = { fornecedor: fornecedor, estado: aleatorio(24), nonce: aleatorio(32),
      volta: location.pathname + location.search + location.hash, criada: new Date().getTime() };
    var texto = JSON.stringify(ida);
    /* Sem a mala não há regresso possível: mais vale não sair da página do
       que mandar a pessoa ao Google ou à Apple para voltar a um erro.
       Acontece no iOS com «Bloquear todos os cookies» e em webviews. */
    try {
      sessionStorage.setItem(CHAVE_IDA, texto);
      if (sessionStorage.getItem(CHAVE_IDA) !== texto) throw new Error('não gravou');
    } catch (e) {
      return Promise.reject(new Error('armazenamento-bloqueado'));
    }
    try {
      limparMalasVelhas();
      localStorage.setItem(PREFIXO_IDA + ida.estado, texto);
    } catch (e) { }
    location.href = ir(location.origin + '/', ida.estado, ida.nonce);
    return Promise.resolve();
  }

  /* Volta da Apple ou do Google: o token vem no fragmento. Limpa o endereço
     logo (o token não pode ficar no histórico, e a leitura do #praia que vem
     a seguir tem de encontrar uma praia) e troca o token por uma sessão. */
  function tratarRegresso() {
    var h = (location.hash || '').slice(1);
    if (!/(^|&)(id_token|error)=/.test(h)) return Promise.resolve(null);
    var p = new URLSearchParams(h);
    var veio = p.get('state') || '';
    var ida = null, deOnde = 'separador';
    try { ida = JSON.parse(sessionStorage.getItem(CHAVE_IDA) || 'null'); } catch (e) { }
    if ((!ida || ida.estado !== veio) && veio) {
      var guardada = null;
      try { guardada = JSON.parse(localStorage.getItem(PREFIXO_IDA + veio) || 'null'); } catch (e) { }
      if (guardada && new Date().getTime() - (guardada.criada || 0) < IDA_VALE) { ida = guardada; deOnde = 'aparelho'; }
    }
    try { sessionStorage.removeItem(CHAVE_IDA); } catch (e) { }
    try { if (veio) localStorage.removeItem(PREFIXO_IDA + veio); } catch (e) { }
    /* A volta é um caminho DESTE site (desde 28 nov 2026, /praia-do-furadouro/).
       Decide-se pela ORIGEM, e não pelo texto: «/\outro.pt» começa por uma
       barra só, e o browser lê-o como //outro.pt. Uma mala do tempo do #praia
       (válida 15 minutos) traz só o fragmento: junta-se à raiz, e o app.js
       passa-o para o caminho novo. Sem mala, ou com uma que não presta, sai só
       o token. */
    var volta = String((ida && ida.volta) || '');
    var destino = location.pathname + location.search;
    if (volta.charAt(0) === '#') destino += volta;
    else if (volta.charAt(0) === '/') {
      try {
        var u = new URL(volta, location.origin);
        if (u.origin === location.origin) destino = u.pathname + u.search + u.hash;
      } catch (e) { }
    }
    /* Num try: isto corre no arranque, e um SecurityError aqui saía por cima do
       .catch() de quem o chama e parava o app.js inteiro. O token sai à mesma. */
    try { history.replaceState(null, '', destino); } catch (e) {
      try { history.replaceState(null, '', location.pathname); } catch (e2) { }
    }

    /* PORQUÊ, quando falha: o motivo e os NOMES dos parâmetros que voltaram —
       nunca os valores, que trazem o token — ficam na consola e neste
       separador. Sem isto, uma entrada recusada não deixava rasto nenhum. */
    function falhou(motivo, extra) {
      var nomes = [];
      p.forEach(function (v, k) { nomes.push(k); });
      var d = { motivo: motivo, fornecedor: ida && ida.fornecedor, mala: ida ? deOnde : 'nenhuma',
        parametros: nomes.join(','), erro: p.get('error') || '', extra: extra || '', quando: new Date().toISOString() };
      try { sessionStorage.setItem('pm:entrada-falha', JSON.stringify(d)); } catch (e) { }
      try { console.warn('Praiómetro: a entrada falhou ' + JSON.stringify(d)); } catch (e) { }
      return new Error(motivo);
    }

    if (!ida || !p.get('state') || p.get('state') !== ida.estado) {
      return Promise.reject(falhou('regresso-desconhecido', !ida ? 'sem mala'
        : !p.get('state') ? 'sem state' : 'state com ' + p.get('state').length + ' letras, a mala tem ' + (ida.estado || '').length));
    }
    var erro = p.get('error');
    if (erro) {
      /* Desistir no ecrã do Google ou da Apple não é um erro: a pessoa mudou de ideias. */
      var desistiu = erro === 'access_denied' || erro === 'user_cancelled_authorize';
      return Promise.reject(desistiu ? new Error('cancelado') : falhou(erro));
    }
    var idToken = p.get('id_token');
    if (!idToken) return Promise.reject(falhou('sem-token'));
    return fetch(API + '/entrar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fornecedor: ida.fornecedor, id_token: idToken, nonce: ida.nonce })
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok || !d || !d.token) throw falhou('recusada pela conta', r.status + ' ' + ((d && d.erro) || ''));
        var s = { token: d.token, id: d.id, fornecedor: d.fornecedor, nome: d.nome || '', email: d.email || '' };
        guardarSessao(s);
        return s;
      });
    });
  }

  /* As malas de entradas que nunca voltaram (a pessoa fechou o separador do
     Google a meio) não ficam no aparelho para sempre. */
  function limparMalasVelhas() {
    var agora = new Date().getTime(), velhas = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(PREFIXO_IDA) === 0) {
        var m = null;
        try { m = JSON.parse(localStorage.getItem(k)); } catch (e) { }
        if (!m || agora - (m.criada || 0) > IDA_VALE) velhas.push(k);
      }
    }
    velhas.forEach(function (k) { localStorage.removeItem(k); });
  }

  function sair() {
    var t = sessao && sessao.token;
    /* Sair devolve o aparelho ao estado de antes de entrar, e a lista que volta
       é a local: se entrar outra vez, tem de haver fusão de novo.

       A fila também tem de ir. Ficava lá, e o drenar() da PRÓXIMA conta a
       entrar neste aparelho cumpria-a — escrevia as intenções de uma pessoa na
       conta de outra. Num computador partilhado é o que não pode acontecer. */
    try { localStorage.removeItem(CHAVE_FUNDIDO); } catch (e) { }
    try { localStorage.removeItem(CHAVE_PEND); } catch (e) { }
    guardarSessao(null);
    if (!t) return Promise.resolve();
    return fetch(API + '/sair', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + t },
      keepalive: true
    }).then(function () { }, function () { });
  }

  /* ---------------------------------------------------------- favoritos */

  function lerNuvem() {
    return pedir('/favoritos');
  }
  function juntarNuvem(itens) {
    if (!itens.length) return Promise.resolve(null);
    return pedir('/favoritos', {
      method: 'POST',
      body: JSON.stringify(itens.map(function (f) { return { praia_id: f.id, nome: f.n }; }))
    });
  }
  /* A resposta traz as linhas apagadas, e zero linhas é erro — é o que manda
     a remoção para a fila. Sem isto, uma remoção que não chegou à conta
     passava por sucesso e a praia voltava na fusão seguinte. */
  function apagarNuvem(praiaId) {
    return pedir('/favoritos?praia_id=' + encodeURIComponent(praiaId), { method: 'DELETE' })
      .then(function (linhas) {
        if (!linhas || !linhas.length) throw new Error('DELETE sem efeito: 0 linhas apagadas');
        return linhas;
      });
  }

  /* ------------------------------------------------ operações por cumprir */
  /* Uma escrita na nuvem que falhe não pode simplesmente evaporar-se. No caso
     de uma remoção é visível: a praia que a pessoa tirou volta na fusão
     seguinte, porque continua na conta. Fica aqui à espera da próxima
     oportunidade — e a fusão sabe ignorar o que está marcado para apagar. */
  var CHAVE_PEND = 'pm:pendentes';

  function pendentes() {
    try {
      var v = JSON.parse(localStorage.getItem(CHAVE_PEND) || '[]');
      return Array.isArray(v) ? v.filter(function (x) { return x && x.id && x.op; }) : [];
    } catch (e) { return []; }
  }
  function gravarPend(v) {
    try { localStorage.setItem(CHAVE_PEND, JSON.stringify(v.slice(-50))); } catch (e) { }
  }
  /* A última acção sobre uma praia manda: marcar e desmarcar sem rede não pode
     deixar as duas na fila a lutar uma com a outra. */
  function adiar(op) {
    gravarPend(pendentes().filter(function (x) { return x.id !== op.id; }).concat([op]));
  }
  /* Uma escrita que teve êxito torna sem sentido o que estava na fila para a
     MESMA praia. Sem isto: a marcação falha por falta de rede e fica um 'add'
     na fila; a pessoa remove a praia e a remoção passa; o 'add' esquecido
     continua lá, e no arranque seguinte o drenar() volta a inserir a praia na
     conta. Uma praia removida a reaparecer, outra vez. */
  function cumprido(id) {
    if (!id) return;
    var v = pendentes();
    var fica = v.filter(function (x) { return x.id !== id; });
    if (fica.length !== v.length) gravarPend(fica);
  }
  /* Uma remoção cuja praia já não está na conta está cumprida, venha isso do
     DELETE ter funcionado ou de a linha nunca lá ter estado. Sem isto, agora
     que zero linhas conta como erro, essa remoção ficava na fila a ser tentada
     em cada arranque para sempre. */
  function esquecerRemocoes(idsCumpridos) {
    var fora = {};
    (idsCumpridos || []).forEach(function (i) { fora[i] = 1; });
    if (!Object.keys(fora).length) return;
    gravarPend(pendentes().filter(function (x) { return !(x.op === 'del' && fora[x.id]); }));
  }
  /* ------------------------------------------- primeira fusão por aparelho */
  /* A união entre a lista do aparelho e a da conta serve para não perder o que
     alguém marcou antes de entrar. Mas só pode acontecer UMA vez por conta e
     por aparelho: se acontecesse em todas as sincronizações, uma praia apagada
     noutro aparelho voltava sempre a ser juntada aqui. Guarda-se o id da conta
     e não um simples «sim», para que entrar com outra conta volte a fundir. */
  var CHAVE_FUNDIDO = 'pm:fundido';
  function jaFundiu() {
    if (!sessao || !sessao.id) return false;
    try { return localStorage.getItem(CHAVE_FUNDIDO) === sessao.id; } catch (e) { return false; }
  }
  function marcarFundido() {
    if (!sessao || !sessao.id) return;
    try { localStorage.setItem(CHAVE_FUNDIDO, sessao.id); } catch (e) { }
  }

  function drenar() {
    var v = pendentes();
    if (!v.length || !sessao) return Promise.resolve([]);
    return Promise.all(v.map(function (o) {
      var p = o.op === 'add' ? juntarNuvem([{ id: o.id, n: o.n }]) : apagarNuvem(o.id);
      return p.then(function () { return null; }).catch(function () { return o; });
    })).then(function (r) {
      var falhados = r.filter(Boolean);
      gravarPend(falhados);
      return falhados;
    });
  }
  /* Apagar mesmo: a conta, o identificador do Google ou da Apple, as sessões
     e as praias guardadas — o art. 17.º do RGPD dá direito a isso. O Worker
     não aceita nenhum id vindo daqui: apaga a conta da sessão que pede. */
  function apagarConta() {
    return pedir('/conta/apagar', { method: 'POST' }).then(function () {
      sair();      /* sem esperar: a sessão já não existe do lado de lá */
    });
  }

  /* ------------------------------------------------------------ público */

  sessao = lerSessao();

  window.Conta = {
    /* Sem números ao acaso não há state nem nonce, e mais vale não mostrar o
       botão do que mostrá-lo morto. */
    disponivel: function () {
      return !!(window.crypto && crypto.getRandomValues);
    },
    activa: function () { return !!sessao; },
    quem: function () {
      return sessao ? { id: sessao.id, email: sessao.email, nome: sessao.nome, fornecedor: sessao.fornecedor } : null;
    },
    entrar: entrar,
    sair: sair,
    tratarRegresso: tratarRegresso,
    lerNuvem: lerNuvem,
    juntarNuvem: juntarNuvem,
    apagarNuvem: apagarNuvem,
    pendentes: pendentes,
    adiar: adiar,
    cumprido: cumprido,
    esquecerRemocoes: esquecerRemocoes,
    jaFundiu: jaFundiu,
    marcarFundido: marcarFundido,
    drenar: drenar,
    apagarConta: apagarConta,
    aoMudar: function (f) { ouvintes.push(f); }
  };
})();
