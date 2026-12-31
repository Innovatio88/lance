'use strict';
/* Accounts. Each person's answers and sheet are encrypted with their own key; that key is locked with their password (PBKDF2-SHA-256, 600,000 rounds, AES-256-GCM) and, on Android, once more with a key inside the phone's key store.
   The email is only kept as a salted fingerprint, so one person can't see who else uses Lance here. There is no server and no way around a forgotten password. */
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
  const enter = async (id, bits, d) => { on = { id, key: await S.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt']) }; return d; };
  const seal = w => { const s = N.seal(JSON.stringify(w)); if (!s) throw new Error('not sealed'); return s; }, unseal = s => { const t = N.unseal(s); if (!t) throw new Error('unseal'); return JSON.parse(t); };
  const put = async d => { const me = on; if (!me) throw new Error('locked'); const x = await lock(me.key, enc.encode(JSON.stringify(d)), 'data ' + me.id); if (!N.save('d-' + me.id, JSON.stringify(x))) throw new Error('not saved'); };
  const add = async (m, bits, w, d, id) => { const salt = b64(rnd(16)), a = { id, salt, tag: await tag(salt, m), w: seal(w), miss: 0, wait: 0 }; await enter(id, bits); await put(d); keep([...list(), a]); return d; };

  return {
    weak, any: () => list().length > 0, on: () => !!on, lock: () => { on = null; },
    async create(m, pw, d) { if (await find(m)) throw new Error('taken'); const bits = rnd(32), id = b64(rnd(9)).replace(/[+/]/g, 'x'); return add(m, bits, await wrap(bits, pw, id), d, id); },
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
    async remove(m, pw) { const a = await find(m); if (!a || a.id !== on?.id) throw new Error('wrong'); const w = unseal(a.w); try { await open(await pass(pw, w.psalt, w.rounds), w.key, 'key ' + a.id); } catch { throw new Error('wrong'); } keep(list().filter(b => b.id !== a.id)); N.drop('d-' + a.id); on = null; },
    /** A copy to take to another phone or browser. Still encrypted: it opens only with the same email and password. */
    copy(papers = {}) { const a = list().find(b => b.id === on?.id); return JSON.stringify({ lance: 1, id: a.id, salt: a.salt, tag: a.tag, w: unseal(a.w), data: JSON.parse(N.load('d-' + a.id)), papers }); },
    async bring(text, m, pw) { let c; try { c = JSON.parse(text); if (c.lance !== 1 || !/^[\w=-]{8,20}$/.test(c.id)) throw 0; } catch { throw new Error('file'); } if (c.tag !== await tag(c.salt, m)) throw new Error('wrong'); if (await find(m)) throw new Error('taken'); if (!(c.w.rounds >= 100000 && c.w.rounds <= 5000000)) throw new Error('file');
      let bits, d; try { bits = await open(await pass(pw, c.w.psalt, c.w.rounds), c.w.key, 'key ' + c.id); } catch { throw new Error('wrong'); } try { d = JSON.parse(dec.decode(await open(await S.importKey('raw', bits, 'AES-GCM', false, ['decrypt']), c.data, 'data ' + c.id))); } catch { throw new Error('file'); }
      const id = b64(rnd(9)).replace(/[+/]/g, 'x'); const back = await add(m, bits, await wrap(bits, pw, id), d, id); for (const x of (back.papers || []).flatMap(p => p.pages)) if (typeof c.papers?.[x.n] === 'string' && /^p-[a-z0-9-]{4,30}$/.test(x.n)) await Shelf.put(x.n, c.papers[x.n]); return back; },
  };
})();
