/* =====================================================================
 * Teste do conversor STL do 3Dweb — sem dependências (Node >= 18).
 * Uso: node tests/stl-test.js
 * ===================================================================== */
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..');
const THREE = require(path.join(PROJECT, 'js', 'vendor', 'three.min.js'));

const fakeWindow = { THREE };
const code = fs.readFileSync(path.join(PROJECT, 'js', 'stl-io.js'), 'utf8');
const factory = new Function('window', 'THREE', code + '\nreturn window.Dweb;');
const Dweb = factory(fakeWindow, THREE);
const STLIO = Dweb.STLIO;

let fails = 0;
function check(label, cond, extra) {
  if (cond) {
    console.log('  OK   ' + label);
  } else {
    fails++;
    console.log('  FAIL ' + label + (extra !== undefined ? ' -> ' + extra : ''));
  }
}

function textToArrayBuffer(text) {
  const bytes = new TextEncoder().encode(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function near(a, b, eps) { return Math.abs(a - b) < (eps || 1e-4); }

console.log('\n[1] STL binario: escrita -> leitura');
const geom = new THREE.BoxGeometry(10, 20, 30);
const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial());
mesh.position.set(5, 0, 0);
mesh.updateMatrixWorld(true);

const bin = STLIO.toBinary([{ name: 'Cubo01', mesh }], 'dweb-test');
check('tamanho do arquivo = 84 + 12*50', bin.byteLength === 84 + 12 * 50, bin.byteLength);
check('isBinary detecta o buffer', STLIO.isBinary(bin) === true);

const parsedBin = STLIO.parse(bin);
check('12 triangulos no binario', parsedBin.triangleCount === 12, parsedBin.triangleCount);
check('nome vindo do header', parsedBin.name === 'dweb-test', parsedBin.name);
check('atributos position/normal presentes',
  !!parsedBin.geometry.attributes.position && !!parsedBin.geometry.attributes.normal);

const bb = parsedBin.geometry.boundingBox;
check('bbox X 0..10 (transformacao aplicada)', near(bb.min.x, 0) && near(bb.max.x, 10), JSON.stringify(bb));
check('bbox Y -10..10', near(bb.min.y, -10) && near(bb.max.y, 10), JSON.stringify(bb));
check('bbox Z -15..15', near(bb.min.z, -15) && near(bb.max.z, 15), JSON.stringify(bb));

console.log('\n[2] STL ASCII: escrita -> leitura');
const ascii = STLIO.toAscii([{ name: 'Cubo 01', mesh }]);
check('ASCII comeca com "solid"', ascii.startsWith('solid '), ascii.slice(0, 40));
check('ASCII com 12 endfacet', (ascii.match(/endfacet/g) || []).length === 12);

const parsedAscii = STLIO.parse(textToArrayBuffer(ascii));
check('12 triangulos no ASCII', parsedAscii.triangleCount === 12, parsedAscii.triangleCount);
check('nome normalizado (Cubo_01)', parsedAscii.name === 'Cubo_01', parsedAscii.name);
check('isBinary falso para ASCII', STLIO.isBinary(textToArrayBuffer(ascii)) === false);

console.log('\n[3] ASCII com normal zero -> normais recalculadas');
const zeroNormalStl = [
  'solid plano',
  '  facet normal 0 0 0',
  '    outer loop',
  '      vertex 0 0 0',
  '      vertex 1 0 0',
  '      vertex 0 1 0',
  '    endloop',
  '  endfacet',
  'endsolid plano'
].join('\n');
const z = STLIO.parse(textToArrayBuffer(zeroNormalStl));
const nrm = z.geometry.attributes.normal;
check('1 triangulo lido', z.triangleCount === 1, z.triangleCount);
check('normal recalculada aponta em +Z', near(nrm.getZ(0), 1) && near(nrm.getX(0), 0),
  [nrm.getX(0), nrm.getY(0), nrm.getZ(0)].join(','));

console.log('\n[4] Header binario ilegivel -> nome de fallback');
const brokenHeader = bin.slice(0);
const bytes = new Uint8Array(brokenHeader);
for (let i = 0; i < 40; i++) { bytes[i] = 200; }
const parsedBroken = STLIO.parse(brokenHeader, 'vem-do-arquivo');
check('fallback aplicado', parsedBroken.name === 'vem-do-arquivo', parsedBroken.name);
check('triangulos preservados', parsedBroken.triangleCount === 12, parsedBroken.triangleCount);

console.log('\n[5] Entradas invalidas');
let threw = false;
try { STLIO.parse(new ArrayBuffer(0)); } catch (e) { threw = true; }
check('buffer vazio lanca erro', threw);

threw = false;
try { STLIO.parse(textToArrayBuffer('lixo qualquer sem facet')); } catch (e) { threw = true; }
check('ASCII invalido lanca erro', threw);

console.log('\n[6] Geometrias indexadas (primitivas) e nao indexadas');
const sphere = new THREE.Mesh(new THREE.SphereGeometry(5, 12, 8), new THREE.MeshBasicMaterial());
sphere.updateMatrixWorld(true);
const expected = Math.floor((sphere.geometry.index ? sphere.geometry.index.count
  : sphere.geometry.attributes.position.count) / 3);
const sphBin = STLIO.parse(STLIO.toBinary([{ name: 'Esfera', mesh: sphere }], 'esf'));
check('esfera: ' + expected + ' triangulos ida e volta', sphBin.triangleCount === expected, sphBin.triangleCount);

console.log('\n[7] Cubo subdividido da primitiva (geometria sem index)');
const primCode = fs.readFileSync(path.join(PROJECT, 'js', 'primitives.js'), 'utf8');
const primFactory = new Function('window', 'THREE', primCode + '\nreturn window.Dweb;');
const Prims = primFactory({ THREE }, THREE).Primitives;

const cube = Prims.createTessellated('box', 20, 48);
check('cubo 48: sem index', !cube.index, cube.index);
check('cubo 48: 48 triangulos', Prims.triangleCount(cube) === 48, Prims.triangleCount(cube));

const cubeMesh = new THREE.Mesh(cube, new THREE.MeshBasicMaterial());
cubeMesh.updateMatrixWorld(true);
const cubeBin = STLIO.parse(STLIO.toBinary([{ name: 'Cubo 48', mesh: cubeMesh }], 'cubo-48'));
check('cubo 48: STL ida e volta com 48 triangulos', cubeBin.triangleCount === 48, cubeBin.triangleCount);

const cb = cubeBin.geometry.boundingBox;
check('cubo 48: bbox -10..10 em Y', near(cb.min.y, -10) && near(cb.max.y, 10),
  [cb.min.y, cb.max.y].join(','));
check('cubo 48: bbox -10..10 em Z', near(cb.min.z, -10) && near(cb.max.z, 10),
  [cb.min.z, cb.max.z].join(','));

const t1000 = Prims.createTessellated('box', 20, 1000);
const t1000Mesh = new THREE.Mesh(t1000, new THREE.MeshBasicMaterial());
t1000Mesh.updateMatrixWorld(true);
const t1000Bin = STLIO.parse(STLIO.toBinary([{ name: 'Cubo 1000', mesh: t1000Mesh }], 'cubo-1000'));
check('cubo ~1000: alvo respeitado (' + Prims.triangleCount(t1000) + ' tris)',
  Math.abs(Prims.triangleCount(t1000) - 1000) <= 12 && t1000Bin.triangleCount === Prims.triangleCount(t1000),
  [Prims.triangleCount(t1000), t1000Bin.triangleCount].join('/'));

console.log(fails === 0 ? '\nRESULTADO: TODOS OS TESTES PASSARAM\n' : '\nRESULTADO: ' + fails + ' FALHA(S)\n');
process.exit(fails === 0 ? 0 : 1);
