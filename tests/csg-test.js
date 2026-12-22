/* =====================================================================
 * Teste das operações booleanas CSG do 3Dweb — sem dependências externas.
 * Uso: node tests/csg-test.js
 * ===================================================================== */
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..');
const THREE = require(path.join(PROJECT, 'js', 'vendor', 'three.min.js'));
const code = fs.readFileSync(path.join(PROJECT, 'js', 'csg.js'), 'utf8');
const factory = new Function('window', 'THREE', code + '\nreturn window.Dweb;');
const Dweb = factory({ THREE }, THREE);
const CSG = Dweb.CSG;

let fails = 0;
function check(label, cond, extra) {
  if (cond) {
    console.log('  OK   ' + label);
  } else {
    fails++;
    console.log('  FAIL ' + label + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''));
  }
}

function near(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-4); }
function near3(a, b, eps) { return near(a[0], b[0], eps) && near(a[1], b[1], eps) && near(a[2], b[2], eps); }

/** Caixa alinhada aos eixos com centro em (cx, cy, cz). */
function box(sx, sy, sz, cx, cy, cz) {
  const geometry = new THREE.BoxGeometry(sx, sy, sz);
  geometry.translate(cx || 0, cy || 0, cz || 0);
  return geometry;
}

/** Caixa [min..max] em cada eixo. */
function boxFrom(min, max) {
  return box(max[0] - min[0], max[1] - min[1], max[2] - min[2],
    (min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
}

/** Volume assinado (soma dos tetraedros em relação à origem); malha fechada. */
function signedVolume(geometry) {
  const pos = geometry.attributes.position;
  const index = geometry.index;
  const count = index ? index.count : pos.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const cross = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    const ia = index ? index.getX(i) : i;
    const ib = index ? index.getX(i + 1) : i + 1;
    const ic = index ? index.getX(i + 2) : i + 2;
    a.fromBufferAttribute(pos, ia);
    b.fromBufferAttribute(pos, ib);
    c.fromBufferAttribute(pos, ic);
    cross.crossVectors(b, c);
    sum += a.dot(cross) / 6;
  }
  return sum;
}

function volume(geometry) { return Math.abs(signedVolume(geometry)); }

function bounds(geometry) {
  geometry.computeBoundingBox();
  return [geometry.boundingBox.min.toArray(), geometry.boundingBox.max.toArray()];
}

function boundsMatch(geometry, min, max, eps) {
  const box = bounds(geometry);
  return near3(box[0], min, eps || 1e-3) && near3(box[1], max, eps || 1e-3);
}

function normalsOk(geometry) {
  const nor = geometry.attributes.normal;
  const pos = geometry.attributes.position;
  if (!nor || nor.count !== pos.count) { return false; }
  for (let i = 0; i < nor.count; i++) {
    const x = nor.getX(i), y = nor.getY(i), z = nor.getZ(i);
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) { return false; }
    const len = Math.sqrt(x * x + y * y + z * z);
    if (Math.abs(len - 1) > 1e-3) { return false; }
  }
  return true;
}

/* --------------------------------------------------------------------- */
/* [1] Subtrações básicas em caixas alinhadas                            */
/* --------------------------------------------------------------------- */

console.log('\n[1] Subtração de caixas (volume, contorno, malha)');

const unit = boxFrom([0, 0, 0], [10, 10, 10]);
const toolThrough = boxFrom([5, 2, 2], [15, 8, 8]);
check('caixa A: volume 1000 antes da subtração', near(volume(unit), 1000, 1e-3), volume(unit));
check('caixa B: volume 360 antes da subtração', near(volume(toolThrough), 360, 1e-3), volume(toolThrough));

const cutCorner = CSG.subtractGeometry(unit, toolThrough);
check('A − B gera geometria não vazia e não indexada',
  !!cutCorner && !cutCorner.index && cutCorner.attributes.position.count > 0,
  cutCorner && cutCorner.attributes.position.count);
check('A − B remove o volume da interseção (820)',
  cutCorner && near(volume(cutCorner), 820, 1e-2), cutCorner && volume(cutCorner));
check('A − B preserva a caixa envolvente de A',
  cutCorner && boundsMatch(cutCorner, [0, 0, 0], [10, 10, 10]),
  cutCorner && bounds(cutCorner));
check('malha resultante tem posição e normais unitárias/finitas',
  cutCorner && normalsOk(cutCorner)
    && cutCorner.attributes.position.count === cutCorner.attributes.normal.count);
check('metadados da geometria identificam a operação',
  cutCorner && cutCorner.userData.source === 'boolean'
    && cutCorner.userData.operation === 'subtract',
  cutCorner && cutCorner.userData);
check('geometria não indexada também é aceita',
  (function () {
    const a = boxFrom([0, 0, 0], [10, 10, 10]).toNonIndexed();
    const b = boxFrom([5, 2, 2], [15, 8, 8]).toNonIndexed();
    const result = CSG.subtractGeometry(a, b);
    return !!result && near(volume(result), 820, 1e-2);
  })());

const inner = boxFrom([3, 3, 3], [7, 7, 7]);
const hollow = CSG.subtractGeometry(unit, inner);
check('subtrair caixa totalmente interna abre cavidade (1000 − 64 = 936)',
  !!hollow && near(volume(hollow), 936, 1e-2), hollow && volume(hollow));
check('cavidade interna não altera a caixa externa de A',
  !!hollow && boundsMatch(hollow, [0, 0, 0], [10, 10, 10]), hollow && bounds(hollow));

const disjoint = CSG.subtractGeometry(unit, boxFrom([20, 0, 0], [30, 10, 10]));
check('B sem interseção devolve A intacto (volume 1000)',
  !!disjoint && near(volume(disjoint), 1000, 1e-2), disjoint && volume(disjoint));

const covered = CSG.subtractGeometry(unit, boxFrom([-5, -5, -5], [15, 15, 15]));
check('B cobrindo todo A devolve null (resultado vazio)', covered === null, covered);
const same = CSG.subtractGeometry(unit, boxFrom([0, 0, 0], [10, 10, 10]));
check('A − A devolve null (resultado vazio)', same === null, same);
const touching = CSG.subtractGeometry(unit, boxFrom([10, 0, 0], [20, 10, 10]));
check('B apenas encostado em A não remove volume (1000)',
  !!touching && near(volume(touching), 1000, 1e-2), touching && volume(touching));

/* --------------------------------------------------------------------- */
/* [2] Transformações (matrizes)                                         */
/* --------------------------------------------------------------------- */

console.log('\n[2] Transformações: B relativa ao espaço de A');

const localA = boxFrom([-5, -5, -5], [5, 5, 5]);
const localB = boxFrom([-5, -5, -5], [5, 5, 5]);
const matrixA = new THREE.Matrix4().makeScale(2, 1, 1);
const matrixB = new THREE.Matrix4().makeTranslation(8, 0, 0);
const transformed = CSG.subtractGeometry(localA, localB, matrixA, matrixB);
check('matrizes levam A e B ao espaço comum: volume 1300 (2000 − 700)',
  !!transformed && near(volume(transformed), 1300, 1e-2), transformed && volume(transformed));
check('contorno no espaço comum: A em x[−10,10], corte a partir de x=3',
  !!transformed && boundsMatch(transformed, [-10, -5, -5], [3, 5, 5]),
  transformed && bounds(transformed));
const localResult = transformed ? transformed.clone().applyMatrix4(matrixA.clone().invert()) : null;
check('inversa de matrixA devolve o resultado ao espaço local (volume 650)',
  !!localResult && near(volume(localResult), 650, 1e-2)
    && boundsMatch(localResult, [-5, -5, -5], [1.5, 5, 5]),
  localResult && [volume(localResult), bounds(localResult)]);

const tiltedMatrix = new THREE.Matrix4().makeRotationY(Math.PI / 4);
const tilted = CSG.subtractGeometry(
  boxFrom([-5, -5, -5], [5, 5, 5]),
  boxFrom([-1, -20, -1], [1, 20, 1]),
  null,
  tiltedMatrix
);
// Barra 2×2 girada 45° em Y: área da seção continua 4; atravessa A em Y (10)
check('ferramenta girada por matriz atravessa A (1000 − 40 = 960)',
  !!tilted && near(volume(tilted), 960, 1e-2), tilted && volume(tilted));

const shifted = CSG.subtractGeometry(
  boxFrom([-5, -5, -5], [5, 5, 5]),
  boxFrom([-4, -20, -4], [4, 20, 4]),
  null,
  new THREE.Matrix4().makeTranslation(4, 0, 0)
);
// B deslocado em X: intersecta A de x=0 até 5 (5 × 10 × 8 = 400)
check('ferramenta transladada por matriz: 1000 − 400 = 600',
  !!shifted && near(volume(shifted), 600, 1e-2), shifted && volume(shifted));

/* --------------------------------------------------------------------- */
/* [3] Robustez e API                                                    */
/* --------------------------------------------------------------------- */

console.log('\n[3] Robustez e API auxiliar');

const empty = new THREE.BufferGeometry();
const noPos = CSG.fromGeometry(new THREE.BufferGeometry());
check('geometria sem posição gera CSG vazio', noPos.polygons.length === 0, noPos.polygons.length);
check('CSG.subtractGeometry com geometria vazia devolve null',
  CSG.subtractGeometry(empty, unit) === null && CSG.subtractGeometry(unit, empty) === null);
check('CSG.subtractGeometry sem argumentos devolve null',
  CSG.subtractGeometry(null, unit) === null && CSG.subtractGeometry(unit, null) === null);

const degenerate = new THREE.BufferGeometry();
degenerate.setAttribute('position', new THREE.Float32BufferAttribute([
  0, 0, 0, 1, 0, 0, 2, 0, 0,   // colinear (área zero)
  0, 0, 0, 1, 0, 0, 0, 1, 0    // triângulo válido
], 3));
const fromDegenerate = CSG.fromGeometry(degenerate);
check('triângulo degenerado é descartado na conversão',
  fromDegenerate.polygons.length === 1, fromDegenerate.polygons.length);

const fromIndexed = CSG.fromGeometry(boxFrom([0, 0, 0], [1, 1, 1]));
check('caixa indexada gera 12 polígonos triangulares',
  fromIndexed.polygons.length === 12, fromIndexed.polygons.length);

const normalsMissing = new THREE.BufferGeometry();
normalsMissing.setAttribute('position', new THREE.Float32BufferAttribute([
  0, 0, 0, 1, 0, 0, 0, 1, 0
], 3));
const inferred = CSG.fromGeometry(normalsMissing);
check('sem atributo normal, usa a normal da face',
  inferred.polygons.length === 1
    && near3(inferred.polygons[0].vertices[0].normal.toArray(), [0, 0, 1], 1e-6),
  inferred.polygons[0] && inferred.polygons[0].vertices[0].normal.toArray());

const directA = CSG.fromGeometry(boxFrom([0, 0, 0], [10, 10, 10]));
const directB = CSG.fromGeometry(boxFrom([5, 2, 2], [15, 8, 8]));
const directGeometry = CSG.subtract(directA, directB).toGeometry();
check('API CSG.subtract (polígonos) equivale a subtractGeometry',
  !!directGeometry && near(volume(directGeometry), 820, 1e-2),
  directGeometry && volume(directGeometry));

check('subtrações repetidas são estáveis (sem estado residual de epsilon)',
  [0, Math.PI / 6, Math.PI / 3].every((angle) => {
    const a = boxFrom([-5, -5, -5], [5, 5, 5]);
    const b = boxFrom([-1, -20, -1], [1, 20, 1]);
    const m = new THREE.Matrix4().makeRotationY(angle);
    const result = CSG.subtractGeometry(a, b, null, m);
    return !!result && near(volume(result), 960, 1e-2);
  }));

console.log(fails === 0
  ? '\nRESULTADO: TODOS OS TESTES PASSARAM\n'
  : '\nRESULTADO: ' + fails + ' FALHA(S)\n');
process.exit(fails === 0 ? 0 : 1);
