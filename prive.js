/* Prive-deel van de Jarvis-app. In deze openbare code staan geen notities en geen sleutels.
   Het dashboard, de videopagina en de notities komen uit een prive-repo, met een sleutel die alleen op dit toestel staat. */
(() => {
const REPO = "NathanBuitenhuis/jarvis-telefoon", API = "https://api.github.com";
const NAAR_CLAUDE = {dashboard: "https://claude.ai/artifact/B4hYN6wYuboB853kNzJ9hu", video: "https://claude.ai/artifact/QapNeSvEX3SUGt2ZjpLttf"};
const SLEUTEL_LINK = "https://github.com/settings/personal-access-tokens/new?name=Jarvis-app&description=Alleen+voor+jarvis-telefoon&target_name=NathanBuitenhuis&expires_in=366&contents=write";
const ls = {get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, weg(k) { try { localStorage.removeItem(k); } catch (e) {} }};
let sleutel = ls.get("jarvis-sleutel") || "";
const slaap = ms => new Promise(r => setTimeout(r, ms));
const fout = (message, status) => Object.assign(new Error(message), {status});

/* ---------- GitHub ---------- */
const b64 = bytes => { let s = ""; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768)); return btoa(s); };
const tekst64 = t => b64(new TextEncoder().encode(t));
const van64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0)));
async function gh(pad, {method = "GET", body, raw, etag, key = sleutel} = {}) {
  const h = {Authorization: "Bearer " + key, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json"};
  if (etag) h["If-None-Match"] = etag;
  if (body) h["Content-Type"] = "application/json";
  let r;
  try { r = await fetch(API + "/repos/" + REPO + pad, {method, headers: h, body: body && JSON.stringify(body), cache: "no-store"}); }
  catch (e) { throw fout("Geen verbinding. Controleer je internet.", 0); }
  if (r.status === 401 && key === sleutel) koppel("Je sleutel werkt niet meer. Maak een nieuwe en plak hem hier.");
  if (r.status !== 304 && !r.ok) throw fout(r.status === 401 ? "Je sleutel werkt niet." : r.status === 403 || r.status === 429 ? "GitHub weigert dit even. Probeer het later nog eens." : r.status === 404 ? "Niet gevonden." : "GitHub gaf fout " + r.status + ".", r.status);
  return r;
}
let rij = Promise.resolve();                       // schrijven gaat een voor een, anders botsen de opslagen
const naElkaar = f => { const p = rij.then(f, f); rij = p.catch(() => {}); return p; };
async function lees(pad) { try { const j = await (await gh("/contents/" + pad)).json(); return {sha: j.sha, data: JSON.parse(van64(j.content))}; } catch (e) { if (e.status === 404) return {sha: undefined, data: null}; throw e; } }
const bewaar = (pad, maak, bericht) => naElkaar(async () => {
  for (let n = 0; ; n++) {
    const oud = await lees(pad), data = maak(oud.data);
    try { await gh("/contents/" + pad, {method: "PUT", body: {message: bericht, content: tekst64(JSON.stringify(data, null, 1)), sha: oud.sha}}); return; }
    catch (e) { if ((e.status !== 409 && e.status !== 422) || n > 3) throw e; await slaap(500 * (n + 1)); }
  }
});
const wis = (pad, bericht) => naElkaar(async () => {
  for (let n = 0; ; n++) {
    const oud = await lees(pad); if (!oud.sha) return;
    try { await gh("/contents/" + pad, {method: "DELETE", body: {message: bericht, sha: oud.sha}}); return; }
    catch (e) { if ((e.status !== 409 && e.status !== 422) || n > 3) throw e; await slaap(500 * (n + 1)); }
  }
});

/* ---------- geschreven op de telefoon: eerst hier bewaard, daarna naar inbox/ in de prive-repo; de computer verwerkt het ---------- */
const nieuws = new Set();
let klaarLijst = ls.get("jarvis-uit-klaar") || {};
const hash = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].slice(0, 10).map(x => x.toString(16).padStart(2, "0")).join("");
let sturen = null;
const stuurPost = () => sturen || (sturen = (async () => {
  const q = ls.get("jarvis-uit") || {}, paden = Object.keys(q);
  if (!sleutel || !paden.length) return;
  for (const p of paden) {
    const st = q[p].st.filter(s => !s.weg); if (!st.length) continue;
    const id = q[p].id || await hash(p);
    await bewaar("inbox/" + id + ".json", oud => { const s = (oud && oud.st) || []; for (const x of st) if (!s.some(y => y.t === x.t)) s.push({t: x.t, basis: x.basis, text: x.text}); return {p, st: s}; }, "Geschreven op de telefoon");
    const nu = ls.get("jarvis-uit") || {}; if (!nu[p]) continue;          // intussen kan er verder getypt zijn: dat wordt een nieuwe stap
    nu[p].id = id;
    for (const x of st) {
      const s = nu[p].st.find(y => y.t === x.t);
      if (s) s.weg = 1; else { const i = nu[p].st.findIndex(y => !y.weg && y.t > x.t); if (i >= 0) { nu[p].st[i].basis = x.text; nu[p].st.splice(i, 0, {...x, weg: 1}); } }
    }
    nu[p].st = nu[p].st.slice(-3);
    ls.set("jarvis-uit", nu);
  }
  const k = await lees("inbox/klaar.json"); klaarLijst = k.data || {}; ls.set("jarvis-uit-klaar", klaarLijst);
  nieuws.forEach(f => { try { f(); } catch (e) {} });
})().catch(() => {}).finally(() => { sturen = null; }));
addEventListener("online", stuurPost);
document.addEventListener("visibilitychange", () => { if (!document.hidden) stuurPost(); });
const post = {stuur: stuurPost, klaar: () => klaarLijst, bijNieuws: f => { nieuws.clear(); nieuws.add(f); }};

/* ---------- Claude starten: een bestandje in start/ zet de GitHub-werkstroom aan ---------- */
const gestart = {};
function start(soort) {
  const s = gestart[soort];
  if (s && Date.now() - s.t < 60000) return s.p;
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const p = (async () => {
    await bewaar("start/" + soort + ".json", () => ({id, soort, t: Date.now()}), "Start " + soort);
    for (const tot = Date.now() + 120000; Date.now() < tot;) {
      await slaap(4000);
      const st = await lees("status/" + soort + ".json").catch(() => null);
      if (st && st.data && st.data.id === id) { if (st.data.ok) return {}; throw fout(st.data.fout || "Claude kon niet starten.", 1); }
    }
    throw fout("GitHub start nu niet. Probeer het straks nog eens.", 1);
  })();
  gestart[soort] = {t: Date.now(), p};
  p.catch(() => { delete gestart[soort]; });
  return p;
}

/* ---------- wat de pagina's gebruiken in plaats van Claude ---------- */
function maakClaude(naam, leeft) {
  let snel = 0, wek = () => {};
  const druk = ms => { snel = Date.now() + ms; wek(); };
  const wacht = ms => new Promise(r => { const t = setTimeout(r, ms); wek = () => { clearTimeout(t); r(); }; });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && leeft()) wek(); });
  async function volg(kijk, traag, mis) {
    let eerste = true;
    while (leeft()) {
      let actief = false;
      if (!document.hidden) try { actief = await kijk(); eerste = false; } catch (e) { if (eerste) { eerste = false; mis && mis(e); } }
      await wacht(actief || Date.now() < snel ? 7000 : traag);
    }
  }
  const snap = d => ({exists: !!d, data: () => d, metadata: {fromCache: false}});
  const db = {
    doc(pad) {
      if (pad === "brein/alles") return {onSnapshot(cb, mis) { let etag; volg(async () => {
        const r = await gh("/contents/brein.json", {raw: true, etag}).catch(e => { if (e.status === 404) return null; throw e; });
        if (!r) cb(snap(null)); else if (r.status !== 304) { etag = r.headers.get("etag"); cb(snap(await r.json())); }
      }, 60000, mis); }};
      const f = pad + ".json";
      return {
        set: d => bewaar(f, () => d, "Video in de wachtrij").then(() => druk(20000)),
        update: d => bewaar(f, o => Object.assign({}, o, d), "Video bijgewerkt").then(() => druk(20000)),
        delete: () => wis(f, "Video uit de lijst").then(() => druk(3000)),
      };
    },
    collection(map) {
      const vraag = {orderBy: () => vraag, limit: () => vraag, onSnapshot(cb, mis) {
        const kopie = ls.get("jarvis-" + map) || {}; let etag;
        const geef = () => cb({docs: Object.entries(kopie).map(([id, x]) => ({id, data: () => x.d})).sort((a, b) => (b.data().gestuurd || 0) - (a.data().gestuurd || 0)).slice(0, 100)});
        if (Object.keys(kopie).length) geef();
        volg(async () => {
          const r = await gh("/contents/" + map, {etag}).catch(e => { if (e.status === 404) return null; throw e; });
          if (!r || r.status !== 304) {
            const lijst = r ? (await r.json()).filter(x => x.name.endsWith(".json")) : [], nu = new Set();
            for (const x of lijst) {
              const id = x.name.slice(0, -5); nu.add(id);
              if (!kopie[id] || kopie[id].s !== x.sha) kopie[id] = {s: x.sha, d: JSON.parse(van64((await (await gh("/git/blobs/" + x.sha)).json()).content))};
            }
            for (const id of Object.keys(kopie)) if (!nu.has(id)) delete kopie[id];
            etag = r && r.headers.get("etag"); ls.set("jarvis-" + map, kopie); geef();
          }
          return Object.values(kopie).some(x => ["wacht", "kijkt", "luistert", "schrijft"].includes(x.d.status) && Date.now() - (x.d.bijgewerkt || 0) < 40 * 60000);
        }, 60000, mis);
      }};
      return vraag;
    },
  };
  const mcp = {async callTool(server, wat) {
    if (wat !== "fire_trigger") throw Object.assign(fout("Dat kan niet in deze app.", 1), {code: "server_not_connected"});
    await start(naam === "video" ? "video" : "verversen"); druk(6 * 60000); return {};
  }};
  // een groot bestand gaat in stukken naar een eigen tak, die na het bekijken weer weg kan
  const assets = {upload: file => naElkaar(async () => {
    const tak = "upload-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), DEEL = 6 * 1048576;
    const kop = (await (await gh("/git/ref/heads/main")).json()).object.sha;
    await gh("/git/refs", {method: "POST", body: {ref: "refs/heads/" + tak, sha: kop}});
    for (let i = 0, n = 0; i < file.size; i += DEEL, n++) {
      const stuk = b64(new Uint8Array(await file.slice(i, i + DEEL).arrayBuffer()));
      await gh("/contents/upload/deel-" + String(n).padStart(3, "0"), {method: "PUT", body: {message: "Deel " + n, content: stuk, branch: tak}});
    }
    return {id: tak};
  })};
  return {use: n => Promise.resolve({db, mcp, assets, post}[n] || null)};
}

/* ---------- schermen ---------- */
const css = document.createElement("style");
css.textContent = `.plaag{position:fixed;inset:0;z-index:900;background:#1e0f11;padding-top:env(safe-area-inset-top,0px);touch-action:auto}
.plaag[data-naam=dashboard]{padding-bottom:env(safe-area-inset-bottom,0px)}
.plaag iframe{display:block;width:100%;height:100%;border:0;background:#1e0f11}
.plaag .pwacht{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:14px;padding:24px;text-align:center;color:#f4e8da;font:16px/1.5 system-ui,sans-serif}
.pform{display:flex;flex-direction:column;gap:14px;max-width:420px;width:100%;margin:0 auto;padding:24px 20px;color:#f4e8da;font:16px/1.5 system-ui,sans-serif}
.pform h2{margin:0;font-size:24px;font-weight:600}.pform p{margin:0;color:#dcc6bc}.pform .pf{color:#ffb3a8}.pform .pf:empty{display:none}
.pform input{font:16px system-ui,sans-serif;padding:13px 14px;border-radius:12px;border:1px solid #573238;background:#12090a;color:#f4e8da;-webkit-user-select:text;user-select:text}
.plaag button,.plaag a.k{font:500 16px system-ui,sans-serif;min-height:46px;padding:11px 18px;border-radius:12px;border:1px solid #573238;background:transparent;color:#f4e8da;text-decoration:none;text-align:center;box-sizing:border-box}
.plaag button.vol{background:#f4e8da;color:#1e0f11;border-color:#f4e8da}.plaag button:disabled{opacity:.5}`;
document.head.append(css);
const lagen = {};
const pauze = () => { window.JARVIS_PAUZE = Object.keys(lagen).length > 0; };
function laag(naam) { const d = document.createElement("div"); d.className = "plaag"; d.dataset.naam = naam; document.body.append(d); lagen[naam] = d; pauze(); return d; }
function dicht(naam) { if (lagen[naam]) { lagen[naam].remove(); delete lagen[naam]; } if (naam === "dashboard") ls.set("jarvis-start", "deeltjes"); pauze(); }
const el = (t, tekst, klas) => { const e = document.createElement(t); if (tekst) e.textContent = tekst; if (klas) e.className = klas; return e; };

async function haalPagina(naam) {
  const nieuw = (await (await gh("/contents/app")).json()).find(x => x.name === naam + ".html");
  if (!nieuw) throw fout("Deze pagina staat nog niet klaar.", 404);
  const oud = ls.get("jarvis-app-" + naam);
  if (oud && oud.sha === nieuw.sha) return oud.html;
  const html = van64((await (await gh("/git/blobs/" + nieuw.sha)).json()).content);
  ls.set("jarvis-app-" + naam, {sha: nieuw.sha, html});
  return html;
}
// de pagina mag alleen met GitHub praten; alles wat er in een notitie of video staat kan dus niets versturen
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline' https://fonts.googleapis.com;font-src data: https://fonts.gstatic.com;img-src data: blob:;media-src data: blob:;connect-src data: blob:;form-action 'none';base-uri 'none'">`;
async function open(naam) {
  if (lagen[naam]) return;
  if (!sleutel) return koppel("", naam);
  const d = laag(naam), w = el("div", "", "pwacht"); w.append(el("div", "Laden...")); d.append(w);
  const kopie = ls.get("jarvis-app-" + naam);
  let html = kopie && kopie.html;
  try { if (html) haalPagina(naam).catch(() => {}); else html = await haalPagina(naam); }
  catch (e) {
    if (lagen[naam] !== d) return;
    const t = el("button", "Terug"); t.onclick = () => dicht(naam); w.replaceChildren(el("div", e.message), t); return;
  }
  if (lagen[naam] !== d) return;
  if (naam === "dashboard") ls.set("jarvis-start", "clean");
  const f = document.createElement("iframe"); f.title = naam === "video" ? "Videoanalyse" : "Clean dashboard";
  window.jarvisPrive[naam] = maakClaude(naam, () => lagen[naam] === d);
  f.srcdoc = html.replace(/<head>/i, () => `<head>${CSP}<script>window.claude=parent.jarvisPrive.${naam}</` + "script>");
  const kleur = () => { try { const k = f.contentWindow.getComputedStyle(f.contentDocument.body).backgroundColor; if (!/, 0\)$/.test(k)) d.style.background = k; } catch (e) {} };
  f.onload = () => { w.remove(); kleur(); f.contentWindow.addEventListener("click", () => setTimeout(kleur, 400)); };
  d.append(f);
}
function koppel(melding, daarna) {
  if (lagen.koppel) return;
  const d = laag("koppel"), v = el("form", "", "pform"), i = el("input"), f = el("p", melding, "pf"), b = el("button", "Koppelen", "vol"), t = el("button", "Terug"), a = el("a", "Sleutel maken op GitHub", "k");
  i.type = "password"; i.placeholder = "Plak je sleutel"; i.autocomplete = "off"; i.setAttribute("aria-label", "Sleutel"); t.type = "button"; a.href = SLEUTEL_LINK; a.target = "_blank"; a.rel = "noopener";
  v.append(el("h2", "Koppel je Jarvis-app"), el("p", "Dit hoeft maar 1 keer. De sleutel blijft op deze telefoon en opent alleen jouw prive-map jarvis-telefoon."), a, i, f, b, t);
  if (daarna) { const c = el("a", "Nu nog even in Claude openen", "k"); c.href = NAAR_CLAUDE[daarna]; c.target = "_blank"; c.rel = "noopener"; v.append(c); }
  t.onclick = () => dicht("koppel");
  v.onsubmit = async ev => {
    ev.preventDefault(); const k = i.value.trim(); if (!k) return; b.disabled = true; f.textContent = "";
    try {
      const r = await (await gh("", {key: k})).json();
      if (!r.private) throw fout("De map jarvis-telefoon staat openbaar. Zet hem eerst op Private.", 1);
      const oud = sleutel; sleutel = k;                      // een proefschrijf: zo weet je meteen of de sleutel genoeg mag
      try { await bewaar("status/koppeling.json", () => ({t: Date.now()}), "Telefoon gekoppeld"); } catch (e) { sleutel = oud; throw e.status === 403 || e.status === 404 ? fout("Deze sleutel mag alleen lezen. Kies bij Contents: Read and write.", 1) : e; }
      ls.set("jarvis-sleutel", k); dicht("koppel"); if (daarna) open(daarna);
    } catch (e) { f.textContent = e.status === 404 ? "Deze sleutel kan jarvis-telefoon niet zien. Kies bij Repository access die ene map." : e.message; }
    b.disabled = false;
  };
  d.append(v);
}
// toetsenbord open: het scherm past zich aan, zodat de knoppen boven het toetsenbord blijven
const vv = window.visualViewport;
if (vv) { const pas = () => { const open = innerHeight - vv.height > 120 && vv.scale < 1.05, d = lagen.dashboard; if (d) { d.style.bottom = open ? "auto" : ""; d.style.height = open ? vv.height + "px" : ""; d.style.top = open ? vv.offsetTop + "px" : ""; } }; vv.addEventListener("resize", pas); vv.addEventListener("scroll", pas); }
window.jarvisPrive = {open, koppel};
stuurPost();
addEventListener("message", e => {
  const van = Object.keys(lagen).find(n => lagen[n].querySelector("iframe")?.contentWindow === e.source); if (!van) return;
  if (e.data === "jarvis-video") open("video");
  if (e.data === "jarvis-terug") dicht(van);
});
document.getElementById("bClean").addEventListener("click", e => { e.preventDefault(); open("dashboard"); });
document.getElementById("bVideo").addEventListener("click", e => { e.preventDefault(); open("video"); });
if (sleutel && ls.get("jarvis-start") === "clean") open("dashboard");
})();
