/* =====================================================================
 * 3Dweb — Materials (catálogo de materiais foscos)
 * Materiais prontos (cor + acabamento fosco) que podem ser atribuídos a
 * cada sólido no painel de propriedades.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var Materials = {};

  /** Acabamento fosco: brilho baixo e especular quase nulo. */
  var MATTE = { shininess: 4, specular: '#0c0e11' };

  function matte(id, name, color) {
    return {
      id: id,
      name: name,
      color: color,
      shininess: MATTE.shininess,
      specular: MATTE.specular
    };
  }

  /**
   * Catálogo na ordem exibida na paleta do painel de propriedades.
   * Cores suaves (foscas): sem reflexos fortes, próprias para leitura
   * de volume sem parecer plástico brilhante.
   */
  Materials.LIST = [
    matte('blue', 'Azul', '#3f6f9e'),
    matte('yellow', 'Amarelo', '#c9a227'),
    matte('green', 'Verde', '#47875c'),
    matte('red', 'Vermelho', '#b04a42'),
    matte('white', 'Branco', '#dfe3e8'),
    matte('gray', 'Cinza', '#b7c2d2'),
    matte('black', 'Preto', '#23262b')
  ];

  /** Id usado quando a cor não corresponde a nenhum material do catálogo. */
  Materials.CUSTOM_ID = 'custom';

  /** Acabamento das cores personalizadas (compatível com o histórico). */
  Materials.CUSTOM_FINISH = { shininess: 24, specular: '#1f2429' };

  /**
   * Busca um material pelo id.
   * @param {string} id
   * @returns {Object|null}
   */
  Materials.get = function (id) {
    var key = String(id || '').toLowerCase();
    if (!key) { return null; }
    for (var i = 0; i < Materials.LIST.length; i++) {
      if (Materials.LIST[i].id === key) { return Materials.LIST[i]; }
    }
    return null;
  };

  /**
   * @param {string} id
   * @returns {boolean} true se o material existe no catálogo
   */
  Materials.has = function (id) {
    return !!Materials.get(id);
  };

  /**
   * Material cuja cor é exatamente a informada (hex, sem diferenciar caixa).
   * @param {string} color
   * @returns {Object|null}
   */
  Materials.findByColor = function (color) {
    var key = String(color || '').toLowerCase();
    if (!key) { return null; }
    for (var i = 0; i < Materials.LIST.length; i++) {
      if (Materials.LIST[i].color.toLowerCase() === key) { return Materials.LIST[i]; }
    }
    return null;
  };

  /**
   * Id do material correspondente à cor (ou `custom` se não houver).
   * @param {string} color
   * @returns {string}
   */
  Materials.idForColor = function (color) {
    var material = Materials.findByColor(color);
    return material ? material.id : Materials.CUSTOM_ID;
  };

  /**
   * Nome de exibição do material; cores fora do catálogo viram
   * "Personalizado".
   * @param {string} id
   * @returns {string}
   */
  Materials.nameOf = function (id) {
    var material = Materials.get(id);
    return material ? material.name : 'Personalizado';
  };

  /**
   * Acabamento (shininess/specular) do material; para `custom` ou id
   * desconhecido devolve o acabamento das cores personalizadas.
   * @param {string} id
   * @returns {{shininess:number, specular:string}}
   */
  Materials.finishOf = function (id) {
    return Materials.get(id) || Materials.CUSTOM_FINISH;
  };

  Dweb.Materials = Materials;

})(window);
