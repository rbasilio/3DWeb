/* =====================================================================
 * 3Dweb — CSG (operações booleanas entre malhas fechadas)
 * Subtração A − B por árvore BSP (partição binária do espaço): as faces
 * de A são recortadas pelas faces de B e as faces internas de B (com
 * orientação invertida) viram as paredes da cavidade.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var CSG;

  // Folga de classificação de vértices em relação ao plano (unidades do
  // espaço comum). `subtractGeometry` ajusta o valor à escala das malhas.
  var EPSILON = 1e-5;

  var COPLANAR = 0;
  var FRONT = 1;
  var BACK = 2;
  var SPANNING = 3;

  /* ------------------------------------------------------------------ */
  /* Vértice / plano / polígono                                         */
  /* ------------------------------------------------------------------ */

  function Vertex(pos, normal) {
    this.pos = pos;
    this.normal = normal;
  }

  Vertex.prototype.clone = function () {
    return new Vertex(this.pos.clone(), this.normal.clone());
  };

  Vertex.prototype.flip = function () {
    this.normal.negate();
  };

  Vertex.prototype.interpolate = function (other, t) {
    var pos = this.pos.clone().lerp(other.pos, t);
    var normal = this.normal.clone().lerp(other.normal, t);
    if (normal.lengthSq() > 1e-20) { normal.normalize(); }
    else { normal.copy(this.normal); }
    return new Vertex(pos, normal);
  };

  function Plane(normal, w) {
    this.normal = normal;
    this.w = w;
  }

  /** Plano orientado que passa por a, b e c (normal = (b−a) × (c−a)). */
  Plane.fromPoints = function (a, b, c) {
    var ab = new THREE.Vector3().subVectors(b, a);
    var ac = new THREE.Vector3().subVectors(c, a);
    var normal = new THREE.Vector3().crossVectors(ab, ac);
    if (normal.lengthSq() <= 1e-24) { return null; }
    normal.normalize();
    return new Plane(normal, normal.dot(a));
  };

  Plane.prototype.clone = function () {
    return new Plane(this.normal.clone(), this.w);
  };

  Plane.prototype.flip = function () {
    this.normal.negate();
    this.w = -this.w;
  };

  /**
   * Separa um polígono em relação ao plano: coplanares (de frente/verso),
   * inteiros à frente/atrás ou divididos em dois polígonos.
   */
  Plane.prototype.splitPolygon = function (polygon, coplanarFront, coplanarBack, front, back) {
    if (!polygon || !polygon.plane) { return; }
    var vertices = polygon.vertices;
    var count = vertices.length;
    if (count < 3) { return; }

    var polygonType = 0;
    var types = new Array(count);
    var i, t, type;
    for (i = 0; i < count; i++) {
      t = this.normal.dot(vertices[i].pos) - this.w;
      if (t < -EPSILON) { type = BACK; }
      else if (t > EPSILON) { type = FRONT; }
      else { type = COPLANAR; }
      polygonType |= type;
      types[i] = type;
    }

    if (polygonType === COPLANAR) {
      if (this.normal.dot(polygon.plane.normal) > 0) { coplanarFront.push(polygon); }
      else { coplanarBack.push(polygon); }
      return;
    }
    if (polygonType === FRONT) { front.push(polygon); return; }
    if (polygonType === BACK) { back.push(polygon); return; }

    // SPANNING: o polígono atravessa o plano
    var f = [];
    var b = [];
    for (i = 0; i < count; i++) {
      var j = (i + 1) % count;
      var ti = types[i];
      var tj = types[j];
      var vi = vertices[i];
      var vj = vertices[j];

      if (ti !== BACK) { f.push(vi); }
      if (ti !== FRONT) { b.push(ti !== BACK ? vi.clone() : vi); }

      if ((ti | tj) === SPANNING) {
        var denom = this.normal.dot(vj.pos) - this.normal.dot(vi.pos);
        var splitT = Math.abs(denom) > 1e-20
          ? (this.w - this.normal.dot(vi.pos)) / denom
          : 0.5;
        if (splitT < 0) { splitT = 0; }
        else if (splitT > 1) { splitT = 1; }
        var v = vi.interpolate(vj, splitT);
        f.push(v);
        b.push(v.clone());
      }
    }

    if (f.length >= 3) {
      var frontPoly = new Polygon(f, polygon.shared);
      if (frontPoly.plane) { front.push(frontPoly); }
    }
    if (b.length >= 3) {
      var backPoly = new Polygon(b, polygon.shared);
      if (backPoly.plane) { back.push(backPoly); }
    }
  };

  /** Plano do primeiro trio não colinear de vértices (polígono convexo). */
  function polygonPlane(vertices) {
    if (!vertices || vertices.length < 3) { return null; }
    for (var i = 1; i < vertices.length - 1; i++) {
      var plane = Plane.fromPoints(vertices[0].pos, vertices[i].pos, vertices[i + 1].pos);
      if (plane) { return plane; }
    }
    return null;
  }

  /** Polígono convexo (lista de vértices) com plano próprio. */
  function Polygon(vertices, shared) {
    this.vertices = vertices || [];
    this.shared = shared || null;
    this.plane = polygonPlane(this.vertices);
  }

  Polygon.prototype.clone = function () {
    var verts = new Array(this.vertices.length);
    for (var i = 0; i < this.vertices.length; i++) {
      verts[i] = this.vertices[i].clone();
    }
    var copy = new Polygon(verts, this.shared);
    if (this.plane) { copy.plane = this.plane.clone(); }
    return copy;
  };

  Polygon.prototype.flip = function () {
    this.vertices.reverse();
    for (var i = 0; i < this.vertices.length; i++) {
      this.vertices[i].flip();
    }
    if (this.plane) { this.plane.flip(); }
  };


  /* ------------------------------------------------------------------ */
  /* Nó da árvore BSP                                                   */
  /* ------------------------------------------------------------------ */

  function Node(polygons) {
    this.plane = null;
    this.front = null;
    this.back = null;
    this.polygons = [];
    if (polygons) { this.build(polygons); }
  }

  Node.prototype.clone = function () {
    var node = new Node();
    node.plane = this.plane ? this.plane.clone() : null;
    node.front = this.front ? this.front.clone() : null;
    node.back = this.back ? this.back.clone() : null;
    for (var i = 0; i < this.polygons.length; i++) {
      node.polygons.push(this.polygons[i].clone());
    }
    return node;
  };

  /** Inverte o sólido representado pela árvore (dentro ↔ fora). */
  Node.prototype.invert = function () {
    for (var i = 0; i < this.polygons.length; i++) {
      this.polygons[i].flip();
    }
    if (this.plane) {
      this.plane.flip();
      if (this.front) { this.front.invert(); }
      if (this.back) { this.back.invert(); }
      var temp = this.front;
      this.front = this.back;
      this.back = temp;
    }
  };

  /** Mantém os polígonos que ficam fora do sólido descrito por esta árvore. */
  Node.prototype.clipPolygons = function (polygons) {
    if (!this.plane) { return polygons.slice(); }
    var front = [];
    var back = [];
    for (var i = 0; i < polygons.length; i++) {
      this.plane.splitPolygon(polygons[i], front, back, front, back);
    }
    if (this.front) { front = this.front.clipPolygons(front); }
    if (this.back) { back = this.back.clipPolygons(back); }
    else { back = []; }
    return front.concat(back);
  };

  Node.prototype.clipTo = function (bsp) {
    this.polygons = bsp.clipPolygons(this.polygons);
    if (this.front) { this.front.clipTo(bsp); }
    if (this.back) { this.back.clipTo(bsp); }
  };

  Node.prototype.allPolygons = function () {
    var result = this.polygons.slice();
    if (this.front) { result = result.concat(this.front.allPolygons()); }
    if (this.back) { result = result.concat(this.back.allPolygons()); }
    return result;
  };

  Node.prototype.build = function (polygons) {
    if (!polygons || !polygons.length) { return; }
    if (!this.plane) { this.plane = polygons[0].plane.clone(); }

    var front = [];
    var back = [];
    for (var i = 0; i < polygons.length; i++) {
      var polygon = polygons[i];
      if (!polygon || !polygon.plane) { continue; }
      this.plane.splitPolygon(polygon, this.polygons, this.polygons, front, back);
    }
    if (front.length) {
      if (!this.front) { this.front = new Node(); }
      this.front.build(front);
    }
    if (back.length) {
      if (!this.back) { this.back = new Node(); }
      this.back.build(back);
    }
  };

  /* ------------------------------------------------------------------ */
  /* CSG                                                                 */
  /* ------------------------------------------------------------------ */

  function CSG(polygons) {
    this.polygons = polygons || [];
  }

  CSG.prototype.clone = function () {
    var copy = [];
    for (var i = 0; i < this.polygons.length; i++) {
      copy.push(this.polygons[i].clone());
    }
    return new CSG(copy);
  };

  CSG.prototype.invert = function () {
    for (var i = 0; i < this.polygons.length; i++) {
      this.polygons[i].flip();
    }
    return this;
  };

  /** Subtração A − B (volume de A que não está em B), por árvore BSP. */
  CSG.subtract = function (a, b) {
    var aNode = new Node(a.clone().polygons);
    var bNode = new Node(b.clone().polygons);
    aNode.invert();
    aNode.clipTo(bNode);
    bNode.clipTo(aNode);
    bNode.invert();
    bNode.clipTo(aNode);
    bNode.invert();
    aNode.build(bNode.allPolygons());
    aNode.invert();
    return new CSG(aNode.allPolygons());
  };

  /**
   * Converte a geometria em polígonos CSG, opcionalmente transformada por
   * `matrix` (posição/normal). Triângulos degenerados são descartados.
   * @param {THREE.BufferGeometry} geometry
   * @param {THREE.Matrix4} [matrix]
   * @returns {CSG}
   */
  CSG.fromGeometry = function (geometry, matrix) {
    var polygons = [];
    var pos = geometry && geometry.attributes ? geometry.attributes.position : null;
    if (!pos) { return new CSG(polygons); }

    var nor = geometry.attributes.normal || null;
    var index = geometry.index || null;
    var count = index ? index.count : pos.count;
    var normalMatrix = null;
    if (matrix) {
      normalMatrix = new THREE.Matrix3();
      normalMatrix.getNormalMatrix(matrix);
    }

    var a = new THREE.Vector3();
    var b = new THREE.Vector3();
    var c = new THREE.Vector3();
    var na = new THREE.Vector3();
    var nb = new THREE.Vector3();
    var nc = new THREE.Vector3();
    var edge1 = new THREE.Vector3();
    var edge2 = new THREE.Vector3();
    var face = new THREE.Vector3();

    function readPos(out, vi) {
      out.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi));
      if (matrix) { out.applyMatrix4(matrix); }
    }

    function readNormal(out, vi, fallback) {
      if (nor) {
        out.set(nor.getX(vi), nor.getY(vi), nor.getZ(vi));
        if (normalMatrix) { out.applyMatrix3(normalMatrix); }
        if (out.lengthSq() > 1e-20) {
          out.normalize();
          return;
        }
      }
      out.copy(fallback);
    }

    for (var i = 0; i + 2 < count; i += 3) {
      var ia = index ? index.getX(i) : i;
      var ib = index ? index.getX(i + 1) : i + 1;
      var ic = index ? index.getX(i + 2) : i + 2;

      readPos(a, ia);
      readPos(b, ib);
      readPos(c, ic);

      edge1.subVectors(b, a);
      edge2.subVectors(c, a);
      face.crossVectors(edge1, edge2);
      if (face.lengthSq() <= 1e-24) { continue; }
      face.normalize();

      readNormal(na, ia, face);
      readNormal(nb, ib, face);
      readNormal(nc, ic, face);

      var polygon = new Polygon([
        new Vertex(a.clone(), na.clone()),
        new Vertex(b.clone(), nb.clone()),
        new Vertex(c.clone(), nc.clone())
      ]);
      if (polygon.plane) { polygons.push(polygon); }
    }

    return new CSG(polygons);
  };

  /**
   * Triangula os polígonos resultantes (leque: são convexos) numa geometria
   * não indexada com posição + normal, pronta para o `Store`.
   * @returns {THREE.BufferGeometry|null} null se não sobrou nenhum triângulo
   */
  CSG.prototype.toGeometry = function () {
    var positions = [];
    var normals = [];

    function emit(vertex) {
      positions.push(vertex.pos.x, vertex.pos.y, vertex.pos.z);
      normals.push(vertex.normal.x, vertex.normal.y, vertex.normal.z);
    }

    for (var p = 0; p < this.polygons.length; p++) {
      var vertices = this.polygons[p].vertices;
      if (vertices.length < 3) { continue; }
      for (var i = 1; i < vertices.length - 1; i++) {
        emit(vertices[0]);
        emit(vertices[i]);
        emit(vertices[i + 1]);
      }
    }

    if (!positions.length) { return null; }

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.userData.source = 'boolean';
    geometry.userData.operation = 'subtract';
    return geometry;
  };

  /** Diagonal da caixa envolvente da geometria no espaço da matriz. */
  function boundsDiagonal(geometry, matrix) {
    if (!geometry.boundingBox) { geometry.computeBoundingBox(); }
    if (!geometry.boundingBox) { return 0; }
    var box = geometry.boundingBox.clone();
    if (matrix) { box.applyMatrix4(matrix); }
    return box.getSize(new THREE.Vector3()).length();
  }

  /**
   * Subtrai a geometria B da geometria A e devolve a malha resultante nas
   * coordenadas em que A foi informada. As matrizes (opcionais) levam A e B
   * para um mesmo espaço antes da operação — o Store passa a de B relativa
   * ao espaço local de A, preservando a transformação do sólido base.
   * @param {THREE.BufferGeometry} geometryA
   * @param {THREE.BufferGeometry} geometryB
   * @param {THREE.Matrix4} [matrixA]
   * @param {THREE.Matrix4} [matrixB]
   * @returns {THREE.BufferGeometry|null} null se não houver interseção/volume
   */
  CSG.subtractGeometry = function (geometryA, geometryB, matrixA, matrixB) {
    if (!geometryA || !geometryB) { return null; }

    var span = Math.max(boundsDiagonal(geometryA, matrixA), boundsDiagonal(geometryB, matrixB));
    var previous = EPSILON;
    EPSILON = Math.min(1e-3, Math.max(1e-7, span * 1e-6));

    try {
      var a = CSG.fromGeometry(geometryA, matrixA);
      var b = CSG.fromGeometry(geometryB, matrixB);
      if (!a.polygons.length || !b.polygons.length) { return null; }
      return CSG.subtract(a, b).toGeometry();
    } finally {
      EPSILON = previous;
    }
  };

  Dweb.CSG = CSG;

})(window);
