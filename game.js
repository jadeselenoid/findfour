'use strict';
const $ = id => document.getElementById(id);
const frame = $('frame'), view = $('view'), g = view.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const img = {};
const files = ['Kota', 'Bureau', 'Perabot', 'Four/Jalan', 'Four/Diam', 'Four/Dipipisin', 'Four/Kepentung'];
for (const c of ['Tris', 'Ael', 'Ein']) files.push(c + '/Jalan', c + '/Diam', c + '/Pipis');
const loaded = Promise.all(files.map(f => new Promise((ok, no) => {
  const i = img[f] = new Image();
  i.onload = ok; i.onerror = () => no(new Error('Gagal memuat ' + f));
  i.src = 'assets/' + f + '.png';
})));

const SPOTS = {
  arsip:   { empty: 'Isinya map. Semuanya berlabel "Penting Banget Sumpah".', found: 'Mohon maaf, arsip atas nama Four sedang tidak tersedia.' },
  kardus:  { empty: 'Kardus kosong, kardus kosong, kaus kaki sebelah. Baunya masih aktif.', found: 'Paket ini belum dibayar. Mohon kembalikan ke pengirim.' },
  server:  { empty: 'Panas, berdengung, banyak pikiran. Tapi bukan Four.', found: 'Bip. Bip. Baik, penyamaran saya gagal.' },
  tirai:   { empty: 'Di balik tirai ada tirai lagi. Capek.', found: 'Mohon maaf, dokter sedang tidak di tempat.' },
  loker:   { empty: 'Jaket hitam dua belas biji. Nggak ada yang wangi.', found: 'Mohon ditutup kembali. Saya belum selesai bersembunyi.' },
  ranjang: { empty: 'Ternyata guling. Padahal udah deg-degan.', found: 'Izin lima menit lagi. Saya sedang rapat.' },
  peti:    { empty: 'Kaleng jagung. Kedaluwarsa dari zaman faksi.', found: 'Perkenalkan, saya jagung.' },
  sampah:  { empty: 'Kulit pisang. Kok masih anget.', found: 'Situasi ini dapat saya jelaskan secara tertulis.' },
};

const DOOR = [510, 164], START = [289, 600], BACK = [510, 181];
const [LX, LY] = MAP.lobby;
const ROW = { down: 0, left: 1, right: 2, up: 3 };
const cityBits = Uint8Array.from(atob(MAP.city), c => c.charCodeAt(0));
const spots = MAP.objs.filter(o => o.spot);
const dark = MAP.rooms.map(() => 1);
let state = 'load', place = 'city', who = 'Tris';
let W = 320, H = 208, S = 3;
let cam = { x: 0, y: 0, z: 1 }, shake = 0, clock = 0;
let hero = { x: 0, y: 0, dir: 'down', walk: 0, moving: false };
let four = null, hideout = null, near = null, scene = null, bits = [], pick = 0, lastSpot = null;
const keys = new Set(), pad = { x: 0, y: 0 };

const touchy = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1 && innerWidth < 1000;
document.body.classList.toggle('touch', touchy);
function fit() {
  const vw = innerWidth, vh = innerHeight, flat = vh <= 500;
  const top = document.querySelector('h1').offsetHeight;
  const below = touchy && !flat ? 178 + 14 : flat ? 12 : 20;
  const roomH = vh - top - 14 - below - 14;
  const side = touchy && flat ? 160 : Math.max(16, vw * .07);
  let w = Math.min(vw - side * 2, 1080), h = Math.min(roomH, vw < vh ? w * 1.2 : w * .64);
  if (vw >= vh) w = Math.min(w, h * 1.75);
  S = Math.max(flat ? 1 : 2, Math.round(Math.min(w / 300, h / 170)));
  if (w < 600 && !flat) S = 2;
  W = Math.floor(w / S); H = Math.floor(h / S);
  view.width = W; view.height = H;
  view.style.width = frame.style.width = W * S + 'px';
  view.style.height = frame.style.height = H * S + 'px';
  g.imageSmoothingEnabled = false;
}
addEventListener('resize', fit);

function blocked(x, y) {
  if (place === 'city') {
    if (y > 634) return true;
    for (const [a, b] of [[-4, -4], [4, -4], [-4, 0], [4, 0]]) {
      const cx = (x + a) >> 2, cy = (y + b) >> 2;
      if (cx < 0 || cy < 0 || cx > 159 || cy > 159 || !(cityBits[cy * 20 + (cx >> 3)] & (128 >> (cx & 7)))) return true;
    }
    return false;
  }
  return MAP.solids.some(s => x + 5 > s[0] && x - 5 < s[2] && y > s[1] && y - 5 < s[3]);
}

function setState(s) { state = s; frame.dataset.state = s; keys.clear(); setPad(0, 0); }
const wait = ms => new Promise(r => setTimeout(r, ms));
async function wipe(mid, text = '', hold = 0) {
  const el = $('wipe'); el.firstElementChild.textContent = text; el.classList.remove('off');
  await wait(320 + hold); mid(); await wait(60); el.classList.add('off');
}
let capTimer = 0, capHide = 0;
function caption(t, ms = 2600) {
  const c = $('caption'); c.textContent = t; c.classList.add('on');
  clearTimeout(capTimer); clearTimeout(capHide); capHide = setTimeout(() => c.classList.remove('on'), ms);
}
const hush = () => $('caption').classList.remove('on');

function toSelect() {
  $('win').hidden = $('dialog').hidden = true; $('boom').classList.remove('on');
  place = 'city'; four = scene = near = null; bits = []; cam.z = 1;
  setState('select'); choose(who);
}
function choose(name) {
  who = name;
  for (const b of $('slots').children) b.classList.toggle('on', b.dataset.who === name);
}
async function begin(name) {
  if (state !== 'select') return;
  choose(name); setState('busy');
  const free = spots.filter(s => s !== lastSpot);
  hideout = lastSpot = free[Math.floor(Math.random() * free.length)];
  await wipe(() => {
    frame.dataset.state = 'play';
    hero = { x: START[0], y: START[1] - 4, dir: 'up', walk: 0, moving: false }; place = 'city'; snap();
  });
  setState('play');
  caption('Katanya intel bernama Tutut Perkutut dan Ryulnih, Four ngumpet di The Bureau.', 7000);
}
async function travel(to) {
  setState('busy'); hush(); 
  await wipe(() => {
    place = to;
    if (to === 'bureau') { hero.x = LX + 160; hero.y = LY + 192; hero.dir = 'up'; dark.fill(1); }
    else { hero.x = BACK[0]; hero.y = BACK[1]; hero.dir = 'down'; }
    snap();
  });
  setState('play');
  if (to === 'city') return caption('Lho, kok keluar? Four masih di dalam.');
  caption('Four, pspspsps. Di mana kamu?', 3000);
  capTimer = setTimeout(() => state === 'play' && place === 'bureau' && caption('Kayaknya ada kucing garong lewat.', 3000), 3300);
}

function say(text, name = 'Four') { $('speaker').textContent = name; $('line').textContent = text; $('choices').hidden = true; $('dialog').hidden = false; }
function check() {
  if (state !== 'play' || !near) return;
  const s = near;
  if (s !== hideout) { s.shakeAt = clock; caption(SPOTS[s.spot].empty); return; }
  found(s);
}
async function found(s) {
  setState('busy'); hush(); s.shakeAt = clock; 
  await wait(450);
  const im = MAP.atlas[s.s], cx = s.x + im[2] / 2;
  const tries = [[cx, s.b + 8], [s.x - 9, s.b - 2], [s.x + im[2] + 9, s.b - 2], [cx - 14, s.b + 8], [cx + 14, s.b + 8]].filter(p => !blocked(...p));
  tries.sort((a, b) => Math.hypot(b[0] - hero.x, b[1] - hero.y) > 15 ? 1 : -1);
  const p = tries[0] || [hero.x, hero.y];
  four = { x: p[0], y: p[1], dir: 'down', hop: clock };
  for (const [dx, dy] of [[0, 0], [20, 0], [-20, 0], [0, 20], [26, 6], [-26, 6]]) {
    const x = p[0] + dx, y = p[1] + dy;
    const start = dx || dy ? [x, y] : [hero.x, hero.y];
    if (Math.hypot(start[0] - p[0], start[1] - p[1]) >= 15 && !blocked(...start)) { hero.x = start[0]; hero.y = start[1]; break; }
  }
  const ax = four.x - hero.x, ay = four.y - hero.y;
  hero.dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : ay > 0 ? 'down' : 'up';
  hero.alert = clock; 
  await wait(900);
  say(SPOTS[s.spot].found); 
  await wait(500); setState('talk'); $('choices').hidden = false; aim(0);
}
function aim(n) { pick = n; [...$('choices').children].forEach((b, i) => b.classList.toggle('on', i === n)); }

async function finish(act) {
  if (state !== 'talk') return;
  setState('busy'); $('dialog').hidden = true;
  await wipe(() => {
    place = 'bureau'; dark.fill(1); dark[4] = 0;
    scene = { act, t: 0, cues: new Set() }; four = null;
  }, 'Four digotong ke lobby oleh Outliers yang ngambeq.', 2600);
  setState('scene');
}
function win() {
  setState('win'); $('dialog').hidden = true; $('win').hidden = false;
  
  $('gift').focus({ preventScroll: true });
}

const F1 = { x: LX + 186, y: LY + 156 }, F2 = { x: LX + 166, y: LY + 152 };
function cue(name, at, fn) { if (scene.t >= at && !scene.cues.has(name)) { scene.cues.add(name); fn(); } }
function drops(x, y, n, col) {
  for (let i = 0; i < n; i++) bits.push({ x: x + Math.random() * 12 - 6, y: y - Math.random() * 14, vx: (Math.random() - .5) * 90, vy: -30 - Math.random() * 60, life: .5 + Math.random() * .3, floor: y + 2, col });
}
function runScene(dt) {
  const s = scene; s.t += dt * 1000; const t = s.t;
  if (s.act === 'pipis') {
    cue('a', 250, () => { say('Izin bertanya, mengapa Anda naik peti?'); });
    cue('b', 1900, () => { $('dialog').hidden = true; });
    cue('c', 3300, () => say('Terima kasih. Hangat sekali.'));
    cue('d', 5300, () => $('dialog').hidden = true);
    if (t > 6100 && t < 7100) { if (Math.random() < dt * 40) drops(F1.x, F1.y - 6, 2, Math.random() < .5 ? '#ffd23a' : '#fff0a0'); }
    
    cue('f', 7300, () => { say('Curah hujan di dalam ruangan hari ini cukup tinggi.'); });
    cue('g', 9900, () => $('dialog').hidden = true);
    cue('z', 12400, win);
  } else {
    cue('a', 250, () => { say('Maaf, apakah itu dayung?'); });
    cue('b', 1700, () => { $('dialog').hidden = true; });
    cue('c', 2060, () => { shake = calm ? 0 : .4; $('boom').classList.add('on'); });
    cue('d', 3000, () => $('boom').classList.remove('on'));
    
    cue('f', 5700, () => { shake = calm ? 0 : .2; drops(F2.x + 4, F2.y, 8, '#a79281'); });
    cue('g', 6500, () => say('Per hari ini, mohon panggil saya Five.'));
    cue('h', 9100, () => $('dialog').hidden = true);
    cue('z', 11600, win);
  }
}
function strip(name, f, x, y) { g.drawImage(img[name], f * 40, 0, 40, 36, x - 20, y - 32, 40, 36); }
function drawScene() {
  const t = scene.t, n = Math.floor(t / 145);
  if (scene.act === 'pipis') {
    const p = { x: F1.x - 27, y: F1.y - 21 }, on = t > 1900 && t < 5300;
    const c = MAP.atlas.crate;
    shadow(p.x, F1.y, 14); g.drawImage(img.Perabot, ...c, p.x - 13, F1.y - 30, 26, 30);
    if (on) {
      const f = t < 2050 ? 0 : 1 + n % 5;
      g.drawImage(img[who + '/Pipis'], f * 40, 0, 29, 33, p.x - 20, p.y - 32, 29, 33);
    } else person(who, p.x, p.y, 'down', 0, false);
    if (t < 2050) { shadow(F1.x, F1.y); person('Four', F1.x, F1.y, t < 1900 ? 'left' : 'down', 0, false); }
    else if (on) strip('Four/Dipipisin', n % 4, F1.x, F1.y);
    else {
      const wig = t > 6100 && t < 7100 && !calm ? (Math.floor(t / 50) % 2 ? 1 : -1) : 0;
      strip('Four/Dipipisin', 4 + Math.floor(t / 300) % 2, F1.x + wig, F1.y);
    }
  } else {
    const hit = 1700, up = Math.min(1, Math.max(0, (t - hit) / 340)), down = Math.min(1, Math.max(0, (t - hit - 1000) / 160));
    const jump = Math.sin(up * Math.PI / 2) * 19 * (1 - down * down);
    const hx = F2.x + 27 - Math.round(up * 6) + Math.round(down * 6) + (t > 5700 ? Math.min(6, (t - 5700) / 40) : 0);
    shadow(hx, F2.y); shadow(F2.x, F2.y, t > 5700 ? 14 : 7);
    if (t < hit + 360) person('Four', F2.x, F2.y, t < hit - 200 ? 'right' : 'down', 0, false);
    else if (t < 3900) {
      const f = t < hit + 560 ? 2 : t < hit + 1000 ? 3 : 4 + Math.floor(t / 180) % 2;
      strip('Four/Kepentung', f, F2.x, F2.y);
    } else if (t < 5700) {
      const u = (t - 3900) / 1800, d = ['down', 'left', 'up', 'right'][Math.floor(u * u * 26) % 4];
      person('Four', F2.x + Math.round(Math.sin(u * 14) * 2), F2.y, d, Math.floor(t / 90) % 4, true);
      stars(F2.x, F2.y - 27, t);
    } else {
      g.save(); g.translate(F2.x + 11, F2.y - 1); g.rotate(-Math.PI / 2);
      g.drawImage(img['Four/Diam'], 0, 0, 16, 24, -1, -23, 16, 24); g.restore();
      stars(F2.x - 9, F2.y - 17, t);
    }
    person(who, hx, F2.y - Math.round(jump), t > 5700 ? 'down' : 'left', 0, false);
    if (t < hit + 360 || t >= hit + 1000) {
      const a = t < hit ? 90 : t < hit + 200 ? 120 : t < hit + 290 ? 45 : t < hit + 360 ? 15 : 90;
      g.save(); g.translate(hx - (t < hit || t >= hit + 1000 ? 8 : 3), F2.y - 7 - Math.round(jump)); g.rotate(a * Math.PI / 180);
      g.drawImage(img['Four/Kepentung'], 16, 0, 20, 6, -18, -3, 20, 6); g.restore();
    }
  }
}
function stars(x, y, t) {
  for (let i = 0; i < 3; i++) {
    const a = t / 260 + i * 2.09, sx = Math.round(x + Math.cos(a) * 10), sy = Math.round(y + Math.sin(a) * 3);
    g.fillStyle = '#ffd23a'; g.fillRect(sx - 1, sy, 3, 1); g.fillRect(sx, sy - 1, 1, 3); g.fillStyle = '#fff6c0'; g.fillRect(sx, sy, 1, 1);
  }
}

function person(name, x, y, dir, f, moving) {
  x = Math.round(x) - 8; y = Math.round(y) - 23;
  if (!moving && dir === 'down') g.drawImage(img[name + '/Diam'], (Math.floor(clock * 2) % 2) * 16, 0, 16, 24, x, y, 16, 24);
  else g.drawImage(img[name + '/Jalan'], (moving ? f : 0) * 16, ROW[dir] * 24, 16, 24, x, y, 16, 24);
}
function shadow(x, y, r = 7) { g.fillStyle = 'rgba(49,26,46,.28)'; x = Math.round(x); y = Math.round(y); g.fillRect(x - r, y - 1, r * 2, 2); g.fillRect(x - r + 2, y - 2, r * 2 - 4, 4); }
function hop(o) { const k = (clock - o.hop) / .35; return k < 1 ? Math.round(Math.sin(k * Math.PI) * 9) : 0; }
function camGoal() {
  if (scene) { const c = scene.act === 'pipis' ? [F1.x - 13, F1.y - 10] : [F2.x + 12, F2.y - 16]; return [c[0], c[1], 2]; }
  if (four) return [(hero.x + four.x) / 2, Math.max(hero.y, four.y) - 10 + H * .2, 1];
  return [hero.x, hero.y - 10, 1];
}
function clampCam(x, y, z) {
  const mw = place === 'city' ? 640 : MAP.w, mh = place === 'city' ? 640 : MAP.h, vw = W / z, vh = H / z;
  const c = (v, m, s) => m <= s ? (m - s) / 2 : Math.max(0, Math.min(m - s, v - s / 2));
  return [c(x, mw, vw), four ? y - vh / 2 : c(y, mh, vh)];
}
function snap() { const [x, y, z] = camGoal(); cam.z = z;[cam.x, cam.y] = clampCam(x, y, z); }

function draw() {
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#1d1020'; g.fillRect(0, 0, W, H);
  let cx = Math.round(cam.x * cam.z) / cam.z, cy = Math.round(cam.y * cam.z) / cam.z;
  if (shake > 0) { cx += Math.round(Math.random() * 4 - 2); cy += Math.round(Math.random() * 4 - 2); }
  g.setTransform(cam.z, 0, 0, cam.z, -cx * cam.z, -cy * cam.z);
  if (place === 'city') drawCity(); else drawBureau();
  for (const b of bits) { g.fillStyle = b.col; g.fillRect(Math.round(b.x), Math.round(b.y), 1, 2); }
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (place === 'city' && state === 'play') arrow(cx, cy);
}
function drawCity() {
  g.drawImage(img.Kota, 0, 0);
  g.fillStyle = 'rgba(214,232,226,.8)';
  for (const [x, y, p] of [[358, 60, 0], [345, 110, 1], [340, 135, 2.4], [372, 235, .6], [402, 262, 1.8], [405, 340, .2], [380, 380, 2.1], [378, 455, 1.2], [412, 505, 2.8], [425, 560, .9], [400, 20, 1.6]]) {
    const k = (clock * .6 + p) % 3; if (k < 1) g.fillRect(x + Math.round(k * 4), y + Math.round(k * 5), k < .5 ? 4 : 2, 1);
  }
  for (const x of [485, 497]) for (let i = 0; i < 3; i++) {
    const k = (clock * .35 + i / 3 + x * .01) % 1; g.fillStyle = `rgba(225,220,225,${.5 * (1 - k)})`;
    const r = 2 + Math.round(k * 4); g.fillRect(Math.round(x + Math.sin(k * 5) * 3), Math.round(248 - k * 26), r, r);
  }
  if (state === 'select') return;
  shadow(hero.x, hero.y); person(who, hero.x, hero.y, hero.dir, Math.floor(hero.walk / .14) % 4, hero.moving);
}
function arrow(cx, cy) {
  let x = DOOR[0] - cx, y = DOOR[1] - 32 - cy, d = 'down';
  if (x < 8 || x > W - 8 || y < 8 || y > H - 12) {
    const ux = x - W / 2, uy = y - H / 2;
    d = Math.abs(ux) * H > Math.abs(uy) * W ? (ux > 0 ? 'right' : 'left') : uy > 0 ? 'down' : 'up';
    x = Math.max(12, Math.min(W - 12, x)); y = Math.max(12, Math.min(H - 12, y));
  }
  const b = Math.floor(clock * 3) % 2;
  g.save(); g.translate(Math.round(x), Math.round(y)); g.rotate({ down: 0, left: 1, up: 2, right: 3 }[d] * Math.PI / 2); g.translate(0, b * 2);
  g.fillStyle = '#311a2e'; g.fillRect(-3, -7, 6, 6); g.fillRect(-7, -2, 14, 3); g.fillRect(-5, 1, 10, 2); g.fillRect(-3, 3, 6, 2); g.fillRect(-1, 5, 2, 1);
  g.fillStyle = '#ffd23a'; g.fillRect(-2, -6, 4, 6); g.fillRect(-6, -1, 12, 1); g.fillRect(-4, 0, 8, 2); g.fillRect(-2, 2, 4, 2);
  g.restore();
}
function drawBureau() {
  g.drawImage(img.Bureau, 0, 0);
  const list = MAP.objs.map(o => [o.b, () => drawObj(o)]);
  if (scene) list.push([LY + 157, drawScene]);
  else {
    list.push([hero.y, () => { shadow(hero.x, hero.y); person(who, hero.x, hero.y, hero.dir, Math.floor(hero.walk / .14) % 4, hero.moving); }]);
    if (four) list.push([four.y, () => { shadow(four.x, four.y); person('Four', four.x, four.y - hop(four), four.dir, 0, false); }]);
  }
  list.sort((a, b) => a[0] - b[0]).forEach(l => l[1]());
  const c = MAP.rooms[1], sy = Math.floor(clock * 14) % 28;
  g.fillStyle = 'rgba(165,220,212,.35)'; g.fillRect(c.x + 87, c.y + 14 + sy, 64, 1);
  MAP.rooms.forEach((r, i) => { if (dark[i] > .01) { g.fillStyle = `rgba(29,16,32,${dark[i] * .8})`; g.fillRect(r.x + (i % 3 ? 4 : 0), r.y, 230 + (i % 3 ? 0 : 4) + (i % 3 === 2 ? 4 : 0), 171); } });
  if (hero.alert && clock - hero.alert < .8 && !scene) {
    const x = Math.round(hero.x), y = Math.round(hero.y) - 36 - hop({ hop: hero.alert });
    g.fillStyle = '#311a2e'; g.fillRect(x - 3, y - 1, 6, 12); g.fillStyle = '#ffd23a'; g.fillRect(x - 2, y, 4, 6); g.fillRect(x - 2, y + 8, 4, 2);
  }
}
function drawObj(o) {
  const a = MAP.atlas[o.s], k = clock - (o.shakeAt ?? -9);
  const dx = k < .45 ? Math.round(Math.sin(k * 45)) : 0;
  g.drawImage(img.Perabot, ...a, o.x + dx, o.y, a[2], a[3]);
  if (o.s === 'rack') for (let i = 0; i < 6; i++) {
    const on = Math.sin(clock * (2 + i * .7) + o.x + i * 2) > 0;
    g.fillStyle = on ? '#7fc4c0' : '#2f6f78'; g.fillRect(o.x + dx + 13, o.y + 6 + i * 6, 1, 1);
    g.fillStyle = on ? '#605238' : '#d09b57'; g.fillRect(o.x + dx + 15, o.y + 6 + i * 6, 1, 1);
  }
  if (o.s === 'tank') { g.fillStyle = '#a5dcd4'; for (let i = 0; i < 4; i++) { const p = (clock * .3 + i * .27 + o.x * .13) % 1; g.fillRect(o.x + 10 + (i * 5) % 9, o.y + 40 - Math.floor(p * 30), 1 + i % 2, 1 + i % 2); } }
}

let rustle = 2;
function step(dt) {
  clock += dt; shake -= dt;
  for (const b of bits) { b.vy += 260 * dt; b.x += b.vx * dt; b.y = Math.min(b.floor, b.y + b.vy * dt); b.life -= dt; }
  bits = bits.filter(b => b.life > 0);
  if (state === 'select') { place = 'city';[cam.x, cam.y] = clampCam(510 + Math.sin(clock * .15) * 26, 120, 1); }
  hero.moving = false;
  if (state === 'play') {
    const on = (...k) => k.some(c => keys.has(c));
    let x = (on('KeyD', 'ArrowRight') ? 1 : 0) - (on('KeyA', 'ArrowLeft') ? 1 : 0) || pad.x;
    let y = (on('KeyS', 'ArrowDown') ? 1 : 0) - (on('KeyW', 'ArrowUp') ? 1 : 0) || pad.y;
    if (x || y) {
      if (!(x && y && (hero.dir === 'left' || hero.dir === 'right') === (x !== 0))) hero.dir = x ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up';
      const v = (place === 'city' ? 92 : 78) * dt / Math.hypot(x, y);
      if (!blocked(hero.x + x * v, hero.y)) hero.x += x * v;
      if (!blocked(hero.x, hero.y + y * v)) hero.y += y * v;
      hero.moving = true; hero.walk += dt;
    } else hero.walk = 0;
    if (place === 'city' && Math.abs(hero.x - DOOR[0]) < 11 && hero.y < DOOR[1] + 6) travel('bureau');
    else if (place === 'bureau' && hero.y > LY + 209) travel('city');
  }
  if (place === 'bureau' && !scene) {
    MAP.rooms.forEach((r, i) => {
      const inside = hero.x > r.x - 6 && hero.x < r.x + 244 && hero.y > r.y - 2 && hero.y < r.y + 190;
      dark[i] += ((inside ? 0 : 1) - dark[i]) * Math.min(1, dt * 7);
    });
    near = null; let best = 17;
    if (state === 'play') for (const o of spots) {
      const a = MAP.atlas[o.s], d = Math.hypot(Math.max(o.x - hero.x, 0, hero.x - o.x - a[2]), Math.max(o.b - 16 - hero.y, 0, hero.y - o.b));
      if (d < best) { best = d; near = o; }
    }
    rustle -= dt;
    if (rustle < 0 && state === 'play') {
      rustle = 3.2; const r = MAP.rooms.find(r => hideout.x > r.x && hideout.x < r.x + 230 && hideout.b > r.y && hideout.b < r.y + 172);
      if (hero.x > r.x && hero.x < r.x + 238 && hero.y > r.y && hero.y < r.y + 176) { hideout.shakeAt = clock; }
    }
  } else near = null;
  if (state === 'scene') runScene(dt); else if (scene) scene.t += dt * 1000;
  if (state !== 'select') {
    const [gx, gy, gz] = camGoal(); cam.z = gz; const [tx, ty] = clampCam(gx, gy, gz), k = scene ? 1 : Math.min(1, dt * 9);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
  }
  const c = $('check'); c.hidden = !near; $('act').classList.toggle('on', !!near);
  if (near) {
    const a = MAP.atlas[near.s], x = (near.x + a[2] / 2 - cam.x) * S, y = (Math.min(near.y, hero.y - 24) - cam.y) * S;
    const w = c.offsetWidth, h = c.offsetHeight;
    c.style.transform = `translate(${Math.round(Math.max(6, Math.min(W * S - w - 6, x - w / 2)))}px,${Math.round(Math.max(6, y - h - 10))}px)`;
  }
}
function faces() {
  const f = Math.floor(clock * 2) % 2;
  if (state === 'select') for (const b of $('slots').children) {
    const c = b.firstElementChild.getContext('2d'), on = b.classList.contains('on'); c.clearRect(0, 0, 16, 24);
    if (on) c.drawImage(img[b.dataset.who + '/Jalan'], Math.floor(clock / .14) % 4 * 16, 0, 16, 24, 0, 0, 16, 24);
    else c.drawImage(img[b.dataset.who + '/Diam'], f * 16, 0, 16, 24, 0, 0, 16, 24);
  }
  if (!$('dialog').hidden) {
    const c = $('face').getContext('2d'); c.clearRect(0, 0, 16, 15);
    if (scene && scene.act === 'pipis' && scene.t > 2050) c.drawImage(img['Four/Dipipisin'], 4 * 40 + 12, 9, 16, 15, 0, 0, 16, 15);
    else c.drawImage(img['Four/Diam'], f * 16, 0, 16, 15, 0, 0, 16, 15);
  }
  if (state === 'win') {
    const c = $('trophy').getContext('2d'), n = 4 + Math.floor(clock * 3) % 2; c.clearRect(0, 0, 28, 34);
    c.drawImage(img[scene.act === 'pipis' ? 'Four/Dipipisin' : 'Four/Kepentung'], n * 40 + 6, 2, 28, 34, 0, 0, 28, 34);
  }
}
let last = 0;
function loop(t) { const dt = Math.min(.05, (t - last) / 1000 || 0); last = t; step(dt); draw(); faces(); requestAnimationFrame(loop); }

addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const ok = e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE', side = { ArrowLeft: -1, KeyA: -1, ArrowUp: -1, KeyW: -1, ArrowRight: 1, KeyD: 1, ArrowDown: 1, KeyS: 1 }[e.code];
  if (state === 'win' || !ok && !side) return;
  if (document.activeElement === $('music') && (e.code === 'Enter' || e.code === 'Space')) return;
  e.preventDefault(); if (e.repeat) return;
  if (state === 'select') {
    const all = [...$('slots').children], i = all.findIndex(b => b.dataset.who === who);
    if (side) { choose(all[(i + side + 3) % 3].dataset.who); } else begin(who);
  } else if (state === 'talk') { if (side) { aim((pick + 1) % 2); } else finish(['pipis', 'pentung'][pick]); }
  else if (ok) check(); else keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); setPad(0, 0); });
for (const b of $('slots').children) {
  b.onclick = () => begin(b.dataset.who);
  b.onpointerenter = b.onfocus = () => state === 'select' && choose(b.dataset.who);
}
[...$('choices').children].forEach((b, i) => { b.onclick = () => finish(b.dataset.act); b.onpointerenter = b.onfocus = () => aim(i); });
$('check').onclick = check;
$('act').onpointerdown = e => { e.preventDefault(); check(); };
$('again').onclick = () => wipe(toSelect);

const song = new Audio('distinx.mp3');
let music = true;
song.loop = true; song.volume = .6;
function setMusic(on) {
  music = on;
  $('music').classList.toggle('off', !on);
  $('music').setAttribute('aria-pressed', on);
  if (!on) song.pause();
}
$('music').onclick = e => {
  setMusic(!music || song.paused);
  if (music) song.play().catch(() => setMusic(false));
  if (e.detail) $('music').blur();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) song.pause();
  else startSong();
});
function startSong(e) {
  if (!music || !song.paused || e && $('music').contains(e.target)) return;
  song.play().catch(() => {});
}
for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(type, startSong, true);
startSong();

function setPad(x, y) {
  pad.x = x; pad.y = y; const k = $('pad').children;
  k[0].classList.toggle('on', y < 0); k[1].classList.toggle('on', x < 0); k[2].classList.toggle('on', x > 0); k[3].classList.toggle('on', y > 0);
}
let finger = null;
function steer(e) {
  const r = $('pad').getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
  if (Math.hypot(x, y) < .1) return setPad(0, 0);
  const a = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * Math.PI / 4;
  setPad(Math.sign(Math.round(Math.cos(a) * 10)), Math.sign(Math.round(Math.sin(a) * 10)));
}
$('pad').onpointerdown = e => { e.preventDefault(); finger = e.pointerId; try { $('pad').setPointerCapture(finger); } catch { } steer(e); };
$('pad').onpointermove = e => { if (e.pointerId === finger) steer(e); };
$('pad').onpointerup = $('pad').onpointercancel = e => { if (e.pointerId === finger) { finger = null; setPad(0, 0); } };
let drag = null;
view.onpointerdown = e => { if (touchy && state === 'play') { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { view.setPointerCapture(e.pointerId); } catch { } } };
view.onpointermove = e => {
  if (!drag || e.pointerId !== drag.id) return;
  const x = e.clientX - drag.x, y = e.clientY - drag.y, far = Math.hypot(x, y);
  if (far < 12) return setPad(0, 0);
  setPad(Math.abs(x) > far * .38 ? Math.sign(x) : 0, Math.abs(y) > far * .38 ? Math.sign(y) : 0);
  if (far > 48) { drag.x += x * (1 - 48 / far); drag.y += y * (1 - 48 / far); }
};
view.onpointerup = view.onpointercancel = e => { if (drag && e.pointerId === drag.id) { drag = null; setPad(0, 0); } };
addEventListener('contextmenu', e => { if (touchy) e.preventDefault(); });

Promise.all([loaded, document.fonts ? document.fonts.load('40px "Find Four Title"').catch(() => 0) : 0]).then(() => {
  fit(); toSelect(); requestAnimationFrame(loop); $('wipe').classList.add('off');
}).catch(err => { fit(); $('wipe').firstElementChild.textContent = err.message + '. Coba muat ulang halaman.'; });
