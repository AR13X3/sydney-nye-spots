// Turns mouse, trackpad, touch and keys into five plain map moves. It knows nothing about the 3D scene.
// MapControls(box, to, opts): `to` gets grab(x0,y0,x1,y1), swipe(dx,dy), zoom(f,x,y), orbit(turn,tilt), fling(vx,vy), start() -> false to ignore the gesture
//   trackpad: two fingers move, pinch zooms, Shift or Alt with two fingers turns and tilts
//   mouse: drag moves, wheel zooms, right-drag or Shift-drag turns and tilts. Touch: one finger moves, two pinch, twist or slide up and down to tilt
window.MapControls = (box, to, { onPad = () => {} } = {}) => {
  const MAC = /Mac/.test(navigator.platform), TURN = .0052, TILT = .0042, pts = new Map(); let rect = { left: 0, top: 0 }, two = null, drag = null, ate = false, scroll = 'auto';
  const at = e => [e.clientX - rect.left, e.clientY - rect.top], spot = e => { rect = box.getBoundingClientRect(); return at(e); };

  // ---- pointers
  const pair = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), r: Math.atan2(b.y - a.y, b.x - a.x), ay: a.y, by: b.y }; };
  box.addEventListener('pointerdown', e => {
    if (e.button === 1) e.preventDefault(); ate = false; if (pts.size > 1 || !to.start(e.target.closest('button') ? 'press' : 'grab')) return;
    const [x, y] = spot(e); pts.set(e.pointerId, { x, y });
    if (pts.size === 1) drag = { id: e.pointerId, x, y, x0: x, y0: y, on: false, orbit: e.button > 0 || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey, log: [] };
    else { drag = null; two = { ...pair(), s: pair(), mode: null, spin: false }; for (const id of pts.keys()) hold(id); }
  });
  const hold = id => { try { box.setPointerCapture(id); } catch {} };
  box.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return; const [x, y] = at(e);
    if (e.pointerType === 'mouse' && !e.buttons) return lift(e); // the button was let go outside the window
    p.x = x; p.y = y;
    if (two) {
      const q = pair(), s = two.s;
      if (!two.mode) { // wait until it is clear what the fingers are doing
        const ua = q.ay - s.ay, ub = q.by - s.by, pinch = Math.abs(Math.log(q.d / s.d)), twist = Math.abs(wrap(q.r - s.r)), side = Math.abs(q.x - s.x);
        if (pinch > .07 || twist > .14 || side > 16) two.mode = 'free'; else if (ua * ub > 0 && Math.min(Math.abs(ua), Math.abs(ub)) > 9) two.mode = 'tilt'; else return;
        Object.assign(two, q, { r0: q.r }); to.start('move'); return;
      }
      if (two.mode === 'tilt') to.orbit(0, -(q.y - two.y) * TILT);
      else {
        to.grab(two.x, two.y, q.x, q.y); to.zoom(two.d / q.d, q.x, q.y);
        if (!two.spin && Math.abs(wrap(q.r - two.r0)) > .13) two.spin = true; if (two.spin) to.orbit(wrap(q.r - two.r), 0);
      }
      return void Object.assign(two, q);
    }
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.on) { if (Math.hypot(x - drag.x0, y - drag.y0) < 4) return; drag.on = ate = true; hold(e.pointerId); to.start('move'); drag.x = x; drag.y = y; box.classList.add('moving'); return; }
    if (drag.orbit) to.orbit(-(x - drag.x) * TURN, -(y - drag.y) * TILT);
    else { to.grab(drag.x, drag.y, x, y); drag.log.push([e.timeStamp, x, y]); if (drag.log.length > 6) drag.log.shift(); }
    drag.x = x; drag.y = y;
  });
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const lift = e => {
    if (!pts.delete(e.pointerId)) return;
    if (drag && drag.id === e.pointerId) {
      const L = drag.log, a = L[0], b = L[L.length - 1];
      if (drag.on && !drag.orbit && L.length > 2 && e.type === 'pointerup' && e.timeStamp - b[0] < 50 && b[0] > a[0]) to.fling((b[1] - a[1]) / (b[0] - a[0]) * 1000, (b[2] - a[2]) / (b[0] - a[0]) * 1000);
      drag = null;
    }
    if (two) { two = null; ate = true; const [k] = pts.keys(); if (k != null) { const p = pts.get(k); drag = { id: k, x: p.x, y: p.y, x0: p.x, y0: p.y, on: false, orbit: false, log: [] }; } }
    if (!pts.size) box.classList.remove('moving');
  };
  for (const k of ['pointerup', 'pointercancel']) box.addEventListener(k, lift); box.addEventListener('lostpointercapture', e => { if (e.target === box) lift(e); }); // a finger is first held by the canvas, and passing it on is not a release
  box.addEventListener('click', e => { if (ate && e.detail) { e.stopPropagation(); e.preventDefault(); } ate = false; }, true); // a drag that began on a number is not a tap on it
  box.addEventListener('click', e => { if (!e.target.closest('button') && to.tap) to.tap(...spot(e)); });
  box.addEventListener('contextmenu', e => e.preventDefault());
  box.addEventListener('dblclick', e => { if (e.target.closest('button') || !to.start('move')) return; to.zoom(e.shiftKey ? 2 : .5, ...spot(e)); });

  // ---- wheel: a trackpad and a mouse wheel send the same event, so tell them apart by how it looks
  let pad = null, last = -1e9, told = false;
  box.addEventListener('wheel', e => {
    e.preventDefault(); const mode = e.deltaMode, k = mode === 1 ? 33 : mode === 2 ? 600 : 1, dx = e.deltaX * k, dy = e.deltaY * k, wd = dy ? e.wheelDeltaY : e.wheelDeltaX; // deltaMode must be read first
    if (e.timeStamp - last > 350) pad = null; last = e.timeStamp;
    const d = dy || dx, step = wd ? (MAC ? Math.abs(wd + 3 * d) < 2 : wd % 120 !== 0 || Math.abs(d) < 30) : Math.abs(d) < 50; // a wheel click is a fixed large step
    const looksPad = mode === 0 && ((dx !== 0 && dy !== 0) || (dx !== 0 && !e.shiftKey) || (d !== 0 && step));
    if (looksPad) pad = true; else if (pad === null && (dx || dy)) pad = false;
    if (!to.start('move')) return; const [x, y] = spot(e), lim = (v, m) => Math.max(-m, Math.min(m, v));
    if (e.ctrlKey || e.metaKey) return to.zoom(Math.exp(lim(dy, 40) * .0105), x, y);
    if (e.shiftKey || e.altKey) return pad ? to.orbit(lim(dx, 120) * TURN * .7, lim(dy, 120) * TILT * .7) : to.orbit(lim(dx || dy, 120) * .0016, 0);
    if (scroll === 'move' || (scroll === 'auto' && pad)) { to.swipe(lim(dx, 300), lim(dy, 300)); if (pad && !told) { told = true; onPad(); } }
    else to.zoom(Math.exp(lim(dy || dx, 240) * .0017), x, y);
  }, { passive: false });
  // Safari sends its own pinch and twist events for a trackpad
  let g = null; box.addEventListener('gesturestart', e => { e.preventDefault(); if (!pts.size && to.start('move')) g = { s: 1, r: 0, p: spot(e) }; });
  box.addEventListener('gesturechange', e => { e.preventDefault(); if (!g || pts.size) return; to.zoom(g.s / e.scale, ...g.p); to.orbit((e.rotation - g.r) * Math.PI / 180, 0); g.s = e.scale; g.r = e.rotation; });
  box.addEventListener('gestureend', e => { e.preventDefault(); g = null; });

  // ---- held keys: W A S D move, Q and E turn, R and F tilt, + and - zoom
  const KEYS = { KeyW: ['y', -1], KeyS: ['y', 1], KeyA: ['x', -1], KeyD: ['x', 1], KeyQ: ['turn', -1], KeyE: ['turn', 1], KeyR: ['tilt', 1], KeyF: ['tilt', -1], Equal: ['zoom', -1], NumpadAdd: ['zoom', -1], Minus: ['zoom', 1], NumpadSubtract: ['zoom', 1] }, down = new Set(), push = {};
  addEventListener('keydown', e => { if (!KEYS[e.code] || (e.ctrlKey || e.metaKey || e.altKey) || e.target.closest?.('input,textarea,select,dialog') || document.querySelector('dialog[open]') || !to.start('move')) return; e.preventDefault(); down.add(e.code); });
  addEventListener('keyup', e => down.delete(e.code)); const drop = () => { down.clear(); for (const k in push) delete push[k]; }; addEventListener('blur', drop); document.addEventListener('visibilitychange', drop);
  return {
    setScroll: v => scroll = v,
    push: (k, v) => { if (v) { if (to.start('move')) push[k] = v; } else delete push[k]; }, // a button being held
    held: () => { if (!down.size && !Object.keys(push).length) return null; const v = { x: 0, y: 0, turn: 0, tilt: 0, zoom: 0, ...push }; for (const k of down) v[KEYS[k][0]] += KEYS[k][1]; return v; }
  };
};
