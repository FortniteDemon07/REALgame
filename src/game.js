import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =========================================================
   STRIKE ZONE — first-person street shooter (Telegram Mini App)
   All models are made in Blender (see /assets).
   ========================================================= */

// ---------- utils ----------
const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const isTouch = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
if (isTouch) document.body.classList.add('touch');
let usedTouch = isTouch;          // switches on the first real touch
let noLock = !('requestPointerLock' in HTMLCanvasElement.prototype); // fallback: drag to look

// ---------- Telegram ----------
const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
const inTG = !!(tg && tg.platform && tg.platform !== 'unknown');
const ver = (v) => { try { return inTG && tg.isVersionAtLeast(v); } catch (e) { return false; } };
function tgSetup() {
  if (!inTG) return;
  try { tg.ready(); tg.expand(); } catch (e) {}
  try { if (ver('7.7')) tg.disableVerticalSwipes(); } catch (e) {}
  try { if (ver('6.1')) { tg.setHeaderColor('#0d0b09'); tg.setBackgroundColor('#0d0b09'); } } catch (e) {}
  try { if (ver('8.0') && (tg.platform === 'ios' || tg.platform === 'android')) tg.requestFullscreen(); } catch (e) {}
}
const hapticLast = {};
function haptic(kind, throttle = 0) {
  if (!ver('6.1')) return;
  const now = performance.now();
  if (throttle && hapticLast[kind] && now - hapticLast[kind] < throttle) return;
  hapticLast[kind] = now;
  try {
    if (kind === 'success' || kind === 'error' || kind === 'warning') tg.HapticFeedback.notificationOccurred(kind);
    else tg.HapticFeedback.impactOccurred(kind);
  } catch (e) {}
}
let backHandler = null;
function setBack(fn) {
  backHandler = fn;
  if (!ver('6.1')) return;
  try { fn ? tg.BackButton.show() : tg.BackButton.hide(); } catch (e) {}
}
if (inTG && ver('6.1')) { try { tg.BackButton.onClick(() => backHandler && backHandler()); } catch (e) {} }

// ---------- save ----------
const SAVE_KEY = 'strikezone_fps_v1';
let save = { unlocked: 0, coins: 0, up: { dmg: 0, rate: 0, hp: 0 }, sound: true, sens: 1 };
function mergeSave(obj) {
  if (!obj) return;
  save.unlocked = Math.max(save.unlocked, obj.unlocked | 0);
  save.coins = Math.max(save.coins, obj.coins | 0);
  if (obj.up) for (const k in save.up) save.up[k] = Math.max(save.up[k], obj.up[k] | 0);
  if (typeof obj.sound === 'boolean') save.sound = obj.sound;
}
function loadSave() {
  return new Promise((resolve) => {
    try { mergeSave(JSON.parse(localStorage.getItem(SAVE_KEY))); } catch (e) {}
    if (!ver('6.9')) return resolve();
    let done = false; const fin = () => { if (!done) { done = true; resolve(); } };
    setTimeout(fin, 1500);
    try { tg.CloudStorage.getItem(SAVE_KEY, (err, val) => { if (!err && val) { try { mergeSave(JSON.parse(val)); } catch (e) {} } fin(); }); } catch (e) { fin(); }
  });
}
function persist() {
  const s = JSON.stringify(save);
  try { localStorage.setItem(SAVE_KEY, s); } catch (e) {}
  if (ver('6.9')) { try { tg.CloudStorage.setItem(SAVE_KEY, s); } catch (e) {} }
}

// ---------- audio ----------
let actx = null, noiseBuf = null;
function audioUnlock() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (actx && actx.state === 'suspended') actx.resume();
}
function tone(freq, dur, type = 'square', vol = 0.05, slide = 0, delay = 0) {
  if (!save.sound || !actx) return;
  const t = actx.currentTime + delay, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, delay = 0, lp = 0) {
  if (!save.sound || !actx) return;
  if (!noiseBuf) {
    noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.6, actx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = actx.createBufferSource(), g = actx.createGain(), t = actx.currentTime + delay;
  s.buffer = noiseBuf; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = s;
  if (lp) { const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; s.connect(f); node = f; }
  node.connect(g).connect(actx.destination); s.start(t); s.stop(t + dur);
}
const SFX = {
  shotgun: () => { noise(0.35, 0.35, 0, 2200); tone(70, 0.25, 'sine', 0.25, 0.5); noise(0.08, 0.25, 0, 6000); },
  pump: () => { noise(0.05, 0.12, 0.0, 3500); noise(0.05, 0.14, 0.17, 2500); },
  shell: () => { noise(0.04, 0.1, 0, 4000); tone(900, 0.03, 'square', 0.02, 0.7); },
  pistol: () => { noise(0.12, 0.12, 0, 3000); tone(160, 0.08, 'square', 0.04, 0.5); },
  hit: () => tone(140, 0.06, 'square', 0.05, 0.6),
  kill: () => { noise(0.18, 0.1, 0, 900); tone(110, 0.2, 'sawtooth', 0.04, 0.5); },
  swing: () => noise(0.12, 0.05, 0, 1200),
  coin: () => { tone(1300, 0.05, 'sine', 0.04, 1.3); tone(1700, 0.06, 'sine', 0.03, 1.2, 0.05); },
  heal: () => { tone(600, 0.1, 'sine', 0.05, 1.5); tone(900, 0.12, 'sine', 0.05, 1.3, 0.08); },
  hurt: () => { tone(120, 0.18, 'sawtooth', 0.07, 0.5); noise(0.1, 0.08, 0, 800); },
  wave: () => { tone(220, 0.25, 'sawtooth', 0.05, 1); tone(330, 0.3, 'sawtooth', 0.05, 1, 0.15); },
  clear: () => { tone(392, 0.12, 'triangle', 0.06); tone(523, 0.12, 'triangle', 0.06, 1, 0.1); tone(659, 0.25, 'triangle', 0.06, 1, 0.2); },
  boss: () => { tone(80, 0.6, 'sawtooth', 0.08, 0.7); tone(60, 0.7, 'sawtooth', 0.07, 0.7, 0.25); },
  barrier: () => { noise(0.25, 0.12, 0, 600); tone(90, 0.2, 'square', 0.04, 0.6); },
};

// ---------- worlds ----------
const WORLDS = [
  { name: 'Main Street', ground: 'Gnd_Street', street: true, buildings: ['Bld_Shop', 'Bld_Apt', 'Bld_Store'],
    side: ['Prop_Lamp', 'Prop_Hydrant', 'Prop_TrashCan', 'Prop_TrashCan', 'Prop_Dumpster', 'Prop_Tree'],
    cover: ['Prop_Car', 'Prop_Jersey', 'Prop_Crates', 'Prop_Drum', 'Prop_Car', 'Prop_Dumpster'],
    sky: [0x3b3a58, 0xe9a46d], fog: 0xbf8a6a, fogFar: 120, hemi: [0xffe2c4, 0x4a3a2c], hemiI: 1.25, sun: 0xffc48a, sunI: 1.6, mount: 0x4a3a40, night: false, bossName: 'BIG TONY' },
  { name: 'Suburbs', ground: 'Gnd_Street', street: true, buildings: ['Bld_House', 'Bld_House2'],
    side: ['Prop_Tree', 'Prop_Tree', 'Prop_TrashCan', 'Prop_Lamp', 'Prop_Hydrant', 'Prop_Picket'],
    cover: ['Prop_Car', 'Prop_Car', 'Prop_Crates', 'Prop_TrashCan', 'Prop_Jersey'],
    sky: [0x4f80c0, 0xd8e8f2], fog: 0xc4d8e4, fogFar: 130, hemi: [0xffffff, 0x50603c], hemiI: 1.3, sun: 0xfff2d8, sunI: 1.5, mount: 0x5a6a78, night: false, bossName: 'THE LANDLORD' },
  { name: 'Industrial Zone', ground: 'Gnd_Street', street: true, buildings: ['Bld_Warehouse'],
    side: ['Prop_Lamp', 'Prop_Drum', 'Prop_Drum', 'Prop_Dumpster', 'Prop_WoodFence', 'Prop_Crates'],
    cover: ['Prop_Container', 'Prop_Jersey', 'Prop_Crates', 'Prop_Drum', 'Prop_Car', 'Prop_Jersey'],
    sky: [0x5c636c, 0xb2b6b8], fog: 0x9da2a6, fogFar: 105, hemi: [0xe6eaee, 0x3a3c40], hemiI: 1.25, sun: 0xdde4ea, sunI: 1.0, mount: 0x50565c, night: false, bossName: 'THE FOREMAN' },
  { name: 'Desert Outskirts', ground: 'Gnd_Dirt', street: false, buildings: ['Bld_Motel', 'Bld_Store'],
    side: ['Prop_Cactus', 'Prop_Cactus', 'Prop_Drum', 'Prop_WoodFence', 'Prop_TrashCan', 'Prop_Lamp'],
    cover: ['Prop_Car', 'Prop_Drum', 'Prop_Crates', 'Prop_Jersey', 'Prop_Car'],
    sky: [0x3f78c0, 0xf2d6a0], fog: 0xe2c296, fogFar: 140, hemi: [0xfff0d8, 0x7a5a3a], hemiI: 1.35, sun: 0xffe6b8, sunI: 1.7, mount: 0x9a6a48, night: false, bossName: 'SNAKE EYES' },
  { name: 'Downtown Night', ground: 'Gnd_Street', street: true, buildings: ['Bld_Tower', 'Bld_Apt', 'Bld_Shop'],
    side: ['Prop_Lamp', 'Prop_Lamp', 'Prop_TrashCan', 'Prop_Hydrant', 'Prop_Dumpster'],
    cover: ['Prop_Car', 'Prop_Jersey', 'Prop_Dumpster', 'Prop_Crates', 'Prop_Car'],
    sky: [0x03040c, 0x1a2040], fog: 0x121626, fogFar: 85, hemi: [0x8090c0, 0x201820], hemiI: 1.0, sun: 0x9aa8d0, sunI: 0.5, mount: 0x0c0e18, night: true, bossName: 'THE KINGPIN' },
];
const TOTAL_LEVELS = WORLDS.length * 5;

// ---------- enemy defs ----------
const ETYPES = {
  grunt:   { model: 'Thug',   hp: 45,  speed: 3.7, dmg: 12, melee: true, reach: 1.7, wind: 0.45, coin: 4,  scale: 1.0,  r: 0.38, weapon: 'bat' },
  runner:  { model: 'Punk',   hp: 28,  speed: 6.2, dmg: 9,  melee: true, reach: 1.5, wind: 0.25, coin: 4,  scale: 1.0,  r: 0.34, weapon: 'knife' },
  shooter: { model: 'Gunman', hp: 40,  speed: 2.9, dmg: 7,  ranged: { range: 24, rate: 1.7, speed: 30, keep: 12, burst: 1 }, coin: 6, scale: 1.0, r: 0.38, weapon: 'pistol' },
  brute:   { model: 'Brute',  hp: 190, speed: 2.6, dmg: 26, melee: true, reach: 1.9, wind: 0.55, coin: 12, scale: 1.0,  r: 0.5,  weapon: 'fists' },
  boss:    { model: 'Boss',   hp: 1500, speed: 2.7, dmg: 9, ranged: { range: 32, rate: 1.1, speed: 34, keep: 9, burst: 3 }, melee: true, reach: 2.0, wind: 0.5, coin: 90, scale: 1.25, r: 0.55, weapon: 'pistol' },
};

// ---------- upgrades ----------
const UPG = {
  dmg:  { name: 'Buckshot',   desc: '+25% pellet damage',     max: 10, base: 40, grow: 1.5 },
  rate: { name: 'Fast Pump',  desc: '+9% faster pump & reload', max: 10, base: 45, grow: 1.5 },
  hp:   { name: 'Toughness',  desc: '+20 max health',          max: 10, base: 35, grow: 1.5 },
};
const upCost = (k) => Math.round(UPG[k].base * Math.pow(UPG[k].grow, save.up[k]));
const statPellet = () => 9 * (1 + 0.25 * save.up.dmg);
const statPump = () => 0.72 * Math.pow(0.91, save.up.rate);
const statShell = () => 0.42 * Math.pow(0.93, save.up.rate);
const statHp = () => 100 + 20 * save.up.hp;
const MAG = 6, PELLETS = 9, SPREAD = 0.055;

// ---------- renderer ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: window.devicePixelRatio < 2, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.autoClear = false;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x000000, 20, 110);
const camera = new THREE.PerspectiveCamera(70, 1, 0.08, 420);
camera.rotation.order = 'YXZ';
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.0); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(-30, 40, 12); scene.add(sun);
const flash = new THREE.PointLight(0xffc070, 0, 14, 1.6); scene.add(flash);
// viewmodel
const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
const vmHemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.0); vmScene.add(vmHemi);
const vmSun = new THREE.DirectionalLight(0xffffff, 1.0); vmSun.position.set(-1, 2, 1); vmScene.add(vmSun);
const vmFlash = new THREE.PointLight(0xffc070, 0, 3, 1.5); vmFlash.position.set(0.1, -0.1, -0.8); vmScene.add(vmFlash);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  const a = w / h;
  camera.aspect = a; vmCam.aspect = a;
  camera.fov = a < 1 ? 78 : 68;
  vmCam.fov = a < 1 ? 66 : 58;
  camera.updateProjectionMatrix(); vmCam.updateProjectionMatrix();
  layoutViewmodel();
  $('rotateTip').classList.toggle('hidden', !(isTouch && a < 1));
}
window.addEventListener('resize', resize);
if (inTG) { try { tg.onEvent('viewportChanged', resize); } catch (e) {} }

// ---------- sky ----------
const skyMat = new THREE.ShaderMaterial({
  uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() } },
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.05,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, pow(h,0.7)),1.0); }',
  side: THREE.BackSide, depthWrite: false, fog: false,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), skyMat);
sky.renderOrder = -10; scene.add(sky);
let mountains = null;
function makeMountains(color, horizon) {
  if (mountains) { scene.remove(mountains); mountains.geometry.dispose(); }
  const pos = []; const N = 90, R = 330; const rng = mulberry32(99);
  let prev = 20;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    const h0 = prev, h1 = 14 + rng() * 46; prev = h1;
    const p = (a, h) => [Math.cos(a) * R, h, Math.sin(a) * R];
    pos.push(...p(a0, -5), ...p(a1, -5), ...p(a1, h1), ...p(a0, -5), ...p(a1, h1), ...p(a0, h0));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const c = new THREE.Color(color).lerp(new THREE.Color(horizon), 0.35);
  mountains = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, fog: false, side: THREE.DoubleSide }));
  mountains.renderOrder = -9; scene.add(mountains);
}

// ---------- assets ----------
const loader = new GLTFLoader();
const A = {};                 // name -> gltf scene
const STATIC = {};            // name -> merged {geo, mat, box}
const COMMON = ['Shotgun', 'FP_Arms', 'Thug', 'Punk', 'Gunman', 'Brute', 'Boss', 'Prop_Barricade', 'Prop_ExitDoor', 'Pick_Medkit', 'Pick_Cash',
  'Prop_Lamp', 'Prop_Hydrant', 'Prop_TrashCan', 'Prop_Dumpster', 'Prop_Jersey', 'Prop_Crates', 'Prop_Drum', 'Prop_Car', 'Prop_WoodFence', 'Prop_Tree', 'Gnd_Street'];
function worldAssets(wi) {
  const W = WORLDS[wi];
  return [...new Set([W.ground, ...W.buildings, ...W.side, ...W.cover])];
}
async function loadAssets(names, onProgress) {
  const need = names.filter((n) => !A[n]);
  let done = 0;
  await Promise.all(need.map((n) => loader.loadAsync('assets/' + n + '.glb').then((g) => {
    A[n] = g.scene; done++; onProgress && onProgress(done / need.length);
  })));
}
function firstMap(root) { let m = null; root.traverse((o) => { if (!m && o.isMesh && o.material && o.material.map) m = o.material.map; }); return m; }
function lambertFrom(root, night, glow = 0.28) {
  const map = firstMap(root);
  if (map) { map.anisotropy = 4; map.colorSpace = THREE.SRGBColorSpace; }
  const m = new THREE.MeshLambertMaterial({ map });
  if (night) { m.emissive = new THREE.Color(0xffffff); m.emissiveMap = map; m.emissiveIntensity = glow; }
  return m;
}
function prepStatic(name, night) {
  const key = name + (night ? '_n' : '');
  if (STATIC[key]) return STATIC[key];
  const sc = A[name]; sc.updateMatrixWorld(true);
  const geos = [];
  sc.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    geos.push(g);
  });
  const geo = mergeGeometries(geos, false); geo.computeBoundingBox(); geo.computeBoundingSphere();
  const glow = name.startsWith('Prop_Lamp') || name === 'Prop_ExitDoor' ? 0.55 : name.startsWith('Bld') ? 0.22 : 0.12;
  const mat = lambertFrom(sc, night || name === 'Prop_ExitDoor', night ? glow : 0.35);
  STATIC[key] = { geo, mat, box: geo.boundingBox.clone() };
  return STATIC[key];
}

// ---------- instanced static batches ----------
const dummy = new THREE.Object3D();
const _col = new THREE.Color();
class Pool {
  constructor(n, geo, mat) {
    this.n = n; this.items = []; this.cursor = 0;
    this.mesh = new THREE.InstancedMesh(geo, mat, n); this.mesh.frustumCulled = false;
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < n; i++) { this.items.push({ on: false }); this.mesh.setColorAt(i, white); }
    scene.add(this.mesh);
  }
  get() {
    for (let k = 0; k < this.n; k++) {
      const i = (this.cursor + k) % this.n;
      if (!this.items[i].on) { this.cursor = (i + 1) % this.n; const it = this.items[i]; it.on = true; it.idx = i; return it; }
    }
    const it = this.items[this.cursor]; it.idx = this.cursor; this.cursor = (this.cursor + 1) % this.n; it.on = true; return it;
  }
  setColor(it, c) { this.mesh.setColorAt(it.idx, _col.set(c)); this.mesh.instanceColor.needsUpdate = true; }
  clear() { for (const it of this.items) it.on = false; }
  sync(fn) {
    for (let i = 0; i < this.n; i++) {
      const it = this.items[i];
      if (it.on) fn(it, dummy); else { dummy.position.set(0, -100, 0); dummy.scale.setScalar(0.0001); dummy.rotation.set(0, 0, 0); }
      dummy.updateMatrix(); this.mesh.setMatrixAt(i, dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const particles = new Pool(500, boxGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true }));
const tracers = new Pool(60, boxGeo, new THREE.MeshBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.85, fog: false }));
const eBullets = new Pool(80, boxGeo, new THREE.MeshBasicMaterial({ color: 0xffd060, fog: false }));
function burst(x, y, z, color, n = 10, speed = 3, size = 0.06, life = 0.5, up = 2, g = 9.8) {
  for (let i = 0; i < n; i++) {
    const p = particles.get();
    p.x = x; p.y = y; p.z = z;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.9);
    p.vx = Math.cos(a) * s; p.vz = Math.sin(a) * s; p.vy = up * (0.3 + Math.random());
    p.life = p.max = life * (0.6 + Math.random() * 0.6); p.s = size * (0.6 + Math.random() * 0.8);
    p.rx = Math.random() * 6; p.ry = Math.random() * 6; p.g = g;
    particles.setColor(p, color);
  }
}
function tracer(x1, y1, z1, x2, y2, z2) {
  const t = tracers.get(); t.a = [x1, y1, z1]; t.b = [x2, y2, z2]; t.life = 0.05;
}

// ---------- level ----------
let level = null;
const BUILD_FRONT = 9.3, STREET_HALF = 8.55;
function groundY(x) { return level && level.W.street && Math.abs(x) > 4.7 ? 0.14 : 0; }

function buildLevel(idx) {
  if (level) { scene.remove(level.group); }
  const wi = Math.floor(idx / 5), li = idx % 5, W = WORLDS[wi];
  const rng = mulberry32(4242 + idx * 7919);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const L = 108 + li * 10;
  const g = new THREE.Group(); scene.add(g);
  const night = W.night;
  // atmosphere
  skyMat.uniforms.top.value.set(W.sky[0]); skyMat.uniforms.bottom.value.set(W.sky[1]);
  scene.fog.color.set(W.fog); scene.fog.near = night ? 12 : 22; scene.fog.far = W.fogFar;
  hemi.color.set(W.hemi[0]); hemi.groundColor.set(W.hemi[1]); hemi.intensity = W.hemiI;
  sun.color.set(W.sun); sun.intensity = W.sunI;
  vmHemi.color.set(W.hemi[0]); vmHemi.groundColor.set(W.hemi[1]); vmHemi.intensity = W.hemiI * 0.95; vmSun.color.set(W.sun); vmSun.intensity = W.sunI * 0.8;
  makeMountains(W.mount, W.sky[1]);

  const batches = {};
  const obstacles = [];
  const place = (name, x, z, ry = 0, collide = false, shrink = 0) => {
    const S = prepStatic(name, night);
    (batches[name] = batches[name] || []).push({ x, z, ry, y: name.startsWith('Gnd') ? -0.1 : (name.startsWith('Bld') ? 0 : groundYAt(x)) });
    if (collide) {
      const b = S.box, c = Math.cos(ry), s = Math.sin(ry);
      let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      for (const px of [b.min.x, b.max.x]) for (const pz of [b.min.z, b.max.z]) {
        const wx = x + px * c + pz * s, wz = z - px * s + pz * c;
        minX = Math.min(minX, wx); maxX = Math.max(maxX, wx); minZ = Math.min(minZ, wz); maxZ = Math.max(maxZ, wz);
      }
      obstacles.push({ minX: minX + shrink, maxX: maxX - shrink, minZ: minZ + shrink, maxZ: maxZ - shrink, h: b.max.y });
    }
  };
  const groundYAt = (x) => (W.street && Math.abs(x) > 4.7 ? 0.14 : 0);

  // ground
  for (let z = 24; z > -(L + 40); z -= 12) place(W.ground, 0, z, 0);
  // side ground beyond buildings (so gaps don't show void)
  const gm = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: new THREE.Color(W.hemi[1]).multiplyScalar(0.9) }));
  gm.rotation.x = -Math.PI / 2; gm.position.y = -0.12; g.add(gm);

  // buildings along both sides
  for (const side of [-1, 1]) {
    let z = 16;
    while (z > -(L + 26)) {
      const name = pick(W.buildings);
      const S = prepStatic(name, night);
      const w = S.box.max.x - S.box.min.x, d = S.box.max.z - S.box.min.z;
      const ry = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      const zc = z - w / 2;
      place(name, side * BUILD_FRONT, zc, ry);
      // fence in the gap
      const gap = 0.6 + rng() * 2.2;
      if (rng() < 0.6) place('Prop_WoodFence', side * (BUILD_FRONT + 0.6), z - w - gap / 2, ry);
      z -= w + gap;
    }
  }
  // closing buildings at both ends
  const endZ = -(L + 16);
  for (const x of [-10, 0, 10]) place(pick(W.buildings), x, endZ, 0);
  for (const x of [-10, 0, 10]) place(pick(W.buildings), x, 22, Math.PI);
  place('Prop_ExitDoor', 0, endZ + 0.25, 0);

  // sidewalk props
  for (const side of [-1, 1]) {
    for (let z = 8; z > -(L + 8); z -= 7 + rng() * 6) {
      const name = pick(W.side);
      if (name === 'Prop_Lamp') place(name, side * 7.9, z, side < 0 ? Math.PI / 2 : -Math.PI / 2, true, 0);
      else if (name === 'Prop_Tree') place(name, side * (6.8 + rng()), z, rng() * 6, true, 0.25);
      else if (name === 'Prop_Picket' || name === 'Prop_WoodFence') place(name, side * 8.9, z, side < 0 ? Math.PI / 2 : -Math.PI / 2, false);
      else if (name === 'Prop_Dumpster') place(name, side * 7.8, z, side < 0 ? Math.PI / 2 : -Math.PI / 2, true);
      else place(name, side * (6.2 + rng() * 2), z, rng() * 6, true);
    }
  }
  // zones
  const zoneLen = (L - 16) / 5;
  const zones = [];
  for (let i = 0; i < 5; i++) {
    const start = -8 - i * zoneLen, end = start - zoneLen;
    // cover inside the zone
    const nCover = 3 + Math.floor(rng() * 3) + Math.floor(li / 2);
    for (let k = 0; k < nCover; k++) {
      const name = pick(W.cover);
      const zz = start - 4 - rng() * (zoneLen - 8);
      let x = (rng() * 2 - 1) * 6.0;
      if (name === 'Prop_Car') { x = (rng() < 0.5 ? -1 : 1) * (2.4 + rng() * 1.2); place(name, x, zz, rng() < 0.5 ? 0 : Math.PI, true, 0.05); }
      else if (name === 'Prop_Container') place(name, x * 0.6, zz, rng() < 0.5 ? 0 : Math.PI / 2, true);
      else if (name === 'Prop_Jersey') place(name, x, zz, rng() < 0.7 ? 0 : Math.PI / 2, true);
      else place(name, x, zz, rng() * 6, true);
    }
    // barricade line (hidden until the wave triggers)
    const bar = new THREE.Group();
    const BS = prepStatic('Prop_Barricade', night);
    for (let k = 0; k < 6; k++) { const m = new THREE.Mesh(BS.geo, BS.mat); m.position.set(-7 + k * 2.8, 0, 0); bar.add(m); }
    bar.position.set(0, -1.6, end); bar.visible = false; g.add(bar);
    zones.push({ i, start, end, trigger: start - 1, state: 'idle', bar, queue: [], spawnT: 0, alive: 0, rise: 0 });
  }
  // remove obstacles that sit on barricade lines / spawn
  const clean = obstacles.filter((o) => !zones.some((zn) => o.minZ < zn.end + 2.2 && o.maxZ > zn.end - 2.2) && o.minZ < 4);

  // build instanced meshes
  for (const name in batches) {
    const S = prepStatic(name, night), arr = batches[name];
    const im = new THREE.InstancedMesh(S.geo, S.mat, arr.length);
    arr.forEach((p, i) => { dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.ry, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
    g.add(im);
  }
  level = { idx, wi, li, W, L, group: g, obstacles: clean, zones, exitZ: endZ + 0.6, exitOn: false };
}

// ---------- collision ----------
function pushOutBoxes(ent, r) {
  for (const o of level.obstacles) {
    const cx = clamp(ent.x, o.minX, o.maxX), cz = clamp(ent.z, o.minZ, o.maxZ);
    const dx = ent.x - cx, dz = ent.z - cz, d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-6) { const d = Math.sqrt(d2); ent.x = cx + dx / d * r; ent.z = cz + dz / d * r; }
      else {
        const l = ent.x - o.minX, rr = o.maxX - ent.x, f = ent.z - o.minZ, b = o.maxZ - ent.z, m = Math.min(l, rr, f, b);
        if (m === l) ent.x = o.minX - r; else if (m === rr) ent.x = o.maxX + r; else if (m === f) ent.z = o.minZ - r; else ent.z = o.maxZ + r;
      }
    }
  }
}
function rayBox(ox, oy, oz, dx, dy, dz, o, maxT) {
  let tmin = 0, tmax = maxT;
  const ax = [[ox, dx, o.minX, o.maxX], [oy, dy, 0, o.h], [oz, dz, o.minZ, o.maxZ]];
  for (const [p, d, mn, mx] of ax) {
    if (Math.abs(d) < 1e-8) { if (p < mn || p > mx) return -1; continue; }
    let t1 = (mn - p) / d, t2 = (mx - p) / d; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) return -1;
  }
  return tmin;
}
function rayWorld(ox, oy, oz, dx, dy, dz, maxT) {
  let best = maxT;
  for (const o of level.obstacles) { const t = rayBox(ox, oy, oz, dx, dy, dz, o, best); if (t >= 0 && t < best) best = t; }
  if (dy < -1e-4) { const tg = (groundY(ox) - oy) / dy; if (tg > 0 && tg < best) best = tg; }
  // building walls
  if (Math.abs(dx) > 1e-4) { const tw = ((dx > 0 ? BUILD_FRONT : -BUILD_FRONT) - ox) / dx; if (tw > 0 && tw < best) best = tw; }
  return best;
}
function segBlocked(x1, y1, z1, x2, y2, z2) {
  const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1, L = Math.hypot(dx, dy, dz);
  return rayWorld(x1, y1, z1, dx / L, dy / L, dz / L, L) < L - 0.3;
}

// ---------- player & viewmodel ----------
const player = { x: 0, z: 4, y: 0, yaw: 0, pitch: 0, hp: 100, maxHp: 100, dead: false, inv: 0, mag: MAG, gun: 'ready', gunT: 0, reloadQ: false, bob: 0, kick: 0, vx: 0, vz: 0, shake: 0 };
const EYE = 1.65;
const vm = { root: new THREE.Group(), gun: new THREE.Group(), pump: new THREE.Group(), flash: null, base: new THREE.Vector3(0.17, -0.31, -0.22) };
vmScene.add(vm.root); vm.root.add(vm.gun);
function buildViewmodel() {
  const sg = A.Shotgun.clone(true), arms = A.FP_Arms.clone(true);
  const mGun = lambertFrom(A.Shotgun), mArm = lambertFrom(A.FP_Arms);
  const parts = [];
  sg.traverse((o) => { if (o.isMesh) { o.material = mGun; parts.push(o); } });
  arms.traverse((o) => { if (o.isMesh) { o.material = mArm; parts.push(o); } });
  for (const o of parts) {
    o.updateMatrixWorld(true);
    const m = new THREE.Mesh(o.geometry, o.material); o.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    m.frustumCulled = false;
    if (o.name.includes('Pump') || o.name.includes('ArmLeft')) vm.pump.add(m); else vm.gun.add(m);
  }
  vm.gun.add(vm.pump);
  // muzzle flash: two crossed additive quads
  const fm = new THREE.MeshBasicMaterial({ color: 0xffd080, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const fg = new THREE.PlaneGeometry(0.22, 0.22);
  vm.flash = new THREE.Group();
  for (let i = 0; i < 3; i++) { const q = new THREE.Mesh(fg, fm); q.rotation.z = i * 1.05; vm.flash.add(q); }
  const q2 = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.42), fm); q2.rotation.x = Math.PI / 2; vm.flash.add(q2);
  vm.flash.position.set(0, 0.132, -0.72); vm.flashMat = fm; vm.gun.add(vm.flash);
  layoutViewmodel();
}
function layoutViewmodel() {
  const a = window.innerWidth / Math.max(1, window.innerHeight);
  const t = clamp((a - 0.5) / 1.1, 0, 1);
  vm.base.set(lerp(0.07, 0.15, t), lerp(-0.25, -0.285, t), lerp(-0.3, -0.25, t));
  vm.root.rotation.x = 0.1;
}

// ---------- enemies ----------
let enemies = [];
let pickups = [];
let bossRef = null;
function enemyMaterial(name) { return lambertFrom(A[name], level && level.W.night, 0.15); }
function spawnEnemy(type, x, z, zone) {
  const d = ETYPES[type], tier = level.idx;
  const root = A[d.model].clone(true);
  const mat = enemyMaterial(d.model);
  const P = {};
  root.traverse((o) => {
    if (o.isMesh) { o.material = mat; o.frustumCulled = true; }
    const k = o.name.split('_').slice(1).join('_'); if (k) P[k] = o;
  });
  const wrap = new THREE.Group(); wrap.add(root); wrap.rotation.order = 'YXZ'; wrap.scale.setScalar(d.scale);
  // blob shadow
  const sh = new THREE.Mesh(shadowGeo, shadowMat); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02; sh.scale.setScalar(d.r * 2.4); wrap.add(sh);
  scene.add(wrap);
  const e = {
    type, d, x, z, wrap, P, mat, r: d.r * (d.scale > 1 ? 1.1 : 1),
    hp: d.hp * (1 + tier * 0.2), maxHp: d.hp * (1 + tier * 0.2), dmg: d.dmg * (1 + tier * 0.09),
    speed: d.speed * (1 + Math.min(tier, 20) * 0.01) * rand(0.92, 1.08),
    atkCd: rand(0.4, 1.2), shootCd: rand(1.0, 2.2), wind: 0, atk: 0, burstLeft: 0, burstT: 0, walk: rand(0, 6), flinch: 0, flash: 0,
    rise: 0.6, zone, strafe: Math.random() < 0.5 ? 1 : -1, stuck: 0, lx: x, lz: z, dead: false, deadT: 0, kbx: 0, kbz: 0, summonCd: 8, yaw: 0,
  };
  e.wrap.position.set(x, groundY(x) - 2, z);
  enemies.push(e);
  if (zone) zone.alive++;
  burst(x, 0.2, z, 0x6a5a48, 12, 2.5, 0.08, 0.6, 2);
  if (type === 'boss') { bossRef = e; $('bossname').textContent = level.W.bossName; $('bossbar').classList.remove('hidden'); }
  return e;
}
const shadowGeo = new THREE.CircleGeometry(0.5, 16);
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });
function removeEnemy(e) { scene.remove(e.wrap); e.mat.dispose(); }
function killEnemy(e, kx, kz) {
  e.dead = true; e.deadT = 0; e.kbx = kx * 4; e.kbz = kz * 4;
  if (e.zone) e.zone.alive--;
  run.kills++;
  SFX.kill(); haptic('light', 80);
  const coins = Math.round(e.d.coin * (1 + level.wi * 0.5));
  spawnPickup('cash', e.x, e.z, coins);
  if (Math.random() < (e.type === 'boss' ? 1 : e.type === 'brute' ? 0.5 : 0.1)) spawnPickup('medkit', e.x + rand(-0.6, 0.6), e.z + rand(-0.6, 0.6), 35);
  if (e === bossRef) { bossRef = null; $('bossbar').classList.add('hidden'); shake(1.2); }
  showHit(true);
}
function waveList(idx, waveI) {
  const wi = Math.floor(idx / 5), li = idx % 5;
  const n = Math.round(3 + waveI * 1.2 + li * 0.7 + wi * 1.4);
  const w = { grunt: 5, runner: idx >= 1 ? 3 + wi : 0, shooter: idx >= 2 ? 2 + wi : 0, brute: (idx >= 3 && waveI >= 2) || wi >= 1 ? 1 + wi * 0.5 : 0 };
  const tot = Object.values(w).reduce((a, b) => a + b, 0);
  const list = [];
  for (let i = 0; i < n; i++) { let r = Math.random() * tot; for (const k in w) { r -= w[k]; if (r <= 0) { list.push(k); break; } } }
  if (li === 4 && waveI === 4) { list.length = Math.min(list.length, 2 + wi); list.unshift('boss'); }
  const batches = []; const nb = waveI >= 3 ? 3 : 2; const per = Math.ceil(list.length / nb);
  for (let i = 0; i < list.length; i += per) batches.push(list.slice(i, i + per));
  return batches;
}
function spawnPos(zone, behindOk) {
  for (let t = 0; t < 40; t++) {
    let z;
    const aheadMin = zone.end + 1.5, aheadMax = Math.min(player.z - 12, zone.start - 2);
    if (behindOk && Math.random() < 0.25) z = player.z + rand(10, 16);
    else if (aheadMax > aheadMin) z = rand(aheadMin, aheadMax);
    else z = rand(zone.end + 1.5, zone.end + 5);
    const x = Math.random() < 0.5 ? (Math.random() < 0.5 ? -1 : 1) * rand(6.8, 8.2) : rand(-6, 6);
    if (Math.hypot(x - player.x, z - player.z) < 9) continue;
    if (level.obstacles.some((o) => x > o.minX - 0.6 && x < o.maxX + 0.6 && z > o.minZ - 0.6 && z < o.maxZ + 0.6)) continue;
    if (z > 14) continue;
    return [x, z];
  }
  return [rand(-4, 4), zone.end + 3];
}

// ---------- pickups ----------
function spawnPickup(type, x, z, val) {
  const name = type === 'cash' ? 'Pick_Cash' : 'Pick_Medkit';
  const S = prepStatic(name, false);
  const m = new THREE.Mesh(S.geo, S.mat); m.scale.setScalar(type === 'cash' ? 1.6 : 1.3);
  const a = Math.random() * Math.PI * 2, s = rand(1, 2.5);
  const p = { type, x, z, y: 0.9, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: rand(2.5, 4), val, mesh: m, t: 0 };
  m.position.set(x, 0.9, z); scene.add(m); pickups.push(p);
}

// ---------- state ----------
let state = 'boot';
let run = { coins: 0, kills: 0, time: 0, shots: 0, hits: 0 };
let msgTimer = 0;
let currentIdx = 0;
function shake(v) { player.shake = Math.max(player.shake, v); }

// ---------- input ----------
const keys = {};
const input = { x: 0, z: 0, fire: false, sprint: false };
let joy = { id: null, ox: 0, oy: 0, dx: 0, dy: 0 };
let look = { id: null, lx: 0, ly: 0 };
const JOY_R = 55;
let pointerLocked = false;
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'KeyR' && state === 'playing') startReload();
  if (e.code === 'Space' && state === 'playing') { input.fire = true; e.preventDefault(); }
  if ((e.code === 'Escape' || e.code === 'KeyP') && state === 'paused') resumeGame();
  else if ((e.code === 'KeyP' || e.code === 'Escape') && state === 'playing') pauseGame();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'Space') input.fire = false; });
let hadLock = false;
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (pointerLocked) hadLock = true;
  else if (hadLock && state === 'playing') { hadLock = false; pauseGame(); }
});
document.addEventListener('pointerlockerror', () => { noLock = true; });
function tryLock() {
  if (noLock || pointerLocked || !canvas.requestPointerLock) return;
  try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { noLock = true; }); } catch (e) { noLock = true; }
}
let mouseDrag = false;
canvas.addEventListener('mousedown', (e) => {
  audioUnlock();
  if (state !== 'playing') return;
  usedTouch = false;
  if (!pointerLocked && !noLock) { tryLock(); setTimeout(() => { if (!pointerLocked) noLock = true; }, 600); }
  if (e.button === 0) input.fire = pointerLocked || noLock;
  mouseDrag = true;
});
window.addEventListener('mouseup', (e) => { if (e.button === 0) input.fire = false; mouseDrag = false; });
window.addEventListener('mousemove', (e) => {
  if (state !== 'playing') return;
  if (!pointerLocked && !(noLock && mouseDrag)) return;
  player.yaw -= e.movementX * 0.0022 * save.sens; player.pitch -= e.movementY * 0.0022 * save.sens;
  player.pitch = clamp(player.pitch, -1.35, 1.35);
});
window.addEventListener('pointerdown', (e) => {
  audioUnlock();
  if (state !== 'playing' || e.pointerType === 'mouse') return;
  if (!usedTouch) { usedTouch = true; document.body.classList.add('touch'); }
  if (e.target.closest && e.target.closest('button')) return;
  if (e.clientX < window.innerWidth * 0.42) {
    if (joy.id !== null) return;
    joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.dx = joy.dy = 0;
    const b = $('joyBase'); b.style.display = 'block'; b.style.left = e.clientX + 'px'; b.style.top = e.clientY + 'px';
    $('joyKnob').style.transform = 'translate(0px,0px)';
  } else if (look.id === null) { look.id = e.pointerId; look.lx = e.clientX; look.ly = e.clientY; }
});
window.addEventListener('pointermove', (e) => {
  if (e.pointerId === joy.id) {
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy; const d = Math.hypot(dx, dy);
    if (d > JOY_R) { dx = dx / d * JOY_R; dy = dy / d * JOY_R; }
    joy.dx = dx / JOY_R; joy.dy = dy / JOY_R; $('joyKnob').style.transform = `translate(${dx}px,${dy}px)`;
  } else if (e.pointerId === look.id && state === 'playing') {
    const k = 0.0058 * save.sens;
    player.yaw -= (e.clientX - look.lx) * k; player.pitch -= (e.clientY - look.ly) * k * 0.85;
    player.pitch = clamp(player.pitch, -1.25, 1.25);
    look.lx = e.clientX; look.ly = e.clientY;
  }
});
function endPointer(e) {
  if (e.pointerId === joy.id) { joy.id = null; joy.dx = joy.dy = 0; $('joyBase').style.display = 'none'; }
  if (e.pointerId === look.id) look.id = null;
}
window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', endPointer);
const fireBtn = $('fireBtn');
fireBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); audioUnlock(); input.fire = true; fireBtn.setPointerCapture && fireBtn.setPointerCapture(e.pointerId); look.id = e.pointerId; look.lx = e.clientX; look.ly = e.clientY; });
fireBtn.addEventListener('pointerup', (e) => { input.fire = false; if (look.id === e.pointerId) look.id = null; });
fireBtn.addEventListener('pointercancel', () => { input.fire = false; });
$('reloadBtn').addEventListener('pointerdown', (e) => { e.stopPropagation(); startReload(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing') pauseGame(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());
function readInput() {
  let x = 0, z = 0;
  if (keys.KeyW) z -= 1;
  if (keys.KeyS) z += 1;
  if (keys.KeyA) x -= 1;
  if (keys.KeyD) x += 1;
  x += joy.dx; z += joy.dy;
  const l = Math.hypot(x, z);
  if (l > 1) { x /= l; z /= l; }
  if (l < 0.1) { x = 0; z = 0; }
  input.x = x; input.z = z; input.sprint = !!(keys.ShiftLeft || keys.ShiftRight) || Math.hypot(joy.dx, joy.dy) > 0.95;
}

// ---------- shooting ----------
const _dir = new THREE.Vector3(), _o = new THREE.Vector3();
function aimRay() {
  camera.getWorldDirection(_dir);
  return { ox: camera.position.x, oy: camera.position.y, oz: camera.position.z, dx: _dir.x, dy: _dir.y, dz: _dir.z };
}
function rayEnemy(ox, oy, oz, dx, dy, dz, maxT) {
  // vertical capsule per enemy
  let best = null, bt = maxT;
  for (const e of enemies) {
    if (e.dead || e.rise > 0.2) continue;
    const s = e.d.scale, r = e.r * 0.85, y0 = groundY(e.x) + 0.25 * s, y1 = groundY(e.x) + 1.72 * s;
    // closest approach in XZ
    const px = ox - e.x, pz = oz - e.z;
    const a = dx * dx + dz * dz, b = 2 * (px * dx + pz * dz), c = px * px + pz * pz - r * r;
    const disc = b * b - 4 * a * c; if (disc < 0 || a < 1e-8) continue;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t < 0 || t > bt) continue;
    const y = oy + dy * t;
    if (y < y0 || y > y1 + 0.12 * s) continue;
    bt = t; best = { e, t, head: y > groundY(e.x) + 1.52 * s };
  }
  return best;
}
function fireShotgun() {
  player.gun = 'fire'; player.gunT = 0; player.mag--; run.shots++;
  SFX.shotgun(); haptic('medium'); shake(0.18); player.kick = 1;
  vm.flashMat.opacity = 1; vm.flash.rotation.z = Math.random() * 3; flash.intensity = 3.5; vmFlash.intensity = 3;
  const R = aimRay();
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  const dmgMap = new Map();
  const muzzle = new THREE.Vector3(0.12, -0.12, -0.6).applyQuaternion(camera.quaternion).add(camera.position);
  for (let i = 0; i < PELLETS; i++) {
    const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * SPREAD;
    let dx = R.dx + (right.x * Math.cos(a) + up.x * Math.sin(a)) * rr, dy = R.dy + (right.y * Math.cos(a) + up.y * Math.sin(a)) * rr, dz = R.dz + (right.z * Math.cos(a) + up.z * Math.sin(a)) * rr;
    const L = Math.hypot(dx, dy, dz); dx /= L; dy /= L; dz /= L;
    const wt = rayWorld(R.ox, R.oy, R.oz, dx, dy, dz, 60);
    const hit = rayEnemy(R.ox, R.oy, R.oz, dx, dy, dz, wt);
    const t = hit ? hit.t : wt;
    const hx = R.ox + dx * t, hy = R.oy + dy * t, hz = R.oz + dz * t;
    if (i < 4) tracer(muzzle.x, muzzle.y, muzzle.z, hx, hy, hz);
    if (hit) {
      const fall = clamp(1.15 - t / 28, 0.35, 1);
      const dmg = statPellet() * fall * (hit.head ? 1.8 : 1);
      const cur = dmgMap.get(hit.e) || { dmg: 0, x: hx, y: hy, z: hz, dx, dz };
      cur.dmg += dmg; dmgMap.set(hit.e, cur);
      burst(hx, hy, hz, 0x8a0e0a, 3, 1.6, 0.05, 0.45, 1.2);
    } else if (t < 60) {
      burst(hx, hy, hz, level.W.street ? 0x9a948a : 0xa08460, 3, 1.4, 0.04, 0.4, 1.5);
      if (Math.random() < 0.35) burst(hx, hy, hz, 0xffd27a, 2, 3, 0.025, 0.15, 1);
    }
  }
  if (dmgMap.size) { run.hits++; showHit(false); SFX.hit(); }
  for (const [e, h] of dmgMap) {
    e.hp -= h.dmg; e.flash = 0.07; e.flinch = Math.min(1, e.flinch + 0.6);
    const kb = e.type === 'boss' || e.type === 'brute' ? 0.6 : 2.2;
    e.kbx += h.dx * kb * (h.dmg / 30); e.kbz += h.dz * kb * (h.dmg / 30);
    burst(h.x, h.y, h.z, 0x7a0a08, 8, 2.4, 0.06, 0.6, 1.8);
    if (e.hp <= 0 && !e.dead) killEnemy(e, h.dx, h.dz);
  }
}
function startReload() {
  if (player.dead || player.mag >= MAG) return;
  if (player.gun === 'ready') { player.gun = 'reload'; player.gunT = 0; }
  else player.reloadQ = true;
}
let hitT = 0;
function showHit(kill) { const h = $('hitmark'); h.classList.toggle('kill', kill); h.style.opacity = 1; hitT = kill ? 0.3 : 0.15; }

// ---------- UI ----------
function showScreen(id) {
  for (const s of ['scrTitle', 'scrLevels', 'scrUpgrades', 'scrPause', 'scrWin', 'scrDead']) $(s).classList.toggle('hidden', s !== id);
}
function showMsg(html, time = 1.6) { const m = $('msg'); m.innerHTML = html; m.classList.add('show'); msgTimer = time; }
function hexCss(c) { return '#' + c.toString(16).padStart(6, '0'); }
function refreshTitle() {
  $('titleCoins').textContent = save.coins;
  $('btnSound').textContent = 'SOUND: ' + (save.sound ? 'ON' : 'OFF');
  const next = Math.min(save.unlocked, TOTAL_LEVELS - 1);
  $('btnPlay').textContent = save.unlocked === 0 ? 'PLAY' : `PLAY ${Math.floor(next / 5) + 1}-${(next % 5) + 1}`;
}
let menuT = 0;
async function goTitle() {
  state = 'menu'; if (document.pointerLockElement) document.exitPointerLock();
  $('hud').classList.add('hidden');
  clearEntities();
  const prev = Math.min(save.unlocked, TOTAL_LEVELS - 1);
  const wi = Math.floor(prev / 5);
  if (!level || level.wi !== wi) { await ensureWorld(wi); buildLevel(wi * 5); }
  refreshTitle(); showScreen('scrTitle'); setBack(null);
}
async function ensureWorld(wi) {
  const need = worldAssets(wi).filter((n) => !A[n]);
  if (!need.length) return;
  const L = $('loading'); L.classList.remove('hidden'); $('ltext').textContent = 'LOADING ' + WORLDS[wi].name.toUpperCase() + '…';
  await loadAssets(need, (f) => { $('lfill').style.width = (f * 100).toFixed(0) + '%'; });
  L.classList.add('hidden');
}
function renderLevels(from) {
  const wl = $('worldList'); wl.innerHTML = '';
  WORLDS.forEach((W, wi) => {
    const div = document.createElement('div');
    const locked = save.unlocked < wi * 5;
    div.className = 'world' + (locked ? ' locked' : '');
    div.innerHTML = `<div class="wname">${wi + 1}. ${W.name.toUpperCase()}<span>${Math.max(0, Math.min(5, save.unlocked - wi * 5))}/5</span></div><div class="lvls"></div>`;
    const lv = div.querySelector('.lvls');
    for (let li = 0; li < 5; li++) {
      const idx = wi * 5 + li, b = document.createElement('button');
      b.className = 'lvl' + (idx < save.unlocked ? ' done' : '') + (li === 4 ? ' boss' : '');
      b.textContent = li === 4 ? 'B' : li + 1; b.disabled = idx > save.unlocked;
      b.onclick = () => startLevel(idx);
      lv.appendChild(b);
    }
    wl.appendChild(div);
  });
  showScreen('scrLevels'); setBack(from); $('btnLevelsBack').onclick = from;
}
function renderUpgrades(from) {
  $('upCoins').textContent = save.coins;
  const ul = $('upList'); ul.innerHTML = '';
  for (const k in UPG) {
    const u = UPG[k], lvl = save.up[k], maxed = lvl >= u.max, cost = upCost(k);
    const row = document.createElement('div'); row.className = 'up';
    row.innerHTML = `<div class="info"><div class="nm">${u.name}</div><div class="ds">${u.desc}</div><div class="pips">${Array.from({ length: u.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div></div>`;
    const b = document.createElement('button'); b.className = 'btn';
    b.textContent = maxed ? 'MAX' : '$' + cost; b.disabled = maxed || save.coins < cost;
    b.onclick = () => { if (save.coins < cost || maxed) return; save.coins -= cost; save.up[k]++; persist(); haptic('success'); SFX.coin(); renderUpgrades(from); };
    row.appendChild(b); ul.appendChild(row);
  }
  showScreen('scrUpgrades'); setBack(from); $('btnUpBack').onclick = from;
}

// ---------- game flow ----------
function clearEntities() {
  enemies.forEach(removeEnemy); enemies = [];
  pickups.forEach((p) => scene.remove(p.mesh)); pickups = [];
  particles.clear(); tracers.clear(); eBullets.clear();
  bossRef = null; $('bossbar').classList.add('hidden');
}
async function startLevel(idx) {
  audioUnlock();
  currentIdx = idx;
  clearEntities();
  showScreen(null);
  await ensureWorld(Math.floor(idx / 5));
  buildLevel(idx);
  Object.assign(player, { x: 0, z: 6, yaw: 0, pitch: 0, maxHp: statHp(), dead: false, inv: 0, mag: MAG, gun: 'ready', gunT: 0, reloadQ: false, kick: 0, shake: 0, vx: 0, vz: 0 });
  player.hp = player.maxHp;
  run = { coins: 0, kills: 0, time: 0, shots: 0, hits: 0 };
  $('hud').classList.remove('hidden');
  state = 'playing'; setBack(pauseGame);
  input.fire = false;
  if (!usedTouch) tryLock();
  $('hint').textContent = usedTouch ? 'Left: move · Right: look · FIRE button (auto-fires on targets)' : 'Click to grab the mouse · WASD move · Mouse aim · Click/Space fire · R reload · Arrows/Q/E also turn';
  $('hint').style.opacity = 0.9;
  showMsg(`${level.W.name.toUpperCase()}<small>WORLD ${level.wi + 1} · LEVEL ${level.li + 1}${level.li === 4 ? ' · BOSS' : ''}</small>`, 2.2);
  lastHud = {}; updateHud(true);
}
function pauseGame() {
  if (state !== 'playing') return;
  state = 'paused'; showScreen('scrPause'); setBack(resumeGame);
  joy.id = null; joy.dx = joy.dy = 0; look.id = null; input.fire = false; $('joyBase').style.display = 'none';
}
function resumeGame() {
  if (state !== 'paused') return;
  state = 'playing'; showScreen(null); setBack(pauseGame);
  if (!usedTouch) tryLock();
}
function levelComplete() {
  state = 'complete'; if (document.pointerLockElement) document.exitPointerLock();
  const bonus = 25 + level.idx * 8;
  save.coins += run.coins + bonus;
  save.unlocked = Math.max(save.unlocked, Math.min(level.idx + 1, TOTAL_LEVELS));
  persist(); SFX.clear(); haptic('success');
  const last = level.idx >= TOTAL_LEVELS - 1;
  const acc = run.shots ? Math.round(run.hits / run.shots * 100) : 0;
  $('winStats').innerHTML = `Kills <b>${run.kills}</b><br>Time <b>${fmtTime(run.time)}</b><br>Accuracy <b>${acc}%</b><br>Cash picked up <b>$${run.coins}</b><br>Clear bonus <b>+$${bonus}</b>` + (last ? '<br><span style="color:#8fe07a">You cleaned up the whole town!</span>' : '');
  $('btnNext').textContent = last ? 'PLAY AGAIN' : (level.li === 4 ? 'NEXT WORLD' : 'NEXT LEVEL');
  setTimeout(() => { $('hud').classList.add('hidden'); showScreen('scrWin'); setBack(goTitle); }, 400);
}
function playerDie() {
  player.dead = true; state = 'dying'; if (document.pointerLockElement) document.exitPointerLock();
  SFX.hurt(); haptic('error'); shake(0.8);
  save.coins += run.coins; persist();
  setTimeout(() => {
    state = 'dead';
    $('deadStats').innerHTML = `Kills <b>${run.kills}</b><br>Waves cleared <b>${level.zones.filter((z) => z.state === 'clear').length}/5</b><br>Cash kept <b>$${run.coins}</b>`;
    $('hud').classList.add('hidden'); showScreen('scrDead'); setBack(goTitle);
  }, 1500);
}
const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
$('btnPlay').onclick = () => startLevel(Math.min(save.unlocked, TOTAL_LEVELS - 1));
$('btnLevels').onclick = () => renderLevels(goTitle);
$('btnUpgrades').onclick = () => renderUpgrades(goTitle);
$('btnSound').onclick = () => { save.sound = !save.sound; persist(); refreshTitle(); audioUnlock(); };
$('pauseBtn').onclick = pauseGame;
$('btnResume').onclick = resumeGame;
$('btnRestart').onclick = () => startLevel(currentIdx);
$('btnQuit').onclick = () => { save.coins += run.coins; run.coins = 0; persist(); goTitle(); };
$('btnNext').onclick = () => startLevel(currentIdx >= TOTAL_LEVELS - 1 ? 0 : currentIdx + 1);
$('btnWinUp').onclick = () => renderUpgrades(() => { showScreen('scrWin'); setBack(goTitle); });
$('btnWinMenu').onclick = goTitle;
$('btnRetry').onclick = () => startLevel(currentIdx);
$('btnDeadUp').onclick = () => renderUpgrades(() => { showScreen('scrDead'); setBack(goTitle); });
$('btnDeadMenu').onclick = goTitle;

// ---------- HUD ----------
let lastHud = {};
function updateHud(force) {
  const hp = Math.max(0, Math.ceil(player.hp));
  if (force || lastHud.hp !== hp) {
    const f = hp / player.maxHp;
    $('hpfill').style.width = (f * 100) + '%'; $('hpfill').classList.toggle('low', f < 0.3); $('hptext').textContent = hp; lastHud.hp = hp;
  }
  if (force || lastHud.coins !== run.coins) { $('coins').textContent = run.coins; lastHud.coins = run.coins; }
  if (force || lastHud.mag !== player.mag) {
    $('ammoMag').textContent = player.mag;
    $('shells').innerHTML = Array.from({ length: MAG }, (_, i) => `<i class="${i < player.mag ? '' : 'empty'}"></i>`).join('');
    lastHud.mag = player.mag;
  }
  let wt = 'Go forward', ln = `WORLD ${level.wi + 1}-${level.li + 1}`;
  const active = level.zones.find((z) => z.state === 'active');
  const cleared = level.zones.filter((z) => z.state === 'clear').length;
  if (active) { wt = `WAVE ${active.i + 1}/5`; ln += ` · ${active.alive + active.queue.reduce((a, b) => a + b.length, 0)} LEFT`; }
  else if (level.exitOn) wt = 'Get to the EXIT';
  else if (cleared > 0) wt = `WAVE ${cleared}/5 CLEARED`;
  if (force || lastHud.wt !== wt) { $('wavetext').textContent = wt; lastHud.wt = wt; }
  if (force || lastHud.ln !== ln) { $('lvlname').textContent = ln; lastHud.ln = ln; }
  if (bossRef) $('bossfill').style.width = Math.max(0, bossRef.hp / bossRef.maxHp * 100) + '%';
  const sp = 6 + player.kick * 14 + Math.hypot(player.vx, player.vz) * 0.8;
  $('crosshair').style.setProperty('--sp', sp.toFixed(1) + 'px');
}

// ---------- update ----------
const _v = new THREE.Vector3();
function update(dt) {
  run.time += dt;
  readInput();
  const p = player;
  p.inv = Math.max(0, p.inv - dt);
  // keyboard aiming (works everywhere, even without mouse capture)
  if (keys.ArrowLeft || keys.KeyQ) p.yaw += dt * 2.4;
  if (keys.ArrowRight || keys.KeyE) p.yaw -= dt * 2.4;
  if (keys.ArrowUp) p.pitch = Math.min(1.3, p.pitch + dt * 1.6);
  if (keys.ArrowDown) p.pitch = Math.max(-1.3, p.pitch - dt * 1.6);
  // --- movement (relative to yaw) ---
  const spd = (input.sprint ? 7.2 : 5.0);
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  // forward = -Z rotated by yaw
  const wx = (input.x * cy + input.z * sy) * spd, wz = (-input.x * sy + input.z * cy) * spd;
  p.vx = lerp(p.vx, wx, Math.min(1, dt * 12)); p.vz = lerp(p.vz, wz, Math.min(1, dt * 12));
  p.x += p.vx * dt; p.z += p.vz * dt;
  pushOutBoxes(p, 0.35);
  p.x = clamp(p.x, -STREET_HALF, STREET_HALF);
  p.z = clamp(p.z, level.exitZ + 0.3, 14);
  for (const zn of level.zones) if (zn.state === 'active' || (zn.state === 'idle' && zn.i > 0 && level.zones[zn.i - 1].state !== 'clear')) p.z = Math.max(p.z, zn.end + 0.7);
  const mv = Math.hypot(p.vx, p.vz);
  p.bob += dt * mv * 1.9;

  // --- zones ---
  for (const zn of level.zones) {
    if (zn.state === 'idle' && p.z < zn.trigger) {
      const prev = level.zones[zn.i - 1];
      if (prev && prev.state !== 'clear') continue;
      zn.state = 'active'; zn.queue = waveList(level.idx, zn.i); zn.spawnT = 0.5; zn.rise = 0; zn.bar.visible = true;
      const isBoss = zn.queue[0] && zn.queue[0][0] === 'boss';
      if (isBoss) { showMsg(`BOSS<small>${level.W.bossName}</small>`, 2.2); SFX.boss(); haptic('heavy'); shake(0.5); }
      else { showMsg(`WAVE ${zn.i + 1}`, 1.2); SFX.wave(); haptic('medium'); }
      SFX.barrier(); $('hint').style.opacity = 0;
    }
    if (zn.state === 'active') {
      zn.rise = Math.min(1, zn.rise + dt * 2.5);
      zn.bar.position.y = -1.6 + 1.6 * (1 - Math.pow(1 - zn.rise, 3));
      zn.spawnT -= dt;
      if (zn.queue.length && (zn.spawnT <= 0 || zn.alive <= 1)) {
        const batch = zn.queue.shift();
        for (const t of batch) { const [x, z] = spawnPos(zn, zn.i >= 2 && t !== 'boss'); spawnEnemy(t, x, z, zn); }
        zn.spawnT = 5.0;
      }
      if (!zn.queue.length && zn.alive <= 0) {
        zn.state = 'clear';
        if (zn.i === 4) { level.exitOn = true; showMsg('STREET CLEARED<small>Get to the EXIT door</small>', 2.2); }
        else showMsg('WAVE CLEARED', 1.2);
        SFX.clear(); SFX.barrier(); haptic('success');
      }
    }
    if (zn.state === 'clear' && zn.bar.visible) {
      zn.rise -= dt * 1.8; zn.bar.position.y = -1.6 + 1.6 * Math.max(0, zn.rise);
      if (zn.rise <= 0) zn.bar.visible = false;
    }
  }

  // --- gun state machine ---
  p.gunT += dt;
  p.kick = Math.max(0, p.kick - dt * 5);
  vm.flashMat.opacity = Math.max(0, vm.flashMat.opacity - dt * 22);
  flash.intensity = Math.max(0, flash.intensity - dt * 60); vmFlash.intensity = Math.max(0, vmFlash.intensity - dt * 50);
  const pumpTime = statPump(), shellTime = statShell();
  // auto-fire assist on touch: fire when crosshair is on an enemy
  let wantFire = input.fire;
  if (usedTouch && !wantFire && p.gun === 'ready' && p.mag > 0) {
    const R = aimRay(); const wt = rayWorld(R.ox, R.oy, R.oz, R.dx, R.dy, R.dz, 26);
    if (rayEnemy(R.ox, R.oy, R.oz, R.dx, R.dy, R.dz, wt)) wantFire = true;
  }
  if (p.gun === 'ready') {
    if (p.reloadQ || (p.mag === 0)) { p.reloadQ = false; if (p.mag < MAG) { p.gun = 'reload'; p.gunT = 0; } }
    else if (wantFire && p.mag > 0) fireShotgun();
  } else if (p.gun === 'fire') {
    if (p.gunT > 0.12) { p.gun = 'pump'; p.gunT = 0; SFX.pump(); }
  } else if (p.gun === 'pump') {
    if (p.gunT > pumpTime) { p.gun = 'ready'; p.gunT = 0; }
  } else if (p.gun === 'reload') {
    if (p.gunT > 0.25 + shellTime) {
      p.mag++; SFX.shell(); p.gunT = 0.25;
      if (p.mag >= MAG) { p.gun = 'pumpR'; p.gunT = 0; SFX.pump(); }
      else if (input.fire && p.mag > 0) { p.gun = 'ready'; p.gunT = 0; }
    }
  } else if (p.gun === 'pumpR') {
    if (p.gunT > pumpTime * 0.8) { p.gun = 'ready'; p.gunT = 0; }
  }

  // --- enemies ---
  const px = p.x, pz = p.z;
  for (const e of enemies) {
    const W = e.wrap, P = e.P;
    if (e.dead) {
      e.deadT += dt;
      const f = Math.min(1, e.deadT / 0.5);
      W.rotation.x = -f * (Math.PI / 2 - 0.08);
      e.x += e.kbx * dt; e.z += e.kbz * dt; e.kbx *= Math.pow(0.02, dt); e.kbz *= Math.pow(0.02, dt);
      if (P.UpperArmL) { P.UpperArmL.rotation.z = f * 1.2; P.UpperArmR.rotation.z = -f * 1.2; }
      if (e.deadT > 6) W.position.y -= dt * 0.4;
      W.position.x = e.x; W.position.z = e.z;
      continue;
    }
    e.flash -= dt; e.mat.emissive && e.flash > 0 ? e.mat.color.setRGB(2.2, 1.4, 1.4) : e.mat.color.setRGB(1, 1, 1);
    if (e.rise > 0) { e.rise -= dt; W.position.set(e.x, groundY(e.x) - 2 * Math.max(0, e.rise / 0.6), e.z); continue; }
    const dx = px - e.x, dz = pz - e.z, dist = Math.hypot(dx, dz) || 0.001;
    const nx = dx / dist, nz = dz / dist;
    let vx = 0, vz = 0, moving = false;
    e.atkCd -= dt; e.shootCd -= dt; e.flinch = Math.max(0, e.flinch - dt * 3);
    const d = e.d;
    const ey = groundY(e.x) + 1.5 * d.scale;
    const canSee = !segBlocked(e.x, ey, e.z, px, EYE + p.y, pz);
    if (d.ranged && (e.type !== 'boss' || dist > 3.5)) {
      const R = d.ranged;
      if (dist > R.keep + 2 || !canSee) { vx = nx; vz = nz; moving = true; }
      else if (dist < R.keep - 3) { vx = -nx * 0.7; vz = -nz * 0.7; moving = true; }
      vx += -nz * e.strafe * 0.55; vz += nx * e.strafe * 0.55; moving = true;
      if (Math.random() < dt * 0.35) e.strafe *= -1;
      if (e.burstLeft > 0) {
        e.burstT -= dt;
        if (e.burstT <= 0) { e.burstLeft--; e.burstT = 0.16; enemyShoot(e); }
      } else if (e.shootCd <= 0 && dist < R.range && canSee && !p.dead) {
        e.shootCd = R.rate * rand(0.85, 1.25); e.burstLeft = R.burst; e.burstT = 0.35; e.aimT = 0.5;
      }
      if (e.type === 'boss') {
        e.summonCd -= dt;
        if (e.summonCd <= 0 && enemies.filter((q) => !q.dead).length < 10) {
          e.summonCd = 9;
          for (let i = 0; i < 2; i++) { const a = Math.random() * 6.28; spawnEnemy(Math.random() < 0.5 ? 'runner' : 'grunt', clamp(e.x + Math.cos(a) * 4, -8, 8), e.z + Math.sin(a) * 4, e.zone); }
        }
      }
    } else { vx = nx; vz = nz; moving = true; }
    // melee
    if (d.melee && (!d.ranged || dist < 3.5)) {
      if (dist < d.reach + 0.3) { moving = false; vx = vz = 0; }
      if (dist < d.reach + 0.4 && e.atkCd <= 0 && e.wind <= 0 && !p.dead) { e.wind = d.wind; SFX.swing(); }
    }
    if (e.wind > 0) {
      e.wind -= dt; vx *= 0.2; vz *= 0.2;
      if (e.wind <= 0) {
        e.atk = 0.35; e.atkCd = e.type === 'runner' ? 0.8 : 1.3;
        if (dist < d.reach + 0.6) damagePlayer(e.dmg, nx, nz);
      }
    }
    e.atk = Math.max(0, e.atk - dt);
    // separation
    for (const o of enemies) {
      if (o === e || o.dead || o.rise > 0) continue;
      const sx = e.x - o.x, sz = e.z - o.z, d2 = sx * sx + sz * sz, min = e.r + o.r;
      if (d2 < min * min && d2 > 1e-4) { const dd = Math.sqrt(d2); vx += sx / dd * 0.8; vz += sz / dd * 0.8; }
    }
    // unstick
    if (e.stuck > 0) { e.stuck -= dt; vx += -nz * e.strafe * 1.2; vz += nx * e.strafe * 1.2; }
    const vl = Math.hypot(vx, vz); if (vl > 1) { vx /= vl; vz /= vl; }
    const sp = e.speed * (e.flinch > 0.5 ? 0.4 : 1);
    const ox = e.x, oz = e.z;
    e.x += vx * sp * dt + e.kbx * dt; e.z += vz * sp * dt + e.kbz * dt;
    e.kbx *= Math.pow(0.01, dt); e.kbz *= Math.pow(0.01, dt);
    pushOutBoxes(e, e.r);
    e.x = clamp(e.x, -8.6, 8.6);
    if (e.zone && e.zone.state === 'active') e.z = Math.max(e.z, e.zone.end + 0.5);
    const moved = Math.hypot(e.x - ox, e.z - oz);
    if (moving && vl > 0.3 && moved < sp * dt * 0.25 && e.stuck <= 0) { e.stuck = 0.8; e.strafe = Math.random() < 0.5 ? 1 : -1; }
    // --- animation ---
    const speedNow = moved / Math.max(dt, 1e-4);
    const amt = clamp(speedNow / 4, 0, 1);
    e.walk += dt * (4 + speedNow * 2.1);
    const sw = Math.sin(e.walk);
    e.yaw = lerpAngle(e.yaw, Math.atan2(nx, nz), Math.min(1, dt * 8));
    W.rotation.y = e.yaw; W.rotation.x = 0;
    W.position.set(e.x, groundY(e.x) + Math.abs(Math.sin(e.walk)) * 0.05 * amt, e.z);
    if (P.ThighL) {
      P.ThighL.rotation.x = -sw * 0.65 * amt; P.ThighR.rotation.x = sw * 0.65 * amt;
      P.ShinL.rotation.x = Math.max(0, Math.sin(e.walk + 1.6)) * 0.9 * amt; P.ShinR.rotation.x = Math.max(0, Math.sin(e.walk + 1.6 + Math.PI)) * 0.9 * amt;
      P.Torso.rotation.x = 0.08 * amt + e.flinch * -0.35;
      P.Head.rotation.x = e.flinch * -0.3;
      P.UpperArmL.rotation.x = sw * 0.5 * amt; P.UpperArmL.rotation.z = 0;
      let ra = -sw * 0.5 * amt, rz = 0, la = 0;
      if (d.weapon === 'pistol' && (e.burstLeft > 0 || (e.aimT = (e.aimT || 0) - dt) > 0)) { ra = -1.45; la = 0; }
      else if (d.weapon === 'pistol') { ra = -0.4; }
      if (e.wind > 0) {
        const k = 1 - e.wind / d.wind;
        if (d.weapon === 'bat') { ra = -2.6 * k; rz = -0.4 * k; }
        else if (d.weapon === 'knife') { ra = -0.2 + 0.4 * k; la = -0.6 * k; }
        else { ra = -0.3 + 0.6 * k; la = -0.4; }
      } else if (e.atk > 0) {
        const k = e.atk / 0.35;
        if (d.weapon === 'bat') { ra = -2.6 + (1 - k) * 2.2; rz = -0.4 + (1 - k) * 0.9; }
        else if (d.weapon === 'knife') { ra = -1.5 * k; }
        else { ra = -1.55 * k; la = -0.6 * k; }
      }
      P.UpperArmR.rotation.x = ra; P.UpperArmR.rotation.z = rz;
      P.LowerArmR.rotation.x = d.weapon === 'pistol' && ra < -1 ? 0 : -0.25;
      P.LowerArmL.rotation.x = -0.25 + la;
    }
  }
  for (let i = enemies.length - 1; i >= 0; i--) { const e = enemies[i]; if (e.dead && e.deadT > 9) { removeEnemy(e); enemies.splice(i, 1); } }

  // --- enemy bullets ---
  for (const b of eBullets.items) {
    if (!b.on) continue;
    const ox = b.x, oy = b.y, oz = b.z;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.life -= dt;
    const seg = Math.hypot(b.x - ox, b.y - oy, b.z - oz);
    const wt = rayWorld(ox, oy, oz, b.vx / b.sp, b.vy / b.sp, b.vz / b.sp, seg);
    if (b.life <= 0 || wt < seg) { b.on = false; burst(b.x, b.y, b.z, 0x9a948a, 2, 1, 0.03, 0.3, 1); continue; }
    // closest approach to player capsule
    const qx = p.x - b.x, qz = p.z - b.z;
    if (!p.dead && qx * qx + qz * qz < 0.42 * 0.42 && b.y > 0.2 && b.y < EYE + 0.2) {
      b.on = false; damagePlayer(b.dmg, b.vx / b.sp, b.vz / b.sp);
    }
  }

  // --- pickups ---
  for (let i = pickups.length - 1; i >= 0; i--) {
    const k = pickups[i]; k.t += dt;
    const dx = p.x - k.x, dz = p.z - k.z, d = Math.hypot(dx, dz);
    if (k.t > 0.5 && d < 3.2 && !p.dead && (k.type === 'cash' || p.hp < p.maxHp)) {
      k.x += dx / d * 11 * dt; k.z += dz / d * 11 * dt; k.y = lerp(k.y, 0.9, dt * 6);
    } else {
      k.vy -= 14 * dt; k.y += k.vy * dt; k.x += k.vx * dt; k.z += k.vz * dt;
      const gy = groundY(k.x) + 0.05;
      if (k.y < gy) { k.y = gy; k.vy = Math.abs(k.vy) * 0.25; k.vx *= 0.5; k.vz *= 0.5; }
    }
    k.mesh.position.set(k.x, k.y + (k.t > 1 ? Math.sin(k.t * 3) * 0.06 + 0.15 : 0), k.z);
    k.mesh.rotation.y += dt * 2;
    if (k.t > 0.5 && d < 0.9) {
      if (k.type === 'cash') { run.coins += k.val; SFX.coin(); }
      else if (p.hp < p.maxHp) { p.hp = Math.min(p.maxHp, p.hp + k.val); SFX.heal(); } else continue;
      scene.remove(k.mesh); pickups.splice(i, 1);
    }
  }

  // --- exit ---
  if (level.exitOn && !p.dead && Math.abs(p.x) < 2.2 && p.z < level.exitZ + 1.4) { levelComplete(); return; }
}
function lerpAngle(a, b, t) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
function enemyShoot(e) {
  const p = player;
  const W = e.P.Weapon || e.P.LowerArmR;
  W.getWorldPosition(_o);
  const tx = p.x + rand(-0.6, 0.6) * (Math.hypot(p.vx, p.vz) > 1 ? 1.6 : 0.8), ty = EYE - 0.35 + rand(-0.3, 0.3), tz = p.z + rand(-0.6, 0.6);
  const dx = tx - _o.x, dy = ty - _o.y, dz = tz - _o.z, L = Math.hypot(dx, dy, dz);
  const sp = e.d.ranged.speed;
  const b = eBullets.get(); b.x = _o.x; b.y = _o.y; b.z = _o.z; b.sp = sp; b.vx = dx / L * sp; b.vy = dy / L * sp; b.vz = dz / L * sp; b.life = 2.5; b.dmg = e.dmg;
  burst(_o.x, _o.y, _o.z, 0xffd070, 3, 2, 0.03, 0.08, 0.5);
  SFX.pistol();
}
function damagePlayer(dmg, kx, kz) {
  const p = player;
  if (p.dead || p.inv > 0) return;
  p.hp -= dmg; p.inv = 0.25;
  p.vx += kx * 2.5; p.vz += kz * 2.5;
  shake(0.35);
  const fx = $('dmgfx'); fx.style.opacity = 0.65; setTimeout(() => { fx.style.opacity = 0; }, 110);
  SFX.hurt(); haptic('medium', 120);
  if (p.hp <= 0) { p.hp = 0; playerDie(); }
}

// ---------- effects / camera / viewmodel ----------
function updateFx(dt) {
  particles.sync((it, o) => {
    it.life -= dt;
    if (it.life <= 0) { it.on = false; o.position.set(0, -100, 0); o.scale.setScalar(0.0001); return; }
    it.vy -= it.g * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt;
    if (it.y < 0.02) { it.y = 0.02; it.vy *= -0.2; it.vx *= 0.6; it.vz *= 0.6; }
    it.rx += dt * 8; o.position.set(it.x, it.y, it.z); o.rotation.set(it.rx, it.ry, 0); o.scale.setScalar(it.s * Math.min(1, it.life / it.max * 1.5));
  });
  tracers.sync((it, o) => {
    it.life -= dt;
    if (it.life <= 0) { it.on = false; o.position.set(0, -100, 0); o.scale.setScalar(0.0001); return; }
    const [x1, y1, z1] = it.a, [x2, y2, z2] = it.b;
    o.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2); o.lookAt(x2, y2, z2);
    o.scale.set(0.012, 0.012, Math.hypot(x2 - x1, y2 - y1, z2 - z1));
  });
  eBullets.sync((it, o) => { o.position.set(it.x, it.y, it.z); o.lookAt(it.x + it.vx, it.y + it.vy, it.z + it.vz); o.scale.set(0.035, 0.035, 0.7); });
  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) $('msg').classList.remove('show'); }
  if (hitT > 0) { hitT -= dt; if (hitT <= 0) $('hitmark').style.opacity = 0; }
}
function updateCamera(dt) {
  if (state === 'menu' || !level) {
    menuT += dt * 0.06;
    camera.position.set(Math.sin(menuT) * 2.5, 2.2, -14 + Math.cos(menuT) * 6);
    camera.rotation.set(-0.05, Math.PI * 0.05 + Math.sin(menuT * 0.7) * 0.5, 0);
    vm.root.visible = false;
    return;
  }
  const p = player;
  p.shake = Math.max(0, p.shake - dt * 2.2);
  const s = p.shake * p.shake * 0.08;
  const bobY = Math.sin(p.bob * 2) * 0.035 * clamp(Math.hypot(p.vx, p.vz) / 5, 0, 1);
  if (p.dead) {
    camera.position.y = lerp(camera.position.y, 0.35, dt * 3); camera.rotation.z = lerp(camera.rotation.z, 0.9, dt * 2.5);
    vm.root.visible = false; return;
  }
  vm.root.visible = true;
  camera.position.set(p.x + rand(-s, s), groundY(p.x) + EYE + bobY + rand(-s, s), p.z + rand(-s, s));
  camera.rotation.set(p.pitch + p.kick * 0.045, p.yaw, 0);
  // viewmodel animation
  const g = vm.gun; const b = vm.base;
  let ox = 0, oy = 0, oz = 0, rx = 0, ry = 0, rz = 0, pump = 0;
  const mvk = clamp(Math.hypot(p.vx, p.vz) / 5, 0, 1);
  ox += Math.sin(p.bob) * 0.012 * mvk; oy += -Math.abs(Math.cos(p.bob)) * 0.012 * mvk;
  oz += p.kick * 0.09; rx += p.kick * 0.22;
  if (p.gun === 'pump' || p.gun === 'pumpR') {
    const T = p.gun === 'pump' ? statPump() : statPump() * 0.8;
    const k = clamp(p.gunT / T, 0, 1); pump = Math.sin(k * Math.PI); rx += pump * 0.05; rz += pump * 0.06;
  }
  if (p.gun === 'reload') {
    const k = clamp(p.gunT / 0.25, 0, 1);
    rz += 0.55 * k; rx += 0.18 * k; oy += -0.05 * k; ox -= 0.02 * k;
    const st = (p.gunT - 0.25) / statShell();
    if (st > 0) { const w = Math.sin(clamp(st, 0, 1) * Math.PI); oy -= w * 0.015; rx -= w * 0.04; }
  }
  g.position.set(b.x + ox, b.y + oy, b.z + oz);
  g.rotation.set(rx, ry, rz);
  vm.pump.position.z = pump * 0.085;
  vmCam.position.set(0, 0, 0); vmCam.rotation.set(0, 0, 0);
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state === 'playing') update(dt);
  if (state === 'playing' || state === 'dying' || state === 'complete') updateHud();
  if (state !== 'paused') updateFx(dt);
  updateCamera(dt);
  flash.position.copy(camera.position);
  sky.position.copy(camera.position); if (mountains) mountains.position.set(camera.position.x, 0, camera.position.z);
  renderer.clear();
  renderer.render(scene, camera);
  if (vm.root.visible && (state === 'playing' || state === 'dying' || state === 'paused' || state === 'complete')) { renderer.clearDepth(); renderer.render(vmScene, vmCam); }
}

// ---------- boot ----------
(async function boot() {
  tgSetup();
  resize();
  await loadSave();
  const name = inTG && tg.initDataUnsafe && tg.initDataUnsafe.user ? tg.initDataUnsafe.user.first_name : '';
  if (name) $('greet').textContent = `Ready, ${name}? Clear the streets. Reach the exit.`;
  const startW = Math.floor(Math.min(save.unlocked, TOTAL_LEVELS - 1) / 5);
  $('ltext').textContent = 'LOADING…';
  await loadAssets([...new Set([...COMMON, ...worldAssets(startW)])], (f) => { $('lfill').style.width = (f * 100).toFixed(0) + '%'; });
  buildViewmodel();
  await goTitle();
  $('loading').classList.add('hidden');
  requestAnimationFrame(frame);
})();

// debug hooks (used for automated testing)
window.__sz = { get state() { return state; }, player, get enemies() { return enemies; }, get level() { return level; }, startLevel, save, input, keys, camera };
