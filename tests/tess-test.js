/* =====================================================================
 * Teste da tesselação das primitivas do 3Dweb — sem dependências.
 * Valida as fórmulas de contagem, os padrões e a troca de malha.
 * Uso: node tests/tess-test.js
 * ===================================================================== */
const fs = require('fs');
const path = require('path');

const PROJECT = path.resolve(__dirname, '..');
const THREE = require(path.join(PROJECT, 'js', 'vendor', 'three.min.js'));

const code = fs.readFileSync(path.join(PROJECT, 'js', 'primitives.js'), 'utf8');
const factory = new Function('window', 'THREE', code + '\nreturn window.Dweb;');
const Prims = factory({ THREE }, THREE).Primitives;

let fails = 0;
function check(label, cond, extra) {
  if (cond) {
    console.log('  OK   ' + label);
  } else {
    fails++;
    console.log('  FAIL ' + label + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''));
  }
}

const KINDS = ['plane', 'box', 'parallelepiped', 'prism', 'sphere', 'cone', 'hemisphere', 'pyramid', 'cylinder', 'torus'];
const near = (a, b) => Math.abs(a - b) < 1e-6;

console.log('\n[1] Limites e normalizacao do alvo');
check('MIN 48 / MAX 1600',
  Prims.MIN_TRIANGLES === 48 && Prims.MAX_TRIANGLES === 1600,
  [Prims.MIN_TRIANGLES, Prims.MAX_TRIANGLES]);
check('clamp acima do maximo', Prims.clampTriangles(99999) === 1600, Prims.clampTriangles(99999));
check('clamp abaixo do minimo', Prims.clampTriangles(1) === 48, Prims.clampTriangles(1));
check('clamp arredonda', Prims.clampTriangles(120.4) === 120, Prims.clampTriangles(120.4));
check('clamp de valor invalido cai no minimo', Prims.clampTriangles('abc') === 48, Prims.clampTriangles('abc'));

console.log('\n[1b] Lista de solidos que o editor produz');
const EXPECTED_SHAPES = [
  ['plane', 'Plano'],
  ['box', 'Cubo'],
  ['parallelepiped', 'Paralelepípedo'],
  ['prism', 'Prisma'],
  ['sphere', 'Esfera'],
  ['cone', 'Cone'],
  ['hemisphere', 'Hemisfério'],
  ['pyramid', 'Pirâmide'],
  ['cylinder', 'Cilindro'],
  ['torus', 'Toro']
];
check('10 solidos na ordem do painel',
  Prims.SHAPES.length === 10
  && EXPECTED_SHAPES.every((pair, i) => Prims.SHAPES[i].kind === pair[0]
    && Prims.SHAPES[i].label === pair[1]),
  Prims.SHAPES);
check('toda primitiva tem nome base e alvo padrao',
  KINDS.every((kind) => typeof Prims.BASE_NAMES[kind] === 'string'
    && Prims.DEFAULT_TRIANGLES[kind] >= Prims.MIN_TRIANGLES
    && Prims.DEFAULT_TRIANGLES[kind] <= Prims.MAX_TRIANGLES),
  Prims.BASE_NAMES);
check('plano usa o material cinza por padrao', Prims.DEFAULT_MATERIALS.plane === 'gray',
  Prims.DEFAULT_MATERIALS);

console.log('\n[2] Formula de cada primitiva e faixa valida (alvos 48..1600)');
const MAX_DIFF = { plane: 18, box: 18, parallelepiped: 18, prism: 6, sphere: 3, cone: 1, hemisphere: 3, pyramid: 4, cylinder: 3, torus: 4 };
KINDS.forEach((kind) => {
  const maxDiff = MAX_DIFF[kind];
  let worst = { diff: -1, at: 0, tris: 0, segments: null };
  let formulaOk = true;
  let rangeOk = true;
  let example = null;

  for (let target = Prims.MIN_TRIANGLES; target <= Prims.MAX_TRIANGLES; target++) {
    const geometry = Prims.createTessellated(kind, 20, target);
    const tris = Prims.triangleCount(geometry);
    const plan = Prims.plan(kind, target);

    // a contagem real da geometria tem de bater com a prevista pelo plano
    if (plan.triangles !== tris) { formulaOk = false; example = { target, plan: plan.triangles, tris }; }
    if (tris < Prims.MIN_TRIANGLES || tris > Prims.MAX_TRIANGLES) { rangeOk = false; }

    const diff = Math.abs(tris - target);
    if (diff > worst.diff) { worst = { diff, at: target, tris, segments: plan.params }; }
    geometry.dispose();
  }

  check(kind + ': formula do plano == triangulos gerados', formulaOk, example);
  check(kind + ': sempre dentro de 48..1600', rangeOk);
  check(kind + ': desvio maximo <= ' + maxDiff + ' (pior: alvo ' + worst.at
    + ' -> ' + worst.tris + ')', worst.diff <= maxDiff, worst);
});

console.log('\n[3] Padroes preservam o aspecto original');
const EXPECTED_DEFAULTS = {
  plane: { triangles: 48, segments: { cols: 2, rows: 2 } },
  box: { triangles: 48, segments: { cols: 2, rows: 2 } },
  parallelepiped: { triangles: 48, segments: { cols: 2, rows: 2 } },
  prism: { triangles: 48, segments: { sides: 6, height: 3 } },
  sphere: { triangles: 1368, segments: { width: 36, height: 20 } },
  cone: { triangles: 108, segments: { radial: 36, height: 1 } },
  hemisphere: { triangles: 720, segments: { width: 36, height: 10 } },
  pyramid: { triangles: 52, segments: { radial: 4, height: 6 } },
  cylinder: { triangles: 792, segments: { radial: 36, height: 10 } },
  torus: { triangles: 864, segments: { radial: 12, tubular: 36 } }
};
KINDS.forEach((kind) => {
  const wanted = EXPECTED_DEFAULTS[kind];
  const geometry = Prims.create(kind, 20);
  const tris = Prims.triangleCount(geometry);
  check(kind + ': padrao com ' + wanted.triangles + ' triangulos', tris === wanted.triangles, tris);
  check(kind + ': segmentos do padrao ' + JSON.stringify(wanted.segments),
    JSON.stringify(geometry.userData.segments) === JSON.stringify(wanted.segments),
    geometry.userData.segments);
  check(kind + ': userData com a receita',
    geometry.userData.source === 'primitive' && geometry.userData.kind === kind
    && geometry.userData.target === Prims.DEFAULT_TRIANGLES[kind] && geometry.userData.size === 20,
    geometry.userData);
});

console.log('\n[4] Descritor guardado no solido');
const desc = Prims.descriptor('sphere', 30, 5000);
check('descritor trava o alvo', desc.target === 1600, desc);
check('descritor guarda kind/size', desc.kind === 'sphere' && desc.size === 30, desc);
check('descritor usa o padrao quando nao informado',
  Prims.descriptor('pyramid', 20).target === Prims.DEFAULT_TRIANGLES.pyramid,
  Prims.descriptor('pyramid', 20));

console.log('\n[5] Cubo: geometria propria, caixa e arestas');
const cube = Prims.createTessellated('box', 20, 600);
check('cubo 600 sem index', !cube.index, cube.index);
check('cubo 600 com 600 triangulos', Prims.triangleCount(cube) === 600, Prims.triangleCount(cube));
check('cubo 600 com normais e uv por face', !!cube.attributes.normal && !!cube.attributes.uv);
const bb = cube.boundingBox;
check('bbox -10..10 nos tres eixos',
  near(bb.min.x, -10) && near(bb.min.y, -10) && near(bb.min.z, -10)
  && near(bb.max.x, 10) && near(bb.max.y, 10) && near(bb.max.z, 10),
  [bb.min.toArray(), bb.max.toArray()]);

const edges = new THREE.EdgesGeometry(cube, 25);
const positions = edges.attributes.position.array;
let onlyBorder = true;
for (let i = 0; i < edges.attributes.position.count; i++) {
  let onFaces = 0;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(Math.abs(positions[i * 3 + axis]) - 10) < 1e-6) { onFaces++; }
  }
  if (onFaces < 2) { onlyBorder = false; break; }
}
check('arestas desenhadas ficam so na silhueta (sem linhas internas)', onlyBorder);
check('quantidade de arestas proporcional a grade',
  edges.attributes.position.count / 2 > 0 && edges.attributes.position.count / 2 < 12 * 40,
  edges.attributes.position.count / 2);

console.log('\n[6] Geometria dos solidos novos');
const plano = Prims.create('plane', 20);
const plb = plano.boundingBox;
check('plano: quadrado fino 20 x 0,05 x 20',
  near(plb.max.x - plb.min.x, 20) && near(plb.max.y - plb.min.y, 0.05)
  && near(plb.max.z - plb.min.z, 20),
  [plb.max.x - plb.min.x, plb.max.y - plb.min.y, plb.max.z - plb.min.z]);
check('plano: espessura fixa 0,05 em qualquer tamanho',
  near(Prims.PLANE_THICKNESS, 0.05)
  && near(Prims.create('plane', 40).boundingBox.max.y - Prims.create('plane', 40).boundingBox.min.y, 0.05));
check('plano: 48 triangulos na grade 2x2', Prims.triangleCount(plano) === 48,
  Prims.triangleCount(plano));

const paralelepipedo = Prims.create('parallelepiped', 20);
const pb = paralelepipedo.boundingBox;
check('paralelepipedo 20x12x16',
  near(pb.max.x - pb.min.x, 20) && near(pb.max.y - pb.min.y, 12) && near(pb.max.z - pb.min.z, 16),
  [pb.max.x - pb.min.x, pb.max.y - pb.min.y, pb.max.z - pb.min.z]);
check('paralelepipedo 12·a·b triangulos', Prims.triangleCount(paralelepipedo) === 48,
  Prims.triangleCount(paralelepipedo));

const hemisphere = Prims.create('hemisphere', 20);
const hb = hemisphere.boundingBox;
check('hemisferio sem index (calota + tampa)',
  !hemisphere.index && Prims.triangleCount(hemisphere) === 720, Prims.triangleCount(hemisphere));
check('hemisferio apoiado em y = 0 (tampa plana)',
  near(hb.min.y, 0) && near(hb.max.y, 10), [hb.min.y, hb.max.y]);
check('hemisferio com raio 10 em X e Z',
  near(hb.min.x, -10) && near(hb.max.x, 10) && near(hb.min.z, -10) && near(hb.max.z, 10),
  [hb.min.x, hb.max.x, hb.min.z, hb.max.z]);

const piramide = Prims.create('pyramid', 20);
const qb = piramide.boundingBox;
check('piramide com base quadrada alinhada aos eixos',
  near(qb.min.x, -10) && near(qb.max.x, 10) && near(qb.min.z, -10) && near(qb.max.z, 10),
  [qb.min.toArray(), qb.max.toArray()]);
check('piramide com altura 20 e 52 triangulos',
  near(qb.min.y, -10) && near(qb.max.y, 10) && Prims.triangleCount(piramide) === 52,
  [qb.min.y, qb.max.y, Prims.triangleCount(piramide)]);

const prisma = Prims.create('prism', 20);
const rb = prisma.boundingBox;
check('prisma hexagonal alinhado ao eixo Z',
  near(rb.min.z, -10) && near(rb.max.z, 10) && near(rb.max.y - rb.min.y, 20),
  [rb.min.toArray(), rb.max.toArray()]);

const cilindro = Prims.create('cylinder', 20);
const cyb = cilindro.boundingBox;
check('cilindro: 20 de diametro por 20 de altura',
  near(cyb.min.x, -10) && near(cyb.max.x, 10)
  && near(cyb.min.z, -10) && near(cyb.max.z, 10)
  && near(cyb.min.y, -10) && near(cyb.max.y, 10),
  [cyb.min.toArray(), cyb.max.toArray()]);
check('cilindro: 792 triangulos (radial 36 x altura 10)',
  Prims.triangleCount(cilindro) === 792, Prims.triangleCount(cilindro));

const toro = Prims.create('torus', 20);
const tob = toro.boundingBox;
check('toro: 20 de diametro externo e 5 de altura, deitado no plano XZ',
  near(tob.min.x, -10) && near(tob.max.x, 10)
  && near(tob.min.z, -10) && near(tob.max.z, 10)
  && near(tob.min.y, -2.5) && near(tob.max.y, 2.5),
  [tob.min.toArray(), tob.max.toArray()]);
check('toro: 864 triangulos (tubo 12 x anel 36)',
  Prims.triangleCount(toro) === 864, Prims.triangleCount(toro));
check('toro: raio do tubo proporcional ao tamanho',
  near(Prims.create('torus', 40).boundingBox.max.y, 5)
  && near(Prims.dimensions('torus', 20).y, 5),
  [Prims.create('torus', 40).boundingBox.max.y, Prims.dimensions('torus', 20)]);

console.log('\n[7] Solidos fechados (volume > 0, sem faces invertidas)');
KINDS.forEach((kind) => {
  const geometry = Prims.create(kind, 20);
  const pos = geometry.attributes.position;
  const idx = geometry.index;
  const count = idx ? idx.count : pos.count;
  let volume = 0;

  for (let i = 0; i < count; i += 3) {
    const a = idx ? idx.getX(i) : i;
    const b = idx ? idx.getX(i + 1) : i + 1;
    const c = idx ? idx.getX(i + 2) : i + 2;
    const ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a);
    const bx = pos.getX(b), by = pos.getY(b), bz = pos.getZ(b);
    const cx = pos.getX(c), cy = pos.getY(c), cz = pos.getZ(c);
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }

  check(kind + ': volume ' + volume.toFixed(2), volume > 0, volume);
});

console.log('\n[8] Primitiva desconhecida');
let threw = false;
try { Prims.createTessellated('octaedro', 20, 100); } catch (e) { threw = /desconhecida/.test(e.message); }
check('kind invalido lanca erro claro', threw);

console.log(fails === 0 ? '\nRESULTADO: TODOS OS TESTES PASSARAM\n' : '\nRESULTADO: ' + fails + ' FALHA(S)\n');
process.exit(fails === 0 ? 0 : 1);
