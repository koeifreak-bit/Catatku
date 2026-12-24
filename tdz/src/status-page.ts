/** Fleet status pages: /aog and /maintenance (HTML; add ?format=json for JSON). Enterprise MRO-style layout (see ui.ts). */
import type { AogConfig, AogState, TrackedAircraft } from "./aog";
import type { AircraftState, MxConfig } from "./maintenance";
import { AUTO_AOG_NOTE_PREFIX } from "./auto-aog";
import { esc as escHtml, layout, tag, utc, type Tone } from "./ui";

export interface Row {
  id: number;
  registration: string;
  fleet: string;
  status: "Available" | "Maintenance" | "AOG" | "AOG (incident)" | "Parked (staff)" | "Maintenance + AOG";
  detail: string;
  until?: string;
  nextCheck: string;
  realLastFlown: string;
  tracked: boolean;
  /** For sorting: last real flight (0 = never seen). */
  lastTs: number;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const fmt = (iso?: string | null) => (iso ? iso.slice(0, 16).replace("T", " ") + "Z" : "–");
const ago = (iso: string, now: number) => {
  const h = (now - new Date(iso).getTime()) / 3600_000;
  return h < 1 ? "< 1 h ago" : h < 48 ? `${Math.round(h)} h ago` : `${(h / 24).toFixed(1)} days ago`;
};

export function buildRows(aircraft: TrackedAircraft[], mx: Map<number, AircraftState>, aog: AogState, mxCfg: MxConfig, aogCfg: AogConfig, now = Date.now()): Row[] {
  const a = mxCfg.checks[0]!;
  return aircraft
    .map((ac) => {
      const m = mx.get(ac.id);
      const g = aog.aog[String(ac.id)];
      const inMx = Boolean(m?.inMx);
      const status: Row["status"] = inMx && g ? "Maintenance + AOG" : inMx ? "Maintenance" : g?.manual ? (g.note?.startsWith(AUTO_AOG_NOTE_PREFIX) ? "AOG (incident)" : "Parked (staff)") : g ? "AOG" : "Available";
      const since = m?.since[a.name] ?? { hours: 0, cycles: 0 };
      const last = aog.lastAirborne[String(ac.id)];
      const details: string[] = [];
      if (inMx) details.push(m!.inMx!.reason);
      if (g?.manual) {
        details.push(
          g.note?.startsWith(AUTO_AOG_NOTE_PREFIX)
            ? `${g.note.slice(AUTO_AOG_NOTE_PREFIX.length).trim()} (since ${g.since.slice(0, 10)})${g.until ? `, auto-release ${fmt(g.until)}` : ""}`
            : `Declared AOG by staff since ${g.since.slice(0, 10)}${g.note ? `: ${g.note}` : ""}`,
        );
      } else if (g) details.push(`Real aircraft not flown since ${g.lastFlown.slice(0, 10)}`);
      return {
        id: ac.id,
        registration: ac.registration,
        fleet: ac.fleetCode ? `${ac.fleetCode} – ${ac.fleetName ?? ""}` : String(ac.fleetId),
        status,
        detail: details.join(" · "),
        until: m?.inMx?.until,
        nextCheck: `${a.name} in ${Math.max(0, a.everyHours - since.hours).toFixed(1)} h / ${Math.max(0, a.everyCycles - since.cycles)} cycles`,
        realLastFlown: !ac.hex
          ? "not tracked (no hex code)"
          : last && aog.seen?.[String(ac.id)]
            ? ago(last, now)
            : `not seen yet (tracking since ${fmt(last ?? aog.feedHealthySince)})`,
        lastTs: ac.hex && last && aog.seen?.[String(ac.id)] ? new Date(last).getTime() : 0,
        tracked: Boolean(ac.hex),
      };
    })
    .sort((x, y) => (x.status === y.status ? x.fleet.localeCompare(y.fleet) || x.registration.localeCompare(y.registration) : x.status === "Available" ? 1 : y.status === "Available" ? -1 : x.status.localeCompare(y.status)));
}


export const STATUS_TONE: Record<Row["status"], Tone> = {
  Available: "ok",
  Maintenance: "warn",
  AOG: "crit",
  "AOG (incident)": "crit",
  "Parked (staff)": "hold",
  "Maintenance + AOG": "crit",
};
export const STATUS_LABEL: Record<Row["status"], string> = {
  Available: "Serviceable",
  Maintenance: "In maintenance",
  AOG: "AOG",
  "AOG (incident)": "AOG – incident",
  "Parked (staff)": "Parked",
  "Maintenance + AOG": "Maint. + AOG",
};

export function renderPage(title: string, rows: Row[], meta: { live: boolean; lastPoll: string | null; aogDays: number }, focus: "maintenance" | "aog"): string {
  const count = (f: (r: Row) => boolean) => rows.filter(f).length;
  const avail = count((r) => r.status === "Available");
  const mx = count((r) => r.status.includes("Maintenance"));
  const aog = count((r) => r.status === "AOG" || r.status === "AOG (incident)" || r.status === "Maintenance + AOG");
  const parked = count((r) => r.status === "Parked (staff)");
  const untracked = count((r) => !r.tracked);
  const pct = rows.length ? ((avail / rows.length) * 100).toFixed(1) : "0.0";
  const fleets = [...new Set(rows.map((r) => r.fleet.split(" – ")[0]!))].sort();

  const action = (r: Row) => {
    if (focus === "aog") {
      if (r.status === "Parked (staff)") return `<button class="btn" data-act="unpark" data-reg="${escHtml(r.registration)}">Unpark</button>`;
      if (r.status === "AOG (incident)") return `<button class="btn" data-act="unpark" data-reg="${escHtml(r.registration)}">Release now</button>`;
      if (r.status === "AOG" || r.status === "Maintenance + AOG") return `<span class="dim">Lifts when real aircraft flies</span>`;
      return `<button class="btn" data-act="park" data-reg="${escHtml(r.registration)}">Park (AOG)</button>`;
    }
    if (r.status === "Maintenance" || r.status === "Maintenance + AOG")
      return `<button class="btn" data-act="release" data-id="${r.id}" data-reg="${escHtml(r.registration)}">End maintenance</button>`;
    return "";
  };

  const body = rows
    .map((r) => {
      const [code, ...rest] = r.fleet.split(" – ");
      return `<tr data-status="${escHtml(r.status)}" data-fleet="${escHtml(code)}">
<td><a class="reg mono" href="/afl/${encodeURIComponent(r.registration)}" title="Open e-AFL">${escHtml(r.registration)}</a></td>
<td><span class="mono">${escHtml(code)}</span> <span class="dim">${escHtml(rest.join(" – "))}</span></td>
<td>${tag(STATUS_LABEL[r.status], STATUS_TONE[r.status])}</td>
<td>${escHtml(r.detail || "—")}</td>
<td class="mono">${r.until ? escHtml(utc(r.until)) : "—"}</td>
<td>${escHtml(focus === "aog" ? r.realLastFlown : r.nextCheck)}</td>
<td class="dim">${escHtml(focus === "aog" ? r.nextCheck : r.realLastFlown)}</td>
<td>${action(r)}</td></tr>`;
    })
    .join("");

  const cols = focus === "aog" ? ["Real aircraft (ADS-B)", "Next A-check"] : ["Next A-check", "Real aircraft (ADS-B)"];
  const html = `
<div class="crumbs">Fleet Technical Services / ${focus === "aog" ? "Fleet status" : "Maintenance"}</div>
<div class="head"><div><h1>${focus === "aog" ? "Fleet status & AOG" : "Maintenance status"}</h1>
<div class="sub">${rows.length} aircraft · historic fleets excluded · AOG after ${meta.aogDays} days without a real-world flight</div></div>
<div><a class="btn" href="?format=json">Export JSON</a></div></div>
<div class="strip">
<div><div class="k">Fleet</div><div class="v">${rows.length}<small>${pct}% serviceable</small></div></div>
<div><div class="k">Serviceable</div><div class="v" data-k="available">${avail}</div></div>
<div><div class="k">In maintenance</div><div class="v">${mx}</div></div>
<div><div class="k">AOG</div><div class="v">${aog}</div></div>
<div><div class="k">Parked</div><div class="v">${parked}</div></div>
<div><div class="k">No ADS-B hex</div><div class="v">${untracked}</div></div>
</div>
<section class="panel">
<div class="ph"><h2>Aircraft</h2><span class="meta" id="count">${rows.length} shown</span></div>
<div class="tools">
<input type="search" id="q" placeholder="Registration, type, reason…" aria-label="Filter">
<select id="fs" aria-label="Status"><option value="">All statuses</option>${(Object.keys(STATUS_LABEL) as Row["status"][]).map((s) => `<option value="${escHtml(s)}">${escHtml(STATUS_LABEL[s])}</option>`).join("")}</select>
<select id="ff" aria-label="Type"><option value="">All types</option>${fleets.map((f) => `<option>${escHtml(f)}</option>`).join("")}</select>
${focus === "aog" ? `<details class="bulk"><summary>Park several aircraft</summary><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><input id="bulk" placeholder="PK-GFH GFG GTD …" style="min-width:260px"><input id="note" placeholder="Note (optional)"><button class="btn pri" id="bulkpark">Park all</button></div></details>` : ""}
<span id="msg" role="status"></span>
</div>
<div class="scroll"><table class="grid"><thead><tr><th>Registration</th><th>Type</th><th>Status</th><th>Reason</th><th>Release (UTC)</th><th>${cols[0]}</th><th>${cols[1]}</th><th></th></tr></thead>
<tbody>${body}</tbody></table></div>
<div class="note">Select a registration to open its e-AFL (sector log, defects, maintenance history).</div>
</section>`;
  return layout({ title, active: focus, live: meta.live, lastPoll: meta.lastPoll, body: html, script: SCRIPT });
}

const SCRIPT = `
const $=(i)=>document.getElementById(i),msg=$("msg");
function filter(){const q=$("q").value.toLowerCase(),s=$("fs").value,f=$("ff").value;let n=0;
for(const r of document.querySelectorAll("tbody tr")){const ok=(!q||r.textContent.toLowerCase().includes(q))&&(!s||r.dataset.status===s)&&(!f||r.dataset.fleet===f);r.hidden=!ok;if(ok)n++}
$("count").textContent=n+" shown"}
["q","fs","ff"].forEach(i=>$(i).addEventListener("input",filter));
async function call(path,regs,note){let left=regs,done=[],bad=[];
for(let i=0;i<10&&left.length;i++){const q=new URLSearchParams({regs:left.join(",")});if(note)q.set("note",note);
const r=await fetch(path+"?"+q,{method:"POST"});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.status);
done.push(...(j.parked||j.released||[]));bad.push(...(j.notFound||[]),...(j.notParked||[]));left=j.remaining||[]}
return{done,bad}}
async function run(b,fn){b.disabled=true;msg.textContent="Working…";try{msg.textContent=(await fn())+" Reloading…";setTimeout(()=>location.reload(),900)}catch(e){msg.textContent="Failed: "+e.message;b.disabled=false}}
document.addEventListener("click",e=>{const b=e.target.closest("button[data-act]");
if(b){const reg=b.dataset.reg,a=b.dataset.act;
if(a==="park"){const n=prompt("Declare "+reg+" AOG (hide in Phoenix). Optional note:","");if(n===null)return;run(b,async()=>{const r=await call("/aog/park",[reg],n);return "Parked "+(r.done.join(", ")||"nothing")+"."})}
else if(a==="unpark"){if(!confirm("Release "+reg+" back to service?"))return;run(b,async()=>{const r=await call("/aog/unpark",[reg]);return "Released "+(r.done.join(", ")||"nothing")+"."})}
else if(a==="release"){if(!confirm("End maintenance for "+reg+" now?"))return;run(b,async()=>{const r=await fetch("/maintenance/"+b.dataset.id+"/release",{method:"POST"});if(!r.ok)throw new Error(r.status);return reg+" released."})}}
if(e.target.id==="bulkpark"){const regs=$("bulk").value.split(/[\\s,;]+/).filter(Boolean);if(!regs.length){msg.textContent="Enter registrations first.";return}
run(e.target,async()=>{const r=await call("/aog/park",regs,$("note").value);return "Parked "+r.done.length+(r.bad.length?" · not found: "+r.bad.join(", "):"")+"."})}});
`;
