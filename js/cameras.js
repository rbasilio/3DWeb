/* =====================================================================
 * 3Dweb — Cameras (câmeras de cena)
 * Modelo e objetos Three.js das câmeras criadas pelo usuário:
 * - cada câmera tem uma `position` (de onde olha) e um `target` (ponto para
 *   onde vê), além de um campo de visão vertical (`fov`);
 * - o gabarito mostra a pirâmide de visão (frustum), o eixo posição→alvo,
 *   a cruz na posição e o octaedro no alvo;
 * - qualquer uma das 4 vistas pode ser substituída pela vista da câmera
 *   (o Viewport usa uma `PerspectiveCamera` sincronizada com estes dados).
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};

  var Cameras = {};

  /** Posição padrão (de onde a câmera olha). */
  Cameras.DEFAULT_POSITION = { x: 40, y: 30, z: 60 };
  /** Alvo padrão (ponto para onde a câmera vê). */
  Cameras.DEFAULT_TARGET = { x: 0, y: 0, z: 0 };
  /** Campo de visão vertical padrão, em graus (mesmo da vista Usuário). */
  Cameras.DEFAULT_FOV = 45;
  Cameras.MIN_FOV = 10;
  Cameras.MAX_FOV = 120;
  /** Cor do gabarito (ciano, distinta das luzes brancas e do realce âmbar). */
  Cameras.DEFAULT_COLOR = '#4fc3f7';
  /** Comprimento mínimo usado quando posição e alvo coincidem. */
  Cameras.DEFAULT_LENGTH = 10;

  /** Proporção usada no desenho do frustum do gabarito. */
  Cameras.FRUSTUM_ASPECT = 16 / 9;

  var UP = new THREE.Vector3(0, 1, 0);
  var LOOK_TMP = new THREE.Vector3();

  function clamp(value, min, max) {
    return value < min ? min : (value > max ? max : value);
  }

  Cameras.clampFov = function (value) {
    var deg = Number(value);
    if (!isFinite(deg)) { return Cameras.DEFAULT_FOV; }
    return clamp(deg, Cameras.MIN_FOV, Cameras.MAX_FOV);
  };

  /** Copia um vetor {x,y,z} para um novo objeto (números finitos). */
  Cameras.cloneVec = function (v) {
    return {
      x: isFinite(Number(v && v.x)) ? Number(v.x) : 0,
      y: isFinite(Number(v && v.y)) ? Number(v.y) : 0,
      z: isFinite(Number(v && v.z)) ? Number(v.z) : 0
    };
  };

  /** Distância entre posição e alvo. */
  Cameras.distanceBetween = function (a, b) {
    if (!a || !b) { return 0; }
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var dz = b.z - a.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };

  /** Normaliza um vetor {x,y,z}; null se for nulo ou inválido. */
  Cameras.normalize = function (v) {
    if (!v) { return null; }
    var x = Number(v.x), y = Number(v.y), z = Number(v.z);
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) { return null; }
    var len = Math.sqrt(x * x + y * y + z * z);
    if (!(len > 1e-9) || !isFinite(len)) { return null; }
    return { x: x / len, y: y / len, z: z / len };
  };

  /* ------------------------------------------------------------------ */
  /* Geometrias dos gabaritos                                           */
  /* ------------------------------------------------------------------ */

  function positionsAttribute(list) {
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(list), 3));
    return geometry;
  }

  /** Cruz de 3 eixos (marcador da posição da câmera). */
  function crossGeometry(size) {
    var s = size || 1;
    return positionsAttribute([
      -s, 0, 0, s, 0, 0,
      0, -s, 0, 0, s, 0,
      0, 0, -s, 0, 0, s
    ]);
  }

  /** Octaedro em arestas (marcador do alvo da câmera). */
  function octahedronGeometry(size) {
    var r = size || 1;
    var vertices = [
      [r, 0, 0], [0, r, 0], [0, 0, r],
      [-r, 0, 0], [0, -r, 0], [0, 0, -r]
    ];
    var list = [];
    for (var i = 0; i < vertices.length; i++) {
      for (var j = i + 1; j < vertices.length; j++) {
        if ((i === 0 && j === 3) || (i === 1 && j === 4) || (i === 2 && j === 5)) { continue; }
        list.push(
          vertices[i][0], vertices[i][1], vertices[i][2],
          vertices[j][0], vertices[j][1], vertices[j][2]
        );
      }
    }
    return positionsAttribute(list);
  }

  /**
   * Pirâmide de visão unitária: ápice na origem, abre em +Z até z = 1.
   * As proporções seguem `fov` (vertical) e `Cameras.FRUSTUM_ASPECT`.
   * O gabarito é posicionado na câmera e escalado pela distância ao alvo.
   */
  function frustumGeometry(fov) {
    var halfH = Math.tan(THREE.MathUtils.degToRad(Cameras.clampFov(fov)) / 2);
    var halfW = halfH * Cameras.FRUSTUM_ASPECT;
    var list = [];

    // quatro arestas do ápice até os cantos do plano distante
    list.push(0, 0, 0, -halfW, -halfH, 1);
    list.push(0, 0, 0, halfW, -halfH, 1);
    list.push(0, 0, 0, halfW, halfH, 1);
    list.push(0, 0, 0, -halfW, halfH, 1);

    // retângulo do plano distante
    list.push(-halfW, -halfH, 1, halfW, -halfH, 1);
    list.push(halfW, -halfH, 1, halfW, halfH, 1);
    list.push(halfW, halfH, 1, -halfW, halfH, 1);
    list.push(-halfW, halfH, 1, -halfW, -halfH, 1);

    // marca de "para cima" no topo do retângulo
    var flag = halfH * 0.35;
    list.push(0, halfH, 1, 0, halfH + flag, 1);
    list.push(0, halfH + flag, 1, -halfW * 0.25, halfH + flag * 0.4, 1);

    return positionsAttribute(list);
  }

  function helperLine(geometry, opacity) {
    var material = new THREE.LineBasicMaterial({
      color: new THREE.Color(Cameras.DEFAULT_COLOR),
      transparent: true,
      opacity: opacity,
      depthWrite: false
    });
    var line = new THREE.LineSegments(geometry, material);
    line.frustumCulled = false;   // vértices mudam a cada sincronização
    return line;
  }

  /* ------------------------------------------------------------------ */
  /* Criação / sincronização / descarte                                 */
  /* ------------------------------------------------------------------ */

  /**
   * Cria a `THREE.PerspectiveCamera` e o gabarito (frustum, eixo,
   * marcadores) e liga os dois ao estado da câmera (`camera.three` e
   * `camera.helper`). Não adiciona à cena: o Store coloca o gabarito em
   * `cameraHelpersGroup`.
   * @param {Object} camera estado da câmera
   */
  Cameras.attach = function (camera) {
    if (!camera) { return; }
    if (camera.three && camera.helper) { Cameras.sync(camera, false); return; }

    var name = camera.name || 'Câmera';
    var three = new THREE.PerspectiveCamera(Cameras.clampFov(camera.fov), 1, 0.1, 200000);
    three.name = name + ' (câmera)';
    camera.three = three;

    var helper = new THREE.Group();
    helper.name = name + ' (auxiliar)';
    helper.userData.role = 'camera-helper';

    var body = helperLine(frustumGeometry(camera.fov), 0.42);
    body.name = 'frustum';
    var axis = helperLine(positionsAttribute([0, 0, 0, 0, 0, 0]), 0.55);
    axis.name = 'eixo';
    var positionMarker = helperLine(crossGeometry(1.3), 0.95);
    positionMarker.name = 'ponta-posicao';
    var targetMarker = helperLine(octahedronGeometry(1.1), 0.8);
    targetMarker.name = 'ponta-alvo';

    helper.add(body, axis, positionMarker, targetMarker);
    helper.userData.body = body;
    helper.userData.axis = axis;
    helper.userData.positionMarker = positionMarker;
    helper.userData.targetMarker = targetMarker;
    helper.userData.frustumFov = Cameras.clampFov(camera.fov);
    camera.helper = helper;

    Cameras.sync(camera, false);
  };

  /**
   * Aplica o estado da câmera ao Three.js: posição, alvo, campo de visão e
   * o gabarito (frustum, eixo e marcadores). `selected` destaca o gabarito
   * da câmera em edição no painel.
   * @param {Object} camera
   * @param {boolean} [selected]
   */
  Cameras.sync = function (camera, selected) {
    if (!camera || !camera.three) { return; }

    var three = camera.three;
    var pos = camera.position;
    var target = camera.target;
    var fov = Cameras.clampFov(camera.fov);
    var distance = Cameras.distanceBetween(pos, target);

    three.position.set(pos.x, pos.y, pos.z);
    three.up.copy(UP);
    three.fov = fov;
    three.aspect = Cameras.FRUSTUM_ASPECT;
    three.near = 0.1;
    three.far = 200000;
    three.updateProjectionMatrix();
    if (distance > 1e-6) {
      LOOK_TMP.set(target.x, target.y, target.z);
      three.lookAt(LOOK_TMP);
    } else {
      three.quaternion.identity();
    }
    three.updateMatrixWorld(true);

    var helper = camera.helper;
    if (!helper) { return; }

    var opacity = selected ? 0.9 : 0.34;
    var colorValue = camera.color || Cameras.DEFAULT_COLOR;
    var data = helper.userData;

    var body = data.body;
    if (body) {
      if (Math.abs((data.frustumFov || 0) - fov) > 1e-6) {
        var old = body.geometry;
        body.geometry = frustumGeometry(fov);
        if (old && old.dispose) { old.dispose(); }
        data.frustumFov = fov;
      }
      body.material.color.set(colorValue);
      body.material.opacity = Math.max(opacity * 0.6, 0.2);
      body.position.set(pos.x, pos.y, pos.z);
      if (distance > 1e-6) {
        LOOK_TMP.set(target.x, target.y, target.z);
        body.lookAt(LOOK_TMP);
      } else {
        body.quaternion.identity();
      }
      body.scale.setScalar(Math.max(distance, 0.01));
    }

    var axis = data.axis;
    if (axis) {
      axis.material.color.set(colorValue);
      axis.material.opacity = opacity;
      var axisPos = axis.geometry.attributes.position;
      axisPos.setXYZ(0, pos.x, pos.y, pos.z);
      axisPos.setXYZ(1, target.x, target.y, target.z);
      axisPos.needsUpdate = true;
    }

    var positionMarker = data.positionMarker;
    if (positionMarker) {
      positionMarker.material.color.set(colorValue);
      positionMarker.material.opacity = opacity;
      positionMarker.position.set(pos.x, pos.y, pos.z);
      positionMarker.scale.setScalar(selected ? 1 : 0.8);
    }

    var targetMarker = data.targetMarker;
    if (targetMarker) {
      targetMarker.material.color.set(colorValue);
      targetMarker.material.opacity = opacity * 0.85;
      targetMarker.position.set(target.x, target.y, target.z);
      targetMarker.scale.setScalar(selected ? 1 : 0.8);
    }
  };

  /** Libera os objetos Three.js da câmera (removendo dos pais em que estiverem). */
  Cameras.dispose = function (camera) {
    if (!camera) { return; }

    var three = camera.three;
    if (three) {
      if (three.parent) { three.parent.remove(three); }
    }

    var helper = camera.helper;
    if (helper) {
      if (helper.parent) { helper.parent.remove(helper); }
      helper.traverse(function (child) {
        if (child.geometry && child.geometry.dispose) { child.geometry.dispose(); }
        if (child.material && child.material.dispose) { child.material.dispose(); }
      });
    }

    camera.three = null;
    camera.helper = null;
  };

  Dweb.Cameras = Cameras;

})(window);
