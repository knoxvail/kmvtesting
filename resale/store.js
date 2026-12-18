// Resale desk storage. Gives the page the small database interface it was
// written against (collection().onSnapshot / add, doc().update / delete) and
// keeps the data in one saved copy behind /api/resale.
//
// The server holds the whole desk as one versioned row. Each change is kept
// as an operation; a save sends the server copy with the pending operations
// replayed on top. If another device saved first (409), the page takes the
// newer copy, replays its operations again and retries, so two people adding
// things at once both keep their changes.
(function () {
  "use strict";
  const API = "/api/resale";
  const KEY = "resale.key";
  const CACHE = "resale.cache";
  const COLS = ["brands", "products", "items", "picks", "emails"];
  const REFRESH_MS = 60000;

  const clone = x => JSON.parse(JSON.stringify(x));
  const empty = () => ({ brands: {}, products: {}, items: {}, picks: {}, emails: {} });
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fix = d => { const o = d && typeof d === "object" ? d : {}; COLS.forEach(c => { if (!o[c] || typeof o[c] !== "object" || Array.isArray(o[c])) o[c] = {}; }); return o; };

  function apply(data, op) {
    const col = data[op.c] || (data[op.c] = {});
    if (op.t === "add") col[op.id] = clone(op.v);
    else if (op.t === "update") { if (col[op.id]) Object.assign(col[op.id], clone(op.v)); }
    else if (op.t === "delete") delete col[op.id];
  }

  function err(code) { const e = new Error(code); e.code = code; return e; }

  // askKey(wrong) must return a Promise of the passphrase the person typed. It is only called when the server is locked.
  function open(askKey) {
    let key = "";
    try { key = localStorage.getItem(KEY) || ""; } catch (e) { key = ""; }
    let base = 0, server = empty(), pending = [], local = empty();
    let loaded = false, flushing = false, failed = null;
    const subs = { brands: [], products: [], items: [], picks: [], emails: [] };

    function rebuild() { local = clone(server); pending.forEach(op => apply(local, op)); }
    function emit() {
      COLS.forEach(c => {
        const docs = Object.keys(local[c]).map(id => ({ id, data: () => clone(local[c][id]) }));
        const snap = { docs, metadata: { fromCache: !loaded } };
        subs[c].forEach(s => { try { s.next(snap); } catch (e) { console.error(e); } });
      });
    }
    function fail(e) { failed = e; COLS.forEach(c => subs[c].forEach(s => { if (s.error) s.error(e); })); }
    function remember() { try { localStorage.setItem(CACHE, JSON.stringify({ base, data: server })); } catch (e) { } }

    async function call(method, body) {
      const r = await fetch(API, {
        method, cache: "no-store",
        headers: Object.assign({ "x-resale-key": encodeURIComponent(key) }, body ? { "Content-Type": "application/json" } : {}),
        body: body ? JSON.stringify(body) : undefined,
      });
      let j = null; try { j = await r.json(); } catch (e) { j = null; }
      return { status: r.status, body: j || {} };
    }
    // Runs a request. The desk is normally open; if the server has been given a
    // passphrase it answers 401, and only then is the person asked for it.
    async function authed(method, body) {
      for (;;) {
        const r = await call(method, body);
        if (r.status !== 401) return r;
        const wrong = !!key;
        try { localStorage.removeItem(KEY); } catch (e) { }
        key = await askKey(wrong); try { localStorage.setItem(KEY, key); } catch (e) { }
      }
    }
    function check(r) {
      if (r.status === 503) throw err(r.body.error || "not_set_up");
      if (r.status >= 500) throw err("database_unreachable");
      if (r.status >= 400 && r.status !== 409) throw err(r.body.error || "bad_request");
    }

    async function load() {
      const r = await authed("GET");
      check(r);
      if (!r.body.version) {
        // Nothing saved yet: start from the copy that ships with the page.
        let seed = empty();
        try { const s = await fetch("seed.json", { cache: "no-store" }); if (s.ok) seed = fix(await s.json()); } catch (e) { }
        const w = await authed("PUT", { base: 0, data: seed });
        check(w);
        if (w.status === 409) { base = w.body.version; server = fix(w.body.data); }
        else { base = w.body.version; server = seed; }
      } else {
        base = r.body.version; server = fix(r.body.data);
      }
      loaded = true; failed = null; remember(); rebuild(); emit();
    }

    async function flush() {
      if (flushing || !loaded || !pending.length) return;
      flushing = true;
      try {
        for (let tries = 0; pending.length && tries < 5; tries++) {
          const batch = pending.slice();
          const data = clone(server); batch.forEach(op => apply(data, op));
          let r;
          try { r = await authed("PUT", { base, data }); check(r); }
          catch (e) {
            // Could not save: drop these changes so the page shows what is really saved.
            pending = pending.filter(op => !batch.includes(op));
            batch.forEach(op => op.no(e));
            rebuild(); emit();
            return;
          }
          if (r.status === 409) { base = r.body.version; server = fix(r.body.data); rebuild(); emit(); continue; }
          base = r.body.version; server = data;
          pending = pending.filter(op => !batch.includes(op));
          batch.forEach(op => op.ok());
          remember(); rebuild(); emit();
        }
        if (pending.length) {
          const e = err("busy"); const left = pending; pending = [];
          left.forEach(op => op.no(e)); rebuild(); emit();
        }
      } finally {
        flushing = false;
        if (pending.length) flush();
      }
    }

    function queue(op) {
      return new Promise((ok, no) => {
        op.ok = ok; op.no = no; pending.push(op);
        rebuild(); emit(); flush();
      });
    }

    async function refresh() {
      if (!loaded || flushing || pending.length || document.hidden) return;
      try {
        const r = await authed("GET"); check(r);
        if (r.body.version && r.body.version !== base && !pending.length && !flushing) {
          base = r.body.version; server = fix(r.body.data); remember(); rebuild(); emit();
        }
        if (failed) { failed = null; emit(); }
      } catch (e) { /* keep showing what we have; the next refresh tries again */ }
    }

    // Paint the last copy this device saw while the server answers.
    try {
      const c = JSON.parse(localStorage.getItem(CACHE) || "null");
      if (c && c.data) { base = c.base || 0; server = fix(c.data); rebuild(); }
    } catch (e) { }

    const api = {
      collection(c) {
        return {
          onSnapshot(next, error) {
            subs[c].push({ next, error });
            if (Object.keys(local[c]).length) next({ docs: Object.keys(local[c]).map(id => ({ id, data: () => clone(local[c][id]) })), metadata: { fromCache: !loaded } });
            if (failed && error) error(failed);
            return () => { subs[c] = subs[c].filter(s => s.next !== next); };
          },
          add(v) { const id = newId(); return queue({ t: "add", c, id, v }).then(() => ({ id })); },
        };
      },
      doc(path) {
        const [c, id] = String(path).split("/");
        return {
          update(v) { return queue({ t: "update", c, id, v }); },
          delete() { return queue({ t: "delete", c, id }); },
        };
      },
      refresh,
      forget() { try { localStorage.removeItem(KEY); localStorage.removeItem(CACHE); } catch (e) { } },
    };

    load().catch(fail);
    setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
    return api;
  }

  window.ResaleStore = { open };
})();
