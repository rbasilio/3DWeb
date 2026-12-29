/* =====================================================================
 * 3Dweb — Auth (login com conta Google)
 * Porteiro da aplicação: enquanto não houver uma sessão Google válida a
 * interface fica coberta por `#auth-overlay` e os atalhos/arquivos ficam
 * bloqueados (`Auth.isLocked()`), ver js/app.js.
 *
 * - Login pelo Google Identity Services (GSI): o script
 *   `https://accounts.google.com/gsi/client` só é carregado quando a página
 *   está em http(s) E existe um Client ID configurado abaixo. Em `file://`
 *   (duplo clique no index.html, testes de navegador) ou com o Client ID de
 *   exemplo o portão não se aplica e o app abre direto, como antes.
 * - A sessão vive em `localStorage['dweb.auth.v1']` com os dados públicos do
 *   perfil (nome, e-mail, foto) e uma validade local (`Auth.SESSION_DAYS`).
 * - LIMITAÇÃO CONHECIDA: o app é 100% estático (não há servidor). A concessão
 *   do Google é conferida no navegador (emissor, Client ID, validade e
 *   domínio, via `Auth.validateClaims`), o que barra credencial expirada ou
 *   de outro aplicativo, mas é uma barreira de interface: quem hospeda o app
 *   precisa validar o ID token no servidor (ex.: `tokeninfo`) para proteger
 *   os arquivos de verdade.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var I18N = Dweb.I18N;
  var Auth = {};

  /* ------------------------------------------------------------------ */
  /* Configuração                                                       */
  /* ------------------------------------------------------------------ */

  /**
   * Client ID OAuth 2.0 do Google Cloud (tipo "Aplicativo da Web").
   * >>> COLE AQUI O SEU CLIENT ID <<<
   * Ex.: '123456789012-abc123def456.apps.googleusercontent.com'
   * Enquanto ficar o texto de exemplo o login continua desligado.
   */
  Auth.CLIENT_ID = '855448806548-ulq9lngnlrffeciac3panjb87ot0rr7e.apps.googleusercontent.com';

  /**
   * Domínio aceito (opcional). Ex.: 'base.pro.br' — com valor, só contas
   * desse domínio (Google Workspace) entram; vazio aceita qualquer conta.
   */
  Auth.HOSTED_DOMAIN = '';

  /** Validade da sessão guardada no navegador (dias). */
  Auth.SESSION_DAYS = 7;

  /** Chave do localStorage (uma sessão por navegador). */
  var STORAGE_KEY = 'dweb.auth.v1';

  var GIS_SRC = 'https://accounts.google.com/gsi/client';
  var GIS_TIMEOUT_MS = 12000;

  /* ------------------------------------------------------------------ */
  /* Estado                                                             */
  /* ------------------------------------------------------------------ */

  var session = null;
  var sessionLoaded = false;
  var listeners = [];
  var gisScript = null;
  var gisTimer = null;
  var gisReady = false;
  var uiBound = false;

  /* ------------------------------------------------------------------ */
  /* Utilidades                                                         */
  /* ------------------------------------------------------------------ */

  function doc() { return global.document || null; }

  function $(id) {
    var d = doc();
    return d ? d.getElementById(id) : null;
  }

  function storage() {
    try { return global.localStorage || null; } catch (e) { return null; }
  }

  /** Traduz um texto (o dicionário vive em js/i18n.js); funciona sem o I18N. */
  function tr(text, vars) {
    if (I18N && typeof I18N.t === 'function') { return I18N.t(text, vars); }
    if (!vars) { return text; }
    return String(text).replace(/\{(\w+)\}/g, function (m, key) {
      return vars[key] === undefined ? m : vars[key];
    });
  }

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  /** base64url → texto UTF-8 (o payload de um JWT). */
  function decodeBase64Url(input) {
    var src = String(input === undefined || input === null ? '' : input)
      .replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
    var bytes = [];
    var buffer = 0;
    var bits = 0;
    for (var i = 0; i < src.length; i++) {
      var value = B64.indexOf(src.charAt(i));
      if (value < 0) { return null; }
      buffer = (buffer << 6) | value;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((buffer >> bits) & 0xff);
      }
    }

    var out = '';
    for (var b = 0; b < bytes.length; b++) {
      var code = bytes[b];
      if (code < 0x80) {
        out += String.fromCharCode(code);
      } else if (code >= 0xc0 && code < 0xe0 && b + 1 < bytes.length) {
        out += String.fromCharCode(((code & 0x1f) << 6) | (bytes[++b] & 0x3f));
      } else if (code >= 0xe0 && code < 0xf0 && b + 2 < bytes.length) {
        out += String.fromCharCode(((code & 0x0f) << 12)
          | ((bytes[++b] & 0x3f) << 6) | (bytes[++b] & 0x3f));
      } else if (code >= 0xf0 && b + 3 < bytes.length) {
        var cp = ((code & 0x07) << 18) | ((bytes[++b] & 0x3f) << 12)
          | ((bytes[++b] & 0x3f) << 6) | (bytes[++b] & 0x3f);
        cp -= 0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      } else {
        out += '\ufffd';
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Credencial (JWT do Google)                                         */
  /* ------------------------------------------------------------------ */

  /**
   * Lê o payload de um ID token (JWT) sem conferir a assinatura — quem assina
   * é o próprio Google ao emitir a credencial; aqui interessa saber de quem é
   * a credencial e se ainda vale.
   * @param {string} token
   * @returns {object|null} claims ou null se o token não for legível
   */
  Auth.decodeJwtPayload = function (token) {
    var parts = String(token || '').split('.');
    if (parts.length < 2) { return null; }
    var json = decodeBase64Url(parts[1]);
    if (!json) { return null; }
    try {
      var claims = JSON.parse(json);
      return (claims && typeof claims === 'object') ? claims : null;
    } catch (e) {
      return null;
    }
  };

  /**
   * Confere as claims de um ID token do Google.
   * @param {object} claims
   * @param {number} [nowMs] relógio injetável (testes)
   * @returns {{ok: boolean, reason: string}} reason: '', 'payload', 'iss',
   *   'aud', 'exp', 'email' ou 'domain'
   */
  Auth.validateClaims = function (claims, nowMs) {
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    if (!claims || typeof claims !== 'object') { return { ok: false, reason: 'payload' }; }

    var issuer = String(claims.iss || '');
    if (issuer !== 'accounts.google.com' && issuer !== 'https://accounts.google.com') {
      return { ok: false, reason: 'iss' };
    }
    if (String(claims.aud || '') !== String(Auth.CLIENT_ID || '')) {
      return { ok: false, reason: 'aud' };
    }
    if (!(typeof claims.exp === 'number' && claims.exp * 1000 > now)) {
      return { ok: false, reason: 'exp' };
    }
    if (!claims.email || claims.email_verified === false) {
      return { ok: false, reason: 'email' };
    }

    var domain = String(Auth.HOSTED_DOMAIN || '').trim().toLowerCase();
    if (domain) {
      var host = String(claims.hd || String(claims.email).split('@')[1] || '').toLowerCase();
      if (host !== domain) { return { ok: false, reason: 'domain' }; }
    }
    return { ok: true, reason: '' };
  };

  /** Mensagem (pt-BR) para cada motivo de recusa da credencial. */
  var REASON_TEXT = {
    payload: 'A credencial recebida do Google não pôde ser lida.',
    iss: 'A credencial recebida não é do Google.',
    aud: 'Esta conta não pertence a este aplicativo (Client ID diferente).',
    exp: 'A credencial do Google expirou. Tente entrar novamente.',
    email: 'A conta Google não informou um e-mail verificado.',
    domain: 'Use uma conta do domínio {domain}.'
  };

  /* ------------------------------------------------------------------ */
  /* Sessão                                                             */
  /* ------------------------------------------------------------------ */

  /**
   * Monta a sessão local a partir das claims (só dados públicos do perfil).
   * @param {object} claims
   * @param {number} [nowMs]
   * @returns {object} { sub, email, name, picture, issuedAt, expiresAt }
   */
  Auth.sessionFromClaims = function (claims, nowMs) {
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var days = Number(Auth.SESSION_DAYS) > 0 ? Number(Auth.SESSION_DAYS) : 7;
    return {
      sub: String(claims.sub || claims.email || ''),
      email: String(claims.email || ''),
      name: String(claims.name || claims.email || ''),
      picture: String(claims.picture || ''),
      issuedAt: now,
      expiresAt: now + days * 24 * 60 * 60 * 1000
    };
  };

  /**
   * @param {object} data sessão guardada
   * @param {number} [nowMs]
   * @returns {boolean} true se a sessão tem usuário e ainda está na validade
   */
  Auth.isSessionValid = function (data, nowMs) {
    if (!data || typeof data !== 'object') { return false; }
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    return !!data.email && !!data.sub
      && typeof data.expiresAt === 'number' && data.expiresAt > now;
  };

  function clearStoredSession() {
    var store = storage();
    if (!store) { return; }
    try { store.removeItem(STORAGE_KEY); } catch (e) { /* perfil sem acesso */ }
  }

  /** Sessão ativa (memória → localStorage), descartando a vencida. */
  function activeSession() {
    if (!sessionLoaded) { restoreSession(); }
    if (session && !Auth.isSessionValid(session, Date.now())) {
      session = null;
      clearStoredSession();
    }
    return session;
  }

  /** Relê `localStorage['dweb.auth.v1']` (chamado em `Auth.init`). */
  function restoreSession() {
    sessionLoaded = true;
    session = null;
    var store = storage();
    if (!store) { return null; }
    try {
      var raw = store.getItem(STORAGE_KEY);
      if (!raw) { return null; }
      var data = JSON.parse(raw);
      if (Auth.isSessionValid(data, Date.now())) { session = data; }
      else { store.removeItem(STORAGE_KEY); }
    } catch (e) {
      session = null;
    }
    return session;
  }

  /** @returns {object|null} usuário logado ({ sub, email, name, picture, ... }) */
  Auth.session = function () { return activeSession(); };

  /* ------------------------------------------------------------------ */
  /* Estado do portão                                                  */
  /* ------------------------------------------------------------------ */

  /** true quando há um Client ID de verdade em `Auth.CLIENT_ID`. */
  Auth.isConfigured = function () {
    var id = String(Auth.CLIENT_ID || '').trim();
    if (!id || id.indexOf('COLE_AQUI') === 0) { return false; }
    return /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(id);
  };

  /** true quando o login pode rodar: Client ID configurado e página em http(s). */
  Auth.isSupported = function () {
    if (!Auth.isConfigured()) { return false; }
    var protocol = '';
    try { protocol = String(global.location.protocol || ''); } catch (e) { protocol = ''; }
    return protocol === 'http:' || protocol === 'https:';
  };

  /**
   * true enquanto o editor deve ficar bloqueado. Em `file://` ou sem Client ID
   * (login desligado) nunca bloqueia; com login ligado exige sessão válida.
   */
  Auth.isLocked = function () {
    if (!Auth.isSupported()) { return false; }
    return !Auth.isSessionValid(activeSession(), Date.now());
  };

  /** Observador de mudanças de sessão (login/expiração/saída). */
  Auth.onChange = function (fn) {
    if (typeof fn === 'function') { listeners.push(fn); }
    return Auth;
  };

  function notify() {
    var user = activeSession();
    listeners.forEach(function (fn) {
      try { fn(user); } catch (e) { /* observador isolado */ }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Interface (overlay de login + chip do usuário na topbar)            */
  /* ------------------------------------------------------------------ */

  function setMessage(text, isError) {
    var node = $('auth-message');
    if (!node) { return; }
    node.hidden = !text;
    node.textContent = text || '';
    if (node.classList) { node.classList.toggle('err', !!isError); }
  }

  /** Reflete o estado do login no overlay, no chip da topbar e no body. */
  function syncUi() {
    var d = doc();
    if (!d) { return; }

    var locked = Auth.isLocked();
    var overlay = $('auth-overlay');
    if (overlay) { overlay.hidden = !locked; }
    if (d.body && d.body.classList) { d.body.classList.toggle('auth-locked', locked); }

    var user = activeSession();
    var chip = $('tb-user');
    if (chip) { chip.hidden = !(Auth.isSupported() && !!user && !locked); }

    var nameNode = $('auth-user-name');
    if (nameNode) { nameNode.textContent = user ? String(user.name || user.email || '') : ''; }

    var avatar = $('auth-user-avatar');
    if (avatar) {
      if (user && user.picture && !locked) {
        avatar.src = user.picture;
        avatar.hidden = false;
      } else {
        avatar.removeAttribute('src');
        avatar.hidden = true;
      }
    }
  }

  function bindUi() {
    if (uiBound || !doc()) { return; }
    uiBound = true;

    var out = $('btn-auth-signout');
    if (out) { out.addEventListener('click', function () { Auth.signOut(); }); }

    var retry = $('btn-auth-retry');
    if (retry) { retry.addEventListener('click', function () { retryGis(); }); }
  }

  /* ------------------------------------------------------------------ */
  /* Google Identity Services                                           */
  /* ------------------------------------------------------------------ */

  function gisAvailable() {
    return !!(global.google && global.google.accounts && global.google.accounts.id);
  }

  function clearGisTimer() {
    if (gisTimer) { global.clearTimeout(gisTimer); gisTimer = null; }
  }

  /** Carrega `accounts.google.com/gsi/client` uma única vez. */
  function loadGis() {
    var d = doc();
    if (!d) { return; }
    if (gisAvailable()) { onGisLoad(); return; }
    if (gisScript) { return; }

    setMessage(null);

    gisScript = d.createElement('script');
    gisScript.id = 'gsi-client';
    gisScript.src = GIS_SRC;
    gisScript.async = true;
    gisScript.defer = true;
    gisScript.addEventListener('load', onGisLoad);
    gisScript.addEventListener('error', function () { onGisError(); });
    (d.head || d.body).appendChild(gisScript);

    gisTimer = global.setTimeout(function () {
      gisTimer = null;
      if (!gisAvailable()) { onGisError(); }
    }, GIS_TIMEOUT_MS);
  }

  function onGisLoad() {
    clearGisTimer();
    if (!gisAvailable()) { onGisError(); return; }

    try {
      var options = {
        client_id: Auth.CLIENT_ID,
        callback: onCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: 'popup',
        context: 'signin',
        itp_support: true
      };
      var domain = String(Auth.HOSTED_DOMAIN || '').trim();
      if (domain) { options.hosted_domain = domain; }

      global.google.accounts.id.initialize(options);
      gisReady = true;
      renderGisButton();
    } catch (err) {
      onGisError();
    }
  }

  function renderGisButton() {
    var slot = $('auth-slot');
    if (!slot || !gisAvailable() || !gisReady) { return; }

    slot.innerHTML = '';
    var width = Math.max(240, Math.min(300, Math.round(slot.clientWidth) || 280));
    global.google.accounts.id.renderButton(slot, {
      type: 'standard',
      theme: 'filled_black',
      size: 'large',
      text: 'signin_with',
      shape: 'pill',
      logo_alignment: 'left',
      width: width
    });
    setMessage(null);
  }

  function onGisError() {
    clearGisTimer();
    gisScript = null;
    gisReady = false;
    setMessage(tr('Não foi possível carregar o login do Google. Verifique a conexão e tente novamente.'), true);
    var retry = $('btn-auth-retry');
    if (retry) { retry.hidden = false; }
  }

  /** Coloca o aviso de carregamento dentro do espaço do botão do Google. */
  function setSlotBusy() {
    var slot = $('auth-slot');
    if (!slot) { return; }
    slot.innerHTML = '<span class="auth-busy">' + tr('Conectando ao Google…') + '</span>';
  }

  /** Remove o script que falhou e tenta carregar o GSI de novo. */
  function retryGis() {
    var d = doc();
    var old = d ? d.getElementById('gsi-client') : null;
    if (old && old.parentNode) { old.parentNode.removeChild(old); }
    gisScript = null;
    gisReady = false;
    var retry = $('btn-auth-retry');
    if (retry) { retry.hidden = true; }
    setSlotBusy();
    loadGis();
  }

  /** Retorno do Google Identity Services com o ID token (JWT). */
  function onCredential(response) {
    var claims = Auth.decodeJwtPayload(response && response.credential);
    var verdict = Auth.validateClaims(claims, Date.now());

    if (!verdict.ok) {
      var text = REASON_TEXT[verdict.reason] || 'Não foi possível concluir o login com o Google.';
      setMessage(tr(text, { domain: Auth.HOSTED_DOMAIN }), true);
      return;
    }

    session = Auth.sessionFromClaims(claims, Date.now());
    sessionLoaded = true;
    var store = storage();
    if (store) {
      try { store.setItem(STORAGE_KEY, JSON.stringify(session)); } catch (e) { /* cota/privado */ }
    }

    setMessage(null);
    syncUi();
    notify();
  }

  /* ------------------------------------------------------------------ */
  /* API principal                                                      */
  /* ------------------------------------------------------------------ */

  /**
   * Liga o portão de login. Chamado em `App.init()` (js/app.js).
   * @returns {boolean} true se o editor ficou bloqueado esperando o login
   */
  Auth.init = function () {
    restoreSession();
    if (!Auth.isSupported()) {
      // login desligado (file:// ou Client ID de exemplo): o app abre direto
      syncUi();
      notify();
      return false;
    }

    bindUi();
    syncUi();
    notify();
    if (!Auth.isLocked()) { return false; }

    setSlotBusy();
    loadGis();
    return true;
  };

  /** Sai da conta: apaga a sessão e volta para a tela de login. */
  Auth.signOut = function () {
    session = null;
    sessionLoaded = true;
    clearStoredSession();

    if (gisReady && gisAvailable()) {
      try { global.google.accounts.id.disableAutoSelect(); } catch (e) { /* ignorado */ }
      try { global.google.accounts.id.cancel(); } catch (e) { /* ignorado */ }
    }

    syncUi();
    if (Auth.isLocked()) {
      if (gisReady) { renderGisButton(); } else { setSlotBusy(); loadGis(); }
    }
    notify();
  };

  Dweb.Auth = Auth;

})(window);

