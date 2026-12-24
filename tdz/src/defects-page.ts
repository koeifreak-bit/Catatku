/**
 * Technical records pages (THM IV-3/IV-4/IV-5, I-6, I-10): fleet Hold Item List, AML/CML slip rendering,
 * MEL/HIL extension report, repeat discrepancies, real-data model and fault catalogue.
 */
import { ddmmyy, hilDue, longOpen, reg3, type Defect, type DefectModel, type Fault, type MelCat } from "./defects";
import { ATA, fmtAta } from "./ata";
import { esc, layout, tag, utc } from "./ui";

export const catTag = (d: { cat: MelCat }) =>
  d.cat === "NOGO" ? tag("NO-GO", "crit") : d.cat === "NAI" ? tag("NAI", "mute") : tag(`MEL ${d.cat}`, d.cat === "A" || d.cat === "B" ? "warn" : "info");

export const statusTag = (d: Defect, now = Date.now()) => {
  if (d.status === "closed") return tag("Closed", "ok");
  if (d.status === "open") return tag("Open · AOG", "crit");
  const due = hilDue(d);
  if (due && Date.parse(due) < now) return tag("HIL overdue", "crit");
  return tag(d.hil?.extended ? "HIL · extended" : "HIL", "warn");
};

const hhmmZ = (iso?: string | null) => (iso ? iso.slice(11, 16).replace(":", "") : "");
const dm = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}${iso.slice(5, 7)}` : "");
const ri = (d: Defect) => (["A", "B", "C", "D"].includes(d.cat) ? d.cat : "");

export const ACTION_SCRIPT = `
document.addEventListener("click",async e=>{const b=e.target.closest("button[data-close],button[data-extend]");if(!b)return;
const ref=b.dataset.close||b.dataset.extend,ext=!!b.dataset.extend;
if(!confirm(ext?"Extend "+ref+" to the maximum repair interval (Cat B/C, one time only)?":"Close "+ref+" now (rectified, signed by MCC)?"))return;b.disabled=true;
const r=await fetch("/defects/"+(ext?"extend":"rectify")+"?ref="+encodeURIComponent(ref),{method:"POST"});
if(r.ok)location.reload();else{const j=await r.json().catch(()=>({}));alert("Failed: "+(j.error||r.status));b.disabled=false}});`;

const buttons = (d: Defect) =>
  d.status === "closed"
    ? ""
    : `<button class="btn" data-close="${esc(d.ref)}">Close</button>${(d.cat === "B" || d.cat === "C") && d.status === "hil" && !d.hil?.extended ? ` <button class="btn" data-extend="${esc(d.ref)}">Extend</button>` : ""}`;

/**
 * Log slips for one aircraft, newest first. Each write-up is one slip; an extension and the closing entry are
 * further slips that reference the HIL sequence (THM IV-4 5.c / 5.d).
 */
export function slipRows(items: Defect[], log: "AML" | "CML") {
  type R = { at: string; html: string };
  const rows: R[] = [];
  for (const d of items.filter((x) => x.log === log)) {
    const sta = esc(d.station ?? "");
    rows.push({
      at: d.reportedAt,
      html: `<tr${d.repeat || longOpen(d) ? ' class="rpt"' : ""}><td class="mono">${esc(d.seq)}</td><td class="mono">${ddmmyy(d.reportedAt)}</td><td class="mono">${esc(d.flight ?? "")}</td><td class="mono">${sta}</td>
<td><b>${esc(d.subject)}</b><div class="mono dim">FIC ${esc(d.fic)}</div></td>
<td class="caps">${esc(d.complaint)}${d.repeat ? `<div class="flag">${esc(d.repeat)}</div>` : longOpen(d) ? `<div class="flag">REPEAT DISCREPANCY: OPEN MORE THAN 15 DAYS</div>` : ""}<div class="dim">SIGN: ${esc(d.reportedBy.name)}</div></td>
<td class="caps">${d.action ? esc(d.action) : d.status === "open" ? '<span class="dim">NO-GO: TROUBLESHOOTING IN PROGRESS, A/C AOG</span>' : ""}${d.ops ? `<div class="dim">(O) ${esc(d.ops)}</div>` : ""}</td>
<td class="mono c">${ri(d)}</td><td class="mono c">${d.hil?.extended ? ri(d) : ""}</td>
<td class="mono">${d.actionAt ? `${sta} ${dm(d.actionAt)} ${hhmmZ(d.actionAt)}` : ""}</td><td>${statusTag(d)}</td><td>${buttons(d)}</td></tr>`,
    });
    if (d.hil?.extended) {
      const x = d.hil.extended;
      rows.push({
        at: x.at,
        html: `<tr class="sub"><td class="mono">${esc(x.ref.split("-").pop()!.slice(2))}</td><td class="mono">${ddmmyy(x.at)}</td><td></td><td class="mono">${sta}</td>
<td><b>REF. HIL SEQ ${esc(d.seq)}/${ddmmyy(d.hil.issued)}</b></td><td class="caps">${esc(d.title)}: MEL ITEM TO BE EXTENDED</td>
<td class="caps">NIL SPARE, CONSEQUENTLY HIL SEQ ${esc(d.seq)} EXTEND FOR MAX CAT '${ri(d)}' UNTIL ${esc(utc(x.due))}</td><td></td><td class="mono c">${ri(d)}</td>
<td class="mono">${sta} ${dm(x.at)} ${hhmmZ(x.at)}</td><td>${tag("Extension", "warn")}</td><td></td></tr>`,
      });
    }
    if (d.status === "closed" && d.closedAt) {
      rows.push({
        at: d.closedAt,
        html: `<tr class="sub"><td class="mono">${esc(d.closeRef?.split("-").pop()!.slice(2) ?? "")}</td><td class="mono">${ddmmyy(d.closedAt)}</td><td></td><td class="mono">${sta}</td>
<td><b>${d.hil ? `REF. HIL SEQ ${esc(d.seq)}/${ddmmyy(d.hil.issued)}` : `REF. SEQ ${esc(d.seq)}`}</b></td><td class="caps">${esc(d.complaint)}</td>
<td class="caps">${esc(d.rectification ?? "")}</td><td></td><td></td>
<td class="mono">${sta} ${dm(d.closedAt)} ${hhmmZ(d.closedAt)}<div class="dim">AUTH ${esc(d.auth ?? "")}</div></td><td>${tag("Closed", "ok")}</td><td></td></tr>`,
      });
    }
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at)).map((r) => r.html).join("");
}

export const SLIP_HEAD = `<thead><tr><th>Seq</th><th>DDMMYY</th><th>Flt</th><th>Sta</th><th>Subject</th><th>Complaint</th><th>Action</th><th class="c">MEL RI</th><th class="c">EXTS</th><th>Action Sta / Date / UTC</th><th>Status</th><th></th></tr></thead>`;

/** Hold Item List control sheet rows (issuing | closing). */
export function hilRows(items: Defect[], withReg = false) {
  return items
    .filter((d) => d.hil)
    .sort((a, b) => (a.status === "closed" ? 1 : 0) - (b.status === "closed" ? 1 : 0) || b.reportedAt.localeCompare(a.reportedAt))
    .map((d) => {
      const due = hilDue(d);
      return `<tr${d.status !== "closed" && due && Date.parse(due) < Date.now() ? ' class="rpt"' : ""}>
${withReg ? `<td><a class="mono reg" href="/afl/${encodeURIComponent(d.registration)}">${esc(reg3(d.registration))}</a></td>` : ""}
<td class="mono">${d.hil!.no}</td><td class="mono">${esc(d.log)} ${esc(d.seq)}</td><td class="mono">${ddmmyy(d.hil!.issued)}</td><td class="mono">${d.cat === "NAI" ? "NAI" : esc(d.code)}</td><td>${catTag(d)}</td>
<td class="mono">${due ? ddmmyy(due) : "NEXT MX"}${d.hil!.extended ? ' <span class="dim">(EXT)</span>' : ""}</td><td>${esc(d.title)}</td><td class="mono">${esc(d.station ?? "")}</td>
<td class="mono">${d.status === "closed" ? `${esc(d.station ?? "")} ${esc(d.closeRef?.split("-").pop()!.slice(2) ?? "")} ${ddmmyy(d.closedAt!)}` : ""}</td>
<td class="caps">${d.status === "closed" ? esc((faultFix(d) ?? "").slice(0, 40)) : ""}</td><td class="mono">${esc(d.auth ?? "")}</td>
<td>${d.status === "closed" ? tag("HIL closed", "ok") : d.hil!.extended ? "HIL extended" : statusTag(d)}</td><td>${buttons(d)}</td></tr>`;
    })
    .join("");
}
const faultFix = (d: Defect) => d.rectification?.split(".")[0];

export const HIL_HEAD = (withReg = false) =>
  `<thead><tr>${withReg ? "<th>A/C</th>" : ""}<th>No</th><th>Log seq</th><th>Issued</th><th>MEL ref</th><th>RI</th><th>Due</th><th>Subject</th><th>Sta</th><th>Closing sta / seq / date</th><th>Rectification</th><th>Auth</th><th>Remark</th><th></th></tr></thead>`;

export const RECORD_CSS = `.caps{text-transform:uppercase;font-family:"IBM Plex Mono",monospace;font-size:12px}td.c,th.c{text-align:center}
tr.sub td{background:var(--row)}tr.rpt td:first-child{box-shadow:inset 3px 0 0 var(--crit)}.flag{color:var(--crit);font-weight:600;font-size:11px;margin-top:3px}`;

export function renderDefectsPage(o: {
  open: Defect[];
  extended: Defect[];
  model: DefectModel | null;
  faults: Fault[];
  live: boolean;
  lastPoll: string | null;
  gen: boolean;
  rate: number;
  msg: string | null;
  fleetTypes: string[];
}) {
  const now = Date.now();
  const nogo = o.open.filter((d) => d.status === "open");
  const hil = o.open.filter((d) => d.status === "hil");
  const overdueN = hil.filter((d) => {
    const due = hilDue(d);
    return due && Date.parse(due) < now;
  }).length;
  const repeats = o.open.filter((d) => d.repeat || longOpen(d, now));

  const nogoRows = nogo
    .map(
      (d) => `<tr><td><a class="mono reg" href="/afl/${encodeURIComponent(d.registration)}">${esc(reg3(d.registration))}</a></td><td class="mono">${esc(d.log)} ${esc(d.seq)}</td><td class="mono">${esc(d.fic)}</td>
<td><b>${esc(d.subject)}</b><div class="caps">${esc(d.complaint)}</div></td><td class="mono">${esc(utc(d.reportedAt))}</td><td class="mono">${esc(utc(d.repairDue))}</td><td>${esc(d.reportedBy.name)}</td><td>${buttons(d)}</td></tr>`,
    )
    .join("");

  const m = o.model;
  const all = m?.types["*"];
  const top = all
    ? Object.entries(all.weights)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([code, n]) => {
          const f = o.faults.find((x) => x.code === code);
          const pct = (n / all.n) * 100;
          return `<tr><td class="mono">${esc(code)}</td><td>${esc(f?.title ?? code)}</td><td>${f ? catTag(f) : ""}</td><td class="n mono">${n}</td>
<td style="width:40%"><div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div></td><td class="n mono">${pct.toFixed(1)}%</td></tr>`;
        })
        .join("")
    : "";
  const types = m ? Object.entries(m.types).filter(([t]) => t !== "*").sort((a, b) => b[1].n - a[1].n) : [];

  const catalogue = ATA.map((c) => {
    const items = o.faults.filter((f) => f.ata === c.ch && f.code !== "00-00");
    const head = `<tr class="sub"><td colspan="7"><b class="mono">ATA ${fmtAta(c.ch)}</b> · <b>${esc(c.title)}</b> <span class="dim">· other write-ups: ${c.other.log}, ${c.other.cat === "NOGO" ? "NO-GO until inspected" : c.other.cat === "NAI" ? "NAI" : `MEL ${c.other.cat}`}</span></td></tr>`;
    return (
      head +
      items
        .map(
          (f) =>
            `<tr><td class="mono">${esc(f.code)}</td><td class="mono">${fmtAta(f.ata)}-${esc(f.fic.slice(2))}</td><td class="mono">${f.log}</td><td>${esc(f.title)}${f.etops ? ` ${tag("ETOPS", "hold")}` : ""}<div class="dim">${esc(c.sections[f.fic.slice(2)] ?? "")}</div></td><td>${catTag(f)}</td><td class="n mono">${f.repairH} h</td><td class="dim">${f.maint ? `(M) ${esc(f.maint)}` : ""}${f.maint && f.ops ? "<br>" : ""}${f.ops ? `(O) ${esc(f.ops)}` : ""}</td></tr>`,
        )
        .join("")
    );
  }).join("");
  const ataRef = ATA.map(
    (c) =>
      `<details><summary><span class="mono">ATA ${fmtAta(c.ch)}</span> ${esc(c.title)}</summary><table class="grid"><tbody>${Object.entries(c.sections)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([k, v]) => `<tr><td class="mono" style="width:90px">${fmtAta(c.ch)}-${k}</td><td>${esc(v)}</td></tr>`)
        .join("")}</tbody></table></details>`,
  ).join("");

  const extRows = o.extended
    .map(
      (d) =>
        `<tr><td class="mono">${esc(reg3(d.registration))}</td><td class="mono">${ddmmyy(d.hil!.extended!.at)}</td><td>${esc(d.title)}</td><td>${catTag(d)}</td><td class="caps">NIL SPARE</td><td class="mono">${ddmmyy(d.hil!.extended!.due)}</td><td class="mono">${d.closedAt ? ddmmyy(d.closedAt) : ""}</td><td>${d.status === "closed" ? esc(faultFix(d) ?? "") : ""}</td></tr>`,
    )
    .join("");

  const body = `
<style>.bar{height:6px;background:var(--line2)}.bar i{display:block;height:100%;background:var(--acc)}.msg{padding:10px 14px;background:var(--info-bg);color:var(--info);border:1px solid var(--line);margin-bottom:12px}
details{border-bottom:1px solid var(--line2);padding:6px 0}details summary{cursor:pointer;font-weight:500}details .grid{margin:6px 0 4px}
code{font-family:"IBM Plex Mono",monospace;font-size:12px;background:var(--row);padding:1px 4px;border:1px solid var(--line2)}${RECORD_CSS}</style>
<div class="crumbs">Fleet Technical Services / Technical records</div>
<div class="head"><div><h1>Technical records: Hold Item List &amp; open defects</h1>
<div class="sub">Write-ups go to the AML (technical) or CML (cabin) of the aircraft. Deferred items are held on the HIL within their MEL repair interval; NO-GO items ground the aircraft until closed.</div></div>
<div><a class="btn" href="?format=json">Export JSON</a></div></div>
${o.msg ? `<div class="msg">${esc(o.msg)}</div>` : ""}
<div class="strip">
<div><div class="k">Open NO-GO (AOG)</div><div class="v">${nogo.length}</div></div>
<div><div class="k">Hold Item List</div><div class="v">${hil.length}</div></div>
<div><div class="k">HIL overdue</div><div class="v">${overdueN}</div></div>
<div><div class="k">Repeat discrepancies</div><div class="v">${repeats.length}</div></div>
<div><div class="k">Aircraft affected</div><div class="v">${new Set(o.open.map((d) => d.aircraftId)).size}</div></div>
<div><div class="k">Fault generator</div><div class="v" style="font-size:14px;margin-top:6px">${o.gen ? `On · ${(o.rate * 100).toFixed(1)}% / sector` : "Off (crew reports only)"}</div></div>
</div>

<section class="panel"><div class="ph"><h2>Open NO-GO items</h2><span class="meta">Aircraft AOG until rectified</span></div>
${nogo.length ? `<div class="scroll"><table class="grid"><thead><tr><th>A/C</th><th>Log seq</th><th>FIC</th><th>Subject / complaint</th><th>Reported (UTC)</th><th>Rectification due</th><th>Sign</th><th></th></tr></thead><tbody>${nogoRows}</tbody></table></div>` : `<div class="empty">No aircraft grounded by an open defect.</div>`}
</section>

<section class="panel"><div class="ph"><h2>Hold Item List control sheet (fleet)</h2><span class="meta">Repair interval: A as stated · B 3 days · C 10 days · D 120 days from the day after discovery · NAI next maintenance opportunity</span></div>
${hil.length ? `<div class="scroll"><table class="grid">${HIL_HEAD(true)}<tbody>${hilRows(hil, true)}</tbody></table></div>` : `<div class="empty">No open Hold Items.</div>`}
<div class="note">Extension: Cat B and C only, one time, up to the maximum repair interval. An overdue HIL grounds the aircraft until the item is closed.</div>
</section>

${repeats.length ? `<section class="panel"><div class="ph"><h2>Repeat discrepancies</h2><span class="meta">Same fault within 30 days of closure, or open more than 15 days</span></div>
<div class="scroll"><table class="grid"><thead><tr><th>A/C</th><th>Log seq</th><th>Subject</th><th>Reason</th></tr></thead><tbody>${repeats.map((d) => `<tr><td class="mono">${esc(reg3(d.registration))}</td><td class="mono">${esc(d.log)} ${esc(d.seq)}</td><td>${esc(d.title)}</td><td class="caps">${esc(d.repeat ?? "OPEN MORE THAN 15 DAYS")}</td></tr>`).join("")}</tbody></table></div></section>` : ""}

${extRows ? `<section class="panel"><div class="ph"><h2>MEL / HIL extension report</h2></div><div class="scroll"><table class="grid"><thead><tr><th>A/C</th><th>Date ext.</th><th>Description</th><th>Cat</th><th>Reason</th><th>Due</th><th>Closed</th><th>Remarks</th></tr></thead><tbody>${extRows}</tbody></table></div></section>` : ""}

<section class="panel"><div class="ph"><h2>Real-world data model</h2><span class="meta">${m ? `${m.records} records imported ${esc(utc(m.at))} UTC · ${m.matched} matched to the catalogue` : "No data imported yet"}</span></div>
<div class="tools" style="display:block">
<form method="post" action="/defects/import" enctype="multipart/form-data" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
<input type="file" name="file" accept=".csv,.txt,text/csv" required><button class="btn pri">Import CSV</button>
<span class="dim">Columns (any order): <code>type</code> (e.g. B738 / 737-800), <code>ata</code>, <code>fic</code> or <code>jasc</code> code, <code>description</code>, optional <code>count</code>. Works with AML/snag exports and FAA SDR data.</span>
</form></div>
${
  all
    ? `<div class="note">How faults would be generated: after each accepted sector, a write-up is raised with probability ${(o.rate * 100).toFixed(1)}%; which fault is chosen in proportion to how often it appears in the real data for that aircraft type (falling back to all types). ${o.gen ? "The generator is <b>on</b>." : "The generator is <b>off</b>: set <code>DEFECT_GEN=on</code> to enable it."}</div>
<div class="scroll"><table class="grid"><thead><tr><th>Code</th><th>Fault</th><th>Category</th><th class="n">Reports</th><th>Share</th><th class="n">%</th></tr></thead><tbody>${top}</tbody></table></div>
<div class="note">Types in the data: ${types.map(([t, v]) => `<span class="mono">${esc(t)}</span> ${v.n}${o.fleetTypes.includes(t) ? "" : " <span class='dim'>(not in fleet)</span>"}`).join(" · ") || "none"}</div>`
    : ""
}
</section>

<section class="panel"><div class="ph"><h2>Fault catalogue by ATA chapter</h2><span class="meta">${o.faults.length - 1} faults · MEL ref · FIC (chapter-section) · log book · category · simulated rectification time</span></div>
<div class="scroll"><table class="grid"><thead><tr><th>MEL ref</th><th>FIC</th><th>Log</th><th>Fault / section</th><th>Category</th><th class="n">Repair time</th><th>Procedures</th></tr></thead><tbody>${catalogue}</tbody></table></div>
<div class="note">Any chapter and section can also be written up as "Other" (FIC chapter-section), assessed by the chapter default shown above.</div>
</section>

<section class="panel"><div class="ph"><h2>ATA 100 chapter reference</h2><span class="meta">${ATA.length} chapters · iSpec 2200 sections</span></div>
<div style="padding:8px 14px" class="ata">${ataRef}</div></section>`;
  return layout({ title: "IJV technical records", active: "defects", live: o.live, lastPoll: o.lastPoll, body, script: ACTION_SCRIPT });
}
