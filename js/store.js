/* =====================================================================
 * 3Dweb — Store (estado central)
 * Mantém sólidos, seleção, configurações de aparência e a cena Three.js.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var Store = {};
  var Primitives = Dweb.Primitives;
  var Materials = Dweb.Materials;
  var Lights = Dweb.Lights;
  var Cameras = Dweb.Cameras;
  var CSG = Dweb.CSG;

  var STORAGE_KEY = 'dweb.settings.v1';

  /* ------------------------------------------------------------------ */
  /* Padrões                                                            */
  /* ------------------------------------------------------------------ */

  /** Ferramentas aplicadas ao arrastar o sólido selecionado com o mouse. */
  Store.EDIT_TOOLS = ['move', 'rotate', 'scale'];

  /** Eixos da escala no arraste (ciclo do TAB): todos -> X -> Y -> Z. */
  Store.SCALE_AXES = ['all', 'x', 'y', 'z'];

  /** Eixos da rotação no arraste (ciclo do TAB): X -> Y -> Z. */
  Store.ROTATE_AXES = ['x', 'y', 'z'];

  /** Cor padrão da linha amarela que contorna o sólido selecionado (realce). */
  Store.SELECTION_COLOR = '#ffb020';

  /** Faixa do intervalo de movimento dos sólidos (1 = menor, 10 = maior). */
  Store.MOVE_INTERVAL_MIN = 1;
  Store.MOVE_INTERVAL_MAX = 10;

  /** Normaliza o intervalo de movimento para inteiro dentro da faixa 1–10. */
  function normalizeMoveInterval(value) {
    var level = Math.round(Number(value));
    if (!isFinite(level)) { return Store.DEFAULTS.moveInterval; }
    return Math.min(Store.MOVE_INTERVAL_MAX, Math.max(Store.MOVE_INTERVAL_MIN, level));
  }

  /**
   * Eixos locais permitidos para girar em cada vista: o eixo da própria vista
   * ortográfica fica de fora (Superior = vista do Y, Frontal = vista do Z,
   * Lateral = vista do X). A vista Usuário (e uma câmera livre) aceita os três.
   */
  Store.ROTATE_AXES_BY_VIEW = {
    top: ['x', 'z'],
    front: ['x', 'y'],
    right: ['y', 'z'],
    user: ['x', 'y', 'z']
  };

  Store.DEFAULTS = {
    backgrounds: { top: '#161b23', front: '#161b23', right: '#161b23', user: '#101419' },
    meshColor: '#b7c2d2',
    wireColor: '#0d1117',
    gridColor: '#39434f',
    accentColor: Store.SELECTION_COLOR,
    ambient: 0.40,
    keyLight: 0.70,
    displayMode: 'shaded',
    showGrid: true,
    snapEnabled: true,
    snapStep: 1,
    moveInterval: 1,
    editTool: 'move',
    scaleAxis: 'all',
    rotateAxis: 'y',
    language: 'pt'
  };

  function cloneSettings(src) {
    return {
      backgrounds: {
        top: src.backgrounds.top,
        front: src.backgrounds.front,
        right: src.backgrounds.right,
        user: src.backgrounds.user
      },
      meshColor: src.meshColor,
      wireColor: src.wireColor,
      gridColor: src.gridColor,
      accentColor: src.accentColor,
      ambient: src.ambient,
      keyLight: src.keyLight,
      displayMode: src.displayMode,
      showGrid: src.showGrid,
      snapEnabled: src.snapEnabled,
      snapStep: src.snapStep,
      moveInterval: normalizeMoveInterval(src.moveInterval),
      editTool: Store.EDIT_TOOLS.indexOf(src.editTool) >= 0 ? src.editTool : 'move',
      scaleAxis: Store.SCALE_AXES.indexOf(src.scaleAxis) >= 0 ? src.scaleAxis : 'all',
      rotateAxis: Store.ROTATE_AXES.indexOf(src.rotateAxis) >= 0 ? src.rotateAxis : 'y',
      language: normalizeLanguage(src.language)
    };
  }

  /** Idioma da interface ('pt' | 'en'; qualquer outro valor cai no padrão). */
  function normalizeLanguage(value) {
    return String(value || '').toLowerCase() === 'en' ? 'en' : 'pt';
  }

  /* ------------------------------------------------------------------ */
  /* Estado                                                             */
  /* ------------------------------------------------------------------ */

  Store.settings = cloneSettings(Store.DEFAULTS);
  Store.solids = [];
  Store.selectionId = null;
  /** Seleção ordenada: o primeiro id é a âncora (base) de `selectionId`. */
  Store.selectionIds = [];
  Store.scene = null;
  Store.solidsGroup = null;
  Store.grid = null;
  Store.axes = null;
  Store.ambientLight = null;
  Store.keyLightObj = null;
  Store.fillLightObj = null;
  /** Luzes da cena (spot e omni; ver `Store.addSpotLight`/`Store.addOmniLight`) e a luz em edição no painel. */
  Store.lights = [];
  Store.lightsGroup = null;
  Store.lightHelpersGroup = null;
  Store.selectedLightId = null;

  /** Vistas que podem exibir a câmera (ids das 4 janelas). */
  Store.VIEW_IDS = ['top', 'front', 'right', 'user'];
  /** Câmeras criadas pelo usuário e a câmera em edição no painel. */
  Store.cameras = [];
  Store.cameraHelpersGroup = null;
  Store.selectedCameraId = null;
  /** Câmera exibida em cada vista (null = vista original). */
  Store.cameraViews = { top: null, front: null, right: null, user: null };

  var seqId = 0;
  var counters = {};
  var lightSeq = 0;
  var lightNameCounters = {};
  var cameraSeq = 0;
  var cameraNameCounters = {};

  /* ------------------------------------------------------------------ */
  /* Eventos simples                                                    */
  /* ------------------------------------------------------------------ */

  var listeners = {};

  Store.on = function (event, fn) {
    (listeners[event] = listeners[event] || []).push(fn);
    return Store;
  };

  Store.emit = function (event, payload) {
    var list = listeners[event];
    if (!list) { return; }
    for (var i = 0; i < list.length; i++) { list[i](payload); }
  };

  /* ------------------------------------------------------------------ */
  /* Persistência das configurações                                     */
  /* ------------------------------------------------------------------ */

  var saveTimer = null;

  Store.saveSettings = function () {
    if (saveTimer) { clearTimeout(saveTimer); }
    saveTimer = setTimeout(function () {
      saveTimer = null;
      try {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(Store.settings));
      } catch (e) { /* modo privado / cota */ }
    }, 200);
  };

  Store.loadSettings = function () {
    var raw = null;
    try { raw = global.localStorage.getItem(STORAGE_KEY); } catch (e) { raw = null; }
    if (!raw) { return false; }

    var data;
    try { data = JSON.parse(raw); } catch (e) { return false; }
    if (!data || typeof data !== 'object') { return false; }

    var merged = cloneSettings(Store.DEFAULTS);
    if (data.backgrounds && typeof data.backgrounds === 'object') {
      ['top', 'front', 'right', 'user'].forEach(function (key) {
        if (typeof data.backgrounds[key] === 'string') { merged.backgrounds[key] = data.backgrounds[key]; }
      });
    }
    ['meshColor', 'wireColor', 'gridColor', 'accentColor', 'displayMode'].forEach(function (key) {
      if (typeof data[key] === 'string') { merged[key] = data[key]; }
    });
    ['ambient', 'keyLight', 'snapStep', 'moveInterval'].forEach(function (key) {
      if (typeof data[key] === 'number' && isFinite(data[key])) { merged[key] = data[key]; }
    });
    merged.moveInterval = normalizeMoveInterval(merged.moveInterval);
    ['showGrid', 'snapEnabled'].forEach(function (key) {
      if (typeof data[key] === 'boolean') { merged[key] = data[key]; }
    });
    if (Store.EDIT_TOOLS.indexOf(data.editTool) >= 0) { merged.editTool = data.editTool; }
    if (Store.SCALE_AXES.indexOf(data.scaleAxis) >= 0) { merged.scaleAxis = data.scaleAxis; }
    if (Store.ROTATE_AXES.indexOf(data.rotateAxis) >= 0) { merged.rotateAxis = data.rotateAxis; }
    if (typeof data.language === 'string') { merged.language = normalizeLanguage(data.language); }

    Store.settings = merged;
    return true;
  };

  /** Atualiza uma configuração, persiste e notifica a interface. */
  Store.setSetting = function (key, value, silent) {
    if (key === 'backgrounds') { return; }
    Store.settings[key] = value;
    Store.saveSettings();
    if (!silent) { Store.applySettings(key); }
    Store.emit('settings-changed', { key: key, value: value });
  };

  Store.setBackground = function (viewId, color) {
    Store.settings.backgrounds[viewId] = color;
    Store.saveSettings();
    Store.emit('settings-changed', { key: 'backgrounds', value: Store.settings.backgrounds });
  };

  /** Intervalo do movimento dos sólidos (inteiro de 1 = menor a 10 = maior). */
  Store.getMoveInterval = function () {
    return normalizeMoveInterval(Store.settings.moveInterval);
  };

  /**
   * Define o intervalo do movimento dos sólidos (1–10, persistido).
   * O valor é arredondado e limitado à faixa.
   * @param {number|string} value
   * @returns {number} intervalo normalizado
   */
  Store.setMoveInterval = function (value) {
    var level = normalizeMoveInterval(value);
    Store.setSetting('moveInterval', level);
    return level;
  };

  /**
   * Passo (unidades de mundo) do arraste de sólidos com Snap ligado.
   * O intervalo 1–10 regula o passo proporcionalmente ao `snapStep`:
   * com `snapStep = 1`, vai de 0,1 (intervalo 1) a 1,0 (intervalo 10).
   * @returns {number}
   */
  Store.getMoveStep = function () {
    var base = Number(Store.settings.snapStep);
    if (!isFinite(base) || base <= 0) { base = 1; }
    return base * Store.getMoveInterval() / Store.MOVE_INTERVAL_MAX;
  };

  /**
   * Snap aplicado aos eixos movidos no arraste de sólidos (usa o intervalo).
   * @param {number} value
   * @returns {number}
   */
  Store.moveSnapValue = function (value) {
    if (!Store.settings.snapEnabled) { return value; }
    var step = Store.getMoveStep();
    if (!step || step <= 0) { return value; }
    return Math.round(value / step) * step;
  };

  /**
   * Define a ferramenta aplicada ao arrastar o sólido selecionado na vista.
   * @param {'move'|'rotate'|'scale'} tool
   * @returns {boolean} false se a ferramenta não existe
   */
  Store.setEditTool = function (tool) {
    if (Store.EDIT_TOOLS.indexOf(tool) < 0) { return false; }
    Store.setSetting('editTool', tool);
    return true;
  };

  /** Eixo da escala no arraste ativo ('all' | 'x' | 'y' | 'z'). */
  Store.getScaleAxis = function () {
    var axis = Store.settings.scaleAxis;
    return Store.SCALE_AXES.indexOf(axis) >= 0 ? axis : 'all';
  };

  /**
   * Define o eixo afetado pela ferramenta Escalar no arraste.
   * @param {'all'|'x'|'y'|'z'} axis
   * @returns {boolean} false se o eixo não existe
   */
  Store.setScaleAxis = function (axis) {
    if (Store.SCALE_AXES.indexOf(axis) < 0) { return false; }
    Store.setSetting('scaleAxis', axis);
    return true;
  };

  /**
   * Avança o eixo da escala no ciclo `all -> x -> y -> z -> all` (TAB).
   * @param {number} [step] +1 (padrão) ou -1
   * @returns {'all'|'x'|'y'|'z'} eixo resultante
   */
  Store.cycleScaleAxis = function (step) {
    var axes = Store.SCALE_AXES;
    var index = axes.indexOf(Store.getScaleAxis());
    var delta = (step && step < 0) ? -1 : 1;
    var next = axes[(index + delta + axes.length) % axes.length];
    Store.setSetting('scaleAxis', next);
    return next;
  };

  /**
   * Eixos locais permitidos para girar em uma vista (cópia da lista).
   * @param {string} [viewId] 'top' | 'front' | 'right' | 'user'
   * @returns {string[]}
   */
  Store.getRotateAxesForView = function (viewId) {
    var axes = Store.ROTATE_AXES_BY_VIEW[viewId];
    return (axes || Store.ROTATE_AXES).slice();
  };

  /**
   * Eixo local do sólido usado no arraste da ferramenta Rotacionar
   * ('x' | 'y' | 'z'). Sem `viewId`, devolve o valor persistido; com `viewId`,
   * devolve o eixo efetivo naquela vista (se o persistido for o eixo excluído,
   * cai no primeiro eixo permitido).
   * @param {string} [viewId] 'top' | 'front' | 'right' | 'user'
   * @returns {'x'|'y'|'z'}
   */
  Store.getRotateAxis = function (viewId) {
    var axis = Store.settings.rotateAxis;
    var valid = Store.ROTATE_AXES.indexOf(axis) >= 0 ? axis : 'y';
    if (!viewId) { return valid; }
    var axes = Store.getRotateAxesForView(viewId);
    return axes.indexOf(valid) >= 0 ? valid : axes[0];
  };

  /**
   * Define o eixo local girado pela ferramenta Rotacionar no arraste.
   * @param {'x'|'y'|'z'} axis
   * @returns {boolean} false se o eixo não existe
   */
  Store.setRotateAxis = function (axis) {
    if (Store.ROTATE_AXES.indexOf(axis) < 0) { return false; }
    Store.setSetting('rotateAxis', axis);
    return true;
  };

  /**
   * Avança o eixo local da rotação no ciclo do TAB. Sem `viewId` (ou na vista
   * Usuário) cicla `x -> y -> z -> x`; nas vistas ortográficas cicla apenas
   * entre os eixos permitidos (Frontal X/Y, Lateral Y/Z, Superior X/Z).
   * @param {number} [step] +1 (padrão) ou -1 (Shift+TAB)
   * @param {string} [viewId] 'top' | 'front' | 'right' | 'user'
   * @returns {'x'|'y'|'z'} eixo resultante
   */
  Store.cycleRotateAxis = function (step, viewId) {
    var axes = viewId ? Store.getRotateAxesForView(viewId) : Store.ROTATE_AXES;
    var index = axes.indexOf(Store.getRotateAxis(viewId));
    if (index < 0) { index = 0; }
    var delta = (step && step < 0) ? -1 : 1;
    var next = axes[(index + delta + axes.length) % axes.length];
    Store.setSetting('rotateAxis', next);
    return next;
  };


  Store.resetSettings = function () {
    // "Restaurar padrões" mexe só na aparência: o idioma escolhido continua
    var language = Store.settings.language;
    Store.settings = cloneSettings(Store.DEFAULTS);
    Store.settings.language = language;
    try {
      global.localStorage.removeItem(STORAGE_KEY);
      // o idioma escolhido continua valendo e volta para o armazenamento
      if (Store.settings.language !== Store.DEFAULTS.language) { Store.saveSettings(); }
    } catch (e) { /* ignorado */ }
    Store.applySettings();
    Store.emit('settings-changed', { key: '*', value: Store.settings });
  };

  /* ------------------------------------------------------------------ */
  /* Ambiente da cena (luzes, grade, eixos)                            */
  /* ------------------------------------------------------------------ */

  Store.init = function (scene) {
    Store.scene = scene;

    Store.solidsGroup = new THREE.Group();
    Store.solidsGroup.name = 'solids';
    scene.add(Store.solidsGroup);

    // luzes spot: os objetos de luz+alvo ficam num grupo e os gabaritos
    // (eixo, cone, marcadores) em outro — este último é ocultado na foto
    Store.lightsGroup = new THREE.Group();
    Store.lightsGroup.name = 'lights';
    scene.add(Store.lightsGroup);

    Store.lightHelpersGroup = new THREE.Group();
    Store.lightHelpersGroup.name = 'light-helpers';
    scene.add(Store.lightHelpersGroup);

    // gabaritos das câmeras criadas pelo usuário (frustum, eixo e marcadores)
    Store.cameraHelpersGroup = new THREE.Group();
    Store.cameraHelpersGroup.name = 'camera-helpers';
    scene.add(Store.cameraHelpersGroup);

    Store.ambientLight = new THREE.AmbientLight(0xffffff, Store.settings.ambient);
    scene.add(Store.ambientLight);

    Store.keyLightObj = new THREE.DirectionalLight(0xffffff, Store.settings.keyLight);
    Store.keyLightObj.position.set(70, 130, 90);
    scene.add(Store.keyLightObj);

    Store.fillLightObj = new THREE.DirectionalLight(0xffffff, Store.settings.keyLight * 0.35);
    Store.fillLightObj.position.set(-110, 45, -80);
    scene.add(Store.fillLightObj);

    Store.grid = new THREE.Group();
    Store.grid.name = 'grid';

    var coarse = new THREE.GridHelper(400, 40, 0xffffff, 0xffffff);
    var fine = new THREE.GridHelper(100, 100, 0xffffff, 0xffffff);
    Store.grid.add(coarse, fine);
    Store.grid.userData.parts = { coarse: coarse, fine: fine };

    [coarse, fine].forEach(function (g) {
      g.material.transparent = true;
      g.material.opacity = g === coarse ? 0.35 : 0.55;
      g.material.depthWrite = false;
      g.renderOrder = -2;
    });
    scene.add(Store.grid);

    Store.axes = new THREE.AxesHelper(30);
    Store.axes.material.transparent = true;
    Store.axes.material.opacity = 0.85;
    Store.axes.material.depthWrite = false;
    Store.axes.renderOrder = -1;
    scene.add(Store.axes);

    Store.applySettings();
    Store.resetHistory();
    return Store;
  };

  Store.updateGridAppearance = function () {
    if (!Store.grid) { return; }
    var color = new THREE.Color(Store.settings.gridColor);
    var parts = Store.grid.userData.parts;
    ['coarse', 'fine'].forEach(function (key) {
      var g = parts[key];
      if (!g) { return; }
      // GridHelper usa vertexColors brancos -> o material tinge todas as linhas
      g.material.color.copy(color);
      g.material.needsUpdate = true;
    });
    Store.grid.visible = !!Store.settings.showGrid;
    if (Store.axes) { Store.axes.visible = !!Store.settings.showGrid; }
  };

  /** Aplica (parcialmente) as configurações à cena e às malhas. */
  Store.applySettings = function (key) {
    var s = Store.settings;

    if (!key || key === '*' || key === 'ambient') {
      if (Store.ambientLight) { Store.ambientLight.intensity = s.ambient; }
    }
    if (!key || key === '*' || key === 'keyLight') {
      if (Store.keyLightObj) { Store.keyLightObj.intensity = s.keyLight; }
      if (Store.fillLightObj) { Store.fillLightObj.intensity = s.keyLight * 0.35; }
    }
    if (!key || key === '*' || key === 'gridColor' || key === 'showGrid') {
      Store.updateGridAppearance();
    }
    if (!key || key === '*' || key === 'displayMode' || key === 'wireColor') {
      Store.refreshDisplay();
    }
    if (!key || key === '*' || key === 'accentColor') {
      Store.refreshHighlight();
    }
  };


  /* ------------------------------------------------------------------ */
  /* Nomes                                                              */
  /* ------------------------------------------------------------------ */

  Store.nextName = function (base) {
    var name, guard = 0;
    do {
      counters[base] = (counters[base] || 0) + 1;
      name = base + (counters[base] < 10 ? '0' + counters[base] : String(counters[base]));
      guard++;
    } while (Store.findByName(name) && guard < 10000);
    return name;
  };

  Store.uniqueName = function (wanted) {
    var base = String(wanted || 'Solido').trim() || 'Solido';
    if (!Store.findByName(base)) { return base; }
    var i = 2;
    while (Store.findByName(base + ' ' + i)) { i++; }
    return base + ' ' + i;
  };

  Store.findByName = function (name) {
    for (var i = 0; i < Store.solids.length; i++) {
      if (Store.solids[i].name === name) { return Store.solids[i]; }
    }
    return null;
  };

  /* ------------------------------------------------------------------ */
  /* Sólidos                                                            */
  /* ------------------------------------------------------------------ */

  /**
   * Cria e adiciona um sólido à cena.
   * @param {THREE.BufferGeometry} geometry
   * @param {{name?:string, baseName?:string, color?:string, material?:string,
   *          select?:boolean, primitive?:{kind:string, size:number, target:number}}} [options]
   */
  Store.addGeometry = function (geometry, options) {
    options = options || {};

    var base = options.baseName
      || (geometry.userData && Primitives.BASE_NAMES[geometry.userData.kind])
      || 'Solido';
    var name = options.name ? Store.uniqueName(options.name) : Store.nextName(base);

    // material do catálogo tem prioridade; senão a cor define o material
    var chosen = options.material ? Materials.get(options.material) : null;
    var color = chosen ? chosen.color : (options.color || Store.settings.meshColor);
    var materialId = chosen ? chosen.id : Materials.idForColor(color);
    var finish = Materials.finishOf(materialId);

    var mesh = new THREE.Mesh(geometry, makeMaterial(color, finish));
    mesh.name = name;
    mesh.userData.solidName = name;
    // sólidos projetam e recebem sombra (as luzes spot da cena usam shadow map)
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    var solid = {
      id: 's' + (++seqId),
      name: name,
      color: color,
      materialId: materialId,
      mesh: mesh,
      edges: null,
      highlight: null,
      visible: true,
      triangles: Primitives.triangleCount(geometry),
      // primitivas guardam a receita para re-tesselar (importados: null)
      primitive: options.primitive || null,
      // composto (Anexar): faixas de vértices + nome/cor/material/matriz de cada parte
      parts: null
    };

    var edges = buildEdges(geometry);
    if (edges) {
      mesh.add(edges);
      solid.edges = edges;
    }

    var highlight = buildHighlight(geometry);
    mesh.add(highlight);
    solid.highlight = highlight;

    Store.solidsGroup.add(mesh);
    Store.solids.push(solid);

    Store.refreshDisplay();
    Store.emit('solids-changed', { type: 'add', solid: solid });

    if (options.select) { Store.select(solid.id); }
    Store.commit('Adicionar sólido');
    return solid;
  };

  Store.addSTL = function (result, options) {
    return Store.addGeometry(result.geometry, {
      name: result.name,
      color: options && options.color,
      material: options && options.material
    });
  };

  /**
   * Troca a geometria de um sólido preservando material, transformação,
   * arestas e caixa de seleção (usado pela tesselação).
   * @param {Object} solid
   * @param {THREE.BufferGeometry} geometry
   */
  Store.replaceGeometry = function (solid, geometry) {
    if (!solid || !geometry) { return; }

    applyGeometry(solid, geometry);

    Store.refreshDisplay();
    Store.refreshHighlight();
    Store.emit('solids-changed', { type: 'geometry', solid: solid });
    Store.commit('Alterar malha');
  };

  /**
   * Troca a malha do sólido e reconstrói arestas e realce. A geometria antiga
   * é aposentada em vez de descartada na hora: um estado do histórico pode
   * ainda apontar para ela (ver `retireGeometry`).
   * @param {Object} solid
   * @param {THREE.BufferGeometry} geometry
   */
  function applyGeometry(solid, geometry) {
    var mesh = solid.mesh;
    var previous = mesh.geometry;

    mesh.geometry = geometry;
    if (previous && previous !== geometry) { retireGeometry(previous); }

    if (solid.edges) {
      mesh.remove(solid.edges);
      disposeLineSegments(solid.edges);
      solid.edges = null;
    }
    var edges = buildEdges(geometry);
    if (edges) {
      mesh.add(edges);
      solid.edges = edges;
    }

    if (solid.highlight) {
      mesh.remove(solid.highlight);
      disposeLineSegments(solid.highlight);
      solid.highlight = null;
    }
    solid.highlight = buildHighlight(geometry);
    mesh.add(solid.highlight);

    solid.triangles = Primitives.triangleCount(geometry);
  }

  /**
   * Reconstrói a malha da primitiva com a contagem de triângulos pedida.
   * A contagem é discreta, então o resultado é o alvo mais próximo que a
   * primitiva consegue gerar dentro de [48, 1600].
   * @param {string} id
   * @param {number} target alvo em triângulos
   * @returns {boolean} true se a malha foi reconstruída
   */
  Store.setTriangles = function (id, target) {
    var solid = Store.getSolid(id);
    if (!solid || !solid.primitive) { return false; }

    var want = Primitives.clampTriangles(target);
    var geometry = Primitives.createTessellated(
      solid.primitive.kind, solid.primitive.size, want
    );

    // slider contínuo: commits da mesma tesselação viram um passo só
    Store.transaction('Tesselação', function () {
      solid.primitive.target = want;
      Store.replaceGeometry(solid, geometry);
    }, 'tess:' + id);
    return true;
  };

  Store.getSolid = function (id) {
    for (var i = 0; i < Store.solids.length; i++) {
      if (Store.solids[i].id === id) { return Store.solids[i]; }
    }
    return null;
  };

  Store.getSelected = function () {
    return Store.selectionId ? Store.getSolid(Store.selectionId) : null;
  };

  /**
   * Sólidos selecionados, na ordem em que foram marcados. O primeiro é a
   * âncora (base): é ele que o painel Modificar edita e no qual o Anexar
   * funde os demais.
   * @returns {Array<Object>}
   */
  Store.getSelection = function () {
    var list = [];
    for (var i = 0; i < Store.selectionIds.length; i++) {
      var solid = Store.getSolid(Store.selectionIds[i]);
      if (solid) { list.push(solid); }
    }
    return list;
  };

  Store.isSelected = function (id) {
    return Store.selectionIds.indexOf(id) >= 0 || Store.selectionId === id;
  };

  /**
   * Seleciona um sólido (ou limpa a seleção com null). O sólido vira o objeto
   * ativo do painel Modificar: se havia uma luz spot selecionada, ela deixa de
   * estar em edição.
   * @param {string|null} id
   * @returns {Object|null} sólido selecionado
   */
  Store.select = function (id) {
    var solid = id ? Store.getSolid(id) : null;
    Store.selectionIds = solid ? [solid.id] : [];
    Store.selectionId = solid ? solid.id : null;
    Store.refreshHighlight();
    Store.emit('selection-changed', Store.getSelected());
    if (solid) {
      clearSelectedLight();
      clearSelectedCamera();
    }
    return Store.getSelected();
  };

  /**
   * Define a seleção de uma vez, preservando a ordem (o primeiro é a base).
   * Ids repetidos ou inexistentes são ignorados.
   * @param {Array<string>} ids
   * @returns {Array<Object>} sólidos selecionados
   */
  Store.selectMany = function (ids) {
    var list = [];
    (ids || []).forEach(function (id) {
      var solid = Store.getSolid(id);
      if (solid && list.indexOf(solid.id) < 0) { list.push(solid.id); }
    });
    Store.selectionIds = list;
    Store.selectionId = list.length ? list[0] : null;
    Store.refreshHighlight();
    Store.emit('selection-changed', Store.getSelected());
    if (list.length) {
      clearSelectedLight();
      clearSelectedCamera();
    }
    return Store.getSelection();
  };

  /**
   * Soma ou retira um sólido da seleção (Ctrl+clique na vista ou na lista).
   * A âncora é o primeiro marcado; se ela sair, o próximo assume.
   * @param {string} id
   * @returns {Array<Object>} sólidos selecionados
   */
  Store.toggleSelect = function (id) {
    var solid = Store.getSolid(id);
    if (!solid) { return Store.getSelection(); }

    var index = Store.selectionIds.indexOf(solid.id);
    if (index >= 0) { Store.selectionIds.splice(index, 1); }
    else { Store.selectionIds.push(solid.id); }

    Store.selectionId = Store.selectionIds.length ? Store.selectionIds[0] : null;
    Store.refreshHighlight();
    Store.emit('selection-changed', Store.getSelected());
    if (Store.isSelected(solid.id)) {
      clearSelectedLight();
      clearSelectedCamera();
    }
    return Store.getSelection();
  };

  Store.removeSolid = function (id) {
    var solid = Store.getSolid(id);
    if (!solid) { return false; }

    disposeSolid(solid);

    var selIndex = Store.selectionIds.indexOf(id);
    if (selIndex >= 0) { Store.selectionIds.splice(selIndex, 1); }
    if (Store.selectionId === id) {
      Store.selectionId = Store.selectionIds.length ? Store.selectionIds[0] : null;
    }

    Store.emit('solids-changed', { type: 'remove', solid: solid });
    Store.emit('selection-changed', Store.getSelected());
    Store.commit('Excluir sólido');
    return true;
  };

  /**
   * Tira o sólido da cena e libera material/arestas/realce. A geometria é
   * aposentada em vez de descartada: um estado do histórico pode apontar
   * para ela (ver `retireGeometry`/`collectRetiredGeometries`).
   */
  function disposeSolid(solid) {
    var index = Store.solids.indexOf(solid);
    if (index >= 0) { Store.solids.splice(index, 1); }

    if (solid.mesh.parent) { solid.mesh.parent.remove(solid.mesh); }
    disposeLineSegments(solid.edges);
    disposeLineSegments(solid.highlight);
    if (solid.mesh.material) { solid.mesh.material.dispose(); }
    retireGeometry(solid.mesh.geometry);
    solid.edges = null;
    solid.highlight = null;
  }

  function disposeLineSegments(line) {
    if (!line) { return; }
    if (line.geometry) { line.geometry.dispose(); }
    if (line.material) { line.material.dispose(); }
  }

  Store.duplicateSelected = function () {
    var solid = Store.getSelected();
    if (!solid) { return null; }

    return Store.transaction('Duplicar sólido', function () {
      var clone = Store.addGeometry(solid.mesh.geometry.clone(), {
        baseName: solid.name.replace(/\d+$/, '') || 'Solido',
        color: solid.color,
        material: Materials.has(solid.materialId) ? solid.materialId : null,
        select: true,
        primitive: solid.primitive ? {
          kind: solid.primitive.kind,
          size: solid.primitive.size,
          target: solid.primitive.target
        } : null
      });
      clone.mesh.position.copy(solid.mesh.position);
      clone.mesh.rotation.copy(solid.mesh.rotation);
      clone.mesh.scale.copy(solid.mesh.scale);
      clone.mesh.position.x += 5;   // leve deslocamento para não sobrepor
      // composto duplicado continua separável (as faixas valem para a cópia)
      if (solid.parts) {
        clone.parts = solid.parts.map(function (part) {
          return {
            name: part.name,
            color: part.color,
            materialId: part.materialId,
            start: part.start,
            count: part.count,
            matrix: part.matrix.clone()
          };
        });
      }
      Store.touchTransform(clone);
      return clone;
    });
  };

  Store.renameSolid = function (id, name) {
    var solid = Store.getSolid(id);
    if (!solid) { return; }
    var clean = String(name || '').trim();
    if (!clean || clean === solid.name) { return; }
    var finalName = Store.uniqueName(clean);
    solid.name = finalName;
    solid.mesh.name = finalName;
    solid.mesh.userData.solidName = finalName;
    Store.emit('solids-changed', { type: 'rename', solid: solid });
    Store.commit('Renomear sólido');
  };

  Store.setVisible = function (id, visible) {
    var solid = Store.getSolid(id);
    if (!solid) { return; }
    solid.visible = !!visible;
    solid.mesh.visible = solid.visible;
    Store.emit('solids-changed', { type: 'visibility', solid: solid });
    Store.commit('Mostrar/ocultar sólido');
  };

  /* ------------------------------------------------------------------ */
  /* Anexar / Separar (sólidos compostos)                               */
  /* ------------------------------------------------------------------ */

  /** Nº de vértices de uma geometria (indexada ou não). */
  function vertexCount(geometry) {
    if (!geometry || !geometry.attributes || !geometry.attributes.position) { return 0; }
    return geometry.index ? geometry.index.count : geometry.attributes.position.count;
  }

  /**
   * Junta as geometrias (posição + normal) de várias partes, aplicando a
   * matriz de cada uma. O resultado é **não indexado** e cada item ocupa uma
   * faixa contígua de vértices, na ordem recebida — é isso que permite ao
   * Separar recortar cada elemento sem guardar cópias das malhas originais.
   * @param {Array<{geometry:THREE.BufferGeometry, matrix:THREE.Matrix4}>} items
   * @returns {THREE.BufferGeometry|null}
   */
  function mergeParts(items) {
    var count = 0;
    items.forEach(function (item) { count += vertexCount(item.geometry); });
    if (!count) { return null; }

    var positions = new Float32Array(count * 3);
    var normals = new Float32Array(count * 3);
    var v = new THREE.Vector3();
    var n = new THREE.Vector3();
    var normalMatrix = new THREE.Matrix3();
    var hasNormals = true;
    var offset = 0;

    items.forEach(function (item) {
      var geometry = item.geometry;
      var pos = geometry.attributes.position;
      var nor = geometry.attributes.normal;
      var index = geometry.index;
      if (!nor) { hasNormals = false; }

      normalMatrix.getNormalMatrix(item.matrix);

      for (var i = 0; i < (index ? index.count : pos.count); i++) {
        var vi = index ? index.getX(i) : i;

        v.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).applyMatrix4(item.matrix);
        positions[offset * 3] = v.x;
        positions[offset * 3 + 1] = v.y;
        positions[offset * 3 + 2] = v.z;

        if (nor) {
          n.set(nor.getX(vi), nor.getY(vi), nor.getZ(vi)).applyMatrix3(normalMatrix);
          if (n.lengthSq() > 0) { n.normalize(); }
          normals[offset * 3] = n.x;
          normals[offset * 3 + 1] = n.y;
          normals[offset * 3 + 2] = n.z;
        }
        offset++;
      }
    });

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    if (!hasNormals) { merged.computeVertexNormals(); }
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    merged.userData.source = 'attached';
    return merged;
  }

  /**
   * Recorta uma faixa contígua de vértices (start/count) de uma geometria não
   * indexada, devolvendo um BufferGeometry novo (posição + normal). Com
   * `matrix`, os vértices são transformados para o espaço local do elemento
   * (`inversa(part.matrix)`), devolvendo a malha nas coordenadas originais.
   * @returns {THREE.BufferGeometry|null} null se a faixa for vazia
   */
  function sliceGeometry(geometry, start, count, matrix) {
    var pos = geometry && geometry.attributes ? geometry.attributes.position : null;
    if (!pos) { return null; }

    var nor = geometry.attributes.normal;
    var from = Math.max(0, Math.min(start || 0, pos.count));
    var total = Math.max(0, Math.min(count || 0, pos.count - from));
    if (!total) { return null; }

    var positions = new Float32Array(total * 3);
    var normals = new Float32Array(total * 3);
    var v = new THREE.Vector3();
    var n = new THREE.Vector3();
    var normalMatrix = new THREE.Matrix3();
    if (matrix) { normalMatrix.getNormalMatrix(matrix); }

    for (var i = 0; i < total; i++) {
      v.set(pos.getX(from + i), pos.getY(from + i), pos.getZ(from + i));
      if (matrix) { v.applyMatrix4(matrix); }
      positions[i * 3] = v.x;
      positions[i * 3 + 1] = v.y;
      positions[i * 3 + 2] = v.z;
      if (nor) {
        n.set(nor.getX(from + i), nor.getY(from + i), nor.getZ(from + i));
        if (matrix) {
          n.applyMatrix3(normalMatrix);
          if (n.lengthSq() > 0) { n.normalize(); }
        }
        normals[i * 3] = n.x;
        normals[i * 3 + 1] = n.y;
        normals[i * 3 + 2] = n.z;
      }
    }

    var slice = new THREE.BufferGeometry();
    slice.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    slice.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    if (!nor) { slice.computeVertexNormals(); }
    slice.computeBoundingBox();
    slice.computeBoundingSphere();
    slice.userData.source = 'detached';
    return slice;
  }

  /**
   * Anexa (funde) os sólidos selecionados no sólido base — o primeiro
   * selecionado (âncora, o mesmo do painel Modificar), que mantém nome,
   * cor, transformação e material. A geometria das demais partes é levada
   * para o espaço local da base (`inversa(matrixWorld da base) × matrixWorld
   * da parte`) e fundida numa malha só; cada elemento vira uma faixa de
   * vértices registrada em `solid.parts` (nome, cor e matriz relativa), o que
   * permite ao Separar desfazer a fusão a qualquer momento. O composto deixa
   * de ser primitiva (`primitive = null`).
   * @returns {Object|null} sólido composto, ou null se houver menos de 2
   */
  Store.attachSelected = function () {
    var list = Store.getSelection();
    if (list.length < 2) { return null; }

    return Store.transaction('Anexar sólidos', function () {
      var host = list[0];

      host.mesh.updateMatrixWorld(true);
      var hostInverse = new THREE.Matrix4().copy(host.mesh.matrixWorld).invert();

      var items = [];
      var parts = [];
      var offset = 0;

      list.forEach(function (solid) {
        solid.mesh.updateMatrixWorld(true);
        var local = new THREE.Matrix4().multiplyMatrices(hostInverse, solid.mesh.matrixWorld);
        var count = vertexCount(solid.mesh.geometry);

        items.push({ geometry: solid.mesh.geometry, matrix: local });

        if (solid.parts && solid.parts.length) {
          // composto anexado a outro: achata as partes preservando a origem
          solid.parts.forEach(function (part) {
            parts.push({
              name: part.name,
              color: part.color,
              materialId: part.materialId,
              start: offset + part.start,
              count: part.count,
              matrix: local.clone().multiply(part.matrix)
            });
          });
        } else {
          parts.push({
            name: solid.name,
            color: solid.color,
            materialId: solid.materialId,
            start: offset,
            count: count,
            matrix: local.clone()
          });
        }
        offset += count;
      });

      var merged = mergeParts(items);
      if (!merged) { return null; }

      Store.replaceGeometry(host, merged);
      host.primitive = null;
      host.parts = parts;

      for (var i = 1; i < list.length; i++) {
        Store.removeSolid(list[i].id);
      }

      Store.select(host.id);
      Store.emit('solids-changed', { type: 'attach', solid: host });
      return host;
    });
  };

  /**
   * Separar (detach): desfaz o Anexar no sólido composto selecionado. Cada
   * parte volta a ser um sólido próprio com o nome, a cor e as coordenadas
   * originais (a faixa é levada de volta para o espaço local da parte por
   * `inversa(part.matrix)`), e a transformação é `matrixWorld do composto ×
   * matriz relativa da parte` (decomposta em posição/quaternion/escala) —
   * então mover/girar/escalar o composto antes de separar é preservado. O
   * composto é removido e o primeiro elemento criado fica selecionado.
   * @returns {Array<Object>|null} sólidos criados (null se não é composto)
   */
  Store.detachSelected = function () {
    var host = Store.getSelected();
    if (!host || !host.parts || host.parts.length < 2) { return null; }

    return Store.transaction('Separar sólidos', function () {
      host.mesh.updateMatrixWorld(true);
      var world = host.mesh.matrixWorld.clone();
      var geometry = host.mesh.geometry;

      var slices = host.parts.map(function (part) {
        var inverse = new THREE.Matrix4().copy(part.matrix).invert();
        return {
          geometry: sliceGeometry(geometry, part.start, part.count, inverse),
          part: part
        };
      });

      if (!Store.removeSolid(host.id)) { return null; }

      var created = [];
      slices.forEach(function (slice) {
        if (!slice.geometry) { return; }
        var solid = Store.addGeometry(slice.geometry, {
          name: slice.part.name,
          color: slice.part.color,
          material: Materials.has(slice.part.materialId) ? slice.part.materialId : null,
          primitive: null
        });
        var matrix = new THREE.Matrix4().multiplyMatrices(world, slice.part.matrix);
        matrix.decompose(solid.mesh.position, solid.mesh.quaternion, solid.mesh.scale);
        solid.mesh.updateMatrixWorld(true);
        created.push(solid);
      });

      if (!created.length) { return null; }

      Store.select(created[0].id);
      created.forEach(function (solid) { Store.touchTransform(solid); });
      Store.emit('solids-changed', { type: 'detach', solids: created });
      return created;
    });
  };

  /* ------------------------------------------------------------------ */
  /* Subtração booleana (A − B)                                         */
  /* ------------------------------------------------------------------ */

  /** Última mensagem de erro da subtração (a UI usa para explicar o motivo). */
  var lastBooleanError = '';

  /** Caixa envolvente do sólido no mundo (geometria + matrixWorld). */
  function solidWorldBox(solid) {
    var geometry = solid.mesh.geometry;
    if (!geometry.boundingBox) { geometry.computeBoundingBox(); }
    return geometry.boundingBox.clone().applyMatrix4(solid.mesh.matrixWorld);
  }

  /**
   * Subtrai do primeiro sólido selecionado (base, A) o volume que ele tem em
   * comum com o segundo (ferramenta, B): A ← A − B. Exige exatamente dois
   * sólidos marcados, na ordem base → ferramenta (Ctrl+clique). A base
   * mantém id, nome, cor, material e transformação; a ferramenta é removida
   * e a malha resultante (não indexada, sem receita de primitiva e sem
   * partes de composto) fica no espaço local da base. Tudo é um único passo
   * do histórico. Se os sólidos não se tocarem ou se o resultado for vazio,
   * nada é alterado e o motivo fica em `Store.getBooleanError()`.
   * @returns {Object|null} sólido base modificado, ou null
   */
  Store.subtractSelected = function () {
    lastBooleanError = '';
    var list = Store.getSelection();
    if (list.length !== 2) {
      lastBooleanError = 'Selecione exatamente dois sólidos: o primeiro (base) e o segundo (ferramenta).';
      return null;
    }
    if (!CSG || !CSG.subtractGeometry) {
      lastBooleanError = 'Módulo de operações booleanas (CSG) não carregado.';
      return null;
    }

    var host = list[0];
    var tool = list[1];
    host.mesh.updateMatrixWorld(true);
    tool.mesh.updateMatrixWorld(true);

    if (!solidWorldBox(host).intersectsBox(solidWorldBox(tool))) {
      lastBooleanError = 'Os sólidos não se intersectam: nada a subtrair.';
      return null;
    }

    // B vai para o espaço local de A: o resultado já fica nas coordenadas
    // da malha da base e a transformação do sólido base é preservada.
    var hostInverse = new THREE.Matrix4().copy(host.mesh.matrixWorld).invert();
    var relative = new THREE.Matrix4().multiplyMatrices(hostInverse, tool.mesh.matrixWorld);

    var geometry;
    try {
      geometry = CSG.subtractGeometry(host.mesh.geometry, tool.mesh.geometry, null, relative);
    } catch (e) {
      lastBooleanError = 'Falha na subtração: ' + (e && e.message ? e.message : 'operação inválida.');
      return null;
    }
    if (!geometry) {
      lastBooleanError = 'A subtração esvazia o primeiro sólido: o segundo cobre todo o volume dele.';
      return null;
    }

    return Store.transaction('Subtrair sólidos', function () {
      host.primitive = null;
      host.parts = null;
      Store.replaceGeometry(host, geometry);
      Store.removeSolid(tool.id);
      Store.select(host.id);
      Store.emit('solids-changed', { type: 'subtract', solid: host, removed: tool });
      return host;
    });
  };

  /** Motivo da última falha de `subtractSelected` (string vazia se não houve). */
  Store.getBooleanError = function () {
    return lastBooleanError;
  };


  /* ------------------------------------------------------------------ */
  /* Luzes spot                                                         */
  /* ------------------------------------------------------------------ */

  var LIGHT_AXES = ['x', 'y', 'z'];
  var LIGHT_ENDS = ['origin', 'target'];

  /** Copia um vetor {x,y,z} para um novo objeto (números finitos). */
  function cloneLightVec(v) {
    return {
      x: isFinite(Number(v && v.x)) ? Number(v.x) : 0,
      y: isFinite(Number(v && v.y)) ? Number(v.y) : 0,
      z: isFinite(Number(v && v.z)) ? Number(v.z) : 0
    };
  }

  /** Cor hexadecimal (#rrggbb / #rgb) normalizada em minúsculas; null se inválida. */
  function normalizeLightColor(value) {
    var raw = String(value == null ? '' : value).trim();
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) { return raw.toLowerCase(); }
    if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
      return ('#' + raw[1] + raw[1] + raw[2] + raw[2] + raw[3] + raw[3]).toLowerCase();
    }
    return null;
  }

  function findLightByName(name) {
    for (var i = 0; i < Store.lights.length; i++) {
      if (Store.lights[i].name === name) { return Store.lights[i]; }
    }
    return null;
  }

  /**
   * Próximo nome automático no estilo `Spot01`, `Spot02`... ou `Omni01`,
   * `Omni02`... conforme o prefixo (cada tipo tem seu contador).
   * @param {string} [prefix] `'Spot'` (padrão) ou `'Omni'`
   */
  Store.nextLightName = function (prefix) {
    var base = prefix || 'Spot';
    var count = lightNameCounters[base] || 0;
    var name, guard = 0;
    do {
      count++;
      name = base + (count < 10 ? '0' + count : String(count));
      guard++;
    } while (findLightByName(name) && guard < 10000);
    lightNameCounters[base] = count;
    return name;
  };

  /** Nome único entre as luzes (sufixo " 2", " 3"... em colisão). */
  Store.uniqueLightName = function (wanted) {
    var base = String(wanted || 'Spot').trim() || 'Spot';
    if (!findLightByName(base)) { return base; }
    var i = 2;
    while (findLightByName(base + ' ' + i)) { i++; }
    return base + ' ' + i;
  };

  Store.getSpotLight = function (id) {
    for (var i = 0; i < Store.lights.length; i++) {
      if (Store.lights[i].id === id) { return Store.lights[i]; }
    }
    return null;
  };

  Store.getSelectedLight = function () {
    return Store.selectedLightId ? Store.getSpotLight(Store.selectedLightId) : null;
  };

  /** Destaca o gabarito da luz selecionada e reaplica o estado ao Three.js. */
  function syncLight(light) {
    if (!light) { return; }
    if (Lights && Lights.sync) {
      Lights.sync(light, light.id === Store.selectedLightId);
    }
  }

  function syncAllLights() {
    for (var i = 0; i < Store.lights.length; i++) { syncLight(Store.lights[i]); }
  }

  /**
   * Tira a luz spot da edição: usar quando um sólido passa a ser o objeto
   * ativo do painel Modificar. Não grava histórico.
   * @returns {boolean} true se havia uma luz selecionada
   */
  function clearSelectedLight() {
    if (!Store.selectedLightId) { return false; }
    Store.selectedLightId = null;
    syncAllLights();
    Store.emit('lights-changed', { type: 'selection', light: null });
    return true;
  }

  /** Adiciona luz+alvo ao grupo da cena e o gabarito ao grupo de auxiliares. */
  function attachLightObjects(light) {
    if (Lights && Lights.attach) { Lights.attach(light); }
    if (Store.lightsGroup && light.three) {
      Store.lightsGroup.add(light.three);
      if (light.three.target) { Store.lightsGroup.add(light.three.target); }
    }
    if (Store.lightHelpersGroup && light.helper) {
      Store.lightHelpersGroup.add(light.helper);
    }
    syncLight(light);
  }

  /**
   * Cria uma nova luz (spot ou omni) na cena (sem limite de quantidade):
   * - `spot`: duas pontas (origem/destino), direção unitária origem→destino,
   *   sentido +1 (emite na origem), ângulo e penumbra;
   * - `omni`: só a posição (`origin`), irradiando em todas as direções.
   * As duas nascem com cor branca, intensidade 1 e sombra ligada.
   * @param {'spot'|'omni'} type
   * @param {Object} [options]
   * @returns {Object} luz criada
   */
  function addLight(type, options) {
    options = options || {};
    var omni = type === 'omni';

    var origin = cloneLightVec(options.origin || Lights.DEFAULT_ORIGIN);
    var light = {
      id: 'l' + (++lightSeq),
      type: omni ? 'omni' : 'spot',
      name: options.name ? Store.uniqueLightName(options.name) : Store.nextLightName(omni ? 'Omni' : 'Spot'),
      color: normalizeLightColor(options.color) || Lights.DEFAULT_COLOR,
      intensity: Lights.clampIntensity(options.intensity !== undefined ? options.intensity : Lights.DEFAULT_INTENSITY),
      origin: origin,
      castShadow: options.castShadow !== false,
      three: null,
      helper: null
    };

    if (!omni) {
      var target = cloneLightVec(options.target || Lights.DEFAULT_TARGET);
      var dir = Lights.directionBetween(origin, target);
      if (!dir) {
        dir = { x: 0, y: -1, z: 0 };
        target = {
          x: origin.x - dir.x * Lights.DEFAULT_LENGTH,
          y: origin.y - dir.y * Lights.DEFAULT_LENGTH,
          z: origin.z - dir.z * Lights.DEFAULT_LENGTH
        };
      } else if (options.dir) {
        var given = Lights.normalize(options.dir);
        if (given) {
          dir = given;
          var len = Math.max(Lights.distanceBetween(origin, target), Lights.DEFAULT_LENGTH);
          target = {
            x: origin.x + dir.x * len,
            y: origin.y + dir.y * len,
            z: origin.z + dir.z * len
          };
        }
      }
      light.angle = Lights.clampAngle(options.angle !== undefined ? options.angle : Lights.DEFAULT_ANGLE);
      light.penumbra = Lights.clampPenumbra(options.penumbra !== undefined ? options.penumbra : Lights.DEFAULT_PENUMBRA);
      light.target = target;
      light.dir = dir;
      light.sense = options.sense < 0 ? -1 : 1;
    }

    Store.lights.push(light);
    Store.selectedLightId = light.id;
    attachLightObjects(light);
    syncAllLights();

    // a luz nasce como objeto ativo do Modificar: a seleção de sólidos sai
    if (Store.selectionId || Store.selectionIds.length) {
      Store.selectionIds = [];
      Store.selectionId = null;
      Store.refreshHighlight();
      Store.emit('selection-changed', Store.getSelected());
    }
    clearSelectedCamera();

    Store.emit('lights-changed', { type: 'add', light: light });
    Store.commit(omni ? 'Adicionar luz omni' : 'Adicionar luz spot');
    return light;
  }

  /**
   * Cria uma nova luz spot na cena (não há limite: podem ser criadas n luzes).
   * A luz nasce com as duas pontas (origem e destino), o vetor de direção
   * unitário origem→destino, sentido +1 (emite na origem), cor branca e
   * sombra ligada.
   * @param {{name?:string, color?:string, intensity?:number, angle?:number,
   *          penumbra?:number, origin?:{x:number,y:number,z:number},
   *          target?:{x:number,y:number,z:number},
   *          dir?:{x:number,y:number,z:number}, sense?:number,
   *          castShadow?:boolean}} [options]
   * @returns {Object} luz criada
   */
  Store.addSpotLight = function (options) {
    return addLight('spot', options);
  };

  /**
   * Cria uma nova luz omni: um `PointLight` que irradia em todas as direções
   * a partir de `origin` (sem alvo, ângulo, penumbra ou sentido).
   * @param {{name?:string, color?:string, intensity?:number,
   *          origin?:{x:number,y:number,z:number},
   *          castShadow?:boolean}} [options]
   * @returns {Object} luz criada
   */
  Store.addOmniLight = function (options) {
    return addLight('omni', options);
  };

  /**
   * Remove a luz (e libera os objetos Three.js). Se era a selecionada, a
   * vizinha assume o painel.
   * @param {string} id
   * @returns {boolean}
   */
  Store.removeSpotLight = function (id) {
    var light = Store.getSpotLight(id);
    if (!light) { return false; }

    var index = Store.lights.indexOf(light);
    Store.lights.splice(index, 1);
    if (Lights && Lights.dispose) { Lights.dispose(light); }

    if (Store.selectedLightId === id) {
      Store.selectedLightId = Store.lights.length
        ? Store.lights[Math.min(index, Store.lights.length - 1)].id
        : null;
    }
    syncAllLights();

    Store.emit('lights-changed', { type: 'remove', light: light });
    Store.commit(light.type === 'omni' ? 'Excluir luz omni' : 'Excluir luz spot');
    return true;
  };

  /**
   * Escolhe a luz em edição (painel Luzes spot e painel Modificar; não entra
   * no histórico). A luz passa a ser o objeto ativo: a seleção de sólidos é
   * limpa. O evento é emitido também quando a luz já estava selecionada, para
   * que a UI abra o painel Modificar (clique na ponta na vista).
   * @param {string|null} id
   * @returns {Object|null}
   */
  Store.selectLight = function (id) {
    var light = id ? Store.getSpotLight(id) : null;
    var next = light ? light.id : null;
    var changed = next !== Store.selectedLightId;

    if (changed) {
      Store.selectedLightId = next;
      syncAllLights();
    }

    if (light && (Store.selectionId || Store.selectionIds.length)) {
      Store.selectionIds = [];
      Store.selectionId = null;
      Store.refreshHighlight();
      Store.emit('selection-changed', Store.getSelected());
    }
    if (light) { clearSelectedCamera(); }

    if (changed || light) {
      Store.emit('lights-changed', { type: 'selection', light: light });
    }
    return light;
  };

  /** Renomeia a luz (nome único entre as luzes). */
  Store.setLightName = function (id, name) {
    var light = Store.getSpotLight(id);
    if (!light) { return false; }
    var clean = String(name || '').trim();
    if (!clean || clean === light.name) { return false; }
    light.name = Store.uniqueLightName(clean);
    if (light.three) { light.three.name = light.name + ' (luz)'; }
    if (light.three && light.three.target) { light.three.target.name = light.name + ' (alvo)'; }
    if (light.helper) { light.helper.name = light.name + ' (auxiliar)'; }
    Store.emit('lights-changed', { type: 'rename', light: light });
    Store.commit('Renomear luz');
    return true;
  };

  /**
   * Muda a cor da luz (#rrggbb; a cor padrão é branca).
   * @returns {boolean} false se a luz não existe ou a cor é inválida
   */
  Store.setLightColor = function (id, color) {
    var light = Store.getSpotLight(id);
    if (!light) { return false; }
    var next = normalizeLightColor(color);
    if (!next) { return false; }
    light.color = next;
    syncLight(light);
    Store.emit('lights-changed', { type: 'update', light: light });
    // seletor de cor emite 'input' sem parar: vira um único passo no histórico
    Store.commit('Cor da luz', 'light-color:' + id);
    return true;
  };

  Store.setLightIntensity = function (id, value) {
    var light = Store.getSpotLight(id);
    if (!light) { return false; }
    var n = Number(value);
    if (!isFinite(n)) { return false; }
    light.intensity = Lights.clampIntensity(n);
    syncLight(light);
    Store.emit('lights-changed', { type: 'update', light: light });
    Store.commit('Intensidade da luz', 'light-intensity:' + id);
    return true;
  };

  Store.setLightAngle = function (id, value) {
    var light = Store.getSpotLight(id);
    if (!light || Lights.isOmni(light)) { return false; }
    var n = Number(value);
    if (!isFinite(n)) { return false; }
    light.angle = Lights.clampAngle(n);
    syncLight(light);
    Store.emit('lights-changed', { type: 'update', light: light });
    Store.commit('Ângulo da luz', 'light-angle:' + id);
    return true;
  };

  Store.setLightPenumbra = function (id, value) {
    var light = Store.getSpotLight(id);
    if (!light || Lights.isOmni(light)) { return false; }
    var n = Number(value);
    if (!isFinite(n)) { return false; }
    light.penumbra = Lights.clampPenumbra(n);
    syncLight(light);
    Store.emit('lights-changed', { type: 'update', light: light });
    Store.commit('Penumbra da luz', 'light-penumbra:' + id);
    return true;
  };

  /**
   * Move uma das pontas da luz em um eixo: na spot, `origin` ou `target`
   * (recalcula o vetor de direção origem→destino); na omni, só a posição
   * (`origin`), já que ela não tem destino.
   * @param {string} id
   * @param {'origin'|'target'} end
   * @param {'x'|'y'|'z'} axis
   * @param {number} value
   * @returns {boolean}
   */
  Store.setLightPosition = function (id, end, axis, value) {
    var light = Store.getSpotLight(id);
    if (!light || LIGHT_ENDS.indexOf(end) < 0 || LIGHT_AXES.indexOf(axis) < 0) { return false; }
    if (Lights.isOmni(light) && end !== 'origin') { return false; }
    var n = Number(value);
    if (!isFinite(n)) { return false; }

    light[end][axis] = n;

    // o eixo acompanha as duas pontas (se coincidirem, mantém a direção atual)
    if (light.target) {
      var dir = Lights.directionBetween(light.origin, light.target);
      if (dir) { light.dir = dir; }
    }

    syncLight(light);
    Store.emit('lights-changed', { type: 'update', light: light });
    Store.commit('Posição da luz', 'light-position:' + id + ':' + end);
    return true;
  };

  /**
   * Move uma ponta da luz para uma posição {x,y,z} em um gesto contínuo
   * (arraste na vista pelo painel Modificar). Não grava histórico: quem chama
   * grava um passo só ao soltar (`Store.commit('Mover ponta da luz')`).
   * Na spot, o vetor de direção origem→destino é recalculado a cada movimento;
   * na omni, só a origem (posição) existe.
   * @param {string} id
   * @param {'origin'|'target'} end
   * @param {{x:number,y:number,z:number}} position
   * @returns {boolean} false se a luz/ponta/posição é inválida
   */
  Store.moveLightEnd = function (id, end, position) {
    var light = Store.getSpotLight(id);
    if (!light || LIGHT_ENDS.indexOf(end) < 0 || !position) { return false; }
    if (Lights.isOmni(light) && end !== 'origin') { return false; }
    var x = Number(position.x);
    var y = Number(position.y);
    var z = Number(position.z);
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) { return false; }

    light[end].x = x;
    light[end].y = y;
    light[end].z = z;

    if (light.target) {
      var dir = Lights.directionBetween(light.origin, light.target);
      if (dir) { light.dir = dir; }
    }

    syncLight(light);
    Store.emit('lights-changed', { type: 'transform', light: light });
    return true;
  };

  /**
   * Altera o vetor de direção da luz spot a partir de uma das pontas:
   * - `end = 'origin'`: a origem fica parada e o destino acompanha o novo
   *   vetor, preservando o comprimento origem↔destino;
   * - `end = 'target'`: o destino fica parado e a origem acompanha o novo
   *   vetor, preservando o comprimento origem↔destino.
   * O vetor é normalizado (o sentido continua em `light.sense`).
   * @param {string} id
   * @param {'origin'|'target'} end
   * @param {{x:number,y:number,z:number}} vector
   * @returns {boolean} false se a luz/vetor é inválido (vetor nulo)
   */
  Store.setLightDirection = function (id, end, vector) {
    var light = Store.getSpotLight(id);
    if (!light || Lights.isOmni(light) || LIGHT_ENDS.indexOf(end) < 0) { return false; }
    var dir = Lights.normalize(vector);
    if (!dir) { return false; }

    var length = Lights.distanceBetween(light.origin, light.target);
    if (!(length > 1e-6)) { length = Lights.DEFAULT_LENGTH; }

    light.dir = dir;

    if (end === 'origin') {
      light.target = {
        x: light.origin.x + dir.x * length,
        y: light.origin.y + dir.y * length,
        z: light.origin.z + dir.z * length
      };
    } else {
      light.origin = {
        x: light.target.x - dir.x * length,
        y: light.target.y - dir.y * length,
        z: light.target.z - dir.z * length
      };
    }

    syncLight(light);
    Store.emit('lights-changed', { type: 'update', light: light });
    Store.commit('Direção da luz', 'light-direction:' + id + ':' + end);
    return true;
  };

  /**
   * Define o sentido da luz: `+1` = emite na origem e aponta para o destino;
   * `-1` = emite no destino e aponta para a origem. Pode ser chamado a partir
   * de qualquer uma das pontas (o estado é o mesmo para as duas).
   * @param {string} id
   * @param {number} sense +1 ou -1
   * @returns {boolean}
   */
  Store.setLightSense = function (id, sense) {
    var light = Store.getSpotLight(id);
    if (!light || Lights.isOmni(light)) { return false; }
    var next = Number(sense) < 0 ? -1 : 1;
    if (next === light.sense) { return false; }
    light.sense = next;
    syncLight(light);
    Store.emit('lights-changed', { type: 'update', light: light });
    Store.commit('Sentido da luz');
    return true;
  };

  /**
   * Inverte o sentido da luz spot (troca a ponta que emite). A luz omni não
   * tem sentido: devolve 0.
   * @param {string} id
   * @returns {number} novo sentido (+1 ou -1; 0 se a luz não existe ou é omni)
   */
  Store.toggleLightSense = function (id) {
    var light = Store.getSpotLight(id);
    if (!light || Lights.isOmni(light)) { return 0; }
    Store.setLightSense(id, light.sense < 0 ? 1 : -1);
    return light.sense;
  };

  /* ------------------------------------------------------------------ */
  /* Câmeras de cena (posição, alvo, FOV e vistas substituídas)         */
  /* ------------------------------------------------------------------ */

  var CAMERA_ENDS = ['position', 'target'];

  function findCameraByName(name) {
    for (var i = 0; i < Store.cameras.length; i++) {
      if (Store.cameras[i].name === name) { return Store.cameras[i]; }
    }
    return null;
  }

  /**
   * Próximo nome automático no estilo `Câmera01`, `Câmera02`...
   * @param {string} [prefix] padrão `'Câmera'`
   */
  Store.nextCameraName = function (prefix) {
    var base = prefix || 'Câmera';
    var count = cameraNameCounters[base] || 0;
    var name, guard = 0;
    do {
      count++;
      name = base + (count < 10 ? '0' + count : String(count));
      guard++;
    } while (findCameraByName(name) && guard < 10000);
    cameraNameCounters[base] = count;
    return name;
  };

  /** Nome único entre as câmeras (sufixo " 2", " 3"... em colisão). */
  Store.uniqueCameraName = function (wanted) {
    var base = String(wanted || 'Câmera').trim() || 'Câmera';
    if (!findCameraByName(base)) { return base; }
    var i = 2;
    while (findCameraByName(base + ' ' + i)) { i++; }
    return base + ' ' + i;
  };

  Store.getCamera = function (id) {
    for (var i = 0; i < Store.cameras.length; i++) {
      if (Store.cameras[i].id === id) { return Store.cameras[i]; }
    }
    return null;
  };

  Store.getSelectedCamera = function () {
    return Store.selectedCameraId ? Store.getCamera(Store.selectedCameraId) : null;
  };

  /** Câmera atribuída à vista (ou null quando a vista está no modo original). */
  Store.getCameraForView = function (viewId) {
    var id = Store.cameraViews ? Store.cameraViews[viewId] : null;
    return id ? Store.getCamera(id) : null;
  };

  /** Destaca o gabarito da câmera selecionada e reaplica o estado ao Three.js. */
  function syncCamera(camera) {
    if (!camera) { return; }
    if (Cameras && Cameras.sync) {
      Cameras.sync(camera, camera.id === Store.selectedCameraId);
    }
  }

  function syncAllCameras() {
    for (var i = 0; i < Store.cameras.length; i++) { syncCamera(Store.cameras[i]); }
  }

  /**
   * Tira a câmera da edição: usar quando um sólido ou uma luz passa a ser o
   * objeto ativo do painel Modificar. Não grava histórico.
   * @returns {boolean} true se havia uma câmera selecionada
   */
  function clearSelectedCamera() {
    if (!Store.selectedCameraId) { return false; }
    Store.selectedCameraId = null;
    syncAllCameras();
    Store.emit('cameras-changed', { type: 'selection', camera: null });
    return true;
  }

  /** Adiciona o gabarito da câmera ao grupo de auxiliares da cena. */
  function attachCameraObjects(camera) {
    if (Cameras && Cameras.attach) { Cameras.attach(camera); }
    if (Store.cameraHelpersGroup && camera.helper) {
      Store.cameraHelpersGroup.add(camera.helper);
    }
    syncCamera(camera);
  }

  /** Limpa as atribuições de vista de uma câmera removida (sem emitir). */
  function clearCameraViewBindings(cameraId) {
    var changed = false;
    for (var i = 0; i < Store.VIEW_IDS.length; i++) {
      var viewId = Store.VIEW_IDS[i];
      if (Store.cameraViews[viewId] === cameraId) {
        Store.cameraViews[viewId] = null;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Cria uma nova câmera na cena (sem limite de quantidade): nasce olhando de
   * `position` para `target`, com campo de visão `fov`, nome `Câmera01`...
   * @param {{name?:string, position?:{x:number,y:number,z:number},
   *          target?:{x:number,y:number,z:number}, fov?:number}} [options]
   * @returns {Object} câmera criada
   */
  Store.addCamera = function (options) {
    options = options || {};
    var position = Cameras.cloneVec(options.position || Cameras.DEFAULT_POSITION);
    var target = Cameras.cloneVec(options.target || Cameras.DEFAULT_TARGET);

    if (Cameras.distanceBetween(position, target) < 1e-6) {
      target = {
        x: position.x,
        y: position.y,
        z: position.z - Cameras.DEFAULT_LENGTH
      };
    }

    var camera = {
      id: 'c' + (++cameraSeq),
      name: options.name ? Store.uniqueCameraName(options.name) : Store.nextCameraName('Câmera'),
      position: position,
      target: target,
      fov: Cameras.clampFov(options.fov !== undefined ? options.fov : Cameras.DEFAULT_FOV),
      color: Cameras.DEFAULT_COLOR,
      three: null,
      helper: null
    };

    Store.cameras.push(camera);
    Store.selectedCameraId = camera.id;
    attachCameraObjects(camera);
    syncAllCameras();

    // a câmera nasce como objeto ativo do Modificar: sólidos e luzes saem
    if (Store.selectionId || Store.selectionIds.length) {
      Store.selectionIds = [];
      Store.selectionId = null;
      Store.refreshHighlight();
      Store.emit('selection-changed', Store.getSelected());
    }
    if (Store.selectedLightId) { clearSelectedLight(); }

    Store.emit('cameras-changed', { type: 'add', camera: camera });
    Store.commit('Adicionar câmera');
    return camera;
  };

  /**
   * Remove a câmera (e libera os objetos Three.js). Se era exibida em alguma
   * vista, a vista volta ao modo original; se era a selecionada, a vizinha
   * assume o painel.
   * @param {string} id
   * @returns {boolean}
   */
  Store.removeCamera = function (id) {
    var camera = Store.getCamera(id);
    if (!camera) { return false; }

    var index = Store.cameras.indexOf(camera);
    Store.cameras.splice(index, 1);
    if (Cameras && Cameras.dispose) { Cameras.dispose(camera); }

    if (Store.selectedCameraId === id) {
      Store.selectedCameraId = Store.cameras.length
        ? Store.cameras[Math.min(index, Store.cameras.length - 1)].id
        : null;
    }

    var viewsChanged = clearCameraViewBindings(id);
    syncAllCameras();

    if (viewsChanged) {
      Store.emit('camera-views-changed', { type: 'remove', camera: camera });
    }
    Store.emit('cameras-changed', { type: 'remove', camera: camera });
    Store.commit('Excluir câmera');
    return true;
  };

  /**
   * Escolhe a câmera em edição (painel Câmeras e painel Modificar; não entra
   * no histórico). A câmera passa a ser o objeto ativo: a seleção de sólidos
   * e a luz em edição são limpas. O evento é emitido também quando a câmera
   * já estava selecionada, para a UI abrir o Modificar (clique na ponta).
   * @param {string|null} id
   * @returns {Object|null}
   */
  Store.selectCamera = function (id) {
    var camera = id ? Store.getCamera(id) : null;
    var next = camera ? camera.id : null;
    var changed = next !== Store.selectedCameraId;

    if (changed) {
      Store.selectedCameraId = next;
      syncAllCameras();
    }

    if (camera && (Store.selectionId || Store.selectionIds.length)) {
      Store.selectionIds = [];
      Store.selectionId = null;
      Store.refreshHighlight();
      Store.emit('selection-changed', Store.getSelected());
    }
    if (camera) { clearSelectedLight(); }

    if (changed || camera) {
      Store.emit('cameras-changed', { type: 'selection', camera: camera });
    }
    return camera;
  };

  /** Renomeia a câmera (nome único entre as câmeras). */
  Store.setCameraName = function (id, name) {
    var camera = Store.getCamera(id);
    if (!camera) { return false; }
    var clean = String(name || '').trim();
    if (!clean || clean === camera.name) { return false; }
    camera.name = Store.uniqueCameraName(clean);
    if (camera.three) { camera.three.name = camera.name + ' (câmera)'; }
    if (camera.helper) { camera.helper.name = camera.name + ' (auxiliar)'; }
    Store.emit('cameras-changed', { type: 'rename', camera: camera });
    Store.commit('Renomear câmera');
    return true;
  };

  /** Ajusta o campo de visão vertical da câmera (10°–120°). */
  Store.setCameraFov = function (id, value) {
    var camera = Store.getCamera(id);
    if (!camera) { return false; }
    var n = Number(value);
    if (!isFinite(n)) { return false; }
    camera.fov = Cameras.clampFov(n);
    syncCamera(camera);
    Store.emit('cameras-changed', { type: 'update', camera: camera });
    Store.commit('Campo de visão da câmera', 'camera-fov:' + id);
    return true;
  };

  /**
   * Move a posição ou o alvo da câmera em um eixo.
   * @param {string} id
   * @param {'position'|'target'} end
   * @param {'x'|'y'|'z'} axis
   * @param {number} value
   * @returns {boolean}
   */
  Store.setCameraPosition = function (id, end, axis, value) {
    var camera = Store.getCamera(id);
    if (!camera || CAMERA_ENDS.indexOf(end) < 0 || LIGHT_AXES.indexOf(axis) < 0) { return false; }
    var n = Number(value);
    if (!isFinite(n)) { return false; }

    camera[end][axis] = n;
    syncCamera(camera);
    Store.emit('cameras-changed', { type: 'update', camera: camera });
    Store.commit(end === 'target' ? 'Alvo da câmera' : 'Posição da câmera',
      'camera-position:' + id + ':' + end);
    return true;
  };

  /**
   * Move a posição ou o alvo da câmera para um ponto {x,y,z} em um gesto
   * contínuo (arraste na vista pelo painel Modificar). Não grava histórico:
   * quem chama grava um passo só ao soltar (`Store.commit('Mover ponto da câmera')`).
   * @param {string} id
   * @param {'position'|'target'} end
   * @param {{x:number,y:number,z:number}} position
   * @returns {boolean}
   */
  Store.moveCameraEnd = function (id, end, position) {
    var camera = Store.getCamera(id);
    if (!camera || CAMERA_ENDS.indexOf(end) < 0 || !position) { return false; }
    var x = Number(position.x);
    var y = Number(position.y);
    var z = Number(position.z);
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) { return false; }

    camera[end].x = x;
    camera[end].y = y;
    camera[end].z = z;
    syncCamera(camera);
    Store.emit('cameras-changed', { type: 'transform', camera: camera });
    return true;
  };

  /**
   * Substitui uma das vistas pela vista de uma câmera (ou restaura a vista
   * original com `cameraId = null`). Só uma câmera por vista: atribuir outra
   * substitui a anterior. Entra no histórico (Desfazer/Refazer).
   * @param {'top'|'front'|'right'|'user'} viewId
   * @param {string|null} cameraId
   * @returns {boolean} true se a atribuição mudou
   */
  Store.setCameraView = function (viewId, cameraId) {
    if (Store.VIEW_IDS.indexOf(viewId) < 0) { return false; }
    var next = cameraId || null;
    if (next && !Store.getCamera(next)) { return false; }
    if (Store.cameraViews[viewId] === next) { return false; }

    Store.cameraViews[viewId] = next;
    Store.emit('camera-views-changed', {
      type: 'assign',
      viewId: viewId,
      cameraId: next,
      camera: next ? Store.getCamera(next) : null
    });
    Store.commit(next ? 'Exibir câmera na vista' : 'Restaurar vista original');
    return true;
  };

  /**
   * Alterna a câmera em uma vista: se ela já está lá, restaura a vista
   * original; caso contrário, substitui a vista pela câmera.
   * @returns {boolean} true se a vista passou a exibir a câmera
   */
  Store.toggleCameraView = function (cameraId, viewId) {
    if (!cameraId || !Store.getCamera(cameraId)) { return false; }
    var active = Store.cameraViews[viewId] === cameraId;
    Store.setCameraView(viewId, active ? null : cameraId);
    return !active;
  };

  /**
   * Restaura as vistas originais (todas ou só as que exibem a câmera dada).
   * @param {string} [cameraId] se omitido, restaura as 4 vistas
   * @returns {boolean} true se alguma vista mudou
   */
  Store.clearCameraViews = function (cameraId) {
    var changed = false;
    for (var i = 0; i < Store.VIEW_IDS.length; i++) {
      var viewId = Store.VIEW_IDS[i];
      var current = Store.cameraViews[viewId];
      if (!current) { continue; }
      if (cameraId && current !== cameraId) { continue; }
      Store.cameraViews[viewId] = null;
      changed = true;
    }
    if (!changed) { return false; }
    Store.emit('camera-views-changed', { type: 'clear', cameraId: cameraId || null });
    Store.commit('Restaurar vista original');
    return true;
  };

  /* ------------------------------------------------------------------ */
  /* Materiais, cores, exibição e realce                               */
  /* ------------------------------------------------------------------ */

  /**
   * Mantém a malha com a cor real do material em qualquer estado: a seleção
   * é indicada apenas pela linha amarela do realce.
   * @param {Object} solid
   */
  function applySolidDisplayColor(solid) {
    if (!solid || !solid.mesh || !solid.mesh.material) { return; }
    solid.mesh.material.color.set(solid.color);
  }

  /** Aplica cor + acabamento (shininess/specular) ao material da malha. */
  function paintSolid(solid, color, materialId) {
    solid.color = color;
    solid.materialId = materialId;
    applyFinish(solid.mesh.material, materialId);
    applySolidDisplayColor(solid);
  }

  function applyFinish(meshMaterial, materialId) {
    var finish = Materials.finishOf(materialId);
    meshMaterial.shininess = finish.shininess;
    meshMaterial.specular.set(finish.specular);
    meshMaterial.needsUpdate = true;
  }

  /**
   * Atribui um material do catálogo ao sólido (cor + acabamento fosco).
   * @param {string} id
   * @param {string} materialId id de `Dweb.Materials.LIST`
   * @returns {boolean} false se o sólido ou o material não existe
   */
  Store.setSolidMaterial = function (id, materialId) {
    var solid = Store.getSolid(id);
    var material = Materials.get(materialId);
    if (!solid || !material) { return false; }
    paintSolid(solid, material.color, material.id);
    Store.emit('solids-changed', {
      type: 'material',
      solid: solid,
      material: material
    });
    Store.commit('Aplicar material');
    return true;
  };

  Store.setSolidColor = function (id, color) {
    var solid = Store.getSolid(id);
    if (!solid) { return; }
    paintSolid(solid, color, Materials.idForColor(color));
    Store.emit('solids-changed', { type: 'color', solid: solid });
    // o seletor de cor emite 'input' sem parar: vira um único passo
    Store.commit('Cor do sólido', 'color:' + solid.id);
  };

  Store.applyColorToAll = function (color) {
    var materialId = Materials.idForColor(color);
    for (var i = 0; i < Store.solids.length; i++) {
      paintSolid(Store.solids[i], color, materialId);
    }
    Store.emit('solids-changed', { type: 'color-all' });
    Store.commit('Cor em todos os sólidos');
  };

  /** Reaplica modo de exibição (sólido / aramado / sólido+aramado) e cor das arestas. */
  Store.refreshDisplay = function () {
    var mode = Store.settings.displayMode;
    var wire = new THREE.Color(Store.settings.wireColor);

    for (var i = 0; i < Store.solids.length; i++) {
      var solid = Store.solids[i];
      solid.mesh.material.wireframe = (mode === 'wire');
      if (solid.edges) {
        solid.edges.visible = (mode === 'shadedwire');
        solid.edges.material.color.copy(wire);
      }
    }
    Store.emit('display-changed', mode);
  };

  /**
   * Atualiza a aparência de seleção: a malha preserva a cor do material e o
   * sólido selecionado ganha apenas um contorno amarelo (caixa de realce) na
   * cor configurada em *Realce (seleção)*; as arestas do modo sólido+aramado
   * mantêm a cor normal das arestas.
   */
  Store.refreshHighlight = function () {
    var wire = new THREE.Color(Store.settings.wireColor);
    var selectColor = new THREE.Color(Store.settings.accentColor || Store.SELECTION_COLOR);

    for (var i = 0; i < Store.solids.length; i++) {
      var solid = Store.solids[i];
      applySolidDisplayColor(solid);
      if (solid.highlight) {
        solid.highlight.visible = Store.isSelected(solid.id);
        solid.highlight.material.color.copy(selectColor);
      }
      if (solid.edges) {
        solid.edges.material.color.copy(wire);
        if (Store.settings.displayMode === 'shadedwire') {
          solid.edges.visible = true;
        }
      }
    }
  };

  /* ------------------------------------------------------------------ */
  /* Transformações                                                     */
  /* ------------------------------------------------------------------ */

  Store.touchTransform = function (solid) {
    if (!solid) { return; }
    solid.mesh.updateMatrixWorld(true);
    Store.emit('transform-changed', solid);
  };

  Store.resetTransform = function (id) {
    var solid = Store.getSolid(id);
    if (!solid) { return; }
    solid.mesh.position.set(0, 0, 0);
    solid.mesh.rotation.set(0, 0, 0);
    solid.mesh.scale.set(1, 1, 1);
    Store.touchTransform(solid);
    Store.commit('Zerar transformação');
  };

  Store.snapValue = function (value) {
    var step = Store.settings.snapStep;
    if (!Store.settings.snapEnabled || !step || step <= 0) { return value; }
    return Math.round(value / step) * step;
  };

  /* ------------------------------------------------------------------ */
  /* Histórico (desfazer / refazer)                                     */
  /* ------------------------------------------------------------------ */

  /** Máximo de passos guardados no histórico (limita a memória). */
  Store.HISTORY_LIMIT = 50;

  /** Janela (ms) em que commits seguidos da mesma chave viram um passo só. */
  var HISTORY_COALESCE_MS = 600;

  var history = {
    undo: [],      // passos anteriores: [{ state, label }]
    redo: [],      // passos à frente do estado atual
    current: null, // estado da cena como está gravado (último commit)
    ready: false,  // já existe um estado inicial gravado
    batch: 0,      // > 0: commits adiados (transação em andamento)
    label: null,   // rótulo da transação em andamento
    lastKey: null, // chave do último commit (agrupa commits contínuos)
    lastTime: 0
  };

  /** Geometrias que saíram da cena mas podem estar em algum estado. */
  var retiredGeometries = [];

  /**
   * Aposenta uma geometria retirada da cena (troca de malha ou exclusão).
   * O descarte de fato fica para `collectRetiredGeometries`, quando nenhum
   * estado do histórico nem a cena viva apontam mais para ela.
   * @param {THREE.BufferGeometry} geometry
   */
  function retireGeometry(geometry) {
    if (!geometry) { return; }
    if (retiredGeometries.indexOf(geometry) < 0) { retiredGeometries.push(geometry); }
  }

  /** Geometrias ainda em uso (cena viva + todos os estados do histórico). */
  function collectAliveGeometries() {
    var alive = [];
    var states = [];
    var i, j, state;

    for (i = 0; i < Store.solids.length; i++) { alive.push(Store.solids[i].mesh.geometry); }

    if (history.current) { states.push(history.current); }
    for (i = 0; i < history.undo.length; i++) { states.push(history.undo[i].state); }
    for (i = 0; i < history.redo.length; i++) { states.push(history.redo[i].state); }

    for (i = 0; i < states.length; i++) {
      state = states[i];
      for (j = 0; j < state.solids.length; j++) { alive.push(state.solids[j].geometry); }
    }
    return alive;
  }

  /** Descarta as geometrias aposentadas que nenhum estado usa mais. */
  function collectRetiredGeometries() {
    if (!retiredGeometries.length) { return; }
    var alive = collectAliveGeometries();
    var keep = [];
    for (var i = 0; i < retiredGeometries.length; i++) {
      var geometry = retiredGeometries[i];
      if (alive.indexOf(geometry) >= 0) { keep.push(geometry); continue; }
      if (geometry.dispose) { geometry.dispose(); }
    }
    retiredGeometries = keep;
  }

  function capturePart(part) {
    return {
      name: part.name,
      color: part.color,
      materialId: part.materialId,
      start: part.start,
      count: part.count,
      matrix: part.matrix.toArray()
    };
  }

  /**
   * Fotografia leve de um sólido: metadados, transformação e referência para
   * a geometria (as malhas não são copiadas — uma malha substituída continua
   * viva enquanto algum estado apontar para ela).
   * @param {Object} solid
   */
  function captureSolid(solid) {
    var mesh = solid.mesh;
    return {
      id: solid.id,
      name: solid.name,
      color: solid.color,
      materialId: solid.materialId,
      visible: solid.visible,
      triangles: solid.triangles,
      primitive: solid.primitive ? {
        kind: solid.primitive.kind,
        size: solid.primitive.size,
        target: solid.primitive.target
      } : null,
      parts: solid.parts ? solid.parts.map(capturePart) : null,
      geometry: mesh.geometry,
      position: [mesh.position.x, mesh.position.y, mesh.position.z],
      quaternion: [mesh.quaternion.x, mesh.quaternion.y, mesh.quaternion.z, mesh.quaternion.w],
      scale: [mesh.scale.x, mesh.scale.y, mesh.scale.z]
    };
  }

  /** Fotografia leve de uma luz (só valores; a luz Three.js é recriada). */
  function captureLight(light) {
    var type = light.type === 'omni' ? 'omni' : 'spot';
    var data = {
      id: light.id,
      type: type,
      name: light.name,
      color: light.color,
      intensity: light.intensity,
      origin: [light.origin.x, light.origin.y, light.origin.z],
      castShadow: light.castShadow !== false
    };
    if (type === 'spot') {
      data.angle = light.angle;
      data.penumbra = light.penumbra;
      data.target = [light.target.x, light.target.y, light.target.z];
      data.dir = [light.dir.x, light.dir.y, light.dir.z];
      data.sense = light.sense < 0 ? -1 : 1;
    }
    return data;
  }

  /** Fotografia leve de uma câmera (só valores; o Three.js é recriado). */
  function captureCamera(camera) {
    return {
      id: camera.id,
      name: camera.name,
      position: [camera.position.x, camera.position.y, camera.position.z],
      target: [camera.target.x, camera.target.y, camera.target.z],
      fov: camera.fov
    };
  }

  /** Fotografia da cena (sólidos, luzes e câmeras na ordem + seleção/vistas). */
  function captureState() {
    return {
      solids: Store.solids.map(captureSolid),
      lights: Store.lights.map(captureLight),
      cameras: Store.cameras.map(captureCamera),
      cameraViews: {
        top: Store.cameraViews.top,
        front: Store.cameraViews.front,
        right: Store.cameraViews.right,
        user: Store.cameraViews.user
      },
      selectionIds: Store.selectionIds.slice()
    };
  }

  function sameList(a, b) {
    if (a === b) { return true; }
    if (!a || !b || a.length !== b.length) { return false; }
    for (var i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) { return false; }
    }
    return true;
  }

  function samePrimitive(a, b) {
    if (a === b) { return true; }
    if (!a || !b) { return false; }
    return a.kind === b.kind && a.size === b.size && a.target === b.target;
  }

  function sameParts(a, b) {
    if (a === b) { return true; }
    if (!a || !b || a.length !== b.length) { return false; }
    for (var i = 0; i < a.length; i++) {
      var pa = a[i];
      var pb = b[i];
      if (pa.name !== pb.name || pa.color !== pb.color || pa.materialId !== pb.materialId
        || pa.start !== pb.start || pa.count !== pb.count
        || !sameList(pa.matrix, pb.matrix)) { return false; }
    }
    return true;
  }

  function sameSolid(a, b) {
    if (a.id !== b.id || a.geometry !== b.geometry || a.name !== b.name
      || a.color !== b.color || a.materialId !== b.materialId
      || a.visible !== b.visible || a.triangles !== b.triangles) { return false; }
    if (!sameList(a.position, b.position) || !sameList(a.quaternion, b.quaternion)
      || !sameList(a.scale, b.scale)) { return false; }
    if (!samePrimitive(a.primitive, b.primitive)) { return false; }
    return sameParts(a.parts, b.parts);
  }

  function sameLight(a, b) {
    if (a === b) { return true; }
    if (!a || !b) { return false; }
    var typeA = a.type === 'omni' ? 'omni' : 'spot';
    var typeB = b.type === 'omni' ? 'omni' : 'spot';
    if (a.id !== b.id || typeA !== typeB || a.name !== b.name || a.color !== b.color
      || a.intensity !== b.intensity || a.castShadow !== b.castShadow) { return false; }
    if (!sameList(a.origin, b.origin)) { return false; }
    if (typeA === 'omni') { return true; }
    return a.angle === b.angle && a.penumbra === b.penumbra && a.sense === b.sense
      && sameList(a.target, b.target) && sameList(a.dir, b.dir);
  }

  function sameCamera(a, b) {
    if (a === b) { return true; }
    if (!a || !b) { return false; }
    return a.id === b.id && a.name === b.name && a.fov === b.fov
      && sameList(a.position, b.position) && sameList(a.target, b.target);
  }

  /** Compara o conteúdo da cena (a seleção sozinha não gera passo). */
  function sameState(a, b) {
    if (!a || !b || a.solids.length !== b.solids.length) { return false; }
    for (var i = 0; i < a.solids.length; i++) {
      if (!sameSolid(a.solids[i], b.solids[i])) { return false; }
    }
    var lightsA = a.lights || [];
    var lightsB = b.lights || [];
    if (lightsA.length !== lightsB.length) { return false; }
    for (var j = 0; j < lightsA.length; j++) {
      if (!sameLight(lightsA[j], lightsB[j])) { return false; }
    }
    var camerasA = a.cameras || [];
    var camerasB = b.cameras || [];
    if (camerasA.length !== camerasB.length) { return false; }
    for (var k = 0; k < camerasA.length; k++) {
      if (!sameCamera(camerasA[k], camerasB[k])) { return false; }
    }
    var viewsA = a.cameraViews || {};
    var viewsB = b.cameraViews || {};
    for (var v = 0; v < Store.VIEW_IDS.length; v++) {
      var viewId = Store.VIEW_IDS[v];
      if ((viewsA[viewId] || null) !== (viewsB[viewId] || null)) { return false; }
    }
    return true;
  }

  /** Informação atual do histórico (usada pela UI nos botões). */
  function currentHistoryInfo() {
    var undoTop = history.undo[history.undo.length - 1];
    var redoTop = history.redo[history.redo.length - 1];
    return {
      canUndo: history.undo.length > 0,
      canRedo: history.redo.length > 0,
      undoLabel: undoTop ? undoTop.label : '',
      redoLabel: redoTop ? redoTop.label : ''
    };
  }

  function emitHistory() {
    Store.emit('history-changed', currentHistoryInfo());
  }

  /**
   * Grava o estado atual da cena como um passo do histórico.
   *
   * Chamadas dentro de `Store.transaction` são adiadas para o fim dela (a
   * transação decide o rótulo) e chamadas repetidas com a mesma `key` dentro
   * de `HISTORY_COALESCE_MS` viram um passo só — é o que transforma o arraste
   * de um seletor de cor ou do slider de tesselação num único Ctrl+Z.
   * @param {string} [label] descrição do passo (status e title dos botões)
   * @param {string} [key] chave de agrupamento de commits contínuos
   * @returns {boolean} true se um passo novo entrou no histórico
   */
  Store.commit = function (label, key) {
    if (history.batch > 0) {
      if (!history.label) { history.label = label || null; }
      return false;
    }

    if (!history.ready) {
      history.ready = true;
      history.current = captureState();
      emitHistory();
      return false;
    }

    var next = captureState();
    if (sameState(history.current, next)) {
      // a cena não mudou, mas a seleção pode ter mudado: mantém o estado
      // gravado coerente para que o próximo Ctrl+Z devolva a seleção certa
      history.current.selectionIds = next.selectionIds;
      return false;
    }

    var now = (new Date()).getTime();
    var coalesce = !!key && key === history.lastKey
      && (now - history.lastTime) < HISTORY_COALESCE_MS
      && history.undo.length > 0;

    if (!coalesce) {
      history.undo.push({ state: history.current, label: label || '' });
      if (history.undo.length > Store.HISTORY_LIMIT) { history.undo.shift(); }
    }
    history.redo.length = 0;
    history.current = next;
    history.lastKey = key || null;
    history.lastTime = now;

    collectRetiredGeometries();
    emitHistory();
    return true;
  };

  /**
   * Agrupa várias mutações num único passo do histórico (Anexar, Separar,
   * duplicar, criar primitiva com ajuste de posição etc.).
   * @param {string} label rótulo do passo
   * @param {Function} fn mutações
   * @param {string} [key] chave de agrupamento de commits contínuos
   * @returns {*} valor devolvido por fn
   */
  Store.transaction = function (label, fn, key) {
    history.batch++;
    if (label && !history.label) { history.label = label; }
    var result;
    try {
      result = fn();
    } finally {
      history.batch--;
      if (history.batch === 0) {
        var done = history.label;
        history.label = null;
        Store.commit(done, key);
      }
    }
    return result;
  };

  Store.canUndo = function () { return history.undo.length > 0; };
  Store.canRedo = function () { return history.redo.length > 0; };
  Store.getHistoryInfo = currentHistoryInfo;

  /**
   * Desfaz o último passo do histórico.
   * @returns {boolean} false se não havia nada para desfazer
   */
  Store.undo = function () {
    if (!history.undo.length) { return false; }
    var entry = history.undo.pop();
    history.redo.push({ state: history.current, label: entry.label });
    history.current = entry.state;
    history.lastKey = null;
    history.lastTime = 0;
    applyState(entry.state);
    collectRetiredGeometries();
    emitHistory();
    return true;
  };

  /**
   * Refaz o último passo desfeito.
   * @returns {boolean} false se não havia nada para refazer
   */
  Store.redo = function () {
    if (!history.redo.length) { return false; }
    var entry = history.redo.pop();
    history.undo.push({ state: history.current, label: entry.label });
    if (history.undo.length > Store.HISTORY_LIMIT) { history.undo.shift(); }
    history.current = entry.state;
    history.lastKey = null;
    history.lastTime = 0;
    applyState(entry.state);
    collectRetiredGeometries();
    emitHistory();
    return true;
  };

  /**
   * Esvazia o histórico e grava o estado atual como ponto de partida
   * (chamado em `Store.init` e depois do plano de exemplo).
   */
  Store.resetHistory = function () {
    history.undo.length = 0;
    history.redo.length = 0;
    history.batch = 0;
    history.label = null;
    history.lastKey = null;
    history.lastTime = 0;
    history.current = captureState();
    history.ready = true;
    collectRetiredGeometries();
    emitHistory();
  };

  /** Copia as partes gravadas no histórico de volta para `Matrix4`/objetos. */
  function clonePartsData(parts) {
    if (!parts) { return null; }
    return parts.map(function (part) {
      return {
        name: part.name,
        color: part.color,
        materialId: part.materialId,
        start: part.start,
        count: part.count,
        matrix: new THREE.Matrix4().fromArray(part.matrix)
      };
    });
  }

  function clonePrimitiveData(primitive) {
    if (!primitive) { return null; }
    return {
      kind: primitive.kind,
      size: primitive.size,
      target: primitive.target
    };
  }

  /** Recria um sólido da cena a partir de um registro do histórico. */
  function createSolidFromState(data) {
    var material = makeMaterial(data.color, Materials.finishOf(data.materialId));
    var mesh = new THREE.Mesh(data.geometry, material);
    mesh.name = data.name;
    mesh.userData.solidName = data.name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    var solid = {
      id: data.id,
      name: data.name,
      color: data.color,
      materialId: data.materialId,
      mesh: mesh,
      edges: null,
      highlight: null,
      visible: !!data.visible,
      triangles: data.triangles,
      primitive: clonePrimitiveData(data.primitive),
      parts: clonePartsData(data.parts)
    };

    var edges = buildEdges(data.geometry);
    if (edges) {
      mesh.add(edges);
      solid.edges = edges;
    }
    solid.highlight = buildHighlight(data.geometry);
    mesh.add(solid.highlight);

    mesh.visible = solid.visible;
    mesh.position.fromArray(data.position);
    mesh.quaternion.fromArray(data.quaternion);
    mesh.scale.fromArray(data.scale);
    mesh.updateMatrixWorld(true);

    if (Store.solidsGroup) { Store.solidsGroup.add(mesh); }
    return solid;
  }

  /** Leva um sólido existente de volta ao estado gravado no histórico. */
  function applySolidState(solid, data) {
    var mesh = solid.mesh;

    solid.name = data.name;
    solid.visible = !!data.visible;
    solid.triangles = data.triangles;
    solid.primitive = clonePrimitiveData(data.primitive);
    solid.parts = clonePartsData(data.parts);

    paintSolid(solid, data.color, data.materialId);

    mesh.name = data.name;
    mesh.userData.solidName = data.name;
    mesh.visible = solid.visible;

    mesh.position.fromArray(data.position);
    mesh.quaternion.fromArray(data.quaternion);
    mesh.scale.fromArray(data.scale);

    if (mesh.geometry !== data.geometry) { applyGeometry(solid, data.geometry); }
    if (!mesh.parent && Store.solidsGroup) { Store.solidsGroup.add(mesh); }
    mesh.updateMatrixWorld(true);
  }

  /** Recria uma luz (Three.js + gabarito) a partir de um registro do histórico. */
  function createLightFromState(data) {
    var omni = data.type === 'omni';
    var light = {
      id: data.id,
      type: omni ? 'omni' : 'spot',
      name: data.name,
      color: data.color,
      intensity: data.intensity,
      origin: { x: data.origin[0], y: data.origin[1], z: data.origin[2] },
      castShadow: data.castShadow !== false,
      three: null,
      helper: null
    };
    if (!omni) {
      light.angle = data.angle;
      light.penumbra = data.penumbra;
      light.target = { x: data.target[0], y: data.target[1], z: data.target[2] };
      light.dir = { x: data.dir[0], y: data.dir[1], z: data.dir[2] };
      light.sense = data.sense < 0 ? -1 : 1;
    }
    attachLightObjects(light);
    var match = /^l(\d+)$/.exec(light.id);
    if (match) { lightSeq = Math.max(lightSeq, parseInt(match[1], 10)); }
    return light;
  }

  /** Leva uma luz existente de volta ao estado gravado no histórico. */
  function applyLightState(light, data) {
    var omni = data.type === 'omni';
    light.type = omni ? 'omni' : 'spot';
    light.name = data.name;
    light.color = data.color;
    light.intensity = data.intensity;
    light.origin = { x: data.origin[0], y: data.origin[1], z: data.origin[2] };
    light.castShadow = data.castShadow !== false;
    if (omni) {
      delete light.angle;
      delete light.penumbra;
      delete light.target;
      delete light.dir;
      delete light.sense;
    } else {
      light.angle = data.angle;
      light.penumbra = data.penumbra;
      light.target = { x: data.target[0], y: data.target[1], z: data.target[2] };
      light.dir = { x: data.dir[0], y: data.dir[1], z: data.dir[2] };
      light.sense = data.sense < 0 ? -1 : 1;
    }
    if (light.three) {
      light.three.name = light.name + ' (luz)';
      if (light.three.target) { light.three.target.name = light.name + ' (alvo)'; }
    }
    if (light.helper) { light.helper.name = light.name + ' (auxiliar)'; }
    syncLight(light);
  }

  /** Remove uma luz sem passar pelo histórico (usado ao restaurar um estado). */
  function removeLightObject(light) {
    var index = Store.lights.indexOf(light);
    if (index >= 0) { Store.lights.splice(index, 1); }
    if (Lights && Lights.dispose) { Lights.dispose(light); }
  }

  /**
   * Restaura a lista de luzes de um estado do histórico (as luzes são
   * objetos leves: ids preservados, as que faltam são recriadas e as que
   * sobraram são descartadas; se o tipo mudou, a luz é recriada).
   * @param {Array<Object>} lightStates
   */
  function applyLightsState(lightStates) {
    var wanted = {};
    var i;
    for (i = 0; i < lightStates.length; i++) { wanted[lightStates[i].id] = lightStates[i]; }

    var existing = Store.lights.slice();
    for (i = 0; i < existing.length; i++) {
      if (!wanted[existing[i].id]) { removeLightObject(existing[i]); }
    }

    var ordered = [];
    for (i = 0; i < lightStates.length; i++) {
      var data = lightStates[i];
      var type = data.type === 'omni' ? 'omni' : 'spot';
      var light = Store.getSpotLight(data.id);
      if (light && (light.type === 'omni' ? 'omni' : 'spot') !== type) {
        removeLightObject(light);
        light = null;
      }
      if (light) { applyLightState(light, data); }
      else { light = createLightFromState(data); }
      ordered.push(light);
    }

    Store.lights.length = 0;
    for (i = 0; i < ordered.length; i++) { Store.lights.push(ordered[i]); }

    if (Store.selectedLightId && !Store.getSpotLight(Store.selectedLightId)) {
      Store.selectedLightId = Store.lights.length ? Store.lights[0].id : null;
    }
    syncAllLights();
    Store.emit('lights-changed', { type: 'history' });
  }

  /** Recria uma câmera (Three.js + gabarito) a partir de um registro do histórico. */
  function createCameraFromState(data) {
    var camera = {
      id: data.id,
      name: data.name,
      position: { x: data.position[0], y: data.position[1], z: data.position[2] },
      target: { x: data.target[0], y: data.target[1], z: data.target[2] },
      fov: Cameras.clampFov(data.fov),
      color: Cameras.DEFAULT_COLOR,
      three: null,
      helper: null
    };
    attachCameraObjects(camera);
    var match = /^c(\d+)$/.exec(camera.id);
    if (match) { cameraSeq = Math.max(cameraSeq, parseInt(match[1], 10)); }
    return camera;
  }

  /** Leva uma câmera existente de volta ao estado gravado no histórico. */
  function applyCameraState(camera, data) {
    camera.name = data.name;
    camera.position = { x: data.position[0], y: data.position[1], z: data.position[2] };
    camera.target = { x: data.target[0], y: data.target[1], z: data.target[2] };
    camera.fov = Cameras.clampFov(data.fov);
    if (camera.three) { camera.three.name = camera.name + ' (câmera)'; }
    if (camera.helper) { camera.helper.name = camera.name + ' (auxiliar)'; }
    syncCamera(camera);
  }

  /** Remove uma câmera sem passar pelo histórico (usado ao restaurar um estado). */
  function removeCameraObject(camera) {
    var index = Store.cameras.indexOf(camera);
    if (index >= 0) { Store.cameras.splice(index, 1); }
    if (Cameras && Cameras.dispose) { Cameras.dispose(camera); }
  }

  /**
   * Restaura a lista de câmeras de um estado do histórico (ids preservados:
   * as que faltam são recriadas e as que sobraram são descartadas).
   * @param {Array<Object>} cameraStates
   */
  function applyCamerasState(cameraStates) {
    var wanted = {};
    var i;
    for (i = 0; i < cameraStates.length; i++) { wanted[cameraStates[i].id] = cameraStates[i]; }

    var existing = Store.cameras.slice();
    for (i = 0; i < existing.length; i++) {
      if (!wanted[existing[i].id]) { removeCameraObject(existing[i]); }
    }

    var ordered = [];
    for (i = 0; i < cameraStates.length; i++) {
      var data = cameraStates[i];
      var camera = Store.getCamera(data.id);
      if (camera) { applyCameraState(camera, data); }
      else { camera = createCameraFromState(data); }
      ordered.push(camera);
    }

    Store.cameras.length = 0;
    for (i = 0; i < ordered.length; i++) { Store.cameras.push(ordered[i]); }

    if (Store.selectedCameraId && !Store.getCamera(Store.selectedCameraId)) {
      Store.selectedCameraId = Store.cameras.length ? Store.cameras[0].id : null;
    }
    syncAllCameras();
    Store.emit('cameras-changed', { type: 'history' });
  }

  /**
   * Restaura as vistas substituídas por câmeras de um estado do histórico.
   * Ids de câmeras inexistentes são ignorados.
   * @param {Object} views
   */
  function applyCameraViewsState(views) {
    var data = views || {};
    var changed = false;
    for (var i = 0; i < Store.VIEW_IDS.length; i++) {
      var viewId = Store.VIEW_IDS[i];
      var wanted = data[viewId] || null;
      if (wanted && !Store.getCamera(wanted)) { wanted = null; }
      if (Store.cameraViews[viewId] !== wanted) {
        Store.cameraViews[viewId] = wanted;
        changed = true;
      }
    }
    if (changed) {
      Store.emit('camera-views-changed', { type: 'history' });
    }
  }

  /**
   * Aplica um estado do histórico à cena: remove o que sobrou, recria o que
   * falta e atualiza o que existe (os ids dos sólidos, luzes e câmeras são
   * preservados, então seleção e histórico continuam coerentes).
   * @param {{solids:Array<Object>, lights?:Array<Object>, cameras?:Array<Object>,
   *          cameraViews?:Object, selectionIds:Array<string>}} state
   */
  function applyState(state) {
    var wanted = {};
    var i;
    for (i = 0; i < state.solids.length; i++) { wanted[state.solids[i].id] = state.solids[i]; }

    var existing = Store.solids.slice();
    for (i = 0; i < existing.length; i++) {
      if (!wanted[existing[i].id]) { disposeSolid(existing[i]); }
    }

    var ordered = [];
    for (i = 0; i < state.solids.length; i++) {
      var data = state.solids[i];
      var solid = Store.getSolid(data.id);
      if (solid) { applySolidState(solid, data); }
      else { solid = createSolidFromState(data); }
      ordered.push(solid);
    }

    // a ordem da lista acompanha a do estado gravado
    Store.solids.length = 0;
    for (i = 0; i < ordered.length; i++) { Store.solids.push(ordered[i]); }

    var selection = [];
    for (i = 0; i < state.selectionIds.length; i++) {
      if (Store.getSolid(state.selectionIds[i])) { selection.push(state.selectionIds[i]); }
    }
    Store.selectionIds = selection;
    Store.selectionId = selection.length ? selection[0] : null;

    applyLightsState(state.lights || []);
    applyCamerasState(state.cameras || []);
    applyCameraViewsState(state.cameraViews || {});

    Store.refreshDisplay();
    Store.refreshHighlight();
    Store.emit('solids-changed', { type: 'history' });
    Store.emit('selection-changed', Store.getSelected());
    Store.emit('transform-changed', Store.getSelected());
  }

  /* ------------------------------------------------------------------ */
  /* Consultas / estatísticas                                           */
  /* ------------------------------------------------------------------ */

  Store.stats = function () {
    var triangles = 0, visible = 0, i;
    for (i = 0; i < Store.solids.length; i++) {
      triangles += Store.solids[i].triangles;
      if (Store.solids[i].visible) { visible++; }
    }
    return { solids: Store.solids.length, visible: visible, triangles: triangles };
  };

  Store.visibleSolids = function () {
    return Store.solids.filter(function (s) { return s.visible; });
  };

  /**
   * Caixa envolvente do conteúdo (mundo).
   * @param {boolean} [onlySelected] só o sólido selecionado (ignora luzes/câmeras)
   * @param {boolean} [includeLights] soma as posições/pontas das luzes (spot e omni)
   *   e a posição/alvo das câmeras
   * @returns {THREE.Box3|null}
   */
  Store.contentBounds = function (onlySelected, includeLights) {
    var onlySolid = !!(onlySelected && Store.getSelected());
    var list = onlySolid ? [Store.getSelected()] : Store.visibleSolids();
    var lights = (!onlySolid && includeLights) ? Store.lights : [];
    var cameras = (!onlySolid && includeLights) ? Store.cameras : [];

    var box = new THREE.Box3();
    var has = false;
    var i;

    for (i = 0; i < list.length; i++) {
      var mesh = list[i].mesh;
      if (!mesh.geometry.boundingBox) { mesh.geometry.computeBoundingBox(); }
      var b = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      if (!has) { box.copy(b); has = true; } else { box.union(b); }
    }
    for (i = 0; i < lights.length; i++) {
      var light = lights[i];
      box.expandByPoint(new THREE.Vector3(light.origin.x, light.origin.y, light.origin.z));
      if (light.target) {
        box.expandByPoint(new THREE.Vector3(light.target.x, light.target.y, light.target.z));
      }
      has = true;
    }
    for (i = 0; i < cameras.length; i++) {
      var camera = cameras[i];
      box.expandByPoint(new THREE.Vector3(camera.position.x, camera.position.y, camera.position.z));
      box.expandByPoint(new THREE.Vector3(camera.target.x, camera.target.y, camera.target.z));
      has = true;
    }
    return has ? box : null;
  };

  /**
   * Lista de sólidos para exportação.
   * @param {'all'|'visible'|'selected'} [scope]
   */
  Store.exportList = function (scope) {
    var list;
    if (scope === 'selected') {
      list = Store.getSelected() ? [Store.getSelected()] : [];
    } else if (scope === 'visible') {
      list = Store.visibleSolids();
    } else {
      list = Store.solids.slice();
    }
    return list.map(function (solid) {
      return {
        name: solid.name,
        mesh: solid.mesh,
        color: solid.color,
        materialId: solid.materialId
      };
    });
  };

  /* ------------------------------------------------------------------ */
  /* Construção de malhas (helpers internos)                            */
  /* ------------------------------------------------------------------ */

  function makeMaterial(color, finish) {
    finish = finish || Materials.CUSTOM_FINISH;
    return new THREE.MeshPhongMaterial({
      color: new THREE.Color(color),
      shininess: finish.shininess,
      specular: new THREE.Color(finish.specular),
      flatShading: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1
    });
  }

  var MAX_EDGE_TRIANGLES = 250000;

  function buildEdges(geometry) {
    if (Primitives.triangleCount(geometry) > MAX_EDGE_TRIANGLES) { return null; }
    var edgesGeom;
    try {
      edgesGeom = new THREE.EdgesGeometry(geometry, 25);
    } catch (e) {
      return null;
    }
    var mat = new THREE.LineBasicMaterial({
      color: new THREE.Color(Store.settings.wireColor),
      transparent: true,
      opacity: 0.9
    });
    var line = new THREE.LineSegments(edgesGeom, mat);
    line.userData.role = 'edges';
    return line;
  }

  function buildHighlight(geometry) {
    if (!geometry.boundingBox) { geometry.computeBoundingBox(); }
    var bb = geometry.boundingBox;
    var size = new THREE.Vector3().subVectors(bb.max, bb.min);
    var center = new THREE.Vector3().addVectors(bb.min, bb.max).multiplyScalar(0.5);

    // folga para as arestas não coincidirem com as faces (evita z-fighting
    // e mantém a caixa de seleção visível por fora da malha)
    var pad = Math.max(size.x, size.y, size.z, 1e-3) * 0.015;

    var boxGeom = new THREE.BoxGeometry(
      size.x + pad * 2,
      size.y + pad * 2,
      size.z + pad * 2
    );
    var edgesGeom = new THREE.EdgesGeometry(boxGeom);
    boxGeom.dispose();

    var mat = new THREE.LineBasicMaterial({
      // contorno amarelo da seleção (visível só no sólido selecionado)
      color: new THREE.Color(Store.SELECTION_COLOR),
      transparent: true,
      opacity: 0.95
    });
    var line = new THREE.LineSegments(edgesGeom, mat);
    line.position.copy(center);
    line.renderOrder = 998;
    line.visible = false;
    line.userData.role = 'highlight';
    return line;
  }

  Dweb.Store = Store;

})(window);

