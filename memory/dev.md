# dev.md — Memória de Desenvolvimento (3Dweb)

Documento vivo de contexto do projeto (consulta rápida por humanos e agentes).
Atualizar a cada mudança relevante de arquitetura, comando ou convenção.

---

## 1. Visão geral

- **Produto:** **3Dweb** — editor web de sólidos (malhas triangulares) inspirado
  no antigo *Autodesk 3D Studio*.
- **Requisitos do produto:**
  1. carregar e gravar sólidos em **STL**;
  2. visão em **4 vistas** (Superior/topo, Lateral, Frontal + Usuário perspectiva);
  3. interface com **área dedicada à configuração de cor de fundo das vistas e
     cor das malhas** dos sólidos;
  4. sólidos produzíveis listados na **coluna da direita**: plano (quadrado
     fino cinza, objeto default que serve de base), cubo, paralelepípedo,
     prisma, esfera, cone, hemisfério, pirâmide, cilindro e toro (cada um com
     nº de triângulos ajustável);
  5. no sólido selecionado (clicado) deve ser possível alterar **posição,
     escala (uniforme), escala X, escala Y e escala Z**;
  6. a coluna da direita é um **menu sanfona** com **Objetos** (abaixo,
     **Criar** e **Modificar**), **Luzes** e **Câmeras**;
  7. criar **câmeras** (como as luzes), editar **posição** e **ponto visto (alvo)**
     e **substituir uma das quatro vistas pela vista da câmera**.
- **Estado atual:** funcional (v2.4) — 4 vistas, STL ASCII/binário, importação
  de modelos **3DS (3D Studio), OBJ e 3MF**, **exportação 3MF com materiais**
  (cor + nome por sólido em `<basematerials>`) e **exportação 3DS com materiais,
  luzes spot/omni e câmeras**, edição básica, painel de aparência persistido,
  **módulo 2D** (desenho de perfil + extrusão para sólido), luzes spot/omni com
  sombra, **câmeras de cena** (posição/alvo/FOV e vista substituída), catálogo
  de 10 sólidos com **cilindro** e **toro**, **subtração booleana de sólidos**
  (`A − B` por BSP, primeiro sólido selecionado menos o segundo), **idioma da
  interface em pt-BR ou inglês** (`js/i18n.js` + seletor `#sel-language`) e
  **login com conta Google** como portão de entrada, **ativo em produção**
  (`js/auth.js` com o Client ID do Google Cloud preenchido: em http(s) o overlay
  `#auth-overlay` só sai depois do login; em `file://` o app abre direto).
- **Versão:** atual **2.4** — fonte única em `Dweb.VERSION` (`js/version.js`),
  espelhada em `package.json` (`2.4.0`) e exibida na splash de abertura e no
  menu *Sobre*. **Regra de deploy:** a cada novo deploy somar **+0.1**
  (2.0 → 2.1 → 2.2 → 2.3 → 2.4 …).
- **Nome:** **3Dweb** (grafia exata; nunca `#Dweb`). Identificadores internos mantêm
  o prefixo `Dweb` por compatibilidade: namespace global `Dweb` (`Dweb.Store`,
  `Dweb.UI`, ...) e a chave de persistência `dweb.settings.v1`.
- **Idioma:** interface e documentação em **pt-BR**; código/identificadores em inglês.
  A interface pode ser exibida em **inglês** pelo seletor `#sel-language` da topbar
  (ver *Idioma da interface (pt-BR / en)* adiante) — o código-fonte continua em
  pt-BR e o dicionário traduz na hora.
- **Controle de versão:** repositório **git** (branch `main`), com `.gitignore`
  próprio (`tests/out/` fica de fora) e remote `origin` em
  `https://github.com/rbasilio/3DWeb.git`. A máquina de desenvolvimento não tinha
  git instalado: usa-se o **PortableGit** em
  `%LOCALAPPDATA%\Programs\PortableGit\cmd` (extraído do zip oficial, sem
  administrador), já incluído no `PATH` do usuário. Autor configurado **no
  repositório** (`git config --local`): **Ricardo Basilio**
  (`basilio.ricardo@outlook.com`). Histórico: import inicial do **v2.0**
  (`1bf0cb6`), **v2.1** — sub-sanfona do Modificar + idioma da interface
  (`92f4fec`), registro do deploy 2.1 (`2132e13`), **v2.2** — plano inicial com
  escala 2 e espessura fixa de 0,05 (`579bf05`), registro do commit 2.2
  (`132abf7`), **v2.3** — login com conta Google como portão de entrada
  (`e0a6f10`) e **v2.4** — login ativado com o Client ID de produção
  (`bcabb8b`).

---

## 2. Como executar

Sem build e sem instalar dependências:

| Modo | Como |
| --- | --- |
| Direto | duplo clique em `index.html` (funciona em `file://`) |
| Servidor local | `python -m http.server 8080` e abrir http://localhost:8080 |

Requisito: navegador atual com **WebGL** (Chromium/Edge/Firefox).

### Versionamento e deploy

- A versão exibida na splash e no menu *Sobre* vem de `Dweb.VERSION`
  (`js/version.js`); `package.json` guarda o semver equivalente (`1.0` → `1.0.0`).
- **A cada novo deploy, somar 0.1** (1.0 → 1.1 …) e atualizar os pontos de versão:
  `js/version.js` (`Dweb.VERSION`), `package.json` (`"version"` semver
  equivalente), a constante `VERSION` e os rótulos/regexes do bloco `[1]` de
  `tests/browser-test.js`, o fallback `#splash-version` em `index.html` e os
  fallbacks de `js/app.js`/`js/ui.js`. O teste falha se `js/version.js` e
  `package.json` não baterem com `VERSION`.
- **Destino de deploy:** publicar os arquivos de runtime (`index.html`, `css/`,
  `fonts/`, `img/`, `js/` e `package.json`) via **SFTP** em
  `base.pro.br:/var/www/html/3DWeb` (porta 22). Credenciais não ficam no
  repositório/documentação.

---

## 3. Estado atual — o que já funciona

| Recurso | Módulo |
| --- | --- |
| 4 vistas num único canvas (3 ortográficas + 1 perspectiva) | `js/viewport.js`, `js/app.js` |
| **Splash de abertura** com o nome **3Dweb** e a **versão** (fecha sozinha em ~1,6 s ou ao primeiro clique/tecla) | `index.html`, `css/style.css`, `js/app.js`, `js/version.js` |
| **Versão única** (`Dweb.VERSION`) na splash, no menu *Sobre* e no `package.json`; regra de deploy **+0.1** | `js/version.js`, `js/ui.js`, `package.json` |
| **Login com conta Google (portão de entrada)**: overlay `#auth-overlay` cobre a interface e `Auth.isLocked()` bloqueia atalhos, arraste de arquivos e o módulo 2D enquanto não houver sessão válida em `localStorage['dweb.auth.v1']`; o botão do Google (Google Identity Services) só é carregado em **http(s)** com `Auth.CLIENT_ID` preenchido — em `file://` ou com o Client ID de exemplo o app abre direto; **em produção o Client ID está preenchido e o portão está ligado** (v2.4). Na topbar, chip `#tb-user` (foto/nome) e botão **Sair** | `js/auth.js`, `js/app.js`, `js/i18n.js`, `index.html`, `css/style.css` |
| **Módulo 2D**: overlay de desenho (reta, quadrado, círculo, arco, mover forma, mover vértice, apagar segmento) aberto pelo menu → **Extrudar** gera o sólido 3D (prisma fechado ou parede fina para segmento aberto) | `js/draw2d.js`, `js/app.js`, `index.html`, `css/style.css` |
| Importar STL **binário e ASCII** (item **Abrir STL** no menu e drag & drop) | `js/stl-io.js`, `js/app.js` |
| **Importar 3DS / OBJ / 3MF**: itens no topo do menu principal — **Abrir STL** (`#btn-open`), **Carregar 3MF** (`#btn-load-3mf`, seletor dedicado `#three-mf-input`, `accept=".3mf"`) e **Importar 3DS / OBJ / 3MF…** (`#model-input`, `accept=".3ds,.obj,.3mf"`); os botões de arquivo saíram da topbar. Lê `.3ds` binário (Z-up → Y-up), `.obj` texto e `.3mf` (ZIP + XML núcleo, transforms/componentes, Z-up → Y-up, unidade em mm, `<basematerials>`/`pid`/`pindex`, **convertido antes para STL binário** por `ModelIO.convert3MFToSTL` e carregado pelo `STLIO`); `ModelIO.load3MF` força o parser 3MF e `App.load3MF` carrega um ou mais arquivos 3MF (um sólido por item de build, cor/material restaurados, um passo de undo, seleção/enquadramento/status); `App.loadFiles` escolhe o parser pela extensão (o drag & drop também aceita) e a tesselação fica travada | `js/model-io.js`, `js/app.js`, `js/ui.js`, `index.html` |
| Exportar STL **binário** (`Ctrl+S`) e **ASCII** (`Ctrl+Shift+S`) pelos itens **Salvar STL** (`#btn-save-bin`) e **Salvar STL ASCII** (`#btn-save-ascii`) no menu | `js/stl-io.js`, `js/app.js`, `index.html` |
| **Exportar 3MF com materiais**: item **Salvar 3MF** no menu (`#btn-save-3mf`, `App.export3MF`) grava pacote OPC/ZIP stored + XML núcleo com um `<object>` por sólido, `<basematerials>` (nome + cor do material) e `pid`/`pindex` por objeto; `Store.exportList` inclui `color`/`materialId`; ao reimportar, o material de catálogo volta por `Materials.idForColor` (ex.: `red`) e o personalizado mantém a cor (`custom`) | `js/model-io.js`, `js/store.js`, `js/app.js`, `js/ui.js`, `index.html` |
| **Cores & Fundo**: fundo por vista, presets, "aplicar a todas as vistas" | `js/ui.js`, `js/store.js` |
| Menu **Aparência** na topbar abre o painel de cores em *flyout* (fora da sidebar) | `js/ui.js`, `index.html` |
| **Propriedades** na sidebar aparece só com sólido selecionado (nome, resumo do material + atalho, dimensões, triângulos, duplicar/excluir) | `js/ui.js` |
| **Materiais foscos**: catálogo com azul, amarelo, verde, vermelho, branco, cinza e preto; paleta no menu principal (**Menu → Materiais…**, flyout `#panel-materials`) atribui o material ao sólido selecionado (cor + acabamento fosco); Propriedades tem o resumo e o atalho **Escolher…** | `js/materials.js`, `js/store.js`, `js/ui.js`, `index.html` |
| **Cores das malhas**: cor padrão, cor personalizada do sólido selecionado, arestas | `js/store.js`, `js/ui.js` |
| Cores da grade e **seleção visual**: o sólido selecionado mantém a cor atual do material (`solid.color`); a seleção é indicada apenas por uma **linha amarela** (`settings.accentColor`, padrão `Store.SELECTION_COLOR` `#ffb020`) que contorna a caixa do sólido (`solid.highlight`, folga de 1,5%), visível só enquanto selecionado; a cor real é preservada na lista, exportação e foto; arestas do modo sólido+aramado mantêm a cor normal das arestas | `js/store.js`, `js/render.js` |
| Iluminação (ambiente + luz principal) | `js/store.js` |
| Sidebar em **sanfona** com **Objetos** (sub-sanfona **Criar** / **Modificar**), **Luzes** e **Câmeras**, uma seção aberta por vez em cada nível; adicionar/selecionar luz ou câmera dentro da própria seção não salta para *Modificar* | `js/ui.js`, `index.html`, `css/style.css` |
| **Objeto default — Plano**: a cena inicial nasce com um **Plano** (quadrado fino 40 × 0,05 × 40 — escala 2 do lado padrão da primitiva, 48 triângulos, `Plano01`) **cinza** (`#b7c2d2`, material `gray`) apoiado na grade e selecionado, servindo de base para os objetos criados; o plano usa sempre o material Cinza mesmo que a cor padrão das malhas mude (`Primitives.DEFAULT_MATERIALS`) | `js/primitives.js`, `js/app.js`, `js/store.js` |
| Criar sólidos na coluna da direita: plano, cubo, paralelepípedo, prisma, esfera, cone, hemisfério, pirâmide, cilindro, toro | `js/primitives.js`, `js/ui.js` |
| **Nº de triângulos por sólido**: slider 48–1600 re-tesselando primitivas | `js/primitives.js`, `js/store.js`, `js/ui.js` |
| Selecionar por clique; arrastar aplica a **ferramenta do mouse** (mover / rotacionar / escalar) no plano da vista | `js/viewport.js` |
| **Modificar** o sólido selecionado: mover (posição X/Y/Z), rotacionar (graus X/Y/Z) e mudar escala (uniforme + X/Y/Z, aceita vírgula) | `js/ui.js` |
| **Intervalo do movimento** no *Modificar* (`#inp-move-interval`, range **1–10**; **1 = menor**, **10 = maior**, padrão **1** = passo 0,1 com `snapStep = 1`): regula o snap do arraste de sólidos proporcionalmente ao *Passo do snap* (`Store.getMoveStep`/`Store.moveSnapValue`), afetando só **Mover** (rotação, luzes, câmeras e desenho 2D seguem `snapStep`), persistido em `settings.moveInterval` | `js/store.js`, `js/viewport.js`, `js/ui.js`, `index.html`, `css/style.css` |
| **Ferramenta do mouse** no *Modificar* (Mover / Rotacionar / Escalar, atalhos `V`/`R`/`S`) + cursor das vistas, persistida | `js/store.js`, `js/ui.js`, `js/viewport.js`, `js/app.js` |
| **Escala por eixo** no arraste: `Tab` com a ferramenta Escalar alterna **Todos → X → Y → Z**, uma etiqueta no canto da vista mostra o eixo ativo e o cursor acompanha a direção do eixo naquela vista (↔ / ↕ / diagonal / profundidade) | `js/store.js`, `js/viewport.js`, `js/ui.js`, `js/app.js` |
| **Rotação no próprio centro e eixos locais permitidos por vista**: com **Rotacionar**, `Tab` alterna apenas os eixos permitidos na vista ativa — **Frontal** (vista do Z): X ↔ Y, **Lateral** (vista do X): Y ↔ Z, **Superior** (vista do Y): X ↔ Z, **Usuário** (ou câmera livre): X → Y → Z; o sólido gira em torno do centro da sua caixa envolvente (pivô próprio) no eixo local ativo e a etiqueta `.vp-rotate-tag` mostra `Rotação: X/Y/Z` daquela vista | `js/store.js`, `js/viewport.js`, `js/ui.js`, `js/app.js`, `index.html`, `css/style.css` |
| **Anexar / Separar** no *Modificar* (`#tool-combine`): `Ctrl+clique` marca vários sólidos (vista ou lista) e **Anexar** funde os selecionados na base (nome/cor/transformação da base, malha única não indexada); **Separar** desfaz o composto devolvendo cada elemento com nome, cor e coordenadas originais | `js/store.js`, `js/ui.js`, `js/viewport.js`, `js/app.js` |
| **Subtração booleana** no *Modificar* (`#btn-obj-subtract`, **Subtrair** no grupo *Combinar sólidos*): exige exatamente **dois** sólidos selecionados na ordem **base → ferramenta** (o primeiro marcado com clique e o segundo com `Ctrl+clique`, na vista ou na lista); tira da base o volume que ela tem em comum com a ferramenta (`A − B` via CSG/BSP em `js/csg.js`). A base mantém id, nome, cor, material e transformação; a ferramenta é removida; resultado não indexado (um passo de undo). Sem interseção ou com resultado vazio, nada muda e a statusbar explica o motivo | `js/csg.js`, `js/store.js`, `js/ui.js`, `js/app.js`, `index.html` |
| **Desfazer / Refazer** (histórico): `Ctrl+Z` desfaz, `Ctrl+Y` / `Ctrl+Shift+Z` refaz; botões de ícone na topbar **antes de Grade e Snap** (`#btn-undo`/`#btn-redo`, habilitados só quando há passo, `title` com o nome do passo); cobre criar/excluir/duplicar/anexar/separar/transformar/tesselar/renomear/ocultar/material/cor/zerar transformação e também luzes, câmeras e vistas substituídas | `js/store.js`, `js/ui.js`, `js/app.js`, `js/viewport.js`, `index.html` |
| **Luzes spot e omni** (n luzes): seção **Luzes** da sidebar (`#panel-lights`, fora do menu principal) com lista e chip **OMNI**, **Nova luz**/ **Nova omni** / Excluir, nome, cor — padrão branca —, intensidade; a spot tem ainda ângulo, penumbra, as duas pontas **Origem** e **Destino** com posição, vetor de direção X/Y/Z e sentido, enquanto a omni só tem a **Posição**). Cada spot é um `THREE.SpotLight` e cada omni um `THREE.PointLight` que irradia em todas as direções, ambos com **sombra** (`PCFSoftShadowMap` no renderer do editor; spot 1024², omni 512² cúbico) e gabarito próprio (spot: eixo/cone/marcadores; omni: três anéis ortogonais + cruz); luzes entram no Desfazer/Refazer | `js/lights.js`, `js/store.js`, `js/ui.js`, `js/app.js`, `index.html`, `css/style.css` |
| **Luz no *Modificar***: com uma luz selecionada (lista da seção **Luzes** ou clique numa ponta na vista), o painel *Modificar* mostra o grupo **Luz** (`#light-transform`) com o **gauge Potência** (`#inp-mod-light-intensity`, 0–5, que regula a intensidade e espelha o slider da seção Luzes), a **posição X/Y/Z da Origem** e, na spot, a **posição do Destino** e o botão de sentido; as pontas também são **arrastadas direto na vista** (picking em pixels, Snap por eixo, um passo `Mover ponta da luz` por arraste; na omni só a cruz/posição) | `js/viewport.js`, `js/store.js`, `js/ui.js`, `index.html`, `css/style.css` |
| **Câmeras de cena** (n câmeras): seção **Câmeras** da sidebar (`#panel-cameras`, fora do menu principal) com lista com indicador de vista `SUP/FRT/LAT/USU`, **Nova câmera**/Excluir, nome, campo de visão 10°–120°, **Posição** e **Alvo** X/Y/Z, botões **Exibir na vista** Superior/Frontal/Lateral/Usuário e **Restaurar vistas originais**. Cada câmera é uma `THREE.PerspectiveCamera` + gabarito (frustum com marca de cima, eixo posição→alvo, cruz na posição e octaedro no alvo); várias câmeras podem ocupar janelas diferentes (uma por vista) e a vista substituída mostra título/indicador próprios e o botão **Restaurar**; câmeras e atribuições de vista entram no Desfazer/Refazer | `js/cameras.js`, `js/store.js`, `js/ui.js`, `js/app.js`, `js/viewport.js`, `index.html`, `css/style.css` |
| **Câmera no *Modificar***: com uma câmera selecionada (lista da seção **Câmeras** ou clique num ponto na vista), o painel *Modificar* mostra o grupo **Câmera** (`#camera-transform`) com o **campo de visão** (`#inp-mod-camera-fov`, 10°–120°, espelhando o slider da seção Câmeras), **Posição** e **Alvo** X/Y/Z e os botões **Exibir na vista**; os pontos **Posição** (cruz) e **Alvo** (octaedro) são **arrastados direto na vista** (Snap por eixo, um passo `Mover ponto da câmera` por arraste) e atualizam a vista substituída ao vivo | `js/viewport.js`, `js/store.js`, `js/ui.js`, `index.html`, `css/style.css` |
| Renomear, duplicar (`Ctrl+D`), excluir (`Del`), ocultar/mostrar | `js/store.js`, `js/ui.js` |
| Modos de exibição: Sólido / Aramado / Sólido+aramado | `js/store.js` |
| Grade (1 e 10 unidades), eixos e snap configurável | `js/store.js` |
| Enquadrar (`F`, duplo clique na vista, botão Enquadrar) — enquadra os sólidos visíveis **e** as posições/pontas (origem/destino) das luzes (spot e omni) **e** posição/alvo das câmeras (vistas substituídas por câmera não são reenquadradas) | `js/app.js`, `js/store.js`, `js/viewport.js` |
| **Tela cheia por vista**: botão `Tela cheia` no cabeçalho de cada uma das 4 janelas; maximizada, vira `Voltar às 4 vistas` (mesmo botão) com `aria-pressed`, `title`/`aria-label` sincronizados e `#viewports[data-max-view]`; API `App.toggleMaximize`/`App.getMaximizedView` | `js/app.js`, `index.html`, `css/style.css` |
| **Renderizar vista**: botão `Renderizar` (`.vp-render`) em cada uma das 4 janelas gera um PNG limpo da vista (sem grade/eixos/realce de seleção) em preview `#render-overlay`, com **Salvar PNG**; API `App.renderView`/`App.openRenderPreview`/`App.closeRenderPreview`/`App.isRenderPreviewOpen` | `js/app.js`, `index.html`, `css/style.css` |
| **Foto da cena** no Renderizar: faces sólidas iluminadas, **normais suaves** em superfícies curvas, **sombra projetada** pela luz principal (sólidos entre si) e **sombra de contato** no piso na vista Usuário, com superamostragem 2× | `js/render.js`, `js/app.js` |
| Persistência da aparência em `localStorage` (`dweb.settings.v1`) | `js/store.js` |


---

## 4. Arquitetura

Sem bundler e **sem ES modules** (módulos não carregam em `file://`). Scripts
clássicos em ordem, expondo um único namespace global `Dweb` (`Dweb.Store`,
`Dweb.STLIO`, `Dweb.ModelIO`, `Dweb.Primitives`, `Dweb.Materials`, `Dweb.Lights`, `Dweb.Cameras`, `Dweb.CSG`, `Dweb.Viewport`, `Dweb.Draw2D`, `Dweb.Render`, `Dweb.UI`, `Dweb.App`).

```
3Dweb/
├── index.html            # layout: splash, topbar (menu de aparência), 2x2 vistas, sidebar, statusbar
├── css/style.css         # tema escuro, grid de vistas, painéis, responsivo
├── fonts/                # fontes locais (woff2) usadas pelo @font-face do CSS
│   ├── space-grotesk-latin.woff2       # interface (subset latino, acentos do pt-BR)
│   ├── space-grotesk-latin-ext.woff2   # interface (subset latino estendido)
│   ├── monofett-latin.woff2            # marca 3Dweb (subset latino)
│   ├── monofett-latin-ext.woff2        # marca 3Dweb (subset latino estendido)
│   ├── OFL.txt                         # licença SIL Open Font License 1.1 (Space Grotesk)
│   └── OFL-Monofett.txt                # licença SIL Open Font License 1.1 (Monofett)
├── js/
│   ├── vendor/three.min.js  # Three.js r128 (build UMD, local, sem CDN)
│   ├── version.js           # Dweb.VERSION    versão exibida (deploy +0.1)
│   ├── i18n.js              # Dweb.I18N       idioma da interface (pt-BR / en): dicionário + aplicação no DOM
│   ├── auth.js              # Dweb.Auth       login Google (GSI) + sessão local + portão de entrada (#auth-overlay)
│   ├── stl-io.js            # Dweb.STLIO      parser + exportador STL
│   ├── model-io.js          # Dweb.ModelIO    parsers 3DS/OBJ/3MF (ZIP+XML, basematerials) + exportadores 3MF/3DS
│   ├── primitives.js        # Dweb.Primitives geometrias básicas
│   ├── materials.js         # Dweb.Materials  catálogo de materiais foscos
│   ├── lights.js            # Dweb.Lights     luzes spot/omni (Three.js, sombra, gabarito) e seus defaults
│   ├── cameras.js           # Dweb.Cameras    câmeras de cena (PerspectiveCamera, frustum, marcadores) e defaults
│   ├── csg.js               # Dweb.CSG        subtração booleana A − B (BSP) entre malhas fechadas
│   ├── store.js             # Dweb.Store      estado, materiais, luzes, câmeras/vistas, histórico (undo/redo), eventos, persistência
│   ├── viewport.js          # Dweb.Viewport   câmeras, navegação, picking, arraste (sólido/pontas de luz/câmera), vista substituída, render
│   ├── draw2d.js            # Dweb.Draw2D     desenho 2D (canvas) + extrusão para BufferGeometry
│   ├── render.js            # Dweb.Render     foto da cena: luz/sombra, normais suaves, piso
│   ├── ui.js                # Dweb.UI         painéis, lista, cores, transformações
│   └── app.js               # Dweb.App        bootstrap, loop, atalhos, ações
├── tests/
│   ├── stl-test.js          # testes do conversor STL (Node puro)
│   ├── tess-test.js         # testes da tesselação das primitivas (Node puro)
│   ├── model-test.js        # testes dos parsers 3DS/OBJ/3MF e das exportações 3MF/3DS (Node puro)
│   ├── csg-test.js          # testes da subtração booleana (volumes, contornos, matrizes e casos-limite; Node puro)
│   ├── i18n-test.js         # testes do dicionário pt → en e da ligação do módulo na interface (Node puro)
│   ├── auth-test.js         # testes do login Google: credencial (JWT), sessão local, portão e interface (Node puro)
│   ├── cdp-lib.js           # cliente CDP mínimo (WebSocket nativo do Node)
│   ├── browser-test.js      # teste de integração no navegador real
│   └── out/                 # screenshots gerados pelos testes (ignorado no git)
├── img/                     # reservado: ícones/texturas
├── memory/dev.md            # este documento
├── package.json             # scripts de teste + versão (sem dependências)
└── .gitignore
```

Ordem de carregamento em `index.html`:
`three` → `version` → `i18n` → `auth` → `stl-io` → `model-io` → `primitives` → `materials` → `lights` → `cameras` → `csg` → `store` → `viewport` → `draw2d` → `render` → `ui` → `app`.

### Renderização (decisão central)

Um **único `WebGLRenderer`** cobre toda a área das vistas. Cada vista desenha seu
retângulo com `setViewport` + `setScissor` + `setScissorTest(true)` e limpa com a
sua própria cor de fundo (uma por vista, vinda de `settings.backgrounds`).
Antes do laço, o canvas inteiro é limpo com a cor do “vão” entre painéis.

Motivo: 4 contextos WebGL independentes estouram o limite do navegador e gastam
memória; scissor é o padrão do Three.js para múltiplas vistas.

### Renderizar uma vista (foto da cena)

- Cada `.vp-head` tem, além de `Tela cheia`, um botão `.vp-render`
  (`data-render="top|front|right|user"`, rótulo **Renderizar**).
- `App.renderView(viewId)` cria (sob demanda) um `WebGLRenderer` auxiliar
  (`exportRenderer`, `preserveDrawingBuffer: true`, `pixelRatio: 1`) com o
  **shadow map ligado** (`Dweb.Render.setup`: `PCFSoftShadowMap`) e renderiza
  a vista em até 1280 px mantendo o aspecto do `.vp-body`, com
  **superamostragem** (`Dweb.Render.SUPERSAMPLE = 2`): o frame sai em 2× e é
  reduzido por `encodeRenderPng()` para suavizar as bordas.
- `js/render.js` (`Dweb.Render`) monta a cena como um estúdio de foto e desfaz
  tudo no fim (`Render.begin(scene, solids, contentBox, photoBox, opts)` /
  `Render.end(state)`; se o módulo não carregar, o render continua sem sombras):
  - as **faces** dos sólidos são sempre desenhadas em modo sólido (o aramado da
    vista de edição é ignorado) e `material.flatShading` é forçado a `false`;
  - **normais suaves por ângulo de dobra** (`SMOOTH_ANGLE = 35°`): uma cópia
    não indexada da malha agrupa cantos coincidentes e soma as normais das
    faces vizinhas com inclinação até o limite — esferas/hemisférios ficam
    redondos e cubos/pirâmides mantêm as quinas duras (malhas acima de
    `SMOOTH_MAX_TRIANGLES = 20000` triângulos e aglomerados acima de 256
    cantos mantêm a normal da face);
  - **luz principal com sombra**: `Store.keyLightObj` é reposicionada acima da
    caixa da foto e o frustum ortográfico da sombra é ajustado aos cantos da
    caixa no espaço da luz (`SHADOW_MAP_SIZE = 2048`, `bias = -0.0005`,
    `normalBias = raio × 0,01`); os sólidos viram `castShadow`/`receiveShadow`;
  - na vista **Usuário** (perspectiva) a luz é **relativa à câmera**
    (`Render.LIGHT_RIG` + `Render.lightDirection(camera)`): alta à esquerda de
    quem olha, então a sombra cai ao lado do objeto em qualquer ângulo da
    vista; nas ortográficas vale a direção fixa do editor;
  - na vista **Usuário**, um `PlaneGeometry` temporário no plano do piso
    (`contentBox.min.y`) com `ShadowMaterial`
    (`GROUND_SHADOW_OPACITY = 0.32`, `depthWrite = false`, `polygonOffset`,
    `renderOrder = 1`) desenha só a **sombra de contato** (o piso em si é
    invisível; a cor de fundo não muda);
  - o enquadramento usa `contentBox` (`vp.frameBox(box, aspect)`, com o
    parâmetro opcional de aspecto de `Viewport.frameBox`), enquanto luz e piso
    usam `Render.photoBox(contentBox, dir)`: a caixa mais a sombra que o
    conteúdo projeta no piso;
  - grade, eixos, arestas (`solid.edges`), realce de seleção e os **gabaritos
    das luzes e câmeras** (`Store.lightHelpersGroup`/`Store.cameraHelpersGroup`)
    ficam ocultos — as luzes (spot e omni) continuam iluminando/projetando sombra
    na foto; se a vista estiver substituída por uma câmera, a foto usa a
    `PerspectiveCamera` dessa câmera (com piso de contato, mesmo em janela
    ortográfica) e o rótulo devolvido ganha o nome da câmera, ex.
    `Superior (Câmera01)`;
  - o `finally` chama `Render.end` (devolve geometria/material das malhas,
    `castShadow`/`receiveShadow`, posição da luz e do target, frustum da câmera
    de sombra, `mapSize`, `bias`, `normalBias` e descarta o shadow map) e
    restaura câmera (target/distance/yaw/pitch/viewHeight), wireframe das
    malhas, arestas, grade/eixos e realces
    (`Store.refreshHighlight()` + `vp.updateCamera(vp.currentAspect())`).
  Devolve `{ viewId, label, width, height, dataUrl }` (PNG em base64).
- `openRenderPreview(viewId)` exibe o resultado no diálogo `#render-overlay`
  (`#render-title`, `#render-meta` com largura × altura, `#render-image`) e
  atualiza o status. Fecha pelo `×`, clique no fundo do overlay, `Esc` ou API
  `App.closeRenderPreview()`. `Salvar PNG` (`#btn-render-save`) baixa
  `3dweb-render-<vista>-<timestamp>.png`. APIs públicas: `App.renderView`,
  `App.openRenderPreview`, `App.closeRenderPreview`, `App.isRenderPreviewOpen`.

### Câmeras e navegação

| Vista | Tipo | Direção (câmera→alvo) | Up | Tela |
| --- | --- | --- | --- | --- |
| Superior | ortográfica | (0,−1,0) | (0,0,−1) | X → , Z ↓ |
| Frontal | ortográfica | (0,0,−1) | (0,1,0) | X → , Y ↑ |
| Lateral | ortográfica | (−1,0,0) | (0,1,0) | Z ← , Y ↑ |
| Usuário | perspectiva 45° | órbita (yaw/pitch/dist) | (0,1,0) | — |

Ortográficas guardam `viewHeight` (unidades de mundo na vertical) + `target`:
zoom multiplica `viewHeight`, pan desloca `target` nos eixos de tela
(colunas 0 e 1 da `matrixWorld`). A perspectiva guarda `distance/yaw/pitch`.

Picking: `Raycaster` com NDC calculado a partir do retângulo **da vista**
(`cameraRect`), não do canvas inteiro.

Pontas de luz (`Viewport.pickLightEnd`): `origin` e `target` de cada luz são
projetados para pixels da vista (`matrixWorldInverse` + `projectionMatrix`,
até `LIGHT_END_PICK_PX = 12` px; pontos atrás da câmera/fora do frustum são
ignorados e a luz **selecionada** tem prioridade). A luz omni não tem `target`,
só a origem (cruz), então apenas essa ponta é clicável/arrastável. No `pointerdown` sem `Ctrl`,
a ponta ganha do sólido: seleciona a luz (`Store.selectLight`, que limpa a
seleção de sólidos) e inicia o arraste `mode: 'light'` (`drag.lightId/lightEnd/
startLightPos`). O arraste reusa `Viewport.dragPlanePoint` (mesmo delta total
× `worldPerPixel` e mesmo Snap por eixo do Mover) e chama
`Store.moveLightEnd(id, end, pos)` — que não grava histórico; o passo
`Mover ponta da luz` entra no `pointerup` (`Viewport.handlePointerUp`). Clicar
no vazio (sem `Ctrl`) limpa a seleção de sólido, de luz e de câmera; `Esc`
(`App`) também chama `Store.selectLight(null)` e `Store.selectCamera(null)`.
O mesmo mecanismo vale para os pontos das câmeras (`pickCameraPoint`,
`mode: 'camera'`, `Mover ponto da câmera`), com prioridade para a câmera/luz
selecionada na disputa por um mesmo pixel.

Arraste de sólido: no `pointerdown` sobre a malha guarda-se o estado do sólido
(`startPos`, `startQuat`, `startScale`, `scaleAxis`, `rotateAxis`,
`startCenter` e `localCenter`), os eixos de tela e o
`worldPerPixel` do momento; o resultado é sempre recalculado a partir do delta
total (evita deriva). O que o arraste faz depende de `settings.editTool` — a
**ferramenta do mouse** escolhida no *Modificar*:

| Ferramenta | Arraste | Regra |
| --- | --- | --- |
| `move` (padrão) | translada no plano da vista | delta × `worldPerPixel` nos eixos de tela; o **snap** arredonda apenas os eixos efetivamente movidos (não “puxa” a profundidade nas vistas ortográficas) com `Store.moveSnapValue`: passo = `snapStep × moveInterval / 10` (intervalo 1–10 no painel *Modificar*; padrão 1 → 0,1 unidade com `snapStep = 1`) |
| `rotate` | gira o sólido no **próprio centro** e no **eixo local** efetivo da vista | ângulo = `(dx + dy) × 0,5°/px` (direita/baixo = sentido positivo) em torno do eixo local efetivo (`Store.getRotateAxis(viewId)`: Frontal X/Y, Lateral Y/Z, Superior X/Z, Usuário X/Y/Z; fixado em `drag.rotateAxis`) girado por `startQuat`; `mesh.quaternion = startQuat × q_eixo` e `mesh.position = startCenter − (localCenter × startScale)` girado por `nextQuat`, mantendo o centro da caixa envolvente parado no mundo; snap arredonda em `snapStep` **graus** |
| `scale` | escala no eixo ativo | `fator = 2^((dx−dy)/160)` (direita/cima cresce, esquerda/baixo reduz), limitado a 0,01–1000; o fator só é aplicado ao eixo de `settings.scaleAxis` (`all` = X, Y e Z; `x`/`y`/`z` = só aquele eixo, os demais mantêm `startScale`); snap não se aplica |

O modelo continua em graus/Euler no painel: atribuir `mesh.quaternion` mantém
`mesh.rotation` sincronizada (o Three.js liga os dois), então os campos numéricos
acompanham o arraste em tempo real via evento `transform-changed`.

### Câmeras de cena (vistas substituídas)

Além das câmeras internas das 4 janelas, o usuário cria **câmeras de cena**
(`js/cameras.js`, `Dweb.Cameras`, carregado antes do Store) pela seção
**Câmeras** da sidebar (`#panel-cameras`). Diferente das luzes, a câmera tem
`position` (de onde olha) e `target` (ponto para onde vê), mais o campo de visão
vertical `fov` (padrão 45°, faixa 10°–120°) — nomes `Câmera01`, `Câmera02`…
—, e o gabarito em `Store.cameraHelpersGroup` (frustum unitário em +Z escalado
pela distância posição→alvo, eixo posição→alvo, cruz na posição e octaedro no
alvo; cor ciano `#4fc3f7`). `Cameras.attach` cria a `THREE.PerspectiveCamera`
(`camera.three`) e o helper; `Cameras.sync` atualiza os dois (recria a geometria
do frustum quando o FOV muda) e `Cameras.dispose` libera.

- **Substituir uma vista:** `Store.cameraViews = { top, front, right, user }`
  guarda o id da câmera exibida em cada janela (`null` = vista original). A API
  é `Store.setCameraView(viewId, cameraId|null)`, `Store.toggleCameraView`,
  `Store.clearCameraViews(cameraId?)` e `Store.getCameraForView(viewId)`; a UI
  oferece 4 botões **Exibir na vista** nos dois painéis (o botão ativo restaura
  a vista original) e **Restaurar vistas originais**. Uma câmera pode ocupar
  várias vistas (cada janela tem no máximo uma câmera); atribuir outra câmera à
  mesma janela substitui a anterior. `App.syncCameraViews()` (eventos
  `camera-views-changed`/`cameras-changed`) chama `Viewport.bindCamera(camera)`
  / `unbindCamera()`, troca o título da janela para `Câmera: <nome>`, o eixo
  para `perspectiva · <fov>°`, marca `.is-camera` e mostra o botão
  **Restaurar** no cabeçalho (`Store.setCameraView(viewId, null)`).
- **Viewport:** a janela substituída passa a usar uma `PerspectiveCamera`
  própria (`boundCameraObj`, com `up = (0,1,0)`) sincronizada a cada frame com
  `camera.position`/`target`/`fov`; a câmera original fica em `baseCamera`.
  Pan, órbita, zoom e `frameBox` são ignorados nessa janela (a posição/alvo/FOV
  vêm da câmera no painel), mas picking/raycast, seleção e arraste de pontos
  continuam funcionando com a câmera da janela. `pickCameraPoint` projeta
  `position`/`target` em pixels (12 px, selecionada com prioridade) e o
  `pointerdown` inicia `mode: 'camera'` (`drag.cameraId/cameraEnd/
  startCameraPos`), reusando `dragPlanePoint` e `Store.moveCameraEnd` (sem
  histórico); no `pointerup` entra um passo `Mover ponto da câmera`.
- **UI/edição:** `Store.addCamera`, `removeCamera`, `selectCamera`,
  `setCameraName`, `setCameraFov`, `setCameraPosition(id, 'position'|'target',
  eixo, valor)`, `moveCameraEnd`; seleção de câmera limpa sólido/luz e
  selecionar sólido/luz limpa a câmera (`clearSelectedCamera`). Excluir uma
  câmera exibida limpa a atribuição e devolve a janela à vista original. O
  painel *Modificar* (`#camera-transform`) espelha nome/badge, FOV, os 6 campos
  de posição/alvo e os botões de vista; a seção Câmeras mostra ainda nome, lista de
  câmeras com tag `SUP/FRT/LAT/USU` e **Nova câmera**/Excluir. Entradas
  inválidas são ignoradas e os campos ressincronizados.
- **Renderizar/Enquadrar:** `App.renderView` oculta `cameraHelpersGroup`,
  renderiza com a `PerspectiveCamera` da janela substituída (com piso de
  contato, pois é perspectiva) e devolve o rótulo com o nome da câmera;
  `Store.contentBounds(false, true)` soma `position` e `target` das câmeras
  (junto com as luzes) para o botão **Enquadrar** e o duplo clique.

### Modelo de dados

```js
// Dweb.Store.solids[i]
{ id: 's1', name: 'Plano01', color: '#b7c2d2', materialId: 'gray',
  mesh: THREE.Mesh,               // MeshPhongMaterial flatShading, DoubleSide
  edges: THREE.LineSegments,      // arestas (modo sólido+aramado)
  highlight: THREE.LineSegments,  // contorno amarelo do sólido selecionado (visível só quando selecionado)
  visible: true, triangles: 48,
  primitive: { kind: 'plane', size: 20, target: 48 }, // null para STL importado
  parts: null }  // composto (Anexar): [{ name, color, materialId, start, count, matrix }]

// Dweb.Store.lights[i] (spot: duas pontas + direção unitária + sentido)
{ id: 'l1', type: 'spot', name: 'Spot01', color: '#ffffff',
  intensity: 1.0, angle: 35, penumbra: 0.35,
  origin: { x: 40, y: 60, z: 40 }, target: { x: 0, y: 0, z: 0 },
  dir: { x: -0.49, y: -0.73, z: -0.49 },  // vetor unitário origem→destino
  sense: 1,                               // +1 emite na origem; -1 emite no destino
  castShadow: true,
  three: THREE.SpotLight,                 // na ponta emissora, alvo na outra ponta
  helper: THREE.Group }                   // gabarito: eixo, cone, marcadores

// Dweb.Store.lights[i] (omni: irradia em todas as direções a partir de origin)
{ id: 'l2', type: 'omni', name: 'Omni01', color: '#ffffff',
  intensity: 1.0,
  origin: { x: 40, y: 60, z: 40 },        // única posição (sem target/dir/sense/ângulo)
  castShadow: true,
  three: THREE.PointLight,                // irradia em todas as direções, distance = 0
  helper: THREE.Group }                   // gabarito: três anéis ortogonais + cruz

// Dweb.Store.cameras[i] (câmeras de cena; vistas substituídas)
{ id: 'c1', name: 'Câmera01', color: '#4fc3f7',
  position: { x: 40, y: 30, z: 60 },       // de onde olha
  target: { x: 0, y: 0, z: 0 },            // ponto para onde vê
  fov: 45,                                 // campo de visão vertical (10..120)
  three: THREE.PerspectiveCamera,          // posição/alvo/fov sincronizados
  helper: THREE.Group }                    // gabarito: frustum, eixo, cruz e octaedro

// Dweb.Store.cameraViews (uma câmera por janela; null = vista original)
{ top: 'c1', front: null, right: null, user: null }

// Dweb.Store.settings (persistido em localStorage 'dweb.settings.v1')
{ backgrounds: { top:'#161b23', front:'#161b23', right:'#161b23', user:'#101419' },
  meshColor:'#b7c2d2', wireColor:'#0d1117', gridColor:'#39434f', accentColor:'#ffb020',
  ambient:0.40, keyLight:0.70,
  displayMode:'shaded',    // shaded | wire | shadedwire
  showGrid:true, snapEnabled:true, snapStep:1, moveInterval:1,
  editTool:'move',         // ferramenta do arraste: move | rotate | scale
  scaleAxis:'all',         // eixo da escala no arraste: all | x | y | z (ciclo do TAB)
  rotateAxis:'y' }         // eixo LOCAL da rotação no arraste: x | y | z (persistido; o eixo efetivo depende da vista, ver ROTATE_AXES_BY_VIEW)
```

Eventos do Store: `solids-changed`, `selection-changed`, `transform-changed`,
`settings-changed`, `display-changed`, `history-changed`, `lights-changed`,
`cameras-changed`, `camera-views-changed`.

### Histórico (Desfazer / Refazer)

O histórico vive em `js/store.js` e é **baseado em estados** (não em comandos
inversos): cada passo é um snapshot leve com metadados, transformação e
**referência** à geometria de cada sólido — as malhas não são copiadas.

- `Store.commit(label, key)` compara a cena atual com o último estado gravado
  (`sameState`: ids, malha por referência, nome, cor, material, visibilidade,
  triângulos, `primitive`, `parts`, posição/quaternion/escala) e só então
  empilha o estado anterior em `undo` (limite `Store.HISTORY_LIMIT = 50`),
  limpa `redo` e emite `history-changed` com `{ canUndo, canRedo, undoLabel,
  redoLabel }`. A **seleção** entra no snapshot restaurado, mas mudar só a
  seleção não cria passo.
- `Store.transaction(label, fn, key)` agrupa mutações de uma ação composta num
  passo só (Anexar, Separar, Duplicar, tesselação, criar primitiva com apoio na
  grade, extrusão 2D) — os commits internos ficam adiados e o rótulo externo
  vence.
- Commits contínuos com a mesma `key` dentro de `HISTORY_COALESCE_MS` (600 ms)
  viram um passo só: é o caso do seletor de cor (`'color:<id>'`) e do slider de
  tesselação (`'tess:<id>'`). O arraste na vista grava **um** passo ao soltar o
  botão (`Viewport.handlePointerUp`), pois `Store.touchTransform` não commita.
- `Store.undo()` / `Store.redo()` devolvem booleano; `Store.canUndo()`,
  `Store.canRedo()` e `Store.getHistoryInfo()` alimentam os botões.
  `Store.resetHistory()` zera tudo e regrava o estado atual como ponto de
  partida (fim de `Store.init` e depois do plano de exemplo, que não é desfazível).
- Restaurar (`applyState`) reaproveita sólidos com o mesmo id (atualiza
  metadados, material, transformação e, se a malha mudou, reconstrói arestas e
  realce) e recria os que faltam (`createSolidFromState`); geometrias trocadas
  ou excluídas passam por `retireGeometry` → `retiredGeometries` e só são
  descartadas (`geometry.dispose()`) em `collectRetiredGeometries`, quando nem
  a cena viva nem nenhum estado de `undo`/`redo`/`current` apontam mais para
  elas — é isso que mantém Ctrl+Z/refazer de tesselação e Anexar/Separar válidos
  sem vazar memória.
- `App.undo()` / `App.redo()` em `js/app.js` emolduram o Store com mensagem de
  status (`Desfeito: <passo>.` / `Refeito: <passo>.`) e redesenho; `Ctrl+Z` /
  `Ctrl+Y` / `Ctrl+Shift+Z` ficam em `bindKeyboard` (os campos de texto mantêm o
  undo nativo). Aparência, câmera da vista, grade/snap, seleção isolada e a
  luz/câmera *selecionada no painel* ficam fora do histórico.
- O snapshot também guarda as **luzes** (`captureLight`: id, `type`, nome, cor,
  intensidade, origem, `castShadow` e, só na spot, ângulo, penumbra, destino,
  vetor de direção e sentido). `applyState` restaura a lista por
  `applyLightsState`: luzes com o mesmo id e tipo são atualizadas, as que faltam
  são recriadas (Three.js + gabarito conforme o tipo), as de tipo diferente são
  descartadas e recriadas, e as que sobraram são descartadas via
  `Lights.dispose` — os ids, tipos e objetos continuam coerentes no
  Ctrl+Z/Ctrl+Y (a omni recriada volta como `PointLight` com anéis).
- O snapshot também guarda as **câmeras** (`captureCamera`: id, nome,
  `position`, `target`, `fov`) e **as vistas substituídas** (`cameraViews`).
  `applyState` restaura por `applyCamerasState` (mesmo id é atualizado; falta
  recria `PerspectiveCamera` + gabarito; sobra é descartada via
  `Cameras.dispose`) e depois `applyCameraViewsState` (ids inexistentes são
  ignorados e a mudança emite `camera-views-changed`, fazendo o App
  religar/desligar as janelas); excluir câmera/vista, trocar a câmera de uma
  janela e restaurar vistas geram passos próprios (`Excluir câmera`,
  `Exibir câmera na vista`, `Restaurar vista original`).

### Luzes (spot e omni: origem/destino, direção, sentido, cor e sombras)

Requisito: um **menu de luzes do tipo spot** em que cada luz é posicionada em
**duas pontas** (origem e destino), permite alterar em cada ponta o **vetor de
direção** e o **sentido**, tem **cor** (padrão **branca**), podem ser criadas
**n luzes** e a luz **produz sombras** nos objetos da cena. Depois foi pedido um
**novo tipo de luz omni** que irradia em todas as direções (subseção própria
abaixo); os dois tipos convivem na mesma lista/painel.

- **Modelo (`Store.lights[i]`, ver acima):** `origin` e `target` são as duas
  pontas (pontos no mundo); `dir` é o **vetor unitário do eixo origem→destino**
  (sempre normalizado); `sense` é o **sentido**: `+1` = a luz sai da origem e
  aponta para o destino, `-1` = sai do destino e aponta para a origem. O
  `THREE.SpotLight` fica na ponta que emite (`sense > 0 ? origin : target`) e o
  `light.target` na outra ponta, então a direção efetiva da luz é `dir × sense`.
- **Criar n luzes:** `Store.addSpotLight(options)` cria uma luz com nome único
  (`Spot01`, `Spot02`… via `Store.nextLightName`), cor `#ffffff`, intensidade
  `1.0`, ângulo `35°`, penumbra `0.35`, pontas padrão `origin (40, 60, 40)` e
  `target (0, 0, 0)`, sentido `+1` e `castShadow: true`. `Store.removeSpotLight`
  exclui e libera os objetos; `Store.selectLight`/`Store.getSelectedLight`
  escolhem a luz do painel (não é passo do histórico). Não há limite de quantidade.
- **Editar cada ponta:** `Store.setLightPosition(id, end, axis, value)` move
  `origin` ou `target` e recalcula `dir = normalize(target − origin)`.
  `Store.setLightDirection(id, end, vector)` normaliza o vetor e preserva o
  comprimento origem↔destino: em `end = 'origin'` a origem fica parada e o
  destino vira `origin + dir × L`; em `end = 'target'` o destino fica parado e a
  origem vira `target − dir × L` (vetor nulo é recusado). `Store.setLightSense`
  / `Store.toggleLightSense` invertem o sentido — o botão `Sentido: Origem →
  Destino` / `Sentido: Destino → Origem` existe nas duas pontas e reflete o
  mesmo estado da luz.
- **No painel *Modificar*:** a luz selecionada vira o **objeto ativo** — `Store.selectLight` limpa a seleção de sólidos (`selectionId/selectionIds`) e `Store.select/selectMany/toggleSelect` e `addSpotLight` desligam a luz (`clearSelectedLight`), então o painel nunca edita sólido e luz ao mesmo tempo. O grupo `#light-transform` (dentro de `#acc-modify-body`) tem **Luz spot** (badge `#modify-light-badge`), o **gauge Potência** (`label.slider-row.light-power` com `#inp-mod-light-intensity`, range 0–5 passo 0.05, e `#out-mod-light-intensity`), as duas pontas com `input.v[data-light][data-axis]` de **posição** e o botão `.light-sense` (`#btn-mod-light-sense`); os mesmos seletores/loops do flyout são reaproveitados (`el.lightVecInputs`/`el.lightSenseButtons`/`el.lightIntensityInputs`/`el.lightIntensityOutputs` incluem `#light-transform`; os sliders de intensidade usam as classes `.light-intensity`/`.light-intensity-out` nos dois painéis), então os dois painéis ficam sempre em sincronia. O gauge chama `Store.setLightIntensity` no `input` (reaplica ao `SpotLight`, atualiza os dois readouts e grava um passo `Intensidade da luz` com coalescência de 600 ms). `syncSelected` mostra/esconde o grupo (e o badge principal usa o nome da luz quando não há sólido); `lights-changed` com tipo `selection`/`add` abre a sanfona *Objetos > Modificar* (`setAccordion('modify', true)`), exceto quando a ação parte da própria seção **Luzes** (`runWithoutModifyJump`, que evita o salto para *Modificar* ao criar/selecionar na lista).
- **Arraste das pontas na vista:** `Viewport.pickLightEnd` (12 px, prioridade da luz selecionada) + `dragLightEnd` (plano da vista, Snap por eixo, `Store.moveLightEnd` sem commit) + `Store.commit('Mover ponta da luz')` no `pointerup`. O marcador em cruz é a **origem** e o octaedro é o **destino**; a outra ponta fica parada e o vetor de direção é recalculado a cada movimento.
- **Enquadrar inclui as luzes:** `Store.contentBounds(onlySelected, includeLights)` soma as pontas (`origin`/`target`) de `Store.lights` ao `Box3` quando `includeLights` é `true` e não há sólido selecionado; `App.frameAll()` (botão **Enquadrar** e `F` sem seleção) e o duplo clique na vista passam `true`, então uma luz afastada dos sólidos também entra na moldura das 4 vistas. O `includeLights` é `false` por padrão de propósito: o enquadramento do **Renderizar** (`App.renderView`) e o `F` com sólido selecionado (`Store.contentBounds(true)`) continuam só com os sólidos (o gabarito da luz não sai na foto).
- **Cor e aparência:** `Store.setLightColor(id, color)` aceita `#rrggbb`/`#rgb`
  (padrão `#ffffff`); `setLightIntensity` (0–5), `setLightAngle` (1–85°) e
  `setLightPenumbra` (0–1) ajustam o cone; `setLightName` renomeia (nome único
  entre as luzes). Cada setter reaplica o estado ao Three.js (`Lights.sync`),
  emite `lights-changed` e grava um passo no histórico (cor/sliders com chave de
  coalescência por luz).
- **Objetos Three.js (`js/lights.js` = `Dweb.Lights`):** `Lights.attach(light)`
  cria o `THREE.SpotLight` (cor, `distance = 0` — sem atenuação/corte por
  distância —, `castShadow`, `shadow.mapSize` 1024², `bias = -0.0005`,
  `normalBias = 0.02`, `shadow.camera.near = 0.5`, `far = L + 200`), o `target`
  e o **gabarito** (`Group` com `axis` eixo origem↔destino, `cone` em linhas a
  partir da ponta emissora e os marcadores `ponta-emissora` (cruz) e
  `ponta-destino` (octaedro)); `Lights.sync(light, selected)` atualiza tudo
  (ponta que emite, frustum da sombra, gizmo destacado quando a luz está
  selecionada no painel) e `Lights.dispose(light)` libera geometrias/materiais e
  o shadow map. O Store mantém `Store.lightsGroup` (luzes + alvos) e
  `Store.lightHelpersGroup` (gabaritos) na cena.
- **Sombras no editor:** o renderer principal (`App.init`) passa a ligar
  `shadowMap` (`THREE.PCFSoftShadowMap`) com `autoUpdate = false`; o laço de
  render marca `shadowMap.needsUpdate = true` uma vez por frame, então as 4
  vistas compartilham o mesmo shadow map (e não um por vista). As malhas dos
  sólidos nascem com `castShadow = true` e `receiveShadow = true`
  (`Store.addGeometry`/`createSolidFromState`), então as luzes (spot e omni)
  projetam sombras entre os objetos da cena. No **Renderizar** (foto) os
  gabaritos são ocultados (`App.renderView`) e as luzes continuam participando
  da cena.
  `App.getRenderer()` expõe o renderer principal.
- **UI (`index.html`/`js/ui.js`):** a seção **Luzes** (`#panel-lights`,
  `data-acc="lights"`) vive na sanfona da sidebar (fora do menu principal;
  aberta pelo cabeçalho ou por `Dweb.UI.openLights()`): `#light-list` com linhas
  `.light-row` (`spot`/`omni`; swatch da cor, nome, chip `.light-kind` **OMNI**
  e botão de excluir), `#btn-light-add` (**Nova luz** — spot),
  `#btn-light-omni-add` (**Nova omni**), `#btn-light-remove` (**Excluir**,
  desabilitado sem luz selecionada), `#light-count` e o editor `#light-editor`
  com nome (`#inp-light-name`), cor (`#inp-light-color`), sliders
  (`#inp-light-intensity` com `class="light-intensity"`/`class="light-intensity-out"`,
  `#inp-light-angle` e `#inp-light-penumbra` com `out-light-*`; o de intensidade
  é espelhado pelo gauge do painel *Modificar*) e os grupos **Origem** e
  **Destino** (`.light-end[data-light-end]`), cada um com `input.v[data-light]
  [data-field="position|direction"][data-axis=x|y|z]` e o botão `.light-sense`
  (`#btn-light-sense-origin`/`#btn-light-sense-target`). A seção fecha pelo
  cabeçalho da sanfona ou por `Dweb.UI.closeLights()`; clicar fora/Esc não fecha
  (só menu/flyouts); `Dweb.UI.refresh()` também sincroniza a lista/editor
  (`syncLights`). Criar ou selecionar uma luz na própria seção não salta para
  *Modificar* (`runWithoutModifyJump`), mas selecionar uma ponta na vista/API
  abre *Objetos > Modificar*.
  Os campos exclusivos da spot (ângulo, penumbra, direção, grupo Destino e
  botões de sentido, nos dois painéis) levam `data-spot-only` e são ocultados
  quando a luz selecionada é omni (`el.lightSpotOnly`); o título da origem vira
  **Posição** (`el.lightOriginTitles`) e as dicas da seção Luzes/Modificar
  (`#light-editor-hint`/`#mod-light-hint`) trocam pelo texto da omni.

### Luzes omni (irradiam em todas as direções)

- **Modelo:** luz `type: 'omni'` tem só `origin` (posição), `color`,
  `intensity`, `castShadow`, `three` e `helper` — não tem `target`, `dir`,
  `sense`, `angle` nem `penumbra`. `Dweb.Lights.isOmni(light)` identifica o tipo
  (luzes antigas sem `type` são tratadas como spot).
- **Criação:** `Store.addOmniLight(options)` (mesmo núcleo `addLight` de
  `addSpotLight`): nome automático `Omni01`, `Omni02`… via
  `Store.nextLightName('Omni')` (contador próprio por prefixo), cor `#ffffff`,
  intensidade `1.0`, origem padrão `(40, 60, 40)`, sombra ligada e passo
  `Adicionar luz omni` no histórico; exclusão grava `Excluir luz omni`.
- **Edição:** `Store.setLightPosition(id, 'origin', axis, value)`,
  `Store.moveLightEnd(id, 'origin', pos)` e `Store.setLightColor/Intensity/Name`
  funcionam normalmente; `setLightAngle`, `setLightPenumbra`,
  `setLightDirection`, `setLightSense` devolvem `false`, `toggleLightSense`
  devolve `0` e `setLightPosition/moveLightEnd` com `end = 'target'` devolvem
  `false` (a omni não tem ponta de destino). Na vista só a origem (cruz) é
  pegada/arrastada; o arraste grava um passo `Mover ponta da luz`.
- **Objetos Three.js (`js/lights.js`):** `Lights.attach` cria um
  `THREE.PointLight` sem `target`, `distance = 0` (irradiação constante em todas
  as direções), `decay = 1`, `castShadow`, `shadow.mapSize` 512² (mapa cúbico
  de 6 faces, `Lights.OMNI_SHADOW_MAP_SIZE`), `bias = -0.0005`,
  `normalBias = 0.02`, `shadow.camera.near = 0.5` e
  `far = Lights.OMNI_SHADOW_FAR` (500). O gabarito é um `Group` com três
  circunferências ortogonais (`userData.rings`, raio 8, `Lights.OMNI_RING_RADIUS`)
  e a cruz do marcador (`userData.sourceMarker`) em `origin`; `Lights.sync`
  desvia para `syncOmni` (posição, cor, intensidade, sombra e destaque quando
  selecionada) e `Lights.dispose` libera tudo. O Store só adiciona o alvo ao
  `lightsGroup` quando `light.three.target` existe (omni ocupa 1 nó; spot 2).
- **No *Modificar* e na UI:** a omni usa o mesmo grupo `#light-transform`, com o
  gauge **Potência**, a **Posição** (X/Y/Z) e o botão de excluir; o gauge e o
  slider do flyout continuam sincronizados por `lightIntensityInputs/Outputs`.
  O badge/títulos usam o tipo (`Luz omni selecionada`), a lista mostra o chip
  **OMNI** e o enquadramento soma só a origem ao `Box3` (`light.target` ausente).
- **Histórico:** `captureLight` inclui `type` e só grava os campos da spot
  quando for spot; `sameLight` compara o tipo; `createLightFromState` reconstrói
  `PointLight` + anéis quando `type === 'omni'` (e `applyLightsState` recria a
  luz se o tipo mudou).

### Materiais foscos (por objeto)

`js/materials.js` expõe `Dweb.Materials` com o catálogo `LIST` de 7 materiais
foscos — **Azul, Amarelo, Verde, Vermelho, Branco, Cinza e Preto** — cada um com
`{ id, name, color, shininess, specular }` (`MATTE`: `shininess: 4`,
`specular: '#0c0e11'`; o Cinza usa `#b7c2d2`, a cor padrão histórica das malhas).
API: `get(id)`, `has(id)`, `findByColor(color)`, `idForColor(color)`,
`nameOf(id)`, `finishOf(id)`, `CUSTOM_ID` (`'custom'`) e `CUSTOM_FINISH`
(`shininess: 24`, `specular: '#1f2429'`, acabamento das cores personalizadas).

- Cada sólido guarda `materialId` (id do catálogo ou `'custom'`). O material é
  aplicado por `Store.setSolidMaterial(id, materialId)` (retorna `false` para
  sólido/material inexistente), que troca `solid.color`, `solid.mesh.material.color`,
  `shininess` e `specular`; `Store.setSolidColor` escolhe o material equivalente
  pela cor ou marca `custom`; `applyColorToAll` faz o mesmo em todos.
- `addGeometry` aceita `options.material` (prioritário) ou resolve o material
  pela `options.color`; duplicar, anexar e separar preservam `materialId` das
  partes (ao separar, o material de cada elemento é restaurado).
- Na UI, a paleta `#material-swatches` (gerada de `Materials.LIST`) tem 7 botões
  `.material-swatch` com `aria-pressed`; o nome do material atual aparece em
  `#material-name` (`Personalizado` fora do catálogo). A paleta e a **Cor
  personalizada** (`#inp-mesh-selected`) ficam no flyout `#panel-materials`,
  aberto pelo item **Materiais…** do menu principal (`Menu → Materiais…`);
  `#material-target` indica o sólido em edição. Em *Propriedades*, o resumo
  `#prop-material-name` e o botão **Escolher…** (`#btn-obj-materials`) abrem o
  mesmo flyout. API: `Dweb.UI.openMaterials()`, `Dweb.UI.closeMaterials()`.

### Tesselação por sólido (nº de triângulos)

Requisito: o usuário escolhe **quantos triângulos** as faces do sólido têm
(slider 48–1600 no painel de propriedades) e a malha é reconstruída na hora.

Como as primitivas do Three.js têm tesselação **discreta**, `Primitives.plan()`
procura a combinação de segmentos que chega mais perto do alvo (busca com
penalidade de "aspecto" para não gerar malhas degeneradas, ex.: esfera com
800 colunas e 2 faixas). Contagens reais:

| Primitiva | Fórmula (`c/r/w/h` = segmentos) | Erro máximo no alvo |
| --- | --- | --- |
| plano | `12·cols·rows` (mesma `buildBox`, 20×0,05×20) | 18 triângulos |
| cubo | `12·cols·rows` (grade por face) | 18 triângulos |
| paralelepípedo | `12·cols·rows` (mesma `buildBox`, 20×12×16) | 18 |
| prisma (6 lados) | `12·(h+1)` (lateral 2·6·h + tampas 2·6) | 6 |
| esfera | `2·w·(h−1)` | 3 |
| cone | `n·(2·h+1)` (ápice já triangular) | 1 |
| hemisfério | `2·w·h` (calota `w·(2h−1)` + tampa `w`, `h ≥ 2`) | 3 |
| pirâmide (4 lados) | `4·(2·h+1)` | 4 |
| cilindro | `2·r·(h+1)` (lateral `2·r·h` + tampas `2·r`) | 3 |
| toro | `2·r·t` (`t` múltiplo de 4 para caixa exata em X/Z) | 4 |

- **Padrões** (`Primitives.DEFAULT_TRIANGLES`) preservam o aspecto original:
  plano 48, cubo 48 e paralelepípedo 48 (grade 2×2 por face, coplanar → visual
  idêntico ao sólido liso), prisma 48 (hexagonal com 3 anéis), esfera 1368
  (36×20), cone 108 (36×1), hemisfério 720 (36×10), pirâmide 52 (4 lados, 6
  anéis — menor contagem possível acima do mínimo), cilindro 792 (radial 36 ×
  altura 10) e toro 864 (tubo 12 × anel 36).
- `Primitives.SHAPES` é a **única fonte** da lista de sólidos do item
  **Criar** da sanfona (`#shape-list`): `{ kind, label }` na ordem **plano**,
  cubo, paralelepípedo, prisma, esfera, cone, hemisfério, pirâmide, cilindro,
  toro.
- O **plano** (`kind: 'plane'`) é um quadrado fino fechado (exportável em STL):
  lado `size` em X/Z e espessura **fixa** `Primitives.PLANE_THICKNESS = 0,05`
  (não depende do `size`; 20 × 0,05 × 20 no tamanho padrão), montado com
  `buildBox`. `App.seedExample` cria o `Plano01` como objeto default com
  `SEED_PLANE_SIZE = 40` — **escala 2** do lado padrão da primitiva
  (40 × 0,05 × 40) —, sempre cinza via
  `Primitives.DEFAULT_MATERIALS.plane = 'gray'`; `App.addPrimitive` também
  aplica esse material ao plano criado pela lista (os demais sólidos continuam
  usando a cor padrão das malhas).
- `Primitives.createTessellated(kind, size, target)` grava em `geometry.userData`
  a receita (`source/kind/size/target/segments`) e o sólido guarda
  `primitive = { kind, size, target }` (via `Primitives.descriptor`).
- `Store.setTriangles(id, target)` re-tessa e `Store.replaceGeometry()` troca a
  geometria preservando transformação, cor, arestas e caixa de realce
  (descarta a antiga com `dispose`). Duplicar copia a receita.
- O **cubo**, o **paralelepípedo** e o **plano** não podem usar `BoxGeometry`
  (não tem subdivisões): `buildBox(dims, cols, rows)` monta as 6 faces em
  grade, **sem index**, com normais por face e dimensões por eixo.
- O **hemisfério** é montado à mão: calota (`SphereGeometry` com
  `thetaLength = π/2`) convertida para **não indexada** + leque da tampa plana
  em `y = 0` (normal −Y), unidos por `mergeNonIndexed()`.
- **Prisma** e **pirâmide** têm o polígono da base fixo (6 e 4 lados); o slider
  subdivide a altura em anéis **coplanares**, então a silhueta não muda. A
  pirâmide é um `ConeGeometry` de 4 lados girado 45° para a base ficar alinhada
  aos eixos.
- O **cilindro** usa `CylinderGeometry` (diâmetro e altura = `size`); o **toro**
  usa `TorusGeometry` deitado no plano XZ (`rotateX(π/2)`), com diâmetro externo
  = `size`, raio do tubo `size × TORUS_TUBE_RATIO` (`0,125` → 2,5 em 20) e raio
  maior `size/2 − tubo` (7,5 em 20 → caixa 20 × 5 × 20). Ambos são fechados,
  exportáveis em STL e re-tesseláveis pelo mesmo slider.
- Malhas **importadas de STL** não têm receita: o slider fica desabilitado e o
  painel avisa que a contagem vem do arquivo.

### UI: menu de aparência, sanfona da sidebar e propriedades

Decisão de produto: a **sidebar** guarda o que muda com a seleção e a edição da
cena — o menu **Objetos** (com a sub-sanfona *Criar* / *Modificar*), **Luzes**,
**Câmeras**, propriedades e lista de sólidos — e a **aparência** (cores, fundo,
iluminação) migrou para um *menu* da topbar, que abre um painel flutuante
(`#panel-colors`).

```
#topbar
└── #app-menu (.menu)
    ├── #btn-menu              aria-expanded alterna com o dropdown
    ├── #menu-dropdown         [data-menu=import-model|draw2d|materials|appearance|reset-appearance|about]
    ├── #panel-materials.flyout aberto pelo item "Materiais…" (paleta fosca + cor personalizada)
    └── #panel-colors.flyout    aberto pelo item "Cores & fundo…"
```

- `#panel-colors` e `#menu-dropdown` começam com o atributo `hidden`
  (`[hidden]{display:none!important}` no CSS garante que o tema não sobrescreva).
- Fecham ao clicar fora (`pointerdown` em documento, ignorando cliques dentro de
  `#app-menu`) e com `Esc`; o `keydown` de `Esc` do UI usa `stopPropagation` para
  **não** desmarcar o sólido ao fechar o painel. A sidebar (incluindo as seções
  Luzes/Câmeras) não fecha com clique fora/Esc.
- API exposta para atalhos/testes: `Dweb.UI.openColors()`, `Dweb.UI.closeColors()`,
  `Dweb.UI.openMaterials()`, `Dweb.UI.closeMaterials()`, `Dweb.UI.openLights()`,
  `Dweb.UI.closeLights()`, `Dweb.UI.openCameras()`, `Dweb.UI.closeCameras()`,
  `Dweb.UI.openModelImport()` (clica no input oculto `#model-input`),
  `Dweb.UI.toggleMenu()`.
  Abrir um flyout fecha os outros e o dropdown; `openLights/openCameras` abrem a
  seção correspondente da sidebar e fecham só o menu/dropdown.

A **sidebar** (coluna da direita) é uma **sanfona** (`#sidebar-accordion`) com três
itens externos — **Objetos** (que contém a sub-sanfona `#objects-accordion` com
*Criar* e *Modificar*), **Luzes** e **Câmeras** — seguida dos painéis de
propriedades e da lista:

```
#sidebar
├── #sidebar-accordion            (.accordion; itens externos .acc-item[data-acc=objects|lights|cameras])
│   ├── #panel-objects "Objetos"  -> #acc-objects-body > #objects-accordion (.acc-subaccordion)
│   │   ├── #panel-create   "Criar"     -> #acc-create-body > #shape-list
│   │   └── #panel-modify   "Modificar" -> #acc-modify-body
│   │       ├── #modify-empty   aviso sem seleção
│   │       ├── #obj-transform  (oculto sem seleção)
│   │       │   ├── #tool-picker-group "Ferramenta do mouse"
│   │       │   │      #tool-picker > .tool-btn[data-tool=move|rotate|scale]
│   │       │   ├── #modify-accordion (.acc-subaccordion das subfunções)
│   │       │   │   ├── #tool-move    [data-acc=move]    "Mover"      intervalo 1–10 + posição X/Y/Z
│   │       │   │   ├── #tool-rotate  [data-acc=rotate]  "Rotacionar" graus X/Y/Z
│   │       │   │   ├── #tool-scale   [data-acc=scale]   "Mudar escala" uniforme + X/Y/Z
│   │       │   │   └── #tool-combine [data-acc=combine] "Combinar sólidos" Anexar / Separar / Subtrair
│   │       │   └── #btn-obj-reset "Zerar transformação"
│   │       ├── #light-transform   luz selecionada (Potência, Origem/Destino; oculto sem luz)
│   │       └── #camera-transform  câmera selecionada (FOV, Posição/Alvo, Exibir na vista; oculto sem câmera)
│   ├── #panel-lights  "Luzes"    -> #acc-lights-body  (light-picker + #light-editor)
│   └── #panel-cameras "Câmeras"  -> #acc-cameras-body (camera-picker + #camera-editor)
├── #panel-props   propriedades do sólido selecionado (oculto sem seleção)
│                  nome, resumo do material + botão Escolher… (abre o flyout),
│                  dimensões, triângulos, duplicar/excluir
└── .panel.grow    lista de sólidos (#obj-list)
```

- **Sanfona de uma seção por vez em cada nível.** Cada item é `section.acc-item`
  com `data-acc` (`objects`/`lights`/`cameras` nos externos; `create`/`modify`
  nos internos; `move`/`rotate`/`scale`/`combine` nas subfunções do *Modificar*),
  `data-open`, classe `.open` e um `button.acc-toggle`
  (`aria-expanded` + `aria-controls`) com a seta `.acc-caret`. O corpo é
  `.acc-body` e a visibilidade usa o atributo `hidden`.
  `setAccordion(name, open)` (exposto como `Dweb.UI.setAccordion`) abre o item
  pedido e fecha os demais do mesmo nível; abrir `create`/`modify` mantém/abre
  *Objetos*; abrir uma subfunção (`move`…`combine`) mantém/abre
  *Objetos > Modificar*; clicar no cabeçalho aberto recolhe a seção.
- **Sub-sanfona do *Modificar* (`#modify-accordion`):** os quatro grupos
  `#tool-move`, `#tool-rotate`, `#tool-scale` e `#tool-combine` são itens
  `section.acc-item.tool-group` (cada um com `h3.acc-head` + `button.acc-toggle`
  e `div.acc-body`), então **só os parâmetros da subfunção escolhida ficam
  abertos** — `Combinar sólidos` (botões Anexar/Separar/Subtrair) é uma
  subfunção como as outras. O `#tool-picker` (*Ferramenta do mouse*) e o botão
  `#btn-obj-reset` ficam fora da sub-sanfona, sempre visíveis.
  `syncTool()` → `syncModifySub(tool)` deixa aberto o grupo da ferramenta ativa
  (`data-active-tool` continua espelhado em `#obj-transform`); clicar no
  cabeçalho de *Mover* / *Rotacionar* / *Mudar escala* também escolhe a
  ferramenta do mouse (`App.setEditTool`), e *Combinar sólidos* abre os botões
  sem trocar a ferramenta.
- Estado inicial: **Objetos** e **Criar** abertos; *Modificar*, *Luzes* e
  *Câmeras* fechados. Selecionar um sólido **não** mexe na sanfona (criar vários
  sólidos seguidos não fecha o *Criar*); o cabeçalho do *Modificar* mostra o nome
  do sólido selecionado (`#modify-badge`, `—` sem seleção).
- Adicionar ou selecionar luz/câmera **dentro da própria seção** mantém *Luzes* /
  *Câmeras* aberta (`runWithoutModifyJump`); uma seleção vinda da vista ou de
  chamada direta ao Store abre *Objetos > Modificar*.
- Os sólidos do *Criar* continuam vindo de `Primitives.SHAPES` (`#shape-list`);
  clicar cria o sólido (`App.addPrimitive`).

`#panel-props` (sidebar) é controlado por `syncSelected()`: oculto quando não há
seleção, visível com seleção, preenchendo `#obj-badge` (nome), `#obj-dims`
(bounding box × escala, 2 decimais) e `#obj-tris` (triângulos, em pt-BR — é a
contagem **real** da malha, que pode diferir do alvo do slider). O slider
`#inp-obj-tris` (48–1600, `syncTessellation`) só é habilitado para primitivas;
`#tess-hint` explica o caso de STL importado. A paleta do material do sólido
selecionado (`#material-swatches`/`#material-name`) e a cor personalizada
(`#inp-mesh-selected`) vivem no flyout `#panel-materials` do menu principal;
*Propriedades* mostra o resumo (`#prop-material-name`) e o botão `#btn-obj-materials`
para abri-lo. A cor **padrão** das malhas continua no painel de aparência.

Transformações do sólido selecionado (dentro do *Modificar*, `#obj-transform`):
`Mover` tem `Posição` (X/Y/Z), `Rotacionar` tem os graus (X/Y/Z) em `.vec-row`
e `Mudar escala` tem quatro campos — `#inp-obj-scale` (uniforme: aplica o mesmo
valor em X, Y e Z), `#inp-obj-scale-x`, `-y` e `-z` (por eixo). `applyScale()`
usa `Store.touchTransform` e o campo uniforme fica **vazio** (placeholder
"mista") quando os eixos diferem. Escala mínima 0,001 para não degenerar a
malha. Sem seleção, `#obj-transform` fica oculto e `#modify-empty` avisa.

O primeiro grupo do `#obj-transform` é o `#tool-picker` (*Ferramenta do mouse*):
`button.tool-btn[data-tool]` com `aria-pressed`. Clicar chama
`App.setEditTool()` → `Store.setEditTool()` → `settings.editTool` (persistido em
`localStorage` junto com a aparência) e `syncTool()` reflete o estado nos botões,
em `#obj-transform[data-active-tool]` (barra de destaque no grupo correspondente)
e em `#viewports[data-tool]` (cursor do `.vp-body`). Atalhos `V` / `R` / `S`.
Tanto os campos numéricos quanto o arraste com o mouse agem no **mesmo** sólido
selecionado — são dois caminhos para a mesma transformação.

Escala por eixo (`settings.scaleAxis`, padrão `'all'`): com a ferramenta
**Escalar** ativa, `Tab` cicla **Todos → X → Y → Z → Todos** (`Shift+Tab` volta)
via `App.cycleScaleAxis()` → `Store.cycleScaleAxis()`; o `keydown` global só
intercepta o `Tab` nesse caso (com Mover/Rotacionar, ou digitando num campo, o
`Tab` continua navegando). Cada `.vp-pane` tem uma etiqueta sobreposta
`.vp-scale-tag` no canto inferior esquerdo (`data-axis`, texto `Escala: Todos` /
`Escala: X` / `Escala: Y` / `Escala: Z`) que `syncTool()` mostra **somente** com
a ferramenta Escalar, mais forte na vista ativa, e `#viewports[data-scale-axis]`
espelha o valor. O eixo é fixado no `pointerdown` (`drag.scaleAxis`): trocar de
eixo com `Tab` vale para o próximo arraste. A escala é sempre nos eixos
**locais** do sólido (`mesh.scale`), independendo da rotação.

Rotação por eixo local (`settings.rotateAxis`, padrão `'y'`) com eixos
permitidos por vista (`Store.ROTATE_AXES_BY_VIEW`): o eixo da própria vista
ortográfica fica de fora — **Frontal** (vista do eixo Z) usa **X/Y**,
**Lateral** (vista do eixo X) usa **Y/Z**, **Superior** (vista do eixo Y) usa
**X/Z**; a vista **Usuário** e uma janela substituída por câmera livre usam
**X/Y/Z**. Com a ferramenta **Rotacionar** ativa, `Tab` cicla apenas entre os
eixos permitidos da vista ativa (`Shift+Tab` volta) via `App.cycleRotateAxis()`
→ `Store.cycleRotateAxis(step, viewKey)`; o `keydown` global só intercepta o
`Tab` com Escalar ou Rotacionar (com Mover, ou digitando num campo, o `Tab`
continua navegando). `Store.getRotateAxesForView(viewId)` devolve a lista
permitida e `Store.getRotateAxis(viewId)` o eixo efetivo: se o valor persistido
for o eixo excluído daquela vista, cai no primeiro permitido (ex.: `y`
persistido na Superior vira `x`). Cada `.vp-pane` tem a etiqueta
`.vp-rotate-tag` (`data-axis`, texto `Rotação: X/Y/Z`) que fica visível
**somente** com Rotacionar, mais forte na vista ativa, mostrando o eixo efetivo
**daquela** vista; `#viewports[data-rotate-axis]` espelha o eixo efetivo da
vista ativa. O eixo é fixado no `pointerdown` (`drag.rotateAxis`): trocar com
`Tab` vale para o próximo arraste. O eixo girado é sempre o **local do sólido**
(`startQuat` aplicado ao vetor unitário X/Y/Z), no eixo permitido pela vista; o
pivô é o centro geométrico da caixa envolvente da malha em espaço local
(`solidLocalCenter`) transformado em mundo (`solidWorldCenter`), e a posição da
malha é compensada a cada passo para que esse centro fique parado. O gesto usa
um único escalar `(dx + dy)`, então horizontal e vertical giram no mesmo eixo
(sentido positivo para direita/baixo).

O **cursor** também acompanha o eixo: `Viewport.scaleCursor(axis, solid)` projeta
o eixo local do sólido (girando-o pelo quaternion da malha) nos eixos de tela
**de cada vista** (`screenAxes()`), e `Viewport.updateScaleCursor()` grava o
resultado em `.vp-body[data-scale-cursor]` (o CSS escolhe a seta):

| `data-scale-cursor` | cursor CSS | quando |
| --- | --- | --- |
| `ew` | `ew-resize` | eixo dominante na horizontal da vista (X na Frontal, Z na Lateral…) |
| `ns` | `ns-resize` | eixo dominante na vertical (Y na Frontal, Z na Superior…) |
| `nesw` / `nwse` | `nesw-resize` / `nwse-resize` | eixo diagonal na vista (vista Usuário, sólido girado) |
| `depth` | `all-scroll` | eixo quase perpendicular à vista (componente no plano < 0,2) |
| *(sem atributo)* | `ns-resize` (`data-tool="scale"`) | eixo `all`, sem seleção ou outra ferramenta |

O atributo é atualizado em três frentes: `updateCamera()` (orbitar, enquadrar,
redimensionar), `pointerdown`/`pointerup` (durante o arraste vale o eixo travado
`drag.scaleAxis`) e os eventos do Store (`settings-changed`, `selection-changed`,
`transform-changed`) via `App.bindStoreEvents()`. `updateScaleCursor()` guarda o
último código em `this._scaleCursor` e só mexe no DOM quando muda.

### Anexar e Separar (sólidos compostos)

No grupo **Combinar sólidos** do *Modificar* (`#tool-combine`, dentro de
`#obj-transform`), três botões: `#btn-obj-attach` (**Anexar**),
`#btn-obj-detach` (**Separar**) e `#btn-obj-subtract` (**Subtrair**). A seleção
agora é **ordenada**:
`Store.selectionIds` guarda os ids marcados e `Store.selectionId` continua
sendo a **âncora** (o primeiro marcado) — o sólido que o painel edita e a base
da fusão.

- `Store.select(id)` (seleção simples), `Store.toggleSelect(id)` (soma/retira,
  usado pelo `Ctrl+clique` na vista e na lista), `Store.selectMany(ids)`,
  `Store.getSelection()` (sólidos na ordem) e `Store.isSelected(id)`.
  Na vista, `Ctrl+clique` num sólido só mexe na seleção (não inicia arraste);
  no vazio com `Ctrl` mantém a seleção e faz pan.
- `Store.attachSelected()` — exige 2+ selecionados. A base mantém id, nome,
  cor, transformação e material; as demais geometrias são levadas para o
  espaço local da base (`inversa(matrixWorld da base) × matrixWorld da parte`)
  e fundidas em **um** `BufferGeometry` não indexado (`mergeParts`: posição e
  normal transformadas; geometrias indexadas são expandidas). Cada elemento
  vira uma **faixa contígua** registrada em `solid.parts`:
  `{ name, color, start, count, matrix }` (matriz relativa à base, sem cópia
  da malha). O composto fica com `primitive = null` (slider travado,
  `#tess-hint` explica) e os demais sólidos são removidos.
- `Store.detachSelected()` — exige um composto (`parts.length ≥ 2`). Recorta
  cada faixa com `sliceGeometry(..., inversa(part.matrix))` (volta às
  coordenadas originais), remove o composto e recria um sólido por parte com o
  nome/cor originais (`Store.uniqueName` resolve colisões); a transformação é
  `matrixWorld do composto × part.matrix` decomposta em posição/quaternion/
  escala, então mover/girar/escalar o composto antes é preservado. O primeiro
  elemento criado fica selecionado.
- Duplicar copia `parts` (a cópia continua separável). A lista mostra todos os
  selecionados (`.obj-row.selected`) e o badge do *Modificar* mostra `Base +N`.
  **Anexar** só habilita com 2+ selecionados; **Separar** só para compostos.
  Ações: `App.attachSelected()` / `App.detachSelected()` (a statusbar avisa).
- Limite: fundir não é união booleana (vértices não são soldados) e o composto
  exibe a cor da base até ser separado.

### Subtração booleana (A − B)

- **Mecânica:** selecione o **primeiro** sólido (base, `A`) com um clique e
  some o **segundo** (ferramenta, `B`) com `Ctrl+clique` — na vista ou na lista.
  O botão **Subtrair** (`#btn-obj-subtract`, dentro de `#tool-combine`) só
  habilita com **exatamente dois** selecionados e mostra no `title` quem é a
  base e quem é a ferramenta. A operação retira de `A` o volume que ele tem em
  comum com `B`; `B` é removido e `A` permanece selecionado.
- **Módulo `js/csg.js` (`Dweb.CSG`, carregado antes do Store):** CSG por árvore
  BSP (planos/polígonos convexos, `EPSILON` proporcional à diagonal das malhas).
  `CSG.subtractGeometry(geometryA, geometryB, matrixA?, matrixB?)` converte as
  malhas (indexadas ou não) em polígonos, aplica as matrizes opcionais (posição
  + normal), executa `CSG.subtract` e triangula o resultado em leque numa
  `BufferGeometry` não indexada (`position` + `normal`, `userData.source =
  'boolean'`, `operation = 'subtract'`). Triângulos degenerados são descartados;
  sem resultado (sólido inteiramente contido na ferramenta) devolve `null`.
- **`Store.subtractSelected()`:** exige `selectionIds.length === 2`; confere a
  interseção das caixas no mundo (evita operação inútil), leva `B` ao espaço
  local de `A` (`inversa(matrixWorld de A) × matrixWorld de B`) e opera em `A`
  local — a transformação de `A` (posição/rotação/escala) fica intacta. Em
  transação única (`Subtrair sólidos`): limpa `primitive`/`parts` da base,
  substitui a geometria (`Store.replaceGeometry`), remove a ferramenta
  (`Store.removeSolid`), seleciona `A` e emite `solids-changed` com
  `type: 'subtract'`. Falhas não alteram a cena e deixam o motivo em
  `Store.getBooleanError()` (seleção errada, sem interseção, resultado vazio ou
  erro do CSG).
- **`App.subtractSelected()`:** statusbar com `"Base" − "Ferramenta": N
  triângulos.` ou a mensagem de erro; a UI escuta o clique do botão e
  sincroniza `disabled`/`title` em `syncSelected()`. A lista/undo/redo funcionam
  normalmente (um `Ctrl+Z` devolve `A` e `B` com as malhas originais).
- **Limites:** a malha é tratada como sólido fechado (malhas abertas ou não
  manifold podem gerar resultados inesperados); o resultado usa a cor/material
  da base (não preserva cores internas de compostos) e perde a receita de
  primitiva/tesselação e as partes do **Anexar**. Não há união nem interseção
  booleanas nesta versão.

---

### Módulo 2D (desenho de perfil + extrusão)

- **Abertura:** item **Desenho 2D…** (`data-menu="draw2d"`) no topo do menu da
  topbar chama `Draw2D.open()`. O overlay (`#draw2d-overlay` + `#draw2d-dialog`)
  cobre as 4 vistas com um `<canvas id="draw2d-canvas">` 2D comum (não é objeto
  Three.js); fechado fica `hidden` e o desenho é preservado entre aberturas.
  Fecha por `Esc` (primeiro cancela o traço pendente/arraste, depois fecha), pelo
  botão `×` ou por clique no fundo do overlay. Enquanto aberto, `App` ignora os
  atalhos globais (vista/teclado) e os eventos do canvas não chegam ao WebGL.
- **Modelo:** `sketch = { vertices:[{id,x,y}], segments:[{id,a,b}] }` em
  coordenadas de mundo 2D (unidades iguais às do 3D, snap global do
  `Store.snapValue`/`settings.snapStep`). `(u,v)` do desenho vira `(x,z)` no 3D.
  Vértices próximos (< 0,35) são reaproveitados, o que fecha contornos feitos
  com retas; vértices sem segmento são podados.
- **União de vértices (weld):** dois vértices a até `MERGE_TOLERANCE` (0,35
  unidade) um do outro são unidos — o mais antigo permanece na posição e absorve
  o outro (`mergeVertices` reescreve os segmentos do absorvido, descarta laços
  `a === b` e segmentos duplicados e poda órfãos). Acontece: (a) ao criar retas
  cujos endpoints caem perto de vértices existentes (`findOrCreateVertex`);
  (b) ao criar quadrado/círculo sobre vértices já existentes ou ao colocar uma
  ponta do arco sobre eles
  (`polygonVertices` — só reaproveita vértices anteriores, para um polígono
  pequeno não colapsar entre si, ex.: círculo de raio 0,5 continua com 32
  vértices); (c) em `Draw2D.moveVertex` quando o destino fica a até 0,35 de
  outro vértice; (d) ao arrastar com **Mover vértice** e soltar: ímã de
  `MERGE_HIT_PX` (8 px) ou 0,35 unidade, com o alvo destacado em verde
  (`mergeTargetId`) e o vértice arrastado encostando nele ao vivo, status
  “Vértices unidos.” e união só quando houve movimento (`drag.moved`).
  `Draw2D.weld(tolerance)` une todos os pares próximos sob demanda e devolve
  quantos vértices foram absorvidos.
- **Ferramentas** (`data-draw-tool`, `aria-pressed`, `Tool` em
  `#draw2d-tool-label`): `line` (arraste ou clique-clique), `square` (arraste
  de um canto, lado = maior delta), `circle` (centro → raio, polígono de 32
  lados), `arc` (arco: centro → início → fim), `move` (mover forma inteira:
  arraste qualquer vértice/segmento da forma; o cursor vira `move` e a forma
  sob o ponteiro fica destacada), `vertex` (arraste com tolerância
  de 10 px; soltar sobre outro vértice une os dois) e `erase` (clique com
  tolerância de 9 px sobre o segmento).
- **Arco (`Draw2D.arc(cx, cy, raio, startAngle, endAngle, segments)`):** parte
  de círculo **aberta** (polilinha de segmentos; na extrusão vira parede fina).
  Ângulos em radianos no sentido de `atan2` nas coordenadas do plano; a
  abertura é `endAngle - startAngle` limitada a ±2π (2π vira contorno fechado)
  e o número de passos padrão é proporcional à abertura
  (`round(CIRCLE_SEGMENTS · |sweep| / 2π)`, mínimo 2; 90° → 8 segmentos / 9
  vértices, 180° → 16 / 17). Pontas a até `MERGE_TOLERANCE` de vértices já
  existentes são unidas a eles; os pontos internos são sempre novos (um arco
  pequeno não colapsa). Pela ferramenta (`arcDraft`), o gesto é: arrastar do
  centro até o início (ou clicar no centro) → mover em volta do centro para
  abrir o arco (abertura acumulada por `angleDelta` a cada `pointermove`, teto
  ±2π) com prévia tracejada → clicar no fim. Raio mínimo 0,5 unidade e
  abertura mínima `ARC_MIN_SWEEP` (0,05 rad ≈ 3°); `Esc` cancela o arco em
  construção.
- **Mover forma (`Draw2D.moveShape(vertexId, dx, dy)`):** translada a **forma
  inteira** — a componente conexa por segmentos que contém `vertexId`
  (`shapeVertexIds` por BFS; quadrado, círculo, arco, reta e formas unidas por
  um vértice compartilhado são uma forma só) — e devolve
  `{ moved, merged, vertices }` (ou `null` para vértice/deslocamento inválido).
  Vértices que ficam a até `MERGE_TOLERANCE` de um vértice de **fora** da forma
  são unidos a ele (`weldIntoNeighbors`, via `mergeVertices`); a forma nunca se
  colapsa contra si mesma. Pela ferramenta (`move`), `pickShapeVertex` escolhe o
  vértice (10 px) ou o segmento (9 px) sob o ponteiro, o arraste usa o snap
  global acumulando `original + delta` a partir do `pointerdown`, atualiza a
  prévia ao vivo e ao soltar une as pontas sobrepostas com `MERGE_TOLERANCE`
  (status “Forma movida.” ou “Forma movida; vértices unidos a outra forma.”);
  um clique sem arrastar não mexe no desenho.
- **Camadas do canvas:** grade + eixos, segmentos/vértices (realce de hover),
  prévia tracejada do arraste em andamento, do raio e do arco em construção.
  `resizeCanvas()` é
  DPR-aware (`devicePixelRatio` limitado a 2) e reage a `ResizeObserver` do palco
  e a `resize` da janela; a escala mostra ~110 × 70 unidades.
- **Campos:** `Altura` (padrão 10) e `Espessura` (padrão 1) em `#draw2d-height`
  e `#draw2d-thickness`; status/hint em `#draw2d-status` e contagem de
  vértices/segmentos/contornos em `#draw2d-info`.
- **Extrusão (`Draw2D.extrude`):** implementação própria (sem
  `THREE.ExtrudeGeometry`). `analyzeSketch()` separa componentes em que todos
  os vértices têm grau 2 com 3+ vértices (**contornos fechados**) do resto
  (**segmentos abertos**); cada contorno é triangulado por *ear clipping* e vira
  um prisma (tampas em `y=0` e `y=height`, paredes laterais em quads, normais
  planas); cada segmento aberto vira uma **parede fina** de espessura
  `thickness`. O resultado é um `THREE.BufferGeometry` não indexado com
  `userData = { kind:'extrusion', source:'draw2d', height, thickness, loops, openSegments }`.
  Desenho vazio ou degenerado devolve `null`.
- **Integração:** `App.extrudeSketch({height, thickness})` chama
  `Draw2D.extrude`, registra o sólido no `Store.addGeometry` com
  `baseName: 'Extrusao'`, cor padrão da malha e seleção, chama `App.frameAll()`
  e escreve o status. O botão **Extrudar** (`#btn-draw2d-extrude`) fecha o
  overlay; a dica de tesselação (`#tess-hint`) e o tooltip do slider reconhecem
  a extrusão (`userData.source === 'draw2d'`) e explicam que a contagem de
  triângulos vem do perfil.
- `Draw2D.init(App)` é chamado em `App.init()` depois de `UI.init(App)`;
  `Dweb.Draw2D` é carregado antes de `ui.js`/`app.js`.
- Testes `[12b]` cobrem menu → overlay, as 7 ferramentas por eventos de
  ponteiro, a união de vértices (reta fechando contorno com endpoint a 0,2,
  quadrado sobre vértices existentes, `moveVertex` sobre outro vértice com
  remoção do duplicado, `weld(1.5)`, círculo pequeno sem colapsar e arraste
  soltando sobre outro vértice), o **arco** (`arc()` de 90°/180°/360°, ponta
  unida a vértice existente, entradas inválidas, arraste centro→início→fim,
  três cliques e prévia cancelada por `Esc`), o **mover forma**
  (`moveShape()` deslocando só a forma indicada, unindo vértices coincidentes e
  rejeitando entradas inválidas; arraste por vértice e por segmento, soltar
  sobre outra forma e clique sem arrastar), extrusão (prisma de 12
  triângulos, parede fina, desenho vazio) e a criação do sólido pela interface
  (`shot-draw2d.png`, `shot-extrusao.png`).

### Splash de abertura e versão

- `#splash` fica logo no início do `<body>` (antes da topbar), então já aparece
  no primeiro parse — antes de o Three.js/WebGL carregar — com o texto de
  fallback `versão 0.6`; `beginSplash()` (no fim do `boot()` em `js/app.js`)
  preenche `#splash-version` com `Dweb.VERSION` (`js/version.js`).
- Fechamento: `App.dismissSplash()` aplica `.is-leaving` (fade de 500 ms via
  CSS), depois marca `hidden` e tira a classe. É idempotente e
  `App.isSplashOpen()` informa se ainda está aberto. O fechamento automático é
  `SPLASH_HOLD_MS = 1100` (+500 ms de fade ≈ 1,6 s no total), agendado só depois
  de `App.init()` para a splash não expirar antes de ser pintada.
- Qualquer `pointerdown`, `keydown` ou `wheel` na janela dispensa o splash na
  hora (`bindSplashSkip`/`unbindSplashSkip`). Enquanto aberto ele cobre tudo
  (`position: fixed; inset: 0; z-index: 100`, acima do `#toast`, que é 50) e
  bloqueia cliques na interface; fechado fica `hidden` (`display: none`) e não
  intercepta mais nada.
- A versão é **fonte única** em `js/version.js` (`Dweb.VERSION = '0.6'`),
  carregado depois de `three` e antes dos demais módulos. O menu *Sobre* monta o
  texto com a mesma constante (`ABOUT_TEXT` em `js/ui.js`); `package.json`
  espelha o semver (`0.6.0`). **A cada deploy somar 0.1** (ver seção 2).
- Visual: `.splash-card` (logo `3D`+`web` com `--accent`, subtítulo, versão em
  `--mono` e a barra `.splash-progress` animada); `prefers-reduced-motion`
  desliga as animações e o fade.

### Idioma da interface (pt-BR / en)

- **Módulo `js/i18n.js` (`Dweb.I18N`)**, carregado logo depois de `js/version.js`
  (antes de todos os módulos que montam texto). Idiomas: `I18N.LANGS` — `pt`
  (padrão, `htmlLang: 'pt-BR'`) e `en` (`'en'`).
- **Dicionário `TABLE`**: pares `[pt, en]` agrupados por área (menu, vistas,
  cores, materiais, sidebar, luzes, câmeras, propriedades, status, render,
  primitivas, desenho 2D, rótulos do histórico, mensagens do `ui.js`/`app.js`,
  erros de leitura/gravação). Entradas com `{nome}` são **modelos**: casam com o
  texto inteiro (`^…$`) e os trechos variáveis são reconhecidos e traduzidos
  quando forem termos da interface (ex.: a vista `Superior` → `Top` dentro de
  `Vista Superior substituída …`). O teste `tests/i18n-test.js` exige: nenhum
  termo repetido, nenhuma tradução igual ao original e nenhuma tradução que
  colida com um termo pt (evita tradução em loop no `MutationObserver`).
- **`I18N.t(texto, vars)`**: traduz uma string pt-BR do código para o idioma
  ativo (`vars` substitui `{nome}` depois de traduzir). Em `pt` devolve a string
  original. Usado por `renderShapes()` (`Adicionar {sólido} à cena`) e pelo
  `updateInfo()` do módulo 2D.
- **`I18N.html(chave)` / `HTML_KEYS`**: frases com `<strong>`/`<kbd>` no meio.
  O HTML estático usa `data-i18n-html="chave"` (`#panel-create .hint`,
  `#modify-empty`, dicas de `#tool-picker-group`/`#tool-move`/`#tool-rotate`/
  `#tool-scale`/`#tool-combine`, `#mod-camera-hint`, dica de *Exibir na vista*,
  `#camera-editor-hint` e a dica do painel de cores); o JS usa `I18N.html()` para
  as dicas de luz (`LIGHT_HINT_KEYS`/`MOD_HINT_KEYS` em `js/ui.js`).
- **Aplicação no DOM** (`I18N.setLanguage(lang)`): em `en` percorre o `body`
  traduzindo **nós de texto** e os atributos `title`, `aria-label`, `placeholder`
  e `alt` (mais o `document.title` e `html[lang]`), guardando o original para
  voltar em `pt` (`restoreAll()`). Um **`MutationObserver`** (ligado por
  `I18N.start()`) traduz o que o app escrever depois — listas, status, toasts,
  títulos de botões —, então o JS continua escrevendo em pt-BR sem alterações.
- **Persistência:** `Store.settings.language` (`Store.DEFAULTS.language = 'pt'`,
  validado por `normalizeLanguage`), com `#sel-language` na topbar
  (`bindLanguage()` em `js/ui.js` → `Store.setSetting('language', …)`).
  `App.init()` chama `I18N.start(Store.settings.language)` antes de `UI.init()`;
  o evento `settings-changed` com `key === 'language'` cai em
  `applyLanguage()` (`js/app.js`), que aplica o idioma e reescreve os textos
  montados pelo app (`UI.refresh()`, `syncCameraViews()`, `syncMaxButtons()`,
  etiquetas de eixo das vistas e `Draw2D.setTool`). `Store.resetSettings()` (botão
  *Restaurar padrões*) preserva o idioma.
- **Limitações conhecidas:** nomes de sólidos/luzes/câmeras são **dados** (não são
  traduzidos, salvo quando coincidem com um termo do dicionário); números e
  medidas continuam formatados em `pt-BR` (`toLocaleString('pt-BR')`).

### Login com conta Google (portão de entrada)

- **Módulo `js/auth.js` (`Dweb.Auth`)**, carregado depois de `js/i18n.js` e antes
  de `js/app.js` (usa `I18N.t` para traduzir as mensagens do overlay).
- **Configuração (topo do arquivo):** `Auth.CLIENT_ID` (Client ID OAuth 2.0 do
  Google Cloud, tipo *Aplicativo da Web* — enquanto estiver com o texto de
  exemplo `COLE_AQUI_SEU_CLIENT_ID.apps.googleusercontent.com` o login fica
  **desligado**), `Auth.HOSTED_DOMAIN` (opcional: ex. `base.pro.br` restringe a
  contas do domínio) e `Auth.SESSION_DAYS` (validade da sessão local, padrão
  **7** dias).
- **Em produção (desde o deploy 2.4):** `Auth.CLIENT_ID =
  '855448806548-ulq9lngnlrffeciac3panjb87ot0rr7e.apps.googleusercontent.com'`
  (origem `https://base.pro.br` autorizada no Google Cloud), `HOSTED_DOMAIN`
  vazio (qualquer conta Google entra) e `SESSION_DAYS = 7` — ou seja, o portão
  está **ligado** no site publicado. Para desligar sem mexer no código, basta
  voltar `Auth.CLIENT_ID` ao texto de exemplo (em `file://` o login nunca se
  aplica, então desenvolvimento e testes seguem abrindo direto).
- **Quando o portão vale** (`Auth.isConfigured`/`Auth.isSupported`/`Auth.isLocked`):
  - `isConfigured()` — há um Client ID de verdade terminando em
    `.apps.googleusercontent.com`;
  - `isSupported()` — `isConfigured()` **e** a página está em `http:`/`https:`;
  - `isLocked()` — `isSupported()` e **não** há sessão local válida. Em
    `file://` (duplo clique no `index.html`, testes) ou com o Client ID de
    exemplo nada bloqueia: o app abre direto, como antes.
- **Fluxo:** `App.init()` chama `Auth.init()`, guarda o retorno em
  `authLocked` e, quando bloqueado, mantém o `#auth-overlay` visível e ignora
  atalhos de teclado, arraste/solta de arquivos e o módulo 2D (todos os pontos de
  entrada reavaliam `Auth.isLocked()`). O overlay tem `z-index: 90` — acima dos
  diálogos (60) e abaixo do splash (100) — e traz o cartão com a marca, o título,
  o espaço `#auth-slot` onde o botão do Google é renderizado, a mensagem
  `#auth-message` e o botão **Tentar novamente** (`#btn-auth-retry`).
- **Google Identity Services:** o script `https://accounts.google.com/gsi/client`
  (`id="gsi-client"`) só é injetado quando o portão está ativo — nada de rede em
  `file://`/testes. `onGisLoad` chama `google.accounts.id.initialize({ client_id,
  callback: onCredential, ux_mode: 'popup', … })` e `renderButton` dentro de
  `#auth-slot` (tema `filled_black`, `signin_with`, `shape: 'pill'`). Falha de
  carga ou timeout de 12 s (`GIS_TIMEOUT_MS`) mostram a mensagem de erro e o
  botão de nova tentativa; `retryGis()` remove o script antigo e recarrega.
- **Credencial e validação:** o retorno do Google traz um ID token (JWT);
  `Auth.decodeJwtPayload(token)` lê o payload em base64url/UTF-8 (sem conferir
  assinatura — quem assina é o Google) e `Auth.validateClaims(claims, nowMs)`
  exige emissor `accounts.google.com`, `aud` igual a `Auth.CLIENT_ID`,
  `exp` no futuro, e-mail presente (`email_verified !== false`) e, com
  `HOSTED_DOMAIN`, o domínio do `hd`/e-mail. Cada recusa tem mensagem própria
  (`REASON_TEXT`, traduzida por `I18N`).
- **Sessão local:** `Auth.sessionFromClaims(claims, nowMs)` guarda apenas dados
  públicos (`sub`, `email`, `name`, `picture`) + `issuedAt`/`expiresAt` em
  `localStorage['dweb.auth.v1']`; `Auth.isSessionValid(data, nowMs)` confere
  usuário e validade. `Auth.session()` é a sessão ativa (lê o `localStorage` e
  descarta a vencida), `Auth.signOut()` apaga a sessão e reabre o portão, e
  `Auth.onChange(fn)` registra observadores (o `App` desenha o chip).
- **Interface do usuário logado:** `#auth-overlay` recebe `hidden` e
  `body.auth-locked` é removido; o chip `#tb-user` aparece na topbar (antes de
  *Enquadrar*) com avatar `#auth-user-avatar` (só quando há `picture`), nome
  `#auth-user-name` e o botão **Sair** (`#btn-auth-signout`).
- **Aviso exibido no overlay:** *"A conta Google é usada apenas para identificar
  quem está usando o editor; nenhum dado do seu Drive é acessado."* — o escopo
  pedido é só identidade (sem Drive).
- **Textos:** o dicionário `js/i18n.js` cobre os textos do login (título,
  subtítulo, aviso, *Fazer Login com o Google*, *Conectando ao Google…*, erro de
  carga, *Tentar novamente*, *Sair*, motivos de recusa e *"Use uma conta do
  domínio {domain}."* com modelo `{domain}`).
- **Limitação (importante):** o app é 100% estático, então a conferência das
  claims é feita no **navegador** (barra credencial expirada ou de outro
  aplicativo, mas é uma barreira de interface). Para proteção real dos arquivos,
  quem hospeda o app precisa validar o ID token no servidor (ex.: endpoint
  `tokeninfo` do Google).
- **Testes:** `tests/auth-test.js` (Node puro, com DOM/localStorage mínimos)
  cobre API pública, ordem de carga no `index.html`, configuração (Client ID e
  protocolo), leitura e validação do JWT (iss/aud/exp/e-mail/domínio),
  validade da sessão, portão + persistência (sessão salva desbloqueia, vencida é
  descartada, `signOut`), a ligação na interface (`index.html`/`app.js`/CSS) e
  os textos pt → en. No `tests/browser-test.js` o bloco `[1t]` confere em
  `file://` que o portão está desligado (editor livre, overlay escondido, chip
  oculto, **nenhum** script do Google carregado).

---

## 5. Formatos de arquivo — STL, OBJ, 3DS e 3MF

### STL — leitura e gravação

- **Leitura:** detecção automática de binário (`84 + 50 × nTriângulos == tamanho`
  do arquivo) com fallback para ASCII (parser linha a linha de `facet`/`vertex`).
  Normais ausentes ou zeradas são recalculadas por produto vetorial.
- **Gravação:** binário (padrão) e ASCII. A matriz do mundo do sólido é aplicada
  (posição/rotação/escala), geometrias indexadas são trianguladas e a normal de
  cada face é recalculada.
- **Nome:** vem do header binário ou da linha `solid ...`; se ilegível usa o nome
  do arquivo. Nomes são saneados (ASCII STL não aceita espaços → `_`).
- **Unidades:** STL não define unidade; a cena usa unidades arbitrárias com grade
  de 1 unidade (fina) e 10 unidades (grossa).

### Modelos 3DS, OBJ e 3MF (importação e exportação 3MF)

- **Abertura:** item **Importar 3DS / OBJ / 3MF…** (`data-menu="import-model"`) no
  topo do menu da topbar chama `Dweb.UI.openModelImport()` → clique no input
  oculto `#model-input` (`accept=".3ds,.obj,.3mf"`, `multiple`). O `change` reproduz
  o fluxo do STL: `App.loadFiles(files)` → `ModelIO.readFile` →
  `Store.addGeometry` (um sólido por arquivo — no 3MF, um por item de build com
  material restaurado, em transação de um passo `Adicionar sólido`; selecionado e
  enquadrado ao final). O roteamento por extensão em
  `App.loadFiles` também vale para o botão *Abrir STL* e para o drag & drop:
  `.obj`/`.3ds`/`.3mf` vão para o `ModelIO`; `.stl` e demais ficam no `STLIO`.
- **OBJ (`js/model-io.js`, `Dweb.ModelIO.parseOBJ`):** parser de texto próprio:
  `v`, `vt` (ignorado), `vn` (opcional; quando falta ou é inválido a normal da
  face é calculada pelo produto vetorial), `f` com `v`, `v/vt`, `v//vn` ou
  `v/vt/vn`, índices 1-based e **negativos** (relativos ao fim), polígonos
  triangulados em leque, linhas continuadas com `\`, comentários `#` e BOM
  UTF-8. Faces com índice fora da faixa ou degeneradas são descartadas; o nome
  vem do primeiro `o`/`g` (senão do arquivo). Sem materiais/UV (só geometria).
- **3DS (`Dweb.ModelIO.parse3DS`):** parser binário por *chunks* (little-endian):
  `MAIN3DS` (0x4D4D) → `EDIT3DS` (0x3D3D) → `NAMED_OBJECT` (0x4000, nome em
  cstring + padding até offset par) → `N_TRI_OBJECT` (0x4100) → `POINT_ARRAY`
  (0x4110), `FACE_ARRAY` (0x4120 — `a,b,c,flags`; sub-chunks internos, como
  grupos de material, são pulados junto com o restante do chunk) e
  `MESH_MATRIX` (0x4160 — 4 vetores: eixo X, eixo Y, eixo Z, origem;
  `p' = origem + x·eX + y·eY + z·eZ`). O 3D Studio é **Z-up**: as coordenadas são
  convertidas para Y-up `(x, y, z) → (x, z, -y)`. Várias malhas são fundidas
  numa única geometria; luzes/câmeras (sem `N_TRI_OBJECT`) são ignoradas. Com 1
  malha o nome vem do objeto; com 0/2+ vem do arquivo. Chunks desconhecidos,
  `MASTER_SCALE`, materiais, UVs e smooth groups são ignorados; faces inválidas
  ou degeneradas são descartadas. Sem malhas triangulares → erro.
- **3MF (`js/model-io.js`, `Dweb.ModelIO.parse3MF`):** pacote OPC (ZIP + XML do
  modelo núcleo) lido sem dependências. O ZIP é aberto pelo diretório central
  (`readZipEntries`: localiza o EOCD, percorre as entradas e normaliza o caminho
  com `/`); `readZipEntry` aceita **stored** (método 0) e **deflate** (método 8,
  com inflater raw próprio `inflateRaw` para blocos armazenados e Huffman fixo e
  dinâmico); ZIP64, entrada protegida por senha, compressão desconhecida e
  arquivos truncados geram erro. O part 3D sai de `_rels/.rels` (relação cujo
  `Type` contém `3dmodel`), com fallback para `3D/3dmodel.model` e para qualquer
  entrada `*.model`. O XML é lido por tokenizador/parser próprio
  (`parse3MFDocument`, forward-only, sem `DOMParser`): `<model unit>`,
  `<resources><object>` (malha `mesh`/`vertex`/`triangle`, atributos de material
  `pid`/`pindex` e do triângulo `pid`/`p1`/`p2`/`p3`, e
  `components`/`component`), `<basematerials><base name displaycolor>`,
  `<build><item>`; entidades XML usuais são decodificadas e tags/atributos
  desconhecidos são ignorados. Cores 3MF (`#RRGGBB` ou `#RRGGBBAA`) são
  normalizadas para `#rrggbb` por `normalize3MFColor`; a cor de cada triângulo
  sai de `resolve3MFTriangleColor` (override do triângulo com herança
  `pid`/`pindex` do objeto). O `transform` 3MF
  (12 números, matriz afim 3×4 em vetor linha, `p' = p·M`) é validado,
  multiplicado (`multiplyMatrices`) e composto na recursão
  `component.transform · world` (guarda de ciclo e profundidade máxima 64);
  determinante negativo da parte 3×3 inverte o enrolamento dos triângulos
  (espelho). A unidade do modelo é convertida para **milímetros**
  (`UNIT_FACTORS`: `micron` 0,001; `millimeter` 1, padrão; `centimeter` 10;
  `inch` 25,4; `foot` 304,8; `meter` 1000). Como o 3MF é **Z-up**, cada vértice
  vira `(x, y, z) → (x, z, -y)` (Y-up do Three.js) depois da escala. Cada item de
  build gera uma entrada em `models` (nome, STL binário, triângulos e
  `color` resolvida do material) com a malha não indexada e normais planas;
  malhas/componentes dentro do mesmo item continuam fundidos numa geometria,
  enquanto itens de build distintos viram sólidos separados no `App.loadFiles`.
  **Antes de carregar na cena**, `ModelIO.convert3MFToSTL` (e
  `Dweb.ModelIO.convert3MFToSTL` na API) escreve a malha fundida e cada item como
  **STL binário em memória** (`encode3MFToSTLBuffer`: header, contagem e
  triângulos de 50 bytes) e `parse3MF` entrega os buffers ao `STLIO.parse` — a
  geometria de visualização vem do pipeline STL, reetiquetada com
  `format = '3mf'`, `objectCount` e `userData.source = '3mf'`. O nome vem do
  objeto raiz quando há um único item de build (senão do arquivo); no
  `App.loadFiles`, cada modelo 3MF usa `Materials.idForColor` para recuperar o
  material de catálogo (ou mantém a cor personalizada) e vários modelos entram
  numa única transação `Adicionar sólido`. Texturas, `beam`/curvas, `slice` e
  miniatura são ignorados; em modelos com várias cores por triângulo só a
  primeira cor encontrada vira a cor do sólido. Sem `model`, sem item de build,
  objeto ausente, componente cíclico/aninhado demais, transform inválido ou
  nenhum triângulo → erro.
- **3MF — gravação (`js/model-io.js`, `Dweb.ModelIO.to3MF` / `App.export3MF`):**
  o botão **Salvar 3MF** (`#btn-save-3mf`, dica “Salvar 3MF com materiais e
  cores dos sólidos”) baixa `3dweb-<timestamp>.3mf` com MIME `model/3mf`. O
  pacote OPC é montado por `buildStoredZip` (ZIP método stored, CRC32 próprio,
  flag UTF-8 e EOCD) com `[Content_Types].xml`, `_rels/.rels` e
  `3D/3dmodel.model` (namespace core 2015/02, `unit="millimeter"`, metadados
  `Application`/`Title`). `Store.exportList` fornece `color`/`materialId` de cada
  sólido; `to3MF` cria um `<object>` por sólido (nome XML escapado, `pid="1"`,
  `pindex` do material), aplica `matrixWorld` (posição/rotação/escala), converte
  Y-up → Z-up `(x, y, z) → (x, -z, y)`, deduplica vértices e arredonda para 6
  casas. Os materiais viram `<basematerials id="1">` com `<base name displaycolor>`
  (`#RRGGBBAA`) usando o nome do catálogo `Dweb.Materials` (ou
  `Personalizado`), um por cor única; um `<item objectid>` no `<build>` por
  sólido. Sem sólidos/triângulos → erro claro. O round-trip é coberto no Node e
  no navegador (`[9]` do `model-test.js` e `[12j]` do `browser-test.js`).
- **Resultado comum:** `{ name, geometry, triangleCount, bounds, format,
  objectCount }`, geometria não indexada com normais planas (OBJ usa `vn` quando
  presente), `userData.source = 'obj' | '3ds' | '3mf'` e `geometry.boundingBox` — mesmo
  contrato do `STLIO`, então importados não podem ser re-tesselados (`primitive`
  nulo). Resultados 3MF trazem ainda `models` (um item por build item, com
  `name`, `geometry`, `triangleCount`, `bounds`, `format` e `color`; no import
  direto o `geometry` de cada modelo tem `userData.source = '3mf'`).

---

## 6. Convenções

- Interface, mensagens e comentários em **pt-BR**; identificadores em inglês.
- IIFE + `'use strict'` + `var`/`function` (ES5-ish) — garante funcionamento sem
  transpilação em qualquer navegador atual.
- Um arquivo = uma responsabilidade; nada depende de bundler ou de CDN.
- Nomeação automática de sólidos no estilo 3DS: `Cubo01`, `Paralelepipedo02`...
  (`Store.nextName`), sem duplicatas (`Store.uniqueName`). Os nomes base não
  levam acento (`BASE_NAMES`), só os rótulos do painel.
- CSS com variáveis (`--accent`, `--line`, ...) e layout em grid 2x2 + sidebar.
- Tipografia: interface em **Space Grotesk** (Google Fonts, variável 300–700) e
  marca **3Dweb** em **Monofett** (Google Fonts, peso único 400), ambas embarcadas
  em `fonts/*.woff2` e declaradas por `@font-face` no topo de `css/style.css`;
  o CSS usa `--font` (interface), `--display` (marca: `.splash-logo` e `.brand`)
  e `--mono` (números/medidas). Nada de CDN: as fontes viajam com o projeto e
  funcionam em `file://`.
- Nenhum segredo/credencial no projeto; sem dependências via CDN em runtime.

---

## 7. Comandos

`package.json` existe **apenas** para os scripts de teste (não há dependências e
não é necessário `npm install`).

| Ação | Comando |
| --- | --- |
| Testes do conversor STL | `npm run test:stl` |
| Testes da tesselação | `npm run test:tess` |
| Testes dos parsers 3DS/OBJ/3MF | `npm run test:model` |
| Testes do idioma (pt/en) | `npm run test:i18n` |
| Testes do login Google (JWT, sessão, portão) | `npm run test:auth` |
| Teste de integração no navegador | `npm run test:browser` |
| Todos os testes | `npm test` |
| Servir localmente | `python -m http.server 8080` |

Sobre `tests/browser-test.js`: abre o **Edge/Chrome instalado** em headless com
WebGL por software (`--use-angle=swiftshader`) e conversa por **CDP** usando o
`WebSocket` nativo do Node — sem puppeteer, sem `npm install`. Requer Node ≥ 22.
Se o navegador não estiver nos caminhos padrão, definir `DWEB_BROWSER=<exe>`.
Screenshots de validação saem em `tests/out/`.

Cobertura do teste de integração: carga do app (objeto default `Plano01` cinza,
primitiva `plane`, 48 triângulos), **fontes locais embarcadas**
(`fonts/*.woff2` carregados, `document.fonts.check('… "Space Grotesk"')` e
`check('… "Monofett"')`, Space Grotesk aplicada ao `body`/sidebar/subtítulo da
marca, Monofett no `.brand`/`.splash-logo` e texto medido com as fontes reais),
menu de aparência
(abre/fecha por clique, `Esc` e clique fora) e painel flutuante de cores,
**sanfona da sidebar** (dois itens, títulos, `aria-expanded`/`data-open`, uma
seção por vez, recolher ao clicar de novo, grupos de ferramentas dentro do
*Modificar*), lista *Criar* com os **10 sólidos** (`Plano|Cubo|Paralelepípedo|
Prisma|Esfera|Cone|Hemisfério|Pirâmide|Cilindro|Toro`), criação e re-tesselação de cada um (o
Plano continua cinza mesmo com outra cor padrão das malhas), painel de propriedades ligado à seleção (oculto sem seleção,
dimensões calculadas), importação STL pela interface, cor de fundo por vista
(inclusive **pixel renderizado**), cor da malha, **materiais foscos** (`[4b]`:
catálogo com 7 materiais, paleta com `aria-pressed`, acesso pelo menu principal
**Menu → Materiais…** com flyout `#panel-materials`, atribuição pela UI,
acabamento fosco, independência entre objetos, cor personalizada, duplicação
preservando o material, fechamento do painel e restauração), modos de exibição,
clique/arraste, campos numéricos com vírgula, **ferramenta do mouse** do
*Modificar* (seletor com `aria-pressed`, rotação conferida por eixo e ângulo do
quaternion resultante, escala conferida por fator, voltar a mover, atalhos
`V`/`R`/`S`, grupo ativo destacado e persistência da escolha; `[6f]` cobre os
eixos permitidos por vista pelo `Tab` (Frontal X/Y, Lateral Y/Z, Superior X/Z,
Usuário X/Y/Z), o fallback quando o eixo persistido é o excluído, o `Shift+Tab`,
as etiquetas `.vp-rotate-tag` por vista, a invariância do centro geométrico do
objeto e a persistência de `rotateAxis`),
duplicar/excluir, exportação STL
com **download real** (binário e ASCII conferidos byte a byte),
tela cheia por vista (botão `Tela cheia`/`Voltar às 4 vistas` nas 4 janelas, só a vista escolhida visível, `aria-pressed`/`data-max-view`/API e restauração das 4 telas), **renderizar vista** (`[11b]`: botão `Renderizar` nas 4 janelas, PNG base64 com título/dimensões/status, restauração de grade/eixos/realce, fechamento por botão e `Esc`, faces sólidas garantidas mesmo com exibição em aramado, câmera restaurada e cena enquadrada sem cortar na vista Usuário, download real do PNG com assinatura conferida, screenshot `shot-render.png`), persistência em `localStorage`, presets/restauração e
console limpo (sem erros/avisos; mensagens de performance do driver de software
“GL Driver Message” são ignoradas por serem do ambiente de teste) e o **portão
de login desligado em `file://`** (`[1t]`: `Dweb.Auth` carregado com o Client ID
de exemplo, editor livre, `#auth-overlay`/`#tb-user` escondidos, `z-index: 90`
e nenhum script do Google injetado). Cobre
também a **tesselação**: slider 48–1600 (alvo guardado, malha reconstruída,
posição/cor/arestas/realce preservados, limites travados) e slider desabilitado
para STL importado; no teste Node do STL, exportação do cubo **não indexado**
subdividido (48 e ~1000 triângulos). Cobre ainda **Anexar / Separar** (`[6d]`/`[6e]`):
seleção múltipla por `Ctrl+clique` (lista e vista, sem arrastar), botões
habilitados conforme a seleção, fusão na base (malha não indexada, faixas
`parts`, bbox = união A+B), separação depois de mover/girar/escalar o composto
(nomes, cores, triângulos e bounding boxes no mundo conferidos) e restauração
da cena/seleção. A **subtração booleana** é coberta em `[6d2]` (botão
habilitado só com 2 selecionados e desabilitado com 1 ou 3; `A − B` metade de
um cubo, transformação/nome/cor/material de `A` preservados, malha não indexada
sem primitiva/partes, volume 4000, caixas local/mundo, statusbar, undo/redo e
`shot-subtrair.png`) e pelos erros sem alterar a cena (ferramenta cobrindo toda
a base ou sem interseção); em Node, `tests/csg-test.js` cobre volumes, cavidade
interna, sólidos disjuntos/encostados/coincidentes, matrizes, geometria
indexada/não indexada, triângulos degenerados e normais. A API `Dweb.CSG` fica
disponível para novos testes e operações. O **módulo 2D** é coberto em `[12b]`: menu → overlay (canvas
dimensionado, 7 ferramentas, campos, info), quadrado/reta/círculo/arco/mover
forma/mover vértice/apagar segmento por eventos de ponteiro, **união de vértices**
próximos/sobrepostos (criação, `moveVertex`, arraste com ímã e `weld()`),
arco pela API e pela ferramenta (arraste e três cliques),
`extrude()` (prisma de 12
triângulos com bounding box e `userData`, parede fina de segmento aberto,
desenho vazio → `null`) e o botão **Extrudar** (sólido criado/selecionado,
apoiado em `y=0`, 12 triângulos, status, `#tess-hint` e exclusão ao final para
restaurar a cena). As **luzes spot** são cobertas em `[12d]` (16 checagens,
`shot-luzes.png`): API `Dweb.Lights`, item **Luzes…** abrindo o flyout
`#panel-lights`, criação de 2 luzes por **Nova luz** (nomes `Spot01`/`Spot02`,
cor padrão branca, direção unitária, pontas = posição do `SpotLight`/`target`,
`castShadow` e `mapSize` 1024), posição da origem pela UI, direção editada nas
duas pontas (ponta fixa + comprimento preservado + `SpotLight`/`target`
acompanhando), vetor nulo recusado, sentido invertido nas duas pontas trocando a
ponta que emite, cor `#ff3366` (luz, gabarito e swatch), ângulo 50°, renomear,
seleção pela lista, **sombras** (`shadowMap` ligado no renderer, `autoUpdate`
falso, `shadow.map` gerado, malhas com `castShadow`/`receiveShadow`, frustum
maior que a distância), Ctrl+Z/Ctrl+Y da criação de luz (id/nome/objetos
preservados), exclusão pela lista e limpeza final da cena. A luz spot no **Modificar** é
coberta em `[12e]` (9 checagens, `shot-modificar-luz.png`): luz selecionada aparece no
*Modificar* (sanfona aberta, grupo `#light-transform` dentro de `#acc-modify-body`, 6
campos de posição com `40|60|40` e `0|0|0`, badge com o nome, sentido igual ao do flyout,
gauge **Potência** com rótulo `Potência`, range `0`–`5` passo `0.05`, valor inicial `1` e readout
`1.00` espelhando o flyout), editar origem/destino pelos campos do *Modificar* move a luz e o
gabarito e espelha no flyout, undo/redo desses campos, gauge do *Modificar* em `3.4` ajusta
`light.intensity`/`SpotLight.intensity`, readouts `3.40` e o slider do flyout (passo
`Intensidade da luz`; undo volta a `1`/`1.00`, redo reaplica `3.4`), slider do flyout em
`0.25` espelha no gauge do *Modificar* (`0.25`, undo volta a `3.4`), arraste da ponta destino
na vista *Frontal* (picking da ponta, `drag.mode === 'light'`, só a ponta move, Snap/sem
profundidade, direção e `SpotLight.target`/marcador acompanham, um passo `Mover ponta da luz`),
undo/redo do arraste devolvendo as duas pontas, seleção de sólido tirando a luz do *Modificar*
e limpeza final. O **Enquadrar** com luzes é coberto em `[12f]` (3 checagens): a caixa de
`Store.contentBounds(false, true)` contém origem e destino da luz e cresce além dos sólidos
(enquanto `Store.contentBounds(false)` e `contentBounds(true, true)` com sólido selecionado
ignoram as luzes, preservando Renderizar/`F` com seleção), depois de `App.frameAll()` as duas
pontas da luz projetam dentro de `[-1, 1]` nas 4 vistas com o `target` no centro da caixa
união, o duplo clique na vista Frontal também enquadra a luz e a limpeza (remover a luz +
`frameAll`) volta ao centro dos sólidos. A importação de **3DS/OBJ/3MF** é coberta em
`[12g]` (9 checagens, `shot-importar-3ds-obj.png` e `shot-importar-3mf.png`):
item **Importar 3DS / OBJ / 3MF…** no menu (abre o `#model-input` com
`accept=".3ds,.obj,.3mf"`, `multiple`, `UI.openModelImport` e fecha o dropdown),
OBJ importado pelo input (sólido `TetraOBJ` selecionado, 4 triângulos, bbox
0..10, `userData.source = 'obj'`, linha na lista, dica de malha importada e
status), desfazer/refazer a importação (passo `Adicionar sólido`), 3DS importado
pelo input (`Tetra3DS`, 4 triângulos, `source = '3ds'`, matriz com translação
(1,2,3) e Z-up → Y-up conferidos na bbox `[1,3,-22]..[21,23,-2]`), 3MF importado
pelo input (ZIP + XML do modelo núcleo com `transform` no item de build:
`Tetra3MF` selecionado, 4 triângulos, `source = '3mf'`, bbox
`[5,0,-10]..[25,30,0]`, linha na lista, dica de 3MF e status) e a conversão
`convert3MFToSTL` conferida no navegador (STL binário 84 + 4×50 bytes
recarregado pelo `STLIO`), OBJ e 3MF
inválidos recusados com aviso na statusbar (sem sólido novo) e limpeza dos
importados devolvendo a cena ao estado anterior. O parser em si é coberto no
Node por `tests/model-test.js` (68 checagens: OBJ
básico/quad/negativos/vn/continuação/erros; 3DS chunks/matriz/Z-up/objetos
múltiplos/descartes/detecção/erros; 3MF ZIP stored/deflate + inflate
dinâmico/estático, XML, unidades, `_rels/.rels`, transforms/componentes/espelho,
detecção por conteúdo e erros; e `[9]` exportação 3MF com ZIP/OPC, XML
escapado, `<basematerials>`/`pid`/`pindex`, coordenadas Z-up, round-trip de
nome/cor/posição e override de material por triângulo). A exportação e a
reimportação **3MF com materiais** são cobertas em `[12j]` (9 checagens):
botão **Salvar 3MF** + `App.export3MF` + `ModelIO.to3MF`, `Store.exportList`
com cor/material, round-trip de cena com material de catálogo (`red`) e
personalizado (`#e05050`), reimportação pelo `#model-input` criando um sólido
por objeto com material restaurado e um passo `Adicionar sólido`, download real
`.3mf` (ZIP OPC + `<basematerials>` com `#B04A42FF`/`#E05050FF`) e limpeza da
cena. A **luz omni** é coberta em `[12h]`
(9 checagens, `shot-luz-omni.png`): botão **Nova omni** cria `Omni01` como
`PointLight` sem `target` (`distance = 0`, `decay = 1`, `mapSize` 512², frustum
`near 0.5`/`far 500`, `castShadow`), modelo sem `target/dir/angle/sense`,
gabarito com 2 partes (3 anéis = 192 vértices, raio 8 + cruz em `origin`),
chip **OMNI** na lista e campos spot ocultos nos dois painéis (ângulo,
penumbra, direção, Destino e sentido, com títulos **Posição** e dicas da omni),
sombra cúbica gerada no renderer, posição editada pelo flyout e pelo
*Modificar* movendo `PointLight`/anéis/cruz (e setters spot recusados),
gauge **Potência** do *Modificar* espelhando o flyout com undo/redo, cor
`#3366ff` e nome `OmniSala` aplicados ao `PointLight`/anéis/lista,
arraste da cruz na vista *Frontal* (só a origem move, sem criar `target`,
um passo `Mover ponta da luz` com undo/redo), coexistência spot+omni (campos
spot voltam na spot e somem na omni; excluir a spot mantém a omni), exclusão
da omni com `Excluir luz omni` e undo/redo recriando `PointLight` + anéis com
nome/cor/intensidade/posição preservados, e limpeza final da cena/painéis.
As **câmeras de cena** são cobertas em `[12i]` (13 checagens, `shot-cameras.png`):
API `Dweb.Cameras` e item **Câmeras…** abrindo `#panel-cameras`, criação de 2
câmeras por **Nova câmera** (`Câmera01`/`Câmera02`, `PerspectiveCamera` +
frustum/eixo/marcadores, defaults 40/30/60 → 0/0/0 e FOV 45°), edição de
posição no flyout e alvo no *Modificar* com undo/redo, FOV 60° pelo slider
(frustum recalculado, limite 120°), renomear, seleção pela lista e entrada
inválida ignorada; substituição da vista Superior/Frontal/Usuário pela câmera
(`Viewport.bindCamera`, `PerspectiveCamera`, posição/FOV sincronizados,
título/eixo/`.is-camera`/indicador `SUP|FRT|LAT|USU`, botões `aria-pressed`
nos dois painéis e **Restaurar** no cabeçalho), vista acompanhando a câmera ao
vivo, duas câmeras em janelas diferentes, troca da câmera de uma janela com
undo/redo, toggle do botão ativo e **Restaurar vistas originais**; excluir a
câmera exibida devolve a vista e undo/redo recria câmera + vínculo; renderizar
vista substituída (`App.renderView`: rótulo `Superior (Câmera01)`, PNG, helpers
restaurados, câmera preservada); arraste do ponto Alvo na vista *Lateral*
(picking, `mode: 'camera'`, só o alvo move, profundidade mantida, Snap,
undo/redo); seleção mútua câmera↔sólido, `Esc` e limpeza final devolvendo as
4 vistas originais. O menu de arquivo é coberto em `[1b2]` (botões STL/3MF
saem da topbar, ficam em `#menu-dropdown`, `#three-mf-input` e APIs
`ModelIO.load3MF`/`App.load3MF`/`UI.open3MFImport`) e o carregamento 3MF
dedicado em `[12g2]` (um sólido por build, cor do material preservada, contorno
amarelo visível, status e limpeza); a preservação da cor do material e o
contorno amarelo também são conferidos em `[1c]` e `[4]`. Total da suíte de navegador: **442 OK / 0 FAIL**.
A **splash** é coberta em `[1s]`: versão em
`js/version.js`/`package.json`, apresentação cobrindo a tela acima de tudo,
nome/versão, fechamento automático, fade + `hidden`, clique que dispensa antes do
tempo e idempotência de `dismissSplash`; `[1]` confere `Dweb.VERSION` e
`#splash-version`, e `[1b]` o texto do menu *Sobre*. O harness também espera o
target `page` aparecer (preferindo `about:blank`) e fecha o navegador via CDP
(`Browser.close`) para não deixar processo/perfil órfãos entre execuções.


---

## 8. Atalhos e mouse

| Entrada | Ação |
| --- | --- |
| Clique, tecla ou rolagem durante o splash | fecha a tela de abertura antes do tempo |
| Botão esquerdo sobre sólido | seleciona e aplica a **ferramenta do mouse** ativa (mover / rotacionar / escalar) |
| Botão esquerdo sobre ponta de luz (cruz = origem/posição, octaedro = destino da spot) | seleciona a luz e **arrasta a ponta** no plano da vista (Snap por eixo; grava um passo `Mover ponta da luz`; na omni só a cruz) — tem prioridade sobre o sólido |
| Botão esquerdo sobre ponto de câmera (cruz = posição, octaedro = alvo) | seleciona a câmera e **arrasta o ponto** no plano da vista (Snap por eixo; grava `Mover ponto da câmera`; a vista substituída acompanha ao vivo) — tem prioridade sobre o sólido |
| Botão esquerdo no vazio | desmarca a seleção de sólido, luz e câmera / inicia pan |
| `Ctrl` + botão esquerdo sobre sólido / linha da lista | soma ou retira o sólido da seleção (o primeiro marcado é a base do **Anexar**); na vista não inicia arraste |
| Botão do meio | pan |
| Botão direito | órbita na vista Usuário / pan nas vistas ortográficas |
| `Alt` + botão esquerdo | órbita (vista Usuário) |
| Roda do mouse | zoom na vista sob o cursor |
| Duplo clique na vista | enquadrar todo o conteúdo |
| `V` / `R` / `S` | ferramenta do mouse: mover / rotacionar / escalar |
| `Tab` (com Escalar) | alterna o eixo da escala no arraste: Todos → X → Y → Z (`Shift+Tab` volta) |
| `Tab` (com Rotacionar) | alterna o eixo local da rotação no arraste entre os eixos permitidos na vista ativa — Frontal (eixo Z): X ↔ Y; Lateral (eixo X): Y ↔ Z; Superior (eixo Y): X ↔ Z; Usuário: X → Y → Z (`Shift+Tab` volta) |
| `F` | enquadrar a seleção (ou tudo) |
| `Del` / `Backspace` | excluir sólido selecionado |
| `Ctrl+D` | duplicar sólido selecionado |
| `Ctrl+Z` | desfazer o último passo do histórico (botão Desfazer na topbar) |
| `Ctrl+Y` / `Ctrl+Shift+Z` | refazer o passo desfeito (botão Refazer na topbar) |
| `Ctrl+O` | abrir STL |
| `Ctrl+S` / `Ctrl+Shift+S` | salvar STL binário / ASCII |
| `Esc` | fecha menu/painéis de materiais, luzes, câmeras e cores/overlay 2D/preview de render; se nada aberto, limpa a seleção (sólido, luz e câmera) |
| No overlay 2D | `Esc` cancela o traço pendente/arraste; `Esc` de novo fecha o overlay; ferramentas pelo toolbar (Reta/Quadrado/Círculo/Arco/Mover forma/Mover vértice/Apagar segmento) |
| `+` / `-` | zoom na vista ativa |
| Enter / Esc nos campos numéricos | confirmar / cancelar edição |
| Arrastar arquivo `.stl`, `.obj`, `.3ds` ou `.3mf` para a janela | importar (STL ou modelo 3DS/OBJ/3MF) |

---

## 9. Decisões de arquitetura (ADRs resumidas)

| # | Decisão | Motivo | Data |
| --- | --- | --- | --- |
| 001 | Pasta `memory/` para documentação de contexto | centralizar notas de desenvolvimento | 09/12/2026 |
| 002 | Three.js **r128 vendorizado** (build UMD em `js/vendor/`) | sem npm/build; ES modules não carregam em `file://` e a build UMD expõe `THREE` global | 09/12/2026 |
| 003 | **Um** `WebGLRenderer` com scissor para as 4 vistas | limite de contextos WebGL, memória e simplicidade de loop | 09/12/2026 |
| 004 | Parser/exportador STL **próprio** (`stl-io.js`) | evita depender de `examples/js`; controle de ASCII+binário e do tratamento de normais | 09/12/2026 |
| 005 | Scripts clássicos + namespace `Dweb` (sem bundler) | aplicação abre por duplo clique, zero toolchain | 09/12/2026 |
| 006 | 3 vistas ortográficas + 1 perspectiva | vistas de desenho (medir/alinhar) + vista de contexto 3D | 09/12/2026 |
| 007 | `localStorage` guarda **apenas a aparência** | geometria persiste via STL; evita “estado invisível” da cena | 09/12/2026 |
| 008 | Caixa de seleção com folga de 1,5% e depth test ativo | evita z-fighting e não desenha arestas ocultas através do sólido | 09/12/2026 |
| 009 | Primitivas nascem **apoiadas** no plano da grade (`y = −bbox.min.y`) | comportamento esperado de modelador (estilo 3D Studio) | 09/12/2026 |
| 010 | Campos de transformação são `text` + `inputmode="decimal"` | `input[type=number]` descarta vírgula decimal (pt-BR) | 09/12/2026 |
| 011 | Testes de navegador via CDP puro (sem puppeteer) | puppeteer não conseguiu lançar o Edge neste ambiente; CDP com WebSocket nativo não tem dependências | 09/12/2026 |
| 012 | Aparência movida para **menu da topbar** + painel flutuante; sidebar fica só com propriedades/lista | sidebar deixa de repetir controles sempre visíveis; a área de desenho ganha espaço e o painel de propriedades aparece ligado à seleção | 09/12/2026 |
| 013 | Nome do produto é **3Dweb**; só o texto exibido/documentação mudou (`Dweb` segue como prefixo interno) | renomear o namespace global e a chave `dweb.settings.v1` quebraria testes e as aparências já salvas, sem ganho para o usuário | 09/12/2026 |
| 014 | Tesselação como **propriedade do sólido** (`primitive.target`, slider 48–1600) com busca do alvo por segmentos; cubo montado à mão (`buildBox`, sem index) | primitivas do Three.js são discretas — o alvo é aproximado, não exato; `BoxGeometry` não subdivide, então o cubo precisa de grade própria. Faixa 48–1600 mantém a cena leve e o overlay de arestas viável | 09/12/2026 |
| 015 | Conjunto de sólidos oficial: **cubo, paralelepípedo, prisma, esfera, cone, hemisfério, pirâmide**, listados no painel "Criar sólido" da coluna direita (saem cilindro e toro da topbar); escala do sólido em campo **uniforme + X/Y/Z** | o requisito define essa lista; prisma/pirâmide têm base fixa e o slider subdivide a altura em anéis coplanares (silhueta estável), e o hemisfério precisa de tampa para ser um sólido fechado no STL. Escala uniforme evita digitar o mesmo fator 3× | 09/12/2026 |
| 016 | Sidebar vira **sanfona** com dois itens (*Criar* / *Modificar*), uma seção aberta por vez; as transformações saem de *Propriedades* para os grupos **Mover**, **Rotacionar** e **Mudar escala** do *Modificar* | o requisito pede a sanfona e separa "criar" de "modificar o selecionado"; agrupar por verbo deixa a coluna curta (sem rolagem) e as ferramentas ficam ao lado do que agem. Selecionar um sólido não troca a seção aberta, para não atrapalhar a criação em série | 09/12/2026 |
| 017 | Tipografia = **Space Grotesk** (Google Fonts), **baixada para `fonts/`** e servida por `@font-face` local (woff2 variável 300–700, subsets latin + latin-ext) | embarcar os arquivos mantém o editor 100% offline e funcionando por duplo clique (`file://`), sem depender do CDN nem de rede. Sem itálico porque a UI não usa (a família não tem itálico no Google Fonts); `--mono` continua nos números/medidas para alinhar colunas. Primeira tentativa foi *Open Sans* (humanista) e o requisito virou Space Grotesk — a troca é local: 2 woff2 + 2 blocos `@font-face` + `--font` | 12/09/2026 |
| 018 | **Ferramenta do mouse** (`settings.editTool`: mover / rotacionar / escalar) escolhida no *Modificar* define o que o arraste do sólido selecionado faz; rotação em eixos do mundo a partir de `startQuat`, escala uniforme multiplicativa (160 px = 2×) | o requisito pede alterar o sólido pelo mouse **também**; um seletor explícito evita ambiguidade (arrastar não pode mover e girar ao mesmo tempo) e reaproveita o mesmo caminho de `Store.touchTransform`. Rotação em quaternion evita gimbal/deriva do Euler e mantém `mesh.rotation` sincronizada para os campos em graus; escala uniforme porque escalar por eixo no arraste exigiria gizmos (fica nos campos) | 12/09/2026 |
| 019 | **Escala por eixo com `Tab`** (`settings.scaleAxis`: `all` padrão → `x` → `y` → `z`), com etiqueta `.vp-scale-tag` no canto de cada vista mostrando o alvo; eixo fixado no `pointerdown`; escala nos eixos **locais** (`mesh.scale`) | o requisito pede alternar o eixo da escala pelo teclado e ver o que está sendo alterado; `Tab` evita gizmos (alças/planos) e o `preventDefault` só acontece com a ferramenta Escalar para não quebrar a navegação por foco. Como no Rotacionar, o arraste recalcula tudo a partir do estado do `pointerdown` (sem deriva) e o eixo é lido no início do gesto, de modo que um `Tab` acidental durante o arraste não “pula” os outros eixos. Mostrar a etiqueta em todas as vistas (mais forte na ativa) mantém o alvo visível sem depender de qual painel está sob o cursor | 12/09/2026 |
| 020 | **Cursor do Escalar segue o eixo projetado na vista** (`Viewport.scaleCursor/updateScaleCursor` → `.vp-body[data-scale-cursor]` = `ew`/`ns`/`nesw`/`nwse`/`depth`; CSS mapeia para `*-resize` / `all-scroll`) | “o cursor acompanha o eixo da transformação”: um cursor único (`ns-resize`) não diz em qual direção a escala age, e a mesma tecla X aparece como ↔ na Frontal, ↔ na Superior e como profundidade na Lateral. Projetar o eixo **local** do sólido nos eixos de tela de cada vista (e não usar uma tabela fixa por vista) mantém o cursor correto quando o sólido está girado e na vista Usuário (perspectiva, onde o eixo pode ficar diagonal ou quase perpendicular). `depth` (`all-scroll`) avisa que naquela vista a mudança é “para dentro”; `all` e as demais ferramentas continuam com o cursor padrão. O estado é derivado (não persistido) e atualizado por câmera, `pointerdown/up` e eventos do Store, com cache para não escrever no DOM a cada `pointermove` | 12/09/2026 |
| 021 | **Anexar / Separar** com seleção múltipla ordenada (`Store.selectionIds`; âncora = primeiro marcado, ainda `selectionId/getSelected`) e metadados `solid.parts` (faixa `start/count`, nome, cor e `matrix` relativa) | O resto do editor assume **um mesh por sólido** (pick, realce, arraste, STL): fundir em uma malha não indexada no espaço local da base reaproveita tudo e mantém nome/cor/transformação da base. Guardar só faixas + matriz (sem cópias da malha) permite desfazer a fusão com exatidão mesmo depois de mover/girar/escalar o composto, devolvendo coordenadas, nomes e cores originais; `primitive = null` evita re-tesselação incoerente. `Ctrl+clique` (vista e lista) foi o mínimo para marcar 2+ sem introduzir transformação em grupo: painel/arraste continuam na âncora | 12/09/2026 |
| 022 | **Splash de abertura** em HTML/CSS + timer no `boot()` (`App.dismissSplash`/`App.isSplashOpen`), dispensável por clique/tecla/rolagem; versão em **fonte única** `js/version.js` (`Dweb.VERSION`), espelhada em `package.json`; **a cada deploy +0.1** | O requisito pede a tela de abertura com nome e versão. Deixar o markup no HTML faz a splash aparecer antes do WebGL e funcionar em `file://`; o timer só começa depois de `App.init()` para a splash não expirar antes de ser pintada. Uma constante JS evita divergência entre splash e menu *Sobre* (o `package.json` não é legível em `file://`); a regra +0.1 fica registrada no próprio `js/version.js`, aqui e é conferida pelo teste `[1]` | 14/12/2026 |
| 023 | **Módulo 2D** em overlay DOM com `<canvas>` 2D (`js/draw2d.js`), modelo de vértices/segmentos e **extrusão própria** (ear clipping + prismas/paredes finas, sem `ExtrudeGeometry`); geometria resultante registrada no `Store` como qualquer sólido | Desenhar sobre o canvas 2D é mais simples e preciso que criar/editar malhas em Three.js, e o `<canvas>` fica sobre as 4 vistas sem interferir na renderização WebGL. A extrusão própria mantém o bundle sem `examples/js` e controla o resultado (tampas planas, paredes finas para segmentos abertos, `userData` com altura/espessura/contornos) usado pela UI e pelos testes; o sólido sai como `BufferGeometry` não indexado com normais planas, compatível com picking, arestas, STL e tesselação travada | 15/12/2026 |
| 024 | **Renderizar = foto da cena** num módulo próprio (`js/render.js`, `Dweb.Render`) que **mexe temporariamente na cena do editor** (malhas, materiais e `Store.keyLightObj`) e desfaz tudo em `Render.end`: shadow map `PCFSoftShadowMap` só no renderer de exportação, normais suaves por ângulo de dobra numa cópia não indexada, piso `ShadowMaterial` temporário na vista Usuário, luz principal **relativa à câmera** e superamostragem 2× | Reaproveitar a cena (em vez de clonar malhas) mantém cores, materiais, transformações e o enquadramento idênticos aos da vista, sem duplicar memória nem lógica de cena; o custo é um ciclo begin/end que precisa restaurar cada campo tocado (incluindo frustum e shadow map). Sombras exigem um renderer com `shadowMap` — fica só no `exportRenderer` para não pesar o laço das 4 vistas nem mudar o visual de edição. Normais por ângulo de dobra (e não `computeVertexNormals`) mantêm quinas de cubo/pirâmide vivas e arredondam esfera/cone/hemisfério; o limite de triângulos protege o render de malhas de 1600 triângulos × muitos sólidos. A luz presa à câmera (`LIGHT_RIG`) evita o problema da luz fixa do editor: de frente ela esconde a sombra atrás do objeto. `ShadowMaterial` desenha só a sombra, sem introduzir um piso de cor que brigaria com o fundo escolhido. Superamostragem 2× + redução no canvas 2D é o antialias portátil (sem depender de MSAA do driver) | 15/12/2026 |

| 025 | **Undo/Redo por snapshots** no `Store` (`Store.commit/transaction/undo/redo`, `HISTORY_LIMIT = 50`, coalescência 600 ms por `key`, geometrias aposentadas só descartadas quando nenhum estado aponta para elas) com botões de ícone na topbar antes de Grade/Snap e atalhos `Ctrl+Z`/`Ctrl+Y`/`Ctrl+Shift+Z` | comandos inversos para Anexar/Separar/tesselação exigiriam guardar cópias das malhas de qualquer forma; o snapshot com **referência** à malha (em vez de clone) mantém o custo O(nº sólidos) por passo e preserva ids, seleção, materiais e nomes automaticamente. Adiar `geometry.dispose()` (lista de geometrias aposentadas) evita destruir malhas que um estado anterior ainda usa; descartar por inteiro quando o histórico rola ou é resetado limita a memória. Transações + chave de coalescência tornam gestos contínuos (arraste, cor, slider) um único Ctrl+Z sem precisar instrumentar cada listener | 15/12/2026 |
| 026 | **Luzes spot** com duas pontas (`origin`/`target`), vetor de direção unitário (`dir`, eixo origem→destino) e sentido (`sense` ±1) em módulo próprio (`js/lights.js`, `Dweb.Lights`), painel no menu (`#panel-lights`), `shadowMap` `PCFSoftShadowMap` no renderer do editor com `autoUpdate=false` + `needsUpdate` por frame e gabarito (eixo, cone, marcadores) | O pedido separa **origem e destino**, **direção** e **sentido** e exige sombra na cena. Guardar `dir` unitário + `sense` (em vez de só posição/alvo) deixa o sentido explícito e reversível (a ponta que emite troca sem espelhar o vetor), e editar a direção em qualquer ponta preserva o comprimento origem↔destino (a outra ponta acompanha). O `SpotLight` no editor usa shadow map próprio (`1024²`, `distance = 0` para intensidade uniforme no cone) e as malhas recebem `castShadow`/`receiveShadow`; `autoUpdate=false` com um `needsUpdate` por frame evita gerar o shadow map 4× por frame (uma vez por vista). Os gabaritos ficam num grupo à parte para serem ocultados na foto sem desligar as luzes. O snapshot do histórico ganha as luzes (objetos leves) para Ctrl+Z/Ctrl+Y valer também para criar/editar/excluir luz | 15/12/2026 |
| 027 | **Luz no painel *Modificar***: seleção **mútua** entre sólido e luz (`selectLight` limpa `selectionId/selectionIds`; `select/selectMany/toggleSelect/addSpotLight` limpam `selectedLightId`), grupo `#light-transform` reusando os mesmos `input.v[data-light]`/`.light-sense` do flyout, e arraste das pontas na vista por **picking projetado em pixels** (`Viewport.pickLightEnd`, 12 px, prioridade da luz selecionada) com `Viewport.dragPlanePoint` + `Store.moveLightEnd` (sem commit) e um passo `Mover ponta da luz` no `pointerup` | O pedido quer alterar as luzes também pelo *Modificar*, “na posição dos vértices de origem e destino”. Seleção mútua evita um painel ambíguo com campos de sólido e de luz ao mesmo tempo e mantém o badge/“objeto ativo” previsível; `selectLight` passa a emitir o evento mesmo quando a luz já estava selecionada para que clicar numa ponta sempre abra o *Modificar*. Reaproveitar os campos do flyout (mesmos `data-light`/`data-axis`) evita duplicar estado e deixa os dois painéis sincronizados de graça. Projetar as pontas na tela (em vez de `Raycaster` em `LineSegments`, que depende do `threshold` em unidades de mundo) mantém a área de clique constante em qualquer vista/zoom, funciona com o gabarito oculto e dispensa malhas extras; `moveLightEnd` sem commit + `commit` no `pointerup` garante um único Ctrl+Z por arraste, como no arraste de sólidos. As pontas sempre movem no plano da vista (não há rotação/escala de luz), o que mantém o gesto simples e previsível | 15/12/2026 |
| 028 | **Importação de modelos 3DS/OBJ** em módulo próprio (`js/model-io.js`, `Dweb.ModelIO`) com parsers manuais (OBJ texto; 3DS por chunks) e item **Importar 3DS / OBJ…** no menu principal abrindo o input oculto `#model-input`; `App.loadFiles` roteia por extensão (`ModelIO` para `.obj`/`.3ds`, `STLIO` para o resto), mantendo o contrato de resultado do STL | O pedido liga a importação ao menu principal; um parser próprio (como o do STL) evita `examples/js` e mantém o editor offline/`file://`, reutilizando `Store.addGeometry`, seleção, enquadramento, lista e undo/redo sem caminho novo. O 3DS é binário por chunks e usa Z-up: converter na leitura `(x,z,-y)` evita o modelo “deitado” na cena Y-up; aplicar a `MESH_MATRIX` (eixos + origem) e fundir os `N_TRI_OBJECT` numa geometria espelha o que o editor espera (um sólido por arquivo, depois anexável). O OBJ fica no mesmo contrato aceitando polígonos (leque), índices negativos e `vn` opcional; como o `App.loadFiles` decide o parser pela extensão, o drag & drop também ganha os dois formatos sem mudar o botão *Abrir STL* | 15/12/2026 |
| 029 | **Gauge de potência da luz spot no painel *Modificar***: `label.slider-row.light-power` dentro de `#light-transform` com `#inp-mod-light-intensity` (range `0`–`5`, passo `0.05`) + `#out-mod-light-intensity`, usando o mesmo `Store.setLightIntensity` do flyout e classes comuns `.light-intensity`/`.light-intensity-out` coletadas em `el.lightIntensityInputs`/`el.lightIntensityOutputs` (listeners e `syncLights` em loop, pintando o flyout e o *Modificar* juntos) | O pedido quer regular a potência de iluminação ao modificar uma luz spot. Duplicar o slider com o mesmo `data`/classes (em vez de criar um estado “potência do Modificar” ou mover o editor do flyout para a sanfona) mantém uma única fonte de verdade (`light.intensity` no `Store`), garante que ajustar por qualquer um dos dois painéis atualize o outro (`lights-changed` → `syncLights`) e reaproveita de graça a reaplicação ao `SpotLight`, o readout `0.00` e o passo de histórico `Intensidade da luz` com coalescência de 600 ms (um Ctrl+Z por arraste do slider). O range/step repete os limites de `Dweb.Lights` (`MIN_INTENSITY`/`MAX_INTENSITY`) e o gauge fica dentro do grupo `#light-transform`, visível só com luz selecionada, sem poluir o *Modificar* de sólidos | 15/12/2026 |
| 030 | **Novo tipo de luz omni** irradiando em todas as direções: `light.type = 'spot' \| 'omni'` (default `'spot'`), `Store.addOmniLight` (núcleo `addLight` compartilhado; nome `Omni01…` com contador por prefixo e passo `Adicionar luz omni`), `Dweb.Lights.isOmni`, `THREE.PointLight` sem `target` (`distance = 0`, `castShadow`, sombra cúbica 512², `far = 500`) com gabarito de três anéis ortogonais + cruz, setters spot recusando omni, snapshot com `type`, e UI com **Nova omni**/chip **OMNI**/`data-spot-only` escondendo ângulo, penumbra, direção, Destino e sentido; no *Modificar* a omni mantém Potência + Posição e arrasto só da cruz | O pedido quer um novo tipo de luz que irradia para todos os lados; usar `THREE.PointLight` com `distance = 0` dá iluminação constante em todas as direções (como o `SpotLight` com `distance = 0` já fazia no cone) e sombras cúbicas sem introduzir atenuação que mudaria o visual das luzes existentes. Manter `type` explícito e um único `addLight`/`attach` evita duplicar criação/histórico e deixa spot e omni conviverem na mesma lista e nos mesmos painéis; a omni não ganha campos falsos (`target`/`dir`/`sense`) e os consumidores checam a presença, então não há estado “morto” a manter sincronizado. Esconder os campos spot via `data-spot-only` (em vez de uma UI paralela) reaproveita `syncLights`, o slider de potência compartilhado e os mesmos `input.v[data-field="position"]`, e o gabarito de anéis + cruz comunica visualmente a irradiação em todas as direções. Guardar `type` no snapshot (`captureLight`/`createLightFromState`, com recriação se o tipo mudar) mantém Ctrl+Z/Ctrl+Y de criar/excluir/editar a omni coerente, inclusive recriando o `PointLight` e os anéis | 15/12/2026 |
| 031 | **Objeto default = Plano cinza**: nova primitiva `plane` (`Plano`, 20 × 0,4 × 20 via `Primitives.PLANE_THICKNESS = 0,02`, 48 triângulos, `buildBox` fechado/exportável em STL), primeira da lista `Primitives.SHAPES`, sempre com material `gray` (`#b7c2d2`, `Primitives.DEFAULT_MATERIALS.plane`) e usada por `App.seedExample` no lugar do cubo de exemplo (`Plano01` apoiado na grade, selecionado, ponto zero do histórico) | O pedido quer um “plano” como quadrado fino que sirva de base para os objetos criados e que seja o objeto default cinza. Fazer dele uma **primitiva fechada** (caixa fina, em vez de um `PlaneGeometry` sem espessura) mantém o contrato do editor: seleção/picking, arestas, realce, tesselação 48–1600, Anexar/Separar, exportação STL e histórico funcionam sem exceções. Reaproveitar `buildBox` com dimensões por eixo evita geometria nova e conserva a contagem `12·cols·rows`; a espessura proporcional ao `size` (0,4 em 20) é fina o bastante para ler como base e ainda dar volume visível nas 4 vistas. O material fixo em `DEFAULT_MATERIALS` garante o cinza mesmo quando a cor padrão das malhas é alterada, sem mudar o comportamento das outras primitivas | 15/12/2026 |
| 032 | **Câmeras de cena e vistas substituídas**: `js/cameras.js` (`Dweb.Cameras`: `position`, `target`, `fov` 10°–120°, `THREE.PerspectiveCamera` + gabarito de frustum/eixo/cruz/octaedro em `Store.cameraHelpersGroup`), `Store.cameras`/`Store.cameraViews` (uma câmera por janela), APIs `addCamera/removeCamera/selectCamera/setCameraName/setCameraFov/setCameraPosition/moveCameraEnd/setCameraView/toggleCameraView/clearCameraViews`, painéis `#panel-cameras` e `#camera-transform` (FOV, Posição/Alvo, **Exibir na vista**), snapshots com `cameras` + `cameraViews` (`applyCamerasState`/`applyCameraViewsState`), `Viewport.bindCamera`/`unbindCamera` + `pickCameraPoint`/`dragCameraEnd` com vista da câmera bloqueando pan/zoom/frame, e `App.syncCameraViews` (título, eixo, botão **Restaurar** no cabeçalho, render da vista com piso de contato e rótulo com o nome da câmera) | O pedido quer criar câmeras “como as luzes”, editar posição e ponto visto e substituir uma das vistas pela câmera. Modelar `position`/`target` como duas pontas (em vez de `origin`/`target` de luz) deixa a edição direta nos dois painéis e no arraste; projetar os pontos em pixels e reusar `dragPlanePoint`/Snap mantém a mesma ergonomia das luzes sem criar gizmo. Uma `PerspectiveCamera` própria por janela (`boundCameraObj`, separada da `baseCamera` original) permite exibir a câmera em qualquer uma das 4 janelas sem destruir a configuração de navegação original e sem conflitar com a vista Usuário; bloquear pan/órbita/zoom/enquadramento na janela substituída garante que a vista seja realmente a da câmera (posição/alvo/FOV só mudam no painel/arraste) e `Store.cameraViews` como mapa por janela admite câmeras diferentes em janelas diferentes, com troca/remoção/undo coerentes. Guardar `cameras` e `cameraViews` no snapshot faz Ctrl+Z/Ctrl+Y restaurar câmera, gabarito e vínculo de vista em um passo, e ocultar `cameraHelpersGroup` no Renderizar evita que o frustum saia na foto | 15/12/2026 |
| 033 | **Importação de modelos 3MF (ZIP + XML)** no mesmo `js/model-io.js` (`Dweb.ModelIO.parse3MF`) com leitor ZIP/OPC, inflate DEFLATE, tokenizador XML, transforms e componentes próprios, sem dependências; menu/input/dica/`App.loadFiles` passam a aceitar `.3mf` e `EXTENSIONS`/`accepts`/`is3MF`/`parse` (detecção por assinatura PK) cobrem o formato | O 3MF é um container ZIP/OPC com XML; um leitor mínimo próprio mantém o editor offline/`file://` sem `fflate`/`jszip`/`DOMParser`, e o mesmo contrato de resultado do STL/OBJ/3DS (`{ name, geometry, triangleCount, bounds, format, objectCount }`, `source = '3mf'`) reaproveita `Store.addGeometry`, seleção, enquadramento, lista e undo/redo sem caminho novo. O parser lê o diretório central e descomprime stored/deflate (ZIP64/senha/outros métodos são recusados com mensagem clara), localiza a parte 3D por `_rels/.rels` com fallbacks e interpreta `resources`/`object`/`mesh`/`components`/`build` com um tokenizador forward-only (funciona no Node sem DOM). A matriz afim 3MF em vetor linha (`p' = p·M`) é composta na ordem `component.transform · world`, com guarda de ciclo/profundidade; a unidade é normalizada para milímetros e o Z-up vira Y-up `(x,z,-y)` como no 3DS, com inversão de winding quando o determinante é negativo (componentes espelhados). Materiais, texturas, cores e `beam`/`slice` ficam fora deste recorte (só geometria de malha) | 15/12/2026 |
| 034 | **Exportação 3MF com materiais + leitura de `<basematerials>`**: `ModelIO.to3MF` monta ZIP OPC stored próprio (`buildStoredZip`/`crc32`), grava `<basematerials>` (nome do catálogo + `displaycolor #RRGGBBAA`), um `<object>` por sólido (`pid`/`pindex`) e um `<item>` por objeto, com `matrixWorld` e Y-up → Z-up `(x,-z,y)`; `Store.exportList` passa `color`/`materialId`; botão **Salvar 3MF** (`#btn-save-3mf`, `App.export3MF`); o parser 3MF lê `basematerials`/`pid`/`pindex`/`p1`/`p2`/`p3` (override por triângulo), devolve `models` (um por item de build) e `App.loadFiles` restaura o material via `Materials.idForColor` e cria um sólido por modelo | O STL não tem campo padrão de material; o 3MF é o formato da própria importação do editor e já tem um lugar normativo para cor (`basematerials`), então gravar o 3MF evita sidecar/invenção de extensão e mantém o arquivo legível por slicers/CAD. Gravar ZIP stored (em vez de implementar deflate no escritor) reaproveita o leitor existente e mantém o código pequeno e determinístico; arquivos 3MF são tipicamente pequenos. Um objeto por sólido + `models` por item de build permite round-trip fiel de nome, cor e material de catálogo/personalizado sem mudar o contrato antigo (`geometry` fundida continua para `parse3MF`); o primeiro triângulo define a cor quando um 3MF externo mistura materiais por face, recorte coerente com “um material por sólido” do editor | 17/12/2026 |
| 035 | Tipografia da marca **3Dweb** = **Monofett** (Google Fonts), embarcada em `fonts/` (`monofett-latin.woff2`, `monofett-latin-ext.woff2`, `OFL-Monofett.txt`) e aplicada via `--display` só ao wordmark (`.splash-logo`, `.brand`); interface continua **Space Grotesk** (`--font`) | A Monofett é uma display/monospace de placar (peso único 400): no splash/topbar dá identidade ao nome, mas em 13px deixa botões, rótulos e painéis ilegíveis — por isso fica restrita à marca, com `.brand small` de volta em `--font`. O padrão offline/`file://` é mantido (woff2 locais, nada de CDN) e a licença OFL da Monofett fica separada em `fonts/OFL-Monofett.txt` | 17/12/2026 |
| 036 | **Cilindro e toro voltam ao catálogo** (`kind: 'cylinder'`/`'torus'`, labels `Cilindro`/`Toro`) no fim de `Primitives.SHAPES`, com `DEFAULT_TRIANGLES` 792 (radial 36 × altura 10) e 864 (tubo 12 × anel 36), `plan()` próprio (`2·r·(h+1)` e `2·r·t`, este com `tubular` múltiplo de 4), `TORUS_TUBE_RATIO = 0,125` e toro deitado no plano XZ (`rotateX(π/2)`) com caixa 20 × 5 × 20 no tamanho padrão | O pedido pede mais dois sólidos sem tirar os atuais; manter o mesmo contrato de `Primitives` faz os dois aparecerem automaticamente no painel *Criar*, com slider de tesselação, STL/3MF, Anexar/Separar e undo/redo. O toro restringe o `tubular` a múltiplos de 4 para a caixa envolvente bater exata em X/Z e a silhueta ficar simétrica nas 4 vistas; a proporção do tubo (1/8 do diâmetro externo) dá um donut clássico sem autointerseção. O cilindro usa `CylinderGeometry` fechado (tampas para STL) e a penalidade de aspecto `radial ≈ 4 × altura` evita malhas degeneradas no slider 48–1600 | 17/12/2026 |
| 037 | **Menu de arquivo + 3MF dedicado + seleção cinza**: os botões STL/3MF saem da topbar e viram itens de `#menu-dropdown` com os mesmos IDs (`#btn-open`, `#btn-save-bin`, `#btn-save-ascii`, `#btn-save-3mf`) e novo `#btn-load-3mf`/`#three-mf-input`; `ModelIO.load3MF` força o parser 3MF e `App.load3MF` adiciona os sólidos (um por item de build, um passo de undo, seleção/enquadramento/status); o sólido selecionado é pintado em cinza (`Store.SELECTION_COLOR = #b7c2d2`) sem caixa/aramado amarelo, guardando `solid.color` real para lista/exportação/foto e restaurando ao desselecionar (a foto usa a cor real em `Render.begin`/`end`) | A topbar ficou limpa para edição e o 3MF ganhou uma entrada explícita além do importador combinado; a cor real não pode se perder ao selecionar (por isso a separação entre estado `solid.color` e cor de exibição), e o realce amarelo foi substituído por cinza para não poluir as vistas nem competir com as cores dos materiais. O cinza reaproveita o material `gray` do catálogo e o importador 3MF continua convertendo para STL em memória, mantendo o pipeline único de carga e o undo/redo | 15/12/2026 |
| 038 | **Exportação 3DS com sólidos, materiais, luzes e câmeras**: `ModelIO.to3DS(solids, { lights, cameras })` grava o binário R3/R4 (MAIN3DS/EDIT3DS, versão 3, `MASTER_SCALE` 1) com materiais deduplicados por cor (`0xAFFF`, difusa/ambiente/especular em `COLOR_F`, brilho percentual, Phong e two-side), malhas no mundo em Z-up `(x,-z,y)` (`0x4100`/`0x4110`/`0x4120` + `FACEMAT 0x4130` + `0x4160` identidade) divididas em lotes de até 65535 vértices/faces, luzes spot/omni nomeadas em `0x4600` (cor em `0x0010`, intensidade em `0x465B`, `0x4610` com alvo/hotspot/falloff; `sense < 0` troca a ponta emissora) e câmeras em `0x4700` (posição, alvo, roll 0, FOV); `App.export3DS` e o item **Salvar 3DS** (`#btn-save-3ds`, `data-menu="save-3ds"`) gravam `3dweb-*.3ds` e informam a contagem de sólidos/luzes/câmeras | O 3DS R4 é o formato do fluxo “estilo 3D Studio” e já era importado; gravar também materiais, luzes e câmeras preserva a montagem da cena ao trocar de ferramenta, reaproveitando o contrato de `ExportList` do 3MF e os objetos leves do `Store` sem dependências. Um material por cor/sólido mantém o mesmo recorte do 3MF; nomes viram ASCII sem acentos (cstrings legadas) com sufixo em colisões; a penumbra da spot vira cone interno (`hotspot = ângulo·(1−penumbra)`, `falloff = ângulo·penumbra`), o `sense < 0` exporta posição/alvo físicos e a malha é dividida em objetos quando passa dos limites de 16 bits do formato. Texturas/UVs, keyframer/hierarquia, near/far e materiais por parte interna ficam fora deste recorte; o parser 3DS de importação continua lendo só as malhas | 15/12/2026 |
| 039 | **Subtração booleana A − B por BSP** (`js/csg.js` = `Dweb.CSG`, carregado antes do Store): polígonos convexos com plano, `Vertex`/`Plane`/`Polygon`, `Node` BSP (`build/clipTo/clipPolygons/invert/allPolygons`), `CSG.subtractGeometry(geometryA, geometryB, matrixA?, matrixB?)` com conversão de malhas indexadas/não indexadas, transformação de posição/normal, descarte de triângulos degenerados e triangulação final não indexada; `Store.subtractSelected()` usa a seleção ordenada (primeiro = base `A`, segundo = ferramenta `B`), leva `B` ao espaço local de `A`, valida a interseção das caixas, mantém id/nome/cor/material/transformação de `A`, remove `B` e faz tudo em um passo de histórico (`Subtrair sólidos`); `App.subtractSelected()`, botão `#btn-obj-subtract` (**Subtrair**) no grupo *Combinar sólidos* (habilitado só com exatamente 2) e `Store.getBooleanError()` | A seleção múltipla já era ordenada e guardava a âncora no primeiro marcado, então a mecânica pedida (“escolhe o primeiro e o segundo”) cabia sem criar um modo/ferramenta novo: o primeiro vira base e o segundo ferramenta. Fazer o CSG em `js/csg.js` (sem dependência externa, offline/`file://`) mantém o núcleo booleano testável em Node e separado da UI; operar no espaço local de `A` (`inversa(matrixWorld A) × matrixWorld B`) preserva a transformação do sólido base e evita reescrever posição/rotação/escala, enquanto a checagem de caixas no mundo e o retorno `null` para volume vazio evitam corromper a cena. O resultado não indexado com normais interpoladas/invertidas mantém o sombreamento e o pipeline de STL/3MF/3DS; limpar `primitive`/`parts` e remover a ferramenta num único `transaction` dá undo/redo coerente | 15/12/2026 |
| 040 | **Seleção mantém a cor do material + contorno amarelo**: `Store.SELECTION_COLOR = '#ffb020'` volta a ser a cor padrão do realce (`settings.accentColor`, controlado por *Realce (seleção)* / `#inp-select`); `applySolidDisplayColor` sempre usa `solid.color` (a malha nunca fica cinza ao selecionar); `Store.refreshHighlight` exibe `solid.highlight` só no(s) sólido(s) selecionado(s) com a cor de destaque, mantendo `solid.edges` na cor normal das arestas; `buildHighlight` nasce amarelo e invisível; a foto continua usando a cor real e sem o contorno | O requisito pede manter a cor atual do material do sólido selecionado e apenas circundá-lo com uma linha amarela. O cinza da ADR 037 escondia a cor/material do objeto; reaproveitar a caixa de realce existente (folga de 1,5%, depth test ativo) não altera malha, picking, exportação nem foto, e o controle *Realce (seleção)* já existente volta a valer para a linha | 21/12/2026 |
| 041 | **Plano inicial com escala 2 e espessura fixa de 0,05**: `Primitives.PLANE_THICKNESS` passa a ser a espessura **absoluta** do plano (0,05, não mais a fração 0,02 do `size`) e `Primitives.dimensions('plane', s)` devolve `{ x: s, y: 0,05, z: s }`; `App.seedExample` cria o `Plano01` com `SEED_PLANE_SIZE = 40` (escala 2 do lado padrão 20 → 40 × 0,05 × 40, 48 triângulos); testes `tess-test` (plano 20 × 0,05 × 20 e espessura fixa em 40) e `browser-test` (dimensões do plano inicial e escala 40 → 80) atualizados | O pedido quer o plano inicial com **escala 2** e **só 0,05 de espessura**. Tornar a espessura absoluta (em vez de proporcional ao `size`) mantém a folha com 0,05 em qualquer tamanho — inclusive depois de re-tesselar, porque `Store.setTriangles` reconstrói a malha só com `kind`/`size` do descritor — e evita gravar espessura no descritor do sólido; `SEED_PLANE_SIZE` separa o tamanho do objeto default do padrão da primitiva usada pelo painel *Criar* (20). A folha de 0,05 não muda picking, realce, STL/3MF/3DS nem tesselação (volume 20, grade 12·cols·rows) | 22/12/2026 |
| 042 | **Login Google como portão de entrada, opcional e desligável**: `js/auth.js` (`Dweb.Auth`) só bloqueia quando há Client ID real **e** a página está em `http(s)`; em `file://` (execução local e teste de navegador) o portão não se aplica, preservando o uso por duplo clique e a suíte headless. A conferência das claims (iss/aud/exp/e-mail/domínio) é feita no navegador — decisão explícita por não haver servidor | `js/auth.js`, `js/app.js` | O pedido é identificar quem usa o editor com uma conta Google, sem tirar o app do modo estático. O portão só entra em cena onde faz sentido (site publicado em http/https com Client ID real); `validateClaims` barra credencial expirada, de outro aplicativo, sem e-mail verificado ou de domínio não autorizado, mas é uma barreira de interface: a proteção real dos arquivos exige validar o ID token no servidor (ex.: `tokeninfo`). O escopo pedido é só identidade — nada do Drive é acessado | 29/12/2026 |

---

## 10. Limitações conhecidas

- **Login Google é uma barreira de interface:** sem servidor, as claims do ID
  token (emissor, Client ID, validade, domínio) são conferidas no próprio
  navegador (`Auth.validateClaims`) e a sessão fica em `localStorage` — quem
  quiser abrir os arquivos de verdade precisa validar o token no servidor. O
  portão só se aplica em **http(s)** com `Auth.CLIENT_ID` preenchido (em
  `file://` o app abre direto). Só pede identidade: nenhum escopo do Drive é
  solicitado.
- **Undo/Redo** guarda até **50 passos**; snapshots leem a geometria por
  referência (malhas substituídas ficam vivas enquanto algum passo aponta para
  elas) e o histórico é zerado no recarregamento e depois do plano de exemplo.
  Aparência, câmera, grade/snap e seleção isolada não entram no histórico. Não
  há edição de vértices/faces nem união/intersecção booleanas. A seleção
  múltipla (`Ctrl+clique`) serve ao **Anexar** e à **Subtração**: transformações,
  campos e arraste continuam agindo só na base (âncora).
- **Subtração booleana**: só existe `A − B` (o primeiro selecionado menos o
  segundo); não há união nem intersecção. O CSG pressupõe malhas fechadas
  (sólidos abertos, não manifold ou com faces coplanares problemáticas podem
  gerar artefatos). O resultado é uma única malha não indexada com a cor/material
  da base: não preserva as cores internas de um composto do **Anexar**, não é
  separável e perde a receita de primitiva/tesselação. Se os sólidos não se
  tocarem ou se `B` cobrir todo `A`, a operação é recusada sem alterar a cena.
- **Luzes (spot e omni)**: na spot, as pontas (origem/destino), o vetor de
  direção e o sentido são editados pelos campos do painel *Luzes* e do painel
  *Modificar*; na omni só a posição (origem) existe. As pontas podem ser
  **arrastadas na vista** (o marcador em cruz é a origem/posição e o octaedro é
  o destino da spot; o arraste move a ponta no plano da vista, com Snap, e vale
  com qualquer ferramenta do mouse — não há alça/gizmo dedicada, o gabarito é a
  referência visual; Rotacionar/Escalar não giram/escalam a luz). Cada spot usa
  `THREE.SpotLight` (`shadow.mapSize` 1024², `distance = 0` para intensidade
  constante no cone) e cada omni usa `THREE.PointLight` (irradia em todas as
  direções, `distance = 0`, sombra cúbica 512² com frustum até `far = 500`); as
  sombras são geradas uma vez por frame no renderer do editor e as luzes **não
  são persistidas** entre sessões (como os sólidos); o gabarito é ocultado na
  foto do **Renderizar**, mas as luzes continuam iluminando/projetando sombra
  nela. A omni não tem atenuação por distância (intensidade constante em todas
  as direções) nem cone/penumbra/sentido.
- **Câmeras de cena**: cada câmera tem posição/alvo/FOV vertical (10°–120°) e
  não há near/far, roll, aspecto próprio nem lente/orthographic camera
  configurável; o gabarito usa aspecto 16:9 fixo, então o frustum é apenas
  indicativo. A vista substituída não tem navegação própria (pan, órbita, zoom
  e Enquadrar são ignorados; a posição/alvo/FOV vêm do painel/arraste) e o
  render usa o aspecto real da janela. Câmeras e atribuições de vista **não são
  persistidas** entre sessões (como sólidos e luzes) e a câmera da vista
  substituída não pode ser movida pelo seu próprio ponto de posição (ele fica
  atrás do near); use outra janela ou os campos X/Y/Z. Excluir a câmera
  restaura a janela original (com undo recriando a câmera e o vínculo).
- **Anexar** não é união booleana: as malhas são concatenadas (sem soldar
  vértices) e o composto usa a cor da base enquanto está anexado — cada parte
  recupera nome e cor originais no **Separar**.
- **Separar** sempre desfaz o composto inteiro (não há separar só um elemento)
  e decompõe `matrixWorld do composto × part.matrix`, então cisalhamento
  (escala não uniforme no composto com partes giradas) é aproximado.
- O **plano** é um quadrado fino finito (20 × 0,05 × 20 no tamanho padrão da
  primitiva; o `Plano01` inicial tem lado **40** — escala 2), sempre cinza e não
  um piso infinito; os objetos criados continuam apoiados em `y = 0`. A
  espessura é **fixa** (`PLANE_THICKNESS = 0,05`), não acompanha o `size`, e a
  tesselação obedece à mesma grade 12·cols·rows do cubo. Nas vistas em
  perspectiva a grade da cena aparece por cima da face superior do plano
  (grade transparente com `depthWrite = false`/`renderOrder = -2` e malha com
  `polygonOffset`) — visual idêntico ao da espessura antiga de 0,4, ou seja,
  não é efeito da folha de 0,05.
- A tesselação é **aproximada**: primitivas só geram contagens discretas
  (plano/cubo/paralelepípedo de 12 em 12 → erro até 18; prisma 6, pirâmide 4,
  esfera/hemisfério/cilindro 3, toro 4, cone 1) e o alvo fica em 48–1600.
- Prisma e pirâmide têm o polígono da base fixo (6 e 4 lados); o slider só
  subdivide a altura em anéis coplanares (não muda a silhueta).
- Sólidos importados de STL não podem ser re-tesselados (o slider fica travado).
- **Importa STL, Wavefront OBJ, 3D Studio 3DS e 3MF (ZIP + XML do modelo
  núcleo, convertido para STL binário em memória antes de carregar)** (sem
  STEP/DXF/FBX). OBJ/3DS e cada item de build 3MF viram **um** sólido (3MF com
  vários itens cria vários sólidos; malhas/componentes dentro do mesmo item são
  fundidos numa geometria não indexada, sem soldar vértices). No 3DS, materiais,
  texturas/UVs, grupos de suavização, luzes e câmeras são ignorados
  (`MASTER_SCALE` também — assume 1); no 3MF, `<basematerials>` (`#RRGGBB` ou
  `#RRGGBBAA`) e `pid`/`pindex`/`p1`/`p2`/`p3` são lidos para recuperar a cor
  do sólido (a primeira cor encontrada quando há várias por triângulo), mas
  texturas, `beam`/curvas, `slice` e miniatura continuam ignorados. O 3DS e o
  3MF são convertidos de Z-up para Y-up `(x,z,-y)`, e o 3MF ainda converte a
  unidade do modelo para milímetros (`micron`/`millimeter`/`centimeter`/`inch`/
  `foot`/`meter`). O 3DS só lê `N_TRI_OBJECT`; o 3MF aceita ZIP stored/deflate
  (sem ZIP64, senha ou outras compressões) e faz o inflate por conta própria. O
  OBJ aceita `v`/`vn`/`f` (polígonos em leque, índices negativos, `vt`
  ignorado) e usa `vn` quando presente. Importação só de arquivo local (seletor
  do menu/`#model-input`, botão *Abrir STL* ou drag & drop), sem URL.
- **Exportação** sempre triangular; STL não grava unidade nem material. O
  **3MF** grava um material por sólido (`<basematerials>` com nome + cor
  `#RRGGBBAA`), um objeto por sólido, geometria já no mundo em milímetros e ZIP
  **stored** (sem deflate, arquivo maior); texturas/UVs, `beam`/`slice` e
  materiais distintos das partes internas de um sólido composto não são
  exportados separadamente. O **3DS** (`ModelIO.to3DS`, botão **Salvar 3DS**)
  grava sólidos em Z-up `(x,-z,y)` com material por cor (`0xAFFF` + `FACEMAT`),
  luzes spot/omni (`0x4600`; cor, intensidade em `0x465B`, cone em `0x4610` com
  `hotspot`/`falloff`) e câmeras (`0x4700`: posição, alvo, roll 0 e FOV); nomes
  viram ASCII sem acentos e malhas acima de 65535 vértices/faces são divididas
  em vários objetos. Não grava texturas/UVs, keyframer/hierarquia, near/far nem
  materiais diferentes nas partes de um sólido composto; o parser 3DS de
  importação continua lendo apenas as malhas (materiais/luzes/câmeras do arquivo
  não são restaurados na cena).
- Malhas com mais de **250 mil triângulos** não recebem overlay de arestas
  (`MAX_EDGE_TRIANGLES`) para não travar a interface.
- Cena não é persistida entre sessões (somente a aparência).
- O splash não tem opção de desligar: sempre aparece no carregamento por ~1,6 s
  (ou até o primeiro clique/tecla/rolagem) e não há tela de abertura “pulável”
  por configuração persistida.
- **Módulo 2D**: a extrusão é simples — um nível por desenho (sem furos,
  chanfros ou múltiplos patamares), contornos são reconhecidos apenas como
  componentes fechados de grau 2 (auto-interseções ou contornos abertos viram
  paredes finas com a espessura informada), o círculo é um polígono de 32 lados
  fixos e o desenho 2D não é persistido nem exportado (só o sólido gerado).
- Testado em Chromium/Edge; Firefox/Safari não foram validados.
- A grade é um plano físico em `y=0`: se um sólido estiver centrado na origem ela
  “corta” o modelo (comportamento esperado de CAD, não é bug).
- A ferramenta do mouse não tem *gizmos* na vista: **Rotacionar** gira em torno
  do centro do objeto no eixo local permitido escolhido pelo `Tab` (o eixo da
  vista ortográfica fica de fora: Frontal X/Y, Lateral Y/Z, Superior X/Z;
  Usuário X/Y/Z) e **Escalar** usa o eixo escolhido pelo `Tab` (Todos/X/Y/Z) —
  não há alças nem seleção de eixo pelo mouse. O cursor do Escalar indica a
  direção do eixo na vista, mas o gesto é sempre o mesmo (direita/cima cresce):
  o cursor é uma pista visual do eixo, não uma alça que se arrasta naquela
  direção.

---

## 11. Pendências / próximos passos

- [ ] Gizmos/handles de transformação na vista (setas de eixo, anel de rotação, alças de escala)
- [ ] Transformação em grupo (a seleção múltipla hoje serve ao Anexar)
- [ ] Espelhar sólido, alinhar e distribuir
- [ ] União e intersecção booleanas (a subtração `A − B` já existe; reutilizar o `Dweb.CSG`)
- [ ] Salvar/abrir cena completa (`.dweb` JSON com sólidos + aparência)
- [ ] Exportação com escala/unidade (mm/cm/in)
- [x] Colar o `Auth.CLIENT_ID` real (Google Cloud, origem `https://base.pro.br` autorizada) em `js/auth.js` e republicar — feito no deploy 2.4: botão do Google renderizado e popup do Google abrindo `base.pro.br` em 29/12/2026
- [ ] Testar o fluxo real de login Google no site publicado com uma conta Google (concluir o login no popup, chip do usuário, **Sair**, sessão de 7 dias) e validar o ID token no servidor — hoje a validação é só no cliente (assinatura não conferida)
- [ ] Definir se o acesso fica aberto a qualquer conta Google (`HOSTED_DOMAIN` vazio) ou só ao domínio `base.pro.br`
- [ ] Testes em Firefox (Playwright) e checagem de acessibilidade
- [x] Inicializar repositório git (22/12/2026, branch `main`, autor configurado; falta definir o remote)

---

## 12. Histórico

| Data | Alteração |
| --- | --- |
| 09/12/2026 | Criação do `memory/dev.md` com o contexto inicial (projeto vazio) |
| 09/12/2026 | Implementação do 3Dweb: 4 vistas, STL I/O ASCII/binário, painel de cores/fundo, edição básica; Three.js r128 vendorizado; testes `tests/stl-test.js` e `tests/browser-test.js` (CDP) passando |
| 09/12/2026 | Reorganização da UI: menu **Aparência** na topbar com painel flutuante de cores; sidebar passa a mostrar **Propriedades** apenas com sólido selecionado (nome, cor, transformação, dimensões, triângulos); testes atualizados (menu, flyout, Esc/clique fora, propriedades) |
| 09/12/2026 | Nome do produto corrigido para **3Dweb** (título, marca na topbar, menu *Sobre*, `package.json`, cabeçalhos e documentação); namespace `Dweb` e chave `dweb.settings.v1` mantidos |
| 09/12/2026 | **Tesselação por sólido**: slider de triângulos (48–1600) no painel de propriedades, `Primitives.plan/createTessellated/descriptor` (alvo aproximado por segmentos), cubo com grade própria sem index, `Store.replaceGeometry/setTriangles` preservando transformação e cores; exportação STL validada para malha não indexada; testes e documentação atualizados |
| 09/12/2026 | **Lista de sólidos na coluna direita**: painel "Criar sólido" (`#shape-list`, gerado de `Primitives.SHAPES`) com cubo, paralelepípedo, prisma, esfera, cone, hemisfério e pirâmide (saem cilindro/toro e os botões da topbar); `buildBox` com dimensões por eixo, `buildHemisphere` (calota + tampa, não indexada) e pirâmide de 4 lados alinhada aos eixos; painel de propriedades com **escala uniforme + escala X/Y/Z**; testes de tesselação e de navegador ampliados (`shot-solidos-criados.png`, `shot-escala-solido.png`) |
| 09/12/2026 | **Sidebar em sanfona**: `#sidebar-accordion` com os itens *Criar* (os 7 sólidos) e *Modificar* (grupos **Mover**, **Rotacionar** e **Mudar escala**, além de "Zerar transformação"), um aberto por vez via `setAccordion`/`Dweb.UI.setAccordion`; os campos de transformação saíram de *Propriedades* (que fica com nome, cor, dimensões, triângulos, duplicar/excluir); *Modificar* mostra o nome do selecionado no cabeçalho e um aviso quando não há seleção; testes `[1d]`/`[1e]` ampliados (`shot-sanfona.png`) |
| 12/09/2026 | **Tipografia humanista**: troca da pilha do sistema (`Segoe UI`/`Roboto`) por **Open Sans** (Google Fonts, variável 300–800) baixada para `fonts/` (`open-sans-latin.woff2`, `open-sans-latin-ext.woff2` + `OFL.txt`) e declarada por `@font-face` no topo de `css/style.css` (`--font`); nada de CDN, continua funcionando offline e por `file://`. Teste `[1a]` novo confere o carregamento do woff2 e a família aplicada; o filtro de console passou a ignorar mensagens de performance do driver WebGL por software |
| 12/09/2026 | **Fonte trocada para Space Grotesk** (Google Fonts, variável 300–700): `fonts/space-grotesk-latin.woff2` + `fonts/space-grotesk-latin-ext.woff2` + `OFL.txt` substituem os arquivos da Open Sans (removidos); `@font-face` e `--font` atualizados; teste `[1a]` passou a exigir a família *Space Grotesk* |
| 12/09/2026 | **Transformação pelo mouse no *Modificar***: seletor **Ferramenta do mouse** (`#tool-picker`: Mover / Rotacionar / Escalar, atalhos `V`/`R`/`S`, `aria-pressed`) grava `settings.editTool` (persistido); o arraste do sólido selecionado passa a mover (como antes), girar (horizontal = eixo vertical da vista, vertical = eixo horizontal, 0,5°/px, snap em graus) ou escalar uniforme (160 px = 2×); `Viewport.rotateSolid/scaleSolid` partem de `startQuat`/`startScale` e o cursor do `.vp-body` segue `#viewports[data-tool]`; teste `[6b]` novo (`shot-ferramenta-mouse.png`), `[1d]` atualizado |
| 12/09/2026 | **Escala por eixo (TAB) + etiqueta na vista**: `Store.SCALE_AXES`/`settings.scaleAxis` (padrão `all`, persistido) com `setScaleAxis/cycleScaleAxis`; `Tab` (e `Shift+Tab`) só com a ferramenta **Escalar** cicla Todos → X → Y → Z chamando `App.cycleScaleAxis()` (statusbar avisa o eixo), `Viewport.scaleSolid` multiplica apenas o eixo de `drag.scaleAxis` (fixado no `pointerdown`) e mantém os demais em `startScale`; `.vp-scale-tag` no canto de cada `.vp-pane` (visível só no modo Escalar, destacada na vista ativa) via `syncTool()` + `#viewports[data-scale-axis]`; teste `[6c]` novo (`shot-escala-eixo.png`): ciclo, etiqueta, `preventDefault`, escala X/Y/Z isolada, persistência, `Tab` ignorado fora do Escalar e em campos de texto |
| 12/09/2026 | **Cursor do Escalar pelo eixo na vista**: `Viewport.scaleCursor()` projeta o eixo local do sólido (já girado pelo quaternion da malha) nos eixos de tela e devolve `ew`/`ns`/`nesw`/`nwse`/`depth`; `Viewport.updateScaleCursor()` grava `.vp-body[data-scale-cursor]` com cache (`_scaleCursor`) e o CSS mapeia para `ew-resize` / `ns-resize` / `nesw-resize` / `nwse-resize` / `all-scroll` (durante o arraste continua `grabbing`; `all`/outras ferramentas mantêm o cursor padrão). Atualizado por `updateCamera()` (orbitar/enquadrar/resize), `pointerdown`/`pointerup` (eixo travado `drag.scaleAxis`) e por `App.bindStoreEvents()` (`settings-changed`, `selection-changed`, `transform-changed`); teste `[6c]` ganhou checagens de cursor nas 4 vistas para X/Y/Z, no sólido girado 90° em Y e fora do Escalar |
| 12/09/2026 | **Anexar / Separar (sólidos compostos) no *Modificar***: seleção múltipla por `Ctrl+clique` (vista e lista, `Store.selectionIds/toggleSelect/selectMany/getSelection/isSelected`; âncora = primeiro marcado), destaque de todos os selecionados e badge `Base +N`; grupo `#tool-combine` com `#btn-obj-attach` (**Anexar**) e `#btn-obj-detach` (**Separar**); `Store.attachSelected()` funde os selecionados na base (`mergeParts` não indexado + `solid.parts` com faixa/nome/cor/matriz relativa, `primitive = null`); `Store.detachSelected()` recorta as faixas (`sliceGeometry` com `inversa(part.matrix)`), recria os sólidos com nome/cor/coordenadas originais e transformação `matrixWorld × part.matrix` decomposta; `App.attachSelected/detachSelected` com aviso na statusbar e `#tess-hint` própria para compostos; testes `[6d]`/`[6e]` novos (seleção múltipla, fusão, separação após transformar o composto, restauração da cena) e `[1d]` atualizado (5 grupos no Modificar) |
| 14/12/2026 | **Splash de abertura + versão 0.3**: `#splash` no início do `<body>` (nome **3Dweb**, subtítulo, `versão 0.3` e barra animada) com CSS próprio em `css/style.css`; `js/version.js` (`Dweb.VERSION`) vira a fonte única da versão (também no menu *Sobre* e espelhada em `package.json` = `0.3.0`); `js/app.js` ganha `beginSplash`/`App.dismissSplash`/`App.isSplashOpen` (fade de 500 ms, fechamento automático em 1100 ms e dispensa por clique/tecla/rolagem); regra de deploy **+0.1** documentada; testes `[1s]` novos e `[1]`/`[1b]` ampliados (`shot-0-splash.png`); harness do teste passou a esperar o target `page` e a fechar o navegador via CDP (`Browser.close`) |
| 15/12/2026 | **Módulo 2D + versão 0.4**: `js/draw2d.js` (`Dweb.Draw2D`) com overlay `#draw2d-overlay`/`#draw2d-canvas` aberto pelo item **Desenho 2D…** do menu; ferramentas Reta/Quadrado/Círculo/**Arco**/Mover vértice/Apagar segmento com snap global, grade, prévia tracejada e info de contornos; **arco** (`Draw2D.arc(cx, cy, raio, início, fim, segmentos)`, passos proporcionais à abertura, 2π fecha o contorno; ferramenta em centro → início → fim); `Draw2D.extrude()` (ear clipping + prismas de contornos fechados + paredes finas de segmentos abertos, `userData.kind='extrusion'`/`source='draw2d'`); `App.extrudeSketch()` registra o sólido no `Store` e enquadra; CSS do overlay; `#tess-hint` distingue extrusão; **união de vértices próximos/sobrepostos** (`mergeVertices`/`Draw2D.weld`, reuso em retas/polígonos, `moveVertex` e arraste com ímã de 8 px); `Dweb.VERSION`/`package.json` em **0.4**; testes `[12b]` novos (`shot-draw2d.png`, `shot-extrusao.png`) |
| 15/12/2026 | **Tela cheia por vista**: botões `.vp-max` dos 4 cabeçalhos (Superior/Frontal/Lateral/Usuário) ganham rótulo visível **Tela cheia** (ícone ⛶) e, com a vista maximizada, mudam para **Voltar às 4 vistas** (ícone ⤡, `aria-pressed=true`, contorno/realce em `--accent`), sincronizados por `syncMaxButtons()`; `toggleMaximize` valida a vista, alterna `.maxed`/`.is-max`, grava `#viewports[data-max-view]` e é exposto em `App.toggleMaximize`/`App.getMaximizedView`; teste `[11]` percorre as 4 vistas (entrar, só ela visível, texto/estado do botão, restaurar as 4 telas) |
| 15/12/2026 | **Mover forma no módulo 2D**: nova ferramenta `move` (`data-draw-tool="move"`, botão **Mover forma** entre Arco e Mover vértice, cursor `move`) e API `Draw2D.moveShape(vertexId, dx, dy)` que translada a forma inteira (componente conexa por segmentos via `shapeVertexIds`), une vértices que caírem sobre outra forma (`weldIntoNeighbors`) e devolve `{ moved, merged, vertices }`; destaque da forma sob o cursor (`hoverShapeIds`), snap global no arraste e status “Forma movida.”; testes `d2move` (9 checagens) e contagem de ferramentas em 7 |
| 15/12/2026 | **Módulo de materiais foscos por objeto**: `js/materials.js` (`Dweb.Materials`) com catálogo de 7 materiais (Azul, Amarelo, Verde, Vermelho, Branco, Cinza, Preto) com cor + acabamento fosco (`shininess: 4`, `specular: #0c0e11`) e API `get/has/findByColor/idForColor/nameOf/finishOf`; cada sólido ganha `materialId` (`Store.setSolidMaterial`, `setSolidColor`/`applyColorToAll` resolvem o material pela cor; duplicar/anexar/separar preservam o material); paleta `#material-swatches` com `aria-pressed` + `#material-name` e “Cor personalizada” (`#inp-mesh-selected`); teste `[4b]` novo (`shot-materiais.png`) |
| 15/12/2026 | **Materiais no menu principal + Renderizar vista**: a paleta e a cor personalizada saíram de *Propriedades* para o flyout `#panel-materials` (item **Materiais…**, `data-menu="materials"`, APIs `UI.openMaterials/closeMaterials`, fechamento por fora/`Esc`/outro flyout); *Propriedades* mantém `#prop-material-name` + botão `#btn-obj-materials` que abre o flyout; cada `.vp-head` ganhou o botão `.vp-render` (**Renderizar**) que usa `App.renderView(viewId)` (renderer auxiliar, oculta grade/eixos/realce durante o frame, PNG 1280 px) e abre `#render-overlay` com preview e **Salvar PNG** (`3dweb-render-<vista>-<timestamp>.png`); `Esc` fecha o preview sem limpar seleção; testes `[4b]` atualizados e `[11b]` novo (`shot-render.png`) |
| 15/12/2026 | **Renderizar faces na visão do usuário**: `App.renderView` passou a renderizar sempre as **faces sólidas** dos sólidos visíveis (forçando `wireframe=false` e ocultando `edges` durante o frame), enquadrando a cena toda em `Store.contentBounds(false)` via `vp.frameBox(box, aspect)` com a orientação atual da vista (na vista Usuário, os objetos aparecem inteiros na perspectiva); câmera (`target/distance/yaw/pitch/viewHeight`), wireframe, arestas, grade/eixos e realces são restaurados no `finally`; `#render-hint` atualizado; teste `[11b]` ampliado (faces com exibição em aramado, câmera inalterada, bounding box do PNG sem tocar as bordas) |
| 15/12/2026 | **Foto da cena no Renderizar** (novo `js/render.js` = `Dweb.Render`, registrado no `index.html` entre `draw2d.js` e `ui.js`): `Render.setup` liga o shadow map (`PCFSoftShadowMap`) no renderer de exportação; `Render.begin/end` preparam e desfazem a cena — `castShadow`/`receiveShadow` nos sólidos, cópia não indexada com **normais suaves por ângulo de dobra** (`SMOOTH_ANGLE = 35°`, `SMOOTH_MAX_TRIANGLES = 20000`, aglomerados ≤ 256 cantos), `flatShading = false`, piso temporário `ShadowMaterial` (`GROUND_SHADOW_OPACITY = 0.32`) só na vista Usuário (plano `contentBox.min.y`) e `Store.keyLightObj` reposicionada com frustum ortográfico de sombra ajustado aos cantos de `photoBox` (2048², `bias = -0.0005`, `normalBias = raio × 0,01`), incluindo descarte do shadow map no fim; `Render.photoBox(box, dir)` = caixa do conteúdo + sombra projetada; `Render.lightDirection(camera)`/`LIGHT_RIG` põem a luz **alta à esquerda da câmera** (sombra ao lado do objeto) na perspectiva, mantendo a direção fixa nas ortográficas; `App.renderView` enquadra a câmera antes de montar a luz, renderiza com **superamostragem 2×** (`Render.SUPERSAMPLE`) e reduz com `encodeRenderPng()`; `#render-hint` atualizado; testes de navegador (`[11b]`) e Node passando |
| 15/12/2026 | **Undo/Redo**: histórico de estados no `Store` (`commit/transaction/undo/redo/canUndo/canRedo/resetHistory/getHistoryInfo`, `HISTORY_LIMIT = 50`, coalescência de 600 ms por `key`, geometrias aposentadas descartadas só quando nenhum estado aponta para elas, evento `history-changed`); commits em criar/excluir/duplicar/anexar/separar/tesselar/renomear/ocultar/material/cor/zerar transformação, um passo por arraste no `Viewport.handlePointerUp` e transações em `App.addPrimitive`/`App.extrudeSketch` (o cubo de exemplo vira o ponto zero do histórico); atalhos `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` com `App.undo`/`App.redo` e status `Desfeito:/Refeito: <passo>`; botões de ícone SVG `#btn-undo`/`#btn-redo` numa `tb-group` **antes de Grade e Snap** (`.btn.icon-btn`), `syncHistory` em `ui.js` e dica na statusbar; teste `[12c]` novo (9 checagens, `shot-undo.png`); `memory/dev.md` atualizado (seção Histórico, ADR 025, atalhos, limitações, pendências) |
| 15/12/2026 | **Luzes spot** (n luzes, origem/destino, direção/sentido, cor e sombras): novo `js/lights.js` (`Dweb.Lights`: defaults, `directionBetween/normalize/clamp*`, `attach/sync/dispose` do `THREE.SpotLight` + gabarito eixo/cone/marcadores); `Store.lights` com `addSpotLight/removeSpotLight/selectLight/getSelectedLight/setLightPosition/setLightDirection/setLightSense/toggleLightSense/setLightColor/setLightIntensity/setLightAngle/setLightPenumbra/setLightName` (cor padrão branca `#ffffff`, nomes `Spot01`…), snapshot do histórico com luzes (`captureLight/applyLightsState`); item **Luzes spot…** (`data-menu="spotlights"`) e flyout `#panel-lights` (lista, Nova luz/Excluir, cor, sliders, grupos Origem/Destino com posição, direção X/Y/Z e botão de sentido), CSS próprio; `shadowMap` (`PCFSoftShadowMap`, `autoUpdate=false` + `needsUpdate` por frame) no renderer principal, malhas com `castShadow/receiveShadow`, gabaritos ocultos no `App.renderView` e `App.getRenderer`; teste `[12d]` novo (16 checagens, `shot-luzes.png`); ADR 026 e docs |
| 15/12/2026 | **Luz spot no painel *Modificar* + arraste das pontas na vista**: grupo `#light-transform` dentro de `#acc-modify-body` (badge `#modify-light-badge`, posição X/Y/Z da **Origem** e do **Destino** e botão `#btn-mod-light-sense`, reaproveitando `el.lightVecInputs`/`el.lightSenseButtons` e os mesmos setters `Store.setLightPosition/setLightSense` do flyout, com `syncLights`/`syncSelected` e abertura da sanfona em `lights-changed` tipos `selection`/`add`); seleção mútua sólido↔luz (`Store.selectLight` limpa `selectionId/selectionIds`, `Store.select/selectMany/toggleSelect/addSpotLight` limpam `selectedLightId`, `clearSelectedLight`), badge do *Modificar* com o nome da luz e `#modify-empty` atualizado; `Viewport.pickLightEnd` (projeção das pontas em pixels, `LIGHT_END_PICK_PX = 12`, prioridade da selecionada, atrás da câmera/fora do frustum ignorados), `handlePointerDown` com `mode: 'light'` (ponta tem prioridade sobre o sólido; clique no vazio limpa sólido e luz), `dragPlanePoint` extraído de `dragSolid` e reusado por `dragLightEnd` (Snap por eixo), `Store.moveLightEnd(id, end, pos)` sem commit e `Store.commit('Mover ponta da luz')` no `pointerup`; `Esc` do `App` chama `Store.selectLight(null)`; CSS do grupo; teste `[12e]` novo (6 checagens, `shot-modificar-luz.png`, total 329 OK / 0 FAIL); ADR 027 e docs (`memory/dev.md`: tabela de recursos, viewport, seção de luzes, atalhos, testes e limitações) |
| 15/12/2026 | **Enquadrar inclui as luzes spot**: `Store.contentBounds(onlySelected, includeLights)` (novo 2º parâmetro opcional) soma as pontas `origin`/`target` de cada luz em `Store.lights` quando `includeLights` é `true` e não há sólido selecionado; `App.frameAll()` (botão **Enquadrar**, `F` sem seleção) e o duplo clique na vista (`Viewport` handler `dblclick`) passam `true`; `App.renderView` e `App.frameSelected` seguem com o padrão `false` (só sólidos); título do botão atualizado ("Enquadrar tudo, sólidos e luzes (F)"); teste `[12f]` novo (3 checagens, total 332 OK / 0 FAIL) e docs |
| 15/12/2026 | **Importar 3DS / OBJ pelo menu principal**: novo `js/model-io.js` (`Dweb.ModelIO`: `parseOBJ`/`parse3DS`/`parse`/`readFile`/`accepts`/`is3DS`/`sanitizeName`/`EXTENSIONS`; OBJ texto com polígonos em leque, índices negativos, `vn` opcional, continuação e comentários; 3DS por chunks `MAIN3DS → EDIT3DS → NAMED_OBJECT → N_TRI_OBJECT` com `POINT_ARRAY`, `FACE_ARRAY` e `MESH_MATRIX`, Z-up → Y-up; resultado `{name, geometry, triangleCount, bounds, format, objectCount}` não indexado com normais planas); item **Importar 3DS / OBJ…** (`data-menu="import-model"`) no topo do menu, input oculto `#model-input` (`accept=".3ds,.obj"`, `multiple`), `UI.openModelImport()` e handler de `change`; `App.loadFiles` escolhe `ModelIO.readFile` ou `STLIO.readFile` pela extensão (drag & drop e botão *Abrir STL* também aceitam), toast neutro e dica de malha importada `(STL/OBJ/3DS)`; `package.json` com `test:model`/`model-test.js`; teste Node `tests/model-test.js` (36 checagens) e `[12g]` no browser-test (6 checagens, `shot-importar-3ds-obj.png`, total 338 OK / 0 FAIL); ADR 028 e docs (`memory/dev.md`: recursos, árvore, ordem de carga, formatos, menu/API, atalhos, testes, limitações) |
| 15/12/2026 | **Gauge de potência da luz spot no *Modificar***: `label.slider-row.light-power` dentro de `#light-transform` com `#inp-mod-light-intensity` (range 0–5, passo 0.05) e `#out-mod-light-intensity`; o slider do flyout `#inp-light-intensity` (`#out-light-intensity`) recebeu as classes `.light-intensity`/`.light-intensity-out`, e `js/ui.js` passou a coletar os dois painéis em `el.lightIntensityInputs`/`el.lightIntensityOutputs` (listener de `input` e `syncLights` em loop, ambos chamando `Store.setLightIntensity`, readouts `0.00` e passo `Intensidade da luz` no histórico); CSS `#light-transform .slider-row`; dica do grupo atualizada; teste `[12e]` ampliado para 9 checagens (gauge aparece com `Potência`/0–5/0.05/`1`/`1.00`; gauge em `3.4` ajusta luz/`SpotLight`/readouts/flyout com undo `1` e redo `3.4`; flyout em `0.25` espelha no gauge e undo volta a `3.4`; total 341 OK / 0 FAIL, `shot-modificar-luz.png` regenerado); ADR 029 e docs |
| 15/12/2026 | **Novo tipo de luz omni (irradia em todas as direções)**: `light.type = 'spot' \| 'omni'` em `js/lights.js` (`isOmni`, `attachOmni`/`syncOmni` com `THREE.PointLight` sem `target`, `distance = 0`, sombra cúbica `OMNI_SHADOW_MAP_SIZE = 512`, `OMNI_SHADOW_FAR = 500`, gabarito de 3 anéis ortogonais em `userData.rings` + cruz em `userData.sourceMarker`, `OMNI_RING_RADIUS = 8`); `Store.addOmniLight` sobre o núcleo `addLight` (nomes `Omni01…` com contador por prefixo em `Store.nextLightName(prefix)`, commit `Adicionar luz omni`/`Excluir luz omni`), guards de omni em `setLightAngle/setLightPenumbra/setLightDirection/setLightSense/toggleLightSense/setLightPosition/moveLightEnd`, histórico com `type` em `captureLight`/`sameLight`/`createLightFromState`/`applyLightsState`; UI **Luzes** com `#btn-light-omni-add` (**Nova omni**), chip `.light-kind` **OMNI**, `data-spot-only` (campos spot ocultos na omni nos dois painéis), títulos **Posição** e dicas próprias, badge/títulos por tipo; painel *Modificar* mantém Potência + Posição e o arrasto da cruz na vista; `Store.contentBounds` soma só a origem quando não há `target`; CSS `.light-kind`/grade da lista; teste `[12h]` novo (9 checagens, `shot-luz-omni.png`, total **350 OK / 0 FAIL**), `[12d]` ajustado ao menu **Luzes…**; ADR 030 e docs (`memory/dev.md`: recursos, modelo de dados, viewport, histórico, seção de luzes/omni, atalhos, testes e limitações) |
| 15/12/2026 | **Importação de modelos 3MF (ZIP + XML)**: `js/model-io.js` ganhou leitor ZIP/OPC próprio (`readZipEntries`/`readZipEntry`: diretório central, stored e deflate, recusa ZIP64/senha/compressão desconhecida), inflater DEFLATE raw (`inflateRaw`: blocos armazenados + Huffman fixo/dinâmico), descoberta do part 3D por `_rels/.rels` (fallbacks `3D/3dmodel.model` e `*.model`), tokenizador/parser XML próprio (`parse3MFDocument`, sem `DOMParser`: `model`/`resources`/`object`/`mesh`/`vertex`/`triangle`/`components`/`component`/`build`/`item`), unidades para milímetros (`UNIT_FACTORS`), `parse3MFTransform`/`multiplyMatrices`, recursão de componentes com guarda de ciclo/profundidade, Z-up → Y-up e inversão de winding em determinante negativo; API `EXTENSIONS = ['obj','3ds','3mf']`, `accepts`, `is3MF` (assinatura PK), `parse3MF` e detecção por conteúdo no `parse`; menu/input/dica/`App.loadFiles` aceitam `.3mf`; `tests/model-test.js` com construtores ZIP/XML (`crc32`, `makeZip`, `make3MF`…) e seções [6]/[7] (ZIP stored/deflate, inflate BTYPE=0/1/2, malha, normais, bbox Z-up→Y-up, `_rels`, unidades, transform/componentes/espelho e 8 erros) e [8] atualizada (57 checagens); `tests/browser-test.js` `[12g]` com fixture 3MF importada pelo `#model-input` (8 checagens, `shot-importar-3ds-obj.png`/`shot-importar-3mf.png`, total **367 OK / 0 FAIL**); ADR 033 e docs (`memory/dev.md`: estado, recursos, árvore, seção de formatos, comandos, cobertura, atalhos e limitações) |

| 15/12/2026 | **Objeto default `Plano` cinza**: nova primitiva `plane` em `js/primitives.js` (`SHAPES`/`BASE_NAMES`/`DEFAULT_TRIANGLES` com 48 triângulos, `PLANE_THICKNESS = 0,02`, `dimensions()` 20 × 0,4 × 20, `plan()`/`createTessellated()` via `buildBox`, `DEFAULT_MATERIALS.plane = 'gray'`), sempre criada com material Cinza (`#b7c2d2`) inclusive por `App.addPrimitive`; `App.seedExample` passa a criar `Plano01` (quadrado fino apoiado na grade e selecionado) como objeto default e ponto zero do histórico; lista *Criar* agora tem 8 sólidos com **Plano** em primeiro; testes `tess-test` (plano nas fórmulas/padrões/dimensões/volume/material) e `browser-test` atualizados (objeto default cinza, slider 48/600/1600, 8 sólidos, plano cinza mesmo com cor padrão azul, total **352 OK / 0 FAIL**, `shot-1-inicial.png`/`shot-criar-solidos.png`); ADR 031 e docs (`memory/dev.md`: requisitos, recursos, modelo de dados, tesselação, testes e limitações) |
| 15/12/2026 | **Câmeras de cena e vistas substituídas**: novo módulo `js/cameras.js` (`Dweb.Cameras`, carregado antes do Store) com defaults (`DEFAULT_POSITION = 40,30,60`, `DEFAULT_TARGET = 0,0,0`, `DEFAULT_FOV = 45`, faixa 10–120, cor `#4fc3f7`), `THREE.PerspectiveCamera` + gabarito (frustum unitário em +Z escalado pela distância, eixo, cruz e octaedro) e `attach/sync/dispose`; Store ganha `cameras`, `cameraHelpersGroup`, `selectedCameraId`, `cameraViews` (`top/front/right/user`), `addCamera`/`removeCamera`/`selectCamera`/`setCameraName`/`setCameraFov`/`setCameraPosition`/`moveCameraEnd`/`setCameraView`/`toggleCameraView`/`clearCameraViews`/`getCameraForView`, seleção mútua com sólidos/luzes, `contentBounds` incluindo posição/alvo das câmeras e histórico com `cameras`/`cameraViews` (`captureCamera`, `sameCamera`, `applyCamerasState`, `applyCameraViewsState`, passos `Adicionar câmera`/`Excluir câmera`/`Posição da câmera`/`Alvo da câmera`/`Campo de visão da câmera`/`Exibir câmera na vista`/`Restaurar vista original`); `Viewport` ganha `bindCamera`/`unbindCamera`/`updateBoundCamera` (PerspectiveCamera própria com bloqueio de pan/zoom/órbita/frameBox), `pickCameraPoint` e `dragCameraEnd` (`mode: 'camera'`, passo `Mover ponto da câmera`); UI `#panel-cameras` (menu **Câmeras…**, lista com tags `SUP/FRT/LAT/USU`, FOV, Posição/Alvo, botões **Exibir na vista** e **Restaurar vistas originais**, `UI.openCameras/closeCameras`) e `#camera-transform` no *Modificar*; `index.html` ganha botão **Restaurar** no cabeçalho das 4 janelas; `app.js` sincroniza vistas/cabeçalhos (`App.syncCameraViews`: título `Câmera: <nome>`, eixo `perspectiva · FOV`, `.is-camera`, botão restaurar), renderiza a vista substituída (`App.renderView` oculta `cameraHelpersGroup`, usa piso de contato e rótulo com nome da câmera) e limpa câmera no `Esc`; CSS dos painéis/indicador; teste `[12i]` novo (13 checagens, `shot-cameras.png`, total **365 OK / 0 FAIL**); ADR 032 e docs (`memory/dev.md`: requisitos, recursos, árvore/ordem, render, seção de câmeras de cena, modelo de dados, histórico, UI, testes, atalhos e limitações) |
| 15/12/2026 | **Rotacionar no centro do objeto e eixos locais (TAB X/Y/Z)**: `Store.ROTATE_AXES`/`settings.rotateAxis` (padrão `y`, persistido e validado) com `getRotateAxis/setRotateAxis/cycleRotateAxis`; `App.cycleRotateAxis` + `Tab`/`Shift+Tab` só com Rotacionar (statusbar avisa o eixo) e `#viewports[data-rotate-axis]`; `Viewport` ganha `solidLocalCenter`/`solidWorldCenter` e `rotateSolid` passa a girar em torno do centro da caixa envolvente da geometria (posição da malha compensada para o centro ficar parado no mundo) no eixo **local** ativo girado pelo quaternion inicial, com gesto escalar `(dx + dy)`; etiqueta `.vp-rotate-tag` nas 4 vistas (visível só com Rotacionar, destacada na ativa) via `updateRotateTag()` + `UI.syncTool`; textos de ajuda/atalhos e `memory/dev.md` atualizados; teste `[6b]` reescrito para o eixo local e `[6f]` novo (etiquetas, ciclo X/Y/Z e Shift+Tab, independência da vista, pivô, compensação de posição, persistência e limpeza) |
| 15/12/2026 | **Deploy 0.5 (importação 3MF)**: versão **0.4 → 0.5** em `js/version.js` (`Dweb.VERSION`), `package.json` (`0.5.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante/rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (**0 FAIL**, browser **367 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (20 arquivos de runtime, incluindo `js/cameras.js` e `js/model-io.js`, com verificação de tamanho); conferido **HTTP 200** em HTTP/HTTPS com splash **0.5** e arquivos novos servidos |

| 17/12/2026 | **Deploy 0.6 (Rotacionar em eixos locais + Tab)**: versão **0.5 → 0.6** em `js/version.js` (`Dweb.VERSION`), `package.json` (`0.6.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante/rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (**0 FAIL**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (20 arquivos de runtime com verificação de tamanho); conferido **HTTP 200** em HTTP/HTTPS com splash **0.6** e arquivos novos servidos (`js/store.js`, `js/viewport.js`, `css/style.css`) |
| 17/12/2026 | **Rotação restrita aos eixos permitidos por vista**: `Store.ROTATE_AXES_BY_VIEW` (`top: ['x','z']`, `front: ['x','y']`, `right: ['y','z']`, `user: ['x','y','z']`), `Store.getRotateAxesForView(viewId)` e `Store.getRotateAxis(viewId)` (fallback para o primeiro permitido quando o persistido é o eixo da vista), `Store.cycleRotateAxis(step, viewId)`; `Viewport.rotateViewKey()`/`getRotateAxis()` e `updateRotateTag()`/`rotateSolid()`/`pointerdown` passam a usar o eixo efetivo da vista (câmera livre e Usuário = três eixos); `App.syncRotateAxisAttr()` espelha o eixo da vista ativa e `App.cycleRotateAxis()` informa os eixos permitidos na statusbar; etiquetas `.vp-rotate-tag` por vista e títulos/dicas de `index.html` atualizados; `[6b]` e `[6f]` reescritos (ciclo do TAB por vista — Frontal X/Y, Lateral Y/Z, Superior X/Z, Usuário X/Y/Z — fallback, `Shift+Tab`, etiquetas por vista, arraste ignorando o eixo proibido e centro parado) — suíte do navegador **391 OK / 0 FAIL**, `stl/tess/model` OK; docs atualizados |
| 17/12/2026 | **Deploy 0.7 (rotação por eixos permitidos da vista)**: versão **0.6 → 0.7** em `js/version.js` (`Dweb.VERSION`), `package.json` (`0.7.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante/rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, browser **391 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (20 arquivos de runtime com verificação de tamanho); conferido **HTTPS 200** (HTTP 301 → HTTPS), splash **0.7**, `package.json` **0.7.0** e arquivos novos servidos (`store.js` com `ROTATE_AXES_BY_VIEW`, `viewport.js` com `rotateViewKey`, `app.js` com `syncRotateAxisAttr`, etiquetas X e Z / X, Y e Z no `index.html`) |
| 17/12/2026 | **Importação 3MF convertida antes para STL**: `js/model-io.js` separa `normalize3MFInput`, `encode3MFToSTLBuffer` (STL binário em memória, 84 + 50 bytes/triângulo) e `convert3MFBuffer`/`convert3MFToSTL`; `parse3MF`/`parse3MFBuffer` carregam o STL resultante pelo `Dweb.STLIO.parse` e preservam `name`, `format = '3mf'`, `objectCount` e `geometry.userData.source = '3mf'`; `App.loadFiles` avisa na statusbar `"…" convertido para STL e carregado`; `tests/model-test.js` carrega `stl-io.js` antes de `model-io.js` e cobre a conversão (58 checagens); `tests/browser-test.js` `[12g]` confere o STL binário no navegador (9 checagens, total **392 OK / 0 FAIL**); docs atualizados |
| 17/12/2026 | **Deploy 0.8 (importação 3MF via STL em memória)**: versão **0.7 → 0.8** em `js/version.js` (`Dweb.VERSION`), `package.json` (`0.8.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante/rótulos/regexes do bloco `[1]` e `[1b]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, browser **392 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (20 arquivos de runtime com verificação de tamanho); conferido **HTTPS 200** (HTTP 301 → HTTPS), splash **0.8**, `package.json` **0.8.0**, `ModelIO.convert3MFToSTL`/`STLIO.parse` em `js/model-io.js`, mensagem de conversão em `js/app.js` e fallback em `js/ui.js` |
| 17/12/2026 | **Deploy 0.9 (republicação da importação 3MF via STL em memória)**: versão **0.8 → 0.9** em `js/version.js` (`Dweb.VERSION`), `package.json` (`0.9.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante/rótulos/regexes do bloco `[1]` e `[1b]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, browser **392 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (20 arquivos de runtime com verificação de tamanho); conferido **HTTPS 200** (HTTP 301 → HTTPS), splash **0.9**, `package.json` **0.9.0**, `ModelIO.convert3MFToSTL`/`STLIO.parse` em `js/model-io.js`, mensagem de conversão em `js/app.js` e fallbacks em `js/app.js`/`js/ui.js` |
| 17/12/2026 | **Intervalo de movimento dos sólidos (1–10)**: configuração persistida `settings.moveInterval` (padrão **1**, normalizada para inteiro 1–10) com `Store.MOVE_INTERVAL_MIN/MAX`, `getMoveInterval/setMoveInterval`, `getMoveStep` (`snapStep × moveInterval / 10`) e `moveSnapValue` usado só pelo `Viewport.dragSolid` via novo parâmetro `snapFn` de `dragPlanePoint`; `snapValue` global continua para rotação, luzes, câmeras e 2D; grupo **Mover** do *Modificar* ganha `#inp-move-interval` (range 1–10, passo 1) + `#out-move-interval` e dica `1 (menor) a 10 (maior)`; com `snapStep = 1`, o arraste vai de 0,1 (intervalo 1) a 1,0 (intervalo 10); teste de browser `[6a]` novo (UI, clamp, snap proporcional, arraste real em 0,1 e 1,0, persistência) e `[6]` ajustado |
| 17/12/2026 | **Deploy 1.0 (Intervalo de movimento dos sólidos)**: versão **0.9 → 1.0** em `js/version.js` (`Dweb.VERSION`), `package.json` (`1.0.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante/rótulos/regexes do bloco `[1]` e `[1b]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, browser **404 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (20 arquivos de runtime com verificação de tamanho); conferido **HTTPS 200** (HTTP 301 → HTTPS), os 20 arquivos idênticos aos locais (bytes), splash **1.0**, `package.json` **1.0.0**, campo `#inp-move-interval`/`#out-move-interval` no `index.html` e marcadores `moveSnapValue`/`getMoveStep`/`moveInterval` em `js/store.js`, `Store.moveSnapValue` em `js/viewport.js`, `setMoveInterval`/fallback 1.0 em `js/ui.js`, fallback 1.0 em `js/app.js` e `.move-interval` em `css/style.css` |
| 17/12/2026 | **Exportação 3MF com materiais e importação de `<basematerials>`**: `js/model-io.js` ganha escritor ZIP stored (`buildStoredZip`/`crc32`), `ModelIO.to3MF(solids, options)` (pacote OPC com `[Content_Types].xml`, `_rels/.rels`, `3D/3dmodel.model`; `<basematerials>` com nome do catálogo + cor `#RRGGBBAA`, um `<object pid/pindex>` por sólido, `matrixWorld` e Y-up → Z-up, vértices deduplicados), leitura de `basematerials`/`pid`/`pindex`/`p1`/`p2`/`p3` (override por triângulo) e `models` por item de build; `Store.exportList` inclui `color`/`materialId`; botão **Salvar 3MF** (`#btn-save-3mf`, `App.export3MF`); `App.loadFiles` restaura material (`Materials.idForColor`/personalizado) e cria um sólido por modelo em transação de um passo; testes Node `[9]` (10 checagens, total 68) e browser `[12j]` (9 checagens, total **413 OK / 0 FAIL**) |
| 17/12/2026 | **Deploy 1.1 (Exportação 3MF com materiais)**: versão **1.0 → 1.1** em `js/version.js` (`Dweb.VERSION`), `package.json` (`1.1.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante/rótulos/regexes do bloco `[1]` e `[1b]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, 592 checagens OK em todos os arquivos, browser **413 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (20 arquivos de runtime, `size_mismatch=0`); conferido **HTTP 301 → HTTPS**, os 20 arquivos **byte-idênticos** aos locais, splash **1.1**, `Dweb.VERSION` **1.1**, `package.json` **1.1.0**, `#btn-save-3mf` no `index.html`, `ModelIO.to3MF`/`basematerials` em `js/model-io.js`, `App.export3MF`/`result.models` em `js/app.js` e `color`/`materialId` em `Store.exportList` (`js/store.js`) |
| 17/12/2026 | **Fonte da marca trocada para Monofett (Google Fonts)**: `fonts/monofett-latin.woff2`, `fonts/monofett-latin-ext.woff2` e `fonts/OFL-Monofett.txt` adicionados (Space Grotesk e `OFL.txt` mantidos para a interface); `css/style.css` ganha `@font-face` da Monofett (peso 400) e a variável `--display`, aplicada a `.splash-logo` e `.brand` (topbar), mantendo `.brand small` e o restante da UI em `--font` (Space Grotesk); teste `[1a]` de `tests/browser-test.js` ampliado para 6 checagens (Space Grotesk na interface/subtítulo, Monofett no splash/topbar, ambos woff2 carregados e medidas reais; browser **415 OK / 0 FAIL**) |
| 17/12/2026 | **Deploy 1.2 (fonte da marca em Monofett)**: versão **1.1 → 1.2** em `js/version.js` (`Dweb.VERSION`), `package.json` (`1.2.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante/rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, 594 checagens OK em todos os arquivos, browser **415 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (**23 arquivos** de runtime, incluindo os 3 novos da Monofett, `size_mismatch=0`, `bytes=1232407`); conferido **HTTP 301 → HTTPS 200**, os **23 arquivos byte-idênticos** aos locais (`FILES_OK=true mismatches=0`) e marcadores de produção: splash **1.2**, `package.json` **1.2.0**, `Dweb.VERSION` **1.2**, `@font-face`/`--display` da Monofett no `css/style.css`, `.brand`/`.splash-logo` usando `var(--display)`, `#btn-save-3mf` no `index.html` e os arquivos `fonts/monofett-latin*.woff2`/`OFL-Monofett.txt` servidos (**HTTP 200**) |
| 17/12/2026 | **Republicação do deploy 1.2 (Monofett)**: sem mudança de código/versão (mantidos **1.2** em `js/version.js` e **1.2.0** em `package.json`); reenvio SFTP dos **23 arquivos** de runtime (`UPLOAD_OK count=23 size_mismatch=0 bytes=1232407`) com conferência SHA-256 na mesma sessão (`FILES_OK=true mismatches=0 total=23`); produção revalidada com cache-buster: **HTTP 301 → HTTPS 200**, splash **1.2**, `package.json` **1.2.0**, `Dweb.VERSION` **1.2**, CSS da Monofett (`@font-face`/`--display`) e `fonts/monofett-latin*.woff2` (**HTTP 200**) |
| 17/12/2026 | **Cilindro e toro adicionados ao catálogo**: `js/primitives.js` ganha `cylinder`/`torus` em `SHAPES`, `BASE_NAMES`, `DEFAULT_TRIANGLES` (792 e 864), `TORUS_TUBE_RATIO = 0,125`, casos em `dimensions`/`plan`/`createTessellated` (cilindro `CylinderGeometry` 20×20; toro `TorusGeometry` deitado em XZ, caixa 20×5×20); `tests/tess-test.js` ampliado para 10 kinds (`KINDS`, ordem, fórmulas, padrões, caixas, volumes) e `tests/browser-test.js` atualizado para 10 botões (`Plano|…|Cilindro|Toro`) e 10 sólidos criados; suíte completa passou (**613 OK / 0 FAIL**, browser **415 OK**; screenshots `shot-criar-solidos.png`/`shot-solidos-criados.png` regenerados) |
| 17/12/2026 | **Deploy 1.3 (cilindro e toro)**: versão **1.2 → 1.3** (regra +0.1) em `js/version.js` (`Dweb.VERSION`), `package.json` (`1.3.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante `VERSION` e rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, **613 OK**, browser **415 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (**23 arquivos** de runtime, `UPLOAD_OK count=23 size_mismatch=0 bytes=1234665`, `FILES_OK=true mismatches=0 total=23` por SHA-256 local x remoto; senha via `DWEB_SFTP_PASS` removida do ambiente); produção conferida com cache-buster: **HTTP 301 → HTTPS 200**, splash **1.3**, `package.json` **1.3.0**, `Dweb.VERSION` **1.3**, `Cilindro`/`Toro` e `cylinder: 792`/`torus: 864` em `js/primitives.js`, fallbacks **1.3** em `js/app.js`/`js/ui.js` e fontes Monofett **HTTP 200** |
| 15/12/2026 | **Menu de arquivo, carga 3MF dedicada e seleção cinza**: botões de STL/3MF retirados da topbar e movidos para `#menu-dropdown` (`#btn-open`, `#btn-save-bin`, `#btn-save-ascii`, `#btn-save-3mf`), novo item **Carregar 3MF** (`#btn-load-3mf`, `#three-mf-input`) com `UI.open3MFImport`, `ModelIO.load3MF` e `App.load3MF` (um sólido por item de build, um passo de undo, cor/material restaurados, seleção/enquadramento/status); seleção do sólido agora pinta a malha em cinza (`Store.SELECTION_COLOR = #b7c2d2`), sem caixa/aramado amarelo e sem arestas amarelas, restaurando a cor real ao desselecionar e usando a cor real na foto (`Render.begin`/`end`); `tests/browser-test.js` ampliado (`[1b2]`, `[12g2]`, seleção cinza em `[1c]`/`[4]`), suíte completa passou (**621 OK / 0 FAIL**, browser **423 OK**); `memory/dev.md` atualizado (recursos, modelo, ADR 037 e histórico) |
| 19/12/2026 | **Deploy 1.4 (menu de arquivo, carga 3MF dedicada e seleção cinza)**: versão **1.3 → 1.4** (regra +0.1) em `js/version.js` (`Dweb.VERSION`), `package.json` (`1.4.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante `VERSION` e rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, **621 OK**, browser **423 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (**23 arquivos** de runtime, `UPLOAD_OK count=23 size_mismatch=0 bytes=1241963`, `FILES_OK=true mismatches=0 total=23` por SHA-256 local x remoto; senha via `DWEB_SFTP_PASS` removida do ambiente); produção conferida com cache-buster: **HTTP 301 → HTTPS 200**, splash **1.4**, `package.json` **1.4.0**, `Dweb.VERSION` **1.4**, fallbacks **1.4** em `js/app.js`/`js/ui.js`, itens `#btn-open`/`#btn-save-3mf`/`#btn-load-3mf` e input `#three-mf-input` no `index.html`, `App.load3MF`/`addParsedResult` em `js/app.js`, `UI.open3MFImport`/`threeMfInput` em `js/ui.js`, `ModelIO.load3MF` em `js/model-io.js`, `Store.SELECTION_COLOR`/`applySolidDisplayColor`/`highlight.visible = false` em `js/store.js`, cor real preservada em `js/render.js` e os **21** arquivos auxiliares (CSS, fontes, JS e vendor) servidos **HTTP 200** |
| 15/12/2026 | **Exportação 3DS com sólidos, materiais, luzes e câmeras**: `js/model-io.js` ganha escritor binário 3DS (`ModelIO.to3DS(solids, { lights, cameras })`, `ByteWriter3DS`, materiais `0xAFFF` com cores/brilho/Phong/two-side, malhas `0x4100` com `FACEMAT 0x4130`, lotes de até 65535 vértices/faces, luzes `0x4600`/`0x4610`/`0x465B` e câmeras `0x4700`), nomes ASCII únicos e conversão Y-up → Z-up `(x,-z,y)`; `App.export3DS`, item **Salvar 3DS** (`#btn-save-3ds`, `data-menu="save-3ds"`) e listener em `js/ui.js`; `tests/model-test.js` ganha bloco `[10]` (15 checagens) e `tests/browser-test.js` bloco `[12j2]` (7 checagens) com o leitor de chunks `tests/3ds-inspect.js`; suíte completa passou (**643 OK / 0 FAIL**, browser **430 OK**); `memory/dev.md` atualizado (limitações, ADR 038 e histórico) |
| 15/12/2026 | **Deploy 1.5 (exportação 3DS com materiais, luzes e câmeras)**: versão **1.4 → 1.5** (regra +0.1) em `js/version.js` (`Dweb.VERSION`), `package.json` (`1.5.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante `VERSION` e rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, **643 OK**, browser **430 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (**23 arquivos** de runtime, `UPLOAD_OK count=23 size_mismatch=0 bytes=1266197`, `FILES_OK=true mismatches=0 total=23` por SHA-256 local x remoto; credenciais e utilitário temporário removidos); produção conferida com cache-buster: **HTTP 301 → HTTPS 200**, splash **1.5**, `package.json` **1.5.0**, `Dweb.VERSION` **1.5**, fallbacks **1.5** em `js/app.js`/`js/ui.js`, item `#btn-save-3ds`/`data-menu="save-3ds"` no `index.html`, `ModelIO.to3DS` em `js/model-io.js`, `App.export3DS` em `js/app.js` e `btnSave3ds` em `js/ui.js`; **13 URLs-chave** (HTML, CSS, JS, vendor e fontes) servidas **HTTP 200** |
| 15/12/2026 | **Subtração booleana de sólidos (A − B)**: novo módulo `js/csg.js` (`Dweb.CSG`, carregado antes do Store) com BSP CSG (`Vertex`/`Plane`/`Polygon`/`Node`, `subtract`/`fromGeometry`/`subtractGeometry`, `toGeometry` não indexado com posição + normal, `EPSILON` proporcional à escala, descarte de degenerados e resultado `null` para volume vazio); `Store.subtractSelected()` usa a seleção ordenada (primeiro = base `A`, segundo = ferramenta `B`), confere as caixas no mundo, aplica `inversa(matrixWorld A) × matrixWorld B` (base preserva id/nome/cor/material/posição/rotação/escala), limpa `primitive`/`parts`, remove a ferramenta e registra um passo `Subtrair sólidos`; falhas explicadas em `Store.getBooleanError()`; `App.subtractSelected()`, botão `#btn-obj-subtract` (**Subtrair**) no grupo *Combinar sólidos* (habilitado só com exatamente 2 selecionados) e dica no `index.html`; `tests/csg-test.js` novo (27 checagens em Node: volumes, cavidade, disjuntos, matrizes, indexada/não indexada, degenerados, normais) e `tests/browser-test.js` `[6d2]` (12 checagens: ordem A/B, botão 1/2/3, volume 4000, caixas, status, undo/redo, erros sem alterar a cena, `shot-subtrair.png`); `package.json` com `test:csg`; suíte completa passou (**682 OK / 0 FAIL**, browser **442 OK**); `memory/dev.md` atualizado (recursos, arquitetura, seção de subtração, ADR 039, limitações, pendências e histórico) |
| 21/12/2026 | **Deploy 1.6 (subtração booleana A − B)**: versão **1.5 → 1.6** (regra +0.1) em `js/version.js` (`Dweb.VERSION`), `package.json` (`1.6.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante `VERSION` e rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, **682 OK**, browser **442 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (**24 arquivos** de runtime, incluindo o novo `js/csg.js`, `UPLOAD_OK count=24 size_mismatch=0 bytes=1286703`, `FILES_OK=true mismatches=0 total=24` por SHA-256 local x remoto; credencial usada apenas em memória e artefatos temporários removidos); produção conferida com cache-buster: **HTTP 301 → HTTPS 200**, **24/24 URLs de runtime HTTP 200**, splash **1.6**, `package.json` **1.6.0**, `Dweb.VERSION` **1.6**, fallbacks **1.6** em `js/app.js`/`js/ui.js`, splash fallback **1.6** no `index.html`, `#btn-obj-subtract` no `index.html`, `js/csg.js` carregado antes de `js/store.js`, `Dweb.CSG`/`CSG.subtractGeometry` em `js/csg.js` e `Store.subtractSelected` em `js/store.js` |
| 21/12/2026 | **Seleção mantém a cor do material e ganha contorno amarelo**: `Store.SELECTION_COLOR = '#ffb020'` volta a ser o padrão de `settings.accentColor` (controle *Realce (seleção)* / `#inp-select`); `applySolidDisplayColor` sempre aplica `solid.color` à malha; `Store.refreshHighlight` mostra `solid.highlight` apenas no sólido selecionado com a cor de destaque e mantém as arestas normais; `buildHighlight` volta a nascer amarelo/invisível; `tests/browser-test.js` atualizado em `[1c]`/`[4]`/`[4b]`/`[12g2]` (cor real preservada ao selecionar/desselecionar, contorno amarelo visível e ausente ao desselecionar, arestas não amarelas); suíte completa passou (`npm test`, **682 OK / 0 FAIL**, browser **442 OK**); `memory/dev.md` atualizado (recursos, modelo de dados, cobertura, ADR 040 e histórico) |
| 21/12/2026 | **Deploy 1.7 (seleção mantém a cor do material + contorno amarelo)**: versão **1.6 → 1.7** (regra +0.1) em `js/version.js` (`Dweb.VERSION`), `package.json` (`1.7.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante `VERSION` e rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, **682 OK**, browser **442 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (**24 arquivos** de runtime, `UPLOAD_OK count=24 size_mismatch=0 bytes=1286601`, `FILES_OK=true mismatches=0 total=24` por SHA-256 local x remoto; credencial lida do FileZilla apenas em memória e artefatos temporários removidos); produção conferida com cache-buster: **HTTP 301 → HTTPS 200**, **24/24 URLs de runtime HTTP 200**, splash **1.7**, `package.json` **1.7.0**, `Dweb.VERSION` **1.7**, fallbacks **1.7** em `js/app.js`/`js/ui.js`, splash fallback **1.7** no `index.html`, `#inp-select` no `index.html`, `Store.SELECTION_COLOR = '#ffb020'`/`accentColor` padrão/`solid.mesh.material.color.set(solid.color)`/`solid.highlight.visible = Store.isSelected(solid.id)` em `js/store.js` |
| 21/12/2026 | **Deploy 1.9 (sidebar em sanfona: Objetos > Criar/Modificar, Luzes e Câmeras)**: versão **1.8 → 1.9** (regra +0.1) em `js/version.js` (`Dweb.VERSION`), `package.json` (`1.9.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante `VERSION` e rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, **685 OK**, browser **445 OK**); publicação via **SFTP** em `base.pro.br:/var/www/html/3DWeb` (**24 arquivos** de runtime, `UPLOAD_OK count=24 size_mismatch=0 bytes=1287514`, `FILES_OK=true mismatches=0 total=24` por SHA-256 local x remoto; credencial lida do FileZilla apenas em memória e artefatos temporários removidos); produção conferida com cache-buster: **HTTP 301 → HTTPS 200**, **24/24 URLs de runtime HTTP 200**, splash **1.9**, `package.json` **1.9.0**, `Dweb.VERSION` **1.9**, fallbacks **1.9** em `js/app.js`/`js/ui.js`, splash fallback **1.9** no `index.html`, `#panel-objects`/`#objects-accordion` no `index.html`, `accSubItems`/`setAccordionItem` em `js/ui.js`, `.acc-subaccordion` em `css/style.css` e `Store.SELECTION_COLOR = '#ffb020'` em `js/store.js` |
| 22/12/2026 | **Sub-sanfona do Modificar + idioma da interface (pt-BR / en), versão 2.1**: `#modify-accordion` (`.acc-subaccordion`) com as subfunções `#tool-move`/`#tool-rotate`/`#tool-scale`/`#tool-combine` como itens de sanfona — **só os parâmetros da subfunção escolhida ficam abertos** (`setAccordion` ganhou o nível `move…combine`, `syncModifySub(tool)` em `syncTool()`, clicar no cabeçalho de Mover/Rotacionar/Mudar escala escolhe a ferramenta, Combinar sólidos abre sem trocar a ferramenta, `#tool-picker` e `#btn-obj-reset` seguem fora); CSS `#modify-accordion` substituiu a barra por `data-active-tool`; **`js/i18n.js` (`Dweb.I18N`)** com dicionário `TABLE` pt → en (termos, modelos `{nome}` e `HTML_KEYS` para as frases com `<strong>`/`<kbd>`), `I18N.t()/html()/setLanguage()/start()`, tradução de nós de texto e de `title`/`aria-label`/`placeholder`/`alt` + `MutationObserver` para o que o app escreve depois e `restoreAll()` ao voltar para `pt`; `data-i18n-html` em 11 blocos do `index.html`; `#sel-language` na topbar; `Store.settings.language` (`DEFAULTS.language = 'pt'`, `normalizeLanguage`, preservado em `resetSettings`); `I18N.start()` em `App.init()` e `applyLanguage()` no evento `settings-changed`; `renderShapes()` e `updateInfo()` do 2D montando texto via `I18N.t`; `tests/i18n-test.js` (**29 OK**) incluído em `npm test` e bloco `[13b]` no `tests/browser-test.js` (9 OK: sub-sanfona + troca de idioma e volta); suíte completa **723 OK / 0 FAIL** (browser **454 OK**); versão **2.0 → 2.1** em `js/version.js`, `package.json` (`2.1.0`), `index.html`, fallbacks de `js/app.js`/`js/ui.js` e bloco `[1]` do browser-test (deploy 2.1 publicado em seguida — ver linha abaixo) |
| 22/12/2026 | **Deploy 2.0 (republicação do estado 1.9 com bump de versão)**: o SHA-256 dos 24 arquivos de runtime local x produção estava **idêntico** (nada funcional pendente), então o deploy seguiu só a regra **+0.1**: versão **1.9 → 2.0** em `js/version.js` (`Dweb.VERSION`), `package.json` (`2.0.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante `VERSION` e rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, **685 OK**); publicação via **SFTP** (`paramiko`, credencial lida do `sitemanager.xml` do FileZilla apenas em memória, script e log temporários removidos) em `base.pro.br:/var/www/html/3DWeb` (**24 arquivos** de runtime, `UPLOAD_OK count=24 size_mismatch=0 bytes=1287514`, `FILES_OK=true mismatches=0 total=24` por SHA-256 local x remoto); produção conferida com cache-buster: **HTTP 301 → HTTPS 200**, **24/24 URLs de runtime HTTP 200** com SHA-256 igual ao local, splash **2.0**, `package.json` **2.0.0**, `Dweb.VERSION` **2.0**, fallbacks **2.0** em `js/app.js`/`js/ui.js` e no `index.html` |
| 22/12/2026 | **Deploy 2.1 (sub-sanfona do Modificar + idioma pt-BR / en)**: publicação via **SFTP** (`paramiko`, credencial lida do `sitemanager.xml` do FileZilla apenas em memória, scripts temporários removidos) em `base.pro.br:/var/www/html/3DWeb` (**25 arquivos** de runtime — os 24 da 2.0 mais o novo `js/i18n.js`, `UPLOAD_OK count=25 size_mismatch=0 bytes=1353393`, `FILES_OK=true mismatches=0 total=25` por SHA-256 local x remoto); produção conferida com cache-buster: **HTTP 301 → HTTPS 200**, **25/25 URLs de runtime HTTP 200** com SHA-256 igual ao local, splash **2.1**, `package.json` **2.1.0**, `Dweb.VERSION` **2.1**, `#modify-accordion`/`#sel-language`/`js/i18n.js` e 11 `data-i18n-html` no `index.html`, `#modify-accordion` no `css/style.css`, `syncModifySub` em `js/ui.js`; conferência num **Edge headless** em `https://base.pro.br/3DWeb/`: `Dweb.VERSION` **2.1**, splash **2.1**, `Dweb.I18N` carregado, *Objetos* → **Objects** → *Objetos* pelo `#sel-language`, `Mover`/`Combinar sólidos` → **Move**/**Combine solids** e abrir *Mudar escala* deixa **1** sub-item aberto em `#modify-accordion` |
| 22/12/2026 | **Plano inicial com escala 2 e 0,05 de espessura**: `js/primitives.js` — `PLANE_THICKNESS = 0,05` passa a ser espessura **absoluta** (`dimensions('plane', s)` = `{ x: s, y: 0,05, z: s }`, sem proporção nem `Math.max`); `js/app.js` — `SEED_PLANE_SIZE = 40` no `seedExample` (lado 40 = escala 2 do padrão 20 → plano 40 × 0,05 × 40, 48 triângulos); `tests/tess-test.js` (plano 20 × 0,05 × 20 + espessura fixa em qualquer tamanho) e `tests/browser-test.js` (`[1]` plano inicial 40 × 0,05 × 40 e `[1e]` escala 40 → 80 com espessura 0,1) atualizados; suíte completa passou (`stl`, `tess`, `model`, `csg`, `i18n` OK e browser **454 OK / 0 FAIL**, screenshots regenerados); `memory/dev.md` atualizado (recursos, tesselação, limitações, ADR 041 e histórico) |
| 22/12/2026 | **Deploy 2.2 (plano inicial com escala 2 e espessura fixa de 0,05)**: versão **2.1 → 2.2** (regra +0.1) em `js/version.js` (`Dweb.VERSION`), `package.json` (`2.2.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js`, constante `VERSION` e rótulos/regexes do bloco `[1]` de `tests/browser-test.js` e docs; suíte completa passou (`npm test`, **0 FAIL**, **723 OK**, browser **454 OK**); publicação via **SFTP** (`paramiko`, credencial lida do `sitemanager.xml` do FileZilla apenas em memória, scripts e logs temporários removidos) em `base.pro.br:/var/www/html/3DWeb` (**25 arquivos** de runtime, `UPLOAD_OK count=25 size_mismatch=0 bytes=1353601`, `FILES_OK=true mismatches=0 missing=0 total=25` por SHA-256 local x remoto); produção conferida com cache-buster: **25/25 URLs de runtime HTTP 200** com SHA-256 igual ao local, splash **2.2**, `package.json` **2.2.0**, `Dweb.VERSION` **2.2**, fallbacks **2.2** em `js/app.js`/`js/ui.js`, `Primitives.PLANE_THICKNESS = 0.05` em `js/primitives.js` e `SEED_PLANE_SIZE = 40` em `js/app.js` |
| 29/12/2026 | **Login com conta Google (portão de entrada) e versão 2.3**: novo `js/auth.js` (`Dweb.Auth` — `CLIENT_ID`/`HOSTED_DOMAIN`/`SESSION_DAYS`, `decodeJwtPayload`, `validateClaims`, `sessionFromClaims`, `isSessionValid`, `isConfigured`, `isSupported`, `isLocked`, `session`, `onChange`, `init`, `signOut`; GSI `accounts.google.com/gsi/client` carregado só em http(s) com Client ID real; sessão em `localStorage['dweb.auth.v1']`), overlay `#auth-overlay` (`#auth-slot`, `#auth-message`, `#btn-auth-retry`) e chip `#tb-user` (`#auth-user-avatar`, `#auth-user-name`, `#btn-auth-signout`) em `index.html`/`css/style.css` (`z-index: 90`), guarda em `js/app.js` (`Auth.init()` no boot, `Auth.isLocked()` em atalhos, arraste de arquivos, módulo 2D e chip/observador), textos pt → en em `js/i18n.js`, novo `tests/auth-test.js` (33 OK) e bloco `[1t]` no `tests/browser-test.js` (portão desligado em `file://`, sem script do Google); versão **2.2 → 2.3** em `js/version.js`, `package.json` (`2.3.0`), `index.html`, fallbacks de `js/app.js`/`js/ui.js` e `VERSION`/rótulos do bloco `[1]` do teste de navegador; suíte completa passou (`npm test`, **0 FAIL**, **761 OK** — 302 Node + 459 navegador). Commit `e0a6f10` |
| 29/12/2026 | **Deploy 2.3 (login com conta Google como portão de entrada)**: versão **2.3** (já bumpada no commit `e0a6f10`) publicada via **SFTP** (`paramiko`, credencial lida do `sitemanager.xml` do FileZilla apenas em memória, scripts temporários removidos) em `base.pro.br:/var/www/html/3DWeb` — **26 arquivos** de runtime (os 25 da 2.2 mais `js/auth.js`), `UPLOAD_OK count=26 size_mismatch=0 bytes=1379012`, `FILES_OK=true mismatches=0 missing=0 total=26` por SHA-256 local x remoto; produção conferida com cache-buster: **26/26 URLs de runtime HTTP 200** com SHA-256 igual ao local, `package.json` **2.3.0**, `Dweb.VERSION` **2.3**, `#splash-version` **2.3**, `js/auth.js` servido com `Dweb.Auth`; conferência num **Edge headless** em `https://base.pro.br/3DWeb/`: `Dweb.VERSION` **2.3**, splash **2.3** (fechou sozinha), `Dweb.Auth` carregado com `isConfigured()=false` (Client ID de exemplo) → **`Auth.isLocked()=false`**, `#auth-overlay`/`#tb-user` escondidos (`z-index: 90`), **nenhum** script do Google (`#gsi-client` ausente), plano de exemplo `Plano01` (48 triângulos), idioma `pt-BR` e console sem erros/avisos. O deploy sobe com o **login desligado**: falta colar o Client ID real em `js/auth.js` e republicar. Observação: o servidor guarda uma cópia antiga de `tests/`, `memory/`, `.gitignore` e `tests/out/*.png` (**32 arquivos** fora do runtime, herdados de envios anteriores; não foram tocados) |
| 29/12/2026 | **Login Google ativado com o Client ID de produção, versão 2.4**: `Auth.CLIENT_ID` em `js/auth.js` recebeu o Client ID real do Google Cloud (`855448806548-…apps.googleusercontent.com`, origem `https://base.pro.br`), então em http(s) o portão passa a **bloquear o editor** até haver sessão válida; `Auth.HOSTED_DOMAIN` segue vazio (qualquer conta Google) e `Auth.SESSION_DAYS` = 7. Testes deixaram de depender do texto de exemplo: `tests/auth-test.js` aceita Client ID real **ou** o texto de exemplo (`js/auth.js traz um Client ID do Google Cloud ou o texto de exemplo`, `com o texto de exemplo o login fica desligado` — 35 OK) e o bloco `[1t]` do `tests/browser-test.js` virou **"Client ID configurado, mas portão fora de http(s)"** (`configured === true`, `supported === false`, `locked === false`, sem script do Google em `file://`); versão **2.3 → 2.4** em `js/version.js`, `package.json` (`2.4.0`), `index.html` (`#splash-version`), fallbacks de `js/app.js`/`js/ui.js` e constante/rótulos do bloco `[1]` do browser-test; suíte completa passou (**763 OK / 0 FAIL** — 304 Node [stl 26, tess 104, model 83, csg 27, i18n 29, auth 35] + 459 navegador); docs (estado, versão, seção do login, pendências) e commit `bcabb8b` (deploy 2.4 na linha seguinte) |
| 29/12/2026 | **Deploy 2.4 (login Google ligado em produção)**: publicação via **SFTP** (`paramiko`, credencial lida do `sitemanager.xml` do FileZilla apenas em memória, scripts temporários e `__pycache__` removidos) em `base.pro.br:/var/www/html/3DWeb` — **26 arquivos** de runtime, `UPLOAD_OK count=26 size_mismatch=0 bytes=1379034`, `FILES_OK=true mismatches=0 missing=0 total=26` por SHA-256 local x remoto (os mesmos 32 arquivos antigos fora do runtime — `tests/`, `memory/`, `.gitignore`, `tests/out/*.png` — seguem no servidor, intactos); produção conferida com cache-buster: **26/26 URLs de runtime HTTP 200** com SHA-256 igual ao local, `package.json` **2.4.0**, `Dweb.VERSION` **2.4**, `#splash-version` **2.4**, fallbacks **2.4** em `js/app.js`/`js/ui.js`; **Edge headless** em `https://base.pro.br/3DWeb/`: `Dweb.VERSION` **2.4**, splash **2.4** (fechou sozinha), `Auth.isConfigured()` **true**, `Auth.isSupported()` **true**, **`Auth.isLocked()` true**, `#auth-overlay` visível e no topo (cartão *Entre para usar o 3Dweb*), chip `#tb-user` escondido, script `#gsi-client` carregado, `google.accounts.id` disponível e botão do Google renderizado (300 × 44 em `#auth-slot`), console sem erros/avisos; **clique no botão abriu o popup real do Google** (`accounts.google.com`, `client_id=855448806548-…`, `origin=https://base.pro.br`) com a tela *Fazer login — Prosseguir para base.pro.br*, ou seja, **a origem está autorizada** (sem `origin_mismatch`) — só falta concluir o login com uma conta de verdade |





