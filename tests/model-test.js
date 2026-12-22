/* =====================================================================
 * Teste dos parsers de modelos 3DS, OBJ e 3MF do 3Dweb — sem dependências
 * externas (só o zlib do Node é usado para gerar os ZIPs sintéticos).
 * Uso: node tests/model-test.js
 * ===================================================================== */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PROJECT = path.resolve(__dirname, '..');
const THREE = require(path.join(PROJECT, 'js', 'vendor', 'three.min.js'));

const stlCode = fs.readFileSync(path.join(PROJECT, 'js', 'stl-io.js'), 'utf8');
const code = fs.readFileSync(path.join(PROJECT, 'js', 'model-io.js'), 'utf8');
const materialsCode = fs.readFileSync(path.join(PROJECT, 'js', 'materials.js'), 'utf8');
const factory = new Function('window', 'THREE',
  stlCode + '\n' + code + '\n' + materialsCode + '\nreturn window.Dweb;');
const Dweb = factory({ THREE }, THREE);
const ModelIO = Dweb.ModelIO;

let fails = 0;
function check(label, cond, extra) {
  if (cond) {
    console.log('  OK   ' + label);
  } else {
    fails++;
    console.log('  FAIL ' + label + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''));
  }
}

function near(a, b, eps) { return Math.abs(a - b) < (eps || 1e-4); }
function near3(a, b, eps) {
  return Array.isArray(a) && Array.isArray(b)
    && near(a[0], b[0], eps) && near(a[1], b[1], eps) && near(a[2], b[2], eps);
}

function textToArrayBuffer(text) {
  const bytes = new TextEncoder().encode(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function bufferToArrayBuffer(buf) {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

/* --------------------------------------------------------------------- */
/* Gerador de arquivos .3ds sintéticos (chunks little-endian)            */
/* --------------------------------------------------------------------- */

function u16(n) { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }

function f32(values) {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeFloatLE(v, i * 4));
  return b;
}

function chunk3ds(id, payload) {
  const pad = payload.length % 2;
  const out = Buffer.alloc(6 + payload.length + pad);
  out.writeUInt16LE(id, 0);
  out.writeUInt32LE(6 + payload.length + pad, 2);
  payload.copy(out, 6);
  return out;
}

function pointArray(vertices) {
  const head = Buffer.alloc(2 + vertices.length * 12);
  head.writeUInt16LE(vertices.length, 0);
  vertices.forEach((v, i) => {
    head.writeFloatLE(v[0], 2 + i * 12);
    head.writeFloatLE(v[1], 2 + i * 12 + 4);
    head.writeFloatLE(v[2], 2 + i * 12 + 8);
  });
  return chunk3ds(0x4110, head);
}

function faceArray(faces, extraSubchunks) {
  const head = Buffer.alloc(2 + faces.length * 8);
  head.writeUInt16LE(faces.length, 0);
  faces.forEach((f, i) => {
    head.writeUInt16LE(f[0], 2 + i * 8);
    head.writeUInt16LE(f[1], 2 + i * 8 + 2);
    head.writeUInt16LE(f[2], 2 + i * 8 + 4);
    head.writeUInt16LE(0, 2 + i * 8 + 6);
  });
  return chunk3ds(0x4120, Buffer.concat([head].concat(extraSubchunks || [])));
}

function triMesh(vertices, faces, matrix, extraFaceChunks) {
  const parts = [];
  if (matrix) { parts.push(chunk3ds(0x4160, f32(matrix))); }
  parts.push(pointArray(vertices));
  parts.push(faceArray(faces, extraFaceChunks));
  return chunk3ds(0x4100, Buffer.concat(parts));
}

function namedObject(name, children) {
  const nameBuf = Buffer.from(name + '\0', 'ascii');
  const pad = nameBuf.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0);
  return chunk3ds(0x4000, Buffer.concat([nameBuf, pad].concat(children)));
}

function scene3DS(objects, extraEditChunks) {
  const edit = chunk3ds(0x3D3D,
    Buffer.concat([chunk3ds(0x0002, u32(3))].concat(extraEditChunks || []).concat(objects)));
  return chunk3ds(0x4D4D, Buffer.concat([chunk3ds(0x0002, u32(3)), edit]));
}

/* --------------------------------------------------------------------- */
/* Leitor de chunks do 3DS exportado pelo ModelIO.to3DS (inspeção)       */
/* --------------------------------------------------------------------- */

function read3DSExport(buffer) {
  const bytes = Buffer.from(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  function cstring(start, end) {
    let text = '';
    for (let i = start; i < end; i++) {
      const c = bytes[i];
      if (c === 0) { return { text: text, next: i + 1 }; }
      if (c >= 32 && c < 127) { text += String.fromCharCode(c); }
    }
    return { text: text, next: end };
  }

  function list(start, end) {
    const out = [];
    let p = start;
    while (p + 6 <= end) {
      const id = view.getUint16(p, true);
      const size = view.getUint32(p + 2, true);
      if (size < 6 || p + size > end) {
        throw new Error('chunk 3DS invalido: 0x' + id.toString(16)
          + ' em ' + p + ' tamanho ' + size + ' (fim ' + end + ')');
      }
      out.push({
        id: id, start: p, size: size, dataStart: p + 6, dataEnd: p + size,
        children: []
      });
      p += size;
    }
    if (p !== end) { throw new Error('sobra de ' + (end - p) + ' byte(s) no 3DS'); }
    return out;
  }

  function parseChildren(node, start) {
    node.children = list(start, node.dataEnd);
    node.children.forEach(parseNode);
  }

  function parseNode(node) {
    const d = node.dataStart;
    switch (node.id) {
      case 0x4D4D: case 0x3D3D: case 0x4100: case 0xAFFF:
      case 0xA010: case 0xA020: case 0xA030: case 0xA040: case 0xA050:
        parseChildren(node, d);
        break;
      case 0x4120: {
        const count = view.getUint16(d, true);
        node.faces = [];
        let p = d + 2;
        for (let i = 0; i < count; i++) {
          node.faces.push([
            view.getUint16(p, true), view.getUint16(p + 2, true),
            view.getUint16(p + 4, true), view.getUint16(p + 6, true)
          ]);
          p += 8;
        }
        parseChildren(node, p);
        break;
      }
      case 0x4000: {
        const name = cstring(d, node.dataEnd);
        node.name = name.text;
        let next = name.next;
        if (next % 2) { next += 1; }
        parseChildren(node, next);
        break;
      }
      case 0x4600:
        node.position = [
          view.getFloat32(d, true), view.getFloat32(d + 4, true),
          view.getFloat32(d + 8, true)
        ];
        parseChildren(node, d + 12);
        break;
      case 0x4700:
        node.position = [
          view.getFloat32(d, true), view.getFloat32(d + 4, true),
          view.getFloat32(d + 8, true)
        ];
        node.target = [
          view.getFloat32(d + 12, true), view.getFloat32(d + 16, true),
          view.getFloat32(d + 20, true)
        ];
        node.bank = view.getFloat32(d + 24, true);
        node.fov = view.getFloat32(d + 28, true);
        break;
      case 0x4110: {
        const count = view.getUint16(d, true);
        node.vertices = [];
        let p = d + 2;
        for (let i = 0; i < count; i++) {
          node.vertices.push([
            view.getFloat32(p, true), view.getFloat32(p + 4, true),
            view.getFloat32(p + 8, true)
          ]);
          p += 12;
        }
        break;
      }
      case 0x4130: {
        const name = cstring(d, node.dataEnd);
        node.materialName = name.text;
        const count = view.getUint16(name.next, true);
        node.faceIndices = [];
        let p = name.next + 2;
        for (let i = 0; i < count; i++) {
          node.faceIndices.push(view.getUint16(p, true));
          p += 2;
        }
        break;
      }
      case 0xA000:
        node.name = cstring(d, node.dataEnd).text;
        break;
      case 0x0010:
        node.color = [
          view.getFloat32(d, true), view.getFloat32(d + 4, true),
          view.getFloat32(d + 8, true)
        ];
        break;
      case 0x0030:
        node.percent = view.getUint16(d, true);
        break;
      case 0xA100: case 0xA081:
        node.value = view.getUint16(d, true);
        break;
      case 0x4160:
        node.matrix = [];
        for (let i = 0; i < 12; i++) { node.matrix.push(view.getFloat32(d + i * 4, true)); }
        break;
      case 0x0002:
        node.version = view.getUint32(d, true);
        break;
      case 0x0100:
        node.scale = view.getFloat32(d, true);
        break;
      case 0x465B:
        node.multiplier = view.getFloat32(d, true);
        break;
      case 0x4610:
        node.target = [
          view.getFloat32(d, true), view.getFloat32(d + 4, true),
          view.getFloat32(d + 8, true)
        ];
        node.hotspot = view.getFloat32(d + 12, true);
        node.falloff = view.getFloat32(d + 16, true);
        break;
      default:
        break;
    }
  }

  const roots = list(0, bytes.length);
  roots.forEach(parseNode);
  return roots;
}

function all3DS(nodes, id, out) {
  out = out || [];
  (nodes || []).forEach((node) => {
    if (node.id === id) { out.push(node); }
    if (node.children && node.children.length) { all3DS(node.children, id, out); }
  });
  return out;
}

function child3DS(node, id) {
  return (node.children || []).filter((c) => c.id === id)[0] || null;
}

function named3DS(nodes, childId) {
  return all3DS(nodes, 0x4000).filter((node) => !!child3DS(node, childId));
}

/* --------------------------------------------------------------------- */
/* Geradores de pacotes .3mf sintéticos (ZIP + modelo XML)               */
/* --------------------------------------------------------------------- */

function crc32(buf) {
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

/** Cria um ZIP válido (method 0 = stored, 8 = deflate) com CRC correto. */
function makeZip(entries, method, level) {
  const useDeflate = method !== 0;
  const locals = [];
  const centrals = [];
  let offset = 0;

  entries.forEach((item) => {
    const name = Buffer.from(item.name, 'utf8');
    const data = Buffer.isBuffer(item.data)
      ? item.data
      : Buffer.from(item.data, 'utf8');
    const comp = useDeflate
      ? zlib.deflateRawSync(data, level === 0 ? { level: 0 } : undefined)
      : data;
    const crc = crc32(data);
    const zipMethod = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(zipMethod, 8);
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
    central.writeUInt16LE(zipMethod, 10);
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

function mfObject(id, name, vertices, triangles) {
  const out = vertices.map((v) =>
    '<vertex x="' + v[0] + '" y="' + v[1] + '" z="' + v[2] + '"/>').join('');
  const tris = triangles.map((t) =>
    '<triangle v1="' + t[0] + '" v2="' + t[1] + '" v3="' + t[2] + '"/>').join('');
  return '<object id="' + id + '" name="' + name + '" type="model">'
    + '<mesh><vertices>' + out + '</vertices><triangles>' + tris
    + '</triangles></mesh></object>';
}

function mfModel(objects, build, unit) {
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + '<model unit="' + (unit || 'millimeter') + '" '
    + 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
    + '<metadata name="Title">Teste 3MF</metadata>'
    + '<resources>' + objects + '</resources>'
    + '<build>' + build + '</build></model>';
}

function make3MF(modelXml, options) {
  const opts = options || {};
  const entries = [
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
    }
  ];
  if (opts.rels) {
    entries.push({ name: '_rels/.rels', data: opts.rels });
  }
  entries.push({ name: opts.modelPath || '3D/3dmodel.model', data: modelXml });
  return makeZip(entries, opts.method, opts.level);
}

const RELS_3MF = '<?xml version="1.0" encoding="UTF-8"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Target="/3D/3dmodel.model" Id="rel0" '
  + 'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>'
  + '</Relationships>';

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

/** Cria um solido minimo (um triangulo) para testar a exportacao 3MF. */
function solidFor3MF(name, color, materialId, position) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0, 0, 0, 2, 0, 0, 0, 4, 0
  ]), 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  if (position) { mesh.position.set(position[0], position[1], position[2]); }
  mesh.updateMatrixWorld(true);
  return { name: name, mesh: mesh, color: color, materialId: materialId };
}

/* Matrizes do MESH_MATRIX: eixo X, eixo Y, eixo Z, origem */
const TRANSLATE_MATRIX = [1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3];
const ROT90Z_MATRIX = [0, 1, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0];

console.log('\n[1] OBJ basico');
const objTri = [
  '# triangulo simples',
  'o Triangulo',
  'v 0 0 0',
  'v 10 0 0',
  'v 0 20 0',
  'f 1 2 3'
].join('\n');

const tri = ModelIO.parse(textToArrayBuffer(objTri), 'arquivo.obj');
check('1 triangulo lido', tri.triangleCount === 1, tri.triangleCount);
check('nome vindo da linha "o"', tri.name === 'Triangulo', tri.name);
check('formato obj marcado na geometria',
  tri.format === 'obj' && tri.geometry.userData.source === 'obj',
  [tri.format, tri.geometry.userData]);
check('posicao e normal presentes',
  !!tri.geometry.attributes.position && !!tri.geometry.attributes.normal);

const tb = tri.geometry.boundingBox;
check('bbox X 0..10 / Y 0..20 / Z 0',
  near(tb.min.x, 0) && near(tb.max.x, 10) && near(tb.min.y, 0)
    && near(tb.max.y, 20) && near(tb.min.z, 0) && near(tb.max.z, 0),
  JSON.stringify(tb));

const tn = tri.geometry.attributes.normal;
check('normal da face em Z (0,0,1)',
  near(tn.getX(0), 0) && near(tn.getY(0), 0) && near(tn.getZ(0), 1),
  [tn.getX(0), tn.getY(0), tn.getZ(0)]);

const triText = ModelIO.parse(objTri, 'arquivo.obj');
check('parse aceita texto OBJ direto',
  triText.triangleCount === 1 && triText.name === 'Triangulo');

console.log('\n[2] OBJ: poligonos, vt/vn, indices negativos, grupos e continuacao');
const objQuad = [
  '\uFEFF# quad com vt/vn e indices negativos',
  'v 0 0 0',
  'v 4 0 0',
  'v 4 2 0',
  'v 0 2 0',
  'vt 0 0',
  'vn 0 0 2',
  'g Quad',
  'f 1/1/1 2/1/1 3/1/1 4/1/1',
  'f -4 -3 -2',
  'f 1 2 9'
].join('\r\n');
const quad = ModelIO.parse(textToArrayBuffer(objQuad), 'pasta/arquivo.obj');
const qb = quad.geometry.boundingBox;
const qn = quad.geometry.attributes.normal;
check('quad vira 2 triangulos + face negativa (e face invalida ignorada)',
  quad.triangleCount === 3, quad.triangleCount);
check('nome do grupo "g" e formato',
  quad.name === 'Quad' && quad.format === 'obj', quad.name);
check('normal do arquivo normalizada (0,0,1)',
  near(qn.getX(0), 0) && near(qn.getY(0), 0) && near(qn.getZ(0), 1)
    && near(qn.getX(6), 0) && near(qn.getZ(6), 1),
  [qn.getX(0), qn.getY(0), qn.getZ(0), qn.getX(6), qn.getY(6), qn.getZ(6)]);
check('bbox do quad 4 x 2 no plano Z',
  near(qb.min.x, 0) && near(qb.max.x, 4) && near(qb.min.y, 0)
    && near(qb.max.y, 2) && near(qb.min.z, 0) && near(qb.max.z, 0),
  JSON.stringify(qb));

const objCont = [
  'v 0 0 0',
  'v 1 0 0',
  'v 0 1 0',
  'f 1 2 \\',
  ' 3'
].join('\n');
const cont = ModelIO.parse(textToArrayBuffer(objCont), 'C:\\modelos\\minha peca.obj');
check('continuacao com "\\" e nome vindo do arquivo',
  cont.triangleCount === 1 && cont.name === 'minha peca',
  [cont.triangleCount, cont.name]);

let threw = false;
try { ModelIO.parse(textToArrayBuffer('v 0 0 0\nv 1 0 0\nv 0 1 0'), 'semfaces.obj'); }
catch (e) { threw = /sem faces/.test(e.message); }
check('OBJ so com vertices lanca erro', threw);

threw = false;
try { ModelIO.parse('', 'vazio.obj'); } catch (e) { threw = /vazio/i.test(e.message); }
check('OBJ vazio lanca erro', threw);

threw = false;
try { ModelIO.parse(textToArrayBuffer('v 0 0 0'), 'quebrado.obj'); }
catch (e) { threw = /inv/.test(e.message); }
check('OBJ invalido lanca erro', threw);

console.log('\n[3] 3DS basico: chunks, matriz e Z-up -> Y-up');
const tetraVerts = [[0, 0, 0], [20, 0, 0], [0, 10, 0], [0, 0, 30]];
const tetraFaces = [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]];
const scene1 = scene3DS([
  namedObject('Peca3DS', [triMesh(tetraVerts, tetraFaces, TRANSLATE_MATRIX)])
]);
const p3 = ModelIO.parse(bufferToArrayBuffer(scene1), 'entrada.3ds');
check('4 triangulos lidos do N_TRI_OBJECT', p3.triangleCount === 4, p3.triangleCount);
check('nome do objeto, formato e contagem de objetos',
  p3.name === 'Peca3DS' && p3.format === '3ds' && p3.objectCount === 1
    && p3.geometry.userData.source === '3ds',
  [p3.name, p3.format, p3.objectCount, p3.geometry.userData]);
check('geometria nao indexada', !p3.geometry.index);

// vertice (x,y,z) 3DS -> transladado por (1,2,3) -> Y-up (x, z, -y)
const pb3 = p3.geometry.boundingBox;
check('bbox com translacao e Z-up -> Y-up',
  near(pb3.min.x, 1) && near(pb3.max.x, 21)
    && near(pb3.min.y, 3) && near(pb3.max.y, 33)
    && near(pb3.min.z, -12) && near(pb3.max.z, -2),
  JSON.stringify(pb3));

const pn3 = p3.geometry.attributes.normal;
const n3len = Math.sqrt(pn3.getX(0) * pn3.getX(0) + pn3.getY(0) * pn3.getY(0) + pn3.getZ(0) * pn3.getZ(0));
check('normais presentes e unitarias', near(n3len, 1, 1e-3), n3len);

console.log('\n[4] 3DS: rotacao na matriz, multiplos objetos e descartes');
const rotScene = scene3DS([
  namedObject('Gira90', [triMesh([[2, 0, 0], [2, 1, 0], [0, 0, 0]], [[0, 1, 2]], ROT90Z_MATRIX)])
]);
const rot = ModelIO.parse(bufferToArrayBuffer(rotScene), 'rot.3ds');
const rb = rot.geometry.boundingBox;
check('eixos da MESH_MATRIX aplicados (rotacao 90 graus em Z)',
  near(rb.min.x, -1) && near(rb.max.x, 0) && near(rb.min.y, 0)
    && near(rb.max.y, 0) && near(rb.min.z, -2) && near(rb.max.z, 0),
  JSON.stringify(rb));

const matGroup = chunk3ds(0x4130,
  Buffer.concat([Buffer.from('Mat\0', 'ascii'), u16(1), u16(0)]));
const lightObj = namedObject('LuzSemMalha', []);
const objA = namedObject('A', [triMesh(
  [[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]], null, [matGroup])]);
const objB = namedObject('B', [triMesh(
  [[0, 0, 0], [2, 0, 0], [0, 0, 2]], [[0, 1, 2], [0, 0, 1], [0, 1, 7]])]);
const unknownChunk = chunk3ds(0x0210, f32([7, 8]));
const multi = ModelIO.parse(
  bufferToArrayBuffer(scene3DS([lightObj, objA, objB], [unknownChunk])), 'dois.3ds');
check('objetos fundidos em 1 malha (luz ignorada, face degenerada/invalida descartada)',
  multi.triangleCount === 2 && multi.objectCount === 2,
  [multi.triangleCount, multi.objectCount]);
check('com 2+ malhas o nome vem do arquivo',
  multi.name === 'dois', multi.name);
const mb = multi.geometry.boundingBox;
check('bbox da uniao dos dois objetos',
  near(mb.min.x, 0) && near(mb.max.x, 2) && near(mb.min.y, 0)
    && near(mb.max.y, 2) && near(mb.min.z, -1) && near(mb.max.z, 0),
  JSON.stringify(mb));

const unnamedScene = scene3DS([
  namedObject('', [triMesh([[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]], null)])
]);
const unnamed = ModelIO.parse(bufferToArrayBuffer(unnamedScene), 'sem_nome.3ds');
check('malha sem nome usa o nome do arquivo',
  unnamed.triangleCount === 1 && unnamed.name === 'sem_nome',
  [unnamed.triangleCount, unnamed.name]);

console.log('\n[5] 3DS invalido e deteccao de formato');
threw = false;
try { ModelIO.parse3DS(Buffer.from('isto nao e um arquivo 3ds'), 'x.3ds'); }
catch (e) { threw = /3DS inv/.test(e.message); }
check('assinatura errada lanca erro', threw);

threw = false;
try { ModelIO.parse(bufferToArrayBuffer(scene3DS([])), 'vazio.3ds'); }
catch (e) { threw = /sem malhas/.test(e.message); }
check('3DS sem malhas lanca erro', threw);

threw = false;
try { ModelIO.parse3DS(new ArrayBuffer(0), 'zero.3ds'); }
catch (e) { threw = /vazio/i.test(e.message); }
check('3DS vazio lanca erro', threw);

const asBytes = ModelIO.parse(new Uint8Array(bufferToArrayBuffer(scene1)), 'entrada.3ds');
check('aceita Uint8Array como entrada',
  asBytes.triangleCount === 4 && asBytes.name === 'Peca3DS',
  [asBytes.triangleCount, asBytes.name]);

const noExt3ds = ModelIO.parse(bufferToArrayBuffer(scene1));
check('detecta 3DS pelo conteudo sem extensao',
  noExt3ds.triangleCount === 4 && noExt3ds.format === '3ds' && noExt3ds.name === 'Peca3DS',
  [noExt3ds.triangleCount, noExt3ds.format, noExt3ds.name]);

const noExtObj = ModelIO.parse(textToArrayBuffer(objTri));
check('detecta OBJ texto pelo conteudo sem extensao',
  noExtObj.triangleCount === 1 && noExtObj.format === 'obj' && noExtObj.name === 'Triangulo',
  [noExtObj.triangleCount, noExtObj.format, noExtObj.name]);

threw = false;
try { ModelIO.parse(textToArrayBuffer('conteudo binario qualquer'), 'arquivo.bin'); }
catch (e) { threw = /suportado/.test(e.message); }
check('formato desconhecido lanca erro claro', threw);

console.log('\n[6] 3MF: ZIP, malha, unidades, rels e deteccao');

const tetra3Verts = [[0, 0, 0], [20, 0, 0], [0, 10, 0], [0, 0, 30]];
const tetra3Faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
const tetra3Xml = mfModel(
  mfObject(1, 'Tetra3MF', tetra3Verts, tetra3Faces), '<item objectid="1"/>');
const tetra3Buf = make3MF(tetra3Xml, { method: 8, rels: RELS_3MF });
const p3mf = ModelIO.parse(tetra3Buf, 'entrada.3mf');
check('ZIP deflate + XML: 4 triangulos, nome, formato e objeto',
  p3mf.triangleCount === 4 && p3mf.name === 'Tetra3MF'
    && p3mf.format === '3mf' && p3mf.objectCount === 1
    && p3mf.geometry.userData.source === '3mf',
  [p3mf.triangleCount, p3mf.name, p3mf.format, p3mf.objectCount,
    p3mf.geometry.userData]);
check('geometria 3MF nao indexada e com normais unitarias',
  !p3mf.geometry.index && near(
    Math.hypot(p3mf.geometry.attributes.normal.getX(0),
      p3mf.geometry.attributes.normal.getY(0),
      p3mf.geometry.attributes.normal.getZ(0)), 1, 1e-3),
  p3mf.geometry.attributes.normal.getX(0));

const pb3mf = p3mf.geometry.boundingBox;
check('bbox 3MF com Z-up -> Y-up (x, z, -y)',
  near(pb3mf.min.x, 0) && near(pb3mf.max.x, 20)
    && near(pb3mf.min.y, 0) && near(pb3mf.max.y, 30)
    && near(pb3mf.min.z, -10) && near(pb3mf.max.z, 0),
  JSON.stringify(pb3mf));

const converted3MF = ModelIO.convert3MFToSTL(tetra3Buf, 'entrada.3mf');
const convertedSTL = Dweb.STLIO.parse(converted3MF.stl, converted3MF.name);
const convertedBox = convertedSTL.geometry.boundingBox;
check('3MF e convertido para STL binario antes de carregar na visualizacao',
  converted3MF.format === '3mf' && converted3MF.name === 'Tetra3MF'
    && converted3MF.triangleCount === 4
    && converted3MF.stl instanceof ArrayBuffer
    && converted3MF.stl.byteLength === 84 + 4 * 50
    && Dweb.STLIO.isBinary(converted3MF.stl)
    && convertedSTL.triangleCount === 4
    && near(convertedBox.max.y, 30) && near(convertedBox.min.z, -10),
  [converted3MF.format, converted3MF.name, converted3MF.triangleCount,
    converted3MF.stl && converted3MF.stl.byteLength, convertedSTL.triangleCount]);

const stored3mf = ModelIO.parse(make3MF(tetra3Xml, { method: 0 }), 'stored.3mf');
check('ZIP stored (sem compressao, sem _rels) tambem e lido',
  stored3mf.triangleCount === 4 && stored3mf.name === 'Tetra3MF'
    && near(stored3mf.geometry.boundingBox.max.y, 30),
  [stored3mf.triangleCount, stored3mf.name]);

const rawDeflate3mf = ModelIO.parse(
  make3MF(tetra3Xml, { method: 8, level: 0 }), 'deflate_stored.3mf');
check('deflate com blocos nao comprimidos (BTYPE=0) tambem e lido',
  rawDeflate3mf.triangleCount === 4 && rawDeflate3mf.name === 'Tetra3MF',
  [rawDeflate3mf.triangleCount, rawDeflate3mf.name]);

const bigVerts = [[0, 0, 0]];
const bigTris = [];
for (let i = 1; i <= 1500; i++) {
  const ang = (i / 1500) * Math.PI * 2;
  bigVerts.push([Math.cos(ang) * 50, Math.sin(ang) * 50, (i % 37) * 0.25]);
  if (i > 1) { bigTris.push([0, i - 1, i]); }
}
const bigXml = mfModel(
  mfObject(1, 'Grande3MF', bigVerts, bigTris), '<item objectid="1"/>');
const big3mf = ModelIO.parse(make3MF(bigXml), 'grande.3mf');
check('3MF grande com deflate dinamico (1500 vertices / 1499 triangulos)',
  big3mf.triangleCount === 1499 && big3mf.name === 'Grande3MF'
    && big3mf.geometry.attributes.position.count === 1499 * 3,
  [big3mf.triangleCount, big3mf.geometry.attributes.position.count]);

const customRels = '<?xml version="1.0"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Target="/3D/custom.model" Id="r1" '
  + 'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>'
  + '</Relationships>';
const viaRels = ModelIO.parse(make3MF(tetra3Xml, {
  rels: customRels,
  modelPath: '3D/custom.model'
}), 'rels.3mf');
check('_rels/.rels aponta o part 3D alternativo',
  viaRels.triangleCount === 4 && viaRels.name === 'Tetra3MF',
  [viaRels.triangleCount, viaRels.name]);

const inchXml = mfModel(
  mfObject(1, 'Polegada', [[0, 0, 0], [1, 0, 0], [0, 2, 0]], [[0, 1, 2]]),
  '<item objectid="1"/>', 'inch');
const inch = ModelIO.parse(make3MF(inchXml), 'polegada.3mf');
const ib = inch.geometry.boundingBox;
check('unidade inch convertida para milimetros (25.4 por unidade)',
  near(ib.min.x, 0) && near(ib.max.x, 25.4, 1e-4)
    && near(ib.min.y, 0) && near(ib.max.y, 0)
    && near(ib.min.z, -50.8, 1e-4) && near(ib.max.z, 0),
  JSON.stringify(ib));

const noExt3mf = ModelIO.parse(tetra3Buf);
check('detecta 3MF pelo conteudo (ZIP) sem extensao',
  noExt3mf.triangleCount === 4 && noExt3mf.format === '3mf'
    && noExt3mf.name === 'Tetra3MF',
  [noExt3mf.triangleCount, noExt3mf.format, noExt3mf.name]);

console.log('\n[7] 3MF: transforms, componentes, espelho e erros');

const itemTransformXml = mfModel(
  mfObject(1, 'Deslocada', [[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]]),
  '<item objectid="1" transform="1 0 0 0 1 0 0 0 1 10 20 30"/>');
const shifted = ModelIO.parse(make3MF(itemTransformXml), 'shift.3mf');
const sb = shifted.geometry.boundingBox;
check('transform do build item (translacao 10,20,30)',
  near(sb.min.x, 10) && near(sb.max.x, 11)
    && near(sb.min.y, 30) && near(sb.max.y, 30)
    && near(sb.min.z, -21) && near(sb.max.z, -20),
  JSON.stringify(sb));

const childXml = mfObject(1, 'Base',
  [[1, 0, 0], [0, 2, 0], [0, 0, 3]], [[0, 1, 2]]);
const parentXml = '<object id="2" name="Composto" type="model"><components>'
  + '<component objectid="1" transform="0 1 0 -1 0 0 0 0 1 0 0 0"/>'
  + '</components></object>';
const composedXml = mfModel(childXml + parentXml,
  '<item objectid="2" transform="1 0 0 0 1 0 0 0 1 5 7 0"/>');
const composed = ModelIO.parse(make3MF(composedXml), 'composto.3mf');
const cb = composed.geometry.boundingBox;
check('componentes: rotacao do componente depois translacao do item (A*B)',
  composed.name === 'Composto' && composed.triangleCount === 1
    && composed.objectCount === 1
    && near(cb.min.x, 3) && near(cb.max.x, 5)
    && near(cb.min.y, 0) && near(cb.max.y, 3)
    && near(cb.min.z, -8) && near(cb.max.z, -7),
  [composed.name, composed.triangleCount, JSON.stringify(cb)]);

const mirrorXml = mfModel(
  mfObject(1, 'Espelho', [[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]]),
  '<item objectid="1" transform="-1 0 0 0 1 0 0 0 1 0 0 0"/>');
const mirror = ModelIO.parse(make3MF(mirrorXml), 'mirror.3mf');
const mn = mirror.geometry.attributes.normal;
check('transform com determinante negativo mantem a orientacao da face',
  near(mn.getX(0), 0) && near(mn.getY(0), 1) && near(mn.getZ(0), 0),
  [mn.getX(0), mn.getY(0), mn.getZ(0)]);

let threw3mf = false;
try { ModelIO.parse3MF('nao e um zip de verdade', 'x.3mf'); }
catch (e) { threw3mf = /3MF inv|ZIP/.test(e.message); }
check('3MF que nao e ZIP lanca erro', threw3mf);

threw3mf = false;
try { ModelIO.parse3MF(new ArrayBuffer(0), 'zero.3mf'); }
catch (e) { threw3mf = /vazio/i.test(e.message); }
check('3MF vazio lanca erro', threw3mf);

threw3mf = false;
try {
  ModelIO.parse(makeZip([{ name: '[Content_Types].xml', data: 'x' }]), 'semmodel.3mf');
} catch (e) { threw3mf = /sem modelo 3D/.test(e.message); }
check('pacote ZIP sem part 3D lanca erro', threw3mf);

threw3mf = false;
try { ModelIO.parse(make3MF('<modelo/>'), 'xmlruim.3mf'); }
catch (e) { threw3mf = /XML sem elemento model/.test(e.message); }
check('XML 3MF sem <model> lanca erro', threw3mf);

threw3mf = false;
try {
  ModelIO.parse(make3MF(mfModel('', '<item objectid="9"/>')), 'semobj.3mf');
} catch (e) { threw3mf = /inexistente/.test(e.message); }
check('build item apontando objeto inexistente lanca erro', threw3mf);

threw3mf = false;
try {
  ModelIO.parse(make3MF(mfModel(mfObject(1, 'Vazio', [], []),
    '<item objectid="1"/>')), 'semmalha.3mf');
} catch (e) { threw3mf = /sem malhas triangulares/.test(e.message); }
check('3MF sem triangulos lanca erro', threw3mf);

threw3mf = false;
try {
  ModelIO.parse(make3MF(mfModel(
    mfObject(1, 'Valido', [[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]]),
    '<item objectid="1" transform="1 2 3"/>')), 'transform.3mf');
} catch (e) { threw3mf = /Transformação 3MF inválida/.test(e.message); }
check('transform com menos de 12 numeros lanca erro', threw3mf);

const cycleObjects = '<object id="1" name="CicloA" type="model"><components>'
  + '<component objectid="2"/></components></object>'
  + '<object id="2" name="CicloB" type="model"><components>'
  + '<component objectid="1"/></components></object>';
threw3mf = false;
try {
  ModelIO.parse(make3MF(mfModel(cycleObjects, '<item objectid="1"/>')),
    'ciclo.3mf');
} catch (e) { threw3mf = /cíclicos/.test(e.message); }
check('componentes ciclicos sao detectados', threw3mf);

console.log('\n[8] API auxiliar');
check('accepts reconhece .obj/.3ds/.3mf (qualquer caixa) e recusa .stl',
  ModelIO.accepts('a.obj') === true && ModelIO.accepts('B.3DS') === true
    && ModelIO.accepts('PECA.3MF') === true
    && ModelIO.accepts('c.stl') === false,
  [ModelIO.accepts('a.obj'), ModelIO.accepts('B.3DS'),
    ModelIO.accepts('PECA.3MF'), ModelIO.accepts('c.stl')]);
check('EXTENSIONS lista obj, 3ds e 3mf',
  ModelIO.EXTENSIONS.join(',') === 'obj,3ds,3mf', ModelIO.EXTENSIONS);
check('is3DS confere a assinatura MAIN3DS',
  ModelIO.is3DS(bufferToArrayBuffer(scene1)) === true
    && ModelIO.is3DS(textToArrayBuffer('hello world')) === false);
check('is3MF confere a assinatura ZIP (PK) do pacote',
  ModelIO.is3MF(tetra3Buf) === true
    && ModelIO.is3MF(bufferToArrayBuffer(scene1)) === false
    && ModelIO.is3MF(textToArrayBuffer('nao zip')) === false);
check('sanitizeName remove caracteres proibidos',
  ModelIO.sanitizeName('  a/b:c*  ', 'x') === 'abc', ModelIO.sanitizeName('  a/b:c*  ', 'x'));

console.log('\n[9] 3MF: exportacao com materiais, ZIP e round-trip');

const solidA = solidFor3MF('Cubo & Cia', '#b04a42', 'red', [1, 2, 3]);
const solidB = solidFor3MF('Personalizado', '#e05050', 'custom', [20, 0, 0]);
const exported3MF = ModelIO.to3MF([solidA, solidB], { title: 'Teste & 3MF' });
check('exportacao gera ArrayBuffer com assinatura ZIP (PK)',
  exported3MF instanceof ArrayBuffer && ModelIO.is3MF(exported3MF)
    && exported3MF.byteLength > 300,
  exported3MF && exported3MF.byteLength);

const zipEntries = readStoredZip(exported3MF);
const modelXml = zipEntries['3D/3dmodel.model'] || '';
check('pacote 3MF contem Content_Types, _rels e 3D/3dmodel.model',
  !!zipEntries['[Content_Types].xml'] && !!zipEntries['_rels/.rels']
    && !!modelXml
    && /application\/vnd\.ms-package\.3dmanufacturing-3dmodel\+xml/
      .test(zipEntries['[Content_Types].xml'])
    && /Target="\/3D\/3dmodel\.model"/.test(zipEntries['_rels/.rels']),
  Object.keys(zipEntries));

check('XML 3MF: namespace, titulo escapado e Application 3Dweb',
  /xmlns="http:\/\/schemas\.microsoft\.com\/3dmanufacturing\/core\/2015\/02"/
    .test(modelXml)
    && /<metadata name="Title">Teste &amp; 3MF<\/metadata>/.test(modelXml)
    && /<metadata name="Application">3Dweb/.test(modelXml),
  modelXml.slice(0, 260));

check('basematerials guarda nome e cor (RGBA) de cada material',
  /<basematerials id="1">/.test(modelXml)
    && /<base name="Vermelho" displaycolor="#B04A42FF"\/>/.test(modelXml)
    && /<base name="Personalizado" displaycolor="#E05050FF"\/>/.test(modelXml),
  (modelXml.match(/<base [^>]+>/g) || []));

check('objetos recebem pid/pindex e nome XML escapado',
  /<object id="2" type="model" name="Cubo &amp; Cia" pid="1" pindex="0">/
    .test(modelXml)
    && /<object id="3" type="model" name="Personalizado" pid="1" pindex="1">/
      .test(modelXml)
    && (/<item objectid="2"\/>/.test(modelXml)
      && /<item objectid="3"\/>/.test(modelXml)),
  (modelXml.match(/<object [^>]+>/g) || []));

check('coordenadas convertidas para Z-up do 3MF (x, y, z) -> (x, -z, y)',
  /<vertex x="1" y="-3" z="2"\/>/.test(modelXml)
    && /<vertex x="3" y="-3" z="2"\/>/.test(modelXml)
    && /<vertex x="1" y="-3" z="6"\/>/.test(modelXml),
  (modelXml.match(/<vertex [^>]+>/g) || []).slice(0, 6));

const rt3mf = ModelIO.parse(exported3MF, 'saida.3mf');
check('round-trip: dois modelos, nome, triangulos e cor de cada um',
  rt3mf.format === '3mf' && rt3mf.triangleCount === 2
    && rt3mf.objectCount === 2 && rt3mf.models && rt3mf.models.length === 2
    && rt3mf.models[0].name === 'Cubo & Cia'
    && rt3mf.models[0].color === '#b04a42'
    && rt3mf.models[0].triangleCount === 1
    && rt3mf.models[1].name === 'Personalizado'
    && rt3mf.models[1].color === '#e05050'
    && rt3mf.models[1].triangleCount === 1,
  rt3mf.models && rt3mf.models.map((m) => [m.name, m.color, m.triangleCount]));

const rtBoxA = rt3mf.models[0].geometry.boundingBox;
check('round-trip preserva a posicao no mundo (Y-up do editor)',
  near(rtBoxA.min.x, 1, 1e-4) && near(rtBoxA.max.x, 3, 1e-4)
    && near(rtBoxA.min.y, 2, 1e-4) && near(rtBoxA.max.y, 6, 1e-4)
    && near(rtBoxA.min.z, 3, 1e-4) && near(rtBoxA.max.z, 3, 1e-4),
  JSON.stringify(rtBoxA));

const xmlWithMaterials = mfModel(
  '<basematerials id="1">'
    + '<base name="Vermelho" displaycolor="#FF0000"/>'
    + '<base name="Azul" displaycolor="#0000FFFF"/>'
  + '</basematerials>'
  + '<object id="2" name="Pintado" type="model" pid="1" pindex="1">'
  + '<mesh><vertices>'
    + '<vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/>'
    + '<vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/>'
  + '</vertices><triangles>'
    + '<triangle v1="0" v2="2" v3="1" pid="1" p1="0" p2="0" p3="0"/>'
    + '<triangle v1="0" v2="1" v3="3"/>'
  + '</triangles></mesh></object>',
  '<item objectid="2"/>');
const materialParsed = ModelIO.parse(make3MF(xmlWithMaterials), 'mat.3mf');
check('3MF externo: basematerials, cor de 6 digitos e override por triangulo',
  materialParsed.triangleCount === 2
    && materialParsed.models && materialParsed.models.length === 1
    && materialParsed.models[0].color === '#ff0000',
  materialParsed.models && materialParsed.models[0].color);

let empty3mfThrew = false;
try { ModelIO.to3MF([]); }
catch (e) { empty3mfThrew = /Nenhum s/.test(e.message); }
check('exportacao 3MF sem solidos lanca erro claro', empty3mfThrew);

console.log('\n[10] 3DS: exportacao com materiais, luzes e cameras');

const spot3DS = {
  type: 'spot', name: 'Spot Teste', color: '#ffcc80', intensity: 2.5,
  origin: { x: 10, y: 20, z: 30 }, target: { x: 0, y: 5, z: -10 },
  angle: 40, penumbra: 0.25, sense: 1
};
const omni3DS = {
  type: 'omni', name: 'Omni Teste', color: '#80ccff', intensity: 0.5,
  origin: { x: -5, y: 8, z: 2 }
};
const camera3DS = {
  name: 'Câmera Teste', position: { x: 40, y: 30, z: 60 },
  target: { x: 1, y: 2, z: 3 }, fov: 55
};
const exported3DS = ModelIO.to3DS([solidA, solidB], {
  lights: [spot3DS, omni3DS], cameras: [camera3DS]
});
check('exportacao 3DS gera ArrayBuffer com assinatura MAIN3DS',
  exported3DS instanceof ArrayBuffer && ModelIO.is3DS(exported3DS)
    && exported3DS.byteLength > 250,
  exported3DS && exported3DS.byteLength);

const tree3DS = read3DSExport(exported3DS);
const flat3DS = [];
(function walk3DS(list) {
  list.forEach((node) => { flat3DS.push(node); walk3DS(node.children); });
})(tree3DS);

check('chunks 3DS tem tamanho par e arvore bem formada',
  flat3DS.length > 20 && flat3DS.every((node) => node.size % 2 === 0)
    && tree3DS.length === 1 && tree3DS[0].id === 0x4D4D,
  { chunks: flat3DS.length, root: tree3DS.map((n) => n.id) });
check('MAIN3DS/EDIT3DS: versao 3 e MASTER_SCALE 1',
  all3DS(tree3DS, 0x0002).length === 2
    && all3DS(tree3DS, 0x0002).every((n) => n.version === 3)
    && all3DS(tree3DS, 0x0100).length === 1
    && near(all3DS(tree3DS, 0x0100)[0].scale, 1),
  all3DS(tree3DS, 0x0002).map((n) => n.version));

const materials3DS = all3DS(tree3DS, 0xAFFF);
const materialNames3DS = all3DS(tree3DS, 0xA000).map((n) => n.name);
check('materiais do 3DS: um bloco por cor com nome e cor difusa',
  materials3DS.length === 2
    && materialNames3DS.join(',') === 'Vermelho,Personalizado'
    && near3(child3DS(child3DS(materials3DS[0], 0xA020), 0x0010).color,
      [176 / 255, 74 / 255, 66 / 255], 1e-5)
    && near3(child3DS(child3DS(materials3DS[1], 0xA020), 0x0010).color,
      [224 / 255, 80 / 255, 80 / 255], 1e-5),
  { names: materialNames3DS });
check('materiais do 3DS: ambiente, especular, brilho, transparencia e Phong',
  near3(child3DS(child3DS(materials3DS[0], 0xA010), 0x0010).color,
    [176 / 255 * 0.25, 74 / 255 * 0.25, 66 / 255 * 0.25], 1e-5)
    && !!child3DS(child3DS(materials3DS[0], 0xA030), 0x0010)
    && child3DS(child3DS(materials3DS[0], 0xA040), 0x0030).percent === 4
    && child3DS(child3DS(materials3DS[1], 0xA040), 0x0030).percent === 24
    && child3DS(child3DS(materials3DS[0], 0xA050), 0x0030).percent === 0
    && child3DS(materials3DS[0], 0xA100).value === 3
    && child3DS(materials3DS[0], 0xA081).value === 1,
  { shine: child3DS(child3DS(materials3DS[0], 0xA040), 0x0030).percent });

const meshObjs3DS = named3DS(tree3DS, 0x4100);
const meshNames3DS = meshObjs3DS.map((n) => n.name);
const faceMats3DS = meshObjs3DS.map((n) =>
  child3DS(child3DS(n, 0x4100), 0x4120).children.filter((c) => c.id === 0x4130)[0]);
check('objetos 3DS: malhas nomeadas e FACEMAT aponta para o material',
  meshObjs3DS.length === 2
    && meshNames3DS.join(',') === 'Cubo & Cia,Personalizado'
    && faceMats3DS[0].materialName === 'Vermelho'
    && faceMats3DS[1].materialName === 'Personalizado'
    && faceMats3DS[0].faceIndices.join(',') === '0'
    && faceMats3DS[1].faceIndices.join(',') === '0',
  { names: meshNames3DS, mats: faceMats3DS.map((m) => m.materialName) });
check('malha 3DS: coordenadas no mundo e Z-up (x, y, z) -> (x, -z, y)',
  near3(child3DS(child3DS(meshObjs3DS[0], 0x4100), 0x4110).vertices[0],
    [1, -3, 2], 1e-5)
    && near3(child3DS(child3DS(meshObjs3DS[0], 0x4100), 0x4110).vertices[1],
      [3, -3, 2], 1e-5)
    && near3(child3DS(child3DS(meshObjs3DS[0], 0x4100), 0x4110).vertices[2],
      [1, -3, 6], 1e-5)
    && near3(child3DS(child3DS(meshObjs3DS[1], 0x4100), 0x4110).vertices[0],
      [20, 0, 0], 1e-5),
  child3DS(child3DS(meshObjs3DS[0], 0x4100), 0x4110).vertices);

const lightObjs3DS = named3DS(tree3DS, 0x4600);
const lightByName3DS = {};
lightObjs3DS.forEach((n) => { lightByName3DS[n.name] = child3DS(n, 0x4600); });
const spotChunk3DS = lightByName3DS['Spot Teste'];
const omniChunk3DS = lightByName3DS['Omni Teste'];
check('luzes 3DS: spot e omni nomeadas, posicao, cor e intensidade',
  lightObjs3DS.length === 2 && !!spotChunk3DS && !!omniChunk3DS
    && near3(spotChunk3DS.position, [10, -30, 20], 1e-5)
    && near3(child3DS(spotChunk3DS, 0x0010).color,
      [1, 204 / 255, 128 / 255], 1e-5)
    && near(child3DS(spotChunk3DS, 0x465B).multiplier, 2.5)
    && near3(omniChunk3DS.position, [-5, -2, 8], 1e-5)
    && near3(child3DS(omniChunk3DS, 0x0010).color,
      [128 / 255, 204 / 255, 1], 1e-5)
    && near(child3DS(omniChunk3DS, 0x465B).multiplier, 0.5),
  { names: lightObjs3DS.map((n) => n.name) });
check('luz spot 3DS: alvo, hotspot e falloff derivados de angulo/penumbra',
  near3(child3DS(spotChunk3DS, 0x4610).target, [0, 10, 5], 1e-5)
    && near(child3DS(spotChunk3DS, 0x4610).hotspot, 30, 1e-5)
    && near(child3DS(spotChunk3DS, 0x4610).falloff, 10, 1e-5)
    && !child3DS(omniChunk3DS, 0x4610),
  child3DS(spotChunk3DS, 0x4610));

const cameraObjs3DS = named3DS(tree3DS, 0x4700);
const cameraChunk3DS = cameraObjs3DS[0] && child3DS(cameraObjs3DS[0], 0x4700);
check('camera 3DS: nome ASCII, posicao, alvo, roll 0 e FOV',
  cameraObjs3DS.length === 1 && cameraObjs3DS[0].name === 'Camera Teste'
    && near3(cameraChunk3DS.position, [40, -60, 30], 1e-5)
    && near3(cameraChunk3DS.target, [1, -3, 2], 1e-5)
    && near(cameraChunk3DS.bank, 0)
    && near(cameraChunk3DS.fov, 55),
  { name: cameraObjs3DS[0] && cameraObjs3DS[0].name, cam: cameraChunk3DS });

const round3DS = ModelIO.parse(exported3DS, 'saida.3ds');
const rtBox3DS = round3DS.geometry.boundingBox;
check('round-trip 3DS: malhas, triangulos, posicao no mundo e formato',
  round3DS.format === '3ds' && round3DS.triangleCount === 2
    && round3DS.objectCount === 2
    && round3DS.geometry.userData.source === '3ds'
    && near(rtBox3DS.min.x, 1, 1e-4) && near(rtBox3DS.max.x, 22, 1e-4)
    && near(rtBox3DS.min.y, 0, 1e-4) && near(rtBox3DS.max.y, 6, 1e-4)
    && near(rtBox3DS.min.z, 0, 1e-4) && near(rtBox3DS.max.z, 3, 1e-4),
  JSON.stringify(rtBox3DS));
const single3DS = ModelIO.parse(ModelIO.to3DS([solidA]), 'unico.3ds');
check('round-trip 3DS de um solido preserva o nome do objeto',
  single3DS.triangleCount === 1 && single3DS.objectCount === 1
    && single3DS.name === 'Cubo & Cia', single3DS.name);

const solidC3DS = solidFor3MF('Outro', '#123456', 'custom', [0, 0, 0]);
const onlyMats3DS = read3DSExport(ModelIO.to3DS([solidB, solidC3DS]));
const uniqueMatNames3DS = all3DS(onlyMats3DS, 0xA000).map((n) => n.name);
check('materiais personalizados de cores diferentes recebem nomes unicos',
  uniqueMatNames3DS.join(',') === 'Personalizado,Personalizado 2',
  uniqueMatNames3DS);

const lightsOnly3DS = ModelIO.to3DS([], { lights: [spot3DS], cameras: [camera3DS] });
const lightsOnlyTree = read3DSExport(lightsOnly3DS);
check('exportacao 3DS aceita cena sem solidos (so luzes/cameras)',
  ModelIO.is3DS(lightsOnly3DS)
    && named3DS(lightsOnlyTree, 0x4600).length === 1
    && named3DS(lightsOnlyTree, 0x4700).length === 1,
  lightsOnly3DS.byteLength);

let empty3DSThrew = false;
try { ModelIO.to3DS([]); }
catch (e) { empty3DSThrew = /Nenhum/.test(e.message); }
check('exportacao 3DS sem objetos lanca erro claro', empty3DSThrew);

console.log(fails === 0
  ? '\nRESULTADO: TODOS OS TESTES PASSARAM\n'
  : '\nRESULTADO: ' + fails + ' FALHA(S)\n');
process.exit(fails === 0 ? 0 : 1);
