/* A REGRA DO rede.js CONTRA FALHAS DE REDE A SÉRIO.
   =============================================================
   Correr:  node _source/testar-rede.js

   O `eDaRede()` decide se um erro é «não consegui medir» (código 2, aviso
   amarelo) ou «medi e está mal» (código 1, vermelho). Errar para um lado pinta
   o CI de vermelho por causa da rede de outra pessoa; errar para o outro
   esconde um defeito nosso atrás de um amarelo que ninguém lê.

   Por isso os erros aqui não são inventados: são os que o `fetch` do Node
   atira de verdade, contra servidores locais que falham de propósito — um que
   nunca responde, um que pára a meio do corpo, um que corta a ligação. Nenhum
   pedido sai da máquina; o único que pode chegar ao resolvedor é o do nome
   `.invalid`, que é reservado e nunca resolve. Leva uns 3 s.

   Foi assim que se viu o buraco: o corpo que pára e a ligação que cai a meio
   davam `TypeError: terminated`, que nada casava, e saíam com 1. */
'use strict';
const http = require('http');
const net = require('net');
const path = require('path');
const { spawnSync } = require('child_process');
const { eDaRede } = require('./rede.js');

let falhas = 0;
function ver(nome, e, rede) {
  const deu = eDaRede(e);
  const camadas = [];
  for (let x = e, v = 0; x && v < 4; x = x.cause, v++) {
    camadas.push(String(x.message || x).slice(0, 70) + (x.code ? ' [' + x.code + ']' : ''));
  }
  if (deu === rede) {
    console.log('  ✓ ' + (rede ? 'rede ' : 'nosso') + '  ' + nome);
  } else {
    falhas++;
    console.log('  ✗ ' + nome + ': devia ser ' + (rede ? 'REDE (código 2)' : 'NOSSO (código 1)')
      + ' e o eDaRede diz o contrário — ' + camadas.join(' <- '));
  }
}

/* O erro que uma promessa atira, ou um erro a dizer que ela não atirou. Uma
   falha que não falha é defeito do teste, e tem de se ver. */
async function apanhar(f) {
  try { await f(); } catch (e) { return e; }
  return new Error('SEM ERRO: o servidor de ensaio não falhou como devia');
}

function ouvir(srv) {
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
}

(async function () {
  /* OS PRAZOS DE 300 s ENCURTAM-SE com o despachante que o próprio Node traz.
     Ele só existe depois do primeiro `fetch`, e por isso se faz um primeiro. */
  const s0 = http.createServer((q, r) => r.end('{}'));
  const p0 = await ouvir(s0);
  await (await fetch('http://127.0.0.1:' + p0 + '/')).text();
  s0.close();
  const global = globalThis[Symbol.for('undici.globalDispatcher.1')];
  if (!global || typeof global.constructor !== 'function') {
    console.error('✗ não encontrei o despachante do undici no Node ' + process.version
      + ' — sem ele os prazos são de 300 s e este teste não consegue provocá-los');
    process.exit(1);
  }
  const curto = new global.constructor({ headersTimeout: 400, bodyTimeout: 400 });

  const mudo = net.createServer(() => { });                       // aceita e cala-se
  const pMudo = await ouvir(mudo);
  const lento = http.createServer((q, r) => {                     // cabeçalhos, e pára
    r.writeHead(200, { 'content-type': 'application/json' });
    r.write('{"elements":[');
  });
  const pLento = await ouvir(lento);
  const cai = http.createServer((q, r) => {                       // cabeçalhos, e corta
    r.writeHead(200, { 'content-type': 'application/json', 'content-length': '100000' });
    r.write('{"elements":[');
    setTimeout(() => r.socket.destroy(), 30);
  });
  const pCai = await ouvir(cai);
  const fechada = http.createServer();                            // uma porta que deixa de ouvir
  const pFechada = await ouvir(fechada);
  await new Promise((r) => fechada.close(r));
  const u = (p) => 'http://127.0.0.1:' + p + '/';

  console.log('a rede falha — código 2, aviso amarelo:');
  ver('os cabeçalhos não chegam (o Overpass de 7 nov 2026)',
    await apanhar(() => fetch(u(pMudo), { dispatcher: curto })), true);
  ver('o corpo pára a meio', await apanhar(async () =>
    (await fetch(u(pLento), { dispatcher: curto })).json()), true);
  ver('a ligação cai a meio do corpo, lido com .text()', await apanhar(async () =>
    (await fetch(u(pCai))).text()), true);
  ver('a ligação cai a meio do corpo, lido com .json()', await apanhar(async () =>
    (await fetch(u(pCai))).json()), true);
  ver('o nosso próprio prazo (AbortSignal.timeout)', await apanhar(() =>
    fetch(u(pMudo), { signal: AbortSignal.timeout(300) })), true);
  ver('ligação recusada', await apanhar(() => fetch(u(pFechada))), true);
  ver('nome que não resolve', await apanhar(() => fetch('http://praiometro-teste.invalid/')), true);
  /* As recusas que os nossos programas escrevem por extenso: um código 5xx,
     um 429, a Open-Meteo a recusar no corpo, e uma página de erro no lugar de
     JSON. São as mensagens reais dos três programas. */
  ver('o Overpass responde 504', new Error('a consulta 1 teve resposta 504'), true);
  ver('a Open-Meteo recusa por minuto',
    new Error('a API respondeu 200 ao pedir a previsão: Minutely API request limit exceeded'), true);
  ver('um corpo que não é JSON',
    new Error('a API respondeu 502 e o corpo não é JSON, ao pedir a previsão: <html>'), true);

  console.log('o defeito é nosso — código 1, vermelho:');
  ver('um ficheiro nosso estragado («Unterminated string in JSON»)',
    await apanhar(() => JSON.parse('[{"n":"Praia da Barra')), false);
  ver('um parâmetro que a Open-Meteo não conhece', new Error('a API respondeu 400 ao pedir a previsão: '
    + 'Cannot initialize WeatherVariable from invalid String value temperatura_2m'), false);
  ver('um erro de programação', await apanhar(() => undefined.elements), false);

  for (const s of [mudo, lento, cai]) { s.close(); }
  curto.close();

  /* E O CÓDIGO DE SAÍDA, que é o contrato com o CI: o `morrer()` tem de sair
     com 2 por um erro de rede e com 1 por um nosso. */
  console.log('o morrer() sai com o código certo:');
  const rede = path.join(__dirname, 'rede.js');
  for (const [nome, erro, quer] of [
    ['rede', "Object.assign(new TypeError('terminated'), { cause: new Error('other side closed') })", 2],
    ['nosso', "new SyntaxError('Unterminated string in JSON at position 9')", 1],
  ]) {
    const r = spawnSync(process.execPath, ['-e',
      'require(' + JSON.stringify(rede) + ').morrer("ensaio", ' + erro + ')'], { encoding: 'utf8' });
    if (r.status === quer) console.log('  ✓ ' + nome + ' → ' + quer);
    else { falhas++; console.log('  ✗ ' + nome + ': saiu com ' + r.status + ', devia ' + quer); }
  }

  console.log(falhas ? '\n✗ ' + falhas + ' falha(s)' : '\n✓ o rede.js classifica bem as falhas reais');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) {
  console.error('✗ o próprio teste rebentou: ' + (e && e.stack || e));
  process.exit(1);
});
