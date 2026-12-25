/** Fleet status pages: /aog and /maintenance (HTML; add ?format=json for JSON). Enterprise MRO-style layout (see ui.ts). */
import type { AogConfig, AogState, TrackedAircraft } from "./aog";
import type { AircraftState, MxConfig } from "./maintenance";
import { AUTO_AOG_NOTE_PREFIX } from "./auto-aog";
import { esc as escHtml, layout, type Tone } from "./ui";
import type { Defect } from "./defects";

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

/** Last flown sector per aircraft (kept by the cron) and live flights (vAMSYS flight map). */
export interface SectorLite {
  cs: string;
  dep: string;
  arr: string;
  off?: string | null;
  on?: string | null;
}
export interface LiveLite extends SectorLite {
  phase: number;
}

export interface BoardItem {
  id: number;
  reg: string;
  type: string;
  fleet: string;
  airline: string;
  status: Row["status"];
  label: string;
  detail: string;
  until?: string;
  nextCheck: string;
  real: string;
  tracked: boolean;
  /** Dispatch status badge. */
  dispatch: "NOGO" | "GOIF" | null;
  /** Priority letter: H high, M medium, L low, N none. */
  prio: "H" | "M" | "L" | "N";
  msgs: string[];
  hil: number;
  last: SectorLite | null;
  live: LiveLite | null;
}

/** Airline code from the vAMSYS fleet name. */
export const airlineOf = (fleet: string) =>
  /citilink/i.test(fleet) ? "CTV" : /pelita/i.test(fleet) ? "PAS" : /sriwijaya|bbn/i.test(fleet) ? "SJY" : /nam air/i.test(fleet) ? "NIH" : /cessna|tractor/i.test(fleet) ? "GA" : "GIA";

const PRIO_RANK = { H: 0, M: 1, L: 2, N: 3 } as const;

/** Card model: dispatch status, priority and top messages from status, maintenance and tech-log items. */
export function boardItems(rows: Row[], defects: Map<number, Defect[]>, last: Record<string, SectorLite>, live: Map<string, LiveLite>, now = Date.now()): BoardItem[] {
  return rows
    .map((r) => {
      const open = (defects.get(r.id) ?? []).filter((d) => d.status !== "closed");
      const nogoItems = open.filter((d) => d.status === "open");
      const hil = open.filter((d) => d.status === "hil");
      const overdue = hil.filter((d) => {
        const due = d.hil?.extended?.due ?? d.hil?.due;
        return due && Date.parse(due) < now;
      });
      const unavailable = r.status !== "Available";
      const dispatch: BoardItem["dispatch"] = unavailable || nogoItems.length || overdue.length ? "NOGO" : hil.length ? "GOIF" : null;
      const incident = r.status === "AOG (incident)" || /hard landing|strike|overweight/i.test(r.detail);
      const prio: BoardItem["prio"] =
        nogoItems.length || overdue.length || incident
          ? "H"
          : r.status === "Maintenance" || r.status === "Maintenance + AOG" || r.status === "AOG" || hil.some((d) => d.cat !== "NAI") || open.some((d) => d.repeat)
            ? "M"
            : hil.length || r.status === "Parked (staff)"
              ? "L"
              : "N";
      const msg = (d: Defect) => `${String(d.ata).padStart(2, "0")} - ${d.title.toUpperCase()}`;
      const msgs = [
        ...nogoItems.map(msg),
        ...(r.detail ? r.detail.split(" · ").map((x) => x.toUpperCase()) : []),
        ...hil.map((d) => `${msg(d)}${d.cat === "NAI" ? " (NAI)" : ` (MEL ${d.cat})`}`),
      ];
      const fleetName = r.fleet.split(" – ").slice(1).join(" – ");
      return {
        id: r.id,
        reg: r.registration,
        type: r.fleet.split(" – ")[0]!,
        fleet: fleetName,
        airline: airlineOf(fleetName),
        status: r.status,
        label: STATUS_LABEL[r.status],
        detail: r.detail,
        ...(r.until ? { until: r.until } : {}),
        nextCheck: r.nextCheck,
        real: r.realLastFlown,
        tracked: r.tracked,
        dispatch,
        prio,
        msgs,
        hil: hil.length,
        last: last[String(r.id)] ?? null,
        live: live.get(r.registration.toUpperCase()) ?? null,
      };
    })
    .sort((a, b) => PRIO_RANK[a.prio] - PRIO_RANK[b.prio] || (a.dispatch ? 0 : 1) - (b.dispatch ? 0 : 1) || a.reg.localeCompare(b.reg));
}

export function renderPage(
  title: string,
  rows: Row[],
  meta: { live: boolean; lastPoll: string | null; aogDays: number; board?: BoardItem[]; updated?: string },
  focus: "maintenance" | "aog",
): string {
  const items = meta.board ?? boardItems(rows, new Map(), {}, new Map());
  const avail = rows.filter((r) => r.status === "Available").length;
  const json = JSON.stringify({ items, focus, updated: meta.updated ?? new Date().toISOString() }).replace(/</g, "\\u003c");
  const types = [...new Set(items.map((i) => i.type))].sort();
  const airlines = [...new Set(items.map((i) => i.airline))].sort();
  const opt = (v: string, l = v) => `<option value="${escHtml(v)}">${escHtml(l)}</option>`;
  // Server-rendered fallback list (also what tests and no-JS clients see); the script re-renders the cards.
  const fallback = items
    .map(
      (i) =>
        `<li><a href="/afl/${encodeURIComponent(i.reg)}">${escHtml(i.reg)}</a> ${escHtml(i.label)}${i.status === "Available" ? ` <button class="btn" data-act="park" data-reg="${escHtml(i.reg)}">Park (AOG)</button>` : ""}${i.status === "Parked (staff)" || i.status === "AOG (incident)" ? ` <button class="btn" data-act="unpark" data-reg="${escHtml(i.reg)}">Release</button>` : ""}${i.status === "Maintenance" || i.status === "Maintenance + AOG" ? ` <button class="btn" data-act="release" data-id="${i.id}" data-reg="${escHtml(i.reg)}">End maintenance</button>` : ""}</li>`,
    )
    .join("");
  const body = `<style>${BOARD_CSS}</style>
<div class="fp">
<div class="tabs"><a href="/aog" class="${focus === "aog" ? "on" : ""}">Flights</a><a href="/maintenance" class="${focus === "maintenance" ? "on" : ""}">Operability</a></div>
<div class="filters">
<label class="pill">Airline<select id="f-airline"><option value="">All</option>${airlines.map((a) => opt(a)).join("")}</select></label>
<label class="pill">A/C Type<select id="f-type"><option value="">All</option>${types.map((t) => opt(t)).join("")}</select></label>
<label class="pill">Aircraft<input id="f-reg" placeholder="PK-…" size="7"></label>
<span class="sep"></span>
<label class="pill">Priority<select id="f-prio"><option value="">All</option>${opt("H", "High")}${opt("M", "Medium")}${opt("L", "Low")}${opt("N", "None")}</select></label>
<label class="pill">Dispatch<select id="f-disp"><option value="">All</option>${opt("NOGO", "NO GO")}${opt("GOIF", "GO IF")}${opt("GO", "GO")}</select></label>
<label class="pill">Ground movements<select id="f-live"><option value="">Displayed</option>${opt("live", "In flight only")}</select></label>
<span class="sep"></span>
<button class="reset" id="f-reset">⟲ Reset</button>
</div>
<div class="bar"><b id="count">${items.length} Aircraft</b><span class="upd">Last update ${escHtml((meta.updated ?? new Date().toISOString()).slice(11, 16))} UTC ✓</span>
<span class="kpi"><span data-k="available">${avail}</span> serviceable</span>
<span class="right"><label class="pill">Sort by<select id="f-sort">${opt("prio", "Priority")}${opt("reg", "Registration")}${opt("check", "Next check")}</select></label>
<span class="views"><button data-view="cards" class="on" title="Cards">▦</button><button data-view="list" title="Compact">☰</button></span></span></div>
<div class="board" id="board"><div class="cards" id="cards"><ul class="nojs">${fallback}</ul></div><aside class="detail" id="detail" hidden></aside></div>
<div id="msg" role="status"></div>
</div>
<script type="application/json" id="fp-data">${json}</script>`;
  return layout({ title, active: focus, live: meta.live, lastPoll: meta.lastPoll, body, script: BOARD_SCRIPT });
}

const BOARD_CSS = `
.wrap{max-width:none;padding:0}.fp{min-height:calc(100vh - 46px);display:flex;flex-direction:column}
.fp .tabs{background:#fff;display:flex;gap:4px;padding:0 18px;border-bottom:1px solid var(--line)}
.fp .tabs a{color:var(--ink);padding:9px 2px 7px;margin-right:14px;border-bottom:3px solid transparent;font-weight:500}.fp .tabs a.on{border-bottom-color:#8a1538}.fp .tabs a:hover{text-decoration:none}
.fp .filters{background:#fff;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 18px;border-bottom:1px solid var(--line)}
.pill{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:3px;padding:3px 6px 3px 9px;font-size:12px;font-weight:500;background:#fff;color:var(--ink)}
.pill select,.pill input{border:0;padding:2px 4px;font:inherit;font-weight:400;background:#00205b;color:#fff;border-radius:2px;outline:0}.pill input{background:#f0f2f5;color:var(--ink);width:80px}
.pill select option{background:#fff;color:#000}
.fp .sep{width:1px;height:22px;background:var(--line);margin:0 4px}
.reset{border:0;background:none;font:500 12px Roboto,sans-serif;color:var(--ink);cursor:pointer}
.fp .bar{display:flex;align-items:center;gap:14px;padding:10px 18px}.fp .bar b{font-size:14px}.fp .upd{color:var(--mute);font-style:italic;font-size:12px}
.fp .kpi{color:var(--mute);font-size:12px}.fp .bar .right{margin-left:auto;display:flex;gap:10px;align-items:center}
.views{display:inline-flex;border:1px solid var(--line);border-radius:3px;overflow:hidden}.views button{border:0;background:#fff;padding:3px 8px;cursor:pointer;font-size:14px}.views button.on{background:#00205b;color:#fff}
.board{display:flex;gap:14px;padding:0 18px 18px;align-items:flex-start;flex:1}
.cards{flex:1;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;align-content:start}
.board.open .cards{flex:0 0 250px;grid-template-columns:1fr;max-height:calc(100vh - 190px);overflow:auto;padding-right:4px}
.cards.list{grid-template-columns:1fr;gap:6px}
.card{background:#fff;border-radius:4px;box-shadow:0 1px 2px #0000001f,0 0 0 1px #0000000a;display:grid;grid-template-columns:44px 1fr;cursor:pointer;min-height:118px;transition:box-shadow .1s}
.card:hover{box-shadow:0 2px 8px #00000026}.card.sel{box-shadow:0 0 0 2px #00205b}.card.dim{opacity:.62}
.cards.list .card{min-height:0;grid-template-columns:44px 1fr}.cards.list .card .route,.cards.list .card .foot{display:none}
.card .side{display:flex;flex-direction:column;align-items:center;gap:10px;padding:12px 0 0 8px}
.disp{width:30px;height:30px;border-radius:3px;font:700 9.5px/10px Roboto,sans-serif;display:grid;place-items:center;text-align:center;color:#fff}
.disp.NOGO{background:#c8102e}.disp.GOIF{background:#8b95a5}
.prio{font:700 18px/1 Roboto,sans-serif;width:30px;text-align:center}.prio.H{color:#c8102e}.prio.M{color:#e87722}.prio.L{color:#b8a200}.prio.N{color:#a7adb8;background:#eef0f3;border-radius:3px;padding:5px 0}
.card .main{padding:10px 12px 8px 6px;display:flex;flex-direction:column;min-width:0}
.card .top{display:flex;justify-content:space-between;align-items:flex-start}.card .reg{font:700 15px Roboto,sans-serif;color:var(--ink)}
.card .flt{text-align:right}.card .flt b{display:block;font-size:13.5px}.card .flt small{color:var(--mute);font-size:11px}
.card .msgs{font-size:11.5px;color:var(--ink2);margin:4px 0 6px;line-height:1.35;text-transform:uppercase;min-height:16px}.card .msgs div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.card .msgs .more{color:var(--link);font-weight:500}
.route{display:grid;grid-template-columns:44px 1fr 44px;align-items:center;gap:6px;margin-top:auto;font:600 12px Roboto,sans-serif}
.route .a{text-align:left}.route .b{text-align:right;color:var(--mute)}.route small{display:block;font-weight:400;color:var(--mute);font-size:10.5px}
.track{position:relative;height:14px}.track:before{content:"";position:absolute;left:0;right:0;top:6px;border-top:2px dotted #c3c8d0}
.track .fill{position:absolute;left:0;top:6px;border-top:2px solid #1d2433}.track i{position:absolute;top:3px;width:8px;height:8px;border-radius:50%;background:#fff;border:2px solid #1d2433;transform:translateX(-50%)}
.track .pl{position:absolute;top:-3px;font-size:14px;transform:translateX(-50%) rotate(90deg);color:#1d2433}
.track .na{position:absolute;left:0;right:0;top:12px;text-align:center;font-size:9px;color:var(--mute);letter-spacing:.3px}
.card .foot{display:flex;justify-content:flex-end;gap:10px;padding-top:2px;color:var(--ink2);font-size:14px}.card .foot a{color:var(--ink2)}
.detail{flex:1;background:#fff;border-radius:4px;box-shadow:0 1px 2px #0000001f;min-width:0;max-height:calc(100vh - 190px);overflow:auto;position:sticky;top:56px}
.dh{background:#0f1f45;color:#fff;display:flex;align-items:center;gap:8px;padding:9px 14px;position:sticky;top:0;z-index:2}.dh h3{margin:0;font-size:14px;font-weight:600;flex:1}
.dh .b{border:1px solid #ffffffb0;background:none;color:#fff;font:600 11px Roboto,sans-serif;padding:4px 10px;border-radius:2px;cursor:pointer;text-transform:uppercase;letter-spacing:.3px}.dh .b:hover{background:#ffffff1a;text-decoration:none}
.dh .x{background:none;border:0;color:#fff;font-size:18px;cursor:pointer;padding:0 4px}
.dtabs{display:flex;gap:18px;padding:0 14px;border-bottom:1px solid var(--line)}.dtabs button{border:0;background:none;padding:10px 0 8px;font:500 12.5px Roboto,sans-serif;border-bottom:3px solid transparent;cursor:pointer;color:var(--ink)}.dtabs button.on{border-bottom-color:#8a1538;font-weight:700}
.dtab{padding:4px 0}.dtab table{width:100%;border-collapse:collapse;font-size:12px}.dtab th{text-align:left;font-weight:700;font-size:11px;padding:8px;border-bottom:1px solid var(--line);color:var(--ink)}
.dtab td{padding:9px 8px;border-bottom:1px solid var(--line2);vertical-align:middle}.dtab tr.f td:first-child{box-shadow:inset 3px 0 0 #8b95a5}
.occ{display:inline-flex;gap:3px;align-items:center}.occ i{width:5px;height:5px;border-radius:50%;background:#2b3445}.occ b{width:13px;height:13px;background:#8b95a5;color:#fff;font:700 8px/13px Roboto;text-align:center;border-radius:1px}.occ b.on{background:#1d2433}
.wf{display:inline-block;padding:5px 14px;font:700 11px Roboto,sans-serif;border-radius:2px;text-transform:none}.wf.review{background:#ffc72c;color:#1d2433}.wf.deferred{background:#dfe8f7;color:#00205b}.wf.closed{background:#eef0f3;color:#7a8191}
.kv2{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0;border-bottom:1px solid var(--line2)}.kv2>div{padding:10px 14px;border-right:1px solid var(--line2)}.kv2 .k{font-size:10.5px;color:var(--mute);text-transform:uppercase;letter-spacing:.4px}
.acts{display:flex;gap:8px;padding:12px 14px;flex-wrap:wrap}
.nojs{list-style:none;margin:0;padding:0}
#msg{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:#1d2433;color:#fff;padding:8px 14px;border-radius:3px;font-size:12.5px;display:none}
@media (max-width:820px){.board{flex-direction:column}.board.open .cards{flex:none;max-height:none;width:100%}.detail{position:static;max-height:none;width:100%}}`;

const BOARD_SCRIPT = String.raw`
(()=>{const D=JSON.parse(document.getElementById("fp-data").textContent),$=i=>document.getElementById(i);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const hm=iso=>iso?iso.slice(11,16):"";const dt=iso=>{if(!iso)return"";const d=new Date(iso);return d.getUTCDate()+" "+["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getUTCMonth()]+" "+d.getUTCFullYear()+" "+hm(iso)};
const PR={H:0,M:1,L:2,N:3};let sel=null,view="cards";
function pct(ph){return ph<=2?4:ph<=4?28:ph===5?52:ph<=7?74:ph===8?88:ph<=10?96:100}
function route(i){const f=i.live||i.last;if(!f)return '<div class="route"><span class="a">—</span><div class="track"><span class="na">NO AOC DATA</span></div><span class="b">—</span></div>';
const p=i.live?pct(i.live.phase):100;const pl=i.live&&i.live.phase>=3&&i.live.phase<=8;
return '<div class="route"><span class="a">'+esc(f.dep)+'<small>'+esc(hm(f.off))+'</small></span><div class="track"><span class="fill" style="width:'+p+'%"></span><i style="left:0"></i>'+(pl?'<span class="pl" style="left:'+p+'%">✈</span>':'<i style="left:'+p+'%"></i>')+(i.live?'':'<i style="left:100%"></i>')+'<span class="na" style="top:15px">'+(i.live?(pl?"AIRBORNE":i.live.phase<3?"OUT":"IN"):"")+'</span></div><span class="b">'+esc(f.arr)+'<small>'+(f.on?esc(hm(f.on))+" ON":i.live?"":"")+'</small></span></div>'}
function card(i){const f=i.live||i.last;const m=i.msgs.slice(0,2).map(x=>'<div>'+esc(x)+'</div>').join("")+(i.msgs.length>2?'<div class="more">+('+(i.msgs.length-2)+')</div>':'');
return '<div class="card'+(sel===i.reg?" sel":"")+(i.status==="Parked (staff)"?" dim":"")+'" data-reg="'+esc(i.reg)+'"><div class="side">'+(i.dispatch?'<span class="disp '+i.dispatch+'">'+(i.dispatch==="NOGO"?"NO<br>GO":"GO<br>IF")+'</span>':'<span style="height:30px"></span>')+'<span class="prio '+i.prio+'">'+i.prio+'</span></div>'+
'<div class="main"><div class="top"><span class="reg">'+esc(i.reg)+'</span><span class="flt"><b>'+esc(f?f.cs:i.type)+'</b><small>'+esc(f?dt(f.off||f.on):i.fleet)+'</small></span></div>'+
'<div class="msgs">'+(m||'<div style="color:#a7adb8">'+esc(i.type)+' · '+esc(i.fleet)+'</div>')+'</div>'+route(i)+
'<div class="foot"><a href="/afl/'+encodeURIComponent(i.reg)+'" title="e-AFL" onclick="event.stopPropagation()">📓</a><span title="'+esc(i.nextCheck)+'">🛠</span><span title="Real aircraft: '+esc(i.real)+'">🛰</span></div></div></div>'}
function filtered(){const a=$("f-airline").value,t=$("f-type").value,r=$("f-reg").value.toUpperCase().replace(/\s/g,""),p=$("f-prio").value,d=$("f-disp").value,l=$("f-live").value,s=$("f-sort").value;
let x=D.items.filter(i=>(!a||i.airline===a)&&(!t||i.type===t)&&(!r||i.reg.replace("-","").includes(r.replace("-","")))&&(!p||i.prio===p)&&(!d||(d==="GO"?!i.dispatch:i.dispatch===d))&&(!l||i.live));
if(D.focus==="maintenance"&&!p&&!d&&!r)x=x;
x.sort(s==="reg"?(a,b)=>a.reg.localeCompare(b.reg):s==="check"?(a,b)=>parseFloat(a.nextCheck.split(" in ")[1])-parseFloat(b.nextCheck.split(" in ")[1]):(a,b)=>PR[a.prio]-PR[b.prio]||(a.dispatch?0:1)-(b.dispatch?0:1)||a.reg.localeCompare(b.reg));return x}
function draw(){const x=filtered();$("count").textContent=x.length+" Aircraft";const c=$("cards");c.className="cards"+(view==="list"?" list":"");c.innerHTML=x.map(card).join("")||'<div style="color:#7a8191;padding:20px">No aircraft match these filters.</div>'}
["f-airline","f-type","f-reg","f-prio","f-disp","f-live","f-sort"].forEach(i=>$(i).addEventListener("input",draw));
$("f-reset").onclick=()=>{["f-airline","f-type","f-reg","f-prio","f-disp","f-live"].forEach(i=>$(i).value="");$("f-sort").value=D.focus==="maintenance"?"check":"prio";draw()};
document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>{view=b.dataset.view;document.querySelectorAll("[data-view]").forEach(x=>x.classList.toggle("on",x===b));draw()});
function toast(t){const m=$("msg");m.textContent=t;m.style.display="block";clearTimeout(toast.t);toast.t=setTimeout(()=>m.style.display="none",4000)}
const occ=(d,all)=>{const days=[];for(let k=14;k>=0;k--){const day=new Date(Date.now()-k*864e5).toISOString().slice(0,10);days.push(all.some(x=>x.ata===d.ata&&x.reportedAt.slice(0,10)===day))}
return '<span class="occ">'+days.map((h,k)=>k%5===4?'<b class="'+(h?"on":"")+'">'+(h?"1":"0")+'</b>':'<i style="opacity:'+(h?1:.35)+'"></i>').join("")+'</span>'};
async function open(reg){sel=reg;draw();const dv=$("detail");$("board").classList.add("open");dv.hidden=false;dv.innerHTML='<div class="dh"><h3>'+esc(reg)+'</h3></div><div style="padding:20px;color:#7a8191">Loading…</div>';
const r=await fetch("/api/aircraft/"+encodeURIComponent(reg));if(!r.ok){dv.innerHTML='<div class="dh"><h3>'+esc(reg)+'</h3><button class="x" id="dx">✕</button></div><div style="padding:20px">Could not load records.</div>';$("dx").onclick=close;return}
const a=await r.json(),i=D.items.find(x=>x.reg===reg)||{},f=i.live||i.last;const all=a.defects||[];
const faults=all.map(d=>{const st=d.status==="closed"?'<span class="wf closed">Closed</span>':d.status==="hil"?'<span class="wf deferred">Deferred</span>':'<span class="wf review">Review</span>';
const pr=d.status==="open"?"H":d.status==="hil"&&d.cat!=="NAI"?"M":d.status==="hil"?"L":"";const cls=d.cat==="NOGO"?"1":d.cat==="NAI"?"3":"2";
return '<tr class="'+(d.status!=="closed"?"f":"")+'"><td><span class="prio '+(pr||"N")+'" style="font-size:13px">'+(pr||"·")+'</span></td><td>'+esc(d.log)+" "+esc(d.seq)+"<br><small style='color:#7a8191'>"+esc(dt(d.reportedAt))+'</small></td><td>'+(d.cat==="NOGO"?"FAULT":d.log==="CML"?"CABIN":"WARN")+'</td><td>'+esc(d.title.toUpperCase())+'<br><small style="color:#7a8191">'+esc(d.complaint)+'</small></td><td>'+esc(d.fic)+'</td><td>'+occ(d,all)+'</td><td>'+cls+'</td><td>'+esc(d.log)+'</td><td><small>'+esc(d.ref)+'</small></td><td>'+st+'</td></tr>'}).join("");
const sys=i.detail?i.detail.split(" · ").map(t=>'<tr class="f"><td><span class="prio '+i.prio+'" style="font-size:13px">'+i.prio+'</span></td><td>STATUS<br><small style="color:#7a8191">'+esc(i.until?"until "+dt(i.until):"")+'</small></td><td>WARN</td><td>MAINTENANCE STATUS<br><small style="color:#7a8191">'+esc(t.toUpperCase())+'</small></td><td>'+(/landing|strike|pitch/i.test(t)?"0550":/check/i.test(t)?"0520":"0500")+'</td><td>—</td><td>1</td><td>SYSTEM</td><td>-</td><td><span class="wf review">Review</span></td></tr>').join(""):"";
const mx=a.mx,checks=(a.checks||[]).map(c=>'<div><div class="k">'+esc(c.name)+'</div><b>'+c.hours.toFixed(1)+' FH / '+c.cycles+' CY</b> since<br><small>due in '+Math.max(0,c.everyHours-c.hours).toFixed(1)+' FH / '+Math.max(0,c.everyCycles-c.cycles)+' CY</small></div>').join("");
const hist=[...(mx&&mx.inMx?[mx.inMx]:[]),...((mx&&mx.history)||[])].map(h=>'<tr><td>'+esc(dt(h.from))+'</td><td>'+esc(dt(h.until))+'</td><td>'+esc(h.reason)+'</td></tr>').join("")+(a.aogLog||[]).map(e=>'<tr><td>'+esc(dt(e.at))+'</td><td>'+(e.kind==="aog"?"AOG":"Released")+'</td><td>'+esc(e.reason||"")+'</td></tr>').join("");
const act=i.status==="Available"?'<button class="b" data-act="park" data-reg="'+esc(reg)+'">Park</button>':(i.status==="Parked (staff)"||i.status==="AOG (incident)")?'<button class="b" data-act="unpark" data-reg="'+esc(reg)+'">Release</button>':(i.status||"").startsWith("Maintenance")?'<button class="b" data-act="release" data-id="'+i.id+'" data-reg="'+esc(reg)+'">End MX</button>':'';
dv.innerHTML='<div class="dh"><h3>'+esc(reg)+' ('+esc(i.type)+')'+(f?' and '+esc(f.cs):'')+'</h3><a class="b" href="/afl/'+encodeURIComponent(reg)+'">e-AFL</a>'+act+'<button class="x" id="dx" title="Close">✕</button></div>'+
'<div class="kv2"><div><div class="k">Status</div><b>'+esc(i.label)+'</b>'+(i.until?'<br><small>until '+esc(dt(i.until))+' UTC</small>':'')+'</div><div><div class="k">Dispatch</div><b>'+(i.dispatch==="NOGO"?"NO GO":i.dispatch==="GOIF"?"GO IF ("+i.hil+" HIL)":"GO")+'</b></div><div><div class="k">Real aircraft (ADS-B)</div>'+esc(i.real)+'</div><div><div class="k">'+(i.live?"Live flight":"Last sector")+'</div>'+(f?esc(f.cs)+" "+esc(f.dep)+"–"+esc(f.arr)+(f.on?"<br><small>on blocks "+esc(dt(f.on))+"</small>":""):"—")+'</div></div>'+
'<div class="dtabs"><button class="on" data-t="t1">Fault cases ('+(all.filter(d=>d.status!=="closed").length+(i.detail?i.detail.split(" · ").length:0))+')</button><button data-t="t2">Maintenance</button><button data-t="t3">AOG &amp; history</button></div>'+
'<div class="dtab" id="t1">'+(faults||sys?'<table><thead><tr><th>P.</th><th>Event date ↓</th><th>Type</th><th>Message</th><th>FIC</th><th>Occurrence history (15 d)</th><th>Class</th><th>Source</th><th>Identifiers</th><th>Workflow status</th></tr></thead><tbody>'+sys+faults+'</tbody></table>':'<div style="padding:18px;color:#7a8191">No fault cases. Write-ups from the AML/CML appear here.</div>')+'</div>'+
'<div class="dtab" id="t2" hidden><div class="kv2">'+checks+'</div><div style="padding:10px 14px;color:#4a5263">'+esc(i.nextCheck)+'</div></div>'+
'<div class="dtab" id="t3" hidden>'+(hist?'<table><thead><tr><th>From</th><th>Until / event</th><th>Detail</th></tr></thead><tbody>'+hist+'</tbody></table>':'<div style="padding:18px;color:#7a8191">No maintenance or AOG history.</div>')+'</div>';
$("dx").onclick=close;dv.querySelectorAll("[data-t]").forEach(b=>b.onclick=()=>{dv.querySelectorAll("[data-t]").forEach(x=>x.classList.toggle("on",x===b));dv.querySelectorAll(".dtab").forEach(t=>t.hidden=t.id!==b.dataset.t)})}
function close(){sel=null;$("detail").hidden=true;$("board").classList.remove("open");draw()}
$("cards").addEventListener("click",e=>{const c=e.target.closest(".card");if(c)open(c.dataset.reg)});
async function call(path,regs,note){const q=new URLSearchParams({regs:regs.join(",")});if(note)q.set("note",note);const r=await fetch(path+"?"+q,{method:"POST"});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.status);return j}
document.addEventListener("click",async e=>{const b=e.target.closest("button[data-act]");if(!b)return;e.stopPropagation();const reg=b.dataset.reg,a=b.dataset.act;
try{if(a==="park"){const n=prompt("Declare "+reg+" AOG (hidden in Phoenix). Optional note:","");if(n===null)return;await call("/aog/park",[reg],n);toast(reg+" parked. Reloading…")}
else if(a==="unpark"){if(!confirm("Release "+reg+" back to service?"))return;await call("/aog/unpark",[reg]);toast(reg+" released. Reloading…")}
else if(a==="release"){if(!confirm("End maintenance for "+reg+" now?"))return;const r=await fetch("/maintenance/"+b.dataset.id+"/release",{method:"POST"});if(!r.ok)throw new Error(r.status);toast(reg+" back from maintenance. Reloading…")}
setTimeout(()=>location.reload(),900)}catch(err){toast("Failed: "+err.message)}});
if(D.focus==="maintenance")$("f-sort").value="check";
draw();const h=location.hash.slice(1);if(h&&D.items.some(i=>i.reg===h))open(h)})();`;
