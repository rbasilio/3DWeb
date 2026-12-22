/* =====================================================================
 * 3Dweb — Primitivas
 * Sólidos básicos criados na cena (todos exportáveis para STL).
 * A tesselação de cada primitiva é escolhida pelo número de triângulos.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var Primitives = {};

  /**
   * Sólidos que o editor produz — esta é a lista mostrada na coluna da
   * direita (painel "Criar sólido"), na ordem abaixo.
   * @type {Array<{kind:string, label:string}>}
   */
  Primitives.SHAPES = [
    { kind: 'plane', label: 'Plano' },
    { kind: 'box', label: 'Cubo' },
    { kind: 'parallelepiped', label: 'Paralelepípedo' },
    { kind: 'prism', label: 'Prisma' },
    { kind: 'sphere', label: 'Esfera' },
    { kind: 'cone', label: 'Cone' },
    { kind: 'hemisphere', label: 'Hemisfério' },
    { kind: 'pyramid', label: 'Pirâmide' },
    { kind: 'cylinder', label: 'Cilindro' },
    { kind: 'torus', label: 'Toro' }
  ];

  /**
   * Material do catálogo usado por padrão ao criar cada primitiva, quando
   * diferente da cor padrão das malhas. O plano é sempre cinza.
   */
  Primitives.DEFAULT_MATERIALS = {
    plane: 'gray'
  };

  /** Nome base (sem acento, vira "Cubo01") de cada primitiva. */
  Primitives.BASE_NAMES = {
    plane: 'Plano',
    box: 'Cubo',
    parallelepiped: 'Paralelepipedo',
    prism: 'Prisma',
    sphere: 'Esfera',
    cone: 'Cone',
    hemisphere: 'Hemisferio',
    pyramid: 'Piramide',
    cylinder: 'Cilindro',
    torus: 'Toro'
  };

  /** Faixa permitida do controle de tesselação (triângulos por sólido). */
  Primitives.MIN_TRIANGLES = 48;
  Primitives.MAX_TRIANGLES = 1600;

  /**
   * Espessura do plano como fração da aresta principal (0,02 → 0,4 em 20).
   * O plano é um quadrado fino (lado X/Z = `size`) usado como base da cena.
   */
  Primitives.PLANE_THICKNESS = 0.02;

  /**
   * Raio do tubo do toro como fração do tamanho principal (diâmetro externo).
   * 0,125 → tubo com raio 2,5 e raio maior 7,5 quando o tamanho é 20
   * (diâmetro externo 20, altura 5).
   */
  Primitives.TORUS_TUBE_RATIO = 0.125;

  /**
   * Alvo padrão de triângulos por primitiva.
   * Reproduzem o aspecto original do modelador: as subdivisões internas
   * são coplanares (o visual não muda) e o número ímpar de triângulos da
   * pirâmide (52 = 8·6+4) é o menor valor possível acima do mínimo.
   */
  Primitives.DEFAULT_TRIANGLES = {
    plane: 48,
    box: 48,
    parallelepiped: 48,
    prism: 48,
    sphere: 1368,
    cone: 108,
    hemisphere: 720,
    pyramid: 52,
    cylinder: 792,
    torus: 864
  };

  /**
   * Dimensões (x, y, z) de cada primitiva para o tamanho principal dado.
   * Ficam determinísticas para que re-tesselar reproduza a mesma caixa.
   * @param {string} kind
   * @param {number} [size]
   * @returns {{x:number, y:number, z:number}}
   */
  Primitives.dimensions = function (kind, size) {
    var s = (typeof size === 'number' && size > 0) ? size : 20;
    if (kind === 'parallelepiped') {
      // "tijolo" 20 × 12 × 16 quando o tamanho principal é 20
      return { x: s, y: s * 0.6, z: s * 0.8 };
    }
    if (kind === 'plane') {
      // quadrado fino: 20 × 0,4 × 20 quando o tamanho principal é 20
      return { x: s, y: Math.max(0.05, s * Primitives.PLANE_THICKNESS), z: s };
    }
    if (kind === 'torus') {
      // deitado no plano XZ: diâmetro externo s, altura 2 × raio do tubo
      return { x: s, y: Math.max(0.05, s * 2 * Primitives.TORUS_TUBE_RATIO), z: s };
    }
    return { x: s, y: s, z: s };
  };

  /* Limites de busca dos parâmetros de segmentação. */
  var MAX_SEGMENTS = 256;
  var MAX_BOX_GRID = 40;

  /* ------------------------------------------------------------------ */
  /* Contagem de triângulos                                             */
  /* ------------------------------------------------------------------ */

  /** Conta triângulos de uma geometria (respeitando index). */
  Primitives.triangleCount = function (geometry) {
    if (!geometry || !geometry.attributes || !geometry.attributes.position) { return 0; }
    var count = geometry.index ? geometry.index.count : geometry.attributes.position.count;
    return Math.floor(count / 3);
  };

  /** Trava um alvo qualquer na faixa [48, 1600]. */
  Primitives.clampTriangles = function (value) {
    var n = Math.round(Number(value));
    if (!isFinite(n)) { n = Primitives.MIN_TRIANGLES; }
    return Math.min(Math.max(n, Primitives.MIN_TRIANGLES), Primitives.MAX_TRIANGLES);
  };

  /* ------------------------------------------------------------------ */
  /* Escolha dos segmentos                                              */
  /* ------------------------------------------------------------------ */

  /**
   * Procura os segmentos cuja contagem de triângulos chega mais perto de
   * `want`. A contagem é discreta em cada primitiva:
   *   cubo / paralelepípedo / plano  12·a·b   (6 faces em grade a×b)
   *   prisma (6 lados)       12·(h+1) (lateral 2·6·h + tampas 2·6)
   *   esfera                 2·w·(h−1) (os polos já são triangulares)
   *   cone                   n·(2·h+1)
   *   hemisfério             2·w·h   (calota w·(2h−1) + tampa w, h ≥ 2)
   *   pirâmide (4 lados)     4·(2·h+1)
   *   cilindro               2·r·(h+1) (lateral 2·r·h + tampas 2·r)
   *   toro                   2·r·t     (t múltiplo de 4, para manter a
   *                           simetria e a caixa exata nos eixos X/Z)
   * Por isso há uma penalidade de "aspecto" para preferir malhas
   * equilibradas (ex.: nada de 800 colunas e 2 linhas numa esfera).
   * Prisma e pirâmide têm o polígono da base fixo: o slider subdivide a
   * altura em anéis coplanares, que não mudam a silhueta do sólido.
   * @param {string} kind plane | box | parallelepiped | prism | sphere | cone | hemisphere | pyramid | cylinder | torus
   * @param {number} want alvo em triângulos (já travado na faixa)
   * @returns {{params:Object, triangles:number, score:number}|null}
   */
  function plan(kind, want) {
    var best = null;
    var i, j, d, ideal, penalty;

    function consider(params, tris, pen) {
      if (tris < Primitives.MIN_TRIANGLES || tris > Primitives.MAX_TRIANGLES) { return; }
      var score = Math.abs(tris - want) * 100000 + pen;
      if (!best || score < best.score) {
        best = { params: params, triangles: tris, score: score };
      }
    }

    switch (kind) {
      case 'plane':          // quadrado fino: mesma grade do cubo -> 12·a·b
      case 'box':            // grade a×b em cada face -> 12·a·b
      case 'parallelepiped':
        for (i = 1; i <= MAX_BOX_GRID; i++) {
          ideal = Math.round(want / (12 * i));
          for (d = -1; d <= 1; d++) {
            j = ideal + d;
            if (j < 1 || j > MAX_BOX_GRID) { continue; }
            consider({ cols: i, rows: j }, 12 * i * j, Math.abs(i - j));
          }
        }
        break;

      case 'prism': // base hexagonal: 12·(h+1)
        for (j = 1; j <= MAX_SEGMENTS; j++) {
          consider({ sides: 6, height: j }, 2 * 6 * (j + 1), 0);
        }
        break;

      case 'sphere': // 2·w·(h−1) — colunas ≈ o dobro de faixas
        for (i = 3; i <= MAX_SEGMENTS; i++) {
          ideal = Math.round(want / (2 * i)) + 1;
          for (d = -1; d <= 1; d++) {
            j = ideal + d;
            if (j < 2 || j > MAX_SEGMENTS) { continue; }
            penalty = Math.abs(i - 2 * (j - 1));
            consider({ width: i, height: j }, 2 * i * (j - 1), penalty);
          }
        }
        break;

      case 'cone': // n·(2·h+1)
        for (i = 3; i <= MAX_SEGMENTS; i++) {
          ideal = Math.round((want / i - 1) / 2);
          for (d = -1; d <= 1; d++) {
            j = ideal + d;
            if (j < 1 || j > MAX_SEGMENTS) { continue; }
            consider({ radial: i, height: j }, i * (2 * j + 1), j);
          }
        }
        break;

      case 'hemisphere': // 2·w·h — circunferência ≈ 4× o arco da calota
        for (i = 3; i <= MAX_SEGMENTS; i++) {
          ideal = Math.round(want / (2 * i));
          for (d = -1; d <= 1; d++) {
            j = ideal + d;
            // h = 1 degenera a calota (o polo vira um anel), então começa em 2
            if (j < 2 || j > MAX_SEGMENTS) { continue; }
            consider({ width: i, height: j }, 2 * i * j, Math.abs(i - 4 * j));
          }
        }
        break;

      case 'pyramid': // base quadrada: 4·(2·h+1)
        for (j = 1; j <= MAX_SEGMENTS; j++) {
          consider({ radial: 4, height: j }, 4 * (2 * j + 1), 0);
        }
        break;

      case 'cylinder': // 2·r·(h+1) — circunferência ≈ 4× o número de anéis
        for (i = 3; i <= MAX_SEGMENTS; i++) {
          ideal = Math.round(want / (2 * i)) - 1;
          for (d = -1; d <= 1; d++) {
            j = ideal + d;
            if (j < 1 || j > MAX_SEGMENTS) { continue; }
            consider({ radial: i, height: j }, 2 * i * (j + 1), Math.abs(i - 4 * j));
          }
        }
        break;

      case 'torus': // 2·r·t — anel ≈ 3× o tubo, tubular múltiplo de 4
        for (i = 3; i <= MAX_SEGMENTS; i++) {
          ideal = Math.round(want / (2 * i));
          for (d = -2; d <= 2; d++) {
            j = Math.round((ideal + d) / 4) * 4;
            if (j < 4 || j > MAX_SEGMENTS) { continue; }
            consider({ radial: i, tubular: j }, 2 * i * j, Math.abs(j - 3 * i));
          }
        }
        break;

      default:
        throw new Error('Primitiva desconhecida: ' + kind);
    }

    return best;
  }

  Primitives.plan = plan;

  /* ------------------------------------------------------------------ */
  /* Construção das geometrias                                          */
  /* ------------------------------------------------------------------ */

  /**
   * Faces do cubo: normal + eixos u/v que formam base ortonormal dextra
   * (u × v = normal) para as faces ficarem com o winding correto.
   */
  var BOX_FACES = [
    { normal: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
    { normal: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
    { normal: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    { normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
    { normal: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] }
  ];

  /**
   * Caixa com cada face subdividida numa grade cols×rows.
   * Serve para o cubo (dimensões iguais), o paralelepípedo e o plano fino.
   * @param {{x:number, y:number, z:number}} dims tamanhos dos eixos
   * @param {number} cols divisões em u
   * @param {number} rows divisões em v
   * @returns {THREE.BufferGeometry} 12·cols·rows triângulos (sem index)
   */
  function buildBox(dims, cols, rows) {
    var hx = dims.x / 2;
    var hy = dims.y / 2;
    var hz = dims.z / 2;
    var vertices = BOX_FACES.length * cols * rows * 6;
    var positions = new Float32Array(vertices * 3);
    var normals = new Float32Array(vertices * 3);
    var uvs = new Float32Array(vertices * 2);
    var np = 0, nu = 0;
    var f, face, ix, iy, a, b, u0, u1, v0, v1;

    function vertex(face, u, v) {
      a = 2 * u - 1;
      b = 2 * v - 1;
      // em cada eixo só uma das bases (normal/u/v) tem componente não nula
      positions[np] = face.normal[0] * hx + face.u[0] * a * hx + face.v[0] * b * hx;
      positions[np + 1] = face.normal[1] * hy + face.u[1] * a * hy + face.v[1] * b * hy;
      positions[np + 2] = face.normal[2] * hz + face.u[2] * a * hz + face.v[2] * b * hz;
      normals[np] = face.normal[0];
      normals[np + 1] = face.normal[1];
      normals[np + 2] = face.normal[2];
      np += 3;
      uvs[nu] = u;
      uvs[nu + 1] = v;
      nu += 2;
    }

    for (f = 0; f < BOX_FACES.length; f++) {
      face = BOX_FACES[f];
      for (iy = 0; iy < rows; iy++) {
        for (ix = 0; ix < cols; ix++) {
          u0 = ix / cols;
          u1 = (ix + 1) / cols;
          v0 = iy / rows;
          v1 = (iy + 1) / rows;
          vertex(face, u0, v0);
          vertex(face, u1, v0);
          vertex(face, u1, v1);
          vertex(face, u0, v0);
          vertex(face, u1, v1);
          vertex(face, u0, v1);
        }
      }
    }

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geometry;
  }

  /**
   * Junta geometrias não indexadas (position/normal/uv) numa só.
   * As partes são descartadas depois da cópia.
   * @param {THREE.BufferGeometry[]} list
   * @returns {THREE.BufferGeometry}
   */
  function mergeNonIndexed(list) {
    var total = 0;
    list.forEach(function (geometry) { total += geometry.attributes.position.count; });

    var positions = new Float32Array(total * 3);
    var normals = new Float32Array(total * 3);
    var uvs = new Float32Array(total * 2);
    var offset = 0;

    list.forEach(function (geometry) {
      var pos = geometry.attributes.position;
      var nor = geometry.attributes.normal;
      var uv = geometry.attributes.uv;
      var i, k;

      for (i = 0; i < pos.count; i++) {
        k = (offset + i) * 3;
        positions[k] = pos.getX(i);
        positions[k + 1] = pos.getY(i);
        positions[k + 2] = pos.getZ(i);
        normals[k] = nor ? nor.getX(i) : 0;
        normals[k + 1] = nor ? nor.getY(i) : 0;
        normals[k + 2] = nor ? nor.getZ(i) : 0;
        uvs[(offset + i) * 2] = uv ? uv.getX(i) : 0;
        uvs[(offset + i) * 2 + 1] = uv ? uv.getY(i) : 0;
      }
      offset += pos.count;
      geometry.dispose();
    });

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return geometry;
  }

  /**
   * Hemisfério fechado (exportável em STL): calota esférica com o polo em +Y
   * e tampa plana em y = 0.
   * @param {number} radius
   * @param {number} width colunas da calota
   * @param {number} height faixas da calota
   * @returns {THREE.BufferGeometry} 2·width·height triângulos (sem index)
   */
  function buildHemisphere(radius, width, height) {
    var dome = new THREE.SphereGeometry(
      radius, width, height, 0, Math.PI * 2, 0, Math.PI / 2
    ).toNonIndexed();

    var positions = [];
    var normals = [];
    var uvs = [];
    var step = Math.PI * 2 / width;
    var i, a0, a1, x0, z0, x1, z1;

    for (i = 0; i < width; i++) {
      a0 = i * step;
      a1 = (i + 1) * step;
      x0 = radius * Math.cos(a0);
      z0 = -radius * Math.sin(a0);
      x1 = radius * Math.cos(a1);
      z1 = -radius * Math.sin(a1);

      // leque invertido (centro, próximo, atual) -> normal apontando para -Y
      positions.push(0, 0, 0, x1, 0, z1, x0, 0, z0);
      normals.push(0, -1, 0, 0, -1, 0, 0, -1, 0);
      uvs.push(
        0.5, 0.5,
        0.5 + 0.5 * Math.cos(a1), 0.5 - 0.5 * Math.sin(a1),
        0.5 + 0.5 * Math.cos(a0), 0.5 - 0.5 * Math.sin(a0)
      );
    }

    var cap = new THREE.BufferGeometry();
    cap.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    cap.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    cap.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));

    return mergeNonIndexed([dome, cap]);
  }

  /**
   * Cria a geometria de uma primitiva centrada na origem, já tesselada com
   * a contagem de triângulos mais próxima possível de `target`.
   * @param {string} kind plane | box | parallelepiped | prism | sphere | cone | hemisphere | pyramid | cylinder | torus
   * @param {number} [size] dimensão principal (aresta/altura/diâmetro)
   * @param {number} [target] alvo de triângulos (48..1600)
   * @returns {THREE.BufferGeometry}
   */
  Primitives.createTessellated = function (kind, size, target) {
    var s = (typeof size === 'number' && size > 0) ? size : 20;
    var want = Primitives.clampTriangles(
      (typeof target === 'number' && target > 0) ? target : Primitives.DEFAULT_TRIANGLES[kind]
    );

    var chosen = plan(kind, want);
    if (!chosen) { throw new Error('Primitiva desconhecida: ' + kind); }

    var p = chosen.params;
    var geometry;

    switch (kind) {
      case 'plane':
      case 'box':
      case 'parallelepiped':
        geometry = buildBox(Primitives.dimensions(kind, s), p.cols, p.rows);
        break;
      case 'prism':
        // base hexagonal; o slider subdivide a altura em anéis coplanares
        geometry = new THREE.CylinderGeometry(s * 0.5, s * 0.5, s, p.sides, p.height);
        break;
      case 'sphere':
        geometry = new THREE.SphereGeometry(s * 0.5, p.width, p.height);
        break;
      case 'cone':
        geometry = new THREE.ConeGeometry(s * 0.5, s, p.radial, p.height);
        break;
      case 'hemisphere':
        geometry = buildHemisphere(s * 0.5, p.width, p.height);
        break;
      case 'pyramid':
        // cone de 4 lados com a base girada 45° para ficar alinhada aos eixos
        geometry = new THREE.ConeGeometry(s * 0.5 * Math.SQRT2, s, 4, p.height);
        geometry.rotateY(Math.PI / 4);
        break;
      case 'cylinder':
        geometry = new THREE.CylinderGeometry(s * 0.5, s * 0.5, s, p.radial, p.height);
        break;
      case 'torus':
        // toro deitado no plano XZ (eixo em Y), diâmetro externo = s
        geometry = new THREE.TorusGeometry(
          s * (0.5 - Primitives.TORUS_TUBE_RATIO),
          s * Primitives.TORUS_TUBE_RATIO,
          p.radial,
          p.tubular
        );
        geometry.rotateX(Math.PI / 2);
        break;
      default:
        throw new Error('Primitiva desconhecida: ' + kind);
    }

    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.userData.source = 'primitive';
    geometry.userData.kind = kind;
    geometry.userData.size = s;
    geometry.userData.target = want;
    geometry.userData.segments = p;
    return geometry;
  };

  /**
   * Geometria na tesselação padrão da primitiva.
   * @param {string} kind plane | box | parallelepiped | prism | sphere | cone | hemisphere | pyramid | cylinder | torus
   * @param {number} [size] dimensão principal (aresta/altura/diâmetro)
   * @returns {THREE.BufferGeometry}
   */
  Primitives.create = function (kind, size) {
    return Primitives.createTessellated(kind, size, Primitives.DEFAULT_TRIANGLES[kind]);
  };

  /**
   * Descritor guardado no sólido para poder re-tesselar depois.
   * @param {string} kind
   * @param {number} size
   * @param {number} [target]
   * @returns {{kind:string, size:number, target:number}}
   */
  Primitives.descriptor = function (kind, size, target) {
    return {
      kind: kind,
      size: (typeof size === 'number' && size > 0) ? size : 20,
      target: Primitives.clampTriangles(
        (typeof target === 'number' && target > 0) ? target : Primitives.DEFAULT_TRIANGLES[kind]
      )
    };
  };

  Dweb.Primitives = Primitives;

})(window);
