// MSG Route & Fleet — data store
// Two adapters with the same interface:
//   demo  – browser localStorage (no setup, single device)
//   cloud – Firebase Auth + Firestore (shared live data, secure logins, offline cache)
(function () {
  const C = window.MSG_CONFIG;
  const COLS = ["vehicles", "drivers", "shops", "routes", "visits", "positions", "tracks", "handovers", "items", "stock", "loads", "vouchers", "odo", "revisits", "rates", "fuelprices", "closes", "help"];
  const NEWC = ["items", "stock", "loads", "vouchers", "odo", "revisits", "rates"];
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const listeners = [];
  const emit = () => listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  const digits = id => String(id || "").replace(/\D/g, "");
  const driverEmail = (id, suffix) => id.includes("@") ? id.trim().toLowerCase() : digits(id) + (suffix ? "." + suffix : "") + "@" + (C.DRIVER_LOGIN_DOMAIN || "drivers.msg-route.app");

  function seed() {
    const v = [
      { id: "v1", plate: "F2318", type: "Pickup (Toyota Hilux)" },
      { id: "v2", plate: "G1045", type: "Van (Toyota Hiace)" },
      { id: "v3", plate: "E7721", type: "Truck (Isuzu NPR)" }
    ];
    const d = [
      { id: "d1", name: "Abdi Hassan", phone: "063 400 1001", vehicleId: "v1", active: true },
      { id: "d2", name: "Mohamed Ali", phone: "063 400 1002", vehicleId: "v2", active: true },
      { id: "d3", name: "Yusuf Ahmed", phone: "063 400 1003", vehicleId: "v3", active: true }
    ];
    const Z = C.ZONES.concat(C.ZONES, C.ZONES);
    const s = [
      ["Hodan Mini Market", "Hodan Ismail", Z[0], 9.5612, 44.0661], ["Barwaaqo Shop", "Ahmed Jama", Z[0], 9.5591, 44.0702],
      ["Nasiib Store", "Faadumo Ali", Z[1], 9.5655, 44.0835], ["Daallo Wholesale", "Ibrahim Yusuf", Z[1], 9.5702, 44.0901],
      ["Gacan Libaax Shop", "Muse Abdi", Z[2], 9.5547, 44.0489], ["Sahal Grocery", "Hibo Farah", Z[2], 9.5498, 44.0415],
      ["Toyo Market", "Khadar Omar", Z[3], 9.5779, 44.0610], ["Hargeisa Fresh", "Sahra Mohamed", Z[4], 9.5432, 44.0688]
    ].map(([name, owner, zone, lat, lng], i) => ({ id: "s" + (i + 1), name, owner, phone: "063 5" + String(10000 + i * 137).slice(-5), zone, lat, lng,
      balance: { USD: [0, 120, 45, 300, 0, 60, 15, 0][i], SLSH: 0 }, notes: "" }));
    const t = today();
    return {
      vehicles: v, drivers: d, shops: s, sample: true,
      items: [{ id: "i1", name: "Biscuits (carton)", unit: "carton", price: 12, low: 20, stock: 120, active: true }, { id: "i2", name: "Juice (box)", unit: "box", price: 8, low: 15, stock: 60, active: true },
        { id: "i3", name: "Cooking oil (carton)", unit: "carton", price: 25, low: 10, stock: 40, active: true }],
      fuelprices: [{ id: "fp1", fuel: "petrol", price: 1.05, note: "", by: "Office admin", at: Date.now() - 5 * 864e5, date: today(), label: "Petrol $1.05/L" }, { id: "fp2", fuel: "diesel", price: 0.98, note: "", by: "Office admin", at: Date.now() - 5 * 864e5, date: today(), label: "Diesel $0.98/L" }], closes: [],
      rates: [{ id: "rt1", rate: 8500, note: "Opening rate", by: "Office admin", at: Date.now() - 3 * 864e5, date: today(), label: "1 USD = 8,500 SLSH" }],
      routes: [{ id: "r1", date: t, driverId: "d1", vehicleId: "v1", shopIds: ["s1", "s2", "s3", "s4"] }, { id: "r2", date: t, driverId: "d2", vehicleId: "v2", shopIds: ["s5", "s6", "s7", "s8"] }],
      visits: [{ id: "x1", date: t, time: "08:42", driverId: "d1", shopId: "s1", lat: 9.5613, lng: 44.0662, dist: 14, flagged: false, kind: "sale", sale: 85, collected: 85, currency: "USD", note: "" },
        { id: "x2", date: t, time: "09:15", driverId: "d2", shopId: "s5", lat: 9.5549, lng: 44.0490, dist: 25, flagged: false, kind: "delivery", sale: 140, collected: 100, currency: "USD", note: "Balance next visit" }],
      tracks: [],
      positions: [{ id: "d1", driverId: "d1", lat: 9.5600, lng: 44.0690, at: Date.now() - 6 * 60000, source: "demo" }, { id: "d2", driverId: "d2", lat: 9.5520, lng: 44.0455, at: Date.now() - 3 * 60000, source: "demo" }]
    };
  }

  // change history: who changed shops, cash, drivers, vehicles and logins, and when
  const AUDITED = { shops: "name", drivers: "name", vehicles: "plate", handovers: null, users: "name", devices: "name", visits: "shopName", items: "name", rates: "label", fuelprices: "label", closes: "label", vouchers: "label", loads: "label", stock: "label" };
  const AUDIT_SKIP = ["id", "lastVisit", "locAt", "locBy", "infoBy", "lat", "lng", "label", "stock"];
  const short = v => v == null ? "" : (typeof v === "object" ? JSON.stringify(v, Object.keys(v).sort()) : String(v)).slice(0, 120);
  function auditEntry(col, id, action, before, after, who, drivers) {
    if (!(col in AUDITED) || !who) return null;
    const b = before || {}, a = after || {};
    let changes = [];
    if (action !== "delete") {
      changes = Object.keys(a).filter(k => !AUDIT_SKIP.includes(k) && short(a[k]) !== short(b[k]))
        .map(k => ({ f: k, from: action === "create" ? "" : short(b[k]), to: short(a[k]) }));
      if ((a.lat !== undefined || a.lng !== undefined) && (short(a.lat) !== short(b.lat) || short(a.lng) !== short(b.lng)))
        changes.push({ f: "location", from: b.lat != null ? b.lat + ", " + b.lng : "", to: a.lat != null && a.lat !== "" ? a.lat + ", " + a.lng : "" });
      if (action === "update" && !changes.length) return null;
    }
    const src = { ...b, ...a }, key = AUDITED[col];
    const label = key ? src[key] : ((drivers.find(d => d.id === src.driverId) || {}).name || "") + " " + (src.currency === "SLSH" ? "SLSH " : "$") + (src.amount || 0);
    return { at: Date.now(), date: today(), uid: who.uid || "", by: who.name || who.email || "", role: who.role || "", col, docId: id, label: short(label), action, changes };
  }

  // shared read helpers over a cache object
  function base(db) {
    return {
      uid, today, driverEmail,
      onChange: f => listeners.push(f),
      all: col => db()[col] || [],
      get: (col, id) => (db()[col] || []).find(x => x.id === id),
      routeFor: (driverId, date = today()) => (db().routes || []).find(r => r.driverId === driverId && r.date === date),
      exportJSON: () => { const d = db(); const o = {}; COLS.forEach(c => o[c] = d[c]); return JSON.stringify(o, null, 2); }
    };
  }

  /* ================= DEMO ADAPTER ================= */
  function demoStore() {
    const KEY = "msg-route-v1";
    let db; const photos = {}, hist = [];
    const who = () => { try { return JSON.parse(sessionStorage.getItem("msg-user")); } catch (e) { return null; } };
    const log = (col, id, action, b, a) => { const e = auditEntry(col, id, action, b, a, who(), db.drivers); if (e) hist.unshift(e); };
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
    if (!db) db = seed();
    COLS.forEach(c => db[c] = db[c] || []);
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} };
    const changed = () => { save(); emit(); };
    save();
    return Object.assign(base(() => db), {
      mode: "demo",
      me: () => "demo",
      ready: () => Promise.resolve(),
      upsert(col, obj) { if (!obj.id) obj.id = uid(); const i = db[col].findIndex(x => x.id === obj.id);
        log(col, obj.id, i >= 0 ? "update" : "create", i >= 0 ? { ...db[col][i] } : null, obj);
        if (i >= 0) db[col][i] = { ...db[col][i], ...obj }; else db[col].push(obj); changed(); return Promise.resolve(obj); },
      remove(col, id) { log(col, id, "delete", db[col].find(x => x.id === id), null); db[col] = db[col].filter(x => x.id !== id); changed(); return Promise.resolve(); },
      history: n => Promise.resolve(hist.slice(0, n)),
      usage: () => Promise.resolve(null),
      addVisit(v) { v.id = uid(); db.visits.push(v); const s = db.shops.find(x => x.id === v.shopId);
        if (s) { s.balance[v.currency] = (s.balance[v.currency] || 0) + (+v.sale || 0) - (+v.collected || 0); s.lastVisit = v.date; } changed(); return Promise.resolve(v); },
      // office correction or cancellation of a visit: the shop balance moves by the difference
      fixVisit(id, upd, who) { const v = db.visits.find(x => x.id === id); if (!v) return Promise.reject(new Error("Visit not found"));
        const before = (v.void ? 0 : (+v.sale || 0) - (+v.collected || 0)), nv = { ...v, ...upd }, after = (nv.void ? 0 : (+nv.sale || 0) - (+nv.collected || 0));
        nv.edits = [...(v.edits || []), { at: Date.now(), by: who, reason: upd.reason, before: { sale: v.sale, collected: v.collected, cartons: v.cartons, kind: v.kind } }];
        Object.assign(v, nv); const s = db.shops.find(x => x.id === v.shopId); if (s) s.balance[v.currency] = (s.balance[v.currency] || 0) + after - before; changed(); return Promise.resolve(); },
      confirmHandover(id, f) { const h = db.handovers.find(x => x.id === id); if (h) Object.assign(h, f); changed(); return Promise.resolve(); },
      // a store movement (stock in, load issued, goods returned, count): saves the record and moves each item's stock on hand
      stockMove(col, rec, deltas) { if (!rec.id) rec.id = uid(); const i = db[col].findIndex(x => x.id === rec.id);
        log(col, rec.id, i >= 0 ? "update" : "create", i >= 0 ? { ...db[col][i] } : null, rec);
        if (i >= 0) db[col][i] = { ...db[col][i], ...rec }; else db[col].push(rec);
        Object.entries(deltas || {}).forEach(([id, n]) => { const it = db.items.find(x => x.id === id); if (it) it.stock = (+it.stock || 0) + n; }); changed(); return Promise.resolve(rec); },
      savePhoto(id, rec) { photos[id] = rec; return Promise.resolve(); },
      getPhoto: id => Promise.resolve(photos[id] || null),
      addTrackPoint(p) { db.tracks = (db.tracks || []).filter(x => x.date === today()); p.id = uid(); db.tracks.push(p); changed(); },
      trackDay: (driverId, date) => Promise.resolve((db.tracks || []).filter(x => x.driverId === driverId && x.date === date)),
      setPositionStatus(driverId, f) { const x = db.positions.find(p => p.driverId === driverId); if (x) Object.assign(x, f); else db.positions.push({ id: driverId, driverId, at: Date.now(), ...f }); changed(); },
      setPosition(p) { p.id = p.driverId; const i = db.positions.findIndex(x => x.driverId === p.driverId); if (i >= 0) db.positions[i] = p; else db.positions.push(p); changed(); },
      clearSample() { db = { vehicles: [], drivers: [], shops: [], routes: [], visits: [], positions: [], tracks: [], handovers: [], items: [], stock: [], loads: [], vouchers: [], odo: [], revisits: [], rates: [], fuelprices: [], closes: [], sample: false }; changed(); },
      resetDemo() { db = seed(); changed(); },
      importJSON(txt) { const d = JSON.parse(txt); if (!d.shops || !d.drivers) throw new Error("Not an MSG backup file"); db = { tracks: [], positions: [], handovers: [], items: [], stock: [], loads: [], vouchers: [], odo: [], revisits: [], rates: [], fuelprices: [], closes: [], ...d, sample: false }; changed(); return Promise.resolve(); },
      isSample: () => !!db.sample,
      // demo "login": pick a role from a list
      signIn: who => Promise.resolve(who === "admin" ? { role: "admin", name: "Office admin" } : { role: "driver", driverId: who, name: (db.drivers.find(d => d.id === who) || {}).name }),
      signOut: () => Promise.resolve(),
      onAuth: f => { let u = null; try { u = JSON.parse(sessionStorage.getItem("msg-user")); } catch (e) {} f(u); },
      createDriverLogin: () => Promise.reject(new Error("Driver logins are available once Firebase is connected.")),
      createStaffLogin: () => Promise.reject(new Error("Available in cloud mode.")),
      setUserRole: () => Promise.resolve(), removeUserAccess: () => Promise.resolve()
    });
  }

  /* ================= CLOUD ADAPTER (Firebase) ================= */
  function cloudStore() {
    const app = firebase.initializeApp(C.FIREBASE);
    const fs = firebase.firestore(), auth = firebase.auth();
    fs.enablePersistence({ synchronizeTabs: true }).catch(() => {}); // offline cache for weak networks
    const db = { vehicles: [], drivers: [], shops: [], routes: [], visits: [], positions: [], tracks: [], handovers: [], items: [], stock: [], loads: [], vouchers: [], odo: [], revisits: [], rates: [], fuelprices: [], closes: [] };
    let unsubs = [], profile = null, readyRes;
    const readyP = new Promise(r => readyRes = r);
    const admins = (C.ADMIN_EMAILS || []).map(e => e.toLowerCase());

    function listen(col, query) {
      unsubs.push(query.onSnapshot(snap => { db[col] = snap.docs.map(d => ({ id: d.id, ...d.data() })); emit(); },
        err => console.error(col, err)));
    }
    function subscribe() {
      unsubs.forEach(u => u()); unsubs = [];
      const c = n => fs.collection(n);
      const from = new Date(Date.now() - (C.HISTORY_DAYS || 120) * 864e5).toISOString().slice(0, 10);
      ["shops", "drivers", "vehicles", "items", "rates"].forEach(n => listen(n, c(n)));
      if (profile.role === "store") {
        listen("help", c("help").where("uid", "==", auth.currentUser.uid));
        listen("loads", c("loads").where("date", ">=", from));
        listen("stock", c("stock").where("date", ">=", from));
        listen("visits", c("visits").where("date", ">=", new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)));
      } else if (profile.role !== "driver") {
        if (profile.role === "admin") { listen("users", c("users")); listen("devices", c("devices")); }
        ["routes", "visits", "handovers", "loads", "stock", "vouchers", "odo", "revisits", "closes"].forEach(n => listen(n, c(n).where("date", ">=", from)));
        listen("fuelprices", c("fuelprices"));
        listen("help", c("help"));
        listen("positions", c("positions"));
        listen("tracks", c("tracks").where("date", "==", today()));
      } else {
        ["routes", "visits", "handovers", "loads", "vouchers", "odo", "revisits"].forEach(n => listen(n, c(n).where("driverId", "==", profile.driverId)));
        listen("help", c("help").where("uid", "==", auth.currentUser.uid));
        unsubs.push(c("positions").doc(profile.driverId).onSnapshot(d => { db.positions = d.exists ? [{ id: d.id, ...d.data() }] : []; emit(); }, () => {}));
      }
    }
    async function loadProfile(user) {
      const email = (user.email || "").toLowerCase();
      if (admins.includes(email)) return { role: "admin", name: (C.ADMIN_NAMES || {})[email] || user.displayName || email, uid: user.uid, email };
      const snap = await fs.collection("users").doc(user.uid).get();
      if (!snap.exists) throw new Error("This account has no access yet. Ask the office admin.");
      return { ...snap.data(), uid: user.uid };
    }
    const clean = o => { const x = { ...o }; delete x.id; Object.keys(x).forEach(k => x[k] === undefined && delete x[k]); return x; };
    const log = (col, id, action, b, a) => {
      const e = auth.currentUser && auditEntry(col, id, action, b, a, profile && { ...profile, uid: auth.currentUser.uid }, db.drivers);
      if (e) fs.collection("audit").add(e).catch(err => console.warn("history", err));
    };

    return Object.assign(base(() => db), {
      mode: "cloud",
      me: () => auth.currentUser ? auth.currentUser.uid : "",
      ready: () => readyP,
      onAuth(f) {
        auth.onAuthStateChanged(async user => {
          if (!user) { profile = null; unsubs.forEach(u => u()); unsubs = []; readyRes(); return f(null); }
          try { profile = await loadProfile(user); subscribe(); readyRes(); f(profile); }
          catch (e) { await auth.signOut(); readyRes(); f(null, e); }
        });
      },
      async signIn(id, pw) {
        let email = driverEmail(id);
        if (!id.includes("@")) { try { const l = await fs.collection("logins").doc(digits(id)).get(); if (l.exists && l.data().email) email = l.data().email; } catch (e) {} }
        await auth.signInWithEmailAndPassword(email, pw); return null;
      },
      signOut: () => auth.signOut(),
      upsert(col, obj) {
        const id = obj.id || fs.collection(col).doc().id; obj = { ...obj, id };
        const i = db[col].findIndex(x => x.id === id);
        log(col, id, i >= 0 ? "update" : "create", i >= 0 ? { ...db[col][i] } : null, obj); if (i >= 0) db[col][i] = { ...db[col][i], ...obj }; else db[col].push(obj); emit();
        return fs.collection(col).doc(id).set(clean(obj), { merge: true }).then(() => obj);
      },
      remove(col, id) { log(col, id, "delete", db[col].find(x => x.id === id), null); db[col] = db[col].filter(x => x.id !== id); emit(); return fs.collection(col).doc(id).delete(); },
      // change history, read on demand (not live) to keep database reads low
      history: n => fs.collection("audit").orderBy("at", "desc").limit(n).get().then(q => q.docs.map(d => ({ id: d.id, ...d.data() }))),
      // free-plan usage, written each evening by the report job
      usage: () => fs.collection("meta").doc("usage").get().then(d => d.exists ? d.data() : null).catch(() => null),
      addVisit(v) {
        const ref = fs.collection("visits").doc(); v.id = ref.id;
        const b = fs.batch(); b.set(ref, clean(v));
        const delta = (+v.sale || 0) - (+v.collected || 0);
        b.update(fs.collection("shops").doc(v.shopId), { ["balance." + v.currency]: firebase.firestore.FieldValue.increment(delta), lastVisit: v.date });
        return b.commit().then(() => v);
      },
      setPosition(p) { fs.collection("positions").doc(p.driverId).set(clean(p)).catch(() => {}); },
      // office correction or cancellation of a visit: the shop balance moves by the difference; the old figures are kept
      fixVisit(id, upd, who) {
        const v = db.visits.find(x => x.id === id); if (!v) return Promise.reject(new Error("Visit not found"));
        const before = (v.void ? 0 : (+v.sale || 0) - (+v.collected || 0)), nv = { ...v, ...upd }, after = (nv.void ? 0 : (+nv.sale || 0) - (+nv.collected || 0));
        const shop = db.shops.find(x => x.id === v.shopId) || {};
        log("visits", id, "update", { sale: v.sale, collected: v.collected, cartons: v.cartons, kind: v.kind, void: !!v.void }, { ...upd, shopName: shop.name || "visit" });
        const b = fs.batch();
        b.update(fs.collection("visits").doc(id), { ...clean(upd), edits: firebase.firestore.FieldValue.arrayUnion({ at: Date.now(), by: who, reason: upd.reason || "",
          before: { sale: +v.sale || 0, collected: +v.collected || 0, cartons: +v.cartons || 0, kind: v.kind || "" } }) });
        if (after !== before) b.update(fs.collection("shops").doc(v.shopId), { ["balance." + v.currency]: firebase.firestore.FieldValue.increment(after - before) });
        return b.commit();
      },
      // the driver confirms (or disputes) cash the office recorded as received from him
      confirmHandover: (id, f) => fs.collection("handovers").doc(id).update(f),
      // a store movement: the record and each item's stock on hand change together
      stockMove(col, rec, deltas) {
        const id = rec.id || fs.collection(col).doc().id; rec = { ...rec, id };
        const i = db[col].findIndex(x => x.id === id);
        log(col, id, i >= 0 ? "update" : "create", i >= 0 ? { ...db[col][i] } : null, rec);
        if (i >= 0) db[col][i] = { ...db[col][i], ...rec }; else db[col].push(rec); emit();
        const b = fs.batch(); b.set(fs.collection(col).doc(id), clean(rec), { merge: true });
        Object.entries(deltas || {}).forEach(([it, n]) => { if (n) b.update(fs.collection("items").doc(it), { stock: firebase.firestore.FieldValue.increment(n) }); });
        return b.commit().then(() => rec);
      },
      // one approved phone per driver; a different phone waits for an admin to approve it
      device: {
        watch(cb) { const u = auth.currentUser; if (!u) return cb(undefined); unsubs.push(fs.collection("devices").doc(u.uid).onSnapshot(d => cb(d.exists ? d.data() : null), () => cb(undefined))); },
        register(rec) { const u = auth.currentUser; return fs.collection("devices").doc(u.uid).set({ deviceId: rec.deviceId, model: rec.model, at: Date.now(), uid: u.uid, name: (profile && profile.name) || "", driverId: (profile && profile.driverId) || "" }); },
        request(rec) { return fs.collection("devices").doc(auth.currentUser.uid).update({ pending: { deviceId: rec.deviceId, model: rec.model, at: Date.now() } }); },
        approve(uid) {
          const d = (db.devices || []).find(x => x.id === uid); if (!d || !d.pending) return Promise.resolve();
          log("devices", uid, "update", { device: d.model }, { device: d.pending.model, name: d.name });
          return fs.collection("devices").doc(uid).update({ deviceId: d.pending.deviceId, model: d.pending.model, at: Date.now(), approvedBy: (profile && profile.name) || auth.currentUser.email,
            pending: firebase.firestore.FieldValue.delete(), rejected: firebase.firestore.FieldValue.delete() });
        },
        reject(uid) {
          const d = (db.devices || []).find(x => x.id === uid); if (!d || !d.pending) return Promise.resolve();
          log("devices", uid, "update", { device: d.model }, { device: d.model, rejectedPhone: d.pending.model, name: d.name });
          return fs.collection("devices").doc(uid).update({ rejected: { deviceId: d.pending.deviceId, model: d.pending.model, at: Date.now() }, pending: firebase.firestore.FieldValue.delete() });
        }
      },
      savePhoto(id, rec) { return fs.collection("photos").doc(id).set(clean(rec)).catch(e => console.warn("photo", e)); },
      getPhoto: id => fs.collection("photos").doc(id).get().then(d => d.exists ? d.data() : null).catch(() => null),
      setPositionStatus(driverId, f) { fs.collection("positions").doc(driverId).set({ driverId, ...f }, { merge: true }).catch(() => {}); },
      addTrackPoint(p) { fs.collection("tracks").add(clean(p)).catch(() => {}); },
      trackDay: (driverId, date) => fs.collection("tracks").where("driverId", "==", driverId).where("date", "==", date).get().then(q => q.docs.map(d => ({ id: d.id, ...d.data() }))),
      async importJSON(txt) {
        const d = JSON.parse(txt); if (!d.shops || !d.drivers) throw new Error("Not an MSG backup file");
        const ops = []; ["vehicles", "drivers", "shops", "routes", "visits", "items"].forEach(col => (d[col] || []).forEach(o => ops.push([col, o])));
        for (let i = 0; i < ops.length; i += 400) { const b = fs.batch(); ops.slice(i, i + 400).forEach(([col, o]) => b.set(fs.collection(col).doc(o.id || fs.collection(col).doc().id), clean(o))); await b.commit(); }
      },
      clearSample() {}, resetDemo() {}, isSample: () => false,
      // Office team: create a staff login (Admin or Office) without signing the admin out
      async createStaffLogin(email, pw, name, role) {
        const sec = firebase.apps.find(a => a.name === "secondary") || firebase.initializeApp(C.FIREBASE, "secondary");
        const cred = await sec.auth().createUserWithEmailAndPassword(email.toLowerCase(), pw);
        const rec = { role: ["admin", "viewer", "manager", "store"].includes(role) ? role : "office", name, email: email.toLowerCase(), dailyReport: ["admin", "viewer", "manager"].includes(role) };
        await fs.collection("users").doc(cred.user.uid).set(rec); log("users", cred.user.uid, "create", null, rec);
        await sec.auth().signOut();
      },
      setUserRole: (uid, role) => { const u = (db.users || []).find(x => x.id === uid); log("users", uid, "update", u, { role, name: u && u.name }); return fs.collection("users").doc(uid).set({ role }, { merge: true }); },
      setUserReport: (uid, on) => { const u = (db.users || []).find(x => x.id === uid); log("users", uid, "update", u, { dailyReport: !!on, name: u && u.name }); return fs.collection("users").doc(uid).set({ dailyReport: !!on }, { merge: true }); },
      removeUserAccess: uid => { log("users", uid, "delete", (db.users || []).find(x => x.id === uid), null); return fs.collection("users").doc(uid).delete(); },
      // Create (or reset) a driver's phone + PIN login without signing the admin out.
      // A reset makes a fresh login and retires the old one, so no server is needed.
      async createDriverLogin(phone, pin, driverId, name, oldUid) {
        const d = digits(phone); if (!d) throw new Error("No phone number");
        const prev = await fs.collection("logins").doc(d).get();
        const email = driverEmail(d, prev.exists ? Date.now().toString(36) : "");
        const sec = firebase.apps.find(a => a.name === "secondary") || firebase.initializeApp(C.FIREBASE, "secondary");
        const cred = await sec.auth().createUserWithEmailAndPassword(email, pin);
        await fs.collection("users").doc(cred.user.uid).set({ role: "driver", driverId, name, login: d });
        log("users", cred.user.uid, "create", null, { name, role: "driver", login: d });
        await fs.collection("logins").doc(d).set({ email, driverId });
        const old = oldUid || (prev.exists ? prev.data().uid : null);
        if (old && old !== cred.user.uid) await fs.collection("users").doc(old).delete().catch(() => {});
        await fs.collection("logins").doc(d).set({ email, driverId, uid: cred.user.uid });
        await sec.auth().signOut();
        return { phone: d, uid: cred.user.uid };
      }
    });
  }

  window.Store = C.FIREBASE ? cloudStore() : demoStore();
})();
