import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ============================================================
   NASCAR INFINITE RUNNER — modelos propios (Blockbench / glTF)
   assets/cars/player.gltf · assets/environment/course1.gltf (con meta) · course2.gltf
   ============================================================ */

const CFG = {
  models: {
    cars: ['assets/cars/player.gltf', 'assets/cars/mcqueen.gltf', 'assets/cars/truck.gltf'],
    course1: 'assets/environment/course1.gltf',   // pista con línea de meta
    course2: 'assets/environment/course2.gltf',   // pista normal
    nitro: 'assets/environment/nitro.gltf'        // objeto nitro
  },
  // Escala: 1 unidad de Blockbench = 3.2 unidades de juego (la carretera de 2.8 ud pasa a ~9 y cada carril a ~3)
  modelScale: 3.2,
  roadCenterX: 0.025,      // centro de la carretera en el modelo de pista
  roadTopY: 0.0625,        // altura del asfalto en el modelo de pista
  tileLen: 15.5 * 3.2,     // largo de una pieza de pista (z de -7.75 a 7.75)
  tileCount: 7,            // 1 pieza detrás del jugador + 6 por delante
  course1Every: 11,        // 1 pieza con meta + 10 piezas normales
  lanes: [-3, 0, 3],
  // Velocidad en unidades/s; el HUD muestra km/h = unidades x 3.2. Vuelta 1: 210 km/h -> vuelta 25 (y después): 350 km/h
  speedStart: 210 / 3.2, speedMax: 350 / 3.2,
  approachFactor: 0.6,
  spawnZ: -220, despawnZ: 20,
  rowGapStart: 26, rowGapEnd: 20,   // distancia entre filas de obstáculos (más corta = más coches por segundo)
  rivalPool: 32,
  maxLaps: 25,             // la dificultad (velocidad y coches) sube con cada vuelta hasta la vuelta 25
  nitro: { minLaps: 5, maxLaps: 7, duration: 8, speedMul: 1.35 },   // aparece cada 5-7 vueltas; dura 8 s
  pixelScale: 1,           // 0.5 = más pixelado; 1 = resolución nativa
  hitX: 1.9, hitZ: 3.1,
  rivalHues: [40, 110, 170, 210, 260, 310],        // variantes de color de los rivales
  bestKey: 'nascarRunnerBest',
  rainChance: 0.5, rainDrops: 260,
  countdownGo: 3.0,        // los 3 pulsos del semáforo suenan en 0 s, 1 s y 2 s; la luz verde en 3 s
  launchTime: 4,           // respaldo si accelerate.mp3 no carga; normalmente el arranque dura lo mismo que accelerate (15 s)
  musicVol: 0.45,
  musicGain: { 'music2.ogg': 2.0, 'music4.ogg': 1.3 },     // multiplicador por pista (music2 sonaba ~6 dB más baja)
  sfx: {
    countdown: 'assets/sounds/countdown.mp3', start: 'assets/sounds/start.mp3', idle: 'assets/sounds/idle.mp3',
    accelerate: 'assets/sounds/accelerate.mp3', running: 'assets/sounds/running.mp3', crash: 'assets/sounds/crash.mp3',
    nextLap: 'assets/sounds/next_lap.ogg'
  },
  music: {
    sunny: ['assets/music/music1.ogg', 'assets/music/music4.ogg'],
    rain: ['assets/music/music2.ogg', 'assets/music/music3.ogg', 'assets/music/music5.ogg']
  }
};

const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

// ---------- Renderer / escena ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x58b4ff);
scene.fog = new THREE.Fog(0x9ad4ff, 80, 230);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
const hemi = new THREE.HemisphereLight(0xffffff, 0xaaaaaa, 0.7 * Math.PI);   // x PI: three r155+ ya no usa luces "legacy"
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 0.4 * Math.PI);
sun.position.set(6, 12, 8);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 1200).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x358408 }));
ground.position.set(0, -0.3, -300);
scene.add(ground);

function resize() {
  renderer.setPixelRatio(1);
  renderer.setSize(Math.floor(innerWidth * CFG.pixelScale), Math.floor(innerHeight * CFG.pixelScale), false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- Carga de modelos glTF ----------
// Une todas las mallas del modelo en UNA sola geometría (1 draw call), con transformaciones aplicadas.
function bake(root, post) {
  root.updateMatrixWorld(true);
  const geos = []; let srcMat = null;
  root.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    geos.push(g); srcMat = srcMat || o.material;
  });
  const geometry = mergeGeometries(geos, false);
  geos.forEach(g => g.dispose());
  post(geometry);
  geometry.computeBoundingSphere();
  return { geometry, map: srcMat.map };
}
const lambert = map => new THREE.MeshLambertMaterial({ map, alphaTest: 0.05, side: THREE.DoubleSide });

let carAssets = [], course = {}, nitroGeo, nitroMat;
let selectedCar = 0;
async function loadAll() {
  const loader = new GLTFLoader();
  const [cars, c1, c2, nit] = await Promise.all([
    Promise.all(CFG.models.cars.map(url => loader.loadAsync(url))),
    loader.loadAsync(CFG.models.course1), loader.loadAsync(CFG.models.course2),
    loader.loadAsync(CFG.models.nitro)
  ]);
  const S = CFG.modelScale;

  // Conservamos la jerarquía glTF: las ruedas siguen siendo pivotes independientes.
  carAssets = cars.map((gltf, index) => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const center = bounds.getCenter(new THREE.Vector3());
    const wrapper = new THREE.Group();
    wrapper.add(root);
    wrapper.position.set(-center.x * S, -bounds.min.y * S, -center.z * S);
    wrapper.scale.setScalar(S);
    const wheels = [];
    root.traverse(node => {
      if (node.name && /wheel/i.test(node.name)) wheels.push(node);
      if (node.isMesh) {
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        mats.forEach(mat => {
          if (mat.map) {
            mat.map.minFilter = mat.map.magFilter = THREE.NearestFilter;
            mat.map.needsUpdate = true;
          }
          mat.side = THREE.DoubleSide;
        });
      }
    });
    const map = (() => {
      let found = null;
      root.traverse(o => { if (!found && o.isMesh) found = (Array.isArray(o.material) ? o.material[0] : o.material)?.map || null; });
      return found;
    })();
    return { root: wrapper, wheels, map, name: ['Nascar Car', 'Rayo McQueen', 'Camioneta'][index] };
  });

  [['course1', c1], ['course2', c2]].forEach(([name, gltf]) => {
    const r = bake(gltf.scene, g => { g.translate(-CFG.roadCenterX, -CFG.roadTopY, 0); g.scale(S, S, S); });
    r.map.generateMipmaps = true;
    r.map.minFilter = THREE.NearestMipmapLinearFilter;
    r.map.magFilter = THREE.NearestFilter;
    r.map.needsUpdate = true;
    course[name] = { geo: r.geometry, mat: lambert(r.map) };
  });

  const n = bake(nit.scene, g => {
    g.computeBoundingBox(); const bb = g.boundingBox;
    g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2); g.scale(S, S, S);
  });
  n.map.minFilter = n.map.magFilter = THREE.NearestFilter;
  nitroGeo = n.geometry;
  nitroMat = new THREE.MeshBasicMaterial({ map: n.map, alphaTest: 0.05, side: THREE.DoubleSide });
}

// Variante de color del coche (rota el tono de los píxeles con color; negros y grises no cambian)
function tintedMap(src, deg) {
  const img = src.image, c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, c.width, c.height), p = id.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i] / 255, gg = p[i + 1] / 255, b = p[i + 2] / 255;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), d = mx - mn;
    if (!mx || d / mx < 0.25) continue;
    let h = mx === r ? ((gg - b) / d) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
    h = ((h * 60 + deg) % 360 + 360) % 360;
    const v = mx, s = d / mx, cc = v * s, x = cc * (1 - Math.abs((h / 60) % 2 - 1)), m = v - cc;
    const rgb = h < 60 ? [cc, x, 0] : h < 120 ? [x, cc, 0] : h < 180 ? [0, cc, x] : h < 240 ? [0, x, cc] : h < 300 ? [x, 0, cc] : [cc, 0, x];
    p[i] = (rgb[0] + m) * 255; p[i + 1] = (rgb[1] + m) * 255; p[i + 2] = (rgb[2] + m) * 255;
  }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace;      // mismas convenciones que glTF
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return t;
}

const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 });
const shadowGeo = new THREE.PlaneGeometry(2.8, 4.0).rotateX(-Math.PI / 2);
function makeCar(assetIndex = 0, mapOverride = null) {
  const g = new THREE.Group();
  const visual = carAssets[assetIndex].root.clone(true);
  if (mapOverride) visual.traverse(o => {
    if (o.isMesh) o.material = new THREE.MeshLambertMaterial({ map: mapOverride, alphaTest: 0.05, side: THREE.DoubleSide });
  });
  g.add(visual);
  const wheels = [];
  visual.traverse(o => { if (o.name && /wheel/i.test(o.name)) wheels.push(o); });
  const s = new THREE.Mesh(shadowGeo, shadowMat); s.position.y = 0.03; g.add(s);
  g.userData.wheels = wheels;
  g.userData.visual = visual;
  return g;
}
function spinWheels(car, dt, speedFactor = 1) {
  if (!car?.userData?.wheels) return;
  for (const wheel of car.userData.wheels) wheel.rotation.x += dt * 13 * speedFactor;
}
function makeAura(car) {
  const auraGroup = car.userData.visual.clone(true);
  auraGroup.traverse(o => {
    if (o.isMesh) o.material = new THREE.MeshBasicMaterial({
      color: 0x7fd8ff, transparent: true, opacity: 0.38,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    });
  });
  auraGroup.scale.set(1.16, 1.2, 1.1);
  auraGroup.visible = false;
  return auraGroup;
}mport * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ============================================================
   NASCAR INFINITE RUNNER — modelos propios (Blockbench / glTF)
   assets/cars/player.gltf · assets/environment/course1.gltf (con meta) · course2.gltf
   ============================================================ */

const CFG = {
  models: {
    cars: ['assets/cars/player.gltf', 'assets/cars/mcqueen.gltf', 'assets/cars/truck.gltf'],
    course1: 'assets/environment/course1.gltf',   // pista con línea de meta
    course2: 'assets/environment/course2.gltf',   // pista normal
    nitro: 'assets/environment/nitro.gltf'        // objeto nitro
  },
  // Escala: 1 unidad de Blockbench = 3.2 unidades de juego (la carretera de 2.8 ud pasa a ~9 y cada carril a ~3)
  modelScale: 3.2,
  roadCenterX: 0.025,      // centro de la carretera en el modelo de pista
  roadTopY: 0.0625,        // altura del asfalto en el modelo de pista
  tileLen: 15.5 * 3.2,     // largo de una pieza de pista (z de -7.75 a 7.75)
  tileCount: 7,            // 1 pieza detrás del jugador + 6 por delante
  course1Every: 11,        // 1 pieza con meta + 10 piezas normales
  lanes: [-3, 0, 3],
  // Velocidad en unidades/s; el HUD muestra km/h = unidades x 3.2. Vuelta 1: 210 km/h -> vuelta 25 (y después): 350 km/h
  speedStart: 210 / 3.2, speedMax: 350 / 3.2,
  approachFactor: 0.6,
  spawnZ: -220, despawnZ: 20,
  rowGapStart: 26, rowGapEnd: 20,   // distancia entre filas de obstáculos (más corta = más coches por segundo)
  rivalPool: 32,
  maxLaps: 25,             // la dificultad (velocidad y coches) sube con cada vuelta hasta la vuelta 25
  nitro: { minLaps: 5, maxLaps: 7, duration: 8, speedMul: 1.35 },   // aparece cada 5-7 vueltas; dura 8 s
  pixelScale: 1,           // 0.5 = más pixelado; 1 = resolución nativa
  hitX: 1.9, hitZ: 3.1,
  rivalHues: [40, 110, 170, 210, 260, 310],        // variantes de color de los rivales
  bestKey: 'nascarRunnerBest',
  rainChance: 0.5, rainDrops: 260,
  countdownGo: 3.0,        // los 3 pulsos del semáforo suenan en 0 s, 1 s y 2 s; la luz verde en 3 s
  launchTime: 4,           // respaldo si accelerate.mp3 no carga; normalmente el arranque dura lo mismo que accelerate (15 s)
  musicVol: 0.45,
  musicGain: { 'music2.ogg': 2.0, 'music4.ogg': 1.3 },     // multiplicador por pista (music2 sonaba ~6 dB más baja)
  sfx: {
    countdown: 'assets/sounds/countdown.mp3', start: 'assets/sounds/start.mp3', idle: 'assets/sounds/idle.mp3',
    accelerate: 'assets/sounds/accelerate.mp3', running: 'assets/sounds/running.mp3', crash: 'assets/sounds/crash.mp3',
    nextLap: 'assets/sounds/next_lap.ogg'
  },
  music: {
    sunny: ['assets/music/music1.ogg', 'assets/music/music4.ogg'],
    rain: ['assets/music/music2.ogg', 'assets/music/music3.ogg', 'assets/music/music5.ogg']
  }
};

const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

// ---------- Renderer / escena ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x58b4ff);
scene.fog = new THREE.Fog(0x9ad4ff, 80, 230);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
const hemi = new THREE.HemisphereLight(0xffffff, 0xaaaaaa, 0.7 * Math.PI);   // x PI: three r155+ ya no usa luces "legacy"
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 0.4 * Math.PI);
sun.position.set(6, 12, 8);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 1200).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x358408 }));
ground.position.set(0, -0.3, -300);
scene.add(ground);

function resize() {
  renderer.setPixelRatio(1);
  renderer.setSize(Math.floor(innerWidth * CFG.pixelScale), Math.floor(innerHeight * CFG.pixelScale), false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- Carga de modelos glTF ----------
// Une todas las mallas del modelo en UNA sola geometría (1 draw call), con transformaciones aplicadas.
function bake(root, post) {
  root.updateMatrixWorld(true);
  const geos = []; let srcMat = null;
  root.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    geos.push(g); srcMat = srcMat || o.material;
  });
  const geometry = mergeGeometries(geos, false);
  geos.forEach(g => g.dispose());
  post(geometry);
  geometry.computeBoundingSphere();
  return { geometry, map: srcMat.map };
}
const lambert = map => new THREE.MeshLambertMaterial({ map, alphaTest: 0.05, side: THREE.DoubleSide });

let carAssets = [], course = {}, nitroGeo, nitroMat;
let selectedCar = 0;
async function loadAll() {
  const loader = new GLTFLoader();
  const [cars, c1, c2, nit] = await Promise.all([
    Promise.all(CFG.models.cars.map(url => loader.loadAsync(url))),
    loader.loadAsync(CFG.models.course1), loader.loadAsync(CFG.models.course2),
    loader.loadAsync(CFG.models.nitro)
  ]);
  const S = CFG.modelScale;

  // Conservamos la jerarquía glTF: las ruedas siguen siendo pivotes independientes.
  carAssets = cars.map((gltf, index) => {
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const center = bounds.getCenter(new THREE.Vector3());
    const wrapper = new THREE.Group();
    wrapper.add(root);
    wrapper.position.set(-center.x * S, -bounds.min.y * S, -center.z * S);
    wrapper.scale.setScalar(S);
    const wheels = [];
    root.traverse(node => {
      if (node.name && /wheel/i.test(node.name)) wheels.push(node);
      if (node.isMesh) {
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        mats.forEach(mat => {
          if (mat.map) {
            mat.map.minFilter = mat.map.magFilter = THREE.NearestFilter;
            mat.map.needsUpdate = true;
          }
          mat.side = THREE.DoubleSide;
        });
      }
    });
    const map = (() => {
      let found = null;
      root.traverse(o => { if (!found && o.isMesh) found = (Array.isArray(o.material) ? o.material[0] : o.material)?.map || null; });
      return found;
    })();
    return { root: wrapper, wheels, map, name: ['Nascar Car', 'Rayo McQueen', 'Camioneta'][index] };
  });

  [['course1', c1], ['course2', c2]].forEach(([name, gltf]) => {
    const r = bake(gltf.scene, g => { g.translate(-CFG.roadCenterX, -CFG.roadTopY, 0); g.scale(S, S, S); });
    r.map.generateMipmaps = true;
    r.map.minFilter = THREE.NearestMipmapLinearFilter;
    r.map.magFilter = THREE.NearestFilter;
    r.map.needsUpdate = true;
    course[name] = { geo: r.geometry, mat: lambert(r.map) };
  });

  const n = bake(nit.scene, g => {
    g.computeBoundingBox(); const bb = g.boundingBox;
    g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2); g.scale(S, S, S);
  });
  n.map.minFilter = n.map.magFilter = THREE.NearestFilter;
  nitroGeo = n.geometry;
  nitroMat = new THREE.MeshBasicMaterial({ map: n.map, alphaTest: 0.05, side: THREE.DoubleSide });
}

// Variante de color del coche (rota el tono de los píxeles con color; negros y grises no cambian)
function tintedMap(src, deg) {
  const img = src.image, c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, c.width, c.height), p = id.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i] / 255, gg = p[i + 1] / 255, b = p[i + 2] / 255;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), d = mx - mn;
    if (!mx || d / mx < 0.25) continue;
    let h = mx === r ? ((gg - b) / d) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
    h = ((h * 60 + deg) % 360 + 360) % 360;
    const v = mx, s = d / mx, cc = v * s, x = cc * (1 - Math.abs((h / 60) % 2 - 1)), m = v - cc;
    const rgb = h < 60 ? [cc, x, 0] : h < 120 ? [x, cc, 0] : h < 180 ? [0, cc, x] : h < 240 ? [0, x, cc] : h < 300 ? [x, 0, cc] : [cc, 0, x];
    p[i] = (rgb[0] + m) * 255; p[i + 1] = (rgb[1] + m) * 255; p[i + 2] = (rgb[2] + m) * 255;
  }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace;      // mismas convenciones que glTF
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return t;
}

const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 });
const shadowGeo = new THREE.PlaneGeometry(2.8, 4.0).rotateX(-Math.PI / 2);
function makeCar(mat) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(carGeo, mat));
  const s = new THREE.Mesh(shadowGeo, shadowMat); s.position.y = 0.03; g.add(s);
  return g;
}

// ---------- Circuito infinito: piezas recicladas ----------
const tiles = []; let tileN = 0;
const LINE_Z = 5.65 * 3.2;          // centro de la línea de meta dentro de la pieza course1
const START_LINE_Z = -4;            // la línea de salida queda justo delante del morro del coche
function setTile(mesh, n) {
  const line = n % CFG.course1Every === 0;                          // n = 0, 11, 22...: 1 con meta cada 10 normales
  const c = course[line ? 'course1' : 'course2'];
  mesh.geometry = c.geo; mesh.material = c.mat;
  mesh.userData.line = line; mesh.userData.counted = false;
}
function layoutTiles() {
  tiles.forEach((m, j) => { const k = j - 1; m.position.z = START_LINE_Z - LINE_Z - k * CFG.tileLen; setTile(m, k); });
  tiles[1].userData.counted = true;                                 // la línea de salida no cuenta como vuelta
  tileN = CFG.tileCount - 1;
}
function scrollRoad(d) {
  const L = CFG.tileLen;
  for (const t of tiles) {
    t.position.z += d;
    if (t.userData.line && !t.userData.counted && t.position.z + LINE_Z >= 0) {   // el jugador cruza la meta
      t.userData.counted = true;
      if (state === 'playing') onLap();
    }
    if (t.position.z > L / 2 + 14) { t.position.z -= CFG.tileCount * L; setTile(t, tileN++); }
  }
}

// ---------- Jugador y rivales ----------
let player, aura, auraGlow, nitroItem; const rivals = [];
function buildWorld() {
  for (let k = 0; k < CFG.tileCount; k++) {
    const m = new THREE.Mesh(course.course2.geo, course.course2.mat); scene.add(m); tiles.push(m);
  }
  layoutTiles();
  player = makeCar(selectedCar); scene.add(player);
  // Aura azul claro del nitro: copia del coche con brillo aditivo + resplandor en el suelo
  aura = new THREE.Mesh(carGeo, new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
  aura.scale.set(1.16, 1.2, 1.1); aura.visible = false; player.add(aura);
  const gc = document.createElement('canvas'); gc.width = gc.height = 24;
  const gg = gc.getContext('2d'), gr = gg.createRadialGradient(12, 12, 1, 12, 12, 12);
  gr.addColorStop(0, 'rgba(140,220,255,0.95)'); gr.addColorStop(1, 'rgba(140,220,255,0)');
  gg.fillStyle = gr; gg.fillRect(0, 0, 24, 24);
  const glowTex = new THREE.CanvasTexture(gc); glowTex.colorSpace = THREE.SRGBColorSpace; glowTex.magFilter = glowTex.minFilter = THREE.NearestFilter;
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  auraGlow = new THREE.Mesh(new THREE.PlaneGeometry(7, 9).rotateX(-Math.PI / 2), glowMat);
  auraGlow.position.y = 0.06; auraGlow.visible = false; player.add(auraGlow);

  // Objeto nitro (se recoge al tocarlo)
  const group = new THREE.Group(), mesh = new THREE.Mesh(nitroGeo, nitroMat);
  const ng = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), glowMat); ng.position.y = 0.06;
  group.add(mesh, ng); group.visible = false; scene.add(group);
  nitroItem = { group, mesh, active: false, x: 0, z: 0 };

  const mats = CFG.rivalHues.map(h => tintedMap(carAssets[0].map, h));
  for (let i = 0; i < CFG.rivalPool; i++) {
    const car = makeCar(0, mats[i % mats.length]); car.visible = false; scene.add(car);
    rivals.push({ car, active: false, passed: false, fly: null, x: 0, z: 0 });
  }
}

// ---------- Clima: soleado / lluvia (50 % de probabilidad por partida) ----------
let weather = 'sunny';
const rainCv = $('rain'), rainCtx = rainCv.getContext('2d');
const RAIN_PX = 4;                                   // cada "píxel" de lluvia = 4 px de pantalla
let drops = [];
function newDrop(anywhere) {
  const near = Math.random() < 0.4;                  // gotas cercanas: más largas, rápidas y brillantes
  return {
    x: (Math.random() * rainCv.width) | 0,
    y: anywhere ? Math.random() * rainCv.height : -rand(2, 12),
    len: near ? 7 + ((Math.random() * 4) | 0) : 3 + ((Math.random() * 3) | 0),
    v: near ? rand(190, 260) : rand(110, 160),
    a: near ? 0.85 : 0.5
  };
}
function resetRain() {
  rainCv.width = Math.ceil(innerWidth / RAIN_PX); rainCv.height = Math.ceil(innerHeight / RAIN_PX);
  drops = Array.from({ length: CFG.rainDrops }, () => newDrop(true));
}
addEventListener('resize', resetRain);
resetRain();
function updateRain(dt, frozen) {
  rainCtx.clearRect(0, 0, rainCv.width, rainCv.height);
  if (weather !== 'rain') return;
  for (const d of drops) {
    if (!frozen) d.y += d.v * dt;
    if (d.y > rainCv.height) Object.assign(d, newDrop(false));
    rainCtx.fillStyle = 'rgba(205,225,255,' + d.a + ')';
    rainCtx.fillRect(d.x, d.y | 0, 1, d.len);        // "palo" de 1 px de ancho
  }
}
function setWeather(w) {
  weather = w;
  const rain = w === 'rain';
  scene.background.set(rain ? 0x16233f : 0x58b4ff);
  scene.fog.color.set(rain ? 0x1d2c4d : 0x9ad4ff);
  scene.fog.near = rain ? 50 : 80; scene.fog.far = rain ? 190 : 230;
  hemi.intensity = (rain ? 0.42 : 0.7) * Math.PI;
  sun.intensity = (rain ? 0.18 : 0.4) * Math.PI;
  ground.material.color.set(rain ? 0x1a4010 : 0x358408);
  $('tint').classList.toggle('hidden', !rain);        // filtro oscuro azul marino
}

// ---------- Audio: efectos (Web Audio) + música (HTMLAudio) ----------
const actx = new (window.AudioContext || window.webkitAudioContext)();
const master = actx.createGain(); master.gain.value = 0.9; master.connect(actx.destination);
const buffers = {};
async function loadAudio() {
  try {
    await Promise.all(Object.entries(CFG.sfx).map(async ([k, url]) => {
      const res = await fetch(url);
      buffers[k] = await actx.decodeAudioData(await res.arrayBuffer());
    }));
    buffers.idle = makeLoop(buffers.idle); buffers.running = makeLoop(buffers.running);
  } catch (e) { console.warn('Audio no disponible:', e); }   // el juego sigue sin sonido
}
// Bucle sin cortes: recorta el silencio del MP3 y mezcla el final con el principio
function makeLoop(buf, xfSec = 0.04) {
  const sr = buf.sampleRate, ch = buf.numberOfChannels, d0 = buf.getChannelData(0);
  let s = 0, e = buf.length - 1;
  while (s < e && Math.abs(d0[s]) < 0.002) s++;
  while (e > s && Math.abs(d0[e]) < 0.002) e--;
  const len = e - s + 1, xf = Math.min(Math.floor(xfSec * sr), len >> 2), L = len - xf;
  const out = actx.createBuffer(ch, L, sr);
  for (let c = 0; c < ch; c++) {
    const src = buf.getChannelData(c), dst = out.getChannelData(c);
    for (let i = 0; i < L; i++) dst[i] = src[s + i];
    for (let i = 0; i < xf; i++) { const t = (i / xf) * Math.PI / 2; dst[i] = src[s + i] * Math.sin(t) + src[s + L + i] * Math.cos(t); }
  }
  return out;
}
function playSfx(name, { vol = 1, loop = false, rate = 1, when = 0 } = {}) {
  if (!buffers[name]) return null;
  const src = actx.createBufferSource(), g = actx.createGain();
  src.buffer = buffers[name]; src.loop = loop; src.playbackRate.value = rate; g.gain.value = vol;
  src.connect(g); g.connect(master); src.start(when);
  return { src, g };
}
function stopSfx(h, sec = 0.2) {
  if (!h) return;
  const t = actx.currentTime;
  h.g.gain.cancelScheduledValues(t); h.g.gain.setValueAtTime(h.g.gain.value, t); h.g.gain.linearRampToValueAtTime(0, t + sec);
  try { h.src.stop(t + sec + 0.05); } catch (e) { /* ya parado */ }
}
let cdH = null, idleH = null, accelH = null, runH = null;

let musicEl = null, musicFade = null;
function fadeMusic(to, ms, thenPause) {
  if (!musicEl) return;
  clearInterval(musicFade);
  const el = musicEl, from = el.volume, t0 = performance.now();
  musicFade = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    el.volume = from + (to - from) * k;
    if (k >= 1) { clearInterval(musicFade); if (thenPause) el.pause(); }
  }, 50);
}
const trackVol = src => Math.min(1, CFG.musicVol * (CFG.musicGain[src.split('/').pop()] || 1));
function startMusic() {                                // soleado: music1/4 · lluvia: music2/3
  stopMusic();
  const list = CFG.music[weather].slice().sort(() => Math.random() - 0.5);
  let i = 0;
  const el = musicEl = new Audio();
  el.volume = 0;
  let first = true;
  const next = () => {
    const src = list[i++ % list.length], v = trackVol(src);
    el.src = src; el.play().catch(() => {});
    if (first) { first = false; fadeMusic(v, 1500); } else el.volume = v;
  };
  el.addEventListener('ended', next);                  // al acabar, suena la otra pista
  next();
}
function stopMusic() {
  clearInterval(musicFade);
  if (musicEl) { musicEl.pause(); musicEl = null; }
}
function stopAllAudio() {
  [cdH, idleH, accelH, runH].forEach(h => stopSfx(h, 0.05));
  cdH = idleH = accelH = runH = null;
  stopMusic();
}
function launchAudio() {                               // luz verde: start + accelerate COMPLETO; al acabar, running en bucle
  const t = actx.currentTime;
  playSfx('start', { vol: 0.9 });
  stopSfx(idleH, 0.3); idleH = null;
  accelH = playSfx('accelerate', { vol: 0.6 });
  const dur = buffers.accelerate ? buffers.accelerate.duration : 0;
  runH = playSfx('running', { vol: 0.5, loop: true, when: t + dur });
  startMusic();
}
function crashAudio() {
  stopSfx(runH, 0.15); stopSfx(accelH, 0.15); stopSfx(idleH, 0.1); runH = accelH = idleH = null;
  playSfx('crash', { vol: 1 });
  fadeMusic(0, 1800, true);
}

// ---------- Estado del juego ----------
let state = 'menu';         // menu | playing | paused | crash | over
let speed = 0, dist = 0, score = 0, passed = 0, elapsed = 0, spawnDist = 0, crashT = 0, menuT = 0, ctTime = 0, launchT = 0, pausedFrom = 'playing';
let laneIdx = 1, px = 0, patternQ = [];
let lap = 0, baseSpeed = 0, nitroT = 0, nitroF = 0, nitroNextLap = 0, nitroSpawn = -1, hitSfxAt = 0;
let best = 0;
try { best = parseInt(localStorage.getItem(CFG.bestKey) || '0', 10) || 0; } catch (e) { /* sin localStorage */ }
$('hBest').textContent = best;
const diffNow = () => Math.min(1, lap / CFG.maxLaps);      // dificultad según la vuelta (0 a 1)
const lapText = () => (lap <= CFG.maxLaps ? lap + '/' + CFG.maxLaps : String(lap));
const launchDur = () => (buffers.accelerate ? buffers.accelerate.duration : CFG.launchTime);

function resetGame() {
  rivals.forEach(r => { r.active = false; r.fly = null; r.car.visible = false; r.car.rotation.set(0, 0, 0); });
  layoutTiles();
  lap = 0; baseSpeed = CFG.speedStart; nitroT = 0; nitroF = 0; nitroSpawn = -1; nitroNextLap = randInt(CFG.nitro.minLaps, CFG.nitro.maxLaps);
  nitroItem.active = false; nitroItem.group.visible = false; aura.visible = auraGlow.visible = false;
  $('hLap').textContent = lapText(); $('nitroBar').classList.add('hidden'); $('lapPop').classList.remove('show');
  speed = CFG.speedStart; dist = 0; score = 0; passed = 0; elapsed = 0; spawnDist = 20;
  laneIdx = 1; px = 0; patternQ = []; lastFree = [1];
  player.position.set(0, 0, 0); player.rotation.set(0, 0, 0);
  updateCamera(0, true);
}

// Cada fila bloquea el carril donde puede estar el jugador => obliga a cambiar de carril constantemente.
// Siempre queda al menos un carril libre y alcanzable (nunca imposible).
let lastFree = [1];                                  // carriles donde puede estar el jugador tras la fila anterior
function nextFreeLanes(approach) {
  const d = diffNow();
  const gap = CFG.rowGapStart + (CFG.rowGapEnd - CFG.rowGapStart) * d;
  const reach = gap / Math.max(approach, 1) < 1.0 ? 1 : 2;           // carriles que da tiempo a cambiar entre filas
  let free;
  if (Math.random() < 0.45 + 0.5 * d) {                               // 2 coches (un solo carril libre): más frecuente cada vuelta
    const ok = [0, 1, 2].filter(f => lastFree.every(p => Math.abs(p - f) <= reach));
    const moving = ok.filter(f => !lastFree.includes(f));            // preferir otro carril: fuerza el cambio
    free = [pick(moving.length ? moving : ok)];
  } else {                                                           // 1 coche, en el carril donde estaba el jugador
    const b = Math.random() < 0.9 ? pick(lastFree) : (Math.random() * 3) | 0;
    free = [0, 1, 2].filter(l => l !== b);
  }
  lastFree = free;
  return free;
}
function spawnRow() {
  const free = nextFreeLanes(speed * CFG.approachFactor);
  for (let l = 0; l < 3; l++) {
    if (free.includes(l)) continue;
    if (nitroItem.active && Math.abs(nitroItem.x - CFG.lanes[l]) < 1 && Math.abs(nitroItem.z - CFG.spawnZ) < 25) continue;
    const pool = rivals.filter(r => !r.active);
    if (!pool.length) return;
    const r = pick(pool);
    r.active = true; r.passed = false; r.x = CFG.lanes[l]; r.z = CFG.spawnZ + rand(-2, 2);
    r.car.visible = true; r.car.position.set(r.x, 0, r.z);
  }
}
function onLap() {
  lap++;
  playSfx('nextLap', { vol: 0.9 });
  $('hLap').textContent = lapText();
  $('lapNum').textContent = 'VUELTA ' + lap;
  const pop = $('lapPop'); pop.classList.remove('show'); void pop.offsetWidth; pop.classList.add('show');
  if (lap >= nitroNextLap && nitroSpawn < 0 && !nitroItem.active) {     // nitro: cada 5-10 vueltas
    nitroSpawn = rand(2, 6);
    nitroNextLap = lap + randInt(CFG.nitro.minLaps, CFG.nitro.maxLaps);
  }
}
function spawnNitro() {
  for (const l of [0, 1, 2].sort(() => Math.random() - 0.5)) {
    const x = CFG.lanes[l];
    if (rivals.some(r => r.active && !r.fly && Math.abs(r.x - x) < 1 && Math.abs(r.z - CFG.spawnZ) < 35)) continue;
    Object.assign(nitroItem, { active: true, x, z: CFG.spawnZ });
    nitroItem.group.position.set(x, 0, CFG.spawnZ); nitroItem.group.visible = true;
    return true;
  }
  return false;
}
function knock(r) {                                    // con nitro: el rival sale volando
  const side = Math.abs(r.x - px) < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(r.x - px);
  r.fly = { vx: side * rand(16, 24), vy: rand(9, 13), vz: -rand(8, 16), t: 0, spin: side * rand(6, 10), y: 0 };
  passed++;
  if (actx.currentTime - hitSfxAt > 0.25) { hitSfxAt = actx.currentTime; playSfx('crash', { vol: 0.45 }); }
}
function crash() {
  state = 'crash'; crashT = 0; crashAudio();
  if (score > best) { best = score; try { localStorage.setItem(CFG.bestKey, String(best)); } catch (e) { /* ignorar */ } }
}

const camLook = new THREE.Vector3(), camWantPos = new THREE.Vector3(), camWantLook = new THREE.Vector3();
let camMode = 0;                                     // 0 = persecución · 1 = 3/4 trasera
try { camMode = localStorage.getItem('nascarRunnerCam') === '1' ? 1 : 0; } catch (e) { /* sin localStorage */ }
function updateCamera(dt, snap) {
  const x = px * 0.7;
  if (camMode === 0) { camWantPos.set(x, 5.2, 10.5); camWantLook.set(px * 0.5, 1.3, -16); }
  else { camWantPos.set(x + 5.5, 3.6, 8.5); camWantLook.set(x - 1.5, 1.3, -9); }   // detrás y a la derecha (lado del infield, libre de gradas)
  if (snap) { camera.position.copy(camWantPos); camLook.copy(camWantLook); }
  else { camera.position.lerp(camWantPos, Math.min(1, dt * 5)); camLook.lerp(camWantLook, Math.min(1, dt * 6)); }
  camera.lookAt(camLook);
  const fov = 62 + diffNow() * 10 + 8 * nitroF;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
}
function toggleCamera() {
  camMode ^= 1;
  try { localStorage.setItem('nascarRunnerCam', String(camMode)); } catch (e) { /* ignorar */ }
  const h = $('camHint'); h.textContent = 'CAMARA: ' + (camMode ? '3/4 TRASERA' : 'PERSECUCION') + '  [C]';
  h.classList.remove('show'); void h.offsetWidth; h.classList.add('show');
}

function update(dt) {
  if (!player) return;                                              // modelos aún cargando
  const d = diffNow();
  if (state === 'menu') {
    menuT += dt; scrollRoad(14 * dt);
    player.rotation.set(0, 0, 0); player.position.set(0, 0, 0); spinWheels(player, dt, 0.35);
    camera.position.set(Math.sin(menuT * 0.6) * 8, 3.2, Math.cos(menuT * 0.6) * 8);
    camera.lookAt(0, 1, 0); camera.fov = 55; camera.updateProjectionMatrix();
    return;
  }
  if (state === 'paused') return;

  if (state === 'countdown') {                                      // semáforo: el coche espera parado
    ctTime += dt; updateLights();
    updateCamera(dt);
    if (ctTime >= CFG.countdownGo) launch();
    return;
  }

  if (state === 'playing') {
    elapsed += dt;
    launchT += dt;
    const lf = Math.min(1, launchT / launchDur());                  // arranque: dura lo mismo que accelerate.mp3
    const ease = 1 - (1 - lf) * (1 - lf);
    baseSpeed += (CFG.speedStart + (CFG.speedMax - CFG.speedStart) * d - baseSpeed) * Math.min(1, dt * 1.5);   // sube con cada vuelta
    if (nitroT > 0) nitroT = Math.max(0, nitroT - dt);
    nitroF += ((nitroT > 0 ? 1 : 0) - nitroF) * Math.min(1, dt * 3);
    speed = baseSpeed * ease * (1 + (CFG.nitro.speedMul - 1) * nitroF);
    if (runH) runH.src.playbackRate.value = 0.85 + 0.5 * Math.min(1, speed / (CFG.speedMax * CFG.nitro.speedMul)) + 0.1 * nitroF;
    if (nitroSpawn >= 0) { nitroSpawn -= dt; if (nitroSpawn < 0) nitroSpawn = spawnNitro() ? -1 : 0.4; }
    dist += speed * dt;
    spawnDist -= speed * CFG.approachFactor * dt;                   // las filas se separan por distancia (no se amontonan al arrancar)
    if (spawnDist <= 0) { spawnRow(); spawnDist = CFG.rowGapStart + (CFG.rowGapEnd - CFG.rowGapStart) * d; }
  } else {                                                          // crash / over
    speed *= Math.pow(0.02, dt);
    crashT += dt;
    player.rotation.y += dt * 9 * Math.max(0, 1 - crashT);
    player.rotation.z += dt * 3 * Math.max(0, 1 - crashT);
    if (state === 'crash' && crashT > 1.1) showOver();
  }
  scrollRoad(speed * dt);

  if (state === 'playing') {                                        // cambio de carril suave + inclinación
    const target = CFG.lanes[laneIdx];
    px += (target - px) * Math.min(1, dt * 12);
    player.position.x = px;
    player.rotation.y = (px - target) * 0.18;
    player.rotation.z = (px - target) * 0.05;\n    spinWheels(player, dt, speed / CFG.speedStart);
  }

  const approach = speed * CFG.approachFactor;
  for (const r of rivals) {
    if (!r.active) continue;
    if (r.fly) {                                                    // rival lanzado por el nitro
      const f = r.fly; f.t += dt; f.vy -= 30 * dt; f.y = Math.max(0, f.y + f.vy * dt);
      r.x += f.vx * dt; r.z += (f.vz + approach) * dt;
      r.car.position.set(r.x, f.y, r.z); spinWheels(r.car, dt, 1.5); r.car.rotation.z += f.spin * dt; r.car.rotation.x += f.spin * 0.5 * dt;
      if (f.t > 1.4) { r.active = false; r.fly = null; r.car.visible = false; r.car.rotation.set(0, 0, 0); }
      continue;
    }
    r.z += approach * dt; r.car.position.z = r.z; spinWheels(r.car, dt, Math.max(0.5, approach / CFG.speedStart));
    if (!r.passed && r.z > 4) { r.passed = true; passed++; }
    if (r.z > CFG.despawnZ) { r.active = false; r.car.visible = false; continue; }
    if (state === 'playing' && Math.abs(r.z) < CFG.hitZ && Math.abs(r.x - px) < CFG.hitX) { if (nitroT > 0) knock(r); else crash(); }
  }

  if (nitroItem.active) {                                           // objeto nitro: gira, flota y se recoge al tocarlo
    nitroItem.z += approach * dt; nitroItem.group.position.z = nitroItem.z;
    nitroItem.mesh.rotation.y += dt * 3; nitroItem.mesh.position.y = 0.7 + Math.sin(performance.now() / 250) * 0.2;
    if (nitroItem.z > CFG.despawnZ) { nitroItem.active = false; nitroItem.group.visible = false; }
    else if (state === 'playing' && Math.abs(nitroItem.z) < 2.6 && Math.abs(nitroItem.x - px) < 2.0) {
      nitroT = CFG.nitro.duration; nitroItem.active = false; nitroItem.group.visible = false;
    }
  }
  const nitroOn = nitroT > 0;                                       // aura azul claro (parpadea en el último 1.5 s)
  aura.visible = auraGlow.visible = nitroOn && (nitroT > 1.5 || ((nitroT * 8) | 0) % 2 === 0);
  aura.traverse(o => { if (o.isMesh && o.material) o.material.opacity = 0.32 + 0.14 * Math.sin(performance.now() / 80); });
  $('nitroBar').classList.toggle('hidden', !nitroOn);
  if (nitroOn) $('nitroFill').style.width = (100 * nitroT / CFG.nitro.duration) + '%';
  score = Math.floor(dist) + passed * 25;

  updateCamera(dt);

  if (state === 'playing') {
    $('hScore').textContent = score;
    $('hDist').textContent = Math.floor(dist) + ' m';
    $('hSpeed').textContent = Math.round(speed * 3.2) + ' km/h';
    $('hBest').textContent = Math.max(best, score);
  }
}

function chooseCar(index) {
  if (state !== 'menu' || !carAssets[index]) return;
  selectedCar = index;
  if (player) {
    scene.remove(player);
    player = makeCar(selectedCar);
    scene.add(player);
    aura = makeAura(player); player.add(aura);
    auraGlow.visible = false;
    resetGame();
  }
  document.querySelectorAll('.car-option').forEach((el, i) => el.classList.toggle('selected', i === index));
  $('selectedCarName').textContent = carAssets[index].name;
}
function initCarSelection() {
  const names = ['NASCAR CAR', 'RAYO MCQUEEN', 'CAMIONETA'];
  document.querySelectorAll('.car-option').forEach((el, i) => {
    el.querySelector('b').textContent = names[i];
    el.onclick = () => chooseCar(i);
  });
  chooseCar(selectedCar);
}

// ---------- Pantallas / entrada ----------
const show = (id, v) => $(id).classList.toggle('hidden', !v);
function updateLights() {
  const on = ctTime >= 2 ? 3 : ctTime >= 1 ? 2 : 1;                 // pulsos del audio en 0 s, 1 s y 2 s
  [...$('lights').children].forEach((el, i) => el.classList.toggle('on', i < on));
}
function launch() {
  state = 'playing'; launchT = 0; spawnDist = 20;
  $('lights').classList.add('go');
  launchAudio();
  setTimeout(() => show('lights', false), 1500);
}
function startGame() {
  if (!player) return;
  resetGame();
  setWeather(Math.random() < CFG.rainChance ? 'rain' : 'sunny');
  stopAllAudio(); actx.resume();
  state = 'countdown'; ctTime = 0; launchT = 0;
  $('lights').classList.remove('go'); show('lights', true); updateLights();
  cdH = playSfx('countdown', { vol: 0.9 });
  idleH = playSfx('idle', { vol: 0.5, loop: true });
  show('menu', false); show('carSelect', false); show('over', false); show('pause', false); show('hud', true);
}
function showOver() {
  state = 'over';
  $('oScore').textContent = score; $('oBest').textContent = best; $('hBest').textContent = best;
  show('over', true);
}
function togglePause() {
  if (state === 'playing' || state === 'countdown') {
    pausedFrom = state; state = 'paused'; show('pause', true);
    actx.suspend(); if (musicEl) musicEl.pause();
  } else if (state === 'paused') {
    state = pausedFrom; show('pause', false);
    actx.resume(); if (musicEl) musicEl.play().catch(() => {});
  }
}
$('btnStart').onclick = startGame;\n$('btnRestart').onclick = startGame;
$('btnRestart').onclick = startGame;
$('btnResume').onclick = togglePause;
addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { togglePause(); return; }
  if ((state === 'menu' || state === 'over') && (k === 'enter' || k === ' ')) { startGame(); return; }
  if (k === 'c' && (state === 'playing' || state === 'countdown' || state === 'crash')) { toggleCamera(); return; }
  if (state !== 'playing') return;
  if (k === 'arrowleft' || k === 'a') laneIdx = Math.max(0, laneIdx - 1);
  if (k === 'arrowright' || k === 'd') laneIdx = Math.min(2, laneIdx + 1);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && (state === 'playing' || state === 'countdown')) togglePause(); });

// ---------- Bucle principal ----------
let last = performance.now();
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  update(dt);
  updateRain(dt, state === 'paused');
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// ---------- Arranque: cargar modelos ----------
const btn = $('btnStart');
btn.disabled = true; btn.textContent = 'CARGANDO...';
Promise.all([loadAll(), loadAudio()]).then(() => {
  buildWorld(); resetGame(); state = 'menu';
  btn.disabled = false; btn.textContent = 'START GAME';
}).catch(err => {
  console.error('Error cargando modelos:', err);
  btn.textContent = 'ERROR AL CARGAR MODELOS';
  const p = document.createElement('p');
  p.textContent = 'Abre el juego con un servidor HTTP (Live Server) y revisa la consola (F12).';
  btn.parentNode.appendChild(p);
});
