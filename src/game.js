import * as THREE from 'three';

/* =========================================================
   STRIKE ZONE — 3D wave shooter for Telegram Mini Apps
   ========================================================= */

// ---------- utils ----------
const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Telegram ----------
const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
const inTG = !!(tg && tg.platform && tg.platform !== 'unknown');
const ver = (v) => { try { return inTG && tg.isVersionAtLeast(v); } catch (e) { return false; } };
function tgSetup() {
  if (!inTG) return;
  try { tg.ready(); tg.expand(); } catch (e) {}
  try { if (ver('7.7')) tg.disableVerticalSwipes(); } catch (e) {}
  try { if (ver('6.1')) { tg.setHeaderColor('#0b1020'); tg.setBackgroundColor('#0b1020'); } } catch (e) {}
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
const SAVE_KEY = 'strikezone_v1';
let save = { unlocked: 0, coins: 0, up: { dmg: 0, rate: 0, hp: 0 }, sound: true };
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
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    setTimeout(fin, 1500);
    try {
      tg.CloudStorage.getItem(SAVE_KEY, (err, val) => {
        if (!err && val) { try { mergeSave(JSON.parse(val)); } catch (e) {} }
        fin();
      });
    } catch (e) { fin(); }
  });
}
function persist() {
  const s = JSON.stringify(save);
  try { localStorage.setItem(SAVE_KEY, s); } catch (e) {}
  if (ver('6.9')) { try { tg.CloudStorage.setItem(SAVE_KEY, s); } catch (e) {} }
}

// ---------- audio ----------
let actx = null;
function audioUnlock() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (actx && actx.state === 'suspended') actx.resume();
}
function tone(freq, dur, type = 'square', vol = 0.05, slide = 0, delay = 0) {
  if (!save.sound || !actx) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
let noiseBuf = null;
function noise(dur, vol) {
  if (!save.sound || !actx) return;
  if (!noiseBuf) {
    noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.5, actx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = actx.createBufferSource(), g = actx.createGain(), t = actx.currentTime;
  s.buffer = noiseBuf; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(g).connect(actx.destination); s.start(t); s.stop(t + dur);
}
const SFX = {
  shoot: () => tone(900, 0.05, 'square', 0.018, 0.55),
  hit: () => tone(260, 0.05, 'square', 0.025, 0.7),
  kill: () => { noise(0.16, 0.07); tone(180, 0.14, 'sawtooth', 0.035, 0.4); },
  coin: () => tone(1400, 0.06, 'sine', 0.04, 1.4),
  heal: () => { tone(600, 0.1, 'sine', 0.05, 1.5); tone(900, 0.12, 'sine', 0.05, 1.3, 0.08); },
  hurt: () => tone(150, 0.16, 'sawtooth', 0.06, 0.5),
  dash: () => tone(260, 0.12, 'sine', 0.05, 2.6),
  wave: () => { tone(440, 0.14, 'triangle', 0.06); tone(660, 0.18, 'triangle', 0.06, 1, 0.12); },
  clear: () => { tone(523, 0.12, 'triangle', 0.06); tone(659, 0.12, 'triangle', 0.06, 1, 0.1); tone(784, 0.2, 'triangle', 0.06, 1, 0.2); },
  eshoot: () => tone(420, 0.08, 'triangle', 0.02, 0.6),
  boss: () => { tone(110, 0.5, 'sawtooth', 0.07, 0.7); tone(82, 0.6, 'sawtooth', 0.06, 0.7, 0.2); },
};

// ---------- worlds ----------
const WORLDS = [
  { name: 'Green Valley', sky: 0x8fd0ee, fog: 0x9fd6ef, ground: 0x5fa64a, path: 0x8a7350, path2: 0x7f6a4a, hemiSky: 0xffffff, hemiGround: 0x5a7a3a, light: 1.15, sun: 1.3, props: 'forest', accent: 0xffd23f, boss: 0x3a8a2e, bossName: 'ROTWOOD GIANT' },
  { name: 'Dune Ruins', sky: 0xf2c98a, fog: 0xf0cf98, ground: 0xe0b56a, path: 0xc99a55, path2: 0xbf914f, hemiSky: 0xfff2d6, hemiGround: 0x9a7040, light: 1.2, sun: 1.4, props: 'desert', accent: 0xff9a3f, boss: 0xb5651d, bossName: 'SAND PHARAOH' },
  { name: 'Frost Peaks', sky: 0xbfe3ff, fog: 0xd6ecff, ground: 0xe8f3fb, path: 0xa9c7dd, path2: 0x9fbdd3, hemiSky: 0xffffff, hemiGround: 0x8aa6c0, light: 1.1, sun: 1.2, props: 'ice', accent: 0x4fd1ff, boss: 0x2f7fbf, bossName: 'FROST TITAN' },
  { name: 'Ember Core', sky: 0x2a0f0c, fog: 0x3a1410, ground: 0x3b2b28, path: 0x55372d, path2: 0x4c3128, hemiSky: 0xff9a6a, hemiGround: 0x301010, light: 0.95, sun: 0.9, props: 'lava', accent: 0xff5a1f, boss: 0x8a1a0a, bossName: 'MAGMA LORD' },
  { name: 'Neon Grid', sky: 0x0a0a1f, fog: 0x0d0d26, ground: 0x15152e, path: 0x232348, path2: 0x1d1d3f, hemiSky: 0xb08aff, hemiGround: 0x101030, light: 1.0, sun: 0.8, props: 'neon', accent: 0xff3fd8, boss: 0x6a1fbf, bossName: 'CORE OVERLORD' },
];
const TOTAL_LEVELS = WORLDS.length * 5;

// ---------- enemy defs ----------
const EDEF = {
  grunt:   { hp: 30,  speed: 3.3, r: 0.55, dmg: 10, coin: 1, scale: 1.0,  color: 0xe04848, head: 0xf06a6a },
  runner:  { hp: 18,  speed: 5.6, r: 0.45, dmg: 7,  coin: 1, scale: 0.8,  color: 0xff8a2b, head: 0xffb36b },
  shooter: { hp: 26,  speed: 2.6, r: 0.55, dmg: 9,  coin: 2, scale: 1.0,  color: 0x8a4fff, head: 0xb08aff, ranged: { range: 14, rate: 1.7, speed: 10, keep: 8 } },
  brute:   { hp: 130, speed: 2.1, r: 0.95, dmg: 22, coin: 4, scale: 1.65, color: 0x6e3a3a, head: 0x9a5050 },
  boss:    { hp: 950, speed: 2.3, r: 1.7,  dmg: 25, coin: 30, scale: 2.8, color: 0x3a8a2e, head: 0x5aaa4a },
};

// ---------- upgrades ----------
const UPG = {
  dmg:  { name: 'Damage',     desc: '+25% bullet damage', max: 10, base: 30, grow: 1.5 },
  rate: { name: 'Fire Rate',  desc: '+9% faster shooting', max: 10, base: 35, grow: 1.5 },
  hp:   { name: 'Max Health', desc: '+20 max health',      max: 10, base: 25, grow: 1.5 },
};
const upCost = (k) => Math.round(UPG[k].base * Math.pow(UPG[k].grow, save.up[k]));
const statDmg = () => 10 * (1 + 0.25 * save.up.dmg);
const statRate = () => 0.27 * Math.pow(0.91, save.up.rate);
const statHp = () => 100 + 20 * save.up.hp;

// ---------- renderer ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: window.devicePixelRatio < 2, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x000000, 30, 75);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.0); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(6, 14, 4); scene.add(sun);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = camera.aspect < 0.9 ? 62 : 50;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
if (inTG) { try { tg.onEvent('viewportChanged', resize); } catch (e) {} }
resize();

// ---------- geometry/material caches ----------
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  cone: new THREE.ConeGeometry(0.5, 1, 7),
  rock: new THREE.DodecahedronGeometry(0.5, 0),
  ico: new THREE.IcosahedronGeometry(0.5, 0),
  sphere: new THREE.SphereGeometry(0.5, 8, 6),
  coin: new THREE.CylinderGeometry(0.3, 0.3, 0.09, 12),
  shadow: new THREE.CircleGeometry(0.5, 16),
  ring: new THREE.TorusGeometry(1.7, 0.2, 8, 28),
  disc: new THREE.CircleGeometry(1.55, 24),
  barFill: new THREE.PlaneGeometry(1, 0.13).translate(0.5, 0, 0),
  barBg: new THREE.PlaneGeometry(1.08, 0.21),
};
G.shadow.rotateX(-Math.PI / 2);
const matCache = new Map();
function lam(color, opts = {}) {
  const key = 'L' + color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts }));
  return matCache.get(key);
}
function bas(color, opts = {}) {
  const key = 'B' + color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshBasicMaterial({ color, ...opts }));
  return matCache.get(key);
}
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false });
function mk(geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, parent = null) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.scale.set(sx, sy, sz);
  if (parent) parent.add(m);
  return m;
}

// ---------- instanced pools ----------
const dummy = new THREE.Object3D();
class Pool {
  constructor(n, geo, mat) {
    this.n = n; this.items = []; this.cursor = 0;
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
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
const _col = new THREE.Color();
const particles = new Pool(420, G.box, new THREE.MeshBasicMaterial({ color: 0xffffff }));
const pBullets = new Pool(90, G.sphere, new THREE.MeshBasicMaterial({ color: 0xfff27a }));
const eBullets = new Pool(160, G.sphere, new THREE.MeshBasicMaterial({ color: 0xff4fd8 }));

function burst(x, y, z, color, n = 12, speed = 6, size = 0.22, life = 0.6, up = 4) {
  for (let i = 0; i < n; i++) {
    const p = particles.get();
    p.x = x; p.y = y; p.z = z;
    const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.8);
    p.vx = Math.cos(a) * s; p.vz = Math.sin(a) * s; p.vy = up * (0.5 + Math.random());
    p.life = p.max = life * (0.6 + Math.random() * 0.6); p.s = size * (0.6 + Math.random() * 0.8);
    p.rx = Math.random() * 6; p.ry = Math.random() * 6; p.g = 14;
    particles.setColor(p, color);
  }
}

// ---------- level ----------
let level = null;
function addProp(type, x, z, s, g, rng, W, collide, obstacles) {
  let r = 0.6 * s;
  switch (type) {
    case 'tree': {
      mk(G.cyl, lam(0x7a5230), x, 0.7 * s, z, 0.4 * s, 1.4 * s, 0.4 * s, g);
      mk(G.cone, lam(0x2f8a3a), x, 1.9 * s, z, 2.0 * s, 1.8 * s, 2.0 * s, g);
      mk(G.cone, lam(0x3aa646), x, 2.8 * s, z, 1.5 * s, 1.4 * s, 1.5 * s, g);
      r = 0.55 * s; break;
    }
    case 'rock': {
      const m = mk(G.rock, lam(W.props === 'desert' ? 0xc49a62 : W.props === 'ice' ? 0xf4f9ff : W.props === 'lava' ? 0x2a2020 : 0x8a8f96), x, 0.45 * s, z, 1.6 * s, 1.1 * s, 1.4 * s, g);
      m.rotation.y = rng() * 6; r = 0.75 * s; break;
    }
    case 'bush': {
      mk(G.ico, lam(0x46a040), x, 0.45 * s, z, 1.3 * s, 1.0 * s, 1.3 * s, g); r = 0.6 * s; break;
    }
    case 'crate': {
      const m = mk(G.box, lam(0xb07a3a), x, 0.55 * s, z, 1.1 * s, 1.1 * s, 1.1 * s, g); m.rotation.y = rng() * 1.5;
      mk(G.box, lam(0x7a5226), x, 0.55 * s, z, 1.14 * s, 0.2 * s, 1.14 * s, g).rotation.y = m.rotation.y;
      r = 0.7 * s; break;
    }
    case 'cactus': {
      mk(G.cyl, lam(0x3f9a4a), x, 1.0 * s, z, 0.55 * s, 2.0 * s, 0.55 * s, g);
      mk(G.cyl, lam(0x3f9a4a), x + 0.45 * s, 1.1 * s, z, 0.3 * s, 0.8 * s, 0.3 * s, g);
      mk(G.cyl, lam(0x3f9a4a), x - 0.45 * s, 1.4 * s, z, 0.3 * s, 0.7 * s, 0.3 * s, g);
      r = 0.45 * s; break;
    }
    case 'pillar': {
      const h = (1.5 + rng() * 2.2) * s;
      mk(G.box, lam(0xd8b47a), x, h / 2, z, 0.9 * s, h, 0.9 * s, g);
      mk(G.box, lam(0xc8a46a), x, 0.15 * s, z, 1.2 * s, 0.3 * s, 1.2 * s, g);
      r = 0.6 * s; break;
    }
    case 'pine': {
      mk(G.cyl, lam(0x6a4a30), x, 0.5 * s, z, 0.35 * s, 1.0 * s, 0.35 * s, g);
      mk(G.cone, lam(0x2a6a4a), x, 1.5 * s, z, 1.8 * s, 1.6 * s, 1.8 * s, g);
      mk(G.cone, lam(0xf4f9ff), x, 2.45 * s, z, 1.1 * s, 1.0 * s, 1.1 * s, g);
      r = 0.5 * s; break;
    }
    case 'crystal': {
      const c = W.props === 'lava' ? 0xff6a1f : W.props === 'neon' ? 0x3fe8ff : 0x8fe0ff;
      const m = mk(G.cone, lam(c, { emissive: c, emissiveIntensity: W.props === 'ice' ? 0.25 : 0.7 }), x, 0.9 * s, z, 0.9 * s, 1.8 * s, 0.9 * s, g);
      m.rotation.z = (rng() - 0.5) * 0.4;
      mk(G.cone, m.material, x + 0.4 * s, 0.5 * s, z + 0.2 * s, 0.5 * s, 1.0 * s, 0.5 * s, g).rotation.z = -0.5;
      r = 0.5 * s; break;
    }
    case 'neonblock': {
      const h = (1.2 + rng() * 2.0) * s;
      mk(G.box, lam(0x22224a), x, h / 2, z, 1.1 * s, h, 1.1 * s, g);
      const c = rng() < 0.5 ? 0xff3fd8 : 0x3fe8ff;
      mk(G.box, bas(c), x, h + 0.05, z, 1.15 * s, 0.1, 1.15 * s, g);
      mk(G.box, bas(c), x, h * 0.5, z, 1.14 * s, 0.08, 1.14 * s, g);
      r = 0.75 * s; break;
    }
    case 'ruin': {
      mk(G.box, lam(0xc9a46a), x, 0.4 * s, z, 2.2 * s, 0.8 * s, 0.8 * s, g).rotation.y = rng();
      r = 0.9 * s; break;
    }
  }
  if (collide) obstacles.push({ x, z, r });
}
const PROPSETS = {
  forest: { path: ['rock', 'bush', 'crate', 'tree'], border: ['tree', 'tree', 'rock', 'bush'] },
  desert: { path: ['rock', 'cactus', 'pillar', 'crate', 'ruin'], border: ['pillar', 'rock', 'cactus', 'rock'] },
  ice:    { path: ['rock', 'crystal', 'pine', 'crate'], border: ['pine', 'pine', 'rock', 'crystal'] },
  lava:   { path: ['rock', 'crystal', 'rock', 'crate'], border: ['rock', 'crystal', 'rock'] },
  neon:   { path: ['neonblock', 'crystal', 'crate'], border: ['neonblock', 'neonblock', 'crystal'] },
};

function buildLevel(idx) {
  if (level) { scene.remove(level.group); }
  const wi = Math.floor(idx / 5), li = idx % 5, W = WORLDS[wi];
  const rng = mulberry32(1337 + idx * 7919);
  const L = 128 + li * 10, halfW = 9;
  const g = new THREE.Group(); scene.add(g);
  scene.background = new THREE.Color(W.sky);
  scene.fog.color.set(W.fog); scene.fog.near = 26; scene.fog.far = 68;
  hemi.color.set(W.hemiSky); hemi.groundColor.set(W.hemiGround); hemi.intensity = W.light; sun.intensity = W.sun;

  // ground + path tiles
  mk(G.box, lam(W.ground), 0, -0.5, -L / 2, 90, 1, L + 90, g);
  for (let z = 8, k = 0; z > -L - 6; z -= 6, k++) mk(G.box, lam(k % 2 ? W.path : W.path2), 0, -0.48, z - 3, halfW * 2, 1, 6, g);
  // path edge curbs
  mk(G.box, lam(0x000000, { transparent: true, opacity: 0.12 }), -halfW, 0.03, -L / 2 + 2, 0.3, 0.02, L + 14, g);
  mk(G.box, lam(0x000000, { transparent: true, opacity: 0.12 }), halfW, 0.03, -L / 2 + 2, 0.3, 0.02, L + 14, g);

  const obstacles = [];
  const set = PROPSETS[W.props];
  // borders (dense, two rows)
  for (let z = 10; z > -L - 16; z -= 2.3) {
    for (const side of [-1, 1]) {
      addProp(set.border[Math.floor(rng() * set.border.length)], side * (halfW + 1.3 + rng() * 1.2), z + rng(), 1.1 + rng() * 0.5, g, rng, W, false, obstacles);
      if (rng() < 0.7) addProp(set.border[Math.floor(rng() * set.border.length)], side * (halfW + 4 + rng() * 6), z + rng() * 2, 1.2 + rng() * 0.8, g, rng, W, false, obstacles);
    }
  }
  // back + end walls
  for (let x = -halfW - 2; x <= halfW + 2; x += 2.2) {
    addProp(set.border[Math.floor(rng() * set.border.length)], x, 9 + rng(), 1.2 + rng() * 0.4, g, rng, W, false, obstacles);
    addProp(set.border[Math.floor(rng() * set.border.length)], x, -L - 3 - rng(), 1.2 + rng() * 0.4, g, rng, W, false, obstacles);
  }
  // lava pools / neon floor lines (decor)
  if (W.props === 'lava') {
    for (let z = 0; z > -L; z -= 9) for (const side of [-1, 1]) mk(G.box, bas(0xff5a1f), side * (halfW + 6 + rng() * 6), 0.02, z - rng() * 5, 3 + rng() * 4, 0.04, 2 + rng() * 3, g);
  }
  if (W.props === 'neon') {
    for (let z = 6; z > -L - 6; z -= 6) mk(G.box, bas(0x3f3fa0), 0, 0.03, z, halfW * 2, 0.02, 0.06, g);
    mk(G.box, bas(0xff3fd8), -halfW, 0.04, -L / 2 + 2, 0.12, 0.02, L + 14, g);
    mk(G.box, bas(0x3fe8ff), halfW, 0.04, -L / 2 + 2, 0.12, 0.02, L + 14, g);
  }

  // zones
  const zoneLen = (L - 22) / 5;
  const zones = [];
  for (let i = 0; i < 5; i++) {
    const start = -10 - i * zoneLen, end = start - zoneLen;
    const barrier = new THREE.Group();
    const bmat = new THREE.MeshBasicMaterial({ color: W.accent, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    mk(G.box, bmat, 0, 1.5, 0, halfW * 2, 3, 0.25, barrier);
    mk(G.box, bas(W.accent), 0, 3.0, 0, halfW * 2, 0.12, 0.3, barrier);
    for (let x = -halfW; x <= halfW; x += 3) mk(G.box, bas(W.accent), x, 1.5, 0, 0.12, 3, 0.3, barrier);
    barrier.position.set(0, -3.2, end); barrier.visible = false; g.add(barrier);
    zones.push({ i, start, end, trigger: start - 1, state: 'idle', barrier, bmat, queue: [], spawnT: 0, alive: 0, rise: 0 });
  }
  // path obstacles (cover), keep barrier lines + start clear
  const nObs = 13 + li * 2;
  let tries = 0;
  while (obstacles.length < nObs && tries++ < 400) {
    const x = (rng() * 2 - 1) * (halfW - 1.8), z = -6 - rng() * (L - 16);
    if (zones.some((zn) => Math.abs(z - zn.end) < 3.2)) continue;
    if (obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < 4.2)) continue;
    addProp(set.path[Math.floor(rng() * set.path.length)], x, z, 0.9 + rng() * 0.45, g, rng, W, true, obstacles);
  }

  // portal
  const portal = new THREE.Group();
  const ringMat = new THREE.MeshLambertMaterial({ color: 0x777777, emissive: 0x000000, flatShading: true });
  const discMat = new THREE.MeshBasicMaterial({ color: W.accent, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false });
  const ring = mk(G.ring, ringMat, 0, 2.0, 0, 1, 1, 1, portal);
  const disc = mk(G.disc, discMat, 0, 2.0, 0, 1, 1, 1, portal);
  mk(G.box, lam(0x555566), -1.9, 0.25, 0, 0.8, 0.5, 0.8, portal);
  mk(G.box, lam(0x555566), 1.9, 0.25, 0, 0.8, 0.5, 0.8, portal);
  const portalZ = -L + 6;
  portal.position.set(0, 0, portalZ); g.add(portal);

  level = { idx, wi, li, W, L, halfW, group: g, obstacles, zones, portal, ring, disc, ringMat, discMat, portalZ, portalOn: false };
}

// ---------- characters ----------
function makeChar(bodyColor, headColor, opts = {}) {
  const root = new THREE.Group();
  const inner = new THREE.Group(); root.add(inner);
  const bodyMat = new THREE.MeshLambertMaterial({ color: bodyColor, flatShading: true, emissive: 0x000000 });
  const headMat = new THREE.MeshLambertMaterial({ color: headColor, flatShading: true, emissive: 0x000000 });
  const dark = lam(0x1c1c24);
  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(-0.22, 0.62, 0); legR.position.set(0.22, 0.62, 0);
  mk(G.box, dark, 0, -0.3, 0, 0.3, 0.62, 0.34, legL); mk(G.box, dark, 0, -0.3, 0, 0.3, 0.62, 0.34, legR);
  inner.add(legL, legR);
  mk(G.box, bodyMat, 0, 1.0, 0, 0.9, 0.8, 0.55, inner);
  const head = mk(G.box, headMat, 0, 1.72, 0, 0.72, 0.62, 0.62, inner);
  const eyeW = bas(0xffffff), eyeB = bas(0x111111);
  mk(G.box, eyeW, -0.17, 1.76, 0.31, 0.18, 0.2, 0.04, inner); mk(G.box, eyeW, 0.17, 1.76, 0.31, 0.18, 0.2, 0.04, inner);
  mk(G.box, eyeB, -0.15, 1.74, 0.335, 0.08, 0.11, 0.03, inner); mk(G.box, eyeB, 0.15, 1.74, 0.335, 0.08, 0.11, 0.03, inner);
  const armL = mk(G.box, bodyMat, -0.58, 1.0, 0, 0.24, 0.7, 0.3, inner);
  const armR = mk(G.box, bodyMat, 0.58, 1.0, 0, 0.24, 0.7, 0.3, inner);
  if (opts.gun) {
    armR.position.set(0.5, 1.1, 0.3); armR.scale.set(0.24, 0.3, 0.7);
    mk(G.box, lam(opts.gunColor || 0x2a2a33), 0.5, 1.15, 0.75, 0.18, 0.22, 0.7, inner);
    mk(G.box, bas(opts.gunTip || 0xfff27a), 0.5, 1.15, 1.11, 0.12, 0.12, 0.04, inner);
  }
  if (opts.horns) {
    mk(G.cone, lam(0xf2e8d0), -0.26, 2.12, 0, 0.16, 0.36, 0.16, inner);
    mk(G.cone, lam(0xf2e8d0), 0.26, 2.12, 0, 0.16, 0.36, 0.16, inner);
  }
  if (opts.crown) {
    for (let i = 0; i < 5; i++) mk(G.cone, bas(opts.crown), -0.3 + i * 0.15, 2.15, 0, 0.13, 0.3, 0.13, inner);
  }
  if (opts.shoulders) {
    mk(G.box, headMat, -0.62, 1.42, 0, 0.42, 0.3, 0.5, inner);
    mk(G.box, headMat, 0.62, 1.42, 0, 0.42, 0.3, 0.5, inner);
  }
  if (opts.helmet) {
    mk(G.box, lam(opts.helmet), 0, 2.08, -0.02, 0.8, 0.16, 0.7, inner);
    mk(G.box, lam(opts.helmet), 0, 2.0, 0.32, 0.82, 0.08, 0.12, inner);
  }
  const sh = mk(G.shadow, shadowMat, 0, 0.02, 0, 1.2, 1, 1.2, root);
  return { root, inner, legL, legR, armL, armR, head, mats: [bodyMat, headMat], shadow: sh };
}

// ---------- player ----------
const player = {
  x: 0, z: 2, r: 0.5, hp: 100, maxHp: 100, face: Math.PI, fireT: 0, dashT: 0, dashCd: 0, dashX: 0, dashZ: -1,
  inv: 0, walk: 0, dead: false, model: makeChar(0x3a7bff, 0xffd9b0, { gun: true, helmet: 0x2a55c0 }),
};
scene.add(player.model.root);
player.model.root.visible = false;

// ---------- state ----------
let state = 'boot';
let enemies = [];
let pickups = [];
let run = { coins: 0, kills: 0, time: 0 };
let shake = 0;
let msgTimer = 0;
let bossRef = null;

// ---------- input ----------
const keys = {};
const input = { x: 0, z: 0 };
let joy = { id: null, ox: 0, oy: 0, dx: 0, dy: 0 };
const JOY_R = 55;
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') { tryDash(); e.preventDefault(); }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (state === 'playing') pauseGame(); else if (state === 'paused') resumeGame(); }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('pointerdown', (e) => {
  audioUnlock();
  if (state !== 'playing') return;
  if (e.target.closest && e.target.closest('button')) return;
  if (joy.id !== null) return;
  if (e.clientX > window.innerWidth * 0.62 && e.pointerType !== 'mouse') { tryDash(); return; }
  joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.dx = joy.dy = 0;
  const b = $('joyBase'); b.style.display = 'block'; b.style.left = e.clientX + 'px'; b.style.top = e.clientY + 'px';
  $('joyKnob').style.transform = 'translate(0px,0px)';
});
window.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
  const d = Math.hypot(dx, dy);
  if (d > JOY_R) { dx = dx / d * JOY_R; dy = dy / d * JOY_R; }
  joy.dx = dx / JOY_R; joy.dy = dy / JOY_R;
  $('joyKnob').style.transform = `translate(${dx}px,${dy}px)`;
});
function endJoy(e) {
  if (e.pointerId !== joy.id) return;
  joy.id = null; joy.dx = joy.dy = 0; $('joyBase').style.display = 'none';
}
window.addEventListener('pointerup', endJoy);
window.addEventListener('pointercancel', endJoy);
$('dashBtn').addEventListener('pointerdown', (e) => { e.stopPropagation(); audioUnlock(); tryDash(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing') pauseGame(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());

function readInput() {
  let x = 0, z = 0;
  if (keys.KeyW || keys.ArrowUp) z -= 1;
  if (keys.KeyS || keys.ArrowDown) z += 1;
  if (keys.KeyA || keys.ArrowLeft) x -= 1;
  if (keys.KeyD || keys.ArrowRight) x += 1;
  x += joy.dx; z += joy.dy;
  const l = Math.hypot(x, z);
  if (l > 1) { x /= l; z /= l; }
  if (l < 0.12) { x = 0; z = 0; }
  input.x = x; input.z = z;
}

function tryDash() {
  if (state !== 'playing' || player.dead || player.dashCd > 0) return;
  let dx = input.x, dz = input.z;
  if (Math.hypot(dx, dz) < 0.1) { dx = Math.sin(player.face); dz = Math.cos(player.face); }
  const l = Math.hypot(dx, dz); player.dashX = dx / l; player.dashZ = dz / l;
  player.dashT = 0.18; player.dashCd = 1.4;
  SFX.dash(); haptic('light');
  burst(player.x, 0.4, player.z, 0x9fe8ff, 8, 3, 0.18, 0.35, 1.5);
}

// ---------- collision helpers ----------
function pushOut(ent, r) {
  for (const o of level.obstacles) {
    const dx = ent.x - o.x, dz = ent.z - o.z, min = r + o.r;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min) {
      const d = Math.sqrt(d2) || 0.001;
      ent.x = o.x + dx / d * min; ent.z = o.z + dz / d * min;
    }
  }
}
function segBlocked(x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1, len2 = dx * dx + dz * dz || 1;
  for (const o of level.obstacles) {
    let t = ((o.x - x1) * dx + (o.z - z1) * dz) / len2; t = clamp(t, 0, 1);
    const px = x1 + dx * t - o.x, pz = z1 + dz * t - o.z;
    if (px * px + pz * pz < (o.r * 0.85) ** 2) return true;
  }
  return false;
}
function hitObstacle(x, z) {
  for (const o of level.obstacles) { const dx = x - o.x, dz = z - o.z; if (dx * dx + dz * dz < o.r * o.r) return true; }
  return false;
}

// ---------- enemies ----------
function spawnEnemy(type, x, z, zone) {
  const d = EDEF[type], W = level.W, tier = level.idx;
  let opts = {}, color = d.color, head = d.head;
  if (type === 'grunt') opts = { horns: true };
  if (type === 'shooter') opts = { gun: true, gunTip: 0xff4fd8, helmet: 0x4a2a9a };
  if (type === 'brute') opts = { shoulders: true, horns: true };
  if (type === 'boss') { color = W.boss; head = new THREE.Color(W.boss).offsetHSL(0, 0, 0.15).getHex(); opts = { crown: W.accent, shoulders: true, horns: true }; }
  const m = makeChar(color, head, opts);
  m.root.scale.setScalar(d.scale);
  const hpMul = 1 + tier * 0.2, dmgMul = 1 + tier * 0.09;
  const e = {
    type, d, x, z, r: d.r, hp: d.hp * hpMul, maxHp: d.hp * hpMul, dmg: d.dmg * dmgMul,
    speed: d.speed * (1 + Math.min(tier, 20) * 0.012) * (0.9 + Math.random() * 0.2),
    atkCd: 0.6, shootCd: rand(0.8, 2), summonCd: 6, walk: Math.random() * 6, flash: 0, rise: 0.55, m, zone, strafe: Math.random() < 0.5 ? 1 : -1,
    kx: 0, kz: 0, lunge: 0,
  };
  // hp bar
  const bar = new THREE.Group();
  const bg = mk(G.barBg, bas(0x000000, { transparent: true, opacity: 0.6, depthTest: false }), 0, 0, 0, 1, 1, 1, bar);
  const fill = mk(G.barFill, bas(0xff4040, { depthTest: false, transparent: true, opacity: 1 }), -0.5, 0, 0.001, 1, 1, 1, bar);
  bg.renderOrder = 10; fill.renderOrder = 11;
  bar.position.y = 2.45 * d.scale + 0.2; bar.scale.setScalar(type === 'boss' ? 0 : Math.max(1, d.scale * 0.8)); bar.visible = false;
  scene.add(bar); e.bar = bar; e.fill = fill;
  m.root.position.set(x, -2, z);
  scene.add(m.root);
  burst(x, 0.3, z, W.accent, 14, 4, 0.2, 0.5, 5);
  enemies.push(e);
  if (zone) zone.alive++;
  if (type === 'boss') { bossRef = e; $('bossname').textContent = W.bossName; $('bossbar').classList.remove('hidden'); }
  return e;
}
function removeEnemy(e) {
  scene.remove(e.m.root); scene.remove(e.bar);
  e.m.mats.forEach((mm) => mm.dispose());
}
function killEnemy(e) {
  const c = e.d.color;
  burst(e.x, 1, e.z, e.type === 'boss' ? level.W.boss : c, e.type === 'boss' ? 60 : 16, e.type === 'boss' ? 10 : 6, 0.26 * Math.max(1, e.d.scale * 0.7), 0.8, 6);
  burst(e.x, 1, e.z, 0xffffff, 6, 4, 0.15, 0.4, 4);
  SFX.kill(); haptic('light', 90);
  shake = Math.max(shake, e.type === 'boss' ? 1.2 : 0.15);
  const coins = Math.round(e.d.coin * (1 + level.wi * 0.5));
  const n = Math.min(coins, 6);
  for (let i = 0; i < n; i++) spawnPickup('coin', e.x, e.z, Math.ceil(coins / n));
  if (Math.random() < (e.type === 'boss' ? 1 : e.type === 'brute' ? 0.35 : 0.08)) spawnPickup('heal', e.x, e.z, 30);
  run.kills++;
  if (e.zone) e.zone.alive--;
  if (e === bossRef) { bossRef = null; $('bossbar').classList.add('hidden'); }
  removeEnemy(e);
}
function damageEnemy(e, dmg, kx, kz) {
  e.hp -= dmg; e.flash = 0.06;
  if (e.type !== 'boss' && e.type !== 'brute') { e.kx += kx * 4; e.kz += kz * 4; }
  else { e.kx += kx * 1; e.kz += kz * 1; }
  e.bar.visible = e.type !== 'boss';
  SFX.hit();
  if (e.hp <= 0) { e.dead = true; }
}

function waveList(idx, waveI) {
  const wi = Math.floor(idx / 5), li = idx % 5;
  const n = Math.round(4 + waveI * 1.3 + li * 0.8 + wi * 1.6);
  const list = [];
  const w = { grunt: 5, runner: idx >= 1 ? 3 + wi : 0, shooter: idx >= 2 ? 2 + wi : 0, brute: (idx >= 3 && waveI >= 2) || wi >= 1 ? 1 + wi * 0.5 : 0 };
  const tot = Object.values(w).reduce((a, b) => a + b, 0);
  for (let i = 0; i < n; i++) {
    let r = Math.random() * tot;
    for (const k in w) { r -= w[k]; if (r <= 0) { list.push(k); break; } }
  }
  if (li === 4 && waveI === 4) { list.length = Math.min(list.length, 3 + wi); list.unshift('boss'); }
  // split into batches
  const batches = [];
  const nb = waveI >= 3 ? 3 : 2;
  const per = Math.ceil(list.length / nb);
  for (let i = 0; i < list.length; i += per) batches.push(list.slice(i, i + per));
  return batches;
}
function spawnPos(zone, behindOk) {
  for (let t = 0; t < 30; t++) {
    let z;
    const aheadMin = zone.end + 1.5, aheadMax = Math.min(player.z - 7, zone.start - 2);
    if (behindOk && Math.random() < 0.3) z = player.z + rand(7, 11);
    else if (aheadMax > aheadMin) z = rand(aheadMin, aheadMax);
    else z = rand(zone.end + 1.5, zone.end + 5);
    const x = rand(-level.halfW + 1.2, level.halfW - 1.2);
    if (Math.hypot(x - player.x, z - player.z) < 6) continue;
    if (level.obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 1.2)) continue;
    if (z > 7) continue;
    return [x, z];
  }
  return [rand(-5, 5), zone.end + 3];
}

// ---------- pickups ----------
function spawnPickup(type, x, z, val) {
  let mesh;
  if (type === 'coin') {
    mesh = mk(G.coin, lam(0xffd23f, { emissive: 0x6a4a00 }), 0, 0, 0);
    mesh.rotation.x = Math.PI / 2;
  } else {
    mesh = new THREE.Group();
    mk(G.box, bas(0xffffff), 0, 0, 0, 0.75, 0.75, 0.3, mesh);
    mk(G.box, bas(0x33dd55), 0, 0, 0.01, 0.55, 0.18, 0.32, mesh);
    mk(G.box, bas(0x33dd55), 0, 0, 0.01, 0.18, 0.55, 0.32, mesh);
  }
  const a = Math.random() * Math.PI * 2, s = rand(1.5, 4);
  const p = { type, x, z, y: 1, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: rand(4, 7), val, mesh, t: 0 };
  mesh.position.set(x, 1, z);
  scene.add(mesh); pickups.push(p);
}

// ---------- UI ----------
function showScreen(id) {
  for (const s of ['scrTitle', 'scrLevels', 'scrUpgrades', 'scrPause', 'scrWin', 'scrDead']) $(s).classList.toggle('hidden', s !== id);
}
function showMsg(html, time = 1.6) {
  const m = $('msg'); m.innerHTML = html; m.classList.add('show'); msgTimer = time;
}
function hexCss(c) { return '#' + c.toString(16).padStart(6, '0'); }
function refreshTitle() {
  $('titleCoins').textContent = save.coins;
  $('btnSound').textContent = 'SOUND: ' + (save.sound ? 'ON' : 'OFF');
  const next = Math.min(save.unlocked, TOTAL_LEVELS - 1);
  $('btnPlay').textContent = save.unlocked === 0 ? 'PLAY' : `PLAY ${Math.floor(next / 5) + 1}-${(next % 5) + 1}`;
}
function goTitle() {
  state = 'menu';
  $('hud').classList.add('hidden');
  clearEntities();
  player.model.root.visible = false;
  const prev = Math.min(save.unlocked, TOTAL_LEVELS - 1);
  if (!level || Math.floor(level.idx / 5) !== Math.floor(prev / 5)) buildLevel(prev);
  refreshTitle(); showScreen('scrTitle'); setBack(null);
}
function renderLevels(from) {
  const wl = $('worldList'); wl.innerHTML = '';
  WORLDS.forEach((W, wi) => {
    const div = document.createElement('div');
    const locked = save.unlocked < wi * 5;
    div.className = 'world' + (locked ? ' locked' : '');
    div.style.borderColor = hexCss(W.accent) + '66';
    div.innerHTML = `<div class="wname">WORLD ${wi + 1}: ${W.name.toUpperCase()}<span>${Math.max(0, Math.min(5, save.unlocked - wi * 5))}/5</span></div><div class="lvls"></div>`;
    const lv = div.querySelector('.lvls');
    for (let li = 0; li < 5; li++) {
      const idx = wi * 5 + li;
      const b = document.createElement('button');
      b.className = 'lvl' + (idx < save.unlocked ? ' done' : '') + (li === 4 ? ' boss' : '');
      b.textContent = li === 4 ? 'B' : li + 1;
      b.disabled = idx > save.unlocked;
      b.onclick = () => startLevel(idx);
      lv.appendChild(b);
    }
    wl.appendChild(div);
  });
  showScreen('scrLevels');
  setBack(from);
  $('btnLevelsBack').onclick = from;
}
function renderUpgrades(from) {
  $('upCoins').textContent = save.coins;
  const ul = $('upList'); ul.innerHTML = '';
  for (const k in UPG) {
    const u = UPG[k], lvl = save.up[k], maxed = lvl >= u.max, cost = upCost(k);
    const row = document.createElement('div'); row.className = 'up';
    row.innerHTML = `<div class="info"><div class="nm">${u.name}</div><div class="ds">${u.desc}</div><div class="pips">${Array.from({ length: u.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div></div>`;
    const b = document.createElement('button'); b.className = 'btn';
    b.innerHTML = maxed ? 'MAX' : `<span style="display:inline-flex;align-items:center;gap:5px"><i class="coin-ic"></i>${cost}</span>`;
    b.disabled = maxed || save.coins < cost;
    b.onclick = () => {
      if (save.coins < cost || maxed) return;
      save.coins -= cost; save.up[k]++; persist(); haptic('success'); SFX.coin();
      renderUpgrades(from);
    };
    row.appendChild(b); ul.appendChild(row);
  }
  showScreen('scrUpgrades');
  setBack(from);
  $('btnUpBack').onclick = from;
}

// ---------- game flow ----------
let currentIdx = 0;
function clearEntities() {
  enemies.forEach(removeEnemy); enemies = [];
  pickups.forEach((p) => scene.remove(p.mesh)); pickups = [];
  particles.clear(); pBullets.clear(); eBullets.clear();
  bossRef = null; $('bossbar').classList.add('hidden');
}
function startLevel(idx) {
  audioUnlock();
  currentIdx = idx;
  clearEntities();
  buildLevel(idx);
  player.maxHp = statHp(); player.hp = player.maxHp;
  player.x = 0; player.z = 2; player.face = Math.PI; player.dashT = 0; player.dashCd = 0; player.inv = 0; player.dead = false; player.fireT = 0;
  player.model.root.visible = true; player.model.root.rotation.set(0, Math.PI, 0); player.model.inner.rotation.set(0, 0, 0); player.model.inner.position.y = 0;
  run = { coins: 0, kills: 0, time: 0 };
  camPos.set(0, 20, 15);
  $('hud').classList.remove('hidden');
  showScreen(null);
  state = 'playing';
  setBack(pauseGame);
  $('lvlname').textContent = `WORLD ${level.wi + 1}-${level.li + 1}`;
  $('wavetext').textContent = 'Go forward';
  $('hint').textContent = matchMedia('(pointer:fine)').matches ? 'WASD / Arrows to move  ·  Space to dash  ·  Auto-fire' : 'Left side: move  ·  Right side: dash  ·  Auto-fire';
  $('hint').style.opacity = 0.85;
  showMsg(`${level.W.name.toUpperCase()}<small>WORLD ${level.wi + 1} · LEVEL ${level.li + 1}${level.li === 4 ? ' · BOSS' : ''}</small>`, 2.2);
  updateHud(true);
}
function pauseGame() {
  if (state !== 'playing') return;
  state = 'paused'; showScreen('scrPause'); setBack(resumeGame);
  joy.id = null; joy.dx = joy.dy = 0; $('joyBase').style.display = 'none';
}
function resumeGame() { if (state !== 'paused') return; state = 'playing'; showScreen(null); setBack(pauseGame); }
function levelComplete() {
  state = 'complete';
  const bonus = 20 + level.idx * 6;
  save.coins += run.coins + bonus;
  save.unlocked = Math.max(save.unlocked, Math.min(level.idx + 1, TOTAL_LEVELS));
  persist();
  SFX.clear(); haptic('success');
  const last = level.idx >= TOTAL_LEVELS - 1;
  $('winStats').innerHTML = `Kills <b>${run.kills}</b><br>Time <b>${fmtTime(run.time)}</b><br>Coins collected <b>${run.coins}</b><br>Clear bonus <b>+${bonus}</b>` + (last ? '<br><span style="color:#7dff8a">You beat every world!</span>' : '');
  $('btnNext').textContent = last ? 'PLAY AGAIN' : (level.li === 4 ? 'NEXT WORLD' : 'NEXT LEVEL');
  setTimeout(() => { $('hud').classList.add('hidden'); showScreen('scrWin'); setBack(goTitle); }, 500);
}
function playerDie() {
  player.dead = true; state = 'dying';
  burst(player.x, 1, player.z, 0x3a7bff, 30, 7, 0.25, 0.9, 6);
  player.model.root.visible = false;
  SFX.hurt(); haptic('error'); shake = 1;
  save.coins += run.coins; persist();
  setTimeout(() => {
    state = 'dead';
    $('deadStats').innerHTML = `Kills <b>${run.kills}</b><br>Waves cleared <b>${level.zones.filter((z) => z.state === 'clear').length}/5</b><br>Coins kept <b>${run.coins}</b>`;
    $('hud').classList.add('hidden'); showScreen('scrDead'); setBack(goTitle);
  }, 1100);
}
const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// buttons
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
  if (force || lastHud.hp !== hp || lastHud.max !== player.maxHp) {
    const f = hp / player.maxHp;
    $('hpfill').style.width = (f * 100) + '%';
    $('hpfill').classList.toggle('low', f < 0.3);
    $('hptext').textContent = hp;
    lastHud.hp = hp; lastHud.max = player.maxHp;
  }
  if (force || lastHud.coins !== run.coins) { $('coins').textContent = run.coins; lastHud.coins = run.coins; }
  let wt = 'Go forward';
  let ln = `WORLD ${level.wi + 1}-${level.li + 1}`;
  const active = level.zones.find((z) => z.state === 'active');
  const cleared = level.zones.filter((z) => z.state === 'clear').length;
  if (active) { wt = `WAVE ${active.i + 1}/5`; ln += ` · ${active.alive + active.queue.reduce((a, b) => a + b.length, 0)} LEFT`; }
  else if (level.portalOn) wt = 'Enter the portal';
  else if (cleared > 0) wt = `WAVE ${cleared}/5 CLEARED`;
  if (force || lastHud.wt !== wt) { $('wavetext').textContent = wt; lastHud.wt = wt; }
  if (force || lastHud.ln !== ln) { $('lvlname').textContent = ln; lastHud.ln = ln; }
  const cd = player.dashCd > 0 ? (1 - player.dashCd / 1.4) * 360 : 360;
  $('dashBtn').style.setProperty('--cd', cd + 'deg');
  if (bossRef) $('bossfill').style.width = Math.max(0, bossRef.hp / bossRef.maxHp * 100) + '%';
}

// ---------- update ----------
const camPos = new THREE.Vector3(0, 20, 15);
const camLook = new THREE.Vector3();
let menuT = 0;

function update(dt) {
  run.time += dt;
  readInput();
  const p = player;

  // --- player movement ---
  p.dashCd = Math.max(0, p.dashCd - dt);
  p.inv = Math.max(0, p.inv - dt);
  let mvx, mvz;
  if (p.dashT > 0) {
    p.dashT -= dt; mvx = p.dashX * 19; mvz = p.dashZ * 19;
    if (Math.random() < 0.6) burst(p.x, 0.6, p.z, 0x9fe8ff, 1, 0.5, 0.2, 0.25, 0.5);
  } else { mvx = input.x * 6.6; mvz = input.z * 6.6; }
  p.x += mvx * dt; p.z += mvz * dt;
  pushOut(p, p.r);
  p.x = clamp(p.x, -level.halfW + p.r, level.halfW - p.r);
  p.z = clamp(p.z, level.portalZ - 1.5, 6.5);
  for (const zn of level.zones) if (zn.state === 'active') p.z = Math.max(p.z, zn.end + 0.6);
  // any idle zone beyond a non-cleared zone? (zones activate in order)

  // --- zones ---
  for (const zn of level.zones) {
    if (zn.state === 'idle' && p.z < zn.trigger) {
      const prev = level.zones[zn.i - 1];
      if (prev && prev.state !== 'clear') continue;
      zn.state = 'active'; zn.queue = waveList(level.idx, zn.i); zn.spawnT = 0.35; zn.rise = 0;
      zn.barrier.visible = true;
      const isBoss = zn.queue[0] && zn.queue[0][0] === 'boss';
      if (isBoss) { showMsg(`BOSS<small>${level.W.bossName}</small>`, 2.0); SFX.boss(); haptic('heavy'); shake = 0.6; }
      else { showMsg(`WAVE ${zn.i + 1}`, 1.2); SFX.wave(); haptic('medium'); }
      $('hint').style.opacity = 0;
    }
    if (zn.state === 'active') {
      zn.rise = Math.min(1, zn.rise + dt * 3);
      zn.barrier.position.y = -3.2 + 3.2 * easeOut(zn.rise);
      zn.bmat.opacity = 0.28 + Math.sin(run.time * 6) * 0.08;
      zn.spawnT -= dt;
      if (zn.queue.length && (zn.spawnT <= 0 || zn.alive <= 1)) {
        const batch = zn.queue.shift();
        for (const t of batch) { const [x, z] = spawnPos(zn, zn.i >= 2 && t !== 'boss'); spawnEnemy(t, x, z, zn); }
        zn.spawnT = 4.2;
      }
      if (!zn.queue.length && zn.alive <= 0) {
        zn.state = 'clear'; zn.rise = 1;
        if (zn.i === 4) { level.portalOn = true; showMsg('ALL WAVES CLEARED<small>Find the portal</small>', 2); }
        else showMsg('WAVE CLEARED', 1.2);
        SFX.clear(); haptic('success');
      }
    }
    if (zn.state === 'clear' && zn.barrier.visible) {
      zn.rise -= dt * 2.5;
      zn.barrier.position.y = -3.2 + 3.2 * Math.max(0, zn.rise);
      if (zn.rise <= 0) zn.barrier.visible = false;
    }
  }

  // --- auto aim + fire ---
  p.fireT -= dt;
  let target = null, best = 15 * 15;
  for (const e of enemies) {
    if (e.rise > 0 || e.dead) continue;
    const dx = e.x - p.x, dz = e.z - p.z, d2 = dx * dx + dz * dz;
    if (d2 < best && !segBlocked(p.x, p.z, e.x, e.z)) { best = d2; target = e; }
  }
  if (target) {
    p.face = lerpAngle(p.face, Math.atan2(target.x - p.x, target.z - p.z), Math.min(1, dt * 18));
    if (p.fireT <= 0 && p.dashT <= 0) {
      p.fireT = statRate();
      const gx = p.x + Math.sin(p.face) * 1.0 + Math.cos(p.face) * 0.5, gz = p.z + Math.cos(p.face) * 1.0 - Math.sin(p.face) * 0.5;
      const ang = Math.atan2(target.x - gx, target.z - gz) + rand(-0.04, 0.04);
      const b = pBullets.get();
      b.x = gx; b.z = gz; b.y = 1.15; b.vx = Math.sin(ang) * 30; b.vz = Math.cos(ang) * 30; b.life = 0.7; b.dmg = statDmg() * rand(0.9, 1.1);
      burst(gx, 1.15, gz, 0xfff27a, 2, 1.5, 0.14, 0.12, 0.5);
      SFX.shoot();
    }
  } else if (Math.hypot(input.x, input.z) > 0.1) {
    p.face = lerpAngle(p.face, Math.atan2(input.x, input.z), Math.min(1, dt * 12));
  }

  // --- player bullets ---
  for (const b of pBullets.items) {
    if (!b.on) continue;
    b.x += b.vx * dt; b.z += b.vz * dt; b.life -= dt;
    if (b.life <= 0 || hitObstacle(b.x, b.z)) { b.on = false; burst(b.x, b.y, b.z, 0xfff27a, 3, 2, 0.1, 0.2, 1); continue; }
    for (const e of enemies) {
      if (e.dead || e.rise > 0) continue;
      const dx = b.x - e.x, dz = b.z - e.z, rr = e.r + 0.25;
      if (dx * dx + dz * dz < rr * rr) {
        const l = Math.hypot(b.vx, b.vz);
        damageEnemy(e, b.dmg, b.vx / l, b.vz / l);
        burst(b.x, b.y, b.z, 0xffffff, 4, 3, 0.12, 0.25, 2);
        b.on = false; break;
      }
    }
  }

  // --- enemies ---
  for (const e of enemies) {
    if (e.dead) continue;
    e.flash -= dt;
    const em = e.flash > 0 ? 0x5a5a5a : 0x000000;
    e.m.mats[0].emissive.setHex(em); e.m.mats[1].emissive.setHex(em);
    if (e.rise > 0) {
      e.rise -= dt;
      e.m.root.position.set(e.x, -2.2 * Math.max(0, e.rise / 0.55), e.z);
      continue;
    }
    const dx = p.x - e.x, dz = p.z - e.z, dist = Math.hypot(dx, dz) || 0.001;
    const nx = dx / dist, nz = dz / dist;
    let vx = 0, vz = 0;
    e.atkCd -= dt; e.shootCd -= dt;
    if (e.type === 'shooter') {
      const R = e.d.ranged;
      if (dist > R.keep + 1.5) { vx = nx; vz = nz; }
      else if (dist < R.keep - 2) { vx = -nx; vz = -nz; }
      vx += -nz * e.strafe * 0.6; vz += nx * e.strafe * 0.6;
      if (Math.random() < dt * 0.4) e.strafe *= -1;
      if (e.shootCd <= 0 && dist < R.range && !p.dead && !segBlocked(e.x, e.z, p.x, p.z)) {
        e.shootCd = R.rate * rand(0.85, 1.2);
        fireEnemyBullet(e.x + nx * 0.8, e.z + nz * 0.8, Math.atan2(dx, dz), R.speed, e.dmg);
      }
    } else if (e.type === 'boss') {
      vx = nx * 0.8; vz = nz * 0.8;
      if (e.shootCd <= 0) {
        const enraged = e.hp < e.maxHp * 0.5;
        e.shootCd = enraged ? 1.6 : 2.3;
        const n = enraged ? 14 : 10, base = Math.atan2(dx, dz);
        for (let i = 0; i < n; i++) fireEnemyBullet(e.x, e.z, base + (i / n) * Math.PI * 2, 8, e.dmg * 0.6);
        e.lunge = 0.25; shake = Math.max(shake, 0.25);
      }
      e.summonCd -= dt;
      if (e.summonCd <= 0 && enemies.length < 12) {
        e.summonCd = 7;
        for (let i = 0; i < 2; i++) { const a = Math.random() * 6.28; const sx = clamp(e.x + Math.cos(a) * 3, -level.halfW + 1, level.halfW - 1), sz = e.z + Math.sin(a) * 3; spawnEnemy(Math.random() < 0.5 ? 'runner' : 'grunt', sx, sz, e.zone); }
      }
    } else { vx = nx; vz = nz; }
    // separation
    for (const o of enemies) {
      if (o === e || o.dead || o.rise > 0) continue;
      const sx = e.x - o.x, sz = e.z - o.z, d2 = sx * sx + sz * sz, min = e.r + o.r;
      if (d2 < min * min && d2 > 0.0001) { const d = Math.sqrt(d2); vx += sx / d * 0.9; vz += sz / d * 0.9; }
    }
    const vl = Math.hypot(vx, vz);
    const moving = vl > 0.05 && (e.type !== 'shooter' || true);
    if (vl > 1) { vx /= vl; vz /= vl; }
    const stop = e.type !== 'shooter' && dist < e.r + p.r + 0.15;
    if (!stop) { e.x += vx * e.speed * dt; e.z += vz * e.speed * dt; }
    e.x += e.kx * dt; e.z += e.kz * dt; e.kx *= Math.pow(0.001, dt); e.kz *= Math.pow(0.001, dt);
    pushOut(e, e.r);
    e.x = clamp(e.x, -level.halfW + e.r, level.halfW - e.r);
    if (e.zone && e.zone.state === 'active') e.z = Math.max(e.z, e.zone.end + 0.4);
    // melee
    if (e.type !== 'shooter' && dist < e.r + p.r + 0.35 && e.atkCd <= 0 && !p.dead) {
      e.atkCd = e.type === 'runner' ? 0.7 : 1.0; e.lunge = 0.2;
      damagePlayer(e.dmg, nx, nz);
    }
    // anim
    e.walk += dt * (moving ? 10 : 2);
    const sw = moving ? Math.sin(e.walk) * 0.6 : 0;
    e.m.legL.rotation.x = sw; e.m.legR.rotation.x = -sw;
    e.m.armL.rotation.x = -sw * 0.7; if (e.type !== 'shooter') e.m.armR.rotation.x = sw * 0.7;
    if (e.lunge > 0) { e.lunge -= dt; e.m.inner.rotation.x = Math.sin((e.lunge / 0.2) * Math.PI) * 0.35; } else e.m.inner.rotation.x = 0;
    e.m.root.position.set(e.x, Math.abs(Math.sin(e.walk)) * 0.06, e.z);
    e.m.root.rotation.y = Math.atan2(dx, dz);
    e.bar.position.x = e.x; e.bar.position.z = e.z;
    e.bar.quaternion.copy(camera.quaternion);
    e.fill.scale.x = Math.max(0, e.hp / e.maxHp);
  }
  for (let i = enemies.length - 1; i >= 0; i--) if (enemies[i].dead) { killEnemy(enemies[i]); enemies.splice(i, 1); }

  // --- enemy bullets ---
  for (const b of eBullets.items) {
    if (!b.on) continue;
    b.x += b.vx * dt; b.z += b.vz * dt; b.life -= dt;
    if (b.life <= 0 || hitObstacle(b.x, b.z) || Math.abs(b.x) > level.halfW + 1) { b.on = false; burst(b.x, b.y, b.z, 0xff4fd8, 3, 2, 0.1, 0.2, 1); continue; }
    const dx = b.x - p.x, dz = b.z - p.z;
    if (!p.dead && dx * dx + dz * dz < 0.55 * 0.55) {
      b.on = false; const l = Math.hypot(b.vx, b.vz);
      damagePlayer(b.dmg, b.vx / l, b.vz / l);
    }
  }

  // --- pickups ---
  for (let i = pickups.length - 1; i >= 0; i--) {
    const k = pickups[i];
    k.t += dt;
    const dx = p.x - k.x, dz = p.z - k.z, d = Math.hypot(dx, dz);
    if (k.t > 0.45 && d < 3.8 && !p.dead) {
      const sp = 16; k.x += dx / d * sp * dt; k.z += dz / d * sp * dt; k.y += (1 - k.y) * dt * 8;
    } else {
      k.vy -= 18 * dt; k.y += k.vy * dt; k.x += k.vx * dt; k.z += k.vz * dt;
      if (k.y < 0.45) { k.y = 0.45; k.vy = Math.abs(k.vy) * 0.3; k.vx *= 0.6; k.vz *= 0.6; }
      k.x = clamp(k.x, -level.halfW + 0.5, level.halfW - 0.5);
    }
    k.mesh.position.set(k.x, k.y + (k.t > 0.8 ? Math.sin(k.t * 4) * 0.1 : 0), k.z);
    if (k.type === 'coin') k.mesh.rotation.z += dt * 5; else k.mesh.rotation.y += dt * 2.5;
    if (k.t > 0.45 && d < 0.8) {
      if (k.type === 'coin') { run.coins += k.val; SFX.coin(); }
      else { p.hp = Math.min(p.maxHp, p.hp + k.val); SFX.heal(); burst(p.x, 1, p.z, 0x33dd55, 10, 3, 0.18, 0.5, 3); }
      scene.remove(k.mesh); pickups.splice(i, 1);
    }
  }

  // --- portal ---
  if (level.portalOn) {
    level.ringMat.color.setHex(level.W.accent); level.ringMat.emissive.setHex(level.W.accent); level.ringMat.emissiveIntensity = 0.5;
    level.discMat.opacity = 0.45 + Math.sin(run.time * 5) * 0.15;
    level.ring.rotation.z += dt * 1.5;
    if (Math.random() < dt * 30) burst(rand(-1.4, 1.4), rand(0.5, 3.5), level.portalZ, level.W.accent, 1, 1, 0.15, 0.6, 1);
    if (!p.dead && Math.abs(p.x) < 2 && Math.abs(p.z - level.portalZ) < 1.6) { levelComplete(); return; }
  }

  // --- player model anim ---
  const pm = p.model;
  const mv = Math.hypot(input.x, input.z);
  p.walk += dt * (mv > 0.1 ? 11 : 0);
  const sw = mv > 0.1 ? Math.sin(p.walk) * 0.7 : 0;
  pm.legL.rotation.x = sw; pm.legR.rotation.x = -sw; pm.armL.rotation.x = -sw * 0.6;
  pm.root.position.set(p.x, mv > 0.1 ? Math.abs(Math.sin(p.walk)) * 0.07 : 0, p.z);
  pm.root.rotation.y = p.face;
  pm.inner.rotation.x = p.dashT > 0 ? 0.35 : 0;
  const blink = p.inv > 0 && Math.floor(p.inv * 20) % 2 === 0;
  pm.mats[0].emissive.setHex(blink ? 0xff3030 : 0x000000);
}

function fireEnemyBullet(x, z, ang, speed, dmg) {
  const b = eBullets.get();
  b.x = x; b.z = z; b.y = 1.1; b.vx = Math.sin(ang) * speed; b.vz = Math.cos(ang) * speed; b.life = 3; b.dmg = dmg;
  SFX.eshoot();
}
function damagePlayer(dmg, kx, kz) {
  const p = player;
  if (p.dead || p.inv > 0 || p.dashT > 0) return;
  p.hp -= dmg; p.inv = 0.4;
  p.x += kx * 0.5; p.z += kz * 0.5;
  shake = Math.max(shake, 0.35);
  const fx = $('dmgfx'); fx.style.opacity = 0.55; setTimeout(() => { fx.style.opacity = 0; }, 90);
  SFX.hurt(); haptic('medium', 120);
  if (p.hp <= 0) { p.hp = 0; playerDie(); }
}
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ---------- effects/camera ----------
function updateFx(dt) {
  particles.sync((it, o) => {
    it.life -= dt;
    if (it.life <= 0) { it.on = false; o.position.set(0, -100, 0); o.scale.setScalar(0.0001); return; }
    it.vy -= it.g * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt;
    if (it.y < 0.05) { it.y = 0.05; it.vy *= -0.3; it.vx *= 0.7; it.vz *= 0.7; }
    it.rx += dt * 8;
    o.position.set(it.x, it.y, it.z); o.rotation.set(it.rx, it.ry, 0);
    o.scale.setScalar(it.s * (it.life / it.max));
  });
  pBullets.sync((it, o) => { o.position.set(it.x, it.y, it.z); o.rotation.set(0, Math.atan2(it.vx, it.vz), 0); o.scale.set(0.22, 0.22, 0.55); });
  eBullets.sync((it, o) => { o.position.set(it.x, it.y, it.z); o.rotation.set(0, 0, 0); o.scale.setScalar(0.36 + Math.sin(run.time * 20 + it.idx) * 0.05); });
  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) $('msg').classList.remove('show'); }
}
function updateCamera(dt) {
  const portrait = camera.aspect < 0.9;
  if (state === 'menu') {
    menuT += dt * 0.15;
    const cz = -24;
    camera.position.set(Math.sin(menuT) * 16, 11, cz + Math.cos(menuT) * 16);
    camera.lookAt(0, 0, cz);
    return;
  }
  const ox = 0, oy = portrait ? 21 : 15.5, oz = portrait ? 12 : 10.5;
  const tx = player.x * (portrait ? 0.55 : 0.8) + ox, ty = oy, tz = player.z + oz;
  const k = 1 - Math.pow(0.0005, dt);
  camPos.x += (tx - camPos.x) * k; camPos.y += (ty - camPos.y) * k; camPos.z += (tz - camPos.z) * k;
  shake = Math.max(0, shake - dt * 2.5);
  const s = shake * shake * 0.6;
  camera.position.set(camPos.x + rand(-s, s), camPos.y + rand(-s, s), camPos.z + rand(-s, s));
  camLook.set(camPos.x, 0, camPos.z - oz - (portrait ? 5 : 3.5));
  camera.lookAt(camLook);
}

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state === 'playing') update(dt);
  if (state === 'playing' || state === 'dying' || state === 'complete') updateHud();
  if (state !== 'paused') updateFx(dt);
  if (level) updateCamera(dt);
  renderer.render(scene, camera);
}

// ---------- boot ----------
(async function boot() {
  tgSetup();
  await loadSave();
  const name = inTG && tg.initDataUnsafe && tg.initDataUnsafe.user ? tg.initDataUnsafe.user.first_name : '';
  if (name) $('greet').textContent = `Ready, ${name}? Clear the waves. Reach the portal.`;
  goTitle();
  $('loading').classList.add('hidden');
  requestAnimationFrame(frame);
})();

// debug hooks (used for automated testing)
window.__sz = { get state() { return state; }, player, get enemies() { return enemies; }, get level() { return level; }, startLevel, save, input, keys };
