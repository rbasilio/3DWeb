/* =====================================================================
 * Teste do módulo de login com conta Google (js/auth.js) — sem dependências.
 * Valida a configuração (Client ID + origem), a leitura/conferência do ID
 * token (JWT), a sessão em localStorage, o portão (`Auth.isLocked`) e a
 * ligação do módulo no index.html / js/app.js / css/style.css.
 * Uso: node tests/auth-test.js
 * ===================================================================== */
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..');
const authCode = fs.readFileSync(path.join(PROJECT, 'js', 'auth.js'), 'utf8');
const i18nCode = fs.readFileSync(path.join(PROJECT, 'js', 'i18n.js'), 'utf8');
const appJs = fs.readFileSync(path.join(PROJECT, 'js', 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(PROJECT, 'index.html'), 'utf8');
const styleCss = fs.readFileSync(path.join(PROJECT, 'css', 'style.css'), 'utf8');

let fails = 0;
function check(label, cond, extra) {
  if (cond) {
    console.log('  OK   ' + label);
  } else {
    fails++;
    console.log('  FAIL ' + label + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''));
  }
}

/** localStorage falso (um Map em memória) para rodar o módulo fora do navegador. */
function makeStorage() {
  const data = new Map();
  return {
    getItem: function (key) { return data.has(key) ? data.get(key) : null; },
    setItem: function (key, value) { data.set(key, String(value)); },
    removeItem: function (key) { data.delete(key); },
    keys: function () { return Array.from(data.keys()); }
  };
}

const storage = makeStorage();
const location = { protocol: 'https:' };
// sem `document`: o módulo só toca o DOM em init/syncUi, que degradam em silêncio
const fakeWindow = { location: location, localStorage: storage, Dweb: {} };
new Function('window', i18nCode)(fakeWindow);
const Dweb = new Function('window', authCode + '\nreturn window.Dweb;')(fakeWindow);
const Auth = Dweb.Auth;
const I18N = Dweb.I18N;

const CLIENT_ID = '123456789012-abc123def456.apps.googleusercontent.com';
const STORAGE_KEY = 'dweb.auth.v1';
const NOW = 1700000000000; // relógio fixo (ms) para os testes de validade

function b64url(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function makeJwt(payload) {
  return b64url({ alg: 'RS256', typ: 'JWT' }) + '.' + b64url(payload) + '.assinatura';
}
function makeClaims(extra) {
  return Object.assign({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: '109876543210',
    email: 'ana@exemplo.com',
    email_verified: true,
    name: 'Ana Ávila',                    // acento para exercitar o UTF-8
    picture: 'https://lh3.googleusercontent.com/a/abc',
    exp: Math.floor(NOW / 1000) + 3600
  }, extra || {});
}

console.log('\n[1] Modulo carregado e API publica');
check('Dweb.Auth exposto com a API do portao',
  !!Auth && typeof Auth.init === 'function' && typeof Auth.signOut === 'function'
  && typeof Auth.isLocked === 'function' && typeof Auth.isSupported === 'function'
  && typeof Auth.isConfigured === 'function' && typeof Auth.session === 'function'
  && typeof Auth.onChange === 'function', !!Auth);
check('funcoes de credencial e sessao exportadas',
  typeof Auth.decodeJwtPayload === 'function' && typeof Auth.validateClaims === 'function'
  && typeof Auth.sessionFromClaims === 'function' && typeof Auth.isSessionValid === 'function');
check('js/auth.js carrega antes de js/app.js e depois de js/i18n.js',
  indexHtml.indexOf('src="js/auth.js"') > 0
  && indexHtml.indexOf('src="js/i18n.js"') < indexHtml.indexOf('src="js/auth.js"')
  && indexHtml.indexOf('src="js/auth.js"') < indexHtml.indexOf('src="js/app.js"'));

console.log('\n[2] Configuracao (Client ID e origem)');
// o js/auth.js publicado traz o Client ID real do Google Cloud (ou, se voltar
// ao texto de exemplo, o login fica desligado) — o teste aceita os dois casos
const shippedId = Auth.CLIENT_ID;
check('js/auth.js traz um Client ID do Google Cloud ou o texto de exemplo',
  /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(shippedId)
  || shippedId === 'COLE_AQUI_SEU_CLIENT_ID.apps.googleusercontent.com', shippedId);
check('com o Client ID preenchido o login fica ativo em https',
  Auth.isConfigured() === (shippedId !== 'COLE_AQUI_SEU_CLIENT_ID.apps.googleusercontent.com')
  && Auth.isSupported() === Auth.isConfigured(), [shippedId, Auth.isSupported()]);
Auth.CLIENT_ID = 'COLE_AQUI_SEU_CLIENT_ID.apps.googleusercontent.com';
check('com o texto de exemplo o login fica desligado',
  !Auth.isConfigured() && !Auth.isSupported() && Auth.isLocked() === false,
  [Auth.isConfigured(), Auth.isSupported(), Auth.isLocked()]);
Auth.CLIENT_ID = CLIENT_ID;
check('aceita um Client ID do Google Cloud', Auth.isConfigured() === true);
check('exige http(s): em https o login fica ativo', Auth.isSupported() === true);
location.protocol = 'file:';
check('em file:// o login nao se aplica (app abre direto)',
  Auth.isSupported() === false && Auth.isLocked() === false);
location.protocol = 'https:';
Auth.CLIENT_ID = 'COLE_AQUI_SEU_CLIENT_ID.apps.googleusercontent.com';
check('volta a desligar com o texto de exemplo', Auth.isSupported() === false && !Auth.isLocked());
Auth.CLIENT_ID = CLIENT_ID;

console.log('\n[3] Credencial (JWT do Google)');
const payload = Auth.decodeJwtPayload(makeJwt(makeClaims()));
check('le o payload do ID token (nome com acento em UTF-8)',
  !!payload && payload.email === 'ana@exemplo.com' && payload.name === 'Ana Ávila',
  payload && [payload.email, payload.name]);
check('token malformado devolve null',
  Auth.decodeJwtPayload('') === null && Auth.decodeJwtPayload('nada') === null
  && Auth.decodeJwtPayload('abc.!!!') === null && Auth.decodeJwtPayload(null) === null);
check('claims validas passam',
  Auth.validateClaims(makeClaims(), NOW).ok === true,
  Auth.validateClaims(makeClaims(), NOW));
check('emissor diferente do Google e recusado',
  Auth.validateClaims(makeClaims({ iss: 'https://exemplo.com' }), NOW).reason === 'iss');
check('Client ID diferente (aud) e recusado',
  Auth.validateClaims(makeClaims({ aud: '999-outro.apps.googleusercontent.com' }), NOW).reason === 'aud');
check('credencial expirada e recusada',
  Auth.validateClaims(makeClaims({ exp: Math.floor(NOW / 1000) - 1 }), NOW).reason === 'exp');
check('e-mail nao verificado e recusado',
  Auth.validateClaims(makeClaims({ email_verified: false }), NOW).reason === 'email');
check('sem payload e recusado', Auth.validateClaims(null, NOW).reason === 'payload');
Auth.HOSTED_DOMAIN = 'base.pro.br';
check('dominio aceito entra e dominio diferente sai',
  Auth.validateClaims(makeClaims({ hd: 'base.pro.br', email: 'ana@base.pro.br' }), NOW).ok === true
  && Auth.validateClaims(makeClaims({ email: 'ana@gmail.com' }), NOW).reason === 'domain',
  Auth.validateClaims(makeClaims({ email: 'ana@gmail.com' }), NOW));
Auth.HOSTED_DOMAIN = '';

console.log('\n[4] Sessao local');
const built = Auth.sessionFromClaims(makeClaims(), NOW);
check('sessao guarda so dados publicos do perfil',
  built.email === 'ana@exemplo.com' && built.name === 'Ana Ávila'
  && built.sub === '109876543210' && built.picture.indexOf('https://') === 0
  && !('email_verified' in built), built);
check('validade da sessao = SESSION_DAYS dias',
  built.expiresAt === NOW + Auth.SESSION_DAYS * 24 * 60 * 60 * 1000
  && Auth.SESSION_DAYS === 7, [built.expiresAt - NOW, Auth.SESSION_DAYS]);
check('sessao dentro da validade vale e depois nao vale',
  Auth.isSessionValid(built, NOW + 1000) === true
  && Auth.isSessionValid(built, built.expiresAt + 1) === false);
check('sessao sem usuario nao vale',
  Auth.isSessionValid({ expiresAt: NOW + 1000 }, NOW) === false
  && Auth.isSessionValid(null, NOW) === false);

console.log('\n[5] Portao (Auth.isLocked) + persistencia');
// sessao valida em relacao ao relogio real (o portao compara com Date.now())
const LIVE_EXP = Math.floor(Date.now() / 1000) + 3600;
const live = Auth.sessionFromClaims(makeClaims({ exp: LIVE_EXP }), Date.now());
let changes = 0;
Auth.onChange(function () { changes++; });
check('sem sessao o app fica bloqueado esperando o login',
  Auth.init() === true && Auth.isLocked() === true && Auth.session() === null,
  [Auth.isLocked(), Auth.session()]);
check('observador avisado na inicializacao', changes > 0, changes);
storage.setItem(STORAGE_KEY, JSON.stringify(live));
check('sessao salva desbloqueia o editor',
  Auth.init() === false && Auth.isLocked() === false
  && Auth.session() && Auth.session().email === 'ana@exemplo.com', Auth.session());
storage.setItem(STORAGE_KEY, JSON.stringify(Object.assign({}, live, { expiresAt: 1 })));
check('sessao vencida no localStorage e descartada',
  Auth.init() === true && Auth.isLocked() === true && storage.getItem(STORAGE_KEY) === null,
  [Auth.isLocked(), storage.getItem(STORAGE_KEY)]);
storage.setItem(STORAGE_KEY, JSON.stringify(live));
Auth.init();
Auth.signOut();
check('sair apaga a sessao e volta a bloquear',
  storage.getItem(STORAGE_KEY) === null && Auth.isLocked() === true && Auth.session() === null,
  storage.keys());
location.protocol = 'file:';
check('em file:// nada bloqueia, mesmo com Client ID configurado',
  Auth.init() === false && Auth.isLocked() === false);
location.protocol = 'https:';

console.log('\n[6] Ligacao na interface');
check('index.html traz o overlay de login escondido por padrao',
  /<div id="auth-overlay"[^>]*hidden>/.test(indexHtml)
  && /id="auth-slot"/.test(indexHtml) && /id="auth-message"/.test(indexHtml)
  && /id="btn-auth-retry"/.test(indexHtml));
check('overlay avisa que a conta so identifica o usuario',
  /nenhum dado do seu Drive/.test(indexHtml));
check('chip do usuario na topbar com botao Sair',
  /id="tb-user"[^>]*hidden/.test(indexHtml) && /id="auth-user-name"/.test(indexHtml)
  && /id="btn-auth-signout"/.test(indexHtml));
check('app.js liga o portao e bloqueia atalhos e arraste de arquivos',
  /Auth\.init\(\)/.test(appJs)
  && (appJs.match(/Auth\.isLocked\(\)/g) || []).length >= 2,
  (appJs.match(/Auth\.isLocked\(\)/g) || []).length);
check('overlay fica abaixo do splash (100) e acima dos dialogos (60)',
  /#auth-overlay \{[^}]*z-index: 90;/.test(styleCss)
  && /\[\s*hidden\s*\] \{ display: none !important; \}/.test(styleCss));
I18N.setLanguage('en');
check('textos do login existem no dicionario pt -> en',
  I18N.t('Entre para usar o 3Dweb') === 'Sign in to use 3Dweb'
  && I18N.t('Sair') === 'Sign out'
  && I18N.t('Use uma conta do domínio {domain}.', { domain: 'base.pro.br' })
    === 'Use an account from the base.pro.br domain.',
  [I18N.t('Entre para usar o 3Dweb'), I18N.t('Sair')]);
I18N.setLanguage('pt');

console.log(fails === 0 ? '\nRESULTADO: TODOS OS TESTES PASSARAM\n' : '\nRESULTADO: ' + fails + ' FALHA(S)\n');
process.exit(fails === 0 ? 0 : 1);

