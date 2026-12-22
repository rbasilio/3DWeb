/* =====================================================================
 * 3Dweb — Lights (luzes spot e omni)
 * Modelo e objetos Three.js das luzes:
 * - `spot`: duas pontas (origem e destino), vetor de direção unitário
 *   (eixo origem→destino) e sentido (+1 = a luz sai da origem; -1 = sai do
 *   destino); o SpotLight fica na ponta que emite e aponta para a outra,
 *   com gabarito de eixo, cone e marcadores das duas pontas.
 * - `omni`: uma única posição (`origin`); o PointLight irradia em todas as
 *   direções a partir dela, com gabarito de três anéis ortogonais + cruz.
 * As duas projetam sombras nos sólidos da cena.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};

  var Lights = {};

  /** Cor padrão da luz spot. */
  Lights.DEFAULT_COLOR = '#ffffff';
  /** Intensidade padrão (sem atenuação por distância: `light.distance = 0`). */
  Lights.DEFAULT_INTENSITY = 1.0;
  /** Abertura do cone em graus (mapeada direto para `SpotLight.angle`). */
  Lights.DEFAULT_ANGLE = 35;
  /** Suavidade da borda do cone (0 = dura, 1 = suave). */
  Lights.DEFAULT_PENUMBRA = 0.35;
  /** Ponto de origem padrão (ponta que emite com sentido +1). */
  Lights.DEFAULT_ORIGIN = { x: 40, y: 60, z: 40 };
  /** Ponto de destino padrão (para onde a luz aponta). */
  Lights.DEFAULT_TARGET = { x: 0, y: 0, z: 0 };
  /** Comprimento usado quando as duas pontas coincidem. */
  Lights.DEFAULT_LENGTH = 60;
  /** Lado da textura de sombra da luz spot (potência de dois). */
  Lights.SHADOW_MAP_SIZE = 1024;
  /** Folga (unidades) do frustum da sombra além da ponta de destino. */
  Lights.SHADOW_FAR_PAD = 200;

  Lights.MIN_ANGLE = 1;
  Lights.MAX_ANGLE = 85;
  Lights.MIN_INTENSITY = 0;
  Lights.MAX_INTENSITY = 5;

  /** Raio (unidades) dos anéis do gabarito da luz omni. */
  Lights.OMNI_RING_RADIUS = 8;
  /** Lado da textura de sombra da luz omni (mapa cúbico: 6 faces). */
  Lights.OMNI_SHADOW_MAP_SIZE = 512;
  /** Alcance (unidades) do frustum da sombra da luz omni. */
  Lights.OMNI_SHADOW_FAR = 500;

  /** Segmentos do aro do cone e dos anéis do gabarito. */
  var CONE_SEGMENTS = 32;

  var LOOK_TMP = new THREE.Vector3();

  function clamp(value, min, max) {
    return value < min ? min : (value > max ? max : value);
  }

  Lights.clampAngle = function (value) {
    var deg = Number(value);
    if (!isFinite(deg)) { return Lights.DEFAULT_ANGLE; }
    return clamp(deg, Lights.MIN_ANGLE, Lights.MAX_ANGLE);
  };

  Lights.clampIntensity = function (value) {
    var n = Number(value);
    if (!isFinite(n)) { return Lights.DEFAULT_INTENSITY; }
    return clamp(n, Lights.MIN_INTENSITY, Lights.MAX_INTENSITY);
  };

  Lights.clampPenumbra = function (value) {
    var n = Number(value);
    if (!isFinite(n)) { return Lights.DEFAULT_PENUMBRA; }
    return clamp(n, 0, 1);
  };

  /** A luz é do tipo omni (irradia em todas as direções)? */
  Lights.isOmni = function (light) {
    return !!light && light.type === 'omni';
  };

  /** Vetor unitário de `a` para `b` (null se as pontas coincidem). */
  Lights.directionBetween = function (a, b) {
    if (!a || !b) { return null; }
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var dz = b.z - a.z;
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(len > 1e-9) || !isFinite(len)) { return null; }
    return { x: dx / len, y: dy / len, z: dz / len };
  };

  /** Distância entre duas pontas. */
  Lights.distanceBetween = function (a, b) {
    if (!a || !b) { return 0; }
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var dz = b.z - a.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };

  /** Normaliza um vetor {x,y,z}; null se for nulo ou inválido. */
  Lights.normalize = function (v) {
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

  /** Cone unitário: ápice na origem, abre em +Z até z = 1 com raio 1. */
  function coneGeometry() {
    var list = [];
    var i, a0, a1;

    // 4 raios do ápice até o aro
    for (i = 0; i < 4; i++) {
      a1 = (i / 4) * Math.PI * 2;
      list.push(0, 0, 0, Math.cos(a1), Math.sin(a1), 1);
    }
    // aro (fecha o contorno do cone)
    for (i = 0; i < CONE_SEGMENTS; i++) {
      a0 = (i / CONE_SEGMENTS) * Math.PI * 2;
      a1 = ((i + 1) / CONE_SEGMENTS) * Math.PI * 2;
      list.push(Math.cos(a0), Math.sin(a0), 1, Math.cos(a1), Math.sin(a1), 1);
    }
    return positionsAttribute(list);
  }

  /** Três circunferências ortogonais unitárias (gabarito da luz omni). */
  function omniRingsGeometry() {
    var list = [];
    var i, a0, a1, c0, s0, c1, s1;
    for (i = 0; i < CONE_SEGMENTS; i++) {
      a0 = (i / CONE_SEGMENTS) * Math.PI * 2;
      a1 = ((i + 1) / CONE_SEGMENTS) * Math.PI * 2;
      c0 = Math.cos(a0); s0 = Math.sin(a0);
      c1 = Math.cos(a1); s1 = Math.sin(a1);
      // planos XY (z = 0), XZ (y = 0) e YZ (x = 0)
      list.push(c0, s0, 0, c1, s1, 0);
      list.push(c0, 0, s0, c1, 0, s1);
      list.push(0, c0, s0, 0, c1, s1);
    }
    return positionsAttribute(list);
  }

  /** Cruz de 3 eixos (marcador da ponta que emite a luz). */
  function crossGeometry(size) {
    var s = size || 1;
    return positionsAttribute([
      -s, 0, 0, s, 0, 0,
      0, -s, 0, 0, s, 0,
      0, 0, -s, 0, 0, s
    ]);
  }

  /** Octaedro em arestas (marcador da ponta de destino). */
  function octahedronGeometry(size) {
    var r = size || 1;
    var vertices = [
      [r, 0, 0], [0, r, 0], [0, 0, r],
      [-r, 0, 0], [0, -r, 0], [0, 0, -r]
    ];
    var list = [];
    for (var i = 0; i < vertices.length; i++) {
      for (var j = i + 1; j < vertices.length; j++) {
        // pares opostos não são arestas
        if ((i === 0 && j === 3) || (i === 1 && j === 4) || (i === 2 && j === 5)) { continue; }
        list.push(
          vertices[i][0], vertices[i][1], vertices[i][2],
          vertices[j][0], vertices[j][1], vertices[j][2]
        );
      }
    }
    return positionsAttribute(list);
  }

  function helperLine(geometry, opacity) {
    var material = new THREE.LineBasicMaterial({
      color: new THREE.Color(Lights.DEFAULT_COLOR),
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
   * Cria o `THREE.PointLight` (sem alvo), o gabarito de anéis + cruz e liga
   * os dois ao estado da luz omni (`light.three` e `light.helper`).
   * @param {Object} light estado da luz omni
   */
  function attachOmni(light) {
    var name = light.name || 'Omni';
    var three = new THREE.PointLight(new THREE.Color(Lights.DEFAULT_COLOR), 1);
    three.name = name + ' (luz)';
    three.castShadow = light.castShadow !== false;
    three.distance = 0;   // sem corte por distância: irradia em todas as direções
    three.decay = 1;
    if (three.shadow) {
      three.shadow.mapSize.set(Lights.OMNI_SHADOW_MAP_SIZE, Lights.OMNI_SHADOW_MAP_SIZE);
      three.shadow.bias = -0.0005;
      three.shadow.normalBias = 0.02;
      if (three.shadow.camera) {
        three.shadow.camera.near = 0.5;
        three.shadow.camera.far = Lights.OMNI_SHADOW_FAR;
        three.shadow.camera.updateProjectionMatrix();
      }
    }
    light.three = three;

    var helper = new THREE.Group();
    helper.name = name + ' (auxiliar)';
    helper.userData.role = 'light-helper';

    var rings = helperLine(omniRingsGeometry(), 0.4);
    rings.name = 'omni';
    var sourceMarker = helperLine(crossGeometry(1.3), 0.95);
    sourceMarker.name = 'ponta-emissora';

    helper.add(rings, sourceMarker);
    helper.userData.rings = rings;
    helper.userData.sourceMarker = sourceMarker;
    light.helper = helper;

    Lights.sync(light, false);
  }

  /**
   * Cria o objeto Three.js e o gabarito visual conforme o tipo da luz e liga
   * os dois ao estado (`light.three` e `light.helper`). Não adiciona à cena:
   * quem faz isso é o Store (`lightsGroup` / `lightHelpersGroup`).
   * @param {Object} light estado da luz spot ou omni
   */
  Lights.attach = function (light) {
    if (!light) { return; }
    if (light.three && light.helper) { Lights.sync(light, false); return; }
    if (Lights.isOmni(light)) { attachOmni(light); return; }

    var name = light.name || 'Spot';
    var three = new THREE.SpotLight(new THREE.Color(Lights.DEFAULT_COLOR), 1);
    three.name = name + ' (luz)';
    three.castShadow = light.castShadow !== false;
    three.distance = 0;   // sem corte/atenuação por distância: intensidade constante no cone
    three.decay = 1;
    if (three.shadow) {
      three.shadow.mapSize.set(Lights.SHADOW_MAP_SIZE, Lights.SHADOW_MAP_SIZE);
      three.shadow.bias = -0.0005;
      three.shadow.normalBias = 0.02;
      if (three.shadow.camera) {
        three.shadow.camera.near = 0.5;
        three.shadow.camera.far = Lights.DEFAULT_LENGTH + Lights.SHADOW_FAR_PAD;
        three.shadow.camera.updateProjectionMatrix();
      }
    }
    three.target.name = name + ' (alvo)';
    light.three = three;

    var helper = new THREE.Group();
    helper.name = name + ' (auxiliar)';
    helper.userData.role = 'light-helper';

    var axis = helperLine(positionsAttribute([0, 0, 0, 0, 0, 0]), 0.55);
    axis.name = 'eixo';
    var cone = helperLine(coneGeometry(), 0.4);
    cone.name = 'cone';
    var sourceMarker = helperLine(crossGeometry(1.3), 0.95);
    sourceMarker.name = 'ponta-emissora';
    var targetMarker = helperLine(octahedronGeometry(1.1), 0.8);
    targetMarker.name = 'ponta-destino';

    helper.add(axis, cone, sourceMarker, targetMarker);
    helper.userData.axis = axis;
    helper.userData.cone = cone;
    helper.userData.sourceMarker = sourceMarker;
    helper.userData.targetMarker = targetMarker;
    light.helper = helper;

    Lights.sync(light, false);
  };

  /**
   * Aplica o estado da luz ao Three.js: ponta emissora/destino conforme o
   * sentido, cor, intensidade, ângulo, penumbra, frustum da sombra e o
   * gabarito (eixo, cone e marcadores). `selected` destaca o gabarito da luz
   * em edição no painel.
   * @param {Object} light
   * @param {boolean} [selected]
   */
  Lights.sync = function (light, selected) {
    if (!light || !light.three) { return; }
    if (Lights.isOmni(light)) { syncOmni(light, selected); return; }

    var three = light.three;
    var sense = light.sense < 0 ? -1 : 1;
    var source = sense > 0 ? light.origin : light.target;
    var dest = sense > 0 ? light.target : light.origin;
    var length = Lights.distanceBetween(light.origin, light.target);

    three.position.set(source.x, source.y, source.z);
    three.target.position.set(dest.x, dest.y, dest.z);
    three.target.updateMatrixWorld(true);
    three.color.set(light.color || Lights.DEFAULT_COLOR);
    three.intensity = Lights.clampIntensity(light.intensity);
    three.angle = THREE.MathUtils.degToRad(Lights.clampAngle(light.angle));
    three.penumbra = Lights.clampPenumbra(light.penumbra);
    three.castShadow = light.castShadow !== false;
    three.distance = 0;
    three.updateMatrixWorld(true);

    if (three.shadow && three.shadow.camera) {
      var cam = three.shadow.camera;
      var far = Math.max(length, 1) + Lights.SHADOW_FAR_PAD;
      if (Math.abs(cam.far - far) > 1e-6) {
        cam.far = far;
        cam.updateProjectionMatrix();
      }
    }

    var helper = light.helper;
    if (!helper) { return; }

    var opacity = selected ? 0.9 : 0.34;
    var colorValue = light.color || Lights.DEFAULT_COLOR;
    var data = helper.userData;

    data.axis.material.color.set(colorValue);
    data.axis.material.opacity = opacity;
    var axisPos = data.axis.geometry.attributes.position;
    axisPos.setXYZ(0, light.origin.x, light.origin.y, light.origin.z);
    axisPos.setXYZ(1, light.target.x, light.target.y, light.target.z);
    axisPos.needsUpdate = true;

    var cone = data.cone;
    cone.material.color.set(colorValue);
    cone.material.opacity = Math.max(opacity * 0.6, 0.2);
    cone.position.set(source.x, source.y, source.z);
    LOOK_TMP.set(dest.x, dest.y, dest.z);
    cone.lookAt(LOOK_TMP);
    var coneLength = Math.max(length, 0.01);
    var radius = Math.tan(three.angle) * coneLength;
    cone.scale.set(radius, radius, coneLength);

    var sourceMarker = data.sourceMarker;
    sourceMarker.material.color.set(colorValue);
    sourceMarker.material.opacity = opacity;
    sourceMarker.position.set(source.x, source.y, source.z);
    sourceMarker.scale.setScalar(selected ? 1 : 0.8);

    var targetMarker = data.targetMarker;
    targetMarker.material.color.set(colorValue);
    targetMarker.material.opacity = opacity * 0.85;
    targetMarker.position.set(dest.x, dest.y, dest.z);
    targetMarker.scale.setScalar(selected ? 1 : 0.8);
  };

  /**
   * Aplica o estado da luz omni ao Three.js: posição (origem), cor,
   * intensidade, sombra e o gabarito (anéis + cruz), que cresce/fica mais
   * visível quando a luz está selecionada.
   * @param {Object} light
   * @param {boolean} [selected]
   */
  function syncOmni(light, selected) {
    var three = light.three;
    var origin = light.origin;

    three.position.set(origin.x, origin.y, origin.z);
    three.color.set(light.color || Lights.DEFAULT_COLOR);
    three.intensity = Lights.clampIntensity(light.intensity);
    three.castShadow = light.castShadow !== false;
    three.distance = 0;
    three.decay = 1;
    three.updateMatrixWorld(true);

    if (three.shadow && three.shadow.camera) {
      var cam = three.shadow.camera;
      if (Math.abs(cam.far - Lights.OMNI_SHADOW_FAR) > 1e-6) {
        cam.far = Lights.OMNI_SHADOW_FAR;
        cam.updateProjectionMatrix();
      }
    }

    var helper = light.helper;
    if (!helper) { return; }

    var opacity = selected ? 0.9 : 0.34;
    var colorValue = light.color || Lights.DEFAULT_COLOR;
    var data = helper.userData;

    var rings = data.rings;
    if (rings) {
      rings.material.color.set(colorValue);
      rings.material.opacity = Math.max(opacity * 0.6, 0.2);
      rings.position.set(origin.x, origin.y, origin.z);
      rings.scale.setScalar(Lights.OMNI_RING_RADIUS);
    }

    var sourceMarker = data.sourceMarker;
    if (sourceMarker) {
      sourceMarker.material.color.set(colorValue);
      sourceMarker.material.opacity = opacity;
      sourceMarker.position.set(origin.x, origin.y, origin.z);
      sourceMarker.scale.setScalar(selected ? 1 : 0.8);
    }
  }

  /** Libera os objetos Three.js da luz (removendo dos pais em que estiverem). */
  Lights.dispose = function (light) {
    if (!light) { return; }

    var three = light.three;
    if (three) {
      if (three.parent) { three.parent.remove(three); }
      if (three.target && three.target.parent) { three.target.parent.remove(three.target); }
      if (three.shadow && three.shadow.map && three.shadow.map.dispose) {
        three.shadow.map.dispose();
      }
      if (three.shadow) { three.shadow.map = null; }
      if (three.dispose) { three.dispose(); }
    }

    var helper = light.helper;
    if (helper) {
      if (helper.parent) { helper.parent.remove(helper); }
      helper.traverse(function (child) {
        if (child.geometry && child.geometry.dispose) { child.geometry.dispose(); }
        if (child.material && child.material.dispose) { child.material.dispose(); }
      });
    }

    light.three = null;
    light.helper = null;
  };

  Dweb.Lights = Lights;

})(window);
