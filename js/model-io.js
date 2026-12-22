/* =====================================================================
 * 3Dweb — Modelos 3DS / OBJ / 3MF (importação e gravação 3DS/3MF)
 * Parsers próprios (sem examples/js do Three.js):
 *   - OBJ (Wavefront, texto): v/vt/vn/f, objetos/grupos, índices negativos
 *     e faces poligonais trianguladas em leque;
 *   - 3DS (3D Studio R3/R4, binário por chunks): NAMED_OBJECT/N_TRI_OBJECT
 *     com POINT_ARRAY, FACE_ARRAY e MESH_MATRIX (4 vetores: eixos X/Y/Z +
 *     origem). O 3D Studio é Z-up; a cena (Three.js) é Y-up.
 *   - 3MF (Open Packaging Conventions): pacote ZIP (métodos stored/deflate,
 *     com inflate raw próprio) + XML do modelo núcleo (resources/object,
 *     mesh, components/component, build/item, transform e basematerials).
 *     Unidades são normalizadas para milímetros e o 3MF também é Z-up →
 *     Y-up. A malha é convertida para STL binário em memória e carregada
 *     pelo STLIO. `ModelIO.to3MF` grava o pacote inverso (ZIP stored + XML
 *     com um objeto por sólido e materiais em `<basematerials>`).
 *     `ModelIO.to3DS` grava o binário 3DS inverso (materiais em 0xAFFF,
 *     malhas em 0x4100, luzes spot/omni em 0x4600 e câmeras em 0x4700).
 * O resultado tem o mesmo formato do STLIO:
 *   { name, geometry, triangleCount, bounds, format, objectCount }
 * (para 3MF, `models` lista cada item de build com nome, geometria e cor).
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var ModelIO = {};

  /* ------------------------------------------------------------------ */
  /* Utilidades                                                          */
  /* ------------------------------------------------------------------ */

  function decodeBytes(bytes) {
    try {
      return new TextDecoder('utf-8').decode(bytes);
    } catch (e) {
      var out = '', i;
      for (i = 0; i < bytes.length; i++) { out += String.fromCharCode(bytes[i]); }
      return out;
    }
  }

  function decodeText(buffer) {
    return decodeBytes(new Uint8Array(buffer));
  }

  /** Aceita ArrayBuffer ou view tipada e devolve sempre um ArrayBuffer. */
  function asArrayBuffer(input) {
    if (!input) { return null; }
    if (Object.prototype.toString.call(input) === '[object ArrayBuffer]') { return input; }
    if (input.buffer && Object.prototype.toString.call(input.buffer) === '[object ArrayBuffer]') {
      var offset = input.byteOffset || 0;
      return input.buffer.slice(offset, offset + input.byteLength);
    }
    return null;
  }

  function sanitizeName(name, fallback) {
    var clean = String(name == null ? '' : name).replace(/[\\/:*?"<>|]/g, '').trim();
    if (!clean) { clean = fallback || 'Modelo'; }
    return clean.slice(0, 60);
  }

  function faceNormal(a, b, c, out) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy;
    var ny = uz * vx - ux * vz;
    var nz = ux * vy - uy * vx;
    var len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    out[0] = nx / len; out[1] = ny / len; out[2] = nz / len;
    return out;
  }

  /** Monta o resultado padrão (mesmo contrato do STLIO). */
  function buildResult(name, positions, normals, format, objectCount, fallbackName) {
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    if (normals && normals.length === positions.length) {
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    } else {
      geometry.computeVertexNormals();
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.userData.source = format;

    return {
      name: sanitizeName(name, fallbackName || 'Modelo'),
      geometry: geometry,
      triangleCount: Math.floor(positions.length / 9),
      bounds: geometry.boundingBox.clone(),
      format: format,
      objectCount: objectCount || 1
    };
  }

  /* ------------------------------------------------------------------ */
  /* OBJ (Wavefront)                                                     */
  /* ------------------------------------------------------------------ */

  /**
   * @param {string} text conteúdo do arquivo OBJ
   * @param {string} [fallbackName] nome usado quando não há `o`/`g`
   * @returns {{name:string, geometry:THREE.BufferGeometry, triangleCount:number,
   *            bounds:THREE.Box3, format:string, objectCount:number}}
   */
  function parseOBJText(text, fallbackName) {
    var source = String(text == null ? '' : text)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n');

    // junta linhas continuadas com "\" no fim e remove comentários (#)
    var rawLines = source.split('\n');
    var lines = [];
    var pending = '';
    var i, k;
    for (i = 0; i < rawLines.length; i++) {
      var raw = rawLines[i];
      var hash = raw.indexOf('#');
      if (hash >= 0) { raw = raw.slice(0, hash); }
      if (/\\\s*$/.test(raw)) {
        pending += raw.replace(/\\\s*$/, '') + ' ';
        continue;
      }
      lines.push(pending + raw);
      pending = '';
    }
    if (pending) { lines.push(pending); }

    var vertices = [];
    var vnormals = [];
    var positions = [];
    var normals = [];
    var objectName = '';
    var oCount = 0;
    var gCount = 0;
    var tmp = [0, 0, 0];

    /** Índice OBJ (1-based; negativo = relativo ao fim) → índice 0-based ou -1. */
    function resolveIndex(token, count) {
      if (token === undefined || token === null || token === '') { return -1; }
      var n = parseInt(token, 10);
      if (!isFinite(n) || n === 0) { return -1; }
      return n > 0 ? n - 1 : count + n;
    }

    for (i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/^\s+|\s+$/g, '');
      if (!line) { continue; }
      var parts = line.split(/\s+/);
      var head = parts[0].toLowerCase();

      if (head === 'v' && parts.length >= 4) {
        var vx = parseFloat(parts[1]);
        var vy = parseFloat(parts[2]);
        var vz = parseFloat(parts[3]);
        if (isFinite(vx) && isFinite(vy) && isFinite(vz)) {
          vertices.push([vx, vy, vz]);
        }
      } else if (head === 'vn' && parts.length >= 4) {
        var nx = parseFloat(parts[1]);
        var ny = parseFloat(parts[2]);
        var nz = parseFloat(parts[3]);
        if (isFinite(nx) && isFinite(ny) && isFinite(nz)) {
          var len = Math.sqrt(nx * nx + ny * ny + nz * nz);
          vnormals.push(len > 1e-12 ? [nx / len, ny / len, nz / len] : null);
        } else {
          vnormals.push(null);
        }
      } else if (head === 'o' || head === 'g') {
        var label = parts.slice(1).join(' ').trim();
        if (label) {
          if (head === 'o') { oCount++; } else { gCount++; }
          if (!objectName) { objectName = label; }
        }
      } else if (head === 'f' && parts.length >= 4) {
        var corners = [];
        var bad = false;
        for (k = 1; k < parts.length; k++) {
          var fields = parts[k].split('/');
          var vi = resolveIndex(fields[0], vertices.length);
          if (vi < 0 || vi >= vertices.length) { bad = true; break; }
          var ni = fields.length >= 3 ? resolveIndex(fields[2], vnormals.length) : -1;
          var normal = (ni >= 0 && ni < vnormals.length) ? vnormals[ni] : null;
          corners.push({ index: vi, p: vertices[vi], n: normal });
        }
        if (bad || corners.length < 3) { continue; }

        // polígono → leque de triângulos (0, k, k+1)
        for (k = 1; k < corners.length - 1; k++) {
          var a = corners[0];
          var b = corners[k];
          var c = corners[k + 1];
          if (a.index === b.index || b.index === c.index || a.index === c.index) { continue; }
          positions.push(a.p[0], a.p[1], a.p[2], b.p[0], b.p[1], b.p[2], c.p[0], c.p[1], c.p[2]);
          if (a.n && b.n && c.n) {
            normals.push(a.n[0], a.n[1], a.n[2], b.n[0], b.n[1], b.n[2], c.n[0], c.n[1], c.n[2]);
          } else {
            faceNormal(a.p, b.p, c.p, tmp);
            normals.push(tmp[0], tmp[1], tmp[2], tmp[0], tmp[1], tmp[2], tmp[0], tmp[1], tmp[2]);
          }
        }
      }
    }

    if (!positions.length) {
      throw new Error('Arquivo OBJ inválido ou sem faces.');
    }

    return buildResult(objectName || fallbackName,
      new Float32Array(positions), new Float32Array(normals),
      'obj', oCount || gCount || 1, fallbackName);
  }

  /* ------------------------------------------------------------------ */
  /* 3DS (3D Studio R3/R4, binário por chunks)                           */
  /* ------------------------------------------------------------------ */

  /** Matriz identidade no formato do MESH_MATRIX (eixos X/Y/Z + origem). */
  var IDENTITY_MATRIX = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

  function parse3DSBuffer(buffer, fallbackName) {
    var buf = asArrayBuffer(buffer);
    if (!buf || !buf.byteLength) { throw new Error('Arquivo vazio.'); }

    var view = new DataView(buf);
    if (buf.byteLength < 6 || view.getUint16(0, true) !== 0x4D4D) {
      throw new Error('Arquivo 3DS inválido.');
    }

    var meshes = [];
    var current = null;

    /** Lê uma cstring e devolve o texto + posição logo após o terminador. */
    function readCString(start, end) {
      var out = '', i, c;
      for (i = start; i < end; i++) {
        c = view.getUint8(i);
        if (c === 0) { return { text: out, next: i + 1 }; }
        if (c >= 32 && c < 127) { out += String.fromCharCode(c); }
      }
      return { text: out, next: end };
    }

    function walk(start, end) {
      var offset = start;
      while (offset + 6 <= end) {
        var id = view.getUint16(offset, true);
        var length = view.getUint32(offset + 2, true);
        if (length < 6) { break; }

        var data = offset + 6;
        var chunkEnd = offset + length;
        if (chunkEnd > end) { chunkEnd = end; }

        var i, count, p;

        if (id === 0x4D4D || id === 0x3D3D || id === 0x4100) {
          // MAIN3DS, EDIT3DS e N_TRI_OBJECT são contêineres
          walk(data, chunkEnd);
        } else if (id === 0x4000) {
          // NAMED_OBJECT: nome em cstring + padding até offset par; depois
          // vêm os sub-chunks (0x4100 para malha; luzes/câmeras são ignoradas)
          var nameInfo = readCString(data, chunkEnd);
          var next = nameInfo.next;
          if (next % 2) { next += 1; }
          current = { name: nameInfo.text, vertices: null, faces: null, matrix: null };
          meshes.push(current);
          if (next < chunkEnd) { walk(next, chunkEnd); }
        } else if (id === 0x4110) {
          // POINT_ARRAY: uint16 count + count * (3 float32)
          if (current && data + 2 <= chunkEnd) {
            count = view.getUint16(data, true);
            p = data + 2;
            var verts = [];
            for (i = 0; i < count && p + 12 <= chunkEnd; i++) {
              verts.push([
                view.getFloat32(p, true),
                view.getFloat32(p + 4, true),
                view.getFloat32(p + 8, true)
              ]);
              p += 12;
            }
            current.vertices = verts;
          }
        } else if (id === 0x4120) {
          // FACE_ARRAY: uint16 count + count * (a, b, c, flags) em uint16
          if (current && data + 2 <= chunkEnd) {
            count = view.getUint16(data, true);
            p = data + 2;
            var faces = [];
            for (i = 0; i < count && p + 8 <= chunkEnd; i++) {
              faces.push([
                view.getUint16(p, true),
                view.getUint16(p + 2, true),
                view.getUint16(p + 4, true)
              ]);
              p += 8;
            }
            current.faces = faces;
          }
        } else if (id === 0x4160) {
          // MESH_MATRIX: 4 vetores (eixo X, eixo Y, eixo Z, origem)
          if (current && data + 48 <= chunkEnd) {
            var matrix = [];
            for (i = 0; i < 12; i++) { matrix.push(view.getFloat32(data + i * 4, true)); }
            current.matrix = matrix;
          }
        }

        offset = chunkEnd;
      }
    }

    walk(0, buf.byteLength);

    var positions = [];
    var normals = [];
    var names = [];
    var used = 0;
    var tmp = [0, 0, 0];
    var mi, vi, fi;

    for (mi = 0; mi < meshes.length; mi++) {
      var mesh = meshes[mi];
      if (!mesh.vertices || !mesh.faces || !mesh.faces.length) { continue; }
      used++;
      if (mesh.name) { names.push(mesh.name); }

      var mat = mesh.matrix || IDENTITY_MATRIX;
      var world = [];
      for (vi = 0; vi < mesh.vertices.length; vi++) {
        var v = mesh.vertices[vi];
        var x = mat[0] * v[0] + mat[3] * v[1] + mat[6] * v[2] + mat[9];
        var y = mat[1] * v[0] + mat[4] * v[1] + mat[7] * v[2] + mat[10];
        var z = mat[2] * v[0] + mat[5] * v[1] + mat[8] * v[2] + mat[11];
        // 3D Studio é Z-up; o editor (Three.js) é Y-up: (x, y, z) → (x, z, -y)
        world.push([x, z, -y]);
      }

      for (fi = 0; fi < mesh.faces.length; fi++) {
        var f = mesh.faces[fi];
        if (f[0] >= world.length || f[1] >= world.length || f[2] >= world.length) { continue; }
        if (f[0] === f[1] || f[1] === f[2] || f[0] === f[2]) { continue; }
        var a = world[f[0]];
        var b = world[f[1]];
        var c = world[f[2]];
        positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        faceNormal(a, b, c, tmp);
        normals.push(tmp[0], tmp[1], tmp[2], tmp[0], tmp[1], tmp[2], tmp[0], tmp[1], tmp[2]);
      }
    }

    if (!positions.length) {
      throw new Error('Arquivo 3DS sem malhas triangulares.');
    }

    var name = (used === 1 && names.length === 1) ? names[0] : fallbackName;
    return buildResult(name, new Float32Array(positions), new Float32Array(normals),
      '3ds', used, fallbackName);
  }

  /* ------------------------------------------------------------------ */
  /* 3MF: ZIP (stored/deflate) + XML do modelo núcleo                   */
  /* ------------------------------------------------------------------ */

  var LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
    35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
    257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289,
    16385, 24577];
  var DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8,
    9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var fixedTrees = null;

  /** Inverte os bits de um código canônico (o DEFLATE transmite MSB primeiro). */
  function reverseBits(code, len) {
    var rev = 0, i;
    for (i = 0; i < len; i++) {
      rev = (rev << 1) | (code & 1);
      code >>>= 1;
    }
    return rev;
  }

  /**
   * Tabela de decodificação Huffman (lookup direto pelos bits já invertidos
   * no buffer LSB-first do DEFLATE). Devolve null quando não há códigos.
   */
  function buildHuffmanTable(lengths) {
    var maxBits = 0, i, len;
    for (i = 0; i < lengths.length; i++) {
      if (lengths[i] > maxBits) { maxBits = lengths[i]; }
    }
    if (!maxBits) { return null; }
    if (maxBits > 15) { throw new Error('Bloco DEFLATE inválido (código longo).'); }

    var blCount = new Uint16Array(maxBits + 1);
    for (i = 0; i < lengths.length; i++) {
      len = lengths[i];
      if (len > 0) { blCount[len]++; }
    }
    var left = 1;
    for (i = 1; i <= maxBits; i++) {
      left = (left << 1) - blCount[i];
      if (left < 0) { throw new Error('Bloco DEFLATE inválido (Huffman).'); }
    }

    var nextCode = new Uint16Array(maxBits + 1);
    var code = 0;
    for (i = 1; i <= maxBits; i++) {
      code = (code + blCount[i - 1]) << 1;
      nextCode[i] = code;
    }

    var size = 1 << maxBits;
    var syms = new Int16Array(size);
    var lens = new Uint8Array(size);
    for (i = 0; i < size; i++) { syms[i] = -1; }

    for (i = 0; i < lengths.length; i++) {
      len = lengths[i];
      if (!len) { continue; }
      var c = nextCode[len]++;
      var rev = reverseBits(c, len);
      var step = 1 << len;
      var idx;
      for (idx = rev; idx < size; idx += step) {
        syms[idx] = i;
        lens[idx] = len;
      }
    }
    return { maxBits: maxBits, mask: size - 1, syms: syms, lens: lens };
  }

  function getFixedTrees() {
    if (!fixedTrees) {
      var lit = new Uint8Array(288), i;
      for (i = 0; i < 144; i++) { lit[i] = 8; }
      for (i = 144; i < 256; i++) { lit[i] = 9; }
      for (i = 256; i < 280; i++) { lit[i] = 7; }
      for (i = 280; i < 288; i++) { lit[i] = 8; }
      var dist = new Uint8Array(32);
      for (i = 0; i < 32; i++) { dist[i] = 5; }
      fixedTrees = {
        lit: buildHuffmanTable(lit),
        dist: buildHuffmanTable(dist)
      };
    }
    return fixedTrees;
  }

  /** Inflate de fluxo DEFLATE raw (RFC 1951), síncrono e sem dependências. */
  function inflateRaw(input, expectedSize) {
    var src = input instanceof Uint8Array ? input : new Uint8Array(input);
    var pos = 0, bitBuf = 0, bitCnt = 0;
    var capacity = (expectedSize > 0 && expectedSize <= 16 * 1024 * 1024)
      ? expectedSize
      : Math.max(1024, src.length * 4);
    var out = new Uint8Array(capacity);
    var outLen = 0;

    function ensure(extra) {
      if (outLen + extra <= out.length) { return; }
      var next = new Uint8Array(Math.max(out.length * 2, outLen + extra));
      next.set(out.subarray(0, outLen));
      out = next;
    }

    function readBits(n) {
      if (!n) { return 0; }
      while (bitCnt < n) {
        if (pos >= src.length) { throw new Error('Fluxo DEFLATE truncado.'); }
        bitBuf |= src[pos++] << bitCnt;
        bitCnt += 8;
      }
      var value = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n;
      bitCnt -= n;
      return value;
    }

    function decode(table) {
      if (!table) { throw new Error('Bloco DEFLATE inválido.'); }
      while (bitCnt < table.maxBits && pos < src.length) {
        bitBuf |= src[pos++] << bitCnt;
        bitCnt += 8;
      }
      var idx = bitBuf & table.mask;
      var sym = table.syms[idx];
      if (sym < 0) { throw new Error('Bloco DEFLATE inválido.'); }
      var len = table.lens[idx];
      bitBuf >>>= len;
      bitCnt -= len;
      return sym;
    }

    var finalBlock = false, i, k, j;
    while (!finalBlock) {
      finalBlock = readBits(1) === 1;
      var btype = readBits(2);

      if (btype === 0) {
        // bloco sem compressão: alinha na fronteira de byte e copia LEN bytes
        var drop = bitCnt & 7;
        if (drop) { bitBuf >>>= drop; bitCnt -= drop; }
        pos -= bitCnt >>> 3;
        bitBuf = 0;
        bitCnt = 0;
        if (pos + 4 > src.length) { throw new Error('Fluxo DEFLATE truncado.'); }
        var len = src[pos] | (src[pos + 1] << 8);
        var nlen = src[pos + 2] | (src[pos + 3] << 8);
        if (((len ^ nlen) & 0xffff) !== 0xffff) {
          throw new Error('Bloco DEFLATE inválido (LEN/NLEN).');
        }
        pos += 4;
        if (pos + len > src.length) { throw new Error('Fluxo DEFLATE truncado.'); }
        ensure(len);
        out.set(src.subarray(pos, pos + len), outLen);
        outLen += len;
        pos += len;
        continue;
      }

      if (btype !== 1 && btype !== 2) {
        throw new Error('Método DEFLATE inválido.');
      }

      var litTable, distTable;
      if (btype === 1) {
        var fixed = getFixedTrees();
        litTable = fixed.lit;
        distTable = fixed.dist;
      } else {
        var hlit = readBits(5) + 257;
        var hdist = readBits(5) + 1;
        var hclen = readBits(4) + 4;
        if (hlit > 286 || hdist > 32) {
          throw new Error('Bloco DEFLATE inválido (cabeçalho).');
        }
        var order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2,
          14, 1, 15];
        var codeLengths = new Uint8Array(19);
        for (i = 0; i < hclen; i++) { codeLengths[order[i]] = readBits(3); }
        var codeTable = buildHuffmanTable(codeLengths);
        var lengths = new Uint8Array(hlit + hdist);
        i = 0;
        while (i < lengths.length) {
          var sym = decode(codeTable);
          if (sym < 16) {
            lengths[i++] = sym;
          } else {
            var repeat, value = 0;
            if (sym === 16) {
              if (i === 0) { throw new Error('Bloco DEFLATE inválido (repetição).'); }
              value = lengths[i - 1];
              repeat = 3 + readBits(2);
            } else if (sym === 17) {
              repeat = 3 + readBits(3);
            } else if (sym === 18) {
              repeat = 11 + readBits(7);
            } else {
              throw new Error('Bloco DEFLATE inválido (comprimento).');
            }
            if (i + repeat > lengths.length) {
              throw new Error('Bloco DEFLATE inválido (repetição).');
            }
            for (k = 0; k < repeat; k++) { lengths[i++] = value; }
          }
        }
        litTable = buildHuffmanTable(lengths.subarray(0, hlit));
        distTable = buildHuffmanTable(lengths.subarray(hlit));
      }

      while (true) {
        var symbol = decode(litTable);
        if (symbol < 256) {
          ensure(1);
          out[outLen++] = symbol;
        } else if (symbol === 256) {
          break;
        } else if (symbol <= 285) {
          var li = symbol - 257;
          var copyLen = LENGTH_BASE[li];
          if (LENGTH_EXTRA[li]) { copyLen += readBits(LENGTH_EXTRA[li]); }
          var dsym = decode(distTable);
          if (dsym > 29) { throw new Error('Bloco DEFLATE inválido (distância).'); }
          var dist = DIST_BASE[dsym];
          if (DIST_EXTRA[dsym]) { dist += readBits(DIST_EXTRA[dsym]); }
          if (dist > outLen) { throw new Error('Bloco DEFLATE inválido (distância).'); }
          ensure(copyLen);
          for (j = 0; j < copyLen; j++) {
            out[outLen] = out[outLen - dist];
            outLen++;
          }
        } else {
          throw new Error('Bloco DEFLATE inválido (símbolo).');
        }
      }
    }

    return out.subarray(0, outLen);
  }

  /** Normaliza um caminho interno de pacote OPC/ZIP. */
  function normalizePartPath(path) {
    var parts = String(path == null ? '' : path).replace(/\\/g, '/').split('/');
    var out = [], i;
    for (i = 0; i < parts.length; i++) {
      if (!parts[i] || parts[i] === '.') { continue; }
      if (parts[i] === '..') { out.pop(); } else { out.push(parts[i]); }
    }
    return out.join('/');
  }

  /**
   * Lê o diretório central de um ZIP (EOCD + entradas). Devolve o mapa de
   * entradas (chave em minúsculas), a lista original e as views do buffer.
   */
  function readZipEntries(input) {
    var buf = asArrayBuffer(input);
    if (!buf || !buf.byteLength) { throw new Error('Arquivo vazio.'); }
    if (buf.byteLength < 22) {
      throw new Error('Arquivo 3MF inválido (ZIP sem diretório central).');
    }
    var bytes = new Uint8Array(buf);
    var view = new DataView(buf);
    var eocd = -1;
    var minPos = Math.max(0, buf.byteLength - 22 - 65535);
    var i, n, p;
    for (i = buf.byteLength - 22; i >= minPos; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        if (i + 22 + view.getUint16(i + 20, true) <= buf.byteLength) {
          eocd = i;
          break;
        }
      }
    }
    if (eocd < 0) {
      throw new Error('Arquivo 3MF inválido (ZIP sem diretório central).');
    }

    var count = view.getUint16(eocd + 10, true);
    var cdSize = view.getUint32(eocd + 12, true);
    var cdOffset = view.getUint32(eocd + 16, true);
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      throw new Error('Arquivo 3MF ZIP64 não suportado.');
    }
    if (cdOffset + cdSize > buf.byteLength) {
      throw new Error('Arquivo 3MF inválido (diretório central fora do arquivo).');
    }

    var entries = {};
    var list = [];
    p = cdOffset;
    for (n = 0; n < count; n++) {
      if (p + 46 > buf.byteLength || view.getUint32(p, true) !== 0x02014b50) {
        throw new Error('Arquivo 3MF inválido (diretório central).');
      }
      var flags = view.getUint16(p + 8, true);
      var method = view.getUint16(p + 10, true);
      var compSize = view.getUint32(p + 20, true);
      var uncompSize = view.getUint32(p + 24, true);
      var nameLen = view.getUint16(p + 28, true);
      var extraLen = view.getUint16(p + 30, true);
      var commentLen = view.getUint16(p + 32, true);
      var localOffset = view.getUint32(p + 42, true);
      if (p + 46 + nameLen + extraLen + commentLen > buf.byteLength) {
        throw new Error('Arquivo 3MF inválido (entrada truncada).');
      }
      var rawName = decodeBytes(bytes.subarray(p + 46, p + 46 + nameLen));
      var name = normalizePartPath(rawName);
      var entry = {
        name: name,
        key: name.toLowerCase(),
        flags: flags,
        method: method,
        compSize: compSize,
        uncompSize: uncompSize,
        localOffset: localOffset
      };
      if (name) {
        entries[entry.key] = entry;
        list.push(entry);
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return { entries: entries, list: list, bytes: bytes, view: view };
  }

  /** Extrai e descomprime uma entrada ZIP (stored ou deflate). */
  function readZipEntry(zip, entry) {
    if (entry.flags & 1) {
      throw new Error('Arquivo 3MF protegido por senha não é suportado.');
    }
    var p = entry.localOffset;
    if (p + 30 > zip.bytes.length || zip.view.getUint32(p, true) !== 0x04034b50) {
      throw new Error('Arquivo 3MF inválido (cabeçalho local).');
    }
    var nameLen = zip.view.getUint16(p + 26, true);
    var extraLen = zip.view.getUint16(p + 28, true);
    var start = p + 30 + nameLen + extraLen;
    var end = start + entry.compSize;
    if (end > zip.bytes.length) {
      throw new Error('Arquivo 3MF inválido (dados truncados).');
    }
    var data = zip.bytes.subarray(start, end);
    if (entry.method === 0) { return data; }
    if (entry.method === 8) { return inflateRaw(data, entry.uncompSize); }
    throw new Error('Compressão ZIP não suportada no arquivo 3MF.');
  }

  function findZipEntry(zip, path) {
    return zip.entries[normalizePartPath(path).toLowerCase()] || null;
  }

  /** Localiza o part 3D do pacote via `_rels/.rels` (ou `3D/3dmodel.model`). */
  function find3MFModelPart(zip) {
    var rels = findZipEntry(zip, '_rels/.rels');
    if (rels) {
      var relText = decodeBytes(readZipEntry(zip, rels));
      var relRe = /<Relationship\b[^>]*>/gi;
      var m, i;
      while ((m = relRe.exec(relText))) {
        var attrs = parseAttrs(m[0]);
        if (attrs.target && /3dmodel/i.test(attrs.type || '')) {
          var target = attrs.target;
          try { target = decodeURIComponent(target); } catch (e) { /* mantém */ }
          var found = findZipEntry(zip, target);
          if (found) { return found; }
        }
      }
    }
    var preferred = findZipEntry(zip, '3D/3dmodel.model');
    if (preferred) { return preferred; }
    for (i = 0; i < zip.list.length; i++) {
      if (/\.model$/i.test(zip.list[i].name)) { return zip.list[i]; }
    }
    return null;
  }

  var UNIT_FACTORS = {
    micron: 0.001,
    millimeter: 1,
    centimeter: 10,
    inch: 25.4,
    foot: 304.8,
    meter: 1000
  };

  /** Decodifica as entidades XML usuais (numéricas e nomeadas). */
  function decodeXmlEntities(text) {
    return String(text == null ? '' : text).replace(
      /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
      function (all, body) {
        var lower = body.toLowerCase();
        if (lower === 'amp') { return '&'; }
        if (lower === 'lt') { return '<'; }
        if (lower === 'gt') { return '>'; }
        if (lower === 'quot') { return '"'; }
        if (lower === 'apos') { return '\''; }
        var code = lower.charAt(0) === '#' && lower.charAt(1) === 'x'
          ? parseInt(lower.slice(2), 16)
          : parseInt(lower.slice(1), 10);
        if (!isFinite(code) || code < 0 || code > 0x10ffff) { return all; }
        if (code <= 0xffff) { return String.fromCharCode(code); }
        code -= 0x10000;
        return String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
      });
  }

  /** Atributos de uma tag XML → mapa com nomes locais em minúsculas. */
  function parseAttrs(text) {
    var attrs = {};
    var re = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    var m;
    while ((m = re.exec(String(text || '')))) {
      var name = m[1].toLowerCase();
      var colon = name.indexOf(':');
      if (colon >= 0) { name = name.slice(colon + 1); }
      attrs[name] = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3]);
    }
    return attrs;
  }

  function localTagName(name) {
    var s = String(name || '');
    var colon = s.indexOf(':');
    return (colon >= 0 ? s.slice(colon + 1) : s).toLowerCase();
  }

  /** Converte índice de atributo 3MF (pindex/p1/p2/p3) em inteiro >= 0. */
  function parse3MFIndex(value) {
    if (value === undefined || value === null || value === '') { return null; }
    var n = parseInt(value, 10);
    return (isFinite(n) && n >= 0) ? n : null;
  }

  /**
   * Cor 3MF (`#RRGGBB` ou `#RRGGBBAA`, sRGB) → `#rrggbb` minúsculo, ou null.
   * O canal alfa é ignorado (os materiais do editor são opacos).
   */
  function normalize3MFColor(value) {
    var s = String(value == null ? '' : value).trim();
    if (s.charAt(0) === '#') { s = s.slice(1); }
    if (/^[0-9a-fA-F]{8}$/.test(s)) { s = s.slice(0, 6); }
    if (!/^[0-9a-fA-F]{6}$/.test(s)) { return null; }
    return '#' + s.toLowerCase();
  }

  /**
   * Resolve a cor do material de um triângulo 3MF: propriedade do triângulo
   * (`pid`/`p1`/`p2`/`p3`) com herança do objeto (`pid`/`pindex`).
   * @returns {string|null} cor `#rrggbb` ou null quando não há material
   */
  function resolve3MFTriangleColor(doc, obj, triangleIndex) {
    var props = obj.mesh.triangleProps && obj.mesh.triangleProps[triangleIndex];
    var groupId = (props && props.pid) || obj.pid;
    var group = (groupId && doc.materials) ? doc.materials[groupId] : null;
    if (!group || !group.length) { return null; }

    var index = null;
    if (props) {
      if (props.p1 !== null) { index = props.p1; }
      else if (props.p2 !== null) { index = props.p2; }
      else if (props.p3 !== null) { index = props.p3; }
    }
    if (index === null && !(props && props.pid)) { index = obj.pindex; }
    if (index === null) { index = 0; }

    var base = group[index];
    return base ? (base.color || null) : null;
  }

  /** Transform 3MF ("m00 m01 m02 m10 ... m32") → vetor de 12 números. */
  function parse3MFTransform(text) {
    if (text === undefined || text === null || String(text).trim() === '') {
      return IDENTITY_MATRIX;
    }
    var parts = String(text).trim().split(/\s+/);
    if (parts.length !== 12) {
      throw new Error('Transformação 3MF inválida.');
    }
    var out = new Array(12), i, n;
    for (i = 0; i < 12; i++) {
      n = Number(parts[i]);
      if (!isFinite(n)) { throw new Error('Transformação 3MF inválida.'); }
      out[i] = n;
    }
    return out;
  }

  /**
   * Produto A·B de matrizes afins 3MF (linha × coluna, vetor linha).
   * Ponto transformado por A e depois por B equivale a A·B: p' = p·(A·B).
   */
  function multiplyMatrices(a, b) {
    var c = new Array(12), i, j;
    for (i = 0; i < 3; i++) {
      for (j = 0; j < 3; j++) {
        c[i * 3 + j] = a[i * 3] * b[j]
          + a[i * 3 + 1] * b[3 + j]
          + a[i * 3 + 2] * b[6 + j];
      }
    }
    for (j = 0; j < 3; j++) {
      c[9 + j] = a[9] * b[j]
        + a[10] * b[3 + j]
        + a[11] * b[6 + j]
        + b[9 + j];
    }
    return c;
  }

  /**
   * Percorre o XML do modelo núcleo 3MF com um tokenizador simples (forward
   * only, sem DOMParser) e coleta recursos, componentes e itens de build.
   */
  function parse3MFDocument(xml) {
    var source = String(xml == null ? '' : xml).replace(/^\uFEFF/, '');
    var objects = {};
    var materials = {};
    var build = [];
    var modelUnit = 'millimeter';
    var sawModel = false;
    var current = null;
    var currentMaterialGroup = null;
    var inMesh = false;
    var inComponents = false;
    var inBuild = false;
    var tokenRe = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE\b[^>]*>|<\/\s*([A-Za-z_][\w:.-]*)\s*>|<\s*([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
    var m;

    while ((m = tokenRe.exec(source))) {
      if (m[1]) {
        var close = localTagName(m[1]);
        if (close === 'mesh') { inMesh = false; }
        else if (close === 'components') { inComponents = false; }
        else if (close === 'build') { inBuild = false; }
        else if (close === 'basematerials') { currentMaterialGroup = null; }
        else if (close === 'object') {
          current = null;
          inMesh = false;
          inComponents = false;
        }
        continue;
      }
      if (!m[2]) { continue; }

      var tag = localTagName(m[2]);
      var attrs = parseAttrs(m[3] || '');
      var selfClose = m[4] === '/';

      if (tag === 'model') {
        sawModel = true;
        var unit = String(attrs.unit || 'millimeter').toLowerCase();
        modelUnit = UNIT_FACTORS[unit] ? unit : 'millimeter';
      } else if (tag === 'basematerials') {
        if (attrs.id !== undefined && attrs.id !== '') {
          currentMaterialGroup = String(attrs.id);
          materials[currentMaterialGroup] = [];
        }
        if (selfClose) { currentMaterialGroup = null; }
      } else if (tag === 'base') {
        if (currentMaterialGroup && materials[currentMaterialGroup]) {
          materials[currentMaterialGroup].push({
            name: attrs.name || '',
            color: normalize3MFColor(attrs.displaycolor)
          });
        }
      } else if (tag === 'object') {
        if (attrs.id !== undefined && attrs.id !== '') {
          var id = String(attrs.id);
          current = {
            id: id,
            name: attrs.name || '',
            type: attrs.type || 'model',
            pid: (attrs.pid !== undefined && attrs.pid !== '') ? String(attrs.pid) : null,
            pindex: parse3MFIndex(attrs.pindex),
            mesh: { vertices: [], triangles: [], triangleProps: [] },
            components: []
          };
          objects[id] = current;
          if (selfClose) { current = null; }
        } else {
          current = null;
        }
      } else if (tag === 'mesh') {
        if (current) {
          inMesh = true;
          if (selfClose) { inMesh = false; }
        }
      } else if (tag === 'vertex') {
        if (current && inMesh) {
          var vx = parseFloat(attrs.x);
          var vy = parseFloat(attrs.y);
          var vz = parseFloat(attrs.z);
          if (isFinite(vx) && isFinite(vy) && isFinite(vz)) {
            current.mesh.vertices.push([vx, vy, vz]);
          }
        }
      } else if (tag === 'triangle') {
        if (current && inMesh) {
          var t1 = parseInt(attrs.v1, 10);
          var t2 = parseInt(attrs.v2, 10);
          var t3 = parseInt(attrs.v3, 10);
          if (t1 >= 0 && t2 >= 0 && t3 >= 0) {
            current.mesh.triangles.push([t1, t2, t3]);
            current.mesh.triangleProps.push({
              pid: (attrs.pid !== undefined && attrs.pid !== '') ? String(attrs.pid) : null,
              p1: parse3MFIndex(attrs.p1),
              p2: parse3MFIndex(attrs.p2),
              p3: parse3MFIndex(attrs.p3)
            });
          }
        }
      } else if (tag === 'components') {
        if (current) {
          inComponents = true;
          if (selfClose) { inComponents = false; }
        }
      } else if (tag === 'component') {
        if (current && inComponents && attrs.objectid !== undefined
            && attrs.objectid !== '') {
          current.components.push({
            objectid: String(attrs.objectid),
            transform: parse3MFTransform(attrs.transform)
          });
        }
      } else if (tag === 'build') {
        inBuild = true;
        if (selfClose) { inBuild = false; }
      } else if (tag === 'item') {
        if (inBuild && attrs.objectid !== undefined && attrs.objectid !== '') {
          build.push({
            objectid: String(attrs.objectid),
            transform: parse3MFTransform(attrs.transform)
          });
        }
      }
    }

    if (!sawModel) {
      throw new Error('Arquivo 3MF inválido (XML sem elemento model).');
    }
    return { objects: objects, materials: materials, build: build, unit: modelUnit };
  }

  /** Determinante da parte 3x3 de uma matriz afim 3MF. */
  function determinant3(m) {
    return m[0] * (m[4] * m[8] - m[5] * m[7])
      - m[1] * (m[3] * m[8] - m[5] * m[6])
      + m[2] * (m[3] * m[7] - m[4] * m[6]);
  }

  /** Normaliza a entrada 3MF (ArrayBuffer/view/string binária) em ArrayBuffer. */
  function normalize3MFInput(buffer) {
    if (typeof buffer === 'string') {
      if (!buffer.length) { throw new Error('Arquivo vazio.'); }
      var bytes = new Uint8Array(buffer.length), i;
      for (i = 0; i < buffer.length; i++) {
        bytes[i] = buffer.charCodeAt(i) & 0xff;
      }
      return bytes.buffer;
    }
    return asArrayBuffer(buffer);
  }

  /** Gera um STL binário a partir das posições/normais extraídas do 3MF. */
  function encode3MFToSTLBuffer(positions, normals, triangleCount, headerName) {
    var buffer = new ArrayBuffer(84 + triangleCount * 50);
    var view = new DataView(buffer);
    var header = String(headerName || '3Dweb 3MF converted to STL').slice(0, 79);
    var i, t, f, v, offset, base;

    for (i = 0; i < header.length; i++) {
      view.setUint8(i, header.charCodeAt(i) & 0x7f);
    }
    view.setUint32(80, triangleCount, true);
    offset = 84;
    for (t = 0; t < triangleCount; t++) {
      base = t * 9;
      for (f = 0; f < 3; f++) {
        view.setFloat32(offset, normals[base + f], true);
        offset += 4;
      }
      for (v = 0; v < 3; v++) {
        for (f = 0; f < 3; f++) {
          view.setFloat32(offset, positions[base + v * 3 + f], true);
          offset += 4;
        }
      }
      view.setUint16(offset, 0, true);
      offset += 2;
    }
    return buffer;
  }

  /**
   * Extrai as malhas 3MF e converte cada item de build para STL binário.
   * O resultado mantém a malha fundida (`stl`/`triangleCount`) para
   * compatibilidade e traz `models`, com uma entrada por item de build
   * (nome, STL, triângulos e cor do material resolvida).
   */
  function convert3MFBuffer(buffer, fallbackName) {
    var zip = readZipEntries(buffer);
    var entry = find3MFModelPart(zip);
    if (!entry) {
      throw new Error('Arquivo 3MF sem modelo 3D (3D/3dmodel.model).');
    }
    var xml = decodeBytes(readZipEntry(zip, entry));
    var doc = parse3MFDocument(xml);
    if (!doc.build.length) {
      throw new Error('Arquivo 3MF sem itens de build.');
    }

    var unitScale = UNIT_FACTORS[doc.unit] || 1;
    var positions = [];
    var normals = [];
    var placed = {};
    var models = [];
    var collector = null;
    var tmp = [0, 0, 0];

    function walk(objectId, world, stack, depth) {
      if (depth > 64) {
        throw new Error('Arquivo 3MF com componentes aninhados demais.');
      }
      if (stack[objectId]) {
        throw new Error('Arquivo 3MF com componentes cíclicos.');
      }
      var obj = doc.objects[objectId];
      if (!obj) {
        throw new Error('Arquivo 3MF referencia objeto inexistente: '
          + objectId + '.');
      }
      stack[objectId] = true;
      try {
        if (obj.mesh.triangles.length) {
          var worldVerts = new Array(obj.mesh.vertices.length);
          var flip = determinant3(world) < 0;
          var vi, ti;
          for (vi = 0; vi < obj.mesh.vertices.length; vi++) {
            var v = obj.mesh.vertices[vi];
            var x = (v[0] * world[0] + v[1] * world[3]
              + v[2] * world[6] + world[9]) * unitScale;
            var y = (v[0] * world[1] + v[1] * world[4]
              + v[2] * world[7] + world[10]) * unitScale;
            var z = (v[0] * world[2] + v[1] * world[5]
              + v[2] * world[8] + world[11]) * unitScale;
            // 3MF é Z-up; o editor (Three.js) é Y-up: (x, y, z) → (x, z, -y)
            worldVerts[vi] = [x, z, -y];
          }

          var before = collector.positions.length;
          for (ti = 0; ti < obj.mesh.triangles.length; ti++) {
            var f = obj.mesh.triangles[ti];
            var ia = f[0], ib = f[1], ic = f[2];
            if (flip) { var swap = ib; ib = ic; ic = swap; }
            if (ia >= worldVerts.length || ib >= worldVerts.length
                || ic >= worldVerts.length) {
              continue;
            }
            if (ia === ib || ib === ic || ia === ic) { continue; }
            var a = worldVerts[ia];
            var b = worldVerts[ib];
            var c = worldVerts[ic];
            collector.positions.push(a[0], a[1], a[2], b[0], b[1], b[2],
              c[0], c[1], c[2]);
            faceNormal(a, b, c, tmp);
            collector.normals.push(tmp[0], tmp[1], tmp[2], tmp[0], tmp[1],
              tmp[2], tmp[0], tmp[1], tmp[2]);
            collector.colors.push(resolve3MFTriangleColor(doc, obj, ti));
          }
          if (collector.positions.length > before) { placed[objectId] = true; }
        }

        var ci;
        for (ci = 0; ci < obj.components.length; ci++) {
          var comp = obj.components[ci];
          walk(comp.objectid,
            multiplyMatrices(comp.transform, world), stack, depth + 1);
        }
      } finally {
        stack[objectId] = false;
      }
    }

    var i, j;
    for (i = 0; i < doc.build.length; i++) {
      var item = doc.build[i];
      collector = { positions: [], normals: [], colors: [] };
      walk(item.objectid, item.transform, {}, 0);
      if (!collector.positions.length) { continue; }

      var root = doc.objects[item.objectid];
      var modelName = (root && root.name) ? root.name : fallbackName;
      var modelColor = null;
      for (j = 0; j < collector.colors.length; j++) {
        if (collector.colors[j]) { modelColor = collector.colors[j]; break; }
      }
      var modelTriangles = Math.floor(collector.positions.length / 9);
      models.push({
        name: sanitizeName(modelName, fallbackName),
        stl: encode3MFToSTLBuffer(collector.positions, collector.normals,
          modelTriangles, '3Dweb 3MF object'),
        triangleCount: modelTriangles,
        color: modelColor
      });

      for (j = 0; j < collector.positions.length; j++) {
        positions.push(collector.positions[j]);
      }
      for (j = 0; j < collector.normals.length; j++) {
        normals.push(collector.normals[j]);
      }
    }

    if (!positions.length) {
      throw new Error('Arquivo 3MF sem malhas triangulares.');
    }

    var name = fallbackName;
    if (doc.build.length === 1) {
      var singleRoot = doc.objects[doc.build[0].objectid];
      if (singleRoot && singleRoot.name) { name = singleRoot.name; }
    }
    var objectCount = Object.keys(placed).length || 1;
    var triangleCount = Math.floor(positions.length / 9);
    return {
      name: sanitizeName(name, fallbackName),
      stl: encode3MFToSTLBuffer(positions, normals, triangleCount,
        '3Dweb 3MF converted to STL'),
      triangleCount: triangleCount,
      format: '3mf',
      objectCount: objectCount,
      models: models
    };
  }

  /** Carrega um STL convertido de 3MF no pipeline de visualização (STLIO). */
  function parseConverted3MF(converted) {
    var STLIO = Dweb.STLIO;
    if (!STLIO || typeof STLIO.parse !== 'function') {
      throw new Error('Conversor STL indisponível para importar 3MF.');
    }
    var result = STLIO.parse(converted.stl, converted.name);
    result.name = converted.name;
    result.format = '3mf';
    result.objectCount = converted.objectCount;
    result.geometry.userData.source = '3mf';

    if (converted.models && converted.models.length) {
      result.models = converted.models.map(function (model) {
        var parsed = STLIO.parse(model.stl, model.name);
        parsed.name = model.name;
        parsed.format = '3mf';
        parsed.objectCount = 1;
        parsed.color = model.color || null;
        parsed.geometry.userData.source = '3mf';
        return parsed;
      });
    }
    return result;
  }

  function parse3MFBuffer(buffer, fallbackName) {
    return parseConverted3MF(convert3MFBuffer(buffer, fallbackName));
  }

  /* ------------------------------------------------------------------ */
  /* 3MF — gravação (ZIP stored + XML núcleo com basematerials)          */
  /* ------------------------------------------------------------------ */

  var crcTable = null;

  function getCrcTable() {
    if (crcTable) { return crcTable; }
    crcTable = new Uint32Array(256);
    var c, i, k;
    for (i = 0; i < 256; i++) {
      c = i;
      for (k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      crcTable[i] = c >>> 0;
    }
    return crcTable;
  }

  function crc32(bytes) {
    var table = getCrcTable();
    var crc = 0xffffffff, i;
    for (i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 0xff];
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function encodeUtf8(text) {
    var str = String(text == null ? '' : text);
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str);
    }
    var out = [], i, c, c2, cp;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        c2 = str.charCodeAt(++i);
        cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f),
          0x80 | (c & 0x3f));
      }
    }
    return new Uint8Array(out);
  }

  /** Empacota entradas `{name, data}` num ZIP OPC válido (método stored). */
  function buildStoredZip(entries) {
    var prepared = [], localTotal = 0, centralTotal = 0, i;
    var now = new Date();
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5)
      | Math.floor(now.getSeconds() / 2);
    var dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9)
      | ((now.getMonth() + 1) << 5) | now.getDate();

    for (i = 0; i < entries.length; i++) {
      var entry = entries[i];
      var nameBytes = encodeUtf8(entry.name);
      var data = (entry.data instanceof Uint8Array)
        ? entry.data : encodeUtf8(entry.data);
      var item = {
        nameBytes: nameBytes,
        data: data,
        crc: crc32(data),
        localOffset: localTotal
      };
      prepared.push(item);
      localTotal += 30 + nameBytes.length + data.length;
      centralTotal += 46 + nameBytes.length;
    }
    if (prepared.length > 0xffff || localTotal > 0xffffffff
        || centralTotal > 0xffffffff) {
      throw new Error('Arquivo 3MF grande demais para o pacote ZIP.');
    }

    var out = new Uint8Array(localTotal + centralTotal + 22);
    var view = new DataView(out.buffer);
    var offset = 0, j, p;

    for (i = 0; i < prepared.length; i++) {
      p = prepared[i];
      offset = p.localOffset;
      view.setUint32(offset, 0x04034b50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 0x0800, true);
      view.setUint16(offset + 8, 0, true);
      view.setUint16(offset + 10, dosTime, true);
      view.setUint16(offset + 12, dosDate, true);
      view.setUint32(offset + 14, p.crc, true);
      view.setUint32(offset + 18, p.data.length, true);
      view.setUint32(offset + 22, p.data.length, true);
      view.setUint16(offset + 26, p.nameBytes.length, true);
      view.setUint16(offset + 28, 0, true);
      out.set(p.nameBytes, offset + 30);
      out.set(p.data, offset + 30 + p.nameBytes.length);
    }

    var cdOffset = localTotal;
    offset = cdOffset;
    for (i = 0; i < prepared.length; i++) {
      p = prepared[i];
      view.setUint32(offset, 0x02014b50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 20, true);
      view.setUint16(offset + 8, 0x0800, true);
      view.setUint16(offset + 10, 0, true);
      view.setUint16(offset + 12, dosTime, true);
      view.setUint16(offset + 14, dosDate, true);
      view.setUint32(offset + 16, p.crc, true);
      view.setUint32(offset + 20, p.data.length, true);
      view.setUint32(offset + 24, p.data.length, true);
      view.setUint16(offset + 28, p.nameBytes.length, true);
      view.setUint16(offset + 30, 0, true);
      view.setUint16(offset + 32, 0, true);
      view.setUint16(offset + 34, 0, true);
      view.setUint16(offset + 36, 0, true);
      view.setUint32(offset + 38, 0, true);
      view.setUint32(offset + 42, p.localOffset, true);
      for (j = 0; j < p.nameBytes.length; j++) {
        out[offset + 46 + j] = p.nameBytes[j];
      }
      offset += 46 + p.nameBytes.length;
    }

    view.setUint32(offset, 0x06054b50, true);
    view.setUint16(offset + 4, 0, true);
    view.setUint16(offset + 6, 0, true);
    view.setUint16(offset + 8, prepared.length, true);
    view.setUint16(offset + 10, prepared.length, true);
    view.setUint32(offset + 12, centralTotal, true);
    view.setUint32(offset + 16, cdOffset, true);
    view.setUint16(offset + 20, 0, true);
    return out.buffer;
  }

  function escapeXml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/'/g, '&apos;');
  }

  /** Número 3MF com até 6 casas decimais, sem zeros/ruído desnecessários. */
  function format3MFNumber(value) {
    if (!isFinite(value) || Math.abs(value) < 1e-7) { return '0'; }
    var s = value.toFixed(6).replace(/\.?0+$/, '');
    return (s === '' || s === '-0') ? '0' : s;
  }

  function to3MFDisplayColor(color) {
    var norm = normalize3MFColor(color) || '#b7c2d2';
    return '#' + norm.slice(1).toUpperCase() + 'FF';
  }

  function resolveSolid3MFColor(solid) {
    if (solid && solid.color) {
      var c = normalize3MFColor(solid.color);
      if (c) { return c; }
    }
    var mat = solid && solid.mesh && solid.mesh.material;
    if (mat && mat.color && mat.color.getHexString) {
      var h = normalize3MFColor(mat.color.getHexString());
      if (h) { return h; }
    }
    return '#b7c2d2';
  }

  function materialLabelFor(solid, color) {
    var mats = Dweb.Materials;
    if (solid && solid.materialId && mats && mats.get) {
      var m = mats.get(solid.materialId);
      if (m) { return m.name; }
    }
    if (mats && mats.findByColor) {
      var byColor = mats.findByColor(color);
      if (byColor) { return byColor.name; }
    }
    return 'Personalizado';
  }

  /**
   * Extrai vértices/triângulos de um sólido já no mundo, convertidos para o
   * eixo Z-up do 3MF: editor (x, y, z) → 3MF (x, -z, y). Deduplica vértices
   * pela posição arredondada (a malha exportada fica indexada).
   */
  function extract3MFMesh(solid) {
    var mesh = solid && solid.mesh;
    if (!mesh || !mesh.geometry) {
      throw new Error('Sólido sem malha para exportar.');
    }
    mesh.updateMatrixWorld(true);
    var geom = mesh.geometry;
    var pos = geom.attributes && geom.attributes.position;
    if (!pos) { throw new Error('Malha sem atributo de posição.'); }
    var index = geom.index;
    var matrix = mesh.matrixWorld;
    var e = (matrix && matrix.elements) ? matrix.elements : null;
    var count = index ? index.count : pos.count;
    var triCount = Math.floor(count / 3);
    var vertices = [], triangles = [], map = {};

    function vertexIndex(corner) {
      var vi = index ? index.getX(corner) : corner;
      var x = pos.getX(vi), y = pos.getY(vi), z = pos.getZ(vi);
      var wx, wy, wz;
      if (e) {
        wx = e[0] * x + e[4] * y + e[8] * z + e[12];
        wy = e[1] * x + e[5] * y + e[9] * z + e[13];
        wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      } else {
        wx = x; wy = y; wz = z;
      }
      var sx = format3MFNumber(wx);
      var sy = format3MFNumber(-wz);
      var sz = format3MFNumber(wy);
      var key = sx + ',' + sy + ',' + sz;
      if (map[key] !== undefined) { return map[key]; }
      var at = vertices.length;
      map[key] = at;
      vertices.push({ x: sx, y: sy, z: sz });
      return at;
    }

    var t;
    for (t = 0; t < triCount; t++) {
      var i0 = vertexIndex(t * 3);
      var i1 = vertexIndex(t * 3 + 1);
      var i2 = vertexIndex(t * 3 + 2);
      if (i0 === i1 || i1 === i2 || i0 === i2) { continue; }
      triangles.push([i0, i1, i2]);
    }
    return { vertices: vertices, triangles: triangles };
  }

  /**
   * Gera um pacote 3MF (OPC/ZIP stored + modelo núcleo XML) com um objeto por
   * sólido e um `<basematerials>` com as cores/nomes dos materiais. Cada
   * sólido recebe `pid="1" pindex="<índice>"`.
   * @param {Array<{name:string, mesh:THREE.Mesh, color?:string,
   *                materialId?:string}>} solids
   * @param {{title?:string}|string} [options]
   * @returns {ArrayBuffer}
   */
  function to3MFBuffer(solids, options) {
    var list = Array.isArray(solids) ? solids : [];
    if (!list.length) {
      throw new Error('Nenhum sólido para exportar.');
    }
    var opts = (typeof options === 'string') ? { title: options } : (options || {});
    var materials = [], materialIndex = {};
    var objects = [], i;

    for (i = 0; i < list.length; i++) {
      var solid = list[i] || {};
      var mesh = extract3MFMesh(solid);
      if (!mesh.triangles.length) { continue; }

      var color = resolveSolid3MFColor(solid);
      var label = materialLabelFor(solid, color);
      var mi = materialIndex[color];
      if (mi === undefined) {
        mi = materials.length;
        materialIndex[color] = mi;
        materials.push({ color: color, name: label });
      } else if (materials[mi].name === 'Personalizado'
          && label !== 'Personalizado') {
        materials[mi].name = label;
      }

      objects.push({
        name: sanitizeName(solid.name, 'Solido'),
        materialIndex: mi,
        mesh: mesh
      });
    }

    if (!objects.length) {
      throw new Error('Nenhum sólido com triângulos para exportar.');
    }

    var coreNs = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';
    var lines = [];
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push('<model unit="millimeter" xml:lang="en-US" xmlns="' + coreNs + '">');
    lines.push('  <metadata name="Application">3Dweb'
      + (Dweb.VERSION ? ' ' + escapeXml(Dweb.VERSION) : '') + '</metadata>');
    if (opts.title) {
      lines.push('  <metadata name="Title">' + escapeXml(opts.title) + '</metadata>');
    }
    lines.push('  <resources>');
    lines.push('    <basematerials id="1">');
    materials.forEach(function (material) {
      lines.push('      <base name="' + escapeXml(material.name)
        + '" displaycolor="' + to3MFDisplayColor(material.color) + '"/>');
    });
    lines.push('    </basematerials>');

    objects.forEach(function (object, index) {
      var id = index + 2;
      lines.push('    <object id="' + id + '" type="model" name="'
        + escapeXml(object.name) + '" pid="1" pindex="'
        + object.materialIndex + '">');
      lines.push('      <mesh>');
      lines.push('        <vertices>');
      object.mesh.vertices.forEach(function (v) {
        lines.push('          <vertex x="' + v.x + '" y="' + v.y
          + '" z="' + v.z + '"/>');
      });
      lines.push('        </vertices>');
      lines.push('        <triangles>');
      object.mesh.triangles.forEach(function (tri) {
        lines.push('          <triangle v1="' + tri[0] + '" v2="' + tri[1]
          + '" v3="' + tri[2] + '"/>');
      });
      lines.push('        </triangles>');
      lines.push('      </mesh>');
      lines.push('    </object>');
    });

    lines.push('  </resources>');
    lines.push('  <build>');
    objects.forEach(function (object, index) {
      lines.push('    <item objectid="' + (index + 2) + '"/>');
    });
    lines.push('  </build>');
    lines.push('</model>');

    var contentTypes = '<?xml version="1.0" encoding="UTF-8"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
      + '</Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Target="/3D/3dmodel.model" Id="rel0" '
      + 'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>'
      + '</Relationships>';

    return buildStoredZip([
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rels },
      { name: '3D/3dmodel.model', data: lines.join('\n') }
    ]);
  }

  /* ------------------------------------------------------------------ */
  /* 3DS writer (3D Studio R3/R4, binário por chunks)                   */
  /* ------------------------------------------------------------------ */

  var C3DS_MAIN = 0x4D4D;
  var C3DS_EDIT = 0x3D3D;
  var C3DS_VERSION = 0x0002;
  var C3DS_MASTER_SCALE = 0x0100;
  var C3DS_OBJECT = 0x4000;
  var C3DS_TRIMESH = 0x4100;
  var C3DS_VERTLIST = 0x4110;
  var C3DS_FACELIST = 0x4120;
  var C3DS_FACEMAT = 0x4130;
  var C3DS_TRMATRIX = 0x4160;
  var C3DS_MATERIAL = 0xAFFF;
  var C3DS_MAT_NAME = 0xA000;
  var C3DS_MAT_AMBIENT = 0xA010;
  var C3DS_MAT_DIFFUSE = 0xA020;
  var C3DS_MAT_SPECULAR = 0xA030;
  var C3DS_MAT_SHININESS = 0xA040;
  var C3DS_MAT_TRANSPARENCY = 0xA050;
  var C3DS_MAT_TWO_SIDE = 0xA081;
  var C3DS_MAT_SHADING = 0xA100;
  var C3DS_COLOR_F = 0x0010;
  var C3DS_PERCENT = 0x0030;
  var C3DS_LIGHT = 0x4600;
  var C3DS_SPOTLIGHT = 0x4610;
  var C3DS_LIGHT_MULTIPLIER = 0x465B;
  var C3DS_CAMERA = 0x4700;

  var FLOAT32_3DS = new DataView(new ArrayBuffer(4));

  /** Acumulador binário little-endian com chunks de tamanho par. */
  function ByteWriter3DS() {
    this.bytes = new Uint8Array(4096);
    this.length = 0;
  }

  ByteWriter3DS.prototype.reserve = function (extra) {
    if (this.length + extra <= this.bytes.length) { return; }
    var cap = this.bytes.length;
    while (cap < this.length + extra) { cap *= 2; }
    var next = new Uint8Array(cap);
    next.set(this.bytes.subarray(0, this.length));
    this.bytes = next;
  };

  ByteWriter3DS.prototype.u8 = function (value) {
    this.reserve(1);
    this.bytes[this.length++] = value & 0xff;
  };

  ByteWriter3DS.prototype.u16 = function (value) {
    var n = Number(value) & 0xffff;
    this.reserve(2);
    this.bytes[this.length++] = n & 0xff;
    this.bytes[this.length++] = (n >>> 8) & 0xff;
  };

  ByteWriter3DS.prototype.u32 = function (value) {
    var n = Number(value) >>> 0;
    this.reserve(4);
    this.bytes[this.length++] = n & 0xff;
    this.bytes[this.length++] = (n >>> 8) & 0xff;
    this.bytes[this.length++] = (n >>> 16) & 0xff;
    this.bytes[this.length++] = (n >>> 24) & 0xff;
  };

  ByteWriter3DS.prototype.f32 = function (value) {
    var n = Number(value);
    if (!isFinite(n)) { n = 0; }
    FLOAT32_3DS.setFloat32(0, n, true);
    this.reserve(4);
    this.bytes[this.length++] = FLOAT32_3DS.getUint8(0);
    this.bytes[this.length++] = FLOAT32_3DS.getUint8(1);
    this.bytes[this.length++] = FLOAT32_3DS.getUint8(2);
    this.bytes[this.length++] = FLOAT32_3DS.getUint8(3);
  };

  ByteWriter3DS.prototype.patchU32 = function (offset, value) {
    var n = Number(value) >>> 0;
    this.bytes[offset] = n & 0xff;
    this.bytes[offset + 1] = (n >>> 8) & 0xff;
    this.bytes[offset + 2] = (n >>> 16) & 0xff;
    this.bytes[offset + 3] = (n >>> 24) & 0xff;
  };

  ByteWriter3DS.prototype.toArrayBuffer = function () {
    return this.bytes.buffer.slice(0, this.length);
  };

  function begin3DSChunk(writer, id) {
    var start = writer.length;
    writer.u16(id);
    writer.u32(0);
    return start;
  }

  function end3DSChunk(writer, start) {
    if ((writer.length - start) % 2) { writer.u8(0); }
    writer.patchU32(start + 2, writer.length - start);
  }

  /** Texto ASCII imprimível (sem acentos) para cstrings do 3DS. */
  function ascii3DS(value) {
    var text = String(value == null ? '' : value);
    if (typeof text.normalize === 'function') {
      try { text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
      catch (e) { /* mantém */ }
    }
    return text.replace(/[^\x20-\x7e]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /** Nome ASCII, sem caracteres proibidos, como os demais nomes do app. */
  function sanitize3DSName(name, fallback) {
    var clean = ascii3DS(name);
    var back = ascii3DS(fallback) || 'Objeto';
    if (!clean) { clean = back; }
    clean = sanitizeName(clean, back);
    return clean || back;
  }

  /** Nome único (sem diferenciar caixa) dentro de um mapa de nomes usados. */
  function reserve3DSName(wanted, used) {
    var base = String(wanted || 'Objeto');
    if (!used[base.toLowerCase()]) {
      used[base.toLowerCase()] = base;
      return base;
    }
    var i = 2;
    while (used[(base + ' ' + i).toLowerCase()]) { i++; }
    var result = base + ' ' + i;
    used[result.toLowerCase()] = result;
    return result;
  }

  /** Cor `#rrggbb` → componentes float 0..1 para COLOR_F (0x0010). */
  function color3DS(value, fallback) {
    var norm = normalize3MFColor(value) || normalize3MFColor(fallback) || '#ffffff';
    return {
      hex: norm,
      r: parseInt(norm.slice(1, 3), 16) / 255,
      g: parseInt(norm.slice(3, 5), 16) / 255,
      b: parseInt(norm.slice(5, 7), 16) / 255
    };
  }

  function scale3DSColor(color, factor) {
    return {
      r: color.r * factor,
      g: color.g * factor,
      b: color.b * factor
    };
  }

  function vector3DS(value, fallback) {
    var src = value || {};
    var fb = fallback || {};
    return {
      x: isFinite(Number(src.x)) ? Number(src.x)
        : (isFinite(Number(fb.x)) ? Number(fb.x) : 0),
      y: isFinite(Number(src.y)) ? Number(src.y)
        : (isFinite(Number(fb.y)) ? Number(fb.y) : 0),
      z: isFinite(Number(src.z)) ? Number(src.z)
        : (isFinite(Number(fb.z)) ? Number(fb.z) : 0)
    };
  }

  /** Editor Y-up → 3DS Z-up: (x, y, z) → (x, -z, y). */
  function to3DSVector(v) {
    return { x: v.x, y: -v.z, z: v.y };
  }

  function write3DSAsciiZ(writer, text) {
    var s = String(text == null ? '' : text);
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      writer.u8(code >= 32 && code < 127 ? code : 63);
    }
    writer.u8(0);
  }

  /**
   * Extrai os triângulos do sólido já no mundo e convertidos para Z-up do 3DS.
   * A malha é indexada por posição arredondada e dividida em lotes que cabem
   * nos limites do formato (65535 vértices e 65535 faces por objeto).
   */
  function extract3DSBatches(solid) {
    var mesh = solid && solid.mesh;
    if (!mesh || !mesh.geometry) {
      throw new Error('Sólido sem malha para exportar.');
    }
    mesh.updateMatrixWorld(true);
    var geom = mesh.geometry;
    var pos = geom.attributes && geom.attributes.position;
    if (!pos) { throw new Error('Malha sem atributo de posição.'); }
    var index = geom.index;
    var matrix = mesh.matrixWorld;
    var e = (matrix && matrix.elements) ? matrix.elements : null;
    var count = index ? index.count : pos.count;
    var triCount = Math.floor(count / 3);
    var batches = [];
    var current = null;

    function newBatch() {
      current = { vertices: [], byKey: {}, triangles: [] };
      batches.push(current);
    }
    newBatch();

    function fillCorner(corner, out) {
      var vi = index ? index.getX(corner) : corner;
      var x = pos.getX(vi), y = pos.getY(vi), z = pos.getZ(vi);
      var wx, wy, wz;
      if (e) {
        wx = e[0] * x + e[4] * y + e[8] * z + e[12];
        wy = e[1] * x + e[5] * y + e[9] * z + e[13];
        wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      } else {
        wx = x; wy = y; wz = z;
      }
      // 3D Studio é Z-up: (x, -z, y); o parser faz o inverso (x, z, -y)
      out.x = wx;
      out.y = -wz;
      out.z = wy;
      out.key = format3MFNumber(out.x) + ',' + format3MFNumber(out.y)
        + ',' + format3MFNumber(out.z);
    }

    var c0 = { x: 0, y: 0, z: 0, key: '' };
    var c1 = { x: 0, y: 0, z: 0, key: '' };
    var c2 = { x: 0, y: 0, z: 0, key: '' };
    var t, i0, i1, i2, need;
    for (t = 0; t < triCount; t++) {
      fillCorner(t * 3, c0);
      fillCorner(t * 3 + 1, c1);
      fillCorner(t * 3 + 2, c2);
      if (c0.key === c1.key || c1.key === c2.key || c0.key === c2.key) { continue; }

      need = (current.byKey[c0.key] === undefined ? 1 : 0)
        + (current.byKey[c1.key] === undefined ? 1 : 0)
        + (current.byKey[c2.key] === undefined ? 1 : 0);
      if (current.triangles.length >= 0xffff
          || current.vertices.length + need > 0xffff) {
        newBatch();
      }

      i0 = current.byKey[c0.key];
      if (i0 === undefined) {
        i0 = current.vertices.length;
        current.byKey[c0.key] = i0;
        current.vertices.push([c0.x, c0.y, c0.z]);
      }
      i1 = current.byKey[c1.key];
      if (i1 === undefined) {
        i1 = current.vertices.length;
        current.byKey[c1.key] = i1;
        current.vertices.push([c1.x, c1.y, c1.z]);
      }
      i2 = current.byKey[c2.key];
      if (i2 === undefined) {
        i2 = current.vertices.length;
        current.byKey[c2.key] = i2;
        current.vertices.push([c2.x, c2.y, c2.z]);
      }
      current.triangles.push([i0, i1, i2]);
    }

    return batches.filter(function (batch) { return batch.triangles.length > 0; });
  }

  function resolve3DSFinish(solid, colorHex) {
    var mats = Dweb.Materials;
    var finish = null;
    if (mats && mats.finishOf && solid && solid.materialId) {
      finish = mats.finishOf(solid.materialId);
    }
    if (!finish && mats && mats.findByColor) {
      finish = mats.findByColor(colorHex);
    }
    if (!finish && mats && mats.CUSTOM_FINISH) { finish = mats.CUSTOM_FINISH; }
    if (!finish && mats && mats.finishOf) { finish = mats.finishOf('custom'); }
    return finish || { shininess: 24, specular: '#1f2429' };
  }

  /** Monta materiais (únicos por cor) e os objetos de malha do arquivo 3DS. */
  function collect3DSMeshes(solids) {
    var list = Array.isArray(solids) ? solids : [];
    var materials = [];
    var materialByColor = {};
    var materialNames = {};
    var usedObjectNames = {};
    var objects = [];
    var i, j;

    for (i = 0; i < list.length; i++) {
      var solid = list[i] || {};
      var batches = extract3DSBatches(solid);
      if (!batches.length) { continue; }

      var color = color3DS(resolveSolid3MFColor(solid), '#b7c2d2');
      var material = materialByColor[color.hex];
      if (!material) {
        var finish = resolve3DSFinish(solid, color.hex);
        var shine = Number(finish && finish.shininess);
        material = {
          color: color,
          ambient: scale3DSColor(color, 0.25),
          specular: color3DS(finish && finish.specular, '#1f2429'),
          shininess: isFinite(shine)
            ? Math.max(0, Math.min(100, Math.round(shine))) : 24,
          label: sanitize3DSName(materialLabelFor(solid, color.hex), 'Material'),
          name: ''
        };
        materialByColor[color.hex] = material;
        materials.push(material);
      }

      var baseName = sanitize3DSName(solid.name, 'Solido');
      for (j = 0; j < batches.length; j++) {
        var suffix = j === 0 ? '' : ' ' + (j + 1);
        objects.push({
          name: reserve3DSName(sanitize3DSName(baseName + suffix, baseName),
            usedObjectNames),
          vertices: batches[j].vertices,
          triangles: batches[j].triangles,
          material: material
        });
      }
    }

    materials.forEach(function (m) {
      m.name = reserve3DSName(m.label, materialNames);
    });
    return { materials: materials, objects: objects, usedObjectNames: usedObjectNames };
  }

  /** Normaliza luzes spot/omni do Store para o que o 3DS grava (Z-up). */
  function prepare3DSLights(input, usedNames) {
    var list = Array.isArray(input) ? input : [];
    var lightsApi = Dweb.Lights || {};
    var defAngle = isFinite(Number(lightsApi.DEFAULT_ANGLE))
      ? Number(lightsApi.DEFAULT_ANGLE) : 35;
    var defPenumbra = isFinite(Number(lightsApi.DEFAULT_PENUMBRA))
      ? Number(lightsApi.DEFAULT_PENUMBRA) : 0.35;
    var out = [];

    for (var i = 0; i < list.length; i++) {
      var raw = list[i];
      if (!raw) { continue; }
      var omni = raw.type === 'omni';
      var origin = vector3DS(raw.origin || raw.position,
        omni ? { x: 0, y: 10, z: 0 } : { x: 40, y: 60, z: 40 });
      var color = color3DS(raw.color, '#ffffff');
      var intensity = Number(raw.intensity);
      if (!isFinite(intensity)) { intensity = 1; }
      if (intensity < 0) { intensity = 0; }

      var entry = {
        type: omni ? 'omni' : 'spot',
        name: reserve3DSName(
          sanitize3DSName(raw.name, omni ? 'Omni' : 'Spot'), usedNames),
        color: color,
        intensity: intensity
      };

      if (omni) {
        entry.position = to3DSVector(origin);
      } else {
        var angle = Number(raw.angle);
        if (!isFinite(angle)) { angle = defAngle; }
        angle = Math.max(0, angle);
        var penumbra = Number(raw.penumbra);
        if (!isFinite(penumbra)) { penumbra = defPenumbra; }
        penumbra = Math.max(0, Math.min(1, penumbra));

        var target;
        if (raw.target) {
          target = vector3DS(raw.target,
            { x: origin.x, y: origin.y - 10, z: origin.z });
        } else if (raw.dir) {
          var dir = vector3DS(raw.dir, { x: 0, y: -1, z: 0 });
          var len = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
          if (!(len > 1e-9)) { dir = { x: 0, y: -1, z: 0 }; len = 1; }
          target = {
            x: origin.x + (dir.x / len) * 10,
            y: origin.y + (dir.y / len) * 10,
            z: origin.z + (dir.z / len) * 10
          };
        } else {
          target = { x: origin.x, y: origin.y - 10, z: origin.z };
        }

        // `sense < 0` inverte a ponta que emite (o Store mantém origem→destino
        // como eixo, mas a luz física sai do destino).
        var source = raw.sense < 0 ? target : origin;
        var dest = raw.sense < 0 ? origin : target;
        entry.position = to3DSVector(source);
        entry.target = to3DSVector(dest);
        // 3DS: hotspot + falloff = abertura externa; a penumbra do editor é
        // a fração interna do cone, então o hotspot é o cone interno.
        entry.hotspot = angle * (1 - penumbra);
        entry.falloff = angle * penumbra;
      }
      out.push(entry);
    }
    return out;
  }

  /** Normaliza câmeras (posição/alvo/FOV vertical) para o chunk 0x4700. */
  function prepare3DSCameras(input, usedNames) {
    var list = Array.isArray(input) ? input : [];
    var camsApi = Dweb.Cameras || {};
    var defPos = camsApi.DEFAULT_POSITION || { x: 40, y: 30, z: 60 };
    var defTarget = camsApi.DEFAULT_TARGET || { x: 0, y: 0, z: 0 };
    var out = [];

    for (var i = 0; i < list.length; i++) {
      var raw = list[i];
      if (!raw) { continue; }
      var pos = vector3DS(raw.position || raw.origin, defPos);
      var target = vector3DS(raw.target, defTarget);
      var fov = Number(raw.fov);
      if (!isFinite(fov)) {
        fov = isFinite(Number(camsApi.DEFAULT_FOV))
          ? Number(camsApi.DEFAULT_FOV) : 45;
      }
      var bank = Number(raw.bank);
      if (!isFinite(bank)) { bank = 0; }
      out.push({
        name: reserve3DSName(sanitize3DSName(raw.name, 'Camera'), usedNames),
        position: to3DSVector(pos),
        target: to3DSVector(target),
        bank: bank,
        fov: fov
      });
    }
    return out;
  }

  function write3DSColorValue(writer, color) {
    var start = begin3DSChunk(writer, C3DS_COLOR_F);
    writer.f32(color.r);
    writer.f32(color.g);
    writer.f32(color.b);
    end3DSChunk(writer, start);
  }

  function write3DSMaterialColor(writer, id, color) {
    var start = begin3DSChunk(writer, id);
    write3DSColorValue(writer, color);
    end3DSChunk(writer, start);
  }

  function write3DSPercent(writer, id, value) {
    var percent = Number(value);
    if (!isFinite(percent)) { percent = 0; }
    percent = Math.max(0, Math.min(100, Math.round(percent)));
    var start = begin3DSChunk(writer, id);
    var inner = begin3DSChunk(writer, C3DS_PERCENT);
    writer.u16(percent);
    end3DSChunk(writer, inner);
    end3DSChunk(writer, start);
  }

  function write3DSMaterial(writer, material) {
    var start = begin3DSChunk(writer, C3DS_MATERIAL);
    var nameStart = begin3DSChunk(writer, C3DS_MAT_NAME);
    write3DSAsciiZ(writer, material.name);
    end3DSChunk(writer, nameStart);

    write3DSMaterialColor(writer, C3DS_MAT_AMBIENT, material.ambient);
    write3DSMaterialColor(writer, C3DS_MAT_DIFFUSE, material.color);
    write3DSMaterialColor(writer, C3DS_MAT_SPECULAR, material.specular);
    write3DSPercent(writer, C3DS_MAT_SHININESS, material.shininess);
    write3DSPercent(writer, C3DS_MAT_TRANSPARENCY, 0);

    var shading = begin3DSChunk(writer, C3DS_MAT_SHADING);
    writer.u16(3); // Phong
    end3DSChunk(writer, shading);
    var twoSide = begin3DSChunk(writer, C3DS_MAT_TWO_SIDE);
    writer.u16(1);
    end3DSChunk(writer, twoSide);

    end3DSChunk(writer, start);
  }

  function write3DSMeshObject(writer, object) {
    var objStart = begin3DSChunk(writer, C3DS_OBJECT);
    write3DSAsciiZ(writer, object.name);
    if (writer.length % 2) { writer.u8(0); } // nome alinhado a 2 bytes

    var meshStart = begin3DSChunk(writer, C3DS_TRIMESH);
    var vertsStart = begin3DSChunk(writer, C3DS_VERTLIST);
    writer.u16(object.vertices.length);
    var i;
    for (i = 0; i < object.vertices.length; i++) {
      var v = object.vertices[i];
      writer.f32(v[0]);
      writer.f32(v[1]);
      writer.f32(v[2]);
    }
    end3DSChunk(writer, vertsStart);

    var facesStart = begin3DSChunk(writer, C3DS_FACELIST);
    writer.u16(object.triangles.length);
    for (i = 0; i < object.triangles.length; i++) {
      var t = object.triangles[i];
      writer.u16(t[0]);
      writer.u16(t[1]);
      writer.u16(t[2]);
      writer.u16(0); // flags das arestas
    }
    var faceMat = begin3DSChunk(writer, C3DS_FACEMAT);
    write3DSAsciiZ(writer, object.material.name);
    writer.u16(object.triangles.length);
    for (i = 0; i < object.triangles.length; i++) { writer.u16(i); }
    end3DSChunk(writer, faceMat);
    end3DSChunk(writer, facesStart);

    var matrixStart = begin3DSChunk(writer, C3DS_TRMATRIX);
    for (i = 0; i < IDENTITY_MATRIX.length; i++) {
      writer.f32(IDENTITY_MATRIX[i]);
    }
    end3DSChunk(writer, matrixStart);
    end3DSChunk(writer, meshStart);
    end3DSChunk(writer, objStart);
  }

  function write3DSLightObject(writer, light) {
    var objStart = begin3DSChunk(writer, C3DS_OBJECT);
    write3DSAsciiZ(writer, light.name);
    if (writer.length % 2) { writer.u8(0); }

    var lightStart = begin3DSChunk(writer, C3DS_LIGHT);
    writer.f32(light.position.x);
    writer.f32(light.position.y);
    writer.f32(light.position.z);
    write3DSColorValue(writer, light.color);
    if (Math.abs(light.intensity - 1) > 1e-9) {
      var mult = begin3DSChunk(writer, C3DS_LIGHT_MULTIPLIER);
      writer.f32(light.intensity);
      end3DSChunk(writer, mult);
    }
    if (light.type === 'spot') {
      var spot = begin3DSChunk(writer, C3DS_SPOTLIGHT);
      writer.f32(light.target.x);
      writer.f32(light.target.y);
      writer.f32(light.target.z);
      writer.f32(light.hotspot);
      writer.f32(light.falloff);
      end3DSChunk(writer, spot);
    }
    end3DSChunk(writer, lightStart);
    end3DSChunk(writer, objStart);
  }

  function write3DSCameraObject(writer, camera) {
    var objStart = begin3DSChunk(writer, C3DS_OBJECT);
    write3DSAsciiZ(writer, camera.name);
    if (writer.length % 2) { writer.u8(0); }

    var camStart = begin3DSChunk(writer, C3DS_CAMERA);
    writer.f32(camera.position.x);
    writer.f32(camera.position.y);
    writer.f32(camera.position.z);
    writer.f32(camera.target.x);
    writer.f32(camera.target.y);
    writer.f32(camera.target.z);
    writer.f32(camera.bank);
    writer.f32(camera.fov);
    end3DSChunk(writer, camStart);
    end3DSChunk(writer, objStart);
  }

  /**
   * Gera binário 3DS (R3/R4, chunks little-endian) com sólidos, materiais,
   * luzes (spot/omni) e câmeras. A geometria já vai no mundo, em Z-up do
   * 3DS, e cada sólido aponta para um bloco MATERIAL via FACEMAT (0x4130).
   * @param {Array<{name:string, mesh:THREE.Mesh, color?:string,
   *                materialId?:string}>} solids
   * @param {{lights?:Array<Object>, cameras?:Array<Object>}} [options]
   * @returns {ArrayBuffer}
   */
  function to3DSBuffer(solids, options) {
    var opts = (options && typeof options === 'object') ? options : {};
    var meshes = collect3DSMeshes(solids);
    var lights = prepare3DSLights(opts.lights, meshes.usedObjectNames);
    var cameras = prepare3DSCameras(opts.cameras, meshes.usedObjectNames);

    if (!meshes.objects.length && !lights.length && !cameras.length) {
      throw new Error('Nenhum objeto para exportar (sólidos, luzes ou câmeras).');
    }

    var writer = new ByteWriter3DS();
    var mainStart = begin3DSChunk(writer, C3DS_MAIN);
    var versionStart = begin3DSChunk(writer, C3DS_VERSION);
    writer.u32(3);
    end3DSChunk(writer, versionStart);

    var editStart = begin3DSChunk(writer, C3DS_EDIT);
    var editVersion = begin3DSChunk(writer, C3DS_VERSION);
    writer.u32(3);
    end3DSChunk(writer, editVersion);
    var scaleStart = begin3DSChunk(writer, C3DS_MASTER_SCALE);
    writer.f32(1);
    end3DSChunk(writer, scaleStart);

    var i;
    for (i = 0; i < meshes.materials.length; i++) {
      write3DSMaterial(writer, meshes.materials[i]);
    }
    for (i = 0; i < meshes.objects.length; i++) {
      write3DSMeshObject(writer, meshes.objects[i]);
    }
    for (i = 0; i < lights.length; i++) {
      write3DSLightObject(writer, lights[i]);
    }
    for (i = 0; i < cameras.length; i++) {
      write3DSCameraObject(writer, cameras[i]);
    }

    end3DSChunk(writer, editStart);
    end3DSChunk(writer, mainStart);
    return writer.toArrayBuffer();
  }

  /* ------------------------------------------------------------------ */
  /* API pública                                                        */
  /* ------------------------------------------------------------------ */

  ModelIO.EXTENSIONS = ['obj', '3ds', '3mf'];

  /** Extensões atendidas pelo módulo (`.obj` / `.3ds` / `.3mf`, sem caixa). */
  ModelIO.accepts = function (name) {
    return /\.(obj|3ds|3mf)$/i.test(String(name || ''));
  };

  /** Confere a assinatura MAIN3DS (0x4D4D little-endian). */
  ModelIO.is3DS = function (input) {
    var buf = asArrayBuffer(input);
    if (!buf || buf.byteLength < 6) { return false; }
    return new DataView(buf).getUint16(0, true) === 0x4D4D;
  };

  /** Confere a assinatura de pacote ZIP (PK\x03\x04) usada pelo 3MF. */
  ModelIO.is3MF = function (input) {
    var buf = asArrayBuffer(input);
    if (!buf || buf.byteLength < 4) { return false; }
    var b = new Uint8Array(buf, 0, 4);
    return b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  };

  /**
   * @param {string} text conteúdo do arquivo OBJ
   * @param {string} [fallbackName] nome usado quando não há `o`/`g`
   */
  ModelIO.parseOBJ = function (text, fallbackName) {
    if (text === null || text === undefined || String(text).length === 0) {
      throw new Error('Arquivo vazio.');
    }
    return parseOBJText(text, sanitizeName(fallbackName || 'Modelo', 'Modelo'));
  };

  /**
   * @param {ArrayBuffer|Uint8Array} buffer conteúdo binário do .3ds
   * @param {string} [fallbackName] nome usado quando há 0 ou 2+ malhas
   */
  ModelIO.parse3DS = function (buffer, fallbackName) {
    return parse3DSBuffer(buffer, sanitizeName(fallbackName || 'Modelo', 'Modelo'));
  };

  /**
   * Converte um pacote .3mf em STL binário (usado antes de carregar na cena).
   * @param {ArrayBuffer|Uint8Array|string} buffer conteúdo do pacote .3mf
   *        (string é interpretada como string binária, byte a byte)
   * @param {string} [fallbackName] nome usado quando não há um único objeto
   * @returns {{name:string, stl:ArrayBuffer, triangleCount:number,
   *            format:string, objectCount:number}}
   */
  ModelIO.convert3MFToSTL = function (buffer, fallbackName) {
    return convert3MFBuffer(normalize3MFInput(buffer),
      sanitizeName(fallbackName || 'Modelo', 'Modelo'));
  };

  /**
   * @param {ArrayBuffer|Uint8Array|string} buffer conteúdo do pacote .3mf
   *        (string é interpretada como string binária, byte a byte)
   * @param {string} [fallbackName] nome usado quando não há um único objeto
   */
  ModelIO.parse3MF = function (buffer, fallbackName) {
    return parseConverted3MF(
      ModelIO.convert3MFToSTL(buffer, fallbackName));
  };

  /**
   * Gera um pacote .3mf com materiais (basematerials) preservando a cor/nome
   * do material de cada sólido. Mesma entrada do `STLIO.toBinary`.
   * @param {Array<{name:string, mesh:THREE.Mesh, color?:string,
   *                materialId?:string}>} solids
   * @param {{title?:string}|string} [options]
   * @returns {ArrayBuffer}
   */
  ModelIO.to3MF = function (solids, options) {
    return to3MFBuffer(solids, options);
  };

  /**
   * Gera um arquivo .3ds (3D Studio R3/R4) com sólidos, materiais, luzes e
   * câmeras. Aceita a mesma lista de sólidos do `STLIO.toBinary` e `to3MF`;
   * `options.lights`/`options.cameras` recebem os objetos leves do Store.
   * @param {Array<{name:string, mesh:THREE.Mesh, color?:string,
   *                materialId?:string}>} solids
   * @param {{lights?:Array<Object>, cameras?:Array<Object>}} [options]
   * @returns {ArrayBuffer}
   */
  ModelIO.to3DS = function (solids, options) {
    return to3DSBuffer(solids, options);
  };

  /**
   * Escolhe o parser pela extensão do arquivo ou, sem extensão reconhecida,
   * pelo conteúdo (ZIP 3MF, assinatura 3DS ou texto OBJ).
   * @param {ArrayBuffer|Uint8Array|string} input
   * @param {string} [filename] nome do arquivo (extensão decide o parser)
   * @returns {{name:string, geometry:THREE.BufferGeometry, triangleCount:number,
   *            bounds:THREE.Box3, format:string, objectCount:number}}
   */
  ModelIO.parse = function (input, filename) {
    var file = String(filename || '');
    var extMatch = /\.([a-z0-9]+)\s*$/i.exec(file);
    var ext = extMatch ? extMatch[1].toLowerCase() : '';
    var fallback = sanitizeName(
      file.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]+$/i, ''), 'Modelo');

    if (ext === 'obj') {
      if (typeof input === 'string') {
        if (!input.length) { throw new Error('Arquivo vazio.'); }
        return parseOBJText(input, fallback);
      }
      var objBuffer = asArrayBuffer(input);
      if (!objBuffer || !objBuffer.byteLength) { throw new Error('Arquivo vazio.'); }
      return parseOBJText(decodeText(objBuffer), fallback);
    }

    if (ext === '3ds') {
      return parse3DSBuffer(input, fallback);
    }

    if (ext === '3mf') {
      return ModelIO.parse3MF(input, fallback);
    }

    // sem extensão conhecida: detecta pelo conteúdo
    var data = asArrayBuffer(input);
    if (data && data.byteLength) {
      if (ModelIO.is3MF(data)) { return parse3MFBuffer(data, fallback); }
      if (ModelIO.is3DS(data)) { return parse3DSBuffer(data, fallback); }
      var text = decodeText(data);
      if (/^\s*(v|f|vn|vt|o|g)\s/m.test(text)) { return parseOBJText(text, fallback); }
    }

    throw new Error('Formato de modelo não suportado (importe STL, OBJ, 3DS ou 3MF).');
  };

  /**
   * Lê um arquivo 3MF (File/Blob) ou conteúdo binário forçando o parser 3MF,
   * independentemente da extensão do nome. Devolve o resultado já convertido
   * no contrato do STLIO (geometry, triangleCount, format, models, ...).
   * @param {File|Blob|ArrayBuffer|Uint8Array|string} input
   * @param {string} [fallbackName]
   * @returns {Promise<Object>}
   */
  ModelIO.load3MF = function (input, fallbackName) {
    if (input && typeof input.arrayBuffer === 'function') {
      var name = input.name || fallbackName || 'modelo.3mf';
      var base = String(name).replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]+$/i, '');
      return input.arrayBuffer().then(function (buffer) {
        return ModelIO.parse3MF(buffer, fallbackName || base || 'Modelo');
      });
    }
    return Promise.resolve(ModelIO.parse3MF(input, fallbackName || 'Modelo'));
  };

  /** Lê um File/Blob e devolve o resultado do parser (mesmo contrato do STLIO). */
  ModelIO.readFile = function (file) {
    return file.arrayBuffer().then(function (buffer) {
      return ModelIO.parse(buffer, file.name || 'modelo');
    });
  };

  ModelIO.sanitizeName = sanitizeName;

  Dweb.ModelIO = ModelIO;

})(window);
