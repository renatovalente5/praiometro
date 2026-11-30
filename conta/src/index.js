/* =============================================================
   CONTA DO PRAIÓMETRO — Worker da Cloudflare
   =============================================================
   Entrar com a Apple ou com o Google, e as praias guardadas na conta.

   SEM SEGREDOS DE NINGUÉM. O site pede ao Google um id_token
   (response_type=id_token), de volta no fragmento do endereço, e à Apple um
   code + id_token com o email (scope=email). Com scope, a Apple só responde
   por POST (form_post), e um site estático não recebe POSTs: a resposta vem
   a /entrar/apple, que a devolve ao site no fragmento, sem a abrir. O site
   manda o id_token para /entrar com o nonce que gerou, e é aí que este
   Worker confere a assinatura com as chaves públicas de quem o emitiu, o
   emissor, o destinatário (o nosso cliente), a validade e o nonce. Não há
   client_secret do Google nem chave .p8 da Apple: o código da Apple nem
   sequer se troca, e por isso não há nada para roubar daqui.

   A APP (desde 30 nov 2026) entra pelo mesmo caminho. No iPhone, a Apple é a
   nativa: o id_token vem para o identificador da app (APPLE_APP) em vez do do
   site, e o `sub` é o mesmo, porque é da equipa e não do cliente — a mesma
   pessoa tem as mesmas praias no site e na app. O Google (e a Apple no
   Android) abrem no browser do sistema e respondem por POST (form_post): a
   /entrar/app (Google) ou a /entrar/apple (Apple) devolvem o id_token à app
   num endereço FIXO, praiometro://conta, quando o `state` começa por «app-».
   Daí para a frente é igual ao site: a app manda o id_token a /entrar.

   O QUE SE GUARDA: o identificador (`sub`) que o Google ou a Apple dão, as
   praias, e as sessões — só o resumo SHA-256 do código, nunca o código. O
   email (e o nome, que só o Google dá) vêm no token e voltam para o
   browser, para o menu da conta; não ficam aqui.
   ============================================================= */

const FORNECEDORES = {
  google: {
    chaves: 'https://www.googleapis.com/oauth2/v3/certs',
    emissores: ['https://accounts.google.com', 'accounts.google.com'],
    clientes: (env) => [env.GOOGLE_CLIENTE],
  },
  apple: {
    chaves: 'https://appleid.apple.com/auth/keys',
    emissores: ['https://appleid.apple.com'],
    /* O site (Services ID) e a app (o identificador dela, na Apple nativa). */
    clientes: (env) => [env.APPLE_CLIENTE, env.APPLE_APP],
  },
};

/* Para onde voltam as entradas da app. Fixo, como o SITE: ninguém consegue
   usar estas portas para mandar o id_token de alguém para outro lado. */
const APP = 'praiometro://conta';
const daApp = (state) => typeof state === 'string' && /^app-[A-Za-z0-9_-]{16,120}$/.test(state);

const LIMITE = 15;                 // as mesmas 15 praias do favoritos.js
const PRAZO = 365 * 86400;         // uma sessão que ninguém usa há um ano morre
const RENOVAR = 86400;             // o «usada» grava-se no máximo uma vez por dia
const CORPO_MAX = 20000;           // bytes; 15 praias com nome cabem com folga

class Recusa extends Error {
  constructor(estado, motivo) {
    super(motivo);
    this.estado = estado;
    this.motivo = motivo;
  }
}

export default {
  async fetch(pedido, env) {
    const url = new URL(pedido.url);
    const cab = cors(pedido, env);
    if (pedido.method === 'OPTIONS') return new Response(null, { status: 204, headers: cab });
    let r;
    try {
      r = await encaminhar(pedido, env, url);
    } catch (e) {
      const recusa = e instanceof Recusa;
      /* Sem dados de ninguém no registo: só o motivo. */
      if (!recusa) console.error('conta: erro interno', e && e.message);
      r = json({ erro: recusa ? e.motivo : 'interno' }, recusa ? e.estado : 500);
    }
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(cab)) h.set(k, v);
    h.set('Cache-Control', 'no-store');
    return new Response(r.body, { status: r.status, headers: h });
  },
};

async function encaminhar(pedido, env, url) {
  const m = pedido.method;
  const c = url.pathname;
  if (c === '/entrar' && m === 'POST') return entrar(pedido, env, url);
  if (c === '/entrar/apple' && m === 'POST') return regressoDaApple(pedido, env);
  if (c === '/entrar/app' && m === 'POST') return regressoDoGoogleNaApp(pedido);
  if (c === '/sair' && m === 'POST') return sair(pedido, env);
  if (c === '/favoritos' && m === 'GET') return lerFavoritos(env, await quem(pedido, env));
  if (c === '/favoritos' && m === 'POST') return juntarFavoritos(pedido, env, await quem(pedido, env));
  if (c === '/favoritos' && m === 'DELETE') return apagarFavorito(env, await quem(pedido, env), url);
  if (c === '/conta/apagar' && m === 'POST') return apagarConta(env, await quem(pedido, env));
  throw new Recusa(404, 'caminho');
}

/* ------------------------------------------------------------------ CORS */
/* O site manda o código no cabeçalho Authorization, e não num cookie: o CORS
   aqui não é uma defesa, é só o que deixa o browser ler as respostas. */
function cors(pedido, env) {
  const origem = pedido.headers.get('Origin') || '';
  const permitidas = String(env.ORIGENS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const local = ensaio(env, new URL(pedido.url)) && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origem);
  const h = { Vary: 'Origin' };
  if (permitidas.includes(origem) || local) {
    h['Access-Control-Allow-Origin'] = origem;
    h['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}

/* O modo de ensaio só existe no `wrangler dev` (o ENSAIO vem do .dev.vars,
   que nunca é publicado) E só num pedido feito a esta máquina: mesmo que um
   dia alguém pusesse ENSAIO=1 nas variáveis de produção, um pedido ao
   workers.dev nunca o veria ligado. */
function ensaio(env, url) {
  return env.ENSAIO === '1' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
}

/* --------------------------------------------------------------- entrar */

async function entrar(pedido, env, url) {
  const c = await corpo(pedido);
  const nome = c && c.fornecedor;
  if (!Object.prototype.hasOwnProperty.call(FORNECEDORES, nome)) throw new Recusa(400, 'fornecedor');
  if (typeof c.id_token !== 'string' || c.id_token.length > 8000) throw new Recusa(400, 'token');
  if (typeof c.nonce !== 'string' || c.nonce.length < 16 || c.nonce.length > 200) throw new Recusa(400, 'nonce');

  const d = await verificarIdToken(env, nome, c.id_token, c.nonce, url);
  const agora = Math.floor(Date.now() / 1000);

  /* Uma vez só. O INSERT falha se o resumo já lá estiver, e é isso que se quer. */
  await env.DB.prepare('DELETE FROM entradas_usadas WHERE expira < ?1').bind(agora).run();
  try {
    await env.DB.prepare('INSERT INTO entradas_usadas (resumo, expira) VALUES (?1, ?2)')
      .bind(await resumo(c.id_token), Math.max(d.exp, agora) + 300).run();
  } catch (e) {
    throw new Recusa(401, 'repetido');
  }

  const linha = await env.DB.prepare(
    `INSERT INTO utilizadores (id, fornecedor, sub, criado_em) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (fornecedor, sub) DO UPDATE SET fornecedor = excluded.fornecedor
     RETURNING id`
  ).bind(crypto.randomUUID(), nome, d.sub, new Date().toISOString()).first();

  const token = aleatorio(32);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessoes WHERE usada < ?1').bind(agora - PRAZO),
    env.DB.prepare('INSERT INTO sessoes (resumo, utilizador, criada, usada) VALUES (?1, ?2, ?3, ?3)')
      .bind(await resumo(token), linha.id, agora),
  ]);

  /* O email vem no token dos dois (ao Google pedimos `email profile`, à Apple
     `email`, que pode ser o endereço de reencaminhamento dela); o nome só o
     Google o dá. Vão para o browser e não ficam na base. */
  const google = nome === 'google';
  return json({
    token,
    id: linha.id,
    fornecedor: nome,
    nome: google && typeof d.name === 'string' ? d.name.slice(0, 120) : '',
    email: typeof d.email === 'string' ? d.email.slice(0, 200) : '',
  });
}

/* A Apple volta por POST (form_post) quando se lhe pede o email. Aqui não se
   abre nem se confere nada: só se passa o state e o id_token (ou o erro) para
   o fragmento do site, e o resto segue pelo mesmo caminho do Google — o site
   confere o state com a mala dele e manda o token a /entrar. O `user` (nome e
   email, só na primeira vez) e o `code` ficam por aqui: o email também vem
   dentro do token, e o código não se troca. O destino é fixo (SITE): ninguém
   consegue usar isto para mandar alguém para outro lado. */
async function regressoDaApple(pedido, env) {
  const { volta, state } = await lerRegresso(pedido);
  /* A app no Android entra com a Apple pelo browser: volta à app, e não ao site. */
  const destino = daApp(state) ? APP : String(env.SITE || 'https://praiometro.pt/');
  return paraOndeVolta(destino, volta);
}

/* O Google na app: o browser do sistema traz o id_token por POST (form_post),
   e daqui segue para a app no endereço fixo. Só para a app — o site recebe o
   Google no fragmento, sem passar por aqui. */
async function regressoDoGoogleNaApp(pedido) {
  const { volta, state } = await lerRegresso(pedido);
  if (!daApp(state)) throw new Recusa(400, 'state');
  return paraOndeVolta(APP, volta);
}

async function lerRegresso(pedido) {
  const t = await pedido.text();
  if (t.length > CORPO_MAX) throw new Recusa(413, 'grande');
  const f = new URLSearchParams(t);
  const volta = new URLSearchParams();
  for (const k of ['state', 'id_token', 'error']) {
    const v = f.get(k);
    if (v && v.length <= 8000) volta.set(k, v);
  }
  return { volta, state: f.get('state') };
}

function paraOndeVolta(destino, volta) {
  return new Response(null, {
    status: 303,
    headers: { Location: destino + '#' + volta.toString(), 'Referrer-Policy': 'no-referrer' },
  });
}

async function verificarIdToken(env, nome, token, nonce, url) {
  const f = FORNECEDORES[nome];
  const clientes = f.clientes(env).filter(Boolean);
  if (!clientes.length) throw new Recusa(503, 'fornecedor-desligado');
  const p = token.split('.');
  if (p.length !== 3) throw new Recusa(401, 'token');
  let cab, dec;
  try {
    cab = JSON.parse(texto(p[0]));
    dec = JSON.parse(texto(p[1]));
  } catch (e) {
    throw new Recusa(401, 'token');
  }
  if (!cab || cab.alg !== 'RS256' || typeof cab.kid !== 'string') throw new Recusa(401, 'token');
  const jwk = await chavePublica(env, nome, cab.kid, url);
  if (!jwk || jwk.kty !== 'RSA') throw new Recusa(401, 'chave');
  const chave = await crypto.subtle.importKey(
    'jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const certa = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', chave, bytes(p[2]), new TextEncoder().encode(p[0] + '.' + p[1]));
  if (!certa) throw new Recusa(401, 'assinatura');

  const agora = Math.floor(Date.now() / 1000);
  if (!f.emissores.includes(dec.iss)) throw new Recusa(401, 'emissor');
  const aud = Array.isArray(dec.aud) ? dec.aud : [dec.aud];
  if (!aud.some((a) => clientes.includes(a))) throw new Recusa(401, 'destinatario');
  if (typeof dec.exp !== 'number' || dec.exp < agora - 30) throw new Recusa(401, 'expirado');
  if (typeof dec.iat === 'number' && dec.iat > agora + 300) throw new Recusa(401, 'futuro');
  if (typeof dec.sub !== 'string' || !dec.sub || dec.sub.length > 255) throw new Recusa(401, 'sub');
  if (typeof dec.nonce !== 'string' || !iguais(dec.nonce, nonce)) throw new Recusa(401, 'nonce');
  return dec;
}

/* As chaves públicas do Google e da Apple rodam: guarda-se a lista uma hora,
   e um `kid` desconhecido obriga a ir buscá-la outra vez, sem cache, antes de
   se recusar o token. */
const memoria = new Map();

async function chavePublica(env, nome, kid, url) {
  if (ensaio(env, url) && env.ENSAIO_CHAVES) {
    const k = (JSON.parse(env.ENSAIO_CHAVES).keys || []).find((x) => x.kid === kid);
    if (k) return k;
  }
  for (let vez = 0; vez < 2; vez++) {
    let m = memoria.get(nome);
    if (vez === 1 || !m || m.ate < Date.now()) {
      const r = await fetch(FORNECEDORES[nome].chaves, vez === 0
        ? { cf: { cacheTtl: 3600, cacheEverything: true } }
        : { cache: 'no-store' });
      if (!r.ok) throw new Recusa(502, 'chaves');
      const d = await r.json();
      m = { chaves: Array.isArray(d.keys) ? d.keys : [], ate: Date.now() + 3600 * 1000 };
      memoria.set(nome, m);
    }
    const k = m.chaves.find((x) => x.kid === kid);
    if (k) return k;
  }
  return null;
}

/* ------------------------------------------------------------- sessões */

async function quem(pedido, env) {
  const m = /^Bearer ([A-Za-z0-9_-]{40,64})$/.exec(pedido.headers.get('Authorization') || '');
  if (!m) throw new Recusa(401, 'sessao');
  const r = await resumo(m[1]);
  const s = await env.DB.prepare('SELECT utilizador, usada FROM sessoes WHERE resumo = ?1').bind(r).first();
  if (!s) throw new Recusa(401, 'sessao');
  const agora = Math.floor(Date.now() / 1000);
  if (agora - s.usada > PRAZO) {
    await env.DB.prepare('DELETE FROM sessoes WHERE resumo = ?1').bind(r).run();
    throw new Recusa(401, 'sessao');
  }
  if (agora - s.usada > RENOVAR) {
    await env.DB.prepare('UPDATE sessoes SET usada = ?2 WHERE resumo = ?1').bind(r, agora).run();
  }
  return { utilizador: s.utilizador, resumo: r };
}

/* Terminar sessão não exige uma sessão válida: quem já não a tem, já saiu. */
async function sair(pedido, env) {
  const m = /^Bearer ([A-Za-z0-9_-]{40,64})$/.exec(pedido.headers.get('Authorization') || '');
  if (m) await env.DB.prepare('DELETE FROM sessoes WHERE resumo = ?1').bind(await resumo(m[1])).run();
  return new Response(null, { status: 204 });
}

/* Apagar mesmo: as praias, as sessões e o identificador. Não confia no
   ON DELETE CASCADE sozinho — apaga as três tabelas pela ordem certa. */
async function apagarConta(env, u) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM favoritos WHERE utilizador = ?1').bind(u.utilizador),
    env.DB.prepare('DELETE FROM sessoes WHERE utilizador = ?1').bind(u.utilizador),
    env.DB.prepare('DELETE FROM utilizadores WHERE id = ?1').bind(u.utilizador),
  ]);
  return new Response(null, { status: 204 });
}

/* ------------------------------------------------------------ favoritos */

async function lerFavoritos(env, u) {
  const { results } = await env.DB.prepare(
    'SELECT praia_id, nome, criado_em FROM favoritos WHERE utilizador = ?1 ORDER BY criado_em DESC'
  ).bind(u.utilizador).all();
  return json(results);
}

/* Junta sem substituir, e nunca para lá das 15: o que passa do limite fica de
   fora em silêncio. Um erro aqui mandava a praia para a fila do site, que a
   voltava a tentar em cada arranque para sempre. */
async function juntarFavoritos(pedido, env, u) {
  const c = await corpo(pedido);
  if (!Array.isArray(c) || c.length > LIMITE) throw new Recusa(400, 'pedido');
  const itens = c.map((x) => {
    if (!x || typeof x.praia_id !== 'string' || !x.praia_id || x.praia_id.length > 200) {
      throw new Recusa(400, 'pedido');
    }
    return { id: x.praia_id, nome: typeof x.nome === 'string' ? x.nome.slice(0, 200) : '' };
  });
  if (itens.length) {
    const agora = Date.now();
    const st = env.DB.prepare(
      `INSERT INTO favoritos (utilizador, praia_id, nome, criado_em)
       SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM favoritos WHERE utilizador = ?1) < ?5
       ON CONFLICT (utilizador, praia_id) DO NOTHING`);
    /* O primeiro da lista é o mais recente: fica com a hora mais alta. */
    await env.DB.batch(itens.map((x, i) =>
      st.bind(u.utilizador, x.id, x.nome, new Date(agora - i).toISOString(), LIMITE)));
  }
  return new Response(null, { status: 201 });
}

/* Devolve as linhas apagadas: zero linhas é zero linhas, e o site trata-o
   como tal (a remoção fica na fila dele até a conta estar certa). */
async function apagarFavorito(env, u, url) {
  const id = url.searchParams.get('praia_id') || '';
  if (!id || id.length > 200) throw new Recusa(400, 'pedido');
  const { results } = await env.DB.prepare(
    'DELETE FROM favoritos WHERE utilizador = ?1 AND praia_id = ?2 RETURNING praia_id'
  ).bind(u.utilizador, id).all();
  return json(results);
}

/* --------------------------------------------------------------- ajudas */

async function corpo(pedido) {
  const t = await pedido.text();
  if (t.length > CORPO_MAX) throw new Recusa(413, 'grande');
  try {
    return JSON.parse(t);
  } catch (e) {
    throw new Recusa(400, 'json');
  }
}

function json(d, estado = 200) {
  return new Response(JSON.stringify(d), {
    status: estado,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function b64url(buf) {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

function texto(b64) {
  return new TextDecoder().decode(bytes(b64));
}

function aleatorio(n) {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}

async function resumo(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* Comparação em tempo constante: o nonce não é um segredo forte, mas não custa. */
function iguais(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
