/* =====================================================================
 * 3Dweb — STL I/O
 * Leitura (ASCII + binário) e gravação (ASCII + binário) de arquivos STL.
 * Implementação própria para não depender de examples/js do Three.js.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var STLIO = {};

  /* ------------------------------------------------------------------ */
  /* Utilidades                                                          */
  /* ------------------------------------------------------------------ */

  function decodeText(buffer) {
    try {
      return new TextDecoder('utf-8').decode(new Uint8Array(buffer));
    } catch (e) {
      var bytes = new Uint8Array(buffer), out = '', i;
      for (i = 0; i < bytes.length; i++) { out += String.fromCharCode(bytes[i]); }
      return out;
    }
  }

  /** STL binário: 80 bytes de header + uint32 count + count * 50 bytes. */
  function isBinary(buffer) {
    if (buffer.byteLength < 84) { return false; }
    var count = new DataView(buffer).getUint32(80, true);
    return 84 + count * 50 === buffer.byteLength;
  }

  function readBinaryHeader(buffer) {
    var bytes = new Uint8Array(buffer, 0, Math.min(80, buffer.byteLength));
    var out = '', i;
    for (i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) { break; }
      if (bytes[i] < 32 || bytes[i] > 126) { return ''; }
      out += String.fromCharCode(bytes[i]);
    }
    return out.trim();
  }

  function sanitizeName(name, fallback) {
    var clean = String(name == null ? '' : name).replace(/[\\/:*?"<>|]/g, '').trim();
    if (!clean || /^solid\s*$/i.test(clean)) { clean = fallback || 'solido'; }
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

  /** Monta o resultado padrão: { name, geometry, triangleCount, bounds }. */
  function buildResult(name, positions, normals, normalsAreValid) {
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    if (normalsAreValid && normals) {
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    } else {
      geometry.computeVertexNormals();
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.userData.source = 'stl';

    return {
      name: name,
      geometry: geometry,
      triangleCount: Math.floor(positions.length / 9),
      bounds: geometry.boundingBox.clone()
    };
  }

  /* ------------------------------------------------------------------ */
  /* Parsers                                                             */
  /* ------------------------------------------------------------------ */

  function parseBinary(buffer, fallbackName) {
    var view = new DataView(buffer);
    var count = view.getUint32(80, true);
    var positions = new Float32Array(count * 9);
    var normals = new Float32Array(count * 9);
    var offset = 84, p = 0, i, v;
    var hasZeroNormal = false;

    for (i = 0; i < count; i++) {
      var nx = view.getFloat32(offset, true);
      var ny = view.getFloat32(offset + 4, true);
      var nz = view.getFloat32(offset + 8, true);
      offset += 12;

      if (nx === 0 && ny === 0 && nz === 0) { hasZeroNormal = true; }

      for (v = 0; v < 3; v++) {
        positions[p] = view.getFloat32(offset, true);
        positions[p + 1] = view.getFloat32(offset + 4, true);
        positions[p + 2] = view.getFloat32(offset + 8, true);
        normals[p] = nx; normals[p + 1] = ny; normals[p + 2] = nz;
        offset += 12;
        p += 3;
      }
      offset += 2; // "attribute byte count"
    }

    var name = sanitizeName(readBinaryHeader(buffer), fallbackName);
    return buildResult(name, positions, normals, !hasZeroNormal);
  }

  function parseAscii(buffer, fallbackName) {
    var text = decodeText(buffer);

    var nameMatch = /^\s*solid[ \t]+([^\r\n]*)/im.exec(text);
    var name = sanitizeName(nameMatch ? nameMatch[1] : '', fallbackName);

    var positions = [];
    var normals = [];
    var current = [0, 0, 0];
    var verts = [];
    var haveNormal = false;
    var computed = [0, 0, 0];
    var tri = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    var lines = text.split(/\r?\n/);
    var i, k, t, f, ok;

    for (i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/^\s+|\s+$/g, '');
      if (!line) { continue; }
      t = line.split(/\s+/);
      var head = t[0].toLowerCase();

      if (head === 'facet') {
        verts = [];
        haveNormal = false;
        if (t.length >= 5 && t[1] && t[1].toLowerCase() === 'normal') {
          current[0] = parseFloat(t[2]);
          current[1] = parseFloat(t[3]);
          current[2] = parseFloat(t[4]);
          haveNormal = isFinite(current[0]) && isFinite(current[1]) && isFinite(current[2]);
        }
      } else if (head === 'vertex' && t.length >= 4) {
        verts.push([parseFloat(t[1]), parseFloat(t[2]), parseFloat(t[3])]);
        if (verts.length === 3) {
          ok = true;
          for (k = 0; k < 3; k++) {
            if (!isFinite(verts[k][0]) || !isFinite(verts[k][1]) || !isFinite(verts[k][2])) { ok = false; }
            tri[k][0] = verts[k][0]; tri[k][1] = verts[k][1]; tri[k][2] = verts[k][2];
          }
          if (ok) {
            if (!haveNormal || (current[0] === 0 && current[1] === 0 && current[2] === 0)) {
              faceNormal(tri[0], tri[1], tri[2], computed);
            } else {
              computed[0] = current[0]; computed[1] = current[1]; computed[2] = current[2];
            }
            for (f = 0; f < 3; f++) {
              positions.push(tri[f][0], tri[f][1], tri[f][2]);
              normals.push(computed[0], computed[1], computed[2]);
            }
          }
          verts = [];
        }
      }
    }

    if (!positions.length) {
      throw new Error('Arquivo STL inválido ou sem triângulos.');
    }

    return buildResult(name, new Float32Array(positions), new Float32Array(normals), true);
  }

  /* ------------------------------------------------------------------ */
  /* API pública de leitura                                             */
  /* ------------------------------------------------------------------ */

  /**
   * @param {ArrayBuffer} buffer conteúdo do arquivo
   * @param {string} [fallbackName] nome usado quando o STL não traz nome
   * @returns {{name:string, geometry:THREE.BufferGeometry, triangleCount:number, bounds:THREE.Box3}}
   */
  STLIO.parse = function (buffer, fallbackName) {
    if (!buffer || !buffer.byteLength) {
      throw new Error('Arquivo vazio.');
    }
    if (isBinary(buffer)) {
      return parseBinary(buffer, fallbackName);
    }
    return parseAscii(buffer, fallbackName);
  };

  STLIO.isBinary = isBinary;
  STLIO.sanitizeName = sanitizeName;

  /* ------------------------------------------------------------------ */
  /* Gravação                                                            */
  /* ------------------------------------------------------------------ */

  /** Extrai os triângulos de uma malha já com a transformação do mundo. */
  function meshTriangles(mesh) {
    mesh.updateMatrixWorld(true);

    var geom = mesh.geometry;
    var pos = geom.attributes.position;
    if (!pos) { throw new Error('Malha sem atributo de posição.'); }

    var index = geom.index;
    var matrix = mesh.matrixWorld;
    var count = index ? index.count : pos.count;
    var triCount = Math.floor(count / 3);
    var data = new Float32Array(triCount * 12);

    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    var u = new THREE.Vector3(), w = new THREE.Vector3(), n = new THREE.Vector3();
    var o = 0, t;

    for (t = 0; t < triCount; t++) {
      a.fromBufferAttribute(pos, index ? index.getX(t * 3) : t * 3).applyMatrix4(matrix);
      b.fromBufferAttribute(pos, index ? index.getX(t * 3 + 1) : t * 3 + 1).applyMatrix4(matrix);
      c.fromBufferAttribute(pos, index ? index.getX(t * 3 + 2) : t * 3 + 2).applyMatrix4(matrix);

      u.subVectors(b, a);
      w.subVectors(c, a);
      n.crossVectors(u, w);
      if (n.lengthSq() > 0) { n.normalize(); } else { n.set(0, 0, 0); }

      data[o++] = n.x; data[o++] = n.y; data[o++] = n.z;
      data[o++] = a.x; data[o++] = a.y; data[o++] = a.z;
      data[o++] = b.x; data[o++] = b.y; data[o++] = b.z;
      data[o++] = c.x; data[o++] = c.y; data[o++] = c.z;
    }

    return { data: data, count: triCount };
  }

  function collect(solids) {
    var lists = [], total = 0, i;
    for (i = 0; i < solids.length; i++) {
      var tri = meshTriangles(solids[i].mesh);
      lists.push(tri);
      total += tri.count;
    }
    return { lists: lists, total: total };
  }

  /**
   * Gera STL binário.
   * @param {Array<{name:string, mesh:THREE.Mesh}>} solids
   * @param {string} [headerName]
   * @returns {ArrayBuffer}
   */
  STLIO.toBinary = function (solids, headerName) {
    var parts = collect(solids);
    var buffer = new ArrayBuffer(84 + parts.total * 50);
    var view = new DataView(buffer);
    var header = String(headerName || '3Dweb binary STL').slice(0, 79);
    var i, k, f;

    for (i = 0; i < header.length; i++) {
      view.setUint8(i, header.charCodeAt(i) & 0x7f);
    }
    view.setUint32(80, parts.total, true);

    var offset = 84;
    for (i = 0; i < parts.lists.length; i++) {
      var d = parts.lists[i].data;
      for (k = 0; k < d.length; k += 12) {
        for (f = 0; f < 12; f++) {
          view.setFloat32(offset, d[k + f], true);
          offset += 4;
        }
        view.setUint16(offset, 0, true);
        offset += 2;
      }
    }
    return buffer;
  };

  /**
   * Gera STL ASCII (legível, arquivos maiores).
   * @param {Array<{name:string, mesh:THREE.Mesh}>} solids
   * @returns {string}
   */
  STLIO.toAscii = function (solids) {
    var out = [], fmt = function (v) {
      var s = (Math.abs(v) < 1e-7 ? 0 : v).toFixed(5);
      return s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '.0');
    };
    var i, k, d, name;

    for (i = 0; i < solids.length; i++) {
      var tri = meshTriangles(solids[i].mesh);
      name = sanitizeName(solids[i].name, 'solido').replace(/\s+/g, '_');
      d = tri.data;

      out.push('solid ' + name);
      for (k = 0; k < d.length; k += 12) {
        out.push('  facet normal ' + fmt(d[k]) + ' ' + fmt(d[k + 1]) + ' ' + fmt(d[k + 2]));
        out.push('    outer loop');
        out.push('      vertex ' + fmt(d[k + 3]) + ' ' + fmt(d[k + 4]) + ' ' + fmt(d[k + 5]));
        out.push('      vertex ' + fmt(d[k + 6]) + ' ' + fmt(d[k + 7]) + ' ' + fmt(d[k + 8]));
        out.push('      vertex ' + fmt(d[k + 9]) + ' ' + fmt(d[k + 10]) + ' ' + fmt(d[k + 11]));
        out.push('    endloop');
        out.push('  endfacet');
      }
      out.push('endsolid ' + name);
    }
    return out.join('\n') + '\n';
  };

  /** Lê um File/Blob e devolve o resultado do parser. */
  STLIO.readFile = function (file) {
    var fallback = String(file.name || 'solido').replace(/\.stl$/i, '');
    return file.arrayBuffer().then(function (buffer) {
      return STLIO.parse(buffer, fallback);
    });
  };

  /** Dispara o download de um Blob gerado (binário ou texto). */
  STLIO.download = function (filename, data, mime) {
    var blob = (data instanceof ArrayBuffer)
      ? new Blob([data], { type: mime || 'model/stl' })
      : new Blob([String(data)], { type: mime || 'model/stl' });

    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
  };

  Dweb.STLIO = STLIO;

})(window);

