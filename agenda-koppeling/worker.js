/* Doorgeefluik tussen de Jarvis-app op Nathans telefoon en zijn eigen Apple-agenda (iCloud).
   Een website mag zelf niet bij iCloud. Dit stukje draait in zijn eigen gratis Cloudflare-account en doet alleen dat.
   Geheimen (staan in Cloudflare, nooit in deze code): APPLE_ID, APPLE_WACHTWOORD (app-specifiek) en APP_SLEUTEL. */
const NS = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/"';
const fout = (soort, tekst) => Object.assign(new Error(tekst), {soort});
const MELD = {401: ["inlog", "Apple weigert het wachtwoord. Kijk in Cloudflare of je Apple ID en app-wachtwoord kloppen."], 403: ["mag", "In deze agenda mag Jarvis niets veranderen."], 404: ["weg", "Deze afspraak bestaat niet meer."],
  410: ["weg", "Deze afspraak bestaat niet meer."], 412: ["anders", "Deze afspraak is net ergens anders gewijzigd."], 409: ["anders", "Deze afspraak is net ergens anders gewijzigd."], 429: ["druk", "iCloud is even te druk."], 503: ["druk", "iCloud is even te druk."]};
const status = n => fout(...(MELD[n] || ["fout", "iCloud gaf fout " + n + "."]));

/* kleine XML-lezer: we hebben alleen een paar vakjes nodig */
const uitXml = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x?[0-9a-f]+|\w+);/gi, (h, cd, e) => cd !== undefined ? cd : e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ({lt: "<", gt: ">", amp: "&", quot: '"', apos: "'"})[e] ?? h);
const vakRe = {}, vakken = (x, n) => [...x.matchAll(vakRe[n] ||= new RegExp(`<(?:[\\w.-]+:)?${n}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${n}\\s*>)`, "g"))].map(m => m[1] || "");
const vak = (x, n) => { const v = vakken(x, n)[0]; return v === undefined ? "" : uitXml(v).trim(); };
const heeft = (x, n) => new RegExp(`<(?:[\\w.-]+:)?${n}[\\s/>]`).test(x);

async function vraag(env, method, url, {body, depth, type, extra} = {}) {
  for (let n = 0; n < 5; n++) {
    const h = {Authorization: "Basic " + btoa(String.fromCharCode(...new TextEncoder().encode(env.APPLE_ID.trim() + ":" + env.APPLE_WACHTWOORD.replace(/\s/g, "")))), "User-Agent": "Jarvis/1.0", ...extra};
    if (depth) h.Depth = depth;
    if (body) h["Content-Type"] = type || "application/xml; charset=utf-8";
    let r;
    try { r = await fetch(url, {method, headers: h, body, redirect: "manual"}); } catch (e) { throw fout("net", "Geen verbinding met iCloud."); }
    const naar = r.status >= 300 && r.status < 400 && r.headers.get("Location");
    if (!naar) return r;
    url = new URL(naar, url).href; mag(env, url);
  }
  throw fout("fout", "iCloud blijft doorsturen.");
}
// het wachtwoord gaat alleen naar iCloud van Apple
function mag(env, url) { const u = new URL(url); if (env.TEST_ROOT ? u.origin !== new URL(env.TEST_ROOT).origin : u.protocol !== "https:" || !/^([a-z0-9-]+\.)?icloud\.com$/.test(u.hostname)) throw fout("mag", "Dit adres hoort niet bij iCloud."); }
const lees = async (r, goed = 207) => { if (r.status !== goed) throw status(r.status); return r.text(); };

let thuis = null;
async function map(env) {
  if (thuis && thuis.id === env.APPLE_ID) return thuis.url;
  const root = env.TEST_ROOT || "https://caldav.icloud.com/", prop = p => `<?xml version="1.0"?><d:propfind ${NS}><d:prop>${p}</d:prop></d:propfind>`;
  const wie = vak(vakken(await lees(await vraag(env, "PROPFIND", root, {depth: "0", body: prop("<d:current-user-principal/>")})), "current-user-principal")[0] || "", "href");
  if (!wie) throw fout("inlog", "Apple herkent deze Apple ID niet.");
  const p = new URL(wie, root).href; mag(env, p);
  const h = vak(vakken(await lees(await vraag(env, "PROPFIND", p, {depth: "0", body: prop("<c:calendar-home-set/>")})), "calendar-home-set")[0] || "", "href");
  if (!h) throw fout("fout", "Geen agenda-map gevonden.");
  const url = new URL(h, p).href.replace(/\/*$/, "/"); mag(env, url); thuis = {id: env.APPLE_ID, url}; return url;
}
function adres(home, pad) {
  const h = new URL(home); let u; try { u = new URL(String(pad), home); } catch (e) { u = null; }
  if (!u || u.origin !== h.origin || !u.pathname.startsWith(h.pathname) || /\.\.|%2e/i.test(String(pad))) throw fout("mag", "Dit adres hoort niet bij je agenda.");
  return u.href;
}
async function doe(env, d) {
  const home = await map(env);
  if (d.op === "agendas") {
    const x = await lees(await vraag(env, "PROPFIND", home, {depth: "1", body: `<?xml version="1.0"?><d:propfind ${NS}><d:prop><d:displayname/><d:resourcetype/><d:sync-token/><cs:getctag/><a:calendar-color/><a:calendar-order/><c:supported-calendar-component-set/><d:current-user-privilege-set/></d:prop></d:propfind>`}));
    return {agendas: vakken(x, "response").filter(r => heeft(vakken(r, "resourcetype")[0] || "", "calendar") && (!heeft(r, "comp") || /name=["']VEVENT["']/.test(r))).map(r => { const p = vakken(r, "current-user-privilege-set")[0];
      return {u: vak(r, "href"), naam: vak(r, "displayname") || "Agenda", kleur: vak(r, "calendar-color"), orde: vak(r, "calendar-order"), tag: vak(r, "getctag") || vak(r, "sync-token"), schrijf: !p || ["write", "write-content", "all"].some(k => heeft(p, k))}; }), standaard: ""};
  }
  const url = adres(home, d.u);
  if (d.op === "haal") {
    if (!/^(\d{8}T\d{6}Z){2}$/.test("" + d.van + d.tot)) throw fout("fout", "Verkeerde periode.");
    const x = await lees(await vraag(env, "REPORT", url, {depth: "1", body: `<?xml version="1.0"?><c:calendar-query ${NS}><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${d.van}" end="${d.tot}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`}));
    return {items: vakken(x, "response").map(r => ({h: vak(r, "href"), e: vak(r, "getetag"), ics: vak(r, "calendar-data")})).filter(i => i.ics)};
  }
  if (!new URL(url).pathname.endsWith(".ics")) throw fout("mag", "Dit is geen afspraak.");
  let r;
  if (d.op === "zet") {
    if (!/^BEGIN:VCALENDAR/.test(d.ics || "") || d.ics.length > 900000) throw fout("fout", "Deze afspraak klopt niet.");
    r = await vraag(env, "PUT", url, {body: d.ics, type: "text/calendar; charset=utf-8", extra: d.e ? {"If-Match": d.e} : {"If-None-Match": "*"}});
    if (![200, 201, 204].includes(r.status)) throw status(r.status);
  } else if (d.op === "weg") {
    r = await vraag(env, "DELETE", url, {extra: d.e ? {"If-Match": d.e} : {}});
    if (![200, 204, 404, 410].includes(r.status)) throw status(r.status);
  } else throw fout("fout", "Dit ken ik niet.");
  return {};
}
const hash = async s => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function zelfde(a, b) { const [x, y] = [await hash(a), await hash(b)]; let v = 0; for (let i = 0; i < 32; i++) v |= x[i] ^ y[i]; return v === 0; }

export default {
  async fetch(req, env) {
    const kop = {"Access-Control-Allow-Origin": env.APP || "https://nathanbuitenhuis.github.io", "Access-Control-Allow-Headers": "authorization,content-type", "Access-Control-Allow-Methods": "POST", "Access-Control-Max-Age": "86400", "Cache-Control": "no-store", Vary: "Origin"};
    const uit = (d, s = 200) => Response.json(d, {status: s, headers: kop});
    if (req.method === "OPTIONS") return new Response(null, {status: 204, headers: kop});
    if (req.method !== "POST") return new Response("De agenda-koppeling van Jarvis werkt.", {headers: {...kop, "Content-Type": "text/plain; charset=utf-8"}});
    try {
      if (!env.APPLE_ID || !env.APPLE_WACHTWOORD || (env.APP_SLEUTEL || "").trim().length < 20) throw fout("los", "In Cloudflare mist nog een van de drie geheimen.");
      if (!await zelfde((req.headers.get("Authorization") || "").replace(/^Bearer /, ""), env.APP_SLEUTEL.trim())) return uit({soort: "sleutel", fout: "De sleutel in Cloudflare is anders dan die in de app."}, 401);
      return uit(await doe(env, await req.json()));
    } catch (e) { if (e.soort === "inlog") thuis = null; return uit({soort: e.soort || "fout", fout: e.soort ? e.message : "Er ging iets mis bij de agenda-koppeling."}); }
  }
};
