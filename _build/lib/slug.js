'use strict';
/* Endereços das páginas de praia.
   =============================================================
   A `normalizar()` daqui é uma CÓPIA da de app.js:88, e tem de continuar a ser
   — não se importa nem se substitui. Quem mexer numa tem de mexer na outra.

   E não se «arranja» nenhuma das duas. Ela substitui cada carácter que não
   seja letra ou algarismo por UM espaço, sem colapsar os seguidos e sem tirar
   os das pontas:

     «Praia do Furadouro - Norte»       -> «praia do furadouro   norte»
     «Praia dos Pescadores (Ericeira)»  -> «praia dos pescadores  ericeira »

   Parece um defeito e não é: o campo `b` das 996 praias em data/praias.json
   foi produzido com esta função exacta, e a procura do site compara o que se
   escreve contra esse campo. Corrigi-la parte a procura das 996 em silêncio.

   Por isso a `slugificar()` EMBRULHA-A: deixa-a fazer o seu trabalho e só
   depois é que tira os espaços das pontas e junta os do meio. */

function normalizar(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
}

function slugificar(s) {
  return normalizar(s).trim().replace(/\s+/g, '-');
}

/* A chave de uma praia é a coordenada com 4 casas — a mesma que o F.id() de
   favoritos.js:28 usa. Nunca o nome: há 50 nomes repetidos no ficheiro, entre
   eles quatro «Praia dos Pescadores». */
function id(p) {
  return Number(p.la).toFixed(4) + ',' + Number(p.lo).toFixed(4);
}

/* O ENDEREÇO QUE O BROWSER CALCULA. O app.js não carrega o cadeado (seriam
   mais 70 KB em cada visita): tira o slug do nome e, quando esse slug se
   repete no ficheiro, junta-lhe o concelho. É a `enderecar()` do app.js, e
   esta é a cópia com que o cadeado e o testar-slugs.js lhe fazem a conta.
   Onde o cálculo não chega ao que o cadeado diz — duas com o mesmo nome no
   mesmo concelho, uma antiga cujo nome passou a repetir-se — o
   data/praias.json leva o campo `s`, e o browser usa esse. (Uma renomeada já
   não guarda o endereço antigo: ganha o do nome novo, e o antigo reencaminha —
   ver o gerar-slugs.js.) */
function derivados(praias) {
  const conta = new Map();
  for (const p of praias) {
    const b = slugificar(p.n);
    conta.set(b, (conta.get(b) || 0) + 1);
  }
  const r = new Map();
  for (const p of praias) {
    const b = slugificar(p.n);
    r.set(id(p), conta.get(b) > 1 && p.c ? b + '-' + slugificar(p.c) : b);
  }
  return r;
}

/* O título de uma página de praia, e o do separador quando a praia muda.
   O concelho vai junto porque há quatro «Praia dos Pescadores», e não vai
   quando já está no nome («Praia de Mira, Mira» não diz nada a ninguém).
   O app.js tem a mesma função, `tituloDe()`; o testar-slugs.js compara as
   duas nas 1309 praias. */
function titulo(p) {
  const n = ' ' + normalizar(p.n).replace(/\s+/g, ' ').trim() + ' ';
  const c = normalizar(p.c || '').replace(/\s+/g, ' ').trim();
  return p.n + (c && n.indexOf(' ' + c + ' ') < 0 ? ', ' + p.c : '') + ' — Praiómetro';
}

/* Igual em todas. As páginas de praia nascem fora do Google (noindex), e o
   que se lê no cartão do WhatsApp é o título, que já diz qual é a praia. */
const DESCRICAO = 'Vê se vale a pena ir, hoje e nos próximos 5 dias: vento, sol, '
  + 'calor e temperatura da água, num semáforo.';

/* As praias vivem na RAIZ do site (praiometro.pt/praia-do-furadouro/), ao
   lado das pastas dele. Nenhuma pode ter o nome de uma delas — das que existem
   e das que o plano de SEO prevê. O cadeado não emite um destes, e o gerador
   recusa-se a escrever por cima de uma pasta que lá esteja. */
const RESERVADOS = new Set(['assets', 'data', 'praias', 'praia', 'metodologia',
  'nortada', 'privacidade', 'conta', 'movel', 'mapa', 'dados', 'estudos', 'listas',
  'api', 'entrar', 'sair', 'mosaicos', 'notas']);

module.exports = {
  normalizar: normalizar, slugificar: slugificar, id: id, derivados: derivados,
  titulo: titulo, DESCRICAO: DESCRICAO, RESERVADOS: RESERVADOS,
};
