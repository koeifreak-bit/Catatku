/**
 * Operator-specific tech log: BBN Airlines Indonesia (operating for Sriwijaya Air) "AIRCRAFT FLIGHT &
 * MAINTENANCE LOG" (Form TM-001). One page per sector: crew, flight data, ETOPS / approach / RVSM, defect items
 * (O = entered by operations/crew, M = maintenance) with action taken and accomplished block, change or transfer
 * of components, fuel record, oil / hydraulic servicing, maintenance release (pre-flight check), captain sign-off.
 * Filled from the PIREP, the Worker's fuel check and the aircraft's defect records (sim values where the sim has
 * no data, e.g. fuel ticket, servicing).
 */
import type { TrackedAircraft } from "./aog";
import type { Defect } from "./defects";
import { esc } from "./ui";

export interface OperatorProfile {
  code: string;
  name: string;
  operatesFor?: string;
  form: "THM" | "TM-001";
  formRef: string;
  /** Authorisation shown in the maintenance release (sim). */
  auth: string;
}

/** vAMSYS fleet → operator tech-log format. Everything else uses the Garuda THM AML/CML. */
export const OPERATORS: Record<number, OperatorProfile> = {
  29608: { code: "BBN", name: "BBN Airlines Indonesia", operatesFor: "Sriwijaya Air", form: "TM-001", formRef: "Form TM-001 Rev. 03", auth: "IJV-SIM" },
};
export const operatorFor = (fleetId: number): OperatorProfile | undefined => OPERATORS[fleetId];

export interface PageSector {
  pirepId: number;
  flight: string;
  from: string;
  to: string;
  offBlocks?: string | null;
  onBlocks?: string | null;
  takeoff?: string | null;
  landing?: string | null;
  blockSec?: number | null;
  flightSec?: number | null;
  pilot: string;
  fuelTakeoffKg?: number | null;
  fuelLandingKg?: number | null;
}

interface Item {
  om: "O" | "M";
  sta: string;
  time: string;
  by: string;
  ata: string;
  description: string[];
  actionTime: string;
  action: string[];
  accomplished?: { sta: string; date: string; auth: string };
}

const hm = (iso?: string | null) => (iso ? iso.slice(11, 16) : "");
const dur = (s?: number | null) => (s == null ? "" : `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.round((s % 3600) / 60)).padStart(2, "0")}`);
const minus = (iso: string | null | undefined, min: number) => (iso ? new Date(Date.parse(iso) - min * 60_000).toISOString() : null);
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/** Wrap text onto the form's ruled lines. */
const lines = (text: string, width = 38) => {
  const out: string[] = [];
  let cur = "";
  for (const w of text.toUpperCase().split(/\s+/)) {
    if ((cur + " " + w).trim().length > width) {
      out.push(cur.trim());
      cur = w;
    } else cur += " " + w;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};

export interface BbnPage {
  pageNo: string;
  prevNo: string;
  date: string;
  sector: PageSector;
  items: Item[];
  components: { pos: string; part: string; pnOff: string; snOff: string; pnOn: string; snOn: string }[];
  fuel: { arrival: string; requested: string; before: string; sg: string; addedL: string; after: string; ticket: string; completed: string };
  release: { date: string; time: string; sta: string; name: string; auth: string };
  signOff: { name: string; date: string; sta: string; time: string };
}

/** Pages for the sectors shown (newest first). `sectors` must be newest first. */
export function bbnPages(ac: TrackedAircraft, op: OperatorProfile, sectors: PageSector[], items: Defect[]): BbnPage[] {
  const type = ac.fleetCode?.startsWith("A32") ? "A320" : "B737";
  return sectors.map((s, i) => {
    const older = sectors[i + 1];
    const newer = sectors[i - 1];
    const start = s.offBlocks ?? s.takeoff ?? "";
    const end = newer?.offBlocks ?? "9999";
    const pageNo = String(s.pirepId).padStart(6, "0").slice(-6); // traceable to the PIREP
    const prevNo = older ? String(older.pirepId).padStart(6, "0").slice(-6) : "";
    const pre = minus(start, 40) ?? start;
    const its: Item[] = [
      {
        om: "M",
        sta: s.from,
        time: hm(pre),
        by: "MCC",
        ata: "—",
        description: ["~ MAINTENANCE ~"],
        actionTime: hm(pre),
        action: [`REF T/C NO: ${type}-PFC R06`, "PREFLIGHT INSPECTION HAS BEEN PERFORMED", "L/G PINS AND PITOT COVERS REMOVED"],
        accomplished: { sta: s.from, date: pre ? ddmm(pre) : "", auth: op.auth },
      },
    ];
    // Write-ups made on this sector (until the next departure), then closures done in that window.
    const inWin = (iso?: string) => !!iso && iso >= start && iso < end;
    for (const d of items.filter((x) => (x.flight && x.flight === s.flight && inWin(x.reportedAt)) || (!x.flight && inWin(x.reportedAt)))) {
      its.push({
        om: d.reportedBy.via === "simulated" ? "M" : "O",
        sta: d.station ?? s.to,
        time: hm(d.reportedAt),
        by: d.reportedBy.name.split(" ").slice(0, 2).join(" "),
        ata: `${String(d.ata).padStart(2, "0")}-${d.fic.slice(2)}`,
        description: lines(d.complaint),
        actionTime: d.actionAt ? hm(d.actionAt) : "",
        action: d.action ? lines(d.action, 42) : d.status === "open" ? ["A/C AOG. TROUBLESHOOTING IN PROGRESS."] : [],
        ...(d.actionAt ? { accomplished: { sta: d.station ?? s.to, date: ddmm(d.actionAt), auth: op.auth } } : {}),
      });
    }
    // Rectifications are done on the ground before this departure (since the previous arrival).
    const groundFrom = older?.onBlocks ?? older?.offBlocks ?? "";
    const closed = items.filter((x) => x.status === "closed" && !!x.closedAt && x.closedAt >= groundFrom && x.closedAt < (start || "9999"));
    for (const d of closed) {
      its.push({
        om: "M",
        sta: d.station ?? s.from,
        time: hm(d.closedAt),
        by: d.auth === "MCC" ? "MCC" : "ENGINEER",
        ata: `${String(d.ata).padStart(2, "0")}-${d.fic.slice(2)}`,
        description: lines(`${d.hil ? `REF HIL NO ${d.hil.no}: ` : ""}${d.complaint}`),
        actionTime: hm(d.closedAt),
        action: lines(d.rectification ?? "", 42),
        accomplished: { sta: d.station ?? s.from, date: ddmm(d.closedAt!), auth: op.auth },
      });
    }
    if (!its.some((x) => x.om === "O"))
      its.splice(1, 0, { om: "O", sta: s.to, time: hm(s.onBlocks), by: s.pilot.split(" ")[0] ?? "", ata: "", description: ["NIL"], actionTime: "", action: [] });

    const components = closed
      .filter((d) => /^REPLACED /.test(d.rectification ?? ""))
      .map((d) => {
        const part = (d.rectification ?? "").replace(/^REPLACED /, "").split(/[.,]/)[0]!.trim();
        const h = hash(d.ref);
        const pn = `${d.fic}-${String(h % 9000 + 1000)}`;
        return { pos: d.title.match(/\b([1-4])\b/)?.[1] ? `#${d.title.match(/\b([1-4])\b/)![1]}` : "—", part, pnOff: pn, snOff: String(h % 900 + 100), pnOn: pn, snOn: String((h >> 8) % 900 + 100) };
      });

    const arrival = older?.fuelLandingKg ?? null;
    const after = s.fuelTakeoffKg != null ? Math.round((s.fuelTakeoffKg + 200) / 10) * 10 : null;
    const addedKg = after != null && arrival != null ? Math.max(0, after - arrival) : null;
    const completed = minus(start, 20);
    return {
      pageNo,
      prevNo,
      date: start ? `${start.slice(8, 10)}${start.slice(5, 7)}${start.slice(2, 4)}` : "",
      sector: s,
      items: its,
      components,
      fuel: {
        arrival: arrival != null ? `${Math.round(arrival)} KG` : "",
        requested: after != null ? `${Math.ceil(after / 100) * 100} KG` : "",
        before: arrival != null ? `${Math.round(arrival)} KG` : "",
        sg: "0.791",
        addedL: addedKg != null ? `${Math.round(addedKg / 0.791)} LTR` : "",
        after: after != null ? `${after} KG` : "",
        ticket: String(30000000 + (hash(String(s.pirepId)) % 9999999)),
        completed: completed ? `${hm(completed)} UTC` : "",
      },
      release: { date: start ? ddmm(pre ?? start) : "", time: hm(pre), sta: s.from, name: "MCC", auth: op.auth },
      signOff: { name: s.pilot, date: s.onBlocks ? ddmm(s.onBlocks) : "", sta: s.to, time: hm(s.onBlocks) },
    };
  });
}

const box = (v: string, n: number) =>
  `<span class="bx">${Array.from({ length: n }, (_, k) => `<i>${esc(v[k] ?? "")}</i>`).join("")}</span>`;
const tick = (on: boolean) => `<span class="ck">${on ? "✓" : ""}</span>`;
const ink = (v: string) => `<span class="ink">${esc(v)}</span>`;

export const BBN_CSS = `
.tm{--b:#6b7fb3;--sh:#dde4f5;--lab:#2b3f7a;background:#fff;color:var(--lab);border:1px solid var(--b);font:10px/1.25 "IBM Plex Sans",Arial,sans-serif;max-width:1180px;margin:0 auto 14px;box-shadow:0 1px 3px #0002}
@media (prefers-color-scheme:dark){.tm{filter:none}}
.tm table{border-collapse:collapse;width:100%}.tm td{border:1px solid var(--b);padding:2px 4px;vertical-align:top}
.tm .sh{background:var(--sh)}.tm .lab{font-size:8.5px;text-transform:uppercase;letter-spacing:.2px;color:var(--lab);display:block}
.tm .h{font-weight:700;text-align:center;font-size:10px;text-transform:uppercase}
.tm .ink{font-family:"Caveat","Segoe Print","Comic Sans MS",cursive;font-size:17px;line-height:1.05;color:#1d3fa3;letter-spacing:.3px}
.tm .bx{display:inline-flex}.tm .bx i{display:inline-block;width:15px;height:19px;border:1px solid var(--b);margin-left:-1px;text-align:center;font:17px/18px "Caveat",cursive;color:#1d3fa3;font-style:normal}
.tm .ck{display:inline-block;width:12px;height:12px;border:1px solid var(--b);vertical-align:-2px;margin-right:3px;text-align:center;font:13px/11px "Caveat",cursive;color:#1d3fa3}
.tm .ruled div{border-bottom:1px solid var(--b);min-height:21px}.tm .ruled div:last-child{border-bottom:0}
.tm .hdr{display:flex;align-items:center;gap:14px;padding:8px 10px;border-bottom:1px solid var(--b)}
.tm .logo{font:700 22px/1 "IBM Plex Sans",sans-serif;color:#3c5aa6;letter-spacing:1px}.tm .logo small{display:block;font-size:9px;font-weight:500;letter-spacing:.3px}
.tm .ttl{font-weight:700;font-size:15px;color:#1f2f63}.tm .ttl small{display:block;font-size:8px;font-weight:500}
.tm .foot{font-size:8px;text-align:right;padding:2px 6px;color:var(--lab)}
.pages{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}.pages a{font:12px "IBM Plex Mono",monospace;border:1px solid var(--line);padding:3px 7px;border-radius:2px;background:var(--panel)}.pages a.on{background:var(--acc);color:#fff;border-color:var(--acc)}`;

export function renderBbnPage(ac: TrackedAircraft, op: OperatorProfile, p: BbnPage): string {
  const s = p.sector;
  const reg3 = ac.registration.replace(/^PK-/, "");
  const is737 = !ac.fleetCode?.startsWith("A32");
  const itemBlock = (it: Item | undefined, n: number) => `
<tr><td class="sh" style="width:4%"><span class="lab">Item</span>${it ? ink(String(n)) : ""}</td>
<td class="sh" style="width:14%"><span class="lab">Sta : ${it ? ink(it.sta) : ""}</span><span class="lab">Time : ${it ? ink(it.time) : ""}</span></td>
<td class="sh" style="width:6%"><span class="lab">${tick(it?.om === "O")}O</span><span class="lab">${tick(it?.om === "M")}M</span></td>
<td class="sh" style="width:22%"><span class="lab">Entered by: ${it ? ink(it.by) : ""}</span></td>
<td style="width:8%"><span class="lab">ATA</span>${it ? ink(it.ata) : ""}</td><td style="width:22%"><span class="lab">Time : ${it ? ink(it.actionTime) : ""}</span></td>
<td style="width:12%"><span class="lab">Sta</span>${it?.accomplished ? ink(it.accomplished.sta) : ""}</td><td style="width:12%"><span class="lab">Date</span>${it?.accomplished ? ink(it.accomplished.date) : ""}</td></tr>
<tr><td colspan="4" class="sh ruled">${[0, 1, 2].map((k) => `<div>${it?.description[k] ? ink(it.description[k]!) : ""}</div>`).join("")}</td>
<td colspan="2" class="ruled">${[0, 1, 2].map((k) => `<div>${it?.action[k] ? ink(it.action[k]!) : ""}</div>`).join("")}</td>
<td><span class="lab">Cert/stamp</span>${it?.accomplished ? ink(it.accomplished.auth) : ""}<span class="lab" style="margin-top:6px">RII:</span></td><td><span class="lab">Auth/stamp</span><span class="lab" style="margin-top:14px">${tick(false)}Y ${tick(it?.accomplished !== undefined)}N</span></td></tr>`;
  const items = p.items.length >= 3 ? p.items : [...p.items, ...Array(3 - p.items.length).fill(undefined)];
  const comps = [...p.components, ...Array(Math.max(0, 4 - p.components.length)).fill(undefined)] as (BbnPage["components"][number] | undefined)[];

  return `<div class="tm">
<div class="hdr"><div class="logo">${esc(op.code)}<small>${esc(op.name.replace(/^BBN /, ""))}</small></div>
<div class="ttl">AIRCRAFT FLIGHT &amp; MAINTENANCE LOG<small>PLEASE USE BALLPOINT PEN-PRESS FIRMLY-WRITE LEGIBLY-USE CAPITALS</small></div>
<div style="margin-left:auto;display:grid;grid-template-columns:auto auto;gap:3px 6px;align-items:center"><span class="lab">Prev page no.</span>${box(p.prevNo, 6)}<span class="lab">Page no.</span>${box(p.pageNo, 6)}</div>
<div style="text-align:center"><span class="lab">DD &nbsp; MM &nbsp; YY</span>${box(p.date, 6)}</div>
<div><span class="lab">A/C REG</span><b style="font-size:13px">PK-</b>${box(reg3, 3)}</div>
<div><span class="lab">A/C type</span>${tick(is737)}B737-800<br>${tick(!is737)}A320-200</div></div>
<table>
<tr><td rowspan="2" class="sh h" style="width:3%;writing-mode:vertical-rl;transform:rotate(180deg)">Crew</td><td class="sh h">Captain</td><td class="sh h">Co-pilot</td><td class="sh h">ACM</td><td class="sh h">ACM</td>
<td class="h" colspan="2">ETOPS</td><td class="h" colspan="2">Approach category</td><td class="h" rowspan="1" style="width:18%">Captain acceptance</td></tr>
<tr><td class="sh">${ink(s.pilot)}</td><td class="sh"></td><td class="sh"></td><td class="sh"></td>
<td colspan="2">${tick(true)}NON ETOPS ${tick(false)}90 ${tick(false)}120 ${tick(false)}180</td><td colspan="2">${tick(true)}I ${tick(false)}II ${tick(false)}IIIA ${tick(false)}IIIB</td>
<td rowspan="3"><span class="lab" style="font-style:italic;text-transform:none">I hereby certify that I have reviewed the previous AFML page and DIL</span>${ink(s.pilot)}<span class="lab">Name &amp; signature</span></td></tr>
<tr><td class="sh h">Flt no.</td><td class="sh h">From</td><td class="sh h">To</td><td class="sh h">Block off</td><td class="sh h">Block on</td><td class="h">Block hour</td><td class="h">Take off</td><td class="h">Landing</td></tr>
<tr><td class="sh">${ink(s.flight)}</td><td class="sh">${ink(s.from)}</td><td class="sh">${ink(s.to)}</td><td class="sh">${ink(hm(s.offBlocks))}</td><td class="sh">${ink(hm(s.onBlocks))}</td>
<td>${ink(dur(s.blockSec))}</td><td>${ink(hm(s.takeoff))}</td><td>${ink(hm(s.landing))}<span class="lab" style="margin-top:2px">Flight hour ${ink(dur(s.flightSec))} &nbsp; RVSM ${tick(true)}YES ${tick(false)}NO</span></td></tr>
</table>
<table>
<tr><td colspan="4" class="sh h">Defect description (Enter NIL for no defect)</td><td colspan="2" class="h">Action taken</td><td colspan="2" class="h">Accomplished</td></tr>
${items.map((it, k) => itemBlock(it, k + 1)).join("")}
</table>
<table>
<tr><td colspan="8" class="h">Change or transfer of components</td></tr>
<tr><td class="h" style="width:4%">Item</td><td class="h" style="width:6%">Pos</td><td class="h" style="width:28%">Part name</td><td class="h">P/N off</td><td class="h">S/N off</td><td class="h">P/N on</td><td class="h">S/N on</td><td class="h">Doc. no</td></tr>
${comps.map((c, k) => `<tr><td>${c ? ink(String(k + 1)) : "&nbsp;"}</td><td>${c ? ink(c.pos) : ""}</td><td>${c ? ink(c.part) : ""}</td><td>${c ? ink(c.pnOff) : ""}</td><td>${c ? ink(c.snOff) : ""}</td><td>${c ? ink(c.pnOn) : ""}</td><td>${c ? ink(c.snOn) : ""}</td><td>${c ? ink("—") : ""}</td></tr>`).join("")}
</table>
<table>
<tr><td colspan="2" class="sh h" style="width:30%">Fuel record</td><td colspan="2" class="h">Start EGT</td><td colspan="2" class="h">Take off EGT</td><td colspan="2" class="h" style="width:25%">Maintenance release</td><td class="h" style="width:16%">Captain sign off</td></tr>
<tr><td class="sh"><span class="lab">Arrival fuel (kg)</span>${ink(p.fuel.arrival)}</td><td><span class="lab">Fuel added (liter)</span>${ink(p.fuel.addedL)}</td>
<td><span class="lab">Eng #1</span></td><td><span class="lab">Eng #2</span></td><td><span class="lab">Eng #1</span></td><td><span class="lab">Eng #2</span></td>
<td colspan="2" rowspan="3"><span class="lab">${tick(true)}Pre-flight check &nbsp; ${tick(false)}Other</span><span class="lab" style="font-style:italic;text-transform:none;margin:3px 0">I hereby certify that this aircraft has been maintained and inspected in accordance with the Civil Aviation Safety Regulation and the aircraft is in airworthy and safe for operation.</span>
<span class="lab">Date: ${ink(p.release.date)} &nbsp; Time: ${ink(p.release.time)} &nbsp; Sta: ${ink(p.release.sta)}</span><span class="lab" style="margin-top:4px">Name ${ink(p.release.name)} &nbsp; Auth no ${ink(p.release.auth)}</span></td>
<td rowspan="3"><span class="lab" style="font-style:italic;text-transform:none">I hereby certify that the data recorded on this page is accurate &amp; complete</span><span class="lab">Date ${ink(p.signOff.date)} Sta ${ink(p.signOff.sta)}</span><span class="lab">Time ${ink(p.signOff.time)}</span>${ink(p.signOff.name)}</td></tr>
<tr><td class="sh"><span class="lab">Fuel requested (kg)</span>${ink(p.fuel.requested)}</td><td><span class="lab">After fueling (kg)</span>${ink(p.fuel.after)}</td><td colspan="4" class="h">De-icing / anti icing: <span class="ink">NIL</span></td></tr>
<tr><td class="sh"><span class="lab">Before fueling (kg)</span>${ink(p.fuel.before)}<span class="lab">Specific gravity</span>${ink(p.fuel.sg)}</td><td><span class="lab">Fuel ticket no.</span>${ink(p.fuel.ticket)}<span class="lab">Time fueling completed</span>${ink(p.fuel.completed)}</td>
<td colspan="4"><span class="lab">Oil servicing: Eng 1 ${ink("Ø")} Eng 2 ${ink("Ø")} IDG 1 ${ink("Ø")} IDG 2 ${ink("Ø")} APU ${ink("Ø")}</span><span class="lab" style="margin-top:3px">Hydraulic servicing: A/Green ${ink("Ø")} B/Blue ${ink("Ø")} Yellow ${ink("Ø")}</span></td></tr>
</table>
<div class="foot">${esc(op.formRef)} · ${esc(op.name)}${op.operatesFor ? ` for ${esc(op.operatesFor)}` : ""} · IJV simulation record</div>
</div>`;
}
