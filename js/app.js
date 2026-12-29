/* =====================================================================
 * 3Dweb — App
 * Bootstrap: renderer único (scissor), 4 vistas, loop de render e ações.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var Store = Dweb.Store;
  var STLIO = Dweb.STLIO;
  var ModelIO = Dweb.ModelIO;
  var Primitives = Dweb.Primitives;
  var Materials = Dweb.Materials;
  var UI = Dweb.UI;
  var Draw2D = Dweb.Draw2D;
  var Auth = Dweb.Auth;

  var App = {};

  var renderer = null;
  var scene = null;
  var container = null;
  var canvas = null;
  var viewports = [];
  var activeViewport = null;
  var maximized = null;
  var running = false;
  var exportRenderer = null;
  var renderPreview = null;

  var VIEW_DEFS = [
    { id: 'top', label: 'Superior', kind: 'ortho' },
    { id: 'front', label: 'Frontal', kind: 'ortho' },
    { id: 'right', label: 'Lateral', kind: 'ortho' },
    { id: 'user', label: 'Usuário', kind: 'persp' }
  ];

  /** Atalhos → ferramenta de mouse (ver `Store.EDIT_TOOLS`). */
  var TOOL_KEYS = { v: 'move', r: 'rotate', s: 'scale' };
  var TOOL_LABELS = { move: 'mover', rotate: 'rotacionar', scale: 'escalar' };
  /** Rótulos do eixo da escala no arraste (ciclo do TAB). */
  var SCALE_AXIS_LABELS = { all: 'todos os eixos', x: 'eixo X', y: 'eixo Y', z: 'eixo Z' };
  /** Rótulos do eixo local da rotação no arraste (ciclo do TAB). */
  var ROTATE_AXIS_LABELS = { x: 'eixo X', y: 'eixo Y', z: 'eixo Z' };

  /* ------------------------------------------------------------------ */
  /* Inicialização                                                      */
  /* ------------------------------------------------------------------ */

  App.init = function () {
    container = document.getElementById('viewports');
    canvas = document.getElementById('gl');

    Store.loadSettings();
    // idioma salvo (pt-BR / en) antes de montar a interface
    if (Dweb.I18N) { Dweb.I18N.start(Store.settings.language); }

    renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true
    });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.autoClear = true;
    // sombras das luzes spot no editor: o mapa é atualizado uma vez por frame
    // (autoUpdate=false + needsUpdate no laço), então as 4 vistas reaproveitam
    // o mesmo shadow map em vez de gerar um por vista
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;

    scene = new THREE.Scene();
    Store.init(scene);

    createViewports();
    UI.init(App);
    if (Draw2D && Draw2D.init) { Draw2D.init(App); }

    bindStoreEvents();
    bindPaneHandles();
    bindKeyboard();
    bindDragAndDrop();

    resize();

    if (global.ResizeObserver) {
      new ResizeObserver(function () { resize(); }).observe(container);
    }
    global.addEventListener('resize', resize);

    startLoop();

    UI.setStatus('Pronto. Abra um STL ou crie um sólido.');
    seedExample();

    // portão de login (conta Google): em file:// ou sem Client ID fica desligado
    if (Auth && Auth.init) { Auth.init(); }

    return App;
  };

  function createViewports() {
    viewports = VIEW_DEFS.map(function (def) {
      var pane = container.querySelector('.vp-pane[data-view="' + def.id + '"]');
      var body = pane.querySelector('.vp-body');
      var axisNode = pane.querySelector('.vp-axis');

      var vp = new Dweb.Viewport({
        id: def.id,
        label: def.label,
        kind: def.kind,
        pane: pane,
        body: body,
        container: container,
        scene: scene,
        onActivate: activate,
        onChange: function () { /* loop contínuo já redesenha */ }
      });
      vp.defaultTitle = def.label;
      vp.defaultAxis = axisNode ? axisNode.textContent : '';
      vp.frameBox(new THREE.Box3(
        new THREE.Vector3(-10, -10, -10),
        new THREE.Vector3(10, 10, 10)
      ));
      return vp;
    });

    activate(viewports[0]);
    syncCameraViews();
  }

  /**
   * Sincroniza as 4 vistas com `Store.cameraViews`: a janela atribuída a uma
   * câmera passa a renderizar pela câmera (título/indicador e botão
   * "Restaurar vista"); as demais voltam à câmera original da vista.
   */
  function syncCameraViews() {
    viewports.forEach(function (vp) {
      var camera = Store.getCameraForView(vp.id);
      var pane = vp.pane;
      if (camera) {
        if (vp.boundCamera !== camera) { vp.bindCamera(camera); }
        else { vp.updateCamera(vp.currentAspect()); }
      } else if (vp.boundCamera) {
        vp.unbindCamera();
      }

      if (!pane) { return; }
      var titleNode = pane.querySelector('.vp-title');
      var axisNode = pane.querySelector('.vp-axis');
      var restore = pane.querySelector('.vp-restore');
      pane.classList.toggle('is-camera', !!camera);

      if (camera) {
        pane.setAttribute('data-camera-id', camera.id);
        if (titleNode) {
          titleNode.textContent = 'Câmera: ' + camera.name;
          titleNode.title = 'Vista ' + vp.defaultTitle + ' substituída pela vista da câmera ' + camera.name;
        }
        if (axisNode) {
          axisNode.textContent = 'perspectiva · ' + Math.round(camera.fov) + '°';
          axisNode.title = 'Vista gerada pela câmera ' + camera.name;
        }
        if (restore) {
          restore.hidden = false;
          restore.title = 'Restaurar a vista ' + vp.defaultTitle + ' (original)';
          restore.setAttribute('aria-label', 'Restaurar a vista ' + vp.defaultTitle);
        }
      } else {
        pane.removeAttribute('data-camera-id');
        if (titleNode) {
          titleNode.textContent = vp.defaultTitle;
          titleNode.removeAttribute('title');
        }
        if (axisNode) {
          axisNode.textContent = vp.defaultAxis;
          axisNode.removeAttribute('title');
        }
        if (restore) {
          restore.hidden = true;
          restore.title = 'Restaurar a vista ' + vp.defaultTitle;
          restore.setAttribute('aria-label', 'Restaurar a vista ' + vp.defaultTitle);
        }
      }
      vp.needsRender = true;
    });
  }

  /**
   * Espelha em `#viewports[data-rotate-axis]` o eixo efetivo da vista ativa
   * (cada vista ortográfica exclui o próprio eixo; Usuário aceita os três).
   */
  function syncRotateAxisAttr() {
    if (!container) { return; }
    var axis = (activeViewport && activeViewport.getRotateAxis)
      ? activeViewport.getRotateAxis()
      : Store.getRotateAxis();
    container.setAttribute('data-rotate-axis', axis);
  }

  function activate(vp) {
    activeViewport = vp;
    viewports.forEach(function (item) {
      if (item === vp) { return; }
      item.deactivate();
      if (item.pane) { item.pane.classList.remove('active'); }
    });
    if (vp && vp.pane) { vp.pane.classList.add('active'); }
    syncRotateAxisAttr();
  }

  App.getViewport = function (id) {
    for (var i = 0; i < viewports.length; i++) {
      if (viewports[i].id === id) { return viewports[i]; }
    }
    return null;
  };

  App.getActiveViewport = function () {
    return activeViewport || viewports[0] || null;
  };

  /* ------------------------------------------------------------------ */
  /* Layout / render                                                    */
  /* ------------------------------------------------------------------ */

  function resize() {
    if (!renderer) { return; }
    var w = container.clientWidth;
    var h = container.clientHeight;
    if (w < 2 || h < 2) { return; }

    renderer.setSize(w, h, false);

    viewports.forEach(function (vp) {
      vp._lastAspect = null;
      vp.needsRender = true;
    });
  }

  function startLoop() {
    if (running) { return; }
    running = true;

    function frame() {
      if (!running) { return; }
      global.requestAnimationFrame(frame);

      var w = container.clientWidth;
      var h = container.clientHeight;
      if (w < 2 || h < 2) { return; }

      // limpa a área total (inclusive os vãos entre as vistas)
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);
      renderer.setClearColor(0x0c0e12, 1);
      renderer.clear();

      // gera o shadow map (luzes spot) uma vez por frame, na primeira vista
      renderer.shadowMap.needsUpdate = true;

      // cada vista limpa e desenha seu próprio retângulo
      renderer.setScissorTest(true);
      for (var i = 0; i < viewports.length; i++) {
        viewports[i].render(renderer, h);
      }
    }

    frame();
  }

  App.redraw = function () {
    viewports.forEach(function (vp) { vp.needsRender = true; });
  };

  /** Renderer principal (exposto para testes/inspeção de sombras e cena). */
  App.getRenderer = function () { return renderer; };


  /* ------------------------------------------------------------------ */
  /* Ações: arquivo                                                     */
  /* ------------------------------------------------------------------ */

  /**
   * Adiciona ao cenário os sólidos de um resultado de parser (um sólido por
   * item de `models`; vários itens entram num passo só do histórico).
   * @param {Object} result resultado de STLIO/ModelIO
   * @returns {{added:Array<Object>, lastSolid:Object|null}}
   */
  function addParsedResult(result) {
    var models = (result.models && result.models.length)
      ? result.models : [result];
    var added = [];
    var addAll = function () {
      models.forEach(function (model) {
        var color = model.color || Store.settings.meshColor;
        var materialId = (model.color && Materials && Materials.idForColor)
          ? Materials.idForColor(model.color) : null;
        var options = {
          name: model.name || result.name,
          color: color,
          select: false
        };
        if (materialId && Materials && Materials.has
            && Materials.has(materialId)) {
          options.material = materialId;
        }
        added.push(Store.addGeometry(model.geometry, options));
      });
      return added.length ? added[added.length - 1] : null;
    };

    var lastSolid = models.length > 1
      ? Store.transaction('Adicionar sólido', addAll)
      : addAll();
    return { added: added, lastSolid: lastSolid };
  }

  App.loadFiles = function (files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) { return; }

    var pending = list.length;
    var loaded = 0;
    var errors = [];
    var lastSolid = null;

    list.forEach(function (file) {
      // .obj/.3ds vão para o ModelIO; 3MF é convertido para STL pelo ModelIO
      // antes de carregar; STL (e demais) seguem no STLIO
      var reader = (ModelIO && ModelIO.accepts(file && file.name))
        ? ModelIO.readFile
        : STLIO.readFile;
      reader(file).then(function (result) {
        var info = addParsedResult(result);
        var added = info.added;
        lastSolid = info.lastSolid;
        loaded++;
        if (added.length > 1) {
          UI.setStatus(added.length + ' sólidos importados de "'
            + (file.name || 'arquivo') + '" · '
            + result.triangleCount + ' triângulos.');
        } else if (lastSolid) {
          UI.setStatus('"' + lastSolid.name + '"'
            + (result.format === '3mf' ? ' convertido para STL e carregado' : ' carregado')
            + ' · ' + result.triangleCount + ' triângulos.');
        }
      }).catch(function (err) {
        errors.push((file.name || 'arquivo') + ': ' + (err && err.message ? err.message : err));
      }).then(function () {
        pending--;
        if (pending > 0) { return; }

        if (loaded > 0) {
          if (lastSolid) { Store.select(lastSolid.id); }
          App.frameAll();
          UI.toast(loaded + ' arquivo(s) carregado(s).');
        }
        if (errors.length) {
          UI.setStatus(errors.join(' | '), true);
          UI.toast('Falha ao ler ' + errors.length + ' arquivo(s).');
        }
        App.redraw();
      });
    });
  };

  /**
   * Carrega um ou mais arquivos 3MF como sólidos da cena (um sólido por item
   * de build; com vários itens, todos entram no mesmo passo de histórico).
   * Aceita File/Blob, FileList/array de arquivos, ArrayBuffer/Uint8Array ou
   * um resultado já parseado (`ModelIO.parse3MF`). Seleciona o último sólido,
   * enquadra a cena e atualiza status/toast; erros viram aviso na statusbar.
   * @param {File|Blob|FileList|Array|ArrayBuffer|Uint8Array|Object} source
   * @returns {Promise<Array<Object>>} sólidos adicionados
   */
  App.load3MF = function (source) {
    var isList = !!source && (
      Array.isArray(source)
      || (typeof FileList !== 'undefined' && source instanceof FileList)
      || (typeof source.length === 'number' && typeof source.item === 'function')
    );
    var list = isList ? Array.prototype.slice.call(source) : [source];
    if (!list.length) { return Promise.resolve([]); }

    var allAdded = [];
    var loaded = 0;
    var lastSolid = null;
    var errors = [];

    function parseOne(item) {
      if (item && item.models && item.format === '3mf') {
        return Promise.resolve(item);
      }
      if (item && typeof item.arrayBuffer === 'function'
          && ModelIO && typeof ModelIO.load3MF === 'function') {
        return ModelIO.load3MF(item);
      }
      if (item && typeof item.arrayBuffer === 'function') {
        var name = item.name || 'modelo.3mf';
        return item.arrayBuffer().then(function (buffer) {
          var base = String(name).replace(/^.*[\\/]/, '')
            .replace(/\.[a-z0-9]+$/i, '');
          return ModelIO.parse3MF(buffer, base || 'Modelo');
        });
      }
      if (ModelIO && typeof ModelIO.parse3MF === 'function') {
        return Promise.resolve(ModelIO.parse3MF(item, 'modelo.3mf'));
      }
      return Promise.reject(new Error('Leitor 3MF indisponível.'));
    }

    var tasks = list.map(function (item, index) {
      var sourceName = (item && item.name)
        ? item.name : ('arquivo-' + (index + 1) + '.3mf');
      return parseOne(item).then(function (result) {
        var info = addParsedResult(result);
        for (var i = 0; i < info.added.length; i++) { allAdded.push(info.added[i]); }
        lastSolid = info.lastSolid || lastSolid;
        loaded++;
        if (info.added.length > 1) {
          UI.setStatus(info.added.length + ' sólidos importados de "'
            + sourceName + '" · ' + result.triangleCount + ' triângulos.');
        } else if (lastSolid) {
          UI.setStatus('"' + lastSolid.name
            + '" convertido para STL e carregado · '
            + result.triangleCount + ' triângulos.');
        }
      }).catch(function (err) {
        errors.push(sourceName + ': ' + (err && err.message ? err.message : err));
      });
    });

    return Promise.all(tasks).then(function () {
      if (loaded > 0) {
        if (lastSolid) { Store.select(lastSolid.id); }
        App.frameAll();
        UI.toast(loaded + ' arquivo(s) carregado(s).');
      }
      if (errors.length) {
        UI.setStatus(errors.join(' | '), true);
        UI.toast('Falha ao ler ' + errors.length + ' arquivo(s).');
      }
      App.redraw();
      return allAdded;
    });
  };

  App.exportSTL = function (kind) {
    var list = Store.exportList('all');
    if (!list.length) {
      UI.setStatus('Nada para exportar: a cena está vazia.', true);
      UI.toast('Cena vazia.');
      return;
    }

    var stamp = timestamp();
    var filename = '3dweb-' + stamp + (kind === 'ascii' ? '-ascii.stl' : '.stl');

    try {
      if (kind === 'ascii') {
        STLIO.download(filename, STLIO.toAscii(list), 'model/stl');
      } else {
        STLIO.download(filename, STLIO.toBinary(list, '3Dweb STL - ' + stamp), 'model/stl');
      }
      UI.setStatus('STL salvo: ' + filename + ' · ' + list.length + ' sólido(s).');
      UI.toast('Arquivo STL gerado.');
    } catch (e) {
      UI.setStatus('Erro ao gerar STL: ' + e.message, true);
    }
  };

  /** Salva a cena em 3MF com materiais (cores/nomes) preservados por sólido. */
  App.export3MF = function () {
    var list = Store.exportList('all');
    if (!list.length) {
      UI.setStatus('Nada para exportar: a cena está vazia.', true);
      UI.toast('Cena vazia.');
      return;
    }

    var stamp = timestamp();
    var filename = '3dweb-' + stamp + '.3mf';
    try {
      var data = ModelIO.to3MF(list, { title: '3Dweb ' + stamp });
      STLIO.download(filename, data, 'model/3mf');
      UI.setStatus('3MF salvo: ' + filename + ' · ' + list.length
        + ' sólido(s) com materiais.');
      UI.toast('Arquivo 3MF gerado.');
    } catch (e) {
      UI.setStatus('Erro ao gerar 3MF: ' + e.message, true);
    }
  };

  /** Salva a cena em 3DS com sólidos, materiais, luzes e câmeras. */
  App.export3DS = function () {
    var list = Store.exportList('all');
    var lights = (Store.lights || []).slice();
    var cameras = (Store.cameras || []).slice();
    if (!list.length && !lights.length && !cameras.length) {
      UI.setStatus('Nada para exportar: a cena está vazia.', true);
      UI.toast('Cena vazia.');
      return;
    }

    var stamp = timestamp();
    var filename = '3dweb-' + stamp + '.3ds';
    try {
      var data = ModelIO.to3DS(list, { lights: lights, cameras: cameras });
      STLIO.download(filename, data, 'model/3ds');
      UI.setStatus('3DS salvo: ' + filename + ' · ' + list.length
        + ' sólido(s), ' + lights.length + ' luz(es), '
        + cameras.length + ' câmera(s).');
      UI.toast('Arquivo 3DS gerado.');
    } catch (e) {
      UI.setStatus('Erro ao gerar 3DS: ' + e.message, true);
    }
  };

  function timestamp() {
    var d = new Date();
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate())
      + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  }

  /* ------------------------------------------------------------------ */
  /* Ações: sólidos                                                     */
  /* ------------------------------------------------------------------ */

  App.addPrimitive = function (kind, size) {
    var dim = (typeof size === 'number' && size > 0) ? size : 20;
    var target = Primitives.DEFAULT_TRIANGLES[kind];
    var geometry;
    try {
      geometry = Primitives.createTessellated(kind, dim, target);
    } catch (e) {
      UI.setStatus(e.message, true);
      return null;
    }

    // criação + apoio na grade formam um único passo no histórico
    var solid = Store.transaction('Criar sólido', function () {
      var added = Store.addGeometry(geometry, {
        baseName: Primitives.BASE_NAMES[kind],
        color: Store.settings.meshColor,
        material: Primitives.DEFAULT_MATERIALS[kind],
        select: true,
        primitive: Primitives.descriptor(kind, dim, target)
      });

      // apoia a primitiva sobre o plano da grade (como no 3D Studio)
      if (geometry.boundingBox) {
        added.mesh.position.y = -geometry.boundingBox.min.y;
        Store.touchTransform(added);
      }
      return added;
    });

    UI.setStatus('"' + solid.name + '" criado · ' + solid.triangles
      + ' triângulos (ajuste no painel de propriedades).');
    App.redraw();
    return solid;
  };

  /**
   * Gera um sólido 3D a partir do desenho do módulo 2D (Draw2D.extrude).
   * A extrusão sobe ao longo de +Y e já nasce apoiada na grade.
   * @param {{height?:number, thickness?:number}} [options]
   * @returns {Object|null} sólido criado (ou null se não houver contorno)
   */
  App.extrudeSketch = function (options) {
    if (!Draw2D || !Draw2D.extrude) { return null; }
    var geometry;
    try {
      geometry = Draw2D.extrude(options);
    } catch (e) {
      UI.setStatus('Erro ao extrudar o desenho 2D: ' + e.message, true);
      return null;
    }
    if (!geometry) {
      UI.setStatus('Desenho 2D vazio ou inválido: nada para extrudar.', true);
      return null;
    }

    var solid = Store.transaction('Extrusão 2D', function () {
      return Store.addGeometry(geometry, {
        baseName: 'Extrusao',
        color: Store.settings.meshColor,
        select: true
      });
    });

    var data = geometry.userData || {};
    UI.setStatus('"' + solid.name + '" criado por extrusão 2D · ' + solid.triangles
      + ' triângulos · altura ' + data.height + '.');
    App.frameAll();
    return solid;
  };

  App.deleteSelected = function () {
    var solid = Store.getSelected();
    if (!solid) { return false; }
    return App.deleteSolid(solid.id);
  };

  App.deleteSolid = function (id) {
    var solid = Store.getSolid(id);
    if (!solid) { return false; }
    var name = solid.name;
    Store.removeSolid(id);
    UI.setStatus('"' + name + '" excluído.');
    App.redraw();
    return true;
  };

  App.duplicateSelected = function () {
    var clone = Store.duplicateSelected();
    if (!clone) {
      UI.setStatus('Selecione um sólido para duplicar.', true);
      return null;
    }
    UI.setStatus('"' + clone.name + '" criado (duplicata).');
    App.redraw();
    return clone;
  };

  /**
   * Anexa (funde) os sólidos selecionados no sólido base (o primeiro
   * selecionado). Requer dois ou mais sólidos marcados com Ctrl+clique.
   * @returns {Object|null} sólido composto
   */
  App.attachSelected = function () {
    var solid = Store.attachSelected();
    if (!solid) {
      UI.setStatus('Selecione pelo menos dois sólidos: clique na base e use Ctrl+clique nos demais.', true);
      return null;
    }
    UI.setStatus('"' + solid.name + '" reuniu ' + solid.parts.length + ' elementos · '
      + solid.triangles.toLocaleString('pt-BR') + ' triângulos.');
    App.redraw();
    return solid;
  };

  /**
   * Separar (detach): desfaz o Anexar no sólido composto selecionado.
   * @returns {Array<Object>|null} sólidos criados
   */
  App.detachSelected = function () {
    var solids = Store.detachSelected();
    if (!solids || !solids.length) {
      UI.setStatus('O sólido selecionado não é composto: nada para separar.', true);
      return null;
    }
    UI.setStatus('Separado em ' + solids.length + ' sólidos: '
      + solids.map(function (s) { return s.name; }).join(', ') + '.');
    App.redraw();
    return solids;
  };

  /**
   * Subtração booleana: tira do primeiro sólido selecionado (base) o volume
   * que ele tem em comum com o segundo (ferramenta). Requer exatamente dois
   * sólidos marcados, na ordem base → ferramenta (Ctrl+clique).
   * @returns {Object|null} sólido base modificado
   */
  App.subtractSelected = function () {
    var list = Store.getSelection();
    var toolName = list.length === 2 ? list[1].name : '';
    var solid = Store.subtractSelected();
    if (!solid) {
      UI.setStatus(Store.getBooleanError()
        || 'Selecione exatamente dois sólidos: o primeiro é a base e o segundo é subtraído dela.', true);
      return null;
    }
    UI.setStatus('"' + solid.name + '" − "' + toolName + '": '
      + solid.triangles.toLocaleString('pt-BR') + ' triângulos.');
    App.redraw();
    return solid;
  };

  /**
   * Enquadra todo o conteúdo nas 4 vistas: sólidos visíveis, as pontas
   * (origem/destino) das luzes spot e a posição/alvo das câmeras — mesmo
   * enquadramento do botão **Enquadrar**, do `F` sem seleção e do duplo
   * clique na vista (janelas substituídas por câmera não são reenquadradas).
   */
  App.frameAll = function () {
    var box = Store.contentBounds(false, true);
    viewports.forEach(function (vp) { vp.frameBox(box); });
    App.redraw();
  };

  App.frameSelected = function () {
    var solid = Store.getSelected();
    if (!solid) { App.frameAll(); return; }
    var box = Store.contentBounds(true);
    viewports.forEach(function (vp) { vp.frameBox(box); });
    App.redraw();
  };

  App.setStatus = function (message, isError) {
    UI.setStatus(message, isError);
  };

  /**
   * Ferramenta aplicada ao arrastar o sólido selecionado com o mouse.
   * @param {'move'|'rotate'|'scale'} tool
   * @returns {boolean} false se a ferramenta não existe
   */
  App.setEditTool = function (tool) {
    if (!Store.setEditTool(tool)) { return false; }
    UI.setStatus('Ferramenta do mouse: ' + (TOOL_LABELS[tool] || tool) + '.');
    return true;
  };

  /**
   * Alterna o eixo afetado pela ferramenta Escalar no arraste (TAB):
   * todos -> X -> Y -> Z -> todos.
   * @param {number} [step] +1 (padrão) ou -1 (Shift+TAB)
   * @returns {'all'|'x'|'y'|'z'} eixo resultante
   */
  App.cycleScaleAxis = function (step) {
    var axis = Store.cycleScaleAxis(step);
    UI.setStatus('Escala no arraste: ' + (SCALE_AXIS_LABELS[axis] || axis) + ' (TAB alterna).');
    return axis;
  };

  /**
   * Alterna o eixo local girado pela ferramenta Rotacionar no arraste (TAB),
   * dentro dos eixos permitidos na vista ativa: Frontal (vista do Z) = X/Y,
   * Lateral (vista do X) = Y/Z, Superior (vista do Y) = X/Z; Usuário = X/Y/Z.
   * @param {number} [step] +1 (padrão) ou -1 (Shift+TAB)
   * @returns {'x'|'y'|'z'} eixo resultante
   */
  App.cycleRotateAxis = function (step) {
    var vp = App.getActiveViewport();
    var viewKey = (vp && vp.rotateViewKey) ? vp.rotateViewKey() : null;
    var axis = Store.cycleRotateAxis(step, viewKey || undefined);
    var axes = Store.getRotateAxesForView(viewKey);
    var axisLabels = axes.map(function (item) { return item.toUpperCase(); });
    var cycleText = axisLabels.length > 2
      ? axisLabels.slice(0, -1).join(', ') + ' e ' + axisLabels[axisLabels.length - 1]
      : axisLabels.join(' e ');
    viewports.forEach(function (item) { item.updateRotateTag(); });
    syncRotateAxisAttr();
    UI.setStatus('Rotação no arraste: ' + (ROTATE_AXIS_LABELS[axis] || axis)
      + ' (TAB alterna entre ' + cycleText + ' nesta vista).');
    return axis;
  };

  /* ------------------------------------------------------------------ */
  /* Ações: histórico (desfazer / refazer)                              */
  /* ------------------------------------------------------------------ */

  /**
   * Desfaz o último passo do histórico (Ctrl+Z ou botão Desfazer).
   * @returns {boolean} false se não havia nada para desfazer
   */
  App.undo = function () {
    var info = Store.getHistoryInfo();
    if (!Store.undo()) {
      UI.setStatus('Nada para desfazer.', true);
      return false;
    }
    UI.setStatus(info.undoLabel ? 'Desfeito: ' + info.undoLabel + '.' : 'Ação desfeita.');
    App.redraw();
    return true;
  };

  /**
   * Refaz o último passo desfeito (Ctrl+Y, Ctrl+Shift+Z ou botão Refazer).
   * @returns {boolean} false se não havia nada para refazer
   */
  App.redo = function () {
    var info = Store.getHistoryInfo();
    if (!Store.redo()) {
      UI.setStatus('Nada para refazer.', true);
      return false;
    }
    UI.setStatus(info.redoLabel ? 'Refeito: ' + info.redoLabel + '.' : 'Ação refeita.');
    App.redraw();
    return true;
  };

  /* ------------------------------------------------------------------ */
  /* Eventos do Store                                                   */
  /* ------------------------------------------------------------------ */

  /**
   * Troca o idioma da interface (seletor da topbar → Store.settings.language):
   * aplica o dicionário no DOM e reescreve os textos que o app monta.
   * @param {'pt'|'en'} language
   */
  function applyLanguage(language) {
    if (!Dweb.I18N) { return; }
    Dweb.I18N.setLanguage(language);
    if (UI && UI.refresh) { UI.refresh(); }
    syncCameraViews();
    syncMaxButtons();
    viewports.forEach(function (vp) { vp.updateRotateTag(); });
    // rótulo/status do módulo 2D (o texto é montado em js/draw2d.js)
    if (Draw2D && Draw2D.setTool && Draw2D.getTool) { Draw2D.setTool(Draw2D.getTool()); }
    App.redraw();
  }

  /**
   * Cursor da ferramenta Escalar: acompanha o eixo ativo (X/Y/Z) projetado em
   * cada vista. A orientação da câmera as vistas atualizam sozinhas
   * (`updateCamera` -> `updateScaleCursor`); aqui ficam os eventos do Store
   * (ferramenta, eixo e seleção/rotação do sólido).
   */
  function bindStoreEvents() {
    var refresh = function () {
      viewports.forEach(function (vp) {
        vp.updateScaleCursor();
        vp.updateRotateTag();
      });
      syncRotateAxisAttr();
    };
    Store.on('settings-changed', function (info) {
      refresh();
      if (info && info.key === 'language') { applyLanguage(info.value); }
    });
    Store.on('selection-changed', refresh);
    Store.on('transform-changed', refresh);
    Store.on('camera-views-changed', function () {
      syncCameraViews();
      refresh();
    });
    Store.on('cameras-changed', function () {
      syncCameraViews();
      refresh();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Renderizar uma vista (imagem limpa + download PNG)                 */
  /* ------------------------------------------------------------------ */

  /** Renderer auxiliar criado sob demanda, usado só para gerar imagens. */
  function getExportRenderer() {
    if (!exportRenderer) {
      exportRenderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true
      });
      exportRenderer.setPixelRatio(1);
      exportRenderer.autoClear = true;
      if (Dweb.Render) { Dweb.Render.setup(exportRenderer); }
    }
    return exportRenderer;
  }

  /**
   * Reduz a imagem renderizada (superamostrada) para o tamanho final do PNG.
   * @param {HTMLCanvasElement} source canvas WebGL já desenhado
   * @param {number} width largura final
   * @param {number} height altura final
   * @returns {string} data URL PNG
   */
  function encodeRenderPng(source, width, height) {
    if (source.width === width && source.height === height) {
      return source.toDataURL('image/png');
    }
    var canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) { ctx.imageSmoothingQuality = 'high'; }
    ctx.drawImage(source, 0, 0, source.width, source.height, 0, 0, width, height);
    return canvas.toDataURL('image/png');
  }

  /**
   * Renderiza uma vista como uma "foto" da cena: faces sólidas preenchidas e
   * iluminadas dos objetos visíveis, com sombra projetada pela luz principal,
   * sombreamento suave nas superfícies curvas, piso só com a sombra de
   * contato (na vista em perspectiva) e bordas suavizadas por superamostragem.
   * Sem os auxiliares de edição (grade, eixos, arestas e realce de seleção).
   * Devolve uma imagem PNG em data URL; ao final restaura câmera, modo de
   * exibição, auxiliares, malhas e luz.
   * @param {string} viewId 'top' | 'front' | 'right' | 'user'
   * @returns {{viewId:string,label:string,width:number,height:number,dataUrl:string}|null}
   */
  App.renderView = function (viewId) {
    var vp = App.getViewport(viewId);
    if (!vp || !renderer) { return null; }

    var Render = Dweb.Render;
    var rect = vp.body.getBoundingClientRect();
    var aspect = (rect.width >= 2 && rect.height >= 2)
      ? rect.width / rect.height
      : vp.currentAspect();
    if (!isFinite(aspect) || aspect <= 0) { aspect = 16 / 9; }

    var width = 1280;
    var height = Math.round(width / aspect);
    if (height > 1280) {
      height = 1280;
      width = Math.round(height * aspect);
    }
    if (width < 320) {
      width = 320;
      height = Math.round(width / aspect);
    }

    var scale = Math.max(1, Math.round(Render ? Render.SUPERSAMPLE : 1));
    var target = getExportRenderer();
    target.setSize(width * scale, height * scale, false);

    var prevGrid = Store.grid ? Store.grid.visible : false;
    var prevAxes = Store.axes ? Store.axes.visible : false;
    var prevHelpers = Store.lightHelpersGroup ? Store.lightHelpersGroup.visible : null;
    var prevCameraHelpers = Store.cameraHelpersGroup ? Store.cameraHelpersGroup.visible : null;
    var prevView = {
      target: vp.target.clone(),
      distance: vp.distance,
      yaw: vp.yaw,
      pitch: vp.pitch,
      viewHeight: vp.viewHeight
    };
    var prevSolids = Store.solids.map(function (solid) {
      return {
        solid: solid,
        wireframe: solid.mesh.material ? solid.mesh.material.wireframe : false,
        edges: solid.edges ? solid.edges.visible : null
      };
    });
    var dataUrl = null;
    var renderState = null;

    try {
      if (Store.grid) { Store.grid.visible = false; }
      if (Store.axes) { Store.axes.visible = false; }
      // gabaritos das luzes e câmeras (eixo/cone/frustum/marcadores) não saem na foto
      if (Store.lightHelpersGroup) { Store.lightHelpersGroup.visible = false; }
      if (Store.cameraHelpersGroup) { Store.cameraHelpersGroup.visible = false; }
      prevSolids.forEach(function (item) {
        var solid = item.solid;
        // Faces sempre em modo sólido (ignora aramado da vista de edição)
        if (solid.mesh.material) { solid.mesh.material.wireframe = false; }
        if (solid.edges) { solid.edges.visible = false; }
        if (solid.highlight) { solid.highlight.visible = false; }
      });

      var bg = Store.settings.backgrounds[viewId] || '#161b23';
      target.setClearColor(new THREE.Color(bg), 1);

      if (Store.scene) { Store.scene.updateMatrixWorld(true); }

      // enquadra todos os sólidos visíveis mantendo a orientação da vista
      var contentBox = Store.contentBounds(false);
      vp.frameBox(contentBox, aspect);

      // piso com sombra de contato só na vista em perspectiva (onde é visto);
      // uma vista substituída por câmera é sempre perspectiva
      var floorShadow = vp.kind === 'persp' || vp.isCameraBound();
      // na foto a luz fica alta à esquerda da câmera (sombra ao lado do objeto);
      // nas vistas ortográficas vale a direção fixa do editor
      var lightDir = Render
        ? (floorShadow ? Render.lightDirection(vp.camera) : Render.LIGHT_DIRECTION)
        : null;
      // luz/sombra (e piso) cobrem o conteúdo mais a sombra que ele projeta
      var shadowBox = (Render && floorShadow)
        ? Render.photoBox(contentBox, lightDir)
        : contentBox;
      if (Render) {
        renderState = Render.begin(Store.scene, Store.visibleSolids(),
          contentBox, shadowBox, { floorShadow: floorShadow, lightDirection: lightDir });
      }

      target.render(vp.scene, vp.camera);
      dataUrl = encodeRenderPng(target.domElement, width, height);
    } finally {
      if (Render) { Render.end(renderState); }
      if (Store.grid) { Store.grid.visible = prevGrid; }
      if (Store.axes) { Store.axes.visible = prevAxes; }
      if (Store.lightHelpersGroup && prevHelpers !== null) {
        Store.lightHelpersGroup.visible = prevHelpers;
      }
      if (Store.cameraHelpersGroup && prevCameraHelpers !== null) {
        Store.cameraHelpersGroup.visible = prevCameraHelpers;
      }
      prevSolids.forEach(function (item) {
        if (item.solid.mesh.material) {
          item.solid.mesh.material.wireframe = item.wireframe;
        }
        if (item.solid.edges && item.edges !== null) {
          item.solid.edges.visible = item.edges;
        }
      });
      Store.refreshHighlight();
      vp.target.copy(prevView.target);
      vp.distance = prevView.distance;
      vp.yaw = prevView.yaw;
      vp.pitch = prevView.pitch;
      vp.viewHeight = prevView.viewHeight;
      vp.updateCamera(vp.currentAspect());
      vp.needsRender = true;
    }

    if (!dataUrl) { return null; }
    var bound = vp.boundCamera;
    return {
      viewId: viewId,
      label: viewLabel(viewId) + (bound ? ' (' + bound.name + ')' : ''),
      width: width,
      height: height,
      dataUrl: dataUrl
    };
  };

  function openRenderPreview(viewId) {
    var result = App.renderView(viewId);
    if (!result) {
      UI.setStatus('Não foi possível renderizar a vista.', true);
      return null;
    }

    renderPreview = result;
    var overlay = document.getElementById('render-overlay');
    var title = document.getElementById('render-title');
    var meta = document.getElementById('render-meta');
    var image = document.getElementById('render-image');
    if (title) { title.textContent = 'Render — vista ' + result.label; }
    if (meta) { meta.textContent = result.width + ' × ' + result.height + ' px'; }
    if (image) {
      image.src = result.dataUrl;
      image.alt = 'Renderização da vista ' + result.label;
    }
    if (overlay) { overlay.hidden = false; }

    UI.setStatus('Vista ' + result.label + ' renderizada · '
      + result.width + ' × ' + result.height + ' px.');
    return result;
  }

  function closeRenderPreview() {
    var overlay = document.getElementById('render-overlay');
    if (overlay) { overlay.hidden = true; }
  }

  function isRenderPreviewOpen() {
    var overlay = document.getElementById('render-overlay');
    return !!overlay && !overlay.hidden;
  }

  function saveRenderPng() {
    if (!renderPreview) { return false; }
    var filename = '3dweb-render-' + renderPreview.viewId + '-' + timestamp() + '.png';
    var link = document.createElement('a');
    link.href = renderPreview.dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    UI.setStatus('Render salvo: ' + filename);
    UI.toast('Imagem PNG gerada.');
    return true;
  }

  App.openRenderPreview = openRenderPreview;
  App.closeRenderPreview = closeRenderPreview;
  App.isRenderPreviewOpen = isRenderPreviewOpen;

  function bindRenderUi() {
    var overlay = document.getElementById('render-overlay');
    if (!overlay) { return; }
    var closeBtn = document.getElementById('btn-render-close');
    var saveBtn = document.getElementById('btn-render-save');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () { closeRenderPreview(); });
    }
    if (saveBtn) {
      saveBtn.addEventListener('click', function () { saveRenderPng(); });
    }
    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay) { closeRenderPreview(); }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Maximizar vista                                                    */
  /* ------------------------------------------------------------------ */

  function bindPaneHandles() {
    Array.prototype.slice.call(document.querySelectorAll('.vp-max')).forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        toggleMaximize(btn.getAttribute('data-max'));
      });
    });
    Array.prototype.slice.call(document.querySelectorAll('.vp-render')).forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        openRenderPreview(btn.getAttribute('data-render'));
      });
    });
    Array.prototype.slice.call(document.querySelectorAll('.vp-restore')).forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var viewId = btn.getAttribute('data-restore');
        if (Store.setCameraView(viewId, null)) {
          UI.setStatus('Vista ' + viewLabel(viewId) + ' restaurada (vista original).');
        }
        App.redraw();
      });
    });
    bindRenderUi();
    syncMaxButtons();
  }

  /** Rótulo da vista (para aria-label dos botões de tela cheia). */
  function viewLabel(viewId) {
    for (var i = 0; i < VIEW_DEFS.length; i++) {
      if (VIEW_DEFS[i].id === viewId) { return VIEW_DEFS[i].label; }
    }
    return viewId;
  }

  /**
   * Sincroniza os botões `.vp-max` de todas as vistas: o da vista maximizada
   * vira "Voltar às 4 vistas" (aria-pressed=true), os demais continuam
   * "Tela cheia".
   */
  function syncMaxButtons() {
    Array.prototype.slice.call(container.querySelectorAll('.vp-max')).forEach(function (btn) {
      var id = btn.getAttribute('data-max');
      var isMax = maximized === id;
      var text = btn.querySelector('.vp-max-text');
      var icon = btn.querySelector('.vp-max-icon');
      btn.setAttribute('aria-pressed', isMax ? 'true' : 'false');
      btn.setAttribute('title', isMax ? 'Voltar às 4 vistas' : 'Ver esta vista em tela cheia');
      btn.setAttribute('aria-label', isMax
        ? 'Voltar às 4 vistas (vista ' + viewLabel(id) + ')'
        : 'Tela cheia: vista ' + viewLabel(id));
      if (text) { text.textContent = isMax ? 'Voltar às 4 vistas' : 'Tela cheia'; }
      if (icon) { icon.textContent = isMax ? '⤡' : '⛶'; }
    });
  }

  function toggleMaximize(viewId) {
    if (!App.getViewport(viewId)) { return; }
    var panes = Array.prototype.slice.call(container.querySelectorAll('.vp-pane'));

    if (maximized === viewId) {
      // já está em tela cheia nesta vista: volta para as 4 telas
      maximized = null;
      container.classList.remove('maxed');
      panes.forEach(function (p) { p.classList.remove('is-max'); });
    } else {
      maximized = viewId;
      container.classList.add('maxed');
      panes.forEach(function (p) {
        p.classList.toggle('is-max', p.getAttribute('data-view') === viewId);
      });
      var vp = App.getViewport(viewId);
      if (vp) { activate(vp); }
    }

    container.setAttribute('data-max-view', maximized || '');
    syncMaxButtons();
    resize();
    App.redraw();
  }

  /** Alterna a tela cheia de uma vista (clicar de novo na mesma vista restaura as 4 telas). */
  App.toggleMaximize = toggleMaximize;
  /** Vista atualmente em tela cheia (ou null com as 4 telas visíveis). */
  App.getMaximizedView = function () { return maximized; };

  /* ------------------------------------------------------------------ */
  /* Atalhos de teclado                                                 */
  /* ------------------------------------------------------------------ */

  function isTypingTarget(target) {
    if (!target || !target.tagName) { return false; }
    var tag = target.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
  }

  function bindKeyboard() {
    global.addEventListener('keydown', function (ev) {
      // com o login do Google aberto nenhum atalho do editor vale
      if (Auth && Auth.isLocked && Auth.isLocked()) { return; }
      if (Draw2D && Draw2D.isOpen && Draw2D.isOpen()) { return; }
      if (isRenderPreviewOpen()) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          closeRenderPreview();
        }
        return;
      }
      if (isTypingTarget(ev.target)) { return; }

      var ctrl = ev.ctrlKey || ev.metaKey;

      // Ctrl+Z desfaz; Ctrl+Y e Ctrl+Shift+Z refazem
      if (ctrl && ev.key.toLowerCase() === 'z' && !ev.shiftKey) {
        ev.preventDefault();
        App.undo();
        return;
      }
      if (ctrl && (ev.key.toLowerCase() === 'y' || (ev.shiftKey && ev.key.toLowerCase() === 'z'))) {
        ev.preventDefault();
        App.redo();
        return;
      }
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        ev.preventDefault();
        App.deleteSelected();
        return;
      }
      if (ctrl && ev.key.toLowerCase() === 'd') {
        ev.preventDefault();
        App.duplicateSelected();
        return;
      }
      if (ctrl && ev.key.toLowerCase() === 'o') {
        ev.preventDefault();
        document.getElementById('btn-open').click();
        return;
      }
      if (ctrl && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        App.exportSTL(ev.shiftKey ? 'ascii' : 'binary');
        return;
      }
      if (ctrl && ev.key.toLowerCase() === 'a') {
        ev.preventDefault();
        return;
      }
      if (ev.key === 'Escape') {
        Store.select(null);
        Store.selectLight(null);
        Store.selectCamera(null);
        App.redraw();
        return;
      }
      if (ev.key.toLowerCase() === 'f') {
        ev.preventDefault();
        App.frameSelected();
        return;
      }

      // TAB com a ferramenta Escalar: alterna o eixo (todos -> X -> Y -> Z)
      if (!ctrl && ev.key === 'Tab' && Store.settings.editTool === 'scale') {
        ev.preventDefault();
        App.cycleScaleAxis(ev.shiftKey ? -1 : 1);
        return;
      }

      // TAB com a ferramenta Rotacionar: alterna entre os eixos permitidos na vista ativa
      if (!ctrl && ev.key === 'Tab' && Store.settings.editTool === 'rotate') {
        ev.preventDefault();
        App.cycleRotateAxis(ev.shiftKey ? -1 : 1);
        return;
      }

      // V / R / S: ferramenta do arraste (mover / rotacionar / escalar)
      var pressedKey = String(ev.key).toLowerCase();
      if (!ctrl && TOOL_KEYS.hasOwnProperty(pressedKey)) {
        ev.preventDefault();
        App.setEditTool(TOOL_KEYS[pressedKey]);
        return;
      }

      if (ev.key === '+') { App.getActiveViewport().zoom(1 / 1.2); App.finishCamera(); return; }
      if (ev.key === '-') { App.getActiveViewport().zoom(1.2); App.finishCamera(); return; }
    });
  }

  App.finishCamera = function () {
    var vp = App.getActiveViewport();
    if (!vp) { return; }
    vp.updateCamera(vp.currentAspect());
    App.redraw();
  };

  /* ------------------------------------------------------------------ */
  /* Drag & drop de STL                                                 */
  /* ------------------------------------------------------------------ */

  function bindDragAndDrop() {
    ['dragenter', 'dragover'].forEach(function (type) {
      global.addEventListener(type, function (ev) {
        if (ev.dataTransfer && Array.prototype.indexOf.call(ev.dataTransfer.types || [], 'Files') >= 0) {
          ev.preventDefault();
          ev.dataTransfer.dropEffect = 'copy';
        }
      });
    });

    global.addEventListener('drop', function (ev) {
      if (!ev.dataTransfer || !ev.dataTransfer.files || !ev.dataTransfer.files.length) { return; }
      ev.preventDefault();
      // sem login não importa arquivo (o portão está cobrindo a interface)
      if (Auth && Auth.isLocked && Auth.isLocked()) { return; }
      App.loadFiles(ev.dataTransfer.files);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Cena inicial                                                       */
  /* ------------------------------------------------------------------ */

  /**
   * Lado do plano de exemplo em X/Z: escala 2 do tamanho padrão da primitiva
   * (20 → 40), mantendo a espessura fixa de 0,05 (`Primitives.PLANE_THICKNESS`).
   */
  var SEED_PLANE_SIZE = 40;

  function seedExample() {
    if (Store.solids.length) { return; }
    if (global.localStorage && global.localStorage.getItem('dweb.skipSeed') === '1') { return; }

    // objeto default: plano fino quadrado, sempre cinza, servindo de base
    var geometry = Primitives.createTessellated('plane', SEED_PLANE_SIZE, Primitives.DEFAULT_TRIANGLES.plane);
    var solid = Store.addGeometry(geometry, {
      baseName: 'Plano',
      material: Primitives.DEFAULT_MATERIALS.plane,
      select: true,
      primitive: Primitives.descriptor('plane', SEED_PLANE_SIZE)
    });
    solid.mesh.visible = true;

    // plano apoiado no plano da grade
    solid.mesh.position.y = -geometry.boundingBox.min.y;
    Store.touchTransform(solid);

    App.frameAll();
    // a cena de partida é o ponto zero do histórico (Ctrl+Z não apaga o exemplo)
    Store.resetHistory();
    UI.setStatus('Plano de exemplo criado com ' + solid.triangles
      + ' triângulos. Use Abrir STL ou as primitivas para editar.');
  }

  /* ------------------------------------------------------------------ */
  /* Splash de abertura (nome + versão)                                 */
  /* ------------------------------------------------------------------ */

  /** Tempo visível antes do fade e duração do fade (ms). */
  var SPLASH_HOLD_MS = 1100;
  var SPLASH_FADE_MS = 500;

  var splashTimer = null;
  var splashSkipBound = false;

  /**
   * Copia a versão de `Dweb.VERSION` (js/version.js) para o splash. O HTML já
   * traz o texto de fallback, então a tela de abertura aparece antes de o
   * WebGL carregar.
   */
  function fillSplash() {
    var splash = document.getElementById('splash');
    if (!splash) { return null; }
    var out = splash.querySelector('#splash-version');
    if (out) { out.textContent = Dweb.VERSION || '2.3'; }
    return splash;
  }

  /** Clique, tecla ou rolagem dispensam o splash antes do tempo. */
  function onSplashSkip() { App.dismissSplash(); }

  function bindSplashSkip() {
    if (splashSkipBound) { return; }
    splashSkipBound = true;
    global.addEventListener('pointerdown', onSplashSkip);
    global.addEventListener('keydown', onSplashSkip);
    global.addEventListener('wheel', onSplashSkip, { passive: true });
  }

  function unbindSplashSkip() {
    if (!splashSkipBound) { return; }
    splashSkipBound = false;
    global.removeEventListener('pointerdown', onSplashSkip);
    global.removeEventListener('keydown', onSplashSkip);
    global.removeEventListener('wheel', onSplashSkip);
  }

  /** true enquanto o splash está cobrindo o editor (visível e sem fade). */
  App.isSplashOpen = function () {
    var splash = document.getElementById('splash');
    return !!splash && !splash.hidden && !splash.classList.contains('is-leaving');
  };

  /**
   * Fecha o splash: fade de `SPLASH_FADE_MS` e depois `hidden`. Idempotente.
   * Chamado pelo timer automático, por clique/tecla ou pela API (testes).
   * @returns {boolean} true se havia splash aberto
   */
  App.dismissSplash = function () {
    if (!App.isSplashOpen()) { return false; }

    var splash = document.getElementById('splash');
    if (splashTimer) { global.clearTimeout(splashTimer); splashTimer = null; }
    unbindSplashSkip();

    splash.classList.add('is-leaving');
    global.setTimeout(function () {
      splash.hidden = true;
      splash.classList.remove('is-leaving');
    }, SPLASH_FADE_MS);

    return true;
  };

  /**
   * Chamado no boot depois de `App.init()`: preenche a versão, liga o
   * clique/tecla que dispensa e agenda o fechamento automático.
   */
  function beginSplash() {
    var splash = fillSplash();
    if (!splash) { return; }

    splash.hidden = false;
    splash.classList.remove('is-leaving');
    bindSplashSkip();

    if (splashTimer) { global.clearTimeout(splashTimer); }
    splashTimer = global.setTimeout(function () {
      splashTimer = null;
      App.dismissSplash();
    }, SPLASH_HOLD_MS);
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                               */
  /* ------------------------------------------------------------------ */

  Dweb.App = App;

  function boot() {
    try {
      App.init();
    } catch (err) {
      var msg = document.getElementById('status-msg');
      if (msg) {
        msg.textContent = 'Erro na inicialização: ' + err.message;
        msg.classList.add('err');
      }
      if (global.console) { console.error(err); }
    }
    beginSplash();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})(window);

