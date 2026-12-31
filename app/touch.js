'use strict';
/* The hand that's seen while Lance fills in a form. It's a drawing for the person who watches: the page only gets the scrolling, never made-up touches, and it never goes to an "I'm not a robot" box.
   How it moves comes from what is known about hands: smooth starts and stops (minimum jerk, Flash and Hogan), further and smaller takes longer (Fitts), a long reach lands a little short and is then put right (Meyer),
   a slight curve because a thumb turns around its joint, landings scattered around the middle, a trace of tremor, and pages that coast after a flick, slow down by friction and are caught again. */
const Touch = (() => {
  const mid = (x, a, b) => Math.min(b, Math.max(a, x)), bell = rnd => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()), even = u => u * u * u * (10 + u * (6 * u - 15)), STEP = 16;
  const rests = new Map();   // where each hand was last, as a share of the page's window
  /** g: the target {x, y, w, h} in the window, the window {vw, vh}, how far the page is scrolled {top} and can be {max}. → frames [ms, x, y, press 0-1, height 0-1, scroll], act: when the finger lifts off the target, ms: when the hand is gone */
  function plan(g, { tap = true, rnd = Math.random, who = '' } = {}) {
    const { vw, vh } = g, moves = [], rolls = [], rest = rests.get(who), hand = { x: (rest?.x ?? .82) * vw, y: (rest?.y ?? .8) * vh, up: 1 }; let t = 0, top = g.top;
    /** To a point through the air, down on it at the end. */
    const go = (x, y, w, { min = 0, up = 0 } = {}) => {
      const a = { ...hand }, dx = x - a.x, dy = y - a.y, d = Math.hypot(dx, dy) || 1, time = Math.max(min, (130 + 95 * Math.log2(1 + d / Math.max(w, 16))) * Math.exp(bell(rnd) * .1)), bow = d * mid(.07 + bell(rnd) * .025, .01, .14) * (dx < 0 ? 1 : -1), short = d > 160 ? mid(.955 + bell(rnd) * .02, .9, 1) : 1, turn = .78;
      const way = u => short === 1 ? even(u) : u < turn ? short * even(u / turn) + (1 - short) * even(mid((u - turn * .82) / (1 - turn * .82), 0, 1)) : short + (1 - short) * even(mid((u - turn * .82) / (1 - turn * .82), 0, 1));
      moves.push({ a: t, b: t + time, f: u => { const s = way(u), c = Math.sin(Math.PI * Math.min(1, s)) * bow; return [a.x + dx * s - dy / d * c, a.y + dy * s + dx / d * c, 0, a.up + (up - a.up) * even(u) + Math.sin(Math.PI * u) * mid(d / 900, 0, .35)]; } }); t += time; Object.assign(hand, { x, y, up });
    };
    const roll = (time, f) => rolls.push({ a: t, b: t + time, f });
    let coast = null;   // the page rolling on by itself after a flick
    /** The finger comes down on the page, and stops it if it still rolls. */
    const land = dir => { const x = vw * mid(.7 + bell(rnd) * .05, .55, .85), y = vh * (dir > 0 ? .7 : .34) + bell(rnd) * vh * .03; go(x, y, 90); if (coast) { const c = coast, r = rolls.at(-1), stop = Math.min(t, r.b); r.b = stop; r.f = u => c.at(c.a + u * (stop - c.a)); top = c.at(stop); coast = null; } };
    /** One stroke that moves the page by `far`. A long one is a flick: the page goes on by itself and slows down. → when it has come to rest */
    const stroke = far => {
      const dir = Math.sign(far), n = Math.abs(far), { x, y } = hand, from = top;
      const drag = (d, time, f) => { const lean = bell(rnd) * 5 - d * .05; moves.push({ a: t, b: t + time, f: u => { const p = f(u); return [x + lean * p / Math.max(d, 1), y - dir * p, Math.min(1, u * 6, 1), 0]; } }); roll(time, u => from + dir * f(u)); t += time; Object.assign(hand, { x: x + lean, y: y - dir * d }); };
      if (n < 110) { drag(n, (240 + n * 2.1) * Math.exp(bell(rnd) * .1), u => n * even(u)); top = from + far; t += 40 + rnd() * 50; const h = { ...hand }; moves.push({ a: t, b: t + 60, f: u => [h.x, h.y, 1 - u, u * .4] }); hand.up = .4; t += 60; return t; }
      const time = 115 + rnd() * 70, slow = 235 + rnd() * 50, d = n / (1 + 1.7 * slow / time), v = 1.7 * d / time, long = slow * Math.log(v / .03), full = 1 - Math.exp(-long / slow), goes = n - d;
      drag(d, time, u => d * (3 * u * u - 2 * u * u * u) + v * time * (u * u * u - u * u)); const at = from + dir * d, a = t; coast = { a, at: x => at + dir * goes * (1 - Math.exp(-mid(x - a, 0, long) / slow)) / full }; rolls.push({ a, b: a + long, f: u => at + dir * goes * (1 - Math.exp(-u * long / slow)) / full });
      const h = { ...hand }, after = 10 + rnd() * 14; moves.push({ a: t, b: t + 150, f: u => [h.x, h.y - dir * after * (1 - (1 - u) ** 3), Math.max(0, 1 - u * 4), .5 * even(u)] }); Object.assign(hand, { y: h.y - dir * after, up: .5 });
      top = from + far; t += 150; return a + long;   // the hand is free again while the page still coasts
    };
    // the page moves only when the target isn't in a comfortable place, as with a person
    let need = 0, still = 0; if (g.y < vh * .1 || g.y + Math.min(g.h, vh * .5) > vh * .74) need = mid(g.y + Math.min(g.h, vh * .5) / 2 - vh * (.34 + rnd() * .16), -g.top, Math.max(0, g.max - g.top)); const goal = g.top + need;
    if (Math.abs(need) >= 4) for (let k = 0; k < 14; k++) {
      if (Math.abs(goal - top) < .5) break; if (k > 9) { t = Math.max(t, still); coast = null; } else land(Math.sign(goal - top)); const left = goal - top, n = Math.abs(left), dir = Math.sign(left);
      if (k > 9) { const a = top, time = Math.max(420, 160 * n / vh); roll(time, u => a + left * even(u)); top = goal; t += time; still = t; break; }   // a very long page: the rest in one glide
      const big = vh * (k > 4 ? 2.4 : .75 + rnd() * .4); if (n > big * 1.15) { still = stroke(dir * big); t = Math.max(t, t + (still - t) * (.35 + rnd() * .2) - 120); if (rnd() < .25) t += 180 + rnd() * 260; continue; }
      const off = n > 260 && rnd() < .35 ? mid(1 + bell(rnd) * .06, .88, 1.1) : 1, to = off === 1 ? left : mid(top + left * off, 0, g.max) - top; still = stroke(to); if (off !== 1) { t = Math.max(t, still + 60 + rnd() * 120); coast = null; }
    }
    let act = Math.max(t, still); if (tap) {
      const w = Math.max(g.w, 8), hh = Math.max(g.h, 8), x = g.x + mid((w > vw * .5 ? .42 : .5) * w + bell(rnd) * Math.min(w * .13, vw * .07), Math.min(6, w / 2), w - Math.min(6, w / 2)), y = g.y - need + mid(hh / 2 + bell(rnd) * Math.min(hh * .12, 5), Math.min(5, hh / 2), hh - Math.min(5, hh / 2));
      go(x, y, Math.min(w, hh * 2), { min: Math.max(0, still - t + 30) }); const hold = mid(86 * Math.exp(bell(rnd) * .24), 50, 170), sink = 1 + rnd() * 1.5; moves.push({ a: t, b: t + hold, f: u => [x, y + sink * u, Math.min(1, u * hold / 34), 0] }); t += hold; act = t;
      const bx = x + (vw * .82 - x) * (.1 + rnd() * .1), by = y + (vh * .84 - y) * (.12 + rnd() * .1); moves.push({ a: t, b: t + 460, f: u => [x + (bx - x) * even(u), y + sink + (by - y) * even(u), Math.max(0, 1 - u * 9), even(Math.min(1, u * 1.3))] }); t += 460; rests.set(who, { x: mid(bx / vw, .05, .95), y: mid(by / vh, .05, .95) });
    }
    // one row per frame: where the hand is, how hard it presses, how high it hovers, and the page under it
    const frames = [], ends = Math.max(t, act), p1 = rnd() * 6.3, p2 = rnd() * 6.3; let m = 0, r = 0, last = [hand.x, hand.y, 0, 1], s = g.top; moves.sort((a, b) => a.a - b.a); if (moves.length) last = moves[0].f(0);
    for (let at = 0; ; at = Math.min(at + STEP, ends)) {
      while (m < moves.length && at >= moves[m].b) last = moves[m++].f(1); if (m < moves.length && at >= moves[m].a) last = moves[m].f((at - moves[m].a) / (moves[m].b - moves[m].a));
      while (r < rolls.length && at >= rolls[r].b) s = rolls[r++].f(1); if (r < rolls.length && at >= rolls[r].a) s = rolls[r].f((at - rolls[r].a) / (rolls[r].b - rolls[r].a));
      const j = .45 * (.3 + last[3]); frames.push([Math.round(at), +(last[0] + Math.sin(at * .058 + p1) * j).toFixed(1), +(last[1] + Math.sin(at * .067 + p2) * j).toFixed(1), +last[2].toFixed(2), +mid(last[3], 0, 1.4).toFixed(2), +s.toFixed(1)]); if (at >= ends) break;
    }
    if (need) for (const f of frames) if (f[0] >= Math.max(still, 0)) f[5] = +goal.toFixed(1); return { frames, act: Math.round(act), ms: Math.round(ends), need, tap };
  }
  return { plan, forget: who => { rests.delete(who); } };
})();
