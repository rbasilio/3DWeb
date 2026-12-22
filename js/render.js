/* =====================================================================
 * 3Dweb — Render (foto da cena)
 * Prepara a cena para gerar a "foto": as faces dos sólidos são sempre
 * preenchidas, com iluminação realista — luz principal posicionada na
 * cena com sombra projetada (sólidos entre si e no piso), sombreamento
 * suave nas superfícies curvas (normais por ângulo de dobra), piso que
 * só recebe a sombra de contato e superamostragem para suavizar bordas.
 * Toda alteração feita em `Render.begin` é desfeita em `Render.end`.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var Store = Dweb.Store;
  var Render = {};

  /** Direção da luz principal do editor (`Store.keyLightObj`). */
  Render.LIGHT_DIRECTION = new THREE.Vector3(70, 130, 90);

  /**
   * "Rig" de luz da foto, em coordenadas da câmera (direita/cima/observador):
   * luz alta à esquerda e um pouco à frente da câmera — a sombra cai para a
   * direita e para trás do objeto, sempre visível em qualquer ângulo da vista.
   */
  Render.LIGHT_RIG = { right: -0.55, up: 0.75, back: 0.42 };

  /** Fator de superamostragem: a cena é desenhada maior e reduzida depois. */
  Render.SUPERSAMPLE = 2;

  /** Ângulo (graus) até o qual faces vizinhas compartilham a normal suave. */
  Render.SMOOTH_ANGLE = 35;

  /** Malhas acima deste número de triângulos mantêm as normais originais. */
  Render.SMOOTH_MAX_TRIANGLES = 20000;

  /** Lado da textura de sombra (potência de dois). */
  Render.SHADOW_MAP_SIZE = 2048;

  /** Opacidade da sombra de contato no piso. */
  Render.GROUND_SHADOW_OPACITY = 0.32;

  /** Nome do piso temporário (só existe durante a foto). */
  Render.GROUND_NAME = 'render-ground';

  /** Máximo de cantos de um mesmo vértice processados no cálculo suave. */
  var MAX_CLUSTER = 256;

  var UP = new THREE.Vector3(0, 1, 0);

  /**
   * Configura o renderer de exportação para a foto (chamar uma vez).
   * @param {THREE.WebGLRenderer} renderer
   * @returns {THREE.WebGLRenderer}
   */
  Render.setup = function (renderer) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    return renderer;
  };

  /**
   * Direção (unitária, do centro da cena para a luz) da luz principal da foto
   * para a orientação atual da câmera: `Render.LIGHT_RIG` aplicado à base da
   * câmera (direita/cima/observador). Assim a luz fica sempre alta à esquerda
   * de quem olha, e a sombra projetada aparece ao lado do objeto.
   * @param {THREE.Camera} camera
   * @returns {THREE.Vector3}
   */
  Render.lightDirection = function (camera) {
    if (!camera) { return Render.LIGHT_DIRECTION.clone().normalize(); }
    camera.updateMatrixWorld(true);

    var rig = Render.LIGHT_RIG;
    var e = camera.matrixWorld.elements;
    // colunas de matrixWorld: X = direita, Y = cima, Z = para o observador
    return new THREE.Vector3(
      rig.right * e[0] + rig.up * e[4] + rig.back * e[8],
      rig.right * e[1] + rig.up * e[5] + rig.back * e[9],
      rig.right * e[2] + rig.up * e[6] + rig.back * e[10]
    ).normalize();
  };

  /**
   * Caixa que a luz/sombra e o piso precisam cobrir: o conteúdo mais a sombra
   * que ele projeta no plano do piso (y = box.min.y) na direção da luz.
   * @param {THREE.Box3|null} box
   * @param {THREE.Vector3} [lightDir] direção do centro para a luz
   * @returns {THREE.Box3|null}
   */
  Render.photoBox = function (box, lightDir) {
    if (!box || box.isEmpty()) { return box; }

    var out = box.clone();
    var dir = (lightDir || Render.LIGHT_DIRECTION).clone().normalize();
    if (dir.y <= 1e-4) { return out; }

    var floorY = box.min.y;
    var p = new THREE.Vector3();

    for (var i = 0; i < 8; i++) {
      p.set(
        (i & 1) ? box.max.x : box.min.x,
        (i & 2) ? box.max.y : box.min.y,
        (i & 4) ? box.max.z : box.min.z
      );
      // a luz caminha em -dir: o canto desce até tocar o piso ao longo de -dir
      var t = (p.y - floorY) / dir.y;
      if (t <= 0) { continue; }
      p.addScaledVector(dir, -t);
      out.expandByPoint(p);
    }
    return out;
  };

  /* ------------------------------------------------------------------ */
  /* Normais suaves (por ângulo de dobra)                               */
  /* ------------------------------------------------------------------ */

  /**
   * Geometria equivalente (não indexada) com normais suavizadas por ângulo
   * de dobra: faces vizinhas com inclinação até `Render.SMOOTH_ANGLE`
   * dividem a normal — superfícies curvas ficam redondas — e quinas duras
   * continuam nítidas.
   * @param {THREE.BufferGeometry} geometry
   * @returns {THREE.BufferGeometry|null} null se a malha não deve ser suavizada
   */
  function smoothGeometry(geometry) {
    if (!geometry || !geometry.attributes || !geometry.attributes.position) { return null; }

    var Primitives = Dweb.Primitives;
    var tris = (Primitives && Primitives.triangleCount)
      ? Primitives.triangleCount(geometry)
      : Math.floor((geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3);
    if (tris <= 0 || tris > Render.SMOOTH_MAX_TRIANGLES) { return null; }

    var source = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    var pos = source.attributes.position;
    if (!pos) { source.dispose(); return null; }

    var count = pos.count;
    tris = Math.floor(count / 3);
    if (tris <= 0) { source.dispose(); return null; }

    if (!geometry.boundingBox) { geometry.computeBoundingBox(); }
    var bb = geometry.boundingBox;
    var size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z, 1e-6);
    var quantum = 1 / (size * 1e-5);

    var src = pos.array;
    var faceNormals = new Float32Array(tris * 3);
    var valid = new Uint8Array(tris);
    var normals = new Float32Array(count * 3);
    var clusters = new Map();

    var t, c, i0, i1, i2, ax, ay, az, ux, uy, uz, vx, vy, vz, nx, ny, nz, len;
    var vi, key, list;

    for (t = 0; t < tris; t++) {
      i0 = t * 9;       // deslocamento em floats do 1º vértice do triângulo
      i1 = i0 + 3;
      i2 = i0 + 6;

      ax = -src[i0]; ay = -src[i0 + 1]; az = -src[i0 + 2];
      ux = src[i1] + ax; uy = src[i1 + 1] + ay; uz = src[i1 + 2] + az;
      vx = src[i2] + ax; vy = src[i2 + 1] + ay; vz = src[i2 + 2] + az;

      nx = uy * vz - uz * vy;
      ny = uz * vx - ux * vz;
      nz = ux * vy - uy * vx;
      len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (len < 1e-12) { continue; }

      valid[t] = 1;
      faceNormals[t * 3] = nx / len;
      faceNormals[t * 3 + 1] = ny / len;
      faceNormals[t * 3 + 2] = nz / len;

      for (c = 0; c < 3; c++) {
        vi = t * 3 + c;
        key = Math.round(src[vi * 3] * quantum) + ','
          + Math.round(src[vi * 3 + 1] * quantum) + ','
          + Math.round(src[vi * 3 + 2] * quantum);
        list = clusters.get(key);
        if (list) { list.push(vi); } else { clusters.set(key, [vi]); }
      }
    }

    var cosLimit = Math.cos(Render.SMOOTH_ANGLE * Math.PI / 180);

    clusters.forEach(function (corners) {
      var i, j, f, g;
      // aglomerados enormes (leques muito densos) ficam com a normal da face
      var tooBig = corners.length > MAX_CLUSTER;
      for (i = 0; i < corners.length; i++) {
        vi = corners[i];
        f = Math.floor(vi / 3);
        if (!valid[f]) { continue; }
        var fx = faceNormals[f * 3], fy = faceNormals[f * 3 + 1], fz = faceNormals[f * 3 + 2];

        if (tooBig) {
          normals[vi * 3] = fx; normals[vi * 3 + 1] = fy; normals[vi * 3 + 2] = fz;
          continue;
        }

        var sx = 0, sy = 0, sz = 0;
        for (j = 0; j < corners.length; j++) {
          g = Math.floor(corners[j] / 3);
          if (!valid[g]) { continue; }
          var gx = faceNormals[g * 3], gy = faceNormals[g * 3 + 1], gz = faceNormals[g * 3 + 2];
          if (fx * gx + fy * gy + fz * gz < cosLimit) { continue; }
          sx += gx; sy += gy; sz += gz;
        }
        var l = Math.sqrt(sx * sx + sy * sy + sz * sz);
        if (!l) { sx = fx; sy = fy; sz = fz; l = 1; }
        normals[vi * 3] = sx / l;
        normals[vi * 3 + 1] = sy / l;
        normals[vi * 3 + 2] = sz / l;
      }
    });

    source.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    return source;
  }

  /* ------------------------------------------------------------------ */
  /* Piso que só recebe a sombra de contato                             */
  /* ------------------------------------------------------------------ */

  function createGround(scene, contentBox, photoBox) {
    var center = photoBox.getCenter(new THREE.Vector3());
    var size = photoBox.getSize(new THREE.Vector3());
    var span = Math.max(size.x, size.z, 1e-3) * 1.8;

    var geometry = new THREE.PlaneGeometry(span, span);
    var material = new THREE.ShadowMaterial({ opacity: Render.GROUND_SHADOW_OPACITY });
    material.transparent = true;
    material.depthWrite = false;
    material.polygonOffset = true;
    material.polygonOffsetFactor = 1;
    material.polygonOffsetUnits = 1;

    var mesh = new THREE.Mesh(geometry, material);
    mesh.name = Render.GROUND_NAME;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(center.x, contentBox.min.y, center.z);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    scene.add(mesh);
    return mesh;
  }

  /* ------------------------------------------------------------------ */
  /* Luz principal: sombra ajustada à cena                              */
  /* ------------------------------------------------------------------ */

  function stageLight(state, photoBox, lightDir) {
    var light = Store && Store.keyLightObj;
    if (!light || !light.shadow || !light.target || !photoBox || photoBox.isEmpty()) { return; }

    var shadow = light.shadow;
    var cam = shadow.camera;
    var target = light.target;

    var saved = {
      light: light,
      position: light.position.toArray(),
      target: target.position.toArray(),
      castShadow: light.castShadow,
      mapSize: shadow.mapSize.toArray(),
      bias: shadow.bias,
      normalBias: shadow.normalBias,
      camera: {
        left: cam.left, right: cam.right, top: cam.top, bottom: cam.bottom,
        near: cam.near, far: cam.far
      }
    };
    state.light = saved;

    var center = photoBox.getCenter(new THREE.Vector3());
    var radius = Math.max(photoBox.getSize(new THREE.Vector3()).length() * 0.5, 1e-3);
    var dir = (lightDir || Render.LIGHT_DIRECTION).clone().normalize();

    light.position.copy(center).addScaledVector(dir, radius * 3);
    target.position.copy(center);
    target.updateMatrixWorld(true);
    light.updateMatrixWorld(true);
    light.castShadow = true;

    // frustum ortográfico da sombra: cantos da caixa da foto no espaço da luz
    var look = new THREE.Matrix4().lookAt(light.position, center, UP);
    look.setPosition(light.position);
    var toLight = new THREE.Matrix4().copy(look).invert();

    var minX = Infinity, maxX = -Infinity;
    var minY = Infinity, maxY = -Infinity;
    var minZ = Infinity, maxZ = -Infinity;
    var v = new THREE.Vector3();

    for (var i = 0; i < 8; i++) {
      v.set(
        (i & 1) ? photoBox.max.x : photoBox.min.x,
        (i & 2) ? photoBox.max.y : photoBox.min.y,
        (i & 4) ? photoBox.max.z : photoBox.min.z
      );
      v.applyMatrix4(toLight);
      if (v.x < minX) { minX = v.x; }
      if (v.x > maxX) { maxX = v.x; }
      if (v.y < minY) { minY = v.y; }
      if (v.y > maxY) { maxY = v.y; }
      if (v.z < minZ) { minZ = v.z; }
      if (v.z > maxZ) { maxZ = v.z; }
    }

    var pad = radius * 0.05;
    cam.left = minX - pad;
    cam.right = maxX + pad;
    cam.bottom = minY - pad;
    cam.top = maxY + pad;
    cam.near = Math.max(0.01, -maxZ - pad);
    cam.far = Math.max(cam.near + 0.01, -minZ + pad);
    cam.updateProjectionMatrix();

    shadow.mapSize.set(Render.SHADOW_MAP_SIZE, Render.SHADOW_MAP_SIZE);
    shadow.bias = -0.0005;
    shadow.normalBias = radius * 0.01;
  }

  /* ------------------------------------------------------------------ */
  /* Ciclo da foto                                                      */
  /* ------------------------------------------------------------------ */

  /**
   * Prepara a cena para a foto: normais suaves + projeção/recepção de
   * sombra nas malhas, luz principal com sombra enquadrada na cena e
   * (opcional) piso que só mostra a sombra de contato.
   * @param {THREE.Scene} scene cena dos sólidos (`Store.scene`)
   * @param {Array<Object>} solids sólidos (usa `solid.mesh`)
   * @param {THREE.Box3|null} contentBox caixa dos sólidos visíveis
   * @param {THREE.Box3|null} photoBox caixa que luz/piso precisam cobrir
   * @param {{floorShadow?:boolean, lightDirection?:THREE.Vector3, camera?:THREE.Camera}} [options]
   * @returns {Object} estado para `Render.end`
   */
  Render.begin = function (scene, solids, contentBox, photoBox, options) {
    var opts = options || {};
    var state = { solids: [], ground: null, light: null };
    var lightDir = opts.lightDirection
      || Render.lightDirection(opts.camera);

    (solids || []).forEach(function (solid) {
      var mesh = solid && solid.mesh;
      if (!mesh || !mesh.visible) { return; }

      var material = mesh.material || null;
      var item = {
        mesh: mesh,
        geometry: mesh.geometry,
        renderGeometry: null,
        material: material,
        colorHex: material ? '#' + material.color.getHexString() : null,
        flatShading: material ? !!material.flatShading : null,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow
      };

      mesh.castShadow = true;
      mesh.receiveShadow = true;

      var smooth = smoothGeometry(mesh.geometry);
      if (smooth) {
        mesh.geometry = smooth;
        item.renderGeometry = smooth;
      }
      if (material) {
        // na foto vale a cor real do sólido (o cinza de seleção é só do editor)
        if (solid.color) { material.color.set(solid.color); }
        material.flatShading = false;
        material.needsUpdate = true;
      }
      state.solids.push(item);
    });

    if (scene && opts.floorShadow && contentBox && !contentBox.isEmpty()
        && photoBox && !photoBox.isEmpty()) {
      state.ground = createGround(scene, contentBox, photoBox);
    }

    stageLight(state, photoBox, lightDir);
    return state;
  };

  /**
   * Desfaz tudo o que `Render.begin` mudou (malhas, piso e luz).
   * @param {Object} state
   */
  Render.end = function (state) {
    if (!state) { return; }

    (state.solids || []).forEach(function (item) {
      var mesh = item.mesh;
      mesh.castShadow = item.castShadow;
      mesh.receiveShadow = item.receiveShadow;
      if (item.geometry) { mesh.geometry = item.geometry; }
      if (item.renderGeometry && item.renderGeometry.dispose) { item.renderGeometry.dispose(); }
      if (item.material) {
        if (item.colorHex) { item.material.color.set(item.colorHex); }
        item.material.flatShading = !!item.flatShading;
        item.material.needsUpdate = true;
      }
    });

    if (state.ground) {
      if (state.ground.parent) { state.ground.parent.remove(state.ground); }
      if (state.ground.geometry) { state.ground.geometry.dispose(); }
      if (state.ground.material) { state.ground.material.dispose(); }
    }

    var saved = state.light;
    if (saved) {
      var light = saved.light;
      var shadow = light.shadow;
      var cam = shadow.camera;

      light.position.fromArray(saved.position);
      light.target.position.fromArray(saved.target);
      light.target.updateMatrixWorld(true);
      light.castShadow = saved.castShadow;
      shadow.mapSize.fromArray(saved.mapSize);
      shadow.bias = saved.bias;
      shadow.normalBias = saved.normalBias;
      cam.left = saved.camera.left;
      cam.right = saved.camera.right;
      cam.top = saved.camera.top;
      cam.bottom = saved.camera.bottom;
      cam.near = saved.camera.near;
      cam.far = saved.camera.far;
      cam.updateProjectionMatrix();
      light.updateMatrixWorld(true);
      // descarta o shadow map da foto (o editor usa o próprio mapa, gerado
      // pelas luzes spot): o próximo render cria um novo no tamanho pedido
      // por `stageLight`
      if (shadow.map && shadow.map.dispose) { shadow.map.dispose(); }
      shadow.map = null;
    }
  };

  Dweb.Render = Render;

})(window);
