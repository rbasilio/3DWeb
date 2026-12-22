/* =====================================================================
 * 3Dweb — leitor de chunks 3DS para inspeção nos testes (sem dependências).
 * Entende os blocos gravados pelo `ModelIO.to3DS` (materiais, malhas,
 * luzes spot/omni e câmeras) e devolve uma árvore de nós.
 * ===================================================================== */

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

function flat3DS(nodes, out) {
  out = out || [];
  (nodes || []).forEach((node) => {
    out.push(node);
    if (node.children && node.children.length) { flat3DS(node.children, out); }
  });
  return out;
}

module.exports = { read3DSExport, all3DS, child3DS, named3DS, flat3DS };
