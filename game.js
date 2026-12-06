import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ============================================================
   NASCAR INFINITE RUNNER — modelos propios (Blockbench / glTF)
   assets/cars/player.gltf · assets/environment/course1.gltf (con meta) · course2.gltf
   ============================================================ */

const CFG = {
  models: {
    car: 'assets/cars/player.gltf',
    course1: 'assets/environment/course1.gltf',   // pista con línea de meta
    course2: 'assets/environment/course2.gltf'    // pista normal
  },
  // Escala: 1 unidad de Blockbench = 3.2 unidades de juego (la carretera de 2.8 ud pasa a ~9 y cada carril a ~3)
  modelScale: 3.2,
  roadCenterX: 0.025,      // centro de la carretera en el modelo de pista
  roadTopY: 0.0625,        // altura del asfalto en el modelo de pista
  tileLen: 15.5 * 3.2,     // largo de una pieza de pista (z de -7.75 a 7.75)
  tileCount: 6,
  course1Every: 11,        // 1 pieza con meta + 10 piezas normales
  lanes: [-3, 0, 3],
  speedStart: 32, speedMax: 72,
  approachFactor: 0.6,
  spawnZ: -150, despawnZ: 20,
  intervalStart: 1.5, intervalMin: 0.85,
  rampSeconds: 100,
  pixelScale: 1,           // 0.5 = más pixelado; 1 = resolución nativa
  hitX: 1.9, hitZ: 3.1,
  rivalHues: [40, 110, 170, 210, 260, 310],        // variantes de color de los rivales
  bestKey: 'nascarRunnerBest',
  rainChance: 0.5, rainDrops: 260,
  countdownGo: 3.0,        // los 3 pulsos del semáforo suenan en 0 s, 1 s y 2 s; la luz verde en 3 s
  launchTime: 3.5,         // segundos que tarda el coche en alcanzar su velocidad desde parado
  musicVol: 0.45,
  sfx: {
    countdown: 'assets/sounds/countdown.mp3', start: 'assets/sounds/start.mp3', idle: 'assets/sounds/idle.mp3',
    accelerate: 'assets/sounds/accelerate.mp3', running: 'assets/sounds/running.mp3', crash: 'assets/sounds/crash.mp3'
  },
  music: {
    sunny: ['assets/music/music1.ogg', 'assets/music/music4.ogg'],
    rain: ['assets/music/music2.ogg', 'assets/music/music3.ogg']
  }
};

const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];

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

let carGeo, carMap, course = {};
async function loadAll() {
  const loader = new GLTFLoader();
  const [car, c1, c2] = await Promise.all([CFG.models.car, CFG.models.course1, CFG.models.course2].map(u => loader.loadAsync(u)));
  const S = CFG.modelScale;

  // Coche: centrado en x/z, ruedas apoyadas en y=0, morro hacia -Z
  const b = bake(car.scene, g => {
    g.computeBoundingBox();
    const bb = g.boundingBox;
    g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    g.scale(S, S, S);
  });
  carGeo = b.geometry; carMap = b.map;
  carMap.minFilter = carMap.magFilter = THREE.NearestFilter;

  // Pistas: carretera centrada en x=0 y asfalto en y=0
  [['course1', c1], ['course2', c2]].forEach(([name, gltf]) => {
    const r = bake(gltf.scene, g => { g.translate(-CFG.roadCenterX, -CFG.roadTopY, 0); g.scale(S, S, S); });
    r.map.generateMipmaps = true;
    r.map.minFilter = THREE.NearestMipmapLinearFilter;      // nítido de cerca, sin parpadeo de lejos
    r.map.magFilter = THREE.NearestFilter;
    r.map.needsUpdate = true;
    course[name] = { geo: r.geometry, mat: lambert(r.map) };
  });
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
function setTile(mesh, n) {
  const c = course[n % CFG.course1Every === 1 ? 'course1' : 'course2'];   // n=1,12,23...: una con meta cada 10 normales
  mesh.geometry = c.geo; mesh.material = c.mat;
}
function scrollRoad(d) {
  const L = CFG.tileLen;
  for (const t of tiles) {
    t.position.z += d;
    if (t.position.z > L / 2 + 14) { t.position.z -= CFG.tileCount * L; setTile(t, tileN++); }
  }
}

// ---------- Jugador y rivales ----------
let player; const rivals = [];
function buildWorld() {
  for (let k = 0; k < CFG.tileCount; k++) {
    const m = new THREE.Mesh(course.course2.geo, course.course2.mat);
    m.position.z = 14 - k * CFG.tileLen; setTile(m, k); scene.add(m); tiles.push(m);
  }
  tileN = CFG.tileCount;
  player = makeCar(lambert(carMap)); scene.add(player);
  const mats = CFG.rivalHues.map(h => lambert(tintedMap(carMap, h)));
  for (let i = 0; i < 12; i++) {
    const car = makeCar(mats[i % mats.length]); car.visible = false; scene.add(car);
    rivals.push({ car, active: false, passed: false, x: 0, z: 0 });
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
function playSfx(name, { vol = 1, loop = false } = {}) {
  if (!buffers[name]) return null;
  const src = actx.createBufferSource(), g = actx.createGain();
  src.buffer = buffers[name]; src.loop = loop; g.gain.value = vol;
  src.connect(g); g.connect(master); src.start();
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
function startMusic() {                                // soleado: music1/4 · lluvia: music2/3
  stopMusic();
  const list = CFG.music[weather].slice().sort(() => Math.random() - 0.5);
  let i = 0;
  const el = musicEl = new Audio();
  el.volume = 0;
  const next = () => { el.src = list[i++ % list.length]; el.play().catch(() => {}); };
  el.addEventListener('ended', next);                  // al acabar, suena la otra pista
  next(); fadeMusic(CFG.musicVol, 1500);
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
function launchAudio() {                               // luz verde: sonido de salida + aceleración -> marcha constante
  const t = actx.currentTime;
  playSfx('start', { vol: 0.9 });
  stopSfx(idleH, 0.4); idleH = null;
  accelH = playSfx('accelerate', { vol: 0.6 });
  if (accelH) { accelH.g.gain.setValueAtTime(0.6, t + 2.8); accelH.g.gain.linearRampToValueAtTime(0, t + 4.2); accelH.src.stop(t + 4.3); }
  runH = playSfx('running', { vol: 0, loop: true });
  if (runH) { runH.g.gain.setValueAtTime(0, t + 2.5); runH.g.gain.linearRampToValueAtTime(0.5, t + 3.8); }
  startMusic();
}
function crashAudio() {
  stopSfx(runH, 0.15); stopSfx(accelH, 0.15); stopSfx(idleH, 0.1); runH = accelH = idleH = null;
  playSfx('crash', { vol: 1 });
  fadeMusic(0, 1800, true);
}

// ---------- Estado del juego ----------
let state = 'menu';         // menu | playing | paused | crash | over
let speed = 0, dist = 0, score = 0, passed = 0, elapsed = 0, spawnTimer = 0, crashT = 0, menuT = 0, ctTime = 0, launchT = 0, pausedFrom = 'playing';
let laneIdx = 1, px = 0, patternQ = [];
let best = 0;
try { best = parseInt(localStorage.getItem(CFG.bestKey) || '0', 10) || 0; } catch (e) { /* sin localStorage */ }
$('hBest').textContent = best;
const diffNow = () => Math.min(1, elapsed / CFG.rampSeconds);

function resetGame() {
  rivals.forEach(r => { r.active = false; r.car.visible = false; });
  speed = CFG.speedStart; dist = 0; score = 0; passed = 0; elapsed = 0; spawnTimer = 1.0;
  laneIdx = 1; px = 0; patternQ = [];
  player.position.set(0, 0, 0); player.rotation.set(0, 0, 0);
  camera.position.set(0, 5.2, 10.5);
}

// Carriles LIBRES de la fila: siempre queda al menos uno => nunca imposible
function nextFreeLanes() {
  const d = diffNow();
  if (patternQ.length) return [patternQ.shift()];
  if (d > 0.3 && Math.random() < 0.2 + 0.3 * d) {                    // eslalon: el carril libre se desplaza 1 carril por fila
    const seq = Math.random() < 0.5 ? [0, 1, 2] : [2, 1, 0];
    patternQ = seq.slice(1); return [seq[0]];
  }
  const free = (Math.random() * 3) | 0;
  if (Math.random() < 0.15 + 0.55 * d) return [free];               // 2 coches: un carril libre
  const blockedLane = (free + 1) % 3;                                // 1 coche: dos carriles libres
  return [0, 1, 2].filter(l => l !== blockedLane);
}
function spawnRow() {
  const free = nextFreeLanes();
  for (let l = 0; l < 3; l++) {
    if (free.includes(l)) continue;
    const pool = rivals.filter(r => !r.active);
    if (!pool.length) return;
    const r = pick(pool);
    r.active = true; r.passed = false; r.x = CFG.lanes[l]; r.z = CFG.spawnZ + rand(-2, 2);
    r.car.visible = true; r.car.position.set(r.x, 0, r.z);
  }
}
function crash() {
  state = 'crash'; crashT = 0; crashAudio();
  if (score > best) { best = score; try { localStorage.setItem(CFG.bestKey, String(best)); } catch (e) { /* ignorar */ } }
}

function update(dt) {
  if (!player) return;                                              // modelos aún cargando
  const d = diffNow();
  if (state === 'menu') {
    menuT += dt; scrollRoad(14 * dt);
    player.rotation.set(0, 0, 0); player.position.set(0, 0, 0);
    camera.position.set(Math.sin(menuT * 0.6) * 8, 3.2, Math.cos(menuT * 0.6) * 8);
    camera.lookAt(0, 1, 0); camera.fov = 55; camera.updateProjectionMatrix();
    return;
  }
  if (state === 'paused') return;

  if (state === 'countdown') {                                      // semáforo: el coche espera parado
    ctTime += dt; updateLights();
    camera.position.set(0, 5.2, 10.5); camera.lookAt(0, 1.3, -16);
    if (camera.fov !== 62) { camera.fov = 62; camera.updateProjectionMatrix(); }
    if (ctTime >= CFG.countdownGo) launch();
    return;
  }

  if (state === 'playing') {
    elapsed += dt;
    launchT += dt;
    const lf = Math.min(1, launchT / CFG.launchTime);               // arranque progresivo desde parado
    speed = (CFG.speedStart + (CFG.speedMax - CFG.speedStart) * d) * (lf * lf * (3 - 2 * lf));
    if (runH) runH.src.playbackRate.value = 0.85 + 0.5 * Math.min(1, speed / CFG.speedMax);
    dist += speed * dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0) { spawnRow(); spawnTimer = CFG.intervalStart - (CFG.intervalStart - CFG.intervalMin) * d; }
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
    player.rotation.z = (px - target) * 0.05;
  }

  const approach = speed * CFG.approachFactor;
  for (const r of rivals) {
    if (!r.active) continue;
    r.z += approach * dt; r.car.position.z = r.z;
    if (!r.passed && r.z > 4) { r.passed = true; passed++; }
    if (r.z > CFG.despawnZ) { r.active = false; r.car.visible = false; continue; }
    if (state === 'playing' && Math.abs(r.z) < CFG.hitZ && Math.abs(r.x - px) < CFG.hitX) crash();
  }
  score = Math.floor(dist) + passed * 25;

  camera.position.x += (px * 0.7 - camera.position.x) * Math.min(1, dt * 5);
  camera.position.y = 5.2; camera.position.z = 10.5;
  camera.lookAt(px * 0.5, 1.3, -16);
  const fov = 62 + d * 10; if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }

  if (state === 'playing') {
    $('hScore').textContent = score;
    $('hDist').textContent = Math.floor(dist) + ' m';
    $('hSpeed').textContent = Math.round(speed * 3.2) + ' km/h';
    $('hBest').textContent = Math.max(best, score);
  }
}

// ---------- Pantallas / entrada ----------
const show = (id, v) => $(id).classList.toggle('hidden', !v);
function updateLights() {
  const on = ctTime >= 2 ? 3 : ctTime >= 1 ? 2 : 1;                 // pulsos del audio en 0 s, 1 s y 2 s
  [...$('lights').children].forEach((el, i) => el.classList.toggle('on', i < on));
}
function launch() {
  state = 'playing'; launchT = 0; spawnTimer = 0.8;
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
  show('menu', false); show('over', false); show('pause', false); show('hud', true);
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
$('btnStart').onclick = startGame;
$('btnRestart').onclick = startGame;
$('btnResume').onclick = togglePause;
addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { togglePause(); return; }
  if ((state === 'menu' || state === 'over') && (k === 'enter' || k === ' ')) { startGame(); return; }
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
