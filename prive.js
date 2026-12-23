/* Prive-deel van de Jarvis-app. In deze openbare code staan geen notities en geen sleutels.
   Het dashboard, de videopagina en de notities komen uit een prive-repo, met een sleutel die alleen op dit toestel staat. */
(() => {
const REPO = "NathanBuitenhuis/jarvis-telefoon", API = "https://api.github.com";
const NAAR_CLAUDE = {dashboard: "https://claude.ai/artifact/B4hYN6wYuboB853kNzJ9hu", video: "https://claude.ai/artifact/QapNeSvEX3SUGt2ZjpLttf"};
const SLEUTEL_LINK = "https://github.com/settings/personal-access-tokens/new?name=Jarvis-app&description=Alleen+voor+jarvis-telefoon&target_name=NathanBuitenhuis&expires_in=366&contents=write";
const ls = {get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, weg(k) { try { localStorage.removeItem(k); } catch (e) {} }};
let sleutel = ls.get("jarvis-sleutel") || "";
if (sleutel) Stuur.zetSleutel(sleutel).catch(() => {});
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
// q: {pad: {p, st: [{t, basis, text}]}} voor tekst en {"\u2192van\u2192naar": {p, naar, st: [{t}]}} voor hernoemen of weggooien, op volgorde van tijd
const GEWOON = /^(Dagboek|Projecten|Ideeen|Kennis|Over mij)\/[^/]+\.md$/;
const stuurPost = () => sturen || (sturen = (async () => {
  const q = ls.get("jarvis-uit") || {}, open_ = k => q[k].st.filter(s => !s.weg), sleutels = Object.keys(q).filter(k => open_(k).length).sort((a, b) => open_(a)[0].t - open_(b)[0].t);
  if (!sleutel || !Object.keys(q).length) return;
  for (const k of sleutels) {
    const {p, naar} = q[k], st = open_(k), verhuisd = Object.values(q).some(x => x.naar && (x.naar === p || x.p === p)), id = q[k].id || (naar || verhuisd || !GEWOON.test(p) ? "x" : "") + await hash(k);
    await bewaar("inbox/" + id + ".json", oud => { const s = (oud && oud.st) || []; for (const x of st) if (!s.some(y => y.t === x.t)) s.push(naar ? {t: x.t} : {t: x.t, basis: x.basis, text: x.text}); return {p, ...(naar && {naar}), st: s}; }, "Geschreven op de telefoon");
    const nu = ls.get("jarvis-uit") || {}; if (!nu[k]) continue;          // intussen kan er verder getypt zijn: dat wordt een nieuwe stap
    nu[k].id = id;
    for (const x of st) {
      const s = nu[k].st.find(y => y.t === x.t);
      if (s) s.weg = 1; else { const i = nu[k].st.findIndex(y => !y.weg && y.t > x.t); if (i >= 0) { nu[k].st[i].basis = x.text; nu[k].st.splice(i, 0, {...x, weg: 1}); } }
    }
    if (!naar && !Object.values(nu).some(x => x.naar)) nu[k].st = nu[k].st.slice(-3);
    ls.set("jarvis-uit", nu);
  }
  const k = await lees("inbox/klaar.json"); klaarLijst = k.data || {}; ls.set("jarvis-uit-klaar", klaarLijst);
  nieuws.forEach(f => { try { f(); } catch (e) {} });
})().catch(() => {}).finally(() => { sturen = null; }));
// video's: stuur.js regelt het versturen, ook als de app naar de achtergrond gaat
const videoPost = () => Stuur.verwerk().catch(() => {});
const alles = () => { stuurPost(); videoPost(); };
addEventListener("online", alles);
document.addEventListener("visibilitychange", () => { if (!document.hidden) alles(); else Stuur.klussen().then(k => { if (k.some(x => !x.weg)) Stuur.achtergrond(); }).catch(() => {}); });
setInterval(() => { if (!document.hidden && navigator.onLine) Stuur.klussen().then(k => { if (k.some(x => !x.weg)) videoPost(); }).catch(() => {}); }, 15000);
const post = {stuur: stuurPost, klaar: () => klaarLijst, bijNieuws: f => { nieuws.clear(); nieuws.add(f); },
  stuurBeeld: (naam, blob) => Stuur.voeg({id: "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), soort: "beeld", naam, bestand: blob}),
  // een plaatje van de computer; staat het er nog niet, dan misschien net door de telefoon zelf verstuurd
  beeld: async naam => { for (const map of ["bijlagen/", "inbox/beeld/"]) try { return await (await gh("/contents/" + map + encodeURIComponent(naam), {raw: true})).blob(); } catch (e) { if (e.status !== 404) throw e; } throw fout("Niet gevonden.", 404); }};

/* ---------- Claude starten: een bestandje in start/ zet de GitHub-werkstroom aan ---------- */
const gestart = {};
function start(soort) {
  const s = gestart[soort];
  if (s && Date.now() - s.t < 60000) return s.p;
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const p = (async () => {
    await bewaar("start/" + soort + ".json", () => ({id, soort, t: Date.now()}), "Start " + soort);
    for (let n = 0; n < 30; n++) {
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

/* ---------- Apple-agenda: via het doorgeefluik in Nathans eigen Cloudflare (map agenda-koppeling) ---------- */
const agK = () => ls.get("jarvis-agenda-koppeling") || {};
async function agVraag(url, code, d) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
  try {
    const r = await fetch(url, {method: "POST", body: JSON.stringify(d), cache: "no-store", signal: stop.signal, headers: {Authorization: "Bearer " + code, "Content-Type": "application/json"}});
    return await r.json();
  } catch (e) { return {soort: "net", fout: "Geen verbinding met je agenda."}; } finally { clearTimeout(t); }
}
const agenda = {
  adres: () => agK().url || "",
  sleutel() { const k = agK(); if (!k.code) { k.code = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, "0")).join(""); ls.set("jarvis-agenda-koppeling", k); } return k.code; },
  async vraag(d) {
    const k = agK(); if (!k.url) return {soort: "los", fout: "Je Apple-agenda is nog niet gekoppeld."};
    const r = await agVraag(k.url, k.code, d); if (r.soort === "sleutel") r.soort = "inlog"; return r;
  },
  async koppel(tekst) {
    let u; try { u = new URL(/^https?:/i.test(tekst.trim()) ? tekst.trim() : "https://" + tekst.trim()); } catch (e) { u = null; }
    if (!u || u.protocol !== "https:" || !/\.workers\.dev$/.test(u.hostname)) return {fout: "Plak het adres dat eindigt op workers.dev."};
    const code = agenda.sleutel(), r = await agVraag(u.origin + "/", code, {op: "agendas"});
    if (r.soort === "net") return {fout: "Op dit adres reageert niets. Klopt het adres, en is Cloudflare klaar met Deploy?"};
    if (!r.agendas) return {fout: r.fout || "Dit adres hoort niet bij de agenda-koppeling."};
    ls.set("jarvis-agenda-koppeling", {code, url: u.origin + "/"}); return r;
  },
};

/* ---------- wat de pagina's gebruiken in plaats van Claude ---------- */
function maakClaude(naam, leeft) {
  let snel = 0; const slapers = new Set(), wek = () => slapers.forEach(f => f());   // notities en video's kijken elk in hun eigen tempo
  const druk = ms => { snel = Date.now() + ms; wek(); };
  const wacht = ms => new Promise(r => { const af = () => { clearTimeout(t); slapers.delete(af); r(); }, t = setTimeout(af, ms); slapers.add(af); });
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
        // wat nog onderweg is staat er meteen bij
        const geef = async () => {
          const lijst = Object.fromEntries(Object.entries(kopie).map(([id, x]) => [id, x.d]));
          for (const k of (await Stuur.klussen().catch(() => [])).filter(k => k.soort !== "beeld" && k.soort !== "nacht")) {
            const oud = kopie[k.video || k.id];
            if (k.weg && (k.soort === "nieuw" ? oud : !oud || oud.d.bijgewerkt >= k.t) || k.weg && Date.now() - k.weg > 3600000) { Stuur.wis(k.id); continue; }
            if (k.soort === "opnieuw") { if (oud) lijst[k.video] = {...oud.d, fout: "", status: k.weg ? "wacht" : "stuurt", stuurfout: k.fout || "", bijgewerkt: k.t}; continue; }
            const n = k.bestand ? Math.ceil(k.bestand.size / Stuur.DEEL) : 0;
            lijst[k.id] = {...k.rij, ...(!k.weg && {status: "stuurt", stuurfout: k.fout || "", deel: n && Math.round((k.gedaan || 0) / n * 100), bestandmee: !!n})};
          }
          if (leeft()) toon(lijst);
        };
        Stuur.bij(() => { geef(); wek(); });
        const toon = lijst => cb({docs: Object.entries(lijst).map(([id, d]) => ({id, data: () => d})).sort((a, b) => (b.data().gestuurd || 0) - (a.data().gestuurd || 0)).slice(0, 100)});
        geef();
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
          return Object.values(kopie).some(x => ["wacht", "kijkt", "luistert", "schrijft"].includes(x.d.status) && Date.now() - (x.d.bijgewerkt || 0) < 40 * 60000) || (await Stuur.klussen().catch(() => [])).some(k => k.soort !== "beeld" && k.soort !== "nacht");
        }, 60000, mis);
      }};
      return vraag;
    },
  };
  const mcp = {async callTool(server, wat) {
    if (wat !== "fire_trigger") throw Object.assign(fout("Dat kan niet in deze app.", 1), {code: "server_not_connected"});
    await start("verversen"); druk(6 * 60000); return {};
  }};
  const videos = {
    stuur: async (rijen, bestand) => {
      const t = Date.now(), id = "v" + t.toString(36) + Math.random().toString(36).slice(2, 6), [eerste, ...meer] = rijen;
      const rij = {status: "wacht", gestuurd: t, bijgewerkt: t, ...eerste}; if (meer.length) rij.meer = meer;
      await Stuur.voeg({id, soort: "nieuw", rij, bestand: bestand || null}); druk(5 * 60000);
    },
    opnieuw: async id => { await Stuur.voeg({id: "o" + id, soort: "opnieuw", video: id}); druk(5 * 60000); },
    weg: async id => { await Stuur.wis("o" + id); await Stuur.wis(id); await wis("videos/" + id + ".json", "Video uit de lijst"); druk(3000); },
  };
  // de nachtploeg: taken, vragen, verslagen en jouw antwoorden, elk een bestandje in nacht/
  const nacht = {
    volg(cb) {
      const kopie = ls.get("jarvis-nacht") || {}; let etag;
      const geef = async () => {
        const r = Object.fromEntries(Object.entries(kopie).filter(([n]) => !n.startsWith("ja-")).map(([n, x]) => [n, {...x.d}]));
        for (const [n, x] of Object.entries(kopie)) if (n.startsWith("ja-") && r[n.slice(3)]) r[n.slice(3)].antwoord = x.d;
        for (const k of (await Stuur.klussen().catch(() => [])).filter(k => k.soort === "nacht")) {
          if (k.weg && (kopie[k.naam] || Date.now() - k.weg > 600000)) { Stuur.wis(k.id); continue; }
          if (!k.naam.startsWith("ja-")) r[k.naam] = {...k.data}; else if (r[k.naam.slice(3)]) Object.assign(r[k.naam.slice(3)], {antwoord: k.data, lokaal: !k.weg});
        }
        if (leeft()) cb(r);
      };
      Stuur.bij(() => { geef(); wek(); }, "nacht"); geef();
      volg(async () => {
        const r = await gh("/contents/nacht", {etag}).catch(e => { if (e.status === 404) return null; throw e; });
        if (!r || r.status !== 304) {
          const lijst = r ? (await r.json()).filter(x => x.name.endsWith(".json")) : [], nu = new Set();
          for (const x of lijst) { const n = x.name.slice(0, -5); nu.add(n); if (!kopie[n] || kopie[n].s !== x.sha) kopie[n] = {s: x.sha, d: JSON.parse(van64((await (await gh("/git/blobs/" + x.sha)).json()).content))}; }
          for (const n of Object.keys(kopie)) if (!nu.has(n)) delete kopie[n];
          etag = r && r.headers.get("etag"); ls.set("jarvis-nacht", kopie); await geef();
        }
        return Object.values(kopie).some(x => x.d.soort === "vraag" && (x.d.status === "bezig" || x.d.gestart && x.d.status === "vraag") && Date.now() - (x.d.bijgewerkt || 0) < 40 * 60000);
      }, 60000);
    },
    antwoord: (id, versie, keuze) => { druk(keuze === "ja" ? 5 * 60000 : 5000); return Stuur.voeg({id: "nja" + id, soort: "nacht", naam: "ja-" + id, bericht: keuze === "ja" ? "Start ja" : "Antwoord nee", data: {keuze, versie, t: Date.now()}}); },
    taak: tekst => { const t = Date.now(), naam = "t" + t.toString(36) + Math.random().toString(36).slice(2, 6); druk(10000); return Stuur.voeg({id: "n" + naam, soort: "nacht", naam, bericht: "Taak voor vannacht", data: {soort: "taak", tekst, status: "wacht", gestuurd: t, bijgewerkt: t}}); },
    weg: async naam => { await Stuur.wis("n" + naam); await wis("nacht/" + naam + ".json", "Taak voor vannacht weg"); druk(3000); },
  };
  return {use: n => Promise.resolve({db, mcp, videos, nacht, post, agenda}[n] || null)};
}

/* ---------- schermen ---------- */
const css = document.createElement("style");
css.textContent = `html.plaagaan,html.plaagaan body{background:#000}
.plaag{position:fixed;inset:0;z-index:900;background:#000;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px);touch-action:auto}
.plaag iframe{display:block;width:100%;height:100%;border:0;background:#000}
.plaag .pwacht{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:14px;padding:24px;text-align:center;color:#eef0f3;font:16px/1.5 system-ui,sans-serif}
.pform{display:flex;flex-direction:column;gap:14px;max-width:420px;width:100%;margin:0 auto;padding:24px 20px;color:#eef0f3;font:16px/1.5 system-ui,sans-serif}
.pform h2{margin:0;font-size:25px;font-weight:500;letter-spacing:-.025em}.pform p{margin:0;color:#9da3ad}.pform .pf{color:#ff8f8f}.pform .pf:empty{display:none}
.pform input{font:16px system-ui,sans-serif;padding:13px 14px;border-radius:0;border:1px solid rgba(255,255,255,.3);background:#000;color:#eef0f3;-webkit-user-select:text;user-select:text}
.plaag button,.plaag a.k{font:500 16px system-ui,sans-serif;min-height:46px;padding:11px 18px;border-radius:0;border:1px solid rgba(255,255,255,.3);background:transparent;color:#eef0f3;text-decoration:none;text-align:center;box-sizing:border-box}
.plaag button.vol{background:#fff;color:#000;border-color:#fff}.plaag button:disabled{opacity:.5}`;
document.head.append(css);
const lagen = {};
const pauze = () => { window.JARVIS_PAUZE = Object.keys(lagen).length > 0; document.documentElement.classList.toggle("plaagaan", window.JARVIS_PAUZE); };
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
// video is een tabblad van het dashboard: open("video") opent het dashboard op dat tabblad
async function open(wat) {
  const naam = "dashboard", video = wat === "video";
  if (lagen[naam]) { if (video) { const c = window.jarvisPrive[naam], f = lagen[naam].querySelector("iframe"); if (c) c.begin = "video"; if (f) f.contentWindow.postMessage("jarvis-naar-video", "*"); } return; }
  if (!sleutel) return koppel("", wat);
  const d = laag(naam), w = el("div", "", "pwacht"); w.append(el("div", "Laden...")); d.append(w);
  const kopie = ls.get("jarvis-app-" + naam);
  let html = kopie && kopie.html;
  const vers = haalPagina(naam), nodig = !(html || "").includes('id="tvid"');
  try { if (html && !nodig) html = await Promise.race([vers.catch(() => html), slaap(navigator.onLine ? 2500 : 0).then(() => html)]); else html = await vers.catch(e => { if (html) return html; throw e; }); }
  catch (e) {
    if (lagen[naam] !== d) return;
    const t = el("button", "Terug"); t.onclick = () => dicht(naam); w.replaceChildren(el("div", e.message), t); return;
  }
  if (lagen[naam] !== d) return;
  if (!video) ls.set("jarvis-start", "clean");
  const f = document.createElement("iframe"); f.title = "Jarvis";
  window.jarvisPrive[naam] = Object.assign(maakClaude(naam, () => lagen[naam] === d), {begin: video ? "video" : ""});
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
      ls.set("jarvis-sleutel", k); Stuur.zetSleutel(k).then(videoPost, () => {}); dicht("koppel"); if (daarna) open(daarna);
    } catch (e) { f.textContent = e.status === 404 ? "Deze sleutel kan jarvis-telefoon niet zien. Kies bij Repository access die ene map." : e.message; }
    b.disabled = false;
  };
  d.append(v);
}
// toetsenbord open: het scherm past zich aan, zodat de knoppen boven het toetsenbord blijven
const vv = window.visualViewport;
if (vv) { const pas = () => { const open = innerHeight - vv.height > 120 && vv.scale < 1.05, d = lagen.dashboard; if (d) { d.style.bottom = open ? "auto" : ""; d.style.height = open ? vv.height + "px" : ""; d.style.top = open ? vv.offsetTop + "px" : ""; } }; vv.addEventListener("resize", pas); vv.addEventListener("scroll", pas); }
window.jarvisPrive = {open, koppel};
alles();
addEventListener("message", e => {
  const van = Object.keys(lagen).find(n => lagen[n].querySelector("iframe")?.contentWindow === e.source); if (!van) return;
  if (e.data === "jarvis-video") open("video");       // een dashboard van voor 23 december
  if (e.data === "jarvis-terug") dicht(van);
  if (e.data === "jarvis-herlaad" && van === "dashboard") { dicht(van); open(van); }
});
document.getElementById("bClean").addEventListener("click", e => { e.preventDefault(); open("dashboard"); });
document.getElementById("bVideo").addEventListener("click", e => { e.preventDefault(); open("video"); });
if (sleutel && ls.get("jarvis-start") === "clean") open("dashboard");
})();
