// Menu screens (Main Menu, Match Setup, Wizard & Spells, How to Play, Settings, Pause, Result),
// laid out from the approved Figma frames on a 1440×900 stage. Pure UI: it only reports the
// player's choices through callbacks; the game itself lives in main.js.
import { CONFIG } from '../config.js';
import { SPECIALS } from '../sim/spells.js';
import { spellIcon } from './icons.js';

const WIZARDS = Object.keys(CONFIG.wizards);
const PASSIVE = { // 기획서 3-1 (passive values come from config)
  FIRE: '기본 BLAST 타격력 10% 증가', ICE: '자기 골대 근처에서 시전하는 주문의 사거리 15% 증가',
  STORM: '기본 이동 속도 10% 증가', SHADOW: '특수 주문 쿨타임 8% 감소',
  LIGHT: '기본 BLAST 사거리 15% 증가', NATURE: '대시 쿨타임 20% 감소',
};
const SPELL_DESC = { BLAST: '조준 방향으로 밀어냄', GRAB: '구체를 끌어당김', REVERSE: '이동 방향 반전', FREEZE: '잠시 정지 후 재개',
  SHIELD: '반사 방벽 설치', BOOST: '구체 가속', WARP: '지정 위치로 순간이동', CURVE: '곡선 궤적 부여' };
const cdText = (n) => `쿨타임 ${n === 'BLAST' ? CONFIG.blast.cooldown : CONFIG.spells[n].cooldown}초`;
const MODE_INFO = [
  ['DUEL', `2인 · ${CONFIG.match.DUEL.duration / 60}분 · ${CONFIG.match.DUEL.goalsToWin}점 선취`],
  ['TRINITY', `3인 · ${CONFIG.match.TRINITY.duration / 60}분 · 목숨 ${CONFIG.match.TRINITY.lives}개`],
  ['CHAOS', `4인 · ${CONFIG.match.CHAOS.duration / 60}분 · 목숨 ${CONFIG.match.CHAOS.lives}개`],
];
const MODE_ICON = {
  DUEL: '<rect x="3" y="8" width="26" height="16" rx="2"/><path d="M16 8v16"/>',
  TRINITY: '<path d="M16 5 29 27H3z"/><circle cx="16" cy="19" r="1.6" fill="currentColor" stroke="none"/>',
  CHAOS: '<rect x="5" y="5" width="22" height="22" rx="2"/><path d="M5 5l22 22M27 5 5 27"/>',
};
const modeIcon = (m) => `<svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">${MODE_ICON[m]}</svg>`;
const ARENAS = [['GRAND_HALL', '기믹 없음'], ['RIFT', '연결된 포털로 이동'], ['FROST', '낮은 마찰'], ['VOID', '중력장이 궤적을 휨'], ['CRYSTAL', '움직이는 수정 장애물']];
const arenaName = (a) => a.replace('_', ' ');
const DIFFS = ['EASY', 'NORMAL', 'HARD', 'MASTER'];
export const face = (w) => `ui/wizard/${w}_face.webp`;
export const body = (w) => `ui/wizard/${w}.webp`;

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('arcane.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('arcane.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }
const px = (x, y) => `left:${x}px;top:${y}px`;

export function createScreens({ onStart, onResume, onRestart, onMainMenu, onSettings, sfxClick }) {
  const setup = store.get('setup', { mode: 'DUEL', difficulty: 'NORMAL', arena: 'GRAND_HALL', wizard: 'FIRE', spells: ['GRAB', 'FREEZE', 'CURVE'] });
  if (!WIZARDS.includes(setup.wizard)) setup.wizard = 'FIRE';
  // spells[i] is the spell on key Q/E/R (null = empty), so removing one never moves the others
  setup.spells = [0, 1, 2].map((i) => (SPECIALS.includes(setup.spells?.[i]) ? setup.spells[i] : null));
  const settings = { ...CONFIG.settings.defaults, ...store.get('settings', {}) };
  const screens = {};
  let current = null, settingsBack = 'menu';

  function screen(id, cls, inner) {
    const s = el(`<div class="screen ${cls}" id="${id}" hidden><div class="stage">${inner}</div></div>`);
    document.body.appendChild(s);
    screens[id] = s;
    return s;
  }
  function show(id) {
    for (const [k, s] of Object.entries(screens)) s.hidden = k !== id;
    current = id;
    document.body.classList.toggle('in-menu', !!id && !screens[id]?.classList.contains('over-game'));
  }
  function fit() {
    const k = Math.min(innerWidth / 1440, innerHeight / 900);
    document.documentElement.style.setProperty('--k', k);
  }
  addEventListener('resize', fit); fit();
  const on = (root, sel, fn) => root.querySelectorAll(sel).forEach((b) => b.addEventListener('click', (e) => { sfxClick?.(); fn(b, e); }));

  // ---------- 01 Main Menu (layout of the original Desktop - 1, which is never modified)
  const menu = screen('menu', '', `
    <h1 class="m-title">arcane ball</h1>
    <button class="btn2 primary" style="${px(580, 502)}" data-go="setup">play</button>
    <button class="btn2" style="${px(580, 582)}" data-go="howto">how to play</button>
    <button class="btn2" style="${px(580, 662)}" data-go="settings">settings</button>`);
  on(menu, '[data-go]', (b) => { if (b.dataset.go === 'settings') settingsBack = 'menu'; show(b.dataset.go); });

  // ---------- 02 Match Setup
  const ms = screen('setup', 'dim', `
    <h1 class="s-title">MATCH SETUP</h1>
    <div class="s-label" style="${px(160, 159)}">PLAYERS</div>
    ${MODE_INFO.map(([m, d], i) => `<button class="tile opt" data-mode="${m}" style="${px(160 + i * 380, 194)}">${modeIcon(m)}<span class="t">${m}</span><span class="d">${d}</span></button>`).join('')}
    <div class="s-label" style="${px(160, 307)}">AI DIFFICULTY</div>
    ${DIFFS.map((d, i) => `<button class="tile diff" data-diff="${d}" style="${px(160 + i * 283, 342)}"><span class="t">${d}</span></button>`).join('')}
    <div class="s-label" style="${px(160, 427)}">ARENA</div>
    ${ARENAS.map(([a, d], i) => `<button class="tile arena" data-arena="${a}" style="${px(160 + i * 227, 462)}"><img src="ui/arena/${a}.jpg" alt=""><span class="t">${arenaName(a)}</span><span class="d">${d}</span></button>`).join('')}
    <button class="btn2 s-back" data-act="back">BACK</button>
    <button class="btn2 primary s-next" data-act="next">NEXT</button>`);
  function paintSetup() {
    ms.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('sel', b.dataset.mode === setup.mode));
    ms.querySelectorAll('[data-diff]').forEach((b) => b.classList.toggle('sel', b.dataset.diff === setup.difficulty));
    ms.querySelectorAll('[data-arena]').forEach((b) => b.classList.toggle('sel', b.dataset.arena === setup.arena));
    ms.querySelectorAll('[data-mode] svg').forEach((s) => { s.style.color = s.parentElement.classList.contains('sel') ? 'var(--gold)' : 'var(--title)'; });
  }
  on(ms, '[data-mode]', (b) => { setup.mode = b.dataset.mode; paintSetup(); });
  on(ms, '[data-diff]', (b) => { setup.difficulty = b.dataset.diff; paintSetup(); });
  on(ms, '[data-arena]', (b) => { setup.arena = b.dataset.arena; paintSetup(); });
  on(ms, '[data-act="back"]', () => show('menu'));
  on(ms, '[data-act="next"]', () => { store.set('setup', setup); paintLoadout(); show('loadout'); });

  // ---------- 03 Wizard & Spells
  const all = ['BLAST', ...SPECIALS];
  const lo = screen('loadout', 'dim', `
    <h1 class="s-title">WIZARD &amp; SPELLS</h1>
    <img class="w-body" alt="">
    <div class="w-name"></div>
    <div class="w-passive"></div>
    <div class="s-label" style="${px(568, 143)}">WIZARD</div>
    ${WIZARDS.map((w, i) => `<button class="tile thumb" data-wiz="${w}" style="${px(568 + i * 127, 176)}"><img src="${face(w)}" alt=""><span class="t">${w}</span></button>`).join('')}
    <div class="s-label" style="${px(568, 339)}">SPELLS</div>
    <div class="count"></div>
    ${all.map((n, i) => `<button class="tile spell${n === 'BLAST' ? ' fixed' : ''}" data-spell="${n}" style="${px(568 + (i % 4) * 191, i < 4 ? 372 : 519)}">${spellIcon(n, 22)}<span class="t">${n}</span><span class="d">${SPELL_DESC[n]}</span><span class="c">${cdText(n)}</span>${n === 'BLAST' ? '<span class="k mouse"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#E8E2D3" stroke-width="2"><rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 3v7M6 10h6"/><path d="M6 9a6 6 0 0 1 6-6v7H6z" fill="#E8E2D3" stroke="none"/></svg></span>' : '<span class="k" hidden></span>'}</button>`).join('')}
    <button class="btn2 s-back" data-act="back">BACK</button>
    <button class="btn2 primary s-next" data-act="start">START</button>`);
  const KEYS = ['Q', 'E', 'R'];
  function paintLoadout() {
    lo.querySelector('.w-body').src = body(setup.wizard);
    lo.querySelector('.w-name').textContent = setup.wizard;
    lo.querySelector('.w-passive').textContent = `패시브 · ${PASSIVE[setup.wizard]}`;
    lo.querySelectorAll('[data-wiz]').forEach((b) => b.classList.toggle('sel', b.dataset.wiz === setup.wizard));
    lo.querySelectorAll('[data-spell]').forEach((b) => {
      const i = setup.spells.indexOf(b.dataset.spell);
      if (b.dataset.spell === 'BLAST') return;
      b.classList.toggle('sel', i >= 0);
      const k = b.querySelector('.k'); k.hidden = i < 0; k.textContent = KEYS[i] ?? '';
    });
    const n = setup.spells.filter(Boolean).length;
    lo.querySelector('.count').textContent = `특수 주문 ${n} / 3` + (n < 3 ? ` · ${3 - n}개 더 선택` : '');
    lo.querySelector('[data-act="start"]').disabled = n !== 3;
  }
  on(lo, '[data-wiz]', (b) => { setup.wizard = b.dataset.wiz; paintLoadout(); });
  on(lo, '[data-spell]', (b) => {
    const n = b.dataset.spell;
    if (n === 'BLAST') return;
    const i = setup.spells.indexOf(n);
    if (i >= 0) setup.spells[i] = null;
    else if (setup.spells.includes(null)) setup.spells[setup.spells.indexOf(null)] = n;
    else { b.classList.remove('fail'); void b.offsetWidth; b.classList.add('fail'); return; } // exactly 3
    paintLoadout();
  });
  on(lo, '[data-act="back"]', () => show('setup'));
  on(lo, '[data-act="start"]', () => {
    if (setup.spells.includes(null)) return;
    store.set('setup', setup);
    show(null);
    onStart({ ...setup, spells: [...setup.spells] });
  });

  // ---------- 08 How to Play (3 tabs)
  const KEYROWS = [[['W', 'A', 'S', 'D'], '이동'], [['마우스'], '조준'], [['좌클릭'], 'BLAST'], [['Q', 'E', 'R'], '선택한 특수 주문'], [['SPACE'], '대시'], [['ESC'], '일시정지']];
  const keycaps = (ks, y) => { let x = 120; return ks.map((k) => { const w = k.length > 1 ? 52 : 34; const h = `<span class="keycap abs" style="${px(x, y)};width:${w}px">${k}</span>`; x += w + 8; return h; }).join(''); };
  const ht = screen('howto', 'dim', `
    <h1 class="s-title">HOW TO PLAY</h1>
    ${[['basics', 'BASICS', 120, 150], ['modes', 'MODES &amp; ARENAS', 286, 186], ['spells', 'SPELLS', 488, 148]].map(([k, t, x, w]) => `<button class="tile tab" data-tab="${k}" style="${px(x, 139)};width:${w}px"><span class="t">${t}</span></button>`).join('')}
    <div class="howto-page" data-page="basics">
      <div class="s-label abs" style="${px(120, 215)}">RULES</div>
      ${['구체를 상대 골대에 넣으면 득점하거나 상대 목숨을 1 줄입니다.', '주문은 구체와 경기장에만 작용하고 상대를 직접 공격하지 않습니다.', '각자 자기 구역 안에서만 움직일 수 있습니다.', '시간이 지날수록 구체가 조금씩 빨라집니다.'].map((t, i) => `<div class="bul abs" style="top:${251 + i * 38}px">· ${t}</div>`).join('')}
      <div class="s-label abs" style="${px(120, 427)}">CONTROLS</div>
      ${KEYROWS.map(([ks, d], i) => keycaps(ks, 465 + i * 42) + `<div class="kdesc abs" style="top:${467 + i * 42}px">${d}</div>`).join('')}
      <div class="s-label abs" style="${px(760, 215)}">EXAMPLE</div>
      <img class="ex-img abs" src="ui/example.jpg" alt="">
      <div class="caption abs" style="${px(760, 611)}">BLAST로 구체를 쳐서 상대 골대에 넣으세요.</div>
    </div>
    <div class="howto-page" data-page="modes" hidden>
      <div class="s-label abs" style="${px(120, 215)}">MODES</div>
      ${[['DUEL', `2인 · ${CONFIG.match.DUEL.duration / 60}분 / ${CONFIG.match.DUEL.goalsToWin}점 선취, 시간 종료 시 다득점 승리`], ['TRINITY', `3인 · ${CONFIG.match.TRINITY.duration / 60}분 · 목숨 ${CONFIG.match.TRINITY.lives}개 / 최후 생존 또는 남은 목숨 최다 승리`], ['CHAOS', `4인 · ${CONFIG.match.CHAOS.duration / 60}분 · 목숨 ${CONFIG.match.CHAOS.lives}개 / 최후 생존 또는 남은 목숨 최다 승리`]].map(([m, d], i) => `<span class="abs" style="${px(137 + i * 404, 272)};color:var(--title)">${modeIcon(m)}</span><div class="mode-t abs" style="${px(197 + i * 404, 270)}">${m}</div><div class="mode-d abs" style="${px(197 + i * 404, 298)}">${d.replace(' / ', '<br>')}</div>`).join('')}
      <div class="caption abs" style="${px(120, 373)};opacity:.8">제한 시간에 동점이면 서든데스 연장전으로 승부를 가립니다.</div>
      <div class="s-label abs" style="${px(120, 434)}">ARENAS</div>
      ${ARENAS.map(([a, d], i) => `<div class="tile h-arena abs" style="left:${120 + i * 242.5}px"><img src="ui/arena/${a}.jpg" alt=""><span class="t">${arenaName(a)}</span><span class="d">${d}</span></div>`).join('')}
    </div>
    <div class="howto-page" data-page="spells" hidden>
      <div class="s-label abs" style="${px(120, 215)}">SPELLS</div>
      <div class="caption abs" style="right:120px;top:216px">BLAST는 항상 사용, 특수 주문 7개 중 3개를 골라 Q · E · R에 배정합니다.</div>
      ${all.map((n, i) => `<div class="tile h-spell abs" style="${px(120 + (i % 4) * 303, i < 4 ? 256 : 398)}">${spellIcon(n, 20)}<span class="t">${n}</span><span class="d">${SPELL_DESC[n]}</span><span class="c">${cdText(n)}</span></div>`).join('')}
    </div>
    <button class="btn2 s-back" data-act="back">BACK</button>`);
  function tab(k) {
    ht.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('sel', b.dataset.tab === k));
    ht.querySelectorAll('[data-page]').forEach((p) => { p.hidden = p.dataset.page !== k; });
  }
  on(ht, '[data-tab]', (b) => tab(b.dataset.tab));
  on(ht, '[data-act="back"]', () => show('menu'));
  tab('basics');

  // ---------- 07 Settings
  const st = screen('settings', 'dim', `
    <h1 class="s-title">SETTINGS</h1>
    <div class="set-l abs" style="top:178px">배경음악</div><input class="slider abs" type="range" min="0" max="100" step="5" data-set="bgm" style="top:178px"><div class="set-v abs" style="top:178px" data-val="bgm"></div>
    <div class="set-line abs" style="top:222px"></div>
    <div class="set-l abs" style="top:244px">효과음</div><input class="slider abs" type="range" min="0" max="100" step="5" data-set="sfx" style="top:244px"><div class="set-v abs" style="top:244px" data-val="sfx"></div>
    <div class="set-line abs" style="top:290px"></div>
    <div class="set-l abs" style="top:318px">그래픽 품질</div>
    ${['LOW', 'MEDIUM', 'HIGH'].map((q, i) => `<button class="tile seg" data-q="${q}" style="${px(704 + i * 126, 308)}"><span class="t">${q}</span></button>`).join('')}
    <div class="set-line abs" style="top:372px"></div>
    <div class="set-l abs" style="top:400px">카메라 거리</div>
    ${['NEAR', 'DEFAULT', 'WIDE'].map((q, i) => `<button class="tile seg" data-cam="${q}" style="${px(704 + i * 126, 390)}"><span class="t">${q}</span></button>`).join('')}
    <button class="btn2 s-back" data-act="back">BACK</button>`);
  function paintSettings() {
    for (const k of ['bgm', 'sfx']) {
      const inp = st.querySelector(`[data-set="${k}"]`); inp.value = settings[k]; inp.style.setProperty('--p', settings[k] + '%');
      st.querySelector(`[data-val="${k}"]`).textContent = settings[k];
    }
    st.querySelectorAll('[data-q]').forEach((b) => b.classList.toggle('sel', b.dataset.q === settings.quality));
    st.querySelectorAll('[data-cam]').forEach((b) => b.classList.toggle('sel', b.dataset.cam === settings.camera));
  }
  const saveSettings = () => { store.set('settings', settings); paintSettings(); onSettings?.(settings); };
  st.querySelectorAll('.slider').forEach((inp) => inp.addEventListener('input', () => { settings[inp.dataset.set] = Number(inp.value); saveSettings(); }));
  on(st, '[data-q]', (b) => { settings.quality = b.dataset.q; saveSettings(); });
  on(st, '[data-cam]', (b) => { settings.camera = b.dataset.cam; saveSettings(); });
  on(st, '[data-act="back"]', () => show(settingsBack));
  paintSettings();

  // ---------- 06 Pause (over the running game)
  const pa = screen('pause', 'over-game', `
    <div class="p-panel abs"><h2>PAUSED</h2>
      <button class="btn2 primary" style="top:116px" data-act="resume">RESUME</button>
      <button class="btn2" style="top:186px" data-act="restart">RESTART</button>
      <button class="btn2" style="top:256px" data-act="menu">MAIN MENU</button></div>`);
  on(pa, '[data-act="resume"]', () => onResume());
  on(pa, '[data-act="restart"]', () => onRestart());
  on(pa, '[data-act="menu"]', () => onMainMenu());

  // ---------- 05 Result
  const rs = screen('result', 'dim', `
    <h1 class="s-title" data-r="title"></h1>
    <img class="r-body" alt=""><div class="r-name"></div><div class="r-sub"></div>
    <div data-r="table"></div>
    <button class="btn2 s-back" data-act="menu">MAIN MENU</button>
    <button class="btn2 primary s-next" data-act="rematch">REMATCH</button>`);
  on(rs, '[data-act="menu"]', () => onMainMenu());
  on(rs, '[data-act="rematch"]', () => onRestart());
  const ORD = ['1ST', '2ND', '3RD', '4TH'];
  /** rows: [{id, name, wizard, color, place, out, lives, score, goals, spells, hits}] sorted by place */
  function showResult({ mode, you, rows }) {
    const duel = mode === 'DUEL';
    rs.querySelector('[data-r="title"]').textContent = duel ? (you.place === 1 ? 'VICTORY' : 'DEFEAT') : `${ORD[you.place - 1]} PLACE`;
    rs.querySelector('.r-body').src = body(you.wizard);
    rs.querySelector('.r-name').textContent = you.wizard;
    rs.querySelector('.r-sub').textContent = `YOU · ${duel ? (you.place === 1 ? '승리' : '패배') : you.place + '위'}`;
    const cols = duel ? [['점수', 'score', 909], ['주문 사용', 'spells', 1028], ['구체 타격', 'hits', 1140]]
      : [['남은 목숨', 'lives', 909], ['득점', 'goals', 1028], ['주문 사용', 'spells', 1140], ['구체 타격', 'hits', 1252]];
    const head = `<div class="r-head abs" style="left:680px">참가자</div>` + cols.map(([t, , x]) => `<div class="r-head abs" style="left:${x - 40}px;width:80px;text-align:center">${t}</div>`).join('');
    const rowsHtml = rows.map((r, i) => `<div class="r-row abs${r.id === 'you' ? ' you' : ''}${r.out ? ' out' : ''}" style="top:${281 + i * 76}px;--c:${r.color}">
      <span class="rk">${r.place}</span><span class="cb"></span><img src="${face(r.wizard)}" alt=""><span class="nm">${r.name}</span><span class="wz">${r.wizard}</span>
      ${cols.map(([, k, x]) => k === 'lives' ? `<span class="v kr" style="left:${x - 536}px">${r.out ? '탈락' : '목숨 ' + r.lives}</span>` : `<span class="v" style="left:${x - 536}px">${r[k]}</span>`).join('')}</div>`).join('');
    rs.querySelector('[data-r="table"]').innerHTML = head + rowsHtml;
    show('result');
  }

  paintSetup();
  return {
    show, showResult, settings, setup,
    get current() { return current; },
    pause(onOff) { if (onOff) show('pause'); else if (current === 'pause') show(null); },
  };
}
