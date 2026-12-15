// MSG Route & Fleet — application
{
const C = window.MSG_CONFIG, S = window.Store, T = window.I18N;
const t = T.t;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n, cur) => (cur === "SLSH" ? "SLSH " + Math.round(n || 0).toLocaleString() : "$" + (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 }));
const sumBy = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const nowTime = () => new Date().toTimeString().slice(0, 5);
function distM(a, b, c, d) { const R = 6371000, r = x => x * Math.PI / 180; const x = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x))); }
// a time with its day: "today 21:35", "yesterday 21:35" or "Fri 4 Dec, 21:35"
const DAYS = { en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], so: ["Axad", "Isniin", "Talaado", "Arbaco", "Khamiis", "Jimce", "Sabti"] };
const MONTHS = { en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], so: ["Jan", "Feb", "Mar", "Abr", "May", "Jun", "Luu", "Ago", "Seb", "Okt", "Nof", "Dis"] };
const when = ts => { const d = new Date(ts), hm = d.toTimeString().slice(0, 5), day = x => new Date(x).toDateString(), L = T.lang === "so" ? "so" : "en";
  if (day(ts) === day(Date.now())) return t("today {t}", { t: hm });
  if (day(ts) === day(Date.now() - 864e5)) return t("yesterday {t}", { t: hm });
  return `${DAYS[L][d.getDay()]} ${d.getDate()} ${MONTHS[L][d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""}, ${hm}`; };
const ago = ts => { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? t("just now") : m < 60 ? t("{n} min ago", { n: m }) : m < 720 ? t("{n} h ago", { n: Math.round(m / 60) }) : when(ts); };
function toast(msg) { const el = $("#toast"); el.textContent = msg; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => el.hidden = true, 2800); }
function modal(html) { $("#modalBody").innerHTML = html; $("#modal").hidden = false; const f = $("#modalBody input,#modalBody select"); f && f.focus(); }
const closeModal = () => { $("#modal").hidden = true; };
const opts = (list, sel, val = x => x.id, lab = x => x.name) => list.map(x => `<option value="${esc(val(x))}" ${val(x) === sel ? "selected" : ""}>${esc(lab(x))}</option>`).join("");
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const KIND = { sale: "Sale (van sale)", delivery: "Delivery of an order", collection: "Payment collection only", order: "New order taken", "no-sale": "Visited, no sale" };

const isStaff = () => !!user && user.role !== "driver", isAdminRole = () => !!user && user.role === "admin";
const canEdit = () => !!user && (user.role === "admin" || user.role === "office");
const ROLE = { admin: "Admin", office: "Office", viewer: "Viewer (management)" };
const VIEWER_OK = ["lang", "close", "focus", "csv", "photo", "printrep", "rprev", "rnext", "histmore", "histload", "savepdf", "rpshow", "rpclear", "rpplay"];
const active = s => !s.status || s.status === "active";
const hasLoc = s => s && s.lat != null && s.lng != null && s.lat !== "" && s.lng !== "";
let fresh = false, user = null, view = null, date = S.today(), map = null, addMode = false;

/* ---------- LANGUAGE ---------- */
function langButton() { return `<button class="btn ghost sm lang" data-act="lang">${T.lang === "so" ? "English" : "Soomaali"}</button>`; }
function applyStatic() {
  document.documentElement.lang = T.lang;
  document.querySelectorAll("[data-t]").forEach(el => el.textContent = t(el.dataset.t));
  $("#langLogin").innerHTML = langButton();
  const dl = $("#dlApp"); if (dl) { dl.hidden = NATIVE; dl.href = C.APK_URL; }
}

/* ---------- LOGIN ---------- */
function renderLogin() {
  applyStatic();
  $("#demoLogin").hidden = S.mode !== "demo"; $("#cloudLogin").hidden = S.mode === "demo";
  if (S.mode === "demo") $("#loginAs").innerHTML = `<option value="admin">${t("Office admin")}</option>` +
    S.all("drivers").map(d => `<option value="${esc(d.id)}">${t("Driver")}: ${esc(d.name)}</option>`).join("");
}
function showLogin(err) {
  user = null; Track.stop(); $("#app").hidden = true; $("#login").hidden = false; renderLogin();
  const el = $("#loginErr"); el.hidden = !err; el.textContent = err || "";
}
function setUser(p) {
  user = p.role === "driver" ? { role: "driver", id: p.driverId, name: p.name || t("Driver") } : { role: ["office", "viewer"].includes(p.role) ? p.role : "admin", name: p.name || t("Office admin") };
  document.body.classList.toggle("ro", user.role === "viewer");
  if (p.role === "driver" && !T.chosen()) T.set("so");
  if (S.mode === "demo") try { sessionStorage.setItem("msg-user", JSON.stringify(p)); } catch (e) {}
  start();
  checkAppUpdate();
  if (user.role === "driver") devCheck();
}
$("#loginBtn").onclick = () => { fresh = true; S.signIn($("#loginAs").value).then(setUser); };
$("#cloudLogin").onsubmit = async e => {
  e.preventDefault(); const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; $("#loginErr").hidden = true;
  try { fresh = true; await S.signIn($("#loginId").value.trim(), $("#loginPw").value); }
  catch (err) { $("#loginErr").hidden = false; $("#loginErr").textContent = /password|credential|user|not-found/i.test((err.code || "") + (err.message || "")) ? t("Wrong phone number or PIN.") : (err.message || t("Sign-in failed")); }
  btn.disabled = false;
};
$("#logout").onclick = async () => { try { sessionStorage.removeItem("msg-user"); } catch (e) {} Track.stop(); await S.signOut(); showLogin(); };

const NAV = {
  admin: [["map", "Live map"], ["today", "Today"], ["shops", "Shops"], ["routes", "Routes"], ["team", "Drivers & vehicles"], ["visits", "Visits"], ["reports", "Reports"], ["history", "Change history"], ["staff", "Office team"], ["settings", "Settings"]],
  office: [["map", "Live map"], ["today", "Today"], ["shops", "Shops"], ["routes", "Routes"], ["team", "Drivers & vehicles"], ["visits", "Visits"], ["reports", "Reports"]],
  viewer: [["map", "Live map"], ["today", "Today"], ["shops", "Shops"], ["team", "Drivers & vehicles"], ["visits", "Visits"], ["reports", "Reports"], ["history", "Change history"]],
  driver: [["myroute", "My route"], ["map", "Map"]]
};
function start() {
  $("#login").hidden = true; $("#app").hidden = false;
  $("#whoName").textContent = user.name; $("#langTop").innerHTML = langButton();
  $("#logout").textContent = t("Sign out");
  $("#nav").innerHTML = NAV[user.role].map(([k, l]) => `<a href="#${k}" data-v="${k}">${t(l)}</a>`).join("");
  go(fresh ? "" : location.hash.slice(1)); fresh = false;
}
function go(v) {
  const allowed = NAV[user.role].map(x => x[0]);
  view = allowed.includes(v) ? v : allowed[0];
  if (location.hash.slice(1) !== view) history.replaceState(null, "", "#" + view);
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", a.dataset.v === view));
  if (map) { map.remove(); map = null; }
  VIEWS[view]();
}
window.addEventListener("hashchange", () => user && go(location.hash.slice(1)));
S.onChange(() => { if (!user) return; if (view === "map") drawMapLayers(); else if ($("#modal").hidden && !(document.activeElement && document.activeElement.matches("input"))) VIEWS[view](); });

/* ---------- DATA HELPERS ---------- */
// cancelled visits are left out everywhere except the Visits page, which shows them crossed out
const visitsOn = (d, all) => S.all("visits").filter(v => v.date === d && (all || !v.void));
function shopStatus(shop, d = S.today()) {
  const planned = S.all("routes").some(r => r.date === d && (r.shopIds || []).includes(shop.id));
  const visited = visitsOn(d).some(v => v.shopId === shop.id);
  return visited ? "done" : planned ? "planned" : "none";
}
function totals(vs) {
  const o = {};
  C.CURRENCIES.forEach(c => { const x = vs.filter(v => v.currency === c); o[c] = { sale: sumBy(x, v => v.sale), col: sumBy(x, v => v.collected) }; });
  o.cartons = sumBy(vs, v => v.cartons);
  return o;
}
const fmtTot = (tt, k) => C.CURRENCIES.filter(c => tt[c][k]).map(c => money(tt[c][k], c)).join(" + ") || money(0, "USD");
const balTotal = () => C.CURRENCIES.map(c => ({ c, v: sumBy(S.all("shops"), s => (s.balance || {})[c]) })).filter(x => x.v).map(x => money(x.v, x.c)).join(" + ") || "$0";
const bal = s => (s.balance || {});
const owes = s => (bal(s).USD || 0) > 0 || (bal(s).SLSH || 0) > 0;
const seen = p => !p ? "—" : p.status === "off" ? `<span class="offtag">${t("Location off since {t}", { t: when(p.offSince || p.at) })}</span>` : esc(ago(p.at));
const balText = s => money(bal(s).USD, "USD") + (bal(s).SLSH ? " + " + money(bal(s).SLSH, "SLSH") : "");

/* ---------- TRACKING ---------- */
// Native app: background location (keeps running with screen off / during calls). Browser: only while the page is open.
const Track = (() => {
  // status: "idle" (not started) · "starting" (waiting for the first position) · "ok" · "off" (failed; see kind)
  let watchId = null, nativeId = null, lastPos = 0, lastPoint = 0, lastFix = 0, status = "idle", kind = "", errText = "", dog = null, latest = null, startedAt = 0, busy = false;
  const POS_MS = (C.TRACK_POSITION_SECONDS || 60) * 1000, POINT_MS = (C.TRACK_HISTORY_SECONDS || 300) * 1000;
  const BG = () => window.Capacitor.registerPlugin("BackgroundGeolocation");
  const N = () => window.MSGNative || null;
  const rerender = () => { if (user && view) VIEWS[view](); };
  function setStatus(s, k, txt) {
    const changed = s !== status || (k || "") !== kind;
    status = s; kind = k || ""; errText = txt || "";
    if (s === "off" && user && user.role === "driver") S.setPositionStatus(user.id, { status: "off", offSince: Date.now() });
    if (changed) rerender();
  }
  function onLoc(lat, lng, acc) {
    if (!user || user.role !== "driver") return;
    const now = Date.now(); lastFix = now; latest = { lat, lng, acc, at: now };
    if (status !== "ok") { status = "ok"; kind = ""; errText = ""; lastPos = 0; rerender(); }
    if (now - lastPos >= POS_MS) { lastPos = now; S.setPosition({ driverId: user.id, lat, lng, acc: Math.round(acc || 0), at: now, status: "ok", offSince: null, source: NATIVE ? "app" : "phone" }); }
    if (now - lastPoint >= POINT_MS) { lastPoint = now; S.addTrackPoint({ driverId: user.id, date: S.today(), at: now, lat, lng }); }
  }
  // Every 30 s: no position for 2.5 min → find out why (GPS off, permission removed) and show it.
  function watchdog() {
    if (!on()) return;
    const n = N();
    if (n && n.gpsOn && !n.gpsOn()) return setStatus("off", "gps");
    if (n && n.permState && n.permState() === "none") return setStatus("off", "perm");
    if (Date.now() - lastFix < 150000) return;
    if (status === "starting" && Date.now() - startedAt < 60000) return;
    if (!navigator.geolocation) return setStatus("off", "other", "no geolocation");
    navigator.geolocation.getCurrentPosition(p => onLoc(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
      err => { if (err.code !== 3) setStatus("off", err.code === 1 ? "perm" : "gps"); else if (status !== "ok") setStatus("off", "other", t("No GPS signal. Go outside or near a window.")); },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  }
  function askNativePerms() {
    return new Promise(res => {
      const n = N(); if (!n || !n.requestPerms) return res();
      let done = false; window.__msgPerm = () => { if (!done) { done = true; res(); } };
      n.requestPerms(); setTimeout(() => window.__msgPerm(), 30000);
    });
  }
  function startWeb() {
    if (!navigator.geolocation) return setStatus("off", "other", t("This phone's browser cannot share location"));
    watchId = navigator.geolocation.watchPosition(p => onLoc(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
      err => { if (err.code === 1) setStatus("off", "perm"); else if (err.code === 2) setStatus("off", "gps"); },
      { enableHighAccuracy: true, maximumAge: 20000, timeout: 60000 });
  }
  async function start() {
    if (on() || busy) return;
    busy = true; lastPos = 0; lastPoint = 0; startedAt = Date.now();
    setStatus("starting");
    try {
      if (NATIVE) {
        const n = N();
        if (n && n.permState && n.permState() === "none") await askNativePerms();
        if (n && n.permState && n.permState() === "none") return setStatus("off", "perm");
        if (n && n.gpsOn && !n.gpsOn()) return setStatus("off", "gps");
        startWeb();   // the app's own location first: works at once while the app is open
        try {
          nativeId = await Promise.race([
            BG().addWatcher({ backgroundTitle: "MSG Route & Fleet", backgroundMessage: t("Sharing your location with the office during work."), requestPermissions: true, stale: false, distanceFilter: 25 },
              (loc, err) => { if (err) { setStatus("off", err.code === "NOT_AUTHORIZED" ? "perm" : "other", err.message); return; } onLoc(loc.latitude, loc.longitude, loc.accuracy); }),
            new Promise((_, rej) => setTimeout(() => rej(new Error(t("The location service did not start"))), 20000))]);
        } catch (e) { nativeId = null; errText = (e && e.message) || ""; }
      } else startWeb();
      clearInterval(dog); dog = setInterval(watchdog, 30000);
    } finally { busy = false; rerender(); }
  }
  function stop() {
    clearInterval(dog); dog = null;
    if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null;
    if (nativeId != null) { try { BG().removeWatcher({ id: nativeId }); } catch (e) {} nativeId = null; }
    status = "idle"; kind = ""; errText = "";
  }
  async function restart() { stop(); await start(); }
  async function fix() {
    const n = N();
    if (kind === "gps" && n && n.openLocationSettings) return n.openLocationSettings();
    if (n && n.openAppSettings) return n.openAppSettings();
    if (NATIVE) { try { await BG().openSettings(); } catch (e) {} }
  }
  const on = () => watchId != null || nativeId != null;
  const ok = () => on() && status === "ok" && Date.now() - lastFix < 180000;
  const bg = () => nativeId != null;
  return { start, stop, restart, on, ok, bg, fix, state: () => ({ status, kind, errText }), off: () => !ok(),
    latest: (ms = 20000) => latest && Date.now() - latest.at < ms ? latest : null };
})();
// back from the phone's settings: try again straight away
document.addEventListener("visibilitychange", () => { if (!document.hidden && user && user.role === "driver" && DEV.state === "ok" && !Track.ok()) Track.restart(); });
// Covers the driver's screens until location works: no route, visits or new shops without it.
/* ---------- IN-APP UPDATE: offer a new app file when the built-in part has changed ---------- */
function checkAppUpdate() {
  const N = window.MSGNative; if (!NATIVE || !N || !N.nativeLevel || $("#updBar")) return;
  fetch("/native-level.json?t=" + Date.now(), { cache: "no-store" }).then(r => r.json()).then(j => {
    if (!(j.level > N.nativeLevel()) || $("#updBar")) return;
    const bar = document.createElement("div"); bar.id = "updBar"; bar.className = "updbar";
    bar.innerHTML = `<span id="updTxt">${t("A new version of the app is available.")}</span><button class="btn sm primary" id="updBtn">${t("Update")}</button>`;
    document.body.appendChild(bar);
    $("#updBtn").onclick = () => { $("#updBtn").disabled = true; $("#updTxt").textContent = t("Downloading…"); N.updateApp(location.origin + "/app"); };
    window.__msgUpd = (st, p) => { const tx = $("#updTxt"), b = $("#updBtn"); if (!tx) return;
      if (st === "progress") tx.textContent = t("Downloading… {p}%", { p });
      else if (st === "perm") { tx.textContent = t("Allow installing from this app (switch on), come back, then tap Update again."); b.disabled = false; }
      else if (st === "ready") { tx.textContent = t("Tap Update on the install screen."); b.disabled = false; }
      else { tx.textContent = t("Update failed – check the internet and try again."); b.disabled = false; console.warn(st); } };
  }).catch(() => {});
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && user) checkAppUpdate(); });
/* ---------- PHONE CHECK (drivers): one approved phone per driver ---------- */
const Device = (() => {
  let nid = "", model = "", lid = "";
  try { const n = window.MSGNative; if (n && n.deviceId) { nid = "a:" + n.deviceId(); model = n.deviceModel(); } } catch (e) {}
  try { lid = localStorage.getItem("msg-dev") || ""; if (!lid) { lid = "w:" + Math.random().toString(36).slice(2, 12); localStorage.setItem("msg-dev", lid); } } catch (e) {}
  if (!model) model = /Android/i.test(navigator.userAgent) ? "Android (browser)" : "Web browser";
  return { id: nid || lid, ids: [nid, lid].filter(Boolean), model };
})();
let DEV = { state: "checking" }, devStarted = false;
const mine = id => !!id && Device.ids.includes(id);
function devCheck() {
  if (S.mode !== "cloud" || !S.device) { DEV = { state: "ok" }; Track.start(); return; }
  DEV = { state: "checking" };
  S.device.watch(d => {
    if (d === undefined) DEV = { state: "error" };
    else if (!d) { DEV = { state: "ok" }; S.device.register(Device).catch(e => { DEV = { state: "error" }; console.warn(e); }); }
    else if (mine(d.deviceId)) DEV = { state: "ok", rec: d };
    else if (d.pending && mine(d.pending.deviceId)) DEV = { state: "pending", rec: d };
    else if (d.rejected && mine(d.rejected.deviceId)) DEV = { state: "rejected", rec: d };
    else DEV = { state: "new", rec: d };
    if (DEV.state === "ok" && !devStarted) { devStarted = true; Track.start(); }
    if (DEV.state !== "ok" && devStarted) { devStarted = false; Track.stop(); }
    if (user && view) VIEWS[view]();
  });
}
function devBlock() {
  const r = DEV.rec || {}, m = esc(r.model || "—");
  const ask = `<button class="btn primary wide" data-act="devask">${t("Ask the office to approve this phone")}</button>`;
  const [title, msg, btns] = {
    checking: [t("Checking this phone…"), "", ""],
    error: [t("Could not check this phone"), t("Check the internet connection, then try again."), `<button class="btn primary wide" data-act="devretry">${t("Try again")}</button>`],
    pending: [t("Waiting for approval"), t("Your account is registered to another phone ({m}). The office has been asked to approve this phone. This screen opens by itself once they approve.", { m }), ""],
    rejected: [t("This phone was not approved"), t("The office did not approve this phone. Contact the office."), ask],
    new: [t("This phone is not approved yet"), t("Your account is registered to another phone ({m}). If you have changed phone, ask the office to approve this one.", { m }), ask]
  }[DEV.state] || ["", "", ""];
  return `<div class="block"><div><b>${title}</b><p>${msg}</p>${btns}<p class="muted small" style="margin-top:12px">${t("This phone: {m}", { m: esc(Device.model) })}</p></div></div>`;
}
function offBlock() {
  if (user && user.role === "driver" && DEV.state !== "ok") return devBlock();
  if (!user || user.role !== "driver" || Track.ok()) return "";
  const s = Track.state(), n = window.MSGNative;
  let title, msg, btns = `<button class="btn primary wide" data-act="locretry">${t("Try again")}</button>`;
  if (s.status === "idle" || s.status === "starting") {
    title = t("Getting your location…");
    msg = t("Location is required to work. Allow location when the phone asks. Outdoors this takes a few seconds.");
    btns = s.status === "idle" ? `<button class="btn primary wide" data-act="locretry">${t("Start location")}</button>` : `<p class="muted small">${t("Waiting for the phone's GPS…")}</p>`;
  } else if (s.kind === "perm") {
    title = t("Location permission needed");
    msg = NATIVE ? t("Open the app settings, tap Permissions → Location and choose \"Allow all the time\". Then come back to the app.") : t("Allow location for this website in the browser settings, then tap Try again.");
    if (NATIVE) btns = `<button class="btn primary wide" data-act="locsettings">${t("Open app settings")}</button>` + btns.replace("btn primary wide", "btn wide");
  } else if (s.kind === "gps") {
    title = t("Location (GPS) is off");
    msg = t("Turn on Location in the phone's quick settings, then come back to the app.");
    if (n && n.openLocationSettings) btns = `<button class="btn primary wide" data-act="locsettings">${t("Open location settings")}</button>` + btns.replace("btn primary wide", "btn wide");
  } else {
    title = t("Location is not working");
    msg = t("The phone could not give a location.") + (s.errText ? ` (${esc(s.errText)})` : "");
  }
  return `<div class="block"><div><b>${title}</b><p>${msg}</p>${btns}<p class="muted small" style="margin-top:12px">${t("The office can see when your location is off.")}</p></div></div>`;
}

/* ---------- MAP ---------- */
let layers = null;
function mapView() {
  const isAdmin = canEdit();
  $("#main").innerHTML = offBlock() + `
  <div class="mapwrap">
    <div id="map"></div>
    <aside class="side">
      ${isAdmin ? `<button class="btn primary wide" data-act="addmode">${addMode ? t("Click the map to place the shop…") : t("+ Add shop on map")}</button>` : ""}
      <h3>${t("Drivers")}</h3><div id="drvList"></div>
      ${user.role !== "driver" ? '<div id="rpBox"></div>' : ""}
      <h3>${t("Legend")}</h3>
      <div class="legend"><span class="dot done"></span>${t("Visited today")}<span class="dot planned"></span>${t("Planned, not yet visited")}<span class="dot none"></span>${t("Not on today's routes")}<span class="dot drv"></span>${t("Driver position")}<span class="trail"></span>${t("Today's trail")}</div>
      <p class="muted small">${t("Drivers using the MSG Route & Fleet app are tracked continuously during work. In a browser, location is only sent while the page is open.")}</p>
    </aside>
  </div>`;
  map = L.map("map", { zoomControl: true }).setView(C.CITY_CENTER, 14);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map);
  layers = L.layerGroup().addTo(map);
  map.on("click", e => { if (addMode && isAdmin) { addMode = false; shopForm({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }); mapView(); } });
  drawMapLayers();
  const pts = S.all("shops").filter(hasLoc).map(s => [s.lat, s.lng]).concat(S.all("positions").filter(p => p.lat != null).map(p => [p.lat, p.lng]));
  if (RP.pts && RP.pts.length) map.fitBounds(RP.pts.map(p => [p.lat, p.lng]), { padding: [30, 30], maxZoom: 16 });
  else if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
  rpPanel();
}
/* ---------- ROUTE REPLAY: a driver's route on any day, with times ---------- */
let RP = { driverId: "", date: "", pts: null, idx: 0, play: null }, rpMarker = null;
const hmT = ts => new Date(ts).toTimeString().slice(0, 5);
function nearestPt(arr, ll) { let best = arr[0], bd = Infinity; arr.forEach(p => { const d = (p.lat - ll.lat) ** 2 + (p.lng - ll.lng) ** 2; if (d < bd) { bd = d; best = p; } }); return best; }
// an invisible wide line on top of a route: tap it to see the time at that point
const timeLine = arr => L.polyline(arr.map(p => [p.lat, p.lng]), { weight: 24, opacity: 0.01 }).on("click", e => {
  const p = nearestPt(arr, e.latlng); L.DomEvent.stopPropagation(e);
  L.popup().setLatLng([p.lat, p.lng]).setContent(`<b>${hmT(p.at)}</b> · ${esc((S.get("drivers", p.driverId) || {}).name || "")}`).openOn(map); });
function rpPanel() {
  const box = $("#rpBox"); if (!box) return;
  const n = RP.pts ? RP.pts.length : 0;
  box.innerHTML = `<h3>${t("Route replay")}</h3>
    <div class="rpf"><select id="rpDrv">${S.all("drivers").map(d => `<option value="${esc(d.id)}" ${d.id === RP.driverId ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select>
      <input type="date" id="rpDate" value="${RP.date || S.today()}" max="${S.today()}">
      <button class="btn sm primary" data-act="rpshow">${t("Show route")}</button>${RP.pts ? `<button class="btn sm" data-act="rpclear">${t("Clear")}</button>` : ""}</div>
    ${RP.pts === undefined ? `<p class="muted small">${t("Loading…")}</p>` : RP.pts && !n ? `<p class="muted small">${t("No location was saved for this driver on this day.")}</p>` : n ? `
      <div class="rps"><button class="btn sm" data-act="rpplay">${RP.play ? "❚❚" : "▶"}</button><input type="range" id="rpSlide" min="0" max="${n - 1}" value="${RP.idx}"><b id="rpTime">${hmT(RP.pts[RP.idx].at)}</b></div>
      <p class="muted small">${t("{a}–{b}. Drag the slider or press ▶ to follow the route; tap the red line to see the time at any point.", { a: hmT(RP.pts[0].at), b: hmT(RP.pts[n - 1].at) })}</p>`
      : `<p class="muted small">${t("Pick a driver and a day to see the route with times.")}</p>`}`;
  const sl = $("#rpSlide"); if (sl) sl.oninput = e => { rpStop(); rpMove(+e.target.value); };
}
function rpMove(i) { RP.idx = i; const p = RP.pts[i]; if (rpMarker) rpMarker.setLatLng([p.lat, p.lng]).setTooltipContent(hmT(p.at));
  const tm = $("#rpTime"); if (tm) tm.textContent = hmT(p.at); const sl = $("#rpSlide"); if (sl && +sl.value !== i) sl.value = i; }
function rpStop() { if (RP.play) { clearInterval(RP.play); RP.play = null; const b = $('[data-act="rpplay"]'); if (b) b.textContent = "▶"; } }
async function rpLoad() {
  rpStop(); RP.driverId = $("#rpDrv").value; RP.date = $("#rpDate").value || S.today(); RP.pts = undefined; RP.idx = 0; rpPanel();
  try { const arr = RP.date === S.today() ? S.all("tracks").filter(p => p.driverId === RP.driverId && p.date === RP.date) : await S.trackDay(RP.driverId, RP.date);
    RP.pts = arr.filter(p => p.lat != null).sort((a, b) => a.at - b.at); } catch (e) { RP.pts = []; toast(e.message); }
  drawMapLayers(); rpPanel();
  if (RP.pts.length && map) map.fitBounds(RP.pts.map(p => [p.lat, p.lng]), { padding: [30, 30], maxZoom: 16 });
}
function drawMapLayers() {
  if (!map || !layers) return;
  layers.clearLayers();
  const mine = user.role === "driver";
  const shops = (mine ? ((S.routeFor(user.id) || {}).shopIds || []).map(id => S.get("shops", id)).concat(S.all("shops").filter(s => s.status === "pending" && s.addedBy === user.id)) : S.all("shops").filter(s => s.status !== "rejected")).filter(s => s && hasLoc(s));
  shops.forEach(s => {
    const st = shopStatus(s), ow = owes(s);
    L.circle([s.lat, s.lng], { radius: C.VISIT_RADIUS_M, color: "#e31e24", weight: 1, opacity: .3, fillOpacity: .05 }).addTo(layers);
    L.circleMarker([s.lat, s.lng], { radius: 9, weight: ow ? 3 : 1.5, color: ow ? "#b3261e" : "#fff", fillColor: s.status === "pending" ? "#fff" : { done: "#1d7a4f", planned: "#d99a00", none: "#8a99a8" }[st], fillOpacity: 1, dashArray: s.status === "pending" ? "3 3" : null })
      .bindPopup(`<b>${esc(s.name)}</b><br>${esc([s.owner, s.phone].filter(Boolean).join(" · "))}<br>${s.status === "pending" ? t("Waiting approval") : esc(s.zone)}<br>${t("Balance owed")}: ${esc(balText(s))}`).addTo(layers);
  });
  const today = S.today(), byDriver = {};
  S.all("tracks").filter(p => p.date === today && (!mine || p.driverId === user.id)).forEach(p => (byDriver[p.driverId] = byDriver[p.driverId] || []).push(p));
  Object.values(byDriver).forEach(arr => { arr.sort((a, b) => a.at - b.at); if (arr.length > 1) { L.polyline(arr.map(p => [p.lat, p.lng]), { color: "#1f6feb", weight: 3, opacity: .6, dashArray: "6 6" }).addTo(layers); timeLine(arr).addTo(layers); } });
  rpMarker = null;
  if (!mine && RP.pts && RP.pts.length) {   // the route being replayed: red line, a time every 30 minutes, and a moving marker
    const a = RP.pts; L.polyline(a.map(p => [p.lat, p.lng]), { color: "#e31e24", weight: 4, opacity: .85 }).addTo(layers); timeLine(a).addTo(layers);
    let slot = -1; a.forEach(p => { const sl = Math.floor(p.at / 1800000); if (sl === slot) return; slot = sl;
      L.marker([p.lat, p.lng], { interactive: false, icon: L.divIcon({ className: "rptick", html: `<span>${hmT(p.at)}</span>`, iconSize: null }) }).addTo(layers); });
    const q = a[Math.min(RP.idx, a.length - 1)];
    rpMarker = L.circleMarker([q.lat, q.lng], { radius: 9, color: "#fff", weight: 3, fillColor: "#1f6feb", fillOpacity: 1 }).bindTooltip(hmT(q.at), { permanent: true, direction: "top" }).addTo(layers);
  }
  S.all("positions").filter(p => !mine || p.driverId === user.id).forEach(p => {
    const d = S.get("drivers", p.driverId); if (!d) return;
    const v = S.get("vehicles", ((S.routeFor(d.id) || {}).vehicleId) || d.vehicleId), old = Date.now() - p.at > 15 * 60000;
    if (p.lat == null) return;
    L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "drvpin" + (p.status === "off" ? " off" : old ? " old" : ""), html: `<span>${esc(d.name.split(" ")[0])}</span>`, iconSize: null }) })
      .bindPopup(`<b>${esc(d.name)}</b><br>${v ? esc(v.plate) : t("No vehicle")}<br>${p.status === "off" ? seen(p) : t("Updated") + " " + esc(ago(p.at))}`).addTo(layers);
  });
  const list = $("#drvList");
  if (list) list.innerHTML = S.all("drivers").filter(d => !mine || d.id === user.id).map(d => {
    const p = S.all("positions").find(x => x.driverId === d.id), r = S.routeFor(d.id);
    const done = r ? (r.shopIds || []).filter(id => visitsOn(today).some(v => v.shopId === id && v.driverId === d.id)).length : 0;
    return `<div class="drv"><b>${esc(d.name)}</b><small>${r ? t("{a}/{b} shops", { a: done, b: (r.shopIds || []).length }) : t("No route today")} · ${p ? seen(p) : t("no position")}</small>
      ${p ? `<button class="btn ghost sm" data-act="focus" data-lat="${p.lat}" data-lng="${p.lng}">${t("Show")}</button>` : ""}</div>`;
  }).join("") || `<p class="muted small">${t("No drivers yet.")}</p>`;
}

/* ---------- TODAY (ADMIN DASHBOARD) ---------- */
function todayView() {
  const vs = visitsOn(S.today()), routes = S.all("routes").filter(r => r.date === S.today());
  const planned = routes.reduce((a, r) => a + (r.shopIds || []).length, 0);
  const done = routes.reduce((a, r) => a + (r.shopIds || []).filter(id => vs.some(v => v.shopId === id)).length, 0);
  const tt = totals(vs), flagged = vs.filter(v => v.flagged);
  const missed = routes.flatMap(r => (r.shopIds || []).filter(id => !vs.some(v => v.shopId === id)).map(id => ({ s: S.get("shops", id), d: S.get("drivers", r.driverId) }))).filter(x => x.s);
  $("#main").innerHTML = `
  <div class="page">
    ${phoneBanner()}
    <h1>${t("Today")}, ${new Date().toLocaleDateString(T.lang === "so" ? "so-SO" : undefined, { weekday: "long", day: "numeric", month: "long" })}</h1>
    ${(() => { const n = vs.filter(v => v.unplanned).length; return n ? `<p class="note"><a href="#visits">${t("{n} unplanned visits today (shops not on the driver's route).", { n })}</a></p>` : ""; })()}
    ${S.all("shops").some(s => s.proposedBalance) ? `<p class="note"><a href="#shops">${t("{n} opening balances from drivers are waiting for confirmation.", { n: S.all("shops").filter(s => s.proposedBalance).length })}</a></p>` : ""}
    ${S.all("shops").some(s => s.status === "pending") ? `<p class="note"><a href="#shops">${t("{n} new shops added by drivers are waiting for approval.", { n: S.all("shops").filter(s => s.status === "pending").length })}</a></p>` : ""}
    ${S.isSample() ? `<p class="note">${t("Showing sample data. Replace it in Settings when you're ready to load MSG's real shops.")}</p>` : ""}
    <div class="kpis">
      <div class="kpi"><small>${t("Shop visits")}</small><b>${done}<span>/${planned}</span></b><div class="bar"><i style="width:${planned ? Math.round(done / planned * 100) : 0}%"></i></div></div>
      <div class="kpi"><small>${t("Sales today")}</small><b>${esc(fmtTot(tt, "sale"))}</b></div>
      <div class="kpi"><small>${t("Cash collected")}</small><b>${esc(fmtTot(tt, "col"))}</b></div>
      <div class="kpi"><small>${t("Cartons sold")}</small><b>${tt.cartons}</b></div>
      <div class="kpi"><small>${t("Owed by all shops")}</small><b>${esc(balTotal())}</b></div>
    </div>
    <h2>${t("Drivers")}</h2>
    <table class="tbl stack"><thead><tr><th>${t("Driver")}</th><th>${t("Vehicle")}</th><th>${t("Progress")}</th><th class="num">${t("Sales")}</th><th class="num">${t("Collected")}</th><th>${t("Last seen")}</th></tr></thead><tbody>
    ${S.all("drivers").map(d => {
      const r = routes.find(x => x.driverId === d.id), dv = vs.filter(v => v.driverId === d.id), dt = totals(dv), p = S.all("positions").find(x => x.driverId === d.id);
      const v = S.get("vehicles", (r && r.vehicleId) || d.vehicleId);
      return `<tr><td><b>${esc(d.name)}</b></td><td>${v ? esc(v.plate) : "—"}</td><td>${r ? t("{a} of {b}", { a: (r.shopIds || []).filter(id => dv.some(x => x.shopId === id)).length, b: (r.shopIds || []).length }) : t("No route")}</td>
      <td class="num">${esc(fmtTot(dt, "sale"))}</td><td class="num">${esc(fmtTot(dt, "col"))}</td><td>${seen(p)}</td></tr>`;
    }).join("")}</tbody></table>
    <div class="two">
      <div><h2>${t("Not yet visited")} <span class="count">${missed.length}</span></h2>
        ${missed.length ? `<ul class="list">${missed.map(x => `<li><b>${esc(x.s.name)}</b><small>${esc(x.s.zone)} · ${x.d ? esc(x.d.name) : ""}</small></li>`).join("")}</ul>` : `<p class="muted">${t("All planned shops visited.")}</p>`}</div>
      <div><h2>${t("Flagged entries")} <span class="count warn">${flagged.length}</span></h2>
        ${flagged.length ? `<ul class="list">${flagged.map(v => `<li><b>${esc((S.get("shops", v.shopId) || {}).name)}</b><small>${esc((S.get("drivers", v.driverId) || {}).name)} · ${t("{n} m from shop", { n: v.dist ?? "?" })} · ${esc(v.note)}</small></li>`).join("")}</ul>` : `<p class="muted">${t("No entries made away from the shop.")}</p>`}</div>
    </div>
  </div>`;
}

/* ---------- SHOPS ---------- */
let shopQ = "", shopZ = "";
function shopsView() {
  const pending = S.all("shops").filter(s => s.status === "pending");
  const list = S.all("shops").filter(active).filter(s => (!shopZ || s.zone === shopZ) && (!shopQ || ((s.name || "") + (s.owner || "") + (s.phone || "")).toLowerCase().includes(shopQ.toLowerCase())));
  $("#main").innerHTML = `
  <div class="page">
    ${pending.length ? `<div class="card pend"><b>${t("New shops to approve")} <span class="count warn">${pending.length}</span></b>
      <p class="muted small">${t("Added by drivers at the shop. Check the details, choose the zone and approve.")}</p>
      ${pending.map(s => `<div class="prow"><div><b>${esc(s.name)}</b><small>${esc([s.owner, s.phone].filter(Boolean).join(" · "))} · ${t("added by {d}", { d: esc((S.get("drivers", s.addedBy) || {}).name || "?") })}${hasLoc(s) ? "" : " · " + t("no location")}</small></div>
        <div class="btns">${s.photo ? `<button class="btn ghost sm" data-act="photo" data-id="shop-${esc(s.id)}" data-title="${esc(s.name)}">${t("Photo")}</button>` : ""}<button class="btn primary sm" data-act="approve" data-id="${esc(s.id)}">${t("Approve")}</button><button class="btn ghost sm" data-act="reject" data-id="${esc(s.id)}">${t("Reject")}</button></div></div>`).join("")}</div>` : ""}
    ${(() => { const pb = S.all("shops").filter(s => s.proposedBalance); return pb.length ? `<div class="card pend"><b>${t("Opening balances to confirm")} <span class="count warn">${pb.length}</span></b>
      <p class="muted small">${t("Amounts a shop says it owed before the system started, entered by the driver. Confirming adds the amount to the shop's balance.")}</p>
      ${pb.map(s => `<div class="prow"><div><b>${esc(s.name)}</b><small>${esc(money(s.proposedBalance.amount, s.proposedBalance.currency))} · ${t("entered by {d}", { d: esc((S.get("drivers", s.proposedBalance.by) || {}).name || "?") })}</small></div>
        <div class="btns"><button class="btn primary sm" data-act="pbok" data-id="${esc(s.id)}">${t("Confirm")}</button><button class="btn ghost sm" data-act="pbno" data-id="${esc(s.id)}">${t("Reject")}</button></div></div>`).join("")}</div>` : ""; })()}
    <div class="head"><h1>${t("Shops")} <span class="count">${S.all("shops").filter(active).length}</span></h1>
      <div class="actions"><button class="btn" data-act="pickmap">${t("Add on map")}</button><button class="btn primary" data-act="addshop">${t("+ Add shop")}</button></div></div>
    <div class="filters"><input id="shopQ" placeholder="${t("Search name, owner or phone")}" value="${esc(shopQ)}">
      <select id="shopZ"><option value="">${t("All zones")}</option>${C.ZONES.map(z => `<option ${z === shopZ ? "selected" : ""}>${esc(z)}</option>`).join("")}</select></div>
    <table class="tbl stack"><thead><tr><th>${t("Shop")}</th><th>${t("Owner")}</th><th>${t("Phone")}</th><th>${t("Zone")}</th><th class="num">${t("Balance owed")}</th><th>${t("Last visit")}</th><th></th></tr></thead><tbody>
    ${list.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.owner)}</td><td>${esc(s.phone)}</td><td>${esc(s.zone)}</td>
      <td class="num ${owes(s) ? "owe" : ""}">${esc(money(bal(s).USD, "USD"))}${bal(s).SLSH ? "<br>" + esc(money(bal(s).SLSH, "SLSH")) : ""}</td>
      <td>${esc(s.lastVisit || "—")}${hasLoc(s) ? "" : `<br><small class="offtag">${t("no location")}</small>`}</td><td class="row-act"><button class="btn ghost sm" data-act="editshop" data-id="${esc(s.id)}">${t("Edit")}</button></td></tr>`).join("") || `<tr><td colspan="7" class="muted">${t("No shops match.")}</td></tr>`}
    </tbody></table>
  </div>`;
  $("#shopQ").oninput = e => { shopQ = e.target.value; const p = e.target.selectionStart; shopsView(); const i = $("#shopQ"); i.focus(); i.setSelectionRange(p, p); };
  $("#shopZ").onchange = e => { shopZ = e.target.value; shopsView(); };
}
function shopForm(s = {}) {
  const isNew = !s.id;
  modal(`<h2>${isNew ? t("New shop") : t("Edit shop")}</h2>
  <form id="f" class="form">
    <label>${t("Shop name")}<input name="name" required value="${esc(s.name)}"></label>
    <div class="row"><label>${t("Owner")}<input name="owner" value="${esc(s.owner)}"></label><label>${t("Phone")}<input name="phone" inputmode="tel" value="${esc(s.phone)}"></label></div>
    <label>${t("Route zone")}<select name="zone">${C.ZONES.map(z => `<option ${z === s.zone ? "selected" : ""}>${esc(z)}</option>`).join("")}</select></label>
    <div class="row"><label>${t("Latitude")}<input name="lat" type="number" step="any" value="${esc(s.lat)}"></label><label>${t("Longitude")}<input name="lng" type="number" step="any" value="${esc(s.lng)}"></label></div>
    <p class="muted small">${t("Tip: use \"Add on map\" to place the pin by clicking, or stand at the shop and press \"Use my location\".")} ${t("If left empty, the driver's first visit sets the location.")}</p>
    ${s.locBy ? `<p class="small">${t("Location saved by {d} on {t}. To reset it, clear Latitude and Longitude and save; the driver's next visit saves it again.", { d: esc((S.get("drivers", s.locBy) || {}).name || "?"), t: new Date(s.locAt || 0).toLocaleDateString() })}</p>` : ""}
    <button type="button" class="btn ghost sm" data-act="here">${t("Use my location")}</button>
    <div class="row"><label>${t("Already owed USD (opening balance)")}<input name="bUSD" type="number" step="any" value="${esc(bal(s).USD ?? 0)}"></label><label>${t("Already owed SLSH (opening balance)")}<input name="bSLSH" type="number" step="any" value="${esc(bal(s).SLSH ?? 0)}"></label></div>
    <label>${t("Notes")}<input name="notes" value="${esc(s.notes)}"></label>
    <div class="btns">${!isNew && isAdminRole() ? `<button type="button" class="btn danger" data-act="delshop" data-id="${esc(s.id)}">${t("Delete")}</button>` : ""}<span></span>
      <button type="button" class="btn ghost" data-act="close">${t("Cancel")}</button><button class="btn primary">${s.status === "pending" ? t("Approve") : t("Save")}</button></div>
  </form>`);
  $("#f").onsubmit = e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const num = v => v === "" || v == null ? null : +v;
    S.upsert("shops", { id: s.id, name: f.name.trim(), owner: f.owner.trim(), phone: f.phone.trim(), zone: f.zone, lat: num(f.lat), lng: num(f.lng), notes: f.notes, balance: { USD: +f.bUSD || 0, SLSH: +f.bSLSH || 0 }, lastVisit: s.lastVisit, status: "active", addedBy: s.addedBy || null });
    closeModal(); toast(t("Shop saved")); VIEWS[view]();
  };
}

/* ---------- ROUTES ---------- */
function routesView() {
  const drivers = S.all("drivers").filter(d => d.active !== false);
  $("#main").innerHTML = `
  <div class="page">
    <div class="head"><h1>${t("Daily routes")}</h1><div class="actions"><input type="date" id="rDate" value="${esc(date)}"><button class="btn" data-act="copyroutes">${t("Copy from previous day")}</button></div></div>
    <p class="muted">${t("Assign each driver a vehicle and the shops to visit. Tick a whole zone at once, or single shops.")}</p>
    <div class="cards">${drivers.map(d => {
      const r = S.routeFor(d.id, date) || { shopIds: [], vehicleId: d.vehicleId }, ids = r.shopIds || [];
      return `<div class="card"><div class="card-h"><b>${esc(d.name)}</b>
        <select data-veh="${esc(d.id)}"><option value="">${t("No vehicle")}</option>${opts(S.all("vehicles"), r.vehicleId, x => x.id, x => x.plate + " · " + (x.type || ""))}</select></div>
        ${C.ZONES.map(z => { const zs = S.all("shops").filter(active).filter(s => s.zone === z); if (!zs.length) return "";
          return `<details ${zs.some(s => ids.includes(s.id)) ? "open" : ""}><summary>${esc(z)} <small>${zs.filter(s => ids.includes(s.id)).length}/${zs.length}</small>
            <button class="btn ghost sm" data-act="zoneall" data-d="${esc(d.id)}" data-z="${esc(z)}">${t("All")}</button></summary>
            ${zs.map(s => `<label class="chk"><input type="checkbox" data-d="${esc(d.id)}" data-s="${esc(s.id)}" ${ids.includes(s.id) ? "checked" : ""}>${esc(s.name)}</label>`).join("")}</details>`;
        }).join("")}
        <small class="muted">${t("{n} shops on this route", { n: ids.length })}</small></div>`;
    }).join("") || `<p class="muted">${t("Add drivers first under Drivers & vehicles.")}</p>`}</div>
  </div>`;
  $("#rDate").onchange = e => { date = e.target.value; routesView(); };
  document.querySelectorAll("[data-veh]").forEach(sel => sel.onchange = () => saveRoute(sel.dataset.veh, r => r.vehicleId = sel.value));
  document.querySelectorAll(".chk input").forEach(cb => cb.onchange = () => saveRoute(cb.dataset.d, r => {
    r.shopIds = cb.checked ? [...new Set([...r.shopIds, cb.dataset.s])] : r.shopIds.filter(x => x !== cb.dataset.s);
  }));
}
function saveRoute(driverId, fn) {
  const d = S.get("drivers", driverId);
  const r = { ...(S.routeFor(driverId, date) || { date, driverId, vehicleId: d.vehicleId, shopIds: [] }) };
  r.shopIds = [...(r.shopIds || [])]; fn(r); S.upsert("routes", r);
}

/* ---------- TEAM ---------- */
function phonesCard() {
  if (!isAdminRole() || S.mode !== "cloud") return "";
  const ds = S.all("devices"), pend = ds.filter(d => d.pending);
  const when = ts => ts ? new Date(ts).toLocaleString(T.lang === "so" ? "so-SO" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
  return `<div class="card"><b>${t("Driver phones")}</b><p class="muted small">${t("Each driver can work from one approved phone. A sign-in from another phone waits here for an admin to approve it.")}</p>
    ${pend.map(d => `<div class="note"><b>${esc(d.name)}</b>: ${t("asks to use a new phone")} <b>${esc(d.pending.model)}</b> (${esc(when(d.pending.at))}). ${t("Current phone")}: ${esc(d.model || "—")}
      <div class="btns"><button class="btn primary sm" data-act="devok" data-id="${esc(d.id)}">${t("Approve")}</button><button class="btn sm" data-act="devno" data-id="${esc(d.id)}">${t("Reject")}</button></div></div>`).join("")}
    ${ds.length ? `<ul class="list">${ds.map(d => `<li><div><b>${esc(d.name)}</b><small>${esc(d.model || "—")} · ${t("since")} ${esc(when(d.at))}${d.approvedBy ? " · " + t("approved by {n}", { n: esc(d.approvedBy) }) : ""}</small></div></li>`).join("")}</ul>` : `<p class="muted small">${t("No driver has signed in from the app yet.")}</p>`}
  </div>`;
}
const phoneBanner = () => { const n = isAdminRole() && S.mode === "cloud" ? S.all("devices").filter(d => d.pending).length : 0;
  return n ? `<a class="note" href="#team" style="display:block;margin-bottom:10px">📱 ${t("{n} driver phone(s) waiting for approval – open Drivers & vehicles", { n })}</a>` : ""; };
function teamView() {
  $("#main").innerHTML = `
  <div class="page">
    <div class="head"><h1>${t("Drivers")}</h1>${isAdminRole() ? `<button class="btn primary" data-act="adddrv">${t("+ Add driver")}</button>` : ""}</div>
    <table class="tbl stack"><thead><tr><th>${t("Name")}</th><th>${t("Phone")}</th><th>${t("Usual vehicle")}</th><th>${t("App login")}</th><th>${t("Status")}</th><th></th></tr></thead><tbody>
    ${S.all("drivers").map(d => `<tr><td><b>${esc(d.name)}</b></td><td>${esc(d.phone)}</td><td>${esc((S.get("vehicles", d.vehicleId) || {}).plate || "—")}</td>
      <td>${d.login ? "✓ " + esc(d.login) : "—"}</td><td>${d.active === false ? t("Inactive") : t("Active")}</td>
      <td class="row-act">${isAdminRole() ? `<button class="btn ghost sm" data-act="editdrv" data-id="${esc(d.id)}">${t("Edit")}</button>` : ""}</td></tr>`).join("")}</tbody></table>
    ${phonesCard()}
    <div class="head"><h1>${t("Vehicles")}</h1><button class="btn primary" data-act="addveh">${t("+ Add vehicle")}</button></div>
    <table class="tbl stack"><thead><tr><th>${t("Plate")}</th><th>${t("Type")}</th><th>${t("GPS tracker ID")}</th><th></th></tr></thead><tbody>
    ${S.all("vehicles").map(v => `<tr><td><b>${esc(v.plate)}</b></td><td>${esc(v.type)}</td><td>${esc(v.trackerId || t("Not fitted"))}</td>
      <td class="row-act"><button class="btn ghost sm" data-act="editveh" data-id="${esc(v.id)}">${t("Edit")}</button></td></tr>`).join("")}</tbody></table>
  </div>`;
}
const pinField = label => `<label>${label}<input name="loginPw" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="123456" autocomplete="off"></label>`;
function driverForm(d = {}) {
  const cloud = S.mode === "cloud";
  modal(`<h2>${d.id ? t("Edit driver") : t("New driver")}</h2><form id="f" class="form">
    <label>${t("Full name")}<input name="name" required value="${esc(d.name)}"></label>
    <label>${t("Phone")}<input name="phone" inputmode="tel" value="${esc(d.phone)}"></label>
    <label>${t("Usual vehicle")}<select name="vehicleId"><option value="">${t("None")}</option>${opts(S.all("vehicles"), d.vehicleId, x => x.id, x => x.plate)}</select></label>
    <fieldset class="fs"><legend>${t("Zones he works in")}</legend><div class="zchk">${C.ZONES.map(z => `<label class="chk"><input type="checkbox" name="zones" value="${esc(z)}" ${(d.zones || []).includes(z) ? "checked" : ""}> ${esc(z)}</label>`).join("")}</div>
      <p class="muted small">${t("Limits the shops he sees under \"Find a shop\". Leave all empty to show every zone.")}</p></fieldset>
    <label>${t("Status")}<select name="active"><option value="1">${t("Active")}</option><option value="0" ${d.active === false ? "selected" : ""}>${t("Inactive")}</option></select></label>
    ${cloud ? `<fieldset class="fs"><legend>${t("App login")}</legend>
      ${d.login ? `<p class="small">${t("Signs in with phone {p}.", { p: esc(d.login) })}</p><p class="muted small">${t("Forgot the PIN? Type a new 6-digit PIN and save. The old PIN stops working.")}</p>${pinField(t("New PIN (6 digits)"))}`
      : `<p class="muted small">${t("Create the driver's login: he signs in with his phone number and this 6-digit PIN. Write it on a card for him.")}</p>${pinField(t("PIN (6 digits)"))}`}
      </fieldset>` : ""}
    <div class="btns">${d.id ? `<button type="button" class="btn danger" data-act="deldrv" data-id="${esc(d.id)}">${t("Delete")}</button>` : ""}<span></span>
    <button type="button" class="btn ghost" data-act="close">${t("Cancel")}</button><button class="btn primary">${t("Save")}</button></div></form>`);
  $("#f").onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(e.target), f = Object.fromEntries(fd); const btn = e.target.querySelector(".btn.primary"); btn.disabled = true;
    if (f.loginPw && !/^\d{6}$/.test(f.loginPw)) { btn.disabled = false; return toast(t("The PIN must be exactly 6 digits.")); }
    if (f.loginPw && !(f.phone || d.login)) { btn.disabled = false; return toast(t("Enter the driver's phone number first.")); }
    const saved = await S.upsert("drivers", { id: d.id, name: f.name.trim(), phone: f.phone.trim(), vehicleId: f.vehicleId, zones: fd.getAll("zones"), active: f.active === "1" });
    if (f.loginPw) {
      try { const login = await S.createDriverLogin(d.login || f.phone, f.loginPw, saved.id, saved.name, d.uid);
        await S.upsert("drivers", { id: saved.id, login: login.phone, uid: login.uid }); toast(d.login ? t("New PIN saved") : t("Driver and login saved")); }
      catch (err) { toast(t("Driver saved, but the login failed:") + " " + (err.message || err)); }
    } else toast(t("Driver saved"));
    closeModal(); VIEWS[view]();
  };
}
function vehicleForm(v = {}) {
  modal(`<h2>${v.id ? t("Edit vehicle") : t("New vehicle")}</h2><form id="f" class="form">
    <label>${t("Plate number")}<input name="plate" required value="${esc(v.plate)}"></label>
    <label>${t("Type / model")}<input name="type" value="${esc(v.type)}"></label>
    <label>${t("GPS tracker ID (IMEI)")}<input name="trackerId" value="${esc(v.trackerId)}"></label>
    <div class="btns">${v.id && isAdminRole() ? `<button type="button" class="btn danger" data-act="delveh" data-id="${esc(v.id)}">${t("Delete")}</button>` : ""}<span></span>
    <button type="button" class="btn ghost" data-act="close">${t("Cancel")}</button><button class="btn primary">${t("Save")}</button></div></form>`);
  $("#f").onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    S.upsert("vehicles", { id: v.id, plate: f.plate.trim(), type: f.type.trim(), trackerId: f.trackerId.trim() }); closeModal(); toast(t("Vehicle saved")); VIEWS[view](); };
}

/* ---------- OFFICE TEAM (admin only) ---------- */
function staffView() {
  const cloud = S.mode === "cloud", staff = S.all("users").filter(u => u.role !== "driver");
  $("#main").innerHTML = `
  <div class="page narrow">
    <div class="head"><h1>${t("Office team")}</h1>${cloud ? `<button class="btn primary" data-act="addstaff">${t("+ Add person")}</button>` : ""}</div>
    <p class="muted">${t("Admin: full control, including drivers' logins and deleting. Office: plans routes, manages shops and follows the dashboard, but cannot manage logins or delete.")} ${t("Viewer (management): sees the map, dashboard, visits and reports, but cannot change anything.")}</p>
    ${!cloud ? `<p class="note">${t("Available in cloud mode.")}</p>` : `
    <table class="tbl stack"><thead><tr><th>${t("Name")}</th><th>${t("Email")}</th><th>${t("Role")}</th><th>${t("Daily report email")}</th><th></th></tr></thead><tbody>
    <tr><td><b>${esc((C.ADMIN_EMAILS || [])[0] || "")}</b></td><td>${esc((C.ADMIN_EMAILS || [])[0] || "")}</td><td>${t("Admin")} (${t("owner")})</td><td>✓</td><td></td></tr>
    ${staff.map(u => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.email)}</td><td><select class="rolesel" data-id="${esc(u.id)}">${Object.keys(ROLE).map(r => `<option value="${r}" ${r === u.role ? "selected" : ""}>${t(ROLE[r])}</option>`).join("")}</select></td>
      <td><input type="checkbox" class="repchk" data-id="${esc(u.id)}" ${u.dailyReport ? "checked" : ""}></td>
      <td class="row-act">
      <button class="btn ghost sm danger" data-act="staffremove" data-id="${esc(u.id)}">${t("Remove")}</button></td></tr>`).join("")}
    </tbody></table>`}
  </div>`;
}
function staffForm() {
  modal(`<h2>${t("Add office person")}</h2><form id="f" class="form">
    <label>${t("Full name")}<input name="name" required></label>
    <label>${t("Email")}<input name="email" type="email" required autocomplete="off"></label>
    <label>${t("Password (min 8)")}<input name="pw" minlength="8" required autocomplete="new-password"></label>
    <label>${t("Role")}<select name="role">${["office", "admin", "viewer"].map(r => `<option value="${r}">${t(ROLE[r])}</option>`).join("")}</select></label>
    <p class="muted small">${t("Give the person the email and password. They sign in at the same address.")}</p>
    <div class="btns"><span></span><button type="button" class="btn ghost" data-act="close">${t("Cancel")}</button><button class="btn primary">${t("Save")}</button></div></form>`);
  $("#f").onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const btn = e.target.querySelector(".btn.primary"); btn.disabled = true;
    try { await S.createStaffLogin(f.email.trim(), f.pw, f.name.trim(), f.role); closeModal(); toast(t("Person added")); VIEWS[view](); }
    catch (err) { btn.disabled = false; toast(/email-already/.test(err.code || "") ? t("This email already has an account.") : (err.message || String(err))); }
  };
}

/* ---------- VISITS ---------- */
function visitsView() {
  const vs = visitsOn(date, true).sort((a, b) => (b.time || "").localeCompare(a.time || ""));
  $("#main").innerHTML = `
  <div class="page">
    <div class="head"><h1>${t("Visits")}</h1><div class="actions"><input type="date" id="vDate" value="${esc(date)}"><button class="btn" data-act="csv">${t("Export CSV")}</button></div></div>
    <table class="tbl stack"><thead><tr><th>${t("Time")}</th><th>${t("Shop")}</th><th>${t("Driver")}</th><th>${t("Type")}</th><th class="num">${t("Cartons")}</th><th class="num">${t("Sale")}</th><th class="num">${t("Collected")}</th><th>${t("Distance")}</th><th>${t("Photo")}</th><th>${t("Note")}</th></tr></thead><tbody>
    ${vs.map(v => `<tr class="${v.void ? "voided" : v.flagged ? "flag" : ""}"><td>${esc(v.time)}</td><td><b>${esc((S.get("shops", v.shopId) || {}).name || "?")}</b>${v.unplanned ? `<br><small class="offtag">${t("Unplanned")}</small>` : ""}${v.void ? `<br><small class="offtag">${t("Cancelled by office")}</small>` : (v.edits || []).length ? `<br><small class="offtag">${t("Corrected by office")}</small>` : ""}
      ${isAdminRole() && !v.void ? `<br><button class="btn ghost sm" data-act="fixvisit" data-id="${esc(v.id)}">${t("Correct")}</button> <button class="btn ghost sm" data-act="voidvisit" data-id="${esc(v.id)}">${t("Cancel")}</button>` : ""}</td><td>${esc((S.get("drivers", v.driverId) || {}).name || "?")}</td>
      <td>${esc(t(KIND[v.kind] || v.kind))}</td><td class="num">${v.cartons || 0}</td><td class="num">${esc(money(v.sale, v.currency))}</td><td class="num">${esc(money(v.collected, v.currency))}</td>
      <td>${v.dist == null ? "—" : esc(v.dist + " m")}${v.flagged ? " ⚑" : ""}</td>
      <td>${v.photo ? `<button class="btn ghost sm" data-act="photo" data-id="${esc(v.id)}" data-title="${esc((S.get("shops", v.shopId) || {}).name || "")} · ${esc(v.time)}">${t("View")}</button>${v.photoOld ? `<br><small class="offtag">${t("Old photo")}</small>` : ""}` : "—"}</td><td>${esc(v.note)}</td></tr>`).join("") || `<tr><td colspan="10" class="muted">${t("No visits on this day.")}</td></tr>`}
    </tbody></table>
  </div>`;
  $("#vDate").onchange = e => { date = e.target.value; visitsView(); };
}
function download(name, text, type) {
  const blob = new Blob([text], { type }), a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
function exportCSV() {
  const rows = [["date", "time", "shop", "zone", "driver", "type", "cartons", "currency", "sale", "collected", "distance_m", "flagged", "unplanned", "photo", "note", "status"]];
  S.all("visits").forEach(v => { const s = S.get("shops", v.shopId) || {}; rows.push([v.date, v.time, s.name, s.zone, (S.get("drivers", v.driverId) || {}).name, v.kind, v.cartons || 0, v.currency, v.sale, v.collected, v.dist, v.flagged ? "yes" : "", v.unplanned ? "yes" : "", v.photo ? (v.photoOld ? "old" : "yes") : "", v.note, v.void ? "cancelled" : (v.edits || []).length ? "corrected" : ""]); });
  download("msg-visits.csv", rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n"), "text/csv");
}

/* ---------- REPORTS ---------- */
function reportsView() {
  const r = reportsView.st || (reportsView.st = { kind: "daily", ref: S.today(), from: S.today(), to: S.today(), driver: "" });
  const p = r.kind === "custom" ? { from: r.from <= r.to ? r.from : r.to, to: r.from <= r.to ? r.to : r.from } : MSGReport.period(r.kind, r.ref);
  const d = { kind: r.kind, from: p.from, to: p.to, driverId: r.driver || null, shops: S.all("shops"), drivers: S.all("drivers"), vehicles: S.all("vehicles"), routes: S.all("routes"),
    visits: S.all("visits"), handovers: S.all("handovers"), tracks: S.all("tracks"), zones: C.ZONES, logo: "img/msg-mark.png", tz: "Africa/Mogadishu", radius: C.VISIT_RADIUS_M || 100, generatedAt: Date.now() };
  const rep = MSGReport.build(d);
  reportsView.last = { rep, name: `MSG ${r.driver ? "Driver sheet " + ((S.get("drivers", r.driver) || {}).name || "") : MSGReport.TITLE[r.kind]} ${p.from}${p.to !== p.from ? " to " + p.to : ""}` };
  const hs = S.all("handovers").filter(h => h.date >= p.from && h.date <= p.to && (!r.driver || h.driverId === r.driver)).sort((a, b) => (b.date + b.at) > (a.date + a.at) ? 1 : -1);
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`;
  $("#main").innerHTML = `
  <div class="page">
    <div class="head"><h1>${t("Reports")}</h1>
      <div class="actions"><button class="btn primary" data-act="savepdf">${t("Download PDF")}</button><button class="btn" data-act="printrep">${t("Print")}</button>${canEdit() ? `<button class="btn" data-act="addcash">${t("+ Cash received")}</button>` : ""}</div></div>
    <div class="rbar">
      <select id="rk">${opt("daily", t("Daily"), r.kind)}${opt("weekly", t("Weekly (ends Thursday)"), r.kind)}${opt("monthly", t("Monthly"), r.kind)}${opt("custom", t("Custom dates"), r.kind)}</select>
      ${r.kind === "custom" ? `<label class="inl">${t("From")} <input type="date" id="rf" value="${r.from}"></label><label class="inl">${t("To")} <input type="date" id="rt" value="${r.to}"></label>`
        : `<button class="btn ghost sm" data-act="rprev">‹</button><input type="date" id="rref" value="${r.ref}"><button class="btn ghost sm" data-act="rnext">›</button>`}
      <select id="rd">${opt("", t("All drivers"), r.driver)}${S.all("drivers").map(x => opt(x.id, t("Driver sheet: {n}", { n: x.name }), r.driver)).join("")}</select>
    </div>
    <style>${rep.css}</style><div id="rptBox">${rep.html}</div>
    <div class="card"><b>${t("Cash received from drivers")} <span class="count">${hs.length}</span></b>
      <p class="muted small">${t("Record the cash each driver hands in at the office. The report compares it with the cash collected from shops.")}</p>
      <table class="tbl"><thead><tr><th>${t("Date")}</th><th>${t("Driver")}</th><th class="num">${t("Amount")}</th><th>${t("Note")}</th><th>${t("Received by")}</th><th></th></tr></thead><tbody>
      ${hs.map(h => `<tr><td>${esc(h.date)}</td><td>${esc((S.get("drivers", h.driverId) || {}).name || "?")}</td><td class="num">${esc(money(h.amount, h.currency))}</td><td>${esc(h.note || "")}</td><td>${esc(h.by || "")}</td>
        <td class="row-act">${isAdminRole() ? `<button class="btn ghost sm" data-act="delcash" data-id="${esc(h.id)}">${t("Delete")}</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">${t("Nothing recorded for this period.")}</td></tr>`}</tbody></table></div>
  </div>`;
  const re = () => reportsView();
  $("#rk").onchange = e => { r.kind = e.target.value; re(); };
  $("#rd").onchange = e => { r.driver = e.target.value; re(); };
  if ($("#rref")) $("#rref").onchange = e => { if (e.target.value) { r.ref = e.target.value; re(); } };
  if ($("#rf")) { $("#rf").onchange = e => { r.from = e.target.value; re(); }; $("#rt").onchange = e => { r.to = e.target.value; re(); }; }
}
function stepReport(dir) {
  const r = reportsView.st; if (!r) return;
  if (r.kind === "monthly") { const d = new Date(r.ref.slice(0, 8) + "15T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + dir); r.ref = d.toISOString().slice(0, 10); }
  else r.ref = MSGReport.addDays(r.ref, dir * (r.kind === "weekly" ? 7 : 1));
  reportsView();
}
// "Download PDF" saves straight to Downloads/MSG in the app; "Print" (and the website) uses the print screen
async function printReport(save) {
  const L = reportsView.last; if (!L) return;
  let pa = $("#printArea"); if (!pa) { pa = document.createElement("div"); pa.id = "printArea"; document.body.appendChild(pa); }
  pa.innerHTML = `<style>${L.rep.css}</style>${L.rep.html}`;
  const old = document.title; document.title = L.name;
  // wait for map tiles and pictures so they appear in the PDF
  const srcs = [...pa.querySelectorAll("img")].map(i => i.src).concat([...pa.querySelectorAll("image")].map(i => i.getAttribute("href")));
  if (srcs.length) { toast(t("Preparing the PDF…"));
    await Promise.race([Promise.all(srcs.map(u => new Promise(r => { const im = new Image(); im.onload = im.onerror = r; im.src = u; }))), new Promise(r => setTimeout(r, 8000))]); }
  await new Promise(r => setTimeout(r, 300));
  const N = window.MSGNative;
  if (save && N && N.savePdf) {
    window.__msgPdf = (ok, msg) => { toast(ok ? t("PDF saved to {p}", { p: msg }) : t("Could not save the PDF: {e}", { e: msg })); document.title = old; };
    toast(t("Saving PDF…")); N.savePdf(L.name);
  } else {
    if (save && !N) toast(t("Choose \"Save as PDF\" as the printer to download it."));
    if (N && N.print) N.print(L.name); else window.print();
    setTimeout(() => { document.title = old; }, 1500);
  }
}
function cashForm() {
  const drv = S.all("drivers").filter(x => x.active !== false), r = reportsView.st || {};
  modal(`<h2>${t("Cash received from driver")}</h2><form id="f">
    <label>${t("Driver")}<select name="driverId" required>${drv.map(x => `<option value="${esc(x.id)}" ${x.id === r.driver ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
    <div class="row"><label>${t("Date")}<input type="date" name="date" value="${S.today()}" required></label>
    <label>${t("Currency")}<select name="currency">${C.CURRENCIES.map(c => `<option>${c}</option>`).join("")}</select></label></div>
    <label>${t("Amount received")}<input name="amount" type="number" step="any" min="0.01" required inputmode="decimal"></label>
    <label>${t("Note")}<input name="note" placeholder="${t("e.g. receipt number")}"></label>
    <div class="btns"><button type="button" class="btn ghost" data-act="close">${t("Cancel")}</button><button class="btn primary">${t("Save")}</button></div></form>`);
  $("#f").onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    S.upsert("handovers", { date: f.date, driverId: f.driverId, amount: +f.amount, currency: f.currency, note: f.note.trim(), by: user.name, at: Date.now(), confirmed: false });
    closeModal(); toast(t("Cash recorded")); VIEWS[view](); };
}

/* ---------- SETTINGS ---------- */
// free-plan usage (written each evening by the report job; read once per session)
let USAGE;
function usageCard() {
  if (S.mode !== "cloud") return "";
  if (USAGE === undefined) { USAGE = null; S.usage().then(u => { USAGE = u || false; if (view === "settings") settingsView(); }); }
  const u = USAGE;
  const bar = (label, n, max, unit) => { const pc = Math.min(100, Math.round((n || 0) / max * 100));
    return `<div class="ubar-row"><div><span>${t(label)}</span><b>${(Math.round((n || 0) * 10) / 10).toLocaleString()} / ${max.toLocaleString()}${unit || ""} · ${pc}%</b></div><div class="ubar"><i class="${pc >= 80 ? "hi" : pc >= 50 ? "mid" : ""}" style="width:${Math.max(pc, 1)}%"></i></div></div>`; };
  return `<div class="card"><b>${t("Free-plan usage")}</b>
    ${!u ? `<p class="muted">${u === null ? t("Loading…") : t("No figures yet. They appear after the next evening report.")}</p>` : `
    <p class="muted small">${t("Updated each evening with the daily report ({t}). Under 50% is comfortable; above 80% needs attention. Reads are not counted here; they stay low for a team this size.", { t: new Date(u.at).toLocaleString(T.lang === "so" ? "so-SO" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })}</p>
    ${bar("Database writes today (about)", u.writes, 20000)}
    ${u.storageMB != null ? bar("Storage used (about)", u.storageMB, 1024, " MB") : ""}
    <p class="muted small">${t("Photos kept: {p} · Visits: {v} · Shops: {s}", { p: (u.photos || 0).toLocaleString(), v: (u.visits || 0).toLocaleString(), s: (u.shops || 0).toLocaleString() })}</p>`}
  </div>`;
}
function settingsView() {
  const apk = new URL(C.APK_URL, location.href).href;
  $("#main").innerHTML = `
  <div class="page narrow">
    <h1>${t("Settings")}</h1>
    <div class="card"><b>${S.mode === "demo" ? t("Mode: demo (this browser only)") : t("Mode: cloud, shared live database")}</b>
      <p class="muted">${S.mode === "demo" ? t("In demo mode each phone or computer keeps its own copy of the data.") : t("The office and all drivers share one live database with secure logins.")}</p></div>
    <div class="card"><b>${t("MSG Route & Fleet app (Android)")}</b><p class="muted">${t("One app for everyone: drivers, office staff and management. What each person sees and can do depends on their role. Only drivers are tracked, in the background during work.")}</p>
      <a class="btn primary" href="${esc(apk)}">${t("Download the Android app")}</a>
      <p class="muted small">${t("Send these links by WhatsApp:")}<br>${t("App")}: <code>${esc(apk)}</code><br>${t("Website")}: <code>${esc(location.origin)}</code></p></div>
    ${usageCard()}
    <div class="card"><b>${t("Route zones (Hargeisa)")}</b><ul class="list">${C.ZONES.map(z => `<li><b>${esc(z)}</b><small>${esc((C.ZONE_AREAS || {})[z] || "")}</small></li>`).join("")}</ul></div>
    <div class="card"><b>${t("Backup")}</b><p class="muted">${t("Download all data as a file, or restore from a backup.")}</p>
      <div class="btns"><button class="btn" data-act="backup">${t("Download backup")}</button><label class="btn">${t("Restore…")}<input type="file" id="restore" accept=".json" hidden></label></div></div>
    ${S.mode === "demo" ? `<div class="card"><b>${t("Sample data")}</b><p class="muted">${S.isSample() ? t("The app is showing sample shops, drivers and vehicles.") : t("Sample data has been cleared.")}</p>
      <div class="btns"><button class="btn danger" data-act="clear">${t("Start with empty data")}</button><button class="btn" data-act="reset">${t("Reload sample data")}</button></div></div>` :
    `<div class="card"><b>${t("Move demo data to the cloud")}</b><p class="muted">${t("Download a backup from the demo version, then use Restore here to upload all shops, drivers, vehicles and routes.")}</p></div>`}
  </div>`;
  $("#restore").onchange = e => { const f = e.target.files[0]; if (!f) return; f.text().then(async tx => { try { await S.importJSON(tx); toast(t("Backup restored")); } catch (err) { toast(err.message); } }); };
}
/* ---------- CHANGE HISTORY (admin + management) ---------- */
// loaded on demand, not live, so it costs only one read per entry shown
let HIST = null, histN = 0, histQ = "", histCol = "";
const HIST_COLS = [["", "All"], ["shops", "Shops"], ["handovers", "Cash received"], ["drivers", "Drivers"], ["vehicles", "Vehicles"], ["users", "Logins"], ["devices", "Driver phones"], ["visits", "Visits"]];
const HIST_FIELDS = { name: "Name", owner: "Owner", phone: "Phone", notes: "Notes", note: "Notes", zone: "Zone", status: "Status", balance: "Money owed", proposedBalance: "Opening balance (proposed)",
  location: "Location", plate: "Plate", type: "Type", trackerId: "Tracker ID", vehicleId: "Vehicle", driverId: "Driver", addedBy: "Added by", amount: "Amount", currency: "Currency", date: "Date",
  active: "Active", role: "Role", dailyReport: "Daily report email", email: "Email", login: "Phone", pin: "PIN", sale: "Value of goods", collected: "Cash collected", cartons: "Cartons sold", kind: "Type", void: "Cancelled", reason: "Reason", device: "Phone used", rejectedPhone: "Phone rejected" };
function histVal(f, v) {
  if (v === "" || v == null) return "—";
  if (f === "driverId" || f === "addedBy") return (S.get("drivers", v) || {}).name || v;
  if (f === "vehicleId") return (S.get("vehicles", v) || {}).plate || v;
  if (f === "pin") return "••••";
  if (f === "status") return t(v === "active" ? "Active" : v);
  if (v === "true" || v === "false") return t(v === "true" ? "Yes" : "No");
  if (v[0] === "{") { try { const o = JSON.parse(v);
    if (o.amount !== undefined) return money(o.amount, o.currency);
    const ks = Object.keys(o).filter(k => /^[A-Z]{3,4}$/.test(k)).sort((a, b) => (b === "USD") - (a === "USD")), nz = ks.filter(k => +o[k]);
    return (nz.length ? nz : ks.slice(0, 1)).map(k => money(o[k], k)).join(", ") || v; } catch (e) {} }
  return v;
}
function loadHistory(n) {
  histN = n; S.history(n).then(h => { HIST = h; if (view === "history") historyView(); }).catch(e => { HIST = []; toast(e.message); });
}
function historyView() {
  if (HIST === null && !histN) loadHistory(200);
  const ACT = { create: "added", update: "changed", delete: "deleted" };
  const q = histQ.toLowerCase();
  const rows = (HIST || []).filter(e => (!histCol || e.col === histCol) && (!q || [e.label, e.by].join(" ").toLowerCase().includes(q)));
  $("#main").innerHTML = `
  <div class="page narrow">
    <h1>${t("Change history")}</h1>
    <p class="muted">${t("Who added, changed or deleted shops, cash entries, drivers, vehicles and logins, and when. Entries cannot be edited or deleted.")}</p>
    <div class="row hist-f"><input id="hq" placeholder="${t("Search name or person")}" value="${esc(histQ)}">
      <select id="hc">${HIST_COLS.map(([k, l]) => `<option value="${k}" ${k === histCol ? "selected" : ""}>${t(l)}</option>`).join("")}</select>
      <button class="btn sm" data-act="histload">${t("Refresh")}</button></div>
    ${HIST === null ? `<p class="muted">${t("Loading…")}</p>` : !rows.length ? `<p class="muted">${t("No changes recorded yet.")}</p>` :
    `<ul class="list hist">${rows.map(e => `<li><div><b>${esc(e.label || "—")}</b> <span class="tag ${e.action}">${t(ACT[e.action] || e.action)}</span>
      <small>${esc(new Date(e.at).toLocaleString(T.lang === "so" ? "so-SO" : "en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }))} · ${esc(e.by)}${e.role ? " (" + esc(t(e.role === "driver" ? "Driver" : ROLE[e.role] || e.role)) + ")" : ""} · ${t((HIST_COLS.find(c => c[0] === e.col) || ["", e.col])[1])}</small>
      ${(e.changes || []).length ? `<small class="chg">${e.changes.map(c => `${esc(t(HIST_FIELDS[c.f] || c.f))}: ${e.action === "create" ? "" : esc(histVal(c.f, c.from)) + " → "}${esc(histVal(c.f, c.to))}`).join("<br>")}</small>` : ""}</div></li>`).join("")}</ul>
      ${(HIST || []).length >= histN ? `<div class="btns"><button class="btn" data-act="histmore">${t("Show older")}</button></div>` : ""}`}
  </div>`;
  $("#hq").oninput = e => { histQ = e.target.value; const p = e.target.selectionStart; historyView(); const i = $("#hq"); i.focus(); i.setSelectionRange(p, p); };
  $("#hc").onchange = e => { histCol = e.target.value; historyView(); };
}
/* ---------- OFFICE: correct or cancel a visit ---------- */
function fixVisitForm(v, cancel) {
  const s = S.get("shops", v.shopId) || {};
  modal(`<h2>${cancel ? t("Cancel visit") : t("Correct visit")}</h2><p class="muted">${esc(s.name || "")} · ${esc(v.date)} ${esc(v.time)} · ${esc((S.get("drivers", v.driverId) || {}).name || "")}</p>
    <form id="f" class="form">
      ${cancel ? `<p class="warnbox">${t("The visit stays on record but no longer counts in totals, reports or the shop balance.")}</p>` : `
      <label>${t("Type")}<select name="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${k === v.kind ? "selected" : ""}>${t(l)}</option>`).join("")}</select></label>
      <div class="row"><label>${t("Value of goods")} (${esc(v.currency)})<input name="sale" type="number" step="any" min="0" value="${+v.sale || 0}"></label>
      <label>${t("Cash collected")} (${esc(v.currency)})<input name="collected" type="number" step="any" min="0" value="${+v.collected || 0}"></label></div>
      <label>${t("Cartons sold")}<input name="cartons" type="number" min="0" step="1" value="${+v.cartons || 0}"></label>`}
      <label>${t("Reason (required)")}<input name="reason" required placeholder="${t("e.g. driver typed 1000 instead of 100")}"></label>
      <div class="btns"><button class="btn primary" type="submit">${cancel ? t("Cancel visit") : t("Save correction")}</button><button class="btn" type="button" data-act="close">${t("Close")}</button></div>
    </form>`);
  $("#f").onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); if (!f.reason.trim()) return;
    const upd = cancel ? { void: true, reason: f.reason.trim() } : { kind: f.kind, sale: +f.sale || 0, collected: +f.collected || 0, cartons: +f.cartons || 0, reason: f.reason.trim() };
    try { await S.fixVisit(v.id, upd, user.name); closeModal(); toast(cancel ? t("Visit cancelled") : t("Visit corrected")); } catch (err) { toast(err.message); } };
}
/* ---------- DRIVER: cash handed to the office, to confirm ---------- */
function cashCard() {
  const hs = S.all("handovers").filter(h => h.driverId === user.id), todo = hs.filter(h => !h.confirmed && !h.disputed);
  const tt = totals(visitsOn(S.today()).filter(v => v.driverId === user.id)), col = {}, handed = {};
  C.CURRENCIES.forEach(c => { if (tt[c].col) col[c] = tt[c].col; });
  hs.filter(h => h.date === S.today() && !h.disputed).forEach(h => handed[h.currency] = (handed[h.currency] || 0) + (+h.amount || 0));
  const left = Object.keys({ ...col, ...handed }).map(c => [c, (col[c] || 0) - (handed[c] || 0)]).filter(([, a]) => Math.abs(a) > 0.009);
  return `<div class="card"><b>${t("Cash")}</b>
    <p class="small">${t("Cash with you from today")}: <b>${left.length ? left.map(([c, a]) => esc(money(a, c))).join(" + ") : esc(money(0, "USD"))}</b></p>
    ${todo.map(h => `<div class="note">${t("The office recorded {a} received from you on {d}.", { a: esc(money(h.amount, h.currency)), d: esc(h.date) })}
      <div class="btns"><button class="btn primary sm" data-act="hok" data-id="${esc(h.id)}">${t("Confirm")}</button><button class="btn sm" data-act="hno" data-id="${esc(h.id)}">${t("Not correct")}</button></div></div>`).join("")}
  </div>`;
}
function disputeForm(h) {
  modal(`<h2>${t("Cash amount not correct")}</h2><p class="muted">${t("Office recorded")} ${esc(money(h.amount, h.currency))} · ${esc(h.date)}</p>
    <form id="f" class="form"><label>${t("What is correct? (required)")}<input name="note" required placeholder="${t("e.g. I gave $120, not $100")}"></label>
    <div class="btns"><button class="btn primary" type="submit">${t("Send to office")}</button><button class="btn" type="button" data-act="close">${t("Close")}</button></div></form>`);
  $("#f").onsubmit = e => { e.preventDefault(); const n = new FormData(e.target).get("note").trim(); if (!n) return;
    S.confirmHandover(h.id, { disputed: true, disputeNote: n, confirmedAt: Date.now() }).then(() => { closeModal(); toast(t("Sent to the office")); }).catch(err => toast(err.message)); };
}
function confirmBox(msg, onYes) {
  modal(`<h2>${t("Are you sure?")}</h2><p>${esc(msg)}</p><div class="btns"><span></span><button class="btn ghost" data-act="close">${t("Cancel")}</button><button class="btn danger" id="yes">${t("Yes, continue")}</button></div>`);
  $("#yes").onclick = () => { closeModal(); onYes(); };
}

/* ---------- DRIVER: MY ROUTE ---------- */
function myRouteView() {
  const r = S.routeFor(user.id), ids = (r && r.shopIds) || [], vs = visitsOn(S.today()).filter(v => v.driverId === user.id);
  const v = S.get("vehicles", (r && r.vehicleId) || (S.get("drivers", user.id) || {}).vehicleId), tt = totals(vs);
  $("#main").innerHTML = offBlock() + `
  <div class="page narrow">
    <h1>${t("My route today")}</h1>
    <p class="muted">${v ? t("Vehicle") + " " + esc(v.plate) + " · " : ""}${r ? t("{n} shops", { n: ids.length }) : t("No route assigned yet. Contact the office.")}</p>
    <div class="share on"><div><b>${t("Location sharing is on")} ✓</b>
      <small>${NATIVE ? (Track.bg() ? t("It keeps working when the screen is off.") : t("Keep the app open: background sharing could not start on this phone.")) : t("Works only while this page is open. Install the MSG Route & Fleet app for all-day tracking.")}</small></div></div>
    ${!NATIVE ? `<p class="small"><a href="${esc(C.APK_URL)}">${t("Download the MSG Route & Fleet app (Android)")}</a></p>` : ""}
    <div class="kpis small"><div class="kpi"><small>${t("Visited")}</small><b>${ids.filter(id => vs.some(x => x.shopId === id)).length}<span>/${ids.length}</span></b></div>
      <div class="kpi"><small>${t("Sales")}</small><b>${esc(fmtTot(tt, "sale"))}</b></div><div class="kpi"><small>${t("Cash collected")}</small><b>${esc(fmtTot(tt, "col"))}</b></div><div class="kpi"><small>${t("Cartons")}</small><b>${tt.cartons}</b></div></div>
    ${S.all("handovers").some(h => h.driverId === user.id) || vs.some(x => +x.collected) ? cashCard() : ""}
    <div class="btns" style="margin:4px 0 12px"><button class="btn" data-act="findshop">${t("Find a shop")}</button><button class="btn" data-act="newshop">${t("+ New shop here")}</button></div>
    ${(() => { const mineP = S.all("shops").filter(s => s.status === "pending" && s.addedBy === user.id); return mineP.length ? `<h3>${t("New shops you added (waiting approval)")}</h3><ol class="stops">${mineP.map(s => stopItem(s, vs)).join("")}</ol><h3>${t("Today's route")}</h3>` : ""; })()}
    <ol class="stops">${ids.map(id => {
      const s = S.get("shops", id); return s ? stopItem(s, vs) : "";
    }).join("")}</ol>
  </div>`;
}
function stopItem(s, vs) {
  const done = vs.filter(x => x.shopId === s.id);
  return `<li class="${done.length ? "done" : ""}"><div><b>${esc(s.name)}</b><small>${[s.owner, s.phone, t("owes {b}", { b: money(bal(s).USD, "USD") })].filter(Boolean).map(esc).join(" · ")}</small>
    ${done.map(x => `<small class="ok">✓ ${esc(x.time)} ${esc(t(KIND[x.kind] || x.kind))} ${esc(money(x.sale, x.currency))}, ${t("collected")} ${esc(money(x.collected, x.currency))}</small>`).join("")}</div>
    <div class="stop-act">${hasLoc(s) ? `<a class="btn ghost sm" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}" target="_blank" rel="noopener">${t("Directions")}</a>` : ""}
    <button class="btn ${done.length ? "" : "primary"} sm" data-act="checkin" data-id="${esc(s.id)}">${done.length ? t("Add entry") : t("I've arrived")}</button></div></li>`;
}
function findShopForm() {
  if (Track.off()) return VIEWS[view]();
  const zs = (S.get("drivers", user.id) || {}).zones || [];
  const list = S.all("shops").filter(active).filter(s => !zs.length || zs.includes(s.zone)).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  modal(`<h2>${t("Find a shop")}</h2>
    <input id="fq" class="wide" placeholder="${t("Search name, owner or phone")}" autocomplete="off">
    <ul class="list pick" id="fl"></ul>
    <p class="muted small">${t("Check the owner's name and phone before choosing. Choose a shop only when you are standing at it.")}</p>
    <div class="btns"><span></span><button type="button" class="btn ghost" data-act="close">${t("Cancel")}</button></div>`);
  const draw = () => { const q = $("#fq").value.trim().toLowerCase();
    const m = list.filter(s => !q || ((s.name || "") + " " + (s.owner || "") + " " + (s.phone || "")).toLowerCase().includes(q)).slice(0, 40);
    $("#fl").innerHTML = m.map(s => `<li><button class="pickbtn" data-act="checkin" data-id="${esc(s.id)}"><b>${esc(s.name)}</b><small>${[s.owner, s.phone, s.zone].filter(Boolean).map(esc).join(" · ")}${hasLoc(s) ? "" : ` · <span class="offtag">${t("no location")}</span>`}</small></button></li>`).join("") || `<li class="muted">${t("No shops match.")}</li>`; };
  $("#fq").oninput = draw; draw();
}
async function newShopForm() {
  if (Track.off()) return VIEWS[view]();
  modal(`<p>${t("Getting your location…")}</p>`);
  const p = await getPos();
  modal(`<h2>${t("New shop here")}</h2>
    <p class="${p ? "okbox" : "warnbox"}">${p ? t("Your current location will be saved as the shop's location (±{n} m).", { n: Math.round(p.acc || 0) }) : t("Location unavailable. The office will set the location.")}</p>
    <form id="f" class="form">
      <label>${t("Shop name")}<input name="name" required></label>
      <div class="row"><label>${t("Owner")}<input name="owner"></label><label>${t("Phone")}<input name="phone" inputmode="tel"></label></div>
      <label>${t("Notes")}<input name="notes" placeholder="${t("e.g. near the mosque, blue door")}"></label>
      ${photoField()}
      <p class="muted small">${t("The office will check and approve the shop. You can record a visit there straight away.")}</p>
      <div class="btns"><span></span><button type="button" class="btn ghost" data-act="close">${t("Cancel")}</button><button class="btn primary">${t("Save")}</button></div>
    </form>`);
  const getPh = wirePhoto(() => `${t("New shop")} · ${S.today()} ${nowTime()}${p ? ` · ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : ""}`);
  $("#f").onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const ph = getPh(); if (!ph) return toast(t("Take a photo of the shop first."));
    const id = "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    S.upsert("shops", { id, name: f.name.trim(), owner: f.owner.trim(), phone: f.phone.trim(), notes: f.notes.trim(), zone: "", lat: p ? +p.lat.toFixed(6) : null, lng: p ? +p.lng.toFixed(6) : null,
      balance: { USD: 0, SLSH: 0 }, status: "pending", addedBy: user.id, addedAt: Date.now(), photo: true });
    S.savePhoto("shop-" + id, { img: ph.img, driverId: user.id, shopId: id, date: S.today(), at: Date.now(), takenAt: ph.takenAt });
    closeModal(); toast(t("Shop sent to the office for approval")); VIEWS[view]();
  };
}
function approveForm(s) {
  modal(`<h2>${t("Approve shop")}: ${esc(s.name)}</h2><form id="f" class="form">
    <label>${t("Route zone")}<select name="zone">${C.ZONES.map(z => `<option>${esc(z)}</option>`).join("")}</select></label>
    <p class="muted small">${esc([s.owner, s.phone, s.notes].filter(Boolean).join(" · "))}</p>
    ${s.photo ? `<button type="button" class="btn ghost sm" data-act="photo" data-id="shop-${esc(s.id)}" data-title="${esc(s.name)}">${t("View shop photo")}</button>` : ""}
    <div class="btns"><span></span><button type="button" class="btn ghost" data-act="editshop" data-id="${esc(s.id)}">${t("Edit details")}</button><button class="btn primary">${t("Approve")}</button></div></form>`);
  $("#f").onsubmit = e => { e.preventDefault(); S.upsert("shops", { id: s.id, zone: new FormData(e.target).get("zone"), status: "active" }); closeModal(); toast(t("Shop approved")); VIEWS[view](); };
}
/* ---------- PHOTOS ---------- */
const PHOTO_OLD_MIN = 15;
async function shrinkPhoto(file, stamp) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const max = C.PHOTO_MAX_PX || 720, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d"); g.drawImage(img, 0, 0, c.width, c.height);
    if (stamp) { const h = Math.max(12, Math.round(c.width / 40)); g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(0, c.height - h * 1.8, c.width, h * 1.8); g.fillStyle = "#fff"; g.font = h + "px Arial"; g.fillText(stamp, h * .6, c.height - h * .6, c.width - h * 1.2); }
    return c.toDataURL("image/jpeg", 0.6);
  } finally { URL.revokeObjectURL(url); }
}
const photoField = () => `<label class="photo">${t("Photo of the shop (required)")}<input type="file" name="photo" accept="image/*" capture="environment" required></label>
  <img id="pv" class="pv" hidden alt=""><p id="pvOld" class="warnbox small" hidden>${t("This photo is more than {n} minutes old. The office will be notified.", { n: PHOTO_OLD_MIN })}</p>`;
function wirePhoto(stamp) {
  let res = null; const inp = $("#f [name=photo]");
  inp.onchange = async () => { const fl = inp.files[0]; res = null; if (!fl) return;
    try { res = { img: await shrinkPhoto(fl, stamp()), takenAt: fl.lastModified || Date.now() }; $("#pv").src = res.img; $("#pv").hidden = false; $("#pvOld").hidden = Date.now() - res.takenAt < PHOTO_OLD_MIN * 60000; }
    catch (e) { toast(t("Could not read the photo. Please take it again.")); } };
  return () => res;
}
function showPhoto(id, title) {
  modal(`<h2>${esc(title || t("Photo"))}</h2><p class="muted">${t("Loading…")}</p>`);
  S.getPhoto(id).then(ph => modal(`<h2>${esc(title || t("Photo"))}</h2>${ph ? `<img class="pvbig" src="${ph.img}" alt=""><p class="muted small">${t("Taken {t}", { t: new Date(ph.takenAt || ph.at).toLocaleString() })}</p>` : `<p class="muted">${t("No photo found.")}</p>`}
    <div class="btns"><span></span><button class="btn" data-act="close">${t("Close")}</button></div>`));
}
function getPos(maxAge = 30000) {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => res(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: maxAge });
  });
}
// best current position: a fresh tracking fix (last 20 s), else a new reading, else a recent cached one
async function freshPos() { return Track.latest() || await getPos(0) || await getPos(60000); }
async function checkIn(shopId) {
  if (Track.off()) return VIEWS[view]();
  const s = S.get("shops", shopId);
  modal(`<p>${t("Getting your location…")}</p>`);
  const p = await freshPos();
  if (!p) return modal(`<h2>${esc(s.name)}</h2><p class="warnbox">${t("Your location is needed to record a visit, and the phone could not give it. Go outside or near the shop entrance and try again.")}</p>
    <div class="btns"><button class="btn ghost" data-act="close">${t("Cancel")}</button><button class="btn primary" data-act="checkin" data-id="${esc(shopId)}">${t("Try again")}</button></div>`);
  const noLoc = !hasLoc(s), acc = C.LOC_ACCURACY_M || 50, weak = noLoc && p && (p.acc || 0) > acc;
  const setsLoc = noLoc && !!p && !weak;
  if (setsLoc) S.upsert("shops", { id: s.id, lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6), locBy: user.id, locAt: Date.now() });
  const dist = p && !noLoc ? distM(p.lat, p.lng, s.lat, s.lng) : setsLoc ? 0 : null;
  const unplanned = !(((S.routeFor(user.id) || {}).shopIds) || []).includes(shopId);
  const missing = [["owner", "Owner"], ["phone", "Phone"], ["notes", "Landmark / notes"]].filter(([k]) => !String(s[k] || "").trim());
  const firstVisit = !s.lastVisit && !C.CURRENCIES.some(c => Number(bal(s)[c]));
  const far = dist == null || dist > C.VISIT_RADIUS_M;
  if (p) S.setPosition({ driverId: user.id, lat: p.lat, lng: p.lng, acc: Math.round(p.acc || 0), at: Date.now(), source: NATIVE ? "app" : "phone" });
  modal(`<h2>${esc(s.name)}</h2>
    <p class="${far ? "warnbox" : "okbox"}">${setsLoc ? t("This shop had no location yet. Your current location is now saved as the shop's location ✓") : weak ? t("GPS is not accurate enough yet (±{n} m) to save this shop's location. Stand outside at the shop entrance and tap the shop again.", { n: Math.round(p.acc) }) : dist == null ? t("Location unavailable. Turn on location and allow it, or explain below.") : far ? t("You are {d} m from this shop (limit {l} m). The entry will be flagged for the office.", { d: dist, l: C.VISIT_RADIUS_M }) : t("At the shop ✓ ({d} m)", { d: dist })}</p>
    <form id="f" class="form">
      <label>${t("Type")}<select name="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}">${t(l)}</option>`).join("")}</select></label>
      <div class="row"><label>${t("Value of goods")}<input name="sale" type="number" step="any" min="0" value="0" inputmode="decimal"></label>
      <label>${t("Cash collected")}<input name="collected" type="number" step="any" min="0" value="0" inputmode="decimal"></label></div>
      <div class="row"><label>${t("Cartons sold")}<input name="cartons" type="number" min="0" step="1" value="0" inputmode="numeric"></label>
      <label>${t("Currency")}<select name="currency">${C.CURRENCIES.map(c => `<option>${c}</option>`).join("")}</select></label></div>
      ${photoField()}
      ${unplanned ? `<p class="note small">${t("This shop is not on today's route. The visit will be marked as unplanned.")}</p>` : ""}
      ${missing.length ? `<fieldset class="fs"><legend>${t("Missing shop details (fill if you know)")}</legend>${missing.map(([k, l]) => `<label>${t(l)}<input name="m_${k}" ${k === "phone" ? 'inputmode="tel"' : ""}></label>`).join("")}</fieldset>` : ""}
      ${firstVisit ? `<fieldset class="fs"><legend>${t("Money owed from before")}</legend><label>${t("Amount the shop already owed before today (if any)")}<input name="prev" type="number" step="any" min="0" value="0" inputmode="decimal"></label><p class="muted small">${t("Uses the currency above. The office confirms it before it is added to the balance.")}</p></fieldset>` : ""}
      <label>${far ? t("Reason (required)") : t("Note")}<input name="note" ${far ? "required" : ""} placeholder="${far ? t("e.g. shop moved, weak GPS") : t("Optional")}"></label>
      <p class="muted small">${t("Current balance: {b}. New balance = balance + value − cash collected.", { b: esc(balText(s)) })}</p>
      <div class="btns"><span></span><button type="button" class="btn ghost" data-act="close">${t("Cancel")}</button><button class="btn primary">${t("Save visit")}</button></div>
    </form>`);
  const getPh = wirePhoto(() => `${s.name} · ${S.today()} ${nowTime()}${p ? ` · ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : ""}`);
  $("#f").onsubmit = e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const ph = getPh(); if (!ph) return toast(t("Take a photo of the shop first."));
    const photoOld = Date.now() - ph.takenAt > PHOTO_OLD_MIN * 60000;
    const sells = ["sale", "delivery"].includes(f.kind);
    const sale = sells ? +f.sale || 0 : 0, cartons = sells ? Math.max(0, Math.round(+f.cartons || 0)) : 0;
    const info = {}; missing.forEach(([k]) => { const v = (f["m_" + k] || "").trim(); if (v) info[k] = v; });
    if (Object.keys(info).length) S.upsert("shops", { id: shopId, ...info, infoBy: user.id });
    if (firstVisit && +f.prev > 0) S.upsert("shops", { id: shopId, proposedBalance: { amount: +f.prev, currency: f.currency, by: user.id, at: Date.now() } });
    const v = { date: S.today(), time: nowTime(), driverId: user.id, dev: Device.model, devId: Device.id, shopId, lat: p ? p.lat : null, lng: p ? p.lng : null, dist, flagged: far || photoOld, unplanned,
      kind: f.kind, sale, cartons, collected: +f.collected || 0, currency: f.currency, note: f.note.trim(), photo: true, photoOld };
    S.addVisit(v);
    S.savePhoto(v.id, { img: ph.img, driverId: user.id, shopId, date: v.date, at: Date.now(), takenAt: ph.takenAt });
    closeModal(); toast(t("Visit saved")); VIEWS[view]();
  };
}

/* ---------- ACTIONS ---------- */
const VIEWS = { staff: staffView, map: mapView, today: todayView, shops: shopsView, routes: routesView, team: teamView, visits: visitsView, reports: reportsView, settings: settingsView, history: historyView, myroute: myRouteView };
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id;
  if (user && user.role === "viewer" && !VIEWER_OK.includes(a)) { e.preventDefault(); return; }
  e.preventDefault();
  switch (a) {
    case "lang": T.set(T.lang === "so" ? "en" : "so"); if (user) start(); else renderLogin(); break;
    case "close": closeModal(); break;
    case "addshop": shopForm(); break;
    case "editshop": shopForm(S.get("shops", id)); break;
    case "delshop": closeModal(); confirmBox(t("Delete this shop? Its past visits stay in the records."), () => { S.remove("shops", id); toast(t("Shop deleted")); }); break;
    case "pickmap": addMode = true; location.hash = "map"; if (view === "map") mapView(); break;
    case "addmode": addMode = !addMode; mapView(); break;
    case "focus": map && map.setView([+b.dataset.lat, +b.dataset.lng], 16); break;
    case "here": { const p = await getPos(); if (!p) return toast(t("Location unavailable")); const f = $("#f"); f.lat.value = p.lat.toFixed(6); f.lng.value = p.lng.toFixed(6); toast(t("Location set (±{n} m)", { n: Math.round(p.acc) })); break; }
    case "adddrv": driverForm(); break;
    case "editdrv": driverForm(S.get("drivers", id)); break;
    case "deldrv": closeModal(); confirmBox(t("Delete this driver?"), () => S.remove("drivers", id)); break;
    case "addveh": vehicleForm(); break;
    case "editveh": vehicleForm(S.get("vehicles", id)); break;
    case "delveh": closeModal(); confirmBox(t("Delete this vehicle?"), () => S.remove("vehicles", id)); break;
    case "zoneall": { const ids = S.all("shops").filter(active).filter(s => s.zone === b.dataset.z).map(s => s.id); saveRoute(b.dataset.d, r => { const all = ids.every(x => r.shopIds.includes(x)); r.shopIds = all ? r.shopIds.filter(x => !ids.includes(x)) : [...new Set([...r.shopIds, ...ids])]; }); break; }
    case "copyroutes": { const prev = new Date(date); prev.setDate(prev.getDate() - 1); const pd = prev.toISOString().slice(0, 10);
      const rs = S.all("routes").filter(r => r.date === pd); if (!rs.length) return toast(t("No routes on {d}", { d: pd }));
      rs.forEach(r => { if (!S.routeFor(r.driverId, date)) S.upsert("routes", { date, driverId: r.driverId, vehicleId: r.vehicleId, shopIds: [...(r.shopIds || [])] }); }); toast(t("Routes copied from {d}", { d: pd })); break; }
    case "csv": exportCSV(); break;
    case "backup": download("msg-route-backup-" + S.today() + ".json", S.exportJSON(), "application/json"); break;
    case "clear": confirmBox(t("Remove all sample shops, drivers, vehicles and visits?"), () => { S.clearSample(); toast(t("Data cleared")); }); break;
    case "reset": confirmBox(t("Replace all current data with the sample data?"), () => { S.resetDemo(); toast(t("Sample data loaded")); }); break;
    case "checkin": checkIn(id); break;
    case "newshop": newShopForm(); break;
    case "findshop": findShopForm(); break;
    case "photo": showPhoto(id, b.dataset.title); break;
    case "printrep": printReport(); break;
    case "rprev": stepReport(-1); break;
    case "rnext": stepReport(1); break;
    case "addcash": cashForm(); break;
    case "histload": HIST = null; loadHistory(200); historyView(); break;
    case "histmore": loadHistory(histN + 200); break;
    case "delcash": if (confirm(t("Delete this cash entry?"))) { S.remove("handovers", id); VIEWS[view](); } break;
    case "pbok": { const s = S.get("shops", id), pb = s.proposedBalance, b = { ...bal(s) }; b[pb.currency] = (Number(b[pb.currency]) || 0) + Number(pb.amount); S.upsert("shops", { id, balance: b, proposedBalance: null }); toast(t("Balance confirmed")); break; }
    case "pbno": S.upsert("shops", { id, proposedBalance: null }); toast(t("Balance rejected")); break;
    case "approve": approveForm(S.get("shops", id)); break;
    case "reject": confirmBox(t("Reject this shop? It will be removed from the list."), () => { S.upsert("shops", { id, status: "rejected" }); toast(t("Shop rejected")); }); break;
    case "addstaff": staffForm(); break;
    case "staffremove": confirmBox(t("Remove this person's access to the system?"), () => S.removeUserAccess(id).then(() => toast(t("Access removed")))); break;
    case "fixloc": await Track.restart(); break;
    case "locretry": await Track.restart(); break;
    case "rpshow": rpLoad(); break;
    case "fixvisit": fixVisitForm(S.get("visits", id), false); break;
    case "voidvisit": fixVisitForm(S.get("visits", id), true); break;
    case "hok": S.confirmHandover(id, { confirmed: true, confirmedAt: Date.now() }).then(() => toast(t("Thank you – confirmed"))); break;
    case "hno": disputeForm(S.get("handovers", id)); break;
    case "savepdf": printReport(true); break;
    case "rpclear": rpStop(); RP.pts = null; RP.idx = 0; drawMapLayers(); rpPanel(); break;
    case "rpplay": if (RP.play) rpStop(); else if (RP.pts && RP.pts.length) { if (RP.idx >= RP.pts.length - 1) rpMove(0);
      RP.play = setInterval(() => { if (!RP.pts || RP.idx >= RP.pts.length - 1) return rpStop(); rpMove(RP.idx + 1); }, 350); const b = $('[data-act="rpplay"]'); if (b) b.textContent = "❚❚"; } break;
    case "devask": try { await S.device.request(Device); toast(t("Request sent to the office")); } catch (e) { toast(e.message); } break;
    case "devretry": devCheck(); break;
    case "devok": confirmBox(t("Approve this phone? The driver's old phone will stop working."), () => S.device.approve(id).then(() => toast(t("Phone approved")))); break;
    case "devno": confirmBox(t("Reject this phone?"), () => S.device.reject(id).then(() => toast(t("Phone rejected")))); break;
    case "locsettings": await Track.fix(); break;
  }
});
document.addEventListener("change", e => { const r = e.target.closest(".rolesel"); if (r) S.setUserRole(r.dataset.id, r.value).then(() => toast(t("Role updated")));
  const c = e.target.closest(".repchk"); if (c) S.setUserReport(c.dataset.id, c.checked).then(() => toast(c.checked ? t("Will receive the daily report") : t("Daily report stopped"))); });
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });

/* ---------- BOOT ---------- */
renderLogin();
S.onAuth((p, err) => {
  if (p && (p.role === "admin" || S.mode === "cloud" || S.get("drivers", p.driverId))) setUser(p);
  else showLogin(err && err.message);
});
}
