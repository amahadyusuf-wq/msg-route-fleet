// MSG Route & Fleet — application
{
const C = window.MSG_CONFIG, S = window.Store;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n, cur) => (cur === "SLSH" ? "SLSH " + Math.round(n).toLocaleString() : "$" + (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 }));
const sumBy = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const nowTime = () => new Date().toTimeString().slice(0, 5);
function distM(a, b, c, d) { const R = 6371000, r = x => x * Math.PI / 180; const x = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(x))); }
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : Math.round(m / 60) + " h ago"; };
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2600); }
function modal(html) { $("#modalBody").innerHTML = html; $("#modal").hidden = false; const f = $("#modalBody input,#modalBody select"); f && f.focus(); }
const closeModal = () => { $("#modal").hidden = true; };
const opts = (list, sel, val = x => x.id, lab = x => x.name) => list.map(x => `<option value="${esc(val(x))}" ${val(x) === sel ? "selected" : ""}>${esc(lab(x))}</option>`).join("");

let fresh = false, user = null, view = null, date = S.today(), map = null, addMode = false, watchId = null;

/* ---------- LOGIN ---------- */
function renderLogin() {
  $("#demoLogin").hidden = S.mode !== "demo"; $("#cloudLogin").hidden = S.mode === "demo";
  if (S.mode === "demo") $("#loginAs").innerHTML = `<option value="admin">Office admin</option>` +
    S.all("drivers").map(d => `<option value="${esc(d.id)}">Driver: ${esc(d.name)}</option>`).join("");
}
function showLogin(err) {
  user = null; stopSharing(); $("#app").hidden = true; $("#login").hidden = false; renderLogin();
  const el = $("#loginErr"); if (el) { el.hidden = !err; el.textContent = err || ""; }
}
function setUser(p) {
  user = p.role === "admin" ? { role: "admin", name: p.name || "Office admin" } : { role: "driver", id: p.driverId, name: p.name || "Driver" };
  if (S.mode === "demo") try { sessionStorage.setItem("msg-user", JSON.stringify(p)); } catch (e) {}
  start();
}
$("#loginBtn").onclick = () => { fresh = true; S.signIn($("#loginAs").value).then(setUser); };
$("#cloudLogin").onsubmit = async e => {
  e.preventDefault(); const btn = e.target.querySelector("button"); btn.disabled = true; $("#loginErr").hidden = true;
  try { fresh = true; await S.signIn($("#loginId").value.trim(), $("#loginPw").value); }
  catch (err) { $("#loginErr").hidden = false; $("#loginErr").textContent = /password|credential|user/i.test(err.code || err.message) ? "Wrong phone/email or password." : (err.message || "Sign-in failed"); }
  btn.disabled = false;
};
$("#logout").onclick = async () => { try { sessionStorage.removeItem("msg-user"); } catch (e) {} await S.signOut(); showLogin(); };

const NAV = {
  admin: [["map", "Live map"], ["today", "Today"], ["shops", "Shops"], ["routes", "Routes"], ["team", "Drivers & vehicles"], ["visits", "Visits"], ["reports", "Reports"], ["settings", "Settings"]],
  driver: [["myroute", "My route"], ["map", "Map"]]
};
function start() {
  $("#login").hidden = true; $("#app").hidden = false;
  $("#whoName").textContent = user.name;
  $("#nav").innerHTML = NAV[user.role].map(([k, l]) => `<a href="#${k}" data-v="${k}">${l}</a>`).join("");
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
S.onChange(() => { if (user && view !== "map" && $("#modal").hidden) VIEWS[view](); else if (user && view === "map") drawMapLayers(); });

/* ---------- SHARED DATA HELPERS ---------- */
const visitsOn = d => S.all("visits").filter(v => v.date === d);
function shopStatus(shop, d = S.today()) {
  const planned = S.all("routes").some(r => r.date === d && r.shopIds.includes(shop.id));
  const visited = visitsOn(d).some(v => v.shopId === shop.id);
  return visited ? "done" : planned ? "planned" : "none";
}
function totals(vs) {
  const o = {};
  C.CURRENCIES.forEach(c => { const x = vs.filter(v => v.currency === c); o[c] = { sale: sumBy(x, v => v.sale), col: sumBy(x, v => v.collected) }; });
  return o;
}
const fmtTot = (t, k) => C.CURRENCIES.filter(c => t[c][k]).map(c => money(t[c][k], c)).join(" + ") || money(0, "USD");
const balTotal = () => C.CURRENCIES.map(c => ({ c, v: sumBy(S.all("shops"), s => s.balance[c]) })).filter(x => x.v).map(x => money(x.v, x.c)).join(" + ") || "$0";

/* ---------- MAP ---------- */
let layers = null;
function mapView() {
  const isAdmin = user.role === "admin";
  $("#main").innerHTML = `
  <div class="mapwrap">
    <div id="map"></div>
    <aside class="side">
      ${isAdmin ? `<button class="btn primary wide" data-act="addmode">${addMode ? "Click the map to place the shop…" : "+ Add shop on map"}</button>` : ""}
      <h3>Drivers</h3><div id="drvList"></div>
      <h3>Legend</h3>
      <div class="legend"><span class="dot done"></span>Visited today<span class="dot planned"></span>Planned, not yet visited<span class="dot none"></span>Not on today's routes<span class="dot drv"></span>Driver position</div>
      <p class="muted small">Live positions come from the driver's phone while "Share location" is on. With the Traccar server (Stage 3) they update continuously in the background.</p>
    </aside>
  </div>`;
  map = L.map("map", { zoomControl: true }).setView(C.CITY_CENTER, 14);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map);
  layers = L.layerGroup().addTo(map);
  map.on("click", e => { if (addMode && isAdmin) { addMode = false; shopForm({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }); mapView(); } });
  drawMapLayers();
  const pts = S.all("shops").map(s => [s.lat, s.lng]);
  if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
}
function drawMapLayers() {
  if (!map || !layers) return;
  layers.clearLayers();
  const shops = user.role === "driver" ? (S.routeFor(user.id)?.shopIds || []).map(id => S.get("shops", id)).filter(Boolean) : S.all("shops");
  shops.forEach(s => {
    const st = shopStatus(s), owes = (s.balance.USD || 0) > 0 || (s.balance.SLSH || 0) > 0;
    L.circle([s.lat, s.lng], { radius: C.VISIT_RADIUS_M, color: "#e31e24", weight: 1, opacity: .3, fillOpacity: .05 }).addTo(layers);
    L.circleMarker([s.lat, s.lng], { radius: 9, weight: owes ? 3 : 1.5, color: owes ? "#b3261e" : "#fff", fillColor: { done: "#1d7a4f", planned: "#d99a00", none: "#8a99a8" }[st], fillOpacity: 1 })
      .bindPopup(`<b>${esc(s.name)}</b><br>${esc(s.owner)} · ${esc(s.phone)}<br>${esc(s.zone)}<br>Balance: ${esc(money(s.balance.USD, "USD"))}${s.balance.SLSH ? " + " + esc(money(s.balance.SLSH, "SLSH")) : ""}`)
      .addTo(layers);
  });
  const pos = S.all("positions").filter(p => user.role === "admin" || p.driverId === user.id);
  pos.forEach(p => {
    const d = S.get("drivers", p.driverId); if (!d) return;
    const v = S.get("vehicles", d.vehicleId);
    L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "drvpin", html: `<span>${esc(d.name.split(" ")[0])}</span>`, iconSize: null }) })
      .bindPopup(`<b>${esc(d.name)}</b><br>${v ? esc(v.plate) : "No vehicle"}<br>Updated ${esc(ago(p.at))}`).addTo(layers);
  });
  const list = $("#drvList");
  if (list) list.innerHTML = S.all("drivers").filter(d => user.role === "admin" || d.id === user.id).map(d => {
    const p = S.all("positions").find(x => x.driverId === d.id), r = S.routeFor(d.id);
    const done = r ? r.shopIds.filter(id => visitsOn(S.today()).some(v => v.shopId === id && v.driverId === d.id)).length : 0;
    return `<div class="drv"><b>${esc(d.name)}</b><small>${r ? `${done}/${r.shopIds.length} shops` : "No route today"} · ${p ? esc(ago(p.at)) : "no position"}</small>
      ${p ? `<button class="btn ghost sm" data-act="focus" data-lat="${p.lat}" data-lng="${p.lng}">Show</button>` : ""}</div>`;
  }).join("") || `<p class="muted small">No drivers yet.</p>`;
}

/* ---------- TODAY (ADMIN DASHBOARD) ---------- */
function todayView() {
  const vs = visitsOn(S.today()), routes = S.all("routes").filter(r => r.date === S.today());
  const planned = routes.reduce((a, r) => a + r.shopIds.length, 0);
  const done = routes.reduce((a, r) => a + r.shopIds.filter(id => vs.some(v => v.shopId === id)).length, 0);
  const t = totals(vs), flagged = vs.filter(v => v.flagged);
  const missed = routes.flatMap(r => r.shopIds.filter(id => !vs.some(v => v.shopId === id)).map(id => ({ s: S.get("shops", id), d: S.get("drivers", r.driverId) }))).filter(x => x.s);
  $("#main").innerHTML = `
  <div class="page">
    <h1>Today, ${new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</h1>
    ${S.isSample() ? `<p class="note">Showing sample data. Replace it in Settings when you're ready to load MSG's real shops.</p>` : ""}
    <div class="kpis">
      <div class="kpi"><small>Shop visits</small><b>${done}<span>/${planned}</span></b><div class="bar"><i style="width:${planned ? Math.round(done / planned * 100) : 0}%"></i></div></div>
      <div class="kpi"><small>Sales today</small><b>${esc(fmtTot(t, "sale"))}</b></div>
      <div class="kpi"><small>Cash collected</small><b>${esc(fmtTot(t, "col"))}</b></div>
      <div class="kpi"><small>Owed by all shops</small><b>${esc(balTotal())}</b></div>
    </div>
    <h2>Drivers</h2>
    <table class="tbl stack"><thead><tr><th>Driver</th><th>Vehicle</th><th>Progress</th><th class="num">Sales</th><th class="num">Collected</th><th>Last seen</th></tr></thead><tbody>
    ${S.all("drivers").map(d => {
      const r = routes.find(x => x.driverId === d.id), dv = vs.filter(v => v.driverId === d.id), tt = totals(dv), p = S.all("positions").find(x => x.driverId === d.id);
      const v = S.get("vehicles", r?.vehicleId || d.vehicleId);
      return `<tr><td><b>${esc(d.name)}</b></td><td>${v ? esc(v.plate) : "—"}</td><td>${r ? `${r.shopIds.filter(id => dv.some(x => x.shopId === id)).length} of ${r.shopIds.length}` : "No route"}</td>
      <td class="num">${esc(fmtTot(tt, "sale"))}</td><td class="num">${esc(fmtTot(tt, "col"))}</td><td>${p ? esc(ago(p.at)) : "—"}</td></tr>`;
    }).join("")}</tbody></table>
    <div class="two">
      <div><h2>Not yet visited <span class="count">${missed.length}</span></h2>
        ${missed.length ? `<ul class="list">${missed.map(x => `<li><b>${esc(x.s.name)}</b><small>${esc(x.s.zone)} · ${x.d ? esc(x.d.name) : ""}</small></li>`).join("")}</ul>` : `<p class="muted">All planned shops visited.</p>`}</div>
      <div><h2>Flagged entries <span class="count warn">${flagged.length}</span></h2>
        ${flagged.length ? `<ul class="list">${flagged.map(v => `<li><b>${esc(S.get("shops", v.shopId)?.name)}</b><small>${esc(S.get("drivers", v.driverId)?.name)} · ${v.dist} m from shop · ${esc(v.note)}</small></li>`).join("")}</ul>` : `<p class="muted">No entries made away from the shop.</p>`}</div>
    </div>
  </div>`;
}

/* ---------- SHOPS ---------- */
let shopQ = "", shopZ = "";
function shopsView() {
  const list = S.all("shops").filter(s => (!shopZ || s.zone === shopZ) && (!shopQ || (s.name + s.owner + s.phone).toLowerCase().includes(shopQ.toLowerCase())));
  $("#main").innerHTML = `
  <div class="page">
    <div class="head"><h1>Shops <span class="count">${S.all("shops").length}</span></h1>
      <div class="actions"><button class="btn" data-act="pickmap">Add on map</button><button class="btn primary" data-act="addshop">+ Add shop</button></div></div>
    <div class="filters"><input id="shopQ" placeholder="Search name, owner or phone" value="${esc(shopQ)}">
      <select id="shopZ"><option value="">All zones</option>${C.ZONES.map(z => `<option ${z === shopZ ? "selected" : ""}>${esc(z)}</option>`).join("")}</select></div>
    <table class="tbl stack"><thead><tr><th>Shop</th><th>Owner</th><th>Phone</th><th>Zone</th><th class="num">Balance owed</th><th>Last visit</th><th></th></tr></thead><tbody>
    ${list.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.owner)}</td><td>${esc(s.phone)}</td><td>${esc(s.zone)}</td>
      <td class="num ${(s.balance.USD > 0 || s.balance.SLSH > 0) ? "owe" : ""}">${esc(money(s.balance.USD, "USD"))}${s.balance.SLSH ? "<br>" + esc(money(s.balance.SLSH, "SLSH")) : ""}</td>
      <td>${esc(s.lastVisit || "—")}</td><td class="row-act"><button class="btn ghost sm" data-act="editshop" data-id="${esc(s.id)}">Edit</button></td></tr>`).join("") || `<tr><td colspan="7" class="muted">No shops match.</td></tr>`}
    </tbody></table>
  </div>`;
  $("#shopQ").oninput = e => { shopQ = e.target.value; const p = e.target.selectionStart; shopsView(); const i = $("#shopQ"); i.focus(); i.setSelectionRange(p, p); };
  $("#shopZ").onchange = e => { shopZ = e.target.value; shopsView(); };
}
function shopForm(s = {}) {
  const isNew = !s.id;
  modal(`<h2>${isNew ? "New shop" : "Edit shop"}</h2>
  <form id="f" class="form">
    <label>Shop name<input name="name" required value="${esc(s.name)}"></label>
    <div class="row"><label>Owner<input name="owner" value="${esc(s.owner)}"></label><label>Phone<input name="phone" inputmode="tel" value="${esc(s.phone)}"></label></div>
    <label>Route zone<select name="zone">${C.ZONES.map(z => `<option ${z === s.zone ? "selected" : ""}>${esc(z)}</option>`).join("")}</select></label>
    <div class="row"><label>Latitude<input name="lat" type="number" step="any" required value="${esc(s.lat)}"></label><label>Longitude<input name="lng" type="number" step="any" required value="${esc(s.lng)}"></label></div>
    <p class="muted small">Tip: use "Add on map" to place the pin by clicking, or stand at the shop and press "Use my location".</p>
    <button type="button" class="btn ghost sm" data-act="here">Use my location</button>
    <div class="row"><label>Opening balance USD<input name="bUSD" type="number" step="any" value="${esc(s.balance?.USD ?? 0)}"></label><label>Opening balance SLSH<input name="bSLSH" type="number" step="any" value="${esc(s.balance?.SLSH ?? 0)}"></label></div>
    <label>Notes<input name="notes" value="${esc(s.notes)}"></label>
    <div class="btns">${!isNew ? `<button type="button" class="btn danger" data-act="delshop" data-id="${esc(s.id)}">Delete</button>` : ""}<span></span>
      <button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn primary">Save</button></div>
  </form>`);
  $("#f").onsubmit = e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    S.upsert("shops", { id: s.id, name: f.name.trim(), owner: f.owner.trim(), phone: f.phone.trim(), zone: f.zone, lat: +f.lat, lng: +f.lng, notes: f.notes, balance: { USD: +f.bUSD || 0, SLSH: +f.bSLSH || 0 }, lastVisit: s.lastVisit });
    closeModal(); toast("Shop saved"); VIEWS[view]();
  };
}

/* ---------- ROUTES ---------- */
function routesView() {
  const drivers = S.all("drivers").filter(d => d.active !== false);
  $("#main").innerHTML = `
  <div class="page">
    <div class="head"><h1>Daily routes</h1><div class="actions"><input type="date" id="rDate" value="${esc(date)}"><button class="btn" data-act="copyroutes">Copy from previous day</button></div></div>
    <p class="muted">Assign each driver a vehicle and the shops to visit. Tick a whole zone at once, or single shops.</p>
    <div class="cards">${drivers.map(d => {
      const r = S.routeFor(d.id, date) || { shopIds: [], vehicleId: d.vehicleId };
      return `<div class="card"><div class="card-h"><b>${esc(d.name)}</b>
        <select data-veh="${esc(d.id)}"><option value="">No vehicle</option>${opts(S.all("vehicles"), r.vehicleId, x => x.id, x => x.plate + " · " + x.type)}</select></div>
        ${C.ZONES.map(z => { const zs = S.all("shops").filter(s => s.zone === z); if (!zs.length) return "";
          return `<details ${zs.some(s => r.shopIds.includes(s.id)) ? "open" : ""}><summary>${esc(z)} <small>${zs.filter(s => r.shopIds.includes(s.id)).length}/${zs.length}</small>
            <button class="btn ghost sm" data-act="zoneall" data-d="${esc(d.id)}" data-z="${esc(z)}">All</button></summary>
            ${zs.map(s => `<label class="chk"><input type="checkbox" data-d="${esc(d.id)}" data-s="${esc(s.id)}" ${r.shopIds.includes(s.id) ? "checked" : ""}>${esc(s.name)}</label>`).join("")}</details>`;
        }).join("")}
        <small class="muted">${r.shopIds.length} shops on this route</small></div>`;
    }).join("") || `<p class="muted">Add drivers first under Drivers &amp; vehicles.</p>`}</div>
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
  r.shopIds = [...r.shopIds]; fn(r); S.upsert("routes", r);
}

/* ---------- TEAM ---------- */
function teamView() {
  $("#main").innerHTML = `
  <div class="page">
    <div class="head"><h1>Drivers</h1><button class="btn primary" data-act="adddrv">+ Add driver</button></div>
    <table class="tbl stack"><thead><tr><th>Name</th><th>Phone</th><th>Usual vehicle</th><th>Status</th><th></th></tr></thead><tbody>
    ${S.all("drivers").map(d => `<tr><td><b>${esc(d.name)}</b></td><td>${esc(d.phone)}</td><td>${esc(S.get("vehicles", d.vehicleId)?.plate || "—")}</td><td>${d.active === false ? "Inactive" : "Active"}</td>
      <td class="row-act"><button class="btn ghost sm" data-act="editdrv" data-id="${esc(d.id)}">Edit</button></td></tr>`).join("")}</tbody></table>
    <div class="head"><h1>Vehicles</h1><button class="btn primary" data-act="addveh">+ Add vehicle</button></div>
    <table class="tbl stack"><thead><tr><th>Plate</th><th>Type</th><th>GPS tracker ID</th><th></th></tr></thead><tbody>
    ${S.all("vehicles").map(v => `<tr><td><b>${esc(v.plate)}</b></td><td>${esc(v.type)}</td><td>${esc(v.trackerId || "Not fitted")}</td>
      <td class="row-act"><button class="btn ghost sm" data-act="editveh" data-id="${esc(v.id)}">Edit</button></td></tr>`).join("")}</tbody></table>
  </div>`;
}
function driverForm(d = {}) {
  modal(`<h2>${d.id ? "Edit driver" : "New driver"}</h2><form id="f" class="form">
    <label>Full name<input name="name" required value="${esc(d.name)}"></label>
    <label>Phone<input name="phone" inputmode="tel" value="${esc(d.phone)}"></label>
    <label>Usual vehicle<select name="vehicleId"><option value="">None</option>${opts(S.all("vehicles"), d.vehicleId, x => x.id, x => x.plate)}</select></label>
    <label>Status<select name="active"><option value="1">Active</option><option value="0" ${d.active === false ? "selected" : ""}>Inactive</option></select></label>
    ${S.mode === "cloud" ? `<fieldset class="fs"><legend>App login ${d.login ? "· " + esc(d.login) : ""}</legend>
      ${d.login ? `<p class="muted small">This driver already has a login. To reset the password use Firebase console → Authentication.</p>` :
      `<p class="muted small">Optional: create the driver's login now. He signs in with this phone number and password.</p>
      <div class="row"><label>Login phone<input name="loginPhone" inputmode="tel" value="${esc(d.phone)}"></label><label>Password (min 6)<input name="loginPw" minlength="6"></label></div>`}</fieldset>` : ""}
    <div class="btns">${d.id ? `<button type="button" class="btn danger" data-act="deldrv" data-id="${esc(d.id)}">Delete</button>` : ""}<span></span>
    <button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn primary">Save</button></div></form>`);
  $("#f").onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const saved = await S.upsert("drivers", { id: d.id, name: f.name.trim(), phone: f.phone.trim(), vehicleId: f.vehicleId, active: f.active === "1" });
    if (f.loginPw) {
      try { const login = await S.createDriverLogin(f.loginPhone || f.phone, f.loginPw, saved.id, saved.name); await S.upsert("drivers", { id: saved.id, login }); toast("Driver and login saved"); }
      catch (err) { toast("Driver saved, but login failed: " + (err.message || err)); }
    } else toast("Driver saved");
    closeModal(); VIEWS[view](); };
}
function vehicleForm(v = {}) {
  modal(`<h2>${v.id ? "Edit vehicle" : "New vehicle"}</h2><form id="f" class="form">
    <label>Plate number<input name="plate" required value="${esc(v.plate)}"></label>
    <label>Type / model<input name="type" value="${esc(v.type)}"></label>
    <label>GPS tracker ID (IMEI, from Stage 4)<input name="trackerId" value="${esc(v.trackerId)}"></label>
    <div class="btns">${v.id ? `<button type="button" class="btn danger" data-act="delveh" data-id="${esc(v.id)}">Delete</button>` : ""}<span></span>
    <button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn primary">Save</button></div></form>`);
  $("#f").onsubmit = e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    S.upsert("vehicles", { id: v.id, plate: f.plate.trim(), type: f.type.trim(), trackerId: f.trackerId.trim() }); closeModal(); toast("Vehicle saved"); VIEWS[view](); };
}

/* ---------- VISITS ---------- */
function visitsView() {
  const vs = visitsOn(date).sort((a, b) => b.time.localeCompare(a.time));
  $("#main").innerHTML = `
  <div class="page">
    <div class="head"><h1>Visits</h1><div class="actions"><input type="date" id="vDate" value="${esc(date)}"><button class="btn" data-act="csv">Export CSV</button></div></div>
    <table class="tbl stack"><thead><tr><th>Time</th><th>Shop</th><th>Driver</th><th>Type</th><th class="num">Sale</th><th class="num">Collected</th><th>Distance</th><th>Note</th></tr></thead><tbody>
    ${vs.map(v => `<tr class="${v.flagged ? "flag" : ""}"><td>${esc(v.time)}</td><td><b>${esc(S.get("shops", v.shopId)?.name || "?")}</b></td><td>${esc(S.get("drivers", v.driverId)?.name || "?")}</td>
      <td>${esc(v.kind)}</td><td class="num">${esc(money(v.sale, v.currency))}</td><td class="num">${esc(money(v.collected, v.currency))}</td>
      <td>${v.dist == null ? "—" : esc(v.dist + " m")}${v.flagged ? " ⚑" : ""}</td><td>${esc(v.note)}</td></tr>`).join("") || `<tr><td colspan="8" class="muted">No visits on this day.</td></tr>`}
    </tbody></table>
  </div>`;
  $("#vDate").onchange = e => { date = e.target.value; visitsView(); };
}
function exportCSV() {
  const rows = [["date", "time", "shop", "zone", "driver", "type", "currency", "sale", "collected", "distance_m", "flagged", "note"]];
  S.all("visits").forEach(v => { const s = S.get("shops", v.shopId) || {}; rows.push([v.date, v.time, s.name, s.zone, S.get("drivers", v.driverId)?.name, v.kind, v.currency, v.sale, v.collected, v.dist, v.flagged ? "yes" : "", v.note]); });
  const csv = rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "msg-visits.csv"; a.click();
}

/* ---------- REPORTS ---------- */
function reportsView() {
  const from = reportsView.from || S.today(), to = reportsView.to || S.today();
  const vs = S.all("visits").filter(v => v.date >= from && v.date <= to);
  const byDriver = S.all("drivers").map(d => ({ d, t: totals(vs.filter(v => v.driverId === d.id)), n: vs.filter(v => v.driverId === d.id).length }));
  const byZone = C.ZONES.map(z => ({ z, t: totals(vs.filter(v => S.get("shops", v.shopId)?.zone === z)) }));
  const owing = S.all("shops").filter(s => s.balance.USD > 0 || s.balance.SLSH > 0).sort((a, b) => b.balance.USD - a.balance.USD);
  const maxUSD = Math.max(1, ...byDriver.map(x => x.t.USD.sale));
  $("#main").innerHTML = `
  <div class="page">
    <div class="head"><h1>Reports</h1><div class="actions"><label class="inl">From <input type="date" id="rf" value="${from}"></label><label class="inl">To <input type="date" id="rt" value="${to}"></label></div></div>
    <h2>Sales by driver (USD)</h2>
    <div class="bars">${byDriver.map(x => `<div class="b"><span>${esc(x.d.name)}</span><div><i style="width:${Math.round(x.t.USD.sale / maxUSD * 100)}%"></i></div><b>${esc(money(x.t.USD.sale, "USD"))}</b><small>${x.n} visits · collected ${esc(money(x.t.USD.col, "USD"))}</small></div>`).join("")}</div>
    <div class="two">
      <div><h2>By zone</h2><table class="tbl"><thead><tr><th>Zone</th><th class="num">Sales</th><th class="num">Collected</th></tr></thead><tbody>
        ${byZone.map(x => `<tr><td>${esc(x.z)}</td><td class="num">${esc(fmtTot(x.t, "sale"))}</td><td class="num">${esc(fmtTot(x.t, "col"))}</td></tr>`).join("")}</tbody></table></div>
      <div><h2>Shops that owe money <span class="count">${owing.length}</span></h2><table class="tbl"><thead><tr><th>Shop</th><th class="num">Owed</th></tr></thead><tbody>
        ${owing.map(s => `<tr><td>${esc(s.name)}<br><small class="muted">${esc(s.phone)}</small></td><td class="num owe">${esc(money(s.balance.USD, "USD"))}${s.balance.SLSH ? "<br>" + esc(money(s.balance.SLSH, "SLSH")) : ""}</td></tr>`).join("") || `<tr><td colspan="2" class="muted">No outstanding balances.</td></tr>`}</tbody></table></div>
    </div>
  </div>`;
  $("#rf").onchange = e => { reportsView.from = e.target.value; reportsView(); };
  $("#rt").onchange = e => { reportsView.to = e.target.value; reportsView(); };
}

/* ---------- SETTINGS ---------- */
function settingsView() {
  $("#main").innerHTML = `
  <div class="page narrow">
    <h1>Settings</h1>
    <div class="card"><b>Mode: ${S.mode === "demo" ? "Demo (this browser only)" : "Cloud: shared live database"}</b>
      <p class="muted">In demo mode each phone or computer keeps its own copy of the data. Connecting Firebase makes the office and all drivers share one live database with secure logins.</p></div>
    <div class="card"><b>Live tracking (Traccar)</b><p class="muted">${C.TRACCAR_URL ? "Server: " + esc(C.TRACCAR_URL) : "Not connected yet. Planned for Stage 3: drivers' phones (Traccar Client) and vehicle trackers will report positions here continuously."}</p></div>
    <div class="card"><b>Backup</b><p class="muted">Download all data as a file, or restore from a backup.</p>
      <div class="btns"><button class="btn" data-act="backup">Download backup</button><label class="btn">Restore…<input type="file" id="restore" accept=".json" hidden></label></div></div>
    ${S.mode === "demo" ? `<div class="card"><b>Sample data</b><p class="muted">${S.isSample() ? "The app is showing sample shops, drivers and vehicles." : "Sample data has been cleared."}</p>
      <div class="btns"><button class="btn danger" data-act="clear">Start with empty data</button><button class="btn" data-act="reset">Reload sample data</button></div></div>` :
    `<div class="card"><b>Move demo data to the cloud</b><p class="muted">Download a backup from the demo version, then use Restore here to upload all shops, drivers, vehicles and routes.</p></div>`}
  </div>`;
  $("#restore").onchange = e => { const f = e.target.files[0]; if (!f) return; f.text().then(async t => { try { await S.importJSON(t); toast("Backup restored"); } catch (err) { toast(err.message); } }); };
}
function confirmBox(msg, onYes) {
  modal(`<h2>Are you sure?</h2><p>${esc(msg)}</p><div class="btns"><span></span><button class="btn ghost" data-act="close">Cancel</button><button class="btn danger" id="yes">Yes, continue</button></div>`);
  $("#yes").onclick = () => { closeModal(); onYes(); };
}

/* ---------- DRIVER: MY ROUTE ---------- */
function myRouteView() {
  const r = S.routeFor(user.id), vs = visitsOn(S.today()).filter(v => v.driverId === user.id);
  const v = S.get("vehicles", r?.vehicleId || (S.get("drivers", user.id) || {}).vehicleId), t = totals(vs);
  $("#main").innerHTML = `
  <div class="page narrow">
    <h1>My route today</h1>
    <p class="muted">${v ? "Vehicle " + esc(v.plate) + " · " : ""}${r ? r.shopIds.length + " shops" : "No route assigned yet — contact the office."}</p>
    <div class="share ${watchId != null ? "on" : ""}"><div><b>${watchId != null ? "Sharing location" : "Location sharing is off"}</b><small>Works while this page is open. For all-day tracking the office will set up the Traccar app.</small></div>
      <button class="btn ${watchId != null ? "" : "primary"}" data-act="share">${watchId != null ? "Stop" : "Start"}</button></div>
    <div class="kpis small"><div class="kpi"><small>Visited</small><b>${r ? r.shopIds.filter(id => vs.some(x => x.shopId === id)).length : 0}<span>/${r ? r.shopIds.length : 0}</span></b></div>
      <div class="kpi"><small>Sales</small><b>${esc(fmtTot(t, "sale"))}</b></div><div class="kpi"><small>Cash collected</small><b>${esc(fmtTot(t, "col"))}</b></div></div>
    <ol class="stops">${(r?.shopIds || []).map(id => {
      const s = S.get("shops", id); if (!s) return "";
      const done = vs.filter(x => x.shopId === id);
      return `<li class="${done.length ? "done" : ""}"><div><b>${esc(s.name)}</b><small>${[s.owner, s.phone, "owes " + money(s.balance.USD, "USD")].filter(Boolean).map(esc).join(" · ")}</small>
        ${done.map(x => `<small class="ok">✓ ${esc(x.time)} ${esc(x.kind)} ${esc(money(x.sale, x.currency))}, collected ${esc(money(x.collected, x.currency))}</small>`).join("")}</div>
        <div class="stop-act"><a class="btn ghost sm" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}" target="_blank" rel="noopener">Directions</a>
        <button class="btn ${done.length ? "" : "primary"} sm" data-act="checkin" data-id="${esc(id)}">${done.length ? "Add entry" : "Check in"}</button></div></li>`;
    }).join("")}</ol>
  </div>`;
}
function getPos() {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => res(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
  });
}
async function checkIn(shopId) {
  const s = S.get("shops", shopId);
  modal(`<p>Getting your location…</p>`);
  const p = await getPos();
  const dist = p ? distM(p.lat, p.lng, s.lat, s.lng) : null;
  const far = dist == null || dist > C.VISIT_RADIUS_M;
  if (p) S.setPosition({ driverId: user.id, lat: p.lat, lng: p.lng, at: Date.now(), source: "phone" });
  modal(`<h2>${esc(s.name)}</h2>
    <p class="${far ? "warnbox" : "okbox"}">${dist == null ? "Location unavailable. Turn on location and allow it for this site, or explain below." : far ? `You are ${dist} m from this shop (limit ${C.VISIT_RADIUS_M} m). The entry will be flagged for the office.` : `At the shop ✓ (${dist} m)`}</p>
    <form id="f" class="form">
      <label>Type<select name="kind"><option value="sale">Sale (van sale)</option><option value="delivery">Delivery of an order</option><option value="collection">Payment collection only</option><option value="order">New order taken</option><option value="no-sale">Visited, no sale</option></select></label>
      <div class="row"><label>Value of goods<input name="sale" type="number" step="any" min="0" value="0" inputmode="decimal"></label>
      <label>Cash collected<input name="collected" type="number" step="any" min="0" value="0" inputmode="decimal"></label></div>
      <label>Currency<select name="currency">${C.CURRENCIES.map(c => `<option>${c}</option>`).join("")}</select></label>
      <label>${far ? "Reason (required)" : "Note"}<input name="note" ${far ? "required" : ""} placeholder="${far ? "e.g. shop moved, GPS weak" : "Optional"}"></label>
      <p class="muted small">Current balance: ${esc(money(s.balance.USD, "USD"))}${s.balance.SLSH ? " + " + esc(money(s.balance.SLSH, "SLSH")) : ""}. New balance = balance + value − cash collected.</p>
      <div class="btns"><span></span><button type="button" class="btn ghost" data-act="close">Cancel</button><button class="btn primary">Save visit</button></div>
    </form>`);
  $("#f").onsubmit = e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const sale = ["collection", "no-sale", "order"].includes(f.kind) ? 0 : +f.sale || 0;
    S.addVisit({ date: S.today(), time: nowTime(), driverId: user.id, shopId, lat: p?.lat ?? null, lng: p?.lng ?? null, dist, flagged: far,
      kind: f.kind, sale, collected: +f.collected || 0, currency: f.currency, note: f.note.trim() });
    closeModal(); toast("Visit saved"); VIEWS[view]();
  };
}
function startSharing() {
  if (!navigator.geolocation) return toast("This phone's browser cannot share location");
  watchId = navigator.geolocation.watchPosition(p => S.setPosition({ driverId: user.id, lat: p.coords.latitude, lng: p.coords.longitude, at: Date.now(), source: "phone" }),
    () => { toast("Location permission refused"); stopSharing(); VIEWS[view](); }, { enableHighAccuracy: true, maximumAge: 20000 });
}
function stopSharing() { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; }

/* ---------- ACTIONS ---------- */
const VIEWS = { map: mapView, today: todayView, shops: shopsView, routes: routesView, team: teamView, visits: visitsView, reports: reportsView, settings: settingsView, myroute: myRouteView };
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id;
  if (a !== "zoneall") e.preventDefault();
  switch (a) {
    case "close": closeModal(); break;
    case "addshop": shopForm(); break;
    case "editshop": shopForm(S.get("shops", id)); break;
    case "delshop": closeModal(); confirmBox("Delete this shop? Its past visits stay in the records.", () => { S.remove("shops", id); toast("Shop deleted"); }); break;
    case "pickmap": addMode = true; location.hash = "map"; if (view === "map") mapView(); break;
    case "addmode": addMode = !addMode; mapView(); break;
    case "focus": map && map.setView([+b.dataset.lat, +b.dataset.lng], 16); break;
    case "here": { const p = await getPos(); if (!p) return toast("Location unavailable"); const f = $("#f"); f.lat.value = p.lat.toFixed(6); f.lng.value = p.lng.toFixed(6); toast("Location set (±" + Math.round(p.acc) + " m)"); break; }
    case "adddrv": driverForm(); break;
    case "editdrv": driverForm(S.get("drivers", id)); break;
    case "deldrv": closeModal(); confirmBox("Delete this driver?", () => S.remove("drivers", id)); break;
    case "addveh": vehicleForm(); break;
    case "editveh": vehicleForm(S.get("vehicles", id)); break;
    case "delveh": closeModal(); confirmBox("Delete this vehicle?", () => S.remove("vehicles", id)); break;
    case "zoneall": e.preventDefault(); { const ids = S.all("shops").filter(s => s.zone === b.dataset.z).map(s => s.id); saveRoute(b.dataset.d, r => { const all = ids.every(x => r.shopIds.includes(x)); r.shopIds = all ? r.shopIds.filter(x => !ids.includes(x)) : [...new Set([...r.shopIds, ...ids])]; }); break; }
    case "copyroutes": { const prev = new Date(date); prev.setDate(prev.getDate() - 1); const pd = prev.toISOString().slice(0, 10);
      const rs = S.all("routes").filter(r => r.date === pd); if (!rs.length) return toast("No routes on " + pd);
      rs.forEach(r => { if (!S.routeFor(r.driverId, date)) S.upsert("routes", { date, driverId: r.driverId, vehicleId: r.vehicleId, shopIds: [...r.shopIds] }); }); toast("Routes copied from " + pd); break; }
    case "csv": exportCSV(); break;
    case "backup": { const blob = new Blob([S.exportJSON()], { type: "application/json" }); const l = document.createElement("a"); l.href = URL.createObjectURL(blob); l.download = "msg-route-backup-" + S.today() + ".json"; l.click(); break; }
    case "clear": confirmBox("Remove all sample shops, drivers, vehicles and visits?", () => { S.clearSample(); toast("Data cleared"); }); break;
    case "reset": confirmBox("Replace all current data with the sample data?", () => { S.resetDemo(); toast("Sample data loaded"); }); break;
    case "checkin": checkIn(id); break;
    case "share": watchId != null ? stopSharing() : startSharing(); VIEWS[view](); break;
  }
});
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });

/* ---------- BOOT ---------- */
renderLogin();
S.onAuth((p, err) => {
  if (p && (p.role === "admin" || S.mode === "cloud" || S.get("drivers", p.driverId))) setUser(p);
  else showLogin(err && err.message);
});
}
