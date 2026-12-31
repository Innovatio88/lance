'use strict';
// Starts Lance, after every other part is loaded.
(async () => {
  try { CASES = await (await fetch('cases.json')).json(); } catch (e) { problem('list', e); } try { const c = JSON.parse(N.load('cases') || 'null'); if (Array.isArray(c) && c.length > 20 && N.load('cases-for') === VERSION) CASES = c; } catch { /* the built-in list is fine */ } try { FOUND = { ...FOUND, ...JSON.parse(N.load('found') || '{}') }; } catch { /* searched again */ } const x = N.crash && N.crash(); if (x) problem('app', x); if (PC) document.body.classList.add('pc'); door(); news(false); if (!WEB) { forClaude = N.load('claude'); fetch('claude.md').then(r => r.ok ? r.text() : '').then(t => { if (t && t !== forClaude) { forClaude = t; N.save('claude', t); } }).catch(() => 0); }   // kept on the phone, so it's still there after an update
  if (WEB) search(false);
})();
