/* =====================================================================
 * 3Dweb — teste de integração em navegador real (sem dependências).
 * Abre o Edge/Chrome em headless (WebGL por software) via CDP e valida:
 * carga do app, lista de sólidos da coluna direita, importação STL (e de
 * modelos 3DS/OBJ/3MF pelo menu principal), cores
 * por vista, cores de malha, modos de exibição, seleção/arraste,
 * transformação numérica (posição, rotação e escala), ferramenta do mouse
 * (mover / rotacionar / escalar), duplicar/excluir, exportação
 * STL, maximizar vista, luzes spot (origem/destino, direção, sentido, cor,
 * sombras e pontas arrastáveis no painel Modificar), desfazer/refazer,
 * persistência e console limpo.
 *
 * Uso: node tests/browser-test.js      (Node >= 22, navegador Chromium)
 * ===================================================================== */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const lib = require('./cdp-lib');
const { read3DSExport, all3DS, child3DS, named3DS, flat3DS } = require('./3ds-inspect');

const OUT_DIR = path.join(__dirname, 'out');
const DOWNLOAD_DIR = path.join(os.tmpdir(), 'dweb-downloads');
const FIXTURE = path.join(os.tmpdir(), 'dweb-piramide.stl');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.rmSync(DOWNLOAD_DIR, { recursive: true, force: true });
fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

/* STL ASCII de fixture: pirâmide de 4 faces (usada no teste de importação) */
fs.writeFileSync(FIXTURE, [
  'solid Piramide',
  'facet normal 0 0 -1',
  ' outer loop',
  '  vertex -10 0 -10',
  '  vertex 10 0 -10',
  '  vertex 0 18 0',
  ' endloop',
  'endfacet',
  'facet normal 0 -1 0',
  ' outer loop',
  '  vertex -10 0 -10',
  '  vertex 0 18 0',
  '  vertex 0 0 10',
  ' endloop',
  'endfacet',
  'facet normal 1 1 0',
  ' outer loop',
  '  vertex 10 0 -10',
  '  vertex 0 0 10',
  '  vertex 0 18 0',
  ' endloop',
  'endfacet',
  'facet normal -1 0 0',
  ' outer loop',
  '  vertex -10 0 -10',
  '  vertex 0 0 10',
  '  vertex 10 0 -10',
  ' endloop',
  'endfacet',
  'endsolid Piramide'
].join('\r\n'), 'utf8');

/* Fixture OBJ: tetraedro de 4 faces (usada em [12g]) */
const OBJ_FIXTURE = [
  '# tetra de teste',
  'o TetraOBJ',
  'v 0 0 0',
  'v 10 0 0',
  'v 0 10 0',
  'v 0 0 10',
  'f 1 3 2',
  'f 1 2 4',
  'f 2 3 4',
  'f 3 1 4'
].join('\n');

/* Fixture 3DS: objeto "Tetra3DS" (tetraedro, matriz com translação 1,2,3) */
function make3DSFixture() {
  const chunk = (id, payload) => {
    const pad = payload.length % 2;
    const out = Buffer.alloc(6 + payload.length + pad);
    out.writeUInt16LE(id, 0);
    out.writeUInt32LE(6 + payload.length + pad, 2);
    payload.copy(out, 6);
    return out;
  };
  const f32 = (values) => {
    const b = Buffer.alloc(values.length * 4);
    values.forEach((v, i) => b.writeFloatLE(v, i * 4));
    return b;
  };
  const verts = [[0, 0, 0], [20, 0, 0], [0, 20, 0], [0, 0, 20]];
  const faces = [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]];

  const points = Buffer.alloc(2 + verts.length * 12);
  points.writeUInt16LE(verts.length, 0);
  verts.forEach((v, i) => {
    points.writeFloatLE(v[0], 2 + i * 12);
    points.writeFloatLE(v[1], 2 + i * 12 + 4);
    points.writeFloatLE(v[2], 2 + i * 12 + 8);
  });

  const faceBuf = Buffer.alloc(2 + faces.length * 8);
  faceBuf.writeUInt16LE(faces.length, 0);
  faces.forEach((f, i) => {
    faceBuf.writeUInt16LE(f[0], 2 + i * 8);
    faceBuf.writeUInt16LE(f[1], 2 + i * 8 + 2);
    faceBuf.writeUInt16LE(f[2], 2 + i * 8 + 4);
    faceBuf.writeUInt16LE(0, 2 + i * 8 + 6);
  });

  const matrix = chunk(0x4160, f32([1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3]));
  const trimesh = chunk(0x4100,
    Buffer.concat([matrix, chunk(0x4110, points), chunk(0x4120, faceBuf)]));

  const name = Buffer.from('Tetra3DS\0', 'ascii');
  const pad = name.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0);
  const object = chunk(0x4000, Buffer.concat([name, pad, trimesh]));
  const edit = chunk(0x3D3D, object);
  return chunk(0x4D4D, edit);
}

/* Fixture 3MF: pacote ZIP (deflate) com "Tetra3MF" deslocado em X por 5 */
function crc32Fixture(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    let c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZipFixture(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  entries.forEach((item) => {
    const name = Buffer.from(item.name, 'utf8');
    const data = Buffer.from(item.data, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = crc32Fixture(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    locals.push(local, comp);
    centrals.push(central);
    offset += local.length + comp.length;
  });
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat(locals.concat([cd, eocd]));
}

/** Lê um ZIP stored (método 0) gerado pelo exportador 3MF do 3Dweb. */
function readStoredZip(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = {};
  let p = 0;
  while (p + 30 <= bytes.length && view.getUint32(p, true) === 0x04034b50) {
    const method = view.getUint16(p + 8, true);
    const size = view.getUint32(p + 18, true);
    const nameLen = view.getUint16(p + 26, true);
    const extraLen = view.getUint16(p + 28, true);
    const name = bytes.slice(p + 30, p + 30 + nameLen).toString('utf8');
    const start = p + 30 + nameLen + extraLen;
    if (method !== 0) { throw new Error('entrada 3MF nao stored: ' + name); }
    entries[name] = bytes.slice(start, start + size).toString('utf8');
    p = start + size;
  }
  return entries;
}

function make3MFFixture() {
  const verts = [[0, 0, 0], [20, 0, 0], [0, 10, 0], [0, 0, 30]];
  const faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
  const model = '<?xml version="1.0" encoding="UTF-8"?>'
    + '<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
    + '<resources><object id="1" name="Tetra3MF" type="model"><mesh><vertices>'
    + verts.map((v) => '<vertex x="' + v[0] + '" y="' + v[1] + '" z="' + v[2] + '"/>').join('')
    + '</vertices><triangles>'
    + faces.map((f) => '<triangle v1="' + f[0] + '" v2="' + f[1] + '" v3="' + f[2] + '"/>').join('')
    + '</triangles></mesh></object></resources>'
    + '<build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 5 0 0"/></build></model>';
  return makeZipFixture([
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
    },
    {
      name: '_rels/.rels',
      data: '<?xml version="1.0"?>'
        + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Target="/3D/3dmodel.model" Id="rel0" '
        + 'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>'
        + '</Relationships>'
    },
    { name: '3D/3dmodel.model', data: model }
  ]);
}

let fails = 0;
function check(label, cond, extra) {
  if (cond) { console.log('  OK   ' + label); }
  else { fails++; console.log('  FAIL ' + label + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}

/** Compara vetores com tolerância. */
function sameVec(a, b, eps) {
  if (!a || !b || a.length !== b.length) { return false; }
  return a.every((v, i) => Math.abs(v - b[i]) <= eps);
}

/**
 * Rotação relativa entre dois quaternions [x,y,z,w]: ângulo (graus) e eixo
 * unitário. Independe da rotação que o sólido já tinha antes do arraste.
 */
function quatDelta(before, after) {
  const aw = after[3], ax = after[0], ay = after[1], az = after[2];
  const bw = before[3], bx = before[0], by = before[1], bz = before[2];

  // q_delta = q_after * conj(q_before)
  let dw = aw * bw + ax * bx + ay * by + az * bz;
  let dx = -aw * bx + ax * bw - ay * bz + az * by;
  let dy = -aw * by + ax * bz + ay * bw - az * bx;
  let dz = -aw * bz - ax * by + ay * bx + az * bw;

  if (dw < 0) { dw = -dw; dx = -dx; dy = -dy; dz = -dz; }
  dw = Math.min(1, Math.max(-1, dw));

  const angle = 2 * Math.acos(dw) * 180 / Math.PI;
  const sin = Math.sqrt(Math.max(1 - dw * dw, 0));
  const axis = sin < 1e-6 ? [0, 0, 0] : [dx / sin, dy / sin, dz / sin];
  return { angle: angle, axis: axis };
}

/** Gira o vetor `v` pelo quaternion [x,y,z,w] (q * v * q⁻¹). */
function rotateVecByQuat(q, v) {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const tx = 2 * (qy * v[2] - qz * v[1]);
  const ty = 2 * (qz * v[0] - qx * v[2]);
  const tz = 2 * (qx * v[1] - qy * v[0]);
  return [
    v[0] + qw * tx + (qy * tz - qz * ty),
    v[1] + qw * ty + (qz * tx - qx * tz),
    v[2] + qw * tz + (qx * ty - qy * tx)
  ];
}

/** Produto escalar absoluto entre vetores unitários (eixo ±). */
function axisDot(a, b) {
  if (!a || !b) { return 0; }
  return Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
}

(async () => {
  const child = lib.spawnEdge();
  let cdp = null;

  try {
    await lib.waitForDebugger(lib.PORT, 25000);

    // o target "page" pode demorar a aparecer (perfil novo / diálogo do Edge):
    // espera e prefere o about:blank criado pela linha de comando
    let page = null;
    for (let i = 0; i < 40 && !page; i++) {
      let targets = [];
      try {
        targets = await lib.httpJson('http://127.0.0.1:' + lib.PORT + '/json/list');
      } catch (e) { /* ainda subindo */ }
      const pages = targets.filter((t) => t.type === 'page');
      page = pages.filter((t) => /^about:blank/.test(t.url || ''))[0] || pages[0] || null;
      if (!page) { await lib.sleep(250); }
    }
    if (!page) { throw new Error('Nenhum target "page" no Edge'); }

    cdp = await lib.connect(page.webSocketDebuggerUrl);

    const problems = [];
    cdp.send('Runtime.enable');
    cdp.send('Page.enable');
    cdp.send('Log.enable');
    cdp.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails || {};
      problems.push('[exception] ' + (d.exception && d.exception.description ? d.exception.description : d.text));
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error' || p.type === 'warning') {
        problems.push('[' + p.type + '] ' + (p.args || []).map((a) => a.value || a.description || a.type).join(' '));
      }
    });
    cdp.on('Log.entryAdded', (p) => {
      if (p.entry && (p.entry.level === 'error' || p.entry.level === 'warning')) {
        problems.push('[log:' + p.entry.level + '] ' + p.entry.text + ' @ ' + (p.entry.url || '?') + ':' + (p.entry.lineNumber || 0));
      }
    });

    async function evaluate(expression) {
      const r = await cdp.send('Runtime.evaluate', {
        expression: expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (r.exceptionDetails) {
        const d = r.exceptionDetails;
        throw new Error('JS: ' + (d.exception && d.exception.description ? d.exception.description : d.text));
      }
      return r.result.value;
    }

    async function screenshot(name) {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(shot.data, 'base64'));
    }

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1400, height: 900, deviceScaleFactor: 1, mobile: false
    });
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOAD_DIR });

    console.log('\n[1] Carregando a aplicacao');
    const VERSION = '2.3';
    const versionSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'version.js'), 'utf8');
    const pkgJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    check('js/version.js define Dweb.VERSION = 2.3',
      new RegExp("Dweb\\.VERSION\\s*=\\s*'" + VERSION.replace(/\./g, '\\.') + "'").test(versionSrc));
    check('package.json acompanha a versao (2.3.0)',
      pkgJson.version === VERSION + '.0', pkgJson.version);

    // estado inicial deterministico: o perfil do navegador pode guardar
    // configuracoes de uma execucao anterior (idioma, aparencia, snap...),
    // entao a chave de settings e limpa antes de validar a interface
    await cdp.send('Page.navigate', { url: lib.TARGET_URL });
    await lib.sleep(800);
    await evaluate(`(function(){
      try { window.localStorage.removeItem('dweb.settings.v1'); } catch (e) { /* perfil sem acesso */ }
      return true;
    })()`);

    console.log('\n[1s] Splash de abertura (nome + versao)');
    await cdp.send('Page.navigate', { url: lib.TARGET_URL });

    // espera o boot e lê o splash no mesmo evaluate (o splash só é "aberto"
    // depois de beginSplash; medir na mesma chamada evita a corrida com o timer)
    let splash = null;
    for (let i = 0; i < 120 && !splash; i++) {
      await lib.sleep(50);
      splash = await evaluate(`(function(){
        var App = window.Dweb && window.Dweb.App;
        if (!App || !App.isSplashOpen || !App.isSplashOpen()) { return null; }
        var s = document.getElementById('splash');
        if (!s) { return null; }
        var style = getComputedStyle(s);
        var rect = s.getBoundingClientRect();
        var center = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
        return {
          dwebVersion: window.Dweb.VERSION,
          visible: !s.hidden && style.display !== 'none' && style.visibility !== 'hidden',
          zIndex: Number(style.zIndex),
          covers: rect.width >= window.innerWidth - 1 && rect.height >= window.innerHeight - 1,
          onTop: !!center && (center === s || s.contains(center)),
          hit: center ? (center.id || center.className || center.tagName) : null,
          logo: s.querySelector('.splash-logo').textContent.replace(/\\s+/g, ''),
          version: document.getElementById('splash-version').textContent.trim(),
          text: s.textContent.replace(/\\s+/g, ' ').trim(),
          count: document.querySelectorAll('#splash').length
        };
      })()`);
    }
    await screenshot('shot-0-splash.png');

    check('splash aparece no carregamento cobrindo a tela',
      !!splash && splash.visible === true && splash.covers === true && splash.count === 1, splash);
    check('splash fica acima de todos os paineis (inclusive do toast)',
      !!splash && splash.zIndex >= 100 && splash.onTop === true,
      splash && { zIndex: splash.zIndex, onTop: splash.onTop, hit: splash.hit });
    check('versao do splash vem de Dweb.VERSION',
      !!splash && splash.dwebVersion === VERSION && splash.version === VERSION,
      splash && [splash.dwebVersion, splash.version]);
    check('splash mostra o nome 3Dweb',
      !!splash && splash.logo === '3Dweb', splash && splash.logo);
    check('splash mostra a versao 2.3',
      !!splash && splash.version === VERSION && /vers(ã|a)o 2\.3/.test(splash.text),
      splash && splash.text);

    // fecha sozinho depois do boot (hold + fade)
    let splashClosed = false;
    for (let i = 0; i < 70 && !splashClosed; i++) {
      await lib.sleep(100);
      splashClosed = await evaluate(`(function(){
        var s = document.getElementById('splash');
        return !!s && s.hidden === true && !s.classList.contains('is-leaving');
      })()`);
    }

    const splashGone = await evaluate(`(function(){
      var s = document.getElementById('splash');
      var point = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      return {
        hidden: s.hidden,
        display: getComputedStyle(s).display,
        open: window.Dweb.App.isSplashOpen(),
        blocks: s.contains(point),
        dismissAgain: window.Dweb.App.dismissSplash()
      };
    })()`);
    check('splash some sozinho depois do boot',
      splashClosed === true && splashGone.hidden === true && splashGone.open === false, splashGone);
    check('splash fechado nao bloqueia a interface',
      splashGone.display === 'none' && splashGone.blocks === false, splashGone);
    check('dismissSplash e idempotente com o splash fechado',
      splashGone.dismissAgain === false, splashGone.dismissAgain);

    // segundo carregamento: clique/tecla dispensa o splash antes do tempo
    await cdp.send('Page.navigate', { url: lib.TARGET_URL });
    let splashOpen = false;
    for (let i = 0; i < 60 && !splashOpen; i++) {
      await lib.sleep(100);
      splashOpen = await evaluate(`!!(window.Dweb && window.Dweb.App && window.Dweb.App.isSplashOpen && window.Dweb.App.isSplashOpen())`);
    }

    const splashSkipped = await evaluate(`(function(){
      var s = document.getElementById('splash');
      s.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      return {
        leaving: s.classList.contains('is-leaving'),
        hidden: s.hidden,
        open: window.Dweb.App.isSplashOpen()
      };
    })()`);
    await lib.sleep(800);
    const splashSkippedDone = await evaluate(`(function(){
      var s = document.getElementById('splash');
      return { hidden: s.hidden, leaving: s.classList.contains('is-leaving') };
    })()`);

    check('clique/tecla dispensa o splash antes do tempo',
      splashOpen === true && splashSkipped.leaving === true && splashSkipped.hidden === false
      && splashSkipped.open === false, { splashOpen: splashOpen, splashSkipped: splashSkipped });
    check('splash dispensado termina com fade e hidden',
      splashSkippedDone.hidden === true && splashSkippedDone.leaving === false, splashSkippedDone);

    await lib.sleep(500);

    const boot = await evaluate(`(function(){
      var canvas = document.getElementById('gl');
      return {
        hasDweb: typeof window.Dweb === 'object',
        hasApp: typeof window.Dweb.App === 'object',
        version: window.Dweb.VERSION,
        splashVersion: document.getElementById('splash-version').textContent.trim(),
        splashHidden: document.getElementById('splash').hidden,
        status: document.getElementById('status-msg').textContent,
        solids: window.Dweb.Store.solids.length,
        names: window.Dweb.Store.solids.map(function(s){ return s.name; }),
        first: window.Dweb.Store.solids[0] ? {
          color: window.Dweb.Store.solids[0].color,
          materialId: window.Dweb.Store.solids[0].materialId,
          kind: window.Dweb.Store.solids[0].primitive ? window.Dweb.Store.solids[0].primitive.kind : null,
          meshColor: '#' + window.Dweb.Store.solids[0].mesh.material.color.getHexString()
        } : null,
        stats: document.getElementById('status-stats').textContent,
        rows: document.querySelectorAll('.obj-row').length,
        canvas: [canvas.width, canvas.height],
        colorsHidden: document.getElementById('panel-colors').hidden,
        menuHidden: document.getElementById('menu-dropdown').hidden,
        propsVisible: !document.getElementById('panel-props').hidden,
        propsBadge: document.getElementById('obj-badge').textContent,
        dims: document.getElementById('obj-dims').textContent
      };
    })()`);

    check('namespace Dweb carregado', boot.hasDweb && boot.hasApp);
    check('versao 2.3 exposta em Dweb.VERSION', boot.version === VERSION, boot.version);
    check('splash fechado depois do boot e com a versao preenchida',
      boot.splashHidden === true && boot.splashVersion === VERSION,
      [boot.splashHidden, boot.splashVersion]);
    check('sem erro de inicializacao', boot.status.indexOf('Erro') === -1, boot.status);
    check('plano de exemplo criado como objeto default',
      boot.solids === 1 && /Plano/.test(boot.names[0] || '')
      && boot.first && boot.first.kind === 'plane', [boot.names, boot.first]);
    check('plano default tem cor cinza (#b7c2d2, material gray)',
      boot.first && boot.first.color === '#b7c2d2' && boot.first.meshColor === '#b7c2d2'
      && boot.first.materialId === 'gray', boot.first);
    check('lista com 1 linha', boot.rows === 1, boot.rows);
    check('status com contagem de triangulos', /48/.test(boot.stats), boot.stats);
    check('canvas dimensionado', boot.canvas[0] > 600 && boot.canvas[1] > 400, boot.canvas);
    check('configuracao de cores nao fica exposta',
      boot.colorsHidden === true && boot.menuHidden === true, boot);
    check('propriedades aparecem com o solido selecionado',
      boot.propsVisible === true && /Plano/.test(boot.propsBadge), boot.propsBadge);
    check('plano de exemplo com escala 2 e 0,05 de espessura (40 x 0,05 x 40)',
      /40\s*[×x]\s*0,05\s*[×x]\s*40/.test(boot.dims), boot.dims);

    console.log('\n[1t] Login Google: portao desligado em file:// (Client ID de exemplo)');
    const authState = await evaluate(`(function(){
      var Auth = window.Dweb.Auth;
      var overlay = document.getElementById('auth-overlay');
      var center = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      return {
        hasModule: !!Auth,
        configured: Auth ? Auth.isConfigured() : null,
        supported: Auth ? Auth.isSupported() : null,
        locked: Auth ? Auth.isLocked() : null,
        session: Auth ? !!Auth.session() : null,
        overlayHidden: !!overlay && overlay.hidden === true,
        overlayOnTop: !!center && !!overlay && (center === overlay || overlay.contains(center)),
        chipHidden: document.getElementById('tb-user').hidden === true,
        gisScript: !!document.getElementById('gsi-client'),
        cssZ: overlay ? Number(getComputedStyle(overlay).zIndex) : null,
        slot: !!document.getElementById('auth-slot'),
        signout: !!document.getElementById('btn-auth-signout'),
        html: overlay ? overlay.textContent.replace(/\\s+/g, ' ').trim().slice(0, 90) : ''
      };
    })()`);
    check('modulo Dweb.Auth carregado com o login desligado (Client ID de exemplo)',
      authState.hasModule === true && authState.configured === false
      && authState.supported === false, authState);
    check('em file:// o editor nao fica bloqueado e o overlay segue escondido',
      authState.locked === false && authState.session === false
      && authState.overlayHidden === true && authState.overlayOnTop === false, authState);
    check('nenhum script do Google e carregado sem login configurado',
      authState.gisScript === false, authState);
    check('overlay de login pronto no HTML (slot, botao Sair) e acima dos dialogos',
      authState.slot === true && authState.signout === true && authState.cssZ === 90
      && authState.html.indexOf('Entre para usar o 3Dweb') >= 0, authState);
    check('chip do usuario escondido sem sessao', authState.chipHidden === true, authState);

    await screenshot('shot-1-inicial.png');

    console.log('\n[1a] Fontes locais (Space Grotesk na interface, Monofett na marca)');
    const fontState = await evaluate(`(function(){
      return document.fonts.ready.then(function(){
        var faces = [];
        document.fonts.forEach(function (f) {
          faces.push({ family: f.family, weight: f.weight, status: f.status });
        });
        function widthOf(font, text) {
          var probe = document.createElement('span');
          probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;' +
            'font:' + font;
          probe.textContent = text;
          document.body.appendChild(probe);
          var width = probe.getBoundingClientRect().width;
          document.body.removeChild(probe);
          return width;
        }
        return {
          bodyFamily: getComputedStyle(document.body).fontFamily,
          panelFamily: getComputedStyle(document.querySelector('.acc-title')).fontFamily,
          brandFamily: getComputedStyle(document.querySelector('.brand')).fontFamily,
          brandSmallFamily: getComputedStyle(document.querySelector('.brand small')).fontFamily,
          splashFamily: getComputedStyle(document.querySelector('.splash-logo')).fontFamily,
          loadedUi: document.fonts.check('400 13px "Space Grotesk"'),
          loadedBrand: document.fonts.check('400 24px "Monofett"'),
          faces: faces,
          probeWidth: widthOf('400 13px "Space Grotesk"', 'Sólidos — 1.600 triângulos'),
          brandWidth: widthOf('400 56px "Monofett"', '3Dweb')
        };
      });
    })()`);
    check('body usa Space Grotesk na interface',
      /^\s*"?Space Grotesk"?/.test(fontState.bodyFamily), fontState.bodyFamily);
    check('sidebar herda Space Grotesk', /Space Grotesk/.test(fontState.panelFamily),
      fontState.panelFamily);
    check('marca 3Dweb usa Monofett no splash e na topbar',
      /^\s*"?Monofett"?/.test(fontState.brandFamily) &&
      /^\s*"?Monofett"?/.test(fontState.splashFamily),
      [fontState.brandFamily, fontState.splashFamily]);
    check('subtítulo da marca mantém Space Grotesk',
      /Space Grotesk/.test(fontState.brandSmallFamily), fontState.brandSmallFamily);
    check('woff2 embarcados carregados de fonts/ (Space Grotesk e Monofett)',
      fontState.loadedUi === true && fontState.loadedBrand === true &&
      fontState.faces.some((f) => /Space Grotesk/.test(f.family) && f.status === 'loaded') &&
      fontState.faces.some((f) => /Monofett/.test(f.family) && f.status === 'loaded'),
      fontState.faces);
    check('texto medido com as fontes reais',
      fontState.probeWidth > 120 && fontState.brandWidth > 100,
      [fontState.probeWidth, fontState.brandWidth]);

    console.log('\n[1b] Menu abre e fecha a configuracao de cores');
    const menuState = await evaluate(`(function(){
      var btn = document.getElementById('btn-menu');
      btn.click();
      var opened = {
        menu: !document.getElementById('menu-dropdown').hidden,
        aria: btn.getAttribute('aria-expanded')
      };
      document.querySelector('#menu-dropdown [data-menu="appearance"]').click();
      var panel = document.getElementById('panel-colors');
      var rect = panel.getBoundingClientRect();
      return {
        opened: opened,
        colorsVisible: !panel.hidden,
        menuClosed: document.getElementById('menu-dropdown').hidden,
        width: rect.width,
        insideTopbar: !!panel.closest('#topbar')
      };
    })()`);
    check('menu abre ao clicar', menuState.opened.menu === true && menuState.opened.aria === 'true', menuState.opened);
    check('item do menu abre o painel de cores',
      menuState.colorsVisible === true && menuState.menuClosed === true, menuState);
    check('painel de cores e um flyout da topbar',
      menuState.width > 200 && menuState.insideTopbar === true, menuState);
    await screenshot('shot-menu-cores.png');

    const escClosed = await evaluate(`(function(){
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return {
        colorsHidden: document.getElementById('panel-colors').hidden,
        stillSelected: !!window.Dweb.Store.getSelected()
      };
    })()`);
    check('Esc fecha o painel de cores', escClosed.colorsHidden === true, escClosed);
    check('Esc no painel nao desmarca o solido', escClosed.stillSelected === true, escClosed);

    const outsideClosed = await evaluate(`(function(){
      document.getElementById('btn-menu').click();
      document.querySelector('#menu-dropdown [data-menu="appearance"]').click();
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      return document.getElementById('panel-colors').hidden;
    })()`);
    check('clique fora fecha o painel de cores', outsideClosed === true, outsideClosed);

    const aboutState = await evaluate(`(function(){
      document.getElementById('btn-menu').click();
      document.querySelector('#menu-dropdown [data-menu="about"]').click();
      var toast = document.getElementById('toast');
      var info = {
        text: toast.textContent,
        shown: toast.classList.contains('show'),
        menuClosed: document.getElementById('menu-dropdown').hidden
      };
      toast.classList.remove('show'); // nao deixa o toast sair nos proximos screenshots
      return info;
    })()`);
    check('menu "Sobre" mostra o nome e a versao 2.3',
      aboutState.shown === true && /3Dweb v2\.3/.test(aboutState.text) && aboutState.menuClosed === true,
      aboutState);

    console.log('\n[1b2] Botoes de arquivo no menu (STL e 3MF)');
    const fileMenu = await evaluate(`(function(){
      var ids = ['btn-open', 'btn-save-bin', 'btn-save-ascii', 'btn-save-3mf', 'btn-load-3mf'];
      var out = {
        items: ids.map(function(id){
          var node = document.getElementById(id);
          return {
            id: id,
            exists: !!node,
            inMenu: !!(node && node.closest('#menu-dropdown')),
            inToolbarGroup: !!(node && node.closest('.tb-group')
              && !node.closest('#menu-dropdown')),
            text: node ? node.textContent.replace(/\\s+/g, ' ').trim() : null,
            menu: node ? node.getAttribute('data-menu') : null
          };
        }),
        oldStlGroupButtons: Array.prototype.slice.call(document.querySelectorAll('#topbar .btn'))
          .filter(function(b){
            return /Abrir STL|Salvar STL|STL ASCII/.test(b.textContent || '');
          }).map(function(b){ return b.id || b.textContent.trim(); }),
        input: null,
        open3mf: !!(window.Dweb.UI && window.Dweb.UI.open3MFImport),
        appLoad3mf: !!(window.Dweb.App && window.Dweb.App.load3MF),
        modelLoad3mf: !!(window.Dweb.ModelIO && window.Dweb.ModelIO.load3MF)
      };
      var inp = document.getElementById('three-mf-input');
      out.input = inp ? {
        accept: inp.getAttribute('accept'),
        multiple: inp.multiple,
        hidden: inp.hidden
      } : null;
      var clicked = null;
      var orig = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        clicked = this.id;
        return undefined;
      };
      document.getElementById('btn-menu').click();
      var loadItem = document.querySelector('#menu-dropdown [data-menu="load-3mf"]');
      if (loadItem) { loadItem.click(); }
      HTMLInputElement.prototype.click = orig;
      out.loadClick = clicked;
      out.menuClosed = document.getElementById('menu-dropdown').hidden;
      return out;
    })()`);
    check('STL/3MF saem da topbar e ficam no menu com os mesmos IDs',
      fileMenu.items.every(function(x){
        return x.exists && x.inMenu && !x.inToolbarGroup;
      }) && fileMenu.oldStlGroupButtons.length === 0,
      fileMenu.items);
    check('itens do menu cobrem Abrir/Salvar STL, STL ASCII, Salvar/Carregar 3MF',
      /Abrir STL/.test(fileMenu.items[0].text || '')
        && /Salvar STL/.test(fileMenu.items[1].text || '')
        && /STL ASCII/.test(fileMenu.items[2].text || '')
        && /Salvar 3MF/.test(fileMenu.items[3].text || '')
        && /Carregar 3MF/.test(fileMenu.items[4].text || ''),
      fileMenu.items);
    check('Carregar 3MF abre o seletor dedicado #three-mf-input',
      fileMenu.loadClick === 'three-mf-input' && fileMenu.menuClosed === true
        && fileMenu.input && /\.3mf/i.test(fileMenu.input.accept || '')
        && fileMenu.input.multiple === true && fileMenu.input.hidden === true
        && fileMenu.open3mf === true && fileMenu.appLoad3mf === true
        && fileMenu.modelLoad3mf === true,
      fileMenu);

    console.log('\n[1c] Tesselacao: slider de triangulos do solido');
    const tessStart = await evaluate(`(function(){
      var inp = document.getElementById('inp-obj-tris');
      var cube = window.Dweb.Store.getSelected();
      return {
        exists: !!inp,
        min: inp && inp.min, max: inp && inp.max, step: inp && inp.step,
        disabled: inp && inp.disabled,
        target: cube.primitive && cube.primitive.target,
        value: inp && inp.value,
        tris: cube.triangles,
        indexed: !!cube.mesh.geometry.index,
        out: document.getElementById('obj-tris').textContent
      };
    })()`);
    check('slider de triangulos presente (48..1600)', tessStart.exists === true
      && tessStart.min === '48' && tessStart.max === '1600' && tessStart.step === '1', tessStart);
    check('plano de exemplo com 48 triangulos', tessStart.tris === 48 && tessStart.target === 48, tessStart);
    check('slider habilitado para primitiva', tessStart.disabled === false, tessStart.disabled);
    check('slider inicia no alvo padrao', String(tessStart.value) === '48', tessStart.value);
    check('plano subdividido nao indexado', tessStart.indexed === false, tessStart.indexed);
    await screenshot('shot-tess-48.png');

    const tessChange = await evaluate(`(function(){
      var inp = document.getElementById('inp-obj-tris');
      var store = window.Dweb.Store;
      var cube = store.getSelected();
      var before = {
        pos: cube.mesh.position.toArray(),
        color: cube.color,
        displayColor: '#' + cube.mesh.material.color.getHexString(),
        name: cube.name, id: cube.id, geometry: cube.mesh.geometry.uuid
      };
      inp.value = '600';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      var after = store.getSelected();
      return {
        before: before,
        tris: after.triangles,
        target: after.primitive.target,
        sameSolid: after.id === before.id && after.name === before.name,
        newGeometry: after.mesh.geometry.uuid !== before.geometry,
        pos: after.mesh.position.toArray(),
        color: after.color,
        displayColor: '#' + after.mesh.material.color.getHexString(),
        selectionColor: store.SELECTION_COLOR,
        out: document.getElementById('obj-tris').textContent,
        slider: inp.value,
        edges: after.edges ? after.edges.geometry.attributes.position.count / 2 : null,
        highlight: !!after.highlight,
        highlightVisible: after.highlight ? after.highlight.visible : null,
        highlightColor: after.highlight ? '#' + after.highlight.material.color.getHexString() : null,
        stats: document.getElementById('status-stats').textContent
      };
    })()`);
    check('malha reconstruida com 600 triangulos', tessChange.tris === 600, tessChange.tris);
    check('alvo guardado no solido', tessChange.target === 600, tessChange.target);
    check('mesma geometria trocada (nova uuid)', tessChange.newGeometry === true, tessChange);
    check('mesmo solido (id/nome preservados)', tessChange.sameSolid === true, tessChange);
    check('posicao preservada', Math.abs(tessChange.pos[1] - tessChange.before.pos[1]) < 1e-6, tessChange.pos);
    check('cor real preservada', tessChange.color === tessChange.before.color, tessChange.color);
    check('solido selecionado mantem a cor do material', tessChange.displayColor === tessChange.color,
      tessChange.displayColor);
    check('painel mostra a nova contagem', /600/.test(tessChange.out), tessChange.out);
    check('status reflete a contagem', /600/.test(tessChange.stats), tessChange.stats);
    check('arestas recriadas', tessChange.edges > 0, tessChange.edges);
    check('realce recriado com contorno amarelo visivel',
      tessChange.highlight === true && tessChange.highlightVisible === true
        && tessChange.highlightColor === tessChange.selectionColor, tessChange);
    await screenshot('shot-tess-600.png');

    const tessClamp = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var inp = document.getElementById('inp-obj-tris');
      inp.value = '1600';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      var id = store.getSelected().id;
      var top = { target: store.getSelected().primitive.target,
                  tris: store.getSelected().triangles };
      store.setTriangles(id, 99999);
      var hi = { target: store.getSelected().primitive.target,
                 tris: store.getSelected().triangles };
      store.setTriangles(id, 1);
      var lo = { target: store.getSelected().primitive.target,
                 tris: store.getSelected().triangles };
      return { top: top, hi: hi, lo: lo };
    })()`);
    check('alvo 1600 chega perto do topo (1596 no plano)',
      tessClamp.top.target === 1600 && tessClamp.top.tris >= 1588 && tessClamp.top.tris <= 1600,
      tessClamp.top);
    check('acima do limite trava em 1600', tessClamp.hi.target === 1600, tessClamp.hi);
    check('abaixo do limite trava em 48',
      tessClamp.lo.target === 48 && tessClamp.lo.tris === 48, tessClamp.lo);

    const tessBack = await evaluate(`(function(){
      var store = window.Dweb.Store;
      store.setTriangles(store.getSelected().id, 600);
      var s = store.getSelected();
      return { tris: s.triangles, target: s.primitive.target,
               slider: document.getElementById('inp-obj-tris').value };
    })()`);
    check('slider sincronizado ao voltar para 600',
      tessBack.tris === 600 && String(tessBack.slider) === '600', tessBack);



    console.log('\n[1d] Sanfona da sidebar: OBJETOS (Criar / Modificar), LUZES, CAMERAS');
    const acc = await evaluate(`(function(){
      var outer = Array.prototype.slice.call(
        document.querySelectorAll('#sidebar-accordion > .acc-item'));
      var inner = Array.prototype.slice.call(
        document.querySelectorAll('#objects-accordion > .acc-item'));
      return {
        inSidebar: !!document.getElementById('sidebar-accordion').closest('#sidebar'),
        count: outer.length,
        titles: outer.map(function(i){ return i.querySelector('.acc-title').textContent.trim(); }),
        expanded: outer.map(function(i){
          return i.querySelector('.acc-toggle').getAttribute('aria-expanded'); }),
        openFlags: outer.map(function(i){ return i.getAttribute('data-open'); }),
        sameParent: outer.every(function(i){ return i.parentNode.id === 'sidebar-accordion'; }),
        innerCount: inner.length,
        innerTitles: inner.map(function(i){ return i.querySelector('.acc-title').textContent.trim(); }),
        innerExpanded: inner.map(function(i){
          return i.querySelector('.acc-toggle').getAttribute('aria-expanded'); }),
        innerOpenFlags: inner.map(function(i){ return i.getAttribute('data-open'); }),
        innerSameParent: inner.every(function(i){ return i.parentNode.id === 'objects-accordion'; }),
        innerInObjects: inner.every(function(i){ return !!i.closest('#panel-objects'); }),
        objectsBodyVisible: !document.getElementById('acc-objects-body').hidden,
        createBodyVisible: !document.getElementById('acc-create-body').hidden,
        modifyBodyVisible: !document.getElementById('acc-modify-body').hidden,
        lightsInSidebar: !!document.getElementById('panel-lights').closest('#sidebar'),
        camerasInSidebar: !!document.getElementById('panel-cameras').closest('#sidebar'),
        lightsBodyHidden: document.getElementById('acc-lights-body').hidden,
        camerasBodyHidden: document.getElementById('acc-cameras-body').hidden,
        menuLights: !!document.querySelector('#menu-dropdown [data-menu="spotlights"]'),
        menuCameras: !!document.querySelector('#menu-dropdown [data-menu="cameras"]')
      };
    })()`);
    check('sanfona com tres itens na coluna da direita: Objetos / Luzes / Cameras',
      acc.inSidebar === true && acc.count === 3 && acc.sameParent === true, acc);
    check('titulos na ordem OBJETOS / LUZES / CAMERAS',
      acc.titles.join('|') === 'Objetos|Luzes|C\u00e2meras', acc.titles);
    check('Objetos contem a sub-sanfona Criar / Modificar',
      acc.innerCount === 2 && acc.innerSameParent === true && acc.innerInObjects === true
        && acc.innerTitles.join('|') === 'Criar|Modificar', acc);
    check('Criar abre e Modificar fecha ao iniciar (Objetos aberto)',
      acc.objectsBodyVisible === true && acc.createBodyVisible === true
        && acc.modifyBodyVisible === false
        && acc.openFlags.join('|') === 'true|false|false'
        && acc.expanded.join('|') === 'true|false|false'
        && acc.innerOpenFlags.join('|') === 'true|false'
        && acc.innerExpanded.join('|') === 'true|false', acc);
    check('Luzes e Cameras ficam na sidebar e saem do menu principal',
      acc.lightsInSidebar === true && acc.camerasInSidebar === true
        && acc.lightsBodyHidden === true && acc.camerasBodyHidden === true
        && acc.menuLights === false && acc.menuCameras === false, acc);

    const accToggle = await evaluate(`(function(){
      var modify = document.getElementById('panel-modify');
      modify.querySelector('.acc-toggle').click();
      var outer = Array.prototype.slice.call(
        document.querySelectorAll('#sidebar-accordion > .acc-item'));
      var inner = Array.prototype.slice.call(
        document.querySelectorAll('#objects-accordion > .acc-item'));
      return {
        modifyOpen: modify.classList.contains('open'),
        outerOpenFlags: outer.map(function(i){ return i.getAttribute('data-open'); }),
        openFlags: inner.map(function(i){ return i.getAttribute('data-open'); }),
        expanded: inner.map(function(i){
          return i.querySelector('.acc-toggle').getAttribute('aria-expanded'); }),
        objectsBodyVisible: !document.getElementById('acc-objects-body').hidden,
        createBodyVisible: !document.getElementById('acc-create-body').hidden,
        modifyBodyVisible: !document.getElementById('acc-modify-body').hidden,
        tools: Array.prototype.slice.call(document.querySelectorAll('#obj-transform .tool-group h3'))
          .map(function(h){ return h.textContent.trim(); }),
        transformInsideModify: !!document.getElementById('obj-transform').closest('#acc-modify-body')
      };
    })()`);
    check('clicar em MODIFICAR abre a secao dentro de Objetos',
      accToggle.modifyOpen === true && accToggle.modifyBodyVisible === true
        && accToggle.objectsBodyVisible === true
        && accToggle.outerOpenFlags.join('|') === 'true|false|false', accToggle);
    check('abrir MODIFICAR fecha CRIAR (uma secao por vez)',
      accToggle.createBodyVisible === false && accToggle.openFlags.join('|') === 'false|true',
      accToggle.openFlags);
    check('aria-expanded acompanha a sanfona',
      accToggle.expanded.join('|') === 'false|true', accToggle.expanded);
    check('MODIFICAR lista a ferramenta do mouse, os tres grupos e Combinar solidos',
      accToggle.tools.join('|')
        === 'Ferramenta do mouse|Mover|Rotacionar|Mudar escala|Combinar s\u00f3lidos',
      accToggle.tools);
    check('ferramentas ficam dentro do painel MODIFICAR',
      accToggle.transformInsideModify === true, accToggle.transformInsideModify);
    await screenshot('shot-sanfona.png');

    const accClose = await evaluate(`(function(){
      document.querySelector('#panel-modify .acc-toggle').click();
      return {
        openFlags: Array.prototype.slice.call(
          document.querySelectorAll('#objects-accordion > .acc-item'))
          .map(function(i){ return i.getAttribute('data-open'); }),
        hidden: [
          document.getElementById('acc-create-body').hidden,
          document.getElementById('acc-modify-body').hidden
        ]
      };
    })()`);
    check('clicar de novo recolhe a secao',
      accClose.hidden.join('|') === 'true|true' && accClose.openFlags.join('|') === 'false|false',
      accClose);

    const accBack = await evaluate(`(function(){
      document.querySelector('#panel-create .acc-toggle').click();
      return {
        createBodyVisible: !document.getElementById('acc-create-body').hidden,
        modifyBodyVisible: !document.getElementById('acc-modify-body').hidden,
        shapes: document.querySelectorAll('#shape-list .shape-btn').length
      };
    })()`);
    check('voltar para CRIAR mantem a lista de solidos',
      accBack.createBodyVisible === true && accBack.modifyBodyVisible === false
        && accBack.shapes === 10, accBack);

    const accOuter = await evaluate(`(function(){
      document.querySelector('#panel-lights .acc-toggle').click();
      var lights = {
        openFlags: Array.prototype.slice.call(
          document.querySelectorAll('#sidebar-accordion > .acc-item'))
          .map(function(i){ return i.getAttribute('data-open'); }),
        lightsBodyVisible: !document.getElementById('acc-lights-body').hidden,
        objectsBodyHidden: document.getElementById('acc-objects-body').hidden,
        camerasBodyHidden: document.getElementById('acc-cameras-body').hidden
      };
      document.querySelector('#panel-cameras .acc-toggle').click();
      var cameras = {
        openFlags: Array.prototype.slice.call(
          document.querySelectorAll('#sidebar-accordion > .acc-item'))
          .map(function(i){ return i.getAttribute('data-open'); }),
        camerasBodyVisible: !document.getElementById('acc-cameras-body').hidden,
        lightsBodyHidden: document.getElementById('acc-lights-body').hidden
      };
      document.querySelector('#panel-objects .acc-toggle').click();
      var back = {
        openFlags: Array.prototype.slice.call(
          document.querySelectorAll('#sidebar-accordion > .acc-item'))
          .map(function(i){ return i.getAttribute('data-open'); }),
        objectsBodyVisible: !document.getElementById('acc-objects-body').hidden,
        createBodyVisible: !document.getElementById('acc-create-body').hidden
      };
      return { lights: lights, cameras: cameras, back: back };
    })()`);
    check('abrir LUZES fecha Objetos e CAMERAS fecha LUZES (uma secao externa por vez)',
      accOuter.lights.openFlags.join('|') === 'false|true|false'
        && accOuter.lights.lightsBodyVisible === true
        && accOuter.lights.objectsBodyHidden === true
        && accOuter.lights.camerasBodyHidden === true
        && accOuter.cameras.openFlags.join('|') === 'false|false|true'
        && accOuter.cameras.camerasBodyVisible === true
        && accOuter.cameras.lightsBodyHidden === true
        && accOuter.back.openFlags.join('|') === 'true|false|false'
        && accOuter.back.objectsBodyVisible === true
        && accOuter.back.createBodyVisible === true, accOuter);

    console.log('\n[1d2] Lista de solidos na coluna da direita');
    const shapes = await evaluate(`(function(){
      var panel = document.getElementById('panel-create');
      var btns = Array.prototype.slice.call(document.querySelectorAll('#shape-list .shape-btn'));
      return {
        inSidebar: !!panel && !!panel.closest('#sidebar'),
        visible: !!panel && !panel.hidden,
        labels: btns.map(function(b){ return b.textContent; }),
        kinds: btns.map(function(b){ return b.getAttribute('data-kind'); }),
        oldToolbarButtons: ['btn-add-box', 'btn-add-cylinder', 'btn-add-sphere']
          .filter(function(id){ return !!document.getElementById(id); })
      };
    })()`);
    check('painel "Criar solido" fica na coluna da direita',
      shapes.inSidebar === true && shapes.visible === true, shapes);
    check('10 solidos listados na ordem pedida',
      shapes.labels.join('|') === 'Plano|Cubo|Paralelepípedo|Prisma|Esfera|Cone|Hemisfério|Pirâmide|Cilindro|Toro',
      shapes.labels);
    check('topbar sem os botoes antigos de criar',
      shapes.oldToolbarButtons.length === 0, shapes.oldToolbarButtons);
    await screenshot('shot-criar-solidos.png');

    const created = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var btns = Array.prototype.slice.call(document.querySelectorAll('#shape-list .shape-btn'));
      var before = store.solids.length;
      var made = [];
      // cor padrao das malhas trocada de proposito: so o plano deve continuar cinza
      var prevMeshColor = store.settings.meshColor;
      store.settings.meshColor = '#3f6f9e';

      btns.forEach(function(b, i){
        b.click();
        var s = store.getSelected();
        var baseTris = s.triangles;
        var baseTarget = s.primitive.target;
        var tess = store.setTriangles(s.id, 600) ? store.getSolid(s.id).triangles : null;
        store.setTriangles(s.id, baseTarget);

        s.mesh.position.set(-36 + i * 12, 0, 28);
        store.touchTransform(s);

        made.push({
          id: s.id, name: s.name, kind: s.primitive.kind, target: baseTarget,
          tris: baseTris, retessellated: tess,
          materialId: s.materialId, color: s.color
        });
      });
      store.settings.meshColor = prevMeshColor;

      var rowsWhileFull = document.querySelectorAll('.obj-row').length;
      window.Dweb.App.frameAll();
      return { made: made, rowsWhileFull: rowsWhileFull, added: before + made.length };
    })()`);
    check('cada botao cria o solido certo',
      created.made.map(function(m){ return m.kind; }).join('|')
        === 'plane|box|parallelepiped|prism|sphere|cone|hemisphere|pyramid|cylinder|torus'
        && created.made.every(function(m){ return m.tris === m.target; }),
      created.made);
    check('plano criado pela lista e sempre cinza (mesmo com outra cor padrao)',
      created.made[0] && created.made[0].kind === 'plane'
      && created.made[0].materialId === 'gray' && created.made[0].color === '#b7c2d2'
      && created.made[1] && created.made[1].materialId === 'blue',
      created.made);
    check('lista acompanha a criacao (1 + 10 linhas)',
      created.rowsWhileFull === created.added, created.rowsWhileFull);
    check('re-tesselacao funciona em todos os solidos',
      created.made.every(function(m){ return Math.abs(m.retessellated - 600) <= 18; }),
      created.made);
    await lib.sleep(600);
    await screenshot('shot-solidos-criados.png');

    const cleaned = await evaluate(`(function(){
      var store = window.Dweb.Store;
      store.solids.slice(1).forEach(function(s){ window.Dweb.App.deleteSolid(s.id); });
      return store.solids.length;
    })()`);
    check('solidos de teste removidos (cena volta a 1)', cleaned === 1, cleaned);

    console.log('\n[1e] Posicao e escala do solido selecionado');
    const scaleOut = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var cube = store.solids[0];
      store.select(cube.id);
      window.Dweb.UI.setAccordion('modify', true);
      var editor = document.getElementById('obj-transform');

      function set(id, value) {
        var inp = document.getElementById(id);
        inp.value = value;
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      }

      var fields = ['inp-obj-scale', 'inp-obj-scale-x', 'inp-obj-scale-y', 'inp-obj-scale-z']
        .map(function(id){ return !!document.getElementById(id); });

      set('inp-obj-scale', '2');
      var uniform = cube.mesh.scale.toArray();
      var dimsUniform = document.getElementById('obj-dims').textContent;

      set('inp-obj-scale-x', '1,5');
      var axis = cube.mesh.scale.toArray();
      var uniformField = document.getElementById('inp-obj-scale').value;
      var xField = document.getElementById('inp-obj-scale-x').value;

      set('inp-obj-scale', '1');
      var reset = cube.mesh.scale.toArray();

      set('inp-obj-scale-z', 'abc');
      var invalid = cube.mesh.scale.toArray();

      return { fields: fields, uniform: uniform, dimsUniform: dimsUniform, axis: axis,
               uniformField: uniformField, xField: xField, reset: reset, invalid: invalid,
               scaleY: document.getElementById('inp-obj-scale-y').value,
               editorVisible: !editor.hidden,
               insideModify: !!editor.closest('#acc-modify-body'),
               badge: document.getElementById('modify-badge').textContent,
               propsVecInputs: document.querySelectorAll('#panel-props input.v').length,
               moveInputs: document.querySelectorAll('#tool-move input.v').length,
               rotateInputs: document.querySelectorAll('#tool-rotate input.v').length,
               scaleInputs: document.querySelectorAll('#tool-scale input').length };
    })()`);
    check('campos de escala presentes (uniforme + X/Y/Z)',
      scaleOut.fields.every(Boolean), scaleOut.fields);
    check('escala uniforme aplica nos tres eixos',
      scaleOut.uniform.join(',') === '2,2,2', scaleOut.uniform);
    check('dimensoes acompanham a escala do plano (40 -> 80, espessura 0,05 -> 0,1)',
      /80\s*[×x]\s*0,1\s*[×x]\s*80/.test(scaleOut.dimsUniform), scaleOut.dimsUniform);
    check('escala X altera so o eixo X (aceita virgula)',
      Math.abs(scaleOut.axis[0] - 1.5) < 1e-6
        && Math.abs(scaleOut.axis[1] - 2) < 1e-6 && Math.abs(scaleOut.axis[2] - 2) < 1e-6,
      scaleOut.axis);
    check('campo uniforme fica vazio com escala mista',
      scaleOut.uniformField === '' && Number(scaleOut.xField) === 1.5, scaleOut);
    check('escala uniforme 1 zera a escala', scaleOut.reset.join(',') === '1,1,1', scaleOut.reset);
    check('valor invalido nao altera a escala',
      !scaleOut.invalid.some(function(n){ return !isFinite(n); })
        && Math.abs(scaleOut.invalid[0] - 1) < 1e-6, scaleOut.invalid);
    check('editor de transformacao aparece no MODIFICAR',
      scaleOut.editorVisible === true && scaleOut.insideModify === true, scaleOut);
    check('badge do MODIFICAR mostra o solido selecionado',
      /Plano/.test(scaleOut.badge || ''), scaleOut.badge);
    check('mover / rotacionar / escala tem os campos dos eixos',
      scaleOut.moveInputs === 3 && scaleOut.rotateInputs === 3 && scaleOut.scaleInputs === 4,
      scaleOut);
    check('propriedades nao guardam mais os campos de transformacao',
      scaleOut.propsVecInputs === 0, scaleOut.propsVecInputs);
    await screenshot('shot-escala-solido.png');

    const noSelection = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var keep = store.getSelected().id;
      store.select(null);
      var out = {
        editorHidden: document.getElementById('obj-transform').hidden,
        emptyVisible: !document.getElementById('modify-empty').hidden,
        badge: document.getElementById('modify-badge').textContent,
        propsHidden: document.getElementById('panel-props').hidden
      };
      store.select(keep);
      out.editorBack = !document.getElementById('obj-transform').hidden;
      out.badgeBack = document.getElementById('modify-badge').textContent;
      return out;
    })()`);
    check('sem selecao o MODIFICAR mostra o aviso',
      noSelection.editorHidden === true && noSelection.emptyVisible === true
        && noSelection.badge === '\u2014', noSelection);
    check('selecionar de novo devolve as ferramentas',
      noSelection.editorBack === true && /Plano/.test(noSelection.badgeBack || ''), noSelection);

    console.log('\n[2] Importacao real de STL pela interface');
    const loadResult = await evaluate(`(function(){
      var stl = ${JSON.stringify(fs.readFileSync(FIXTURE, 'utf8'))};
      var input = document.getElementById('file-input');
      var file = new File([stl], 'piramide.stl', { type: 'model/stl' });
      var dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await lib.sleep(1200);

    const afterLoad = await evaluate(`(function(){
      var s = window.Dweb.Store;
      return {
        solids: s.solids.length,
        names: s.solids.map(function(x){ return x.name; }),
        tris: s.solids.map(function(x){ return x.triangles; }),
        selected: s.getSelected() ? s.getSelected().name : null,
        rows: document.querySelectorAll('.obj-row').length,
        trisDisabled: document.getElementById('inp-obj-tris').disabled,
        hintVisible: !document.getElementById('tess-hint').hidden,
        hasPrimitive: s.getSelected() ? !!s.getSelected().primitive : null
      };
    })()`);

    check('loadFiles executado', loadResult === true);
    check('2 solidos na cena', afterLoad.solids === 2, afterLoad.solids);
    check('nome do STL preservado', afterLoad.names.indexOf('Piramide') >= 0, afterLoad.names);
    check('piramide com 4 triangulos', afterLoad.tris.indexOf(4) >= 0, afterLoad.tris);
    check('importado ficou selecionado', afterLoad.selected === 'Piramide', afterLoad.selected);
    check('lista com 2 linhas', afterLoad.rows === 2, afterLoad.rows);
    check('malha importada desabilita o slider de triangulos',
      afterLoad.trisDisabled === true && afterLoad.hintVisible === true
      && afterLoad.hasPrimitive === false, afterLoad);
    await screenshot('shot-tess-importado.png');

    console.log('\n[3] Cor de fundo por vista (setting + pixel renderizado)');
    const settingTop = await evaluate(`(function(){
      var inp = document.querySelector('input[data-bg="top"]');
      inp.value = '#331100';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return window.Dweb.Store.settings.backgrounds.top;
    })()`);
    await lib.sleep(500);

    const sampled = await evaluate(`(function(){
      var src = document.getElementById('gl');
      var c2 = document.createElement('canvas');
      c2.width = src.width; c2.height = src.height;
      var ctx = c2.getContext('2d');
      ctx.drawImage(src, 0, 0);
      var cont = document.getElementById('viewports').getBoundingClientRect();
      var body = document.querySelector('.vp-pane[data-view="top"] .vp-body').getBoundingClientRect();
      var dpr = src.width / cont.width;
      var x = Math.round((body.left - cont.left + 6) * dpr);
      var y = Math.round((body.top - cont.top + 6) * dpr);
      var d = ctx.getImageData(x, y, 1, 1).data;
      return { rgb: [d[0], d[1], d[2]], input: document.querySelector('input[data-bg="top"]').value };
    })()`);

    check('setting salvo', settingTop === '#331100', settingTop);
    check('input sincronizado', sampled.input === '#331100', sampled.input);
    check('fundo Superior renderizado em #331100',
      Math.abs(sampled.rgb[0] - 0x33) < 8 && Math.abs(sampled.rgb[1] - 0x11) < 8 && sampled.rgb[2] < 8,
      sampled.rgb);

    console.log('\n[4] Cor da malha do solido selecionado');
    const colorApplied = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var inp = document.getElementById('inp-mesh-selected');
      inp.value = '#22cc88';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      var solid = store.getSelected();
      var id = solid.id;
      var out = {
        color: solid.color,
        displayColor: '#' + solid.mesh.material.color.getHexString(),
        selectionColor: store.SELECTION_COLOR,
        accentColor: store.settings.accentColor,
        highlightVisible: solid.highlight ? solid.highlight.visible : null,
        highlightColor: solid.highlight ? '#' + solid.highlight.material.color.getHexString() : null,
        edgesColor: solid.edges ? '#' + solid.edges.material.color.getHexString() : null,
        swatch: document.querySelector('.obj-row.selected .obj-swatch').style.background
      };
      store.select(null);
      out.deselectedColor = '#' + solid.mesh.material.color.getHexString();
      out.deselectedHighlightVisible = solid.highlight ? solid.highlight.visible : null;
      store.select(id);
      out.reselectedColor = '#' + solid.mesh.material.color.getHexString();
      return out;
    })()`);
    check('cor real do solido guardada em #22cc88', colorApplied.color === '#22cc88', colorApplied);
    check('solido selecionado mantem a cor real ao selecionar, desselecionar e reselecionar',
      colorApplied.displayColor === '#22cc88'
        && colorApplied.deselectedColor === '#22cc88'
        && colorApplied.reselectedColor === '#22cc88',
      colorApplied);
    check('selecao indicada por contorno amarelo (realce visivel, cor de destaque e some ao desselecionar)',
      colorApplied.highlightVisible === true
        && colorApplied.deselectedHighlightVisible === false
        && colorApplied.highlightColor === colorApplied.accentColor
        && colorApplied.highlightColor === colorApplied.selectionColor
        && colorApplied.edgesColor !== colorApplied.selectionColor,
      colorApplied);
    check('cor refletida na lista', /34,\s*204,\s*136|#22cc88/i.test(colorApplied.swatch), colorApplied.swatch);

    console.log('\n[4b] Modulo de materiais foscos');
    const matSetup = await evaluate(`(function(){
      var M = window.Dweb.Materials;
      var store = window.Dweb.Store;
      var prev = store.getSelected();
      var list = M ? M.LIST : [];
      var btns = Array.prototype.slice.call(document.querySelectorAll('#material-swatches .material-swatch'));

      window.__matPrev = prev ? { id: prev.id, color: prev.color, materialId: prev.materialId } : null;

      // abre a paleta pelo menu principal (Menu > Materiais...)
      document.getElementById('btn-menu').click();
      var menuOpen = !document.getElementById('menu-dropdown').hidden;
      var menuItem = document.querySelector('#menu-dropdown [data-menu="materials"]');
      var menuItemText = menuItem ? menuItem.textContent.replace(/\\s+/g, ' ').trim() : null;
      if (menuItem) { menuItem.click(); }
      var panel = document.getElementById('panel-materials');
      var picker = document.getElementById('material-picker');

      var out = {
        hasApi: !!(M && M.LIST && M.get && M.findByColor && M.idForColor && M.finishOf),
        catalog: list.map(function(m){
          return { id: m.id, name: m.name, color: m.color, shininess: m.shininess, specular: m.specular };
        }),
        swatches: btns.length,
        swatchIds: btns.map(function(b){ return b.getAttribute('data-material'); }),
        swatchLabels: btns.map(function(b){ return b.getAttribute('aria-label'); }),
        swatchColors: btns.map(function(b){ return b.style.getPropertyValue('--swatch').trim(); }),
        pressedBefore: btns.map(function(b){ return b.getAttribute('aria-pressed'); }),
        grayByColor: M && M.findByColor('#b7c2d2') ? M.findByColor('#b7c2d2').id : null,
        selectionColor: store.SELECTION_COLOR,
        pickerExists: !!picker,
        menuOpen: menuOpen,
        menuItemText: menuItemText,
        pickerInMenu: !!picker && !!picker.closest('#panel-materials')
          && !!panel && !!panel.closest('#app-menu'),
        panelVisible: !!panel && !panel.hidden,
        menuClosedAfterClick: document.getElementById('menu-dropdown').hidden,
        hasApiOpenMaterials: !!(window.Dweb.UI && window.Dweb.UI.openMaterials)
      };

      // aplica o material Azul pelo botao da paleta
      var blueBtn = document.querySelector('#material-swatches .material-swatch[data-material="blue"]');
      if (blueBtn) { blueBtn.click(); }
      var solid = store.getSelected();
      out.blue = solid ? {
        materialId: solid.materialId,
        color: solid.color,
        meshColor: '#' + solid.mesh.material.color.getHexString(),
        shininess: solid.mesh.material.shininess,
        specular: '#' + solid.mesh.material.specular.getHexString(),
        pressed: Array.prototype.slice.call(document.querySelectorAll('#material-swatches .material-swatch'))
          .map(function(b){ return b.getAttribute('data-material') + ':' + b.getAttribute('aria-pressed'); }),
        current: document.getElementById('material-name').textContent.trim(),
        propCurrent: document.getElementById('prop-material-name').textContent.trim(),
        target: document.getElementById('material-target').textContent.trim(),
        inputColor: document.getElementById('inp-mesh-selected').value,
        swatch: document.querySelector('.obj-row.selected .obj-swatch')
          ? document.querySelector('.obj-row.selected .obj-swatch').style.background : null,
        status: document.getElementById('status-msg').textContent
      } : null;
      return out;
    })()`);

    check('modulo Dweb.Materials com API', matSetup.hasApi === true, matSetup.hasApi);
    check('catalogo com 7 materiais foscos (azul, amarelo, verde, vermelho, branco, cinza, preto)',
      matSetup.catalog.length === 7
      && matSetup.catalog.map(function(m){ return m.name; }).join('|') === 'Azul|Amarelo|Verde|Vermelho|Branco|Cinza|Preto'
      && matSetup.catalog.every(function(m){ return m.shininess <= 8 && !!m.specular; })
      && matSetup.grayByColor === 'gray',
      [matSetup.catalog, matSetup.grayByColor]);
    check('modulo de materiais acessivel pelo menu principal (Menu > Materiais...)',
      matSetup.pickerExists && matSetup.pickerInMenu
      && matSetup.menuOpen === true
      && /Materiais/.test(matSetup.menuItemText || '')
      && matSetup.panelVisible === true
      && matSetup.menuClosedAfterClick === true
      && matSetup.hasApiOpenMaterials === true,
      [matSetup.pickerInMenu, matSetup.menuOpen, matSetup.menuItemText, matSetup.panelVisible,
        matSetup.menuClosedAfterClick, matSetup.hasApiOpenMaterials]);
    check('paleta com 7 swatches na ordem do catalogo',
      matSetup.swatches === 7
      && matSetup.swatchIds.join('|') === 'blue|yellow|green|red|white|gray|black'
      && matSetup.swatchLabels[0] === 'Material Azul'
      && matSetup.swatchColors.join('|') === matSetup.catalog.map(function(m){ return m.color; }).join('|')
      && matSetup.pressedBefore.every(function(p){ return p === 'false'; }),
      [matSetup.swatchIds, matSetup.swatchLabels, matSetup.swatchColors, matSetup.pressedBefore]);
    check('material atribuido pela paleta (Azul) com acabamento fosco',
      matSetup.blue && matSetup.blue.materialId === 'blue'
      && matSetup.blue.color === matSetup.catalog[0].color
      && matSetup.blue.meshColor === matSetup.blue.color
      && matSetup.blue.shininess === matSetup.catalog[0].shininess
      && matSetup.blue.specular === matSetup.catalog[0].specular
      && matSetup.blue.current === 'Azul'
      && matSetup.blue.propCurrent === 'Azul'
      && /Aplicando em/.test(matSetup.blue.target || '')
      && matSetup.blue.inputColor === matSetup.catalog[0].color,
      matSetup.blue);
    check('swatch Azul pressionado e demais soltos',
      matSetup.blue && matSetup.blue.pressed.join('|') === 'blue:true|yellow:false|green:false|red:false|white:false|gray:false|black:false',
      matSetup.blue);
    check('cor do material refletida na lista',
      matSetup.blue && /63,\s*111,\s*158|3f6f9e/i.test(matSetup.blue.swatch),
      matSetup.blue && matSetup.blue.swatch);
    check('status confirma o material aplicado',
      matSetup.blue && /Azul/.test(matSetup.blue.status), matSetup.blue && matSetup.blue.status);

    await lib.sleep(200);
    await screenshot('shot-materiais.png');

    const matClosed = await evaluate(`(function(){
      document.getElementById('btn-materials-close').click();
      return {
        panelHidden: document.getElementById('panel-materials').hidden,
        menuHidden: document.getElementById('menu-dropdown').hidden
      };
    })()`);
    check('painel de materiais fecha pelo botao de fechar',
      matClosed.panelHidden === true && matClosed.menuHidden === true, matClosed);

    const matRun = await evaluate(`(function(){
      var M = window.Dweb.Materials;
      var store = window.Dweb.Store;
      var saved = window.__matPrev;
      var prevId = saved ? saved.id : null;
      var solid = prevId ? store.getSolid(prevId) : null;
      var out = { prevFound: !!solid };

      // o material e atribuido por objeto: outro solido mantem o seu
      var other = store.solids.filter(function(s){ return s.id !== prevId; })[0] || null;
      var otherOrig = other ? { id: other.id, color: other.color, materialId: other.materialId } : null;
      if (other) { store.setSolidMaterial(other.id, 'green'); }
      out.independent = other ? {
        otherMaterial: other.materialId,
        otherColor: other.color,
        otherShininess: other.mesh.material.shininess,
        selectedUnchanged: solid.materialId === 'blue' && solid.color === M.get('blue').color
      } : null;

      function restore(target, color, materialId) {
        if (!target) { return; }
        if (materialId && M.has(materialId) && M.get(materialId).color === color) {
          store.setSolidMaterial(target.id, materialId);
        } else {
          store.setSolidColor(target.id, color);
        }
      }
      if (other) { restore(other, otherOrig.color, otherOrig.materialId); }

      // id invalido e recusado sem alterar o objeto
      out.invalid = {
        returned: store.setSolidMaterial(prevId, 'nao-existe'),
        materialId: solid ? solid.materialId : null
      };

      // duplicar preserva material e acabamento
      store.select(prevId);
      var dup = store.duplicateSelected();
      out.duplicate = dup ? {
        materialId: dup.materialId,
        color: dup.color,
        shininess: dup.mesh.material.shininess,
        specular: '#' + dup.mesh.material.specular.getHexString()
      } : null;
      if (dup) { store.removeSolid(dup.id); }
      store.select(prevId);

      // cor personalizada sai do catalogo
      var inp = document.getElementById('inp-mesh-selected');
      inp.value = '#22cc88';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      out.custom = {
        materialId: solid.materialId,
        color: solid.color,
        shininess: solid.mesh.material.shininess,
        current: document.getElementById('material-name').textContent.trim(),
        pressed: Array.prototype.slice.call(document.querySelectorAll('#material-swatches .material-swatch'))
          .map(function(b){ return b.getAttribute('aria-pressed'); })
      };

      // troca para Amarelo pelo Store
      var yellow = store.setSolidMaterial(prevId, 'yellow');
      out.yellow = {
        returned: yellow,
        materialId: solid.materialId,
        color: solid.color,
        shininess: solid.mesh.material.shininess
      };

      // restaura o estado anterior ao bloco (cor personalizada #22cc88 do teste [4])
      if (saved) {
        restore(solid, saved.color, saved.materialId);
        store.select(saved.id);
        var restoredSolid = store.getSolid(saved.id);
        out.restored = {
          materialId: restoredSolid.materialId,
          color: restoredSolid.color,
          colorInput: document.getElementById('inp-mesh-selected').value
        };
      }
      return out;
    })()`);

    check('atribuicao e por objeto (os demais mantem o material)',
      matRun.independent
      && matRun.independent.otherMaterial === 'green'
      && matRun.independent.otherColor === matSetup.catalog[2].color
      && matRun.independent.otherShininess === matSetup.catalog[2].shininess
      && matRun.independent.selectedUnchanged === true,
      matRun.independent);
    check('material inexistente e recusado sem alterar o solido',
      matRun.invalid.returned === false && matRun.invalid.materialId === 'blue', matRun.invalid);
    check('duplicar preserva material e acabamento',
      matRun.duplicate
      && matRun.duplicate.materialId === 'blue'
      && matRun.duplicate.color === matSetup.catalog[0].color
      && matRun.duplicate.shininess === matSetup.catalog[0].shininess
      && matRun.duplicate.specular === matSetup.catalog[0].specular,
      matRun.duplicate);
    check('cor personalizada sai do catalogo (Personalizado, nenhum swatch pressionado)',
      matRun.custom.materialId === 'custom'
      && matRun.custom.color === '#22cc88'
      && matRun.custom.shininess === 24
      && matRun.custom.current === 'Personalizado'
      && matRun.custom.pressed.every(function(p){ return p === 'false'; }),
      matRun.custom);
    check('troca para Amarelo atualiza cor e acabamento',
      matRun.yellow.returned === true
      && matRun.yellow.materialId === 'yellow'
      && matRun.yellow.color === matSetup.catalog[1].color
      && matRun.yellow.shininess === matSetup.catalog[1].shininess,
      matRun.yellow);
    check('estado anterior restaurado (cor personalizada #22cc88)',
      matRun.restored
      && matRun.restored.materialId === 'custom'
      && matRun.restored.color === '#22cc88'
      && matRun.restored.colorInput === '#22cc88',
      matRun.restored);

    console.log('\n[5] Modo de exibicao');
    const display = await evaluate(`(function(){
      var s = document.getElementById('sel-display');
      s.value = 'shadedwire';
      s.dispatchEvent(new Event('change', { bubbles: true }));
      var solid = window.Dweb.Store.solids[0];
      return {
        mode: window.Dweb.Store.settings.displayMode,
        wireframe: solid.mesh.material.wireframe,
        edges: solid.edges ? solid.edges.visible : null
      };
    })()`);
    check('modo shadedwire', display.mode === 'shadedwire', display.mode);
    check('malha sombreada (nao wireframe)', display.wireframe === false, display.wireframe);
    check('arestas visiveis', display.edges === true, display.edges);

    console.log('\n[6] Clique seleciona + arraste move (vista Frontal)');
    const dragOut = await evaluate(`(function(){
      var body = document.querySelector('.vp-pane[data-view="front"] .vp-body');
      var r = body.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      function ev(type, x, y, buttons) {
        return new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: x, clientY: y,
          pointerId: 1, pointerType: 'mouse', button: 0, buttons: buttons, isPrimary: true
        });
      }
      window.Dweb.Store.setEditTool('move');   // ferramenta Mover (padrao)
      window.Dweb.Store.select(null);
      var out = {};
      out.tool = window.Dweb.Store.settings.editTool;
      out.propsHiddenWhenEmpty = document.getElementById('panel-props').hidden;
      body.dispatchEvent(ev('pointerdown', cx, cy, 1));
      window.dispatchEvent(ev('pointerup', cx, cy, 0));
      var sel = window.Dweb.Store.getSelected();
      out.selectedByClick = sel ? sel.name : null;
      out.propsVisibleAfterClick = !document.getElementById('panel-props').hidden;
      out.propsBadge = document.getElementById('obj-badge').textContent;
      out.posBefore = sel ? sel.mesh.position.toArray() : null;

      body.dispatchEvent(ev('pointerdown', cx, cy, 1));
      for (var i = 1; i <= 6; i++) {
        window.dispatchEvent(ev('pointermove', cx + i * 10, cy, 1));
      }
      window.dispatchEvent(ev('pointerup', cx + 60, cy, 0));
      var after = window.Dweb.Store.getSelected();
      out.posAfter = after ? after.mesh.position.toArray() : null;
      out.panelX = document.querySelector('input[data-prop="position"][data-axis="x"]').value;
      out.moveStep = window.Dweb.Store.getMoveStep();
      return out;
    })()`);

    check('clique seleciona solido', !!dragOut.selectedByClick, dragOut.selectedByClick);
    check('sem selecao o painel de propriedades fica oculto',
      dragOut.propsHiddenWhenEmpty === true, dragOut.propsHiddenWhenEmpty);
    check('clique no objeto abre as propriedades',
      dragOut.propsVisibleAfterClick === true && !!dragOut.propsBadge, dragOut);
    check('arraste muda X', Math.abs(dragOut.posAfter[0] - dragOut.posBefore[0]) > 1,
      [dragOut.posBefore, dragOut.posAfter]);
    check('painel numerico acompanha', Math.abs(Number(dragOut.panelX) - dragOut.posAfter[0]) < 0.01,
      [dragOut.panelX, dragOut.posAfter[0]]);
    check('snap manteve valor no passo do intervalo',
      Math.abs(dragOut.posAfter[0] / dragOut.moveStep
        - Math.round(dragOut.posAfter[0] / dragOut.moveStep)) < 1e-6,
      [dragOut.posAfter[0], dragOut.moveStep]);
    check('ferramenta padrao do mouse e Mover', dragOut.tool === 'move', dragOut.tool);

    console.log('\n[6a] Intervalo do arraste de solidos (1 = menor, 10 = maior)');
    const moveIntervalUi = await evaluate(`(function(){
      var store = window.Dweb.Store;
      store.setEditTool('move');
      if (!store.getSelected() && store.solids.length) { store.select(store.solids[0].id); }
      store.setMoveInterval(1);
      window.Dweb.UI.refresh();
      var input = document.getElementById('inp-move-interval');
      var out = document.getElementById('out-move-interval');
      var group = document.getElementById('tool-move');
      return {
        inMoveGroup: !!input && !!input.closest('#tool-move'),
        type: input ? input.type : null,
        min: input ? input.min : null,
        max: input ? input.max : null,
        step: input ? input.step : null,
        value: input ? input.value : null,
        out: out ? out.textContent : null,
        hint: group ? group.querySelector('.hint').textContent : '',
        stepValue: store.getMoveStep()
      };
    })()`);
    check('campo Intervalo no grupo Mover com range 1-10',
      moveIntervalUi.inMoveGroup === true && moveIntervalUi.type === 'range'
        && moveIntervalUi.min === '1' && moveIntervalUi.max === '10'
        && moveIntervalUi.step === '1', moveIntervalUi);
    check('intervalo padrao 1 deixa o passo em 0,1',
      moveIntervalUi.value === '1' && moveIntervalUi.out === '1'
        && Math.abs(moveIntervalUi.stepValue - 0.1) < 1e-9, moveIntervalUi);
    check('dica do Mover explica 1 (menor) a 10 (maior)',
      /\b1\s*\(menor\)/.test(moveIntervalUi.hint)
        && /\b10\s*\(maior\)/.test(moveIntervalUi.hint), moveIntervalUi.hint);

    const moveIntervalApi = await evaluate(`(function(){
      var store = window.Dweb.Store;
      store.setMoveInterval(1);
      var snap1 = store.moveSnapValue(0.62);
      var globalSnap = store.snapValue(0.62);
      var low = store.setMoveInterval(0);
      var lowStep = store.getMoveStep();
      var high = store.setMoveInterval(11);
      var highStep = store.getMoveStep();
      store.setMoveInterval(10);
      var snap10 = store.moveSnapValue(0.62);
      store.setSetting('snapEnabled', false);
      var noSnap = store.moveSnapValue(0.62);
      store.setSetting('snapEnabled', true);
      var input = document.getElementById('inp-move-interval');
      var out = document.getElementById('out-move-interval');
      return {
        snap1: snap1, globalSnap: globalSnap, low: low, lowStep: lowStep,
        high: high, highStep: highStep, snap10: snap10, noSnap: noSnap,
        uiValue: input ? input.value : null, out: out ? out.textContent : null
      };
    })()`);
    check('intervalo normaliza para 1..10 (passo 0,1 a 1,0)',
      moveIntervalApi.low === 1 && moveIntervalApi.high === 10
        && Math.abs(moveIntervalApi.lowStep - 0.1) < 1e-9
        && Math.abs(moveIntervalApi.highStep - 1) < 1e-9, moveIntervalApi);
    check('snap do movimento acompanha o intervalo',
      Math.abs(moveIntervalApi.snap1 - 0.6) < 1e-6
        && Math.abs(moveIntervalApi.snap10 - 1) < 1e-6
        && Math.abs(moveIntervalApi.globalSnap - 1) < 1e-6,
      [moveIntervalApi.snap1, moveIntervalApi.snap10, moveIntervalApi.globalSnap]);
    check('com Snap desligado o movimento fica continuo',
      moveIntervalApi.noSnap === 0.62, moveIntervalApi.noSnap);
    check('campo e leitura acompanham o Store',
      moveIntervalApi.uiValue === '10' && moveIntervalApi.out === '10', moveIntervalApi);

    const moveDrag = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var app = window.Dweb.App;
      var vp = app.getViewport('front');
      var body = document.querySelector('.vp-pane[data-view="front"] .vp-body');
      store.setEditTool('move');
      if (!store.getSelected() && store.solids.length) { store.select(store.solids[0].id); }
      var solid = store.getSelected();
      if (!solid) { return { error: 'sem solido' }; }

      function ev(type, x, y, buttons) {
        return new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: x, clientY: y,
          pointerId: 9, pointerType: 'mouse', button: 0, buttons: buttons, isPrimary: true
        });
      }

      function dragAt(level) {
        store.setMoveInterval(level);
        store.resetTransform(solid.id);
        vp.refreshRect();
        vp.updateCamera(vp.currentAspect());
        var r = body.getBoundingClientRect();
        var center = store.contentBounds(true).getCenter(new THREE.Vector3()).project(vp.camera);
        var cx = r.left + (center.x + 1) / 2 * r.width;
        var cy = r.top + (1 - center.y) / 2 * r.height;
        body.dispatchEvent(ev('pointerdown', cx, cy, 1));
        var d = vp.drag;
        if (!d || !d.axes) {
          window.dispatchEvent(ev('pointerup', cx, cy, 0));
          return null;
        }
        var worldPerPx = Math.abs(d.axes.right.x) * d.wpp;
        var dxPx = worldPerPx > 1e-9 ? 5.36 / worldPerPx : 120;
        for (var i = 1; i <= 6; i++) {
          window.dispatchEvent(ev('pointermove', cx + dxPx * i / 6, cy, 1));
        }
        window.dispatchEvent(ev('pointerup', cx + dxPx, cy, 0));
        var pos = store.getSolid(solid.id).mesh.position.toArray();
        return { dx: pos[0], dy: pos[1], dz: pos[2] };
      }

      var fine = dragAt(1);
      var coarse = dragAt(10);
      store.setMoveInterval(1);
      store.resetTransform(solid.id);
      window.Dweb.UI.refresh();
      app.redraw();
      return { fine: fine, coarse: coarse };
    })()`);
    const fineDx = moveDrag.fine ? Math.abs(moveDrag.fine.dx) : 0;
    const coarseDx = moveDrag.coarse ? Math.abs(moveDrag.coarse.dx) : 0;
    check('arraste no intervalo 1 anda em passos de 0,1',
      fineDx > 1 && Math.abs(fineDx * 10 - Math.round(fineDx * 10)) < 1e-6 && fineDx < 6,
      moveDrag);
    check('arraste no intervalo 10 anda em passos de 1',
      coarseDx > 1 && Math.abs(coarseDx - Math.round(coarseDx)) < 1e-6 && coarseDx < 6,
      moveDrag);
    check('intervalo maior aumenta o salto do arraste',
      fineDx > coarseDx + 0.2, [fineDx, coarseDx]);

    const moveIntervalPicked = await evaluate(`(function(){
      var input = document.getElementById('inp-move-interval');
      input.value = '7';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return {
        value: input.value,
        out: document.getElementById('out-move-interval').textContent,
        setting: window.Dweb.Store.getMoveInterval()
      };
    })()`);
    check('mover o slider para 7 atualiza Store e leitura',
      moveIntervalPicked.value === '7' && moveIntervalPicked.out === '7'
        && moveIntervalPicked.setting === 7, moveIntervalPicked);
    await lib.sleep(500);
    const moveIntervalPersisted = await evaluate(`(function(){
      var raw = window.localStorage.getItem('dweb.settings.v1');
      var data = raw ? JSON.parse(raw) : null;
      return data ? data.moveInterval : null;
    })()`);
    check('intervalo escolhido persiste no localStorage', moveIntervalPersisted === 7,
      moveIntervalPersisted);
    await evaluate(`(function(){
      window.Dweb.Store.setMoveInterval(1);
      window.Dweb.UI.refresh();
      window.Dweb.App.redraw();
    })()`);

    console.log('\n[6b] Ferramenta do mouse no MODIFICAR: rotacionar e escalar');

    const toolUi = await evaluate(`(function(){
      var picker = document.getElementById('tool-picker');
      var btns = Array.prototype.slice.call(document.querySelectorAll('#tool-picker .tool-btn'));
      return {
        exists: !!picker,
        insideModify: !!picker && !!picker.closest('#acc-modify-body'),
        insideTransform: !!picker && !!picker.closest('#obj-transform'),
        visibleWithSelection: !document.getElementById('obj-transform').hidden,
        labels: btns.map(function(b){ return b.textContent.trim(); }),
        tools: btns.map(function(b){ return b.getAttribute('data-tool'); }),
        pressed: btns.map(function(b){ return b.getAttribute('aria-pressed'); }),
        current: window.Dweb.Store.settings.editTool,
        activeGroup: document.getElementById('obj-transform').getAttribute('data-active-tool'),
        viewportTool: document.getElementById('viewports').getAttribute('data-tool')
      };
    })()`);
    check('seletor da ferramenta do mouse dentro do MODIFICAR',
      toolUi.exists === true && toolUi.insideModify === true && toolUi.insideTransform === true, toolUi);
    check('seletor so aparece com solido selecionado',
      toolUi.visibleWithSelection === true, toolUi.visibleWithSelection);
    check('tres ferramentas: Mover / Rotacionar / Escalar',
      toolUi.tools.join('|') === 'move|rotate|scale' && toolUi.labels.join('|') === 'Mover|Rotacionar|Escalar',
      [toolUi.tools, toolUi.labels]);
    check('Mover e a ferramenta padrao',
      toolUi.current === 'move' && toolUi.pressed.join('|') === 'true|false|false', toolUi);
    check('cursor das vistas acompanha a ferramenta',
      toolUi.viewportTool === 'move' && toolUi.activeGroup === 'move', toolUi);

    /**
     * Ativa a ferramenta, arrasta o solido sob o cursor na vista Frontal e
     * compara o estado antes/depois — lido logo apos o pointerdown, entao nao
     * importa qual solido esta naquele pixel.
     */
    async function dragWithTool(tool, dx, dy) {
      return evaluate(`(function(){
        var store = window.Dweb.Store;
        var vp = window.Dweb.App.getViewport('front');
        var body = document.querySelector('.vp-pane[data-view="front"] .vp-body');

        document.querySelector('#tool-picker .tool-btn[data-tool="${tool}"]').click();
        if (!store.getSelected() && store.solids.length) { store.select(store.solids[0].id); }

        vp.refreshRect();
        vp.updateCamera(vp.currentAspect());
        var r = body.getBoundingClientRect();
        var center = store.contentBounds(true).getCenter(new THREE.Vector3()).project(vp.camera);
        var cx = r.left + (center.x + 1) / 2 * r.width;
        var cy = r.top + (1 - center.y) / 2 * r.height;

        function ev(type, x, y, buttons) {
          return new PointerEvent(type, {
            bubbles: true, cancelable: true, clientX: x, clientY: y,
            pointerId: 3, pointerType: 'mouse', button: 0, buttons: buttons, isPrimary: true
          });
        }

        function snapshot(){
          var s = store.getSelected();
          if (!s) { return null; }
          return {
            id: s.id,
            pos: s.mesh.position.toArray(),
            quat: s.mesh.quaternion.toArray(),
            scale: s.mesh.scale.toArray(),
            rot: [s.mesh.rotation.x, s.mesh.rotation.y, s.mesh.rotation.z]
              .map(function(a){ return a * 180 / Math.PI; })
          };
        }

        body.dispatchEvent(ev('pointerdown', cx, cy, 1));
        var before = snapshot();
        for (var i = 1; i <= 6; i++) {
          window.dispatchEvent(ev('pointermove', cx + ${dx} * i / 6, cy + ${dy} * i / 6, 1));
        }
        window.dispatchEvent(ev('pointerup', cx + ${dx}, cy + ${dy}, 0));

        var after = snapshot();
        var sel = store.getSelected();
        return {
          tool: store.settings.editTool,
          pressed: Array.prototype.slice.call(document.querySelectorAll('#tool-picker .tool-btn'))
            .map(function(b){ return b.getAttribute('aria-pressed'); }),
          activeGroup: document.getElementById('obj-transform').getAttribute('data-active-tool'),
          sameSolid: !!before && !!after && before.id === after.id && !!sel && sel.id === after.id,
          cursor: getComputedStyle(body).cursor,
          before: before,
          after: after,
          fields: {
            posX: document.querySelector('input[data-prop="position"][data-axis="x"]').value,
            rotY: document.querySelector('input[data-prop="rotation"][data-axis="y"]').value,
            scaleX: document.getElementById('inp-obj-scale-x').value
          }
        };
      })()`);
    }

    await evaluate(`window.Dweb.Store.setRotateAxis('y')`);
    const rotated = await dragWithTool('rotate', 120, 0);
    const yaw = quatDelta(rotated.before.quat, rotated.after.quat);
    const expectedYawAxis = rotateVecByQuat(rotated.before.quat, [0, 1, 0]);
    check('botao Rotacionar ativa a ferramenta',
      rotated.tool === 'rotate' && rotated.pressed.join('|') === 'false|true|false', rotated.pressed);
    check('grupo Rotacionar fica destacado no painel', rotated.activeGroup === 'rotate', rotated.activeGroup);
    check('arraste mantem o solido selecionado', rotated.sameSolid === true, rotated.sameSolid);
    check('cursor da vista vira "grab" ao girar', rotated.cursor === 'grab', rotated.cursor);
    check('arraste horizontal gira 60 graus no eixo local Y do objeto',
      Math.abs(yaw.angle - 60) < 1 && axisDot(yaw.axis, expectedYawAxis) > 0.999, yaw);
    check('girar nao move nem escala',
      sameVec(rotated.after.pos, rotated.before.pos, 1e-6)
        && sameVec(rotated.after.scale, rotated.before.scale, 1e-6), rotated.after);
    check('campos de rotacao acompanham o arraste',
      rotated.fields.rotY !== ''
        && Math.abs(Number(rotated.fields.rotY) - rotated.after.rot[1]) < 0.2,
      [rotated.fields.rotY, rotated.after.rot[1]]);
    await screenshot('shot-ferramenta-mouse.png');

    // TAB com Rotacionar na vista Frontal: Y -> X (X/Y permitidos; Z fica de fora)
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))`);
    const pitched = await dragWithTool('rotate', 0, 120);
    const pitch = quatDelta(pitched.before.quat, pitched.after.quat);
    const expectedPitchAxis = rotateVecByQuat(pitched.before.quat, [1, 0, 0]);
    check('TAB troca para o eixo local X e o arraste vertical gira nele',
      Math.abs(pitch.angle - 60) < 1 && axisDot(pitch.axis, expectedPitchAxis) > 0.999, pitch);

    const grown = await dragWithTool('scale', 160, 0);
    check('botao Escalar ativa a ferramenta',
      grown.tool === 'scale' && grown.pressed.join('|') === 'false|false|true', grown.pressed);
    check('160 px para a direita dobra a escala',
      sameVec(grown.after.scale, grown.before.scale.map((v) => v * 2), 0.01),
      [grown.before.scale, grown.after.scale]);
    check('cursor da vista vira "ns-resize" ao escalar', grown.cursor === 'ns-resize', grown.cursor);
    check('escalar nao move nem gira',
      sameVec(grown.after.pos, grown.before.pos, 1e-6)
        && sameVec(grown.after.quat, grown.before.quat, 1e-6), grown.after);
    check('campo de escala acompanha o arraste',
      Math.abs(Number(grown.fields.scaleX) - grown.after.scale[0]) < 0.01,
      [grown.fields.scaleX, grown.after.scale[0]]);

    const shrunk = await dragWithTool('scale', -160, 0);
    check('160 px para a esquerda reduz a metade',
      sameVec(shrunk.after.scale, shrunk.before.scale.map((v) => v * 0.5), 0.01),
      [shrunk.before.scale, shrunk.after.scale]);

    const movedByTool = await dragWithTool('move', 40, 0);
    check('botao Mover volta a transladar o solido',
      movedByTool.tool === 'move' && Math.abs(movedByTool.after.pos[0] - movedByTool.before.pos[0]) > 1,
      [movedByTool.before.pos, movedByTool.after.pos]);
    check('mover nao gira nem escala',
      sameVec(movedByTool.after.quat, movedByTool.before.quat, 1e-6)
        && sameVec(movedByTool.after.scale, movedByTool.before.scale, 1e-6), movedByTool.after);
    check('campo de posicao acompanha o arraste',
      Math.abs(Number(movedByTool.fields.posX) - movedByTool.after.pos[0]) < 0.01,
      [movedByTool.fields.posX, movedByTool.after.pos[0]]);
    check('cursor volta ao padrao com Mover', movedByTool.cursor === 'crosshair', movedByTool.cursor);

    const toolKeys = await evaluate(`(function(){
      var store = window.Dweb.Store;
      function key(name){ document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })); }
      key('r'); var r = store.settings.editTool;
      key('s'); var s = store.settings.editTool;
      key('v'); var v = store.settings.editTool;
      return {
        r: r, s: s, v: v,
        pressed: document.querySelector('#tool-picker .tool-btn[data-tool="move"]').getAttribute('aria-pressed'),
        activeGroup: document.getElementById('obj-transform').getAttribute('data-active-tool'),
        viewportTool: document.getElementById('viewports').getAttribute('data-tool')
      };
    })()`);
    check('atalhos V/R/S trocam a ferramenta do mouse',
      toolKeys.r === 'rotate' && toolKeys.s === 'scale' && toolKeys.v === 'move', toolKeys);
    check('botoes e cursor acompanham o atalho',
      toolKeys.pressed === 'true' && toolKeys.activeGroup === 'move'
        && toolKeys.viewportTool === 'move', toolKeys);

    await evaluate(`document.querySelector('#tool-picker .tool-btn[data-tool="rotate"]').click()`);
    await lib.sleep(500);
    const toolPersisted = await evaluate(`(function(){
      var raw = window.localStorage.getItem('dweb.settings.v1');
      var data = raw ? JSON.parse(raw) : null;
      return data ? data.editTool : null;
    })()`);
    check('ferramenta escolhida persiste no localStorage', toolPersisted === 'rotate', toolPersisted);

    const toolBack = await evaluate(`(function(){
      var store = window.Dweb.Store;
      store.setEditTool('move');
      var s = store.getSelected();
      if (s) { store.resetTransform(s.id); }
      window.Dweb.UI.refresh();
      window.Dweb.App.redraw();
      return {
        tool: store.settings.editTool,
        pos: s ? s.mesh.position.toArray() : null,
        scale: s ? s.mesh.scale.toArray() : null
      };
    })()`);
    check('volta para Mover com a transformacao zerada',
      toolBack.tool === 'move' && sameVec(toolBack.scale, [1, 1, 1], 1e-6)
        && sameVec(toolBack.pos, [0, 0, 0], 1e-6), toolBack);

    console.log('\n[6c] Escalar: TAB alterna o eixo (todos/X/Y/Z) + etiqueta na vista');

    /** Dispara TAB (ou Shift+TAB) e devolve o estado do eixo e das etiquetas. */
    async function pressTab(shift) {
      return evaluate(`(function(){
        var ev = new KeyboardEvent('keydown', {
          key: 'Tab', bubbles: true, cancelable: true, shiftKey: ${shift ? 'true' : 'false'}
        });
        document.dispatchEvent(ev);
        var store = window.Dweb.Store;
        var tags = Array.prototype.slice.call(document.querySelectorAll('.vp-scale-tag'));
        return {
          axis: store.getScaleAxis(),
          prevented: ev.defaultPrevented,
          texts: tags.map(function(t){ return t.textContent.trim(); }),
          dataAxes: tags.map(function(t){ return t.getAttribute('data-axis'); }),
          visible: tags.every(function(t){
            return !t.hidden && getComputedStyle(t).display !== 'none';
          }),
          viewportAxis: document.getElementById('viewports').getAttribute('data-scale-axis'),
          status: document.getElementById('status-msg').textContent
        };
      })()`);
    }

    const axisUi = await evaluate(`(function(){
      var store = window.Dweb.Store;
      document.querySelector('#tool-picker .tool-btn[data-tool="scale"]').click();
      var s = store.getSelected();
      if (s) { store.resetTransform(s.id); }
      store.setScaleAxis('all');
      var panes = Array.prototype.slice.call(document.querySelectorAll('.vp-pane'));
      var tags = Array.prototype.slice.call(document.querySelectorAll('.vp-scale-tag'));
      var pane = document.querySelector('.vp-pane[data-view="front"]');
      var tag = pane.querySelector('.vp-scale-tag');
      var pr = pane.getBoundingClientRect();
      var br = pane.querySelector('.vp-body').getBoundingClientRect();
      var tr = tag.getBoundingClientRect();
      var css = getComputedStyle(tag);
      return {
        tool: store.settings.editTool,
        axis: store.getScaleAxis(),
        inEveryPane: panes.every(function(p){ return !!p.querySelector('.vp-scale-tag'); }),
        tagCount: tags.length,
        visible: tags.every(function(t){
          return !t.hidden && getComputedStyle(t).display !== 'none';
        }),
        texts: tags.map(function(t){ return t.textContent.trim(); }),
        dataAxes: tags.map(function(t){ return t.getAttribute('data-axis'); }),
        viewportAxis: document.getElementById('viewports').getAttribute('data-scale-axis'),
        // canto inferior esquerdo da area da vista, dentro do pane
        corner: tr.left >= pr.left && tr.left < br.left + br.width / 2
          && tr.bottom <= pr.bottom && tr.top > br.top + br.height / 2,
        overlays: css.position === 'absolute' && css.pointerEvents === 'none'
      };
    })()`);
    check('TAB so age com a ferramenta Escalar',
      axisUi.tool === 'scale' && axisUi.axis === 'all', axisUi);
    check('etiqueta do eixo existe no canto das 4 vistas',
      axisUi.inEveryPane === true && axisUi.tagCount === 4
        && axisUi.corner === true && axisUi.overlays === true, axisUi);
    check('etiqueta aparece ao ativar Escalar e o padrao e "Todos"',
      axisUi.visible === true && axisUi.texts.join('|') === 'Escala: Todos|Escala: Todos|Escala: Todos|Escala: Todos'
        && axisUi.dataAxes.join('|') === 'all|all|all|all'
        && axisUi.viewportAxis === 'all', axisUi);
    await screenshot('shot-escala-eixo.png');

    const tabX = await pressTab(false);
    const tabY = await pressTab(false);
    const tabZ = await pressTab(false);
    const tabAll = await pressTab(false);
    check('TAB cicla o eixo na sequencia X -> Y -> Z -> Todos',
      [tabX.axis, tabY.axis, tabZ.axis, tabAll.axis].join('|') === 'x|y|z|all',
      [tabX.axis, tabY.axis, tabZ.axis, tabAll.axis]);
    check('TAB nao troca o foco da pagina com Escalar',
      [tabX, tabY, tabZ, tabAll].every(function(t){ return t.prevented === true; }),
      [tabX.prevented, tabY.prevented, tabZ.prevented, tabAll.prevented]);
    check('etiqueta das vistas mostra o eixo ativo',
      tabX.texts.join('|') === 'Escala: X|Escala: X|Escala: X|Escala: X'
        && tabY.texts.join('|') === 'Escala: Y|Escala: Y|Escala: Y|Escala: Y'
        && tabZ.texts.join('|') === 'Escala: Z|Escala: Z|Escala: Z|Escala: Z'
        && tabAll.texts.join('|') === 'Escala: Todos|Escala: Todos|Escala: Todos|Escala: Todos',
      [tabX.texts[0], tabY.texts[0], tabZ.texts[0], tabAll.texts[0]]);
    check('etiqueta continua visivel em todos os ciclos',
      [tabX, tabY, tabZ, tabAll].every(function(t){ return t.visible === true; }),
      [tabX.visible, tabY.visible, tabZ.visible, tabAll.visible]);
    check('statusbar diz qual eixo esta sendo alterado',
      /eixo X/i.test(tabX.status) && /todos os eixos/i.test(tabAll.status),
      [tabX.status, tabAll.status]);
    check('atributo das vistas acompanha o eixo',
      tabX.viewportAxis === 'x' && tabY.viewportAxis === 'y'
        && tabZ.viewportAxis === 'z' && tabAll.viewportAxis === 'all',
      [tabX.viewportAxis, tabY.viewportAxis, tabZ.viewportAxis, tabAll.viewportAxis]);

    const shiftTab = await pressTab(true);   // Todos -> Z
    check('Shift+TAB volta um eixo no ciclo', shiftTab.axis === 'z', shiftTab.axis);

    await evaluate(`(function(){
      var store = window.Dweb.Store;
      store.setScaleAxis('all');
      var s = store.getSelected();
      if (s) { store.resetTransform(s.id); }
      window.Dweb.UI.refresh();
      window.Dweb.App.redraw();
    })()`);

    // cursor acompanha o eixo ativo projetado em cada vista
    const axisCursor = await evaluate(`(function(){
      var store = window.Dweb.Store;
      document.querySelector('#tool-picker .tool-btn[data-tool="scale"]').click();
      var solid = store.getSelected();
      if (solid) { store.resetTransform(solid.id); }

      function snap(){
        var out = {};
        ['top','front','right','user'].forEach(function(id){
          var body = document.querySelector('.vp-pane[data-view="' + id + '"] .vp-body');
          out[id] = {
            attr: body.getAttribute('data-scale-cursor'),
            cursor: getComputedStyle(body).cursor
          };
        });
        return out;
      }

      var res = {};
      store.setScaleAxis('all'); res.all = snap();
      store.setScaleAxis('x');   res.x = snap();
      store.setScaleAxis('y');   res.y = snap();
      store.setScaleAxis('z');   res.z = snap();

      // solido girado 90 graus em Y: o eixo local X passa a apontar para Z do mundo
      if (solid) {
        solid.mesh.rotation.set(0, Math.PI / 2, 0);
        store.touchTransform(solid);
      }
      store.setScaleAxis('x');
      var frontBody = document.querySelector('.vp-pane[data-view="front"] .vp-body');
      res.rotated = {
        attr: frontBody.getAttribute('data-scale-cursor'),
        cursor: getComputedStyle(frontBody).cursor
      };
      if (solid) {
        solid.mesh.rotation.set(0, 0, 0);
        store.touchTransform(solid);
      }

      store.setScaleAxis('all');
      store.setEditTool('move');
      res.moveTool = snap().front.attr;
      store.setEditTool('scale');
      window.Dweb.UI.refresh();
      window.Dweb.App.redraw();
      return res;
    })()`);

    const VIEW_ORDER = ['top', 'front', 'right', 'user'];
    const cursorAttrs = (s) => VIEW_ORDER.map((id) => s[id].attr).join('|');
    const cursorCss = (s) => VIEW_ORDER.map((id) => s[id].cursor).join('|');

    check('com o eixo Todos o cursor padrao da ferramenta fica igual nas 4 vistas',
      cursorAttrs(axisCursor.all) === '|||'
        && cursorCss(axisCursor.all) === 'ns-resize|ns-resize|ns-resize|ns-resize', axisCursor.all);
    check('eixo X: cursor horizontal nas vistas em que X aparece na horizontal',
      cursorAttrs(axisCursor.x) === 'ew|ew|depth|nwse'
        && cursorCss(axisCursor.x) === 'ew-resize|ew-resize|all-scroll|nwse-resize', axisCursor.x);
    check('eixo Y: cursor vertical nas vistas em que Y aparece na vertical (profundidade na Superior)',
      cursorAttrs(axisCursor.y) === 'depth|ns|ns|ns'
        && cursorCss(axisCursor.y) === 'all-scroll|ns-resize|ns-resize|ns-resize', axisCursor.y);
    check('eixo Z: cursor vertical na Superior e horizontal na Lateral (profundidade na Frontal)',
      cursorAttrs(axisCursor.z) === 'ns|depth|ew|ew'
        && cursorCss(axisCursor.z) === 'ns-resize|all-scroll|ew-resize|ew-resize', axisCursor.z);
    check('cursor segue o eixo local do solido girado (X girado 90 em Y fica em profundidade)',
      axisCursor.rotated.attr === 'depth' && axisCursor.rotated.cursor === 'all-scroll',
      axisCursor.rotated);
    check('fora da ferramenta Escalar o cursor volta ao padrao',
      axisCursor.moveTool === null, axisCursor.moveTool);

    const scaleAllAxis = await dragWithTool('scale', 160, 0);
    check('com o eixo Todos, 160 px dobra X, Y e Z',
      sameVec(scaleAllAxis.after.scale, [2, 2, 2], 0.01), scaleAllAxis.after.scale);

    await pressTab(false);   // -> X
    const scaleOnlyX = await dragWithTool('scale', 160, 0);
    check('com o eixo X, 160 px dobra apenas X',
      sameVec(scaleOnlyX.after.scale, [4, 2, 2], 0.01), scaleOnlyX.after.scale);

    await pressTab(false);   // -> Y
    const scaleOnlyY = await dragWithTool('scale', 160, 0);
    check('com o eixo Y, 160 px dobra apenas Y',
      sameVec(scaleOnlyY.after.scale, [4, 4, 2], 0.01), scaleOnlyY.after.scale);

    await pressTab(false);   // -> Z
    const scaleOnlyZ = await dragWithTool('scale', 160, 0);
    check('com o eixo Z, 160 px dobra apenas Z',
      sameVec(scaleOnlyZ.after.scale, [4, 4, 4], 0.01), scaleOnlyZ.after.scale);

    await pressTab(false);   // -> Todos
    const scaleAllAgain = await dragWithTool('scale', -160, 0);
    check('voltando para Todos, 160 px para a esquerda reduz os tres',
      sameVec(scaleAllAgain.after.scale, [2, 2, 2], 0.01), scaleAllAgain.after.scale);
    check('campos de escala por eixo acompanham o arraste',
      Math.abs(Number(scaleOnlyY.fields.scaleX) - 4) < 0.01
        && Number(scaleOnlyZ.fields.scaleX) === 4, [scaleOnlyY.fields, scaleOnlyZ.fields]);

    const axisPersist = await evaluate(`(function(){
      window.Dweb.Store.setScaleAxis('y');
      return true;
    })()`);
    // o salvamento e' debounced (200 ms) e o loop de render pode atrasar o timer:
    // consulta o localStorage ate o valor gravado aparecer
    let axisSaved = null;
    for (let i = 0; i < 30 && axisSaved !== 'y'; i++) {
      await lib.sleep(100);
      axisSaved = await evaluate(`(function(){
        var raw = window.localStorage.getItem('dweb.settings.v1');
        var data = raw ? JSON.parse(raw) : null;
        return data ? data.scaleAxis : null;
      })()`);
    }
    check('eixo escolhido persiste no localStorage',
      axisPersist === true && axisSaved === 'y', axisSaved);

    const tabMoveTool = await evaluate(`(function(){
      var store = window.Dweb.Store;
      store.setEditTool('move');
      var before = store.getScaleAxis();
      var ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      var tags = Array.prototype.slice.call(document.querySelectorAll('.vp-scale-tag'));
      return {
        before: before,
        after: store.getScaleAxis(),
        prevented: ev.defaultPrevented,
        hidden: tags.every(function(t){
          return t.hidden && getComputedStyle(t).display === 'none';
        })
      };
    })()`);
    check('com Mover o TAB nao mexe no eixo',
      tabMoveTool.before === tabMoveTool.after && tabMoveTool.prevented === false, tabMoveTool);
    check('etiqueta some fora da ferramenta Escalar', tabMoveTool.hidden === true, tabMoveTool);

    const tabTyping = await evaluate(`(function(){
      var store = window.Dweb.Store;
      store.setEditTool('scale');
      var before = store.getScaleAxis();
      var input = document.getElementById('inp-obj-name');
      var ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      input.dispatchEvent(ev);
      return { before: before, after: store.getScaleAxis(), prevented: ev.defaultPrevented };
    })()`);
    check('TAB digitando num campo continua navegando (nao cicla)',
      tabTyping.before === tabTyping.after && tabTyping.prevented === false, tabTyping);

    const axisBack = await evaluate(`(function(){
      var store = window.Dweb.Store;
      store.setEditTool('move');
      store.setScaleAxis('all');
      var s = store.getSelected();
      if (s) { store.resetTransform(s.id); }
      window.Dweb.UI.refresh();
      window.Dweb.App.redraw();
      var tags = Array.prototype.slice.call(document.querySelectorAll('.vp-scale-tag'));
      return {
        tool: store.settings.editTool,
        axis: store.getScaleAxis(),
        hidden: tags.every(function(t){ return t.hidden; }),
        scale: s ? s.mesh.scale.toArray() : null
      };
    })()`);
    check('estado do eixo e da etiqueta e limpo ao final',
      axisBack.tool === 'move' && axisBack.axis === 'all' && axisBack.hidden === true
        && sameVec(axisBack.scale, [1, 1, 1], 1e-6), axisBack);

    console.log('\n[6f] Rotacao: eixos permitidos por vista pelo TAB, centro do objeto e exclusao do eixo da vista');

    const rotSetup = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var THREE = window.THREE;

      store.setEditTool('move');
      App.getViewport('front').setActive();
      store.setRotateAxis('y');
      var prev = store.getSelected();
      var prevId = prev ? prev.id : null;

      // malha cujo centro geometrico nao coincide com a origem local (7, 4, -5)
      var geometry = new THREE.BoxGeometry(10, 20, 30).toNonIndexed();
      geometry.translate(7, 4, -5);
      var solid = store.addGeometry(geometry, { name: 'RotTeste', baseName: 'RotTeste' });
      solid.mesh.position.set(9, -3, 6);
      solid.mesh.rotation.set(0.25, -0.4, 0.15);
      solid.mesh.scale.set(1.3, 0.7, 1.1);
      store.select(solid.id);
      store.touchTransform(solid);
      window.__rotTest = { id: solid.id, prevId: prevId };
      App.frameSelected();
      window.Dweb.UI.refresh();
      document.querySelector('#tool-picker .tool-btn[data-tool="rotate"]').click();

      // 4 etiquetas de rotacao, escondidas ate a ferramenta Rotacionar
      var tags = Array.prototype.slice.call(document.querySelectorAll('.vp-rotate-tag'));
      return {
        id: solid.id,
        prevId: prevId,
        tagCount: tags.length,
        tagsInEveryPane: Array.prototype.slice.call(document.querySelectorAll('.vp-pane'))
          .every(function(p){ return !!p.querySelector('.vp-rotate-tag'); }),
        hiddenBefore: tags.every(function(t){ return t.hidden; }),
        tool: store.settings.editTool
      };
    })()`);
    check('Rotacionar: uma etiqueta de eixo por vista, oculta antes da ferramenta',
      rotSetup.tagCount === 4 && rotSetup.tagsInEveryPane === true,
      rotSetup);
    check('Rotacionar: etiquetas aparecem com a ferramenta ativa',
      rotSetup.hiddenBefore === false && rotSetup.tool === 'rotate', rotSetup);

    const rotCycle = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var tags = Array.prototype.slice.call(document.querySelectorAll('.vp-rotate-tag'));

      function snap(viewId){
        return {
          active: App.getActiveViewport().id,
          stored: store.getRotateAxis(),
          effective: store.getRotateAxis(viewId),
          allowed: store.getRotateAxesForView(viewId),
          texts: tags.map(function(t){ return t.textContent.trim(); }),
          dataAxes: tags.map(function(t){ return t.getAttribute('data-axis'); }),
          visible: tags.every(function(t){
            return !t.hidden && getComputedStyle(t).display !== 'none';
          }),
          attr: document.getElementById('viewports').getAttribute('data-rotate-axis'),
          status: document.getElementById('status-msg').textContent
        };
      }
      function tab(shift){
        var ev = new KeyboardEvent('keydown', {
          key: 'Tab', bubbles: true, cancelable: true, shiftKey: !!shift
        });
        document.dispatchEvent(ev);
        return ev.defaultPrevented;
      }
      function activate(viewId){
        var vp = App.getViewport(viewId);
        vp.setActive();
        return App.getActiveViewport() === vp;
      }

      // Frontal = vista do eixo Z: somente X e Y
      activate('front');
      store.setRotateAxis('y');
      var frontStart = snap('front');
      var pFrontX = tab(false); var frontX = snap('front');
      var pFrontY = tab(false); var frontY = snap('front');
      var pFrontX2 = tab(false); var frontX2 = snap('front');
      var pFrontShift = tab(true); var frontShift = snap('front');

      // Lateral = vista do eixo X: somente Y e Z
      activate('right');
      store.setRotateAxis('y');
      var rightStart = snap('right');
      var pRightZ = tab(false); var rightZ = snap('right');
      var pRightY = tab(false); var rightY = snap('right');
      var pRightShift = tab(true); var rightShift = snap('right');

      // Superior = vista do eixo Y: somente X e Z (Y persistido cai em X)
      activate('top');
      store.setRotateAxis('y');
      var topStart = snap('top');
      var pTopZ = tab(false); var topZ = snap('top');
      var pTopX = tab(false); var topX = snap('top');
      var pTopShift = tab(true); var topShift = snap('top');

      // Usuario (perspectiva): os tres eixos continuam disponiveis
      activate('user');
      store.setRotateAxis('y');
      var userStart = snap('user');
      tab(false); var userZ = snap('user');
      tab(false); var userX = snap('user');
      tab(false); var userY = snap('user');

      // com Mover o TAB nao mexe no eixo nem e interceptado
      activate('front');
      store.setEditTool('move');
      var beforeMoveAxis = store.getRotateAxis();
      var moveEv = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      document.dispatchEvent(moveEv);
      var moveTagsHidden = tags.every(function(t){
        return t.hidden && getComputedStyle(t).display === 'none';
      });
      var afterMoveAxis = store.getRotateAxis();

      document.querySelector('#tool-picker .tool-btn[data-tool="rotate"]').click();
      store.setRotateAxis('y');
      activate('front');
      return {
        frontStart: frontStart, frontX: frontX, frontY: frontY,
        frontX2: frontX2, frontShift: frontShift,
        pFrontX: pFrontX, pFrontY: pFrontY, pFrontX2: pFrontX2, pFrontShift: pFrontShift,
        rightStart: rightStart, rightZ: rightZ, rightY: rightY, rightShift: rightShift,
        pRightZ: pRightZ, pRightY: pRightY, pRightShift: pRightShift,
        topStart: topStart, topZ: topZ, topX: topX, topShift: topShift,
        pTopZ: pTopZ, pTopX: pTopX, pTopShift: pTopShift,
        userStart: userStart, userZ: userZ, userX: userX, userY: userY,
        move: {
          before: beforeMoveAxis,
          after: afterMoveAxis,
          prevented: moveEv.defaultPrevented,
          hidden: moveTagsHidden
        }
      };
    })()`);

    check('TAB na vista Frontal (eixo Z) alterna somente X e Y',
      rotCycle.frontStart.allowed.join('|') === 'x|y'
        && rotCycle.frontStart.effective === 'y'
        && rotCycle.frontX.effective === 'x' && rotCycle.frontY.effective === 'y'
        && rotCycle.frontX2.effective === 'x'
        && [rotCycle.frontStart, rotCycle.frontX, rotCycle.frontY, rotCycle.frontX2]
          .every(function(s){ return s.effective !== 'z'; }),
      [rotCycle.frontStart.effective, rotCycle.frontX.effective,
        rotCycle.frontY.effective, rotCycle.frontX2.effective]);
    check('TAB na vista Lateral (eixo X) alterna somente Y e Z',
      rotCycle.rightStart.allowed.join('|') === 'y|z'
        && rotCycle.rightStart.effective === 'y'
        && rotCycle.rightZ.effective === 'z' && rotCycle.rightY.effective === 'y'
        && [rotCycle.rightStart, rotCycle.rightZ, rotCycle.rightY]
          .every(function(s){ return s.effective !== 'x'; }),
      [rotCycle.rightStart.effective, rotCycle.rightZ.effective, rotCycle.rightY.effective]);
    check('TAB na vista Superior (eixo Y) alterna somente X e Z',
      rotCycle.topStart.allowed.join('|') === 'x|z'
        && rotCycle.topStart.stored === 'y' && rotCycle.topStart.effective === 'x'
        && rotCycle.topStart.attr === 'x'
        && rotCycle.topZ.effective === 'z' && rotCycle.topX.effective === 'x'
        && [rotCycle.topStart, rotCycle.topZ, rotCycle.topX]
          .every(function(s){ return s.effective !== 'y'; }),
      [rotCycle.topStart.effective, rotCycle.topZ.effective, rotCycle.topX.effective]);
    check('TAB na vista Usuario mantem o ciclo X/Y/Z',
      rotCycle.userStart.allowed.join('|') === 'x|y|z'
        && rotCycle.userStart.effective === 'y'
        && rotCycle.userZ.effective === 'z' && rotCycle.userX.effective === 'x'
        && rotCycle.userY.effective === 'y',
      [rotCycle.userStart.effective, rotCycle.userZ.effective,
        rotCycle.userX.effective, rotCycle.userY.effective]);
    check('TAB e interceptado e etiqueta/atributo seguem a vista ativa',
      rotCycle.pFrontX === true && rotCycle.frontX.attr === 'x'
        && rotCycle.frontX.dataAxes.join('|') === 'x|x|y|x'
        && rotCycle.frontX.texts.join('|') === 'Rotação: X|Rotação: X|Rotação: Y|Rotação: X'
        && rotCycle.frontX.visible === true
        && /eixo X/i.test(rotCycle.frontX.status),
      rotCycle.frontX);
    check('etiquetas de cada vista mostram apenas eixos permitidos',
      rotCycle.topZ.attr === 'z'
        && rotCycle.topZ.dataAxes.join('|') === 'z|x|z|z'
        && rotCycle.topZ.texts.join('|') === 'Rotação: Z|Rotação: X|Rotação: Z|Rotação: Z',
      rotCycle.topZ);
    check('Shift+TAB volta um eixo permitido no ciclo',
      rotCycle.pFrontShift === true && rotCycle.frontShift.effective === 'y'
        && rotCycle.pRightShift === true && rotCycle.rightShift.effective === 'z'
        && rotCycle.pTopShift === true && rotCycle.topShift.effective === 'z',
      [rotCycle.frontShift.effective, rotCycle.rightShift.effective, rotCycle.topShift.effective]);
    check('fora de Rotacionar o TAB nao mexe no eixo e a etiqueta some',
      rotCycle.move.before === rotCycle.move.after
        && rotCycle.move.prevented === false && rotCycle.move.hidden === true,
      rotCycle.move);

    /** Arrasta na vista indicada e devolve estado antes/depois + centro geometrico. */
    function rotDrag(viewId, dx, dy) {
      return evaluate(`(function(){
        var store = window.Dweb.Store;
        var App = window.Dweb.App;
        var THREE = window.THREE;
        var viewId = ${JSON.stringify(viewId)};
        var vp = App.getViewport(viewId);
        var body = document.querySelector('.vp-pane[data-view="' + viewId + '"] .vp-body');
        vp.setActive();
        vp.refreshRect();
        vp.updateCamera(vp.currentAspect());

        var s = store.getSelected();
        s.mesh.updateMatrixWorld(true);
        var geo = s.mesh.geometry;
        if (!geo.boundingBox) { geo.computeBoundingBox(); }
        var localCenter = geo.boundingBox.getCenter(new THREE.Vector3());
        var centerBefore = localCenter.clone().applyMatrix4(s.mesh.matrixWorld);

        var r = body.getBoundingClientRect();
        var p = centerBefore.clone().project(vp.camera);
        var cx = r.left + (p.x + 1) / 2 * r.width;
        var cy = r.top + (1 - p.y) / 2 * r.height;

        function ev(type, x, y, buttons){
          return new PointerEvent(type, {
            bubbles: true, cancelable: true, clientX: x, clientY: y,
            pointerId: 6, pointerType: 'mouse', button: 0, buttons: buttons, isPrimary: true
          });
        }
        function snap(){
          return {
            pos: s.mesh.position.toArray(),
            quat: s.mesh.quaternion.toArray(),
            scale: s.mesh.scale.toArray()
          };
        }

        body.dispatchEvent(ev('pointerdown', cx, cy, 1));
        var hitSame = store.getSelected() === s;
        var activeView = App.getActiveViewport() === vp;
        var lockedAxis = vp.drag ? vp.drag.rotateAxis : null;
        var attrDuring = document.getElementById('viewports').getAttribute('data-rotate-axis');
        var before = snap();
        for (var i = 1; i <= 6; i++) {
          window.dispatchEvent(ev('pointermove', cx + ${dx} * i / 6, cy + ${dy} * i / 6, 1));
        }
        window.dispatchEvent(ev('pointerup', cx + ${dx}, cy + ${dy}, 0));

        s.mesh.updateMatrixWorld(true);
        var centerAfter = localCenter.clone().applyMatrix4(s.mesh.matrixWorld);
        var after = snap();
        return {
          hitSame: hitSame,
          activeView: activeView,
          lockedAxis: lockedAxis,
          attr: attrDuring,
          tool: store.settings.editTool,
          axis: store.getRotateAxis(),
          effective: store.getRotateAxis(viewId),
          allowed: store.getRotateAxesForView(viewId),
          cursor: getComputedStyle(body).cursor,
          before: before,
          after: after,
          centerBefore: centerBefore.toArray(),
          centerAfter: centerAfter.toArray()
        };
      })()`);
    }

    await evaluate(`(function(){
      var store = window.Dweb.Store;
      var s = store.getSelected();
      s.mesh.position.set(9, -3, 6);
      s.mesh.rotation.set(0.25, -0.4, 0.15);
      s.mesh.scale.set(1.3, 0.7, 1.1);
      store.touchTransform(s);
      store.setRotateAxis('x');
      window.Dweb.UI.refresh();
      window.Dweb.App.redraw();
    })()`);

    const rotX = await rotDrag('front', 120, 0);
    const deltaX = quatDelta(rotX.before.quat, rotX.after.quat);
    const axisX = rotateVecByQuat(rotX.before.quat, [1, 0, 0]);
    check('rotacao no eixo local X gira 60 graus em torno do eixo girado do objeto',
      rotX.hitSame === true && rotX.activeView === true
        && Math.abs(deltaX.angle - 60) < 1 && axisDot(deltaX.axis, axisX) > 0.999,
      { hit: rotX.hitSame, delta: deltaX, axisX: axisX });
    check('rotacao mantem o centro geometrico do objeto parado (pivo proprio)',
      sameVec(rotX.centerBefore, rotX.centerAfter, 1e-4),
      [rotX.centerBefore, rotX.centerAfter]);
    check('posicao da malha e compensada quando o centro nao e a origem local',
      !sameVec(rotX.before.pos, rotX.after.pos, 1e-3)
        && sameVec(rotX.after.scale, rotX.before.scale, 1e-6),
      [rotX.before.pos, rotX.after.pos]);

    // vista Frontal = vista do eixo Z: Z e excluido, cai no X permitido
    await evaluate(`window.Dweb.Store.setRotateAxis('z')`);
    const rotFrontZ = await rotDrag('front', 120, 0);
    const deltaFrontZ = quatDelta(rotFrontZ.before.quat, rotFrontZ.after.quat);
    const axisFrontX = rotateVecByQuat(rotFrontZ.before.quat, [1, 0, 0]);
    const axisFrontZ = rotateVecByQuat(rotFrontZ.before.quat, [0, 0, 1]);
    check('vista Frontal (eixo Z) ignora Z e gira no X local permitido',
      rotFrontZ.activeView === true && rotFrontZ.effective === 'x'
        && rotFrontZ.lockedAxis === 'x' && rotFrontZ.attr === 'x'
        && Math.abs(deltaFrontZ.angle - 60) < 1
        && axisDot(deltaFrontZ.axis, axisFrontX) > 0.999
        && Math.abs(axisDot(deltaFrontZ.axis, axisFrontZ)) < 0.01,
      { effective: rotFrontZ.effective, locked: rotFrontZ.lockedAxis, delta: deltaFrontZ });
    check('vista Frontal mantem o centro do objeto parado no eixo permitido',
      sameVec(rotFrontZ.centerBefore, rotFrontZ.centerAfter, 1e-4),
      [rotFrontZ.centerBefore, rotFrontZ.centerAfter]);

    // vista Lateral = vista do eixo X: Z e permitido
    await evaluate(`window.Dweb.Store.setRotateAxis('z')`);
    const rotRightZ = await rotDrag('right', 120, 0);
    const deltaRightZ = quatDelta(rotRightZ.before.quat, rotRightZ.after.quat);
    const axisRightZ = rotateVecByQuat(rotRightZ.before.quat, [0, 0, 1]);
    check('vista Lateral (eixo X) gira no Z local permitido',
      rotRightZ.activeView === true && rotRightZ.effective === 'z'
        && rotRightZ.lockedAxis === 'z' && rotRightZ.attr === 'z'
        && Math.abs(deltaRightZ.angle - 60) < 1
        && axisDot(deltaRightZ.axis, axisRightZ) > 0.999,
      { effective: rotRightZ.effective, locked: rotRightZ.lockedAxis, delta: deltaRightZ });
    check('eixo Z na vista Lateral mantem o centro do objeto parado',
      sameVec(rotRightZ.centerBefore, rotRightZ.centerAfter, 1e-4),
      [rotRightZ.centerBefore, rotRightZ.centerAfter]);

    // vista Lateral = vista do eixo X: X e excluido, cai no Y permitido
    await evaluate(`window.Dweb.Store.setRotateAxis('x')`);
    const rotRightX = await rotDrag('right', 120, 0);
    const deltaRightX = quatDelta(rotRightX.before.quat, rotRightX.after.quat);
    const axisRightY = rotateVecByQuat(rotRightX.before.quat, [0, 1, 0]);
    const axisRightX = rotateVecByQuat(rotRightX.before.quat, [1, 0, 0]);
    check('vista Lateral (eixo X) ignora X e gira no Y local permitido',
      rotRightX.effective === 'y' && rotRightX.lockedAxis === 'y'
        && rotRightX.attr === 'y'
        && Math.abs(deltaRightX.angle - 60) < 1
        && axisDot(deltaRightX.axis, axisRightY) > 0.999
        && Math.abs(axisDot(deltaRightX.axis, axisRightX)) < 0.01,
      { effective: rotRightX.effective, locked: rotRightX.lockedAxis, delta: deltaRightX });

    // vista Superior = vista do eixo Y: Y e excluido, cai no X permitido
    await evaluate(`window.Dweb.Store.setRotateAxis('y')`);
    const rotTopY = await rotDrag('top', 120, 0);
    const deltaTopY = quatDelta(rotTopY.before.quat, rotTopY.after.quat);
    const axisTopX = rotateVecByQuat(rotTopY.before.quat, [1, 0, 0]);
    const axisTopY = rotateVecByQuat(rotTopY.before.quat, [0, 1, 0]);
    check('vista Superior (eixo Y) ignora Y e gira no X local permitido',
      rotTopY.activeView === true && rotTopY.effective === 'x'
        && rotTopY.lockedAxis === 'x' && rotTopY.attr === 'x'
        && Math.abs(deltaTopY.angle - 60) < 1
        && axisDot(deltaTopY.axis, axisTopX) > 0.999
        && Math.abs(axisDot(deltaTopY.axis, axisTopY)) < 0.01,
      { effective: rotTopY.effective, locked: rotTopY.lockedAxis, delta: deltaTopY });
    check('vista Superior mantem o centro do objeto parado no eixo permitido',
      sameVec(rotTopY.centerBefore, rotTopY.centerAfter, 1e-4),
      [rotTopY.centerBefore, rotTopY.centerAfter]);

    // vista Superior = vista do eixo Y: Z e permitido
    await evaluate(`window.Dweb.Store.setRotateAxis('z')`);
    const rotTopZ = await rotDrag('top', 120, 0);
    const deltaTopZ = quatDelta(rotTopZ.before.quat, rotTopZ.after.quat);
    const axisTopZ = rotateVecByQuat(rotTopZ.before.quat, [0, 0, 1]);
    check('vista Superior (eixo Y) gira no Z local permitido',
      rotTopZ.effective === 'z' && rotTopZ.lockedAxis === 'z'
        && rotTopZ.attr === 'z'
        && Math.abs(deltaTopZ.angle - 60) < 1
        && axisDot(deltaTopZ.axis, axisTopZ) > 0.999,
      { effective: rotTopZ.effective, locked: rotTopZ.lockedAxis, delta: deltaTopZ });

    // vista Usuario: os tres eixos continuam permitidos
    await evaluate(`window.Dweb.Store.setRotateAxis('y')`);
    const rotUserY = await rotDrag('user', 120, 0);
    const deltaUserY = quatDelta(rotUserY.before.quat, rotUserY.after.quat);
    const axisUserY = rotateVecByQuat(rotUserY.before.quat, [0, 1, 0]);
    check('vista Usuario gira no Y local (os tres eixos sao permitidos)',
      rotUserY.activeView === true && rotUserY.effective === 'y'
        && rotUserY.lockedAxis === 'y' && rotUserY.attr === 'y'
        && Math.abs(deltaUserY.angle - 60) < 1
        && axisDot(deltaUserY.axis, axisUserY) > 0.999,
      { effective: rotUserY.effective, locked: rotUserY.lockedAxis, delta: deltaUserY });

    const rotPersistSet = await evaluate(`window.Dweb.Store.setRotateAxis('x')`);
    let rotSaved = null;
    for (let i = 0; i < 30 && rotSaved !== 'x'; i++) {
      await lib.sleep(100);
      rotSaved = await evaluate(`(function(){
        var raw = window.localStorage.getItem('dweb.settings.v1');
        var data = raw ? JSON.parse(raw) : null;
        return data ? data.rotateAxis : null;
      })()`);
    }
    check('eixo da rotacao persiste no localStorage',
      rotPersistSet === true && rotSaved === 'x', rotSaved);

    const rotCleanup = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var info = window.__rotTest;
      var temp = info ? store.getSolid(info.id) : null;
      if (temp) { App.deleteSolid(temp.id); }
      store.setEditTool('move');
      store.setRotateAxis('y');
      App.getViewport('front').setActive();
      var prev = (info && info.prevId) ? store.getSolid(info.prevId) : null;
      store.select(prev ? prev.id : null);
      App.frameAll();
      window.Dweb.UI.refresh();
      App.redraw();
      var tags = Array.prototype.slice.call(document.querySelectorAll('.vp-rotate-tag'));
      var result = {
        removed: !temp || !store.getSolid(info.id),
        prevSelected: !prev || store.getSelected() === prev,
        tool: store.settings.editTool,
        axis: store.getRotateAxis(),
        hidden: tags.every(function(t){ return t.hidden; }),
        solids: store.solids.length
      };
      delete window.__rotTest;
      return result;
    })()`);
    check('estado da rotacao e da cena e limpo ao final',
      rotCleanup.removed === true && rotCleanup.prevSelected === true
        && rotCleanup.tool === 'move' && rotCleanup.axis === 'y'
        && rotCleanup.hidden === true, rotCleanup);

    console.log('\n[6d] Anexar (attach) e Separar (detach) solidos');

    const combineSetup = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;

      var combine = document.getElementById('tool-combine');
      var placement = {
        exists: !!combine,
        insideTransform: !!combine && !!combine.closest('#obj-transform'),
        insideModify: !!combine && !!combine.closest('#acc-modify-body'),
        labels: Array.prototype.slice.call(document.querySelectorAll('#tool-combine .btn'))
          .map(function(b){ return b.textContent.trim(); }),
        title: combine ? combine.querySelector('h3').textContent.trim() : null
      };

      var prev = store.getSelected();
      var orig = store.solids.map(function(s){ return { id: s.id, name: s.name }; });

      // dois solidos temporarios; os originais continuam intactos
      var a = App.addPrimitive('box', 20);
      var b = App.addPrimitive('pyramid', 10);
      b.mesh.position.set(30, 0, 0);
      b.mesh.rotation.set(0, Math.PI / 2, 0);
      b.mesh.scale.set(1.5, 2, 0.75);
      store.setSolidColor(b.id, '#e05050');
      store.touchTransform(b);

      function localBox(solid){
        var g = solid.mesh.geometry;
        if (!g.boundingBox) { g.computeBoundingBox(); }
        return [g.boundingBox.min.toArray(), g.boundingBox.max.toArray()];
      }
      function worldBox(solid){
        var g = solid.mesh.geometry;
        if (!g.boundingBox) { g.computeBoundingBox(); }
        return g.boundingBox.clone().applyMatrix4(solid.mesh.matrixWorld);
      }
      function snapshot(solid){
        var g = solid.mesh.geometry;
        var wb = worldBox(solid);
        return {
          name: solid.name, color: solid.color, triangles: solid.triangles,
          vertices: g.index ? g.index.count : g.attributes.position.count,
          local: localBox(solid),
          world: [wb.min.toArray(), wb.max.toArray()],
          pos: solid.mesh.position.toArray()
        };
      }

      window.__combine = {
        prevId: prev ? prev.id : null,
        orig: orig,
        aId: a.id,
        bId: b.id,
        snapA: snapshot(a),
        snapB: snapshot(b)
      };

      // 1) selecao simples: Anexar e Separar ficam desabilitados
      store.select(a.id);
      var single = {
        rows: document.querySelectorAll('.obj-row').length,
        selected: document.querySelectorAll('.obj-row.selected').length,
        attachDisabled: document.getElementById('btn-obj-attach').disabled,
        detachDisabled: document.getElementById('btn-obj-detach').disabled,
        subtractDisabled: document.getElementById('btn-obj-subtract').disabled,
        badge: document.getElementById('modify-badge').textContent
      };

      // 2) Ctrl+clique no B pela LISTA soma a selecao (base continua A)
      var rowB = document.querySelector('.obj-row[data-id="' + b.id + '"]');
      rowB.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      var listAdd = {
        names: store.getSelection().map(function(s){ return s.name; }),
        anchorIsA: store.getSelected() === a,
        rowsSelected: document.querySelectorAll('.obj-row.selected').length,
        attachDisabled: document.getElementById('btn-obj-attach').disabled,
        detachDisabled: document.getElementById('btn-obj-detach').disabled,
        subtractDisabled: document.getElementById('btn-obj-subtract').disabled,
        badge: document.getElementById('modify-badge').textContent
      };

      // 3) Ctrl+clique no B de novo retira o B (a lista e' redesenhada a cada selecao)
      document.querySelector('.obj-row[data-id="' + b.id + '"]')
        .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      var listRemove = {
        names: store.getSelection().map(function(s){ return s.name; }),
        anchorIsA: store.getSelected() === a
      };

      return {
        placement: placement, single: single, listAdd: listAdd, listRemove: listRemove,
        snapA: window.__combine.snapA, snapB: window.__combine.snapB,
        nameA: window.__combine.snapA.name, nameB: window.__combine.snapB.name
      };
    })()`);

    check('grupo "Combinar solidos" (Anexar / Separar / Subtrair) dentro do MODIFICAR',
      combineSetup.placement.exists === true && combineSetup.placement.insideTransform === true
        && combineSetup.placement.insideModify === true
        && combineSetup.placement.labels.join('|') === 'Anexar|Separar|Subtrair', combineSetup.placement);
    check('com 1 selecionado, Anexar, Separar e Subtrair ficam desabilitados',
      combineSetup.single.selected === 1 && combineSetup.single.attachDisabled === true
        && combineSetup.single.detachDisabled === true
        && combineSetup.single.subtractDisabled === true, combineSetup.single);
    check('Ctrl+clique na lista soma o solido a selecao (base = primeiro)',
      combineSetup.listAdd.names.join('|') === combineSetup.nameA + '|' + combineSetup.nameB
        && combineSetup.listAdd.anchorIsA === true && combineSetup.listAdd.rowsSelected === 2
        && combineSetup.listAdd.attachDisabled === false && combineSetup.listAdd.detachDisabled === true
        && combineSetup.listAdd.subtractDisabled === false
        && combineSetup.listAdd.badge === combineSetup.nameA + ' +1', combineSetup.listAdd);
    check('Ctrl+clique de novo retira da selecao',
      combineSetup.listRemove.names.join('|') === combineSetup.nameA
        && combineSetup.listRemove.anchorIsA === true, combineSetup.listRemove);

    const combineView = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var info = window.__combine;
      var a = store.getSolid(info.aId), b = store.getSolid(info.bId);

      var vp = App.getViewport('front');
      vp.refreshRect();
      var g = b.mesh.geometry;
      if (!g.boundingBox) { g.computeBoundingBox(); }
      var boxB = g.boundingBox.clone().applyMatrix4(b.mesh.matrixWorld);
      vp.frameBox(boxB);

      var r = vp.body.getBoundingClientRect();
      var center = boxB.getCenter(new THREE.Vector3()).project(vp.camera);
      var cx = r.left + (center.x + 1) / 2 * r.width;
      var cy = r.top + (1 - center.y) / 2 * r.height;

      function pev(type, buttons){
        return new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: cx, clientY: cy,
          pointerId: 7, pointerType: 'mouse', button: 0, buttons: buttons,
          ctrlKey: true, isPrimary: true
        });
      }

      var picked = vp.pick(cx, cy);
      var posBefore = b.mesh.position.toArray();
      vp.body.dispatchEvent(pev('pointerdown', 1));
      window.dispatchEvent(pev('pointerup', 0));
      var viewAdd = {
        picked: picked ? picked.solid.name : null,
        names: store.getSelection().map(function(s){ return s.name; }),
        anchorIsA: store.getSelected() === a,
        dragging: !!vp.drag,
        moved: JSON.stringify(posBefore) !== JSON.stringify(b.mesh.position.toArray())
      };

      vp.body.dispatchEvent(pev('pointerdown', 1));
      window.dispatchEvent(pev('pointerup', 0));
      var viewRemove = {
        names: store.getSelection().map(function(s){ return s.name; }),
        anchorIsA: store.getSelected() === a
      };

      // termina com [A, B] selecionados (base = A)
      vp.body.dispatchEvent(pev('pointerdown', 1));
      window.dispatchEvent(pev('pointerup', 0));
      var ready = {
        names: store.getSelection().map(function(s){ return s.name; }),
        attachDisabled: document.getElementById('btn-obj-attach').disabled
      };

      return { viewAdd: viewAdd, viewRemove: viewRemove, ready: ready };
    })()`);

    check('Ctrl+clique na vista soma o solido sem iniciar arraste',
      combineView.viewAdd.picked === combineSetup.nameB
        && combineView.viewAdd.names.join('|') === combineSetup.nameA + '|' + combineSetup.nameB
        && combineView.viewAdd.anchorIsA === true && combineView.viewAdd.dragging === false
        && combineView.viewAdd.moved === false, combineView.viewAdd);
    check('Ctrl+clique na vista tambem retira da selecao',
      combineView.viewRemove.names.join('|') === combineSetup.nameA
        && combineView.viewRemove.anchorIsA === true, combineView.viewRemove);
    check('com 2 selecionados o Anexar e habilitado',
      combineView.ready.names.join('|') === combineSetup.nameA + '|' + combineSetup.nameB
        && combineView.ready.attachDisabled === false, combineView.ready);

    const attachRun = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var info = window.__combine;
      var snapA = info.snapA, snapB = info.snapB;
      var a = store.getSolid(info.aId), b = store.getSolid(info.bId);

      // selecao [A, B] (base = A) e clique no BOTAO Anexar do painel Modificar
      store.select(a.id);
      store.toggleSelect(b.id);
      var btn = document.getElementById('btn-obj-attach');
      var before = {
        solids: store.solids.length,
        attachDisabled: btn.disabled,
        names: store.getSelection().map(function(s){ return s.name; })
      };

      btn.click();

      var comp = store.getSelected();
      var g = comp.mesh.geometry;
      if (!g.boundingBox) { g.computeBoundingBox(); }
      var wb = g.boundingBox.clone().applyMatrix4(comp.mesh.matrixWorld);

      return {
        before: before,
        solids: store.solids.length,
        comp: {
          id: comp.id,
          isA: comp.id === info.aId,
          name: comp.name,
          color: comp.color,
          triangles: comp.triangles,
          primitive: comp.primitive,
          parts: comp.parts ? comp.parts.map(function(p){
            return { name: p.name, color: p.color, start: p.start, count: p.count };
          }) : null,
          pos: comp.mesh.position.toArray(),
          world: [wb.min.toArray(), wb.max.toArray()],
          indexed: !!g.index,
          vertices: g.attributes.position.count
        },
        selectionIds: store.selectionIds.slice(),
        rows: document.querySelectorAll('.obj-row').length,
        rowsSelected: document.querySelectorAll('.obj-row.selected').length,
        attachDisabled: btn.disabled,
        detachDisabled: document.getElementById('btn-obj-detach').disabled,
        badge: document.getElementById('modify-badge').textContent,
        hint: document.getElementById('tess-hint').textContent,
        hintVisible: !document.getElementById('tess-hint').hidden,
        status: document.getElementById('status-msg').textContent
      };
    })()`);

    const unionMin = [0, 1, 2].map((i) =>
      Math.min(combineSetup.snapA.world[0][i], combineSetup.snapB.world[0][i]));
    const unionMax = [0, 1, 2].map((i) =>
      Math.max(combineSetup.snapA.world[1][i], combineSetup.snapB.world[1][i]));

    check('Anexar so age com 2+ selecionados e usa a base como hospedeira',
      attachRun.before.solids === 4 && attachRun.before.attachDisabled === false
        && attachRun.before.names.join('|') === combineSetup.nameA + '|' + combineSetup.nameB,
      attachRun.before);
    check('fusao reduz a cena em 1 solido (base mantem id, nome, cor e transformacao)',
      attachRun.solids === 3 && attachRun.comp.isA === true
        && attachRun.comp.name === combineSetup.nameA
        && attachRun.comp.color === combineSetup.snapA.color
        && sameVec(attachRun.comp.pos, combineSetup.snapA.pos, 1e-6), attachRun.comp);
    check('malha fundida soma os triangulos e vira nao indexada sem primitiva',
      attachRun.comp.triangles === combineSetup.snapA.triangles + combineSetup.snapB.triangles
        && attachRun.comp.vertices === combineSetup.snapA.vertices + combineSetup.snapB.vertices
        && attachRun.comp.indexed === false && attachRun.comp.primitive === null,
      attachRun.comp);
    check('partes registradas em ordem (nome, cor e faixas contiguas)',
      !!attachRun.comp.parts && attachRun.comp.parts.length === 2
        && attachRun.comp.parts.map(function(p){ return p.name; }).join('|')
          === combineSetup.nameA + '|' + combineSetup.nameB
        && attachRun.comp.parts[1].color === '#e05050'
        && attachRun.comp.parts[0].start === 0
        && attachRun.comp.parts[0].count === combineSetup.snapA.vertices
        && attachRun.comp.parts[1].start === combineSetup.snapA.vertices
        && attachRun.comp.parts[1].count === combineSetup.snapB.vertices,
      attachRun.comp.parts);
    check('geometria das partes foi levada para o espaco da base (bbox = uniao A+B)',
      sameVec(attachRun.comp.world[0], unionMin, 1e-3)
        && sameVec(attachRun.comp.world[1], unionMax, 1e-3),
      [attachRun.comp.world, unionMin, unionMax]);
    check('pos-anexar: selecao simples, Separar habilitado e aviso de composto',
      attachRun.selectionIds.length === 1 && attachRun.rows === 3
        && attachRun.rowsSelected === 1 && attachRun.attachDisabled === true
        && attachRun.detachDisabled === false && attachRun.badge === combineSetup.nameA
        && attachRun.hintVisible === true && /composto/i.test(attachRun.hint)
        && /reuniu 2 elementos/i.test(attachRun.status),
      { rows: attachRun.rows, badge: attachRun.badge, hint: attachRun.hint, status: attachRun.status });

    console.log('\n[6e] Separar (detach) preserva nome, cor e transformacao');

    const detachRun = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var info = window.__combine;
      var comp = store.getSelected();
      var compId = comp.id;
      var compTriangles = comp.triangles;

      // transforma o composto antes de separar (deve ser preservado)
      comp.mesh.position.set(-10, 5, 20);
      comp.mesh.rotation.set(0, Math.PI / 2, 0);
      comp.mesh.scale.set(2, 1, 1);
      store.touchTransform(comp);
      comp.mesh.updateMatrixWorld(true);
      var world = comp.mesh.matrixWorld.clone();
      var partMatrices = comp.parts.map(function(p){ return p.matrix.clone(); });

      // separar um solido que nao e composto nao faz nada
      var orig = store.getSolid(info.prevId) || store.solids[0];
      store.select(orig.id);
      var nonComposite = {
        detachDisabled: document.getElementById('btn-obj-detach').disabled,
        noopNull: store.detachSelected() === null
      };

      // volta ao composto e usa o BOTAO Separar do painel Modificar
      store.select(compId);
      var btn = document.getElementById('btn-obj-detach');
      var beforeDetach = {
        detachDisabled: btn.disabled,
        solids: store.solids.length,
        badge: document.getElementById('modify-badge').textContent
      };
      btn.click();

      var created = store.solids.filter(function(s){
        return s.name === info.snapA.name || s.name === info.snapB.name;
      });

      function boxArrays(box){ return [box.min.toArray(), box.max.toArray()]; }
      function solidWorldBox(solid){
        var g2 = solid.mesh.geometry;
        if (!g2.boundingBox) { g2.computeBoundingBox(); }
        return g2.boundingBox.clone().applyMatrix4(solid.mesh.matrixWorld);
      }
      function expectedBox(localBoxArr, partMatrix){
        var box = new THREE.Box3(
          new THREE.Vector3().fromArray(localBoxArr[0]),
          new THREE.Vector3().fromArray(localBoxArr[1])
        );
        var m = new THREE.Matrix4().multiplyMatrices(world, partMatrix);
        return boxArrays(box.applyMatrix4(m));
      }

      return {
        nonComposite: nonComposite,
        beforeDetach: beforeDetach,
        solids: store.solids.length,
        compStillThere: store.solids.some(function(s){ return s.id === compId; }),
        compTriangles: compTriangles,
        created: created.map(function(solid){
          return {
            name: solid.name, color: solid.color, triangles: solid.triangles,
            primitive: solid.primitive, parts: solid.parts,
            world: boxArrays(solidWorldBox(solid)),
            pos: solid.mesh.position.toArray()
          };
        }),
        expected: [
          expectedBox(info.snapA.local, partMatrices[0]),
          expectedBox(info.snapB.local, partMatrices[1])
        ],
        selected: store.getSelected() ? store.getSelected().name : null,
        rows: document.querySelectorAll('.obj-row').length,
        rowsSelected: document.querySelectorAll('.obj-row.selected').length,
        attachDisabled: document.getElementById('btn-obj-attach').disabled,
        detachDisabled: document.getElementById('btn-obj-detach').disabled,
        badge: document.getElementById('modify-badge').textContent,
        status: document.getElementById('status-msg').textContent,
        nameA: info.snapA.name,
        nameB: info.snapB.name
      };
    })()`);

    check('Separar fica desabilitado e nao faz nada fora de um composto',
      detachRun.nonComposite.detachDisabled === true && detachRun.nonComposite.noopNull === true,
      detachRun.nonComposite);
    check('Separar remove o composto e devolve um solido por elemento',
      detachRun.beforeDetach.detachDisabled === false && detachRun.beforeDetach.solids === 3
        && detachRun.beforeDetach.badge === combineSetup.nameA
        && detachRun.solids === 4 && detachRun.compStillThere === false
        && detachRun.created.length === 2 && detachRun.selected === detachRun.nameA
        && detachRun.rows === 4 && detachRun.rowsSelected === 1
        && detachRun.detachDisabled === true && detachRun.attachDisabled === true
        && detachRun.badge === detachRun.nameA, detachRun);
    check('elementos voltam com nome, cor, triangulos e sem receita de primitiva',
      detachRun.created[0].name === combineSetup.nameA
        && detachRun.created[1].name === combineSetup.nameB
        && detachRun.created[0].color === combineSetup.snapA.color
        && detachRun.created[1].color === '#e05050'
        && detachRun.created[0].triangles === combineSetup.snapA.triangles
        && detachRun.created[1].triangles === combineSetup.snapB.triangles
        && detachRun.created[0].triangles + detachRun.created[1].triangles === detachRun.compTriangles
        && detachRun.created[0].primitive === null && detachRun.created[1].primitive === null
        && detachRun.created[0].parts === null && detachRun.created[1].parts === null,
      detachRun.created);
    check('transformacao aplicada no composto e preservada nos elementos (mundo)',
      sameVec(detachRun.created[0].world[0], detachRun.expected[0][0], 1e-3)
        && sameVec(detachRun.created[0].world[1], detachRun.expected[0][1], 1e-3)
        && sameVec(detachRun.created[1].world[0], detachRun.expected[1][0], 1e-3)
        && sameVec(detachRun.created[1].world[1], detachRun.expected[1][1], 1e-3),
      { got: detachRun.created.map((c) => c.world), expected: detachRun.expected });
    check('statusbar avisa a separacao',
      /Separado em 2/i.test(detachRun.status), detachRun.status);

    const combineCleanup = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var info = window.__combine;

      // remove os temporarios separados pela interface (lista de solidos)
      [info.snapA.name, info.snapB.name].forEach(function(name){
        var solid = store.findByName(name);
        if (solid) { App.deleteSolid(solid.id); }
      });

      var prev = info.prevId ? store.getSolid(info.prevId) : null;
      store.select(prev ? prev.id : null);
      App.frameAll();
      window.Dweb.UI.refresh();

      return {
        solids: store.solids.length,
        names: store.solids.map(function(s){ return s.name; }),
        origNames: info.orig.map(function(o){ return o.name; }),
        prevKept: !!prev,
        selectedKept: !!prev && store.getSelected() === prev,
        rows: document.querySelectorAll('.obj-row').length
      };
    })()`);

    check('cena volta ao estado anterior (solidos originais e selecao restaurada)',
      combineCleanup.solids === 2 && combineCleanup.prevKept === true
        && combineCleanup.selectedKept === true
        && combineCleanup.names.join('|') === combineCleanup.origNames.join('|')
        && combineCleanup.rows === 2, combineCleanup);

    console.log('\n[6d2] Subtracao booleana de solidos (primeiro menos segundo)');

    const subtractRun = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var prev = store.getSelected();
      var baseCount = store.solids.length;

      var a = App.addPrimitive('box', 20);
      a.mesh.position.set(30, 5, -10);
      store.touchTransform(a);
      store.setSolidColor(a.id, '#c05050');

      var b = App.addPrimitive('box', 20);
      b.mesh.position.set(40, 5, -10);
      store.touchTransform(b);
      store.setSolidColor(b.id, '#4060d0');

      a.mesh.geometry.computeBoundingBox();
      var aLocal = a.mesh.geometry.boundingBox;
      var snap = {
        aId: a.id, bId: b.id, nameA: a.name, nameB: b.name,
        colorA: a.color, materialA: a.materialId,
        trisA: a.triangles, trisB: b.triangles,
        posA: a.mesh.position.toArray(),
        rotA: a.mesh.rotation.toArray().slice(0, 3),
        scaleA: a.mesh.scale.toArray(),
        localA: [aLocal.min.toArray(), aLocal.max.toArray()]
      };

      function boxWorld(solid){
        var g = solid.mesh.geometry;
        if (!g.boundingBox) { g.computeBoundingBox(); }
        return g.boundingBox.clone().applyMatrix4(solid.mesh.matrixWorld);
      }
      function signedVolume(solid){
        var g = solid.mesh.geometry, pos2 = g.attributes.position, idx = g.index;
        var n = idx ? idx.count : pos2.count;
        var p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
        var cr = new THREE.Vector3(), sum = 0;
        for (var i = 0; i + 2 < n; i += 3) {
          var i0 = idx ? idx.getX(i) : i;
          var i1 = idx ? idx.getX(i + 1) : i + 1;
          var i2 = idx ? idx.getX(i + 2) : i + 2;
          p0.fromBufferAttribute(pos2, i0);
          p1.fromBufferAttribute(pos2, i1);
          p2.fromBufferAttribute(pos2, i2);
          cr.crossVectors(p1, p2);
          sum += p0.dot(cr) / 6;
        }
        return Math.abs(sum);
      }

      store.select(a.id);
      var single = {
        disabled: document.getElementById('btn-obj-subtract').disabled,
        title: document.getElementById('btn-obj-subtract').title
      };

      store.toggleSelect(b.id);
      var pair = {
        names: store.getSelection().map(function(s){ return s.name; }),
        disabled: document.getElementById('btn-obj-subtract').disabled,
        title: document.getElementById('btn-obj-subtract').title
      };

      var c = App.addPrimitive('box', 4);
      c.mesh.position.set(-100, 2, -100);
      store.touchTransform(c);
      store.select(a.id);
      store.toggleSelect(b.id);
      store.toggleSelect(c.id);
      var triple = {
        count: store.getSelection().length,
        disabled: document.getElementById('btn-obj-subtract').disabled,
        result: store.subtractSelected(),
        error: store.getBooleanError()
      };
      App.deleteSolid(c.id);
      store.selectMany([a.id, b.id]);

      var before = { solids: store.solids.length, rows: document.querySelectorAll('.obj-row').length };
      document.getElementById('btn-obj-subtract').click();

      var host = store.getSolid(a.id);
      var local = host ? host.mesh.geometry.boundingBox : null;
      if (host && !local) { host.mesh.geometry.computeBoundingBox(); local = host.mesh.geometry.boundingBox; }
      var world = host ? boxWorld(host) : null;
      var result = {
        solids: store.solids.length,
        rows: document.querySelectorAll('.obj-row').length,
        rowsSelected: document.querySelectorAll('.obj-row.selected').length,
        isSelected: !!host && store.getSelected() === host,
        selectionCount: store.getSelection().length,
        toolGone: !store.getSolid(b.id),
        name: host ? host.name : null,
        color: host ? host.color : null,
        materialId: host ? host.materialId : null,
        pos: host ? host.mesh.position.toArray() : null,
        rot: host ? host.mesh.rotation.toArray().slice(0, 3) : null,
        scale: host ? host.mesh.scale.toArray() : null,
        triangles: host ? host.triangles : null,
        primitive: host ? host.primitive : 'missing',
        parts: host ? host.parts : 'missing',
        indexed: host ? !!host.mesh.geometry.index : null,
        local: local ? [local.min.toArray(), local.max.toArray()] : null,
        world: world ? [world.min.toArray(), world.max.toArray()] : null,
        volume: host ? signedVolume(host) : null,
        subtractDisabled: document.getElementById('btn-obj-subtract').disabled,
        badge: document.getElementById('modify-badge').textContent,
        status: document.getElementById('status-msg').textContent
      };

      var undoOk = store.undo();
      var ua = store.getSolid(a.id), ub = store.getSolid(b.id);
      var undo = {
        ok: undoOk,
        solids: store.solids.length,
        aRestored: !!ua, bRestored: !!ub,
        trisA: ua ? ua.triangles : null, trisB: ub ? ub.triangles : null,
        colorA: ua ? ua.color : null, colorB: ub ? ub.color : null
      };
      var redoOk = store.redo();
      var ra = store.getSolid(a.id);
      var redo = {
        ok: redoOk,
        solids: store.solids.length,
        toolGone: !store.getSolid(b.id),
        triangles: ra ? ra.triangles : null
      };

      window.__subtract = { baseCount: baseCount, prevId: prev ? prev.id : null, aId: a.id, bId: b.id };
      return { snap: snap, single: single, pair: pair, triple: triple, before: before, result: result, undo: undo, redo: redo };
    })()`);

    check('botao Subtrair: com 1 selecionado fica desabilitado',
      subtractRun.single.disabled === true && /exatamente dois/i.test(subtractRun.single.title),
      subtractRun.single);
    check('com 2 selecionados (A base + B ferramenta) o Subtrair habilita e cita a ordem',
      subtractRun.pair.names.join('|') === subtractRun.snap.nameA + '|' + subtractRun.snap.nameB
        && subtractRun.pair.disabled === false
        && subtractRun.pair.title.indexOf(subtractRun.snap.nameA) >= 0
        && subtractRun.pair.title.indexOf(subtractRun.snap.nameB) >= 0, subtractRun.pair);
    check('com 3 selecionados o Subtrair desabilita e nao altera a cena',
      subtractRun.triple.count === 3 && subtractRun.triple.disabled === true
        && subtractRun.triple.result === null && /exatamente dois/i.test(subtractRun.triple.error),
      subtractRun.triple);
    check('A − B reduz a cena em 1 solido (A mantem id, nome, cor, material e selecao)',
      subtractRun.before.solids === subtractRun.result.solids + 1
        && subtractRun.result.toolGone === true
        && subtractRun.result.isSelected === true
        && subtractRun.result.selectionCount === 1
        && subtractRun.result.rowsSelected === 1 && subtractRun.result.rows === subtractRun.result.solids
        && subtractRun.result.name === subtractRun.snap.nameA
        && subtractRun.result.color === subtractRun.snap.colorA
        && subtractRun.result.materialId === subtractRun.snap.materialA
        && subtractRun.result.badge === subtractRun.snap.nameA
        && subtractRun.result.subtractDisabled === true, subtractRun.result);
    check('transformacao de A preservada (posicao, rotacao e escala)',
      sameVec(subtractRun.result.pos, subtractRun.snap.posA, 1e-6)
        && sameVec(subtractRun.result.rot, subtractRun.snap.rotA, 1e-6)
        && sameVec(subtractRun.result.scale, subtractRun.snap.scaleA, 1e-6),
      [subtractRun.result.pos, subtractRun.result.rot, subtractRun.result.scale]);
    check('malha resultante e nao indexada, sem primitiva/partes e com triangulos',
      subtractRun.result.indexed === false && subtractRun.result.primitive === null
        && subtractRun.result.parts === null
        && subtractRun.result.triangles > 0, subtractRun.result);
    check('volume e caixas: metade de A (4000), local x[-10,0], mundo x[20,30]',
      Math.abs(subtractRun.result.volume - 4000) < 1
        && sameVec(subtractRun.result.local[0], [-10, -10, -10], 1e-2)
        && sameVec(subtractRun.result.local[1], [0, 10, 10], 1e-2)
        && sameVec(subtractRun.result.world[0], [20, -5, -20], 1e-2)
        && sameVec(subtractRun.result.world[1], [30, 15, 0], 1e-2),
      { volume: subtractRun.result.volume, local: subtractRun.result.local, world: subtractRun.result.world });
    check('statusbar avisa a subtracao com os nomes dos dois solidos',
      subtractRun.result.status.indexOf(subtractRun.snap.nameA) >= 0
        && subtractRun.result.status.indexOf(subtractRun.snap.nameB) >= 0
        && /triângulos/.test(subtractRun.result.status), subtractRun.result.status);
    check('desfazer devolve A e B (triangulos e cores originais) e refazer o resultado',
      subtractRun.undo.ok === true && subtractRun.undo.solids === subtractRun.before.solids
        && subtractRun.undo.aRestored === true && subtractRun.undo.bRestored === true
        && subtractRun.undo.trisA === subtractRun.snap.trisA
        && subtractRun.undo.trisB === subtractRun.snap.trisB
        && subtractRun.undo.colorA === subtractRun.snap.colorA
        && subtractRun.undo.colorB === '#4060d0'
        && subtractRun.redo.ok === true && subtractRun.redo.solids === subtractRun.result.solids
        && subtractRun.redo.toolGone === true
        && subtractRun.redo.triangles === subtractRun.result.triangles,
      { undo: subtractRun.undo, redo: subtractRun.redo });
    await screenshot('shot-subtrair.png');

    const subtractErrors = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var info = window.__subtract;
      var prev = info.prevId ? store.getSolid(info.prevId) : null;
      var main = store.getSolid(info.aId);
      if (main) { App.deleteSolid(main.id); }
      var baseCount = store.solids.length;
      var beforeNames = store.solids.map(function(s){ return s.name; });

      var a = App.addPrimitive('box', 10);
      var b = App.addPrimitive('box', 10);
      store.select(a.id);
      store.toggleSelect(b.id);
      var before = store.solids.length;
      var aTris = a.triangles;

      // B identico a A: a subtracao esvaziaria o primeiro solido
      var cover = store.subtractSelected();
      var coverState = {
        result: cover, error: store.getBooleanError(),
        solids: store.solids.length, bKept: !!store.getSolid(b.id), aTris: a.triangles
      };

      // B afastado de A: sem interseccao
      b.mesh.position.x += 50;
      store.touchTransform(b);
      store.selectMany([a.id, b.id]);
      var disjoint = store.subtractSelected();
      var disjointState = {
        result: disjoint, error: store.getBooleanError(),
        solids: store.solids.length, bKept: !!store.getSolid(b.id), aTris: a.triangles
      };

      App.deleteSolid(a.id);
      App.deleteSolid(b.id);
      store.select(prev ? prev.id : null);
      App.frameAll();
      window.Dweb.UI.refresh();
      return {
        coverState: coverState, disjointState: disjointState,
        before: before, aTris: aTris, baseCount: baseCount,
        finalCount: store.solids.length,
        finalNames: store.solids.map(function(s){ return s.name; }),
        beforeNames: beforeNames,
        prevKept: !!prev && store.getSelected() === prev,
        rows: document.querySelectorAll('.obj-row').length
      };
    })()`);

    check('B cobrindo todo A: erro claro e cena intacta',
      subtractErrors.coverState.result === null
        && subtractErrors.coverState.solids === subtractErrors.before
        && subtractErrors.coverState.bKept === true
        && subtractErrors.coverState.aTris === subtractErrors.aTris
        && /esvazia/i.test(subtractErrors.coverState.error), subtractErrors.coverState);
    check('solidos sem interseccao: erro claro e cena intacta',
      subtractErrors.disjointState.result === null
        && subtractErrors.disjointState.solids === subtractErrors.before
        && subtractErrors.disjointState.bKept === true
        && subtractErrors.disjointState.aTris === subtractErrors.aTris
        && /não se intersectam/i.test(subtractErrors.disjointState.error),
      subtractErrors.disjointState);
    check('cena volta ao estado anterior (solidos, nomes, selecao e linhas)',
      subtractErrors.finalCount === subtractErrors.baseCount
        && subtractErrors.finalNames.join('|') === subtractErrors.beforeNames.join('|')
        && subtractErrors.prevKept === true
        && subtractErrors.rows === subtractErrors.baseCount, subtractErrors);

    console.log('\n[7] Transformacao numerica pelo painel');
    const typed = await evaluate(`(function(){
      var x = document.querySelector('input[data-prop="position"][data-axis="x"]');
      x.value = '42,5';
      x.dispatchEvent(new Event('change', { bubbles: true }));
      var ry = document.querySelector('input[data-prop="rotation"][data-axis="y"]');
      ry.value = '90';
      ry.dispatchEvent(new Event('change', { bubbles: true }));
      var s = window.Dweb.Store.getSelected();
      return { px: s.mesh.position.x, rotY: Math.round(s.mesh.rotation.y * 180 / Math.PI),
               fieldX: document.querySelector('input[data-prop="position"][data-axis="x"]').value };
    })()`);
    check('X = 42.5 (aceita virgula)', Math.abs(typed.px - 42.5) < 1e-6, typed.px);
    check('rotacao Y = 90 graus', typed.rotY === 90, typed.rotY);
    check('campo normalizado', Number(typed.fieldX) === 42.5, typed.fieldX);

    console.log('\n[8] Duplicar e excluir');
    const dup = await evaluate(`(function(){
      var before = window.Dweb.Store.getSelected();
      var info = {
        tris: before.triangles,
        hasPrimitive: !!before.primitive,
        target: before.primitive ? before.primitive.target : null
      };
      document.getElementById('btn-obj-duplicate').click();
      var after = window.Dweb.Store.getSelected();
      return { solids: window.Dweb.Store.solids.length, rows: document.querySelectorAll('.obj-row').length,
               name: after.name, sourceTris: info.tris, tris: after.triangles,
               primitiveCopied: info.hasPrimitive
                 ? (!!after.primitive && after.primitive.target === info.target) : null };
    })()`);
    check('duplicou (3 solidos)', dup.solids === 3 && dup.rows === 3, dup);
    check('copia com a mesma contagem de triangulos', dup.tris === dup.sourceTris, dup);
    check('copia mantem a receita da primitiva (quando houver)',
      dup.primitiveCopied === null || dup.primitiveCopied === true, dup);

    const del = await evaluate(`(function(){
      document.getElementById('btn-obj-delete').click();
      return window.Dweb.Store.solids.length;
    })()`);
    check('excluiu (2 solidos)', del === 2, del);


    console.log('\n[9] Exportacao STL (memoria + round-trip)');
    const exp = await evaluate(`(function(){
      var list = window.Dweb.Store.exportList('all');
      var bin = window.Dweb.STLIO.toBinary(list, 'teste');
      var ascii = window.Dweb.STLIO.toAscii(list);
      var parsed = window.Dweb.STLIO.parse(bin);
      var total = list.reduce(function(acc, s){
        return acc + window.Dweb.Primitives.triangleCount(s.mesh.geometry);
      }, 0);
      return { bytes: bin.byteLength, asciiLen: ascii.length, triangles: parsed.triangleCount, total: total };
    })()`);
    check('binario com tamanho correto (84 + 50*n)', exp.bytes === 84 + exp.total * 50, exp);
    check('ASCII gerado', exp.asciiLen > 100, exp.asciiLen);
    check('triangulos do round-trip batem', exp.triangles === exp.total, exp);

    console.log('\n[10] Download real dos arquivos STL');
    const expectedTris = await evaluate(`(function(){
      var total = 0;
      window.Dweb.Store.solids.forEach(function(s){ total += s.triangles; });
      return total;
    })()`);
    await evaluate(`(function(){
      document.getElementById('btn-save-bin').click();
      document.getElementById('btn-save-ascii').click();
      return true;
    })()`);
    // os downloads sao assincronos: espera ate 6 s pelos 2 arquivos (sem .crdownload)
    let downloads = [];
    for (let i = 0; i < 60; i++) {
      downloads = fs.readdirSync(DOWNLOAD_DIR).filter((f) => f.toLowerCase().endsWith('.stl'));
      if (downloads.length === 2) break;
      await lib.sleep(100);
    }
    check('2 arquivos STL gravados', downloads.length === 2, downloads);

    const binFile = downloads.filter((f) => !/-ascii/i.test(f))[0];
    const asciiFile = downloads.filter((f) => /-ascii/i.test(f))[0];
    check('arquivo binario presente', !!binFile, downloads);
    check('arquivo ASCII presente', !!asciiFile, downloads);

    if (binFile) {
      const buf = fs.readFileSync(path.join(DOWNLOAD_DIR, binFile));
      const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const count = view.getUint32(80, true);
      check('binario: tamanho = 84 + 50*n', buf.length === 84 + count * 50, { bytes: buf.length, count: count });
      check('binario: triangulos = ' + expectedTris + ' (cena inteira)', count === expectedTris, count);
    }

    if (asciiFile) {
      const txt = fs.readFileSync(path.join(DOWNLOAD_DIR, asciiFile), 'utf8');
      check('ascii: comeca com "solid"', /^solid /.test(txt), txt.slice(0, 20));
      check('ascii: facetas = ' + expectedTris, (txt.match(/endfacet/g) || []).length === expectedTris,
        (txt.match(/endfacet/g) || []).length);
      check('ascii: dois solidos (cubo + piramide)', (txt.match(/^endsolid /gm) || []).length === 2);
    }

    console.log('\n[11] Tela cheia por vista + persistencia');
    const maxUi = await evaluate(`(function(){
      var btns = Array.prototype.slice.call(document.querySelectorAll('.vp-max'));
      return {
        total: btns.length,
        textos: btns.map(function(b){ return b.textContent.replace(/\\s+/g, ' ').trim(); }),
        pressed: btns.map(function(b){ return b.getAttribute('aria-pressed'); })
      };
    })()`);
    check('um botao de tela cheia por vista', maxUi.total === 4, maxUi.total);
    check('botoes iniciam como Tela cheia',
      maxUi.textos.every(function(t){ return /Tela cheia/.test(t); }) &&
      maxUi.pressed.every(function(p){ return p === 'false'; }), maxUi);

    const maxCycle = await evaluate(`(function(){
      var ids = ['top','front','right','user'];
      var cont = document.getElementById('viewports');
      var out = {};
      function visiveis(){
        return Array.prototype.filter.call(document.querySelectorAll('.vp-pane'), function(p){
          return getComputedStyle(p).display !== 'none';
        }).map(function(p){ return p.getAttribute('data-view'); });
      }
      ids.forEach(function(id){
        var btn = document.querySelector('.vp-max[data-max="' + id + '"]');
        var label = btn.querySelector('.vp-max-text');
        btn.click();
        var entrou = {
          maxed: cont.classList.contains('maxed'),
          visiveis: visiveis(),
          texto: label.textContent.replace(/\\s+/g, ' ').trim(),
          pressed: btn.getAttribute('aria-pressed'),
          dataMax: cont.getAttribute('data-max-view'),
          api: window.Dweb.App.getMaximizedView()
        };
        btn.click();
        var saiu = {
          maxed: cont.classList.contains('maxed'),
          visiveis: visiveis(),
          texto: label.textContent.replace(/\\s+/g, ' ').trim(),
          pressed: btn.getAttribute('aria-pressed'),
          outrosPressed: Array.prototype.some.call(document.querySelectorAll('.vp-max'), function(b){
            return b.getAttribute('aria-pressed') === 'true';
          })
        };
        out[id] = { entrou: entrou, saiu: saiu };
      });
      return out;
    })()`);
    ['top','front','right','user'].forEach(function(id){
      var r = maxCycle[id];
      check('tela cheia na vista ' + id + ' (so ela visivel)',
        r.entrou.maxed && r.entrou.visiveis.length === 1 && r.entrou.visiveis[0] === id &&
        r.entrou.dataMax === id && r.entrou.api === id, r.entrou);
      check('botao vira Voltar as 4 vistas em ' + id,
        r.entrou.texto === 'Voltar às 4 vistas' && r.entrou.pressed === 'true', r.entrou);
      check('botao restaura as 4 telas em ' + id,
        r.saiu.maxed === false && r.saiu.visiveis.length === 4 &&
        r.saiu.texto === 'Tela cheia' && r.saiu.pressed === 'false' && r.saiu.outrosPressed === false,
        r.saiu);
    });

    const maxed = await evaluate(`(function(){
      document.querySelector('.vp-max[data-max="user"]').click();
      var cont = document.getElementById('viewports');
      var visiveis = Array.prototype.filter.call(document.querySelectorAll('.vp-pane'), function(p){
        return getComputedStyle(p).display !== 'none';
      }).map(function(p){ return p.getAttribute('data-view'); });
      return { maxed: cont.classList.contains('maxed'), visiveis: visiveis };
    })()`);
    check('container maximizado', maxed.maxed === true, maxed.maxed);
    check('so a vista Usuario visivel', maxed.visiveis.length === 1 && maxed.visiveis[0] === 'user', maxed.visiveis);
    await lib.sleep(400);
    await screenshot('shot-2-maximizado.png');

    await evaluate(`document.querySelector('.vp-max[data-max="user"]').click()`);
    await lib.sleep(300);

    const restored = await evaluate(`(function(){
      return {
        maxed: document.getElementById('viewports').classList.contains('maxed'),
        visiveis: Array.prototype.filter.call(document.querySelectorAll('.vp-pane'), function(p){
          return getComputedStyle(p).display !== 'none';
        }).length
      };
    })()`);
    check('restaurou as 4 vistas', restored.maxed === false && restored.visiveis === 4, restored);

    const persisted = await evaluate(`(function(){
      var raw = window.localStorage.getItem('dweb.settings.v1');
      return raw ? JSON.parse(raw) : null;
    })()`);
    check('settings persistidos no localStorage',
      !!persisted && persisted.backgrounds && persisted.backgrounds.top === '#331100',
      persisted && persisted.backgrounds);

    console.log('\n[11b] Renderizar vista');
    const renderUi = await evaluate(`(function(){
      var btns = Array.prototype.slice.call(document.querySelectorAll('.vp-render'));
      return {
        total: btns.length,
        ids: btns.map(function(b){ return b.getAttribute('data-render'); }),
        labels: btns.map(function(b){ return b.getAttribute('aria-label'); }),
        texts: btns.map(function(b){ return b.textContent.replace(/\\s+/g, ' ').trim(); })
      };
    })()`);
    check('um botao Renderizar em cada vista',
      renderUi.total === 4
      && renderUi.ids.join('|') === 'top|front|right|user'
      && renderUi.texts.every(function(t){ return /Renderizar$/.test(t); })
      && renderUi.labels[0] === 'Renderizar a vista Superior'
      && renderUi.labels[3] === 'Renderizar a vista Usuário',
      renderUi);

    const renderViews = await evaluate(`(function(){
      var out = {};
      var store = window.Dweb.Store;
      ['top','front','right','user'].forEach(function(id){
        var btn = document.querySelector('.vp-render[data-render="' + id + '"]');
        var gridBefore = store.grid ? store.grid.visible : null;
        var axesBefore = store.axes ? store.axes.visible : null;
        var highlightsBefore = store.solids.map(function(s){
          return s.highlight ? s.highlight.visible : null;
        });
        btn.click();
        var overlay = document.getElementById('render-overlay');
        var img = document.getElementById('render-image');
        var r = {
          open: !overlay.hidden,
          appOpen: window.Dweb.App.isRenderPreviewOpen(),
          title: document.getElementById('render-title').textContent,
          meta: document.getElementById('render-meta').textContent,
          srcPrefix: img.src.slice(0, 22),
          srcLen: img.src.length,
          alt: img.alt,
          status: document.getElementById('status-msg').textContent,
          gridRestored: (store.grid ? store.grid.visible : null) === gridBefore,
          axesRestored: (store.axes ? store.axes.visible : null) === axesBefore,
          highlightsRestored: store.solids.every(function(s, i){
            return (s.highlight ? s.highlight.visible : null) === highlightsBefore[i];
          })
        };
        document.getElementById('btn-render-close').click();
        r.closed = overlay.hidden && !window.Dweb.App.isRenderPreviewOpen();
        out[id] = r;
      });
      return out;
    })()`);
    const renderLabels = { top: 'Superior', front: 'Frontal', right: 'Lateral', user: 'Usuário' };
    ['top', 'front', 'right', 'user'].forEach(function(id){
      const r = renderViews[id];
      check('botao Renderizar da vista ' + id + ' gera PNG limpo e restaura a cena',
        r.open && r.appOpen
        && r.title === 'Render — vista ' + renderLabels[id]
        && /^\d+ × \d+ px$/.test(r.meta)
        && r.srcPrefix === 'data:image/png;base64,'
        && r.srcLen > 5000
        && /renderizada/i.test(r.status)
        && r.gridRestored && r.axesRestored && r.highlightsRestored,
        r);
      check('preview de render da vista ' + id + ' fecha pelo botao',
        r.closed === true, r);
    });

    const renderEsc = await evaluate(`(function(){
      document.querySelector('.vp-render[data-render="front"]').click();
      var overlay = document.getElementById('render-overlay');
      var opened = !overlay.hidden;
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { opened: opened, closed: overlay.hidden && !window.Dweb.App.isRenderPreviewOpen() };
    })()`);
    check('Esc fecha o preview de render', renderEsc.opened && renderEsc.closed, renderEsc);

    const renderFaces = await evaluate(`(async function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var vp = App.getViewport('user');
      var visible = store.visibleSolids();

      // pior caso: vista em aramado e todas as arestas visíveis
      var before = store.solids.map(function(s){
        return {
          wire: s.mesh.material.wireframe,
          edges: s.edges ? s.edges.visible : null
        };
      });
      store.solids.forEach(function(s){
        s.mesh.material.wireframe = true;
        if (s.edges) { s.edges.visible = true; }
      });

      var camBefore = {
        target: vp.target.toArray(),
        distance: vp.distance,
        yaw: vp.yaw,
        pitch: vp.pitch,
        viewHeight: vp.viewHeight,
        aspect: vp.camera.aspect
      };

      var res = App.renderView('user');

      // renderView deve devolver o estado que estava valendo antes do render
      // (inclusive o aramado forçado pelo teste)
      var restored = store.solids.every(function(s){
        return s.mesh.material.wireframe === true
          && (!s.edges || s.edges.visible === true);
      });
      var camAfter = {
        target: vp.target.toArray(),
        distance: vp.distance,
        yaw: vp.yaw,
        pitch: vp.pitch,
        viewHeight: vp.viewHeight,
        aspect: vp.camera.aspect
      };

      // estado forçado pelo teste (renderView restaurou o estado forçado)
      store.solids.forEach(function(s, i){
        s.mesh.material.wireframe = before[i].wire;
        if (s.edges && before[i].edges !== null) { s.edges.visible = before[i].edges; }
      });

      var img = new Image();
      var loaded = await new Promise(function(resolve){
        img.onload = function(){ resolve(true); };
        img.onerror = function(){ resolve(false); };
        img.src = res.dataUrl;
      });
      var metrics = { loaded: loaded, width: img.naturalWidth, height: img.naturalHeight };
      if (loaded) {
        var cv = document.createElement('canvas');
        cv.width = img.naturalWidth;
        cv.height = img.naturalHeight;
        var ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0);
        var data = ctx.getImageData(0, 0, cv.width, cv.height).data;
        var bgHex = store.settings.backgrounds.user || '#161b23';
        var br = parseInt(bgHex.slice(1, 3), 16);
        var bg = parseInt(bgHex.slice(3, 5), 16);
        var bb = parseInt(bgHex.slice(5, 7), 16);
        var nonBg = 0, minX = cv.width - 1, minY = cv.height - 1, maxX = 0, maxY = 0;
        for (var y = 0; y < cv.height; y++) {
          for (var x = 0; x < cv.width; x++) {
            var p = (y * cv.width + x) * 4;
            if (Math.abs(data[p] - br) > 12 || Math.abs(data[p + 1] - bg) > 12
                || Math.abs(data[p + 2] - bb) > 12) {
              nonBg++;
              if (x < minX) { minX = x; }
              if (x > maxX) { maxX = x; }
              if (y < minY) { minY = y; }
              if (y > maxY) { maxY = y; }
            }
          }
        }
        metrics.pixels = cv.width * cv.height;
        metrics.nonBg = nonBg;
        metrics.ratio = nonBg / metrics.pixels;
        metrics.minX = minX;
        metrics.minY = minY;
        metrics.maxX = maxX;
        metrics.maxY = maxY;
      }

      return {
        visibleSolids: visible.length,
        solids: store.solids.length,
        restored: restored,
        camUnchanged: JSON.stringify(camBefore) === JSON.stringify(camAfter),
        camBefore: camBefore,
        camAfter: camAfter,
        metrics: metrics
      };
    })()`);
    check('render mostra faces solidas mesmo com exibicao em aramado',
      renderFaces.restored === true && renderFaces.camUnchanged === true
      && renderFaces.metrics.loaded && renderFaces.metrics.ratio > 0.02,
      renderFaces);
    check('render enquadra todos os solidos visiveis na vista Usuario (sem cortar)',
      renderFaces.visibleSolids >= 2 && renderFaces.solids >= 2
      && renderFaces.metrics.minX >= 4 && renderFaces.metrics.minY >= 4
      && renderFaces.metrics.maxX <= renderFaces.metrics.width - 5
      && renderFaces.metrics.maxY <= renderFaces.metrics.height - 5,
      renderFaces.metrics);

    await evaluate(`document.querySelector('.vp-render[data-render="user"]').click()`);
    await lib.sleep(350);
    await screenshot('shot-render.png');

    const renderSave = await evaluate(`(function(){
      document.getElementById('btn-render-save').click();
      var status = document.getElementById('status-msg').textContent;
      document.getElementById('btn-render-close').click();
      return { status: status, closed: document.getElementById('render-overlay').hidden };
    })()`);
    check('Salvar PNG informa o arquivo gerado',
      /Render salvo: 3dweb-render-user-/.test(renderSave.status) && renderSave.closed,
      renderSave);

    let renderFile = null;
    for (let i = 0; i < 30 && !renderFile; i++) {
      const files = fs.readdirSync(DOWNLOAD_DIR)
        .filter((f) => /^3dweb-render-user-.*\.png$/.test(f));
      if (files.length) { renderFile = files[0]; }
      else { await lib.sleep(100); }
    }
    check('arquivo PNG do render foi baixado', !!renderFile, renderFile);
    if (renderFile) {
      const buf = fs.readFileSync(path.join(DOWNLOAD_DIR, renderFile));
      check('PNG do render valido (assinatura e tamanho)',
        buf.length > 1000 && buf[0] === 0x89 && buf[1] === 0x50
        && buf[2] === 0x4E && buf[3] === 0x47,
        { bytes: buf.length });
    }

    console.log('\n[12] Presets e restauracao de aparencia');
    const presetResult = await evaluate(`(function(){
      var btns = document.querySelectorAll('#bg-presets .preset');
      btns[2].click();
      var afterPreset = window.Dweb.Store.settings.backgrounds;
      document.getElementById('btn-colors-reset').click();
      var afterReset = window.Dweb.Store.settings.backgrounds;
      return { presetCount: btns.length, afterPreset: afterPreset, afterReset: afterReset };
    })()`);
    check('6 presets disponiveis', presetResult.presetCount === 6, presetResult.presetCount);
    check('preset aplicado em todas as vistas',
      presetResult.afterPreset.top === '#000000' && presetResult.afterPreset.user === '#000000',
      presetResult.afterPreset);
    check('restaurar padroes funciona',
      presetResult.afterReset.top === '#161b23' && presetResult.afterReset.user === '#101419',
      presetResult.afterReset);

    console.log('\n[12b] Modulo 2D: desenho, edicao e extrusao');
    const d2open = await evaluate(`(function(){
      document.getElementById('btn-menu').click();
      var item = document.querySelector('#menu-dropdown [data-menu="draw2d"]');
      if (!item) { return { item: false }; }
      item.click();
      var D = window.Dweb.Draw2D;
      var overlay = document.getElementById('draw2d-overlay');
      var canvas = document.getElementById('draw2d-canvas');
      var rect = canvas.getBoundingClientRect();
      return {
        item: true,
        hasApi: !!(D && D.init && D.line && D.square && D.circle && D.arc && D.moveShape
          && D.moveVertex && D.deleteSegment && D.weld && D.extrude && D.getSketch),
        open: !!(D && D.isOpen()),
        visible: !overlay.hidden && getComputedStyle(overlay).display !== 'none',
        menuClosed: document.getElementById('menu-dropdown').hidden,
        canvas: [Math.round(rect.width), Math.round(rect.height)],
        tool: D && D.getTool(),
        pressed: document.querySelector('#draw2d-tools [data-draw-tool="line"]').getAttribute('aria-pressed'),
        tools: document.querySelectorAll('#draw2d-tools [data-draw-tool]').length,
        title: document.getElementById('draw2d-title').textContent.replace(/\\s+/g, ' ').trim(),
        fields: [document.getElementById('draw2d-height').value, document.getElementById('draw2d-thickness').value],
        info: document.getElementById('draw2d-info').textContent
      };
    })()`);
    check('menu "Desenho 2D" abre o overlay com o canvas dimensionado',
      d2open.item === true && d2open.hasApi === true && d2open.open === true
        && d2open.visible === true && d2open.menuClosed === true
        && d2open.canvas[0] > 400 && d2open.canvas[1] > 200,
      d2open);
    check('overlay 2D abre com 7 ferramentas e a Reta ativa',
      d2open.tools === 7 && d2open.tool === 'line' && d2open.pressed === 'true', d2open);
    check('overlay 2D mostra titulo, campos e info inicial',
      /Desenho 2D/.test(d2open.title) && d2open.fields[0] === '10' && d2open.fields[1] === '1'
        && /vértices/.test(d2open.info), d2open);

    // desenho pelos eventos de ponteiro: quadrado, reta, circulo, mover vertice e apagar
    const d2draw = await evaluate(`(function(){
      var D = window.Dweb.Draw2D;
      var canvas = document.getElementById('draw2d-canvas');
      var out = {};
      D.clear();
      function fire(type, wx, wy, buttons) {
        var rect = canvas.getBoundingClientRect();
        var view = D.getView();
        canvas.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 7, button: 0,
          buttons: buttons || 0,
          clientX: rect.left + view.originX + wx * view.scale,
          clientY: rect.top + view.originY + wy * view.scale
        }));
      }

      D.setTool('square');
      fire('pointerdown', -10, -10, 1);
      fire('pointermove', 0, 0, 1);
      fire('pointerup', 0, 0, 0);
      var sq = D.getSketch();
      out.square = { vertices: sq.vertices.length, segments: sq.segments.length };

      D.setTool('line');
      fire('pointerdown', -30, 12, 1);
      fire('pointermove', -20, 12, 1);
      fire('pointerup', -20, 12, 0);
      D.setTool('circle');
      fire('pointerdown', 25, 0, 1);
      fire('pointermove', 30, 0, 1);
      fire('pointerup', 30, 0, 0);
      var shapes = D.getSketch();
      out.shapes = {
        vertices: shapes.vertices.length,
        segments: shapes.segments.length,
        pressed: document.querySelector('#draw2d-tools [data-draw-tool="circle"]').getAttribute('aria-pressed'),
        label: document.getElementById('draw2d-tool-label').textContent,
        info: document.getElementById('draw2d-info').textContent
      };

      D.setTool('vertex');
      var corner = null;
      shapes.vertices.forEach(function (v) {
        if (Math.abs(v.x + 10) < 1e-6 && Math.abs(v.y + 10) < 1e-6) { corner = v; }
      });
      fire('pointerdown', -10, -10, 1);
      fire('pointermove', -12, -12, 1);
      fire('pointerup', -12, -12, 0);
      var moved = null;
      D.getSketch().vertices.forEach(function (v) {
        if (corner && v.id === corner.id) { moved = v; }
      });
      out.vertex = { corner: corner, moved: moved };

      D.setTool('erase');
      var before = D.getSketch();
      fire('pointerdown', -25, 12, 1);
      fire('pointerup', -25, 12, 0);
      var after = D.getSketch();
      out.erase = {
        segmentsBefore: before.segments.length,
        segmentsAfter: after.segments.length,
        verticesBefore: before.vertices.length,
        verticesAfter: after.vertices.length,
        pressed: document.querySelector('#draw2d-tools [data-draw-tool="erase"]').getAttribute('aria-pressed'),
        info: document.getElementById('draw2d-info').textContent
      };

      out.status = document.getElementById('draw2d-status').textContent;
      return out;
    })()`);
    check('ferramenta Quadrado cria 4 vertices e 4 segmentos pelo arraste',
      d2draw.square.vertices === 4 && d2draw.square.segments === 4, d2draw.square);
    check('Retas e circulo somam 38 vertices / 37 segmentos',
      d2draw.shapes.vertices === 38 && d2draw.shapes.segments === 37, d2draw.shapes);
    check('trocar de ferramenta atualiza aria-pressed e a etiqueta',
      d2draw.shapes.pressed === 'true' && /Círculo/.test(d2draw.shapes.label), d2draw.shapes);
    check('info lista dois contornos fechados e um segmento aberto',
      /2 contornos fechados/.test(d2draw.shapes.info) && /1 segmento aberto/.test(d2draw.shapes.info),
      d2draw.shapes.info);
    check('Mover vertice desloca o canto do quadrado para (-12,-12)',
      !!d2draw.vertex.corner && !!d2draw.vertex.moved
        && Math.abs(d2draw.vertex.moved.x + 12) < 1e-6 && Math.abs(d2draw.vertex.moved.y + 12) < 1e-6,
      d2draw.vertex);
    check('Apagar segmento remove a reta e poda os vertices orfaos',
      d2draw.erase.segmentsAfter === d2draw.erase.segmentsBefore - 1
        && d2draw.erase.verticesAfter === d2draw.erase.verticesBefore - 2
        && d2draw.erase.verticesAfter === 36 && d2draw.erase.verticesAfter === d2draw.erase.segmentsAfter,
      d2draw.erase);
    check('info apos apagar mostra apenas os 2 contornos fechados',
      /2 contornos fechados/.test(d2draw.erase.info) && !/aberto/.test(d2draw.erase.info),
      d2draw.erase.info);

    await screenshot('shot-draw2d.png');

    const d2weld = await evaluate(`(function(){
      var D = window.Dweb.Draw2D;
      var canvas = document.getElementById('draw2d-canvas');
      var out = {};
      function fire(type, wx, wy, buttons) {
        var rect = canvas.getBoundingClientRect();
        var view = D.getView();
        canvas.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 9, button: 0,
          buttons: buttons || 0,
          clientX: rect.left + view.originX + wx * view.scale,
          clientY: rect.top + view.originY + wy * view.scale
        }));
      }

      // reta fechando um contorno com o endpoint a 0,2 do vértice inicial
      D.clear();
      D.line(0, 0, 10, 0);
      D.line(10, 0, 10, 10);
      D.line(10, 10, 0, 10);
      D.line(0.2, 0.1, 0, 10);
      var loop = D.getSketch();
      out.loop = {
        vertices: loop.vertices.length,
        segments: loop.segments.length,
        info: document.getElementById('draw2d-info').textContent
      };

      // quadrado desenhado por cima de vértices existentes reaproveita os dois
      D.clear();
      D.line(0, 0, 10, 0);
      D.square(5, 5, 10);
      var over = D.getSketch();
      out.overlap = { vertices: over.vertices.length, segments: over.segments.length };

      // mover um vértice para cima de outro une os dois e descarta o duplicado
      D.clear();
      D.line(0, 0, 10, 0);
      D.line(10, 0, 10, 10);
      D.line(10, 10, 20, 10);
      var before = D.getSketch();
      var first = null;
      before.vertices.forEach(function (v) {
        if (Math.abs(v.x) < 1e-6 && Math.abs(v.y) < 1e-6) { first = v; }
      });
      var survivor = D.moveVertex(first.id, 10.1, 10.05);
      var after = D.getSketch();
      out.move = {
        before: { vertices: before.vertices.length, segments: before.segments.length },
        after: { vertices: after.vertices.length, segments: after.segments.length },
        survivor: survivor ? [survivor.x, survivor.y] : null,
        stillThere: after.vertices.some(function (v) { return v.id === first.id; })
      };

      // weld() une pares próximos dentro da tolerância informada
      D.clear();
      D.line(0, 0, 10, 0);
      D.line(10, 1, 10, 10);
      var preWeld = D.getSketch().vertices.length;
      var removed = D.weld(1.5);
      var postWeld = D.getSketch();
      out.weld = {
        before: preWeld,
        removed: removed,
        vertices: postWeld.vertices.length,
        segments: postWeld.segments.length
      };

      // círculo pequeno não colapsa: vértices novos não se unem entre si
      D.clear();
      var small = D.circle(0, 0, 0.5);
      out.small = { vertices: D.getSketch().vertices.length, segments: D.getSketch().segments.length };

      // arrastar um vértice com o mouse e soltar sobre outro une os dois
      D.clear();
      D.line(-10, 0, 0, 0);
      D.line(20, 0, 30, 0);
      D.setTool('vertex');
      fire('pointerdown', -10, 0, 1);
      fire('pointermove', 20, 0, 1);
      fire('pointerup', 20, 0, 0);
      var dragged = D.getSketch();
      out.drag = {
        vertices: dragged.vertices.length,
        segments: dragged.segments.length,
        status: document.getElementById('draw2d-status').textContent,
        info: document.getElementById('draw2d-info').textContent
      };
      D.setTool('line');
      return out;
    })()`);
    check('reta com endpoint a 0,2 do vértice existente fecha o contorno (4v/4s)',
      d2weld.loop.vertices === 4 && d2weld.loop.segments === 4
        && /1 contorno fechado/.test(d2weld.loop.info), d2weld.loop);
    check('quadrado sobre vértices existentes reaproveita os dois (4v/4s)',
      d2weld.overlap.vertices === 4 && d2weld.overlap.segments === 4, d2weld.overlap);
    check('mover vértice para cima de outro une os dois e remove o duplicado',
      d2weld.move.before.vertices === 4 && d2weld.move.before.segments === 3
        && d2weld.move.after.vertices === 3 && d2weld.move.after.segments === 2
        && d2weld.move.stillThere === false
        && d2weld.move.survivor && Math.abs(d2weld.move.survivor[0] - 10) < 1e-6
        && Math.abs(d2weld.move.survivor[1] - 10) < 1e-6, d2weld.move);
    check('weld() une vértices dentro da tolerância informada', d2weld.weld.before === 4
      && d2weld.weld.removed === 1 && d2weld.weld.vertices === 3 && d2weld.weld.segments === 2,
      d2weld.weld);
    check('círculo pequeno não colapsa (32 vértices e 32 segmentos)',
      d2weld.small.vertices === 32 && d2weld.small.segments === 32, d2weld.small);
    check('arrastar um vértice e soltar sobre outro une os dois',
      d2weld.drag.vertices === 3 && d2weld.drag.segments === 2
        && /Vértices unidos/.test(d2weld.drag.status)
        && /3 vértices · 2 segmentos/.test(d2weld.drag.info), d2weld.drag);

    const d2arc = await evaluate(`(function(){
      var D = window.Dweb.Draw2D;
      var canvas = document.getElementById('draw2d-canvas');
      var out = {};
      function fire(type, wx, wy, buttons) {
        var rect = canvas.getBoundingClientRect();
        var view = D.getView();
        canvas.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 11, button: 0,
          buttons: buttons || 0,
          clientX: rect.left + view.originX + wx * view.scale,
          clientY: rect.top + view.originY + wy * view.scale
        }));
      }

      // API: quarto de círculo = 8 segmentos e 9 vértices, contorno aberto
      D.clear();
      var quarter = D.arc(0, 0, 10, 0, Math.PI / 2);
      var qk = D.getSketch();
      out.api = {
        ok: !!quarter,
        vertices: qk.vertices.length,
        segments: qk.segments.length,
        info: document.getElementById('draw2d-info').textContent
      };

      // API: semicírculo = 16 segmentos e 17 vértices
      D.clear();
      D.arc(0, 0, 10, 0, Math.PI);
      var hk = D.getSketch();
      out.half = { vertices: hk.vertices.length, segments: hk.segments.length };

      // API: volta completa (2π) vira contorno fechado
      D.clear();
      D.arc(0, 0, 10, 0, Math.PI * 2);
      var fk = D.getSketch();
      out.full = {
        vertices: fk.vertices.length,
        segments: fk.segments.length,
        info: document.getElementById('draw2d-info').textContent
      };

      // ponta do arco sobre vértice existente é unida a ele
      D.clear();
      D.line(10, 0, 20, 0);
      D.arc(0, 0, 10, 0, Math.PI / 2);
      var wk = D.getSketch();
      out.weld = { vertices: wk.vertices.length, segments: wk.segments.length };

      // entradas inválidas
      out.invalid = { zero: D.arc(0, 0, 0, 0, 1), flat: D.arc(0, 0, 10, 1, 1) };

      // interação: arrasta do centro (0,0) ao início (10,0), move até (0,10) e clica
      D.clear();
      D.setTool('arc');
      out.tool = {
        label: document.getElementById('draw2d-tool-label').textContent,
        pressed: document.querySelector('#draw2d-tools [data-draw-tool="arc"]').getAttribute('aria-pressed')
      };
      fire('pointerdown', 0, 0, 1);
      fire('pointermove', 10, 0, 1);
      fire('pointerup', 10, 0, 0);
      fire('pointermove', 0, 10, 1);
      fire('pointerdown', 0, 10, 1);
      fire('pointerup', 0, 10, 0);
      var dk = D.getSketch();
      out.drag = {
        vertices: dk.vertices.length,
        segments: dk.segments.length,
        info: document.getElementById('draw2d-info').textContent
      };

      // interação: três cliques (centro, início, fim) formam semicírculo superior
      D.clear();
      fire('pointerdown', 0, 0, 1);
      fire('pointerup', 0, 0, 0);
      fire('pointerdown', -10, 0, 1);
      fire('pointerup', -10, 0, 0);
      fire('pointermove', 0, -1, 1);
      fire('pointermove', 10, 0, 1);
      fire('pointerdown', 10, 0, 1);
      fire('pointerup', 10, 0, 0);
      var ck = D.getSketch();
      var top = null;
      ck.vertices.forEach(function (v) {
        if (Math.abs(v.x) < 1e-6 && Math.abs(v.y + 10) < 1e-6) { top = v.y; }
      });
      out.click = {
        vertices: ck.vertices.length,
        segments: ck.segments.length,
        top: top,
        info: document.getElementById('draw2d-info').textContent
      };

      // prévia em andamento não cria segmentos e Esc cancela
      D.clear();
      fire('pointerdown', 0, 0, 1);
      fire('pointerup', 0, 0, 0);
      fire('pointerdown', 10, 0, 1);
      fire('pointerup', 10, 0, 0);
      fire('pointermove', 0, 10, 1);
      out.draft = {
        segments: D.getSketch().segments.length,
        status: document.getElementById('draw2d-status').textContent
      };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      out.escaped = {
        segments: D.getSketch().segments.length,
        status: document.getElementById('draw2d-status').textContent
      };
      D.setTool('line');
      return out;
    })()`);
    check('arc() desenha um quarto de círculo com 9 vértices e 8 segmentos',
      d2arc.api.ok === true && d2arc.api.vertices === 9 && d2arc.api.segments === 8
        && /9 vértices · 8 segmentos/.test(d2arc.api.info)
        && /8 segmentos abertos/.test(d2arc.api.info), d2arc.api);
    check('arc() de 180° gera 17 vértices e 16 segmentos',
      d2arc.half.vertices === 17 && d2arc.half.segments === 16, d2arc.half);
    check('arc() de 360° fecha o contorno (32 vértices e 32 segmentos)',
      d2arc.full.vertices === 32 && d2arc.full.segments === 32
        && /1 contorno fechado/.test(d2arc.full.info), d2arc.full);
    check('ponta do arco sobre vértice existente é unida a ele',
      d2arc.weld.vertices === 10 && d2arc.weld.segments === 9, d2arc.weld);
    check('arc() rejeita raio zero e abertura zero',
      d2arc.invalid.zero === null && d2arc.invalid.flat === null, d2arc.invalid);
    check('ferramenta Arco ativa aria-pressed e a etiqueta',
      /Arco/.test(d2arc.tool.label) && d2arc.tool.pressed === 'true', d2arc.tool);
    check('arrastar do centro ao início e clicar no fim cria o arco de 90°',
      d2arc.drag.vertices === 9 && d2arc.drag.segments === 8
        && /8 segmentos abertos/.test(d2arc.drag.info), d2arc.drag);
    check('três cliques (centro, início, fim) criam o semicírculo superior',
      d2arc.click.vertices === 17 && d2arc.click.segments === 16
        && d2arc.click.top !== null
        && /16 segmentos abertos/.test(d2arc.click.info), d2arc.click);
    check('prévia do arco não cria segmentos e Esc cancela',
      d2arc.draft.segments === 0 && /mova o mouse/.test(d2arc.draft.status)
        && d2arc.escaped.segments === 0 && /Arco: arraste/.test(d2arc.escaped.status),
      [d2arc.draft.status, d2arc.escaped.status]);

    const d2move = await evaluate(`(function(){
      var D = window.Dweb.Draw2D;
      var canvas = document.getElementById('draw2d-canvas');
      var out = {};
      function fire(type, wx, wy, buttons) {
        var rect = canvas.getBoundingClientRect();
        var view = D.getView();
        canvas.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 13, button: 0,
          buttons: buttons || 0,
          clientX: rect.left + view.originX + wx * view.scale,
          clientY: rect.top + view.originY + wy * view.scale
        }));
      }
      function has(vertices, x, y) {
        return vertices.some(function (v) {
          return Math.abs(v.x - x) < 1e-6 && Math.abs(v.y - y) < 1e-6;
        });
      }

      // API: moveShape desloca os 4 vértices do quadrado
      D.clear();
      D.square(0, 0, 10);
      var k0 = D.getSketch();
      var res = D.moveShape(k0.vertices[0].id, 15, 5);
      var k1 = D.getSketch();
      out.api = {
        ok: !!res && res.moved === 4 && res.merged === 0,
        vertices: k1.vertices.length,
        segments: k1.segments.length,
        moved: has(k1.vertices, 20, 10) && has(k1.vertices, 20, 0)
          && has(k1.vertices, 10, 10) && has(k1.vertices, 10, 0),
        info: document.getElementById('draw2d-info').textContent
      };

      // API: só a forma indicada se desloca (o círculo fica onde está)
      D.clear();
      D.square(-30, 0, 6);
      D.circle(30, 0, 4);
      var p0 = D.getSketch();
      var circleBefore = p0.vertices.slice(4).map(function (v) { return v.x + ',' + v.y; });
      D.moveShape(p0.vertices[0].id, 6, 6);
      var p1 = D.getSketch();
      var circleAfter = p1.vertices.filter(function (v) {
        return v.x > 0;
      }).map(function (v) { return v.x + ',' + v.y; });
      out.single = {
        vertices: p1.vertices.length,
        segments: p1.segments.length,
        circleSame: circleAfter.join('|') === circleBefore.join('|'),
        squareMoved: has(p1.vertices, -21, 9) && has(p1.vertices, -21, 3)
          && has(p1.vertices, -27, 9) && has(p1.vertices, -27, 3)
      };

      // API: mover uma reta sobre outra une os vértices coincidentes
      D.clear();
      D.line(0, 0, 10, 0);
      D.line(0, 5, 10, 5);
      var w0 = D.getSketch();
      var weldRes = D.moveShape(w0.vertices[2].id, 0, -5);
      var w1 = D.getSketch();
      out.weld = {
        ok: !!weldRes && weldRes.moved === 2 && weldRes.merged === 2,
        vertices: w1.vertices.length,
        segments: w1.segments.length
      };

      // API: entradas inválidas
      D.clear();
      D.square(0, 0, 10);
      var iv = D.getSketch().vertices[0];
      out.invalid = {
        missing: D.moveShape(99999, 1, 1),
        badDelta: D.moveShape(iv.id, 'x', 1),
        empty: D.moveShape(null, 1, 1)
      };

      // arraste por um vértice desloca a forma inteira
      D.clear();
      D.square(-20, 0, 8);
      D.setTool('move');
      out.tool = {
        label: document.getElementById('draw2d-tool-label').textContent,
        pressed: document.querySelector('#draw2d-tools [data-draw-tool="move"]').getAttribute('aria-pressed')
      };
      fire('pointerdown', -24, -4, 1);
      fire('pointermove', -14, 1, 1);
      fire('pointerup', -14, 1, 0);
      var dk = D.getSketch();
      out.drag = {
        vertices: dk.vertices.length,
        segments: dk.segments.length,
        moved: has(dk.vertices, -14, 1) && has(dk.vertices, -6, 1)
          && has(dk.vertices, -6, 9) && has(dk.vertices, -14, 9),
        status: document.getElementById('draw2d-status').textContent
      };

      // arraste pelo meio de um segmento: o quadrado anda, a reta de fora fica
      D.clear();
      D.square(-20, 0, 8);
      D.line(20, 0, 30, 0);
      fire('pointerdown', -20, -4, 1);
      fire('pointermove', -16, 0, 1);
      fire('pointerup', -16, 0, 0);
      var sk = D.getSketch();
      out.segment = {
        vertices: sk.vertices.length,
        segments: sk.segments.length,
        squareMoved: has(sk.vertices, -20, 0) && has(sk.vertices, -12, 0)
          && has(sk.vertices, -12, 8) && has(sk.vertices, -20, 8),
        lineStays: has(sk.vertices, 20, 0) && has(sk.vertices, 30, 0)
      };

      // soltar sobre outra forma une os vértices sobrepostos
      D.clear();
      D.line(0, 0, 10, 0);
      D.line(0, 4, 10, 4);
      fire('pointerdown', 0, 4, 1);
      fire('pointermove', 0, 0, 1);
      fire('pointerup', 0, 0, 0);
      var ux = D.getSketch();
      out.dropWeld = {
        vertices: ux.vertices.length,
        segments: ux.segments.length,
        status: document.getElementById('draw2d-status').textContent
      };

      // clique simples (sem arrastar) não mexe na forma
      D.clear();
      D.square(0, 0, 10);
      fire('pointerdown', -5, -5, 1);
      fire('pointerup', -5, -5, 0);
      var ck = D.getSketch();
      out.click = {
        vertices: ck.vertices.length,
        segments: ck.segments.length,
        unchanged: has(ck.vertices, -5, -5) && has(ck.vertices, 5, 5)
          && has(ck.vertices, 5, -5) && has(ck.vertices, -5, 5)
      };

      D.setTool('line');
      return out;
    })()`);
    check('moveShape() desloca o quadrado inteiro (4 vértices, 1 contorno)',
      d2move.api.ok === true && d2move.api.vertices === 4 && d2move.api.segments === 4
        && d2move.api.moved === true && /4 vértices · 4 segmentos/.test(d2move.api.info)
        && /1 contorno fechado/.test(d2move.api.info), d2move.api);
    check('moveShape() desloca so a forma indicada e preserva o círculo',
      d2move.single.vertices === 36 && d2move.single.segments === 36
        && d2move.single.circleSame === true && d2move.single.squareMoved === true,
      d2move.single);
    check('moveShape() sobre outra forma une os vértices coincidentes',
      d2move.weld.ok === true && d2move.weld.vertices === 2
        && d2move.weld.segments === 1, d2move.weld);
    check('moveShape() rejeita vértice inexistente e deslocamento inválido',
      d2move.invalid.missing === null && d2move.invalid.badDelta === null
        && d2move.invalid.empty === null, d2move.invalid);
    check('ferramenta Mover forma ativa aria-pressed e a etiqueta',
      /Mover forma/.test(d2move.tool.label) && d2move.tool.pressed === 'true',
      d2move.tool);
    check('arrastar um vértice move a forma inteira pelo mesmo deslocamento',
      d2move.drag.vertices === 4 && d2move.drag.segments === 4
        && d2move.drag.moved === true && /Forma movida/.test(d2move.drag.status),
      d2move.drag);
    check('arrastar pelo segmento move o quadrado e deixa a reta de fora parada',
      d2move.segment.vertices === 6 && d2move.segment.segments === 5
        && d2move.segment.squareMoved === true && d2move.segment.lineStays === true,
      d2move.segment);
    check('soltar a forma sobre outra une os vértices sobrepostos',
      d2move.dropWeld.vertices === 2 && d2move.dropWeld.segments === 1
        && /unidos/.test(d2move.dropWeld.status), d2move.dropWeld);
    check('clique simples na forma nao a desloca',
      d2move.click.vertices === 4 && d2move.click.segments === 4
        && d2move.click.unchanged === true, d2move.click);
    const d2geo = await evaluate(`(function(){
      var D = window.Dweb.Draw2D;
      var out = {};
      D.clear();
      D.line(0, 0, 10, 0);
      D.line(10, 0, 10, 10);
      D.line(10, 10, 0, 10);
      D.line(0, 10, 0, 0);
      out.square = {
        vertices: D.getSketch().vertices.length,
        segments: D.getSketch().segments.length,
        info: document.getElementById('draw2d-info').textContent
      };
      var geo = D.extrude({ height: 12, thickness: 2 });
      var box = geo && geo.boundingBox;
      out.closed = geo ? {
        positions: geo.getAttribute('position').count,
        normals: geo.getAttribute('normal').count,
        triangles: geo.getAttribute('position').count / 3,
        userData: geo.userData,
        box: box ? [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z] : null
      } : null;

      D.clear();
      D.line(0, 0, 20, 0);
      var wall = D.extrude({ height: 5, thickness: 2 });
      var wbox = wall && wall.boundingBox;
      out.wall = wall ? {
        triangles: wall.getAttribute('position').count / 3,
        userData: wall.userData,
        box: wbox ? [wbox.min.x, wbox.min.y, wbox.min.z, wbox.max.x, wbox.max.y, wbox.max.z] : null
      } : null;

      D.clear();
      out.empty = D.extrude();
      return out;
    })()`);
    check('4 retas fecham um contorno (4 vertices, 4 segmentos)',
      d2geo.square.vertices === 4 && d2geo.square.segments === 4
        && /1 contorno fechado/.test(d2geo.square.info), d2geo.square);
    check('extrusao de contorno fechado gera prisma de 12 triangulos',
      !!d2geo.closed && d2geo.closed.triangles === 12 && d2geo.closed.positions === 36
        && d2geo.closed.normals === 36
        && d2geo.closed.userData.source === 'draw2d' && d2geo.closed.userData.kind === 'extrusion'
        && d2geo.closed.userData.loops === 1 && d2geo.closed.userData.openSegments === 0
        && d2geo.closed.userData.height === 12,
      d2geo.closed);
    check('prisma extrudado ocupa x/z do desenho e sobe 12 em Y',
      !!d2geo.closed && Math.abs(d2geo.closed.box[0]) < 1e-6 && Math.abs(d2geo.closed.box[1]) < 1e-6
        && Math.abs(d2geo.closed.box[2]) < 1e-6 && Math.abs(d2geo.closed.box[3] - 10) < 1e-6
        && Math.abs(d2geo.closed.box[4] - 12) < 1e-6 && Math.abs(d2geo.closed.box[5] - 10) < 1e-6,
      d2geo.closed && d2geo.closed.box);
    check('segmento aberto vira parede fina com a espessura informada',
      !!d2geo.wall && d2geo.wall.triangles === 12
        && d2geo.wall.userData.loops === 0 && d2geo.wall.userData.openSegments === 1
        && d2geo.wall.userData.thickness === 2
        && Math.abs(d2geo.wall.box[2] + 1) < 1e-6 && Math.abs(d2geo.wall.box[5] - 1) < 1e-6
        && Math.abs(d2geo.wall.box[4] - 5) < 1e-6,
      d2geo.wall);
    check('desenho vazio nao gera geometria', d2geo.empty === null, d2geo.empty);

    const d2solid = await evaluate(`(function(){
      var D = window.Dweb.Draw2D;
      var Store = window.Dweb.Store;
      D.clear();
      D.square(0, 0, 20);
      document.getElementById('draw2d-height').value = '14';
      var before = Store.solids.length;
      document.getElementById('btn-draw2d-extrude').click();
      var solid = Store.getSelected();
      var geo = solid && solid.mesh.geometry;
      var box = geo && geo.boundingBox;
      var hint = document.getElementById('tess-hint');
      return {
        before: before,
        solids: Store.solids.length,
        rows: document.querySelectorAll('.obj-row').length,
        open: D.isOpen(),
        overlayHidden: document.getElementById('draw2d-overlay').hidden,
        name: solid && solid.name,
        triangles: solid && solid.triangles,
        userData: geo && geo.userData,
        box: box ? [box.min.y, box.max.y, box.max.x, box.min.z] : null,
        posY: solid && solid.mesh.position.y,
        status: document.getElementById('status-msg').textContent,
        stats: document.getElementById('status-stats').textContent,
        trisDisabled: document.getElementById('inp-obj-tris').disabled,
        hintHidden: hint.hidden,
        hint: hint.textContent,
        propsHidden: document.getElementById('panel-props').hidden
      };
    })()`);
    check('botao Extrudar fecha o overlay e cria o solido na cena',
      d2solid.solids === d2solid.before + 1 && d2solid.before === 2 && d2solid.solids === 3
        && d2solid.rows === 3 && d2solid.open === false && d2solid.overlayHidden === true,
      d2solid);
    check('solido extrudado: nome, 12 triangulos e metadados da extrusao',
      /Extrusao/.test(d2solid.name || '') && d2solid.triangles === 12
        && !!d2solid.userData && d2solid.userData.source === 'draw2d'
        && d2solid.userData.height === 14 && d2solid.userData.loops === 1,
      d2solid);
    check('solido extrudado nasce apoiado na grade (Y de 0 a 14)',
      !!d2solid.box && Math.abs(d2solid.box[0]) < 1e-6 && Math.abs(d2solid.box[1] - 14) < 1e-6
        && Math.abs(d2solid.box[2] - 10) < 1e-6 && Math.abs(d2solid.box[3] + 10) < 1e-6
        && Math.abs(d2solid.posY) < 1e-6,
      d2solid.box);
    check('status e stats anunciam o solido por extrusao 2D',
      /extrusão 2D/.test(d2solid.status) && /3 s\u00f3lido/.test(d2solid.stats),
      [d2solid.status, d2solid.stats]);
    check('painel de propriedades trava a tesselação e mostra a dica de extrusao',
      d2solid.propsHidden === false && d2solid.trisDisabled === true
        && d2solid.hintHidden === false && /extrusão 2D/.test(d2solid.hint), d2solid);
    await screenshot('shot-extrusao.png');

    const d2clean = await evaluate(`(function(){
      document.getElementById('btn-obj-delete').click();
      return {
        solids: window.Dweb.Store.solids.length,
        rows: document.querySelectorAll('.obj-row').length,
        propsHidden: document.getElementById('panel-props').hidden
      };
    })()`);
    check('excluir o solido extrudado devolve a cena ao estado anterior',
      d2clean.solids === 2 && d2clean.rows === 2 && d2clean.propsHidden === true, d2clean);

    console.log('\n[12c] Undo / Redo (Ctrl+Z, Ctrl+Y e botoes da topbar)');
    const undoSetup = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var app = window.Dweb.App;
      var btnUndo = document.getElementById('btn-undo');
      var btnRedo = document.getElementById('btn-redo');
      var grid = document.getElementById('chk-grid');
      var snap = document.getElementById('chk-snap');
      var topbar = document.getElementById('topbar');
      function before(a, b) {
        if (!a || !b || a === b) { return false; }
        return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      }
      var out = {
        hasButtons: !!btnUndo && !!btnRedo,
        inTopbar: !!(btnUndo && btnRedo && topbar.contains(btnUndo) && topbar.contains(btnRedo)),
        beforeGrid: before(btnUndo, grid) && before(btnRedo, grid),
        beforeSnap: before(btnUndo, snap) && before(btnRedo, snap),
        sameGroup: !!(btnUndo && btnRedo && btnUndo.parentNode === btnRedo.parentNode),
        icons: !!(btnUndo && btnUndo.querySelector('svg')) && !!(btnRedo && btnRedo.querySelector('svg')),
        startSolids: store.solids.length
      };

      var created = app.addPrimitive('box', 10);
      out.newId = created && created.id;
      out.newName = created && created.name;
      out.newTriangles = created && created.triangles;
      out.afterCreate = {
        solids: store.solids.length,
        undoDisabled: btnUndo.disabled,
        undoTitle: btnUndo.title,
        redoDisabled: btnRedo.disabled,
        rows: document.querySelectorAll('.obj-row').length,
        selected: store.getSelected() ? store.getSelected().id : null
      };
      return out;
    })()`);
    await screenshot('shot-undo.png');

    const undoKey = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var id = ${JSON.stringify(undoSetup.newId)};
      var btnUndo = document.getElementById('btn-undo');
      var btnRedo = document.getElementById('btn-redo');
      var out = {};

      // Ctrl+Z desfaz a criacao
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      out.afterUndo = {
        solids: store.solids.length,
        hasNew: !!store.getSolid(id),
        rows: document.querySelectorAll('.obj-row').length,
        undoDisabled: btnUndo.disabled,
        redoDisabled: btnRedo.disabled,
        redoTitle: btnRedo.title,
        status: document.getElementById('status-msg').textContent,
        propsHidden: document.getElementById('panel-props').hidden
      };

      // Ctrl+Y refaz
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true }));
      out.afterRedo = {
        solids: store.solids.length,
        hasNew: !!store.getSolid(id),
        rows: document.querySelectorAll('.obj-row').length
      };

      // botoes da topbar
      btnUndo.click();
      out.afterBtnUndo = { solids: store.solids.length, hasNew: !!store.getSolid(id) };
      btnRedo.click();
      out.afterBtnRedo = { solids: store.solids.length, hasNew: !!store.getSolid(id) };

      // transformacao: um passo no commit, Ctrl+Z volta a posicao sem excluir
      var solid = store.getSolid(id);
      store.select(id);
      solid.mesh.position.x = 12;
      store.touchTransform(solid);
      store.commit('Mover sólido');
      out.moved = store.getSolid(id).mesh.position.x;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      out.undoneX = store.getSolid(id).mesh.position.x;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true }));
      out.redoneX = store.getSolid(id).mesh.position.x;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));

      // excluir + desfazer restaura o solido (nome e triangulos)
      window.Dweb.App.deleteSolid(id);
      out.afterDelete = { solids: store.solids.length, hasNew: !!store.getSolid(id) };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      var back = store.getSolid(id);
      out.afterRestore = {
        solids: store.solids.length,
        hasNew: !!back,
        name: back ? back.name : null,
        triangles: back ? back.triangles : null,
        rows: document.querySelectorAll('.obj-row').length
      };

      // tesselacao: Ctrl+Z devolve a malha anterior (geometria aposentada)
      store.setTriangles(id, 600);
      out.tessTris = store.getSolid(id).triangles;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      var untess = store.getSolid(id);
      out.tessUndoneTris = untess ? untess.triangles : null;
      out.tessTarget = untess && untess.primitive ? untess.primitive.target : null;

      // anexar + desfazer devolve os dois solidos; refazer devolve o composto
      var extra = window.Dweb.App.addPrimitive('box', 10);
      store.selectMany([id, extra.id]);
      store.attachSelected();
      var comp = store.getSolid(id);
      out.attach = {
        solids: store.solids.length,
        parts: comp && comp.parts ? comp.parts.length : 0,
        triangles: comp ? comp.triangles : null
      };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      var a = store.getSolid(id);
      var b = store.getSolid(extra.id);
      out.attachUndo = {
        solids: store.solids.length,
        hasB: !!b,
        partsA: a && a.parts ? a.parts.length : 0,
        trianglesA: a ? a.triangles : null,
        trianglesB: b ? b.triangles : null
      };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true }));
      var redoComp = store.getSolid(id);
      out.attachRedo = {
        solids: store.solids.length,
        hasB: !!store.getSolid(extra.id),
        parts: redoComp && redoComp.parts ? redoComp.parts.length : 0,
        triangles: redoComp ? redoComp.triangles : null,
        matrices: !!(redoComp && redoComp.parts && redoComp.parts.every(function (part) {
          return !!(part.matrix && part.matrix.isMatrix4);
        }))
      };
      return out;
    })()`);

    const undoClean = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var id = ${JSON.stringify(undoSetup.newId)};
      if (store.getSolid(id)) { window.Dweb.App.deleteSolid(id); }
      store.select(null);
      return {
        solids: store.solids.length,
        rows: document.querySelectorAll('.obj-row').length,
        propsHidden: document.getElementById('panel-props').hidden
      };
    })()`);

    check('botoes Desfazer/Refazer na topbar antes de Grade e Snap',
      undoSetup.hasButtons && undoSetup.inTopbar && undoSetup.beforeGrid && undoSetup.beforeSnap
        && undoSetup.sameGroup && undoSetup.icons,
      { hasButtons: undoSetup.hasButtons, beforeGrid: undoSetup.beforeGrid,
        beforeSnap: undoSetup.beforeSnap, icons: undoSetup.icons });
    check('criar solido habilita Desfazer (com rotulo do passo)',
      undoSetup.afterCreate.solids === undoSetup.startSolids + 1
        && undoSetup.afterCreate.undoDisabled === false
        && undoSetup.afterCreate.redoDisabled === true
        && /Desfazer: Criar/.test(undoSetup.afterCreate.undoTitle)
        && undoSetup.afterCreate.rows === undoSetup.startSolids + 1,
      undoSetup.afterCreate);
    check('Ctrl+Z desfaz a criacao e Ctrl+Y refaz',
      undoKey.afterUndo.solids === undoSetup.startSolids && undoKey.afterUndo.hasNew === false
        && undoKey.afterUndo.rows === undoSetup.startSolids
        && undoKey.afterUndo.redoDisabled === false
        && /Desfeito/.test(undoKey.afterUndo.status)
        && undoKey.afterRedo.solids === undoSetup.startSolids + 1
        && undoKey.afterRedo.hasNew === true
        && undoKey.afterRedo.rows === undoSetup.startSolids + 1,
      { undo: undoKey.afterUndo, redo: undoKey.afterRedo });
    check('botoes Desfazer e Refazer da topbar funcionam',
      undoKey.afterBtnUndo.solids === undoSetup.startSolids && undoKey.afterBtnUndo.hasNew === false
        && undoKey.afterBtnRedo.solids === undoSetup.startSolids + 1
        && undoKey.afterBtnRedo.hasNew === true,
      { undo: undoKey.afterBtnUndo, redo: undoKey.afterBtnRedo });
    check('Ctrl+Z desfaz transformacao e Ctrl+Shift+Z refaz',
      undoKey.moved === 12 && undoKey.undoneX === 0 && undoKey.redoneX === 12,
      { moved: undoKey.moved, undone: undoKey.undoneX, redone: undoKey.redoneX });
    check('desfazer exclusao restaura o solido (nome e triangulos)',
      undoKey.afterDelete.solids === undoSetup.startSolids && undoKey.afterDelete.hasNew === false
        && undoKey.afterRestore.hasNew === true
        && undoKey.afterRestore.solids === undoSetup.startSolids + 1
        && undoKey.afterRestore.name === undoSetup.newName
        && undoKey.afterRestore.triangles === undoSetup.newTriangles
        && undoKey.afterRestore.rows === undoSetup.startSolids + 1,
      { del: undoKey.afterDelete, restore: undoKey.afterRestore });
    check('Ctrl+Z desfaz tesselacao e devolve a malha anterior',
      undoKey.tessTris > undoSetup.newTriangles
        && undoKey.tessUndoneTris === undoSetup.newTriangles
        && undoKey.tessTarget === undoSetup.newTriangles,
      { tris: undoKey.tessTris, undone: undoKey.tessUndoneTris, target: undoKey.tessTarget });
    check('desfazer Anexar devolve os dois solidos e refazer o composto',
      undoKey.attach.parts === 2
        && undoKey.attachUndo.solids === undoSetup.startSolids + 2
        && undoKey.attachUndo.hasB === true && undoKey.attachUndo.partsA === 0
        && undoKey.attachUndo.trianglesA === undoSetup.newTriangles
        && undoKey.attachUndo.trianglesB === undoSetup.newTriangles
        && undoKey.attachRedo.solids === undoSetup.startSolids + 1
        && undoKey.attachRedo.hasB === false
        && undoKey.attachRedo.parts === 2
        && undoKey.attachRedo.triangles === undoKey.attach.triangles
        && undoKey.attachRedo.matrices === true,
      { attach: undoKey.attach, undo: undoKey.attachUndo, redo: undoKey.attachRedo });
    check('limpeza do teste de undo devolve a cena anterior',
      undoClean.solids === undoSetup.startSolids && undoClean.rows === undoSetup.startSolids
        && undoClean.propsHidden === true, undoClean);

    await lib.sleep(700);
    await screenshot('shot-3-final.png');

    console.log('\n[12d] Luzes spot: origem/destino, direcao/sentido, cor e sombras');
    const lightSetup = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var app = window.Dweb.App;
      var L = window.Dweb.Lights;
      var renderer = app.getRenderer ? app.getRenderer() : null;
      var out = {
        hasApi: !!(L && L.attach && L.sync && L.dispose
          && store.addSpotLight && store.removeSpotLight && store.setLightDirection),
        defaultColor: L ? L.DEFAULT_COLOR : null,
        startLights: store.lights.length,
        startSolids: store.solids.length,
        shadowEnabled: !!(renderer && renderer.shadowMap && renderer.shadowMap.enabled),
        solidsShadow: store.solids.length > 0 && store.solids.every(function(s){
          return s.mesh.castShadow === true && s.mesh.receiveShadow === true;
        })
      };

      // Menu > Luzes spot...
      document.getElementById('btn-menu').click();
      out.menuOpen = !document.getElementById('menu-dropdown').hidden;
      var item = document.querySelector('#menu-dropdown [data-menu="spotlights"]');
      out.menuItem = item ? item.textContent.replace(/\\s+/g, ' ').trim() : null;
      document.getElementById('btn-menu').click();
      out.menuClosed = document.getElementById('menu-dropdown').hidden;
      document.querySelector('#panel-lights .acc-toggle').click();
      var panel = document.getElementById('panel-lights');
      out.panelVisible = panel.getAttribute('data-open') === 'true'
        && !document.getElementById('acc-lights-body').hidden;
      out.panelInSidebar = !!panel.closest('#sidebar');
      out.panelInMenu = !!(panel && panel.closest('#app-menu'));
      out.hasOpenApi = !!(window.Dweb.UI && window.Dweb.UI.openLights);

      // duas luzes pelo botao Nova luz
      var add = document.getElementById('btn-light-add');
      add.click();
      add.click();
      out.stayedInLights = panel.getAttribute('data-open') === 'true'
        && !document.getElementById('acc-lights-body').hidden;
      out.objectsClosedAfterAdd = document.getElementById('panel-objects').getAttribute('data-open') !== 'true';

      out.created = store.lights.map(function(l){
        return {
          id: l.id, name: l.name, color: l.color, sense: l.sense,
          castShadow: l.castShadow,
          isSpot: !!(l.three && l.three.isSpotLight),
          lightColor: '#' + l.three.color.getHexString(),
          position: [l.three.position.x, l.three.position.y, l.three.position.z],
          targetPos: [l.three.target.position.x, l.three.target.position.y, l.three.target.position.z],
          shadowCast: l.three.castShadow,
          mapSize: l.three.shadow.mapSize.x,
          helperParts: l.helper ? l.helper.children.length : 0,
          origin: [l.origin.x, l.origin.y, l.origin.z],
          target: [l.target.x, l.target.y, l.target.z],
          dir: [l.dir.x, l.dir.y, l.dir.z],
          dirLen: Math.sqrt(l.dir.x * l.dir.x + l.dir.y * l.dir.y + l.dir.z * l.dir.z)
        };
      });
      out.rows = document.querySelectorAll('#light-list .light-row').length;
      out.countBadge = document.getElementById('light-count').textContent;
      out.selectedId = store.selectedLightId;
      out.selectedName = store.getSelectedLight() ? store.getSelectedLight().name : null;
      out.editorVisible = !document.getElementById('light-editor').hidden;
      out.nameInput = document.getElementById('inp-light-name').value;
      out.colorInput = document.getElementById('inp-light-color').value;
      out.senseOrigin = document.getElementById('btn-light-sense-origin').textContent;
      out.senseTarget = document.getElementById('btn-light-sense-target').textContent;
      out.helpers = store.lightHelpersGroup ? store.lightHelpersGroup.children.length : -1;
      out.lightsInGroup = store.lightsGroup ? store.lightsGroup.children.length : -1;
      out.status = document.getElementById('status-msg').textContent;
      return out;
    })()`);

    const lightVectors = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var id = ${JSON.stringify(lightSetup.selectedId)};
      var light = store.getSpotLight(id);
      var out = { id: id };
      function num(input) { return parseFloat(String(input.value).replace(',', '.')); }
      function setPos(end, axis, value) {
        var input = document.querySelector('#light-editor input.v[data-light="' + end + '"][data-field="position"][data-axis="' + axis + '"]');
        input.value = String(value);
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      function setDir(end, v) {
        ['x', 'y', 'z'].forEach(function(axis, i){
          var input = document.querySelector('#light-editor input.v[data-light="' + end + '"][data-field="direction"][data-axis="' + axis + '"]');
          input.value = String(v[i]);
        });
        var last = document.querySelector('#light-editor input.v[data-light="' + end + '"][data-field="direction"][data-axis="z"]');
        last.dispatchEvent(new Event('change', { bubbles: true }));
      }
      function len3(a, b) {
        var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      function xyz(v) { return [v.x, v.y, v.z]; }

      // posicao da origem pela UI
      setPos('origin', 'x', 30);
      out.afterPos = {
        origin: xyz(light.origin),
        dir: xyz(light.dir),
        threePos: xyz(light.three.position),
        inputX: document.querySelector('#light-editor input.v[data-light="origin"][data-field="position"][data-axis="x"]').value
      };

      // direcao na origem: origem fixa, destino acompanha (comprimento preservado)
      var originBefore = xyz(light.origin);
      var lengthBefore = len3(originBefore, xyz(light.target));
      setDir('origin', [0, -1, 0]);
      out.dirOrigin = {
        dir: xyz(light.dir),
        origin: xyz(light.origin),
        target: xyz(light.target),
        originBefore: originBefore,
        lengthBefore: lengthBefore,
        lengthAfter: len3(xyz(light.origin), xyz(light.target)),
        threePos: xyz(light.three.position),
        threeTarget: xyz(light.three.target.position),
        inputs: ['x', 'y', 'z'].map(function(axis){
          return num(document.querySelector('#light-editor input.v[data-light="origin"][data-field="direction"][data-axis="' + axis + '"]'));
        })
      };

      // direcao no destino: destino fixo, origem acompanha
      var targetBefore = xyz(light.target);
      var lengthBefore2 = len3(xyz(light.origin), targetBefore);
      setDir('target', [1, 0, 0]);
      out.dirTarget = {
        dir: xyz(light.dir),
        origin: xyz(light.origin),
        target: xyz(light.target),
        targetBefore: targetBefore,
        lengthBefore: lengthBefore2,
        lengthAfter: len3(xyz(light.origin), xyz(light.target)),
        threePos: xyz(light.three.position),
        threeTarget: xyz(light.three.target.position)
      };

      // vetor nulo e recusado sem alterar a luz
      setDir('target', [0, 0, 0]);
      out.zero = {
        dir: xyz(light.dir),
        status: document.getElementById('status-msg').textContent
      };
      setDir('target', [1, 0, 0]);
      return out;
    })()`);

    const lightLooks = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var id = ${JSON.stringify(lightSetup.selectedId)};
      var light = store.getSpotLight(id);
      var out = {};
      function xyz(v) { return [v.x, v.y, v.z]; }

      // sentido pela ponta de destino: a luz passa a sair do destino
      document.getElementById('btn-light-sense-target').click();
      out.senseFlip = {
        sense: light.sense,
        threePos: xyz(light.three.position),
        threeTarget: xyz(light.three.target.position),
        origin: xyz(light.origin),
        target: xyz(light.target),
        labelOrigin: document.getElementById('btn-light-sense-origin').textContent,
        labelTarget: document.getElementById('btn-light-sense-target').textContent,
        pressed: document.getElementById('btn-light-sense-target').getAttribute('aria-pressed'),
        status: document.getElementById('status-msg').textContent
      };

      // sentido pela ponta de origem (volta ao normal)
      document.getElementById('btn-light-sense-origin').click();
      out.senseBack = {
        sense: light.sense,
        threePos: xyz(light.three.position),
        labelOrigin: document.getElementById('btn-light-sense-origin').textContent,
        labelTarget: document.getElementById('btn-light-sense-target').textContent
      };

      // cor: padrao branca -> muda pelo seletor
      var colorInput = document.getElementById('inp-light-color');
      colorInput.value = '#ff3366';
      colorInput.dispatchEvent(new Event('input', { bubbles: true }));
      out.color = {
        color: light.color,
        threeColor: '#' + light.three.color.getHexString(),
        helperColor: '#' + light.helper.userData.cone.material.color.getHexString(),
        swatch: document.querySelector('#light-list .light-row.selected .light-swatch').style.background,
        input: colorInput.value
      };

      // angulo pelo slider
      var angle = document.getElementById('inp-light-angle');
      angle.value = '50';
      angle.dispatchEvent(new Event('input', { bubbles: true }));
      out.angle = {
        value: light.angle,
        threeDeg: Math.round(light.three.angle * 180 / Math.PI),
        label: document.getElementById('out-light-angle').textContent
      };

      // renomear
      var nameInput = document.getElementById('inp-light-name');
      nameInput.value = 'Luz Principal';
      nameInput.dispatchEvent(new Event('change', { bubbles: true }));
      out.rename = {
        name: light.name,
        row: document.querySelector('#light-list .light-row.selected .obj-name').textContent,
        threeName: light.three.name,
        input: nameInput.value
      };

      // selecionar a primeira luz pela lista
      var rows = document.querySelectorAll('#light-list .light-row');
      rows[0].click();
      out.selection = {
        selectedId: store.selectedLightId,
        firstId: store.lights[0].id,
        nameInput: document.getElementById('inp-light-name').value,
        selectedRows: document.querySelectorAll('#light-list .light-row.selected').length
      };
      // volta para a luz editada (ultima da lista)
      var rows2 = document.querySelectorAll('#light-list .light-row');
      rows2[rows2.length - 1].click();
      return out;
    })()`);

    await lib.sleep(350);
    await screenshot('shot-luzes.png');

    const lightShadow = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var id = ${JSON.stringify(lightSetup.selectedId)};
      var light = store.getSpotLight(id);
      var renderer = window.Dweb.App.getRenderer();
      var dist = 0;
      if (light) {
        var dx = light.target.x - light.origin.x;
        var dy = light.target.y - light.origin.y;
        var dz = light.target.z - light.origin.z;
        dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      return {
        map: !!(light && light.three && light.three.shadow && light.three.shadow.map),
        mapSize: light && light.three ? [light.three.shadow.mapSize.x, light.three.shadow.mapSize.y] : null,
        camFar: light && light.three ? light.three.shadow.camera.far : null,
        dist: dist,
        castShadow: light ? light.three.castShadow : null,
        rendererShadows: !!(renderer && renderer.shadowMap.enabled),
        autoUpdate: renderer ? renderer.shadowMap.autoUpdate : null,
        solidsCast: store.solids.every(function(s){
          return s.mesh.castShadow === true && s.mesh.receiveShadow === true;
        })
      };
    })()`);

    const lightHistory = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var out = {};
      var temp = store.addSpotLight({ name: 'LuzTemp' });
      out.tempId = temp.id;
      out.countAfterAdd = store.lights.length;
      out.helpersAfterAdd = store.lightHelpersGroup.children.length;

      // Ctrl+Z desfaz a criacao da luz; Ctrl+Y refaz com o mesmo id
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      out.afterUndo = {
        count: store.lights.length,
        hasTemp: !!store.getSpotLight(temp.id),
        helpers: store.lightHelpersGroup.children.length,
        lightsInGroup: store.lightsGroup.children.length
      };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true }));
      var back = store.getSpotLight(temp.id);
      out.afterRedo = {
        count: store.lights.length,
        hasTemp: !!back,
        tempName: back ? back.name : null,
        isSpot: !!(back && back.three && back.three.isSpotLight),
        helper: !!(back && back.helper && back.helper.parent),
        color: back ? back.color : null
      };

      // exclui a luz temporaria pelo botao da linha na lista
      var rows = document.querySelectorAll('#light-list .light-row');
      var targetRow = null;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].getAttribute('data-id') === temp.id) { targetRow = rows[i]; }
      }
      if (targetRow) { targetRow.querySelector('[data-act="delete"]').click(); }
      out.afterDeleteTemp = {
        count: store.lights.length,
        hasTemp: !!store.getSpotLight(temp.id),
        rows: document.querySelectorAll('#light-list .light-row').length
      };
      return out;
    })()`);

    const lightClean = await evaluate(`(function(){
      var store = window.Dweb.Store;
      window.Dweb.UI.closeLights();
      var ids = store.lights.map(function(l){ return l.id; });
      ids.forEach(function(id){ store.removeSpotLight(id); });
      return {
        count: store.lights.length,
        rows: document.querySelectorAll('#light-list .light-row').length,
        empty: !!document.querySelector('#light-list .empty'),
        panelHidden: document.getElementById('panel-lights').getAttribute('data-open') !== 'true'
          && document.getElementById('acc-lights-body').hidden,
        editorHidden: document.getElementById('light-editor').hidden,
        helpers: store.lightHelpersGroup ? store.lightHelpersGroup.children.length : -1,
        lightsInGroup: store.lightsGroup ? store.lightsGroup.children.length : -1,
        badge: document.getElementById('light-count').textContent,
        solids: store.solids.length,
        selectedLight: store.selectedLightId
      };
    })()`);

    function axisDir(origin, target) {
      const d = [target[0] - origin[0], target[1] - origin[1], target[2] - origin[2]];
      const len = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) || 1;
      return [d[0] / len, d[1] / len, d[2] / len];
    }
    const c0 = lightSetup.created[0];
    const c1 = lightSetup.created[1];

    check('modulo Dweb.Lights e secao Luzes da sidebar (fora do menu) abrem o painel',
      lightSetup.hasApi === true && lightSetup.defaultColor === '#ffffff'
        && lightSetup.menuOpen === true && lightSetup.menuItem === null
        && lightSetup.menuClosed === true
        && lightSetup.panelVisible === true && lightSetup.panelInSidebar === true
        && lightSetup.panelInMenu === false && lightSetup.hasOpenApi === true
        && lightSetup.stayedInLights === true && lightSetup.objectsClosedAfterAdd === true,
      [lightSetup.hasApi, lightSetup.defaultColor, lightSetup.menuItem, lightSetup.panelVisible,
        lightSetup.panelInSidebar, lightSetup.panelInMenu, lightSetup.menuClosed,
        lightSetup.hasOpenApi, lightSetup.stayedInLights, lightSetup.objectsClosedAfterAdd]);

    check('n luzes spot: duas criadas (Spot01 e Spot02) com cor branca, direcao unitaria e sombra',
      lightSetup.created.length === 2
        && c0 && c1 && c0.name === 'Spot01' && c1.name === 'Spot02'
        && lightSetup.created.every(function(l){
          return l.color === '#ffffff' && l.lightColor === '#ffffff' && l.sense === 1
            && l.isSpot === true && l.castShadow === true && l.shadowCast === true
            && l.mapSize === 1024 && l.helperParts === 4
            && Math.abs(l.dirLen - 1) < 1e-6
            && sameVec(l.dir, axisDir(l.origin, l.target), 1e-6)
            && sameVec(l.position, l.origin, 1e-6)
            && sameVec(l.targetPos, l.target, 1e-6);
        })
        && lightSetup.rows === 2 && lightSetup.countBadge === '2'
        && lightSetup.selectedName === 'Spot02' && lightSetup.editorVisible === true
        && lightSetup.nameInput === 'Spot02' && lightSetup.colorInput === '#ffffff'
        && lightSetup.senseOrigin === 'Sentido: Origem → Destino'
        && lightSetup.senseTarget === 'Sentido: Origem → Destino'
        && lightSetup.helpers === 2 && lightSetup.lightsInGroup === 4,
      { created: lightSetup.created, rows: lightSetup.rows, helpers: lightSetup.helpers });

    check('sombras da luz spot ligadas no editor (renderer, malhas e shadow map gerado)',
      lightSetup.shadowEnabled === true && lightSetup.solidsShadow === true
        && lightShadow.map === true
        && lightShadow.mapSize && lightShadow.mapSize[0] === 1024 && lightShadow.mapSize[1] === 1024
        && lightShadow.castShadow === true
        && lightShadow.camFar > lightShadow.dist
        && lightShadow.rendererShadows === true && lightShadow.autoUpdate === false
        && lightShadow.solidsCast === true,
      { setup: [lightSetup.shadowEnabled, lightSetup.solidsShadow], shadow: lightShadow });

    check('posicao da origem alterada pela UI move a luz e atualiza a direcao',
      Math.abs(lightVectors.afterPos.origin[0] - 30) < 1e-6
        && lightVectors.afterPos.inputX === '30'
        && Math.abs(Math.sqrt(
          lightVectors.afterPos.dir[0] * lightVectors.afterPos.dir[0]
          + lightVectors.afterPos.dir[1] * lightVectors.afterPos.dir[1]
          + lightVectors.afterPos.dir[2] * lightVectors.afterPos.dir[2]) - 1) < 1e-6
        && sameVec(lightVectors.afterPos.threePos, lightVectors.afterPos.origin, 1e-6),
      lightVectors.afterPos);

    check('direcao na ponta de origem: origem fixa, destino acompanha e comprimento preservado',
      sameVec(lightVectors.dirOrigin.origin, lightVectors.dirOrigin.originBefore, 1e-6)
        && sameVec(lightVectors.dirOrigin.dir, [0, -1, 0], 1e-6)
        && Math.abs(lightVectors.dirOrigin.target[0] - lightVectors.dirOrigin.origin[0]) < 1e-6
        && Math.abs(lightVectors.dirOrigin.target[2] - lightVectors.dirOrigin.origin[2]) < 1e-6
        && Math.abs(lightVectors.dirOrigin.target[1]
          - (lightVectors.dirOrigin.origin[1] - lightVectors.dirOrigin.lengthBefore)) < 1e-6
        && Math.abs(lightVectors.dirOrigin.lengthAfter - lightVectors.dirOrigin.lengthBefore) < 1e-4
        && sameVec(lightVectors.dirOrigin.threePos, lightVectors.dirOrigin.origin, 1e-6)
        && sameVec(lightVectors.dirOrigin.threeTarget, lightVectors.dirOrigin.target, 1e-6)
        && sameVec(lightVectors.dirOrigin.inputs, [0, -1, 0], 1e-6),
      lightVectors.dirOrigin);

    check('direcao na ponta de destino: destino fixo, origem acompanha e comprimento preservado',
      sameVec(lightVectors.dirTarget.target, lightVectors.dirTarget.targetBefore, 1e-6)
        && sameVec(lightVectors.dirTarget.dir, [1, 0, 0], 1e-6)
        && Math.abs(lightVectors.dirTarget.origin[1] - lightVectors.dirTarget.target[1]) < 1e-6
        && Math.abs(lightVectors.dirTarget.origin[2] - lightVectors.dirTarget.target[2]) < 1e-6
        && Math.abs(lightVectors.dirTarget.origin[0]
          - (lightVectors.dirTarget.target[0] - lightVectors.dirTarget.lengthBefore)) < 1e-6
        && Math.abs(lightVectors.dirTarget.lengthAfter - lightVectors.dirTarget.lengthBefore) < 1e-4
        && sameVec(lightVectors.dirTarget.threePos, lightVectors.dirTarget.origin, 1e-6)
        && sameVec(lightVectors.dirTarget.threeTarget, lightVectors.dirTarget.target, 1e-6),
      lightVectors.dirTarget);

    check('vetor de direcao nulo e recusado sem alterar a luz',
      sameVec(lightVectors.zero.dir, [1, 0, 0], 1e-6)
        && /inválido/i.test(lightVectors.zero.status || ''),
      lightVectors.zero);

    check('sentido invertido pela ponta de destino troca a ponta que emite',
      lightLooks.senseFlip.sense === -1
        && sameVec(lightLooks.senseFlip.threePos, lightLooks.senseFlip.target, 1e-6)
        && sameVec(lightLooks.senseFlip.threeTarget, lightLooks.senseFlip.origin, 1e-6)
        && lightLooks.senseFlip.labelOrigin === 'Sentido: Destino → Origem'
        && lightLooks.senseFlip.labelTarget === 'Sentido: Destino → Origem'
        && lightLooks.senseFlip.pressed === 'true'
        && /Sentido/.test(lightLooks.senseFlip.status || ''),
      lightLooks.senseFlip);

    check('sentido invertido pela ponta de origem volta ao normal',
      lightLooks.senseBack.sense === 1
        && sameVec(lightLooks.senseBack.threePos, lightLooks.senseFlip.origin, 1e-6)
        && lightLooks.senseBack.labelOrigin === 'Sentido: Origem → Destino'
        && lightLooks.senseBack.labelTarget === 'Sentido: Origem → Destino',
      lightLooks.senseBack);

    check('cor da luz alterada (branca por padrao -> #ff3366)',
      lightLooks.color.color === '#ff3366'
        && lightLooks.color.threeColor === '#ff3366'
        && lightLooks.color.helperColor === '#ff3366'
        && lightLooks.color.input === '#ff3366'
        && /255,\s*51,\s*102|ff3366/i.test(lightLooks.color.swatch || ''),
      lightLooks.color);

    check('angulo do cone ajustado pelo slider (50 graus)',
      lightLooks.angle.value === 50 && lightLooks.angle.threeDeg === 50
        && lightLooks.angle.label === '50°',
      lightLooks.angle);

    check('renomear a luz atualiza a lista e o objeto Three.js',
      lightLooks.rename.name === 'Luz Principal'
        && lightLooks.rename.row === 'Luz Principal'
        && lightLooks.rename.threeName === 'Luz Principal (luz)'
        && lightLooks.rename.input === 'Luz Principal',
      lightLooks.rename);

    check('selecionar a luz na lista troca o editor',
      lightLooks.selection.selectedId === lightLooks.selection.firstId
        && lightLooks.selection.nameInput === 'Spot01'
        && lightLooks.selection.selectedRows === 1,
      lightLooks.selection);

    check('desfazer/refazer criacao de luz preserva id, nome e objetos',
      lightHistory.countAfterAdd === 3 && lightHistory.helpersAfterAdd === 3
        && lightHistory.afterUndo.count === 2 && lightHistory.afterUndo.hasTemp === false
        && lightHistory.afterUndo.helpers === 2 && lightHistory.afterUndo.lightsInGroup === 4
        && lightHistory.afterRedo.count === 3 && lightHistory.afterRedo.hasTemp === true
        && lightHistory.afterRedo.tempName === 'LuzTemp'
        && lightHistory.afterRedo.isSpot === true && lightHistory.afterRedo.helper === true
        && lightHistory.afterRedo.color === '#ffffff',
      lightHistory);

    check('excluir luz pela lista remove o objeto da cena',
      lightHistory.afterDeleteTemp.count === 2
        && lightHistory.afterDeleteTemp.hasTemp === false
        && lightHistory.afterDeleteTemp.rows === 2,
      lightHistory.afterDeleteTemp);

    check('limpeza do teste de luzes devolve a cena anterior',
      lightClean.count === 0 && lightClean.rows === 0 && lightClean.empty === true
        && lightClean.panelHidden === true && lightClean.editorHidden === true
        && lightClean.helpers === 0 && lightClean.lightsInGroup === 0
        && lightClean.badge === '0' && lightClean.solids === lightSetup.startSolids
        && lightClean.selectedLight === null,
      lightClean);

    console.log('\n[12e] Modificar: luz spot (pontas origem/destino no painel e na vista)');
    const lightModifySetup = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var light = store.addSpotLight({
        name: 'SpotMod',
        origin: { x: 40, y: 60, z: 40 },
        target: { x: 0, y: 0, z: 0 }
      });
      window.__lightMod = { id: light.id, name: light.name };

      var group = document.getElementById('light-transform');
      var inputs = group ? group.querySelectorAll('input.v') : [];
      function val(end, axis) {
        var input = document.querySelector('#light-transform input.v[data-light="' + end + '"][data-axis="' + axis + '"]');
        return input ? input.value : null;
      }
      var slider = document.getElementById('inp-mod-light-intensity');
      var powerOut = document.getElementById('out-mod-light-intensity');
      var flySlider = document.getElementById('inp-light-intensity');
      var flyOut = document.getElementById('out-light-intensity');
      return {
        id: light.id,
        name: light.name,
        accordionOpen: document.getElementById('panel-modify').getAttribute('data-open') === 'true'
          && !document.getElementById('acc-modify-body').hidden,
        groupInsideModify: !!(group && group.closest('#acc-modify-body')),
        groupVisible: !!(group && !group.hidden),
        groupBadge: document.getElementById('modify-light-badge').textContent,
        badge: document.getElementById('modify-badge').textContent,
        objHidden: document.getElementById('obj-transform').hidden,
        emptyHidden: document.getElementById('modify-empty').hidden,
        inputCount: inputs.length,
        power: {
          exists: !!slider,
          insideGroup: !!(slider && slider.closest('#light-transform')),
          isRange: !!slider && slider.type === 'range',
          label: slider && slider.closest('label')
            ? slider.closest('label').querySelector('span').textContent.trim() : null,
          min: slider ? slider.min : null,
          max: slider ? slider.max : null,
          step: slider ? slider.step : null,
          value: slider ? slider.value : null,
          out: powerOut ? powerOut.textContent : null,
          flyValue: flySlider ? flySlider.value : null,
          flyOut: flyOut ? flyOut.textContent : null
        },
        origin: [val('origin', 'x'), val('origin', 'y'), val('origin', 'z')],
        target: [val('target', 'x'), val('target', 'y'), val('target', 'z')],
        flyoutOriginX: document.querySelector('#light-editor input.v[data-light="origin"][data-field="position"][data-axis="x"]').value,
        sense: document.getElementById('btn-mod-light-sense').textContent,
        sensePressed: document.getElementById('btn-mod-light-sense').getAttribute('aria-pressed')
      };
    })()`);

    await lib.sleep(300);
    await screenshot('shot-modificar-luz.png');

    const lightModifyFields = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var info = window.__lightMod;
      var light = store.getSpotLight(info.id);
      var out = {};

      function setInput(end, axis, value) {
        var input = document.querySelector('#light-transform input.v[data-light="' + end + '"][data-axis="' + axis + '"]');
        input.value = String(value);
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      function modVal(end, axis) {
        return document.querySelector('#light-transform input.v[data-light="' + end + '"][data-axis="' + axis + '"]').value;
      }
      function flyoutVal(end, axis) {
        return document.querySelector('#light-editor input.v[data-light="' + end + '"][data-field="position"][data-axis="' + axis + '"]').value;
      }
      function dirOf(a, b) {
        var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        return [dx / len, dy / len, dz / len];
      }

      setInput('origin', 'x', 55);
      var expected = dirOf(light.origin, light.target);
      out.originEdit = {
        originX: light.origin.x,
        targetX: light.target.x,
        threePosX: light.three.position.x,
        markerX: light.helper.userData.sourceMarker.position.x,
        dirMatches: Math.abs(light.dir.x - expected[0]) < 1e-6
          && Math.abs(light.dir.y - expected[1]) < 1e-6
          && Math.abs(light.dir.z - expected[2]) < 1e-6,
        flyoutX: flyoutVal('origin', 'x'),
        modX: modVal('origin', 'x'),
        undoLabel: store.getHistoryInfo().undoLabel
      };

      setInput('target', 'y', -20);
      out.targetEdit = {
        targetY: light.target.y,
        originY: light.origin.y,
        markerY: light.helper.userData.targetMarker.position.y,
        flyoutY: flyoutVal('target', 'y'),
        undoLabel: store.getHistoryInfo().undoLabel
      };

      // desfazer volta o destino; refazer reaplica
      window.Dweb.App.undo();
      out.undo = {
        targetY: store.getSpotLight(info.id).target.y,
        originX: store.getSpotLight(info.id).origin.x,
        modY: modVal('target', 'y')
      };
      window.Dweb.App.redo();
      out.redo = {
        targetY: store.getSpotLight(info.id).target.y,
        originX: store.getSpotLight(info.id).origin.x,
        modY: modVal('target', 'y')
      };
      return out;
    })()`);

    const lightModifyPower = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var info = window.__lightMod;
      var slider = document.getElementById('inp-mod-light-intensity');
      var out = document.getElementById('out-mod-light-intensity');
      var flySlider = document.getElementById('inp-light-intensity');
      var flyOut = document.getElementById('out-light-intensity');
      function fire(input, value) {
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      var result = {};

      // gauge do Modificar regula a potencia: luz, Three.js, readout e flyout
      fire(slider, 3.4);
      result.gauge = {
        intensity: store.getSpotLight(info.id).intensity,
        threeIntensity: store.getSpotLight(info.id).three.intensity,
        modValue: slider.value,
        modOut: out.textContent,
        flyValue: flySlider.value,
        flyOut: flyOut.textContent,
        undoLabel: store.getHistoryInfo().undoLabel
      };

      App.undo();
      result.undo = {
        intensity: store.getSpotLight(info.id).intensity,
        modValue: slider.value,
        modOut: out.textContent
      };
      App.redo();
      result.redo = {
        intensity: store.getSpotLight(info.id).intensity,
        threeIntensity: store.getSpotLight(info.id).three.intensity,
        modValue: slider.value,
        modOut: out.textContent
      };

      // o slider do flyout continua espelhando o gauge do Modificar
      fire(flySlider, 0.25);
      result.flyout = {
        intensity: store.getSpotLight(info.id).intensity,
        modValue: slider.value,
        modOut: out.textContent,
        flyOut: flyOut.textContent
      };
      App.undo();
      result.flyoutUndo = {
        intensity: store.getSpotLight(info.id).intensity,
        modValue: slider.value,
        modOut: out.textContent,
        flyValue: flySlider.value
      };
      return result;
    })()`);

    const lightModifyDrag = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var info = window.__lightMod;
      var light = store.getSpotLight(info.id);
      var vp = App.getViewport('front');

      // um solido selecionado antes: clicar na ponta passa o foco para a luz
      var solid = store.solids[0] || null;
      if (solid) { store.select(solid.id); }

      var box = new THREE.Box3(
        new THREE.Vector3(
          Math.min(light.target.x, light.origin.x) - 30,
          Math.min(light.target.y, light.origin.y) - 30, -40),
        new THREE.Vector3(
          Math.max(light.target.x, light.origin.x) + 30,
          Math.max(light.target.y, light.origin.y) + 30, 40)
      );
      vp.frameBox(box);
      vp.refreshRect();

      function screenOf(point) {
        var p = new THREE.Vector3(point.x, point.y, point.z).project(vp.camera);
        var r = vp.body.getBoundingClientRect();
        return {
          x: r.left + (p.x + 1) / 2 * r.width,
          y: r.top + (1 - p.y) / 2 * r.height
        };
      }
      function pev(type, buttons, x, y) {
        return new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: x, clientY: y,
          pointerId: 21, pointerType: 'mouse', button: 0, buttons: buttons, isPrimary: true
        });
      }
      function vec(v) { return [v.x, v.y, v.z]; }

      var start = screenOf(light.target);
      var hit = vp.pickLightEnd(start.x, start.y);
      var before = { origin: vec(light.origin), target: vec(light.target) };

      vp.body.dispatchEvent(pev('pointerdown', 1, start.x, start.y));
      var dragState = vp.drag ? {
        mode: vp.drag.mode, end: vp.drag.lightEnd, id: vp.drag.lightId
      } : null;

      window.dispatchEvent(pev('pointermove', 1, start.x + 40, start.y - 25));
      var during = {
        target: vec(light.target),
        origin: vec(light.origin),
        selectedLight: store.selectedLightId,
        solids: store.getSelection().length
      };

      window.dispatchEvent(pev('pointermove', 1, start.x + 50, start.y - 30));
      window.dispatchEvent(pev('pointerup', 0, start.x + 50, start.y - 30));

      var after = { origin: vec(light.origin), target: vec(light.target) };
      var dx = after.target[0] - before.target[0];
      var dy = after.target[1] - before.target[1];
      var dz = after.target[2] - before.target[2];
      var ox = after.target[0] - after.origin[0];
      var oy = after.target[1] - after.origin[1];
      var oz = after.target[2] - after.origin[2];
      var len = Math.sqrt(ox * ox + oy * oy + oz * oz);

      var result = {
        hit: hit ? { end: hit.end, id: hit.light.id } : null,
        state: dragState,
        during: during,
        originKept: after.origin[0] === before.origin[0]
          && after.origin[1] === before.origin[1] && after.origin[2] === before.origin[2],
        movedPositive: dx > 0 && dy > 0,
        depthKept: Math.abs(dz) < 1e-9,
        dirMatches: Math.abs(light.dir.x - ox / len) < 1e-6
          && Math.abs(light.dir.y - oy / len) < 1e-6
          && Math.abs(light.dir.z - oz / len) < 1e-6,
        threeTarget: [light.three.target.position.x, light.three.target.position.y, light.three.target.position.z],
        markerTarget: [light.helper.userData.targetMarker.position.x,
          light.helper.userData.targetMarker.position.y, light.helper.userData.targetMarker.position.z],
        modTargetX: document.querySelector('#light-transform input.v[data-light="target"][data-axis="x"]').value,
        undoLabel: store.getHistoryInfo().undoLabel,
        before: before,
        after: after
      };

      // um passo so por arraste: desfazer volta as duas pontas; refazer reaplica
      App.undo();
      result.undo = {
        origin: vec(store.getSpotLight(info.id).origin),
        target: vec(store.getSpotLight(info.id).target)
      };
      App.redo();
      result.redo = {
        origin: vec(store.getSpotLight(info.id).origin),
        target: vec(store.getSpotLight(info.id).target)
      };
      return result;
    })()`);

    const lightModifyClean = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var info = window.__lightMod;
      var solid = store.solids[0] || null;
      var out = {};

      // selecionar um solido tira a luz do Modificar
      store.selectLight(info.id);
      if (solid) { store.select(solid.id); }
      out.solidFocus = {
        lightSelected: store.selectedLightId,
        lightGroupHidden: document.getElementById('light-transform').hidden,
        objVisible: !document.getElementById('obj-transform').hidden,
        badge: document.getElementById('modify-badge').textContent,
        solidName: solid ? solid.name : null
      };

      // limpeza: devolve a cena anterior ao teste
      store.select(null);
      store.removeSpotLight(info.id);
      out.clean = {
        lights: store.lights.length,
        lightSelected: store.selectedLightId,
        lightGroupHidden: document.getElementById('light-transform').hidden,
        objHidden: document.getElementById('obj-transform').hidden,
        emptyVisible: !document.getElementById('modify-empty').hidden,
        badge: document.getElementById('modify-badge').textContent,
        solids: store.solids.length
      };
      delete window.__lightMod;
      return out;
    })()`);

    function vecNear(a, b, eps) {
      return !!a && !!b && a.length === b.length
        && a.every((v, i) => Math.abs(v - b[i]) <= eps);
    }

    check('luz selecionada aparece no MODIFICAR com origem e destino (posicoes)',
      lightModifySetup.accordionOpen === true && lightModifySetup.groupInsideModify === true
        && lightModifySetup.groupVisible === true && lightModifySetup.inputCount === 6
        && lightModifySetup.groupBadge === 'SpotMod' && lightModifySetup.badge === 'SpotMod'
        && lightModifySetup.objHidden === true && lightModifySetup.emptyHidden === true
        && lightModifySetup.origin.join('|') === '40|60|40'
        && lightModifySetup.target.join('|') === '0|0|0'
        && lightModifySetup.flyoutOriginX === '40'
        && lightModifySetup.sense === 'Sentido: Origem → Destino'
        && lightModifySetup.sensePressed === 'false',
      lightModifySetup);

    check('editar origem/destino no MODIFICAR move a luz e espelha no painel Luzes spot',
      lightModifyFields.originEdit.originX === 55 && lightModifyFields.originEdit.targetX === 0
        && lightModifyFields.originEdit.threePosX === 55 && lightModifyFields.originEdit.markerX === 55
        && lightModifyFields.originEdit.dirMatches === true
        && lightModifyFields.originEdit.flyoutX === '55' && lightModifyFields.originEdit.modX === '55'
        && lightModifyFields.originEdit.undoLabel === 'Posição da luz'
        && lightModifyFields.targetEdit.targetY === -20 && lightModifyFields.targetEdit.originY === 60
        && lightModifyFields.targetEdit.markerY === -20
        && lightModifyFields.targetEdit.flyoutY === '-20'
        && lightModifyFields.targetEdit.undoLabel === 'Posição da luz',
      lightModifyFields);

    check('alterar ponta pelo MODIFICAR entra no historico (desfazer/refazer)',
      lightModifyFields.undo.targetY === 0 && lightModifyFields.undo.originX === 55
        && lightModifyFields.undo.modY === '0'
        && lightModifyFields.redo.targetY === -20 && lightModifyFields.redo.originX === 55
        && lightModifyFields.redo.modY === '-20',
      { undo: lightModifyFields.undo, redo: lightModifyFields.redo });

    check('gauge de potencia aparece no MODIFICAR com a luz selecionada',
      lightModifySetup.power.exists === true
        && lightModifySetup.power.insideGroup === true
        && lightModifySetup.power.isRange === true
        && lightModifySetup.power.label === 'Potência'
        && lightModifySetup.power.min === '0' && lightModifySetup.power.max === '5'
        && lightModifySetup.power.step === '0.05'
        && lightModifySetup.power.value === '1' && lightModifySetup.power.out === '1.00'
        && lightModifySetup.power.flyValue === '1' && lightModifySetup.power.flyOut === '1.00',
      lightModifySetup.power);

    check('gauge de potencia regula a luz e entra no historico (desfazer/refazer)',
      lightModifyPower.gauge.intensity === 3.4
        && lightModifyPower.gauge.threeIntensity === 3.4
        && lightModifyPower.gauge.modValue === '3.4'
        && lightModifyPower.gauge.modOut === '3.40'
        && lightModifyPower.gauge.flyValue === '3.4' && lightModifyPower.gauge.flyOut === '3.40'
        && lightModifyPower.gauge.undoLabel === 'Intensidade da luz'
        && lightModifyPower.undo.intensity === 1
        && lightModifyPower.undo.modValue === '1' && lightModifyPower.undo.modOut === '1.00'
        && lightModifyPower.redo.intensity === 3.4
        && lightModifyPower.redo.threeIntensity === 3.4
        && lightModifyPower.redo.modValue === '3.4' && lightModifyPower.redo.modOut === '3.40',
      lightModifyPower);

    check('slider de potencia do flyout e o gauge do MODIFICAR ficam em sincronia',
      lightModifyPower.flyout.intensity === 0.25
        && lightModifyPower.flyout.modValue === '0.25'
        && lightModifyPower.flyout.modOut === '0.25'
        && lightModifyPower.flyout.flyOut === '0.25'
        && lightModifyPower.flyoutUndo.intensity === 3.4
        && lightModifyPower.flyoutUndo.modValue === '3.4'
        && lightModifyPower.flyoutUndo.modOut === '3.40'
        && lightModifyPower.flyoutUndo.flyValue === '3.4',
      { flyout: lightModifyPower.flyout, undo: lightModifyPower.flyoutUndo });

    check('arrastar a ponta destino na vista move so a ponta e grava um passo',
      !!lightModifyDrag.hit && lightModifyDrag.hit.end === 'target'
        && lightModifyDrag.hit.id === lightModifySetup.id
        && !!lightModifyDrag.state && lightModifyDrag.state.mode === 'light'
        && lightModifyDrag.state.end === 'target' && lightModifyDrag.state.id === lightModifySetup.id
        && lightModifyDrag.during.solids === 0
        && lightModifyDrag.during.selectedLight === lightModifySetup.id
        && lightModifyDrag.during.target[0] > lightModifyDrag.before.target[0]
        && lightModifyDrag.originKept === true
        && lightModifyDrag.movedPositive === true && lightModifyDrag.depthKept === true
        && lightModifyDrag.dirMatches === true
        && vecNear(lightModifyDrag.threeTarget, lightModifyDrag.after.target, 1e-6)
        && vecNear(lightModifyDrag.markerTarget, lightModifyDrag.after.target, 1e-6)
        && Math.abs(parseFloat(lightModifyDrag.modTargetX) - lightModifyDrag.after.target[0]) < 1e-6
        && lightModifyDrag.undoLabel === 'Mover ponta da luz',
      lightModifyDrag);

    check('desfazer/refazer o arraste da ponta devolve e reaplica as duas pontas',
      vecNear(lightModifyDrag.undo.target, lightModifyDrag.before.target, 1e-6)
        && vecNear(lightModifyDrag.undo.origin, lightModifyDrag.before.origin, 1e-6)
        && vecNear(lightModifyDrag.redo.target, lightModifyDrag.after.target, 1e-6)
        && vecNear(lightModifyDrag.redo.origin, lightModifyDrag.after.origin, 1e-6),
      { undo: lightModifyDrag.undo, redo: lightModifyDrag.redo,
        before: lightModifyDrag.before, after: lightModifyDrag.after });

    check('selecionar um solido tira a luz do MODIFICAR (e a limpeza devolve a cena)',
      lightModifyClean.solidFocus.lightSelected === null
        && lightModifyClean.solidFocus.lightGroupHidden === true
        && lightModifyClean.solidFocus.objVisible === true
        && lightModifyClean.solidFocus.badge === lightModifyClean.solidFocus.solidName
        && lightModifyClean.clean.lights === 0 && lightModifyClean.clean.lightSelected === null
        && lightModifyClean.clean.lightGroupHidden === true
        && lightModifyClean.clean.objHidden === true && lightModifyClean.clean.emptyVisible === true
        && lightModifyClean.clean.badge === '\u2014'
        && lightModifyClean.clean.solids === lightSetup.startSolids,
      lightModifyClean);

    console.log('\n[12f] Enquadrar (botao/F/duplo clique) inclui as luzes spot');
    const frameLights = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var viewIds = ['top', 'front', 'right', 'user'];
      var out = {};

      var solidBox = store.contentBounds(false);
      out.solid = {
        min: [solidBox.min.x, solidBox.min.y, solidBox.min.z],
        max: [solidBox.max.x, solidBox.max.y, solidBox.max.z]
      };

      var light = store.addSpotLight({
        name: 'SpotFrame',
        origin: { x: 260, y: 180, z: -140 },
        target: { x: 340, y: 60, z: 160 }
      });

      var union = store.contentBounds(false, true);
      out.union = {
        min: [union.min.x, union.min.y, union.min.z],
        max: [union.max.x, union.max.y, union.max.z]
      };
      out.containsLight = union.min.x <= 260 && union.max.x >= 340
        && union.min.y <= 60 && union.max.y >= 180
        && union.min.z <= -140 && union.max.z >= 160;
      out.grew = union.max.x > solidBox.max.x + 100 && union.min.z < solidBox.min.z - 100;
      var center = union.getCenter(new THREE.Vector3());
      out.center = [center.x, center.y, center.z];

      // caminho do Renderizar (padrao: so solidos) e F com solido selecionado
      var renderBox = store.contentBounds(false);
      out.renderIgnoresLights = renderBox.min.x === solidBox.min.x
        && renderBox.max.x === solidBox.max.x
        && renderBox.min.y === solidBox.min.y && renderBox.max.y === solidBox.max.y
        && renderBox.min.z === solidBox.min.z && renderBox.max.z === solidBox.max.z;
      var solid = store.solids[0] || null;
      if (solid) {
        store.select(solid.id);
        var plainSel = store.contentBounds(true);
        var selBox = store.contentBounds(true, true);
        out.selectedIgnoresLights = selBox.max.x === plainSel.max.x
          && selBox.min.z === plainSel.min.z;
      }
      store.select(null);

      // botao Enquadrar (e F sem selecao): solidos e luzes dentro das 4 vistas
      App.frameAll();
      out.views = viewIds.map(function (id) {
        var vp = App.getViewport(id);
        function ndc(p) {
          var v = new THREE.Vector3(p[0], p[1], p[2]).project(vp.camera);
          return [v.x, v.y];
        }
        return {
          id: id,
          target: [vp.target.x, vp.target.y, vp.target.z],
          origin: ndc([light.origin.x, light.origin.y, light.origin.z]),
          dest: ndc([light.target.x, light.target.y, light.target.z])
        };
      });

      // duplo clique na vista Frontal tambem enquadra a luz
      var front = App.getViewport('front');
      front.target.set(900, 900, 900);
      front.updateCamera(front.currentAspect());
      front.body.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      out.dblclickTarget = [front.target.x, front.target.y, front.target.z];

      // limpeza: remove a luz e reenquadra so os solidos
      store.removeSpotLight(light.id);
      App.frameAll();
      var back = store.contentBounds(false).getCenter(new THREE.Vector3());
      out.cleanup = {
        lights: store.lights.length,
        target: [front.target.x, front.target.y, front.target.z],
        center: [back.x, back.y, back.z]
      };
      return out;
    })()`);

    function ndcInside(list) {
      return list.every((v) => isFinite(v[0]) && isFinite(v[1])
        && Math.abs(v[0]) <= 1 && Math.abs(v[1]) <= 1);
    }
    check('caixa de enquadrar soma as pontas das luzes (Renderizar e F com solido seguem so com solidos)',
      frameLights.containsLight === true && frameLights.grew === true
        && frameLights.solid.max[0] + 100 < frameLights.union.max[0]
        && frameLights.renderIgnoresLights === true
        && frameLights.selectedIgnoresLights === true,
      frameLights);

    check('Enquadrar (botao Enquadrar / F) mantem solidos e luzes dentro das 4 vistas',
      frameLights.views.length === 4
        && frameLights.views.every((v) => ndcInside([v.origin, v.dest])
          && vecNear(v.target, frameLights.center, 1e-6)),
      frameLights.views);

    check('duplo clique na vista tambem enquadra as luzes (e a limpeza volta aos solidos)',
      vecNear(frameLights.dblclickTarget, frameLights.center, 1e-6)
        && frameLights.cleanup.lights === 0
        && vecNear(frameLights.cleanup.target, frameLights.cleanup.center, 1e-6)
        && frameLights.cleanup.center[0] < 100,
      { dblclickTarget: frameLights.dblclickTarget, cleanup: frameLights.cleanup });

    console.log('\n[12g] Importar 3DS / OBJ / 3MF pelo menu principal');
    const modelMenu = await evaluate(`(function(){
      var input = document.getElementById('model-input');
      document.getElementById('btn-menu').click();
      var menuOpen = !document.getElementById('menu-dropdown').hidden;
      var item = document.querySelector('#menu-dropdown [data-menu="import-model"]');
      var text = item ? item.textContent.replace(/\\s+/g, ' ').trim() : null;
      var clicked = null;
      var orig = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        if (this === input) { clicked = this.id; return; }
        return orig.apply(this, arguments);
      };
      if (item) { item.click(); }
      HTMLInputElement.prototype.click = orig;
      return {
        api: !!(window.Dweb.ModelIO && window.Dweb.ModelIO.parse
          && window.Dweb.ModelIO.readFile && window.Dweb.ModelIO.accepts),
        menuOpen: menuOpen,
        text: text,
        menuClosed: document.getElementById('menu-dropdown').hidden,
        clicked: clicked,
        accept: input ? input.getAttribute('accept') : null,
        multiple: input ? input.multiple : false,
        openApi: !!(window.Dweb.UI && window.Dweb.UI.openModelImport),
        solids: window.Dweb.Store.solids.length
      };
    })()`);

    check('item Importar 3DS / OBJ / 3MF no menu abre o seletor #model-input',
      modelMenu.api === true && modelMenu.menuOpen === true
        && /Importar 3DS \/ OBJ \/ 3MF/.test(modelMenu.text || '')
        && modelMenu.menuClosed === true && modelMenu.clicked === 'model-input'
        && /\.3ds/i.test(modelMenu.accept || '') && /\.obj/i.test(modelMenu.accept || '')
        && /\.3mf/i.test(modelMenu.accept || '')
        && modelMenu.multiple === true && modelMenu.openApi === true,
      modelMenu);

    await evaluate(`(function(){
      var obj = ${JSON.stringify(OBJ_FIXTURE)};
      var input = document.getElementById('model-input');
      var file = new File([obj], 'modelo.obj', { type: 'text/plain' });
      var dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await lib.sleep(1000);

    const objLoaded = await evaluate(`(function(){
      var s = window.Dweb.Store;
      var solid = s.getSelected();
      var geo = solid && solid.mesh.geometry;
      var box = geo && geo.boundingBox;
      return {
        solids: s.solids.length,
        names: s.solids.map(function(x){ return x.name; }),
        selected: solid ? solid.name : null,
        triangles: solid ? solid.triangles : -1,
        source: geo && geo.userData.source,
        box: box ? [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z] : null,
        rows: document.querySelectorAll('.obj-row').length,
        hint: document.getElementById('tess-hint').textContent,
        undoLabel: s.getHistoryInfo().undoLabel,
        status: document.getElementById('status-msg').textContent
      };
    })()`);

    check('OBJ do menu vira solido selecionado com nome, faces e bbox do arquivo',
      objLoaded.solids === modelMenu.solids + 1
        && objLoaded.names.indexOf('TetraOBJ') >= 0
        && objLoaded.selected === 'TetraOBJ'
        && objLoaded.triangles === 4
        && objLoaded.source === 'obj'
        && objLoaded.rows === objLoaded.solids
        && sameVec(objLoaded.box, [0, 0, 0, 10, 10, 10], 1e-4)
        && /TetraOBJ/.test(objLoaded.status)
        && /STL\/OBJ\/3DS\/3MF/.test(objLoaded.hint),
      objLoaded);

    const objUndo = await evaluate(`(function(){
      var s = window.Dweb.Store;
      var App = window.Dweb.App;
      App.undo();
      var afterUndo = { solids: s.solids.length, has: !!s.findByName('TetraOBJ') };
      App.redo();
      var afterRedo = { solids: s.solids.length, has: !!s.findByName('TetraOBJ') };
      return { afterUndo: afterUndo, afterRedo: afterRedo };
    })()`);
    check('desfazer/refazer a importacao OBJ mantem um passo por arquivo',
      objLoaded.undoLabel === 'Adicionar sólido'
        && objUndo.afterUndo.solids === modelMenu.solids && objUndo.afterUndo.has === false
        && objUndo.afterRedo.solids === modelMenu.solids + 1 && objUndo.afterRedo.has === true,
      objUndo);

    const threeDSB64 = make3DSFixture().toString('base64');
    await evaluate(`(function(){
      var raw = atob(${JSON.stringify(threeDSB64)});
      var bytes = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) { bytes[i] = raw.charCodeAt(i); }
      var input = document.getElementById('model-input');
      var file = new File([bytes], 'tetra.3ds', { type: 'application/octet-stream' });
      var dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await lib.sleep(1000);

    const tdsLoaded = await evaluate(`(function(){
      var s = window.Dweb.Store;
      var solid = s.getSelected();
      var geo = solid && solid.mesh.geometry;
      var box = geo && geo.boundingBox;
      return {
        solids: s.solids.length,
        names: s.solids.map(function(x){ return x.name; }),
        selected: solid ? solid.name : null,
        triangles: solid ? solid.triangles : -1,
        source: geo && geo.userData.source,
        box: box ? [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z] : null,
        status: document.getElementById('status-msg').textContent
      };
    })()`);

    check('3DS do menu: nome do objeto, matriz aplicada e Z-up -> Y-up',
      tdsLoaded.solids === modelMenu.solids + 2
        && tdsLoaded.names.indexOf('Tetra3DS') >= 0
        && tdsLoaded.selected === 'Tetra3DS'
        && tdsLoaded.triangles === 4
        && tdsLoaded.source === '3ds'
        && sameVec(tdsLoaded.box, [1, 3, -22, 21, 23, -2], 1e-3)
        && /Tetra3DS/.test(tdsLoaded.status),
      tdsLoaded);
    await screenshot('shot-importar-3ds-obj.png');

    const threeMFB64 = make3MFFixture().toString('base64');
    await evaluate(`(function(){
      var raw = atob(${JSON.stringify(threeMFB64)});
      var bytes = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) { bytes[i] = raw.charCodeAt(i); }
      var input = document.getElementById('model-input');
      var file = new File([bytes], 'tetra.3mf', { type: 'model/3mf' });
      var dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await lib.sleep(1000);

    const tmfLoaded = await evaluate(`(function(){
      var s = window.Dweb.Store;
      var solid = s.getSelected();
      var geo = solid && solid.mesh.geometry;
      var box = geo && geo.boundingBox;
      return {
        solids: s.solids.length,
        names: s.solids.map(function(x){ return x.name; }),
        selected: solid ? solid.name : null,
        triangles: solid ? solid.triangles : -1,
        source: geo && geo.userData.source,
        box: box ? [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z] : null,
        rows: document.querySelectorAll('.obj-row').length,
        hint: document.getElementById('tess-hint').textContent,
        status: document.getElementById('status-msg').textContent
      };
    })()`);

    check('3MF do menu: ZIP+XML, nome, transform do item e Z-up -> Y-up',
      tmfLoaded.solids === modelMenu.solids + 3
        && tmfLoaded.names.indexOf('Tetra3MF') >= 0
        && tmfLoaded.selected === 'Tetra3MF'
        && tmfLoaded.triangles === 4
        && tmfLoaded.source === '3mf'
        && tmfLoaded.rows === tmfLoaded.solids
        && sameVec(tmfLoaded.box, [5, 0, -10, 25, 30, 0], 1e-3)
        && /Tetra3MF/.test(tmfLoaded.status)
        && /3MF/.test(tmfLoaded.hint),
      tmfLoaded);

    const conv3mf = await evaluate(`(function(){
      var raw = atob(${JSON.stringify(threeMFB64)});
      var bytes = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) { bytes[i] = raw.charCodeAt(i); }
      var c = window.Dweb.ModelIO.convert3MFToSTL(bytes.buffer, 'tetra.3mf');
      var loaded = window.Dweb.STLIO.parse(c.stl, c.name);
      return {
        name: c.name,
        format: c.format,
        triangles: c.triangleCount,
        binary: window.Dweb.STLIO.isBinary(c.stl),
        bytes: c.stl.byteLength,
        stlTriangles: loaded.triangleCount
      };
    })()`);
    check('3MF do menu e convertido para STL binario antes de carregar na cena',
      conv3mf.name === 'Tetra3MF' && conv3mf.format === '3mf'
        && conv3mf.triangles === 4 && conv3mf.stlTriangles === 4
        && conv3mf.binary === true && conv3mf.bytes === 84 + 4 * 50,
      conv3mf);
    await screenshot('shot-importar-3mf.png');

    await evaluate(`(function(){
      var input = document.getElementById('model-input');
      var file = new File(['isto nao e um OBJ valido'], 'quebrado.obj', { type: 'text/plain' });
      var dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await lib.sleep(600);

    const badModel = await evaluate(`(function(){
      var s = window.Dweb.Store;
      return {
        solids: s.solids.length,
        status: document.getElementById('status-msg').textContent,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    check('OBJ invalido nao entra na cena e avisa na statusbar',
      badModel.solids === modelMenu.solids + 3
        && /quebrado\.obj/.test(badModel.status)
        && /Falha ao ler/.test(badModel.toast),
      badModel);

    await evaluate(`(function(){
      var input = document.getElementById('model-input');
      var file = new File(['isto nao e um ZIP 3MF valido'], 'quebrado.3mf',
        { type: 'model/3mf' });
      var dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await lib.sleep(600);

    const bad3mf = await evaluate(`(function(){
      var s = window.Dweb.Store;
      return {
        solids: s.solids.length,
        status: document.getElementById('status-msg').textContent,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    check('3MF invalido nao entra na cena e avisa na statusbar',
      bad3mf.solids === modelMenu.solids + 3
        && /quebrado\.3mf/.test(bad3mf.status)
        && /Falha ao ler/.test(bad3mf.toast),
      bad3mf);

    const modelCleanup = await evaluate(`(function(){
      var s = window.Dweb.Store;
      var ids = s.solids.filter(function(x){
        return x.name === 'TetraOBJ' || x.name === 'Tetra3DS'
          || x.name === 'Tetra3MF';
      }).map(function(x){ return x.id; });
      ids.forEach(function(id){ s.removeSolid(id); });
      s.select(null);
      return {
        removed: ids.length,
        solids: s.solids.length,
        names: s.solids.map(function(x){ return x.name; }),
        rows: document.querySelectorAll('.obj-row').length,
        propsHidden: document.getElementById('panel-props').hidden
      };
    })()`);
    check('limpeza dos importados devolve a cena ao estado anterior',
      modelCleanup.removed === 3 && modelCleanup.solids === modelMenu.solids
        && modelCleanup.rows === modelMenu.solids && modelCleanup.propsHidden === true,
      modelCleanup);

    console.log('\n[12g2] Carregar 3MF dedicado (funcao + menu)');
    const dedicatedBefore = await evaluate(`(function(){
      var s = window.Dweb.Store;
      return { solids: s.solids.length, ids: s.solids.map(function(x){ return x.id; }) };
    })()`);
    await evaluate(`(function(){
      var raw = atob(${JSON.stringify(threeMFB64)});
      var bytes = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) { bytes[i] = raw.charCodeAt(i); }
      var input = document.getElementById('three-mf-input');
      var file = new File([bytes], 'tetra-menu.3mf', { type: 'model/3mf' });
      var dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await lib.sleep(1000);

    const dedicatedLoaded = await evaluate(`(function(){
      var s = window.Dweb.Store;
      var before = ${JSON.stringify(dedicatedBefore.ids)};
      var added = s.solids.filter(function(x){ return before.indexOf(x.id) < 0; });
      var solid = s.getSelected();
      return {
        count: s.solids.length,
        added: added.map(function(x){
          return { id: x.id, name: x.name, triangles: x.triangles,
            source: x.mesh.geometry.userData.source };
        }),
        selected: solid ? solid.name : null,
        color: solid ? solid.color : null,
        displayColor: solid ? '#' + solid.mesh.material.color.getHexString() : null,
        selectionColor: s.SELECTION_COLOR,
        highlightVisible: solid && solid.highlight ? solid.highlight.visible : null,
        highlightColor: solid && solid.highlight
          ? '#' + solid.highlight.material.color.getHexString() : null,
        status: document.getElementById('status-msg').textContent,
        toast: document.getElementById('toast').textContent,
        api: !!(window.Dweb.App && typeof window.Dweb.App.load3MF === 'function')
      };
    })()`);
    check('funcao App.load3MF carrega 3MF pelo seletor dedicado',
      dedicatedLoaded.api === true
        && dedicatedLoaded.count === dedicatedBefore.solids + 1
        && dedicatedLoaded.added.length === 1
        && dedicatedLoaded.added[0].triangles === 4
        && dedicatedLoaded.added[0].source === '3mf'
        && /^Tetra3MF/.test(dedicatedLoaded.added[0].name)
        && /^Tetra3MF/.test(dedicatedLoaded.selected || '')
        && dedicatedLoaded.displayColor === dedicatedLoaded.color
        && dedicatedLoaded.highlightVisible === true
        && dedicatedLoaded.highlightColor === dedicatedLoaded.selectionColor
        && /Tetra3MF/.test(dedicatedLoaded.status)
        && /convertido para STL/.test(dedicatedLoaded.status)
        && /carregado/i.test(dedicatedLoaded.toast),
      dedicatedLoaded);

    const dedicatedRemoved = await evaluate(`(function(){
      var s = window.Dweb.Store;
      var before = ${JSON.stringify(dedicatedBefore.ids)};
      var added = s.solids.filter(function(x){ return before.indexOf(x.id) < 0; });
      added.forEach(function(x){ s.removeSolid(x.id); });
      s.select(null);
      return { removed: added.length, solids: s.solids.length,
        rows: document.querySelectorAll('.obj-row').length };
    })()`);
    check('limpeza do 3MF dedicado restaura a cena',
      dedicatedRemoved.removed === 1
        && dedicatedRemoved.solids === dedicatedBefore.solids
        && dedicatedRemoved.rows === dedicatedBefore.solids,
      dedicatedRemoved);


    console.log('\n[12h] Luz omni: irradia em todas as direcoes (PointLight + aneis)');
    const omniSetup = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var L = window.Dweb.Lights;
      var UI = window.Dweb.UI;
      var out = {
        hasApi: !!(L && L.isOmni && store.addOmniLight),
        startLights: store.lights.length,
        startSolids: store.solids.length
      };
      UI.openLights();
      var add = document.getElementById('btn-light-omni-add');
      out.hasButton = !!add;
      if (add) { add.click(); }

      var light = store.getSelectedLight();
      if (!light) { out.created = null; return out; }
      window.__omni = { id: light.id };
      var rings = light.helper ? light.helper.userData.rings : null;
      var marker = light.helper ? light.helper.userData.sourceMarker : null;
      var row = document.querySelector('#light-list .light-row.selected');
      var kind = document.querySelector('#light-list .light-kind');
      function hidden(sel) {
        var node = document.querySelector(sel);
        return node ? node.hidden : null;
      }
      out.created = {
        type: light.type,
        isOmni: L.isOmni(light),
        name: light.name,
        color: light.color,
        intensity: light.intensity,
        origin: [light.origin.x, light.origin.y, light.origin.z],
        originXInput: document.querySelector('#light-editor input.v[data-light="origin"][data-field="position"][data-axis="x"]').value,
        targetAbsent: !('target' in light),
        dirAbsent: !('dir' in light),
        angleAbsent: !('angle' in light),
        senseAbsent: !('sense' in light),
        isPoint: !!(light.three && light.three.isPointLight),
        isSpot: !!(light.three && light.three.isSpotLight),
        hasTargetObj: !!(light.three && light.three.target),
        threePos: [light.three.position.x, light.three.position.y, light.three.position.z],
        distance: light.three.distance,
        decay: light.three.decay,
        threeColor: '#' + light.three.color.getHexString(),
        castShadow: light.three.castShadow,
        mapSize: [light.three.shadow.mapSize.x, light.three.shadow.mapSize.y],
        shadowNear: light.three.shadow.camera.near,
        shadowFar: light.three.shadow.camera.far,
        omniMapSize: L.OMNI_SHADOW_MAP_SIZE,
        omniFar: L.OMNI_SHADOW_FAR,
        ringRadius: L.OMNI_RING_RADIUS,
        helperParts: light.helper ? light.helper.children.length : -1,
        ringVertices: rings ? rings.geometry.attributes.position.count : 0,
        ringPos: rings ? [rings.position.x, rings.position.y, rings.position.z] : null,
        ringScale: rings ? rings.scale.x : null,
        ringColor: rings ? '#' + rings.material.color.getHexString() : null,
        markerPos: marker ? [marker.position.x, marker.position.y, marker.position.z] : null,
        lightsInGroup: store.lightsGroup.children.length,
        helpers: store.lightHelpersGroup.children.length,
        status: document.getElementById('status-msg').textContent,
        rows: document.querySelectorAll('#light-list .light-row').length,
        rowClass: row ? row.className : null,
        rowKind: kind ? kind.textContent : null,
        rowSelected: document.querySelectorAll('#light-list .light-row.selected').length,
        editorVisible: !document.getElementById('light-editor').hidden,
        nameInput: document.getElementById('inp-light-name').value,
        colorInput: document.getElementById('inp-light-color').value,
        flyIntensity: document.getElementById('inp-light-intensity').value,
        flyOut: document.getElementById('out-light-intensity').textContent,
        modIntensity: document.getElementById('inp-mod-light-intensity').value,
        modOut: document.getElementById('out-mod-light-intensity').textContent,
        angleHidden: document.getElementById('inp-light-angle').closest('label').hidden,
        penumbraHidden: document.getElementById('inp-light-penumbra').closest('label').hidden,
        flyTargetHidden: hidden('#light-editor [data-light-end="target"]'),
        flyDirectionHidden: document.querySelector('#light-editor input.v[data-field="direction"]').closest('.vec-row').hidden,
        flySenseHidden: hidden('#btn-light-sense-origin'),
        modTargetHidden: hidden('#light-transform [data-light-end="target"]'),
        modSenseHidden: hidden('#btn-mod-light-sense'),
        modVisible: !document.getElementById('light-transform').hidden,
        flyOriginTitle: document.querySelector('#light-editor [data-light-end="origin"] h3').textContent.trim(),
        modOriginTitle: document.querySelector('#light-transform [data-light-end="origin"] h3').textContent.trim(),
        hintOmni: /omni/i.test(document.getElementById('light-editor-hint').textContent),
        modHintOmni: /omni/i.test(document.getElementById('mod-light-hint').textContent),
        badge: document.getElementById('modify-light-badge').textContent
      };
      return out;
    })()`);

    await lib.sleep(400);
    await screenshot('shot-luz-omni.png');

    const omniShadow = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var info = window.__omni;
      var light = info ? store.getSpotLight(info.id) : null;
      var renderer = window.Dweb.App.getRenderer();
      return {
        map: !!(light && light.three && light.three.shadow && light.three.shadow.map),
        mapSize: light && light.three ? [light.three.shadow.mapSize.x, light.three.shadow.mapSize.y] : null,
        camFar: light && light.three ? light.three.shadow.camera.far : null,
        castShadow: light && light.three ? light.three.castShadow : null,
        rendererShadows: !!(renderer && renderer.shadowMap.enabled),
        solidsCast: store.solids.every(function(s){
          return s.mesh.castShadow === true && s.mesh.receiveShadow === true;
        })
      };
    })()`);

    const omniEdit = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var info = window.__omni;
      var light = store.getSpotLight(info.id);
      var out = {};
      function input(sel) { return document.querySelector(sel); }
      function setPos(scope, axis, value) {
        var el = input(scope + ' input.v[data-light="origin"][data-field="position"][data-axis="' + axis + '"]');
        el.value = String(value);
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      setPos('#light-editor', 'x', 25);
      out.moveX = {
        originX: light.origin.x,
        threeX: light.three.position.x,
        ringX: light.helper.userData.rings.position.x,
        markerX: light.helper.userData.sourceMarker.position.x,
        inputX: input('#light-editor input.v[data-light="origin"][data-field="position"][data-axis="x"]').value,
        modX: input('#light-transform input.v[data-light="origin"][data-axis="x"]').value,
        undoLabel: store.getHistoryInfo().undoLabel
      };
      setPos('#light-transform', 'y', 70);
      out.moveY = {
        originY: light.origin.y,
        threeY: light.three.position.y,
        ringY: light.helper.userData.rings.position.y,
        flyY: input('#light-editor input.v[data-light="origin"][data-field="position"][data-axis="y"]').value,
        undoLabel: store.getHistoryInfo().undoLabel
      };
      out.rejects = {
        angle: store.setLightAngle(info.id, 40),
        penumbra: store.setLightPenumbra(info.id, 0.5),
        direction: store.setLightDirection(info.id, 'origin', { x: 1, y: 0, z: 0 }),
        sense: store.setLightSense(info.id, -1),
        toggle: store.toggleLightSense(info.id),
        targetPos: store.setLightPosition(info.id, 'target', 'x', 10),
        targetMove: store.moveLightEnd(info.id, 'target', { x: 1, y: 2, z: 3 }),
        angleAbsent: !('angle' in light),
        targetAbsent: !('target' in light)
      };
      var power = document.getElementById('inp-mod-light-intensity');
      power.value = '2.5';
      power.dispatchEvent(new Event('input', { bubbles: true }));
      out.power = {
        intensity: light.intensity,
        threeIntensity: light.three.intensity,
        modOut: document.getElementById('out-mod-light-intensity').textContent,
        flyValue: document.getElementById('inp-light-intensity').value,
        flyOut: document.getElementById('out-light-intensity').textContent,
        undoLabel: store.getHistoryInfo().undoLabel
      };
      App.undo();
      out.powerUndo = {
        intensity: store.getSpotLight(info.id).intensity,
        modValue: power.value,
        modOut: document.getElementById('out-mod-light-intensity').textContent,
        flyValue: document.getElementById('inp-light-intensity').value
      };
      App.redo();
      out.powerRedo = {
        intensity: store.getSpotLight(info.id).intensity,
        threeIntensity: store.getSpotLight(info.id).three.intensity,
        modOut: document.getElementById('out-mod-light-intensity').textContent,
        flyOut: document.getElementById('out-light-intensity').textContent
      };
      var color = document.getElementById('inp-light-color');
      color.value = '#3366ff';
      color.dispatchEvent(new Event('input', { bubbles: true }));
      out.color = {
        color: light.color,
        three: '#' + light.three.color.getHexString(),
        rings: '#' + light.helper.userData.rings.material.color.getHexString(),
        marker: '#' + light.helper.userData.sourceMarker.material.color.getHexString(),
        swatch: document.querySelector('#light-list .light-row.selected .light-swatch').style.background
      };
      var name = document.getElementById('inp-light-name');
      name.value = 'OmniSala';
      name.dispatchEvent(new Event('change', { bubbles: true }));
      out.rename = {
        name: light.name,
        threeName: light.three.name,
        helperName: light.helper.name,
        row: document.querySelector('#light-list .light-row.selected .obj-name').textContent,
        input: name.value
      };
      return out;
    })()`);

    const omniDrag = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var App = window.Dweb.App;
      var info = window.__omni;
      var light = store.getSpotLight(info.id);
      var vp = App.getViewport('front');

      var box = new THREE.Box3(
        new THREE.Vector3(light.origin.x - 30, light.origin.y - 30, light.origin.z - 40),
        new THREE.Vector3(light.origin.x + 30, light.origin.y + 30, light.origin.z + 40)
      );
      vp.frameBox(box);
      vp.refreshRect();

      function screenOf(point) {
        var p = new THREE.Vector3(point.x, point.y, point.z).project(vp.camera);
        var r = vp.body.getBoundingClientRect();
        return {
          x: r.left + (p.x + 1) / 2 * r.width,
          y: r.top + (1 - p.y) / 2 * r.height
        };
      }
      function pev(type, buttons, x, y) {
        return new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: x, clientY: y,
          pointerId: 22, pointerType: 'mouse', button: 0, buttons: buttons, isPrimary: true
        });
      }
      function vec(v) { return [v.x, v.y, v.z]; }

      var start = screenOf(light.origin);
      var hit = vp.pickLightEnd(start.x, start.y);
      var before = vec(light.origin);

      vp.body.dispatchEvent(pev('pointerdown', 1, start.x, start.y));
      var dragState = vp.drag ? {
        mode: vp.drag.mode, end: vp.drag.lightEnd, id: vp.drag.lightId
      } : null;

      window.dispatchEvent(pev('pointermove', 1, start.x + 40, start.y - 25));
      var during = {
        origin: vec(light.origin),
        selectedLight: store.selectedLightId,
        solids: store.getSelection().length,
        hasTarget: 'target' in light
      };
      window.dispatchEvent(pev('pointermove', 1, start.x + 50, start.y - 30));
      window.dispatchEvent(pev('pointerup', 0, start.x + 50, start.y - 30));

      var after = vec(light.origin);
      var result = {
        hit: hit ? { end: hit.end, id: hit.light.id } : null,
        state: dragState,
        during: during,
        originKeptDepth: Math.abs(after[2] - before[2]) < 1e-9,
        movedPositive: after[0] > before[0] && after[1] > before[1],
        noTarget: !('target' in light) && !('dir' in light),
        threeOrigin: vec(light.three.position),
        ringOrigin: vec(light.helper.userData.rings.position),
        markerOrigin: vec(light.helper.userData.sourceMarker.position),
        modOriginX: document.querySelector('#light-transform input.v[data-light="origin"][data-axis="x"]').value,
        flyOriginY: document.querySelector('#light-editor input.v[data-light="origin"][data-field="position"][data-axis="y"]').value,
        undoLabel: store.getHistoryInfo().undoLabel,
        before: before,
        after: after
      };

      App.undo();
      result.undo = vec(store.getSpotLight(info.id).origin);
      App.redo();
      result.redo = vec(store.getSpotLight(info.id).origin);
      return result;
    })()`);

    const omniMix = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var UI = window.Dweb.UI;
      var App = window.Dweb.App;
      var info = window.__omni;
      var out = {};
      function hidden(sel) { var n = document.querySelector(sel); return n ? n.hidden : null; }

      document.getElementById('btn-light-add').click();
      var spot = store.getSelectedLight();
      out.spot = {
        type: spot ? spot.type : null,
        isSpot: !!(spot && spot.three && spot.three.isSpotLight),
        angleHidden: document.getElementById('inp-light-angle').closest('label').hidden,
        penumbraHidden: document.getElementById('inp-light-penumbra').closest('label').hidden,
        flyTargetHidden: hidden('#light-editor [data-light-end="target"]'),
        flySenseHidden: hidden('#btn-light-sense-origin'),
        modTargetHidden: hidden('#light-transform [data-light-end="target"]'),
        modSenseHidden: hidden('#btn-mod-light-sense'),
        originTitle: document.querySelector('#light-editor [data-light-end="origin"] h3').textContent.trim(),
        hintSpot: /spot/i.test(document.getElementById('light-editor-hint').textContent),
        rows: document.querySelectorAll('#light-list .light-row').length,
        kindBadges: document.querySelectorAll('#light-list .light-kind').length
      };

      var rows = document.querySelectorAll('#light-list .light-row');
      var omniRow = null;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].getAttribute('data-id') === info.id) { omniRow = rows[i]; }
      }
      if (omniRow) { omniRow.click(); }
      var light = store.getSelectedLight();
      out.back = {
        id: light ? light.id : null,
        type: light ? light.type : null,
        angleHidden: document.getElementById('inp-light-angle').closest('label').hidden,
        flyTargetHidden: hidden('#light-editor [data-light-end="target"]'),
        modTargetHidden: hidden('#light-transform [data-light-end="target"]'),
        modSenseHidden: hidden('#btn-mod-light-sense'),
        originTitle: document.querySelector('#light-transform [data-light-end="origin"] h3').textContent.trim(),
        hintOmni: /omni/i.test(document.getElementById('mod-light-hint').textContent),
        modVisible: !document.getElementById('light-transform').hidden
      };

      rows = document.querySelectorAll('#light-list .light-row');
      var spotRow = null;
      for (i = 0; i < rows.length; i++) {
        if (rows[i].getAttribute('data-id') === spot.id) { spotRow = rows[i]; }
      }
      if (spotRow) { spotRow.querySelector('[data-act="delete"]').click(); }
      out.afterSpotDelete = {
        lights: store.lights.length,
        spotKindBadges: document.querySelectorAll('#light-list .light-kind').length,
        helpers: store.lightHelpersGroup.children.length,
        lightsInGroup: store.lightsGroup.children.length,
        selectedIsOmni: store.selectedLightId === info.id
      };

      store.removeSpotLight(info.id);
      out.afterRemove = {
        lights: store.lights.length,
        helpers: store.lightHelpersGroup.children.length,
        lightsInGroup: store.lightsGroup.children.length,
        undoLabel: store.getHistoryInfo().undoLabel,
        selectedLight: store.selectedLightId,
        rows: document.querySelectorAll('#light-list .light-row').length,
        empty: !!document.querySelector('#light-list .empty')
      };

      App.undo();
      var back = store.getSpotLight(info.id);
      out.undo = {
        has: !!back,
        type: back ? back.type : null,
        name: back ? back.name : null,
        color: back ? back.color : null,
        intensity: back ? back.intensity : null,
        origin: back ? [back.origin.x, back.origin.y, back.origin.z] : null,
        isPoint: !!(back && back.three && back.three.isPointLight),
        isSpot: !!(back && back.three && back.three.isSpotLight),
        hasTarget: !!(back && back.three && back.three.target),
        rings: !!(back && back.helper && back.helper.userData.rings),
        helperParts: back && back.helper ? back.helper.children.length : -1,
        helpers: store.lightHelpersGroup.children.length,
        lightsInGroup: store.lightsGroup.children.length
      };

      App.redo();
      out.redo = {
        lights: store.lights.length,
        has: !!store.getSpotLight(info.id),
        helpers: store.lightHelpersGroup.children.length,
        lightsInGroup: store.lightsGroup.children.length
      };

      UI.closeLights();
      store.select(null);
      out.clean = {
        solids: store.solids.length,
        lights: store.lights.length,
        panelHidden: document.getElementById('panel-lights').getAttribute('data-open') !== 'true'
          && document.getElementById('acc-lights-body').hidden,
        modLightHidden: document.getElementById('light-transform').hidden,
        propsHidden: document.getElementById('panel-props').hidden
      };
      return out;
    })()`);

    const oc = omniSetup.created || {};
    const oe = omniEdit;
    check('luz omni criada pelo botao Nova omni: PointLight sem alvo, branca, intensidade 1 e aneis',
      omniSetup.hasApi === true && omniSetup.hasButton === true
        && omniSetup.startLights === 0 && !!omniSetup.created
        && oc.type === 'omni' && oc.isOmni === true && oc.name === 'Omni01'
        && oc.color === '#ffffff' && oc.threeColor === '#ffffff' && oc.intensity === 1
        && sameVec(oc.origin, [40, 60, 40], 1e-6) && sameVec(oc.threePos, oc.origin, 1e-6)
        && oc.originXInput === '40'
        && oc.targetAbsent === true && oc.dirAbsent === true
        && oc.angleAbsent === true && oc.senseAbsent === true
        && oc.isPoint === true && oc.isSpot === false && oc.hasTargetObj === false
        && oc.distance === 0 && oc.decay === 1 && oc.castShadow === true
        && sameVec(oc.mapSize, [512, 512], 0) && oc.omniMapSize === 512
        && oc.shadowNear === 0.5 && oc.shadowFar === 500 && oc.omniFar === 500
        && oc.helperParts === 2 && oc.ringVertices === 192
        && sameVec(oc.ringPos, oc.origin, 1e-6) && oc.ringScale === 8 && oc.ringRadius === 8
        && oc.ringColor === '#ffffff' && sameVec(oc.markerPos, oc.origin, 1e-6)
        && oc.lightsInGroup === 1 && oc.helpers === 1,
      omniSetup);

    check('painel Luzes e Modificar mostram so os campos da omni (posicao, cor e potencia)',
      /omni/i.test(oc.status || '') && /criada/i.test(oc.status || '')
        && oc.rows === 1 && /omni/.test(oc.rowClass || '') && /selected/.test(oc.rowClass || '')
        && oc.rowKind === 'OMNI' && oc.rowSelected === 1
        && oc.editorVisible === true && oc.nameInput === 'Omni01' && oc.colorInput === '#ffffff'
        && oc.flyIntensity === '1' && oc.flyOut === '1.00'
        && oc.modIntensity === '1' && oc.modOut === '1.00'
        && oc.angleHidden === true && oc.penumbraHidden === true && oc.flyTargetHidden === true
        && oc.flyDirectionHidden === true && oc.flySenseHidden === true
        && oc.modTargetHidden === true && oc.modSenseHidden === true && oc.modVisible === true
        && oc.flyOriginTitle === 'Posição' && oc.modOriginTitle === 'Posição'
        && oc.hintOmni === true && oc.modHintOmni === true && oc.badge === 'Omni01',
      oc);

    check('sombra da luz omni ligada (mapa cubico 512 e frustum 500)',
      omniShadow.map === true && sameVec(omniShadow.mapSize, [512, 512], 0)
        && omniShadow.camFar === 500 && omniShadow.castShadow === true
        && omniShadow.rendererShadows === true && omniShadow.solidsCast === true,
      omniShadow);

    check('posicao da omni editada nos dois paineis move luz e gabarito (campos spot recusados)',
      oe.moveX.originX === 25 && oe.moveX.threeX === 25
        && oe.moveX.ringX === 25 && oe.moveX.markerX === 25
        && oe.moveX.inputX === '25' && oe.moveX.modX === '25'
        && oe.moveX.undoLabel === 'Posição da luz'
        && oe.moveY.originY === 70 && oe.moveY.threeY === 70 && oe.moveY.ringY === 70
        && oe.moveY.flyY === '70' && oe.moveY.undoLabel === 'Posição da luz'
        && oe.rejects.angle === false && oe.rejects.penumbra === false
        && oe.rejects.direction === false && oe.rejects.sense === false
        && oe.rejects.toggle === 0 && oe.rejects.targetPos === false
        && oe.rejects.targetMove === false
        && oe.rejects.angleAbsent === true && oe.rejects.targetAbsent === true,
      { moveX: oe.moveX, moveY: oe.moveY, rejects: oe.rejects });

    check('potencia da omni pelo gauge do Modificar espelha no flyout e desfaz/refaz',
      oe.power.intensity === 2.5 && oe.power.threeIntensity === 2.5
        && oe.power.modOut === '2.50' && oe.power.flyValue === '2.5' && oe.power.flyOut === '2.50'
        && oe.power.undoLabel === 'Intensidade da luz'
        && oe.powerUndo.intensity === 1 && oe.powerUndo.modValue === '1'
        && oe.powerUndo.modOut === '1.00' && oe.powerUndo.flyValue === '1'
        && oe.powerRedo.intensity === 2.5 && oe.powerRedo.threeIntensity === 2.5
        && oe.powerRedo.modOut === '2.50' && oe.powerRedo.flyOut === '2.50',
      oe.power);

    check('cor e nome da omni atualizam PointLight, aneis, lista e objeto Three.js',
      oe.color.color === '#3366ff' && oe.color.three === '#3366ff'
        && oe.color.rings === '#3366ff' && oe.color.marker === '#3366ff'
        && /51,\s*102,\s*255|3366ff/i.test(oe.color.swatch || '')
        && oe.rename.name === 'OmniSala' && oe.rename.threeName === 'OmniSala (luz)'
        && oe.rename.helperName === 'OmniSala (auxiliar)'
        && oe.rename.row === 'OmniSala' && oe.rename.input === 'OmniSala',
      { color: oe.color, rename: oe.rename });

    check('arrastar a cruz da omni na vista move so a posicao e grava um passo',
      !!omniDrag.hit && omniDrag.hit.end === 'origin'
        && !!omniDrag.state && omniDrag.state.mode === 'light' && omniDrag.state.end === 'origin'
        && omniDrag.hit.id === omniDrag.state.id
        && omniDrag.during.solids === 0
        && omniDrag.during.selectedLight === omniDrag.state.id
        && omniDrag.during.hasTarget === false
        && omniDrag.movedPositive === true && omniDrag.originKeptDepth === true
        && omniDrag.noTarget === true
        && sameVec(omniDrag.threeOrigin, omniDrag.after, 1e-6)
        && sameVec(omniDrag.ringOrigin, omniDrag.after, 1e-6)
        && sameVec(omniDrag.markerOrigin, omniDrag.after, 1e-6)
        && Math.abs(parseFloat(omniDrag.modOriginX) - omniDrag.after[0]) < 1e-6
        && Math.abs(parseFloat(omniDrag.flyOriginY) - omniDrag.after[1]) < 1e-6
        && omniDrag.undoLabel === 'Mover ponta da luz'
        && sameVec(omniDrag.undo, omniDrag.before, 1e-6)
        && sameVec(omniDrag.redo, omniDrag.after, 1e-6),
      omniDrag);

    check('spot e omni coexistem no painel; campos spot voltam na spot e somem na omni',
      omniMix.spot.type === 'spot' && omniMix.spot.isSpot === true
        && omniMix.spot.angleHidden === false && omniMix.spot.penumbraHidden === false
        && omniMix.spot.flyTargetHidden === false && omniMix.spot.flySenseHidden === false
        && omniMix.spot.modTargetHidden === false && omniMix.spot.modSenseHidden === false
        && omniMix.spot.originTitle === 'Origem' && omniMix.spot.hintSpot === true
        && omniMix.spot.rows === 2 && omniMix.spot.kindBadges === 1
        && omniMix.back.type === 'omni' && omniMix.back.angleHidden === true
        && omniMix.back.flyTargetHidden === true && omniMix.back.modTargetHidden === true
        && omniMix.back.modSenseHidden === true && omniMix.back.originTitle === 'Posição'
        && omniMix.back.hintOmni === true && omniMix.back.modVisible === true
        && omniMix.afterSpotDelete.lights === 1 && omniMix.afterSpotDelete.spotKindBadges === 1
        && omniMix.afterSpotDelete.helpers === 1 && omniMix.afterSpotDelete.lightsInGroup === 1
        && omniMix.afterSpotDelete.selectedIsOmni === true,
      { spot: omniMix.spot, back: omniMix.back });

    check('excluir/desfazer/refazer omni preserva PointLight, aneis e propriedades; limpeza ok',
      omniMix.afterRemove.lights === 0 && omniMix.afterRemove.helpers === 0
        && omniMix.afterRemove.lightsInGroup === 0
        && omniMix.afterRemove.undoLabel === 'Excluir luz omni'
        && omniMix.afterRemove.selectedLight === null
        && omniMix.afterRemove.rows === 0 && omniMix.afterRemove.empty === true
        && omniMix.undo.has === true && omniMix.undo.type === 'omni'
        && omniMix.undo.name === 'OmniSala' && omniMix.undo.color === '#3366ff'
        && omniMix.undo.intensity === 2.5
        && sameVec(omniMix.undo.origin, omniDrag.after, 1e-6)
        && omniMix.undo.isPoint === true && omniMix.undo.isSpot === false
        && omniMix.undo.hasTarget === false && omniMix.undo.rings === true
        && omniMix.undo.helperParts === 2 && omniMix.undo.helpers === 1
        && omniMix.undo.lightsInGroup === 1
        && omniMix.redo.lights === 0 && omniMix.redo.has === false
        && omniMix.redo.helpers === 0 && omniMix.redo.lightsInGroup === 0
        && omniMix.clean.solids === omniSetup.startSolids && omniMix.clean.lights === 0
        && omniMix.clean.panelHidden === true && omniMix.clean.modLightHidden === true
        && omniMix.clean.propsHidden === true,
      { afterRemove: omniMix.afterRemove, undo: omniMix.undo,
        redo: omniMix.redo, clean: omniMix.clean });

    console.log('\n[12i] Cameras: criar, posicao/alvo, vistas substituidas e historico');
    const cameraSetup = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var C = window.Dweb.Cameras;
      var UI = window.Dweb.UI;
      var out = {
        hasApi: !!(C && C.attach && C.sync && C.dispose
          && store.addCamera && store.removeCamera
          && store.setCameraPosition && store.setCameraView && store.toggleCameraView),
        defaults: {
          position: [C.DEFAULT_POSITION.x, C.DEFAULT_POSITION.y, C.DEFAULT_POSITION.z],
          target: [C.DEFAULT_TARGET.x, C.DEFAULT_TARGET.y, C.DEFAULT_TARGET.z],
          fov: C.DEFAULT_FOV, minFov: C.MIN_FOV, maxFov: C.MAX_FOV, color: C.DEFAULT_COLOR
        },
        startCameras: store.cameras.length,
        startLights: store.lights.length,
        startSolids: store.solids.length
      };

      document.getElementById('btn-menu').click();
      var item = document.querySelector('#menu-dropdown [data-menu="cameras"]');
      out.menuItem = item ? item.textContent.replace(/\\s+/g, ' ').trim() : null;
      document.getElementById('btn-menu').click();
      out.menuClosed = document.getElementById('menu-dropdown').hidden;
      document.querySelector('#panel-cameras .acc-toggle').click();
      var panel = document.getElementById('panel-cameras');
      out.panelVisible = panel.getAttribute('data-open') === 'true'
        && !document.getElementById('acc-cameras-body').hidden;
      out.panelInSidebar = !!panel.closest('#sidebar');
      out.panelInMenu = !!(panel && panel.closest('#app-menu'));
      out.hasOpenApi = !!(UI && UI.openCameras);

      var add = document.getElementById('btn-camera-add');
      add.click();
      add.click();
      out.stayedInCameras = panel.getAttribute('data-open') === 'true'
        && !document.getElementById('acc-cameras-body').hidden;
      out.objectsClosedAfterAdd = document.getElementById('panel-objects').getAttribute('data-open') !== 'true';
      window.__cameraTest = { ids: store.cameras.map(function(c){ return c.id; }) };

      out.created = store.cameras.map(function(c){
        var h = c.helper, u = h ? h.userData : {};
        var p = c.three;
        var dir = new THREE.Vector3(0, 0, -1).applyQuaternion(p.quaternion);
        return {
          id: c.id, name: c.name, fov: c.fov, color: c.color,
          position: [c.position.x, c.position.y, c.position.z],
          target: [c.target.x, c.target.y, c.target.z],
          isPersp: !!(p && p.isPerspectiveCamera),
          threePos: [p.position.x, p.position.y, p.position.z],
          threeFov: p.fov,
          dir: [dir.x, dir.y, dir.z],
          helperParts: h ? h.children.length : 0,
          helperRole: h ? h.userData.role : null,
          bodyPos: u.body ? [u.body.position.x, u.body.position.y, u.body.position.z] : null,
          bodyScale: u.body ? u.body.scale.x : 0,
          frustumFov: u.frustumFov,
          axis: u.axis ? [
            u.axis.geometry.attributes.position.getX(0),
            u.axis.geometry.attributes.position.getY(0),
            u.axis.geometry.attributes.position.getZ(0),
            u.axis.geometry.attributes.position.getX(1),
            u.axis.geometry.attributes.position.getY(1),
            u.axis.geometry.attributes.position.getZ(1)
          ] : null,
          positionMarker: u.positionMarker ? [u.positionMarker.position.x, u.positionMarker.position.y, u.positionMarker.position.z] : null,
          targetMarker: u.targetMarker ? [u.targetMarker.position.x, u.targetMarker.position.y, u.targetMarker.position.z] : null,
          markerOpacity: u.positionMarker ? u.positionMarker.material.opacity : null
        };
      });

      out.rows = document.querySelectorAll('#camera-list .camera-row').length;
      out.countBadge = document.getElementById('camera-count').textContent;
      out.selectedId = store.selectedCameraId;
      out.selectedName = store.getSelectedCamera() ? store.getSelectedCamera().name : null;
      out.helperCount = store.cameraHelpersGroup ? store.cameraHelpersGroup.children.length : -1;
      out.editorVisible = !document.getElementById('camera-editor').hidden;
      out.nameInput = document.getElementById('inp-camera-name').value;
      out.fovInput = document.getElementById('inp-camera-fov').value;
      out.fovOut = document.getElementById('out-camera-fov').textContent;
      out.modFovInput = document.getElementById('inp-mod-camera-fov').value;
      out.modFovOut = document.getElementById('out-mod-camera-fov').textContent;
      out.fields = {
        flyPosX: document.querySelector('#camera-editor input.v[data-camera="position"][data-axis="x"]').value,
        flyTargetZ: document.querySelector('#camera-editor input.v[data-camera="target"][data-axis="z"]').value,
        modPosY: document.querySelector('#camera-transform input.v[data-camera="position"][data-axis="y"]').value,
        modTargetX: document.querySelector('#camera-transform input.v[data-camera="target"][data-axis="x"]').value
      };
      out.flyViewButtons = document.querySelectorAll('#panel-cameras .camera-view-btn').length;
      out.modViewButtons = document.querySelectorAll('#camera-transform .camera-view-btn').length;
      out.modVisible = !document.getElementById('camera-transform').hidden;
      out.modBadge = document.getElementById('modify-camera-badge').textContent;
      out.modifyBadge = document.getElementById('modify-badge').textContent;
      out.objHidden = document.getElementById('obj-transform').hidden;
      out.modifyEmptyHidden = document.getElementById('modify-empty').hidden;
      out.solidsSelected = store.getSelection().length;
      out.propsHidden = document.getElementById('panel-props').hidden;
      out.status = document.getElementById('status-msg').textContent;
      return out;
    })()`);

    const cameraEdit = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var app = window.Dweb.App;
      var ids = window.__cameraTest.ids;
      var c1 = store.getCamera(ids[0]);
      var c2 = store.getCamera(ids[1]);
      var out = {};
      function setInput(sel, value) {
        var input = document.querySelector(sel);
        input.value = String(value);
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      function xyz(v) { return [v.x, v.y, v.z]; }

      // c2 selecionada: posicao pelo painel Cameras
      setInput('#camera-editor input.v[data-camera="position"][data-axis="x"]', 10);
      out.pos = {
        position: xyz(c2.position), target: xyz(c2.target),
        threePos: xyz(c2.three.position),
        bodyPos: xyz(c2.helper.userData.body.position),
        markerPos: xyz(c2.helper.userData.positionMarker.position),
        axis0: [
          c2.helper.userData.axis.geometry.attributes.position.getX(0),
          c2.helper.userData.axis.geometry.attributes.position.getY(0),
          c2.helper.userData.axis.geometry.attributes.position.getZ(0)
        ],
        modPosX: document.querySelector('#camera-transform input.v[data-camera="position"][data-axis="x"]').value,
        undoLabel: store.getHistoryInfo().undoLabel
      };
      app.undo();
      out.posUndo = xyz(store.getCamera(c2.id).position);
      app.redo();
      out.posRedo = xyz(store.getCamera(c2.id).position);
      c2 = store.getCamera(c2.id);

      // alvo pelo painel Modificar
      var posBeforeTarget = xyz(c2.position);
      setInput('#camera-transform input.v[data-camera="target"][data-axis="y"]', 15);
      out.target = {
        target: xyz(c2.target), positionKept: xyz(c2.position),
        positionBefore: posBeforeTarget,
        markerTarget: xyz(c2.helper.userData.targetMarker.position),
        threeDir: (function(){
          var v = new THREE.Vector3(0, 0, -1).applyQuaternion(c2.three.quaternion);
          return [v.x, v.y, v.z];
        })(),
        flyTargetY: document.querySelector('#camera-editor input.v[data-camera="target"][data-axis="y"]').value,
        undoLabel: store.getHistoryInfo().undoLabel
      };

      // campo de visao pelo slider do Modificar
      var fovInput = document.getElementById('inp-mod-camera-fov');
      fovInput.value = '60';
      fovInput.dispatchEvent(new Event('input', { bubbles: true }));
      var halfW = Math.tan(30 * Math.PI / 180) * (16 / 9);
      out.fov = {
        value: c2.fov, threeFov: c2.three.fov,
        frustumFov: c2.helper.userData.frustumFov,
        flyInput: document.getElementById('inp-camera-fov').value,
        flyOut: document.getElementById('out-camera-fov').textContent,
        modInput: fovInput.value,
        modOut: document.getElementById('out-mod-camera-fov').textContent,
        cornerX: c2.helper.userData.body.geometry.attributes.position.getX(1),
        expectedCornerX: -halfW,
        undoLabel: store.getHistoryInfo().undoLabel
      };
      out.fovClamp = {
        ok: store.setCameraFov(c2.id, 999),
        high: store.getCamera(c2.id).fov,
        highThree: store.getCamera(c2.id).three.fov
      };
      store.setCameraFov(c2.id, 60);
      c2 = store.getCamera(c2.id);

      // renomear
      setInput('#inp-camera-name', 'Câmera Panorâmica');
      out.rename = {
        name: c2.name, threeName: c2.three.name, helperName: c2.helper.name,
        row: document.querySelector('#camera-list .camera-row.selected .obj-name').textContent,
        input: document.getElementById('inp-camera-name').value,
        undoLabel: store.getHistoryInfo().undoLabel
      };

      // selecionar a primeira camera pela lista
      document.querySelectorAll('#camera-list .camera-row')[0].click();
      out.selectFirst = {
        selectedId: store.selectedCameraId, firstId: c1.id,
        nameInput: document.getElementById('inp-camera-name').value,
        flyPosX: document.querySelector('#camera-editor input.v[data-camera="position"][data-axis="x"]').value,
        modBadge: document.getElementById('modify-camera-badge').textContent,
        modifyBadge: document.getElementById('modify-badge').textContent,
        selectedRows: document.querySelectorAll('#camera-list .camera-row.selected').length,
        editorVisible: !document.getElementById('camera-editor').hidden
      };

      // valor invalido nao altera a camera e o campo e ressincronizado
      var inp = document.querySelector('#camera-editor input.v[data-camera="position"][data-axis="x"]');
      inp.value = 'abc';
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      out.invalid = { input: inp.value, position: xyz(c1.position) };
      return out;
    })()`);

    const cameraView = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var app = window.Dweb.App;
      var ids = window.__cameraTest.ids;
      var c2 = store.getCamera(ids[1]);
      var out = {};
      function xyz(v) { return [v.x, v.y, v.z]; }
      function rowAt(i) { return document.querySelectorAll('#camera-list .camera-row')[i]; }
      function tagAt(i) {
        var tag = rowAt(i).querySelector('.camera-view-tag');
        return { text: tag.textContent, hidden: tag.hidden };
      }
      function btn(scope, view) {
        return document.querySelector(scope + ' .camera-view-btn[data-camera-view="' + view + '"]');
      }
      function boundId(viewId) {
        var vp = app.getViewport(viewId);
        return vp.boundCamera ? vp.boundCamera.id : null;
      }

      // c2 selecionada: substitui a vista Superior
      rowAt(1).click();
      btn('#panel-cameras', 'top').click();
      var vpTop = app.getViewport('top');
      var paneTop = vpTop.pane;
      var cam = vpTop.camera;
      out.top = {
        mapping: store.cameraViews.top, cameraId: c2.id,
        bound: vpTop.isCameraBound(), boundId: boundId('top'),
        isPersp: !!(cam && cam.isPerspectiveCamera),
        camPos: xyz(cam.position), camFov: cam.fov,
        paneClass: paneTop.classList.contains('is-camera'),
        paneCamId: paneTop.getAttribute('data-camera-id'),
        title: paneTop.querySelector('.vp-title').textContent,
        axis: paneTop.querySelector('.vp-axis').textContent,
        restoreHidden: paneTop.querySelector('.vp-restore').hidden,
        pressedFly: btn('#panel-cameras', 'top').getAttribute('aria-pressed'),
        pressedMod: btn('#camera-transform', 'top').getAttribute('aria-pressed'),
        rowTag: tagAt(1),
        resetDisabled: document.getElementById('btn-camera-view-reset').disabled,
        modResetDisabled: document.querySelector('#camera-transform .camera-view-reset').disabled,
        undoLabel: store.getHistoryInfo().undoLabel
      };

      // mover a camera atualiza a vista substituida ao vivo
      var posY = document.querySelector('#camera-editor input.v[data-camera="position"][data-axis="y"]');
      posY.value = '50';
      posY.dispatchEvent(new Event('change', { bubbles: true }));
      var camAfter = vpTop.camera;
      var dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camAfter.quaternion);
      var toTarget = new THREE.Vector3(
        c2.target.x - c2.position.x,
        c2.target.y - c2.position.y,
        c2.target.z - c2.position.z
      ).normalize();
      out.follow = {
        camPos: xyz(camAfter.position), camFov: camAfter.fov,
        dir: [dir.x, dir.y, dir.z],
        toTarget: [toTarget.x, toTarget.y, toTarget.z],
        align: dir.dot(toTarget)
      };
      return out;
    })()`);

    await lib.sleep(350);
    await screenshot('shot-cameras.png');

    const cameraView2 = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var app = window.Dweb.App;
      var ids = window.__cameraTest.ids;
      var c1 = store.getCamera(ids[0]);
      var c2 = store.getCamera(ids[1]);
      var out = {};
      function rowAt(i) { return document.querySelectorAll('#camera-list .camera-row')[i]; }
      function tagAt(i) {
        var tag = rowAt(i).querySelector('.camera-view-tag');
        return { text: tag.textContent, hidden: tag.hidden };
      }
      function btn(scope, view) {
        return document.querySelector(scope + ' .camera-view-btn[data-camera-view="' + view + '"]');
      }
      function boundId(viewId) {
        var vp = app.getViewport(viewId);
        return vp.boundCamera ? vp.boundCamera.id : null;
      }

      // c1 selecionada: substitui a vista Frontal (c2 continua na Superior)
      rowAt(0).click();
      btn('#panel-cameras', 'front').click();
      out.split = {
        front: store.cameraViews.front, top: store.cameraViews.top, c1Id: c1.id,
        vpFrontId: boundId('front'), vpTopId: boundId('top'),
        titleFront: app.getViewport('front').pane.querySelector('.vp-title').textContent,
        tag1: tagAt(0), tag2: tagAt(1),
        pressedTop: btn('#panel-cameras', 'top').getAttribute('aria-pressed'),
        pressedFront: btn('#panel-cameras', 'front').getAttribute('aria-pressed')
      };

      // c2 selecionada: substitui a Frontal (troca c1 por c2)
      rowAt(1).click();
      btn('#panel-cameras', 'front').click();
      out.replaced = {
        front: store.cameraViews.front, top: store.cameraViews.top,
        vpFrontId: boundId('front'), tag1: tagAt(0), tag2: tagAt(1)
      };
      app.undo();
      out.replaceUndo = {
        front: store.cameraViews.front, top: store.cameraViews.top,
        vpFrontId: boundId('front'), tag1: tagAt(0), tag2: tagAt(1)
      };
      app.redo();
      out.replaceRedo = {
        front: store.cameraViews.front, top: store.cameraViews.top,
        vpFrontId: boundId('front')
      };

      // clicar de novo no botao ativo devolve a vista Superior original
      btn('#panel-cameras', 'top').click();
      var vpTop2 = app.getViewport('top');
      var paneTop2 = vpTop2.pane;
      out.toggleOff = {
        top: store.cameraViews.top, front: store.cameraViews.front,
        bound: vpTop2.isCameraBound(),
        isOrtho: !!(vpTop2.camera && vpTop2.camera.isOrthographicCamera),
        title: paneTop2.querySelector('.vp-title').textContent,
        axis: paneTop2.querySelector('.vp-axis').textContent.replace(/\\s+/g, ' ').trim(),
        paneClass: paneTop2.classList.contains('is-camera'),
        restoreHidden: paneTop2.querySelector('.vp-restore').hidden,
        pressedFly: btn('#panel-cameras', 'top').getAttribute('aria-pressed')
      };

      // excluir c2 (exibida na Frontal): a vista volta ao original; undo recria
      rowAt(1).querySelector('[data-act="delete"]').click();
      out.deleted = {
        cameras: store.cameras.length, hasC2: !!store.getCamera(c2.id),
        front: store.cameraViews.front,
        vpFrontBound: app.getViewport('front').isCameraBound(),
        titleFront: app.getViewport('front').pane.querySelector('.vp-title').textContent,
        rows: document.querySelectorAll('#camera-list .camera-row').length,
        helpers: store.cameraHelpersGroup.children.length,
        undoLabel: store.getHistoryInfo().undoLabel
      };
      app.undo();
      var back = store.getCamera(c2.id);
      var vpFrontBack = app.getViewport('front');
      var paneFrontBack = vpFrontBack.pane;
      out.deleteUndo = {
        hasC2: !!back, name: back ? back.name : null,
        isPersp: !!(back && back.three && back.three.isPerspectiveCamera),
        helper: !!(back && back.helper && back.helper.parent),
        front: store.cameraViews.front,
        vpFrontId: boundId('front'),
        title: paneFrontBack.querySelector('.vp-title').textContent,
        restoreHidden: paneFrontBack.querySelector('.vp-restore').hidden,
        rows: document.querySelectorAll('#camera-list .camera-row').length,
        selectedId: store.selectedCameraId
      };
      app.redo();
      out.deleteRedo = {
        cameras: store.cameras.length, hasC2: !!store.getCamera(c2.id),
        front: store.cameraViews.front,
        vpFrontBound: app.getViewport('front').isCameraBound(),
        titleFront: app.getViewport('front').pane.querySelector('.vp-title').textContent
      };
      return out;
    })()`);

    const cameraRender = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var app = window.Dweb.App;
      var ids = window.__cameraTest.ids;
      var c1 = store.getCamera(ids[0]);
      var out = {};
      function xyz(v) { return [v.x, v.y, v.z]; }
      function btn(scope, view) {
        return document.querySelector(scope + ' .camera-view-btn[data-camera-view="' + view + '"]');
      }
      function rowAt(i) { return document.querySelectorAll('#camera-list .camera-row')[i]; }

      // c1 selecionada: substitui Superior (flyout) e Usuario (Modificar)
      rowAt(0).click();
      btn('#panel-cameras', 'top').click();
      btn('#camera-transform', 'user').click();
      out.assign = {
        top: store.cameraViews.top, user: store.cameraViews.user,
        vpTopId: app.getViewport('top').boundCamera ? app.getViewport('top').boundCamera.id : null,
        vpUserId: app.getViewport('user').boundCamera ? app.getViewport('user').boundCamera.id : null,
        topPressedFly: btn('#panel-cameras', 'top').getAttribute('aria-pressed'),
        userPressedMod: btn('#camera-transform', 'user').getAttribute('aria-pressed'),
        tag: rowAt(0).querySelector('.camera-view-tag').textContent
      };

      // renderiza a vista Superior (substituida pela camera)
      var result = app.renderView('top');
      var vpTop = app.getViewport('top');
      var vpUser = app.getViewport('user');
      out.render = {
        hasResult: !!result,
        viewId: result ? result.viewId : null,
        label: result ? result.label : null,
        width: result ? result.width : 0,
        height: result ? result.height : 0,
        png: !!(result && result.dataUrl && result.dataUrl.indexOf('data:image/png;base64,') === 0),
        bytes: result && result.dataUrl ? result.dataUrl.length : 0,
        helpersVisible: store.cameraHelpersGroup ? store.cameraHelpersGroup.visible : null,
        stillBoundTop: vpTop.isCameraBound(),
        boundId: vpTop.boundCamera ? vpTop.boundCamera.id : null,
        camPos: xyz(vpTop.camera.position),
        camFov: vpTop.camera.fov,
        titleTop: vpTop.pane.querySelector('.vp-title').textContent
      };

      // botao Restaurar vista do cabecalho da janela Usuario
      var paneUser = vpUser.pane;
      var restoreBtn = paneUser.querySelector('.vp-restore');
      out.restoreBtn = { hidden: restoreBtn.hidden, title: restoreBtn.title };
      restoreBtn.click();
      out.afterPaneRestore = {
        user: store.cameraViews.user,
        vpUserBound: vpUser.isCameraBound(),
        isBaseUser: vpUser.camera === vpUser.baseCamera,
        titleUser: paneUser.querySelector('.vp-title').textContent,
        restoreHidden: restoreBtn.hidden,
        topStill: store.cameraViews.top,
        topBound: vpTop.isCameraBound(),
        undoLabel: store.getHistoryInfo().undoLabel
      };

      // botao Restaurar vistas originais do flyout devolve a Superior
      var reset = document.getElementById('btn-camera-view-reset');
      out.resetBefore = { disabled: reset.disabled };
      reset.click();
      out.afterReset = {
        views: {
          top: store.cameraViews.top, front: store.cameraViews.front,
          right: store.cameraViews.right, user: store.cameraViews.user
        },
        vpTopBound: vpTop.isCameraBound(),
        vpTopTitle: vpTop.pane.querySelector('.vp-title').textContent,
        resetDisabled: reset.disabled,
        modResetDisabled: document.querySelector('#camera-transform .camera-view-reset').disabled,
        undoLabel: store.getHistoryInfo().undoLabel
      };
      return out;
    })()`);

    const cameraDrag = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var app = window.Dweb.App;
      var ids = window.__cameraTest.ids;
      var camera = store.getCamera(ids[0]);
      var vp = app.getViewport('right');
      var out = {};
      function xyz(v) { return [v.x, v.y, v.z]; }
      function same3(a, b, eps) {
        if (!a || !b || a.length !== b.length) { return false; }
        for (var i = 0; i < a.length; i++) {
          if (Math.abs(a[i] - b[i]) > eps) { return false; }
        }
        return true;
      }

      var minX = Math.min(camera.position.x, camera.target.x) - 30;
      var maxX = Math.max(camera.position.x, camera.target.x) + 30;
      var minY = Math.min(camera.position.y, camera.target.y) - 30;
      var maxY = Math.max(camera.position.y, camera.target.y) + 30;
      var minZ = Math.min(camera.position.z, camera.target.z) - 30;
      var maxZ = Math.max(camera.position.z, camera.target.z) + 30;
      vp.frameBox(new THREE.Box3(
        new THREE.Vector3(minX, minY, minZ),
        new THREE.Vector3(maxX, maxY, maxZ)
      ));
      vp.refreshRect();

      function screenOf(point) {
        var p = new THREE.Vector3(point.x, point.y, point.z).project(vp.camera);
        var r = vp.body.getBoundingClientRect();
        return {
          x: r.left + (p.x + 1) / 2 * r.width,
          y: r.top + (1 - p.y) / 2 * r.height
        };
      }
      function pev(type, buttons, x, y) {
        return new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: x, clientY: y,
          pointerId: 33, pointerType: 'mouse', button: 0, buttons: buttons, isPrimary: true
        });
      }

      store.selectCamera(camera.id);
      var start = screenOf(camera.target);
      var hit = vp.pickCameraPoint(start.x, start.y);
      var beforePos = xyz(camera.position);
      var beforeTarget = xyz(camera.target);

      vp.body.dispatchEvent(pev('pointerdown', 1, start.x, start.y));
      var state = vp.drag
        ? { mode: vp.drag.mode, id: vp.drag.cameraId, end: vp.drag.cameraEnd }
        : null;

      window.dispatchEvent(pev('pointermove', 1, start.x + 45, start.y - 25));
      var during = xyz(camera.target);
      window.dispatchEvent(pev('pointermove', 1, start.x + 50, start.y - 30));
      window.dispatchEvent(pev('pointerup', 0, start.x + 50, start.y - 30));

      var afterTarget = xyz(camera.target);
      var afterPos = xyz(camera.position);
      out = {
        hit: hit ? { id: hit.camera.id, end: hit.end } : null,
        state: state,
        duringMoved: during[1] !== beforeTarget[1] || during[2] !== beforeTarget[2],
        positionKept: same3(afterPos, beforePos, 1e-9),
        depthKept: Math.abs(afterTarget[0] - beforeTarget[0]) < 1e-9,
        moved: afterTarget[1] !== beforeTarget[1] || afterTarget[2] !== beforeTarget[2],
        threePos: xyz(camera.three.position),
        helperTarget: xyz(camera.helper.userData.targetMarker.position),
        modTargetY: document.querySelector('#camera-transform input.v[data-camera="target"][data-axis="y"]').value,
        flyTargetY: document.querySelector('#camera-editor input.v[data-camera="target"][data-axis="y"]').value,
        undoLabel: store.getHistoryInfo().undoLabel,
        beforePos: beforePos, afterPos: afterPos,
        beforeTarget: beforeTarget, afterTarget: afterTarget
      };
      app.undo();
      out.undo = xyz(store.getCamera(camera.id).target);
      app.redo();
      out.redo = xyz(store.getCamera(camera.id).target);
      return out;
    })()`);

    const cameraMisc = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var UI = window.Dweb.UI;
      var app = window.Dweb.App;
      var id = window.__cameraTest.ids[0];
      var out = {};

      // selecionar camera pelo painel: objeto ativo do Modificar
      document.querySelectorAll('#camera-list .camera-row')[0].click();
      out.camSelected = {
        selected: store.selectedCameraId === id,
        modVisible: !document.getElementById('camera-transform').hidden,
        solidSel: store.getSelection().length,
        propsHidden: document.getElementById('panel-props').hidden
      };

      // selecionar um solido tira a camera do Modificar
      document.querySelector('.obj-row').click();
      out.solidSelected = {
        camera: store.selectedCameraId,
        camHidden: document.getElementById('camera-transform').hidden,
        modVisible: !document.getElementById('obj-transform').hidden,
        modifyEmptyHidden: document.getElementById('modify-empty').hidden
      };

      // selecionar a camera de novo limpa o solido e o painel de propriedades
      store.selectCamera(id);
      out.camAgain = {
        camera: store.selectedCameraId,
        solidSel: store.getSelection().length,
        propsHidden: document.getElementById('panel-props').hidden,
        camVisible: !document.getElementById('camera-transform').hidden
      };

      // Esc limpa a selecao da camera (com a secao Cameras fechada)
      UI.closeCameras();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      out.esc = {
        camera: store.selectedCameraId,
        camHidden: document.getElementById('camera-transform').hidden,
        modifyEmptyVisible: !document.getElementById('modify-empty').hidden
      };

      // limpeza: remove todas as cameras e devolve as 4 vistas originais
      store.cameras.map(function(c){ return c.id; }).forEach(function(cid){
        store.removeCamera(cid);
      });
      store.select(null);
      store.selectCamera(null);
      store.selectLight(null);

      var defaults = {};
      ['top', 'front', 'right', 'user'].forEach(function(viewId){
        var vp = app.getViewport(viewId);
        defaults[viewId] = {
          bound: vp.isCameraBound(),
          isBase: vp.camera === vp.baseCamera,
          title: vp.pane.querySelector('.vp-title').textContent,
          restoreHidden: vp.pane.querySelector('.vp-restore').hidden,
          paneCam: vp.pane.classList.contains('is-camera')
        };
      });
      out.clean = {
        cameras: store.cameras.length,
        rows: document.querySelectorAll('#camera-list .camera-row').length,
        empty: !!document.querySelector('#camera-list .empty'),
        helpers: store.cameraHelpersGroup ? store.cameraHelpersGroup.children.length : -1,
        badge: document.getElementById('camera-count').textContent,
        panelHidden: document.getElementById('panel-cameras').getAttribute('data-open') !== 'true'
          && document.getElementById('acc-cameras-body').hidden,
        editorHidden: document.getElementById('camera-editor').hidden,
        modHidden: document.getElementById('camera-transform').hidden,
        selectedCamera: store.selectedCameraId,
        views: {
          top: store.cameraViews.top, front: store.cameraViews.front,
          right: store.cameraViews.right, user: store.cameraViews.user
        },
        defaults: defaults,
        solids: store.solids.length,
        lights: store.lights.length
      };
      return out;
    })()`);

    const camDefaultDist = Math.sqrt(40 * 40 + 30 * 30 + 60 * 60);
    const camC0 = cameraSetup.created[0] || {};
    const camC1 = cameraSetup.created[1] || {};

    check('modulo Dweb.Cameras e secao Cameras da sidebar (fora do menu) abrem com padroes corretos',
      cameraSetup.hasApi === true
        && sameVec(cameraSetup.defaults.position, [40, 30, 60], 1e-9)
        && sameVec(cameraSetup.defaults.target, [0, 0, 0], 1e-9)
        && cameraSetup.defaults.fov === 45 && cameraSetup.defaults.minFov === 10
        && cameraSetup.defaults.maxFov === 120 && cameraSetup.defaults.color === '#4fc3f7'
        && cameraSetup.startCameras === 0 && cameraSetup.startLights === 0
        && cameraSetup.startSolids === 2 && cameraSetup.menuItem === null
        && cameraSetup.menuClosed === true && cameraSetup.panelVisible === true
        && cameraSetup.panelInSidebar === true && cameraSetup.panelInMenu === false
        && cameraSetup.hasOpenApi === true && cameraSetup.stayedInCameras === true
        && cameraSetup.objectsClosedAfterAdd === true,
      [cameraSetup.hasApi, cameraSetup.defaults, cameraSetup.panelVisible,
        cameraSetup.panelInSidebar, cameraSetup.panelInMenu, cameraSetup.startCameras,
        cameraSetup.startLights, cameraSetup.startSolids, cameraSetup.stayedInCameras,
        cameraSetup.objectsClosedAfterAdd]);

    check('duas cameras criadas (Câmera01 e Câmera02): PerspectiveCamera, frustum, eixo e marcadores',
      cameraSetup.created.length === 2
        && camC0.name === 'Câmera01' && camC1.name === 'Câmera02'
        && cameraSetup.created.every(function(c){
          return c.isPersp === true && c.fov === 45 && c.threeFov === 45 && c.frustumFov === 45
            && c.color === '#4fc3f7'
            && sameVec(c.position, [40, 30, 60], 1e-6)
            && sameVec(c.target, [0, 0, 0], 1e-6)
            && sameVec(c.threePos, c.position, 1e-6)
            && sameVec(c.dir, axisDir(c.position, c.target), 1e-6)
            && c.helperParts === 4 && c.helperRole === 'camera-helper'
            && sameVec(c.bodyPos, c.position, 1e-6)
            && Math.abs(c.bodyScale - camDefaultDist) < 1e-4
            && sameVec(c.axis.slice(0, 3), c.position, 1e-6)
            && sameVec(c.axis.slice(3, 6), c.target, 1e-6)
            && sameVec(c.positionMarker, c.position, 1e-6)
            && sameVec(c.targetMarker, c.target, 1e-6);
        })
        && Math.abs(camC0.markerOpacity - 0.34) < 1e-6
        && Math.abs(camC1.markerOpacity - 0.9) < 1e-6
        && cameraSetup.rows === 2 && cameraSetup.countBadge === '2'
        && cameraSetup.helperCount === 2
        && cameraSetup.selectedName === 'Câmera02' && cameraSetup.editorVisible === true
        && cameraSetup.nameInput === 'Câmera02'
        && cameraSetup.fovInput === '45' && cameraSetup.fovOut === '45°'
        && cameraSetup.modFovInput === '45' && cameraSetup.modFovOut === '45°'
        && cameraSetup.fields.flyPosX === '40' && cameraSetup.fields.flyTargetZ === '0'
        && cameraSetup.fields.modPosY === '30' && cameraSetup.fields.modTargetX === '0'
        && cameraSetup.flyViewButtons === 4 && cameraSetup.modViewButtons === 4
        && cameraSetup.modVisible === true && cameraSetup.modBadge === 'Câmera02'
        && cameraSetup.modifyBadge === 'Câmera02'
        && cameraSetup.objHidden === true && cameraSetup.modifyEmptyHidden === true
        && cameraSetup.solidsSelected === 0 && cameraSetup.propsHidden === true
        && /Câmera02/.test(cameraSetup.status || '') && /criada/i.test(cameraSetup.status || ''),
      cameraSetup);

    check('posicao da camera editada na UI move Three.js/gabarito e desfaz/refaz',
      sameVec(cameraEdit.pos.position, [10, 30, 60], 1e-6)
        && sameVec(cameraEdit.pos.target, [0, 0, 0], 1e-6)
        && sameVec(cameraEdit.pos.threePos, cameraEdit.pos.position, 1e-6)
        && sameVec(cameraEdit.pos.bodyPos, cameraEdit.pos.position, 1e-6)
        && sameVec(cameraEdit.pos.markerPos, cameraEdit.pos.position, 1e-6)
        && sameVec(cameraEdit.pos.axis0, [10, 30, 60], 1e-6)
        && cameraEdit.pos.modPosX === '10'
        && cameraEdit.pos.undoLabel === 'Posição da câmera'
        && sameVec(cameraEdit.posUndo, [40, 30, 60], 1e-6)
        && sameVec(cameraEdit.posRedo, [10, 30, 60], 1e-6),
      { pos: cameraEdit.pos, undo: cameraEdit.posUndo, redo: cameraEdit.posRedo });

    check('alvo (ponto visto) editado no Modificar mantem a posicao e aponta o Three.js para o alvo',
      sameVec(cameraEdit.target.target, [0, 15, 0], 1e-6)
        && sameVec(cameraEdit.target.positionKept, cameraEdit.target.positionBefore, 1e-9)
        && sameVec(cameraEdit.target.positionKept, [10, 30, 60], 1e-6)
        && sameVec(cameraEdit.target.markerTarget, [0, 15, 0], 1e-6)
        && sameVec(cameraEdit.target.threeDir, axisDir([10, 30, 60], [0, 15, 0]), 1e-6)
        && cameraEdit.target.flyTargetY === '15'
        && cameraEdit.target.undoLabel === 'Alvo da câmera',
      cameraEdit.target);

    check('campo de visao pelo slider (60 graus): limita em 10..120, refaz o frustum e espelha nos paineis',
      cameraEdit.fov.value === 60 && cameraEdit.fov.threeFov === 60
        && cameraEdit.fov.frustumFov === 60
        && cameraEdit.fov.flyInput === '60' && cameraEdit.fov.flyOut === '60°'
        && cameraEdit.fov.modInput === '60' && cameraEdit.fov.modOut === '60°'
        && Math.abs(cameraEdit.fov.cornerX - cameraEdit.fov.expectedCornerX) < 1e-4
        && cameraEdit.fov.undoLabel === 'Campo de visão da câmera'
        && cameraEdit.fovClamp.ok === true && cameraEdit.fovClamp.high === 120
        && cameraEdit.fovClamp.highThree === 120,
      cameraEdit.fov);

    check('renomear camera atualiza lista/objetos; selecionar na lista troca o editor e entrada invalida e ignorada',
      cameraEdit.rename.name === 'Câmera Panorâmica'
        && cameraEdit.rename.threeName === 'Câmera Panorâmica (câmera)'
        && cameraEdit.rename.helperName === 'Câmera Panorâmica (auxiliar)'
        && cameraEdit.rename.row === 'Câmera Panorâmica'
        && cameraEdit.rename.input === 'Câmera Panorâmica'
        && cameraEdit.rename.undoLabel === 'Renomear câmera'
        && cameraEdit.selectFirst.selectedId === cameraEdit.selectFirst.firstId
        && cameraEdit.selectFirst.nameInput === 'Câmera01'
        && cameraEdit.selectFirst.flyPosX === '40'
        && cameraEdit.selectFirst.modBadge === 'Câmera01'
        && cameraEdit.selectFirst.modifyBadge === 'Câmera01'
        && cameraEdit.selectFirst.selectedRows === 1 && cameraEdit.selectFirst.editorVisible === true
        && cameraEdit.invalid.input === '40'
        && sameVec(cameraEdit.invalid.position, [40, 30, 60], 1e-6),
      { rename: cameraEdit.rename, select: cameraEdit.selectFirst, invalid: cameraEdit.invalid });

    check('substituir a vista Superior pela vista da camera: PerspectiveCamera, titulo, botao restaurar e indicadores',
      cameraView.top.mapping === cameraView.top.cameraId
        && cameraView.top.bound === true && cameraView.top.boundId === cameraView.top.cameraId
        && cameraView.top.isPersp === true
        && sameVec(cameraView.top.camPos, [10, 30, 60], 1e-6)
        && cameraView.top.camFov === 60
        && cameraView.top.paneClass === true
        && cameraView.top.paneCamId === cameraView.top.cameraId
        && cameraView.top.title === 'Câmera: Câmera Panorâmica'
        && cameraView.top.axis === 'perspectiva · 60°'
        && cameraView.top.restoreHidden === false
        && cameraView.top.pressedFly === 'true' && cameraView.top.pressedMod === 'true'
        && cameraView.top.rowTag.text === 'SUP' && cameraView.top.rowTag.hidden === false
        && cameraView.top.resetDisabled === false && cameraView.top.modResetDisabled === false
        && cameraView.top.undoLabel === 'Exibir câmera na vista'
        && sameVec(cameraView.follow.camPos, [10, 50, 60], 1e-6)
        && cameraView.follow.camFov === 60
        && cameraView.follow.align > 0.999999
        && sameVec(cameraView.follow.dir, cameraView.follow.toTarget, 1e-6),
      { top: cameraView.top, follow: cameraView.follow });

    check('vistas independentes: duas cameras em janelas diferentes, troca por outra camera, undo/redo e toggle',
      cameraView2.split.front === cameraView2.split.c1Id
        && cameraView2.split.top !== cameraView2.split.c1Id
        && cameraView2.split.vpFrontId === cameraView2.split.c1Id
        && cameraView2.split.vpTopId !== cameraView2.split.c1Id
        && cameraView2.split.titleFront === 'Câmera: Câmera01'
        && cameraView2.split.tag1.text === 'FRT' && cameraView2.split.tag1.hidden === false
        && cameraView2.split.tag2.text === 'SUP' && cameraView2.split.tag2.hidden === false
        && cameraView2.split.pressedTop === 'false' && cameraView2.split.pressedFront === 'true'
        && cameraView2.replaced.front !== cameraView2.split.c1Id
        && cameraView2.replaced.front === cameraView2.replaced.top
        && cameraView2.replaced.vpFrontId === cameraView2.replaced.front
        && cameraView2.replaced.tag1.hidden === true
        && cameraView2.replaced.tag2.text === 'SUP+FRT' && cameraView2.replaced.tag2.hidden === false
        && cameraView2.replaceUndo.front === cameraView2.split.c1Id
        && cameraView2.replaceUndo.top === cameraView2.replaced.top
        && cameraView2.replaceUndo.vpFrontId === cameraView2.split.c1Id
        && cameraView2.replaceUndo.tag1.text === 'FRT'
        && cameraView2.replaceUndo.tag2.text === 'SUP'
        && cameraView2.replaceRedo.front === cameraView2.replaced.front
        && cameraView2.replaceRedo.top === cameraView2.replaced.top
        && cameraView2.replaceRedo.vpFrontId === cameraView2.replaced.front
        && cameraView2.toggleOff.top === null
        && cameraView2.toggleOff.bound === false && cameraView2.toggleOff.isOrtho === true
        && cameraView2.toggleOff.title === 'Superior'
        && /X .* Z/.test(cameraView2.toggleOff.axis)
        && cameraView2.toggleOff.paneClass === false
        && cameraView2.toggleOff.restoreHidden === true
        && cameraView2.toggleOff.pressedFly === 'false',
      cameraView2);

    check('excluir camera exibida restaura a vista; undo recria camera e vinculo; redo exclui de novo',
      cameraView2.deleted.cameras === 1 && cameraView2.deleted.hasC2 === false
        && cameraView2.deleted.front === null
        && cameraView2.deleted.vpFrontBound === false
        && cameraView2.deleted.titleFront === 'Frontal'
        && cameraView2.deleted.rows === 1 && cameraView2.deleted.helpers === 1
        && cameraView2.deleted.undoLabel === 'Excluir câmera'
        && cameraView2.deleteUndo.hasC2 === true
        && cameraView2.deleteUndo.name === 'Câmera Panorâmica'
        && cameraView2.deleteUndo.isPersp === true && cameraView2.deleteUndo.helper === true
        && cameraView2.deleteUndo.front === cameraView2.deleteUndo.vpFrontId
        && cameraView2.deleteUndo.vpFrontId !== null
        && cameraView2.deleteUndo.title === 'Câmera: Câmera Panorâmica'
        && cameraView2.deleteUndo.restoreHidden === false
        && cameraView2.deleteUndo.rows === 2
        && cameraView2.deleteUndo.selectedId === cameraSetup.created[0].id
        && cameraView2.deleteRedo.cameras === 1 && cameraView2.deleteRedo.hasC2 === false
        && cameraView2.deleteRedo.front === null
        && cameraView2.deleteRedo.vpFrontBound === false
        && cameraView2.deleteRedo.titleFront === 'Frontal',
      cameraView2);

    check('renderizar vista substituida usa a camera: PNG, rotulo, gabaritos restaurados e vista preservada',
      cameraRender.assign.top === cameraRender.assign.vpTopId
        && cameraRender.assign.user === cameraRender.assign.vpUserId
        && cameraRender.assign.topPressedFly === 'true'
        && cameraRender.assign.userPressedMod === 'true'
        && cameraRender.assign.tag === 'SUP+USU'
        && cameraRender.render.hasResult === true && cameraRender.render.viewId === 'top'
        && cameraRender.render.label === 'Superior (Câmera01)'
        && cameraRender.render.width > 0 && cameraRender.render.height > 0
        && cameraRender.render.png === true && cameraRender.render.bytes > 5000
        && cameraRender.render.helpersVisible === true
        && cameraRender.render.stillBoundTop === true
        && cameraRender.render.boundId === cameraRender.assign.top
        && sameVec(cameraRender.render.camPos, [40, 30, 60], 1e-6)
        && cameraRender.render.camFov === 45
        && cameraRender.render.titleTop === 'Câmera: Câmera01'
        && cameraRender.restoreBtn.hidden === false
        && /Restaurar a vista Usu/.test(cameraRender.restoreBtn.title || '')
        && cameraRender.afterPaneRestore.user === null
        && cameraRender.afterPaneRestore.vpUserBound === false
        && cameraRender.afterPaneRestore.isBaseUser === true
        && cameraRender.afterPaneRestore.titleUser === 'Usuário'
        && cameraRender.afterPaneRestore.restoreHidden === true
        && cameraRender.afterPaneRestore.topStill === cameraRender.assign.top
        && cameraRender.afterPaneRestore.topBound === true
        && cameraRender.afterPaneRestore.undoLabel === 'Restaurar vista original'
        && cameraRender.resetBefore.disabled === false
        && cameraRender.afterReset.views.top === null
        && cameraRender.afterReset.views.front === null
        && cameraRender.afterReset.views.right === null
        && cameraRender.afterReset.views.user === null
        && cameraRender.afterReset.vpTopBound === false
        && cameraRender.afterReset.vpTopTitle === 'Superior'
        && cameraRender.afterReset.resetDisabled === true
        && cameraRender.afterReset.modResetDisabled === true
        && cameraRender.afterReset.undoLabel === 'Restaurar vista original',
      cameraRender);

    check('arrastar o ponto Alvo da camera na vista move so o alvo, mantem profundidade e grava um passo',
      !!cameraDrag.hit && cameraDrag.hit.id === cameraSetup.created[0].id
        && cameraDrag.hit.end === 'target'
        && !!cameraDrag.state && cameraDrag.state.mode === 'camera'
        && cameraDrag.state.id === cameraSetup.created[0].id
        && cameraDrag.state.end === 'target'
        && cameraDrag.duringMoved === true
        && cameraDrag.positionKept === true
        && cameraDrag.depthKept === true && cameraDrag.moved === true
        && sameVec(cameraDrag.threePos, cameraDrag.beforePos, 1e-6)
        && sameVec(cameraDrag.helperTarget, cameraDrag.afterTarget, 1e-6)
        && Math.abs(parseFloat(cameraDrag.modTargetY) - cameraDrag.afterTarget[1]) < 1e-3
        && Math.abs(parseFloat(cameraDrag.flyTargetY) - cameraDrag.afterTarget[1]) < 1e-3
        && cameraDrag.undoLabel === 'Mover ponto da câmera'
        && sameVec(cameraDrag.undo, cameraDrag.beforeTarget, 1e-6)
        && sameVec(cameraDrag.redo, cameraDrag.afterTarget, 1e-6),
      cameraDrag);

    check('camera selecionada some ao escolher solido, volta a limpar o solido e Esc limpa a selecao',
      cameraMisc.camSelected.selected === true && cameraMisc.camSelected.modVisible === true
        && cameraMisc.camSelected.solidSel === 0 && cameraMisc.camSelected.propsHidden === true
        && cameraMisc.solidSelected.camera === null
        && cameraMisc.solidSelected.camHidden === true
        && cameraMisc.solidSelected.modVisible === true
        && cameraMisc.solidSelected.modifyEmptyHidden === true
        && cameraMisc.camAgain.camera !== null
        && cameraMisc.camAgain.solidSel === 0
        && cameraMisc.camAgain.propsHidden === true
        && cameraMisc.camAgain.camVisible === true
        && cameraMisc.esc.camera === null
        && cameraMisc.esc.camHidden === true
        && cameraMisc.esc.modifyEmptyVisible === true,
      cameraMisc);

    check('limpeza do teste de cameras devolve as 4 vistas originais e a cena anterior',
      cameraMisc.clean.cameras === 0 && cameraMisc.clean.rows === 0
        && cameraMisc.clean.empty === true && cameraMisc.clean.helpers === 0
        && cameraMisc.clean.badge === '0'
        && cameraMisc.clean.panelHidden === true && cameraMisc.clean.editorHidden === true
        && cameraMisc.clean.modHidden === true && cameraMisc.clean.selectedCamera === null
        && cameraMisc.clean.views.top === null && cameraMisc.clean.views.front === null
        && cameraMisc.clean.views.right === null && cameraMisc.clean.views.user === null
        && cameraMisc.clean.defaults.top.bound === false && cameraMisc.clean.defaults.top.isBase === true
        && cameraMisc.clean.defaults.top.title === 'Superior' && cameraMisc.clean.defaults.top.restoreHidden === true
        && cameraMisc.clean.defaults.front.title === 'Frontal'
        && cameraMisc.clean.defaults.right.title === 'Lateral'
        && cameraMisc.clean.defaults.user.title === 'Usuário'
        && cameraMisc.clean.defaults.user.bound === false && cameraMisc.clean.defaults.user.isBase === true
        && cameraMisc.clean.defaults.top.paneCam === false
        && cameraMisc.clean.solids === cameraSetup.startSolids
        && cameraMisc.clean.lights === cameraSetup.startLights,
      cameraMisc.clean);

    console.log('\n[12j] Exportar/importar 3MF com materiais');

    const z3Start = await evaluate(`(function(){
      var S = window.Dweb.Store;
      return {
        solids: S.solids.length,
        ids: S.solids.map(function(x){ return x.id; }),
        rows: document.querySelectorAll('.obj-row').length
      };
    })()`);

    const z3Setup = await evaluate(`(function(){
      var S = window.Dweb.Store;
      var P = window.Dweb.Primitives;
      var made = S.transaction('Teste 3MF', function () {
        var a = S.addGeometry(P.createTessellated('box', 8, 48), {
          name: 'Caixa3MF', material: 'red', select: false
        });
        var b = S.addGeometry(P.createTessellated('sphere', 6, 48), {
          name: 'Bola3MF', color: '#e05050', select: false
        });
        b.mesh.position.set(20, 0, 0);
        S.touchTransform(b);
        return [a, b];
      });
      var list = S.exportList('all');
      var buf = window.Dweb.ModelIO.to3MF(list, { title: 'Teste navegador 3MF' });
      var parsed = window.Dweb.ModelIO.parse(buf, 'roundtrip.3mf');
      var models = (parsed.models || []).map(function(m){
        return { name: m.name, color: m.color, triangles: m.triangleCount,
                 source: m.geometry.userData.source };
      });
      var byName = {};
      models.forEach(function(m){ byName[m.name] = m; });
      var btn = document.getElementById('btn-save-3mf');
      return {
        made: made.map(function(x){
          return { id: x.id, name: x.name, color: x.color,
                   materialId: x.materialId, triangles: x.triangles };
        }),
        hasButton: !!btn,
        buttonText: btn ? btn.textContent.trim() : null,
        buttonTitle: btn ? btn.getAttribute('title') : null,
        hasApi: !!(window.Dweb.App && window.Dweb.App.export3MF
          && window.Dweb.ModelIO.to3MF),
        listHasMeta: list.every(function(x){
          return typeof x.color === 'string' && typeof x.materialId === 'string';
        }),
        zip: window.Dweb.ModelIO.is3MF(buf),
        parsedCount: models.length,
        total: parsed.triangleCount,
        caixa: byName['Caixa3MF'] || null,
        bola: byName['Bola3MF'] || null,
        sourceAll: models.every(function(m){ return m.source === '3mf'; })
      };
    })()`);

    check('botao Salvar 3MF e API ModelIO.to3MF disponiveis',
      z3Setup.hasButton === true && z3Setup.buttonText === 'Salvar 3MF'
        && /3MF/.test(z3Setup.buttonTitle || '') && z3Setup.hasApi === true,
      { button: z3Setup.buttonText, title: z3Setup.buttonTitle, api: z3Setup.hasApi });
    check('Store.exportList inclui cor e material de cada solido',
      z3Setup.listHasMeta === true, z3Setup.listHasMeta);
    check('3MF gerado contem todos os solidos e cada um com sua cor',
      z3Setup.zip === true
        && z3Setup.parsedCount === z3Start.solids + 2
        && z3Setup.sourceAll === true
        && z3Setup.total > 0,
      { count: z3Setup.parsedCount, expected: z3Start.solids + 2, total: z3Setup.total });
    check('round-trip do 3MF preserva nome, cor, material e triangulos',
      !!z3Setup.caixa && !!z3Setup.bola
        && z3Setup.caixa.color === '#b04a42'
        && z3Setup.caixa.triangles === z3Setup.made[0].triangles
        && z3Setup.bola.color === '#e05050'
        && z3Setup.bola.triangles === z3Setup.made[1].triangles
        && z3Setup.made[0].materialId === 'red'
        && z3Setup.made[1].materialId === 'custom',
      { caixa: z3Setup.caixa, bola: z3Setup.bola, made: z3Setup.made });

    const z3Import = await evaluate(`(function(){
      var S = window.Dweb.Store;
      var list = S.exportList('all').filter(function(x){
        return x.name === 'Caixa3MF' || x.name === 'Bola3MF';
      });
      var buf = window.Dweb.ModelIO.to3MF(list, { title: 'Importar 3MF' });
      var beforeIds = S.solids.map(function(x){ return x.id; });
      var input = document.getElementById('model-input');
      var file = new File([new Uint8Array(buf)], 'materiais.3mf', { type: 'model/3mf' });
      var dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return { beforeIds: beforeIds, beforeCount: S.solids.length };
    })()`);
    await lib.sleep(1200);

    const z3Loaded = await evaluate(`(function(){
      var S = window.Dweb.Store;
      var before = ${JSON.stringify(z3Import.beforeIds)};
      var added = S.solids.filter(function(x){ return before.indexOf(x.id) < 0; });
      return {
        added: added.map(function(x){
          return { name: x.name, color: x.color, materialId: x.materialId,
                   triangles: x.triangles,
                   source: x.mesh.geometry.userData.source };
        }),
        count: S.solids.length,
        status: document.getElementById('status-msg').textContent,
        rows: document.querySelectorAll('.obj-row').length,
        undoLabel: S.getHistoryInfo().undoLabel
      };
    })()`);

    check('importar 3MF cria um solido por objeto do arquivo',
      z3Loaded.added.length === 2
        && z3Loaded.count === z3Import.beforeCount + 2
        && z3Loaded.rows === z3Loaded.count
        && /2 s\u00f3lidos importados de "materiais\.3mf"/.test(z3Loaded.status)
        && z3Loaded.undoLabel === 'Adicionar s\u00f3lido',
      z3Loaded);

    const z3Red = z3Loaded.added.filter(function(x){ return x.materialId === 'red'; })[0];
    const z3Custom = z3Loaded.added.filter(function(x){ return x.materialId === 'custom'; })[0];
    check('materiais do 3MF voltam ao cenario (catalogo e personalizado)',
      !!z3Red && !!z3Custom
        && z3Red.color === '#b04a42'
        && z3Red.triangles === z3Setup.caixa.triangles
        && /Caixa3MF/.test(z3Red.name)
        && z3Red.source === '3mf'
        && z3Custom.color === '#e05050'
        && z3Custom.triangles === z3Setup.bola.triangles
        && /Bola3MF/.test(z3Custom.name)
        && z3Custom.source === '3mf',
      z3Loaded.added);

    const z3Download = await evaluate(`(function(){
      document.getElementById('btn-save-3mf').click();
      return {
        status: document.getElementById('status-msg').textContent,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    let z3File = null;
    for (let i = 0; i < 50 && !z3File; i++) {
      const files = fs.readdirSync(DOWNLOAD_DIR)
        .filter((f) => /^3dweb-.*\.3mf$/.test(f));
      if (files.length) { z3File = files[0]; }
      else { await lib.sleep(100); }
    }
    check('download 3MF grava arquivo e status informa materiais',
      !!z3File && /3MF salvo: 3dweb-.*\.3mf/.test(z3Download.status)
        && /materiais/.test(z3Download.status)
        && /3MF/.test(z3Download.toast),
      { file: z3File, status: z3Download.status, toast: z3Download.toast });
    if (z3File) {
      const buf = fs.readFileSync(path.join(DOWNLOAD_DIR, z3File));
      const entries = readStoredZip(buf);
      const xml = entries['3D/3dmodel.model'] || '';
      check('arquivo 3MF baixado: pacote OPC valido e basematerials com as cores',
        buf[0] === 0x50 && buf[1] === 0x4b
          && !!entries['[Content_Types].xml'] && !!entries['_rels/.rels']
          && /<basematerials id="1">/.test(xml)
          && /displaycolor="#B04A42FF"/.test(xml)
          && /displaycolor="#E05050FF"/.test(xml)
          && /name="Caixa3MF"/.test(xml)
          && /name="Bola3MF"/.test(xml),
        { bytes: buf.length, entries: Object.keys(entries) });
      try { fs.unlinkSync(path.join(DOWNLOAD_DIR, z3File)); } catch (e) { /* ok */ }
    }

    const z3Cleanup = await evaluate(`(function(){
      var S = window.Dweb.Store;
      var keep = ${JSON.stringify(z3Start.ids)};
      S.solids.filter(function(x){ return keep.indexOf(x.id) < 0; })
        .forEach(function(x){ S.removeSolid(x.id); });
      S.select(null);
      window.Dweb.App.redraw();
      return {
        solids: S.solids.length,
        rows: document.querySelectorAll('.obj-row').length,
        names: S.solids.map(function(x){ return x.name; }),
        propsHidden: document.getElementById('panel-props').hidden
      };
    })()`);
    check('limpeza do teste 3MF devolve a cena ao estado anterior',
      z3Cleanup.solids === z3Start.solids
        && z3Cleanup.rows === z3Start.rows
        && z3Cleanup.propsHidden === true,
      z3Cleanup);

    console.log('\n[12j2] Exportar 3DS com solidos, materiais, luzes e cameras');

    const d3Start = await evaluate(`(function(){
      var S = window.Dweb.Store;
      return {
        solidIds: S.solids.map(function(x){ return x.id; }),
        lightIds: S.lights.map(function(x){ return x.id; }),
        cameraIds: S.cameras.map(function(x){ return x.id; }),
        solids: S.solids.length, lights: S.lights.length, cameras: S.cameras.length,
        rows: document.querySelectorAll('.obj-row').length,
        propsHidden: document.getElementById('panel-props').hidden,
        selectedSolidId: S.selectionId,
        selectedLightId: S.selectedLightId,
        selectedCameraId: S.selectedCameraId
      };
    })()`);

    const d3Setup = await evaluate(`(function(){
      var S = window.Dweb.Store;
      var P = window.Dweb.Primitives;
      var made = S.transaction('Teste 3DS', function () {
        var a = S.addGeometry(P.createTessellated('box', 8, 48), {
          name: 'Caixa3DS', material: 'red', select: false
        });
        var b = S.addGeometry(P.createTessellated('sphere', 6, 48), {
          name: 'Bola3DS', color: '#e05050', select: false
        });
        b.mesh.position.set(20, 0, 0);
        S.touchTransform(b);
        return [a, b];
      });
      var spot = S.addSpotLight({
        name: 'Spot3DS', color: '#ffcc80', intensity: 2.5,
        origin: { x: 10, y: 20, z: 30 }, target: { x: 0, y: 5, z: -10 },
        angle: 40, penumbra: 0.25
      });
      var omni = S.addOmniLight({
        name: 'Omni3DS', color: '#80ccff', intensity: 0.5,
        origin: { x: -5, y: 8, z: 2 }
      });
      var cam = S.addCamera({
        name: 'Camera3DS', position: { x: 40, y: 30, z: 60 },
        target: { x: 1, y: 2, z: 3 }, fov: 55
      });
      var list = S.exportList('all').filter(function(x){
        return x.name === 'Caixa3DS' || x.name === 'Bola3DS';
      });
      var buf = window.Dweb.ModelIO.to3DS(list, {
        lights: [spot, omni], cameras: [cam]
      });
      var rt = window.Dweb.ModelIO.parse(buf, 'roundtrip.3ds');
      var btn = document.getElementById('btn-save-3ds');
      return {
        made: made.map(function(x){
          return { id: x.id, name: x.name, color: x.color,
                   materialId: x.materialId, triangles: x.triangles };
        }),
        ids: {
          solids: made.map(function(x){ return x.id; }),
          lights: [spot.id, omni.id],
          cameras: [cam.id]
        },
        names: { spot: spot.name, omni: omni.name, camera: cam.name },
        hasButton: !!btn,
        inMenu: !!(btn && btn.closest('#menu-dropdown')),
        menu: btn ? btn.getAttribute('data-menu') : null,
        buttonText: btn ? btn.textContent.trim() : null,
        buttonTitle: btn ? btn.getAttribute('title') : null,
        hasApi: !!(window.Dweb.App && window.Dweb.App.export3DS
          && window.Dweb.ModelIO.to3DS),
        is3DS: window.Dweb.ModelIO.is3DS(buf),
        roundtrip: {
          format: rt.format, triangles: rt.triangleCount,
          objects: rt.objectCount, source: rt.geometry.userData.source
        }
      };
    })()`);

    check('botao Salvar 3DS no menu e API App.export3DS/ModelIO.to3DS disponiveis',
      d3Setup.hasButton === true && d3Setup.inMenu === true
        && d3Setup.menu === 'save-3ds'
        && d3Setup.buttonText === 'Salvar 3DS'
        && /3DS/.test(d3Setup.buttonTitle || '') && d3Setup.hasApi === true,
      { button: d3Setup.buttonText, title: d3Setup.buttonTitle,
        menu: d3Setup.menu, api: d3Setup.hasApi });
    check('round-trip 3DS no navegador preserva as duas malhas e triangulos',
      d3Setup.is3DS === true && d3Setup.roundtrip.format === '3ds'
        && d3Setup.roundtrip.source === '3ds'
        && d3Setup.roundtrip.objects === 2
        && d3Setup.roundtrip.triangles
          === d3Setup.made[0].triangles + d3Setup.made[1].triangles,
      { roundtrip: d3Setup.roundtrip, made: d3Setup.made });

    const d3Download = await evaluate(`(function(){
      document.getElementById('btn-save-3ds').click();
      return {
        status: document.getElementById('status-msg').textContent,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    let d3File = null;
    for (let i = 0; i < 50 && !d3File; i++) {
      const files = fs.readdirSync(DOWNLOAD_DIR)
        .filter((f) => /^3dweb-.*\.3ds$/.test(f));
      if (files.length) { d3File = files[0]; }
      else { await lib.sleep(100); }
    }
    const d3Solids = d3Start.solids + 2;
    const d3Lights = d3Start.lights + 2;
    const d3Cameras = d3Start.cameras + 1;
    check('download 3DS grava arquivo e status informa solidos, luzes e cameras',
      !!d3File && d3Download.status.indexOf('3DS salvo: 3dweb-') === 0
        && d3Download.status.indexOf(d3Solids + ' s\u00f3lido(s)') >= 0
        && d3Download.status.indexOf(d3Lights + ' luz(es)') >= 0
        && d3Download.status.indexOf(d3Cameras + ' c\u00e2mera(s)') >= 0
        && /3DS/.test(d3Download.toast),
      { file: d3File, status: d3Download.status, toast: d3Download.toast });

    let d3Data = null;
    if (d3File) {
      try {
        const buf = fs.readFileSync(path.join(DOWNLOAD_DIR, d3File));
        const tree = read3DSExport(buf);
        const matColors = {};
        all3DS(tree, 0xAFFF).forEach((m) => {
          const nameNode = child3DS(m, 0xA000);
          const diff = child3DS(m, 0xA020);
          const colorNode = diff && child3DS(diff, 0x0010);
          if (nameNode && colorNode) { matColors[nameNode.name] = colorNode.color; }
        });
        const meshByName = {};
        named3DS(tree, 0x4100).forEach((o) => {
          const tri = child3DS(o, 0x4100);
          const faces = tri && child3DS(tri, 0x4120);
          const fm = faces && child3DS(faces, 0x4130);
          meshByName[o.name] = {
            materialName: fm ? fm.materialName : null,
            faces: faces ? faces.faces.length : 0
          };
        });
        const lightByName = {};
        named3DS(tree, 0x4600).forEach((o) => {
          lightByName[o.name] = child3DS(o, 0x4600);
        });
        const camByName = {};
        named3DS(tree, 0x4700).forEach((o) => {
          camByName[o.name] = child3DS(o, 0x4700);
        });
        d3Data = {
          tree: tree, matColors: matColors, meshByName: meshByName,
          lightByName: lightByName, camByName: camByName,
          flat: flat3DS(tree),
          materialNames: all3DS(tree, 0xA000).map((n) => n.name)
        };
      } catch (e) {
        d3Data = { error: e.message };
      }
    }

    check('arquivo 3DS baixado: MAIN3DS valido, materiais e FACEMAT com as cores',
      !!d3Data && !d3Data.error
        && d3Data.tree.length === 1 && d3Data.tree[0].id === 0x4D4D
        && d3Data.flat.every((n) => n.size % 2 === 0)
        && !!d3Data.meshByName.Caixa3DS && !!d3Data.meshByName.Bola3DS
        && d3Data.meshByName.Caixa3DS.faces === d3Setup.made[0].triangles
        && d3Data.meshByName.Bola3DS.faces === d3Setup.made[1].triangles
        && sameVec(d3Data.matColors[d3Data.meshByName.Caixa3DS.materialName],
          [176 / 255, 74 / 255, 66 / 255], 1e-5)
        && sameVec(d3Data.matColors[d3Data.meshByName.Bola3DS.materialName],
          [224 / 255, 80 / 255, 80 / 255], 1e-5),
      d3Data && (d3Data.error || {
        mats: d3Data.materialNames,
        caixa: d3Data.meshByName.Caixa3DS,
        bola: d3Data.meshByName.Bola3DS
      }));

    const d3Spot = d3Data && d3Data.lightByName
      && d3Data.lightByName[d3Setup.names.spot];
    const d3Omni = d3Data && d3Data.lightByName
      && d3Data.lightByName[d3Setup.names.omni];
    const d3Cam = d3Data && d3Data.camByName
      && d3Data.camByName[d3Setup.names.camera];
    check('arquivo 3DS baixado: luzes spot/omni com cor, intensidade, alvo e cone',
      !!d3Spot && !!d3Omni && !!child3DS(d3Spot, 0x4610)
        && !child3DS(d3Omni, 0x4610)
        && sameVec(d3Spot.position, [10, -30, 20], 1e-5)
        && sameVec(child3DS(d3Spot, 0x0010).color,
          [1, 204 / 255, 128 / 255], 1e-5)
        && Math.abs(child3DS(d3Spot, 0x465B).multiplier - 2.5) < 1e-5
        && sameVec(child3DS(d3Spot, 0x4610).target, [0, 10, 5], 1e-5)
        && Math.abs(child3DS(d3Spot, 0x4610).hotspot - 30) < 1e-5
        && Math.abs(child3DS(d3Spot, 0x4610).falloff - 10) < 1e-5
        && sameVec(d3Omni.position, [-5, -2, 8], 1e-5)
        && sameVec(child3DS(d3Omni, 0x0010).color,
          [128 / 255, 204 / 255, 1], 1e-5)
        && Math.abs(child3DS(d3Omni, 0x465B).multiplier - 0.5) < 1e-5,
      d3Data && (d3Data.error || {
        lights: Object.keys(d3Data.lightByName || {})
      }));
    check('arquivo 3DS baixado: camera com posicao, alvo, roll 0 e FOV',
      !!d3Cam && sameVec(d3Cam.position, [40, -60, 30], 1e-5)
        && sameVec(d3Cam.target, [1, -3, 2], 1e-5)
        && Math.abs(d3Cam.bank) < 1e-5
        && Math.abs(d3Cam.fov - 55) < 1e-5,
      d3Data && (d3Data.error || {
        cameras: Object.keys(d3Data.camByName || {})
      }));

    if (d3File) {
      try { fs.unlinkSync(path.join(DOWNLOAD_DIR, d3File)); } catch (e) { /* ok */ }
    }

    const d3Cleanup = await evaluate(`(function(){
      var S = window.Dweb.Store;
      var App = window.Dweb.App;
      var keepSolids = ${JSON.stringify(d3Start.solidIds)};
      var keepLights = ${JSON.stringify(d3Start.lightIds)};
      var keepCameras = ${JSON.stringify(d3Start.cameraIds)};
      S.solids.filter(function(x){ return keepSolids.indexOf(x.id) < 0; })
        .forEach(function(x){ S.removeSolid(x.id); });
      S.lights.filter(function(x){ return keepLights.indexOf(x.id) < 0; })
        .forEach(function(x){ S.removeSpotLight(x.id); });
      S.cameras.filter(function(x){ return keepCameras.indexOf(x.id) < 0; })
        .forEach(function(x){ S.removeCamera(x.id); });
      S.select(null);
      var selSolid = ${JSON.stringify(d3Start.selectedSolidId)};
      var selLight = ${JSON.stringify(d3Start.selectedLightId)};
      var selCam = ${JSON.stringify(d3Start.selectedCameraId)};
      if (selSolid && S.getSolid(selSolid)) { S.select(selSolid); }
      S.selectLight(selLight && S.getSpotLight(selLight) ? selLight : null);
      S.selectCamera(selCam && S.getCamera(selCam) ? selCam : null);
      App.redraw();
      return {
        solids: S.solids.length, lights: S.lights.length,
        cameras: S.cameras.length,
        rows: document.querySelectorAll('.obj-row').length,
        propsHidden: document.getElementById('panel-props').hidden,
        selected: S.selectionId,
        selectedLight: S.selectedLightId,
        selectedCamera: S.selectedCameraId
      };
    })()`);
    check('limpeza do teste 3DS devolve a cena ao estado anterior',
      d3Cleanup.solids === d3Start.solids
        && d3Cleanup.lights === d3Start.lights
        && d3Cleanup.cameras === d3Start.cameras
        && d3Cleanup.rows === d3Start.rows
        && d3Cleanup.selected === d3Start.selectedSolidId
        && d3Cleanup.selectedLight === d3Start.selectedLightId
        && d3Cleanup.selectedCamera === d3Start.selectedCameraId
        && d3Cleanup.propsHidden === d3Start.propsHidden,
      d3Cleanup);

    console.log('\n[13] Estado final da UI');
    const finalState = await evaluate(`(function(){
      var s = window.Dweb.Store;
      return {
        solids: s.solids.length,
        stats: document.getElementById('status-stats').textContent,
        rows: document.querySelectorAll('.obj-row').length,
        propsHidden: document.getElementById('panel-props').hidden,
        colorsHidden: document.getElementById('panel-colors').hidden,
        status: document.getElementById('status-msg').textContent
      };
    })()`);
    check('2 solidos remanescentes', finalState.solids === 2, finalState.solids);
    check('stats coerentes', /2 s\u00f3lido/.test(finalState.stats), finalState.stats);
    check('sem selecao -> painel de propriedades oculto',
      finalState.propsHidden === true, finalState);
    check('painel de cores segue fora da sidebar', finalState.colorsHidden === true, finalState);

    const reselect = await evaluate(`(function(){
      var row = document.querySelector('.obj-row');
      row.click();
      return {
        selected: window.Dweb.Store.getSelected().name,
        propsHidden: document.getElementById('panel-props').hidden,
        badge: document.getElementById('obj-badge').textContent,
        rowsSelected: document.querySelectorAll('.obj-row.selected').length
      };
    })()`);
    check('clicar na lista seleciona e abre as propriedades',
      reselect.propsHidden === false && reselect.rowsSelected === 1 && !!reselect.badge, reselect);

    console.log('\n[13b] Sub-sanfona do Modificar e idioma da interface');
    const modifySub = await evaluate(`(function(){
      var store = window.Dweb.Store;
      var UI = window.Dweb.UI;
      function groups(){
        return Array.prototype.slice.call(document.querySelectorAll('#modify-accordion > .acc-item'))
          .map(function(i){ return i.getAttribute('data-acc') + ':' + i.getAttribute('data-open'); });
      }
      function bodyOpen(id){ return !document.getElementById(id).hidden; }
      function snap(){
        return {
          groups: groups(),
          move: bodyOpen('tool-move-body'),
          rotate: bodyOpen('tool-rotate-body'),
          scale: bodyOpen('tool-scale-body'),
          combine: bodyOpen('tool-combine-body'),
          tool: store.settings.editTool,
          activeTool: document.getElementById('obj-transform').getAttribute('data-active-tool')
        };
      }

      if (!store.getSelected() && store.solids.length) { store.select(store.solids[0].id); }
      UI.setAccordion('modify', true);
      store.setEditTool('move');
      var initial = snap();

      // clicar no cabecalho de Rotacionar abre so os parametros dele
      document.querySelector('#tool-rotate > .acc-head > .acc-toggle').click();
      var afterRotate = snap();
      afterRotate.rotatePressed = document.querySelector(
        '#tool-picker .tool-btn[data-tool="rotate"]').getAttribute('aria-pressed');
      afterRotate.rotateHint = document.querySelector('#tool-rotate .hint').textContent.slice(0, 24);

      // Combinar solidos abre os botoes sem trocar a ferramenta do mouse
      document.querySelector('#tool-combine > .acc-head > .acc-toggle').click();
      var afterCombine = snap();
      afterCombine.labels = Array.prototype.slice.call(
        document.querySelectorAll('#tool-combine .btn')).map(function(b){ return b.textContent.trim(); });

      // trocar a ferramenta pela API abre o grupo correspondente
      store.setEditTool('scale');
      var afterScale = snap();

      // restaura o estado para os testes seguintes
      store.setEditTool('move');
      return { initial: initial, afterRotate: afterRotate,
               afterCombine: afterCombine, afterScale: afterScale, back: snap() };
    })()`);
    check('sub-sanfona do Modificar abre so a subfuncao ativa (Mover)',
      modifySub.initial.groups.join('|') === 'move:true|rotate:false|scale:false|combine:false'
        && modifySub.initial.move === true && modifySub.initial.rotate === false
        && modifySub.initial.scale === false && modifySub.initial.combine === false,
      modifySub.initial);
    check('cabecalho de Rotacionar abre os parametros dele e fecha Mover',
      modifySub.afterRotate.groups.join('|') === 'move:false|rotate:true|scale:false|combine:false'
        && modifySub.afterRotate.tool === 'rotate' && modifySub.afterRotate.rotatePressed === 'true'
        && modifySub.afterRotate.activeTool === 'rotate'
        && /^Valores em graus/.test(modifySub.afterRotate.rotateHint),
      modifySub.afterRotate);
    check('Combinar solidos abre os botoes sem trocar a ferramenta',
      modifySub.afterCombine.groups.join('|') === 'move:false|rotate:false|scale:false|combine:true'
        && modifySub.afterCombine.tool === 'rotate'
        && modifySub.afterCombine.labels.join('|') === 'Anexar|Separar|Subtrair',
      modifySub.afterCombine);
    check('trocar a ferramenta do mouse abre o grupo dela',
      modifySub.afterScale.groups.join('|') === 'move:false|rotate:false|scale:true|combine:false'
        && modifySub.afterScale.activeTool === 'scale' && modifySub.back.move === true,
      modifySub.afterScale);

    const langPt = await evaluate(`(function(){
      function snap(){
        return {
          htmlLang: document.documentElement.getAttribute('lang'),
          title: document.title,
          menu: document.querySelector('#menu-dropdown [data-menu="open-stl"]').textContent.trim(),
          saveAscii: document.querySelector('#menu-dropdown [data-menu="save-stl-ascii"]').textContent.trim(),
          objects: document.querySelector('#panel-objects .acc-title').textContent.trim(),
          modify: document.querySelector('#panel-modify .acc-title').textContent.trim(),
          display: document.getElementById('sel-display').options[0].textContent.trim(),
          frame: document.getElementById('btn-frame').textContent.trim(),
          undoTitle: document.getElementById('btn-undo').title,
          moveTitle: document.querySelector('#tool-picker .tool-btn[data-tool="move"]').title,
          shape: document.querySelector('#shape-list .shape-btn').textContent.trim(),
          stats: document.getElementById('status-stats').textContent,
          createHint: document.querySelector('#panel-create .hint').textContent,
          setting: window.Dweb.Store.settings.language,
          selected: document.getElementById('sel-language').value
        };
      }
      var before = snap();
      var sel = document.getElementById('sel-language');
      sel.value = 'en';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return before;
    })()`);
    check('interface em pt-BR por padrao',
      langPt.htmlLang === 'pt-BR' && langPt.setting === 'pt' && langPt.selected === 'pt'
        && langPt.title === '3Dweb — Editor de Sólidos'
        && langPt.menu === 'Abrir STL' && langPt.objects === 'Objetos'
        && langPt.modify === 'Modificar' && langPt.display === 'S\u00f3lido'
        && langPt.frame === 'Enquadrar' && /^Desfazer/.test(langPt.undoTitle)
        && langPt.shape === 'Plano' && /s\u00f3lido\(s\)/.test(langPt.stats)
        && /Clique em um s\u00f3lido/.test(langPt.createHint), langPt);

    await lib.sleep(250);
    const langEn = await evaluate(`(function(){
      return {
        htmlLang: document.documentElement.getAttribute('lang'),
        title: document.title,
        menu: document.querySelector('#menu-dropdown [data-menu="open-stl"]').textContent.trim(),
        saveAscii: document.querySelector('#menu-dropdown [data-menu="save-stl-ascii"]').textContent.trim(),
        objects: document.querySelector('#panel-objects .acc-title').textContent.trim(),
        modify: document.querySelector('#panel-modify .acc-title').textContent.trim(),
        display: document.getElementById('sel-display').options[0].textContent.trim(),
        frame: document.getElementById('btn-frame').textContent.trim(),
        undoTitle: document.getElementById('btn-undo').title,
        moveTitle: document.querySelector('#tool-picker .tool-btn[data-tool="move"]').title,
        shape: document.querySelector('#shape-list .shape-btn').textContent.trim(),
        stats: document.getElementById('status-stats').textContent,
        createHint: document.querySelector('#panel-create .hint').textContent,
        combineHint: document.querySelector('#tool-combine .hint').textContent,
        setting: window.Dweb.Store.settings.language,
        selected: document.getElementById('sel-language').value
      };
    })()`);
    check('idioma en: html lang, titulo e itens de menu traduzidos',
      langEn.htmlLang === 'en' && langEn.setting === 'en' && langEn.selected === 'en'
        && langEn.title === '3Dweb — Solid Editor'
        && langEn.menu === 'Open STL' && langEn.saveAscii === 'Save STL ASCII',
      [langEn.htmlLang, langEn.setting, langEn.title, langEn.menu, langEn.saveAscii]);
    check('idioma en: sanfona, topbar e botoes traduzidos',
      langEn.objects === 'Objects' && langEn.modify === 'Modify'
        && langEn.display === 'Solid' && langEn.frame === 'Frame'
        && /^Undo/.test(langEn.undoTitle) && /^Dragging/.test(langEn.moveTitle)
        && langEn.shape === 'Plane', langEn);
    check('idioma en: mensagens e dicas com marcacao traduzidas',
      /solid\(s\)/.test(langEn.stats) && /Click a solid/.test(langEn.createHint)
        && /Attach/.test(langEn.combineHint),
      [langEn.stats, langEn.createHint.slice(0, 40), langEn.combineHint.slice(0, 40)]);

    await evaluate(`(function(){
      var sel = document.getElementById('sel-language');
      sel.value = 'pt';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await lib.sleep(250);
    const langBack = await evaluate(`(function(){
      return {
        htmlLang: document.documentElement.getAttribute('lang'),
        title: document.title,
        menu: document.querySelector('#menu-dropdown [data-menu="open-stl"]').textContent.trim(),
        objects: document.querySelector('#panel-objects .acc-title').textContent.trim(),
        display: document.getElementById('sel-display').options[0].textContent.trim(),
        shape: document.querySelector('#shape-list .shape-btn').textContent.trim(),
        createHint: document.querySelector('#panel-create .hint').textContent,
        setting: window.Dweb.Store.settings.language
      };
    })()`);
    check('voltar para pt-BR devolve os textos originais',
      langBack.htmlLang === 'pt-BR' && langBack.setting === 'pt'
        && langBack.title === '3Dweb — Editor de Sólidos'
        && langBack.menu === 'Abrir STL' && langBack.objects === 'Objetos'
        && langBack.display === 'S\u00f3lido' && langBack.shape === 'Plano'
        && /Clique em um s\u00f3lido/.test(langBack.createHint), langBack);

    console.log('\n[14] Console do navegador');
    const realProblems = problems.filter((p) =>
      p.indexOf('favicon') === -1 &&
      // avisos gerados pelo proprio teste ao copiar o canvas WebGL para leitura de pixel
      p.indexOf('Blit feedback loop') === -1 &&
      // mensagens de performance do driver OpenGL por software (Swiftshader)
      p.indexOf('GL Driver Message') === -1);
    check('sem erros/avisos no console', realProblems.length === 0, realProblems.slice(0, 6));

    console.log(fails === 0 ? '\nRESULTADO: TODOS OS TESTES PASSARAM\n' : '\nRESULTADO: ' + fails + ' FALHA(S)\n');
  } finally {
    if (cdp) {
      // o Edge se relança em outro processo, então child.kill() deixa o
      // navegador headless vivo (e o perfil/porta travados para a próxima
      // execução): pede o fechamento pelo próprio CDP antes de soltar o socket
      try { await cdp.send('Browser.close'); } catch (e) { /* ignorado */ }
      try { cdp.close(); } catch (e) { /* ignorado */ }
    }
    if (child && !child.killed) { child.kill(); }
    await lib.sleep(300);
  }

  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO FATAL NO TESTE:', e && e.stack ? e.stack : e);
  process.exit(1);
});

