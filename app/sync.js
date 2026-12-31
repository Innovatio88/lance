'use strict';
/* The same account on several devices, without anything online. When the person presses Sync, two devices on the same network find each other and both end up with the same: details, answers, ticks, the sheet and the proofs.
   Which devices: only those that hold the same account key. They recognize each other with one-time numbers and an HMAC, and each talk has a fresh AES-256-GCM key. A new device gets the account once: both screens show the same six digits (ECDH P-256, with a commitment, so nobody in between can choose them), the person says yes on the device that has the account, and the copy that goes over still opens only with the email and password.
   Who calls whom: the phone listens while Lance is open, a computer only calls (its firewall stays shut). Java and C# are postmen: they carry text and never see what's in it.
   Merging: every part of the data has the time of its last change (D.at), also what was deleted; the newer change wins, part by part. A claim that was filed is never lost to a device that didn't know about it. */
const Sync = (() => {
  const C = crypto.subtle, T = '\t', { b64, raw, rnd } = Vault.tools, enc = new TextEncoder(), dec = new TextDecoder(), PIECE = 400000, HOLD = 180000, SAME = 600000, token = (n = 16) => b64(rnd(n)).replace(/[+/=]/g, 'x');
  const mac = async (k, t) => new Uint8Array(await C.sign('HMAC', await C.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(t))), sha = async t => b64(await C.digest('SHA-256', enc.encode(t))), aes = k => C.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']), tag = async (k, ...a) => b64(await mac(k, a.join('|'))).slice(0, 32);
  const shut = async (key, o, about) => { const iv = rnd(12); return { iv: b64(iv), d: b64(await C.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(about) }, key, enc.encode(JSON.stringify(o)))) }; }, unshut = async (key, x, about) => JSON.parse(dec.decode(await C.decrypt({ name: 'AES-GCM', iv: raw(x.iv), additionalData: enc.encode(about) }, key, raw(x.d))));
  const can = () => !WEB && !!N.lanFind, myName = () => `${PC ? 'Computer ' : ''}${N.who?.() || (PC ? '' : 'Phone')}`.trim().slice(0, 60);

  // ---- what changed when ----
  /** How deep each part is looked at: 1 = every entry, 2 = every entry of every lawsuit. Not in here, because it belongs to one device: going, ran, looked, log, keys (typing rhythm), fewer, mind. */
  const MAPS = { me: 1, std: 1, asked: 1, tick: 1, no: 1, ways: 1, seen: 1, later: 1, told: 1, extra: 1, ids: 2, ask: 2, q: 2, by: 2 }, LISTS = { bank: b => b.k, papers: p => p.id, not: x => `${x.k}|${x.kid || ''}` }, WHOLE = ['lived', 'cars', 'auth', 'only', 'batch', 'daily', 'easy', 'more', 'done'];
  /** A line of the sheet in parts, so the daily look at the official site can't undo a payment the person noted meanwhile. */
  const PARTS = { st: ['st', 'seen', 'fresh'], pay: ['paid', 'got'], note: ['note'] }, APART = new Set(Object.values(PARTS).flat()), SHOWN = new Set(['hear', 'pay', 'amt', 'base', 'when', 'news', 'stage', 'left', 'ways']), core = r => Object.fromEntries(Object.entries(r).filter(([k]) => !APART.has(k)));
  const sorted = (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x, same = v => JSON.stringify(v, sorted), sent = r => !!r && (!!r.at || /^(Filed|Sent|Approved|Paid|Turned down|Pays by itself)$/.test(r.status));
  const flat = d => {
    const m = new Map(), put = (p, v, seen = v) => { if (v !== undefined) m.set(p, { v, print: same(seen) }); };
    for (const [k, deep] of Object.entries(MAPS)) for (const [a, x] of Object.entries(d[k] || {})) if (deep === 1) put(k + T + a, x); else for (const [b, y] of Object.entries(x || {})) put(k + T + a + T + b, y);
    for (const k of WHOLE) put(k, d[k]); put('kids' + T + 'on', d.kids?.on); for (const x of d.kids?.l || []) put('kids' + T + 'l' + T + x.k, x); for (const [k, key] of Object.entries(LISTS)) for (const x of d[k] || []) put(k + T + key(x), x);
    for (const r of d.rows || []) { const c = core(r), at = 'rows' + T + r.id + T; put(at + 'core', c, Object.fromEntries(Object.entries(c).filter(([k]) => !SHOWN.has(k)))); for (const [k, l] of Object.entries(PARTS)) { const x = Object.fromEntries(l.filter(f => r[f]).map(f => [f, r[f]])); if (Object.keys(x).length) put(at + k, x); } }
    return m; };
  let was = null, whose = null; const base = d => { whose = d; was = new Map([...flat(d)].map(([p, x]) => [p, x.print])); };
  /** Before each save: what is different from the last one gets the time of now. */
  const note = d => { if (!d) return; if (whose !== d) return base(d); const now = flat(d), at = d.at = d.at || {}, t = Math.max(Date.now(), (d.clk || 0) + 1); let n = 0; for (const [p, x] of now) if (was.get(p) !== x.print) { at[p] = t; n++; } for (const [p, old] of was) if (!now.has(p)) { at[p] = t; n++; if (/^rows\t.*\tcore$/.test(p) && sent(JSON.parse(old))) (d.cut = d.cut || {})[p] = 1; } if (!n) return; d.clk = t; was = new Map([...now].map(([p, x]) => [p, x.print])); };
  /** What has to change in `mine` so both are the same. Both devices come to the same result, whoever starts. */
  const plan = (mine, theirs) => {
    const A = flat(mine), B = flat(theirs), ta = mine.at || {}, tb = theirs.at || {}, set = [], at = { ...ta }; for (const [p, t] of Object.entries(tb)) if (!(at[p] >= t)) at[p] = t;
    for (const p of new Set([...A.keys(), ...B.keys()])) { const x = A.get(p), y = B.get(p); if (x?.print === y?.print) continue; const i = ta[p] ?? (x ? 0 : -1e15), j = tb[p] ?? (y ? 0 : -1e15); let yes = i !== j ? j > i : !x || !!y && (y.print.length !== x.print.length ? y.print.length > x.print.length : y.print > x.print);
      if (/^rows\t.*\tcore$/.test(p)) { const w = yes ? y : x, l = yes ? x : y, knew = w ? sent(w.v) : !!(yes ? theirs : mine).cut?.[p]; if (l && sent(l.v) && !knew) yes = !yes; } if (yes) set.push([p, y]); }
    return { set: set.sort(([a], [b]) => (b.endsWith(T + 'core') ? 1 : 0) - (a.endsWith(T + 'core') ? 1 : 0)), at, clk: Math.max(mine.clk || 0, theirs.clk || 0), cut: { ...theirs.cut, ...mine.cut }, new: JSON.stringify(sorted('', at)) !== JSON.stringify(sorted('', ta)) }; };
  const inList = (l, key, id, y) => { const i = l.findIndex(x => key(x) === id); if (!y) { if (i >= 0) return l.splice(i, 1)[0]; } else if (i < 0) l.push(y.v); else l[i] = y.v; return null; };
  /** Does it, in place. → the names of proof pages nobody needs any more */
  const take = (d, p) => {
    const gone = []; let more = false;
    for (const [path, y] of p.set) { const [k, a, ...rest] = path.split(T), b = rest.join(T);
      if (MAPS[k]) { const o = d[k] = d[k] || {}, to = MAPS[k] === 1 ? o : o[a] = o[a] || {}, f = MAPS[k] === 1 ? a : b; if (y) to[f] = y.v; else delete to[f]; }
      else if (LISTS[k]) { const x = inList(d[k] = d[k] || [], LISTS[k], a, y); if (k === 'papers' && x) gone.push(...x.pages.map(q => q.n)); }
      else if (k === 'kids') { if (a === 'on') d.kids.on = !!y?.v; else inList(d.kids.l, x => x.k, b, y); }
      else if (k === 'rows') { const r = d.rows.find(x => x.id === a); if (b === 'core') { if (!y) d.rows = d.rows.filter(x => x !== r); else if (r) Object.assign(r, y.v); else { d.rows.push({ note: '', paid: '', got: '', ...y.v }); more = true; } } else if (r) for (const f of PARTS[b] || []) { if (y?.v[f]) r[f] = y.v[f]; else if (f === 'st') delete r.st; else r[f] = ''; } }
      else if (WHOLE.includes(k) && y) d[k] = y.v; }
    if (more) d.rows.sort((x, y) => (x.added || '') < (y.added || '') ? -1 : (x.added || '') > (y.added || '') ? 1 : 0);
    d.at = p.at; if (p.clk) d.clk = p.clk; const left = flat(d), cut = Object.fromEntries(Object.entries(p.cut).filter(([q]) => !left.has(q))); if (Object.keys(cut).length) d.cut = cut; else delete d.cut; base(d); return gone; };

  // ---- the devices of this account ----
  let meta = null; const known = () => { const id = Vault.me(); if (!id) return null; if (meta?.id !== id) { let t = null; try { t = JSON.parse(N.unseal(N.load('l-' + id)) || 'null'); } catch { /* none yet */ } meta = { id, me: t?.me || token(6), devs: t?.devs || {} }; } return meta; };
  const devices = () => Object.values(known()?.devs || {}).sort((a, b) => b.at - a.at), linked = () => devices().length > 0, met = (dev, name) => { const m = known(); if (!m || !/^\w{4,12}$/.test(dev) || dev === m.me) return; m.devs[dev] = { name: String(name || 'Another device').slice(0, 60), at: Date.now() }; const s = N.seal(JSON.stringify({ me: m.me, devs: m.devs })); if (s) N.save('l-' + m.id, s); };
  const lately = t => { const d = new Date(t); return `${today(d) === today() ? 'today' : nice(today(d))} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`; };

  // ---- one talk between two devices that have the same account ----
  let ui = null, port = 0, busy = 0; const talks = new Map(), own = new Set();
  /** Nothing is merged under the person's hands: not during a run, an open question or the questions at the start. */
  const free = () => !!D && !job && !(dailyOn && !ui?.force) && (!!ui?.join || !($('ask').open && !ui) && !document.querySelector('dialog.scan') && !$('tabs').hidden), still = () => { if (!free()) return false; const e = document.activeElement; if (e?.matches?.('input, textarea, select') && !e.closest('dialog')) e.blur(); return ui?.join || !all1('main .warn[role=alert]').some(x => x.textContent); };   // what was typed counts first
  const why = () => job || dailyOn ? 'run' : 'open', WAIT = { run: n => `Lance is filling in claims on ${n}. Sync when it’s done.`, open: n => `Finish what’s open in Lance on ${n}, then press Sync again.` };
  const lacks1 = async l => { const o = []; for (const p of l) for (const x of p?.pages || []) if (/^p-[a-z0-9-]{4,30}$/.test(x.n) && !await Shelf.get(x.n).catch(() => null)) o.push(x.n); return o; }, papersIn = p => { const gone = new Set(p.set.filter(([, y]) => !y).map(([k]) => k)); return [...(D.papers || []).filter(x => !gone.has('papers' + T + x.id)), ...p.set.filter(([k, y]) => y && k.startsWith('papers' + T)).map(([, y]) => y.v)]; };   // also those already in the list whose pages never arrived: a new device, or a sync that was cut off
  const fold = async theirs => { note(D); const p = plan(D, theirs); if (!p.set.length && !p.new) return 0; const gone = take(D, p); await save(); for (const n of gone) await Shelf.drop(n).catch(() => 0); return p.set.length; };
  const mineNow = async () => { await save(); return { dev: known().me, name: myName(), ...Vault.record() }; }, page = async (n, k) => { const t = /^p-[a-z0-9-]{4,30}$/.test(n) ? await Shelf.get(n).catch(() => null) : null; return { t: t ? t.slice(k * PIECE, (k + 1) * PIECE) : null, more: !!t && t.length > (k + 1) * PIECE }; };
  const shelve = async (n, t) => { const x = JSON.parse(t); if (typeof x.iv !== 'string' || typeof x.d !== 'string') throw new Error('odd page'); await Vault.show(n, x); await Shelf.put(n, t); };   // kept only if this account's key opens it
  /** The one that was called answers. */
  async function serve(q, s) {
    busy = Date.now();
    if (q.op === 'get') return still() ? mineNow() : { busy: why(), name: myName() };
    if (q.op === 'page') return page(q.n, q.k);
    if (q.op === 'put') { s.theirs = await Vault.read(q.id, q.rec); s.dev = q.dev; s.name = q.name; s.bits = {}; note(D); return { lack: await lacks1(papersIn(plan(D, s.theirs))) }; }
    if (q.op === 'bit') { s.bits[q.n] = (s.bits[q.n] || '') + q.t; if (!q.more) { await shelve(q.n, s.bits[q.n]); delete s.bits[q.n]; } return { ok: 1 }; }
    if (q.op === 'done') { if (!s.theirs) return null; if (!still()) return { busy: why(), name: myName() }; await fold(s.theirs); met(s.dev, s.name); s.theirs = null; setTimeout(() => finish(s.name), 50); return { ok: 1 }; }
    return null;
  }
  /** The one that calls does the work: gets the other side's data, merges, gives the result back. */
  async function both(f) {
    const t0 = Date.now(), say = async q => { const n = f.c = (f.c || 0) + 1, r = await call('lanAsk', f.host, f.port, JSON.stringify({ n: f.n, c: n, ...await shut(f.key, q, `c ${f.n} ${n}`) })); if (!r?.text) throw new Error('no answer to ' + q.op + (r?.bad ? ': ' + r.bad : '')); const a = await unshut(f.key, JSON.parse(r.text), `s ${f.n} ${n}`); if (!a) throw new Error('refused ' + q.op); return a; };
    if (!still()) return { busy: why(), name: `this ${HERE}` }; const t = await say({ op: 'get' }); if (t.busy) return t; const theirs = await Vault.read(t.id, t.rec); note(D);
    for (const n of await lacks1(papersIn(plan(D, theirs)))) { let text = ''; for (let k = 0; ; k++) { const x = await say({ op: 'page', n, k }); if (!x.t) { text = ''; break; } text += x.t; if (!x.more) break; } if (text) await shelve(n, text); }
    if (!still()) return { busy: why(), name: `this ${HERE}` }; const n = await fold(theirs), a = await say({ op: 'put', ...await mineNow() });
    for (const x of a.lack) for (let k = 0; ; k++) { const y = await page(x, k); if (!y.t) break; await say({ op: 'bit', n: x, t: y.t, more: y.more }); if (!y.more) break; }
    const e = await say({ op: 'done' }); if (e.busy) return e; met(t.dev, t.name); Bugs.add('', 'sync', `${n} changes, ${a.lack.length} pages, ${Date.now() - t0} ms`); return { ok: true, name: t.name };
  }

  // ---- finding each other ----
  const listen = async () => { if (!N.lanOn) return true; const r = await call('lanOn'); port = r?.port || 0; return !!port; }, deaf = () => { if (port) { port = 0; N.lanOff(); } };
  /** A new device is being connected: the ones already known don't get in between. */
  const adding = () => !!ui && (!!ui.pair || !!ui.busy2 || !!ui.add && !ui.paired);
  /** Asks the network who has this account. `pair`: also who else wants to connect a new device. */
  const find = async (flag, ms, pair) => {
    const n = token(), k = adding() ? null : Vault.sync(), l = []; own.add(n); setTimeout(() => own.delete(n), 60000); if (k) l.push(['LANCE1', 'q', n, flag, await tag(k, 'q', n, flag)].join(' ')); if (pair) l.push(['LANCE1', 'p', n, pair.id, N.lanOn ? 'b' : 'c'].join(' ')); if (!l.length) return { same: [] }; const r = await call('lanFind', JSON.stringify(l), ms); if (!Array.isArray(r)) throw new Error(r?.bad || 'no network'); const o = { same: [] };
    for (const x of r) { const [v, kind, m, ...a] = String(x.text).split(' '); if (v !== 'LANCE1' || m !== n) continue; if (kind === 'a' && k && !o.same.some(y => y.host === x.host) && a[2] === await tag(k, 'a', n, a[0], a[1])) o.same.push({ host: x.host, port: +a[1], n, key: await aes(await mac(k, `k|${n}|${a[0]}`)) }); if (kind === 'b' && pair && !o.pair) o.pair = { host: x.host, port: +a[0], n }; }
    return o; };
  /** A call into the room. Only someone with the same account, or a new device while Sync is pressed here, gets an answer. */
  async function hello(text) {
    const [v, kind, n, ...a] = text.split(' '); if (v !== 'LANCE1' || !/^\w{16,40}$/.test(n) || own.has(n)) return ''; const k = Vault.sync();
    if (kind === 'q') { if (!D || !k || a[1] !== await tag(k, 'q', n, a[0]) || a[0] !== 'now' && !ui || adding()) return ''; for (const [i, t] of talks) if (t.until < Date.now()) talks.delete(i); if (!talks.has(n)) talks.set(n, { s: token(), last: 0, until: Date.now() + 300000 }); const x = talks.get(n); x.key = x.key || await aes(await mac(k, `k|${n}|${x.s}`)); return ['LANCE1', 'a', n, x.s, port, await tag(k, 'a', n, x.s, port)].join(' '); }   // every call comes three times: the same answer each time, or the two would have different keys
    if (kind === 'p') return ui && !ui.busy && !ui.paired && !ui.end && (a[1] === 'c' || ui.id > a[0]) ? `LANCE1 b ${n} ${port}` : '';   // of two phones the one with the higher number answers, so there's only one number to compare
    return '';
  }
  async function letter(text) { const m = JSON.parse(text); if (m.p) return pairAnswer(m); const s = talks.get(m.n); if (!D || !s || s.until < Date.now() || !(m.c > s.last)) return ''; const q = await unshut(s.key, m, `c ${m.n} ${m.c}`); s.last = m.c; const a = await serve(q, s); return JSON.stringify(await shut(s.key, a, `s ${m.n} ${m.c}`)); }
  window.lanHeard = async (id, air, text) => { let a = ''; try { a = await (air ? hello(text) : letter(text)) || ''; } catch (e) { if (!air) problem('sync', e); } N.lanSay(id, a); };

  // ---- connecting a new device, once ----
  const half = async () => { const k = await C.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']); return { k: k.privateKey, pub: b64(await C.exportKey('raw', k.publicKey)), r: token(), has: D ? linked() ? 'many' : 'acc' : 'new' }; }, RANK = { new: 0, acc: 1, many: 2 }, sum = x => sha(`${x.pub}|${x.r}|${x.has}`);
  /** Both sides get the same key and the same six digits, or, with someone in between, different ones. */
  const join2 = async (k, pub, c, s) => { const z = new Uint8Array(await C.deriveBits({ name: 'ECDH', public: await C.importKey('raw', raw(pub), { name: 'ECDH', namedCurve: 'P-256' }, true, []) }, k, 256)), t = [c.pub, c.r, c.has, s.pub, s.r, s.has].join('|'), n = String(new DataView((await mac(z, 'lance code|' + t)).buffer).getUint32(0) % 1000000).padStart(6, '0'); return { key: await aes(await mac(z, 'lance pair|' + t)), code: `${n.slice(0, 3)} ${n.slice(3)}` }; };
  const gift = async () => { await save(); return { t: 'copy', copy: Vault.copy(), name: myName() }; };
  async function pairAnswer(m) {
    const me = ui; if (!me) return ''; let p = me.pair;
    if (m.p === 1) { if (me.busy || p && Date.now() - p.seen < 4000) return ''; me.pair = { n: m.n, c: m.c, seen: Date.now(), mine: await half() }; const { pub, r, has } = me.pair.mine; return JSON.stringify({ pub, r, has }); }
    if (!p || p.n !== m.n) return ''; p.seen = Date.now();
    if (m.p === 2) { if (p.key || !(m.has in RANK) || await sum(m) !== p.c) { me.pair = null; return ''; } if (m.has === 'new' && p.mine.has === 'new') { neither(me); me.pair = null; return JSON.stringify({ ok: 1 }); } Object.assign(p, await join2(p.mine.k, m.pub, m, p.mine)); me.busy = true; p.gives = RANK[p.mine.has] >= RANK[m.has]; digits(me, p, p.gives); return JSON.stringify({ ok: 1 }); }
    if (m.p === 3 && p.key) { const q = await unshut(p.key, m, 'c3'); let a = { t: 'wait' }; if (p.gives) { if (p.no) a = { t: 'no' }; else if (p.yes) { a = await gift(); me.paired = true; } } else if (q.t === 'no') { me.pair = null; me.busy = false; refused(me); } else if (q.t === 'copy' && !p.got) { p.got = true; setTimeout(() => adopt(me, q).then(ok => { me.pair = null; me.busy = false; if (!ok) me.close(); }, e => failed(me, e)), 20); }
      const out = JSON.stringify(await shut(p.key, a, 's3')); if (a.t === 'copy' || a.t === 'no') setTimeout(() => { me.pair = null; me.busy = false; if (a.t === 'copy') waiting(me, 'Almost done. The other device opens your account now.'); else refused(me); }, 30); return out; }
    return '';
  }
  async function pair(me, f) {
    const post = async o => { const r = await call('lanAsk', f.host, f.port, JSON.stringify(o)); if (!r?.text) throw new Error('no answer'); return JSON.parse(r.text); }, a = await half(), b = await post({ p: 1, n: f.n, c: await sum(a) }); await post({ p: 2, n: f.n, pub: a.pub, r: a.r, has: a.has }); if (a.has === 'new' && b.has === 'new') return neither(me);
    const p = { ...await join2(a.k, b.pub, a, b), gives: RANK[a.has] > (RANK[b.has] ?? 9) }, talk = async o => unshut(p.key, await post({ p: 3, n: f.n, ...await shut(p.key, o, 'c3') }), 's3'); digits(me, p, p.gives); let miss = 0;
    for (;;) { if (ui !== me || !me.box.isConnected) { talk({ t: 'no' }).catch(() => 0); return; } if (p.no) { await talk({ t: 'no' }).catch(() => 0); return refused(me); } let q; const yes = p.yes; try { q = await talk(yes ? await gift() : { t: 'wait' }); miss = 0; } catch (e) { if (++miss > 4) throw e; await sleep(800); continue; } if (yes) { me.paired = true; me.until = Date.now() + HOLD; return waiting(me, 'Almost done. The other device opens your account now.'); } if (q.t === 'no') return refused(me); if (q.t === 'copy') { if (!await adopt(me, q)) me.close(); return; } await sleep(700); }
  }
  /** The account arrives. On a new device it opens with the email and password typed before; a device that already had its own account for this email keeps what's in it. → false when the person gave up */
  async function adopt(me, g) {
    const from = String(g.name || 'your other device').slice(0, 60); let x = me.join, bad = '';
    for (;;) { if (!x || bad) x = await secret(me, from, bad); if (!x) return false; say1(me, 'Opening your account'); await sleep(30);
      try { if (me.join) { D = tidy(await Vault.bring(g.copy, x.mail, x.pw)); MAIL = x.mail; } else { await save(); note(D); const at = D.at = D.at || {}; for (const p of flat(D).keys()) if (at[p] == null) at[p] = -1; D = tidy(await Vault.adopt(g.copy, MAIL, x.pw, D)); } break; }   // what nobody ever changed here gives way to the other device
      catch (e) { if (e.message === 'taken') { over(me, 'There’s already an account for this email here. Sign in to it, then press Sync.'); return true; } if (e.message !== 'wrong') throw e; bad = me.join ? 'That email and password don’t open the account. Check both.' : 'That password doesn’t open it. Your email has to be the same on both devices too.'; } }
    base(D); awake(); me.paired = true; me.until = Date.now() + HOLD; waiting(me, 'Your account is here. The rest comes over now.'); if (N.lanOn) await listen(); return true;
  }

  // ---- what the person sees ----
  const put = (me, title, ...kids) => { if (ui === me) me.box.replaceChildren(h('h2', title), ...kids.flat(9).filter(Boolean)); }, off = (me, t = 'Cancel') => h('button.btn', { onclick: () => me.close() }, t), say1 = (me, t) => put(me, 'Sync', h('div.wait', { role: 'status' }, h('span', t)));
  const waiting = (me, t, hint) => put(me, 'Sync', h('div.wait', { role: 'status' }, h('span', t || 'Looking for your other device')), t ? null : me.add ? h('p.soft', 'On the new device, open Lance on the same Wi‑Fi and tap “Sync with my other device” on its first screen. If it already has an account for your email, sign in there and press Sync.') : [h('p.soft', 'Open Lance on your other device, on the same Wi‑Fi, and sign in with the same email and password.'), linked() ? null : h('p.soft', me.join ? 'Then press Sync there.' : 'If Lance is new there, tap “Sync with my other device” on its first screen. The first time, press Sync on both.')], hint ? h('p.warn', hint) : null, h('div.row', off(me)));
  const HINT = () => `Nothing yet. ${PC && linked() ? '' : 'Is Sync pressed on the other device too? '}Guest and hotel Wi‑Fi often keeps devices apart. Then turn on your phone’s hotspot and connect the other device to it. A VPN has to allow devices on the local network.${PC ? ' Two computers can’t reach each other directly, so sync each of them with your phone.' : ''}`;
  const over = (me, t) => { me.end = true; put(me, 'Sync', h('p', { role: 'status' }, t), h('div.row', h('button.btn.main', { onclick: () => { me.end = false; me.pair = null; me.busy = false; me.until = Date.now() + HOLD; waiting(me); look(me); } }, 'Try again'), off(me, 'Close'))); }, refused = me => over(me, 'Not connected, and nothing went over. If the numbers weren’t the same, someone else on this Wi‑Fi may have pressed Sync at the same time.'), neither = me => over(me, 'Neither device has an account yet. Create one on one of them first.'), failed = (me, e) => { problem('sync', e); over(me, 'The connection broke off. Nothing is lost. Keep both devices on the same Wi‑Fi and try again.'); };
  const digits = (me, p, gives) => put(me, gives ? 'Is this your device?' : 'Compare the numbers', h('p', gives ? 'Your other device shows a number. Is it the same as this one?' : 'Your other device shows a number too. If it’s the same, tap Yes there.'), h('div.digits', { 'aria-label': `Number ${p.code}` }, p.code), gives ? h('div.row', h('button.btn.main', { onclick: () => { p.yes = true; say1(me, 'Sending your account'); } }, 'Yes, the same'), h('button.btn', { onclick: () => { p.no = true; } }, 'No')) : h('div.row', off(me)));
  const secret = (me, from, bad) => new Promise(r => { const m = me.join ? input('Email', me.join.mail, { type: 'email', inputmode: 'email', autocapitalize: 'none' }) : null, p = input('Password', '', { type: 'password', autocomplete: 'current-password' }), go = e => { e.preventDefault(); const pw = p.input.value; if (pw) r({ mail: m ? m.input.value.trim() : MAIL, pw }); }; put(me, 'Your password', h('p.soft', me.join ? 'The email and password you use on your other device.' : `Type the password you use on ${from}. What’s in Lance here stays, both become one account, and from now on this ${HERE} opens with that password.`), h('form.stack', { onsubmit: go, novalidate: true }, m, p, bad ? h('p.warn', { role: 'alert' }, bad) : null, h('div.row', h('button.btn.main', { type: 'submit' }, 'Go on'), h('button.btn', { type: 'button', onclick: () => { r(null); } }, 'Cancel')))); p.input.focus(); me.ended.then(() => r(null)); });
  /** Both are the same now. The opened and closed parts of the page stay as they were. */
  const finish = name => { const me = ui; if (me) { me.names.add(name); me.ok = true; if (me.join || me.looks) me.close(); else say1(me, 'Syncing'); /* it has to look around once itself: there may be a third device */ } else { redraw(); toast(`Synced with ${name}`); } }, redraw = () => { if (!D || job || $('tabs').hidden) return; const was1 = [...main.querySelectorAll('details')].map(e => e.open); draw(true); const now = main.querySelectorAll('details'); if (now.length === was1.length) now.forEach((e, i) => { e.open = was1[i]; }); };
  async function look(me) {
    const t0 = Date.now(), turn = me.turn = (me.turn || 0) + 1; let hint = '';   // "Try again" starts a new one, and the one before stops
    while (ui === me && me.box.isConnected && !me.end && me.turn === turn) {
      if (me.pair && me.busy && !me.pair.got && Date.now() - me.pair.seen > 15000) { me.pair = null; failed(me, new Error('the other device went away')); return; } if (me.busy || Date.now() - busy < 1500) { await sleep(300); continue; } if (Date.now() > me.until) return over(me, 'No other device found.');
      let f; try { const heard = await listen(); f = await find('now', 900, me.paired ? null : me); if (!heard && !f.same.length && !f.pair) throw new Error('no network'); } catch (e) { if (ui !== me || me.busy) continue; if (hint !== 'net') { hint = 'net'; Bugs.add('', 'sync', String(e?.message || e), true); waiting(me, '', `This ${HERE} isn’t on a network that Lance can use. Connect it to the same Wi‑Fi as your other device.${PC ? '' : ' If Lance’s network permission is off, turn it on in the app’s settings.'}`); } await sleep(2000); continue; }
      me.looks++; if (ui !== me || me.busy) continue; if (me.names.size && !f.same.length && !f.pair) return me.close(); if (hint === 'net') { hint = ''; waiting(me); }
      try {
        if (f.pair) { me.busy = me.busy2 = true; await pair(me, f.pair); me.busy = me.busy2 = false; }
        else if (f.same.length) { me.busy = true; say1(me, 'Syncing'); const l = f.same, ok = new Set(); let not = null; for (const x of l.length > 1 ? [...l, ...l.slice(0, -1)] : l) { const r = await both(x); if (r.ok) ok.add(r.name); else not = not || r; } if (ok.size) { for (const n of ok) me.names.add(n); me.ok = true; return me.close(); } return over(me, WAIT[not.busy](not.name)); }   // with more than one, the first ones get what the last one had
      } catch (e) { if (ui !== me) return; return failed(me, e); }
      if (!hint && !me.paired && !me.end && Date.now() - t0 > 14000) { hint = 'late'; waiting(me, '', HINT()); } await sleep(500);
    }
  }
  /** The Sync button. → true when both are the same */
  async function press(x = {}) {
    if (ui || !can()) return false; if (job || dailyOn && !x.force) { toast('Lance is filling in claims. Sync when it’s done.'); return false; }
    const me = { id: token(), until: Date.now() + HOLD, box: h('div.stack'), names: new Set(), looks: 0, ...x }; me.ended = new Promise(r => { me.over = r; }); ui = me; const shown = dialog(c => { me.close = c; waiting(me); return [me.box]; }); look(me);
    const gone = (async () => { while (me.box.isConnected) await sleep(400); })(); await Promise.race([shown, gone]); if (ui === me) ui = null; me.over(); if (!linked()) deaf(); if (!D) return false;
    if (me.join) { if (!D.done) setup(0); else { tab = 'home'; draw(); daily(); } } else redraw(); if (me.ok) toast(`Synced with ${[...me.names].join(' and ')}`); return !!me.ok;
  }
  /** With another device around, a run starts from the newest state, so no claim goes out twice. → false: not now */
  async function first() {
    if (!can() || !D || !linked() || Date.now() - devices()[0].at < SAME) return true; const d = devices()[0]; const a = await dialog(c => [h('h2', 'Sync first?'), h('p', `Lance is also on ${d.name}, last synced ${lately(d.at)}. It may have filed some of these claims already, and a claim must go out only once.`), h('div.row', h('button.btn.main', { onclick: () => c('sync') }, 'Sync now'), h('button.btn', { onclick: () => c('run') }, 'Nothing was filed there'), h('button.btn.plain', { onclick: () => c(null) }, 'Not now'))]); return a === 'run' || a === 'sync' && await press({ force: true });
  }
  const ARROWS = 'M4 12a8 8 0 0113.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 01-13.7 5.6L4 15.5M4 20v-4.5h4.5', button = main1 => can() ? h('button.btn.syncs' + (main1 ? '.main' : ''), { onclick: () => press() }, svg(ARROWS), 'Sync') : null;
  const card = () => can() ? h('div.card', h('h2', 'Your devices'), h('p.soft', 'Use the same account on your phone and your computer. Open Lance on both, on the same Wi‑Fi, and press Sync on one of them. The first time, press it on both. Nothing is stored online.'), devices().map(d => h('p', h('b', d.name), h('span.soft', `, synced ${lately(d.at)}`))), h('div.row', button(true), linked() ? h('button.btn', { onclick: () => press({ add: true }) }, 'Add another device') : null), linked() ? h('p.soft.small', `Let one device file at a time, and press Sync before you file on the other. A new password or a deleted account counts only on the device where you do it.`) : null) : null;
  // a computer can't be called, so while Lance is open it asks now and then whether Sync was pressed on the phone
  let beating = false; setInterval(async () => { if (beating || !can()) return; beating = true; try { if (N.lanOn) { if (D && linked() && !behind) await listen(); else if (port && !ui) deaf(); } else if (!ui && linked() && free()) { const f = await find('quiet', 700).catch(() => null); for (const x of f?.same || []) if (!ui && free()) { const r = await both(x); if (r.ok) finish(r.name); } } } catch (e) { problem('sync', e); } finally { beating = false; } }, 5000);
  return { note, plan, take, flat, can, card, button, press, first, linked, devices, start: d => { base(d); if (N.lanOn && can() && linked()) listen(); }, stop: () => { ui = meta = whose = was = null; talks.clear(); deaf(); }, join: (mail, pw) => press({ join: { mail, pw } }) };
})();
