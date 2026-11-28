// O MESMO modelo do site: assets/js/modelo.js, sem cópia. O ficheiro pendura o `Modelo` no
// `window` (ou no globalThis) e não toca no DOM nem faz pedidos — por isso corre aqui igual.
// Mudar o modelo no site muda-o na app na próxima versão, e os testes do site cobrem os dois.
require('../../assets/js/modelo.js');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const M: any = (globalThis as any).Modelo ?? (globalThis as any).window?.Modelo;

if (!M) {
  throw new Error('O modelo do Praiómetro não carregou (assets/js/modelo.js).');
}

// Os quatro modelos meteorológicos cujo consenso dá a previsão (igual ao app.js).
export const MODELOS = ['ecmwf_ifs025', 'icon_seamless', 'gfs_seamless', 'ukmo_seamless'];
