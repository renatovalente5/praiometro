// A ficha do Praiómetro na App Store Connect (app 6840912674), pela API, com a chave da equipa (asc.mjs, em
// ~/Websites/_ferramentas/app-store-connect/; a chave fica em ~/Chaves e nunca se mostra). Modelo: a ficha da NotifyClub.
// Põe os textos em pt-PT, as categorias, a classificação etária, o preço (grátis), os países, os dados da revisão e,
// se houver, a build e as capturas (loja/capturas/iphone/*.jpg, 1206×2622). Pode correr outra vez: acerta o que
// estiver diferente. NÃO envia para revisão e NÃO mexe na «Privacidade da app» (só na web: «Dados não recolhidos»).
// Uso: node movel/loja/ficha-app-store.mjs [build]   (build = o número; sem ele liga a mais recente VALID, se houver)
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asc } from '/Users/renatovalente/Websites/_ferramentas/app-store-connect/asc.mjs';
import { conjuntoDe, enviar } from '/Users/renatovalente/Websites/_ferramentas/app-store-connect/capturas-asc.mjs';
import { TEXTOS } from './textos.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const APP = '6840912674';
const VERSAO = '1.0.0';
const NUNOS_LAB = '6828175245'; // os contactos da revisão vêm da ficha dela (os mesmos do Renato)

const FICHA = {
  nome: TEXTOS.nome,
  subtitulo: TEXTOS.subtitulo,
  privacidade: 'https://praiometro.pt/privacidade',
  suporte: 'https://praiometro.pt/privacidade', // «Quem é responsável… Contacto», logo no início
  site: 'https://praiometro.pt/',
  copyright: '2026 Renato Valente',
  promocional: TEXTOS.promocional,
  palavras: TEXTOS.palavras,
  descricao: TEXTOS.descricao,
};

const NOTAS = `Praiómetro tells people in Portugal whether it is worth going to the beach today. For each of the more than 1300 Portuguese beaches (sea and river) it turns the forecast (sky, air and water temperature, wind, waves, rain) into a score from 0 to 100 and one word: «Dia de praia» (beach day), «Assim-assim» (so-so) or «Hoje não» (not today). The app is in Portuguese.

There is no account and no sign-in: everything works right away. Free, no ads, no in-app purchases, no tracking.

WHAT TO TRY
1. Hoje (Today, first tab): five well-known beaches to start with, each with today's score. Tap «Ver» to allow location and see the best beaches near you. Only Portuguese beaches exist in the app, so outside Portugal the nearest ones can be far away. The location is used on the device only and is never sent anywhere.
2. Tap a beach: the score, morning and afternoon with the numbers behind them, the tide, safety warnings when there are any, and the next six days. The star saves the beach to «As tuas praias» on the Today tab (stored on the device only).
3. Regiões (Regions) and Procurar (Search): every beach by region, or by name (try «Nazaré»).
4. «Privacidade» at the end of the Today tab opens the privacy policy.

The forecast goes straight from Open-Meteo (open-meteo.com) to the device, with marine data from the DWD. The beach list comes from OpenStreetMap and the Portuguese Environment Agency (APA).`;

// Sem nada disto na app: tudo «NONE» ou «não».
const FREQUENCIA = ['alcoholTobaccoOrDrugUseOrReferences', 'contests', 'gamblingSimulated', 'gunsOrOtherWeapons', 'medicalOrTreatmentInformation',
  'profanityOrCrudeHumor', 'sexualContentGraphicAndNudity', 'sexualContentOrNudity', 'horrorOrFearThemes', 'matureOrSuggestiveThemes',
  'violenceCartoonOrFantasy', 'violenceRealisticProlongedGraphicOrSadistic', 'violenceRealistic'];
const SIM_NAO = ['advertising', 'ageAssurance', 'gambling', 'healthOrWellnessTopics', 'lootBox', 'messagingAndChat', 'parentalControls',
  'unrestrictedWebAccess', 'userGeneratedContent', 'datingAndRelationships', 'sharedLocation', 'socialMedia', 'socialMediaAgeRestricted'];

const erros = (r) => JSON.stringify(r.json?.errors?.map((e) => [e.code, e.detail, e.source?.pointer]) ?? r.json);
const certo = (r, nome) => {
  const ok = r.status >= 200 && r.status < 300;
  console.log(`${ok ? 'OK ' : 'FALHOU'} ${nome} (${r.status})${ok ? '' : ` ${erros(r)}`}`);
  return ok;
};

// ——— a versão (e a build, se já houver)
const versao = (await asc('GET', `/v1/apps/${APP}/appStoreVersions?filter[platform]=IOS&filter[appStoreState]=PREPARE_FOR_SUBMISSION,DEVELOPER_REJECTED,REJECTED,METADATA_REJECTED`)).json.data[0];
if (!versao) throw new Error('não há versão em preparação');
// MANUAL: depois de aprovada, a app só sai quando o Renato disser (dá tempo para o pedido da marca no INPI)
certo(await asc('PATCH', `/v1/appStoreVersions/${versao.id}`, { data: { type: 'appStoreVersions', id: versao.id,
  attributes: { versionString: VERSAO, copyright: FICHA.copyright, releaseType: 'MANUAL' } } }), `versão ${VERSAO}, sai quando o Renato disser`);
const pedida = process.argv[2];
const builds = (await asc('GET', `/v1/builds?filter[app]=${APP}&filter[processingState]=VALID&sort=-uploadedDate&limit=10&fields[builds]=version,processingState`)).json.data ?? [];
const build = pedida ? builds.find((b) => b.attributes.version === pedida) : builds[0];
if (build) {
  certo(await asc('PATCH', `/v1/appStoreVersions/${versao.id}/relationships/build`, { data: { type: 'builds', id: build.id } }), `build ${build.attributes.version} ligada`);
} else {
  console.log(`--  ainda sem build VALID ${pedida ?? ''}`);
}

// ——— nome, subtítulo, privacidade, categorias
const info = (await asc('GET', `/v1/apps/${APP}/appInfos`)).json.data.find((i) => i.attributes.state !== 'READY_FOR_DISTRIBUTION') ?? null;
const infoLoc = (await asc('GET', `/v1/appInfos/${info.id}/appInfoLocalizations`)).json.data.find((l) => l.attributes.locale === 'pt-PT');
console.log(`   nome: ${FICHA.nome.length} de 30; subtítulo: ${FICHA.subtitulo.length} de 30`);
certo(await asc('PATCH', `/v1/appInfoLocalizations/${infoLoc.id}`, { data: { type: 'appInfoLocalizations', id: infoLoc.id,
  attributes: { name: FICHA.nome, subtitle: FICHA.subtitulo, privacyPolicyUrl: FICHA.privacidade } } }), 'nome, subtítulo e privacidade');
certo(await asc('PATCH', `/v1/appInfos/${info.id}`, { data: { type: 'appInfos', id: info.id, relationships: {
  primaryCategory: { data: { type: 'appCategories', id: 'WEATHER' } },
  secondaryCategory: { data: { type: 'appCategories', id: 'TRAVEL' } },
} } }), 'categorias: Meteorologia e Viagens');

// ——— a classificação etária (tenta os tipos e troca os que a API recusar)
const tipos = Object.fromEntries([...FREQUENCIA.map((k) => [k, 'NONE']), ...SIM_NAO.map((k) => [k, false])]);
const atuais = (await asc('GET', `/v1/appInfos/${info.id}/ageRatingDeclaration`)).json.data;
for (const k of Object.keys(tipos)) if (!(k in atuais.attributes)) delete tipos[k];
for (let i = 0; i < 4; i++) {
  const r = await asc('PATCH', `/v1/ageRatingDeclarations/${atuais.id}`, { data: { type: 'ageRatingDeclarations', id: atuais.id, attributes: { ...tipos, kidsAgeBand: null } } });
  if (r.status === 200) { certo(r, 'classificação etária: nada de nada'); break; }
  const maus = (r.json?.errors ?? []).map((e) => e.source?.pointer?.split('/').pop()).filter((k) => k && k in tipos);
  if (!maus.length) { certo(r, 'classificação etária'); break; }
  for (const k of maus) tipos[k] = tipos[k] === false ? 'NONE' : false;
  console.log('   troca o tipo de', maus.join(', '));
}

// ——— textos da versão
const vLoc = (await asc('GET', `/v1/appStoreVersions/${versao.id}/appStoreVersionLocalizations`)).json.data.find((l) => l.attributes.locale === 'pt-PT');
console.log(`   palavras: ${FICHA.palavras.length} de 100; descrição: ${FICHA.descricao.length} de 4000; promocional: ${FICHA.promocional.length} de 170`);
certo(await asc('PATCH', `/v1/appStoreVersionLocalizations/${vLoc.id}`, { data: { type: 'appStoreVersionLocalizations', id: vLoc.id,
  attributes: { description: FICHA.descricao, keywords: FICHA.palavras, promotionalText: FICHA.promocional, supportUrl: FICHA.suporte, marketingUrl: FICHA.site } } }), 'descrição, palavras, ligações');

// ——— preço: grátis
const manuais = await asc('GET', `/v1/appPriceSchedules/${APP}/manualPrices?include=appPricePoint&limit=5`);
if (manuais.status === 200 && manuais.json.data?.length) {
  console.log('OK  preço já definido', JSON.stringify(manuais.json.included?.map((p) => p.attributes?.customerPrice)));
} else {
  const pontos = (await asc('GET', `/v1/apps/${APP}/appPricePoints?filter[territory]=USA&limit=200`)).json.data;
  const gratis = pontos.find((p) => Number(p.attributes.customerPrice) === 0);
  certo(await asc('POST', '/v1/appPriceSchedules', {
    data: { type: 'appPriceSchedules', relationships: {
      app: { data: { type: 'apps', id: APP } },
      baseTerritory: { data: { type: 'territories', id: 'USA' } },
      manualPrices: { data: [{ type: 'appPrices', id: '${gratis}' }] } } },
    included: [{ type: 'appPrices', id: '${gratis}', attributes: { startDate: null }, relationships: { appPricePoint: { data: { type: 'appPricePoints', id: gratis.id } } } }],
  }), 'preço: grátis');
}

// ——— países: todos menos a China continental (como as outras apps da conta)
const disp = await asc('GET', `/v1/apps/${APP}/appAvailabilityV2`);
if (disp.status === 200) {
  console.log('OK  países já definidos');
} else {
  const territorios = (await asc('GET', '/v1/territories?limit=200')).json.data.map((t) => t.id);
  certo(await asc('POST', '/v2/appAvailabilities', {
    data: { type: 'appAvailabilities', attributes: { availableInNewTerritories: true }, relationships: {
      app: { data: { type: 'apps', id: APP } },
      territoryAvailabilities: { data: territorios.map((t) => ({ type: 'territoryAvailabilities', id: `\${${t}}` })) } } },
    included: territorios.map((t) => ({ type: 'territoryAvailabilities', id: `\${${t}}`, attributes: { available: t !== 'CHN' },
      relationships: { territory: { data: { type: 'territories', id: t } } } })),
  }), `países: ${territorios.length - 1} de ${territorios.length} (sem a China continental)`);
}

// ——— a revisão: contactos (os da ficha do Nuno's Lab, sem os mostrar), sem conta de revisão, e as notas
const nv = (await asc('GET', `/v1/apps/${NUNOS_LAB}/appStoreVersions?filter[platform]=IOS&limit=1`)).json.data[0];
const contacto = (await asc('GET', `/v1/appStoreVersions/${nv.id}/appStoreReviewDetail`)).json.data.attributes;
const dados = { contactFirstName: contacto.contactFirstName, contactLastName: contacto.contactLastName, contactPhone: contacto.contactPhone,
  contactEmail: contacto.contactEmail, demoAccountRequired: false, notes: NOTAS };
console.log(`   notas: ${NOTAS.length} de 4000`);
const rd = await asc('GET', `/v1/appStoreVersions/${versao.id}/appStoreReviewDetail`);
if (rd.status === 200 && rd.json.data) {
  certo(await asc('PATCH', `/v1/appStoreReviewDetails/${rd.json.data.id}`, { data: { type: 'appStoreReviewDetails', id: rd.json.data.id, attributes: dados } }), 'revisão: contactos e notas');
} else {
  certo(await asc('POST', '/v1/appStoreReviewDetails', { data: { type: 'appStoreReviewDetails', attributes: dados,
    relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: versao.id } } } } }), 'revisão: contactos e notas');
}

// ——— capturas do iPhone (se já existirem)
const pasta = join(AQUI, 'capturas', 'iphone');
const ficheiros = existsSync(pasta) ? readdirSync(pasta).filter((f) => f.endsWith('.jpg')).sort().map((f) => join(pasta, f)) : [];
if (ficheiros.length) await enviar(await conjuntoDe(vLoc.id, 'APP_IPHONE_61'), ficheiros);
else console.log('--  ainda sem capturas');
console.log('feito');
