/* A LISTA DE PRAIAS CONTRA O OPENSTREETMAP DE HOJE.
   =============================================================
   Correr:  node _source/actualizar-praias.js --verificar   (só compara)
            node _source/actualizar-praias.js --recolher    (vai ao Overpass)
            node _source/actualizar-praias.js               (aplica o que der)

   PORQUÊ ISTO EXISTE. A lista saiu de UMA consulta ao Overpass, guardada em
   `_source/osm-praias.json`, e depois ninguém lhe voltou a tocar. Vinte e três
   dias depois já tinha derivado: quatro praias mudaram de nome no OSM e o site
   continuava a mostrar os antigos («Praia de Machico» passara a «Praia da
   Banda d'Além», «Praia de Troia (Galé)» a «Praia Tróia-Galé»), e havia uma
   praia nova que não estava cá. Nada no projecto dava por isso — a cópia é um
   ficheiro sem data de validade, e um ficheiro assim envelhece em silêncio.

   O QUE SE DECIDE SOZINHO E O QUE NÃO SE DECIDE:

   · RENOMEAR decide-se: mesma coordenada, nome diferente. O OSM é a fonte, e
     se lá mudou, aqui muda. Aplica-se e escreve-se o que mudou.

   · ACRESCENTAR decide-se quase todo. O concelho vem da CAOP (correr a seguir
     o gerar-concelhos.py) e a região vem do concelho (gerar-regioes.js). Falta
     o `m` — mar ou rio —, e esse não se adivinha pelo nome: 35 das 995 não
     seguem o nome («Azenhas do Guadiana» é rio, «Praia da Lagoa» é mar).
     Pergunta-se à API MARINHA da Open-Meteo: se ela devolve ondulação naquele
     ponto, é mar; se devolve nulos, é interior. Testado contra 24 praias que
     já cá estavam, 12 de cada: acertou nas 24.

   · APAGAR não se decide aqui. Uma praia que desaparece do OSM pode ter sido
     apagada por engano, ou renomeada de tal maneira que este programa não a
     reconheceu. Tirá-la do site sozinho é deixar uma edição de terceiros
     apagar conteúdo sem ninguém ver. Reporta-se, e decide-se à mão. */
'use strict';
const fs = require('fs');
const path = require('path');
const { morrer, eDaRede } = require('./rede.js');

const RAIZ = path.dirname(__dirname);
const PRAIAS = path.join(RAIZ, 'data', 'praias.json');
const OSM = path.join(RAIZ, '_source', 'osm-praias.json');
const CONSULTA = path.join(RAIZ, '_source', 'overpass.txt');
const BALNEARES = path.join(RAIZ, '_source', 'aguas-balneares.json');
const DA_APA = path.join(RAIZ, '_source', 'praias-da-apa.json');

/* AS ÁGUAS FECHADAS DA COSTA, uma a uma e com a razão à frente.
   =============================================================
   O `m` significa «a grelha marinha da Open-Meteo descreve esta água», e não
   «tem água salgada». Uma ria, uma lagoa costeira ou uma barrinha é água do
   mar — e a grelha marinha descreve-a MAL, porque não tem célula lá dentro:
   encaixa no oceano aberto mais próximo e responde com números de lá.

   Medido no arquivo de Junho a Setembro de 2025, janela das 9h às 19h:

     Praia da Foz do Arelho-Lagoa   19 dos 122 dias com veto de «mar muito
                                    cavado», 15,6 %, ondas até 4,88 m
     Carcavelos (mar aberto)         4 dos 122 dias, 3,3 %, ondas até 4,52 m

   A lagoa leva quase cinco vezes mais vetos de mar cavado do que uma praia
   oceânica — por ondulação que ela não tem. E a Armona-Ria recebe EXACTAMENTE
   os mesmos números que a Armona-Mar, a 1,3 km: a mesma célula serve as duas,
   uma dentro da ria e outra virada ao Atlântico.

   No outro sentido é igualmente errado: a temperatura do oceano servida a uma
   lagoa fechada tira-lhe pontos de água que ela tem de sobra no Verão.

   Marcadas `m=0`, ficam sem factor de água — o modelo reparte esses pontos
   pelos outros, como já faz nas praias de rio. É menos errado do que descrever
   água parada com a ondulação do Atlântico.

   ISTO É CURADORIA, e é assim de propósito: o nome não chega (a «Praia da
   Lagoa» é no concelho de Lagoa e é mar aberto, a «Praia de Lagoa I» é na
   costa de Vila do Conde), e a API marinha também não — ela responde em toda a
   costa, portanto nunca diz «esta água não é minha». Verificadas as seis
   candidatas por nome que NÃO entram: todas apanham célula a menos de 3 km. */
const AGUA_FECHADA = {
  /* Ria Formosa: as quatro «-Ria» estão do lado de dentro das ilhas-barreira,
     e três delas têm a irmã «-Mar» no ficheiro, a menos de 1,5 km. */
  '37.0234,-7.8047': 'Armona: lado da ria, com a Armona-Mar a 1,3 km',
  '37.0500,-7.7443': 'Fuseta: lado da ria, com a Fuseta-Mar a 0,6 km',
  '36.9811,-7.8615': 'Farol: lado da ria, com a Praia do Farol a 0,5 km',
  '37.1151,-7.6234': 'Tavira: lado da ria',
  /* Lagoas costeiras fechadas por cordão de areia. */
  '39.4290,-9.2245': 'Lagoa de Óbidos, com a Foz do Arelho de mar a 0,6 km',
  '38.5048,-9.1793': 'Lagoa de Albufeira, fechada por cordão dunar',
  '40.9661,-8.6521': 'Barrinha de Esmoriz',
  /* Estuário. O Minho em Vila Nova de Cerveira está a 10 km da foz, e a grelha
     marinha responde-lhe com o Atlântico — a única praia com «fluvial» no nome
     que ficou marcada como mar. */
  '41.9566,-8.7461': 'Praia Fluvial da Lenta: estuário do Minho, a 10 km da foz',
  /* E um rio que a API marinha foi buscar longe. A Praia Fluvial da Toca é no
     rio Labruja, em Cepões (Ponte de Lima), e a API respondeu-lhe com a célula
     de 41,79 / −8,79, no mar ao largo de Afife, a 16 km: quando não há célula
     de mar no ponto, encaixa na mais próxima, por longe que esteja. Entrou como
     mar a 30 nov 2026 e foi apanhada a olho. */
  '41.8229,-8.5966': 'Praia Fluvial da Toca: rio Labruja; a API marinha respondeu com o mar a 16 km',
  /* O RESTO, medido a 22 dez 2026. O «Mar | Rio» do mapa novo pôs isto à vista: Crestuma
     aparecia em «Mar». Mediu-se a distância de cada praia de mar à costa e a água livre à
     frente dela, e viu-se no mapa cada uma das que destoavam. */
  /* Rios, albufeiras e lagoas, longe do mar. */
  '41.8350,-8.5900': 'Pé do Negro: rio, a 23 km da costa',
  '41.0690,-8.5028': 'Praia de Crestuma: Douro, a 13 km da foz',
  '41.0787,-8.5169': 'Praia de Zebreiros: Douro, a 12 km da foz',
  '41.1256,-8.5630': 'Praia de Gramido: Douro, a 8 km da foz',
  '37.1971,-8.4989': 'Quinta Amoroso: água doce, a oeste de Silves, a 10 km da costa',
  '39.6280,-8.9589': 'Parque de Lazer Nascente das Loureiras: uma nascente, a 10 km da costa',
  '32.7180,-16.9691': 'Poço do Chefe: uma ribeira da serra, a 8 km da costa',
  '41.7996,-8.7948': 'Lagoa da Esturranha: numa linha de água, a 6 km da costa',
  '39.9288,-8.8974': 'Lagoa da Ervedeira: água doce, a 4 km da costa',
  /* Rias e lagoas costeiras, do lado de dentro. */
  '40.6461,-8.6579': 'Praia da Marinha da Noeirinha: ria de Aveiro, numa antiga salina',
  '40.7296,-8.6501': 'Praia do Bico: ria de Aveiro, na Murtosa',
  '40.7538,-8.7015': 'Monte Branco: ria de Aveiro, do lado de dentro da Torreira',
  '40.8460,-8.6616': 'Praia Vela Areinho: ria de Aveiro, em Ovar',
  '40.6405,-8.7277': 'Praia Jardim de Oudinot: ria de Aveiro, no canal do porto',
  '39.4236,-9.2092': 'Praia do Penedo Furado: Lagoa de Óbidos',
  '39.4277,-9.2203': 'Praia das Rolotes: Lagoa de Óbidos',
  '39.4151,-9.2210': 'Praia do Chico Nega: Lagoa de Óbidos',
  '39.4167,-9.2215': 'Chico Nega: Lagoa de Óbidos',
  '37.0065,-7.9415': 'Praia dos Tesos: Ria Formosa, junto à cidade de Faro',
  '37.0234,-7.8674': 'Mar Moto: Ria Formosa, em Olhão',
  '37.0363,-7.7962': 'Praia dos Cavacos: Ria Formosa, em Olhão, com a ilha da Armona pela frente',
  '37.1186,-7.6252': 'Praia do Rato: Ria Formosa, em Tavira, do lado de dentro da barra',
  /* Estuários, longe da barra: o Mar da Palha, o Sado e o Minho. As da boca do Tejo
     (Oeiras, Trafaria) e a Angrinha, à entrada do Arade, ficam como mar. */
  '38.6731,-9.1498': 'Praia da Mutela: Tejo, a montante de Cacilhas',
  '38.6440,-9.1053': 'Praia do Seixal: Tejo',
  '38.6450,-9.0864': 'Praia da Velha: Tejo, no Seixal',
  '38.6473,-9.0973': 'Praia dos Barcos: Tejo, no Seixal',
  '38.6589,-9.0920': 'Praia do Clube Naval: Tejo, no Barreiro, ao lado da de Alburrica',
  '38.6563,-9.0905': 'Praia do Mexilhoeiro: Tejo, no Barreiro',
  '38.6416,-9.0649': 'Praia de Copacabana: rio Coina, no Barreiro',
  '38.6674,-9.0280': 'Praia da Gorda: Tejo, na Moita',
  '38.7283,-9.0113': 'Praia do Samouco: Tejo, em Alcochete',
  '38.5034,-8.8447': 'Praia da Graça: Sado, em Setúbal',
  '41.8909,-8.8249': 'Pedras Ruivas: Minho, em Seixas, a 4 km da foz',
};

/* OS NOMES DO OSM QUE NÃO SÃO O NOME DA PRAIA, e o que o site mostra.
   =============================================================
   O OSM é a fonte dos nomes, e a regra lá de cima («renomear decide-se»)
   segue-o sempre. Mas há nomes no OSM que não são o nome de praia nenhuma, e
   o site mostrava-os como se fossem. Em 2015 um editor importou uma lista de
   praias naturistas com nomes como «Praia Rio Alto Naturista» — e pôs a do Rio
   Alto 1,3 km a sul dela, em cima da Praia de Paimó —; em 2024 e 2026 outro
   desenhou as «zonas naturistas» de várias praias; e houve quem escrevesse em
   inglês. Treze nomes destes chegaram ao site (visto a 30 nov 2026).

   CORRIGE-SE AQUI, E NÃO À MÃO NO data/praias.json. À mão, a recolha seguinte
   encontrava o nome antigo do OSM no mesmo sítio e «renomeava» a praia de
   volta, sem ninguém dar por isso.

   Cada correcção vale para ESSE nome do OSM naquele sítio (a menos de
   M_MESMO_SITIO). Se o OSM mudar o nome, ela deixa de se aplicar e o relatório
   di-lo; o nome novo, se for outro, aparece como renomeação para decidir. */
const NOME_CERTO = [
  { la: 41.66158, lo: -8.82434, osm: 'Praia Rodanho - zona de Naturista tolerado', n: 'Praia do Rodanho',
    porque: 'é a água balnear oficial «Rodanho» (APA PTCX7D); o resto do nome descreve uma ponta dela' },
  { la: 41.43314, lo: -8.78375, osm: 'Praia Rio Alto Naturista', n: 'Praia de Paimó',
    porque: 'está a 170 m da água balnear «Paimó/Aguçadoura» (PTCD8J); a Praia do Rio Alto é 1,3 km a norte, na Estela' },
  { la: 37.12685, lo: -8.92507, osm: 'Praia Cordama Naturista', n: 'Praia dos Mouranitos',
    porque: 'é a enseada entre a Barriga e o Mirouço; a Cordoama («Cordama») fica 2,2 km a sul' },
  { la: 40.59319, lo: -8.75804, osm: 'Praia Naturistas da Costa Nova em Aveiro', n: 'Praia da Costinha',
    porque: 'é a praia entre a Costa Nova e a Vagueira, na Gafanha do Carmo; o OSM tem lá uma descrição' },
  { la: 37.81665, lo: -25.54842, osm: 'Areal de Santa Barbara', n: 'Areal de Santa Bárbara',
    porque: 'o nome da água balnear oficial (PTAP8T), com o acento' },
];

/* OS QUE NÃO SÃO UMA PRAIA À PARTE, e a praia do site em que se juntam.
   =============================================================
   Um bar de praia, um hotel, dois spots de kitesurf na ria de Aveiro, e
   sobretudo pedaços de praias que o site já tem: a «zona naturista» desenhada
   como praia nova entrava com cartão próprio a 150-450 m da praia a que
   pertence — a mesma areia duas vezes, com dois nomes e a mesma previsão.

   Sem isto, a recolha seguinte via o objecto no OSM sem cartão a menos de 60 m
   e trazia-o de volta como praia NOVA. Com isto, conta como visto, e a praia
   em que se juntou (`em`, a coordenada do cartão dela) também.

   A que fica guarda no campo `j` o id da que saiu. É por ele que o favorito de
   quem a tinha passa para a que fica (favoritos.js), e que o endereço antigo
   — /caramelo-beach/ — passa a levar à página dela (gerar-slugs.js). */
const PARTE_DE = [
  { la: 37.11856, lo: -8.64142, osm: 'Nudisme -Naturist-FKK strand', em: [37.11926, -8.63764],
    porque: 'a ponta naturista da Meia Praia, a 340 m do cartão dela' },
  { la: 37.17359, lo: -7.42241, osm: 'Caramelo Beach', em: [37.17196, -7.41778],
    porque: 'um bar de praia (beach_resort com operador) na Praia de Santo António' },
  { la: 37.08885, lo: -8.6686, osm: 'Pinheiro Beach', em: [37.08434, -8.66727],
    porque: 'uma enseada de 47 m ao lado do Camilo, a que um editor deu em 2026 o nome, em inglês, da Praia dos Pinheiros' },
  { la: 37.81465, lo: -25.55092, osm: 'Santa Bárbara Eco-Beach Resort', em: [37.81665, -25.54842],
    porque: 'um hotel (tem morada), a 310 m do Areal de Santa Bárbara' },
  { la: 37.10281, lo: -8.50771, osm: 'Praia Afurada Naturista', em: [37.1034, -8.50923],
    porque: 'a ponta naturista da Praia da Afurada, a 150 m' },
  { la: 37.06481, lo: -8.79295, osm: 'Praia de Cabanas Velhas (Naturista)', em: [37.06557, -8.79558],
    porque: 'a ponta naturista da água balnear «Almádena - Cabanas Velhas», a 250 m do cartão dela' },
  { la: 37.04396, lo: -8.86655, osm: 'Praia do Zavial Naturista', em: [37.0464, -8.87049],
    porque: 'a ponta naturista do Zavial, a 440 m' },
  { la: 40.51732, lo: -8.78259, osm: 'Praia Duna Alta Naturista', em: [40.53372, -8.77817],
    porque: 'o ponto de 2015 está 3 km a sul da Duna Alta, em cima do Areão (a 420 m da água balnear oficial)' },
  { la: 37.0796, lo: -7.67471, osm: 'Praia Naturista do Barril', em: [37.07389, -7.68675],
    porque: 'a zona naturista a poente do Barril, entre os dois cartões dele' },
  { la: 40.60698, lo: -8.7484, osm: 'Kitesurf und Wingsurfspot Costa Nova (Süd)', em: [40.62008, -8.75298],
    porque: 'um spot de kitesurf no lado da ria, e não uma praia de banhos' },
  { la: 40.74502, lo: -8.67809, osm: 'Spot Mama Prada', em: [40.75381, -8.70154],
    porque: 'um spot de kitesurf na ria, a 2,3 km do Monte Branco' },
];

const KM_IGUAL = 3.0;          /* o mesmo nome a menos disto é a mesma praia */
const M_MESMO_SITIO = 60;      /* coordenadas a menos disto são o mesmo ponto */
const KM_MESMA_PRAIA = 2.5;    /* o mesmo núcleo de nome a menos disto é a mesma praia */

/* O CAMPO `b` É A `normalizar()` DO app.js, e vai-se lá buscá-la em vez de a
   copiar. Copiei-a e divergiu à primeira praia: a do site troca TUDO o que não
   é letra ou dígito por espaço, e a minha guardava hífenes e apóstrofos —
   «Praia Tróia-Galé» ficou com `b` a dizer «praia troia-gale», que a procura
   nunca encontraria. O testar-slugs.js existe justamente para apanhar esta
   divergência, e apanhou-a. Uma função copiada é uma função que vai divergir;
   esta é lida do ficheiro que manda. */
const normalizar = (function () {
  const src = fs.readFileSync(path.join(RAIZ, 'assets', 'js', 'app.js'), 'utf8');
  const m = src.match(/function normalizar\(s\) \{[\s\S]*?\n {2}\}/);
  if (!m) { console.error('✗ não encontrei a normalizar() em app.js — mudou de forma?'); process.exit(1); }
  return new Function(m[0] + '; return normalizar;')();
})();

/* Para COMPARAR nomes (não para o campo `b`): o que interessa é reconhecer a
   mesma praia escrita de outra maneira, e aí os espaços a mais atrapalham. */
const semAcentos = (s) => normalizar(s || '').replace(/\s+/g, ' ').trim();

/* O NÚCLEO DO NOME — o que sobra depois de tirar o que não distingue nada.
   O OSM tem a mesma praia mais do que uma vez, e com nomes diferentes: o
   Furadouro está lá como way «Furadouro» e como duas relations «Praia do
   Furadouro - Norte» e «- Sul», a 520 m, 1,1 km e 1,6 km do ponto que o site
   usa. Sem isto, cada uma dessas aparecia como praia NOVA — três entradas para
   uma praia, e a mesma areia com três notas no ecrã. */
const nucleo = (s) => semAcentos(s)
  .replace(/^(praia|parque|zona)\s+(fluvial\s+)?(de|da|do|das|dos)?\s*/, '')
  /* O sufixo do lado corta-se DEPOIS de normalizar, e por isso não se procura o
     hífen: a normalizar() do app.js troca tudo o que não é letra ou dígito por
     espaço, portanto «Praia do Furadouro - Norte» chega aqui já sem o traço.
     Procurar «- norte» era procurar uma coisa que já não existe, e as duas
     metades do Furadouro voltavam a aparecer como praias novas.

     O RISCO, dito: isto engole um «X Norte» que seja mesmo uma praia à parte,
     se houver um «X» a menos de 2,5 km. Aceita-se — três cartões para a mesma
     areia é pior do que um cartão a menos, e o relatório do --verificar mostra
     sempre o que foi engolido. */
  .replace(/\s+(norte|sul|nascente|poente|este|oeste|centro|\d+)$/, '')
  .trim();
const coord = (e) => (e.center ? [e.center.lat, e.center.lon] : [e.lat, e.lon]);
const metros = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 88000);

/* A chave de uma praia — a coordenada com 4 casas, a mesma dos favoritos e do
   cadeado dos endereços (_build/lib/slug.js). */
const idDe = (p) => Number(p.la).toFixed(4) + ',' + Number(p.lo).toFixed(4);
const ali = (q, c) => metros([q.la, q.lo], c) < M_MESMO_SITIO;

/* AS CORRECÇÕES APLICAM-SE PRIMEIRO, e a comparação com o OSM corre já sobre a
   lista corrigida: assim um nome corrigido não aparece como «renomeado no OSM»
   e um pedaço que saiu não aparece como «sumido».
   Mexe na lista que recebe; devolve o que mudou, para o relatório e para o
   --verificar chumbar enquanto o ficheiro não estiver corrigido. */
function corrigir(praias) {
  const renomear = [], juntar = [], orfas = [];
  for (const q of NOME_CERTO) {
    const p = praias.find((x) => ali(q, [x.la, x.lo]) && (x.n === q.osm || x.n === q.n));
    if (!p) { orfas.push(`«${q.n}»: não há cartão «${q.osm}» em ${q.la},${q.lo}`); continue; }
    if (p.n !== q.n) { renomear.push({ de: p.n, para: q.n }); p.n = q.n; }
  }
  for (const q of PARTE_DE) {
    const fica = praias.find((x) => metros(q.em, [x.la, x.lo]) < M_MESMO_SITIO);
    if (!fica) { orfas.push(`«${q.osm}» junta-se a ${q.em}, e lá não há cartão`); continue; }
    const i = praias.findIndex((x) => x !== fica && ali(q, [x.la, x.lo]) && x.n === q.osm);
    if (i < 0) continue;                                  /* já estava junta */
    const p = praias[i];
    /* O `j` da que saiu vem junto: uma junta de uma junta continua a chegar. */
    fica.j = [...new Set([...(fica.j || []), idDe(p), ...(p.j || [])])];
    praias.splice(i, 1);
    juntar.push({ de: p.n, em: fica.n });
  }
  return { renomear, juntar, orfas };
}

/* ------------------------------------------------------------ recolher --- */
/* Os servidores do Overpass. O de.de é o principal; o kumi é espelho. Nenhum
   deles é de confiança sozinho: numa tarde apanhei 400, 406, 502 e 504, e uma
   consulta que esgota o tempo devolve HTTP 200 com uma lista vazia. */
const ESPELHOS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

async function umaConsulta(q, n) {
  const VOLTAS = 4;
  for (let volta = 0; volta < VOLTAS; volta++) {
    const url = ESPELHOS[volta % ESPELHOS.length];
    try {
      return await pedir(url, q, n);
    } catch (e) {
      /* Tenta-se outra vez o que o rede.js chama rede — e não uma lista à
         parte, que já tinha divergido dele: um corpo que parava a meio
         («terminated») desistia à primeira. Mais as duas maneiras de o
         Overpass dizer que não conseguiu, que vêm com HTTP 200. */
      const transitorio = eDaRede(e) || /aviso|zero elementos/.test(e.message);
      /* DEPOIS DA ÚLTIMA NÃO SE ESPERA. Esperava-se, e o registo dizia «outra
         vez em 60s» antes de desistir sem tentar outra vez nenhuma: um minuto
         deitado fora numa noite em que o Overpass já tinha gastado doze. */
      if (!transitorio || volta === VOLTAS - 1) throw e;
      const espera = 15 * (volta + 1);
      console.log(`   consulta ${n}: ${e.message.slice(0, 70)} — outra vez em ${espera}s`);
      await new Promise((r) => setTimeout(r, espera * 1000));
    }
  }
}

async function pedir(url, q, n) {
  /* O `User-Agent` não é cortesia, é requisito: sem ele o Overpass responde
     406 ao agente por omissão do Node. E o corpo vai como formulário, com o
     Content-Type explícito — é o que a API espera. */
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'praiometro.pt (actualizar-praias.js; renato.l.valente+praiometro@gmail.com)',
    },
    /* SEM OS COMENTÁRIOS. O ficheiro está cheio deles — é onde vive a razão de
       cada ramo — mas nem todos os espelhos os digerem, e são bytes a viajar
       para nada. Tira-se aqui e o ficheiro fica legível para quem o lê. */
    body: 'data=' + encodeURIComponent(
      q.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n').trim()),
  });
  if (!r.ok) throw new Error(`a consulta ${n} teve resposta ${r.status}`);
  const d = await r.json();
  /* O `remark` É UM ERRO, e vem com HTTP 200 e uma lista vazia. Uma consulta
     que esgota o tempo devolve exactamente isto, e quem só olhe para a
     contagem lê «zero elementos» e conclui que não há nada em Portugal. */
  if (d.remark) throw new Error(`a consulta ${n} devolveu um aviso: ${d.remark.slice(0, 120)}`);
  if (!d.elements || !d.elements.length) throw new Error(`a consulta ${n} devolveu zero elementos`);
  console.log(`   consulta ${n}: ${d.elements.length} elementos`);
  return d;
}

async function recolher() {
  /* O ficheiro traz DUAS consultas, separadas por uma linha de ---: a segunda
     procura por nome em todo o país e esgota o tempo se for junta com a
     primeira. Juntam-se aqui os resultados, sem repetir elementos. */
  const partes = fs.readFileSync(CONSULTA, 'utf8').split(/^---$/m)
    .map((x) => x.trim()).filter(Boolean);
  const vistos = new Set(), elements = [];
  let base = null;
  for (let i = 0; i < partes.length; i++) {
    if (i) await new Promise((r) => setTimeout(r, 8000));   /* educação com o servidor */
    const d = await umaConsulta(partes[i], i + 1);
    base = base || (d.osm3s || {}).timestamp_osm_base;
    for (const e of d.elements) {
      const k = e.type + e.id;
      if (vistos.has(k)) continue;
      vistos.add(k);
      elements.push(e);
    }
  }
  const d = { osm3s: { timestamp_osm_base: base }, elements };
  fs.writeFileSync(OSM, JSON.stringify(d));
  console.log(`_source/osm-praias.json — ${elements.length} elementos únicos, base ${base}`);
  return d;
}

/* ---------------------------------------------------------------- lixo --- */
/* O QUE NÃO É SÍTIO DE BANHO SAI POR ETIQUETA, NUNCA POR NOME.
   A consulta por nome traz paragens de autocarro chamadas «Praia Fluvial de
   X», painéis informativos, parques de merendas e cafés. Filtrar por nome
   parece mais simples e é pior: deixa passar piscinas municipais chamadas
   «Piscina Natural» e classifica uma poça geotérmica dos Açores como praia de
   mar, a receber ondulação do Atlântico a 362 m de altitude.

   O que FICA: areal e calhau (`natural=beach|shingle`), zonas de banho
   designadas (`leisure=swimming_area|beach_resort|bathing_place`), banhos
   públicos (`amenity=public_bath`, que é como as piscinas naturais dos Açores
   e da Madeira estão mapeadas) e massas de água nomeadas. */
const MANTER_NATURAL = new Set(['beach', 'shingle', 'water']);
const MANTER_LEISURE = new Set(['swimming_area', 'beach_resort', 'bathing_place', 'river_beach']);
const FORA_BATH = new Set(['pool', 'thermal', 'hot_spring', 'onsen']);
/* E ESTAS PROVAM O CONTRÁRIO: `bath:type=river` num `amenity=public_bath` diz
   que ali há um rio em que se entra, que é exactamente o que se procura. Não
   estar aqui custou 22 praias fluviais oficiais — a de Côja, a de Folques, a
   de Foz d'Égua —, todas descartadas por «banho público sem água
   corroborada» quando a etiqueta ao lado dizia que a água era um rio. */
const BATH_AGUA = new Set(['river', 'lake', 'natural', 'open_air', 'sea', 'lido']);
const FORA_LEISURE = new Set(['water_park', 'swimming_pool', 'park', 'pitch', 'playground',
  'sports_centre', 'fitness_centre', 'garden', 'marina', 'slipway', 'picnic_table']);
const FORA_TOURISM = new Set(['camp_site', 'caravan_site', 'information', 'picnic_site',
  'hotel', 'guest_house', 'apartment', 'viewpoint', 'artwork', 'museum']);
const FORA_AMENITY = new Set(['cafe', 'restaurant', 'bar', 'parking', 'toilets', 'fuel',
  'pub', 'shelter', 'bench', 'drinking_water', 'waste_basket', 'fast_food', 'ice_cream']);

/* O QUE NEM UMA PROVA OFICIAL SALVA. Um café, um parque de estacionamento ou
   uns sanitários ao lado de uma praia partilham-lhe o nome com frequência, e
   estar a 40 m de uma água balnear oficial não os torna num sítio de banho. */
const NUNCA = new Set(['parking', 'toilets', 'cafe', 'restaurant', 'bar', 'fuel',
  'pub', 'fast_food', 'ice_cream', 'waste_basket', 'bench', 'drinking_water', 'shelter']);

/* E UMA PLACA NÃO É UMA PRAIA, por mais oficial que seja o nome escrito nela.
   Foi assim que a prova oficial se virou contra mim à primeira corrida: seis
   postes `tourism=information` em Vila Nova de Gaia, com os dizeres «Zona
   Balnear de Valadares Norte, Praia de Valadares Norte», passaram a ser seis
   praias novas a 90-170 m de praias que o site já tinha. E um marco de um
   trilho pedestre — «Ecovia do rabaçal: Da Praia Fluvial a Lilela» — entrou
   como praia fluvial. O nome numa placa é o nome do sítio para onde ela
   aponta, e não o do sítio onde ela está espetada. */
const NEM_COM_PROVA = (t) => t.tourism === 'information' || t.information
  || t.route || t.highway || t.railway || t.aeroway || t.public_transport;

/* Devolve a RAZAO por que se descarta, ou null para ficar.
   O `oficial` diz que este objecto foi reconhecido como uma agua balnear da
   lista da APA — ver o casarComOficiais() mais abaixo. */
function lixo(t, oficial) {
  if (t.amenity && NUNCA.has(t.amenity)) return 'amenity=' + t.amenity;
  if (t.shop || t.office) return 'comercio';
  if (NEM_COM_PROVA(t)) return 'placa, via ou percurso';
  /* A PROVA OFICIAL VEM ANTES DE TODAS AS HEURISTICAS, e a razao e simples: as
     heuristicas abaixo sao minhas e a designacao e da APA. Quando discordam,
     quem manda e quem designa.

     Medido: 44 das 100 aguas balneares oficiais que faltavam ao site ESTAVAM
     no OpenStreetMap, com o nome por extenso, e foram descartadas por este
     filtro — 22 por «banho publico sem agua corroborada», 5 por
     `leisure=swimming_pool` (e chamavam-se «Praia Fluvial de Almaceda»), 4 por
     `leisure=park`, 2 por `tourism=picnic_site`, 2 por `fee=yes` (as Piscinas
     Naturais do Porto Moniz, que tem bandeira azul), 1 por `highway`.

     O `ref:EU:bwid` e a mesma prova posta pelo proprio OSM: e o identificador
     europeu da agua balnear, igual ao `codigo_agua_balnear` da APA. */
  if (t['ref:EU:bwid']) return null;
  if (oficial) return null;
  /* O AREAL MANDA, e vem PRIMEIRO. Cinco praias fluviais estão mapeadas como
     `leisure=park` E `natural=beach` ao mesmo tempo — o parque de merendas e o
     areal são o mesmo polígono. Com as exclusões a correr primeiro, o
     `leisure=park` ganhava e o areal era descartado: cinco praias que já
     estavam no site desapareciam dele. Uma praia continua a ser uma praia
     ainda que também seja outra coisa. */
  if (t.natural && MANTER_NATURAL.has(t.natural)) return null;
  if (t.public_transport || t.highway || t.railway || t.aeroway) return 'transporte ou via';
  if (t.man_made) return 'construcao (' + t.man_made + ')';
  if (['spring', 'hot_spring', 'geyser'].includes(t.natural)) return 'nascente ou termal';
  if (t['bath:type'] && FORA_BATH.has(t['bath:type'])) return 'termas ou piscina (' + t['bath:type'] + ')';
  if (t.leisure && FORA_LEISURE.has(t.leisure)) return 'lazer=' + t.leisure;
  if (t.tourism && FORA_TOURISM.has(t.tourism)) return 'turismo=' + t.tourism;
  if (t.amenity && FORA_AMENITY.has(t.amenity)) return 'amenity=' + t.amenity;
  /* UM EDIFÍCIO NÃO É UMA PRAIA. Apanha as termas: o «Balneário das Termas de
     Caldelas» está mapeado como `amenity=public_bath` + `building=yes` com dois
     pisos. E um `barrier` é um recinto murado. */
  if (t.building) return 'edificio';
  if (t.barrier) return 'recinto murado (' + t.barrier + ')';
  /* PAGA-SE À ENTRADA: é um equipamento, não uma água balnear. */
  if (t.fee === 'yes') return 'entrada paga';
  /* `amenity=public_bath` NU, sem nada que corrobore que ali há água em que se
     entra — nem `sport`, nem `natural`, nem `leisure`, nem `water`. É como
     estão mapeadas as termas, os balneários municipais e a Caldeira Velha, que
     é um parque geotérmico pago com horário de abertura. As piscinas naturais
     dos Açores e da Madeira, que são o que se quer, trazem `sport=swimming` ou
     `natural=water` ao lado. */
  if (t.amenity === 'public_bath'
      && !(t.sport || t.natural || t.leisure || t.water
           || (t['bath:type'] && BATH_AGUA.has(t['bath:type'])))) {
    return 'banho publico sem agua corroborada';
  }
  if (t.leisure && MANTER_LEISURE.has(t.leisure)) return null;
  if (t.amenity === 'public_bath') return null;
  if (t.water) return null;
  return 'sem etiqueta que o classifique como sitio de banho';
}

/* --------------------------------------------------- a lista da APA ------ */
/* RECONHECER UM OBJECTO DO OSM COMO UMA ÁGUA BALNEAR OFICIAL.
   Duas condições, e as duas são precisas de propósito:

     · estar a menos de 400 m de um ponto da lista da APA, e
     · ter o MESMO NÚCLEO DE NOME que esse ponto.

   O nome é que faz o trabalho. Sem ele, «a menos de 400 m de uma praia
   oficial» apanha o bar, o parque de campismo e o miradouro — e a seguir o
   site tem três cartões para a mesma areia. Com ele, o «Snack-Bar do Zé» a
   30 m da Praia do Negrito não casa, e a «Praia fluvial do Negrito» casa.

   Isto NÃO é a via por que uma praia oficial entra no site — essa é o
   actualizar-balneares.js. Isto é só o que impede o filtro de etiquetas de
   deitar fora um objecto que a APA já designou. */
const M_OFICIAL = 400;
function casarComOficiais(elementos) {
  if (!fs.existsSync(BALNEARES)) return new Map();
  const aguas = JSON.parse(fs.readFileSync(BALNEARES, 'utf8')).aguas;
  const oficiais = new Map();
  for (const e of elementos) {
    const t = e.tags || {};
    if (!t.name) continue;
    const c = coord(e);
    if (c[0] == null) continue;
    const nEl = nucleo(t.name);
    for (const a of aguas) {
      if (metros([a.la, a.lo], c) > M_OFICIAL) continue;
      const nOf = nucleo(a.n);
      if (nEl === nOf || nEl.includes(nOf) || nOf.includes(nEl)) { oficiais.set(e, a); break; }
    }
  }
  return oficiais;
}

/* --------------------------------------------------------------- mar? ---- */
async function saoDeMar(pontos) {
  /* Uma chamada só, com todas as coordenadas: a API marinha aceita listas. */
  const la = pontos.map((p) => p[0].toFixed(4)).join(',');
  const lo = pontos.map((p) => p[1].toFixed(4)).join(',');
  const r = await fetch('https://marine-api.open-meteo.com/v1/marine?latitude=' + la
    + '&longitude=' + lo + '&hourly=wave_height&forecast_days=1&timezone=auto');
  if (!r.ok) throw new Error('a API marinha respondeu ' + r.status);
  let d = await r.json();
  if (!Array.isArray(d)) d = [d];
  return d.map((x) => {
    const h = ((x || {}).hourly || {}).wave_height || [];
    return h.some((v) => v != null) ? 1 : 0;
  });
}

/* ---------------------------------------------------------------- main --- */
(async function () {
  if (process.argv.includes('--recolher')) await recolher();

  const praias = JSON.parse(fs.readFileSync(PRAIAS, 'utf8'));
  const dados = JSON.parse(fs.readFileSync(OSM, 'utf8'));
  const base = (dados.osm3s || {}).timestamp_osm_base || '?';
  const dias = base === '?' ? null
    : Math.round((Date.now() - Date.parse(base)) / 86400000);

  /* A CÓPIA TEM IDADE, e é preciso dizê-la. Sem isto ninguém sabe se está a
     comparar com o OSM de hoje ou com o de há três meses — e a resposta «não
     há nada a mudar» quer dizer coisas muito diferentes nos dois casos. */
  console.log(`cópia do OSM: ${base}${dias == null ? '' : ` (há ${dias} dia${dias === 1 ? '' : 's'})`}`
    + `, ${dados.elements.length} elementos`);

  /* --- as correcções feitas à mão (NOME_CERTO, PARTE_DE) ---------------- */
  const corrigido = corrigir(praias);

  /* --- casar por nome + proximidade, que é como a lista foi montada ------ */
  const porNome = new Map();
  for (const p of praias) {
    const k = semAcentos(p.n);
    if (!porNome.has(k)) porNome.set(k, []);
    porNome.get(k).push(p);
  }
  const usadas = new Set();
  const novas = [], renomeadas = [], outroNome = [], conflitos = [];
  const resto = [];

  const descartados = new Map();
  const oficiais = casarComOficiais(dados.elements);
  console.log(`  reconhecidos como águas balneares oficiais: ${oficiais.size}`);
  for (const e of dados.elements) {
    const doOsm = (e.tags || {}).name;
    if (!doOsm) continue;
    const c = coord(e);
    /* Um pedaço de outra praia (PARTE_DE): visto, e conta como a praia em que
       se juntou. Antes do lixo(): é reconhecido pelo nome e pelo sítio, e não
       pelas etiquetas, que podem mudar sem ele deixar de ser o mesmo. */
    const parte = PARTE_DE.find((q) => q.osm === doOsm && ali(q, c));
    if (parte) {
      parte.visto = true;
      const fica = praias.find((p) => metros(parte.em, [p.la, p.lo]) < M_MESMO_SITIO);
      if (fica) usadas.add(fica);
      continue;
    }
    /* Um nome que o OSM tem errado (NOME_CERTO): compara-se com o do site. */
    const certo = NOME_CERTO.find((q) => q.osm === doOsm && ali(q, c));
    if (certo) certo.visto = true;
    const nome = certo ? certo.n : doOsm;
    const porque = lixo(e.tags || {}, oficiais.has(e));
    if (porque) { descartados.set(porque, (descartados.get(porque) || 0) + 1); continue; }
    const iguais = (porNome.get(semAcentos(nome)) || [])
      .filter((p) => metros([p.la, p.lo], c) < KM_IGUAL * 1000);
    if (iguais.length) { iguais.forEach((p) => usadas.add(p)); continue; }
    /* A MESMA PRAIA COM OUTRO NOME? Compara-se o núcleo, num raio largo: o
       OSM parte praias grandes em pedaços com nomes derivados, e o centro de
       cada pedaço fica a mais de um quilómetro do ponto que o site usa. */
    const mesmoNucleo = praias.filter((p) => nucleo(p.n) === nucleo(nome)
      && metros([p.la, p.lo], c) < KM_MESMA_PRAIA * 1000);
    if (mesmoNucleo.length) { mesmoNucleo.forEach((p) => usadas.add(p)); continue; }
    /* UM CARTAO POR AGUA BALNEAR OFICIAL, e este e o invariante que faltava.
       O OSM tem a mesma agua mapeada mais do que uma vez e com especies
       diferentes — em Pomares, Arganil, ha uma «Piscina Fluvial de Pomares» e
       uma «Praia Fluvial de Pomares» a 70 m, e a APA designa ali UMA agua
       balnear (PTCT7Q). O nucleo dos dois nomes nao coincide (um comeca por
       «piscina», outro por «praia»), portanto a comparacao de nomes deixa-os
       passar aos dois. A designacao da APA e que os junta: se a agua oficial
       que este objecto representa JA TEM praia no ficheiro, esta e a mesma. */
    const oficial = oficiais.get(e);
    if (oficial) {
      const jaTem = praias.find((p) => metros([p.la, p.lo], [oficial.la, oficial.lo]) < M_OFICIAL);
      if (jaTem) { usadas.add(jaTem); continue; }
    }
    resto.push({ e, nome, c });
  }
  /* EM DUAS VOLTAS: primeiro tudo o que casa pelo nome, depois o resto.
     Numa volta só, a resposta dependia da ORDEM dos ids do OSM. Foi o que
     aconteceu à Praia do Submarino, em Portimão: no OSM são três areais
     seguidos, e a 20 out 2026 um editor chamou «Praia do Valentim de
     Carvalho» ao de oeste, tirou o nome ao do meio — onde está o ponto do
     site — e deixou o de leste como «Praia do Submarino», a 71 m. O de oeste
     tem o id mais baixo, chegava primeiro, e o ponto do site, ainda por usar,
     era dado como RENOMEADO. Aplicado, o site chamava-lhe Valentim de Carvalho
     debaixo do endereço /praia-do-submarino/, e na noite seguinte o de leste
     aparecia como praia NOVA, a 71 m e com o endereço dela já tomado.
     Um nome que o OSM ainda tem ali não mudou: só depois de todos os nomes
     casarem é que outro nome no mesmo sítio pode querer dizer «mudou». */
  for (const { e, nome, c } of resto) {
    /* Sem o nome: é o MESMO PONTO com outro nome, ou é ponto novo? */
    const noSitio = praias.filter((p) => metros([p.la, p.lo], c) < M_MESMO_SITIO);
    if (noSitio.length === 1 && !usadas.has(noSitio[0])) {
      /* SÓ O `natural=beach` RENOMEIA. A lista foi montada a partir dessa
         etiqueta, e é dela que um nome novo é mesmo um nome novo. Os ramos
         acrescentados a 25/08/2026 trazem OUTROS objectos no mesmo sítio: uma
         `leisure=swimming_area` a dois metros de uma praia, com o nome escrito
         de outra maneira. Tratá-los como renomeação estragava dados — uma
         delas ia trocar «Praia Fluvial dos Olhos d'Água do Alviela» por
         «Praia Fluvial Dos Olhos De Água», com maiúsculas a meio e um
         topónimo a menos. Reportam-se, e decide-se à mão. */
      const eBeach = (e.tags || {}).natural === 'beach';
      if (eBeach) {
        renomeadas.push({ p: noSitio[0], de: noSitio[0].n, para: nome });
      } else {
        outroNome.push({ p: noSitio[0], osm: nome, etiqueta:
          Object.entries(e.tags).filter(([k]) => ['natural','leisure','amenity'].includes(k))
            .map(([k, v]) => k + '=' + v).join(' ') });
      }
      usadas.add(noSitio[0]);
    } else if (!noSitio.length) {
      /* E ENTRE OS PROPRIOS NOVOS: o OSM tem a mesma poca mapeada como
         `amenity=public_bath` e como `leisure=swimming_area`, com nomes
         parecidos e a poucos metros. Sem isto entravam as duas. */
      /* A MESMA MEDIDA que se usa contra os que já lá estão — 60 m —, e não
         uma mais larga. Tinha aqui 300 m e era inconsistente: na primeira
         corrida engolia onze sítios com nomes próprios, e na corrida seguinte
         eles reapareciam como novos porque contra o ficheiro a medida é
         outra. Nos Açores e na Madeira duas poças com nome diferente a 80 m
         são duas poças, não uma mapeada duas vezes. */
      const jaNovo = novas.some((x) => metros([x.la, x.lo], c) < M_MESMO_SITIO
        || (nucleo(x.n) === nucleo(nome) && metros([x.la, x.lo], c) < KM_MESMA_PRAIA * 1000));
      /* UM NOME QUE JA EXISTE NOUTRO SITIO NAO ENTRA SOZINHO.
         O OSM tem os «Poceirões piscinas naturais» da Graciosa mapeados DUAS
         vezes com o mesmo nome e a 3,6 km um do outro — sao dois nos do mesmo
         autor, com ids seguidos, e so um deles fica a 55 m do ponto oficial da
         APA. Sao 600 m a mais do que o KM_IGUAL, portanto a comparacao por
         nome nao os junta, e entravam os dois: duas praias com o mesmo nome no
         mesmo concelho dao o mesmo endereco, e o gerar-slugs.js fica sem
         maneira de as distinguir — perde o endereco que ja estava publicado.

         Nao se escolhe aqui qual das duas coordenadas esta certa: uma delas
         esta errada no OSM e corrigi-la e uma edicao no OSM, nao uma decisao
         deste programa. Reporta-se. A agua balnear oficial nao fica por isso
         de fora: o actualizar-balneares.js acrescenta-a a seguir, com o nome
         oficial, que nao colide. */
      const nomeUsado = praias.some((x) => semAcentos(x.n) === semAcentos(nome))
        || novas.some((x) => semAcentos(x.n) === semAcentos(nome));
      if (nomeUsado && !jaNovo) {
        conflitos.push({ n: nome, la: +c[0].toFixed(5), lo: +c[1].toFixed(5) });
      } else if (!jaNovo) {
        novas.push({ n: nome, la: +c[0].toFixed(5), lo: +c[1].toFixed(5), tipo: e.type });
      }
    }
    /* noSitio.length > 1 ou já usada: é uma segunda representação da mesma
       praia (o OSM tem a mesma praia como way E como relation). Ignora-se. */
  }
  /* OS CONFLITOS QUE JÁ FORAM VISTOS E DECIDIDOS.
     Um conflito de nome tem de chumbar o `--verificar`, senão a praia
     desaparece em silêncio. Mas os dois que estão aqui em baixo já foram
     olhados, e chumbar por causa deles todas as noites é fabricar o alarme que
     se deixa de ler. Ficam escritos, com a razão; um conflito NOVO continua a
     parar tudo, que é o que interessa. */
  const CONFLITO_CONHECIDO = {
    /* O OSM tem os Poceirões da Graciosa mapeados duas vezes, com o mesmo nome,
       a 3,7 km um do outro e por ids seguidos do mesmo autor (6710754585 e
       6710754685). A dúvida acabou a 8/9/2026: TRÊS fontes independentes põem
       os Poceirões no mesmo sítio — a APA (PTAN9W, 39,07631/−28,06332), o
       Portal do Turismo dos Açores (a 57 m) e o nó 6710754685 (a 57 m). O nó
       6710754585, a 3,7 km, é o discrepante, e era dele que a coordenada do
       site vinha. O cartão foi movido para o ponto oficial.
       O nó errado continua no OSM e continua a bater à porta com o mesmo nome;
       fica aqui reconhecido para não parar o CI todas as noites. Corrigi-lo é
       uma edição no OpenStreetMap, e não uma decisão deste programa. */
    '39.09629,-28.02944': 'Poceirões: o nó do OSM que está 3,7 km fora do sítio',
    /* Uma «Piscina fluvial» sem topónimo nenhum, em Penacova, com o mesmo nome
       de outra em Águeda. Um nome que não distingue nada não deve entrar. */
    '40.03061,-8.12281': 'Piscina fluvial: nome sem topónimo, já usado em Águeda',
  };
  const novosConflitos = conflitos.filter(
    (c2) => !CONFLITO_CONHECIDO[c2.la + ',' + c2.lo]);
  if (conflitos.length) {
    console.log(`  nome ja usado noutro sitio, NAO entraram: ${conflitos.length}`
      + (novosConflitos.length ? '' : ' (todos conhecidos)'));
    for (const c2 of conflitos) {
      const k = CONFLITO_CONHECIDO[c2.la + ',' + c2.lo];
      console.log(`     ${c2.n} (${c2.la},${c2.lo})${k ? '  — conhecido: ' + k : '  ← NOVO'}`);
    }
  }
  /* UMA PRAIA QUE A APA DESIGNOU NAO ESTA «SUMIDA» POR FALTAR AO OSM.
     57 das praias deste ficheiro entraram pela lista de aguas balneares
     oficiais e nao existem no OpenStreetMap — a Vagueira, a de Sao Bernardino,
     as quatro de Santa Maria. Sem esta linha, a comparacao diaria com o OSM
     acusava-as todas as noites de terem desaparecido, e um aviso que aparece
     todos os dias sem nada para corrigir e um aviso que se deixa de ler.

     O OSM diz onde estao as praias; a APA diz quais existem. Faltar a uma
     fonte que nao manda no assunto nao e uma falta. */
  /* E A EXEMPÇÃO É SÓ PARA AS QUE ENTRARAM POR AQUI.
     A primeira versão marcava «qualquer praia a menos de 400 m de um ponto da
     APA», que são 679 das 1239 — mais de metade do ficheiro a ficar fora do
     relatório de «já não no OSM». Se uma delas fosse mesmo apagada do
     OpenStreetMap, por engano ou por vandalismo, ninguém dava por isso.

     A lista certa é outra: as praias que o actualizar-balneares.js
     ACRESCENTOU, porque essas nunca estiveram no OSM e não faz sentido
     esperá-las lá. Ele grava-as em `_source/praias-da-apa.json` — fora do
     data/praias.json, que viaja em cada visita e não pode engordar com
     proveniência. São 58, e não 679. */
  const designadas = new Set();
  if (fs.existsSync(DA_APA)) {
    const pontos = JSON.parse(fs.readFileSync(DA_APA, 'utf8')).pontos || [];
    for (const p of praias) {
      if (pontos.some((q) => metros(q, [p.la, p.lo]) < M_MESMO_SITIO)) designadas.add(p);
    }
  }
  /* AS QUE SAÍRAM DO OSM E FICAM NO SITE, decididas à mão e com a razão à
     frente — como os conflitos conhecidos, e pela mesma razão: um aviso que
     volta todas as noites por uma coisa já vista e decidida deixa de se ler.
     Uma que saia de facto continua a parar tudo. */
  const SUMIDA_CONHECIDA = {
    /* A 24 out 2026, ao acertar os percursos do Trilho do Ornal (changeset
       190983562), um editor apagou o nó natural=beach «Prainha fluvial» e pôs,
       no MESMO changeset e a 11 m, um leisure=bathing_place sem nome (nó
       14316540217), no rio Baceiro, ao pé do Parâmio. O sítio de banho
       continua lá; perdeu um nome que era só uma descrição. A consulta só
       traz objectos com nome, e por isso não o vê. */
    '41.89821,-6.85301': 'Prainha fluvial: o OSM tem lá um sítio de banho sem nome, a 11 m',
  };
  const sumidas = praias.filter((p) => !usadas.has(p) && !designadas.has(p));
  const novasSumidas = sumidas.filter((p) => !SUMIDA_CONHECIDA[p.la + ',' + p.lo]);
  if (descartados.size) {
    const total = [...descartados.values()].reduce((a, b) => a + b, 0);
    console.log(`  descartados por nao serem sitio de banho: ${total}`);
    for (const [k, v] of [...descartados].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
      console.log(`     ${v.toString().padStart(4)} - ${k}`);
    }
  }

  /* As águas fechadas impõem-se em TODAS as corridas, e não só quando entra
     uma praia nova: sem isto, uma reimportação devolvia-lhes o `m=1` e o veto
     de mar cavado voltava sem ninguém dar por ele. */
  const fechadas = [];
  for (const p of praias) {
    const k = `${p.la.toFixed(4)},${p.lo.toFixed(4)}`;
    if (AGUA_FECHADA[k] && p.m !== 0) fechadas.push({ p, porque: AGUA_FECHADA[k] });
  }
  const orfas = Object.keys(AGUA_FECHADA).filter((k) =>
    !praias.some((p) => `${p.la.toFixed(4)},${p.lo.toFixed(4)}` === k));
  if (orfas.length) {
    console.log(`  ⚠ ${orfas.length} coordenada(s) de água fechada já não existem na lista:`);
    for (const o of orfas) console.log(`     ${o} — ${AGUA_FECHADA[o]}`);
  }
  console.log(`  águas fechadas marcadas como mar: ${fechadas.length}`);
  for (const f of fechadas) console.log(`     ${f.p.n} — ${f.porque}`);

  if (outroNome.length) {
    console.log(`  mesmo sítio, outro objecto do OSM com outro nome: ${outroNome.length}`);
    console.log('     (não se aplicam: só o natural=beach renomeia — ver o comentário)');
    for (const o of outroNome.slice(0, 6)) {
      console.log(`     «${o.p.n}» tem lá um ${o.etiqueta} chamado «${o.osm}»`);
    }
  }
  console.log(`  renomeadas no OSM: ${renomeadas.length}`);
  for (const r of renomeadas) console.log(`     «${r.de}» -> «${r.para}»`);
  console.log(`  novas no OSM: ${novas.length}`);
  for (const n of novas) console.log(`     ${n.n} (${n.tipo}) ${n.la},${n.lo}`);
  console.log(`  no site e já não no OSM: ${sumidas.length}`
    + (sumidas.length && !novasSumidas.length ? ' (todas conhecidas)' : '')
    + (designadas.size ? `  (e ${designadas.size} que entraram pela lista da APA e o OSM nunca teve)` : ''));
  for (const s of sumidas) {
    const k = SUMIDA_CONHECIDA[s.la + ',' + s.lo];
    console.log(`     ${s.n} ${s.la},${s.lo}${k ? '  — conhecida: ' + k : '  ← NOVA'}`);
  }

  /* As correcções à mão: as que o ficheiro ainda não tem chumbam o
     --verificar (alguém mexeu no data/praias.json, ou ainda não se correu
     isto); as que o OSM já não pede só se dizem — mudou o nome lá, ou o
     objecto saiu, e o que isso trouxer aparece nas linhas de cima. */
  const { renomear, juntar } = corrigido;
  const porVer = [...NOME_CERTO, ...PARTE_DE].filter((q) => !q.visto);
  console.log(`  nomes do OSM corrigidos à mão: ${NOME_CERTO.length}, `
    + `pedaços juntos a outra praia: ${PARTE_DE.length}`
    + (renomear.length || juntar.length
      ? `  (por aplicar no ficheiro: ${renomear.length + juntar.length})` : ''));
  for (const r of renomear) console.log(`     «${r.de}» -> «${r.para}»`);
  for (const j of juntar) console.log(`     «${j.de}» junta-se a «${j.em}»`);
  for (const o of corrigido.orfas) console.log(`     ⚠ ${o}`);
  if (porVer.length) {
    console.log(`  ⚠ ${porVer.length} correcção(ões) que o OSM já não pede (o nome mudou lá, ou o objecto saiu):`);
    for (const q of porVer) console.log(`     «${q.osm}» ${q.la},${q.lo}`);
  }

  /* OS CONFLITOS CONTAM. Sem isto, uma praia recusada por ter o nome de outra
     desaparecia em silêncio: o `--verificar` saía 0, o passo do CI escrevia
     «✅ a lista bate certo com o OpenStreetMap», e a praia nunca entrava em
     corrida nenhuma. O `nada` é a resposta à pergunta «há alguma coisa por
     decidir?», e um conflito é precisamente isso. */
  const nada = !renomeadas.length && !novas.length && !novasSumidas.length
    && !fechadas.length && !novosConflitos.length && !renomear.length && !juntar.length;

  if (process.argv.includes('--verificar')) {
    if (nada) { console.log('✓ a lista bate certo com a cópia do OSM'); process.exit(0); }
    console.error('✗ a lista e o OSM divergem — correr: node _source/actualizar-praias.js');
    process.exit(1);
  }
  if (nada) { console.log('nada a fazer'); return; }

  /* --- aplicar o que se decide sozinho ---------------------------------- */
  /* Sem tocar no `b`: ele saiu do ficheiro e é derivado no carregamento, com
     esta mesma `normalizar()`. Escrevê-lo aqui era repor 6 KB por visita para
     dizer o que o browser calcula sozinho. */
  for (const r of renomeadas) r.p.n = r.para;
  for (const f of fechadas) f.p.m = 0;
  if (novas.length) {
    const mar = await saoDeMar(novas.map((n) => [n.la, n.lo]));
    novas.forEach((n, i) => {
      praias.push({ n: n.n, la: n.la, lo: n.lo, r: '', m: mar[i] });
      console.log(`  ${n.n}: a API marinha diz ${mar[i] ? 'MAR' : 'INTERIOR'}`);
    });
  }
  /* A MESMA ORDEM do actualizar-balneares.js e do actualizar-regionais.js:
     pelo nome normalizado, e a coordenada a desempatar. Aqui ordenava-se pela
     região, e a primeira praia nova reescrevia o ficheiro inteiro no diff
     (914 linhas para 6 praias, a 30 nov 2026). */
  praias.sort((p, q) => semAcentos(p.n).localeCompare(semAcentos(q.n)) || p.la - q.la);
  fs.writeFileSync(PRAIAS, '[\n' + praias.map((p) => JSON.stringify(p)).join(',\n') + '\n]\n');
  console.log(`data/praias.json — ${praias.length} praias`);
  if (novasSumidas.length) {
    console.log('');
    console.log('AS QUE SUMIRAM FICARAM NO FICHEIRO, de propósito: uma praia que');
    console.log('desaparece do OSM pode ter sido apagada por engano. Decide-se à mão.');
  }
  if (novas.length || renomear.length || juntar.length) {
    console.log('');
    console.log('A SEGUIR, e por esta ordem:');
    console.log('   python3 _source/gerar-concelhos.py     (o concelho das novas)');
    console.log('   node _source/gerar-regioes.js          (a região vem do concelho)');
    console.log('   node _source/actualizar-balneares.js   (os nomes oficiais, campo a)');
    console.log('   node _source/gerar-slugs.js --escrever (o endereço de cada uma; o antigo reencaminha)');
    console.log('   node _source/gerar-praias.js           (os hubs)');
  }
})().catch((e) => morrer('actualizar-praias.js', e));
