// Testes da conta do Praiómetro, contra o Worker a correr localmente (wrangler dev),
// com uma base D1 nova em cada corrida e tokens assinados por uma chave de ensaio.
//
//   cd conta && npm install && npm run testar
//
// O modo de ensaio (ENSAIO=1 no .dev.vars) só aceita as chaves de ensaio em pedidos a
// localhost/127.0.0.1 — ver ensaio() no src/index.js. Os tokens a sério do Google e da
// Apple continuam a ser verificados com as chaves deles.
import { spawn, execFileSync } from 'node:child_process';
import { generateKeyPairSync, createSign, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const WRANGLER = join(AQUI, 'node_modules', '.bin', 'wrangler');
const PORTA = 8791;
const BASE = `http://127.0.0.1:${PORTA}`;
const cfg = JSON.parse(readFileSync(join(AQUI, 'wrangler.jsonc'), 'utf8')
  .replace(/^\s*\/\/.*$/gm, ''));
const GOOGLE = cfg.vars.GOOGLE_CLIENTE;
const APPLE = cfg.vars.APPLE_CLIENTE;

// ------------------------------------------------------------- chaves de ensaio
const par = generateKeyPairSync('rsa', { modulusLength: 2048 });
const outro = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...par.publicKey.export({ format: 'jwk' }), kid: 'ensaio-1', alg: 'RS256', use: 'sig' };

const b64u = (x) => Buffer.from(x).toString('base64url');
function assinar(dec, { kid = 'ensaio-1', alg = 'RS256', chave = par.privateKey } = {}) {
  const a = b64u(JSON.stringify({ alg, kid, typ: 'JWT' }));
  const b = b64u(JSON.stringify(dec));
  const s = createSign('RSA-SHA256');
  s.update(`${a}.${b}`);
  return `${a}.${b}.${s.sign(chave).toString('base64url')}`;
}
const agora = () => Math.floor(Date.now() / 1000);
function tokenGoogle(o = {}) {
  const nonce = o.nonce ?? b64u(randomBytes(24));
  return { nonce, id_token: assinar({ iss: 'https://accounts.google.com', aud: GOOGLE, sub: o.sub ?? '1001',
    iat: agora(), exp: agora() + 3600, nonce: o.tokenNonce ?? nonce, name: 'Zé Teste', email: 'ze@exemplo.pt', ...o.dec }, o.ass) };
}
function tokenApple(o = {}) {
  const nonce = o.nonce ?? b64u(randomBytes(24));
  return { nonce, id_token: assinar({ iss: 'https://appleid.apple.com', aud: APPLE, sub: o.sub ?? '000123.abc',
    iat: agora(), exp: agora() + 600, nonce: o.tokenNonce ?? nonce, ...o.dec }, o.ass) };
}

// ------------------------------------------------------------------ o Worker
const pasta = mkdtempSync(join(tmpdir(), 'praiometro-conta-'));
writeFileSync(join(AQUI, '.dev.vars'),
  `ENSAIO=1\nENSAIO_CHAVES='${JSON.stringify({ keys: [jwk] })}'\n`);
execFileSync(WRANGLER, ['d1', 'migrations', 'apply', 'praiometro', '--local', '--persist-to', pasta],
  { cwd: AQUI, stdio: 'ignore', env: { ...process.env, CI: '1' } });
const dev = spawn(WRANGLER, ['dev', '--local', '--ip', '127.0.0.1', '--port', String(PORTA), '--persist-to', pasta],
  { cwd: AQUI, detached: true, stdio: 'ignore', env: { ...process.env, CI: '1' } });
const fim = () => { try { process.kill(-dev.pid); } catch (e) { } rmSync(pasta, { recursive: true, force: true }); };
process.on('exit', fim);

for (let i = 0; ; i++) {
  try { await fetch(BASE + '/'); break; } catch (e) {
    if (i > 120) { console.error('o wrangler dev não arrancou'); process.exit(2); }
    await new Promise((r) => setTimeout(r, 500));
  }
}

// ------------------------------------------------------------------- testes
let falhas = 0;
function ver(nome, ok, extra = '') {
  console.log(`  ${ok ? '✓' : '✗'} ${nome}${extra ? '  ' + extra : ''}`);
  if (!ok) falhas++;
}
async function api(caminho, { metodo = 'GET', token, corpo, origem = 'https://praiometro.pt' } = {}) {
  const h = { Origin: origem };
  if (token) h.Authorization = 'Bearer ' + token;
  if (corpo !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + caminho, { method: metodo, headers: h,
    body: corpo === undefined ? undefined : (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });
  const t = await r.text();
  let d = null;
  try { d = t ? JSON.parse(t) : null; } catch (e) { d = t; }
  return { estado: r.status, d, h: r.headers };
}
const entrar = (fornecedor, t) => api('/entrar', { metodo: 'POST', corpo: { fornecedor, ...t } });

console.log('\n== CORS ==');
{
  const r = await fetch(BASE + '/favoritos', { method: 'OPTIONS', headers: { Origin: 'https://praiometro.pt' } });
  ver('preflight do site', r.status === 204 && r.headers.get('access-control-allow-origin') === 'https://praiometro.pt');
  const m = await fetch(BASE + '/favoritos', { method: 'OPTIONS', headers: { Origin: 'https://mau.exemplo' } });
  ver('outra origem não recebe permissão', !m.headers.get('access-control-allow-origin'));
}

console.log('\n== entrar ==');
const g1 = tokenGoogle();
const eg = await entrar('google', g1);
ver('Google: entra', eg.estado === 200 && /^[A-Za-z0-9_-]{43}$/.test(eg.d.token), JSON.stringify({ nome: eg.d?.nome, email: eg.d?.email }));
ver('Google: devolve o nome e o email do token', eg.d.nome === 'Zé Teste' && eg.d.email === 'ze@exemplo.pt');
ver('o mesmo id_token outra vez é recusado', (await entrar('google', g1)).estado === 401);
const eg2 = await entrar('google', tokenGoogle());
ver('a mesma pessoa volta à mesma conta', eg2.estado === 200 && eg2.d.id === eg.d.id && eg2.d.token !== eg.d.token);
const ea = await entrar('apple', tokenApple());
ver('Apple sem email no token: entra, sem nome nem email', ea.estado === 200 && ea.d.nome === '' && ea.d.email === '' && ea.d.id !== eg.d.id);
const ea2 = await entrar('apple', tokenApple({ dec: { email: 'x7k2@privaterelay.appleid.com', email_verified: 'true', is_private_email: 'true' } }));
ver('Apple com email: devolve o email (e nome nenhum), na mesma conta', ea2.estado === 200 && ea2.d.email === 'x7k2@privaterelay.appleid.com'
  && ea2.d.nome === '' && ea2.d.id === ea.d.id, JSON.stringify({ email: ea2.d.email }));
ver('o mesmo sub noutro fornecedor é outra conta', (await entrar('apple', tokenApple({ sub: '1001' }))).d.id !== eg.d.id);

const recusas = [
  ['destinatário errado', 'google', tokenGoogle({ dec: { aud: 'outro.apps.googleusercontent.com' } })],
  ['token do Google apresentado como Apple', 'apple', tokenGoogle()],
  ['emissor errado', 'google', tokenGoogle({ dec: { iss: 'https://mau.exemplo' } })],
  ['expirado', 'google', tokenGoogle({ dec: { exp: agora() - 120 } })],
  ['emitido no futuro', 'google', tokenGoogle({ dec: { iat: agora() + 3600 } })],
  ['nonce trocado', 'google', tokenGoogle({ tokenNonce: 'outro-nonce-qualquer-com-tamanho' })],
  ['sem nonce no token', 'apple', (() => { const t = tokenApple(); t.id_token = assinar({ iss: 'https://appleid.apple.com', aud: APPLE, sub: 'x', exp: agora() + 600 }); return t; })()],
  ['assinado por outra chave com o mesmo kid', 'google', tokenGoogle({ ass: { chave: outro.privateKey } })],
  ['kid desconhecido', 'google', tokenGoogle({ ass: { kid: 'nao-existe' } })],
  ['alg HS256', 'google', tokenGoogle({ ass: { alg: 'HS256' } })],
];
for (const [nome, f, t] of recusas) {
  const r = await entrar(f, t);
  ver('recusa: ' + nome, r.estado === 401, `${r.estado} ${r.d && r.d.erro}`);
}
{
  const t = tokenGoogle();
  const [a, b, c] = t.id_token.split('.');
  const mexido = b64u(JSON.stringify({ ...JSON.parse(Buffer.from(b, 'base64url')), sub: 'outra-pessoa' }));
  const r = await entrar('google', { nonce: t.nonce, id_token: `${a}.${mexido}.${c}` });
  ver('recusa: corpo mexido depois de assinado', r.estado === 401, `${r.estado} ${r.d && r.d.erro}`);
}
ver('recusa: fornecedor inventado', (await entrar('facebook', tokenGoogle())).estado === 400);
ver('recusa: fornecedor «__proto__»', (await entrar('__proto__', tokenGoogle())).estado === 400);
ver('recusa: nonce curto', (await entrar('google', { ...tokenGoogle(), nonce: 'curto' })).estado === 400);
ver('recusa: JSON partido', (await api('/entrar', { metodo: 'POST', corpo: '{partido' })).estado === 400);
ver('recusa: corpo enorme', (await api('/entrar', { metodo: 'POST', corpo: 'x'.repeat(30000) })).estado === 413);

console.log('\n== regresso da Apple (form_post) ==');
{
  const forma = (corpo) => fetch(BASE + '/entrar/apple', { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://appleid.apple.com' }, body: corpo });
  const t = tokenApple();
  let r = await forma(new URLSearchParams({ state: 'EST4D0', code: 'c.0.abc', id_token: t.id_token,
    user: JSON.stringify({ email: 'ze@exemplo.pt', name: { firstName: 'Zé', lastName: 'Teste' } }) }).toString());
  const onde = r.headers.get('location') || '';
  const frag = new URLSearchParams(onde.split('#')[1] || '');
  ver('303 para o site, com o state e o id_token no fragmento', r.status === 303 && onde.startsWith(cfg.vars.SITE + '#')
    && frag.get('state') === 'EST4D0' && frag.get('id_token') === t.id_token, `${r.status} ${onde.slice(0, 60)}…`);
  ver('o code e o user (nome, email) ficam no Worker', !frag.has('code') && !frag.has('user') && !/Z%C3%A9|exemplo/.test(onde));
  ver('sem cache e sem Referer', /no-store/.test(r.headers.get('cache-control') || '') && r.headers.get('referrer-policy') === 'no-referrer');
  r = await forma('state=EST4D0&error=user_cancelled_authorize');
  const f2 = new URLSearchParams((r.headers.get('location') || '').split('#')[1] || '');
  ver('desistir: o erro e o state seguem para o site', r.status === 303 && f2.get('error') === 'user_cancelled_authorize' && f2.get('state') === 'EST4D0');
  r = await forma('state=EST4D0&id_token=' + 'x'.repeat(9000) + '&outra=coisa');
  const f3 = new URLSearchParams((r.headers.get('location') || '').split('#')[1] || '');
  ver('valores enormes e campos alheios não passam', r.status === 303 && !f3.has('id_token') && !f3.has('outra') && f3.get('state') === 'EST4D0');
  ver('corpo enorme: 413', (await forma('x=' + 'y'.repeat(30000))).status === 413);
  ver('GET /entrar/apple: 404', (await fetch(BASE + '/entrar/apple', { redirect: 'manual' })).status === 404);
  // e o token que passou por aqui entra mesmo
  const r2 = await entrar('apple', { nonce: t.nonce, id_token: frag.get('id_token') });
  ver('o token devolvido entra na conta', r2.estado === 200 && r2.d.id === ea.d.id);
}

console.log('\n== a app (desde 30 nov 2026) ==');
{
  const APPID = cfg.vars.APPLE_APP;
  // Apple nativa no iPhone: o token vem para o identificador da app, e é a MESMA conta do site.
  const an = await entrar('apple', tokenApple({ dec: { aud: APPID } }));
  ver('Apple nativa (aud = a app): entra na mesma conta do site', an.estado === 200 && an.d.id === ea.d.id, `${an.estado} ${an.d && an.d.erro}`);
  const outraApp = await entrar('apple', tokenApple({ dec: { aud: 'pt.outra.app' } }));
  ver('recusa: Apple para uma app que não é a nossa', outraApp.estado === 401 && outraApp.d.erro === 'destinatario', `${outraApp.estado} ${outraApp.d && outraApp.d.erro}`);
  const googleApp = await entrar('google', tokenGoogle({ dec: { aud: APPID } }));
  ver('recusa: Google com o identificador da app da Apple', googleApp.estado === 401, `${googleApp.estado} ${googleApp.d && googleApp.d.erro}`);

  // O browser do sistema devolve por POST (form_post); daqui segue para a app num endereço fixo.
  const forma = (caminho, corpo) => fetch(BASE + caminho, { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: corpo });
  const EST = 'app-' + b64u(randomBytes(18));
  const tg = tokenGoogle();
  let r = await forma('/entrar/app', new URLSearchParams({ state: EST, id_token: tg.id_token }).toString());
  let onde = r.headers.get('location') || '';
  let frag = new URLSearchParams(onde.split('#')[1] || '');
  ver('Google na app: 303 para praiometro://conta, com o state e o id_token', r.status === 303
    && onde.startsWith('praiometro://conta#') && frag.get('state') === EST && frag.get('id_token') === tg.id_token, `${r.status} ${onde.slice(0, 40)}`);
  ver('… sem cache e sem Referer', /no-store/.test(r.headers.get('cache-control') || '') && r.headers.get('referrer-policy') === 'no-referrer');
  const rg = await entrar('google', { nonce: tg.nonce, id_token: frag.get('id_token') });
  ver('… e o token devolvido entra na conta', rg.estado === 200 && rg.d.id === eg.d.id);
  r = await forma('/entrar/app', new URLSearchParams({ state: 'EST4D0', id_token: tokenGoogle().id_token }).toString());
  ver('recusa: /entrar/app com um state que não é da app', r.status === 400 && !r.headers.get('location'));
  r = await forma('/entrar/app', new URLSearchParams({ state: 'app-curto', id_token: 'x' }).toString());
  ver('recusa: state da app curto de mais', r.status === 400);
  r = await forma('/entrar/app', new URLSearchParams({ state: EST, error: 'access_denied' }).toString());
  frag = new URLSearchParams((r.headers.get('location') || '').split('#')[1] || '');
  ver('desistir no Google: o erro segue para a app', r.status === 303 && frag.get('error') === 'access_denied' && frag.get('state') === EST);
  ver('GET /entrar/app: 404', (await fetch(BASE + '/entrar/app', { redirect: 'manual' })).status === 404);

  // A Apple no Android (pelo browser): o mesmo regresso da Apple, mas de volta à app.
  const ta = tokenApple();
  r = await forma('/entrar/apple', new URLSearchParams({ state: EST, code: 'c.0', id_token: ta.id_token }).toString());
  onde = r.headers.get('location') || '';
  frag = new URLSearchParams(onde.split('#')[1] || '');
  ver('Apple pelo browser da app: 303 para praiometro://conta', r.status === 303 && onde.startsWith('praiometro://conta#')
    && frag.get('id_token') === ta.id_token && !frag.has('code'), `${r.status} ${onde.slice(0, 40)}`);
  r = await forma('/entrar/apple', new URLSearchParams({ state: 'EST4D0', id_token: ta.id_token }).toString());
  ver('… e a do site continua a ir para o site', (r.headers.get('location') || '').startsWith(cfg.vars.SITE + '#'));
}

console.log('\n== praias ==');
const T = eg.d.token, TA = ea.d.token;
ver('sem sessão: 401', (await api('/favoritos')).estado === 401);
ver('sessão inventada: 401', (await api('/favoritos', { token: b64u(randomBytes(32)) })).estado === 401);
ver('conta nova: vazia', JSON.stringify((await api('/favoritos', { token: T })).d) === '[]');
let r = await api('/favoritos', { metodo: 'POST', token: T, corpo: [{ praia_id: 'praia-a', nome: 'Praia A' }, { praia_id: 'praia-b', nome: 'Praia B' }] });
ver('juntar duas: 201 sem corpo', r.estado === 201 && r.d === null);
r = await api('/favoritos', { token: T });
ver('lê as duas, a primeira da lista à frente', r.d.length === 2 && r.d[0].praia_id === 'praia-a' && r.d[0].nome === 'Praia A' && !!Date.parse(r.d[0].criado_em));
await api('/favoritos', { metodo: 'POST', token: T, corpo: [{ praia_id: 'praia-a', nome: 'Praia A' }] });
ver('repetida não duplica', (await api('/favoritos', { token: T })).d.length === 2);
ver('a outra conta não vê nada', (await api('/favoritos', { token: TA })).d.length === 0);
const muitas = Array.from({ length: 15 }, (_, i) => ({ praia_id: 'p' + i, nome: 'P' + i }));
await api('/favoritos', { metodo: 'POST', token: T, corpo: muitas });
ver('nunca passa das 15', (await api('/favoritos', { token: T })).d.length === 15);
ver('16 de uma vez: 400', (await api('/favoritos', { metodo: 'POST', token: T, corpo: [...muitas, { praia_id: 'x' }] })).estado === 400);
ver('praia sem id: 400', (await api('/favoritos', { metodo: 'POST', token: T, corpo: [{ nome: 'sem id' }] })).estado === 400);
r = await api('/favoritos?praia_id=' + encodeURIComponent('praia-a'), { metodo: 'DELETE', token: T });
ver('apagar devolve a linha apagada', r.estado === 200 && r.d.length === 1 && r.d[0].praia_id === 'praia-a');
r = await api('/favoritos?praia_id=praia-a', { metodo: 'DELETE', token: T });
ver('apagar outra vez devolve zero linhas', r.estado === 200 && r.d.length === 0);
ver('a outra conta não apaga o que não é dela', (await api('/favoritos?praia_id=praia-b', { metodo: 'DELETE', token: TA })).d.length === 0
  && (await api('/favoritos', { token: T })).d.some((x) => x.praia_id === 'praia-b'));
await api('/favoritos', { metodo: 'POST', token: TA, corpo: [{ praia_id: 'Praia de São Martinho, 39.5,-9.1', nome: 'São Martinho' }] });
r = await api('/favoritos?praia_id=' + encodeURIComponent('Praia de São Martinho, 39.5,-9.1'), { metodo: 'DELETE', token: TA });
ver('id com acentos, vírgulas e espaços vai e volta', r.d.length === 1);

console.log('\n== sair e apagar ==');
ver('sair: 204', (await api('/sair', { metodo: 'POST', token: eg2.d.token })).estado === 204);
ver('depois de sair, aquela sessão morreu', (await api('/favoritos', { token: eg2.d.token })).estado === 401);
ver('e a outra sessão da mesma conta continua', (await api('/favoritos', { token: T })).estado === 200);
ver('sair sem sessão também é 204', (await api('/sair', { metodo: 'POST' })).estado === 204);
ver('apagar a conta: 204', (await api('/conta/apagar', { metodo: 'POST', token: T })).estado === 204);
ver('depois de apagar, a sessão morreu', (await api('/favoritos', { token: T })).estado === 401);
const volta = await entrar('google', tokenGoogle());
ver('voltar a entrar cria uma conta NOVA, vazia', volta.d.id !== eg.d.id && (await api('/favoritos', { token: volta.d.token })).d.length === 0);
ver('caminho desconhecido: 404', (await api('/nada')).estado === 404);

console.log(falhas ? `\nFALHAS: ${falhas}` : '\n✓ TODOS OS TESTES DA CONTA PASSARAM');
process.exit(falhas ? 1 : 0);
