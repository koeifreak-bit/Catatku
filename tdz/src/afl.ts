/**
 * e-AFL: electronic Aircraft Flight & Technical Log for one aircraft (GET /afl/<registration>).
 * Built from vAMSYS PIREPs of the aircraft plus what this Worker already knows (TDZ/CDA results,
 * maintenance periods, AOG state and log). Read-only.
 */
import type { AogEvent, AogState, TrackedAircraft } from "./aog";
import type { AircraftState, MxConfig, MxPeriod } from "./maintenance";
import type { Result } from "./process";
import type { PirepSummary } from "./vamsys";
import { matchAutoAog } from "./auto-aog";
import { etopsStatus, type Defect as TechLogItem, type Fault } from "./defects";
import { ATA, fmtAta } from "./ata";
import { BBN_CSS, bbnPages, operatorFor, renderBbnPage } from "./afml-bbn";
import { ACTION_SCRIPT, HIL_HEAD, hilRows, RECORD_CSS, SLIP_HEAD, slipRows } from "./defects-page";
import { STATUS_LABEL, STATUS_TONE, type Row } from "./status-page";
import { esc, hhmm, layout, tag, utc, utcDate, type Tone } from "./ui";

export interface AflInput {
  aircraft: TrackedAircraft;
  row: Row;
  pireps: PirepSummary[];
  /** Worker results by PIREP id (TDZ, CDA, pilot, fuel, vAMSYS scores). */
  results: Map<number, Result>;
  airports: Record<string, string>;
  pilots: Record<string, string>;
  mx: AircraftState | null;
  aog: AogState;
  aogLog: AogEvent[];
  mxCfg: MxConfig;
  live: boolean;
  lastPoll: string | null;
  now?: number;
  /** Pilot write-ups (tech log items) and the fault catalogue for the report form. */
  defects?: TechLogItem[];
  faults?: Fault[];
  msg?: string | null;
  /** TM-001 page to show (PIREP id); default the latest. */
  page?: number | null;
}

export interface Sector {
  pirepId: number;
  date: string;
  flight: string;
  from: string;
  to: string;
  offBlocks?: string | null;
  onBlocks?: string | null;
  blockSec?: number | null;
  flightSec?: number | null;
  fuelKg?: number | null;
  rate?: number | null;
  g?: number | null;
  tdz?: string;
  tdzTone?: Tone;
  pilot: string;
  status: string;
  takeoff?: string | null;
  landing?: string | null;
  fromIata?: string;
  toIata?: string;
  /** From the Worker's fuel check (ACARS takeoff / landing fuel). */
  fuelTakeoffKg?: number | null;
  fuelLandingKg?: number | null;
}

export interface Defect {
  ref: string;
  date: string;
  pirepId: number;
  flight: string;
  category: "Structural" | "Landing" | "Operations" | "Fuel" | "Inspection";
  description: string;
  action: string;
  open: boolean;
}

export interface HistoryItem {
  from: string;
  until?: string;
  kind: string;
  reason: string;
  tone: Tone;
}

const SKIP = new Set(["rejected", "invalidated", "invalid"]);
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export function buildAfl(input: AflInput) {
  const now = input.now ?? Date.now();
  const apt = (id?: number | null) => (id == null ? "—" : input.airports[String(id)] ?? `#${id}`);
  const hard = [...input.mxCfg.hardLanding].sort((a, b) => a.rateFpm - b.rateFpm); // most severe first
  const mxByPirep = new Map<number, MxPeriod>();
  for (const p of [...(input.mx?.history ?? []), ...(input.mx?.inMx ? [input.mx.inMx] : [])]) if (p.pirepId) mxByPirep.set(p.pirepId, p);

  const sectors: Sector[] = [];
  const defects: Defect[] = [];
  for (const p of input.pireps) {
    const r = input.results.get(p.id);
    const flight = p.callsign || p.flight_number || "—";
    const date = p.on_blocks_time ?? p.landing_time ?? p.created_at ?? "";
    const pilot = r?.pilot?.name || r?.pilot?.username || (p.pilot_id != null ? input.pilots[String(p.pilot_id)] : undefined) || "—";
    sectors.push({
      pirepId: p.id,
      date,
      flight,
      from: apt(p.departure_airport_id),
      to: apt(p.arrival_airport_id),
      offBlocks: p.off_blocks_time,
      onBlocks: p.on_blocks_time,
      blockSec: p.block_length,
      flightSec: p.flight_length,
      fuelKg: p.fuel_used,
      rate: p.landing_rate,
      g: p.landing_g,
      tdz: r?.score ? `${Math.round(r.score.distM)} m · ${r.score.label}` : undefined,
      tdzTone: r?.score ? (r.score.points > 0 ? "ok" : r.score.points < 0 ? "crit" : "mute") : undefined,
      pilot,
      status: p.status,
      takeoff: p.departure_time,
      landing: p.landing_time,
      fromIata: p.departure_airport_id != null ? input.airports[`i:${p.departure_airport_id}`] || undefined : undefined,
      toIata: p.arrival_airport_id != null ? input.airports[`i:${p.arrival_airport_id}`] || undefined : undefined,
      fuelTakeoffKg: r?.fuel?.takeoffKg ?? null,
      fuelLandingKg: r?.fuel?.landingKg ?? null,
    });

    // Rejected PIREPs: aircraft events don't count (as in maintenance), but crew/ops reports still appear.
    const counts = !SKIP.has(p.status);
    let n = 0;
    const add = (d: Omit<Defect, "ref" | "date" | "pirepId" | "flight">) =>
      defects.push({ ref: `TL-${p.id}-${++n}`, date, pirepId: p.id, flight, ...d });
    const mxp = mxByPirep.get(p.id);
    const mxAction = (fallback: string) =>
      mxp ? `${mxp.reason}: aircraft withdrawn ${utc(mxp.from)} – ${utc(mxp.until)} UTC` : fallback;
    const mxOpen = mxp ? new Date(mxp.until).getTime() > now : false;

    const rate = p.landing_rate ?? 0;
    const g = p.landing_g ?? 0;
    const hl = counts ? hard.find((h) => rate <= h.rateFpm || g >= h.g) : undefined;
    if (hl)
      add({
        category: "Landing",
        description: `${hl.name.replace(/ inspection$/, "")} reported: ${Math.round(rate)} fpm, ${g.toFixed(2)} g (limit ${hl.rateFpm} fpm / ${hl.g} g).`,
        action: mxAction(`${hl.name} required (${hl.durationH} h).`),
        open: mxOpen,
      });
    for (const m of counts ? matchAutoAog(r?.scores) : []) {
      const ev = input.aogLog.find((e) => e.kind === "aog" && e.aircraftId === input.aircraft.id && e.reason?.includes(m.label));
      add({
        category: "Structural",
        description: `${m.label}: vAMSYS scoring rule "${m.rule}".`,
        action: `Incident AOG ${m.durationH} h, inspection before next flight${ev ? ` (declared ${utc(ev.at)} UTC)` : ""}.`,
        open: Boolean(input.aog.aog[String(input.aircraft.id)]?.note?.includes(m.label)),
      });
    }
    if (r?.score && r.score.points < 0)
      add({
        category: "Operations",
        description: `Touchdown ${Math.round(r.score.distM)} m from threshold, beyond TDZ markings (${Math.round(r.score.tdzEndM)} m)${r.runway ? ` on ${r.runway}` : ""}.`,
        action: r.score.action === "reject" ? "PIREP rejected, crew debrief." : `${r.score.points} pts, crew debrief.`,
        open: false,
      });
    if (r?.fuel?.unlimited)
      add({
        category: "Fuel",
        description: `Unlimited fuel enabled in simulator (ACARS: ${r.fuel.reason ?? "Unlimited fuel is ON"}).`,
        action: r.rejected ? "PIREP rejected." : "Logged.",
        open: false,
      });
  }

  const history: HistoryItem[] = [];
  if (input.mx?.inMx) history.push({ from: input.mx.inMx.from, until: input.mx.inMx.until, kind: "Maintenance (open)", reason: input.mx.inMx.reason, tone: "warn" });
  for (const h of input.mx?.history ?? []) history.push({ from: h.from, until: h.until, kind: "Maintenance", reason: h.reason, tone: "mute" });
  const g = input.aog.aog[String(input.aircraft.id)];
  if (g) history.push({ from: g.since, until: g.until, kind: g.manual ? "AOG (open)" : "AOG – no real flight (open)", reason: g.note ?? `Real aircraft not flown since ${utcDate(g.lastFlown)}`, tone: "crit" });
  for (const e of input.aogLog.filter((x) => x.aircraftId === input.aircraft.id))
    history.push({ from: e.at, kind: e.kind === "aog" ? "AOG declared" : "Returned to service", reason: e.reason ?? (e.kind === "aog" ? `Not flown since ${utcDate(e.lastFlown)}` : ""), tone: e.kind === "aog" ? "crit" : "ok" });
  history.sort((a, b) => b.from.localeCompare(a.from));

  const counted = input.pireps.filter((p) => !SKIP.has(p.status));
  const totals = {
    sectors: counted.length,
    blockSec: counted.reduce((s, p) => s + (p.block_length ?? 0), 0),
    flightSec: counted.reduce((s, p) => s + (p.flight_length ?? 0), 0),
    fuelKg: counted.reduce((s, p) => s + (p.fuel_used ?? 0), 0),
  };
  return { sectors, defects, history, totals };
}

const catLabel = (f: Fault) => (f.cat === "NOGO" ? "NO-GO" : f.cat === "NAI" ? "NAI" : `MEL ${f.cat}`);

/** Fault select grouped by ATA chapter; each chapter ends with "Other" (section chosen separately). */
export function faultOptions(faults: Fault[]) {
  return ATA.map((c) => {
    const items = faults.filter((f) => f.ata === c.ch);
    return `<optgroup label="ATA ${fmtAta(c.ch)} · ${esc(c.title)}">${items
      .map((f) => `<option value="${esc(f.code)}">${fmtAta(f.ata)}-${esc(f.fic.slice(2))} · ${esc(f.title)} (${f.log}, ${catLabel(f)})</option>`)
      .join("")}<option value="O-${fmtAta(c.ch)}">${fmtAta(c.ch)} · Other ${esc(c.title.toLowerCase())} fault (describe, choose section)</option></optgroup>`;
  }).join("");
}

const SECTION_SCRIPT = (() => {
  const data = Object.fromEntries(ATA.map((c) => [fmtAta(c.ch), c.sections]));
  return `const ATA_SECTIONS=${JSON.stringify(data).replace(/</g, "\\u003c")};
(()=>{const f=document.getElementById("fault"),w=document.getElementById("secwrap"),s=document.getElementById("section");if(!f)return;
f.addEventListener("change",()=>{const m=f.value.match(/^O-(\\d\\d)$/);w.hidden=!m;if(!m)return;const secs=ATA_SECTIONS[m[1]]||{};
s.innerHTML=Object.entries(secs).sort((a,b)=>a[0].localeCompare(b[0])).map(([k,v])=>'<option value="'+k+'">'+m[1]+'-'+k+' '+v.replace(/</g,"&lt;")+'</option>').join("")})})();`;
})();

export function renderAfl(input: AflInput): string {
  const { sectors, defects, history, totals } = buildAfl(input);
  const ac = input.aircraft;
  const row = input.row;
  const items = input.defects ?? [];
  const openItems = items.filter((d) => d.status !== "closed");
  const etops = etopsStatus(ac.fleetCode, openItems);
  const op = operatorFor(ac.fleetId);
  const tmPages = op?.form === "TM-001" ? bbnPages(ac, op, sectors.filter((x) => !SKIP.has(x.status)).map((x) => ({ ...x, from: x.fromIata || x.from, to: x.toIata || x.to })), items) : [];
  const tmPage = tmPages.find((x) => x.sector.pirepId === input.page) ?? tmPages[0];
  const dil = op?.form === "TM-001";
  const open = [...defects.filter((d) => d.open), ...openItems];
  const lastSector = sectors.find((s) => !SKIP.has(s.status));
  const fleet = ac.fleetCode ? `${ac.fleetCode} · ${ac.fleetName ?? ""}` : `Fleet ${ac.fleetId}`;

  const checks = input.mxCfg.checks
    .map((c) => {
      const s = input.mx?.since[c.name] ?? { hours: 0, cycles: 0 };
      const remH = Math.max(0, c.everyHours - s.hours);
      const remC = Math.max(0, c.everyCycles - s.cycles);
      const pct = Math.min(100, Math.max((s.hours / c.everyHours) * 100, (s.cycles / c.everyCycles) * 100));
      return `<div><div class="k">${esc(c.name)} · ${c.everyHours} FH / ${c.everyCycles} CY</div>
<div class="v mono">${s.hours.toFixed(1)} FH · ${s.cycles} CY since</div>
<div class="bar"><i style="width:${pct.toFixed(0)}%" class="${pct >= 90 ? "hi" : ""}"></i></div>
<div class="k" style="margin-top:4px">Due in ${remH.toFixed(1)} FH / ${remC} CY</div></div>`;
    })
    .join("");

  const vs = (r?: number | null) => (r == null ? "—" : `${Math.round(r)}`);
  const vsTone = (r?: number | null, g?: number | null) => {
    const hl = [...input.mxCfg.hardLanding].sort((a, b) => a.rateFpm - b.rateFpm).find((h) => (r ?? 0) <= h.rateFpm || (g ?? 0) >= h.g);
    return hl ? (hl === input.mxCfg.hardLanding.reduce((a, b) => (a.rateFpm < b.rateFpm ? a : b)) ? "crit" : "warn") : "";
  };
  const statusTone = (s: string): Tone => (s === "accepted" ? "ok" : SKIP.has(s) ? "crit" : s === "pending" || s === "awaiting_review" ? "warn" : "mute");
  const pirepLink = (id: number) => `<a class="mono" href="https://vamsys.io/orwell/flight-centre/pireps/${id}/review" target="_blank" rel="noopener">${id}</a>`;

  // Journey log: write-ups made on a sector (same flight, within a day of it), otherwise NIL.
  const logRefs = (s: Sector) => {
    const hit = items.filter((d) => d.flight && d.flight === s.flight && Math.abs(Date.parse(d.reportedAt) - Date.parse(s.date || d.reportedAt)) < 86_400_000);
    return hit.length ? hit.map((d) => `${d.log} ${esc(d.seq)}`).join(", ") : '<span class="dim">NIL</span>';
  };
  const sectorRows = sectors
    .map(
      (s) => `<tr${SKIP.has(s.status) ? ' class="void"' : ""}>
<td class="mono">${esc(utcDate(s.date))}</td><td class="mono">${esc(s.flight)}</td>
<td class="mono">${esc(s.from)}</td><td class="mono">${esc(s.to)}</td>
<td class="mono">${esc(s.offBlocks?.slice(11, 16) ?? "—")}</td><td class="mono">${esc(s.onBlocks?.slice(11, 16) ?? "—")}</td>
<td class="n mono">${hhmm(s.blockSec)}</td><td class="n mono">${hhmm(s.flightSec)}</td>
<td class="n mono">${s.fuelKg == null ? "—" : Math.round(s.fuelKg).toLocaleString("en-US")}</td>
<td class="n mono ${vsTone(s.rate, s.g)}">${vs(s.rate)}</td><td class="n mono ${vsTone(s.rate, s.g)}">${s.g == null ? "—" : s.g.toFixed(2)}</td>
<td>${s.tdz ? tag(s.tdz, s.tdzTone ?? "mute") : '<span class="dim">—</span>'}</td>
<td>${esc(s.pilot)}</td><td class="mono">${logRefs(s)}</td><td>${tag(titleCase(s.status), statusTone(s.status))}</td><td>${pirepLink(s.pirepId)}</td></tr>`,
    )
    .join("");

  const defectRows = defects
    .map(
      (d) => `<tr><td class="mono">${esc(d.ref)}</td><td class="mono">${esc(utcDate(d.date))}</td><td class="mono">${esc(d.flight)}</td>
<td>${esc(d.category)}</td><td>${esc(d.description)}</td><td>${esc(d.action)}</td><td>${d.open ? tag("Open", "crit") : tag("Closed", "ok")}</td></tr>`,
    )
    .join("");

  const historyRows = history
    .map(
      (h) => `<tr><td class="mono">${esc(utc(h.from))}</td><td class="mono">${h.until ? esc(utc(h.until)) : "—"}</td><td>${tag(h.kind, h.tone)}</td><td>${esc(h.reason)}</td></tr>`,
    )
    .join("");

  const body = `
<style>.bar{height:4px;background:var(--line2);margin-top:6px}.bar i{display:block;height:100%;background:var(--acc)}.bar i.hi{background:var(--warn)}
.void td{color:var(--mute);text-decoration:line-through;text-decoration-color:var(--line)}.void td .tag{text-decoration:none}
td.warn{color:var(--warn);font-weight:600}td.crit{color:var(--crit);font-weight:600}
.cert{display:flex;gap:14px;align-items:center;padding:12px 14px;border-left:4px solid var(--${STATUS_TONE[row.status]})}
.cert .big{font-size:15px;font-weight:600}${RECORD_CSS}</style>
<div class="crumbs"><a href="/aog">Fleet status</a> / <span class="mono">${esc(ac.registration)}</span> / e-AFL</div>
<div class="head"><div><h1><span class="mono">${esc(ac.registration)}</span> <span class="dim" style="font-weight:400">· Aircraft Flight &amp; Technical Log</span></h1>
<div class="sub">${esc(fleet)} · vAMSYS aircraft ${ac.id} · ICAO 24-bit ${ac.hex ? `<span class="mono">${esc(ac.hex.toUpperCase())}</span>` : "not set"}</div></div>
<div style="display:flex;gap:8px"><button class="btn" onclick="print()">Print</button><a class="btn" href="?format=json">Export JSON</a></div></div>

<section class="panel"><div class="cert"><div>${tag(STATUS_LABEL[row.status], STATUS_TONE[row.status])}</div>
<div><div class="big">${row.status === "Available" ? "Released to service" : "Not released to service"}</div>
<div class="dim">${esc(row.detail || (open.length ? `${open.length} open technical log item(s)` : "No open technical log items"))}${row.until ? ` · expected release ${esc(utc(row.until))} UTC` : ""}</div></div>${etops ? `<div style="margin-left:auto;text-align:right"><div class="k" style="font-size:11px;color:var(--mute)">ETOPS STATUS</div><div class="mono big">${etops === "NE" ? "NE · DOWNGRADED" : `${etops} MIN`}</div></div>` : ""}</div></section>

<div class="strip">
<div><div class="k">Sectors (shown)</div><div class="v">${totals.sectors}</div></div>
<div><div class="k">Block time</div><div class="v mono">${hhmm(totals.blockSec)}</div></div>
<div><div class="k">Flight time</div><div class="v mono">${hhmm(totals.flightSec)}</div></div>
<div><div class="k">Fuel burn</div><div class="v">${Math.round(totals.fuelKg / 1000).toLocaleString("en-US")}<small>t</small></div></div>
<div><div class="k">Open items</div><div class="v">${open.length}</div></div>
<div><div class="k">Last sector</div><div class="v mono" style="font-size:14px;margin-top:6px">${lastSector ? `${esc(lastSector.from)}–${esc(lastSector.to)} · ${esc(utcDate(lastSector.date))}` : "—"}</div></div>
</div>

<section class="panel"><div class="ph"><h2>Airworthiness</h2><span class="meta">Real aircraft (ADS-B): ${esc(row.realLastFlown)}</span></div>
<div class="kv">${checks}</div></section>

${input.msg ? `<div class="panel" style="padding:10px 14px;background:var(--info-bg);color:var(--info)">${esc(input.msg)}</div>` : ""}
${
  tmPage && op
    ? `<link href="https://fonts.googleapis.com/css2?family=Caveat:wght@500&display=swap" rel="stylesheet"><style>${BBN_CSS}</style>
<section class="panel" id="afml"><div class="ph"><h2>Aircraft Flight &amp; Maintenance Log (${esc(op.formRef.replace(/ Rev.*/, ""))})</h2><span class="meta">${esc(op.name)}${op.operatesFor ? ` for ${esc(op.operatesFor)}` : ""} · one page per sector</span></div>
<div style="padding:10px 14px 0"><div class="pages">${tmPages
        .slice(0, 20)
        .map((x) => `<a href="?page=${x.sector.pirepId}#afml" class="${x === tmPage ? "on" : ""}" title="${esc(x.sector.flight)} ${esc(x.sector.from)}-${esc(x.sector.to)}">${esc(x.pageNo)}</a>`)
        .join("")}</div>${renderBbnPage(ac, op, tmPage)}</div></section>`
    : ""
}
<section class="panel"><div class="ph"><h2>${dil ? "Deferred Items List (DIL)" : "Hold Item List"}</h2><span class="meta">${openItems.filter((d) => d.status === "hil").length} open · crews review before flight</span></div>
${items.some((d) => d.hil) ? `<div class="scroll"><table class="grid">${HIL_HEAD()}<tbody>${hilRows(items)}</tbody></table></div>` : `<div class="empty">No Hold Items.</div>`}
</section>

<section class="panel"><div class="ph"><h2>${dil ? "Techlog items (AFML)" : "Aircraft Maintenance Log (AML)"}</h2><span class="meta">One squawk per slip · ${ac.registration.replace(/^PK-/, "")}${etops ? ` · ETOPS status ${etops}` : ""}</span></div>
${items.some((d) => d.log === "AML") ? `<div class="scroll"><table class="grid">${SLIP_HEAD}<tbody>${slipRows(items, "AML")}</tbody></table></div>` : `<div class="empty">NIL. No technical write-ups.</div>`}
</section>

<section class="panel"><div class="ph"><h2>Cabin Maintenance Log (CML)</h2><span class="meta">Passenger service, lavatories, galley, IFE</span></div>
${items.some((d) => d.log === "CML") ? `<div class="scroll"><table class="grid">${SLIP_HEAD}<tbody>${slipRows(items, "CML")}</tbody></table></div>` : `<div class="empty">NIL. No cabin write-ups.</div>`}
</section>

<section class="panel" id="report"><div class="ph"><h2>Write-up (pilot report)</h2><span class="meta">Also on Discord: <span class="mono">/defect</span></span></div>
<form method="post" action="/afl/${encodeURIComponent(ac.registration)}/defect" class="tools" style="border-bottom:0;align-items:flex-end">
<label>Pilot ID<br><input name="pilot" required placeholder="IJV0123" size="10" autocomplete="username"></label>
<label>Flight<br><input name="flight" placeholder="GIA102" size="8"></label>
<label>ATA chapter / fault<br><select name="fault" id="fault" required style="max-width:420px"><option value="">Select…</option>${faultOptions(input.faults ?? [])}</select></label>
<label id="secwrap" hidden>Section<br><select name="section" id="section"></select></label>
<label style="flex:1;min-width:220px">Complaint<br><input name="details" maxlength="300" placeholder="E.G. APU FAILED TO START ON GROUND, APU FAULT LIGHT ON" style="width:100%;text-transform:uppercase"></label>
<button class="btn pri">Enter in log</button></form>
<div class="note" style="padding-top:0">Technical items go to the AML, cabin items to the CML. MEL items are transferred to the Hold Item List and shown to dispatch in vAMSYS; NO-GO items ground the aircraft until rectified.</div>
</section>

<section class="panel"><div class="ph"><h2>Abnormal occurrences</h2><span class="meta">Hard / overweight landings, strikes and other reports generated from PIREP data</span></div>
${defects.length ? `<div class="scroll"><table class="grid"><thead><tr><th>Ref</th><th>Date</th><th>Flight</th><th>Category</th><th>Defect / report</th><th>Action taken</th><th>Status</th></tr></thead><tbody>${defectRows}</tbody></table></div>` : `<div class="empty">No technical log entries for the sectors shown.</div>`}
</section>

<section class="panel"><div class="ph"><h2>Sector record</h2><span class="meta">Last ${sectors.length} PIREPs · times UTC</span></div>
${sectors.length ? `<div class="scroll"><table class="grid"><thead><tr><th>Date</th><th>Flight</th><th>From</th><th>To</th><th>Off blk</th><th>On blk</th><th class="n">Block</th><th class="n">Flight</th><th class="n">Fuel kg</th><th class="n">V/S fpm</th><th class="n">G</th><th>TDZ</th><th>Pilot</th><th>Log</th><th>PIREP</th><th>ID</th></tr></thead><tbody>${sectorRows}</tbody></table></div>` : `<div class="empty">No PIREPs filed on this aircraft yet.</div>`}
</section>

<section class="panel"><div class="ph"><h2>Maintenance &amp; AOG history</h2></div>
${history.length ? `<div class="scroll"><table class="grid"><thead><tr><th>From (UTC)</th><th>Until (UTC)</th><th>Event</th><th>Detail</th></tr></thead><tbody>${historyRows}</tbody></table></div>` : `<div class="empty">No maintenance or AOG events recorded.</div>`}
</section>`;

  return layout({ title: `${ac.registration} · e-AFL`, active: "afl", live: input.live, lastPoll: input.lastPoll, body, script: ACTION_SCRIPT + SECTION_SCRIPT });
}
