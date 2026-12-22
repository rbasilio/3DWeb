/* =====================================================================
 * 3Dweb — versão
 * Fonte única da versão exibida (splash de abertura e menu "Sobre") e
 * espelhada em package.json. Regra do projeto: a cada novo deploy a
 * versão sobe 0.1 (0.6 -> 0.7 -> 0.8 ...), nos dois lugares.
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  Dweb.VERSION = '2.1';
})(window);
