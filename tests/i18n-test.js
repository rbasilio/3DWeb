/* =====================================================================
 * Teste do módulo de idioma (pt-BR / en) do 3Dweb — sem dependências.
 * Valida o dicionário (pares, modelos, blocos com marcação), a API
 * I18N.t / I18N.html e a ligação do módulo no index.html.
 * Uso: node tests/i18n-test.js
 * ===================================================================== */
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..');
const code = fs.readFileSync(path.join(PROJECT, 'js', 'i18n.js'), 'utf8');
// o módulo só toca o DOM em start/setLanguage; sem `document` ele carrega normal
const factory = new Function('window', code + '\nreturn window.Dweb;');
const I18N = factory({}).I18N;

let fails = 0;
function check(label, cond, extra) {
  if (cond) {
    console.log('  OK   ' + label);
  } else {
    fails++;
    console.log('  FAIL ' + label + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''));
  }
}

const indexHtml = fs.readFileSync(path.join(PROJECT, 'index.html'), 'utf8');
const uiJs = fs.readFileSync(path.join(PROJECT, 'js', 'ui.js'), 'utf8');

console.log('\n[1] Modulo carregado e API publica');
check('Dweb.I18N com idiomas pt/en', !!I18N && Array.isArray(I18N.LANGS)
  && I18N.LANGS.map(function (l) { return l.id; }).join('|') === 'pt|en', I18N && I18N.LANGS);
check('idioma padrao e pt', I18N.DEFAULT === 'pt' && I18N.lang() === 'pt', I18N.lang());
check('API t / html / setLanguage / start', typeof I18N.t === 'function'
  && typeof I18N.html === 'function' && typeof I18N.setLanguage === 'function'
  && typeof I18N.start === 'function');

console.log('\n[2] Dicionario pt -> en');
const entries = I18N.entries();
check('tabela com mais de 300 termos', entries.length > 300, entries.length);
check('todo par tem pt e en preenchidos',
  entries.every(function (p) { return typeof p[0] === 'string' && p[0].trim()
    && typeof p[1] === 'string' && p[1].trim(); }));
check('nenhum termo repetido', I18N.duplicates().length === 0, I18N.duplicates().slice(0, 6));
check('nenhuma traducao igual ao original',
  entries.every(function (p) { return p[0].trim() !== p[1].trim(); }),
  entries.filter(function (p) { return p[0].trim() === p[1].trim(); }).slice(0, 4));
const ptTerms = new Set(entries.filter(function (p) { return p[0].indexOf('{') < 0; })
  .map(function (p) { return p[0].trim(); }));
check('nenhuma traducao colide com um termo pt (evita traducao em loop)',
  entries.every(function (p) { return !ptTerms.has(p[1].trim()); }),
  entries.filter(function (p) { return ptTerms.has(p[1].trim()); }).slice(0, 4));
function placeholders(text) {
  return (text.match(/\{[^}]+\}/g) || []).sort().join('|');
}
check('todos os modelos {nome} aparecem nos dois lados',
  entries.filter(function (p) { return p[0].indexOf('{') >= 0; }).every(function (p) {
    return placeholders(p[0]) === placeholders(p[1]);
  }),
  entries.filter(function (p) {
    return p[0].indexOf('{') >= 0 && placeholders(p[0]) !== placeholders(p[1]);
  }).slice(0, 4));

console.log('\n[3] I18N.t: idioma pt devolve o texto original');
const PT_SAMPLES = ['Abrir STL', 'Objetos', 'Modificar', 'Superior', 'Ferramenta do mouse',
  'Mover', 'Pronto. Abra um STL ou crie um sólido.', 'Tesselação'];
check('em pt nada muda',
  PT_SAMPLES.every(function (s) { return I18N.t(s) === s; }), PT_SAMPLES);
check('em pt as variaveis sao aplicadas',
  I18N.t('Adicionar {sólido} à cena', { 'sólido': 'cubo' }) === 'Adicionar cubo à cena',
  I18N.t('Adicionar {sólido} à cena', { 'sólido': 'cubo' }));
check('texto desconhecido passa intacto', I18N.t('texto qualquer 123') === 'texto qualquer 123');

console.log('\n[4] I18N.t em en: termos, mensagens e variaveis');
I18N.setLanguage('en');
check('idioma ativo vira en', I18N.lang() === 'en', I18N.lang());
check('itens de menu traduzidos',
  I18N.t('Abrir STL') === 'Open STL' && I18N.t('Salvar STL ASCII') === 'Save STL ASCII'
  && I18N.t('Sobre o 3Dweb') === 'About 3Dweb'
  && I18N.t('Restaurar aparência padrão') === 'Restore default appearance',
  [I18N.t('Abrir STL'), I18N.t('Salvar STL ASCII'), I18N.t('Sobre o 3Dweb')]);
check('titulos da sanfona traduzidos',
  I18N.t('Objetos') === 'Objects' && I18N.t('Criar') === 'Create'
  && I18N.t('Modificar') === 'Modify' && I18N.t('Luzes') === 'Lights'
  && I18N.t('Câmeras') === 'Cameras',
  [I18N.t('Objetos'), I18N.t('Criar'), I18N.t('Modificar')]);
check('mensagem de status com variaveis',
  I18N.t('Luz spot "Spot01" criada · cor #ffffff.') === 'Spot light "Spot01" created · color #ffffff.',
  I18N.t('Luz spot "Spot01" criada · cor #ffffff.'));
check('mensagem com a vista dentro (termo traduzido no meio)',
  I18N.t('Vista Superior substituída pela vista da câmera "Cam01".')
    === 'View Top replaced by the "Cam01" camera view.',
  I18N.t('Vista Superior substituída pela vista da câmera "Cam01".'));
check('contagem de solidos no rodape',
  I18N.t('12 sólido(s) · 1.368 triângulos') === '12 solid(s) · 1.368 triangles',
  I18N.t('12 sólido(s) · 1.368 triângulos'));
check('ferramenta do mouse com rotulo minusculo',
  I18N.t('Ferramenta do mouse: rotacionar.') === 'Mouse tool: rotate.',
  I18N.t('Ferramenta do mouse: rotacionar.'));
check('variaveis aplicadas depois de traduzir',
  I18N.t('Adicionar {sólido} à cena', { 'sólido': 'cube' }) === 'Add cube to the scene',
  I18N.t('Adicionar {sólido} à cena', { 'sólido': 'cube' }));
check('nome de solido do usuario fica intacto',
  I18N.t('"Minha peca" excluído.') === '"Minha peca" deleted.',
  I18N.t('"Minha peca" excluído.'));

console.log('\n[5] I18N.html: blocos com marcacao');
const htmlKeys = I18N.htmlKeys();
check('blocos com marcação presentes', htmlKeys.length >= 12, htmlKeys.length);
const spotEn = I18N.html('modify.hint.spot');
check('dica da luz spot em en', /<strong>Origin<\/strong>/.test(spotEn), spotEn.slice(0, 60));
I18N.setLanguage('pt');
check('dica da luz omni em pt mantem o texto original',
  /<strong>omni<\/strong>/.test(I18N.html('modify.hint.light.omni')),
  I18N.html('modify.hint.light.omni').slice(0, 60));
check('todo bloco tem pt com marcação e en diferente',
  htmlKeys.every(function (key) {
    const ptText = I18N.html(key);
    I18N.setLanguage('en');
    const enText = I18N.html(key);
    I18N.setLanguage('pt');
    return ptText.trim().length > 20 && enText.trim().length > 20 && ptText !== enText;
  }));

console.log('\n[6] Ligacao do modulo na interface');
const htmlKeysUsed = (indexHtml.match(/data-i18n-html="([^"]+)"/g) || [])
  .map(function (m) { return m.replace(/^data-i18n-html="|"$/g, ''); });
check('todo data-i18n-html do HTML existe no dicionario',
  htmlKeysUsed.length >= 10 && htmlKeysUsed.every(function (k) { return htmlKeys.indexOf(k) >= 0; }),
  htmlKeysUsed.filter(function (k) { return htmlKeys.indexOf(k) < 0; }));
const uiKeys = (uiJs.match(/'(?:create|modify|camera|colors|tool)\.[a-z.]+'/g) || [])
  .map(function (m) { return m.replace(/'/g, ''); });
check('todo bloco com marcação usado pelo ui.js existe no dicionario',
  uiKeys.length >= 4 && uiKeys.every(function (k) { return htmlKeys.indexOf(k) >= 0; }),
  uiKeys);
check('index.html carrega js/i18n.js antes de js/ui.js',
  indexHtml.indexOf('js/i18n.js') > 0
  && indexHtml.indexOf('js/i18n.js') < indexHtml.indexOf('js/ui.js')
  && indexHtml.indexOf('js/i18n.js') > indexHtml.indexOf('js/version.js'));
check('seletor de idioma na topbar com pt e en',
  /<select id="sel-language"[^>]*>/.test(indexHtml)
  && /<option value="pt">Português<\/option>/.test(indexHtml)
  && /<option value="en">English<\/option>/.test(indexHtml));

console.log(fails === 0 ? '\nRESULTADO: TODOS OS TESTES PASSARAM\n' : '\nRESULTADO: ' + fails + ' FALHA(S)\n');
process.exit(fails === 0 ? 0 : 1);