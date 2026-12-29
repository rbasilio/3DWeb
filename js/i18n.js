/* =====================================================================
 * 3Dweb — I18N (idioma da interface)
 * Dicionário pt-BR → en e aplicação no DOM: textos, atributos (title,
 * aria-label, placeholder, alt) e os blocos com marcação (data-i18n-html).
 *
 * - O código-fonte continua em pt-BR: a tabela `TABLE` guarda o par
 *   pt → en, com `{nome}` marcando trechos variáveis (valores de status,
 *   nomes de sólidos/luzes/câmeras, números, eixos...).
 * - `I18N.t(texto, vars)` traduz uma string (usado pelo JS que monta
 *   mensagens) e `I18N.html(chave)` devolve o HTML traduzido dos blocos
 *   com marcação (`HTML_KEYS`).
 * - No idioma `pt` nada é alterado no DOM; ao entrar em `en` o módulo
 *   traduz os nós de texto/atributos existentes (guardando o original para
 *   voltar) e um MutationObserver traduz o que o app escrever depois.
 * - O idioma escolhido vive em `Store.settings.language` (ver js/store.js).
 * ===================================================================== */
(function (global) {
  'use strict';

  var Dweb = global.Dweb = global.Dweb || {};
  var I18N = {};

  /** Idiomas disponíveis: `id` (persistido) → nome no seletor e `lang` do HTML. */
  I18N.LANGS = [
    { id: 'pt', label: 'Português', htmlLang: 'pt-BR' },
    { id: 'en', label: 'English', htmlLang: 'en' }
  ];

  /** Idioma padrão (o mesmo de `Store.DEFAULTS.language`). */
  I18N.DEFAULT = 'pt';

  /** Atributos traduzidos com o mesmo texto do dicionário. */
  var TEXT_ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];

  /** Atributo que marca elementos cujo conteúdo é HTML do dicionário. */
  var ATTR_HTML = 'data-i18n-html';

  /* ------------------------------------------------------------------ */
  /* Dicionário pt → en                                                  */
  /* ------------------------------------------------------------------ */

  /**
   * Pares `[pt, en]`. Entradas com `{nome}` são modelos: casam com o texto
   * inteiro e os trechos variáveis são reconhecidos e também traduzidos
   * quando forem termos da interface (ex.: a vista "Superior" → "Top").
   * @type {Array<[string, string]>}
   */
  var TABLE = [
    /* ----- Menu principal e topbar ----- */
    ['3Dweb — Editor de Sólidos', '3Dweb — Solid Editor'],
    ['3Dweb abrindo', '3Dweb starting'],
    ['editor de sólidos STL', 'STL solid editor'],
    ['versão', 'version'],
    ['Menu de aparência', 'Appearance menu'],
    ['Idioma', 'Language'],
    ['Idioma da interface', 'Interface language'],
    ['Abrir STL', 'Open STL'],
    ['Abrir STL (Ctrl+O)', 'Open STL (Ctrl+O)'],
    ['Carregar 3MF', 'Load 3MF'],
    ['Carregar arquivo 3MF (.3mf)', 'Load a 3MF file (.3mf)'],
    ['Importar 3DS / OBJ / 3MF…', 'Import 3DS / OBJ / 3MF…'],
    ['Salvar STL', 'Save STL'],
    ['Salvar STL binário (Ctrl+S)', 'Save binary STL (Ctrl+S)'],
    ['Salvar STL ASCII', 'Save STL ASCII'],
    ['Salvar STL ASCII (Ctrl+Shift+S)', 'Save STL ASCII (Ctrl+Shift+S)'],
    ['Salvar 3MF', 'Save 3MF'],
    ['Salvar 3MF com materiais e cores dos sólidos', 'Save 3MF with the solids materials and colors'],
    ['Salvar 3DS', 'Save 3DS'],
    ['Salvar 3DS com sólidos, materiais, luzes e câmeras', 'Save 3DS with solids, materials, lights and cameras'],
    ['Desenho 2D…', '2D Drawing…'],
    ['Materiais…', 'Materials…'],
    ['Cores & fundo…', 'Colors & background…'],
    ['Restaurar aparência padrão', 'Restore default appearance'],
    ['Sobre o 3Dweb', 'About 3Dweb'],
    ['Desfazer', 'Undo'],
    ['Refazer', 'Redo'],
    ['Desfazer (Ctrl+Z)', 'Undo (Ctrl+Z)'],
    ['Refazer (Ctrl+Y)', 'Redo (Ctrl+Y)'],
    ['Desfazer: {label} (Ctrl+Z)', 'Undo: {label} (Ctrl+Z)'],
    ['Refazer: {label} (Ctrl+Y)', 'Redo: {label} (Ctrl+Y)'],
    ['Exibição', 'Display'],
    ['Modo de exibição das malhas', 'Mesh display mode'],
    ['Sólido', 'Solid'],
    ['Aramado', 'Wireframe'],
    ['Sólido + aramado', 'Solid + wireframe'],
    ['Passo do snap', 'Snap step'],
    ['Enquadrar', 'Frame'],
    ['Enquadrar tudo, sólidos, luzes e câmeras (F)', 'Frame everything: solids, lights and cameras (F)'],
    ['Superior', 'Top'],
    ['Frontal', 'Front'],
    ['Lateral', 'Side'],
    ['Usuário', 'User'],
    ['perspectiva', 'perspective'],
    ['Restaurar', 'Restore'],
    ['Renderizar', 'Render'],
    ['Tela cheia', 'Full screen'],
    /* ----- Vistas: botões e títulos ----- */
    ['Restaurar a vista {view} (original)', 'Restore the {view} view (original)'],
    ['Restaurar a vista {view}', 'Restore the {view} view'],
    ['Renderizar a vista {view} (imagem limpa)', 'Render the {view} view (clean image)'],
    ['Renderizar a vista {view}', 'Render the {view} view'],
    ['Ver esta vista em tela cheia', 'Show this view full screen'],
    ['Tela cheia: vista {view}', 'Full screen: {view} view'],
    ['Voltar às 4 vistas', 'Back to 4 views'],
    ['Voltar às 4 vistas (vista {view})', 'Back to 4 views ({view} view)'],
    ['Eixo da escala no arraste — TAB alterna entre todos, X, Y e Z', 'Scale axis while dragging — TAB cycles all, X, Y and Z'],
    ['Eixo local da rotação no arraste — TAB alterna entre X e Y (vista do eixo Z)', 'Local rotation axis while dragging — TAB cycles X and Y (Z-axis view)'],
    ['Eixo local da rotação no arraste — TAB alterna entre X e Z (vista do eixo Y)', 'Local rotation axis while dragging — TAB cycles X and Z (Y-axis view)'],
    ['Eixo local da rotação no arraste — TAB alterna entre Y e Z (vista do eixo X)', 'Local rotation axis while dragging — TAB cycles Y and Z (X-axis view)'],
    ['Eixo local da rotação no arraste — TAB alterna entre X, Y e Z', 'Local rotation axis while dragging — TAB cycles X, Y and Z'],
    ['Escala: Todos', 'Scale: All'],
    ['Escala: {axis}', 'Scale: {axis}'],
    ['Rotação: {axis}', 'Rotation: {axis}'],
    ['Todos', 'All'],

    /* ----- Menu Cores & fundo ----- */
    ['Cores e fundo', 'Colors and background'],
    ['Cores & Fundo', 'Colors & Background'],
    ['Fundo das vistas', 'View backgrounds'],
    ['Aplicar a todas as vistas', 'Apply to all views'],
    ['Usa a cor da vista Superior em todas', 'Uses the Top view color in all views'],
    ['Malhas dos sólidos', 'Solid meshes'],
    ['Cor padrão', 'Default color'],
    ['Arestas', 'Edges'],
    ['Aplicar cor padrão a todos', 'Apply default color to all'],
    ['Aplica a cor padrão em todos os sólidos', 'Applies the default color to all solids'],
    ['Grade', 'Grid'],
    ['Grade & realce', 'Grid & highlight'],
    ['Realce (seleção)', 'Highlight (selection)'],
    ['Iluminação', 'Lighting'],
    ['Ambiente', 'Ambient'],
    ['Luz principal', 'Key light'],
    ['Restaurar padrões', 'Restore defaults'],
    ['Fechar (Esc)', 'Close (Esc)'],

    /* ----- Painel Materiais ----- */
    ['Materiais', 'Materials'],
    ['Materiais dos sólidos', 'Solid materials'],
    ['Material do sólido', 'Solid material'],
    ['Materiais foscos do sólido', 'Solid matte materials'],
    ['Selecione um sólido para aplicar um material.', 'Select a solid to apply a material.'],
    ['Cor personalizada', 'Custom color'],
    ['Os materiais foscos são aplicados individualmente ao sólido selecionado.', 'Matte materials are applied individually to the selected solid.'],
    ['Abrir a paleta de materiais no menu principal', 'Open the materials palette from the main menu'],
    ['Aplicando em "{name}".', 'Applying to "{name}".'],
    ['Material "{material}" aplicado a "{name}".', 'Material "{material}" applied to "{name}".'],
    ['Material fosco {material} ({color})', 'Matte material {material} ({color})'],
    ['Material {material}', '{material} material'],
    ['Cor personalizada, fora do catálogo de materiais', 'Custom color, outside the material catalog'],
    ['Personalizado', 'Custom'],
    ['Azul', 'Blue'],
    ['Amarelo', 'Yellow'],
    ['Verde', 'Green'],
    ['Vermelho', 'Red'],
    ['Branco', 'White'],
    ['Cinza', 'Gray'],
    ['Preto', 'Black'],

    /* ----- Sidebar: sanfona Objetos / Criar / Modificar ----- */
    ['Objetos', 'Objects'],
    ['Criar', 'Create'],
    ['Modificar', 'Modify'],
    ['Luzes', 'Lights'],
    ['Câmeras', 'Cameras'],
    ['Câmera', 'Camera'],
    ['Ferramenta do mouse', 'Mouse tool'],
    ['Ferramenta: {tool}', 'Tool: {tool}'],
    ['Mover', 'Move'],
    ['Rotacionar', 'Rotate'],
    ['Escalar', 'Scale'],
    ['Mudar escala', 'Change scale'],
    ['Combinar sólidos', 'Combine solids'],
    ['Zerar transformação', 'Reset transform'],
    ['Zerar posição, rotação e escala', 'Reset position, rotation and scale'],
    ['Intervalo', 'Interval'],
    ['Intervalo de movimento (1 menor, 10 maior)', 'Move interval (1 smallest, 10 largest)'],
    ['Intervalo do arraste com Snap: 1 = menor, 10 = maior (proporcional ao Passo do snap)', 'Snap drag interval: 1 = smallest, 10 = largest (proportional to the Snap step)'],
    ['Posição', 'Position'],
    ['Posição em {axis}', 'Position in {axis}'],
    ['Graus°', 'Deg.°'],
    ['Escala {axis}', 'Scale {axis}'],
    ['Rotação em {axis} (graus)', 'Rotation in {axis} (degrees)'],
    ['Escala', 'Scale'],
    ['Escala no eixo {axis}', 'Scale on {axis} axis'],
    ['Escala uniforme: aplica o mesmo valor em X, Y e Z', 'Uniform scale: applies the same value to X, Y and Z'],
    ['mista', 'mixed'],
    ['Arrastar com o botão esquerdo move o sólido no plano da vista (V)', 'Dragging with the left button moves the solid in the view plane (V)'],
    ['Arrastar gira o sólido em torno do próprio centro no eixo local ativo; TAB alterna entre os eixos permitidos nesta vista (R)', 'Dragging rotates the solid around its own center on the active local axis; TAB cycles the axes allowed in this view (R)'],
    ['Arrastar muda a escala: direita/cima cresce, esquerda/baixo reduz; TAB alterna o eixo (todos/X/Y/Z) (S)', 'Dragging changes the scale: right/up grows, left/down shrinks; TAB cycles the axis (all/X/Y/Z) (S)'],
    ['Ferramenta aplicada ao arrastar o sólido selecionado', 'Tool applied when dragging the selected solid'],
    ['Anexar', 'Attach'],
    ['Separar', 'Detach'],
    ['Subtrair', 'Subtract'],
    ['Selecione dois ou mais sólidos (Ctrl+clique)', 'Select two or more solids (Ctrl+click)'],
    ['Selecione exatamente dois sólidos: o primeiro é a base e o segundo é subtraído dela', 'Select exactly two solids: the first is the base and the second is subtracted from it'],
    ['Separa um sólido composto', 'Splits a composite solid'],
    /* ----- Seção Luzes e painel Modificar > luz ----- */
    ['Luz', 'Light'],
    ['Luz selecionada', 'Selected light'],
    ['Luzes da cena', 'Scene lights'],
    ['Nova luz', 'New light'],
    ['Nova omni', 'New omni'],
    ['Cria uma nova luz spot na cena', 'Creates a new spot light in the scene'],
    ['Cria uma nova luz omni (irradia em todas as direções)', 'Creates a new omni light (radiates in all directions)'],
    ['Exclui a luz selecionada', 'Deletes the selected light'],
    ['Excluir luz', 'Delete light'],
    ['Cor da luz', 'Light color'],
    ['Intensidade', 'Intensity'],
    ['Intensidade da luz', 'Light intensity'],
    ['Potência', 'Power'],
    ['Potência da luz', 'Light power'],
    ['Potência da luz (intensidade): 0 = apagada, 5 = máxima', 'Light power (intensity): 0 = off, 5 = maximum'],
    ['Ângulo', 'Angle'],
    ['Abertura do cone da luz (graus)', 'Light cone aperture (degrees)'],
    // (Penumbra é o mesmo termo em inglês: fica sem entrada)
    ['Suavidade da borda do cone (0 = dura, 1 = suave)', 'Cone edge softness (0 = hard, 1 = soft)'],
    ['Origem', 'Origin'],
    ['Destino', 'Target'],
    ['Direção', 'Direction'],
    ['Posição da origem em {axis}', 'Origin position in {axis}'],
    ['Posição da origem da luz em {axis}', 'Light origin position in {axis}'],
    ['Posição do destino em {axis}', 'Target position in {axis}'],
    ['Posição do destino da luz em {axis}', 'Light target position in {axis}'],
    ['Vetor de direção (eixo origem → destino) em {axis}', 'Direction vector (origin → target axis) in {axis}'],
    ['Inverte o sentido da luz (troca a ponta que emite)', 'Inverts the light sense (swaps the emitting end)'],
    ['Sentido: Origem → Destino', 'Direction: Origin → Target'],
    ['Sentido: Destino → Origem', 'Direction: Target → Origin'],
    ['Origem → Destino', 'Origin → Target'],
    ['Destino → Origem', 'Target → Origin'],
    ['Clique para editar esta luz {kind}', 'Click to edit this {kind} light'],
    ['Luz omni: irradia em todas as direções', 'Omni light: radiates in all directions'],
    ['Nenhuma luz.', 'No lights.'],
    ['Nenhuma luz selecionada', 'No light selected'],
    ['Luz {kind} selecionada: {name}', '{kind} light selected: {name}'],
    ['Nenhuma luz. Clique em Nova luz ou Nova omni.', 'No lights. Click New light or New omni.'],
    ['Editando "{name}" (spot).', 'Editing "{name}" (spot).'],
    ['Editando "{name}" (omni).', 'Editing "{name}" (omni).'],
    ['spot', 'Spot'],
    ['omni', 'Omni'],
    ['Luz {kind} "{name}" excluída.', '{kind} light "{name}" deleted.'],
    ['Luz spot "{name}" criada · cor {color}.', 'Spot light "{name}" created · color {color}.'],
    ['Luz omni "{name}" criada · cor {color} · irradia em todas as direções.', 'Omni light "{name}" created · color {color} · radiates in all directions.'],
    ['Vetor de direção inválido: informe X, Y ou Z diferente de zero.', 'Invalid direction vector: provide an X, Y or Z other than zero.'],
    ['Sentido da luz "{name}": {sentido}.', 'Light sense "{name}": {sentido}.'],
    ['A luz sai do destino e aponta para a origem — clique para inverter', 'The light leaves the target and points to the origin — click to invert'],
    ['A luz sai da origem e aponta para o destino — clique para inverter', 'The light leaves the origin and points to the target — click to invert'],
    /* ----- Seção Câmeras e painel Modificar > câmera ----- */
    ['Câmeras da cena', 'Scene cameras'],
    ['Nova câmera', 'New camera'],
    ['Cria uma nova câmera na cena', 'Creates a new camera in the scene'],
    ['Exclui a câmera selecionada', 'Deletes the selected camera'],
    ['Câmera selecionada', 'Selected camera'],
    ['Campo de visão', 'Field of view'],
    ['Campo de visão da câmera', 'Camera field of view'],
    ['Campo de visão vertical da câmera (graus)', 'Camera vertical field of view (degrees)'],
    ['Alvo', 'Target'],
    ['(ponto visto)', '(seen point)'],
    ['(ponto para onde ela vê)', '(point it looks at)'],
    ['(de onde a câmera olha)', '(where the camera looks from)'],
    ['Posição da câmera em {axis}', 'Camera position in {axis}'],
    ['Ponto visto pela câmera em {axis}', 'Point seen by the camera in {axis}'],
    ['Exibir na vista', 'Show in view'],
    ['Restaurar vistas originais', 'Restore original views'],
    ['Devolve as vistas originais desta câmera', 'Returns the original views of this camera'],
    ['Clique para editar esta câmera', 'Click to edit this camera'],
    ['Excluir câmera', 'Delete camera'],
    ['Vista exibindo esta câmera', 'View showing this camera'],
    ['Nenhuma câmera.', 'No cameras.'],
    ['Nenhuma câmera selecionada', 'No camera selected'],
    ['Câmera selecionada: {name}', 'Camera selected: {name}'],
    ['Câmera "{name}" excluída.', 'Camera "{name}" deleted.'],
    ['Câmera "{name}" criada · posição ({x}, {y}, {z}) · alvo ({tx}, {ty}, {tz}).', 'Camera "{name}" created · position ({x}, {y}, {z}) · target ({tx}, {ty}, {tz}).'],
    ['Vista {view} substituída pela vista da câmera "{name}".', 'View {view} replaced by the "{name}" camera view.'],
    ['Vista {view} substituída pela vista da câmera {name}', 'View {view} replaced by the {name} camera view'],
    ['Vista {view} restaurada (vista original).', 'View {view} restored (original view).'],
    ['Vistas originais restauradas.', 'Original views restored.'],
    ['Vista gerada pela câmera {name}', 'View generated by camera {name}'],
    ['Câmera: {name}', 'Camera: {name}'],
    ['Editando "{name}" (vista {views}).', 'Editing "{name}" (view {views}).'],
    ['Editando "{name}" (não exibida em nenhuma vista).', 'Editing "{name}" (not shown in any view).'],
    ['Nenhuma câmera. Clique em Nova câmera.', 'No cameras. Click New camera.'],
    ['Selecione uma câmera para exibir a vista {view}', 'Select a camera to show it in the {view} view'],
    ['A vista {view} está exibindo "{name}" — clique para restaurar a vista original', 'The {view} view is showing "{name}" — click to restore the original view'],
    ['Substituir a vista {view} (hoje com "{other}") pela vista de "{name}"', 'Replace the {view} view (currently "{other}") with the "{name}" view'],
    ['Substituir a vista {view} pela vista de "{name}"', 'Replace the {view} view with the "{name}" view'],
    /* ----- Propriedades, lista de sólidos e barra de status ----- */
    ['Propriedades', 'Properties'],
    ['Sólidos', 'Solids'],
    // (Material é o mesmo termo em inglês: fica sem entrada)
    ['Dimensões', 'Dimensions'],
    ['Triângulos', 'Triangles'],
    ['Número de triângulos das faces', 'Number of face triangles'],
    ['Número de triângulos que compõem as faces do sólido (48 a 1600)', 'Number of triangles that make up the solid faces (48 to 1600)'],
    ['Escolher…', 'Choose…'],
    ['Nome', 'Name'],
    ['Excluir', 'Delete'],
    ['Duplicar', 'Duplicate'],
    ['Duplicar (Ctrl+D)', 'Duplicate (Ctrl+D)'],
    ['Excluir (Del)', 'Delete (Del)'],
    ['Clique para selecionar · Ctrl+clique soma à seleção · duplo clique enquadra', 'Click to select · Ctrl+click adds to the selection · double click frames'],
    ['Mostrar/ocultar', 'Show/hide'],
    ['Nenhum sólido.', 'No solids.'],
    ['Abra um STL ou crie uma primitiva.', 'Open an STL or create a primitive.'],
    ['Nenhum sólido selecionado', 'No solid selected'],
    ['{n} sólido(s) · {t} triângulos', '{n} solid(s) · {t} triangles'],
    ['{n} visível(is)', '{n} visible'],
    ['Pronto.', 'Ready.'],
    ['0 sólidos · 0 triângulos', '0 solids · 0 triangles'],
    ['Esq: selecionar/ferramenta · Ctrl+clique: somar seleção · Dir: orbitar/pan · Roda: zoom · V/R/S: mover/girar/escala · Tab (escalar/rotacionar): eixo · Ctrl+Z: desfazer · Ctrl+Y: refazer · F: enquadrar · Del: excluir', 'Left: select/tool · Ctrl+click: add to selection · Right: orbit/pan · Wheel: zoom · V/R/S: move/rotate/scale · Tab (scale/rotate): axis · Ctrl+Z: undo · Ctrl+Y: redo · F: frame · Del: delete'],

    /* ----- Overlay de renderização ----- */
    ['Renderização da vista', 'View rendering'],
    ['Salvar PNG', 'Save PNG'],
    ['Foto da cena: faces sólidas iluminadas com sombra projetada pela luz principal (na vista Usuário, piso só com a sombra de contato), bordas suavizadas e cena enquadrada na vista — sem grade, eixos, arestas ou realce.', 'Scene photo: shaded solid faces lit with a shadow cast by the key light (in the User view, only a ground contact shadow), softened edges and the scene framed in the view — no grid, axes, edges or highlight.'],

    /* ----- Primitivas do painel Criar ----- */
    ['Adicionar {sólido} à cena', 'Add {sólido} to the scene'],
    ['Plano', 'Plane'],
    ['Cubo', 'Cube'],
    ['Paralelepípedo', 'Cuboid'],
    ['Prisma', 'Prism'],
    ['Esfera', 'Sphere'],
    ['Hemisfério', 'Hemisphere'],
    ['Pirâmide', 'Pyramid'],
    ['Cilindro', 'Cylinder'],
    ['Toro', 'Torus'],
    /* ----- Módulo Desenho 2D ----- */
    ['Desenho 2D', '2D Drawing'],
    ['perfil + extrusão', 'profile + extrusion'],
    ['Ferramentas 2D', '2D tools'],
    ['Reta', 'Line'],
    ['Quadrado', 'Square'],
    ['Círculo', 'Circle'],
    ['Arco', 'Arc'],
    ['Mover forma', 'Move shape'],
    ['Mover vértice', 'Move vertex'],
    ['Apagar segmento', 'Erase segment'],
    ['Desenhar reta', 'Draw line'],
    ['Desenhar quadrado', 'Draw square'],
    ['Desenhar círculo', 'Draw circle'],
    ['Desenhar arco (parte de círculo)', 'Draw arc (part of a circle)'],
    ['Mover a forma inteira', 'Move the whole shape'],
    ['Altura', 'Height'],
    ['Espessura', 'Thickness'],
    ['Altura da extrusão (eixo Y)', 'Extrusion height (Y axis)'],
    ['Espessura das paredes geradas por segmentos abertos', 'Wall thickness generated by open segments'],
    ['Limpar', 'Clear'],
    ['Apaga todo o desenho', 'Erases the whole drawing'],
    ['Extrudar', 'Extrude'],
    ['Gera o sólido 3D a partir do desenho', 'Generates the 3D solid from the drawing'],
    ['Área de desenho 2D', '2D drawing area'],
    ['Reta: clique e arraste (ou clique duas vezes) para criar um segmento.', 'Line: click and drag (or click twice) to create a segment.'],
    ['Quadrado: arraste a partir de um canto.', 'Square: drag from a corner.'],
    ['Círculo: arraste a partir do centro até o raio.', 'Circle: drag from the center to the radius.'],
    ['Arco: arraste do centro até o início do arco e clique no fim (ou clique no centro, no início e no fim).', 'Arc: drag from the center to the arc start and click the end (or click the center, the start and the end).'],
    ['Mover forma: arraste qualquer parte da forma para deslocá-la inteira.', 'Move shape: drag any part of the shape to move it as a whole.'],
    ['Mover vértice: arraste um vértice para mudar sua posição; solte sobre outro para unir os dois.', 'Move vertex: drag a vertex to change its position; drop it on another one to join the two.'],
    ['Apagar segmento: clique sobre o segmento que deseja remover.', 'Erase segment: click the segment you want to remove.'],
    ['Arco: clique mais longe do centro para definir o início.', 'Arc: click farther from the center to set the start.'],
    ['Arco: mova o mouse para abrir o arco e clique no fim (Esc cancela).', 'Arc: move the mouse to open the arc and click the end (Esc cancels).'],
    ['Arco: mova o mouse em volta do centro para abrir o arco antes de clicar.', 'Arc: move the mouse around the center to open the arc before clicking.'],
    ['Arco: clique no ponto inicial do arco (Esc cancela).', 'Arc: click the arc start point (Esc cancels).'],
    ['Reta: clique no ponto final (Esc cancela).', 'Line: click the end point (Esc cancels).'],
    ['Segmento apagado. {hint}', 'Segment erased. {hint}'],
    ['Desenho limpo. {hint}', 'Drawing cleared. {hint}'],
    ['Vértices unidos. {hint}', 'Vertices joined. {hint}'],
    ['Forma movida; vértices unidos a outra forma. {hint}', 'Shape moved; vertices joined to another shape. {hint}'],
    ['Forma movida. {hint}', 'Shape moved. {hint}'],
    ['Desenhe ao menos uma forma (reta, quadrado, círculo ou arco) antes de extrudar.', 'Draw at least one shape (line, square, circle or arc) before extruding.'],
    ['Não foi possível gerar o sólido: verifique o contorno desenhado.', 'Could not generate the solid: check the drawn outline.'],
    ['{v} vértices · {s} segmentos', '{v} vertices · {s} segments'],
    ['{n} contorno fechado', '{n} closed outline'],
    ['{n} contornos fechados', '{n} closed outlines'],
    ['{n} segmento aberto', '{n} open segment'],
    ['{n} segmentos abertos', '{n} open segments'],
    /* ----- Rótulos do histórico (Store.commit) ----- */
    ['Criar sólido', 'Create solid'],
    ['Adicionar sólido', 'Add solid'],
    ['Tesselação', 'Tessellation'],
    ['Excluir sólido', 'Delete solid'],
    ['Duplicar sólido', 'Duplicate solid'],
    ['Renomear sólido', 'Rename solid'],
    ['Mostrar/ocultar sólido', 'Show/hide solid'],
    ['Anexar sólidos', 'Attach solids'],
    ['Separar sólidos', 'Detach solids'],
    ['Subtrair sólidos', 'Subtract solids'],
    ['Mover sólido', 'Move solid'],
    ['Rotacionar sólido', 'Rotate solid'],
    ['Escalar sólido', 'Scale solid'],
    ['Adicionar luz spot', 'Add spot light'],
    ['Adicionar luz omni', 'Add omni light'],
    ['Excluir luz spot', 'Delete spot light'],
    ['Excluir luz omni', 'Delete omni light'],
    ['Renomear luz', 'Rename light'],
    ['Ângulo da luz', 'Light angle'],
    ['Penumbra da luz', 'Light penumbra'],
    ['Posição da luz', 'Light position'],
    ['Mover ponta da luz', 'Move light end'],
    ['Direção da luz', 'Light direction'],
    ['Sentido da luz', 'Light sense'],
    ['Adicionar câmera', 'Add camera'],
    ['Renomear câmera', 'Rename camera'],
    ['Alvo da câmera', 'Camera target'],
    ['Posição da câmera', 'Camera position'],
    ['Mover ponto da câmera', 'Move camera point'],
    ['Exibir câmera na vista', 'Show camera in view'],
    ['Restaurar vista original', 'Restore original view'],
    ['Cor do sólido', 'Solid color'],
    ['Cor em todos os sólidos', 'Color in all solids'],
    ['Extrusão 2D', '2D extrusion'],
    ['Restaurar vista', 'Restore view'],

    /* ----- Mensagens da interface (ui.js) ----- */
    ['Aplicar {color} em todas as vistas', 'Apply {color} to all views'],
    ['Fundo aplicado a todas as vistas.', 'Background applied to all views.'],
    ['Cor da vista Superior aplicada às demais.', 'Top view color applied to the others.'],
    ['Cor padrão aplicada a todos os sólidos.', 'Default color applied to all solids.'],
    ['Aparência restaurada ao padrão.', 'Appearance restored to defaults.'],
    ['"{name}": alvo {n} triângulos · malha com {m}.', '"{name}": target {n} triangles · mesh with {m}.'],
    ['Alvo: {n} triângulos · malha atual: {m}', 'Target: {n} triangles · current mesh: {m}'],
    ['Sólido composto: {n} triângulos', 'Composite solid: {n} triangles'],
    ['Extrusão 2D: {n} triângulos', '2D extrusion: {n} triangles'],
    ['Malha importada: {n} triângulos', 'Imported mesh: {n} triangles'],
    ['Malha importada (STL/OBJ/3DS/3MF): a contagem de triângulos vem do arquivo e não pode ser alterada.', 'Imported mesh (STL/OBJ/3DS/3MF): the triangle count comes from the file and cannot be changed.'],
    ['Sólido composto (anexado): a contagem de triângulos soma os elementos e não pode ser alterada.', 'Composite solid (attached): the triangle count adds up the elements and cannot be changed.'],
    ['Sólido gerado por extrusão 2D: a contagem de triângulos vem do perfil desenhado e não pode ser alterada.', 'Solid generated by 2D extrusion: the triangle count comes from the drawn profile and cannot be changed.'],
    ['"{name}" reuniu {n} elementos · {t} triângulos.', '"{name}" merged {n} elements · {t} triangles.'],
    ['Selecione dois ou mais sólidos (Ctrl+clique na vista ou na lista) para anexar', 'Select two or more solids (Ctrl+click in the view or the list) to attach'],
    ['Funde os {n} sólidos selecionados em "{name}"', 'Merges the {n} selected solids into "{name}"'],
    ['Separa "{name}" nos {n} elementos que o formam', 'Splits "{name}" into the {n} elements it is made of'],
    ['O sólido selecionado não é composto (use Anexar antes)', 'The selected solid is not composite (use Attach first)'],
    ['Tira de "{a}" o volume que intersecta "{b}" (o segundo sólido é removido)', 'Removes from "{a}" the volume that intersects "{b}" (the second solid is deleted)'],
    ['Selecione exatamente dois sólidos: o primeiro é a base e o segundo é subtraído dela (Ctrl+clique)', 'Select exactly two solids: the first is the base and the second is subtracted from it (Ctrl+click)'],
    ['{n} sólidos selecionados: {names}', '{n} selected solids: {names}'],
    /* ----- Mensagens da interface (app.js) ----- */
    ['Pronto. Abra um STL ou crie um sólido.', 'Ready. Open an STL or create a solid.'],
    ['Plano de exemplo criado com {n} triângulos. Use Abrir STL ou as primitivas para editar.', 'Example plane created with {n} triangles. Use Open STL or the primitives to edit.'],
    ['{n} sólidos importados de "{file}" · {t} triângulos.', '{n} solids imported from "{file}" · {t} triangles.'],
    ['"{name}" convertido para STL e carregado · {t} triângulos.', '"{name}" converted to STL and loaded · {t} triangles.'],
    ['"{name}" carregado · {t} triângulos.', '"{name}" loaded · {t} triangles.'],
    ['{n} arquivo(s) carregado(s).', '{n} file(s) loaded.'],
    ['Falha ao ler {n} arquivo(s).', 'Failed to read {n} file(s).'],
    ['Leitor 3MF indisponível.', '3MF reader unavailable.'],
    ['Nada para exportar: a cena está vazia.', 'Nothing to export: the scene is empty.'],
    ['Cena vazia.', 'Empty scene.'],
    ['STL salvo: {file} · {n} sólido(s).', 'STL saved: {file} · {n} solid(s).'],
    ['Arquivo STL gerado.', 'STL file generated.'],
    ['Erro ao gerar STL: {msg}', 'Error generating STL: {msg}'],
    ['3MF salvo: {file} · {n} sólido(s) com materiais.', '3MF saved: {file} · {n} solid(s) with materials.'],
    ['Arquivo 3MF gerado.', '3MF file generated.'],
    ['Erro ao gerar 3MF: {msg}', 'Error generating 3MF: {msg}'],
    ['3DS salvo: {file} · {n} sólido(s), {l} luz(es), {c} câmera(s).', '3DS saved: {file} · {n} solid(s), {l} light(s), {c} camera(s).'],
    ['Arquivo 3DS gerado.', '3DS file generated.'],
    ['Erro ao gerar 3DS: {msg}', 'Error generating 3DS: {msg}'],
    ['"{name}" criado · {n} triângulos (ajuste no painel de propriedades).', '"{name}" created · {n} triangles (adjust in the properties panel).'],
    ['Erro ao extrudar o desenho 2D: {msg}', 'Error extruding the 2D drawing: {msg}'],
    ['Desenho 2D vazio ou inválido: nada para extrudar.', 'Empty or invalid 2D drawing: nothing to extrude.'],
    ['"{name}" criado por extrusão 2D · {n} triângulos · altura {h}.', '"{name}" created by 2D extrusion · {n} triangles · height {h}.'],
    ['"{name}" excluído.', '"{name}" deleted.'],
    ['Selecione um sólido para duplicar.', 'Select a solid to duplicate.'],
    ['"{name}" criado (duplicata).', '"{name}" created (duplicate).'],
    ['Selecione pelo menos dois sólidos: clique na base e use Ctrl+clique nos demais.', 'Select at least two solids: click the base and Ctrl+click the others.'],
    ['O sólido selecionado não é composto: nada para separar.', 'The selected solid is not composite: nothing to detach.'],
    ['Separado em {n} sólidos: {names}.', 'Split into {n} solids: {names}.'],
    ['Selecione exatamente dois sólidos: o primeiro é a base e o segundo é subtraído dela.', 'Select exactly two solids: the first is the base and the second is subtracted from it.'],
    ['"{a}" − "{b}": {n} triângulos.', '"{a}" − "{b}": {n} triangles.'],
    ['Ferramenta do mouse: {tool}.', 'Mouse tool: {tool}.'],
    ['mover', 'move'],
    ['rotacionar', 'rotate'],
    ['escalar', 'scale'],
    ['Escala no arraste: {axis} (TAB alterna).', 'Scale on drag: {axis} (TAB cycles).'],
    ['todos os eixos', 'all axes'],
    ['eixo X', 'X axis'],
    ['eixo Y', 'Y axis'],
    ['eixo Z', 'Z axis'],
    ['Rotação no arraste: {axis} (TAB alterna entre {cycle} nesta vista).', 'Rotation on drag: {axis} (TAB cycles between {cycle} in this view).'],
    ['X e Y', 'X and Y'],
    ['Y e Z', 'Y and Z'],
    ['X e Z', 'X and Z'],
    ['X, Y e Z', 'X, Y and Z'],
    ['Nada para desfazer.', 'Nothing to undo.'],
    ['Nada para refazer.', 'Nothing to redo.'],
    ['Desfeito: {label}.', 'Undone: {label}.'],
    ['Refeito: {label}.', 'Redone: {label}.'],
    ['Ação desfeita.', 'Action undone.'],
    ['Ação refeita.', 'Action redone.'],
    ['Não foi possível renderizar a vista.', 'Could not render the view.'],
    ['Render — vista {label}', 'Render — view {label}'],
    ['Renderização da vista {label}', 'View rendering: {label}'],
    ['Vista {label} renderizada · {w} × {h} px.', 'View {label} rendered · {w} × {h} px.'],
    ['Render salvo: {file}', 'Render saved: {file}'],
    ['Imagem PNG gerada.', 'PNG image generated.'],
    ['Erro na inicialização: {msg}', 'Startup error: {msg}'],
    /* ----- Mensagens de leitura/gravação de arquivos e CSG ----- */
    ['arquivo', 'file'],
    ['Arquivo vazio.', 'Empty file.'],
    ['Arquivo STL inválido ou sem triângulos.', 'Invalid STL file or no triangles.'],
    ['Arquivo OBJ inválido ou sem faces.', 'Invalid OBJ file or no faces.'],
    ['Arquivo 3DS inválido.', 'Invalid 3DS file.'],
    ['Arquivo 3DS sem malhas triangulares.', '3DS file without triangular meshes.'],
    ['Arquivo 3MF ZIP64 não suportado.', '3MF ZIP64 file not supported.'],
    ['Arquivo 3MF com componentes aninhados demais.', '3MF file with too many nested components.'],
    ['Arquivo 3MF com componentes cíclicos.', '3MF file with cyclic components.'],
    ['Arquivo 3MF grande demais para o pacote ZIP.', '3MF file too large for the ZIP package.'],
    ['Arquivo 3MF inválido (XML sem elemento model).', 'Invalid 3MF file (XML without a model element).'],
    ['Arquivo 3MF inválido (ZIP sem diretório central).', 'Invalid 3MF file (ZIP without a central directory).'],
    ['Arquivo 3MF inválido (cabeçalho local).', 'Invalid 3MF file (local header).'],
    ['Arquivo 3MF inválido (dados truncados).', 'Invalid 3MF file (truncated data).'],
    ['Arquivo 3MF inválido (diretório central fora do arquivo).', 'Invalid 3MF file (central directory outside the file).'],
    ['Arquivo 3MF inválido (diretório central).', 'Invalid 3MF file (central directory).'],
    ['Arquivo 3MF inválido (entrada truncada).', 'Invalid 3MF file (truncated entry).'],
    ['Arquivo 3MF protegido por senha não é suportado.', 'Password-protected 3MF files are not supported.'],
    ['Arquivo 3MF referencia objeto inexistente: {id}', '3MF file references a missing object: {id}'],
    ['Arquivo 3MF sem itens de build.', '3MF file without build items.'],
    ['Arquivo 3MF sem malhas triangulares.', '3MF file without triangular meshes.'],
    ['Arquivo 3MF sem modelo 3D (3D/3dmodel.model).', '3MF file without a 3D model (3D/3dmodel.model).'],
    ['Bloco DEFLATE inválido (Huffman).', 'Invalid DEFLATE block (Huffman).'],
    ['Bloco DEFLATE inválido (LEN/NLEN).', 'Invalid DEFLATE block (LEN/NLEN).'],
    ['Bloco DEFLATE inválido (cabeçalho).', 'Invalid DEFLATE block (header).'],
    ['Bloco DEFLATE inválido (comprimento).', 'Invalid DEFLATE block (length).'],
    ['Bloco DEFLATE inválido (código longo).', 'Invalid DEFLATE block (long code).'],
    ['Bloco DEFLATE inválido (distância).', 'Invalid DEFLATE block (distance).'],
    ['Bloco DEFLATE inválido (repetição).', 'Invalid DEFLATE block (repetition).'],
    ['Bloco DEFLATE inválido (símbolo).', 'Invalid DEFLATE block (symbol).'],
    ['Bloco DEFLATE inválido.', 'Invalid DEFLATE block.'],
    ['Compressão ZIP não suportada no arquivo 3MF.', 'ZIP compression not supported in the 3MF file.'],
    ['Conversor STL indisponível para importar 3MF.', 'STL converter unavailable to import 3MF.'],
    ['Formato de modelo não suportado (importe STL, OBJ, 3DS ou 3MF).', 'Unsupported model format (import STL, OBJ, 3DS or 3MF).'],
    ['Malha sem atributo de posição.', 'Mesh without a position attribute.'],
    ['Método DEFLATE inválido.', 'Invalid DEFLATE method.'],
    ['Nenhum objeto para exportar (sólidos, luzes ou câmeras).', 'No object to export (solids, lights or cameras).'],
    ['Nenhum sólido com triângulos para exportar.', 'No solid with triangles to export.'],
    ['Nenhum sólido para exportar.', 'No solid to export.'],
    ['Sólido sem malha para exportar.', 'Solid without a mesh to export.'],
    ['Transformação 3MF inválida.', 'Invalid 3MF transform.'],
    ['Módulo de operações booleanas (CSG) não carregado.', 'Boolean operations module (CSG) not loaded.'],
    ['Os sólidos não se intersectam: nada a subtrair.', 'The solids do not intersect: nothing to subtract.'],
    ['Selecione exatamente dois sólidos: o primeiro (base) e o segundo (ferramenta).', 'Select exactly two solids: the first (base) and the second (tool).'],
    ['A subtração esvazia o primeiro sólido: o segundo cobre todo o volume dele.', 'The subtraction empties the first solid: the second one covers its whole volume.'],
    ['Falha na subtração: {msg}', 'Subtraction failed: {msg}'],
    ['operação inválida.', 'invalid operation.'],

    // ---- login com conta Google (js/auth.js) ----
    ['Login com conta Google', 'Google account sign-in'],
    ['Entre para usar o 3Dweb', 'Sign in to use 3Dweb'],
    ['Use sua conta Google para abrir o editor de sólidos.', 'Use your Google account to open the solid editor.'],
    ['Conectando ao Google…', 'Connecting to Google…'],
    ['Tentar novamente', 'Try again'],
    ['Sair', 'Sign out'],
    ['Sair da conta Google', 'Sign out of your Google account'],
    ['A conta Google é usada apenas para identificar quem está usando o editor; nenhum dado do seu Drive é acessado.',
      'The Google account is used only to identify who is using the editor; no data from your Drive is accessed.'],
    ['Não foi possível carregar o login do Google. Verifique a conexão e tente novamente.',
      'Could not load Google sign-in. Check your connection and try again.'],
    ['Não foi possível concluir o login com o Google.', 'Could not complete Google sign-in.'],
    ['Esta conta não pertence a este aplicativo (Client ID diferente).',
      'This account does not belong to this application (different Client ID).'],
    ['A credencial do Google expirou. Tente entrar novamente.',
      'The Google credential has expired. Try signing in again.'],
    ['Use uma conta do domínio {domain}.', 'Use an account from the {domain} domain.'],
    ['A conta Google não informou um e-mail verificado.',
      'The Google account did not provide a verified e-mail.'],
    ['A credencial recebida não é do Google.', 'The received credential is not from Google.'],
    ['A credencial recebida do Google não pôde ser lida.',
      'The credential received from Google could not be read.'],
  ];

  /* ------------------------------------------------------------------ */
  /* Blocos com marcação (innerHTML) por chave                           */
  /* ------------------------------------------------------------------ */

  /**
   * Textos com `<strong>`/`<kbd>` no meio da frase (não dá para traduzir
   * por nó de texto). O HTML estático usa `data-i18n-html="chave"` e o JS
   * usa `I18N.html('chave')`.
   * @type {Object<string, {pt:string, en:string}>}
   */
  var HTML_KEYS = {
    'create.hint': {
      pt: 'Clique em um sólido para adicioná-lo à grade. Posição, rotação e escala ficam em <strong>Modificar</strong>; materiais em <strong>Materiais…</strong> (menu) e número de triângulos em <strong>Propriedades</strong>.',
      en: 'Click a solid to add it to the grid. Position, rotation and scale are in <strong>Modify</strong>; materials in <strong>Materials…</strong> (menu) and the triangle count in <strong>Properties</strong>.'
    },
    'modify.empty': {
      pt: 'Selecione um sólido (na grade ou na lista), uma luz (na seção <strong>Luzes</strong> ou clicando numa ponta na vista) ou uma câmera (na seção <strong>Câmeras</strong> ou clicando num ponto na vista) para mover, rotacionar, mudar a escala ou ajustar a posição e, na luz spot, origem e destino.',
      en: 'Select a solid (in the grid or the list), a light (in the <strong>Lights</strong> section or by clicking an end point in the view) or a camera (in the <strong>Cameras</strong> section or by clicking a point in the view) to move, rotate, change the scale or adjust the position and, on a spot light, origin and target.'
    },
    'tool.hint.picker': {
      pt: 'Vale para o arraste do sólido <strong>selecionado</strong> em qualquer vista — e, com uma luz selecionada, arrastar uma ponta na vista move a posição; na luz spot, move <strong>origem</strong> ou <strong>destino</strong>. Os campos abaixo continuam servindo para valores exatos.',
      en: 'Applies to dragging the <strong>selected</strong> solid in any view — and, with a light selected, dragging an end point in the view moves its position; on a spot light, it moves the <strong>origin</strong> or the <strong>target</strong>. The fields below still work for exact values.'
    },
    'tool.hint.move': {
      pt: 'Com a ferramenta <strong>Mover</strong> ativa, arraste o sólido na vista (com Snap ele anda de passo em passo). O campo <strong>Intervalo</strong> regula esse passo, de <strong>1</strong> (menor) a <strong>10</strong> (maior).',
      en: 'With the <strong>Move</strong> tool active, drag the solid in the view (with Snap it moves step by step). The <strong>Interval</strong> field sets that step, from <strong>1</strong> (smallest) to <strong>10</strong> (largest).'
    },
    'tool.hint.rotate': {
      pt: 'Valores em graus, um por eixo. Com a ferramenta <strong>Rotacionar</strong>, arrastar gira o sólido em torno do próprio centro no eixo local ativo — <kbd>Tab</kbd> alterna entre os eixos permitidos na vista ativa: <strong>Frontal</strong> (vista do Z) usa X/Y, <strong>Lateral</strong> (vista do X) usa Y/Z, <strong>Superior</strong> (vista do Y) usa X/Z e <strong>Usuário</strong> usa X/Y/Z. A etiqueta no canto da vista mostra qual está ativo.',
      en: 'Values in degrees, one per axis. With the <strong>Rotate</strong> tool, dragging spins the solid around its own center on the active local axis — <kbd>Tab</kbd> cycles the axes allowed in the active view: <strong>Front</strong> (Z view) uses X/Y, <strong>Side</strong> (X view) uses Y/Z, <strong>Top</strong> (Y view) uses X/Z and <strong>User</strong> uses X/Y/Z. The label in the view corner shows which one is active.'
    },
    'tool.hint.scale': {
      pt: 'Com a ferramenta <strong>Escalar</strong>, arrastar para a direita ou para cima aumenta e para a esquerda ou para baixo reduz (fator 2 a cada 160 px). <kbd>Tab</kbd> alterna o eixo alterado — <strong>Todos</strong>, X, Y ou Z — e a etiqueta no canto da vista mostra qual está ativo.',
      en: 'With the <strong>Scale</strong> tool, dragging right or up enlarges and left or down shrinks (factor 2 every 160 px). <kbd>Tab</kbd> cycles the affected axis — <strong>All</strong>, X, Y or Z — and the label in the view corner shows which one is active.'
    },
    'tool.hint.combine': {
      pt: 'Com a base selecionada, <kbd>Ctrl</kbd>+clique marca mais sólidos (na vista ou na lista): <strong>Anexar</strong> funde todos na base e <strong>Separar</strong> desfaz um sólido composto, devolvendo cada elemento com nome e cor originais. Para <strong>Subtrair</strong>, marque exatamente dois sólidos: o <strong>primeiro</strong> selecionado é a base e o <strong>segundo</strong> é a ferramenta — o volume em comum é retirado da base e o segundo sólido é excluído.',
      en: 'With the base selected, <kbd>Ctrl</kbd>+click marks more solids (in the view or the list): <strong>Attach</strong> merges them all into the base and <strong>Detach</strong> undoes a composite solid, giving each element back its original name and color. For <strong>Subtract</strong>, mark exactly two solids: the <strong>first</strong> selected is the base and the <strong>second</strong> is the tool — the common volume is removed from the base and the second solid is deleted.'
    },
    'modify.hint.light.spot': {
      pt: 'A luz spot sai da ponta indicada pelo <strong>sentido</strong> e aponta para a outra ponta; a luz omni irradia em todas as direções a partir da posição. Em cada ponta dá para alterar a posição, o vetor de direção (X/Y/Z) e o sentido. A cor padrão é branca e as luzes projetam sombras nos sólidos da cena.',
      en: 'A spot light leaves the end point given by its <strong>sense</strong> and points to the other end; an omni light radiates in all directions from its position. On each end you can change the position, the direction vector (X/Y/Z) and the sense. The default color is white and lights cast shadows on the scene solids.'
    },
    'modify.hint.light.omni': {
      pt: 'A luz <strong>omni</strong> irradia em todas as direções a partir da posição (X/Y/Z): não tem destino, direção, ângulo nem penumbra. A cor padrão é branca e a luz projeta sombras nos sólidos da cena.',
      en: 'An <strong>omni</strong> light radiates in all directions from its position (X/Y/Z): it has no target, direction, angle or penumbra. The default color is white and the light casts shadows on the scene solids.'
    },
    'modify.hint.spot': {
      pt: 'Arraste as pontas <strong>Origem</strong> e <strong>Destino</strong> direto na vista (o marcador em cruz é a origem, o octaedro é o destino): a outra ponta fica parada e o vetor de direção acompanha. O gauge <strong>Potência</strong> regula a intensidade da luz (0 apaga, 5 é o máximo) e espelha o slider do painel <strong>Luzes</strong>. Com <strong>Snap</strong> ligado a ponta anda de passo em passo. <kbd>Esc</kbd> limpa a seleção.',
      en: 'Drag the <strong>Origin</strong> and <strong>Target</strong> end points straight in the view (the cross marker is the origin, the octahedron is the target): the other end stays put and the direction vector follows. The <strong>Power</strong> gauge sets the light intensity (0 turns it off, 5 is the maximum) and mirrors the slider in the <strong>Lights</strong> panel. With <strong>Snap</strong> on, the end moves step by step. <kbd>Esc</kbd> clears the selection.'
    },
    'modify.hint.omni': {
      pt: 'A luz <strong>omni</strong> irradia em todas as direções a partir da posição: arraste a cruz direto na vista para mover a luz (a luz spot tem também o octaedro de destino). O gauge <strong>Potência</strong> regula a intensidade (0 apaga, 5 é o máximo) e espelha o slider do painel <strong>Luzes</strong>. Com <strong>Snap</strong> ligado a posição anda de passo em passo. <kbd>Esc</kbd> limpa a seleção.',
      en: 'An <strong>omni</strong> light radiates in all directions from its position: drag the cross straight in the view to move the light (a spot light also has the target octahedron). The <strong>Power</strong> gauge sets the intensity (0 turns it off, 5 is the maximum) and mirrors the slider in the <strong>Lights</strong> panel. With <strong>Snap</strong> on, the position moves step by step. <kbd>Esc</kbd> clears the selection.'
    },
    'modify.hint.camera': {
      pt: 'Arraste os pontos <strong>Posição</strong> (cruz) e <strong>Alvo</strong> (octaedro) direto na vista: o outro ponto fica parado e, se a câmera estiver exibida em alguma vista, ela acompanha ao vivo. Os campos X/Y/Z e o <strong>campo de visão</strong> espelham a seção <strong>Câmeras</strong>. Com <strong>Snap</strong> ligado o ponto anda de passo em passo. <kbd>Esc</kbd> limpa a seleção.',
      en: 'Drag the <strong>Position</strong> (cross) and <strong>Target</strong> (octahedron) points straight in the view: the other point stays put and, if the camera is shown in a view, it follows live. The X/Y/Z fields and the <strong>field of view</strong> mirror the <strong>Cameras</strong> section. With <strong>Snap</strong> on, the point moves step by step. <kbd>Esc</kbd> clears the selection.'
    },
    'camera.views.hint': {
      pt: 'Escolha uma das 4 janelas para <strong>substituir a vista pela vista da câmera</strong>: clique no botão ativo para devolver a vista original. Cada janela exibe uma câmera por vez.',
      en: 'Pick one of the 4 windows to <strong>replace the view with the camera view</strong>: click the active button to give the original view back. Each window shows one camera at a time.'
    },
    'camera.hint': {
      pt: 'A câmera olha da <strong>Posição</strong> para o <strong>Alvo</strong>. Altere as coordenadas X/Y/Z ou arraste os marcadores direto na vista (cruz = posição, octaedro = alvo): o outro ponto fica parado. O <strong>campo de visão</strong> regula a abertura da lente (10°–120°).',
      en: 'The camera looks from the <strong>Position</strong> to the <strong>Target</strong>. Change the X/Y/Z coordinates or drag the markers straight in the view (cross = position, octahedron = target): the other point stays put. The <strong>field of view</strong> sets the lens opening (10°–120°).'
    },
    'colors.hint': {
      pt: 'Os materiais foscos e a cor de um sólido específico ficam em <strong>Materiais…</strong>, no menu principal.',
      en: 'Matte materials and the color of a specific solid are in <strong>Materials…</strong>, in the main menu.'
    }
  };


  /* ------------------------------------------------------------------ */
  /* Índices do dicionário                                              */
  /* ------------------------------------------------------------------ */

  /** Texto normalizado (espaços colapsados, sem sobras) usado nas buscas. */
  function normalize(text) {
    return String(text == null ? '' : text).replace(/[\s\u00a0]+/g, ' ').trim();
  }

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function escapeRe(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /** Entradas exatas: pt normalizado → en. */
  var EXACT = {};
  /** Modelos com `{nome}`: { re, keys, en } — casam com o texto inteiro. */
  var TEMPLATES = [];
  /** Chaves repetidas na tabela (o teste de i18n exige a lista vazia). */
  var DUPLICATES = [];

  (function buildIndex() {
    TABLE.forEach(function (pair) {
      var pt = normalize(pair[0]);
      var en = pair[1];
      if (!pt || !en) { return; }
      if (pt.indexOf('{') < 0) {
        if (has(EXACT, pt)) { DUPLICATES.push(pt); }
        EXACT[pt] = en;
        return;
      }
      var keys = [];
      var source = escapeRe(pt).replace(/\\\{([^}]+)\\\}/g, function (m, key) {
        keys.push(key);
        return '(.+?)';
      });
      TEMPLATES.push({ re: new RegExp('^' + source + '$'), keys: keys, en: en });
    });
  })();

  /** Traduz um trecho variável quando ele for um termo do dicionário. */
  function translateValue(value) {
    var core = normalize(value);
    if (!core || !has(EXACT, core)) { return value; }
    var hit = EXACT[core];
    // preserva os espaços das pontas do valor original
    return String(value).replace(core, function () { return hit; });
  }

  /**
   * Busca a tradução de um texto pt-BR. Devolve null quando não há entrada
   * (o chamador mantém o texto original).
   * @param {string} text
   * @returns {string|null}
   */
  function translate(text) {
    var core = normalize(text);
    if (!core) { return null; }
    if (has(EXACT, core)) { return EXACT[core]; }
    for (var i = 0; i < TEMPLATES.length; i++) {
      var tpl = TEMPLATES[i];
      var m = tpl.re.exec(core);
      if (!m) { continue; }
      var out = tpl.en;
      for (var k = 0; k < tpl.keys.length; k++) {
        var value = translateValue(m[k + 1]);
        out = out.replace('{' + tpl.keys[k] + '}', function () { return value; });
      }
      return out;
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* API de texto                                                        */
  /* ------------------------------------------------------------------ */

  var lang = I18N.DEFAULT;

  /** Idioma ativo ('pt' | 'en'). */
  I18N.lang = function () { return lang; };

  /** Idioma válido ou o padrão. */
  function normalizeLang(value) {
    var id = String(value == null ? '' : value).toLowerCase();
    for (var i = 0; i < I18N.LANGS.length; i++) {
      if (I18N.LANGS[i].id === id) { return id; }
    }
    return I18N.DEFAULT;
  }

  function htmlLangOf(id) {
    for (var i = 0; i < I18N.LANGS.length; i++) {
      if (I18N.LANGS[i].id === id) { return I18N.LANGS[i].htmlLang; }
    }
    return I18N.LANGS[0].htmlLang;
  }

  /**
   * Traduz uma string do código-fonte (pt-BR) para o idioma ativo.
   * `vars` substitui `{nome}` depois da tradução (valores que o app monta).
   * @param {string} text
   * @param {Object<string, string|number>} [vars]
   * @returns {string}
   */
  I18N.t = function (text, vars) {
    var out = text == null ? '' : String(text);
    if (lang !== 'pt') {
      var hit = translate(out);
      if (hit !== null) { out = hit; }
    }
    if (vars) {
      Object.keys(vars).forEach(function (key) {
        var value = String(vars[key]);
        out = out.replace('{' + key + '}', function () { return value; });
      });
    }
    return out;
  };

  /** HTML (innerHTML) de um bloco com marcação, no idioma ativo. */
  I18N.html = function (key) {
    var entry = HTML_KEYS[key];
    if (!entry) { return ''; }
    return (lang === 'en' && entry.en) ? entry.en : entry.pt;
  };

  /** Cópia da tabela pt → en (usada pelos testes). */
  I18N.entries = function () {
    return TABLE.map(function (pair) { return [pair[0], pair[1]]; });
  };

  /** Chaves de `HTML_KEYS` (usada pelos testes). */
  I18N.htmlKeys = function () {
    return Object.keys(HTML_KEYS);
  };

  /** Termos repetidos na tabela (usada pelos testes). */
  I18N.duplicates = function () {
    return DUPLICATES.slice();
  };

  /* ------------------------------------------------------------------ */
  /* Aplicação no DOM                                                    */
  /* ------------------------------------------------------------------ */

  /** Nós/atributos já traduzidos: guardam o original para voltar ao pt. */
  var textRecords = new Map();      // Text node → { src, out }
  var attrRecords = new Map();      // Element → { attr: { src, out } }
  var htmlRecords = new Map();      // Element → { src, out }
  var titleSrc = null;              // título original da página
  var observer = null;
  var started = false;

  function doc() { return global.document || null; }

  /** Está dentro de um bloco `data-i18n-html`? (o conteúdo vem do dicionário) */
  function insideHtmlBlock(node) {
    var el = node && node.nodeType === 1 ? node : (node ? node.parentNode : null);
    if (!el || el.nodeType !== 1) { return false; }
    if (el.hasAttribute && el.hasAttribute(ATTR_HTML)) { return true; }
    return !!(el.closest && el.closest('[' + ATTR_HTML + ']'));
  }

  function translateTextNode(node) {
    var raw = node.nodeValue;
    if (!raw) { return; }
    var core = normalize(raw);
    if (!core) { return; }
    var hit = translate(core);
    if (hit === null || hit === core) { return; }
    var lead = (raw.match(/^\s*/) || [''])[0];
    var trail = (raw.match(/\s*$/) || [''])[0];
    var out = lead + hit + trail;
    textRecords.set(node, { src: raw, out: out });
    if (node.nodeValue !== out) { node.nodeValue = out; }
  }

  function translateAttr(el, attr) {
    var raw = el.getAttribute(attr);
    if (!raw) { return; }
    var core = normalize(raw);
    if (!core) { return; }
    var hit = translate(core);
    if (hit === null) { return; }
    var lead = (raw.match(/^\s*/) || [''])[0];
    var trail = (raw.match(/\s*$/) || [''])[0];
    var out = lead + hit + trail;
    var bag = attrRecords.get(el);
    if (!bag) { bag = {}; attrRecords.set(el, bag); }
    bag[attr] = { src: raw, out: out };
    if (raw !== out) { el.setAttribute(attr, out); }
  }

  /** Elemento com `data-i18n-html`: troca o innerHTML pelo do dicionário. */
  function translateHtmlBlock(el) {
    var key = el.getAttribute(ATTR_HTML);
    var entry = key ? HTML_KEYS[key] : null;
    if (!entry) { return; }
    var out = (lang === 'en' && entry.en) ? entry.en : entry.pt;
    var rec = htmlRecords.get(el);
    if (!rec) {
      rec = { src: el.innerHTML };
      htmlRecords.set(el, rec);
    }
    rec.out = out;
    if (el.innerHTML !== out) { el.innerHTML = out; }
  }

  /** Traduz um nó e seus descendentes (nós de texto, atributos e blocos). */
  function applyTree(root) {
    if (!root) { return; }
    if (root.nodeType === 3) {
      if (!insideHtmlBlock(root)) { translateTextNode(root); }
      return;
    }
    if (root.nodeType === 1) {
      if (root.hasAttribute(ATTR_HTML)) { translateHtmlBlock(root); return; }
      if (insideHtmlBlock(root)) { return; }
      for (var a = 0; a < TEXT_ATTRS.length; a++) {
        if (root.hasAttribute(TEXT_ATTRS[a])) { translateAttr(root, TEXT_ATTRS[a]); }
      }
    }
    for (var child = root.firstChild; child; child = child.nextSibling) {
      applyTree(child);
    }
  }

  /** Devolve o texto original dos nós/atributos/blocos traduzidos. */
  function restoreAll() {
    textRecords.forEach(function (rec, node) {
      if (node.nodeValue === rec.out) { node.nodeValue = rec.src; }
    });
    textRecords.clear();
    attrRecords.forEach(function (bag, el) {
      Object.keys(bag).forEach(function (attr) {
        if (el.getAttribute(attr) === bag[attr].out) { el.setAttribute(attr, bag[attr].src); }
      });
    });
    attrRecords.clear();
    htmlRecords.forEach(function (rec, el) {
      if (el.innerHTML === rec.out) { el.innerHTML = rec.src; }
    });
    htmlRecords.clear();
  }

  function applyTitle() {
    var d = doc();
    if (!d) { return; }
    if (titleSrc === null) { titleSrc = d.title; }
    var out = titleSrc;
    if (lang !== 'pt') {
      var hit = translate(titleSrc);
      if (hit !== null) { out = hit; }
    }
    if (d.title !== out) { d.title = out; }
  }

  /** Observa o DOM e traduz o que o app escrever depois (status, listas...). */
  function observe() {
    var d = doc();
    if (observer || !d || !d.body || typeof global.MutationObserver !== 'function') {
      return false;
    }
    observer = new global.MutationObserver(function (records) {
      if (lang === 'pt') { return; }
      for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        if (rec.type === 'childList') {
          for (var j = 0; j < rec.addedNodes.length; j++) {
            var node = rec.addedNodes[j];
            if (node.nodeType === 3) {
              if (!insideHtmlBlock(node)) { translateTextNode(node); }
            } else if (node.nodeType === 1) {
              applyTree(node);
            }
          }
        } else if (rec.type === 'characterData') {
          if (!insideHtmlBlock(rec.target)) { translateTextNode(rec.target); }
        } else if (rec.type === 'attributes') {
          translateAttr(rec.target, rec.attributeName);
        }
      }
    });
    observer.observe(d.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: TEXT_ATTRS.concat([ATTR_HTML])
    });
    return true;
  }

  /**
   * Define o idioma e aplica no documento (idempotente). Em `pt` devolve o
   * texto original; em `en` traduz o que estiver no DOM agora.
   * @param {'pt'|'en'} next
   * @returns {'pt'|'en'} idioma aplicado
   */
  I18N.setLanguage = function (next) {
    lang = normalizeLang(next);
    var d = doc();
    if (d) {
      if (d.documentElement) { d.documentElement.setAttribute('lang', htmlLangOf(lang)); }
      if (lang === 'pt') { restoreAll(); } else if (d.body) { applyTree(d.body); }
      applyTitle();
    }
    return lang;
  };

  /**
   * Liga o módulo: aplica o idioma inicial e passa a acompanhar o DOM.
   * Chamado em `App.init()` depois de `Store.loadSettings()`.
   * @param {'pt'|'en'} [language]
   * @returns {'pt'|'en'}
   */
  I18N.start = function (language) {
    var applied = I18N.setLanguage(language === undefined ? lang : language);
    if (!started) {
      started = true;
      observe();
    }
    return applied;
  };

  Dweb.I18N = I18N;

})(window);

