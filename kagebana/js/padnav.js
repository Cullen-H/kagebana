'use strict';
/* =====================================================================
   KAGEBANA — padnav.js
   Lets a controller drive the menus (title screen, every modal panel and
   the dialogue box), for handhelds with no mouse or keyboard.
   - D-pad / left stick: move the highlight to the nearest button that way
   - A: press it (B: back, same as Esc). In dialogue A / B / X go on,
     Start skips
   - Left / right on a slider or a dropdown changes its value
   - LB / RB: switch tabs, where a menu has them
   It runs only while the pad is in use, so mouse, keys and touch are
   unchanged.
   ===================================================================== */
const PADNAV = {
  el: null, block: 0, lastKey: null, lastPt: null, held: null, holdT: 0, lastT: 0, wasMenu: false,
  CLICKABLE: 'button, input, select, a[href], [data-pick], [data-as], .card, .shop-item, .altar-hero, .nc-card, .pp',

  /* Which part of the page the pad is driving right now, or null during play. */
  root() {
    const d = UI.dlg;
    if (UI.modalEl && UI.modalEl.classList.contains('show')) return { box: UI.panel };
    if (d && d.classList.contains('show')) return { dialogue: true };
    if (UI.titleEl && UI.titleEl.className === 'show') return { box: UI.titleEl };
    return null;
  },
  visible(e) {
    if (e.disabled) return false;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(e);
    return s.visibility !== 'hidden' && s.display !== 'none' && s.pointerEvents !== 'none';
  },
  items(box) {
    const all = [...box.querySelectorAll(this.CLICKABLE)];
    // Clickable rows that hold their own buttons (e.g. a hero tile with an Assist button) stay
    // selectable too; only skip things nested inside a button.
    const out = [];
    for (const e of all) {
      if (e.parentElement && e.parentElement.closest('button')) continue;
      // A slider, tick box or dropdown inside a settings row: the whole row is the stop.
      const row = /^(INPUT|SELECT)$/.test(e.tagName) && e.closest('label');
      const it = row && box.contains(row) ? row : e;
      if (!out.includes(it) && this.visible(e)) out.push(it);
    }
    return out;
  },
  /* The control a stop stands for (the slider in a row, or the stop itself). */
  ctl(e) { return e && e.tagName === 'LABEL' ? (e.querySelector('input, select') || e) : e; },
  keyOf(e) {
    if (!e) return null;
    if (e.id) return '#' + e.id;
    const d = e.dataset, k = Object.keys(d).filter(x => x !== 'armed').map(x => x + '=' + d[x]).join(',');
    if (k) return e.tagName + '|' + k;
    return e.tagName + '|' + e.className.toString().replace(/\b(padfocus|on|sel)\b/g, '').trim() + '|' + e.textContent.trim().slice(0, 40);
  },
  center(e) { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; },

  setFocus(e, scroll = true) {
    if (this.el && this.el !== e) this.el.classList.remove('padfocus');
    this.el = e;
    if (!e) return;
    e.classList.add('padfocus');
    this.lastKey = this.keyOf(e); this.lastPt = this.center(e);
    if (scroll) try { e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (err) { /* old browser */ }
  },
  /* Menus redraw after most clicks, which throws the highlighted button away. Find it again. */
  refocus(list) {
    if (this.el && list.includes(this.el)) return;
    const same = this.lastKey && list.find(e => this.keyOf(e) === this.lastKey);
    if (same) return this.setFocus(same);
    if (this.lastPt && list.length && this.el) { // same menu, the button is gone: take the nearest
      const p = this.lastPt;
      return this.setFocus(list.reduce((a, b) => { const ca = this.center(a), cb = this.center(b); return Math.hypot(cb.x - p.x, cb.y - p.y) < Math.hypot(ca.x - p.x, ca.y - p.y) ? b : a; }));
    }
    // A new menu: start on its main button.
    // (Without scrolling to it: a long page should open at its top, not at its button.)
    this.setFocus(list.find(e => e.classList.contains('big') && e.classList.contains('btn')) || list[0] || null, false);
  },
  /* The nearest stop in a direction, or null. */
  find(list, dx, dy) {
    if (!this.el) return null;
    const c = this.center(this.el);
    let best = null, bs = Infinity;
    for (const e of list) {
      if (e === this.el) continue;
      const p = this.center(e), ax = p.x - c.x, ay = p.y - c.y;
      const along = ax * dx + ay * dy, across = Math.abs(ax * dy - ay * dx);
      if (along < 4) continue;
      const s = along + across * 2.2;
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  },
  /* The box that scrolls (the menu panel, or a list inside it). */
  scroller(box) {
    for (let e = this.el || box; e && e !== document.body; e = e.parentElement) {
      const st = getComputedStyle(e);
      if (/(auto|scroll)/.test(st.overflowY) && e.scrollHeight > e.clientHeight + 2) return e;
      if (e === box) break;
    }
    return box.scrollHeight > box.clientHeight + 2 ? box : null;
  },
  inView(e, sc) {
    if (!e || !sc) return true;
    const r = e.getBoundingClientRect(), v = sc.getBoundingClientRect();
    return r.bottom > v.top + 4 && r.top < v.bottom - 4;
  },
  /* Right stick: scroll freely. The highlight follows onto something still on screen. */
  stickScroll(box, list, dt) {
    const ax = Input.pad.axes, y = ax[3] || 0;
    if (Math.abs(y) < 0.25) return;
    const sc = this.scroller(box);
    if (!sc) return;
    Input.usingPad = true;
    sc.scrollTop += y * Math.abs(y) * 1100 * dt;
    if (!this.inView(this.el, sc)) {
      const v = sc.getBoundingClientRect(), mid = (v.top + v.bottom) / 2;
      const vis = list.filter(e => this.inView(e, sc));
      if (vis.length) {
        const pick = vis.reduce((a, b) => Math.abs(this.center(b).y - mid) < Math.abs(this.center(a).y - mid) ? b : a);
        if (this.el) this.el.classList.remove('padfocus');
        this.el = pick; pick.classList.add('padfocus'); this.lastKey = this.keyOf(pick); this.lastPt = this.center(pick);
      }
    }
  },
  /* Sliders and dropdowns take left / right as a value change. */
  adjust(e, dir) {
    if (e.tagName === 'INPUT' && e.type === 'range') {
      const st = +e.step || 1, v = Math.min(+e.max, Math.max(+e.min, +e.value + st * dir));
      e.value = String(Math.round(v / st) * st); e.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    if (e.tagName === 'SELECT') {
      const n = e.options.length, i = (e.selectedIndex + dir + n) % n;
      e.selectedIndex = i; e.dispatchEvent(new Event('change', { bubbles: true })); SFX.play('ui');
      return true;
    }
    return false;
  },
  press(e) {
    e = this.ctl(e);
    if (!e) return;
    if (e.tagName === 'INPUT' && e.type === 'range') return;
    if (e.tagName === 'SELECT') { this.adjust(e, 1); return; }
    e.click();
  },
  back() {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
    delete Input.keys.Escape; delete Input.pressed.Escape;
    Input.usingPad = true; // the fake key press above would otherwise switch the game to keyboard mode
  },
  /* Direction from the D-pad or left stick, with key-repeat while held. */
  dir(now) {
    const p = Input.pad, ax = p.axes, b = Input.padNow || [];
    let d = b[12] ? 'u' : b[13] ? 'd' : b[14] ? 'l' : b[15] ? 'r' : null;
    if (!d && p.mapping !== 'standard' && ax.length > 7) {
      // Some Android pads report the D-pad as a hat on axes 6 / 7 instead of as buttons.
      const hx = ax[6] || 0, hy = ax[7] || 0;
      d = hy < -0.5 ? 'u' : hy > 0.5 ? 'd' : hx < -0.5 ? 'l' : hx > 0.5 ? 'r' : null;
    }
    if (!d) {
      const x = ax[0] || 0, y = ax[1] || 0;
      if (Math.hypot(x, y) > 0.5) d = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'l' : 'r') : (y < 0 ? 'u' : 'd');
    }
    if (now < this.block) { this.held = d; this.holdT = now + 380; return null; }
    if (d !== this.held) { this.held = d; this.holdT = now + 380; return d; }
    if (d && now >= this.holdT) { this.holdT = now + 110; return d; }
    return null;
  },

  tick() {
    const r = this.root();
    if (!r || !Input.pad) { if (!r && this.el) this.setFocus(null); if (!r) this.ctx = null; this.wasMenu = !!r; this.held = null; return; }
    const now = performance.now(), hit = i => Input.padPressed(i);
    const fresh = !this.wasMenu; this.wasMenu = true;
    // Buttons still held from gameplay (or from the press that opened this menu) don't count.
    if (fresh) { Input.padHit = []; this.block = now + 250; }
    const d = this.dir(now);
    const any = d || (Input.padHit || []).some(Boolean) || Math.abs(Input.pad.axes[3] || 0) > 0.25;
    if (!Input.usingPad && !any) return;

    if (r.dialogue) {
      // A, B or X moves the talk on; Start skips the scene (like Esc).
      if (hit(0) || hit(1) || hit(2)) UI.advanceDialogue();
      else if (hit(9)) this.back();
      this.consume();
      return;
    }
    const list = this.items(r.box);
    if (!Input.usingPad) return;
    // A different menu (not the same one redrawn): start fresh on its main button.
    const ctx = r.box === UI.panel ? 'm:' + (UI.openHead || '') : 't';
    if (ctx !== this.ctx) { this.ctx = ctx; this.setFocus(null); this.lastKey = this.lastPt = null; }
    this.refocus(list);
    const v = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] }[d];
    if (v) {
      if (v[1] === 0 && this.el && this.adjust(this.ctl(this.el), v[0])) { /* changed a value */ }
      else {
        const best = this.find(list, v[0], v[1]), sc = v[1] ? this.scroller(r.box) : null;
        let scrolled = false;
        // Text between here and the next button (or no button at all): scroll through it first,
        // so nothing gets skipped. Once the next button is on screen, the highlight moves to it.
        if (sc && (!best || !this.inView(best, sc))) {
          const before = sc.scrollTop;
          sc.scrollTop += v[1] * sc.clientHeight * 0.4;
          scrolled = sc.scrollTop !== before;
        }
        if (!scrolled && best) { this.setFocus(best); SFX.play('ui'); }
      }
    }
    const dt = Math.min(0.05, (now - (this.lastT || now)) / 1000); this.lastT = now;
    this.stickScroll(r.box, list, dt);
    if (hit(0)) this.press(this.el);
    else if (hit(1) || (hit(9) && UI.modal && G.scene !== 'title')) this.back();
    else if (hit(4) || hit(5)) {
      const tabs = list.filter(e => e.classList.contains('tab'));
      const on = tabs.findIndex(e => e.classList.contains('on'));
      if (tabs.length && on >= 0) { const t = tabs[(on + (hit(5) ? 1 : tabs.length - 1)) % tabs.length]; this.setFocus(t); t.click(); }
    }
    this.consume();
  },
  /* A press used by a menu shouldn't also dash, attack or reopen the pause menu this frame. */
  consume() { Input.padHit = []; },

  init() {
    const st = document.createElement('style');
    st.textContent = `.padfocus{outline:3px solid #ffd56b!important;outline-offset:3px;box-shadow:0 0 16px rgba(255,213,107,.55)!important;position:relative;z-index:1}`;
    document.head.appendChild(st);
    // Any mouse or touch use hides the highlight until the pad is used again.
    const off = () => { if (this.el) { this.el.classList.remove('padfocus'); this.el = null; } };
    window.addEventListener('mousedown', off, true);
    window.addEventListener('touchstart', off, { capture: true, passive: true });
    const poll = Input.pollPad;
    Input.pollPad = function () { poll.call(this); try { PADNAV.tick(); } catch (e) { /* never break the game loop */ } };
  }
};
PADNAV.init();
