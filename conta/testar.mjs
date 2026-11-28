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
ver('Apple: entra, sem nome nem email', ea.estado === 200 && ea.d.nome === '' && ea.d.email === '' && ea.d.id !== eg.d.id);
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
