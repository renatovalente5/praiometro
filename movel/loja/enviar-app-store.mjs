// Envia a versão em preparação do Praiómetro (app 6840912674) para a revisão da App Store. Correu com o «Sim, envia» do
// Renato (30 nov 2026). A versão está em releaseType MANUAL: depois de aprovada fica à espera de ser lançada.
// Uso: node movel/loja/enviar-app-store.mjs
import { asc } from '/Users/renatovalente/Websites/_ferramentas/app-store-connect/asc.mjs';
const APP = '6840912674';
const erros = (r) => JSON.stringify(r.json?.errors?.map((e) => [e.code, e.detail]) ?? r.json);
const versao = (await asc('GET', `/v1/apps/${APP}/appStoreVersions?filter[platform]=IOS&filter[appStoreState]=PREPARE_FOR_SUBMISSION,DEVELOPER_REJECTED,REJECTED,METADATA_REJECTED`)).json.data[0];
if (!versao) throw new Error('não há versão por enviar');
// um envio aberto (READY_FOR_REVIEW) reaproveita-se; senão cria-se
const abertos = (await asc('GET', `/v1/reviewSubmissions?filter[app]=${APP}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW,UNRESOLVED_ISSUES`)).json.data ?? [];
let envio = abertos[0];
if (!envio) {
  const r = await asc('POST', '/v1/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: APP } } } } });
  if (r.status !== 201) throw new Error(`envio ${r.status} ${erros(r)}`);
  envio = r.json.data;
}
const itens = (await asc('GET', `/v1/reviewSubmissions/${envio.id}/items`)).json.data ?? [];
if (!itens.length) {
  const r = await asc('POST', '/v1/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: {
    reviewSubmission: { data: { type: 'reviewSubmissions', id: envio.id } }, appStoreVersion: { data: { type: 'appStoreVersions', id: versao.id } } } } });
  if (r.status !== 201) throw new Error(`item ${r.status} ${erros(r)}`);
}
const s = await asc('PATCH', `/v1/reviewSubmissions/${envio.id}`, { data: { type: 'reviewSubmissions', id: envio.id, attributes: { submitted: true } } });
console.log('enviado', s.status, s.status === 200 ? s.json.data.attributes.state : erros(s));
const v = (await asc('GET', `/v1/appStoreVersions/${versao.id}`)).json.data.attributes;
console.log('versão', v.versionString, v.appVersionState ?? v.appStoreState, v.releaseType);
