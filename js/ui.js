/* =====================================================================
 * 3Dweb — UI
 * Liga os painéis (cores/fundo, sólido selecionado, lista) ao Store.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var Store = Dweb.Store;
  var Primitives = Dweb.Primitives;
  var Materials = Dweb.Materials;
  var I18N = Dweb.I18N;
  var UI = {};

  var app = null;
  var el = {};

  /** Paleta de fundos de trabalho (estilo editores CAD). */
  var BG_PRESETS = ['#161b23', '#0d0f14', '#000000', '#1d2634', '#2b3240', '#cfd6e0'];

  /** Texto da etiqueta de eixo da escala (canto da vista, ferramenta Escalar). */
  var SCALE_AXIS_TAGS = { all: 'Todos', x: 'X', y: 'Y', z: 'Z' };

  /** Subfunções do painel Modificar (sub-sanfona) e as que viram ferramenta do mouse. */
  var MODIFY_SUBS = ['move', 'rotate', 'scale', 'combine'];
  var MODIFY_TOOLS = ['move', 'rotate', 'scale'];

  var ABOUT_TEXT = '3Dweb v' + (Dweb.VERSION || '2.2')
    + ' · editor de sólidos STL · Three.js r128';

  function $(id) { return document.getElementById(id); }

  function qsa(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  /* ------------------------------------------------------------------ */
  /* Inicialização                                                      */
  /* ------------------------------------------------------------------ */

  UI.init = function (appRef) {
    app = appRef;

    el = {
      btnOpen: $('btn-open'),
      fileInput: $('file-input'),
      modelInput: $('model-input'),
      threeMfInput: $('three-mf-input'),
      btnLoad3mf: $('btn-load-3mf'),
      btnSaveBin: $('btn-save-bin'),
      btnSaveAscii: $('btn-save-ascii'),
      btnSave3mf: $('btn-save-3mf'),
      btnSave3ds: $('btn-save-3ds'),
      shapeList: $('shape-list'),
      btnUndo: $('btn-undo'),
      btnRedo: $('btn-redo'),
      selDisplay: $('sel-display'),
      chkGrid: $('chk-grid'),
      chkSnap: $('chk-snap'),
      inpSnap: $('inp-snap'),
      inpMoveInterval: $('inp-move-interval'),
      outMoveInterval: $('out-move-interval'),
      btnFrame: $('btn-frame'),
      btnMenu: $('btn-menu'),
      appMenu: $('app-menu'),
      menuDropdown: $('menu-dropdown'),
      panelColors: $('panel-colors'),
      btnColorsClose: $('btn-colors-close'),
      panelMaterials: $('panel-materials'),
      btnMaterialsClose: $('btn-materials-close'),
      panelLights: $('panel-lights'),
      btnLightAdd: $('btn-light-add'),
      btnLightAddOmni: $('btn-light-omni-add'),
      btnLightRemove: $('btn-light-remove'),
      lightCount: $('light-count'),
      lightList: $('light-list'),
      lightTarget: $('light-target'),
      lightEditor: $('light-editor'),
      inpLightName: $('inp-light-name'),
      inpLightColor: $('inp-light-color'),
      lightIntensityInputs: qsa('#panel-lights .light-intensity, #light-transform .light-intensity'),
      lightIntensityOutputs: qsa('#panel-lights .light-intensity-out, #light-transform .light-intensity-out'),
      inpLightAngle: $('inp-light-angle'),
      outLightAngle: $('out-light-angle'),
      inpLightPenumbra: $('inp-light-penumbra'),
      outLightPenumbra: $('out-light-penumbra'),
      lightSenseButtons: qsa('#panel-lights .light-sense, #light-transform .light-sense'),
      lightVecInputs: qsa('#light-editor input.v, #light-transform input.v'),
      lightSpotOnly: qsa('#panel-lights [data-spot-only], #light-transform [data-spot-only]'),
      lightOriginTitles: qsa('#panel-lights [data-light-end="origin"] h3, #light-transform [data-light-end="origin"] h3'),
      lightEditorHint: $('light-editor-hint'),
      modLightHint: $('mod-light-hint'),
      panelCameras: $('panel-cameras'),
      btnCameraAdd: $('btn-camera-add'),
      btnCameraRemove: $('btn-camera-remove'),
      cameraCount: $('camera-count'),
      cameraList: $('camera-list'),
      cameraTarget: $('camera-target'),
      cameraEditor: $('camera-editor'),
      inpCameraName: $('inp-camera-name'),
      cameraFovInputs: qsa('#panel-cameras .camera-fov, #camera-transform .camera-fov'),
      cameraFovOutputs: qsa('#panel-cameras .camera-fov-out, #camera-transform .camera-fov-out'),
      cameraVecInputs: qsa('#camera-editor input.v, #camera-transform input.v'),
      cameraViewButtons: qsa('#panel-cameras .camera-view-btn, #camera-transform .camera-view-btn'),
      cameraViewResetButtons: qsa('.camera-view-reset'),
      cameraEditorHint: $('camera-editor-hint'),
      modCameraHint: $('mod-camera-hint'),
      materialTarget: $('material-target'),
      propMaterialName: $('prop-material-name'),
      btnObjMaterials: $('btn-obj-materials'),
      bgInputs: qsa('input[data-bg]'),
      bgPresets: $('bg-presets'),
      btnBgAll: $('btn-bg-all'),
      inpMeshDefault: $('inp-mesh-default'),
      inpMeshSelected: $('inp-mesh-selected'),
      materialPicker: $('material-picker'),
      materialSwatches: $('material-swatches'),
      materialName: $('material-name'),
      inpWire: $('inp-wire'),
      btnMeshAll: $('btn-mesh-all'),
      inpGrid: $('inp-grid'),
      inpSelect: $('inp-select'),
      inpAmbient: $('inp-ambient'),
      outAmbient: $('out-ambient'),
      inpKeylight: $('inp-keylight'),
      outKeylight: $('out-keylight'),
      btnColorsReset: $('btn-colors-reset'),
      accItems: qsa('#sidebar-accordion > .acc-item'),
      accSubItems: qsa('#objects-accordion > .acc-item'),
      modifySubItems: qsa('#modify-accordion > .acc-item'),
      selLanguage: $('sel-language'),
      accObjects: $('panel-objects'),
      accCreate: $('panel-create'),
      accModify: $('panel-modify'),
      accLights: $('panel-lights'),
      accCameras: $('panel-cameras'),
      objTransform: $('obj-transform'),
      lightTransform: $('light-transform'),
      cameraTransform: $('camera-transform'),
      toolPicker: $('tool-picker'),
      toolButtons: qsa('#tool-picker .tool-btn'),
      scaleTags: qsa('.vp-scale-tag'),
      rotateTags: qsa('.vp-rotate-tag'),
      viewports: $('viewports'),
      modifyEmpty: $('modify-empty'),
      modifyBadge: $('modify-badge'),
      modLightBadge: $('modify-light-badge'),
      modCameraBadge: $('modify-camera-badge'),
      panelProps: $('panel-props'),
      objBadge: $('obj-badge'),
      objDims: $('obj-dims'),
      objTris: $('obj-tris'),
      inpTris: $('inp-obj-tris'),
      tessHint: $('tess-hint'),
      inpObjName: $('inp-obj-name'),
      inpObjScale: $('inp-obj-scale'),
      inpObjScaleX: $('inp-obj-scale-x'),
      inpObjScaleY: $('inp-obj-scale-y'),
      inpObjScaleZ: $('inp-obj-scale-z'),
      vecInputs: qsa('#obj-transform input.v'),
      btnObjDuplicate: $('btn-obj-duplicate'),
      btnObjReset: $('btn-obj-reset'),
      btnObjAttach: $('btn-obj-attach'),
      btnObjDetach: $('btn-obj-detach'),
      btnObjSubtract: $('btn-obj-subtract'),
      btnObjDelete: $('btn-obj-delete'),
      objList: $('obj-list'),
      objCount: $('obj-count'),
      statusMsg: $('status-msg'),
      statusStats: $('status-stats'),
      toast: $('toast')
    };

    bindFile();
    bindAccordion();
    bindCreate();
    bindDisplay();
    bindHistory();
    bindLanguage();
    bindMenu();
    bindColors();
    bindLights();
    bindCameras();
    bindSliders();
    renderMaterialSwatches();
    bindSelectedPanel();
    bindToolPicker();
    bindList();
    bindStoreEvents();

    syncControls();
    renderList();
    syncSelected();
    syncStats();
    syncHistory();
    syncLights();
    syncCameras();
  };

  /* ------------------------------------------------------------------ */
  /* Sanfona da sidebar (Objetos > Criar / Modificar; Luzes; Câmeras)    */
  /* ------------------------------------------------------------------ */

  /** Evita saltar para *Modificar* quando a ação parte da própria seção. */
  var suppressModifyJump = 0;

  function runWithoutModifyJump(fn) {
    suppressModifyJump += 1;
    try { return fn(); } finally { suppressModifyJump -= 1; }
  }

  function setAccordionItem(item, expanded) {
    if (!item) { return; }
    var toggle = item.querySelector('.acc-toggle');
    var body = item.querySelector('.acc-body');

    item.setAttribute('data-open', expanded ? 'true' : 'false');
    item.classList.toggle('open', expanded);
    if (toggle) { toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false'); }
    if (body) { body.hidden = !expanded; }
  }

  /**
   * Abre um item da sanfona e fecha os demais do mesmo nível.
   * Itens externos: objects / lights / cameras; internos: create / modify;
   * subfunções do Modificar: move / rotate / scale / combine (abrir uma
   * mantém Objetos > Modificar aberto e fecha as outras subfunções).
   * @param {'objects'|'lights'|'cameras'|'create'|'modify'|'move'|'rotate'|'scale'|'combine'} name
   * @param {boolean} open
   */
  function setAccordion(name, open) {
    var inner = name === 'create' || name === 'modify';
    var deep = MODIFY_SUBS.indexOf(name) >= 0;
    var items = deep
      ? (el.modifySubItems || [])
      : (inner ? (el.accSubItems || []) : (el.accItems || []));

    if (deep && open) {
      // a subfunção vive dentro de Objetos > Modificar
      setAccordion('modify', true);
    }

    if (inner && open) {
      (el.accItems || []).forEach(function (item) {
        setAccordionItem(item, item.getAttribute('data-acc') === 'objects');
      });
    }

    items.forEach(function (item) {
      setAccordionItem(item, !!(open && item.getAttribute('data-acc') === name));
    });
  }

  function bindAccordion() {
    (el.accItems || []).concat(el.accSubItems || []).forEach(function (item) {
      var toggle = item.querySelector('.acc-toggle');
      if (!toggle) { return; }
      toggle.addEventListener('click', function () {
        var isOpen = item.getAttribute('data-open') === 'true';
        setAccordion(item.getAttribute('data-acc'), !isOpen);
      });
    });

    // subfunções do Modificar: abrir Mover/Rotacionar/Escalar também escolhe a
    // ferramenta do mouse; Combinar sólidos só abre os próprios botões
    (el.modifySubItems || []).forEach(function (item) {
      var toggle = item.querySelector('.acc-toggle');
      if (!toggle) { return; }
      toggle.addEventListener('click', function () {
        var name = item.getAttribute('data-acc');
        var open = item.getAttribute('data-open') !== 'true';
        setAccordion(name, open);
        if (!open || MODIFY_TOOLS.indexOf(name) < 0) { return; }
        if (Store.settings.editTool === name) { return; }
        if (app && app.setEditTool) { app.setEditTool(name); }
        else { Store.setEditTool(name); }
      });
    });
  }

  /**
   * Deixa aberta só a subfunção do Modificar correspondente à ferramenta do
   * mouse (Mover / Rotacionar / Mudar escala); Combinar sólidos fecha.
   * @param {'move'|'rotate'|'scale'} tool
   */
  function syncModifySub(tool) {
    var items = el.modifySubItems || [];
    if (!items.length || MODIFY_TOOLS.indexOf(tool) < 0) { return; }
    items.forEach(function (item) {
      setAccordionItem(item, item.getAttribute('data-acc') === tool);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Arquivo / criação                                                  */
  /* ------------------------------------------------------------------ */

  function bindFile() {
    if (el.btnOpen) {
      el.btnOpen.addEventListener('click', function () { el.fileInput.click(); });
    }

    el.fileInput.addEventListener('change', function () {
      if (!el.fileInput.files || !el.fileInput.files.length) { return; }
      app.loadFiles(el.fileInput.files);
      el.fileInput.value = '';
    });

    // seletor do menu principal: modelos 3DS (3D Studio) e OBJ
    if (el.modelInput) {
      el.modelInput.addEventListener('change', function () {
        if (!el.modelInput.files || !el.modelInput.files.length) { return; }
        app.loadFiles(el.modelInput.files);
        el.modelInput.value = '';
      });
    }

    // seletor dedicado do menu: arquivos 3MF (.3mf)
    if (el.threeMfInput) {
      el.threeMfInput.addEventListener('change', function () {
        if (!el.threeMfInput.files || !el.threeMfInput.files.length) { return; }
        if (app && typeof app.load3MF === 'function') {
          app.load3MF(el.threeMfInput.files);
        } else if (app && app.loadFiles) {
          app.loadFiles(el.threeMfInput.files);
        }
        el.threeMfInput.value = '';
      });
    }

    if (el.btnSaveBin) {
      el.btnSaveBin.addEventListener('click', function () { app.exportSTL('binary'); });
    }
    if (el.btnSaveAscii) {
      el.btnSaveAscii.addEventListener('click', function () { app.exportSTL('ascii'); });
    }
    if (el.btnSave3mf) {
      el.btnSave3mf.addEventListener('click', function () { app.export3MF(); });
    }
    if (el.btnSave3ds) {
      el.btnSave3ds.addEventListener('click', function () { app.export3DS(); });
    }
  }

  /** Abre o seletor de modelos 3DS/OBJ/3MF (item "Importar 3DS / OBJ / 3MF…" do menu). */
  function openModelImport() {
    if (el.modelInput) { el.modelInput.click(); }
  }

  /** Abre o seletor de arquivos 3MF (item "Carregar 3MF…" do menu). */
  function open3MFImport() {
    if (el.threeMfInput) { el.threeMfInput.click(); }
  }

  /** Lista de sólidos do painel Criar, com os rótulos no idioma ativo. */
  function renderShapes() {
    if (!el.shapeList) { return; }

    var shapes = Primitives.SHAPES || [];
    el.shapeList.innerHTML = '';

    shapes.forEach(function (shape) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn shape-btn';
      button.setAttribute('data-kind', shape.kind);
      var label = I18N.t(shape.label);
      button.textContent = label;
      button.title = I18N.t('Adicionar {sólido} à cena', { 'sólido': label.toLowerCase() });
      el.shapeList.appendChild(button);
    });
  }

  function bindCreate() {
    if (!el.shapeList) { return; }
    renderShapes();
    el.shapeList.addEventListener('click', function (ev) {
      var button = ev.target && ev.target.closest ? ev.target.closest('.shape-btn') : null;
      if (!button) { return; }
      app.addPrimitive(button.getAttribute('data-kind'));
    });
  }


  /* ------------------------------------------------------------------ */
  /* Exibição                                                           */
  /* ------------------------------------------------------------------ */

  function bindDisplay() {
    el.selDisplay.addEventListener('change', function () {
      Store.setSetting('displayMode', el.selDisplay.value);
      app.redraw();
    });

    el.chkGrid.addEventListener('change', function () {
      Store.setSetting('showGrid', el.chkGrid.checked);
      app.redraw();
    });

    el.chkSnap.addEventListener('change', function () {
      Store.setSetting('snapEnabled', el.chkSnap.checked);
    });

    el.inpSnap.addEventListener('change', function () {
      var step = parseFloat(el.inpSnap.value);
      if (!isFinite(step) || step <= 0) { step = 1; }
      el.inpSnap.value = step;
      Store.setSetting('snapStep', step);
    });

    if (el.inpMoveInterval) {
      el.inpMoveInterval.addEventListener('input', function () {
        var level = Store.setMoveInterval(el.inpMoveInterval.value);
        if (el.outMoveInterval) { el.outMoveInterval.textContent = level; }
      });
    }

    el.btnFrame.addEventListener('click', function () { app.frameAll(); });
  }

  /* ------------------------------------------------------------------ */
  /* Idioma da interface (pt-BR / en)                                   */
  /* ------------------------------------------------------------------ */

  /**
   * Seletor de idioma da topbar: grava em `Store.settings.language` e deixa
   * o app (js/app.js) aplicar o idioma e reescrever os textos dinâmicos.
   */
  function bindLanguage() {
    if (!el.selLanguage) { return; }
    el.selLanguage.addEventListener('change', function () {
      Store.setSetting('language', el.selLanguage.value);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Histórico da topbar (Desfazer / Refazer)                           */
  /* ------------------------------------------------------------------ */

  function bindHistory() {
    if (el.btnUndo) {
      el.btnUndo.addEventListener('click', function () {
        if (app && app.undo) { app.undo(); } else { Store.undo(); }
      });
    }
    if (el.btnRedo) {
      el.btnRedo.addEventListener('click', function () {
        if (app && app.redo) { app.redo(); } else { Store.redo(); }
      });
    }
  }

  /**
   * Sincroniza os botões Desfazer/Refazer com o histórico do Store
   * (habilitação e título com o nome do passo).
   * @param {{canUndo:boolean, canRedo:boolean, undoLabel:string, redoLabel:string}} [info]
   */
  function syncHistory(info) {
    info = info || Store.getHistoryInfo();
    if (el.btnUndo) {
      el.btnUndo.disabled = !info.canUndo;
      el.btnUndo.title = info.canUndo && info.undoLabel
        ? 'Desfazer: ' + info.undoLabel + ' (Ctrl+Z)'
        : 'Desfazer (Ctrl+Z)';
    }
    if (el.btnRedo) {
      el.btnRedo.disabled = !info.canRedo;
      el.btnRedo.title = info.canRedo && info.redoLabel
        ? 'Refazer: ' + info.redoLabel + ' (Ctrl+Y)'
        : 'Refazer (Ctrl+Y)';
    }
  }

  /* ------------------------------------------------------------------ */
  /* Menu da topbar (configuração de cores fora da sidebar)             */
  /* ------------------------------------------------------------------ */

  function closestData(node, attribute) {
    while (node && node !== document) {
      if (node.getAttribute && node.getAttribute(attribute) !== null) { return node; }
      node = node.parentNode;
    }
    return null;
  }

  function bindMenu() {
    el.btnMenu.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (el.menuDropdown.hidden) { openMenu(); } else { closeMenu(); }
    });

    el.menuDropdown.addEventListener('click', function (ev) {
      var item = closestData(ev.target, 'data-menu');
      if (!item) { return; }
      closeMenu();

      var action = item.getAttribute('data-menu');
      if (action === 'import-model') { openModelImport(); }
      else if (action === 'load-3mf' || action === 'import-3mf' || action === 'open-3mf') {
        open3MFImport();
      }
      else if (action === 'draw2d') {
        if (Dweb.Draw2D && Dweb.Draw2D.open) { Dweb.Draw2D.open(); }
      }
      else if (action === 'materials') { toggleMaterialsPanel(); }
      else if (action === 'appearance') { toggleColorsPanel(); }
      else if (action === 'reset-appearance') { resetAppearance(); }
      else if (action === 'about') { toast(ABOUT_TEXT); }
    });

    el.btnColorsClose.addEventListener('click', function () { closeColorsPanel(); });
    if (el.btnMaterialsClose) {
      el.btnMaterialsClose.addEventListener('click', function () { closeMaterialsPanel(); });
    }

    // clique fora do menu/flyout fecha o que estiver aberto (a sidebar não fecha)
    document.addEventListener('pointerdown', function (ev) {
      if (el.appMenu.contains(ev.target)) { return; }
      closeMenu();
      closeColorsPanel();
      closeMaterialsPanel();
    });

    // Esc fecha menu/flyout antes de chegar aos atalhos globais
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') { return; }
      if (!el.menuDropdown.hidden) {
        closeMenu();
        ev.stopPropagation();
        return;
      }
      if (el.panelColors && !el.panelColors.hidden) {
        closeColorsPanel();
        ev.stopPropagation();
        return;
      }
      if (el.panelMaterials && !el.panelMaterials.hidden) {
        closeMaterialsPanel();
        ev.stopPropagation();
      }
    });
  }

  function openMenu() {
    closeColorsPanel();
    closeMaterialsPanel();
    el.menuDropdown.hidden = false;
    el.btnMenu.setAttribute('aria-expanded', 'true');
  }

  function closeMenu() {
    if (el.menuDropdown.hidden) { return; }
    el.menuDropdown.hidden = true;
    el.btnMenu.setAttribute('aria-expanded', 'false');
  }

  function openColorsPanel() {
    closeMenu();
    closeMaterialsPanel();
    syncControls();
    el.panelColors.hidden = false;
    el.btnMenu.setAttribute('aria-expanded', 'false');
  }

  function closeColorsPanel() {
    if (!el.panelColors || el.panelColors.hidden) { return; }
    el.panelColors.hidden = true;
  }

  function toggleColorsPanel() {
    if (el.panelColors.hidden) { openColorsPanel(); } else { closeColorsPanel(); }
  }

  function openMaterialsPanel() {
    closeMenu();
    closeColorsPanel();
    syncControls();
    syncMaterial(Store.getSelected());
    el.panelMaterials.hidden = false;
    el.btnMenu.setAttribute('aria-expanded', 'false');
  }

  function closeMaterialsPanel() {
    if (!el.panelMaterials || el.panelMaterials.hidden) { return; }
    el.panelMaterials.hidden = true;
  }

  function toggleMaterialsPanel() {
    if (el.panelMaterials.hidden) { openMaterialsPanel(); } else { closeMaterialsPanel(); }
  }

  function openLightsPanel() {
    closeMenu();
    syncLights();
    setAccordion('lights', true);
    el.btnMenu.setAttribute('aria-expanded', 'false');
  }

  function closeLightsPanel() {
    setAccordion('lights', false);
  }

  function openCamerasPanel() {
    closeMenu();
    syncCameras();
    setAccordion('cameras', true);
    el.btnMenu.setAttribute('aria-expanded', 'false');
  }

  function closeCamerasPanel() {
    setAccordion('cameras', false);
  }

  /* ------------------------------------------------------------------ */
  /* Cores & fundo                                                      */
  /* ------------------------------------------------------------------ */

  function bindColors() {
    el.bgInputs.forEach(function (input) {
      input.addEventListener('input', function () {
        Store.setBackground(input.getAttribute('data-bg'), input.value);
        app.redraw();
      });
    });

    // presets aplicam o fundo a TODAS as vistas
    BG_PRESETS.forEach(function (color) {
      var b = document.createElement('button');
      b.className = 'preset';
      b.type = 'button';
      b.style.background = color;
      b.title = 'Aplicar ' + color + ' em todas as vistas';
      b.addEventListener('click', function () {
        ['top', 'front', 'right', 'user'].forEach(function (view) {
          Store.setBackground(view, color);
        });
        syncControls();
        app.redraw();
        toast('Fundo aplicado a todas as vistas.');
      });
      el.bgPresets.appendChild(b);
    });

    el.btnBgAll.addEventListener('click', function () {
      var color = Store.settings.backgrounds.top;
      ['top', 'front', 'right', 'user'].forEach(function (view) {
        Store.setBackground(view, color);
      });
      syncControls();
      app.redraw();
      toast('Cor da vista Superior aplicada às demais.');
    });

    el.inpMeshDefault.addEventListener('input', function () {
      Store.setSetting('meshColor', el.inpMeshDefault.value);
      app.redraw();
    });

    el.inpWire.addEventListener('input', function () {
      Store.setSetting('wireColor', el.inpWire.value);
      app.redraw();
    });

    el.btnMeshAll.addEventListener('click', function () {
      Store.applyColorToAll(Store.settings.meshColor);
      app.redraw();
      toast('Cor padrão aplicada a todos os sólidos.');
    });

    el.inpGrid.addEventListener('input', function () {
      Store.setSetting('gridColor', el.inpGrid.value);
      app.redraw();
    });

    el.inpSelect.addEventListener('input', function () {
      Store.setSetting('accentColor', el.inpSelect.value);
      app.redraw();
    });

    el.btnColorsReset.addEventListener('click', function () { resetAppearance(); });
  }

  /** Restaura todas as cores/iluminação para os padrões do tema. */
  function resetAppearance() {
    Store.resetSettings();
    syncControls();
    app.redraw();
    toast('Aparência restaurada ao padrão.');
  }

  /* ------------------------------------------------------------------ */
  /* Luzes spot (seção Luzes da sidebar)                                */
  /* ------------------------------------------------------------------ */

  function closestClass(node, className) {
    while (node && node !== document) {
      if (node.classList && node.classList.contains(className)) { return node; }
      node = node.parentNode;
    }
    return null;
  }

  /** Cor da luz em #rrggbb (o input type=color só aceita esse formato). */
  function toHexColor(color) {
    var value = String(color || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(value)) { return value.toLowerCase(); }
    if (/^#[0-9a-fA-F]{3}$/.test(value)) {
      return ('#' + value[1] + value[1] + value[2] + value[2] + value[3] + value[3]).toLowerCase();
    }
    return (Dweb.Lights && Dweb.Lights.DEFAULT_COLOR) || '#ffffff';
  }

  /** Tipo da luz ('omni' ou 'spot'), tolerante a luzes antigas sem `type`. */
  function lightKind(light) {
    return light && light.type === 'omni' ? 'omni' : 'spot';
  }

  /**
   * Chaves (js/i18n.js → HTML_KEYS) dos textos de ajuda do editor de luz nos
   * painéis Luzes e Modificar — spot e omni, no idioma ativo.
   */
  var LIGHT_HINT_KEYS = { spot: 'modify.hint.light.spot', omni: 'modify.hint.light.omni' };
  var MOD_HINT_KEYS = { spot: 'modify.hint.spot', omni: 'modify.hint.omni' };

  /** Lê os três campos de direção de uma ponta (null se algum for inválido). */
  function lightDirectionInputs(end) {
    var vector = { x: 0, y: 0, z: 0 };
    var found = 0;
    (el.lightVecInputs || []).forEach(function (input) {
      if (!vector) { return; }
      if (input.getAttribute('data-light') !== end) { return; }
      if (input.getAttribute('data-field') !== 'direction') { return; }
      var axis = input.getAttribute('data-axis');
      var value = parseFloat(String(input.value).replace(',', '.'));
      if (!isFinite(value)) { vector = null; return; }
      vector[axis] = value;
      found++;
    });
    return (vector && found === 3) ? vector : null;
  }

  function removeLightFromUi(id) {
    var light = Store.getSpotLight(id);
    if (!light) { return; }
    var name = light.name;
    var kind = lightKind(light);
    Store.removeSpotLight(id);
    setStatus('Luz ' + kind + ' "' + name + '" excluída.');
    if (app && app.redraw) { app.redraw(); }
  }

  function bindLights() {
    if (!el.panelLights) { return; }

    if (el.btnLightAdd) {
      el.btnLightAdd.addEventListener('click', function () {
        var light = runWithoutModifyJump(function () { return Store.addSpotLight(); });
        if (!light) { return; }
        setStatus('Luz spot "' + light.name + '" criada · cor ' + light.color + '.');
        if (app && app.redraw) { app.redraw(); }
      });
    }

    if (el.btnLightAddOmni) {
      el.btnLightAddOmni.addEventListener('click', function () {
        var light = runWithoutModifyJump(function () { return Store.addOmniLight(); });
        if (!light) { return; }
        setStatus('Luz omni "' + light.name + '" criada · cor ' + light.color
          + ' · irradia em todas as direções.');
        if (app && app.redraw) { app.redraw(); }
      });
    }

    if (el.btnLightRemove) {
      el.btnLightRemove.addEventListener('click', function () {
        var light = Store.getSelectedLight();
        if (light) { removeLightFromUi(light.id); }
      });
    }

    if (el.lightList) {
      el.lightList.addEventListener('click', function (ev) {
        var row = closestClass(ev.target, 'light-row');
        if (!row) { return; }
        var id = row.getAttribute('data-id');
        var act = ev.target.getAttribute ? ev.target.getAttribute('data-act') : null;
        if (act === 'delete') {
          removeLightFromUi(id);
          return;
        }
        runWithoutModifyJump(function () { Store.selectLight(id); });
        if (app && app.redraw) { app.redraw(); }
      });
    }

    if (el.inpLightName) {
      el.inpLightName.addEventListener('change', function () {
        var light = Store.getSelectedLight();
        if (!light) { return; }
        Store.setLightName(light.id, el.inpLightName.value);
        el.inpLightName.value = light.name;
      });
      el.inpLightName.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); el.inpLightName.blur(); }
        if (ev.key === 'Escape') {
          var light = Store.getSelectedLight();
          if (light) { el.inpLightName.value = light.name; }
          el.inpLightName.blur();
        }
      });
    }

    if (el.inpLightColor) {
      el.inpLightColor.addEventListener('input', function () {
        var light = Store.getSelectedLight();
        if (!light) { return; }
        Store.setLightColor(light.id, el.inpLightColor.value);
        if (app && app.redraw) { app.redraw(); }
      });
    }

    // gauge de potência: o mesmo slider existe na seção Luzes e no painel Modificar
    (el.lightIntensityInputs || []).forEach(function (input) {
      input.addEventListener('input', function () {
        var light = Store.getSelectedLight();
        if (!light) { return; }
        Store.setLightIntensity(light.id, input.value);
        (el.lightIntensityOutputs || []).forEach(function (output) {
          output.textContent = Number(light.intensity).toFixed(2);
        });
        if (app && app.redraw) { app.redraw(); }
      });
    });

    if (el.inpLightAngle) {
      el.inpLightAngle.addEventListener('input', function () {
        var light = Store.getSelectedLight();
        if (!light) { return; }
        Store.setLightAngle(light.id, el.inpLightAngle.value);
        el.outLightAngle.textContent = Math.round(light.angle) + '°';
        if (app && app.redraw) { app.redraw(); }
      });
    }

    if (el.inpLightPenumbra) {
      el.inpLightPenumbra.addEventListener('input', function () {
        var light = Store.getSelectedLight();
        if (!light) { return; }
        Store.setLightPenumbra(light.id, el.inpLightPenumbra.value);
        el.outLightPenumbra.textContent = Number(light.penumbra).toFixed(2);
        if (app && app.redraw) { app.redraw(); }
      });
    }
    (el.lightVecInputs || []).forEach(function (input) {
      input.addEventListener('change', function () {
        var light = Store.getSelectedLight();
        if (!light) { return; }
        var end = input.getAttribute('data-light');
        var field = input.getAttribute('data-field');
        var axis = input.getAttribute('data-axis');

        if (field === 'position') {
          var value = parseFloat(String(input.value).replace(',', '.'));
          if (!isFinite(value)) { syncLights(); return; }
          Store.setLightPosition(light.id, end, axis, value);
          syncLights();
          if (app && app.redraw) { app.redraw(); }
          return;
        }

        if (field === 'direction') {
          var vector = lightDirectionInputs(end);
          if (!vector) { syncLights(); return; }
          if (!Store.setLightDirection(light.id, end, vector)) {
            setStatus('Vetor de direção inválido: informe X, Y ou Z diferente de zero.', true);
          }
          syncLights();
          if (app && app.redraw) { app.redraw(); }
        }
      });

      // Enter confirma, Esc cancela (volta ao estado da luz)
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          input.blur();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          syncLights();
          input.blur();
        }
      });
    });

    (el.lightSenseButtons || []).forEach(function (button) {
      button.addEventListener('click', function () {
        var light = Store.getSelectedLight();
        if (!light) { return; }
        var sense = Store.toggleLightSense(light.id);
        setStatus('Sentido da luz "' + light.name + '": '
          + (sense < 0 ? 'Destino → Origem' : 'Origem → Destino') + '.');
        if (app && app.redraw) { app.redraw(); }
      });
    });
  }

  /** Lista de luzes do painel (swatch + nome + tipo da omni + excluir). */
  function renderLightList() {
    if (!el.lightList) { return; }
    var html = '';
    Store.lights.forEach(function (light) {
      var selected = light.id === Store.selectedLightId ? ' selected' : '';
      var kind = lightKind(light);
      html += '<li class="light-row ' + kind + selected + '" data-id="' + light.id + '"'
        + ' title="Clique para editar esta luz ' + kind + '">'
        + '<span class="light-swatch" style="background:' + escapeAttr(light.color) + '"></span>'
        + '<span class="obj-name">' + escapeHtml(light.name) + '</span>'
        + (kind === 'omni'
          ? '<span class="light-kind" title="Luz omni: irradia em todas as direções">OMNI</span>'
          : '')
        + '<button class="obj-btn del" data-act="delete" title="Excluir luz">&#10005;</button>'
        + '</li>';
    });
    el.lightList.innerHTML = html || '<li class="empty">Nenhuma luz.</li>';
    if (el.lightCount) { el.lightCount.textContent = Store.lights.length; }
  }

  /** Reflete a luz selecionada nos campos do painel (ou esconde o editor). */
  function syncLights() {
    renderLightList();
    var light = Store.getSelectedLight();
    var kind = lightKind(light);
    var omni = kind === 'omni';

    // a mesma luz aparece no painel Modificar (potência e, na spot, pontas origem/destino)
    if (el.lightTransform) { el.lightTransform.hidden = !light; }
    if (el.modLightBadge) {
      el.modLightBadge.textContent = light ? light.name : '\u2014';
      el.modLightBadge.title = light
        ? 'Luz ' + kind + ' selecionada: ' + light.name
        : 'Nenhuma luz selecionada';
    }

    if (el.lightEditor) { el.lightEditor.hidden = !light; }
    if (el.btnLightRemove) { el.btnLightRemove.disabled = !light; }
    if (el.lightTarget) {
      el.lightTarget.textContent = light
        ? 'Editando "' + light.name + '" (' + kind + ').'
        : 'Nenhuma luz. Clique em Nova luz ou Nova omni.';
    }

    // a omni não tem cone, direção, destino nem sentido: esses campos somem
    (el.lightSpotOnly || []).forEach(function (node) { node.hidden = omni; });
    (el.lightOriginTitles || []).forEach(function (node) {
      node.textContent = omni ? 'Posição' : 'Origem';
    });
    if (el.lightEditorHint) {
      el.lightEditorHint.innerHTML = I18N.html(LIGHT_HINT_KEYS[kind]);
    }
    if (el.modLightHint) {
      el.modLightHint.innerHTML = I18N.html(MOD_HINT_KEYS[kind]);
    }
    if (!light) { return; }

    if (el.inpLightName) { el.inpLightName.value = light.name; }
    if (el.inpLightColor) { el.inpLightColor.value = toHexColor(light.color); }
    (el.lightIntensityInputs || []).forEach(function (input) {
      input.value = light.intensity;
    });
    (el.lightIntensityOutputs || []).forEach(function (output) {
      output.textContent = Number(light.intensity).toFixed(2);
    });

    if (!omni) {
      if (el.inpLightAngle) { el.inpLightAngle.value = light.angle; }
      if (el.outLightAngle) { el.outLightAngle.textContent = Math.round(light.angle) + '°'; }
      if (el.inpLightPenumbra) { el.inpLightPenumbra.value = light.penumbra; }
      if (el.outLightPenumbra) { el.outLightPenumbra.textContent = Number(light.penumbra).toFixed(2); }

      var senseText = light.sense < 0
        ? 'Sentido: Destino → Origem'
        : 'Sentido: Origem → Destino';
      (el.lightSenseButtons || []).forEach(function (button) {
        button.textContent = senseText;
        button.setAttribute('aria-pressed', light.sense < 0 ? 'true' : 'false');
        button.title = light.sense < 0
          ? 'A luz sai do destino e aponta para a origem — clique para inverter'
          : 'A luz sai da origem e aponta para o destino — clique para inverter';
      });
    }

    (el.lightVecInputs || []).forEach(function (input) {
      var end = input.getAttribute('data-light');
      var field = input.getAttribute('data-field');
      var axis = input.getAttribute('data-axis');
      var vec = field === 'direction'
        ? light.dir
        : (end === 'target' ? light.target : light.origin);
      input.value = vec ? roundTo(vec[axis], 3) : '';
    });
  }

  /* ------------------------------------------------------------------ */
  /* Câmeras                                                            */
  /* ------------------------------------------------------------------ */

  var CAMERA_VIEW_LABELS = { top: 'Superior', front: 'Frontal', right: 'Lateral', user: 'Usuário' };
  var CAMERA_VIEW_SHORT = { top: 'SUP', front: 'FRT', right: 'LAT', user: 'USU' };

  /** Vistas (ids) que estão exibindo a câmera dada. */
  function cameraViewList(cameraId) {
    var list = [];
    (Store.VIEW_IDS || []).forEach(function (viewId) {
      if (Store.cameraViews[viewId] === cameraId) { list.push(viewId); }
    });
    return list;
  }

  function removeCameraFromUi(id) {
    var camera = Store.getCamera(id);
    if (!camera) { return; }
    var name = camera.name;
    Store.removeCamera(id);
    setStatus('Câmera "' + name + '" excluída.');
    if (app && app.redraw) { app.redraw(); }
  }

  function bindCameras() {
    if (!el.panelCameras) { return; }

    if (el.btnCameraAdd) {
      el.btnCameraAdd.addEventListener('click', function () {
        var camera = runWithoutModifyJump(function () { return Store.addCamera(); });
        if (!camera) { return; }
        setStatus('Câmera "' + camera.name + '" criada · posição ('
          + roundTo(camera.position.x, 2) + ', ' + roundTo(camera.position.y, 2) + ', '
          + roundTo(camera.position.z, 2) + ') · alvo ('
          + roundTo(camera.target.x, 2) + ', ' + roundTo(camera.target.y, 2) + ', '
          + roundTo(camera.target.z, 2) + ').');
        if (app && app.redraw) { app.redraw(); }
      });
    }

    if (el.btnCameraRemove) {
      el.btnCameraRemove.addEventListener('click', function () {
        var camera = Store.getSelectedCamera();
        if (camera) { removeCameraFromUi(camera.id); }
      });
    }

    if (el.cameraList) {
      el.cameraList.addEventListener('click', function (ev) {
        var row = closestClass(ev.target, 'camera-row');
        if (!row) { return; }
        var id = row.getAttribute('data-id');
        var act = ev.target.getAttribute ? ev.target.getAttribute('data-act') : null;
        if (act === 'delete') {
          removeCameraFromUi(id);
          return;
        }
        runWithoutModifyJump(function () { Store.selectCamera(id); });
        if (app && app.redraw) { app.redraw(); }
      });
    }

    if (el.inpCameraName) {
      el.inpCameraName.addEventListener('change', function () {
        var camera = Store.getSelectedCamera();
        if (!camera) { return; }
        Store.setCameraName(camera.id, el.inpCameraName.value);
        el.inpCameraName.value = camera.name;
      });
      el.inpCameraName.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); el.inpCameraName.blur(); }
        if (ev.key === 'Escape') {
          var camera = Store.getSelectedCamera();
          if (camera) { el.inpCameraName.value = camera.name; }
          el.inpCameraName.blur();
        }
      });
    }

    (el.cameraFovInputs || []).forEach(function (input) {
      input.addEventListener('input', function () {
        var camera = Store.getSelectedCamera();
        if (!camera) { return; }
        Store.setCameraFov(camera.id, input.value);
        (el.cameraFovOutputs || []).forEach(function (output) {
          output.textContent = Math.round(camera.fov) + '°';
        });
        if (app && app.redraw) { app.redraw(); }
      });
    });

    (el.cameraVecInputs || []).forEach(function (input) {
      input.addEventListener('change', function () {
        var camera = Store.getSelectedCamera();
        if (!camera) { return; }
        var end = input.getAttribute('data-camera');
        var axis = input.getAttribute('data-axis');
        var value = parseFloat(String(input.value).replace(',', '.'));
        if (!isFinite(value)) { syncCameras(); return; }
        Store.setCameraPosition(camera.id, end, axis, value);
        syncCameras();
        if (app && app.redraw) { app.redraw(); }
      });
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          input.blur();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          syncCameras();
          input.blur();
        }
      });
    });

    (el.cameraViewButtons || []).forEach(function (button) {
      button.addEventListener('click', function () {
        var camera = Store.getSelectedCamera();
        if (!camera) { return; }
        var viewId = button.getAttribute('data-camera-view');
        Store.toggleCameraView(camera.id, viewId);
        var label = CAMERA_VIEW_LABELS[viewId] || viewId;
        if (Store.cameraViews[viewId] === camera.id) {
          setStatus('Vista ' + label + ' substituída pela vista da câmera "' + camera.name + '".');
        } else {
          setStatus('Vista ' + label + ' restaurada (vista original).');
        }
        syncCameras();
        if (app && app.redraw) { app.redraw(); }
      });
    });

    (el.cameraViewResetButtons || []).forEach(function (button) {
      button.addEventListener('click', function () {
        var camera = Store.getSelectedCamera();
        if (!camera) { return; }
        if (Store.clearCameraViews(camera.id)) {
          setStatus('Vistas originais restauradas.');
          syncCameras();
          if (app && app.redraw) { app.redraw(); }
        }
      });
    });
  }

  /** Lista de câmeras do painel (ícone, nome, vista que exibe, excluir). */
  function renderCameraList() {
    if (!el.cameraList) { return; }
    var html = '';
    Store.cameras.forEach(function (camera) {
      var selected = camera.id === Store.selectedCameraId ? ' selected' : '';
      var views = cameraViewList(camera.id).map(function (viewId) {
        return CAMERA_VIEW_SHORT[viewId] || viewId;
      }).join('+');
      html += '<li class="camera-row' + selected + '" data-id="' + camera.id + '"'
        + ' title="Clique para editar esta câmera">'
        + '<span class="camera-swatch" title="Câmera">&#9673;</span>'
        + '<span class="obj-name">' + escapeHtml(camera.name) + '</span>'
        + '<span class="camera-view-tag"' + (views ? '' : ' hidden') + ' title="Vista exibindo esta câmera">'
        + views + '</span>'
        + '<button class="obj-btn del" data-act="delete" title="Excluir câmera">&#10005;</button>'
        + '</li>';
    });
    el.cameraList.innerHTML = html || '<li class="empty">Nenhuma câmera.</li>';
    if (el.cameraCount) { el.cameraCount.textContent = Store.cameras.length; }
  }

  /** Reflete a câmera selecionada nos campos dos painéis Câmeras e Modificar. */
  function syncCameras() {
    renderCameraList();
    var camera = Store.getSelectedCamera();
    var activeViews = camera ? cameraViewList(camera.id) : [];

    if (el.cameraTransform) { el.cameraTransform.hidden = !camera; }
    if (el.modCameraBadge) {
      el.modCameraBadge.textContent = camera ? camera.name : '\u2014';
      el.modCameraBadge.title = camera
        ? 'Câmera selecionada: ' + camera.name
        : 'Nenhuma câmera selecionada';
    }

    if (el.cameraEditor) { el.cameraEditor.hidden = !camera; }
    if (el.btnCameraRemove) { el.btnCameraRemove.disabled = !camera; }
    if (el.cameraTarget) {
      el.cameraTarget.textContent = camera
        ? 'Editando "' + camera.name + '" (vista ' + activeViews.map(function (viewId) {
          return CAMERA_VIEW_LABELS[viewId] || viewId;
        }).join(', ') + ').'
        : 'Nenhuma câmera. Clique em Nova câmera.';
      if (camera && !activeViews.length) {
        el.cameraTarget.textContent = 'Editando "' + camera.name + '" (não exibida em nenhuma vista).';
      }
    }

    (el.cameraViewResetButtons || []).forEach(function (button) {
      button.disabled = !camera || !activeViews.length;
    });

    (el.cameraViewButtons || []).forEach(function (button) {
      var viewId = button.getAttribute('data-camera-view');
      var label = CAMERA_VIEW_LABELS[viewId] || viewId;
      var active = !!camera && Store.cameraViews[viewId] === camera.id;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.disabled = !camera;
      var occupantId = Store.cameraViews[viewId];
      var occupant = occupantId ? Store.getCamera(occupantId) : null;
      if (!camera) {
        button.title = 'Selecione uma câmera para exibir a vista ' + label;
      } else if (active) {
        button.title = 'A vista ' + label + ' está exibindo "' + camera.name
          + '" — clique para restaurar a vista original';
      } else if (occupant) {
        button.title = 'Substituir a vista ' + label + ' (hoje com "' + occupant.name
          + '") pela vista de "' + camera.name + '"';
      } else {
        button.title = 'Substituir a vista ' + label + ' pela vista de "' + camera.name + '"';
      }
    });

    if (!camera) { return; }

    if (el.inpCameraName) { el.inpCameraName.value = camera.name; }
    (el.cameraFovInputs || []).forEach(function (input) { input.value = camera.fov; });
    (el.cameraFovOutputs || []).forEach(function (output) {
      output.textContent = Math.round(camera.fov) + '°';
    });

    (el.cameraVecInputs || []).forEach(function (input) {
      var end = input.getAttribute('data-camera');
      var axis = input.getAttribute('data-axis');
      var vec = end === 'target' ? camera.target : camera.position;
      input.value = vec ? roundTo(vec[axis], 3) : '';
    });
  }

  /* ------------------------------------------------------------------ */
  /* Sólido selecionado                                                 */
  /* ------------------------------------------------------------------ */

  /** Menor escala aceita (evita malha degenerada). */
  var MIN_SCALE = 0.001;

  /** Campo de escala de um eixo (null = campo uniforme). */
  function scaleInput(axis) {
    if (axis === 'x') { return el.inpObjScaleX; }
    if (axis === 'y') { return el.inpObjScaleY; }
    if (axis === 'z') { return el.inpObjScaleZ; }
    return el.inpObjScale;
  }

  /**
   * Aplica a escala digitada no painel do sólido selecionado.
   * @param {'x'|'y'|'z'|null} axis null = escala uniforme (X, Y e Z)
   */
  function applyScale(axis) {
    var solid = Store.getSelected();
    if (!solid) { return; }

    var input = scaleInput(axis);
    var value = parseFloat(String(input.value).replace(',', '.'));
    if (!isFinite(value)) { syncSelected(); return; }

    value = Math.max(Math.abs(value), MIN_SCALE);
    if (axis) {
      solid.mesh.scale[axis] = value;
    } else {
      solid.mesh.scale.set(value, value, value);
    }

    Store.touchTransform(solid);
    Store.commit('Escalar sólido');
    syncSelected();
    app.redraw();
  }

  /** Constrói a paleta de materiais foscos a partir de Dweb.Materials.LIST. */
  function renderMaterialSwatches() {
    if (!el.materialSwatches || !Materials) { return; }
    var html = '';
    Materials.LIST.forEach(function (material) {
      html += '<button class="material-swatch" type="button"'
        + ' data-material="' + material.id + '"'
        + ' style="--swatch:' + material.color + '"'
        + ' title="' + escapeHtml(material.name) + ' (fosco)"'
        + ' aria-label="Material ' + escapeHtml(material.name) + '"'
        + ' aria-pressed="false"></button>';
    });
    el.materialSwatches.innerHTML = html;
  }

  function closestMaterial(node) {
    while (node && node !== document) {
      if (node.classList && node.classList.contains('material-swatch')) { return node; }
      node = node.parentNode;
    }
    return null;
  }

  /**
   * Reflete o material do sólido selecionado na paleta do painel:
   * um swatch pressionado quando é do catálogo; nenhum quando a cor é
   * personalizada. Também atualiza o resumo exibido em Propriedades.
   * @param {Object|null} solid
   */
  function syncMaterial(solid) {
    if (!el.materialSwatches || !Materials) { return; }
    var material = solid ? Materials.get(solid.materialId) : null;
    var activeId = material ? material.id : (solid ? Materials.CUSTOM_ID : null);

    qsa('.material-swatch', el.materialSwatches).forEach(function (btn) {
      var pressed = btn.getAttribute('data-material') === activeId;
      btn.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    });

    var label = '\u2014';
    var title = 'Nenhum sólido selecionado';
    var targetText = 'Selecione um sólido para aplicar um material.';
    if (solid) {
      targetText = 'Aplicando em "' + solid.name + '".';
      if (material) {
        label = material.name;
        title = 'Material fosco ' + material.name + ' (' + material.color + ')';
      } else {
        label = 'Personalizado';
        title = 'Cor personalizada, fora do catálogo de materiais';
      }
    }

    if (el.materialName) {
      el.materialName.textContent = label;
      el.materialName.title = title;
    }
    if (el.propMaterialName) {
      el.propMaterialName.textContent = label;
      el.propMaterialName.title = title;
    }
    if (el.materialTarget) {
      el.materialTarget.textContent = targetText;
    }
  }

  function bindSelectedPanel() {
    el.inpObjName.addEventListener('change', function () {
      var solid = Store.getSelected();
      if (!solid) { return; }
      Store.renameSolid(solid.id, el.inpObjName.value);
      el.inpObjName.value = solid.name;
      app.redraw();
    });

    // escolha de material do sólido selecionado (catálogo de materiais foscos)
    if (el.materialSwatches) {
      el.materialSwatches.addEventListener('click', function (ev) {
        var btn = closestMaterial(ev.target);
        if (!btn) { return; }
        var solid = Store.getSelected();
        if (!solid) {
          setStatus('Selecione um sólido para aplicar um material.', true);
          return;
        }
        var material = Materials.get(btn.getAttribute('data-material'));
        if (!material || !Store.setSolidMaterial(solid.id, material.id)) { return; }
        setStatus('Material "' + material.name + '" aplicado a "' + solid.name + '".');
        app.redraw();
      });
    }

    // cor personalizada do sólido selecionado (fora do catálogo)
    el.inpMeshSelected.addEventListener('input', function () {
      var solid = Store.getSelected();
      if (!solid) { return; }
      Store.setSolidColor(solid.id, el.inpMeshSelected.value);
      app.redraw();
    });

    // atalho em Propriedades para abrir a paleta de materiais do menu principal
    if (el.btnObjMaterials) {
      el.btnObjMaterials.addEventListener('click', function () {
        openMaterialsPanel();
      });
    }

    el.vecInputs.forEach(function (input) {
      input.addEventListener('change', function () {
        var solid = Store.getSelected();
        if (!solid) { return; }

        var prop = input.getAttribute('data-prop');
        var axis = input.getAttribute('data-axis');
        var value = parseFloat(String(input.value).replace(',', '.'));

        if (!isFinite(value)) { syncSelected(); return; }

        if (prop === 'position') {
          solid.mesh.position[axis] = value;
        } else if (prop === 'rotation') {
          solid.mesh.rotation[axis] = THREE.MathUtils.degToRad(value);
        }

        Store.touchTransform(solid);
        Store.commit(prop === 'rotation' ? 'Rotacionar sólido' : 'Mover sólido');
        syncSelected();
        app.redraw();
      });

      // Enter confirma, Esc cancela (volta ao valor atual do sólido)
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          input.blur();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          syncSelected();
          input.blur();
        }
      });
    });

    // escala: campo uniforme (aplica nos três eixos) + eixos separados
    el.inpObjScale.addEventListener('change', function () { applyScale(null); });
    el.inpObjScaleX.addEventListener('change', function () { applyScale('x'); });
    el.inpObjScaleY.addEventListener('change', function () { applyScale('y'); });
    el.inpObjScaleZ.addEventListener('change', function () { applyScale('z'); });

    [el.inpObjScale, el.inpObjScaleX, el.inpObjScaleY, el.inpObjScaleZ].forEach(function (input) {
      if (!input) { return; }
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          input.blur();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          syncSelected();
          input.blur();
        }
      });
    });

    el.inpObjName.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); el.inpObjName.blur(); }
      if (ev.key === 'Escape') {
        var solid = Store.getSelected();
        if (solid) { el.inpObjName.value = solid.name; }
        el.inpObjName.blur();
      }
    });

    // tesselação: nº de triângulos das faces do sólido primitivo
    el.inpTris.addEventListener('input', function () {
      var solid = Store.getSelected();
      if (!solid || !solid.primitive) { return; }
      Store.setTriangles(solid.id, el.inpTris.value);
      syncMetrics(solid);
      app.redraw();
    });

    el.inpTris.addEventListener('change', function () {
      var solid = Store.getSelected();
      if (!solid || !solid.primitive) { return; }
      var target = Primitives.clampTriangles(el.inpTris.value);
      // cobre o caso do valor chegar só no change (setas do teclado, testes)
      if (target !== solid.primitive.target) { Store.setTriangles(solid.id, target); }
      el.inpTris.value = target;
      syncMetrics(solid);
      setStatus('"' + solid.name + '": alvo ' + target.toLocaleString('pt-BR')
        + ' triângulos · malha com ' + solid.triangles.toLocaleString('pt-BR') + '.');
      app.redraw();
    });

    el.btnObjDuplicate.addEventListener('click', function () {
      if (app.duplicateSelected()) { app.redraw(); }
    });

    el.btnObjReset.addEventListener('click', function () {
      var solid = Store.getSelected();
      if (!solid) { return; }
      Store.resetTransform(solid.id);
      syncSelected();
      app.redraw();
    });

    if (el.btnObjAttach) {
      el.btnObjAttach.addEventListener('click', function () {
        if (app.attachSelected()) { app.redraw(); }
      });
    }

    if (el.btnObjDetach) {
      el.btnObjDetach.addEventListener('click', function () {
        if (app.detachSelected()) { app.redraw(); }
      });
    }

    if (el.btnObjSubtract) {
      el.btnObjSubtract.addEventListener('click', function () {
        if (app.subtractSelected()) { app.redraw(); }
      });
    }

    el.btnObjDelete.addEventListener('click', function () {
      app.deleteSelected();
      app.redraw();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Ferramenta do mouse (arraste do sólido selecionado)                */
  /* ------------------------------------------------------------------ */

  function bindToolPicker() {
    if (!el.toolPicker) { return; }

    el.toolPicker.addEventListener('click', function (ev) {
      var button = closestData(ev.target, 'data-tool');
      if (!button || !el.toolPicker.contains(button)) { return; }

      var tool = button.getAttribute('data-tool');
      if (app && app.setEditTool) { app.setEditTool(tool); } else { Store.setEditTool(tool); }
    });
  }

  /**
   * Reflete a ferramenta de mouse ativa (Store -> botões, cursor das vistas
   * e destaque do grupo correspondente no painel Modificar) e a etiqueta do
   * eixo da escala exibida no canto de cada vista (só com a ferramenta Escalar).
   */
  function syncTool() {
    var current = Store.settings.editTool;
    var tool = Store.EDIT_TOOLS.indexOf(current) >= 0 ? current : 'move';
    var axis = Store.getScaleAxis();

    (el.toolButtons || []).forEach(function (button) {
      var active = button.getAttribute('data-tool') === tool;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (el.objTransform) { el.objTransform.setAttribute('data-active-tool', tool); }
    // só os parâmetros da subfunção escolhida ficam abertos no painel Modificar
    syncModifySub(tool);
    if (el.viewports) {
      el.viewports.setAttribute('data-tool', tool);
      el.viewports.setAttribute('data-scale-axis', axis);
    }

    (el.scaleTags || []).forEach(function (tag) {
      tag.setAttribute('data-axis', axis);
      tag.textContent = 'Escala: ' + (SCALE_AXIS_TAGS[axis] || SCALE_AXIS_TAGS.all);
      tag.hidden = (tool !== 'scale');
    });

    // o texto/eixo das etiquetas de rotação é atualizado por cada Viewport
    // (`updateRotateTag`); aqui só cuidamos de mostrar apenas com Rotacionar
    (el.rotateTags || []).forEach(function (tag) {
      tag.hidden = (tool !== 'rotate');
    });
  }

  /* ------------------------------------------------------------------ */
  /* Lista de sólidos                                                   */
  /* ------------------------------------------------------------------ */

  function closestRow(node) {
    while (node && node !== document) {
      if (node.classList && node.classList.contains('obj-row')) { return node; }
      node = node.parentNode;
    }
    return null;
  }

  function bindList() {
    el.objList.addEventListener('click', function (ev) {
      var row = closestRow(ev.target);
      if (!row) { return; }

      var id = row.getAttribute('data-id');
      var act = ev.target.getAttribute ? ev.target.getAttribute('data-act') : null;

      if (act === 'visible') {
        var solid = Store.getSolid(id);
        if (solid) {
          Store.setVisible(id, !solid.visible);
          app.redraw();
        }
        return;
      }
      if (act === 'delete') {
        app.deleteSolid(id);
        app.redraw();
        return;
      }

      // Ctrl+clique soma/retira o sólido da seleção (base = primeiro marcado)
      if (ev.ctrlKey || ev.metaKey) {
        Store.toggleSelect(id);
      } else {
        Store.select(id);
      }
      app.redraw();
    });

    el.objList.addEventListener('dblclick', function (ev) {
      var row = closestRow(ev.target);
      if (!row) { return; }
      Store.select(row.getAttribute('data-id'));
      app.frameSelected();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Eventos do Store                                                   */
  /* ------------------------------------------------------------------ */

  function bindSliders() {
    el.inpAmbient.addEventListener('input', function () {
      var value = parseFloat(el.inpAmbient.value);
      Store.setSetting('ambient', value);
      el.outAmbient.textContent = value.toFixed(2);
      app.redraw();
    });

    el.inpKeylight.addEventListener('input', function () {
      var value = parseFloat(el.inpKeylight.value);
      Store.setSetting('keyLight', value);
      el.outKeylight.textContent = value.toFixed(2);
      app.redraw();
    });
  }

  function bindStoreEvents() {
    Store.on('solids-changed', function () {
      renderList();
      syncStats();
      syncSelected();
    });

    Store.on('selection-changed', function () {
      renderList();
      syncSelected();
      syncStats();
    });

    Store.on('transform-changed', function () {
      syncSelected();
    });

    Store.on('settings-changed', function () {
      syncControls();
    });

    Store.on('history-changed', function (info) {
      syncHistory(info);
    });

    Store.on('lights-changed', function (info) {
      renderLightList();
      syncLights();
      syncSelected();
      // luz ativa fora da seção Luzes (ex.: ponta clicada na vista): abre o Modificar
      var type = info ? info.type : null;
      if (info && info.light && (type === 'selection' || type === 'add')
          && !suppressModifyJump) {
        setAccordion('modify', true);
      }
    });

    Store.on('cameras-changed', function (info) {
      renderCameraList();
      syncCameras();
      syncSelected();
      // câmera ativa fora da seção Câmeras (ex.: ponto clicado na vista): abre o Modificar
      var type = info ? info.type : null;
      if (info && info.camera && (type === 'selection' || type === 'add')
          && !suppressModifyJump) {
        setAccordion('modify', true);
      }
    });

    Store.on('camera-views-changed', function () {
      renderCameraList();
      syncCameras();
      syncSelected();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Renderização dos painéis                                           */
  /* ------------------------------------------------------------------ */

  function renderList() {
    var html = '';

    Store.solids.forEach(function (solid) {
      var selected = Store.isSelected(solid.id) ? ' selected' : '';
      var hidden = solid.visible ? '' : ' hidden-solid';
      html += '<li class="obj-row' + selected + hidden + '" data-id="' + solid.id + '"'
        + ' title="Clique para selecionar · Ctrl+clique soma à seleção · duplo clique enquadra">'
        + '<span class="obj-swatch" style="background:' + escapeAttr(solid.color) + '"></span>'
        + '<span class="obj-name">' + escapeHtml(solid.name)
        + '<span class="tris">' + solid.triangles + 't</span></span>'
        + '<button class="obj-btn" data-act="visible" title="Mostrar/ocultar">'
        + (solid.visible ? '&#9673;' : '&#9675;') + '</button>'
        + '<button class="obj-btn del" data-act="delete" title="Excluir">&#10005;</button>'
        + '</li>';
    });

    el.objList.innerHTML = html
      || '<li class="empty">Nenhum sólido.<br>Abra um STL ou crie uma primitiva.</li>';
    el.objCount.textContent = Store.solids.length;
  }

  function findVecInput(prop, axis) {
    for (var i = 0; i < el.vecInputs.length; i++) {
      var input = el.vecInputs[i];
      if (input.getAttribute('data-prop') === prop && input.getAttribute('data-axis') === axis) {
        return input;
      }
    }
    return null;
  }

  function roundTo(value, digits) {
    var factor = Math.pow(10, digits);
    return Math.round(value * factor) / factor;
  }

  function setVector(prop, vec, isDegrees) {
    ['x', 'y', 'z'].forEach(function (axis) {
      var input = findVecInput(prop, axis);
      if (!input) { return; }
      var value = isDegrees ? THREE.MathUtils.radToDeg(vec[axis]) : vec[axis];
      input.value = roundTo(value, isDegrees ? 1 : 3);
    });
  }

  /**
   * Mostra a escala do sólido: o campo uniforme fica vazio (placeholder
   * "mista") quando os eixos têm valores diferentes.
   * @param {Object} solid
   */
  function syncScale(solid) {
    var scale = solid.mesh.scale;
    var uniform = Math.abs(scale.x - scale.y) < 1e-6 && Math.abs(scale.y - scale.z) < 1e-6;

    el.inpObjScale.value = uniform ? roundTo(scale.x, 3) : '';
    el.inpObjScaleX.value = roundTo(scale.x, 3);
    el.inpObjScaleY.value = roundTo(scale.y, 3);
    el.inpObjScaleZ.value = roundTo(scale.z, 3);
  }

  /** Mostra/esconde os painéis conforme a seleção. */
  function syncSelected() {
    var list = Store.getSelection();
    var solid = list[0] || null;
    var light = Store.getSelectedLight();
    var camera = Store.getSelectedCamera();
    var composite = !!(solid && solid.parts && solid.parts.length > 1);

    // Modificar: sem seleção, mostra só o aviso; com sólido, luz ou câmera, as ferramentas
    if (el.objTransform) { el.objTransform.hidden = !solid; }
    if (el.lightTransform) { el.lightTransform.hidden = !light; }
    if (el.cameraTransform) { el.cameraTransform.hidden = !camera; }
    if (el.modifyEmpty) { el.modifyEmpty.hidden = !!(solid || light || camera); }
    if (el.modifyBadge) {
      if (!solid && camera) {
        el.modifyBadge.textContent = camera.name;
        el.modifyBadge.title = 'Câmera selecionada: ' + camera.name;
      } else if (!solid && light) {
        el.modifyBadge.textContent = light.name;
        el.modifyBadge.title = 'Luz ' + lightKind(light) + ' selecionada: ' + light.name;
      } else if (!solid) {
        el.modifyBadge.textContent = '\u2014';
        el.modifyBadge.title = 'Nenhum sólido selecionado';
      } else if (list.length > 1) {
        el.modifyBadge.textContent = solid.name + ' +' + (list.length - 1);
        el.modifyBadge.title = list.length + ' sólidos selecionados: '
          + list.map(function (s) { return s.name; }).join(', ');
      } else {
        el.modifyBadge.textContent = solid.name;
        el.modifyBadge.title = solid.name;
      }
    }

    // Anexar pede 2+ selecionados; Separar pede um composto (Anexar antes)
    if (el.btnObjAttach) {
      el.btnObjAttach.disabled = list.length < 2;
      el.btnObjAttach.title = list.length < 2
        ? 'Selecione dois ou mais sólidos (Ctrl+clique na vista ou na lista) para anexar'
        : 'Funde os ' + list.length + ' sólidos selecionados em "' + solid.name + '"';
    }
    if (el.btnObjDetach) {
      el.btnObjDetach.disabled = !composite;
      el.btnObjDetach.title = composite
        ? 'Separa "' + solid.name + '" nos ' + solid.parts.length + ' elementos que o formam'
        : 'O sólido selecionado não é composto (use Anexar antes)';
    }
    if (el.btnObjSubtract) {
      var canSubtract = list.length === 2;
      el.btnObjSubtract.disabled = !canSubtract;
      el.btnObjSubtract.title = canSubtract
        ? 'Tira de "' + list[0].name + '" o volume que intersecta "' + list[1].name
          + '" (o segundo sólido é removido)'
        : 'Selecione exatamente dois sólidos: o primeiro é a base e o segundo é subtraído dela (Ctrl+clique)';
    }

    if (!solid) {
      el.panelProps.hidden = true;
      el.inpMeshSelected.value = Store.settings.meshColor;
      syncMaterial(null);
      return;
    }

    el.panelProps.hidden = false;
    el.objBadge.textContent = solid.name;
    el.objBadge.title = solid.name;
    el.inpObjName.value = solid.name;
    el.inpMeshSelected.value = solid.color;
    syncMaterial(solid);
    setVector('position', solid.mesh.position, false);
    setVector('rotation', solid.mesh.rotation, true);
    syncScale(solid);
    syncTessellation(solid);
    syncMetrics(solid);
  }

  /**
   * Slider de tesselação: primitivas guardam a receita e podem ser
   * re-tesseladas; malhas importadas só exibem a contagem do arquivo.
   * @param {Object} solid
   */
  function syncTessellation(solid) {
    if (!el.inpTris) { return; }

    var primitive = solid.primitive;
    var composite = !!(solid.parts && solid.parts.length);
    el.inpTris.disabled = !primitive;

    if (primitive) {
      el.inpTris.value = primitive.target;
      el.inpTris.title = 'Alvo: ' + primitive.target.toLocaleString('pt-BR')
        + ' triângulos · malha atual: ' + solid.triangles.toLocaleString('pt-BR');
      if (el.tessHint) { el.tessHint.hidden = true; }
    } else {
      var geometry = solid.mesh.geometry;
      var geoData = geometry && geometry.userData;
      var isExtrusion = !!(geoData && geoData.source === 'draw2d' && geoData.kind === 'extrusion');
      el.inpTris.value = Primitives.clampTriangles(solid.triangles);
      el.inpTris.title = (composite ? 'Sólido composto: '
        : (isExtrusion ? 'Extrusão 2D: ' : 'Malha importada: '))
        + solid.triangles.toLocaleString('pt-BR') + ' triângulos';
      if (el.tessHint) {
        el.tessHint.hidden = false;
        el.tessHint.textContent = composite
          ? 'Sólido composto (anexado): a contagem de triângulos soma os elementos e não pode ser alterada.'
          : (isExtrusion
            ? 'Sólido gerado por extrusão 2D: a contagem de triângulos vem do perfil desenhado e não pode ser alterada.'
            : 'Malha importada (STL/OBJ/3DS/3MF): a contagem de triângulos vem do arquivo e não pode ser alterada.');
      }
    }
  }

  function formatMeasure(value) {
    var n = Math.abs(value) < 1e-6 ? 0 : value;
    return roundTo(n, 2).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  }

  /** Dimensões do sólido já com a escala aplicada + contagem de triângulos. */
  function syncMetrics(solid) {
    var geometry = solid.mesh.geometry;
    if (!geometry.boundingBox) { geometry.computeBoundingBox(); }

    var size = new THREE.Vector3();
    if (geometry.boundingBox) { geometry.boundingBox.getSize(size); }

    var scale = solid.mesh.scale;
    el.objDims.textContent = formatMeasure(size.x * Math.abs(scale.x))
      + ' × ' + formatMeasure(size.y * Math.abs(scale.y))
      + ' × ' + formatMeasure(size.z * Math.abs(scale.z));
    el.objTris.textContent = solid.triangles.toLocaleString('pt-BR');
  }

  function syncStats() {
    var s = Store.stats();
    var text = s.solids + ' sólido(s) · '
      + s.triangles.toLocaleString('pt-BR') + ' triângulos';
    if (s.visible !== s.solids) { text += ' · ' + s.visible + ' visível(is)'; }
    el.statusStats.textContent = text;
  }

  function syncControls() {
    var s = Store.settings;

    el.bgInputs.forEach(function (input) {
      var key = input.getAttribute('data-bg');
      if (s.backgrounds[key]) { input.value = s.backgrounds[key]; }
    });

    el.inpMeshDefault.value = s.meshColor;
    el.inpWire.value = s.wireColor;
    el.inpGrid.value = s.gridColor;
    el.inpSelect.value = s.accentColor;

    el.inpAmbient.value = s.ambient;
    el.outAmbient.textContent = Number(s.ambient).toFixed(2);
    el.inpKeylight.value = s.keyLight;
    el.outKeylight.textContent = Number(s.keyLight).toFixed(2);

    el.selDisplay.value = s.displayMode;
    if (el.selLanguage) { el.selLanguage.value = s.language || 'pt'; }
    el.chkGrid.checked = !!s.showGrid;
    el.chkSnap.checked = !!s.snapEnabled;
    el.inpSnap.value = s.snapStep;
    var moveInterval = Store.getMoveInterval();
    if (el.inpMoveInterval) { el.inpMoveInterval.value = moveInterval; }
    if (el.outMoveInterval) { el.outMoveInterval.textContent = moveInterval; }

    var solid = Store.getSelected();
    el.inpMeshSelected.value = solid ? solid.color : s.meshColor;

    syncTool();
  }

  /* ------------------------------------------------------------------ */
  /* Feedback                                                           */
  /* ------------------------------------------------------------------ */

  function setStatus(message, isError) {
    if (!el.statusMsg) { return; }
    el.statusMsg.textContent = message;
    el.statusMsg.classList.toggle('err', !!isError);
  }

  var toastTimer = null;

  function toast(message) {
    if (!el.toast) { return; }
    el.toast.textContent = message;
    el.toast.classList.add('show');
    if (toastTimer) { clearTimeout(toastTimer); }
    toastTimer = setTimeout(function () {
      el.toast.classList.remove('show');
      toastTimer = null;
    }, 2200);
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(value) {
    return String(value).replace(/[^#0-9a-zA-Z(),.%\s-]/g, '');
  }

  /* ------------------------------------------------------------------ */
  /* API pública                                                        */
  /* ------------------------------------------------------------------ */

  UI.refresh = function () {
    syncControls();
    renderShapes();
    renderList();
    syncSelected();
    syncStats();
    syncHistory();
    syncLights();
    syncCameras();
  };

  UI.setStatus = setStatus;
  UI.toast = toast;
  UI.setAccordion = setAccordion;

  // controle dos painéis (menu/flutuantes e seções Luzes/Câmeras da sidebar)
  UI.openColors = openColorsPanel;
  UI.closeColors = closeColorsPanel;
  UI.openMaterials = openMaterialsPanel;
  UI.closeMaterials = closeMaterialsPanel;
  UI.openLights = openLightsPanel;
  UI.closeLights = closeLightsPanel;
  UI.openCameras = openCamerasPanel;
  UI.closeCameras = closeCamerasPanel;
  UI.openModelImport = openModelImport;
  UI.open3MFImport = open3MFImport;
  UI.toggleMenu = function () {
    if (el.menuDropdown.hidden) { openMenu(); } else { closeMenu(); }
  };

  Dweb.UI = UI;

})(window);

