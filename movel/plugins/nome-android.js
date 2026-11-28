// O `name` do app.json vai em ASCII («Praiometro»): com acento, o EAS não encontra o alvo do Xcode
// (o prebuild translitera o «ó» e o EAS tira-o). O nome a sério fica no CFBundleDisplayName (iPhone)
// e aqui, no app_name por omissão do Android.
const { withStringsXml, AndroidConfig } = require('expo/config-plugins');

module.exports = function nomeAndroid(config) {
  return withStringsXml(config, (c) => {
    c.modResults = AndroidConfig.Strings.setStringItem(
      [{ $: { name: 'app_name', translatable: 'false' }, _: 'Praiómetro' }],
      c.modResults
    );
    return c;
  });
};
