/* =====================================================================
 * 3Dweb — Viewport
 * Uma vista (Superior / Frontal / Lateral / Usuário) com sua câmera,
 * navegação própria, picking por raycast e arraste do sólido selecionado
 * (mover / rotacionar / escalar, conforme a ferramenta ativa).
 * As pontas (origem/destino) de uma luz spot e os pontos (posição/alvo) de
 * uma câmera também podem ser pegos e arrastados na vista (painel Modificar).
 * Qualquer vista pode ser substituída pela vista de uma câmera da cena
 * (`bindCamera`), usando uma PerspectiveCamera própria sincronizada com o
 * estado da câmera e bloqueando pan/zoom/órbita/enquadramento.
 * Todas as vistas compartilham um único WebGLRenderer (scissor test).
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var Store = Dweb.Store;

  /** Direção de visão (câmera -> alvo) e "up" de cada vista ortográfica. */
  var ORTHO_SETUP = {
    top:   { dir: new THREE.Vector3(0, -1, 0), up: new THREE.Vector3(0, 0, -1) },
    front: { dir: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0) },
    right: { dir: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0) }
  };

  var CAMERA_DISTANCE = 6000;

  /** Graus de rotação por pixel arrastado (ferramenta Rotacionar). */
  var ROTATE_DEG_PER_PIXEL = 0.5;
  /** Pixels por "dobra" da escala: 160 px => fator 2 (ferramenta Escalar). */
  var SCALE_PIXELS_PER_OCTAVE = 160;
  var SCALE_MIN = 0.01;
  var SCALE_MAX = 1000;

  /** Classe de cursor aplicada ao corpo da vista durante o arraste. */
  var DRAG_CLASS = {
    pan: 'panning',
    orbit: 'orbiting',
    move: 'dragging',
    rotate: 'rotating',
    scale: 'scaling',
    light: 'dragging',
    camera: 'dragging'
  };

  /** Rótulo do passo de histórico gravado ao soltar o objeto arrastado. */
  var DRAG_LABELS = {
    move: 'Mover sólido',
    rotate: 'Rotacionar sólido',
    scale: 'Escalar sólido',
    light: 'Mover ponta da luz',
    camera: 'Mover ponto da câmera'
  };

  /** Raio (pixels) para pegar as pontas de luz e de câmera na vista. */
  var LIGHT_END_PICK_PX = 12;
  var CAMERA_END_PICK_PX = 12;

  function clamp(value, min, max) {
    return value < min ? min : (value > max ? max : value);
  }

  /** Ferramenta de mouse ativa ('move' | 'rotate' | 'scale'). */
  function editTool() {
    var tool = Store.settings.editTool;
    return Store.EDIT_TOOLS.indexOf(tool) >= 0 ? tool : 'move';
  }

  /** Eixo da escala ativo ('all' | 'x' | 'y' | 'z') — ciclo do TAB. */
  function scaleAxis() {
    var axis = Store.settings.scaleAxis;
    return Store.SCALE_AXES.indexOf(axis) >= 0 ? axis : 'all';
  }

  /**
   * Eixo local efetivo da rotação nesta vista ('x' | 'y' | 'z'): exclui o
   * eixo da própria vista ortográfica (via `Store.getRotateAxis(viewId)`).
   * @param {Viewport} [vp]
   */
  function rotateAxis(vp) {
    var viewKey = vp && vp.rotateViewKey ? vp.rotateViewKey() : null;
    return Store.getRotateAxis(viewKey || undefined);
  }

  /** Vetor e quaternion temporários (projeção do eixo local na vista). */
  var AXIS_TMP = new THREE.Vector3();
  var QUAT_TMP = new THREE.Quaternion();
  var CAMERA_TARGET_TMP = new THREE.Vector3();

  /**
   * Direção do eixo local ('x' | 'y' | 'z') do sólido em coordenadas de
   * mundo — `mesh.scale` age nos eixos locais, que giram com a malha.
   * @returns {THREE.Vector3|null} null se o eixo não existe
   */
  function localAxisWorld(axis, solid) {
    if (axis === 'x') { AXIS_TMP.set(1, 0, 0); }
    else if (axis === 'y') { AXIS_TMP.set(0, 1, 0); }
    else if (axis === 'z') { AXIS_TMP.set(0, 0, 1); }
    else { return null; }

    if (solid && solid.mesh) {
      var mesh = solid.mesh;
      if (mesh.updateWorldMatrix) { mesh.updateWorldMatrix(true, false); }
      if (mesh.getWorldQuaternion) {
        mesh.getWorldQuaternion(QUAT_TMP);
        AXIS_TMP.applyQuaternion(QUAT_TMP);
      } else if (mesh.quaternion) {
        AXIS_TMP.applyQuaternion(mesh.quaternion);
      }
    }
    return AXIS_TMP;
  }

  /**
   * Centro geométrico do objeto nos eixos locais da malha (centro da caixa
   * envolvente da geometria). É o pivô da ferramenta Rotacionar: a malha gira
   * em torno dele, e não da origem/local da cena.
   * @returns {THREE.Vector3|null}
   */
  function solidLocalCenter(solid) {
    var mesh = solid && solid.mesh;
    var geometry = mesh && mesh.geometry;
    if (!geometry) { return null; }
    if (!geometry.boundingBox) { geometry.computeBoundingBox(); }
    if (!geometry.boundingBox) { return null; }
    return geometry.boundingBox.getCenter(new THREE.Vector3());
  }

  /** Centro geométrico do objeto em coordenadas de mundo. */
  function solidWorldCenter(solid) {
    var local = solidLocalCenter(solid);
    var mesh = solid && solid.mesh;
    if (!local || !mesh) { return null; }
    if (mesh.updateMatrixWorld) { mesh.updateMatrixWorld(true); }
    return local.applyMatrix4(mesh.matrixWorld);
  }

  /**
   * @param {{id:string, label:string, kind:string, pane:HTMLElement,
   *          body:HTMLElement, container:HTMLElement, scene:THREE.Scene}} opts
   */
  function Viewport(opts) {
    this.id = opts.id;
    this.label = opts.label || opts.id;
    this.kind = opts.kind || 'ortho';
    this.pane = opts.pane;
    this.body = opts.body;
    this.container = opts.container;
    this.scene = opts.scene;
    this.active = false;
    this.onActivate = opts.onActivate || null;
    this.onChange = opts.onChange || null;

    if (this.kind === 'ortho') {
      var setup = ORTHO_SETUP[this.id] || ORTHO_SETUP.front;
      this.dir = setup.dir.clone();
      this.upVector = setup.up.clone();
      this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, CAMERA_DISTANCE * 2);
      this.camera.up.copy(this.upVector);
      this.viewHeight = 120;
      this.zoomClamp = [0.01, 40000];
    } else {
      this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200000);
      this.zoomClamp = [2, 100000];
    }

    // vista substituída por uma câmera da cena (`bindCamera`): usa uma
    // PerspectiveCamera própria e blocos de navegação/zoom/enquadramento
    this.baseCamera = this.camera;
    this.boundCamera = null;
    this.boundCameraObj = new THREE.PerspectiveCamera(45, 1, 0.1, 200000);

    this.target = new THREE.Vector3(0, 0, 0);
    this.distance = 220;
    this.yaw = Math.PI * 0.28;
    this.pitch = Math.PI * 0.16;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.cameraRect = { left: 0, top: 0, width: 1, height: 1 };

    this.drag = null;
    this._scaleCursor = '';
    this._rotateTagKey = '';
    this.rotateTag = this.pane ? this.pane.querySelector('.vp-rotate-tag') : null;
    this.needsRender = true;

    this._bindEvents();
    this.updateCamera(1);
  }

  /* ------------------------------------------------------------------ */
  /* Câmera                                                             */
  /* ------------------------------------------------------------------ */

  /**
   * Substitui esta vista pela vista de uma câmera da cena (ou restaura a
   * vista original com `null`). A câmera de estado é lida a cada frame em
   * `updateCamera`, então mover posição/alvo/FOV atualiza a vista ao vivo.
   * @param {Object|null} camera estado da câmera (Store.cameras)
   */
  Viewport.prototype.bindCamera = function (camera) {
    if (!camera) {
      this.unbindCamera();
      return;
    }
    this.boundCamera = camera;
    this.camera = this.boundCameraObj;
    this.updateCamera(this.currentAspect());
  };

  /** Restaura a câmera original da vista (Superior/Frontal/Lateral/Usuário). */
  Viewport.prototype.unbindCamera = function () {
    if (!this.boundCamera && this.camera === this.baseCamera) { return false; }
    this.boundCamera = null;
    this.camera = this.baseCamera;
    this.updateCamera(this.currentAspect());
    return true;
  };

  /** A vista está exibindo a câmera de algum objeto? */
  Viewport.prototype.isCameraBound = function () {
    return !!this.boundCamera;
  };

  /** Sincroniza a PerspectiveCamera da vista com a câmera da cena. */
  Viewport.prototype.updateBoundCamera = function (aspect) {
    var ratio = (aspect && isFinite(aspect) && aspect > 0) ? aspect : 1;
    var cam = this.boundCameraObj;
    var state = this.boundCamera;
    if (!cam || !state) { return; }

    var fov = Number(state.fov);
    if (!isFinite(fov) || fov <= 0) { fov = 45; }
    cam.fov = Math.min(120, Math.max(10, fov));
    cam.aspect = ratio;
    cam.near = 0.1;
    cam.far = 200000;
    cam.position.set(state.position.x, state.position.y, state.position.z);
    cam.up.set(0, 1, 0);

    CAMERA_TARGET_TMP.set(state.target.x, state.target.y, state.target.z);
    this.distance = cam.position.distanceTo(CAMERA_TARGET_TMP);
    if (this.distance > 1e-6) {
      cam.lookAt(CAMERA_TARGET_TMP);
    } else {
      cam.quaternion.identity();
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  };

  /** Recalcula posição/orientação da câmera a partir do estado da vista. */
  Viewport.prototype.updateCamera = function (aspect) {
    var ratio = (aspect && isFinite(aspect) && aspect > 0) ? aspect : 1;

    if (this.boundCamera) {
      this.updateBoundCamera(ratio);
      this.updateScaleCursor();
      this.updateRotateTag();
      this.needsRender = true;
      return;
    }

    if (this.kind === 'ortho') {
      var halfH = this.viewHeight / 2;
      var halfW = halfH * ratio;

      this.camera.left = -halfW;
      this.camera.right = halfW;
      this.camera.top = halfH;
      this.camera.bottom = -halfH;
      this.camera.updateProjectionMatrix();

      this.camera.position.copy(this.target).addScaledVector(this.dir, -CAMERA_DISTANCE);
      this.camera.up.copy(this.upVector);
      this.camera.lookAt(this.target);
    } else {
      this.camera.aspect = ratio;
      this.camera.updateProjectionMatrix();

      var cp = Math.cos(this.pitch);
      this.camera.position.set(
        this.target.x + this.distance * cp * Math.sin(this.yaw),
        this.target.y + this.distance * Math.sin(this.pitch),
        this.target.z + this.distance * cp * Math.cos(this.yaw)
      );
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.target);
    }

    this.camera.updateMatrixWorld(true);
    this.updateScaleCursor();
    this.updateRotateTag();
    this.needsRender = true;
  };

  /** Fator de conversão pixel -> unidade de mundo no plano da vista. */
  Viewport.prototype.worldPerPixel = function () {
    var height = Math.max(this.cameraRect.height, 1);
    if (!this.boundCamera && this.kind === 'ortho') {
      return this.viewHeight / height;
    }
    var visibleHeight = 2 * this.distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    return visibleHeight / height;
  };

  /** Eixos de tela (direita/cima) em coordenadas de mundo. */
  Viewport.prototype.screenAxes = function () {
    var m = this.camera.matrixWorld;
    return {
      right: new THREE.Vector3().setFromMatrixColumn(m, 0).normalize(),
      up: new THREE.Vector3().setFromMatrixColumn(m, 1).normalize()
    };
  };

  /**
   * Direção do eixo da escala no plano DESTA vista, para o cursor acompanhar
   * o eixo ativo: projeta o eixo local do sólido nos eixos de tela e devolve
   * 'ew' (horizontal), 'ns' (vertical), 'nesw' (/), 'nwse' (\) ou 'depth'
   * (eixo quase perpendicular à vista, apontando para o observador).
   * Devolve '' para 'all' (escala uniforme, sem direção única).
   */
  Viewport.prototype.scaleCursor = function (axis, solid) {
    if (!axis || axis === 'all') { return ''; }

    var dir = localAxisWorld(axis, solid);
    if (!dir) { return ''; }

    var axes = this.screenAxes();
    var sx = dir.dot(axes.right);   // componente para a direita da tela
    var sy = dir.dot(axes.up);      // componente para cima da tela

    var len = Math.sqrt(sx * sx + sy * sy);
    if (len < 0.2) { return 'depth'; }

    var ax = Math.abs(sx);
    var ay = Math.abs(sy);
    if (ax > ay * 2) { return 'ew'; }
    if (ay > ax * 2) { return 'ns'; }

    // na tela o y cresce para baixo: "\" (nwse) quando x e y-descem juntos
    return (sx * -sy > 0) ? 'nwse' : 'nesw';
  };

  /**
   * Atualiza `data-scale-cursor` no corpo da vista (o CSS escolhe a seta).
   * Só existe com a ferramenta Escalar e um eixo X/Y/Z; durante o arraste vale
   * o eixo travado em `drag.scaleAxis`. Com 'all', outra ferramenta ou sem
   * seleção o atributo é removido e vale o cursor padrão da ferramenta.
   */
  Viewport.prototype.updateScaleCursor = function () {
    var code = '';

    if (editTool() === 'scale') {
      var axis = (this.drag && this.drag.mode === 'scale') ? this.drag.scaleAxis : scaleAxis();
      code = this.scaleCursor(axis, Store.getSelected());
    }

    if (code === this._scaleCursor) { return; }
    this._scaleCursor = code;

    if (code) { this.body.setAttribute('data-scale-cursor', code); }
    else { this.body.removeAttribute('data-scale-cursor'); }
  };

  /**
   * Chave de vista usada para escolher os eixos permitidos da rotação. Uma
   * câmera livre (ou a vista Usuário) não tem eixo ortográfico excluído.
   * @returns {string}
   */
  Viewport.prototype.rotateViewKey = function () {
    if (this.boundCamera || this.kind !== 'ortho') { return 'user'; }
    return this.id;
  };

  /** Eixo local efetivo da rotação nesta vista ('x' | 'y' | 'z'). */
  Viewport.prototype.getRotateAxis = function () {
    return rotateAxis(this);
  };

  /**
   * Atualiza a etiqueta do eixo da rotação no canto da vista (só visível com
   * a ferramenta Rotacionar). Durante o arraste mostra o eixo travado em
   * `drag.rotateAxis`; fora dele, o eixo efetivo desta vista (respeitando os
   * eixos permitidos: X/Y na Frontal, X/Z na Superior, Y/Z na Lateral).
   */
  Viewport.prototype.updateRotateTag = function () {
    if (!this.rotateTag) { return; }

    var tool = editTool();
    var axis = (this.drag && this.drag.mode === 'rotate') ? this.drag.rotateAxis : rotateAxis(this);
    var key = tool + ':' + axis;
    if (key === this._rotateTagKey) { return; }
    this._rotateTagKey = key;

    this.rotateTag.setAttribute('data-axis', axis);
    this.rotateTag.textContent = 'Rotação: ' + axis.toUpperCase();
    this.rotateTag.hidden = (tool !== 'rotate');
  };


  /* ------------------------------------------------------------------ */
  /* Navegação                                                          */
  /* ------------------------------------------------------------------ */

  Viewport.prototype.pan = function (dxPixels, dyPixels) {
    if (this.boundCamera) { return; }   // vista da câmera: posição vem da câmera
    var wpp = this.worldPerPixel();
    var axes = this.screenAxes();
    this.target.addScaledVector(axes.right, -dxPixels * wpp);
    this.target.addScaledVector(axes.up, dyPixels * wpp);
    this.needsRender = true;
  };

  Viewport.prototype.zoom = function (factor) {
    if (this.boundCamera) { return; }   // FOV/zoom pertencem à câmera no painel
    if (this.kind === 'ortho') {
      this.viewHeight = clamp(this.viewHeight * factor, this.zoomClamp[0], this.zoomClamp[1]);
    } else {
      this.distance = clamp(this.distance * factor, this.zoomClamp[0], this.zoomClamp[1]);
    }
    this.needsRender = true;
  };

  Viewport.prototype.orbit = function (dxPixels, dyPixels) {
    if (this.boundCamera || this.kind !== 'persp') { return; }
    this.yaw -= dxPixels * 0.008;
    this.pitch = clamp(this.pitch + dyPixels * 0.008, -1.45, 1.45);
    this.needsRender = true;
  };

  /** Extensão da caixa projetada nos eixos de tela. */
  function screenExtents(box, axes) {
    var min = box.min, max = box.max;
    var xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    var v = new THREE.Vector3();

    for (var i = 0; i < 8; i++) {
      v.set(
        (i & 1) ? max.x : min.x,
        (i & 2) ? max.y : min.y,
        (i & 4) ? max.z : min.z
      );
      var x = v.dot(axes.right);
      var y = v.dot(axes.up);
      if (x < xMin) { xMin = x; }
      if (x > xMax) { xMax = x; }
      if (y < yMin) { yMin = y; }
      if (y > yMax) { yMax = y; }
    }
    return { x: xMax - xMin, y: yMax - yMin };
  }

  /**
   * Enquadra uma caixa (coordenadas de mundo) nesta vista.
   * @param {THREE.Box3|null} box
   * @param {number} [aspectOverride] aspecto a usar (padrão: o da vista na tela)
   */
  Viewport.prototype.frameBox = function (box, aspectOverride) {
    if (this.boundCamera) {
      this.needsRender = true;
      return;   // vista da câmera mantém posição/alvo definidos no painel
    }

    var aspect = (aspectOverride && isFinite(aspectOverride) && aspectOverride > 0)
      ? aspectOverride
      : this.currentAspect();

    if (!box || box.isEmpty()) {
      this.target.set(0, 0, 0);
      if (this.kind === 'ortho') { this.viewHeight = 120; } else { this.distance = 220; }
      this.updateCamera(aspect);
      return;
    }

    var center = box.getCenter(new THREE.Vector3());
    var sphereRadius = Math.max(box.getSize(new THREE.Vector3()).length() * 0.5, 0.001);
    this.target.copy(center);

    if (this.kind === 'ortho') {
      var axes = this.screenAxes();
      var ext = screenExtents(box, axes);
      // altura suficiente para caber largura e altura (com folga de 35%)
      this.viewHeight = clamp(
        Math.max(ext.y, ext.x / Math.max(aspect, 0.0001), 0.001) * 1.35,
        this.zoomClamp[0],
        this.zoomClamp[1]
      );
    } else {
      var fovRad = THREE.MathUtils.degToRad(this.camera.fov);
      this.distance = clamp(
        sphereRadius / Math.sin(fovRad / 2) * 1.35,
        this.zoomClamp[0],
        this.zoomClamp[1]
      );
    }
    this.updateCamera(aspect);
  };

  Viewport.prototype.currentAspect = function () {
    var rect = this.body.getBoundingClientRect();
    if (!rect.width || !rect.height) { return 1; }
    return rect.width / rect.height;
  };

  /* ------------------------------------------------------------------ */
  /* Picking                                                            */
  /* ------------------------------------------------------------------ */

  /** Converte coordenadas do evento em NDC dentro desta vista. */
  Viewport.prototype.toNDC = function (clientX, clientY) {
    var rect = this.cameraRect;
    this.pointer.x = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
    return this.pointer;
  };

  /**
   * Sólido sob o cursor (ou null).
   * @returns {{solid:Object, point:THREE.Vector3, distance:number}|null}
   */
  Viewport.prototype.pick = function (clientX, clientY) {
    var meshes = [], solids = Store.visibleSolids(), i;

    for (i = 0; i < solids.length; i++) {
      meshes.push(solids[i].mesh);
    }
    if (!meshes.length) { return null; }

    this.updateCamera(this.currentAspect());
    this.raycaster.setFromCamera(this.toNDC(clientX, clientY), this.camera);

    var hits = this.raycaster.intersectObjects(meshes, false);
    if (!hits.length) { return null; }

    var hit = hits[0];
    var solid = null;
    for (i = 0; i < solids.length; i++) {
      if (solids[i].mesh === hit.object) { solid = solids[i]; break; }
    }
    if (!solid) { return null; }
    return { solid: solid, point: hit.point.clone(), distance: hit.distance };
  };

  /**
   * Ponta (origem/destino) de luz sob o cursor, em pixels da vista. A luz
   * omni só tem a origem (posição); a spot tem origem e destino. As pontas
   * são projetadas na tela (funciona em qualquer vista e zoom, sem depender
   * do tamanho do marcador no mundo): a luz selecionada tem prioridade e,
   * entre as demais, vale a ponta mais próxima do clique.
   * @returns {{light:Object, end:'origin'|'target', distance:number}|null}
   */
  Viewport.prototype.pickLightEnd = function (clientX, clientY) {
    var lights = Store.lights;
    if (!lights.length) { return null; }

    this.updateCamera(this.currentAspect());

    var rect = this.cameraRect;
    var cam = this.camera;
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

    var best = null;
    var bestDistance = Infinity;
    var p = new THREE.Vector3();
    var view = new THREE.Vector3();

    function test(light, end) {
      var point = end === 'origin' ? light.origin : light.target;
      if (!point) { return; }

      // atrás da câmera ou fora do frustum em profundidade: não é clicável
      view.set(point.x, point.y, point.z).applyMatrix4(cam.matrixWorldInverse);
      if (view.z > -cam.near || view.z < -cam.far) { return; }

      p.set(point.x, point.y, point.z).project(cam);
      if (p.z < -1 || p.z > 1) { return; }

      var sx = rect.left + (p.x + 1) * 0.5 * rect.width;
      var sy = rect.top + (1 - p.y) * 0.5 * rect.height;
      var dx = sx - clientX;
      var dy = sy - clientY;
      var distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > LIGHT_END_PICK_PX || distance >= bestDistance) { return; }

      bestDistance = distance;
      best = { light: light, end: end, distance: distance };
    }

    var i;
    // a luz selecionada ganha prioridade sobre as demais
    for (i = 0; i < lights.length; i++) {
      if (lights[i].id !== Store.selectedLightId) { continue; }
      test(lights[i], 'origin');
      test(lights[i], 'target');
      if (best) { return best; }
    }
    for (i = 0; i < lights.length; i++) {
      if (lights[i].id === Store.selectedLightId) { continue; }
      test(lights[i], 'origin');
      test(lights[i], 'target');
    }
    return best;
  };

  /**
   * Ponto (posição/alvo) de câmera sob o cursor, em pixels da vista. A câmera
   * selecionada tem prioridade; entre as demais, vale o ponto mais próximo.
   * @returns {{camera:Object, end:'position'|'target', distance:number}|null}
   */
  Viewport.prototype.pickCameraPoint = function (clientX, clientY) {
    var cameras = Store.cameras;
    if (!cameras.length) { return null; }

    this.updateCamera(this.currentAspect());

    var rect = this.cameraRect;
    var cam = this.camera;
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

    var best = null;
    var bestDistance = Infinity;
    var p = new THREE.Vector3();
    var view = new THREE.Vector3();

    function test(camera, end) {
      var point = end === 'position' ? camera.position : camera.target;
      if (!point) { return; }

      view.set(point.x, point.y, point.z).applyMatrix4(cam.matrixWorldInverse);
      if (view.z > -cam.near || view.z < -cam.far) { return; }

      p.set(point.x, point.y, point.z).project(cam);
      if (p.z < -1 || p.z > 1) { return; }

      var sx = rect.left + (p.x + 1) * 0.5 * rect.width;
      var sy = rect.top + (1 - p.y) * 0.5 * rect.height;
      var dx = sx - clientX;
      var dy = sy - clientY;
      var distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > CAMERA_END_PICK_PX || distance >= bestDistance) { return; }

      bestDistance = distance;
      best = { camera: camera, end: end, distance: distance };
    }

    var i;
    for (i = 0; i < cameras.length; i++) {
      if (cameras[i].id !== Store.selectedCameraId) { continue; }
      test(cameras[i], 'position');
      test(cameras[i], 'target');
      if (best) { return best; }
    }
    for (i = 0; i < cameras.length; i++) {
      if (cameras[i].id === Store.selectedCameraId) { continue; }
      test(cameras[i], 'position');
      test(cameras[i], 'target');
    }
    return best;
  };


  /* ------------------------------------------------------------------ */
  /* Ativação / notificações                                            */
  /* ------------------------------------------------------------------ */

  Viewport.prototype.setActive = function () {
    if (this.active) { return; }
    this.active = true;
    if (this.onActivate) { this.onActivate(this); }
  };

  Viewport.prototype.deactivate = function () {
    this.active = false;
  };

  Viewport.prototype.refreshRect = function () {
    this.cameraRect = this.body.getBoundingClientRect();
    return this.cameraRect;
  };

  Viewport.prototype.notifyChange = function () {
    if (this.onChange) { this.onChange(this); }
  };

  /* ------------------------------------------------------------------ */
  /* Eventos de ponteiro                                                */
  /* ------------------------------------------------------------------ */

  Viewport.prototype._bindEvents = function () {
    var self = this;

    this._handlers = {
      down: function (ev) { self.handlePointerDown(ev); },
      move: function (ev) { self.handlePointerMove(ev); },
      up: function (ev) { self.handlePointerUp(ev); },
      wheel: function (ev) { self.handleWheel(ev); },
      contextmenu: function (ev) { ev.preventDefault(); },
      dblclick: function (ev) {
        ev.preventDefault();
        // enquadra todo o conteúdo, como o botão Enquadrar (inclui as luzes)
        self.frameBox(Store.contentBounds(false, true));
        self.updateCamera(self.currentAspect());
        self.notifyChange();
      }
    };

    this.body.addEventListener('pointerdown', this._handlers.down);
    this.body.addEventListener('wheel', this._handlers.wheel, { passive: false });
    this.body.addEventListener('contextmenu', this._handlers.contextmenu);
    this.body.addEventListener('dblclick', this._handlers.dblclick);

    window.addEventListener('pointermove', this._handlers.move);
    window.addEventListener('pointerup', this._handlers.up);
    window.addEventListener('pointercancel', this._handlers.up);
  };

  Viewport.prototype.handlePointerDown = function (ev) {
    this.setActive();
    this.refreshRect();

    var button = ev.button;
    var mode = null;

    if (button === 1) {
      mode = 'pan';
    } else if (button === 2) {
      mode = (this.kind === 'persp') ? 'orbit' : 'pan';
    } else if (button === 0) {
      if (ev.altKey && this.kind === 'persp') {
        mode = 'orbit';
      } else {
        var additive = ev.ctrlKey || ev.metaKey;
        // pontas de luz e de câmera ganham prioridade sobre o sólido
        var lightHit = additive ? null : this.pickLightEnd(ev.clientX, ev.clientY);
        var cameraHit = additive ? null : this.pickCameraPoint(ev.clientX, ev.clientY);
        if (lightHit && cameraHit) {
          var lightSelected = lightHit.light.id === Store.selectedLightId;
          var cameraSelected = cameraHit.camera.id === Store.selectedCameraId;
          if (cameraSelected && !lightSelected) { lightHit = null; }
          else if (lightSelected && !cameraSelected) { cameraHit = null; }
          else if (cameraHit.distance <= lightHit.distance) { lightHit = null; }
          else { cameraHit = null; }
        }
        if (cameraHit) {
          // clicar/arrastar o ponto seleciona a câmera e move no painel Modificar
          Store.selectCamera(cameraHit.camera.id);
          mode = 'camera';
        } else if (lightHit) {
          // clicar/arrastar a ponta seleciona a luz e move a ponta no painel Modificar
          Store.selectLight(lightHit.light.id);
          mode = 'light';
        } else {
          var hit = this.pick(ev.clientX, ev.clientY);
          if (hit && additive) {
            // Ctrl+clique: soma/retira o sólido da seleção (Anexar), sem arrastar
            ev.preventDefault();
            Store.toggleSelect(hit.solid.id);
            this.needsRender = true;
            this.notifyChange();
            return;
          }
          if (hit) {
            Store.select(hit.solid.id);
            // move / rotate / scale: a ferramenta vem do painel Modificar
            mode = editTool();
          } else {
            if (!additive) {
              Store.select(null);
              Store.selectLight(null);
              Store.selectCamera(null);
            }
            mode = 'pan';
          }
        }
      }
    }

    if (!mode) { return; }
    ev.preventDefault();

    var selected = (mode === 'pan' || mode === 'orbit' || mode === 'light' || mode === 'camera')
      ? null
      : Store.getSelected();

    this.drag = {
      mode: mode,
      pointerId: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      lastX: ev.clientX,
      lastY: ev.clientY,
      moved: false,
      solid: selected,
      startPos: selected ? selected.mesh.position.clone() : null,
      startQuat: selected ? selected.mesh.quaternion.clone() : null,
      startScale: selected ? selected.mesh.scale.clone() : null,
      scaleAxis: scaleAxis(),   // fixado no início do arraste (TAB vale para o próximo)
      rotateAxis: rotateAxis(this), // eixo local permitido nesta vista, fixado no início do arraste
      startCenter: (mode === 'rotate' && selected) ? solidWorldCenter(selected) : null,
      localCenter: (mode === 'rotate' && selected) ? solidLocalCenter(selected) : null,
      wpp: this.worldPerPixel(),
      axes: this.screenAxes(),
      lightId: null,
      lightEnd: null,
      startLightPos: null,
      cameraId: null,
      cameraEnd: null,
      startCameraPos: null
    };

    if (mode === 'light' && lightHit) {
      var endPoint = lightHit.end === 'origin' ? lightHit.light.origin : lightHit.light.target;
      this.drag.lightId = lightHit.light.id;
      this.drag.lightEnd = lightHit.end;
      this.drag.startLightPos = new THREE.Vector3(endPoint.x, endPoint.y, endPoint.z);
    }
    if (mode === 'camera' && cameraHit) {
      var cameraPoint = cameraHit.end === 'position'
        ? cameraHit.camera.position : cameraHit.camera.target;
      this.drag.cameraId = cameraHit.camera.id;
      this.drag.cameraEnd = cameraHit.end;
      this.drag.startCameraPos = new THREE.Vector3(cameraPoint.x, cameraPoint.y, cameraPoint.z);
    }

    this.body.classList.add(DRAG_CLASS[mode] || 'dragging');
    this.updateScaleCursor();   // eixo travado no arraste vale já no gesto
    this.updateRotateTag();

    try { this.body.setPointerCapture(ev.pointerId); } catch (e) { /* ignorado */ }
  };

  Viewport.prototype.handlePointerMove = function (ev) {
    var d = this.drag;
    if (!d || d.pointerId !== ev.pointerId) { return; }

    var dx = ev.clientX - d.lastX;
    var dy = ev.clientY - d.lastY;
    d.lastX = ev.clientX;
    d.lastY = ev.clientY;

    if (!d.moved && (Math.abs(ev.clientX - d.startX) + Math.abs(ev.clientY - d.startY)) > 2) {
      d.moved = true;
    }

    if (d.mode === 'pan') {
      this.pan(dx, dy);
      this.updateCamera(this.currentAspect());
    } else if (d.mode === 'orbit') {
      this.orbit(dx, dy);
      this.updateCamera(this.currentAspect());
    } else if (d.mode === 'move') {
      this.dragSolid(ev);
    } else if (d.mode === 'rotate') {
      this.rotateSolid(ev);
    } else if (d.mode === 'scale') {
      this.scaleSolid(ev);
    } else if (d.mode === 'light') {
      this.dragLightEnd(ev);
    } else if (d.mode === 'camera') {
      this.dragCameraEnd(ev);
    }

    this.needsRender = true;
    this.notifyChange();
  };

  /**
   * Posição no plano desta vista a partir do deslocamento total do arraste
   * (`drag.startX/startY` até o cursor atual), com o Snap aplicado apenas nos
   * eixos que realmente se moveram — não "puxa" a profundidade da vista.
   * @param {Object} d estado do arraste (`axes`, `wpp`)
   * @param {PointerEvent} ev
   * @param {THREE.Vector3} startPos posição inicial (não é alterada)
   * @param {Function} [snapFn] função de snap (padrão: `Store.snapValue`)
   * @returns {THREE.Vector3}
   */
  Viewport.prototype.dragPlanePoint = function (d, ev, startPos, snapFn) {
    var totalX = ev.clientX - d.startX;
    var totalY = ev.clientY - d.startY;

    var pos = startPos.clone()
      .addScaledVector(d.axes.right, totalX * d.wpp)
      .addScaledVector(d.axes.up, -totalY * d.wpp);

    if (Store.settings.snapEnabled) {
      var snap = typeof snapFn === 'function' ? snapFn : Store.snapValue;
      var moveX = d.axes.right.x * totalX * d.wpp - d.axes.up.x * totalY * d.wpp;
      var moveY = d.axes.right.y * totalX * d.wpp - d.axes.up.y * totalY * d.wpp;
      var moveZ = d.axes.right.z * totalX * d.wpp - d.axes.up.z * totalY * d.wpp;

      // arredonda apenas os eixos que realmente se moveram
      if (Math.abs(moveX) > 1e-9) { pos.x = snap(pos.x); }
      if (Math.abs(moveY) > 1e-9) { pos.y = snap(pos.y); }
      if (Math.abs(moveZ) > 1e-9) { pos.z = snap(pos.z); }
    }

    return pos;
  };

  /**
   * Arrasta o sólido selecionado no plano desta vista. O snap usa o
   * intervalo de movimento escolhido no painel Modificar (1–10).
   */
  Viewport.prototype.dragSolid = function (ev) {
    var d = this.drag;
    if (!d || !d.solid || !d.startPos) { return; }

    var pos = this.dragPlanePoint(d, ev, d.startPos, Store.moveSnapValue);
    d.solid.mesh.position.copy(pos);
    Store.touchTransform(d.solid);
  };

  /**
   * Arrasta uma ponta (origem ou destino) da luz spot no plano desta vista
   * (painel Modificar). A outra ponta fica parada; o vetor de direção é
   * recalculado pelo Store. O histórico recebe um passo só ao soltar.
   */
  Viewport.prototype.dragLightEnd = function (ev) {
    var d = this.drag;
    if (!d || !d.lightId || !d.lightEnd || !d.startLightPos) { return; }

    var pos = this.dragPlanePoint(d, ev, d.startLightPos);
    Store.moveLightEnd(d.lightId, d.lightEnd, pos);
  };

  /**
   * Arrasta a posição ou o alvo da câmera no plano desta vista (painel
   * Modificar). O outro ponto fica parado; a vista da câmera acompanha ao
   * vivo. O histórico recebe um passo só ao soltar.
   */
  Viewport.prototype.dragCameraEnd = function (ev) {
    var d = this.drag;
    if (!d || !d.cameraId || !d.cameraEnd || !d.startCameraPos) { return; }

    var pos = this.dragPlanePoint(d, ev, d.startCameraPos);
    Store.moveCameraEnd(d.cameraId, d.cameraEnd, pos);
  };

  /**
   * Gira o sólido selecionado arrastando o mouse em torno do **próprio centro**
   * do objeto e de um dos seus **eixos locais** permitidos na vista (X/Y na
   * Frontal, X/Z na Superior, Y/Z na Lateral; X/Y/Z na Usuário, escolhido com
   * TAB). O deslocamento horizontal/vertical soma o ângulo (direita/baixo gira
   * no sentido positivo do eixo), sempre medido a partir do estado do
   * `pointerdown` (sem deriva acumulada); com o snap ligado, arredonda em
   * `snapStep` graus. A posição da malha é recalculada para que o centro
   * geométrico do objeto fique parado no mundo.
   */
  Viewport.prototype.rotateSolid = function (ev) {
    var d = this.drag;
    if (!d || !d.solid || !d.startQuat) { return; }

    var mesh = d.solid.mesh;
    var axisName = d.rotateAxis || rotateAxis(this);
    var localAxis = new THREE.Vector3(
      axisName === 'x' ? 1 : 0,
      axisName === 'y' ? 1 : 0,
      axisName === 'z' ? 1 : 0
    );
    // eixo local do sólido no estado inicial do arraste, em coordenadas de mundo
    var worldAxis = localAxis.applyQuaternion(d.startQuat).normalize();

    var total = (ev.clientX - d.startX) + (ev.clientY - d.startY);
    var angle = total * THREE.MathUtils.degToRad(ROTATE_DEG_PER_PIXEL);

    var step = Store.settings.snapStep;
    if (Store.settings.snapEnabled && step > 0) {
      var stepRad = THREE.MathUtils.degToRad(step);
      angle = Math.round(angle / stepRad) * stepRad;
    }

    var nextQuat = d.startQuat.clone().premultiply(
      new THREE.Quaternion().setFromAxisAngle(worldAxis, angle)
    );
    mesh.quaternion.copy(nextQuat);

    // pivô: mantém o centro geométrico do objeto no mesmo lugar do mundo
    if (d.startCenter && d.localCenter) {
      var localScaled = d.localCenter.clone().multiply(d.startScale || mesh.scale);
      var offset = localScaled.applyQuaternion(nextQuat);
      mesh.position.copy(d.startCenter).sub(offset);
    }

    Store.touchTransform(d.solid);
  };

  /**
   * Escala pelo mouse: arrastar para a direita (ou para cima) aumenta, para a
   * esquerda (ou para baixo) reduz, em passos multiplicativos
   * (`SCALE_PIXELS_PER_OCTAVE` px = 2x). O snap não se aplica à escala.
   * O eixo afetado vem de `drag.scaleAxis` (ciclo do TAB: todos -> X -> Y -> Z);
   * os demais eixos mantêm o valor do início do arraste.
   */
  Viewport.prototype.scaleSolid = function (ev) {
    var d = this.drag;
    if (!d || !d.solid || !d.startScale) { return; }

    var total = (ev.clientX - d.startX) - (ev.clientY - d.startY);
    var factor = Math.pow(2, total / SCALE_PIXELS_PER_OCTAVE);
    var axis = d.scaleAxis || 'all';

    var sx = d.startScale.x;
    var sy = d.startScale.y;
    var sz = d.startScale.z;

    if (axis === 'all' || axis === 'x') { sx = clamp(sx * factor, SCALE_MIN, SCALE_MAX); }
    if (axis === 'all' || axis === 'y') { sy = clamp(sy * factor, SCALE_MIN, SCALE_MAX); }
    if (axis === 'all' || axis === 'z') { sz = clamp(sz * factor, SCALE_MIN, SCALE_MAX); }

    d.solid.mesh.scale.set(sx, sy, sz);
    Store.touchTransform(d.solid);
  };

  Viewport.prototype.handlePointerUp = function (ev) {
    var d = this.drag;
    if (!d || d.pointerId !== ev.pointerId) { return; }

    this.body.classList.remove('panning', 'orbiting', 'dragging', 'rotating', 'scaling');
    try { this.body.releasePointerCapture(ev.pointerId); } catch (e) { /* ignorado */ }

    // um passo só no histórico por arraste (os pointermove não gravam)
    if (d.moved) {
      if (d.mode === 'light' && d.lightId) {
        Store.commit(DRAG_LABELS.light);
      } else if (d.mode === 'camera' && d.cameraId) {
        Store.commit(DRAG_LABELS.camera);
      } else if (d.solid && DRAG_LABELS[d.mode]) {
        Store.commit(DRAG_LABELS[d.mode]);
      }
    }

    this.drag = null;
    this.updateCamera(this.currentAspect());
    this.needsRender = true;
  };

  Viewport.prototype.handleWheel = function (ev) {
    ev.preventDefault();
    this.setActive();
    this.refreshRect();

    var factor = ev.deltaY > 0 ? 1.12 : (1 / 1.12);
    this.zoom(factor);
    this.updateCamera(this.currentAspect());
    this.notifyChange();
  };

  /* ------------------------------------------------------------------ */
  /* Render (scissor por vista)                                         */
  /* ------------------------------------------------------------------ */

  /**
   * Desenha esta vista usando o renderer compartilhado.
   * @param {THREE.WebGLRenderer} renderer
   * @param {number} containerHeight altura do container em px CSS
   * @returns {boolean} true se desenhou
   */
  Viewport.prototype.render = function (renderer, containerHeight) {
    var bodyRect = this.body.getBoundingClientRect();
    if (bodyRect.width < 2 || bodyRect.height < 2) { return false; }

    var containerRect = this.container.getBoundingClientRect();
    var x = bodyRect.left - containerRect.left;
    var y = bodyRect.top - containerRect.top;
    var w = bodyRect.width;
    var h = bodyRect.height;

    this.cameraRect = bodyRect;

    var aspect = w / h;
    if (this.boundCamera) {
      // vista da câmera: acompanha posição/alvo/FOV da câmera a cada frame
      this._lastAspect = aspect;
      this.updateCamera(aspect);
    } else if (this._lastAspect !== aspect) {
      this._lastAspect = aspect;
      this.updateCamera(aspect);
    }

    var glY = containerHeight - y - h;
    renderer.setViewport(x, glY, w, h);
    renderer.setScissor(x, glY, w, h);
    renderer.setScissorTest(true);

    var bg = Store.settings.backgrounds[this.id] || '#161b23';
    renderer.setClearColor(new THREE.Color(bg), 1);
    renderer.render(this.scene, this.camera);

    this.needsRender = false;
    return true;
  };

  Dweb.Viewport = Viewport;

})(window);


