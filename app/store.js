// MSG Route & Fleet — data store
// Two adapters with the same interface:
//   demo  – browser localStorage (no setup, single device)
//   cloud – Firebase Auth + Firestore (shared live data, secure logins, offline cache)
(function () {
  const C = window.MSG_CONFIG;
  const COLS = ["vehicles", "drivers", "shops", "routes", "visits", "positions", "tracks", "handovers"];
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const listeners = [];
  const emit = () => listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  const digits = id => String(id || "").replace(/\D/g, "");
  const driverEmail = (id, suffix) => id.includes("@") ? id.trim().toLowerCase() : digits(id) + (suffix ? "." + suffix : "") + "@" + (C.DRIVER_LOGIN_DOMAIN || "drivers.msg-route.app");

  function seed() {
    const v = [
      { id: "v1", plate: "SL-A 1021", type: "Pickup (Toyota Hilux)" },
      { id: "v2", plate: "SL-B 4410", type: "Van (Toyota Hiace)" },
      { id: "v3", plate: "SL-C 7782", type: "Truck (Isuzu NPR)" }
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
      routes: [{ id: "r1", date: t, driverId: "d1", vehicleId: "v1", shopIds: ["s1", "s2", "s3", "s4"] }, { id: "r2", date: t, driverId: "d2", vehicleId: "v2", shopIds: ["s5", "s6", "s7", "s8"] }],
      visits: [{ id: "x1", date: t, time: "08:42", driverId: "d1", shopId: "s1", lat: 9.5613, lng: 44.0662, dist: 14, flagged: false, kind: "sale", sale: 85, collected: 85, currency: "USD", note: "" },
        { id: "x2", date: t, time: "09:15", driverId: "d2", shopId: "s5", lat: 9.5549, lng: 44.0490, dist: 25, flagged: false, kind: "delivery", sale: 140, collected: 100, currency: "USD", note: "Balance next visit" }],
      tracks: [],
      positions: [{ id: "d1", driverId: "d1", lat: 9.5600, lng: 44.0690, at: Date.now() - 6 * 60000, source: "demo" }, { id: "d2", driverId: "d2", lat: 9.5520, lng: 44.0455, at: Date.now() - 3 * 60000, source: "demo" }]
    };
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
    let db; const photos = {};
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
    if (!db) db = seed();
    COLS.forEach(c => db[c] = db[c] || []);
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} };
    const changed = () => { save(); emit(); };
    save();
    return Object.assign(base(() => db), {
      mode: "demo",
      ready: () => Promise.resolve(),
      upsert(col, obj) { if (!obj.id) obj.id = uid(); const i = db[col].findIndex(x => x.id === obj.id);
        if (i >= 0) db[col][i] = { ...db[col][i], ...obj }; else db[col].push(obj); changed(); return Promise.resolve(obj); },
      remove(col, id) { db[col] = db[col].filter(x => x.id !== id); changed(); return Promise.resolve(); },
      addVisit(v) { v.id = uid(); db.visits.push(v); const s = db.shops.find(x => x.id === v.shopId);
        if (s) { s.balance[v.currency] = (s.balance[v.currency] || 0) + (+v.sale || 0) - (+v.collected || 0); s.lastVisit = v.date; } changed(); return Promise.resolve(v); },
      savePhoto(id, rec) { photos[id] = rec; return Promise.resolve(); },
      getPhoto: id => Promise.resolve(photos[id] || null),
      addTrackPoint(p) { db.tracks = (db.tracks || []).filter(x => x.date === today()); p.id = uid(); db.tracks.push(p); changed(); },
      setPositionStatus(driverId, f) { const x = db.positions.find(p => p.driverId === driverId); if (x) Object.assign(x, f); else db.positions.push({ id: driverId, driverId, at: Date.now(), ...f }); changed(); },
      setPosition(p) { p.id = p.driverId; const i = db.positions.findIndex(x => x.driverId === p.driverId); if (i >= 0) db.positions[i] = p; else db.positions.push(p); changed(); },
      clearSample() { db = { vehicles: [], drivers: [], shops: [], routes: [], visits: [], positions: [], tracks: [], handovers: [], sample: false }; changed(); },
      resetDemo() { db = seed(); changed(); },
      importJSON(txt) { const d = JSON.parse(txt); if (!d.shops || !d.drivers) throw new Error("Not an MSG backup file"); db = { tracks: [], positions: [], handovers: [], ...d, sample: false }; changed(); return Promise.resolve(); },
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
    const db = { vehicles: [], drivers: [], shops: [], routes: [], visits: [], positions: [], tracks: [], handovers: [] };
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
      ["shops", "drivers", "vehicles"].forEach(n => listen(n, c(n)));
      if (profile.role !== "driver") {
        if (profile.role === "admin") listen("users", c("users"));
        const from = new Date(Date.now() - (C.HISTORY_DAYS || 120) * 864e5).toISOString().slice(0, 10);
        listen("routes", c("routes").where("date", ">=", from));
        listen("visits", c("visits").where("date", ">=", from));
        listen("handovers", c("handovers").where("date", ">=", from));
        listen("positions", c("positions"));
        listen("tracks", c("tracks").where("date", "==", today()));
      } else {
        listen("routes", c("routes").where("driverId", "==", profile.driverId));
        listen("visits", c("visits").where("driverId", "==", profile.driverId));
        listen("handovers", c("handovers").where("driverId", "==", profile.driverId));
        unsubs.push(c("positions").doc(profile.driverId).onSnapshot(d => { db.positions = d.exists ? [{ id: d.id, ...d.data() }] : []; emit(); }, () => {}));
      }
    }
    async function loadProfile(user) {
      const email = (user.email || "").toLowerCase();
      if (admins.includes(email)) return { role: "admin", name: user.displayName || email, uid: user.uid };
      const snap = await fs.collection("users").doc(user.uid).get();
      if (!snap.exists) throw new Error("This account has no access yet. Ask the office admin.");
      return { ...snap.data(), uid: user.uid };
    }
    const clean = o => { const x = { ...o }; delete x.id; Object.keys(x).forEach(k => x[k] === undefined && delete x[k]); return x; };

    return Object.assign(base(() => db), {
      mode: "cloud",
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
        const i = db[col].findIndex(x => x.id === id); if (i >= 0) db[col][i] = { ...db[col][i], ...obj }; else db[col].push(obj); emit();
        return fs.collection(col).doc(id).set(clean(obj), { merge: true }).then(() => obj);
      },
      remove(col, id) { db[col] = db[col].filter(x => x.id !== id); emit(); return fs.collection(col).doc(id).delete(); },
      addVisit(v) {
        const ref = fs.collection("visits").doc(); v.id = ref.id;
        const b = fs.batch(); b.set(ref, clean(v));
        const delta = (+v.sale || 0) - (+v.collected || 0);
        b.update(fs.collection("shops").doc(v.shopId), { ["balance." + v.currency]: firebase.firestore.FieldValue.increment(delta), lastVisit: v.date });
        return b.commit().then(() => v);
      },
      setPosition(p) { fs.collection("positions").doc(p.driverId).set(clean(p)).catch(() => {}); },
      savePhoto(id, rec) { return fs.collection("photos").doc(id).set(clean(rec)).catch(e => console.warn("photo", e)); },
      getPhoto: id => fs.collection("photos").doc(id).get().then(d => d.exists ? d.data() : null).catch(() => null),
      setPositionStatus(driverId, f) { fs.collection("positions").doc(driverId).set({ driverId, ...f }, { merge: true }).catch(() => {}); },
      addTrackPoint(p) { fs.collection("tracks").add(clean(p)).catch(() => {}); },
      async importJSON(txt) {
        const d = JSON.parse(txt); if (!d.shops || !d.drivers) throw new Error("Not an MSG backup file");
        const ops = []; ["vehicles", "drivers", "shops", "routes", "visits"].forEach(col => (d[col] || []).forEach(o => ops.push([col, o])));
        for (let i = 0; i < ops.length; i += 400) { const b = fs.batch(); ops.slice(i, i + 400).forEach(([col, o]) => b.set(fs.collection(col).doc(o.id || fs.collection(col).doc().id), clean(o))); await b.commit(); }
      },
      clearSample() {}, resetDemo() {}, isSample: () => false,
      // Office team: create a staff login (Admin or Office) without signing the admin out
      async createStaffLogin(email, pw, name, role) {
        const sec = firebase.apps.find(a => a.name === "secondary") || firebase.initializeApp(C.FIREBASE, "secondary");
        const cred = await sec.auth().createUserWithEmailAndPassword(email.toLowerCase(), pw);
        await fs.collection("users").doc(cred.user.uid).set({ role: ["admin", "viewer"].includes(role) ? role : "office", name, email: email.toLowerCase(), dailyReport: role !== "office" });
        await sec.auth().signOut();
      },
      setUserRole: (uid, role) => fs.collection("users").doc(uid).set({ role }, { merge: true }),
      setUserReport: (uid, on) => fs.collection("users").doc(uid).set({ dailyReport: !!on }, { merge: true }),
      removeUserAccess: uid => fs.collection("users").doc(uid).delete(),
      // Create (or reset) a driver's phone + PIN login without signing the admin out.
      // A reset makes a fresh login and retires the old one, so no server is needed.
      async createDriverLogin(phone, pin, driverId, name, oldUid) {
        const d = digits(phone); if (!d) throw new Error("No phone number");
        const prev = await fs.collection("logins").doc(d).get();
        const email = driverEmail(d, prev.exists ? Date.now().toString(36) : "");
        const sec = firebase.apps.find(a => a.name === "secondary") || firebase.initializeApp(C.FIREBASE, "secondary");
        const cred = await sec.auth().createUserWithEmailAndPassword(email, pin);
        await fs.collection("users").doc(cred.user.uid).set({ role: "driver", driverId, name, login: d });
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
