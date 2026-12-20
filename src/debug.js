// Dev-only helpers for checking effects in the browser (loaded only by `vite dev`).
// stage('q') puts both players and the orb in a fixed setup, casts, and plays it in slow motion.
export function installDebug(A) {
  // shot('name'): saves the next rendered canvas frame through a local receiver (dev check only)
  A.shot = (name = 'shot', scale = 0.6) => new Promise((res) => {
    A.app.once('frameend', () => {
      const c = document.getElementById('app'), o = document.createElement('canvas');
      o.width = Math.round(c.width * scale); o.height = Math.round(c.height * scale);
      o.getContext('2d').drawImage(c, 0, 0, o.width, o.height);
      fetch('http://127.0.0.1:5199/?n=' + name, { method: 'POST', body: o.toDataURL('image/jpeg', 0.85) }).then((r) => r.text()).then(res, (e) => res(String(e)));
    });
  });
  A.stage = async (cast, { orb = { x: -4.6, y: 0.3 }, vel = { x: -2, y: 0 }, aimFrac = [0.8, 0.5], slow = 0.05, wait = 3000, aiPos = { x: 9, y: 5 }, aimWorld = null } = {}) => {
    const m = A.match, you = m.players[0], ai = m.players[1];
    A.slow(1);
    ai.pos = { ...aiPos }; you.pos = { x: -6, y: 0 }; you.cd.blast = 0; for (const k in you.cd.spells) you.cd.spells[k] = 0;
    m.orb.pos = { ...orb }; m.orb.vel = { ...vel }; m.orb.visible = true; m.phase = 'play';
    const c = document.getElementById('app'), r = c.getBoundingClientRect();
    let cx = r.left + r.width * aimFrac[0], cy = r.top + r.height * aimFrac[1];
    if (aimWorld) { const sp = A.scene.worldToScreen(aimWorld.x, 0, aimWorld.y); cx = r.left + sp.x; cy = r.top + sp.y; }
    c.dispatchEvent(new MouseEvent('mousemove', { clientX: cx, clientY: cy }));
    await new Promise((res) => setTimeout(res, 60));
    A.slow(slow);
    if (cast === 'blast') c.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: cx, clientY: cy }));
    else { dispatchEvent(new KeyboardEvent('keydown', { key: cast })); await new Promise((res) => setTimeout(res, 30)); dispatchEvent(new KeyboardEvent('keyup', { key: cast })); }
    await new Promise((res) => setTimeout(res, wait));
    return A.scene.vfx.stats();
  };
}
