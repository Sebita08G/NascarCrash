# NASCAR INFINITE RUNNER

Infinite runner 3D con **modelos propios hechos en Blockbench (glTF)**. HTML + CSS + JavaScript + Three.js. Sin backend; el récord se guarda en `localStorage`.

## Ejecutar
Los módulos ES y los `.gltf` necesitan un servidor HTTP (no vale abrir `index.html` con doble clic).
- **VS Code:** extensión *Live Server* → *Open with Live Server*.
- **Python:** `python -m http.server 8000` y abre http://localhost:8000

## Modelos
| Archivo | Uso |
|---|---|
| `assets/cars/player.gltf` | Nascar Car: primera opción del jugador y modelo base de los rivales |\n| `assets/cars/mcqueen.gltf` | Rayo McQueen: segunda opción del jugador |\n| `assets/cars/truck.gltf` | Camioneta: tercera opción del jugador |
| `assets/environment/course1.gltf` | Pieza de pista **con línea de meta** (1 de cada 11) |
| `assets/environment/course2.gltf` | Pieza de pista normal (10 de cada 11) |

Las piezas se colocan una detrás de otra y se reciclan. Para cambiar un modelo, sustituye el archivo (mismo nombre) o edita `CFG.models` en `game.js`.

Reglas que el código asume (ajustables en `CFG`):
- Escala: 1 unidad de Blockbench = 3.2 unidades de juego (`modelScale`).
- Coche: morro hacia **-Z**. Si tu próximo modelo mira al otro lado, gira la geometría 180° en `loadAll()`.
- Pista: 15.5 unidades de largo en Z, carretera de 2.8 de ancho centrada en x≈0.025 y asfalto a y=0.0625 (`roadCenterX`, `roadTopY`, `tileLen`). Las dos piezas deben tener el mismo largo para encajar.
- Los coches conservan la jerarquía glTF para mantener las ruedas como pivotes independientes y animarlas al conducir. El menú inicial permite elegir Nascar Car, Rayo McQueen o Camioneta. Los rivales siguen usando el Nascar Car con variantes de color.

## Clima y audio
- **Clima:** al pulsar START/RESTART hay un 50 % de probabilidad de lluvia (`CFG.rainChance`). Con lluvia: gotas pixeladas (palos de 1 px), cielo y niebla azul marino, luz más tenue y un filtro azul oscuro (`#tint` en `style.css`).
- **Música** (`assets/music/`): soleado → `music1` y `music4`; lluvia → `music2` y `music3`. Empieza en la luz verde y, al terminar una pista, suena la otra.
- **Efectos** (`assets/sounds/`): `idle` (coche parado durante la cuenta atrás), `countdown` (3 pulsos = 3 luces rojas), `start` (luz verde), `accelerate` (arranque), `running` (marcha constante, su tono sube con la velocidad), `crash` (choque).
- Los bucles `idle` y `running` se recortan y se mezclan al cargar para que no se oiga el corte.
- El audio solo puede sonar tras pulsar START (restricción de los navegadores).

## Vueltas, dificultad y nitro
- **Vueltas:** cada vez que cruzas la línea de meta (pieza `course1`) suena `next_lap.ogg`, aparece "GENIAL" con el número de vuelta y sube la dificultad. La línea de salida no cuenta.
- **Dificultad:** velocidad y número de coches suben con cada vuelta hasta la **vuelta 25** (`CFG.maxLaps`): de **210 km/h** (vuelta 1) a **350 km/h** (vuelta 25 en adelante), `speedStart`/`speedMax`. Las filas de obstáculos (`rowGapStart`/`rowGapEnd`) bloquean el carril donde está el jugador y cada vuelta hay más filas de 2 coches, así que hay que cambiar de carril constantemente; siempre queda un carril libre y alcanzable.
- **Nitro** (`assets/environment/nitro.gltf`): aparece cada 5-7 vueltas (`CFG.nitro`) en un carril aleatorio. Al recogerlo, 8 s de inmunidad con aura azul claro, +35 % de velocidad y los rivales que toques salen volando (+25 puntos cada uno).
- **Motor:** `idle` en bucle antes de salir → `accelerate` completo (el arranque dura lo mismo que el sonido) → `running` en bucle.
- **Música:** `music2` tiene un multiplicador de volumen propio (`CFG.musicGain`).

## Three.js
Se carga desde la CDN de jsDelivr (0.160.0), incluidos `GLTFLoader` y `BufferGeometryUtils`. Para jugar sin conexión, descarga `three.module.js` y la carpeta `examples/jsm` de esa versión a `assets/vendor/` y cambia las rutas del importmap en `index.html`.

## Controles
← / → o A / D: cambiar de carril · **C: cambiar de cámara** (persecución / 3/4 trasera) · ESC: pausa · Enter/Espacio: empezar o reiniciar

## Limitaciones conocidas
- Sin sonido de lluvia (no hay archivo); el audio depende de los archivos de `assets/music` y `assets/sounds`.
- Las ruedas no giran (son cubos); los rivales comparten el mismo número y patrocinador del modelo, solo cambia el color.
- Circuito recto infinito (el modelo de pista es recto).
