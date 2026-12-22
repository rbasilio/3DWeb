/* =====================================================================
 * 3Dweb — Módulo 2D (desenho de perfil + extrusão)
 * Overlay com canvas 2D sobre as vistas 3D, aberto pelo menu principal.
 * Ferramentas: reta, quadrado, círculo, arco, mover forma, mover vértice e
 * apagar segmento.
 * `Draw2D.extrude()` converte o desenho em um BufferGeometry 3D
 * (extrusão ao longo de +Y, apoiada no plano da grade).
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var Store = Dweb.Store;
  var I18N = Dweb.I18N;

  var Draw2D = {};

  /** Lados do polígono que aproxima o círculo. */
  var CIRCLE_SEGMENTS = 32;
  /** Configurações padrão de extrusão (unidades de mundo). */
  var DEFAULT_HEIGHT = 10;
  var DEFAULT_THICKNESS = 1;
  /** Tolerâncias de seleção no canvas (pixels de tela). */
  var VERTEX_HIT_PX = 10;
  var SEGMENT_HIT_PX = 9;
  /** Raio (px) do ímã de união ao soltar um vértice arrastado. */
  var MERGE_HIT_PX = 8;
  /** Distância máxima (unidades de mundo) para considerar dois vértices unidos. */
  var MERGE_TOLERANCE = 0.35;
  /** Trecho do mundo visível no canvas (ajusta a escala do desenho). */
  var WORLD_SPAN_X = 110;
  var WORLD_SPAN_Y = 70;
  /** Raio mínimo (unidades de mundo) e abertura mínima (radianos) do arco. */
  var ARC_MIN_RADIUS = 0.5;
  var ARC_MIN_SWEEP = 0.05;
  /** Passos usados para desenhar a prévia tracejada do arco. */
  var ARC_PREVIEW_SEGMENTS = 48;

  var TOOL_HINTS = {
    line: 'Reta: clique e arraste (ou clique duas vezes) para criar um segmento.',
    square: 'Quadrado: arraste a partir de um canto.',
    circle: 'Círculo: arraste a partir do centro até o raio.',
    arc: 'Arco: arraste do centro até o início do arco e clique no fim (ou clique no centro, no início e no fim).',
    move: 'Mover forma: arraste qualquer parte da forma para deslocá-la inteira.',
    vertex: 'Mover vértice: arraste um vértice para mudar sua posição; solte sobre outro para unir os dois.',
    erase: 'Apagar segmento: clique sobre o segmento que deseja remover.'
  };

  var TOOL_LABELS = {
    line: 'Reta',
    square: 'Quadrado',
    circle: 'Círculo',
    arc: 'Arco',
    move: 'Mover forma',
    vertex: 'Mover vértice',
    erase: 'Apagar segmento'
  };

  var app = null;
  var el = {};
  var open = false;
  var tool = 'line';

  /** Câmera do canvas 2D: pixels por unidade + origem (mundo 0,0) em px. */
  var view = { scale: 10, originX: 0, originY: 0, width: 0, height: 0 };

  /** Modelo: vértices compartilhados + segmentos ligando dois vértices. */
  var sketch = { vertices: [], segments: [] };
  var seqVertex = 0;
  var seqSegment = 0;

  var drag = null;             // arraste em andamento (ver onPointerDown)
  var pendingLineStart = null; // início pendente do modo clique-clique da reta
  var arcDraft = null;         // arco em construção: { center, start, radius, startAngle, lastAngle, sweep }
  var hoverVertexId = null;
  var hoverSegmentId = null;
  var hoverShapeIds = [];      // vértices da forma sob o cursor na ferramenta move
  var movingVertexId = null;
  var mergeTargetId = null;    // vértice que receberá o arrastado ao soltar
  var mouseWorld = null;       // última posição do cursor (mundo, com snap)

  function $(id) { return document.getElementById(id); }

  function isFiniteNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  /* ------------------------------------------------------------------ */
  /* Modelo do desenho                                                  */
  /* ------------------------------------------------------------------ */

  function vertexById(id) {
    for (var i = 0; i < sketch.vertices.length; i++) {
      if (sketch.vertices[i].id === id) { return sketch.vertices[i]; }
    }
    return null;
  }

  function segmentById(id) {
    for (var i = 0; i < sketch.segments.length; i++) {
      if (sketch.segments[i].id === id) { return sketch.segments[i]; }
    }
    return null;
  }

  function addVertexRaw(x, y) {
    var vertex = { id: 'v' + (++seqVertex), x: x, y: y };
    sketch.vertices.push(vertex);
    return vertex;
  }

  /** Tolerância de união ao arrastar: 0,35 unidade ou o ímã de tela. */
  function mergeTolerance() {
    var tol = MERGE_TOLERANCE;
    if (view.scale > 0) { tol = Math.max(tol, MERGE_HIT_PX / view.scale); }
    return tol;
  }

  /** Vértice mais próximo de (x, y) dentro de `tolerance` (ignora `excludeId`). */
  function findNearVertex(x, y, tolerance, excludeId) {
    var tol = isFiniteNumber(tolerance) ? tolerance : MERGE_TOLERANCE;
    var tol2 = tol * tol;
    var best = null;
    var bestD2 = tol2;
    for (var i = 0; i < sketch.vertices.length; i++) {
      var v = sketch.vertices[i];
      if (excludeId && v.id === excludeId) { continue; }
      var dx = v.x - x;
      var dy = v.y - y;
      var d2 = dx * dx + dy * dy;
      if (d2 <= bestD2) { bestD2 = d2; best = v; }
    }
    return best;
  }

  /**
   * Une dois vértices: `sourceId` é absorvido por `targetId` (os segmentos que
   * tocavam o vértice absorvido passam a tocar o que permanece). Segmentos
   * que viram laço (a === b) ou duplicados são descartados e vértices órfãos
   * são podados.
   */
  function mergeVertices(targetId, sourceId) {
    if (!targetId || !sourceId || targetId === sourceId) { return false; }
    var target = vertexById(targetId);
    var source = vertexById(sourceId);
    if (!target || !source) { return false; }

    sketch.segments.forEach(function (s) {
      if (s.a === sourceId) { s.a = targetId; }
      if (s.b === sourceId) { s.b = targetId; }
    });

    var seen = {};
    sketch.segments = sketch.segments.filter(function (s) {
      if (s.a === s.b) { return false; }
      var key = s.a < s.b ? s.a + '|' + s.b : s.b + '|' + s.a;
      if (seen[key]) { return false; }
      seen[key] = true;
      return true;
    });

    sketch.vertices = sketch.vertices.filter(function (v) { return v.id !== sourceId; });
    pruneVertices();
    if (hoverVertexId === sourceId) { hoverVertexId = targetId; }
    if (movingVertexId === sourceId) { movingVertexId = targetId; }
    if (mergeTargetId === sourceId) { mergeTargetId = targetId; }
    return true;
  }

  /**
   * Ids dos vértices da forma (componente conexa por segmentos) que contém
   * `vertexId`. Contornos fechados, arcos, retas e formas unidas por um vértice
   * compartilhado são tratados como uma forma só.
   */
  function shapeVertexIds(vertexId) {
    if (!vertexId || !vertexById(vertexId)) { return []; }
    var adj = {};
    sketch.segments.forEach(function (s) {
      if (!adj[s.a]) { adj[s.a] = []; }
      if (!adj[s.b]) { adj[s.b] = []; }
      adj[s.a].push(s.b);
      adj[s.b].push(s.a);
    });
    var seen = {};
    var queue = [vertexId];
    var ids = [];
    seen[vertexId] = true;
    while (queue.length) {
      var id = queue.shift();
      ids.push(id);
      (adj[id] || []).forEach(function (other) {
        if (!seen[other] && vertexById(other)) {
          seen[other] = true;
          queue.push(other);
        }
      });
    }
    return ids;
  }

  /**
   * Une cada vértice de `ids` que tenha ficado sobre um vértice de fora do
   * conjunto (distância até `tolerance`, padrão MERGE_TOLERANCE). Devolve
   * quantos vértices foram absorvidos pelos vizinhos.
   */
  function weldIntoNeighbors(ids, tolerance) {
    if (!ids || !ids.length) { return 0; }
    var tol = isFiniteNumber(tolerance) ? tolerance : MERGE_TOLERANCE;
    var tol2 = tol * tol;
    var inSet = {};
    ids.forEach(function (id) { inSet[id] = true; });
    var merged = 0;
    ids.forEach(function (id) {
      var v = vertexById(id);
      if (!v) { return; }
      var best = null;
      var bestD2 = tol2;
      sketch.vertices.forEach(function (other) {
        if (other.id === id || inSet[other.id]) { return; }
        var dx = other.x - v.x;
        var dy = other.y - v.y;
        var d2 = dx * dx + dy * dy;
        if (d2 <= bestD2) { bestD2 = d2; best = other; }
      });
      if (best && mergeVertices(best.id, id)) { merged++; }
    });
    return merged;
  }

  /** Reaproveita um vértice próximo (para fechar contornos com retas). */
  function findOrCreateVertex(x, y) {
    return findNearVertex(x, y, MERGE_TOLERANCE) || addVertexRaw(x, y);
  }

  /**
   * Vértices de um polígono novo: cada ponto reaproveita um vértice que já
   * existia antes (une o polígono ao desenho), mas os vértices criados agora
   * não se unem entre si — senão um polígono pequeno colapsaria sozinho.
   */
  function polygonVertices(points) {
    var prior = sketch.vertices.slice();
    return points.map(function (p) {
      var near = findNearVertex(p.x, p.y, MERGE_TOLERANCE);
      if (near && prior.indexOf(near) >= 0) { return near; }
      return addVertexRaw(p.x, p.y);
    });
  }

  /** Pontos de um arco em coordenadas de mundo (`steps` passos). */
  function arcPoints(cx, cy, radius, startAngle, sweep, steps) {
    var n = Math.max(1, Math.round(steps));
    var pts = [];
    for (var i = 0; i <= n; i++) {
      var angle = startAngle + sweep * (i / n);
      pts.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
    }
    return pts;
  }

  /** Diferença angular assinada em (-π, π] entre dois ângulos. */
  function angleDelta(from, to) {
    var d = to - from;
    while (d > Math.PI) { d -= Math.PI * 2; }
    while (d <= -Math.PI) { d += Math.PI * 2; }
    return d;
  }

  function addSegmentRefs(aId, bId) {
    if (!aId || !bId || aId === bId) { return null; }
    for (var i = 0; i < sketch.segments.length; i++) {
      var s = sketch.segments[i];
      if ((s.a === aId && s.b === bId) || (s.a === bId && s.b === aId)) { return null; }
    }
    var segment = { id: 's' + (++seqSegment), a: aId, b: bId };
    sketch.segments.push(segment);
    return segment;
  }

  /** Remove vértices que ficaram sem nenhum segmento. */
  function pruneVertices() {
    var used = {};
    sketch.segments.forEach(function (s) { used[s.a] = true; used[s.b] = true; });
    sketch.vertices = sketch.vertices.filter(function (v) { return !!used[v.id]; });
  }

  /** Cria um polígono fechado (vértices próprios + segmentos em ciclo). */
  function createPolygon(points) {
    var vertices = polygonVertices(points);
    var segments = [];
    for (var i = 0; i < vertices.length; i++) {
      var seg = addSegmentRefs(vertices[i].id, vertices[(i + 1) % vertices.length].id);
      if (seg) { segments.push(seg); }
    }
    notifyChanged();
    return { vertices: vertices, segments: segments };
  }

  function notifyChanged() {
    updateInfo();
    draw();
  }

  /**
   * Cria uma reta (dois vértices + um segmento). Endpoints próximos de um
   * vértice existente são unidos a ele (fecha contornos desenhados com retas).
   * @returns {{id:string, a:string, b:string}|null}
   */
  Draw2D.line = function (x1, y1, x2, y2) {
    x1 = Number(x1); y1 = Number(y1); x2 = Number(x2); y2 = Number(y2);
    if (!isFiniteNumber(x1) || !isFiniteNumber(y1) || !isFiniteNumber(x2) || !isFiniteNumber(y2)) {
      return null;
    }
    if (Math.abs(x1 - x2) < 1e-9 && Math.abs(y1 - y2) < 1e-9) { return null; }
    var a = findOrCreateVertex(x1, y1);
    var b = findOrCreateVertex(x2, y2);
    var segment = addSegmentRefs(a.id, b.id);
    if (!segment) { pruneVertices(); return null; }
    notifyChanged();
    return segment;
  };

  /**
   * Cria um quadrado fechado centrado em (cx, cy) com lado `size`.
   * @returns {{vertices:Array, segments:Array}}
   */
  Draw2D.square = function (cx, cy, size) {
    cx = Number(cx); cy = Number(cy); size = Number(size);
    if (!isFiniteNumber(cx) || !isFiniteNumber(cy) || !isFiniteNumber(size) || size <= 0) {
      return { vertices: [], segments: [] };
    }
    var h = size / 2;
    return createPolygon([
      { x: cx - h, y: cy - h },
      { x: cx + h, y: cy - h },
      { x: cx + h, y: cy + h },
      { x: cx - h, y: cy + h }
    ]);
  };

  /**
   * Cria um círculo fechado aproximado por um polígono de N lados.
   * @returns {{vertices:Array, segments:Array}|null}
   */
  Draw2D.circle = function (cx, cy, radius, sides) {
    cx = Number(cx); cy = Number(cy); radius = Number(radius);
    if (!isFiniteNumber(cx) || !isFiniteNumber(cy) || !isFiniteNumber(radius) || radius <= 0) {
      return null;
    }
    var n = Math.round(Number(sides) || CIRCLE_SEGMENTS);
    if (!isFiniteNumber(n) || n < 3) { n = CIRCLE_SEGMENTS; }
    var points = [];
    for (var i = 0; i < n; i++) {
      var angle = (i / n) * Math.PI * 2;
      points.push({
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius
      });
    }
    return createPolygon(points);
  };

  /**
   * Cria um arco (parte de círculo) de `startAngle` até `endAngle` em
   * radianos (sentido de `atan2` nas coordenadas do plano). O arco é aberto;
   * o número de segmentos é proporcional à abertura (CIRCLE_SEGMENTS em 2π)
   * ou pode ser informado em `segments`. As pontas que caem sobre vértices já
   * existentes são unidas a eles; se a abertura for 2π o arco vira um
   * contorno fechado.
   * @returns {{vertices:Array, segments:Array}|null}
   */
  Draw2D.arc = function (cx, cy, radius, startAngle, endAngle, segments) {
    cx = Number(cx); cy = Number(cy); radius = Number(radius);
    startAngle = Number(startAngle); endAngle = Number(endAngle);
    if (!isFiniteNumber(cx) || !isFiniteNumber(cy) || !isFiniteNumber(radius) || radius <= 0 ||
        !isFiniteNumber(startAngle) || !isFiniteNumber(endAngle)) {
      return null;
    }
    var twoPi = Math.PI * 2;
    var sweep = endAngle - startAngle;
    if (!isFiniteNumber(sweep) || Math.abs(sweep) < 1e-6) { return null; }
    if (sweep > twoPi) { sweep = twoPi; }
    if (sweep < -twoPi) { sweep = -twoPi; }
    var full = Math.abs(sweep) >= twoPi - 1e-6;
    var steps = Math.round(Number(segments));
    if (!isFiniteNumber(steps) || steps < 1) {
      steps = Math.max(2, Math.round(CIRCLE_SEGMENTS * Math.abs(sweep) / twoPi));
    }
    var count = full ? steps : steps + 1;
    var points = [];
    for (var i = 0; i < count; i++) {
      var angle = startAngle + sweep * (i / steps);
      points.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
    }
    var prior = sketch.vertices.slice();
    var vertices = points.map(function (p, index) {
      // só as pontas do arco aberto podem se unir a vértices já existentes
      if (prior.length && (index === 0 || (!full && index === points.length - 1))) {
        var near = findNearVertex(p.x, p.y, MERGE_TOLERANCE);
        if (near && prior.indexOf(near) >= 0) { return near; }
      }
      return addVertexRaw(p.x, p.y);
    });
    var created = [];
    var links = full ? vertices.length : vertices.length - 1;
    for (var k = 0; k < links; k++) {
      var seg = addSegmentRefs(vertices[k].id, vertices[(k + 1) % vertices.length].id);
      if (seg) { created.push(seg); }
    }
    if (!created.length) { pruneVertices(); return null; }
    notifyChanged();
    return { vertices: vertices, segments: created };
  };

  /** Apaga um segmento pelo id; remove vértices órfãos. */
  Draw2D.deleteSegment = function (segmentId) {
    for (var i = 0; i < sketch.segments.length; i++) {
      if (sketch.segments[i].id === segmentId) {
        sketch.segments.splice(i, 1);
        pruneVertices();
        notifyChanged();
        return true;
      }
    }
    return false;
  };

  /** Apaga um vértice e todos os segmentos ligados a ele. */
  Draw2D.deleteVertex = function (vertexId) {
    if (!vertexById(vertexId)) { return false; }
    sketch.segments = sketch.segments.filter(function (s) {
      return s.a !== vertexId && s.b !== vertexId;
    });
    sketch.vertices = sketch.vertices.filter(function (v) { return v.id !== vertexId; });
    notifyChanged();
    return true;
  };

  /**
   * Move um vértice para (x, y) e o une a outro vértice que esteja a até
   * `tolerance` do destino (o vértice vizinho permanece e absorve o movido).
   * Devolve o vértice sobrevivente.
   */
  function moveVertexTo(vertex, x, y, tolerance) {
    vertex.x = x;
    vertex.y = y;
    var tol = isFiniteNumber(tolerance) ? tolerance : MERGE_TOLERANCE;
    var near = findNearVertex(x, y, tol, vertex.id);
    if (near) {
      mergeVertices(near.id, vertex.id);
      return near;
    }
    return vertex;
  }

  /** Move um vértice para a posição (x, y) no plano 2D (une se sobreposto). */
  Draw2D.moveVertex = function (vertexId, x, y) {
    x = Number(x); y = Number(y);
    if (!isFiniteNumber(x) || !isFiniteNumber(y)) { return null; }
    var vertex = vertexById(vertexId);
    if (!vertex) { return null; }
    var result = moveVertexTo(vertex, x, y);
    notifyChanged();
    return result;
  };

  /**
   * Une todos os vértices que estejam a até `tolerance` uns dos outros
   * (padrão MERGE_TOLERANCE): o vértice mais antigo permanece na posição e
   * absorve os demais. Devolve a quantidade de vértices absorvidos.
   */
  Draw2D.weld = function (tolerance) {
    var tol = Number(tolerance);
    if (!isFiniteNumber(tol) || tol <= 0) { tol = MERGE_TOLERANCE; }
    var tol2 = tol * tol;
    var removed = 0;
    var changed = true;
    while (changed) {
      changed = false;
      for (var i = 0; i < sketch.vertices.length && !changed; i++) {
        var a = sketch.vertices[i];
        for (var j = i + 1; j < sketch.vertices.length; j++) {
          var b = sketch.vertices[j];
          var dx = a.x - b.x;
          var dy = a.y - b.y;
          if (dx * dx + dy * dy <= tol2) {
            mergeVertices(a.id, b.id);
            removed++;
            changed = true;
            break;
          }
        }
      }
    }
    if (removed) { notifyChanged(); }
    return removed;
  };

  /**
   * Move a forma inteira (componente conexa por segmentos) que contém
   * `vertexId` em (dx, dy). Vértices que ficarem a até MERGE_TOLERANCE de um
   * vértice de outra forma são unidos a ele. Devolve
   * `{ moved, merged, vertices }` (ou null quando o vértice/deslocamento é
   * inválido).
   */
  Draw2D.moveShape = function (vertexId, dx, dy) {
    dx = Number(dx); dy = Number(dy);
    if (!isFiniteNumber(dx) || !isFiniteNumber(dy)) { return null; }
    var ids = shapeVertexIds(vertexId);
    if (!ids.length) { return null; }
    ids.forEach(function (id) {
      var v = vertexById(id);
      if (v) { v.x += dx; v.y += dy; }
    });
    var merged = weldIntoNeighbors(ids, MERGE_TOLERANCE);
    notifyChanged();
    return {
      moved: ids.length,
      merged: merged,
      vertices: ids.map(vertexById).filter(function (v) { return !!v; })
    };
  };

  /** Limpa todo o desenho. */
  Draw2D.clear = function () {
    sketch.vertices = [];
    sketch.segments = [];
    drag = null;
    pendingLineStart = null;
    arcDraft = null;
    hoverVertexId = null;
    hoverSegmentId = null;
    hoverShapeIds = [];
    movingVertexId = null;
    mergeTargetId = null;
    notifyChanged();
    return true;
  };

  /** Cópia do desenho atual (para inspeção/testes). */
  Draw2D.getSketch = function () {
    return {
      vertices: sketch.vertices.map(function (v) { return { id: v.id, x: v.x, y: v.y }; }),
      segments: sketch.segments.map(function (s) { return { id: s.id, a: s.a, b: s.b }; })
    };
  };

  /** Cópia da câmera do canvas (escala/origem em pixels CSS). */
  Draw2D.getView = function () {
    return {
      scale: view.scale,
      originX: view.originX,
      originY: view.originY,
      width: view.width,
      height: view.height
    };
  };

  /* ------------------------------------------------------------------ */
  /* Análise dos contornos                                              */
  /* ------------------------------------------------------------------ */

  /**
   * Separa o desenho em contornos fechados (componentes em que todos os
   * vértices têm grau 2 e há pelo menos 3 vértices) e segmentos abertos.
   * @returns {{loops: Array<Array<{x:number,y:number}>>, openSegments: Array}}
   */
  function analyzeSketch() {
    var vmap = {};
    var adj = {};
    sketch.vertices.forEach(function (v) { vmap[v.id] = v; adj[v.id] = []; });
    var segs = sketch.segments.filter(function (s) {
      return s.a !== s.b && vmap[s.a] && vmap[s.b];
    });
    segs.forEach(function (s) {
      adj[s.a].push({ seg: s, other: s.b });
      adj[s.b].push({ seg: s, other: s.a });
    });

    var visited = {};
    var loops = [];
    var loopSegIds = {};

    sketch.vertices.forEach(function (start) {
      if (visited[start.id] || !adj[start.id].length) { return; }
      // componente conexa a partir de `start`
      var comp = [];
      var stack = [start.id];
      visited[start.id] = true;
      while (stack.length) {
        var id = stack.pop();
        comp.push(id);
        adj[id].forEach(function (edge) {
          if (!visited[edge.other]) {
            visited[edge.other] = true;
            stack.push(edge.other);
          }
        });
      }
      var isCycle = comp.every(function (vid) { return adj[vid].length === 2; });
      if (!isCycle || comp.length < 3) { return; }
      // percorre o ciclo na ordem para montar o polígono
      var ordered = [];
      var startId = comp[0];
      var prev = null;
      var cur = startId;
      while (ordered.length <= comp.length) {
        ordered.push(vmap[cur]);
        var edges = adj[cur];
        var next = edges[0].other === prev ? edges[1] : edges[0];
        prev = cur;
        cur = next.other;
        if (cur === startId) { break; }
      }
      if (cur !== startId || ordered.length !== comp.length) { return; }
      loops.push(ordered);
      var inComp = {};
      comp.forEach(function (vid) { inComp[vid] = true; });
      segs.forEach(function (s) {
        if (inComp[s.a] && inComp[s.b]) { loopSegIds[s.id] = true; }
      });
    });

    var openSegments = segs
      .filter(function (s) { return !loopSegIds[s.id]; })
      .map(function (s) { return { a: vmap[s.a], b: vmap[s.b] }; });

    return { loops: loops, openSegments: openSegments };
  }

  /* ------------------------------------------------------------------ */
  /* Geometria de extrusão                                              */
  /* ------------------------------------------------------------------ */

  /** Área assinada do polígono (positiva = anti-horário em u,v). */
  function polygonSignedArea(points) {
    var sum = 0;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      var q = points[(i + 1) % points.length];
      sum += p.x * q.y - q.x * p.y;
    }
    return sum / 2;
  }

  function pointInTriangle(px, py, a, b, c) {
    var eps = 1e-9;
    var ab = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    var bc = (c.x - b.x) * (py - b.y) - (c.y - b.y) * (px - b.x);
    var ca = (a.x - c.x) * (py - c.y) - (a.y - c.y) * (px - c.x);
    var hasNeg = ab < -eps || bc < -eps || ca < -eps;
    var hasPos = ab > eps || bc > eps || ca > eps;
    return !(hasNeg && hasPos);
  }

  /** Triangulação por ear clipping; devolve triplas de índices em CCW. */
  function triangulate(points) {
    var n = points.length;
    if (n < 3) { return []; }
    var idx = [];
    for (var i = 0; i < n; i++) { idx.push(i); }
    if (polygonSignedArea(points) < 0) { idx.reverse(); }
    var tris = [];
    var guard = 0;
    while (idx.length > 3 && guard < n * n + 100) {
      guard++;
      var found = false;
      for (var k = 0; k < idx.length; k++) {
        var i0 = idx[(k - 1 + idx.length) % idx.length];
        var i1 = idx[k];
        var i2 = idx[(k + 1) % idx.length];
        var a = points[i0];
        var b = points[i1];
        var c = points[i2];
        var cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if (cross <= 1e-12) { continue; }
        var ear = true;
        for (var m = 0; m < idx.length; m++) {
          var pi = idx[m];
          if (pi === i0 || pi === i1 || pi === i2) { continue; }
          var p = points[pi];
          if (pointInTriangle(p.x, p.y, a, b, c)) { ear = false; break; }
        }
        if (!ear) { continue; }
        tris.push([i0, i1, i2]);
        idx.splice(k, 1);
        found = true;
        break;
      }
      if (!found) { break; }
    }
    if (idx.length === 3) { tris.push([idx[0], idx[1], idx[2]]); }
    return tris;
  }

  function createMeshBuilder() {
    return { positions: [], normals: [] };
  }

  /** Empilha um triângulo com normal plana (ignora triângulos degenerados). */
  function pushTriangle(out, a, b, c) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy;
    var ny = uz * vx - ux * vz;
    var nz = ux * vy - uy * vx;
    var len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len < 1e-12) { return; }
    nx /= len; ny /= len; nz /= len;
    out.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    out.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  }

  /** Limpa vértices consecutivos repetidos e o fechamento duplicado. */
  function cleanLoop(points) {
    var pts = [];
    points.forEach(function (p) {
      var last = pts[pts.length - 1];
      if (!last || Math.abs(last.x - p.x) > 1e-9 || Math.abs(last.y - p.y) > 1e-9) {
        pts.push({ x: p.x, y: p.y });
      }
    });
    if (pts.length > 1) {
      var first = pts[0];
      var last = pts[pts.length - 1];
      if (Math.abs(first.x - last.x) <= 1e-9 && Math.abs(first.y - last.y) <= 1e-9) {
        pts.pop();
      }
    }
    return pts;
  }

  /**
   * Extruda um polígono (u,v) no plano XZ entre y=0 e y=height.
   * A normal inferior aponta para -Y e a superior para +Y.
   */
  function addExtrudedPolygon(out, points, height) {
    var pts = cleanLoop(points);
    if (pts.length < 3) { return false; }
    var area = polygonSignedArea(pts);
    if (Math.abs(area) < 1e-9) { return false; }
    if (area < 0) { pts.reverse(); }
    var tris = triangulate(pts);
    if (!tris.length) { return false; }
    var P = function (i, y) { return [pts[i].x, y, pts[i].y]; };
    tris.forEach(function (t) {
      // tampa inferior (y=0, normal -Y)
      pushTriangle(out, P(t[0], 0), P(t[1], 0), P(t[2], 0));
      // tampa superior (y=height, normal +Y)
      pushTriangle(out, P(t[0], height), P(t[2], height), P(t[1], height));
    });
    for (var i = 0; i < pts.length; i++) {
      var j = (i + 1) % pts.length;
      var a0 = P(i, 0), b0 = P(j, 0);
      var a1 = P(i, height), b1 = P(j, height);
      pushTriangle(out, a0, a1, b1);
      pushTriangle(out, a0, b1, b0);
    }
    return true;
  }

  /** Extruda um retângulo em torno de um segmento aberto (parede fina). */
  function addSegmentWall(out, a, b, height, thickness) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1e-9) { return false; }
    var half = thickness / 2;
    var nx = (-dy / len) * half;
    var ny = (dx / len) * half;
    return addExtrudedPolygon(out, [
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
      { x: b.x - nx, y: b.y - ny },
      { x: a.x - nx, y: a.y - ny }
    ], height);
  }

  /**
   * Extruda o desenho 2D ao longo de +Y.
   * Contornos fechados viram prismas; segmentos abertos viram paredes finas
   * com a espessura informada. As coordenadas (u,v) do canvas viram (x,z).
   * @param {{height?:number, thickness?:number}} [options]
   * @returns {THREE.BufferGeometry|null} null quando não há o que extrudar
   */
  Draw2D.extrude = function (options) {
    options = options || {};
    var height = Number(options.height);
    if (!isFiniteNumber(height) || height <= 0) { height = DEFAULT_HEIGHT; }
    var thickness = Number(options.thickness);
    if (!isFiniteNumber(thickness) || thickness <= 0) { thickness = DEFAULT_THICKNESS; }

    var analysis = analyzeSketch();
    var out = createMeshBuilder();
    var closedCount = 0;
    var wallCount = 0;
    analysis.loops.forEach(function (loop) {
      if (addExtrudedPolygon(out, loop, height)) { closedCount++; }
    });
    analysis.openSegments.forEach(function (seg) {
      if (addSegmentWall(out, seg.a, seg.b, height, thickness)) { wallCount++; }
    });
    if (!out.positions.length) { return null; }

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(out.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(out.normals, 3));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.userData = {
      kind: 'extrusion',
      source: 'draw2d',
      height: height,
      thickness: thickness,
      loops: closedCount,
      openSegments: wallCount
    };
    return geometry;
  };

  /* ------------------------------------------------------------------ */
  /* Canvas: câmera, snap e desenho                                     */
  /* ------------------------------------------------------------------ */

  function worldToScreen(p) {
    return {
      x: view.originX + p.x * view.scale,
      y: view.originY + p.y * view.scale
    };
  }

  function screenToWorld(px, py) {
    return {
      x: (px - view.originX) / view.scale,
      y: (py - view.originY) / view.scale
    };
  }

  /** Aplica o snap global (grade) do Store aos dois eixos do plano 2D. */
  function snapPoint(x, y) {
    if (Store && Store.snapValue) {
      return { x: Store.snapValue(x), y: Store.snapValue(y) };
    }
    return { x: x, y: y };
  }

  function snapRadius(radius) {
    var step = Store && Store.settings ? Number(Store.settings.snapStep) : 0;
    var enabled = Store && Store.settings ? Store.settings.snapEnabled : false;
    if (!enabled || !isFiniteNumber(step) || step <= 0) { return radius; }
    return Math.round(radius / step) * step;
  }

  function resizeCanvas() {
    if (!el.canvas) { return; }
    var rect = el.canvas.getBoundingClientRect();
    var width = Math.max(1, Math.round(rect.width));
    var height = Math.max(1, Math.round(rect.height));
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    el.canvas.width = Math.round(width * dpr);
    el.canvas.height = Math.round(height * dpr);
    view.width = width;
    view.height = height;
    view.scale = Math.max(3, Math.min(width / WORLD_SPAN_X, height / WORLD_SPAN_Y));
    view.originX = width / 2;
    view.originY = height / 2;
  }

  function drawGrid(ctx) {
    var w = view.width;
    var h = view.height;
    var min = screenToWorld(0, 0);
    var max = screenToWorld(w, h);
    var x0 = Math.floor(min.x);
    var x1 = Math.ceil(max.x);
    var y0 = Math.floor(min.y);
    var y1 = Math.ceil(max.y);
    var gridColor = (Store && Store.settings && Store.settings.gridColor) || '#334155';

    ctx.lineWidth = 1;
    ctx.strokeStyle = gridColor;
    for (var x = x0; x <= x1; x++) {
      var sx = Math.round(view.originX + x * view.scale) + 0.5;
      ctx.globalAlpha = (x % 5 === 0) ? 0.5 : 0.22;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
    for (var y = y0; y <= y1; y++) {
      var sy = Math.round(view.originY + y * view.scale) + 0.5;
      ctx.globalAlpha = (y % 5 === 0) ? 0.5 : 0.22;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // eixos do plano (u horizontal, v vertical) e origem
    var ax = Math.round(view.originX) + 0.5;
    var ay = Math.round(view.originY) + 0.5;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(78, 168, 255, .55)';
    ctx.beginPath();
    ctx.moveTo(0, ay);
    ctx.lineTo(w, ay);
    ctx.moveTo(ax, 0);
    ctx.lineTo(ax, h);
    ctx.stroke();
  }

  function drawPreviewShape(ctx, points, closed) {
    if (!points || points.length < 2) { return; }
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#ffb020';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    var p0 = worldToScreen(points[0]);
    ctx.moveTo(p0.x, p0.y);
    for (var i = 1; i < points.length; i++) {
      var p = worldToScreen(points[i]);
      ctx.lineTo(p.x, p.y);
    }
    if (closed) { ctx.closePath(); }
    ctx.stroke();
    ctx.restore();
  }

  function drawPreview(ctx) {
    if (drag) {
      if (drag.tool === 'line') {
        drawPreviewShape(ctx, [drag.start, drag.current], false);
      } else if (drag.tool === 'square') {
        var corners = squareCorners(drag.start, drag.current);
        if (corners) { drawPreviewShape(ctx, corners, true); }
      } else if (drag.tool === 'circle') {
        var center = worldToScreen(drag.center);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#ffb020';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(center.x, center.y, Math.max(1, drag.radius * view.scale), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (drag.tool === 'arc') {
        var arcCenter = worldToScreen(drag.center);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#ffb020';
        ctx.lineWidth = 1.6;
        if (drag.radius > 0) {
          ctx.beginPath();
          ctx.arc(arcCenter.x, arcCenter.y, Math.max(1, drag.radius * view.scale), 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
        drawPreviewShape(ctx, [drag.center, drag.current], false);
      }
      return;
    }
    if (pendingLineStart && mouseWorld) {
      drawPreviewShape(ctx, [pendingLineStart, mouseWorld], false);
    }
    if (tool === 'arc' && arcDraft) {
      if (arcDraft.start) {
        if (Math.abs(arcDraft.sweep) > 1e-6) {
          drawPreviewShape(ctx, arcPoints(arcDraft.center.x, arcDraft.center.y,
            arcDraft.radius, arcDraft.startAngle, arcDraft.sweep, ARC_PREVIEW_SEGMENTS), false);
        }
        drawPreviewShape(ctx, [arcDraft.center, arcDraft.start], false);
      } else if (mouseWorld) {
        drawPreviewShape(ctx, [arcDraft.center, mouseWorld], false);
      }
    }
  }

  function drawSketchLayer(ctx) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    sketch.segments.forEach(function (seg) {
      var a = vertexById(seg.a);
      var b = vertexById(seg.b);
      if (!a || !b) { return; }
      var pa = worldToScreen(a);
      var pb = worldToScreen(b);
      var hot = (tool === 'erase' && seg.id === hoverSegmentId);
      var shapeHot = (tool === 'move' && hoverShapeIds.indexOf(seg.a) >= 0);
      ctx.strokeStyle = hot ? '#ff8a80' : (shapeHot ? '#ffc44d' : '#dbe6f5');
      ctx.lineWidth = (hot || shapeHot) ? 3.4 : 2;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    });

    var radiusBase = sketch.vertices.length > 24 ? 2.4 : 3.6;
    sketch.vertices.forEach(function (v) {
      var p = worldToScreen(v);
      var hot = (v.id === hoverVertexId || v.id === movingVertexId ||
        (tool === 'move' && hoverShapeIds.indexOf(v.id) >= 0));
      var target = (v.id === mergeTargetId);
      ctx.beginPath();
      ctx.arc(p.x, p.y, (hot || target) ? 5.2 : radiusBase, 0, Math.PI * 2);
      ctx.fillStyle = target ? '#7ee787' : (hot ? '#ffc44d' : '#4ea8ff');
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#0b0e13';
      ctx.stroke();
    });
  }

  function draw() {
    if (!el.canvas || !view.width || !view.height) { return; }
    var ctx = el.canvas.getContext('2d');
    if (!ctx) { return; }
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.fillStyle = '#10141b';
    ctx.fillRect(0, 0, view.width, view.height);
    drawGrid(ctx);
    drawSketchLayer(ctx);
    drawPreview(ctx);
  }

  /* ------------------------------------------------------------------ */
  /* Interação com o canvas                                             */
  /* ------------------------------------------------------------------ */

  /** Cantos do quadrado definido pelo arraste de `start` até `end`. */
  function squareCorners(start, end) {
    var dx = end.x - start.x;
    var dy = end.y - start.y;
    var side = Math.max(Math.abs(dx), Math.abs(dy));
    if (side < 0.05) { return null; }
    var sx = dx < 0 ? -1 : 1;
    var sy = dy < 0 ? -1 : 1;
    var x1 = start.x + sx * side;
    var y1 = start.y + sy * side;
    return [
      { x: start.x, y: start.y },
      { x: x1, y: start.y },
      { x: x1, y: y1 },
      { x: start.x, y: y1 }
    ];
  }

  function addLineBetween(p, q) {
    if (Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9) { return null; }
    var a = findOrCreateVertex(p.x, p.y);
    var b = findOrCreateVertex(q.x, q.y);
    var segment = addSegmentRefs(a.id, b.id);
    if (!segment) { pruneVertices(); return null; }
    notifyChanged();
    return segment;
  }

  function addSquareFromCorners(corners) {
    if (!corners) { return null; }
    var vertices = polygonVertices(corners);
    var segments = [];
    for (var i = 0; i < vertices.length; i++) {
      var seg = addSegmentRefs(vertices[i].id, vertices[(i + 1) % vertices.length].id);
      if (seg) { segments.push(seg); }
    }
    notifyChanged();
    return { vertices: vertices, segments: segments };
  }

  function eventPoint(ev) {
    var rect = el.canvas.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  function pointWorld(ev) {
    var sp = eventPoint(ev);
    var wp = screenToWorld(sp.x, sp.y);
    return snapPoint(wp.x, wp.y);
  }

  function capturePointer(ev) {
    try {
      if (el.canvas.setPointerCapture) { el.canvas.setPointerCapture(ev.pointerId); }
    } catch (err) { /* eventos sintéticos não têm captura */ }
  }

  function screenDistance(a, b) {
    return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
  }

  function nearestVertex(px, py) {
    var bestId = null;
    var bestDist = VERTEX_HIT_PX;
    sketch.vertices.forEach(function (v) {
      var p = worldToScreen(v);
      var d = screenDistance(p, { x: px, y: py });
      if (d <= bestDist) { bestDist = d; bestId = v.id; }
    });
    return bestId;
  }

  function distancePointSegment(px, py, ax, ay, bx, by) {
    var dx = bx - ax;
    var dy = by - ay;
    var len2 = dx * dx + dy * dy;
    if (len2 < 1e-12) { return Math.sqrt((px - ax) * (px - ax) + (py - ay) * (py - ay)); }
    var t = ((px - ax) * dx + (py - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.sqrt(
      (px - (ax + t * dx)) * (px - (ax + t * dx)) +
      (py - (ay + t * dy)) * (py - (ay + t * dy))
    );
  }

  function nearestSegment(px, py) {
    var bestId = null;
    var bestDist = SEGMENT_HIT_PX;
    sketch.segments.forEach(function (seg) {
      var a = vertexById(seg.a);
      var b = vertexById(seg.b);
      if (!a || !b) { return; }
      var pa = worldToScreen(a);
      var pb = worldToScreen(b);
      var d = distancePointSegment(px, py, pa.x, pa.y, pb.x, pb.y);
      if (d <= bestDist) { bestDist = d; bestId = seg.id; }
    });
    return bestId;
  }

  /** Vértice pelo qual arrastar uma forma: o vértice ou um segmento sob o ponteiro. */
  function pickShapeVertex(px, py) {
    var vertexId = nearestVertex(px, py);
    if (vertexId) { return { vertexId: vertexId, onVertex: true }; }
    var segId = nearestSegment(px, py);
    if (!segId) { return null; }
    var seg = segmentById(segId);
    return seg ? { vertexId: seg.a, onVertex: false } : null;
  }

  /** Acumula a abertura do arco conforme o ponteiro gira em torno do centro. */
  function updateArcSweep(draft, wp) {
    var angle = Math.atan2(wp.y - draft.center.y, wp.x - draft.center.x);
    var delta = angleDelta(draft.lastAngle, angle);
    draft.sweep = Math.max(-Math.PI * 2, Math.min(Math.PI * 2, draft.sweep + delta));
    draft.lastAngle = angle;
  }

  function onPointerDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) { return; }
    ev.preventDefault();
    var sp = eventPoint(ev);
    var wp = screenToWorld(sp.x, sp.y);
    var snapped = pointWorld(ev);
    mouseWorld = snapped;

    if (tool === 'line') {
      if (pendingLineStart) {
        var start = pendingLineStart;
        pendingLineStart = null;
        if (Math.abs(start.x - snapped.x) > 1e-9 || Math.abs(start.y - snapped.y) > 1e-9) {
          addLineBetween(start, snapped);
        }
        updateInfo();
        draw();
        return;
      }
      drag = { tool: 'line', start: snapped, current: snapped, startScreen: sp };
      capturePointer(ev);
      draw();
      return;
    }

    if (tool === 'square') {
      drag = { tool: 'square', start: snapped, current: snapped, startScreen: sp };
      capturePointer(ev);
      draw();
      return;
    }

    if (tool === 'circle') {
      drag = { tool: 'circle', center: snapped, radius: 0, startScreen: sp };
      capturePointer(ev);
      draw();
      return;
    }

    if (tool === 'arc') {
      if (arcDraft) {
        if (!arcDraft.start) {
          // segundo clique: define o início (raio + ângulo inicial) do arco
          var adx = snapped.x - arcDraft.center.x;
          var ady = snapped.y - arcDraft.center.y;
          var ar = Math.sqrt(adx * adx + ady * ady);
          if (ar < ARC_MIN_RADIUS) {
            setStatus('Arco: clique mais longe do centro para definir o início.', true);
            draw();
            return;
          }
          arcDraft.start = { x: snapped.x, y: snapped.y };
          arcDraft.radius = snapRadius(ar);
          arcDraft.startAngle = Math.atan2(ady, adx);
          arcDraft.lastAngle = arcDraft.startAngle;
          arcDraft.sweep = 0;
          setStatus('Arco: mova o mouse para abrir o arco e clique no fim (Esc cancela).');
          draw();
          return;
        }
        // terceiro clique: fecha o arco com a abertura acumulada
        updateArcSweep(arcDraft, wp);
        if (Math.abs(arcDraft.sweep) < ARC_MIN_SWEEP) {
          setStatus('Arco: mova o mouse em volta do centro para abrir o arco antes de clicar.', true);
          draw();
          return;
        }
        var draft = arcDraft;
        arcDraft = null;
        Draw2D.arc(draft.center.x, draft.center.y, draft.radius,
          draft.startAngle, draft.startAngle + draft.sweep);
        setStatus(TOOL_HINTS.arc);
        updateInfo();
        draw();
        return;
      }
      drag = { tool: 'arc', center: snapped, current: snapped, radius: 0, startScreen: sp };
      capturePointer(ev);
      draw();
      return;
    }

    if (tool === 'move') {
      var shapePick = pickShapeVertex(sp.x, sp.y);
      if (shapePick) {
        var shapeIds = shapeVertexIds(shapePick.vertexId);
        var shapeItems = [];
        shapeIds.forEach(function (id) {
          var sv = vertexById(id);
          if (sv) { shapeItems.push({ id: id, x: sv.x, y: sv.y }); }
        });
        var anchor = vertexById(shapePick.vertexId);
        hoverShapeIds = shapeIds;
        hoverVertexId = null;
        hoverSegmentId = null;
        mergeTargetId = null;
        drag = {
          tool: 'move',
          items: shapeItems,
          moved: false,
          origin: (shapePick.onVertex && anchor)
            ? { x: anchor.x, y: anchor.y }
            : snapped
        };
        capturePointer(ev);
      }
      draw();
      return;
    }

    if (tool === 'vertex') {
      var vertexId = nearestVertex(sp.x, sp.y);
      if (vertexId) {
        var picked = vertexById(vertexId);
        movingVertexId = vertexId;
        mergeTargetId = null;
        drag = {
          tool: 'vertex',
          vertexId: vertexId,
          moved: false,
          origin: picked ? { x: picked.x, y: picked.y } : snapped
        };
        capturePointer(ev);
      }
      draw();
      return;
    }

    if (tool === 'erase') {
      var segmentId = nearestSegment(sp.x, sp.y);
      if (segmentId) {
        Draw2D.deleteSegment(segmentId);
        hoverSegmentId = null;
        setStatus('Segmento apagado. ' + TOOL_HINTS.erase);
      }
    }
  }

  function onPointerMove(ev) {
    var sp = eventPoint(ev);
    var wp = screenToWorld(sp.x, sp.y);
    var snapped = snapPoint(wp.x, wp.y);
    mouseWorld = snapped;

    if (drag) {
      if (drag.tool === 'line' || drag.tool === 'square') {
        drag.current = snapped;
      } else if (drag.tool === 'circle') {
        drag.radius = snapRadius(Math.sqrt(
          (wp.x - drag.center.x) * (wp.x - drag.center.x) +
          (wp.y - drag.center.y) * (wp.y - drag.center.y)
        ));
      } else if (drag.tool === 'arc') {
        drag.current = snapped;
        drag.radius = snapRadius(Math.sqrt(
          (wp.x - drag.center.x) * (wp.x - drag.center.x) +
          (wp.y - drag.center.y) * (wp.y - drag.center.y)
        ));
      } else if (drag.tool === 'move') {
        var moveDx = snapped.x - drag.origin.x;
        var moveDy = snapped.y - drag.origin.y;
        if (Math.abs(moveDx) > 1e-9 || Math.abs(moveDy) > 1e-9) {
          drag.moved = true;
        }
        drag.items.forEach(function (item) {
          var itemVertex = vertexById(item.id);
          if (itemVertex) {
            itemVertex.x = item.x + moveDx;
            itemVertex.y = item.y + moveDy;
          }
        });
        updateInfo();
      } else if (drag.tool === 'vertex') {
        var vertex = vertexById(drag.vertexId);
        if (vertex) {
          if (Math.abs(snapped.x - drag.origin.x) > 1e-9 ||
              Math.abs(snapped.y - drag.origin.y) > 1e-9) {
            drag.moved = true;
          }
          // ímã: se o ponteiro chega perto de outro vértice, encosta nele
          var near = findNearVertex(snapped.x, snapped.y, mergeTolerance(), vertex.id);
          mergeTargetId = near ? near.id : null;
          vertex.x = near ? near.x : snapped.x;
          vertex.y = near ? near.y : snapped.y;
          updateInfo();
        }
      }
      draw();
      return;
    }

    if (tool === 'move') {
      var hoverPick = pickShapeVertex(sp.x, sp.y);
      hoverShapeIds = hoverPick ? shapeVertexIds(hoverPick.vertexId) : [];
      hoverVertexId = null;
      hoverSegmentId = null;
      mergeTargetId = null;
    } else if (tool === 'arc' && arcDraft && arcDraft.start) {
      updateArcSweep(arcDraft, wp);
      hoverVertexId = null;
      hoverSegmentId = null;
      hoverShapeIds = [];
    } else if (tool === 'vertex') {
      hoverVertexId = nearestVertex(sp.x, sp.y);
      hoverSegmentId = null;
      hoverShapeIds = [];
    } else if (tool === 'erase') {
      hoverSegmentId = nearestSegment(sp.x, sp.y);
      hoverVertexId = null;
      hoverShapeIds = [];
    } else {
      hoverVertexId = null;
      hoverSegmentId = null;
      hoverShapeIds = [];
    }
    draw();
  }

  function onPointerUp(ev) {
    if (!drag) { return; }
    var sp = eventPoint(ev);
    var wp = screenToWorld(sp.x, sp.y);
    var snapped = snapPoint(wp.x, wp.y);
    var active = drag;
    drag = null;

    if (active.tool === 'line') {
      if (screenDistance(sp, active.startScreen) > 4) {
        addLineBetween(active.start, snapped);
        pendingLineStart = null;
      } else {
        // clique simples: guarda o primeiro ponto; o segundo clique fecha
        pendingLineStart = active.start;
        setStatus('Reta: clique no ponto final (Esc cancela).');
      }
      updateInfo();
      draw();
      return;
    }

    if (active.tool === 'square') {
      addSquareFromCorners(squareCorners(active.start, snapped));
      updateInfo();
      draw();
      return;
    }

    if (active.tool === 'circle') {
      var radius = snapRadius(Math.sqrt(
        (wp.x - active.center.x) * (wp.x - active.center.x) +
        (wp.y - active.center.y) * (wp.y - active.center.y)
      ));
      if (radius >= 0.5) {
        Draw2D.circle(active.center.x, active.center.y, radius);
      }
      updateInfo();
      draw();
      return;
    }

    if (active.tool === 'arc') {
      var arcRadius = Math.sqrt(
        (snapped.x - active.center.x) * (snapped.x - active.center.x) +
        (snapped.y - active.center.y) * (snapped.y - active.center.y)
      );
      if (screenDistance(sp, active.startScreen) > 4 && arcRadius >= ARC_MIN_RADIUS) {
        // arrastou do centro até o início: parte direto para a abertura
        var startAngle = Math.atan2(snapped.y - active.center.y, snapped.x - active.center.x);
        arcDraft = {
          center: active.center,
          start: { x: snapped.x, y: snapped.y },
          radius: snapRadius(arcRadius),
          startAngle: startAngle,
          lastAngle: startAngle,
          sweep: 0
        };
        setStatus('Arco: mova o mouse para abrir o arco e clique no fim (Esc cancela).');
      } else {
        // clique simples no centro: o próximo clique define o início
        arcDraft = {
          center: active.center, start: null, radius: 0,
          startAngle: 0, lastAngle: 0, sweep: 0
        };
        setStatus('Arco: clique no ponto inicial do arco (Esc cancela).');
      }
      draw();
      return;
    }

    if (active.tool === 'vertex') {
      var dragged = vertexById(active.vertexId);
      var mergedInto = null;
      if (dragged && active.moved) {
        // moveVertexTo troca o vertex.x/y pela posição atual e une ao vizinho próximo
        var survivor = moveVertexTo(dragged, dragged.x, dragged.y, mergeTolerance());
        if (survivor && survivor.id !== dragged.id) { mergedInto = survivor; }
      }
      movingVertexId = null;
      mergeTargetId = null;
      if (mergedInto) {
        setStatus('Vértices unidos. ' + TOOL_HINTS.vertex);
      }
      updateInfo();
      draw();
      return;
    }

    if (active.tool === 'move') {
      var movedIds = active.items.map(function (item) { return item.id; });
      if (active.moved) {
        var welded = weldIntoNeighbors(movedIds, MERGE_TOLERANCE);
        setStatus(welded
          ? 'Forma movida; vértices unidos a outra forma. ' + TOOL_HINTS.move
          : 'Forma movida. ' + TOOL_HINTS.move);
      }
      hoverShapeIds = [];
      updateInfo();
      draw();
    }
  }

  function onPointerLeave() {
    if (drag) { return; }
    hoverVertexId = null;
    hoverSegmentId = null;
    hoverShapeIds = [];
    mergeTargetId = null;
    mouseWorld = null;
    draw();
  }

  /* ------------------------------------------------------------------ */
  /* Interface do overlay                                               */
  /* ------------------------------------------------------------------ */

  function setStatus(message, isError) {
    if (!el.status) { return; }
    el.status.textContent = message || '';
    if (isError) { el.status.classList.add('err'); }
    else { el.status.classList.remove('err'); }
  }

  function updateInfo() {
    if (!el.info) { return; }
    var analysis = analyzeSketch();
    var parts = [I18N.t('{v} vértices · {s} segmentos', {
      v: sketch.vertices.length,
      s: sketch.segments.length
    })];
    if (analysis.loops.length) {
      parts.push(analysis.loops.length > 1
        ? I18N.t('{n} contornos fechados', { n: analysis.loops.length })
        : I18N.t('{n} contorno fechado', { n: analysis.loops.length }));
    }
    if (analysis.openSegments.length) {
      parts.push(analysis.openSegments.length > 1
        ? I18N.t('{n} segmentos abertos', { n: analysis.openSegments.length })
        : I18N.t('{n} segmento aberto', { n: analysis.openSegments.length }));
    }
    el.info.textContent = parts.join(' · ');
  }

  function bindToolbar() {
    if (el.tools) {
      el.tools.addEventListener('click', function (ev) {
        var target = ev.target;
        var btn = target && target.closest ? target.closest('[data-draw-tool]') : null;
        if (btn) { Draw2D.setTool(btn.getAttribute('data-draw-tool')); }
      });
    }
    if (el.btnClear) {
      el.btnClear.addEventListener('click', function () {
        Draw2D.clear();
        setStatus('Desenho limpo. ' + TOOL_HINTS[tool]);
      });
    }
    if (el.btnExtrude) { el.btnExtrude.addEventListener('click', onExtrude); }
    if (el.btnClose) {
      el.btnClose.addEventListener('click', function () { Draw2D.close(); });
    }
    if (el.overlay) {
      el.overlay.addEventListener('pointerdown', function (ev) {
        if (ev.target === el.overlay) { Draw2D.close(); }
      });
    }
  }

  function bindCanvas() {
    var canvas = el.canvas;
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
  }

  function bindKeys() {
    document.addEventListener('keydown', function (ev) {
      if (!open || ev.key !== 'Escape') { return; }
      if (drag || pendingLineStart || arcDraft) {
        drag = null;
        pendingLineStart = null;
        arcDraft = null;
        hoverVertexId = null;
        hoverSegmentId = null;
        hoverShapeIds = [];
        movingVertexId = null;
        mergeTargetId = null;
        setStatus(TOOL_HINTS[tool]);
        draw();
      } else {
        Draw2D.close();
      }
      ev.preventDefault();
      ev.stopPropagation();
    });
  }

  function parsePositive(input, fallback) {
    if (!input) { return fallback; }
    var raw = String(input.value).replace(',', '.').trim();
    var value = parseFloat(raw);
    if (!isFiniteNumber(value) || value <= 0) {
      input.value = String(fallback);
      return fallback;
    }
    value = Math.round(value * 1000) / 1000;
    input.value = String(value);
    return value;
  }

  function onExtrude() {
    if (!sketch.segments.length) {
      setStatus('Desenhe ao menos uma forma (reta, quadrado, círculo ou arco) antes de extrudar.', true);
      return;
    }
    var height = parsePositive(el.height, DEFAULT_HEIGHT);
    var thickness = parsePositive(el.thickness, DEFAULT_THICKNESS);
    var solid = (app && app.extrudeSketch)
      ? app.extrudeSketch({ height: height, thickness: thickness })
      : null;
    if (!solid) {
      setStatus('Não foi possível gerar o sólido: verifique o contorno desenhado.', true);
      return;
    }
    Draw2D.close();
  }

  /** Troca a ferramenta ativa (line/square/circle/arc/move/vertex/erase). */
  Draw2D.setTool = function (name) {
    if (!TOOL_LABELS[name]) { return false; }
    tool = name;
    drag = null;
    pendingLineStart = null;
    arcDraft = null;
    hoverVertexId = null;
    hoverSegmentId = null;
    hoverShapeIds = [];
    movingVertexId = null;
    mergeTargetId = null;
    if (el.tools) {
      Array.prototype.forEach.call(el.tools.querySelectorAll('[data-draw-tool]'), function (btn) {
        btn.setAttribute('aria-pressed', btn.getAttribute('data-draw-tool') === name ? 'true' : 'false');
      });
    }
    if (el.overlay) { el.overlay.setAttribute('data-tool', name); }
    if (el.toolLabel) { el.toolLabel.textContent = 'Ferramenta: ' + TOOL_LABELS[name]; }
    if (open) {
      setStatus(TOOL_HINTS[name]);
      draw();
    }
    return true;
  };

  Draw2D.getTool = function () { return tool; };

  /** Liga o overlay aos eventos (chamado uma vez por App.init). */
  Draw2D.init = function (appRef) {
    app = appRef || null;
    el = {
      overlay: $('draw2d-overlay'),
      canvas: $('draw2d-canvas'),
      stage: $('draw2d-stage'),
      tools: $('draw2d-tools'),
      toolLabel: $('draw2d-tool-label'),
      height: $('draw2d-height'),
      thickness: $('draw2d-thickness'),
      status: $('draw2d-status'),
      info: $('draw2d-info'),
      btnClear: $('btn-draw2d-clear'),
      btnExtrude: $('btn-draw2d-extrude'),
      btnClose: $('btn-draw2d-close')
    };
    if (!el.overlay || !el.canvas) { return false; }
    bindToolbar();
    bindCanvas();
    bindKeys();
    global.addEventListener('resize', function () {
      if (!open) { return; }
      resizeCanvas();
      draw();
    });
    if (global.ResizeObserver && el.stage) {
      var observer = new ResizeObserver(function () {
        if (!open) { return; }
        resizeCanvas();
        draw();
      });
      observer.observe(el.stage);
    }
    Draw2D.setTool(tool);
    updateInfo();
    return true;
  };

  /** Abre o overlay 2D sobre as vistas 3D (preserva o desenho atual). */
  Draw2D.open = function () {
    if (!el.overlay) { return false; }
    open = true;
    el.overlay.hidden = false;
    resizeCanvas();
    Draw2D.setTool(tool);
    updateInfo();
    return true;
  };

  /** Fecha o overlay 2D (o desenho continua guardado para a próxima abertura). */
  Draw2D.close = function () {
    if (!el.overlay || !open) { return false; }
    open = false;
    drag = null;
    pendingLineStart = null;
    arcDraft = null;
    hoverVertexId = null;
    hoverSegmentId = null;
    hoverShapeIds = [];
    movingVertexId = null;
    mergeTargetId = null;
    el.overlay.hidden = true;
    return true;
  };

  Draw2D.isOpen = function () { return open; };

  Dweb.Draw2D = Draw2D;
})(window);
