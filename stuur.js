/* Video's versturen naar de prive-repo. Dit bestand draait in de app en ook in de service worker (sw.js):
   sluit je de app of ga je naar een andere app, dan gaat het versturen daar verder (Android) of zodra je terugkomt (iPhone).
   Alles staat eerst op het toestel zelf, dus er raakt niets kwijt. */
const Stuur = (() => {
const API = "https://api.github.com/repos/NathanBuitenhuis/jarvis-telefoon", DEEL = 3 * 1048576;
const slaap = ms => new Promise(r => setTimeout(r, ms));
let dbP = null;
const db = () => dbP || (dbP = new Promise((ja, nee) => {
  const r = indexedDB.open("jarvis-stuur", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("klus", {keyPath: "id"}); r.result.createObjectStore("vast"); };
  r.onsuccess = () => ja(r.result); r.onerror = () => { dbP = null; nee(r.error); };
}));
async function doe(winkel, soort, f) {
  const d = await db();
  return new Promise((ja, nee) => { const t = d.transaction(winkel, soort), q = f(t.objectStore(winkel)); t.oncomplete = () => ja(q && q.result); t.onerror = t.onabort = () => nee(t.error || new Error("Opslaan op je telefoon lukte niet.")); });
}
const klussen = async () => (await doe("klus", "readonly", s => s.getAll())).sort((a, b) => a.t - b.t);
const klus = id => doe("klus", "readonly", s => s.get(id));
const bewaar = k => doe("klus", "readwrite", s => s.put(k));
const wis = id => doe("klus", "readwrite", s => s.delete(id));
const zetSleutel = k => doe("vast", "readwrite", s => s.put(k, "sleutel"));
// alleen bijwerken als de klus er nog is: weggehaald is weggehaald
const werkBij = (id, velden) => doe("klus", "readwrite", s => { const q = s.get(id); q.onsuccess = () => { if (q.result) s.put(Object.assign(q.result, velden)); }; return q; });

const kanaal = typeof BroadcastChannel === "function" ? new BroadcastChannel("jarvis-stuur") : null, luister = new Map();
const meld = () => { luister.forEach(f => f()); if (kanaal) kanaal.postMessage(1); };
if (kanaal) kanaal.onmessage = () => luister.forEach(f => f());

const b64 = bytes => { let s = ""; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768)); return btoa(s); };
const tekst64 = d => b64(new TextEncoder().encode(JSON.stringify(d, null, 1)));
async function vraag(sleutel, pad, method = "GET", body) {
  const tekst = body && JSON.stringify(body); let r;
  try {
    r = await fetch(API + pad, {method, body: tekst, cache: "no-store", keepalive: !!tekst && tekst.length < 60000,   // keepalive: gaat door, ook als de app net dichtgaat
      headers: {Authorization: "Bearer " + sleutel, Accept: "application/vnd.github+json", ...(tekst && {"Content-Type": "application/json"})}});
  } catch (e) { throw Object.assign(new Error("Nog geen internet. Ik verstuur hem zodra het kan."), {status: 0}); }
  if (r.ok) return r.json().catch(() => ({}));
  throw Object.assign(new Error(r.status === 401 ? "Je sleutel werkt niet meer. Koppel de app opnieuw." : "GitHub gaf fout " + r.status + ". Ik probeer het zo nog eens."), {status: r.status});
}
// een nieuw bestand; bestaat het al, dan was het de vorige keer toch aangekomen
async function maak(sleutel, pad, content, message, branch) {
  for (let n = 0; ; n++) {
    try { await vraag(sleutel, "/contents/" + pad, "PUT", {message, content, ...(branch && {branch})}); return; }
    catch (e) { if (e.status === 422) return; if (e.status !== 409 || n > 4) throw e; await slaap(400 * (n + 1)); }
  }
}
async function een(k, sleutel) {
  if (k.soort === "opnieuw") {
    for (let n = 0; ; n++) {
      try {
        const o = await vraag(sleutel, "/contents/videos/" + k.video + ".json"), d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(o.content.replace(/\s/g, "")), c => c.charCodeAt(0))));
        if (d.status !== "klaar") await vraag(sleutel, "/contents/videos/" + k.video + ".json", "PUT", {message: "Start video", sha: o.sha, content: tekst64({...d, status: "wacht", fout: "", gestart: 0, bijgewerkt: Date.now()})});
        return;
      } catch (e) { if (e.status === 404) return; if ((e.status !== 409 && e.status !== 422) || n > 4) throw e; await slaap(400 * (n + 1)); }
    }
  }
  if (k.soort === "beeld") { await maak(sleutel, "inbox/beeld/" + encodeURIComponent(k.naam), b64(new Uint8Array(await k.bestand.arrayBuffer())), "Plaatje van de telefoon"); return; }
  if (k.soort === "nacht") { await maak(sleutel, "nacht/" + k.naam + ".json", tekst64(k.data), k.bericht); return; }
  const d = {...k.rij};
  if (k.bestand) {
    const tak = "upload-" + k.id;
    if (!k.tak) {
      const kop = (await vraag(sleutel, "/git/ref/heads/main")).object.sha;
      await vraag(sleutel, "/git/refs", "POST", {ref: "refs/heads/" + tak, sha: kop}).catch(e => { if (e.status !== 422) throw e; });
      k.tak = tak; await werkBij(k.id, {tak});
    }
    for (let n = k.gedaan || 0; n * DEEL < k.bestand.size; n++) {
      if (!await klus(k.id)) return;                                   // weggehaald
      const stuk = b64(new Uint8Array(await k.bestand.slice(n * DEEL, (n + 1) * DEEL).arrayBuffer()));
      await maak(sleutel, "upload/deel-" + String(n).padStart(3, "0"), stuk, "Deel " + n, tak);
      await werkBij(k.id, {gedaan: n + 1, fout: ""}); meld();
    }
    d.asset = tak;
  }
  if (await klus(k.id)) await maak(sleutel, "videos/" + k.id + ".json", tekst64({...d, bijgewerkt: Date.now()}), "Start video");
}
async function ronde() {
  const sleutel = await doe("vast", "readonly", s => s.get("sleutel")); if (!sleutel) return;
  for (;;) {
    const k = (await klussen()).find(x => !x.weg); if (!k) return;
    try { await een(k, sleutel); }
    catch (e) { await werkBij(k.id, {fout: e.message}); meld(); throw e; }
    // nog even laten staan tot de lijst van GitHub hem laat zien
    if (k.soort === "beeld") await wis(k.id); else await werkBij(k.id, {weg: Date.now(), bestand: null, fout: ""});
    meld();
  }
}
// app en service worker nooit tegelijk; de service worker wacht op zijn beurt en neemt het over als de app stopt
let bezig = null;
const verwerk = wacht => bezig || (bezig = (self.navigator.locks ? navigator.locks.request("jarvis-stuur", {ifAvailable: !wacht}, l => l && ronde()) : ronde()).finally(() => { bezig = null; }));
async function achtergrond() { try { const r = await navigator.serviceWorker.ready; if (r.sync) await r.sync.register("jarvis-stuur"); } catch (e) {} }
async function voeg(k) { await bewaar({t: Date.now(), ...k}); meld(); achtergrond(); verwerk().catch(() => {}); }
return {voeg, verwerk, klussen, wis: async id => { await wis(id); meld(); }, zetSleutel, bij: (f, wie = "video") => { luister.set(wie, f); }, achtergrond, DEEL};
})();
