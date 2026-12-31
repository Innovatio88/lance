'use strict';
/* The person's own typing rhythm. Lance measures the time between two keys while the person types in the app, and types the forms in that same rhythm, between 60 and 120 words a minute.
   Kept are only times, sorted by the kind of reach (first letter of a word, same finger, other hand, ...). Which keys they were is never kept, and password fields are left out.
   How a text is played: every key gets one of the person's own times for that kind of reach (the quantiles of their measured times, slightly smoothed). Neighbouring keys go together as they do for the person (a Gaussian copula with their own lag-1 correlation),
   the speed wanders slowly around theirs (an Ornstein-Uhlenbeck walk that goes on from field to field), and words have a shape: a small breath before, quick in the middle, slower at the end. */
const Typing = (() => {
  const SLOW = 60, FAST = 120, KEEP = 160, ENOUGH = 40, FINGER = Object.fromEntries(['qaz', 'wsx', 'edc', 'rfvtgb', 'yhnujm', 'ik', 'ol', 'p'].flatMap((l, n) => [...l].map(c => [c, n]))), ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  // what is usual where nothing is measured yet, 1 = an average key. After Dhakal et al., "Observations on Typing from 136 Million Keystrokes" (CHI 2018): changing hands is a little faster, the first letter of a word slower, and a double letter takes about 145 ms at any speed: slow for a fast typist, quick for a slow one
  const USUAL = { start: 1.24, space: .92, digit: 1.3, sign: 1.5, across: .91, beside: 1.02, finger: 1.27, twice: 1.1 }, PAIRS = new Set('th he in er an re on at en nd st es or te ed is it al ar to nt ng se ha ou'.split(' '));
  const mid = (x, a, b) => Math.min(b, Math.max(a, x)), mean = l => l.reduce((s, x) => s + x, 0) / l.length, letter = c => /\p{L}/u.test(c || '');
  const reach = (a, b) => { if (/\s/.test(b)) return 'space'; if (/\d/.test(b)) return 'digit'; if (!letter(b)) return 'sign'; if (!letter(a)) return 'start'; const x = a.toLowerCase(), y = b.toLowerCase(); if (x === y) return 'twice'; const f = FINGER[x], g = FINGER[y]; return f === undefined || g === undefined ? 'beside' : f === g ? 'finger' : f < 4 === g < 4 ? 'beside' : 'across'; };
  const blank = () => ({ ...Object.fromEntries(Object.keys(USUAL).map(k => [k, []])), near: [], keys: 0, back: 0 }), times = p => Object.keys(USUAL).flatMap(k => p[k] || []), enough = p => times(p).length >= ENOUGH;

  const last = new WeakMap(), keep = (l, x) => { l.push(x); if (l.length > KEEP) l.splice(0, l.length - KEEP); };
  /** One change in a field. Exactly one more character, soon after the one before it, is a key; one less is a correction. Pasted, dictated and suggested words don't count. */
  function heard(p, el, at) {
    const v = el.value, o = last.get(el), now = { at, n: v.length }; last.set(el, now); if (!o) return false; if (v.length === o.n - 1) { p.back++; return false; } if (v.length !== o.n + 1) return false;
    const gap = Math.round(at - o.at); if (gap < 35 || gap > 700) return false; const i = (el.selectionStart ?? v.length) || v.length; const k = reach(v[i - 2], v[i - 1]); keep(p[k], gap); p.keys++; if (o.gap) keep(p.near, [o.gap, o.k, gap, k]); now.gap = gap; now.k = k; return true;
  }
  /** Words a minute, five characters to a word. */
  const speed = p => enough(p) ? Math.round(12000 / mean(times(p))) : 0;
  /** How much one key's time goes along with the one before it, 0 to 1: the correlation of what's left when the kind of reach is taken out. */
  const link = p => { const l = p.near || []; if (l.length < 25) return .3; const usual = {}, left = (g, k) => Math.log(g) - (usual[k] ??= mean((p[k]?.length > 4 ? p[k] : times(p)).map(Math.log))), a = l.map(x => left(x[0], x[1])), b = l.map(x => left(x[2], x[3])), m = mean(a), n = mean(b), c = mean(a.map((x, i) => (x - m) * (b[i] - n))), d = Math.sqrt(mean(a.map(x => (x - m) ** 2)) * mean(b.map(x => (x - n) ** 2))); return d ? mid(c / d, 0, .75) : .3; };
  const MISSPELT = { received: 'recieved', receive: 'recieve', separate: 'seperate', different: 'diffrent', because: 'becuase', bought: 'bougth', the: 'teh', street: 'steet', avenue: 'avenu', store: 'sotre', their: 'thier', several: 'severl', purchase: 'purchse', purchased: 'purchsed', address: 'adress', between: 'betwen', during: 'durring', definitely: 'definately', refund: 'refnud', account: 'acount', which: 'wich', probably: 'probaly', product: 'prodcut', market: 'markte', grocery: 'grocrey', groceries: 'grocreies', company: 'compnay' };
  const bell = rnd => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());   // Box-Muller
  const phi = z => { const t = 1 / (1 + .2316419 * Math.abs(z)), q = Math.exp(-z * z / 2) * .3989423 * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - q : q; };
  let mood = null;   // where the speed has wandered to; it carries over to the next field
  const slipNear = (c, rnd) => { const r = ROWS.find(x => x.includes(c.toLowerCase())); if (!r) return c; const i = r.indexOf(c.toLowerCase()), n = r[i + (rnd() < .5 ? -1 : 1)] || r[i ? i - 1 : 1]; return c === c.toLowerCase() ? n : n.toUpperCase(); };
  /** The keys for a text: [pause before it in milliseconds, character], '\b' takes one back. clean: without a slip of the finger, for signatures and codes. */
  function play(text, p, { rnd = Math.random, clean = false } = {}) {
    const all = times(p), own = enough(p), m = own ? mean(all) : 133, home = mid(12000 / m, SLOW + 10, FAST - 10), rho = link(p), sorted = Object.fromEntries(Object.keys(USUAL).map(k => [k, own && p[k]?.length >= 8 ? p[k].map(x => Math.log(x / m)).sort((a, b) => a - b) : null]));
    if (mood === null) mood = bell(rnd) * .12; let z = bell(rnd), speeds = 0; const chars = [...text], out = [], drift = () => { mood = mid(mood * .82 + bell(rnd) * .11, -.38, .38); };
    const base = k => { const u = phi(z), l = sorted[k]; if (!l) return USUAL[k] * Math.exp((z * .24) + .04); const at = u * (l.length - 1), i = Math.floor(at), q = l[i] + ((l[i + 1] ?? l[i]) - l[i]) * (at - i), sd = Math.sqrt(mean(l.map(x => (x - mean(l)) ** 2))); return Math.exp(q + bell(rnd) * .4 * sd * l.length ** -.2); };
    const word = i => { let a = i, b = i; while (a > 0 && !/\s/.test(chars[a - 1])) a--; while (b < chars.length && !/\s/.test(chars[b])) b++; return [a, b]; }, rate = p.keys > 150 ? mid(p.back / p.keys / 2, .012, .04) : .022;   // the same study: corrections are 3.4 % of a fast typist's keys and about 6 % of everybody's, and a slip takes about two of them
    let slips = clean || /@|\d{3}/.test(text) || chars.length < 5 ? 0 : 1 + Math.floor(chars.length / 45);
    const key = (i, ch, before) => { z = rho * z + Math.sqrt(1 - rho * rho) * bell(rnd); const k = reach(before, ch); let f = base(k); const [a, b] = word(i), n = b - a; if (k === 'start' || k === 'digit' && !/\d/.test(before || '')) { if (i > a) f *= 1.2; else if (i) { drift(); f *= 1 + mid(n, 0, 12) * .025; if (rnd() < .06) f *= 1.8 + rnd() * 1.6; } } else if (n > 3 && i > a) f *= .93 + .2 * ((i - a) / (n - 1) * 2 - 1) ** 2; if (PAIRS.has((before + ch).toLowerCase())) f *= .88; const w = mid(home * Math.exp(mood), SLOW + 2, FAST - 2); speeds += w; return 12000 / w * mid(f, .32, 4.5); };
    /** What the hands do wrong from here on, up to where the eyes notice it, or ''. */
    const slip = (i, [a, b], rate) => {
      const w = chars.slice(a, b).join(''), rest = k => rnd() < .5 ? '' : chars.slice(i + k, Math.min(b, i + k + 1 + Math.floor(rnd() * 2))).join(''), c = chars[i], n = chars[i + 1];
      if (i === a) { const m = MISSPELT[w.toLowerCase()]; if (m && rnd() < .09) return c === c.toLowerCase() ? m : m[0].toUpperCase() + m.slice(1); if (w.includes('’') || w.includes("'")) { if (rnd() < .2) return w.replace(/['’]/, ''); } if (c !== c.toLowerCase() && b - a > 2 && rnd() < rate * 2.2) return c.toLowerCase() + rest(1); return ''; }
      if (c === ' ' && n && i > 0 && rnd() < rate * .6) return rest(1) || (letter(n) ? n : ''); if (b - a < 4 || !/^[a-z]+$/i.test(w) || i >= b - 1 || rnd() >= rate) return '';
      // wrong key, key left out, key too many: 1.65 to 0.8 to 0.67 in that study. Two keys in the wrong order come from two hands that aren't in step
      const k = rnd(), more = chars.slice(i + 2, Math.min(b, i + 2 + Math.floor(rnd() * 3))).join(''); return k < .47 ? slipNear(c, rnd) + rest(1) : k < .7 ? (n !== c ? n + more : c + c + c) : k < .86 || n === c || reach(c, n) !== 'across' ? c + c + (rnd() < .5 ? n : '') : n + c + more;
    };
    for (let i = 0; i < chars.length; i++) {
      const bad = slips ? slip(i, word(i), rate) : ''; if (bad) { slips--; let was = chars[i - 1]; for (const c of bad) { out.push([key(i, c, was), c]); was = c; } for (let j = 0; j < bad.length; j++) out.push([j ? 80 + rnd() * 50 : 230 + rnd() * 260, '\b']); }   // typed wrong, noticed, taken back; then it's typed right
      out.push([key(i, chars[i], chars[i - 1]) * (bad ? 1.3 : rnd() < .015 ? 1.6 + rnd() : 1), chars[i]]);   // more careful right after a slip, and now and then a short lapse: the long tail that measured typing has
    }
    const want = mid(speeds / Math.max(1, out.filter(x => x[1] !== '\b').length || 1), SLOW + 2, FAST - 2) || home, now = 12000 * chars.length / out.reduce((s, x) => s + x[0], 0); return out.map(([g, c]) => [Math.round(g * now / want), c]);   // whatever happened on the way: over the whole field it's the speed of this moment
  }
  /** The look at the next question before the hands start: longer for a longer question. */
  const glance = (label, rnd = Math.random) => mid(260 + Math.min(String(label || '').length, 120) * 5, 260, 800) * Math.exp(bell(rnd) * .28);
  return { blank, heard, speed, play, glance, link, reach, count: p => times(p).length };
})();
