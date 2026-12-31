'use strict';
/* Accounts. Each person's answers and sheet are encrypted with their own key; that key is locked with their password (PBKDF2-SHA-256, 600,000 rounds, AES-256-GCM) and, on Android, once more with a key inside the phone's key store.
   The email is only kept as a salted fingerprint, so one person can't see who else uses Lance here. There is no server and no way around a forgotten password.
   Devices that got their account from each other (a copy, or Sync) share its key. `sync` is made from it and only proves that to the other device; sync.js does the rest. */
const Vault = (() => {
  const N = window.LanceAndroid, S = crypto.subtle, ROUNDS = 600000, enc = new TextEncoder(), dec = new TextDecoder(), rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const b64 = b => { b = new Uint8Array(b); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); }, raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const mail = m => m.trim().toLowerCase(), tag = async (salt, m) => b64(await S.digest('SHA-256', enc.encode(salt + '|' + mail(m))));
  const lock = async (key, data, about) => { const iv = rnd(12); return { iv: b64(iv), d: b64(await S.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(about) }, key, data)) }; }, open = (key, x, about) => S.decrypt({ name: 'AES-GCM', iv: raw(x.iv), additionalData: enc.encode(about) }, key, raw(x.d));
  const pass = async (pw, salt, rounds) => S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: raw(salt), iterations: rounds }, await S.importKey('raw', enc.encode(pw.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const list = () => { const t = N.load('accounts'); return t ? JSON.parse(t) : []; }, keep = l => { if (!N.save('accounts', JSON.stringify(l))) throw new Error('not saved'); };
  const find = async m => { for (const a of list()) if (a.tag === await tag(a.salt, m)) return a; return null; }; let on = null, line = Promise.resolve();

  /** What makes a password too weak, or ''. */
  const weak = (pw, m) => pw.length < 10 ? 'Use at least 10 characters. A few words in a row work well.' : new Set(pw.toLowerCase()).size < 5 || /^(password|qwerty|letmein|welcome|iloveyou|123456|abcdef)/i.test(pw) ? 'That one is easy to guess. Try a few unrelated words.' : m && mail(m).split('@')[0].length > 3 && pw.toLowerCase().includes(mail(m).split('@')[0]) ? 'Leave your email name out of the password.' : '';
  const wrap = async (bits, pw, id) => { const salt = b64(rnd(16)); return { psalt: salt, rounds: ROUNDS, key: await lock(await pass(pw, salt, ROUNDS), bits, 'key ' + id) }; };
  const enter = async (id, bits, d) => { on = { id, key: await S.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt']), sync: new Uint8Array(await S.sign('HMAC', await S.importKey('raw', bits, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode('lance sync 1'))) }; return d; }, newId = () => b64(rnd(9)).replace(/[+/]/g, 'x');
  const seal = w => { const s = N.seal(JSON.stringify(w)); if (!s) throw new Error('not sealed'); return s; }, unseal = s => { const t = N.unseal(s); if (!t) throw new Error('unseal'); return JSON.parse(t); };
  const put = async d => { const me = on; if (!me) throw new Error('locked'); const x = await lock(me.key, enc.encode(JSON.stringify(d)), 'data ' + me.id); if (!N.save('d-' + me.id, JSON.stringify(x))) throw new Error('not saved'); };
  const add = async (m, bits, w, d, id, old) => { const salt = b64(rnd(16)), a = { id, salt, tag: await tag(salt, m), w: seal(w), miss: 0, wait: 0 }; await enter(id, bits); await put(d); keep([...list().filter(b => b.id !== old), a]); return d; };
  /** Opens a copy with its email and password. → its key, its data and its proof pages */
  const unpack = async (text, m, pw) => {
    let c; try { c = JSON.parse(text); if (c.lance !== 1 || !/^[\w=-]{8,20}$/.test(c.id)) throw 0; } catch { throw new Error('file'); } if (c.tag !== await tag(c.salt, m)) throw new Error('wrong'); if (!(c.w.rounds >= 100000 && c.w.rounds <= 5000000)) throw new Error('file');
    let bits, d; try { bits = await open(await pass(pw, c.w.psalt, c.w.rounds), c.w.key, 'key ' + c.id); } catch { throw new Error('wrong'); } try { d = JSON.parse(dec.decode(await open(await S.importKey('raw', bits, 'AES-GCM', false, ['decrypt']), c.data, 'data ' + c.id))); } catch { throw new Error('file'); } return { bits, d, papers: c.papers || {} }; };

  return {
    weak, any: () => list().length > 0, on: () => !!on, lock: () => { on = null; }, tools: { b64, raw, rnd },
    // for sync.js: which account is open, what proves its key, its record as it's kept (encrypted), and the other device's record opened with the same key
    me: () => on?.id, sync: () => on?.sync, record: () => ({ id: on.id, rec: JSON.parse(N.load('d-' + on.id)) }), read: async (id, rec) => { if (!/^[\w=-]{8,20}$/.test(id)) throw new Error('file'); return JSON.parse(dec.decode(await open(on.key, rec, 'data ' + id))); },
    async create(m, pw, d) { if (await find(m)) throw new Error('taken'); const bits = rnd(32), id = newId(); return add(m, bits, await wrap(bits, pw, id), d, id); },
    /** Gives the person's data back. Wrong tries make the next one wait longer. */
    async enter(m, pw) {
      const a = await find(m); if (!a) { await pass(pw, b64(rnd(16)), ROUNDS); throw new Error('wrong'); } if (a.wait > Date.now()) { const e = new Error('wait'); e.left = Math.ceil((a.wait - Date.now()) / 1000); throw e; }
      const set = x => keep(list().map(b => b.id === a.id ? { ...b, ...x } : b)), w = unseal(a.w); let bits; try { bits = await open(await pass(pw, w.psalt, w.rounds), w.key, 'key ' + a.id); } catch { const miss = a.miss + 1; set({ miss, wait: miss < 5 ? 0 : Date.now() + Math.min(3600, 15 * 2 ** (miss - 5)) * 1000 }); throw new Error('wrong'); }
      if (a.miss) set({ miss: 0, wait: 0 }); await enter(a.id, bits); try { return JSON.parse(dec.decode(await open(on.key, JSON.parse(N.load('d-' + a.id)), 'data ' + a.id))); } catch (e) { on = null; throw new Error('damaged'); } finally { new Uint8Array(bits).fill(0); }
    },
    /** A page of a proof, encrypted with the same key as the account. */
    hide: (n, bytes) => lock(on.key, bytes, 'paper ' + n), show: async (n, x) => new Uint8Array(await open(on.key, x, 'paper ' + n)),
    /** One save after the other, the newest state always last. */
    save(d) { const t = line.catch(() => 0).then(() => put(d)); line = t; return t; },
    async password(m, was, pw) { const a = await find(m); if (!a || a.id !== on?.id) throw new Error('wrong'); const w = unseal(a.w); let bits; try { bits = await open(await pass(was, w.psalt, w.rounds), w.key, 'key ' + a.id); } catch { throw new Error('wrong'); } const s = seal(await wrap(bits, pw, a.id)); keep(list().map(b => b.id === a.id ? { ...b, w: s } : b)); },
    async remove(m, pw) { const a = await find(m); if (!a || a.id !== on?.id) throw new Error('wrong'); const w = unseal(a.w); try { await open(await pass(pw, w.psalt, w.rounds), w.key, 'key ' + a.id); } catch { throw new Error('wrong'); } keep(list().filter(b => b.id !== a.id)); N.drop('d-' + a.id); N.drop('l-' + a.id); on = null; },
    /** A copy to take to another phone or browser. Still encrypted: it opens only with the same email and password. */
    copy(papers = {}) { const a = list().find(b => b.id === on?.id); return JSON.stringify({ lance: 1, id: a.id, salt: a.salt, tag: a.tag, w: unseal(a.w), data: JSON.parse(N.load('d-' + a.id)), papers }); },
    async bring(text, m, pw) { const c = await unpack(text, m, pw); if (await find(m)) throw new Error('taken'); const id = newId(), back = await add(m, c.bits, await wrap(c.bits, pw, id), c.d, id); for (const x of (back.papers || []).flatMap(p => p.pages)) if (typeof c.papers[x.n] === 'string' && /^p-[a-z0-9-]{4,30}$/.test(x.n)) await Shelf.put(x.n, c.papers[x.n]); return back; },
    /** This device already had an account of its own for the same email: what's in it (d) moves under the key and password of the other device's account. The old one goes only after everything new is written, so nothing is lost if it's cut off. → the data */
    async adopt(text, m, pw, d) {
      const { bits } = await unpack(text, m, pw), old = on, was = [], id = newId(), key = await S.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt']), e = JSON.parse(JSON.stringify(d)), name = 'p-' + id.toLowerCase().replace(/[^a-z0-9]/g, 'x');
      for (const [n, p] of (e.papers || []).entries()) for (const [i, x] of p.pages.entries()) { let b; try { b = await open(old.key, JSON.parse(await Shelf.get(x.n)), 'paper ' + x.n); } catch { continue; } const to = `${name}-${n}-${i}`; await Shelf.put(to, JSON.stringify(await lock(key, b, 'paper ' + to))); was.push(x.n); x.n = to; }
      const w = await wrap(bits, pw, id); try { await add(m, bits, w, e, id, old.id); } catch (x) { on = old; throw x; } N.drop('d-' + old.id); N.drop('l-' + old.id); for (const n of was) await Shelf.drop(n).catch(() => 0); return e; },
  };
})();
