/* =====================================================================
 * 3Dweb — utilitário de teste via Chrome DevTools Protocol
 * Sem dependências: usa WebSocket nativo do Node (>= 22) e abre o
 * Edge/Chrome instalado em modo headless com WebGL por software.
 * ===================================================================== */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const CSV_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];

const BROWSER = process.env.DWEB_BROWSER || CSV_CANDIDATES.filter((p) => fs.existsSync(p))[0];
const PORT = Number(process.env.DWEB_CDP_PORT || 9777);
const TARGET_URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const PROFILE = path.join(os.tmpdir(), 'dweb-cdp-profile');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

async function waitForDebugger(port, timeoutMs) {
  const limit = Date.now() + timeoutMs;
  while (Date.now() < limit) {
    try {
      const version = await httpJson('http://127.0.0.1:' + port + '/json/version');
      if (version && version.webSocketDebuggerUrl) { return version; }
    } catch (e) { /* ainda subindo */ }
    await sleep(300);
  }
  throw new Error('DevTools não ficou disponível na porta ' + port);
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    const handlers = {};

    const api = {
      send(method, params) {
        const id = ++seq;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
        });
      },
      on(event, cb) { (handlers[event] = handlers[event] || []).push(cb); }
    };

    ws.addEventListener('open', () => resolve(api));
    ws.addEventListener('error', () => reject(new Error('Falha no WebSocket CDP')));
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) { p.rej(new Error(msg.error.message)); } else { p.res(msg.result); }
        return;
      }
      if (msg.method && handlers[msg.method]) {
        handlers[msg.method].forEach((cb) => cb(msg.params));
      }
    });

    api.close = () => ws.close();
  });
}

function spawnEdge() {
  if (!BROWSER) {
    throw new Error('Navegador Chromium não encontrado. Defina DWEB_BROWSER com o caminho do executável.');
  }
  return spawn(BROWSER, [
    '--headless=new',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + PROFILE,
    '--no-first-run',
    '--no-default-browser-check',
    '--no-sandbox',
    '--allow-file-access-from-files',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=1400,900',
    '--hide-scrollbars',
    'about:blank'
  ], { stdio: 'ignore' });
}

module.exports = {
  BROWSER: BROWSER,
  PORT: PORT,
  TARGET_URL: TARGET_URL,
  PROFILE: PROFILE,
  sleep: sleep,
  httpJson: httpJson,
  waitForDebugger: waitForDebugger,
  connect: connect,
  spawnEdge: spawnEdge
};
