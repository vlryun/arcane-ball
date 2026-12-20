// ARCANE BALL prototype bootstrap: PlayCanvas app, input, fixed-step loop, HUD.
import * as pc from 'playcanvas';
import { CONFIG } from './config.js';
import { createMatch, step, MODES, THEMES } from './sim/match.js';
import { createAI, thinkAI } from './sim/ai.js';
import { createScene } from './render/scene.js';
import { SPECIALS, SLOT_KEYS, pickSpells, canCast, orbInSpellRange, shieldSpotOk, warpSpotOk } from './sim/spells.js';
import { mulberry32 } from './sim/vec.js';
import { spellIcon } from './ui/icons.js';
import { createSfx } from './ui/sfx.js';
import { createScreens } from './ui/screens.js';

// The match setup comes from the Match Setup and Wizard & Spells screens. URL parameters
// (?mode= &arena= &wizard= &spells= &ai= &seed=) still start a match directly, for testing.
const params = new URLSearchParams(location.search);
const WIZARDS = Object.keys(CONFIG.wizards);
const SEAT = { you: CONFIG.colors.YOU, ai: CONFIG.colors.B, ai1: CONFIG.colors.B, ai2: CONFIG.colors.R, ai3: CONFIG.colors.G };
let MODE = 'DUEL', ARENA = 'GRAND_HALL', difficulty = 'NORMAL', YOU_WIZ = 'FIRE', YOU_SPELLS = [], AI_IDS = ['ai'];
function applySetup(s) {
  MODE = MODES[s.mode] ? s.mode : 'DUEL';
  ARENA = THEMES.includes(s.arena) ? s.arena : 'GRAND_HALL';
  difficulty = CONFIG.ai[s.difficulty] ? s.difficulty : 'NORMAL';
  YOU_WIZ = WIZARDS.includes(s.wizard) ? s.wizard : 'FIRE';
  YOU_SPELLS = [...new Set(s.spells)].filter((n) => SPECIALS.includes(n)).slice(0, 3);
  AI_IDS = MODE === 'DUEL' ? ['ai'] : Array.from({ length: MODES[MODE] - 1 }, (_, i) => 'ai' + (i + 1));
}
// Spells that need a target point aim while the key is held and cast on release.
const TARGETED = new Set(['SHIELD', 'WARP', 'CURVE']);

const canvas = document.getElementById('app');
const app = new pc.Application(canvas, {});
const sfx = createSfx();
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);
window.addEventListener('resize', () => app.resizeCanvas());
app.start();

let match = null, ais = [], scene = null, acc = 0, paused = false, stats = {};
function newMatch() {
  const seed = Number(params.get('seed') ?? (Date.now() & 0xffff));
  const rng = mulberry32(seed ^ 0x5eed);
  // AI wizards: distinct, never the player's (DUEL keeps ICE as before); 3 random distinct specials each
  const pool = WIZARDS.filter((w) => w !== YOU_WIZ);
  const aiWiz = MODE === 'DUEL' ? [YOU_WIZ === 'ICE' ? 'FIRE' : 'ICE'] : AI_IDS.map(() => pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  const players = [{ id: 'you', wizard: YOU_WIZ, spells: YOU_SPELLS }, ...AI_IDS.map((id, i) => ({ id, wizard: aiWiz[i], spells: pickSpells(rng) }))];
  match = createMatch({ mode: MODE, arena: ARENA, seed, players });
  ais = AI_IDS.map((id) => createAI(match, id, difficulty));
  stats = Object.fromEntries(match.players.map((p) => [p.id, { goals: 0, spells: 0, hits: 0 }]));
}
let timeScale = 1; // debug slow-motion for checking effects (window.__arcane.slow(0.1))
window.__arcane = { get match() { return match; }, get scene() { return scene; }, slow(k) { timeScale = k; }, app };
if (import.meta.env.DEV) import('./debug.js').then((d) => d.installDebug(window.__arcane)); // debug handle for testing

// ---------- input
const keys = new Set();
let mouse = null, blastQueued = false, dashQueued = false, castQueued = [], aimingKey = null;
const spellOf = (key) => YOU_SPELLS[SLOT_KEYS.indexOf(key)];
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); if (!e.repeat) dashQueued = true; }
  if (!match) return;
  if (k === 'escape') { aimingKey = null; togglePause(); return; }
  const slot = k.toUpperCase();
  if (SLOT_KEYS.includes(slot) && !e.repeat && spellOf(slot) && !paused) {
    if (TARGETED.has(spellOf(slot))) aimingKey = slot;   // aim, cast on release
    else castQueued.push(slot);
  }
  keys.add(k);
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (aimingKey && k === aimingKey.toLowerCase()) { castQueued.push(aimingKey); aimingKey = null; }
  keys.delete(k);
});
addEventListener('blur', () => { keys.clear(); aimingKey = null; });
canvas.addEventListener('mousemove', (e) => { const r = canvas.getBoundingClientRect(); mouse = { x: e.clientX - r.left, y: e.clientY - r.top }; });
canvas.addEventListener('mousedown', (e) => { if (e.button === 0) blastQueued = true; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function playerInput() {
  const move = { x: (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0), y: (keys.has('s') ? 1 : 0) - (keys.has('w') ? 1 : 0) };
  const inp = { move, blast: blastQueued, dash: dashQueued, cast: castQueued, aimPoint: mouse ? scene.screenToGround(mouse.x, mouse.y) : null };
  blastQueued = false; dashQueued = false; castQueued = [];
  return inp;
}

// ---------- HUD
const $ = (s) => document.querySelector(s);
// top bar per HUD spec 4-1: [YOU][time][AI] · [YOU][AI][time][AI] · [YOU][AI][time][AI][AI]
const NAME = (p) => (p.id === 'you' ? 'YOU' : 'AI');
const plates = {}, tags = {};
function buildHud() {
  const bar = $('#top-bar'); bar.innerHTML = '';
  for (const t of Object.values(tags)) t.remove();
  const timer = document.createElement('div'); timer.className = 'timer'; timer.id = 'timer'; timer.textContent = '0:00';
  const order = match.players.map((p) => p.id);
  const timerAt = MODE === 'DUEL' ? 1 : 2;
  order.forEach((id, i) => {
    if (i === timerAt) bar.appendChild(timer);
    const p = match.players.find((q) => q.id === id);
    const el = document.createElement('div');
    el.className = 'plate';
    el.style.setProperty('--c', SEAT[id]);
    const value = match.lives ? `<span class="lives">${'<i></i>'.repeat(p.lives)}</span>` : '<span class="score" data-score>0</span>';
    const icons = id === 'you' ? '' : `<span class="opp-spells">${p.spells.map((n) => spellIcon(n, 15)).join('')}</span>`;
    el.innerHTML = `<span class="bar"></span><div class="id"><span class="name">${NAME(p)}</span><span class="wiz">${p.wizard}${icons}</span></div>${value}`;
    bar.appendChild(el);
    plates[id] = el;
    const tag = document.createElement('div');
    tag.className = 'tag'; tag.style.setProperty('--c', SEAT[id]);
    tag.innerHTML = `<i></i>${id === 'you' ? 'YOU' : 'AI · ' + p.wizard}`;
    $('#hud').appendChild(tag);
    tags[id] = tag;
  });
  if (order.length === timerAt) bar.appendChild(timer);
}
let timerEl = null;
const banner = $('#banner');
let spellSlots = {};
function buildSlots() {
  $('#spell-slots').innerHTML = ''; spellSlots = {};
  for (const [i, name] of YOU_SPELLS.entries()) {
    const el = document.createElement('div');
    el.className = 'slot';
    el.innerHTML = `<div class="icon">${spellIcon(name)}<div class="cd-fill"></div><div class="cd-time"></div></div><div class="key">${SLOT_KEYS[i]}</div><div class="name">${name}</div>`;
    $('#spell-slots').appendChild(el);
    spellSlots[name] = el;
  }
}
// Whether the held targeted spell would be accepted at the cursor (preview colour only;
// the simulation makes the real decision on release).
function aimValid(name, pt, p) {
  if (!pt || !canCast(match, p, name)) return false;
  if (name === 'WARP') return warpSpotOk(match, p, pt);
  if (name === 'SHIELD') return !shieldSpotOk(match, p, pt);
  return true;
}
let bannerT = 0;
function showBanner(text, color, t = 1.2) { banner.textContent = text; banner.style.setProperty('--c', color); banner.classList.add('show'); bannerT = t; }
function setSlot(el, cd, total) {
  el.classList.toggle('cooling', cd > 0);
  el.querySelector('.cd-fill').style.height = `${(cd / total) * 100}%`;
  el.querySelector('.cd-time').textContent = cd > 0 ? (cd >= 1 ? cd.toFixed(0) : cd.toFixed(1)) : '';
}
function fail(el) { el.classList.remove('fail'); void el.offsetWidth; el.classList.add('fail'); }
const fmt = (t) => { const s = Math.ceil(t); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const tagPos = new pc.Vec3();
function placeTag(el, p) {
  scene.worldToScreen(p.pos.x, 2.4, p.pos.y, tagPos);
  el.style.left = `${tagPos.x}px`; el.style.top = `${tagPos.y}px`;
}

function handle(ev) {
  scene.onEvents(ev, match);
  for (const e of ev) {
    if (e.type === 'goal') { showBanner('GOAL', SEAT[e.scorer ?? e.conceder]); if (e.scorer) stats[e.scorer].goals++; }
    if (e.type === 'blast') stats[e.id].hits++;
    if (e.type === 'spell') stats[e.id].spells++;
    if (e.type === 'eliminated') {
      const p = match.players.find((q) => q.id === e.id);
      showBanner(e.id === 'you' ? 'ELIMINATED' : `${p.wizard} OUT`, SEAT[e.id], 1.6);
      if (e.id === 'you') document.body.classList.add('you-out');
    }
    if (e.type === 'blastFail' && e.id === 'you') { scene.flashFail(); fail($('#slot-blast')); }
    if (e.type === 'spellFail' && e.id === 'you' && spellSlots[e.spell]) fail(spellSlots[e.spell]);
    if (e.type === 'overtime') showBanner('SUDDEN DEATH', CONFIG.colors.YOU, 1.6);
    if (e.type === 'end') showResult();
  }
}
function showResult() {
  const rows = match.players.map((p) => ({ id: p.id, name: NAME(p), wizard: p.wizard, color: SEAT[p.id], out: p.out, lives: p.lives, score: p.score,
    place: MODE === 'DUEL' ? (p.id === match.winner ? 1 : 2) : p.place, ...stats[p.id] })).sort((a, b) => a.place - b.place);
  setTimeout(() => { if (match?.phase === 'ended') ui.showResult({ mode: MODE, you: rows.find((r) => r.id === 'you'), rows }); }, 1800);
}

function togglePause(force) {
  if (!match || match.phase === 'ended') return;
  paused = force ?? !paused;
  ui.pause(paused);
  keys.clear();
}
$('#pause-btn').addEventListener('click', () => togglePause(true));
function viewOpts() {
  const s = ui.settings;
  return { camScale: CONFIG.settings.cameraDistance[s.camera] ?? 1, quality: CONFIG.settings.quality[s.quality] ?? CONFIG.settings.quality.MEDIUM };
}
function applySettings(s) {
  sfx.setVolume(0.45 * (s.sfx / 100) / 0.7); // 70 (default) = the volume tuned so far
  app.graphicsDevice.maxPixelRatio = Math.min(devicePixelRatio, (CONFIG.settings.quality[s.quality] ?? CONFIG.settings.quality.MEDIUM).pixelRatio);
  app.resizeCanvas();
}
function clearGame() {
  scene?.destroy?.();
  app.root.findByName('World')?.destroy();
  app.root.findByName('Camera')?.destroy();
  app.root.findByName('Moonlight')?.destroy();
  scene = null;
}
function restart() {
  clearGame();
  newMatch();
  scene = createScene(app, match, SEAT, sfx, viewOpts());
  buildHud(); buildSlots(); timerEl = $('#timer'); document.body.classList.remove('you-out');
  paused = false; acc = 0; keys.clear(); aimingKey = null;
  ui.show(null);
}
function startGame(setup) { applySetup(setup); restart(); }
function mainMenu() {
  clearGame(); match = null; paused = false;
  for (const t of Object.values(tags)) t.remove();
  document.body.classList.remove('you-out');
  ui.show('menu');
}
const ui = createScreens({
  onStart: startGame, onResume: () => togglePause(false), onRestart: restart, onMainMenu: mainMenu,
  onSettings: applySettings, sfxClick: null,
});
applySettings(ui.settings);
const direct = ['mode', 'arena', 'wizard', 'spells'].some((k) => params.has(k));
if (direct) {
  const up = (k, d) => (params.get(k) ?? d).toUpperCase();
  startGame({ mode: up('mode', 'DUEL'), arena: up('arena', 'GRAND_HALL'), difficulty: up('ai', 'NORMAL'), wizard: up('wizard', 'FIRE'),
    spells: up('spells', 'GRAB,FREEZE,CURVE').split(',') });
} else ui.show('menu');

// ---------- loop (fixed-step simulation, render every frame)
app.on('update', (dt) => {
  if (!match) return;
  dt *= timeScale;
  if (!paused && match.phase !== 'ended') {
    acc += Math.min(dt, 0.1);
    let n = 0;
    while (acc >= CONFIG.sim.dt && n < CONFIG.sim.maxStepsPerFrame) {
      const inputs = { you: playerInput() };
      for (const a of ais) inputs[a.id] = thinkAI(a, match);
      const ev = step(match, inputs);
      handle(ev);
      acc -= CONFIG.sim.dt; n++;
    }
    if (n === CONFIG.sim.maxStepsPerFrame) acc = 0;
  }
  scene.update(match, dt);

  const y = match.players.find((p) => p.id === 'you');
  for (const p of match.players) {
    const el = plates[p.id];
    if (match.lives) el.querySelectorAll('.lives i').forEach((pip, i) => pip.classList.toggle('on', i < p.lives));
    else el.querySelector('[data-score]').textContent = p.score;
    el.classList.toggle('out', p.out);
    tags[p.id].hidden = p.out;
    if (!p.out) placeTag(tags[p.id], p);
  }
  timerEl.textContent = match.overtime ? 'OT' : fmt(match.time);
  timerEl.classList.toggle('ot', match.overtime);
  setSlot($('#slot-blast'), y.cd.blast, CONFIG.blast.cooldown);
  setSlot($('#slot-dash'), y.cd.dash, CONFIG.player.dash.cooldown);
  const aimPt = mouse ? scene.screenToGround(mouse.x, mouse.y) : null;
  for (const [name, el] of Object.entries(spellSlots)) {
    setSlot(el, y.cd.spells[name], CONFIG.spells[name].cooldown);
    el.classList.toggle('aiming', !!aimingKey && spellOf(aimingKey) === name);
    el.classList.toggle('far', y.cd.spells[name] <= 0 && name !== 'SHIELD' && !orbInSpellRange(match, y));
  }
  scene.setAiming(aimingKey && !paused ? { spell: spellOf(aimingKey), point: aimPt, valid: aimValid(spellOf(aimingKey), aimPt, y) } : null);
  if (bannerT > 0 && (bannerT -= dt) <= 0) banner.classList.remove('show');
});
