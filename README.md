# NASCAR INFINITE RUNNER

Infinite runner 3D con **modelos propios hechos en Blockbench (glTF)**. HTML + CSS + JavaScript + Three.js. Sin backend; el récord se guarda en `localStorage`.

## Ejecutar
Los módulos ES y los `.gltf` necesitan un servidor HTTP (no vale abrir `index.html` con doble clic).
- **VS Code:** extensión *Live Server* → *Open with Live Server*.
- **Python:** `python -m http.server 8000` y abre http://localhost:8000

## Modelos
| Archivo | Uso |
|---|---|
| `assets/cars/player.gltf` | Coche del jugador y de los rivales (los rivales son variantes de color del mismo modelo) |
| `assets/environment/course1.gltf` | Pieza de pista **con línea de meta** (1 de cada 11) |
| `assets/environment/course2.gltf` | Pieza de pista normal (10 de cada 11) |

Las piezas se colocan una detrás de otra y se reciclan. Para cambiar un modelo, sustituye el archivo (mismo nombre) o edita `CFG.models` en `game.js`.

Reglas que el código asume (ajustables en `CFG`):
- Escala: 1 unidad de Blockbench = 3.2 unidades de juego (`modelScale`).
- Coche: morro hacia **-Z**. Si tu próximo modelo mira al otro lado, gira la geometría 180° en `loadAll()`.
- Pista: 15.5 unidades de largo en Z, carretera de 2.8 de ancho centrada en x≈0.025 y asfalto a y=0.0625 (`roadCenterX`, `roadTopY`, `tileLen`). Las dos piezas deben tener el mismo largo para encajar.
- Los modelos se fusionan en una sola malla al cargar (1 draw call por pieza o coche).

## Clima y audio
- **Clima:** al pulsar START/RESTART hay un 50 % de probabilidad de lluvia (`CFG.rainChance`). Con lluvia: gotas pixeladas (palos de 1 px), cielo y niebla azul marino, luz más tenue y un filtro azul oscuro (`#tint` en `style.css`).
- **Música** (`assets/music/`): soleado → `music1` y `music4`; lluvia → `music2` y `music3`. Empieza en la luz verde y, al terminar una pista, suena la otra.
- **Efectos** (`assets/sounds/`): `idle` (coche parado durante la cuenta atrás), `countdown` (3 pulsos = 3 luces rojas), `start` (luz verde), `accelerate` (arranque), `running` (marcha constante, su tono sube con la velocidad), `crash` (choque).
- Los bucles `idle` y `running` se recortan y se mezclan al cargar para que no se oiga el corte.
- El audio solo puede sonar tras pulsar START (restricción de los navegadores).

## Three.js
Se carga desde la CDN de jsDelivr (0.160.0), incluidos `GLTFLoader` y `BufferGeometryUtils`. Para jugar sin conexión, descarga `three.module.js` y la carpeta `examples/jsm` de esa versión a `assets/vendor/` y cambia las rutas del importmap en `index.html`.

## Controles
← / → o A / D: cambiar de carril · ESC: pausa · Enter/Espacio: empezar o reiniciar

## Limitaciones conocidas
- Sin sonido de lluvia (no hay archivo); el audio depende de los archivos de `assets/music` y `assets/sounds`.
- Las ruedas no giran (son cubos); los rivales comparten el mismo número y patrocinador del modelo, solo cambia el color.
- Circuito recto infinito (el modelo de pista es recto).
