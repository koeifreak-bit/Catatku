/** GET /defects: fleet-wide open/deferred tech-log items, fault catalogue and the real-data model. */
import type { Defect, DefectModel, Fault } from "./defects";
import { esc, layout, tag, utc } from "./ui";

export const catTag = (d: { cat: Defect["cat"] }) => (d.cat === "NOGO" ? tag("NO-GO", "crit") : tag(`MEL ${d.cat}`, d.cat === "A" || d.cat === "B" ? "warn" : "info"));
export const statusTag = (d: Defect) =>
  d.status === "rectified" ? tag("Rectified", "ok") : d.status === "open" ? tag("Open · AOG", "crit") : tag("Deferred", "warn");

export const RECTIFY_SCRIPT = `
document.addEventListener("click",async e=>{const b=e.target.closest("button[data-rectify]");if(!b)return;
const ref=b.dataset.rectify;if(!confirm("Close "+ref+" now (CRS by maintenance control)?"))return;b.disabled=true;
const r=await fetch("/defects/rectify?ref="+encodeURIComponent(ref),{method:"POST"});if(r.ok)location.reload();else{alert("Failed: "+r.status);b.disabled=false}});`;

export function renderDefectsPage(o: {
  open: Defect[];
  model: DefectModel | null;
  faults: Fault[];
  live: boolean;
  lastPoll: string | null;
  gen: boolean;
  rate: number;
  msg: string | null;
  fleetTypes: string[];
}) {
  const open = [...o.open].sort((a, b) => (a.cat === "NOGO" ? -1 : 0) - (b.cat === "NOGO" ? -1 : 0) || (a.deadline ?? "").localeCompare(b.deadline ?? ""));
  const rows = open
    .map(
      (d) => `<tr><td><a class="mono reg" href="/afl/${encodeURIComponent(d.registration)}">${esc(d.registration)}</a></td><td class="mono">${esc(d.ref)}</td>
<td class="mono">${String(d.ata).padStart(2, "0")}</td><td>${esc(d.title)}${d.description ? `<div class="dim">${esc(d.description)}</div>` : ""}</td><td>${catTag(d)}</td><td>${statusTag(d)}</td>
<td class="mono">${esc(utc(d.reportedAt))}</td><td class="mono">${d.deadline ? esc(utc(d.deadline)) : "—"}</td><td class="mono">${esc(utc(d.repairDue))}</td>
<td>${esc(d.reportedBy.name)}</td><td><button class="btn" data-rectify="${esc(d.ref)}">Rectify</button></td></tr>`,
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

  const catalogue = o.faults
    .filter((f) => f.code !== "00-00")
    .map((f) => `<tr><td class="mono">${esc(f.code)}</td><td>${esc(f.title)}</td><td>${catTag(f)}</td><td class="n mono">${f.repairH} h</td><td class="dim">${esc(f.ops ?? "")}</td></tr>`)
    .join("");

  const body = `
<style>.bar{height:6px;background:var(--line2)}.bar i{display:block;height:100%;background:var(--acc)}.msg{padding:10px 14px;background:var(--info-bg);color:var(--info);border:1px solid var(--line);margin-bottom:12px}
code{font-family:"IBM Plex Mono",monospace;font-size:12px;background:var(--row);padding:1px 4px;border:1px solid var(--line2)}</style>
<div class="crumbs">Fleet Technical Services / Defects</div>
<div class="head"><div><h1>Technical log: open and deferred items</h1>
<div class="sub">Pilot write-ups from Discord <span class="mono">/defect</span> and the e-AFL. GO items are deferred under the MEL; NO-GO items ground the aircraft until rectified.</div></div>
<div><a class="btn" href="?format=json">Export JSON</a></div></div>
${o.msg ? `<div class="msg">${esc(o.msg)}</div>` : ""}
<div class="strip">
<div><div class="k">Open items</div><div class="v">${open.length}</div></div>
<div><div class="k">NO-GO (AOG)</div><div class="v">${open.filter((d) => d.cat === "NOGO").length}</div></div>
<div><div class="k">Deferred (MEL)</div><div class="v">${open.filter((d) => d.cat !== "NOGO").length}</div></div>
<div><div class="k">Aircraft affected</div><div class="v">${new Set(open.map((d) => d.aircraftId)).size}</div></div>
<div><div class="k">Fault generator</div><div class="v" style="font-size:14px;margin-top:6px">${o.gen ? `On · ${(o.rate * 100).toFixed(1)}% / sector` : "Off (pilot reports only)"}</div></div>
</div>

<section class="panel"><div class="ph"><h2>Open items (ADD / HIL)</h2><span class="meta">Repair completes automatically at the time shown (auto CRS)</span></div>
${open.length ? `<div class="scroll"><table class="grid"><thead><tr><th>Aircraft</th><th>Ref</th><th>ATA</th><th>Defect</th><th>Category</th><th>Status</th><th>Reported (UTC)</th><th>MEL deadline</th><th>Repair due</th><th>Reported by</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty">No open technical log items.</div>`}
</section>

<section class="panel"><div class="ph"><h2>Real-world data model</h2><span class="meta">${m ? `${m.records} records imported ${esc(utc(m.at))} UTC · ${m.matched} matched to the catalogue` : "No data imported yet"}</span></div>
<div class="tools" style="display:block">
<form method="post" action="/defects/import" enctype="multipart/form-data" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
<input type="file" name="file" accept=".csv,.txt,text/csv" required><button class="btn pri">Import CSV</button>
<span class="dim">Columns (any order): <code>type</code> (e.g. B738 / 737-800), <code>ata</code> or <code>jasc</code> code, <code>description</code>, optional <code>count</code>. Works with FAA SDR exports and operator tech-log exports.</span>
</form></div>
${
  all
    ? `<div class="note">How faults would be generated: after each accepted sector, a fault is raised with probability ${(o.rate * 100).toFixed(1)}%; which fault is chosen in proportion to how often it appears in the real data for that aircraft type (falling back to all types). ${o.gen ? "The generator is <b>on</b>." : "The generator is <b>off</b>: set <code>DEFECT_GEN=on</code> to enable it."}</div>
<div class="scroll"><table class="grid"><thead><tr><th>Code</th><th>Fault</th><th>Category</th><th class="n">Reports</th><th>Share</th><th class="n">%</th></tr></thead><tbody>${top}</tbody></table></div>
<div class="note">Types in the data: ${types.map(([t, v]) => `<span class="mono">${esc(t)}</span> ${v.n}${o.fleetTypes.includes(t) ? "" : " <span class='dim'>(not in fleet)</span>"}`).join(" · ") || "none"}</div>`
    : ""
}
</section>

<section class="panel"><div class="ph"><h2>Fault catalogue</h2><span class="meta">MEL categories: A as stated · B 3 days · C 10 days · D 120 days (from the day after discovery)</span></div>
<div class="scroll"><table class="grid"><thead><tr><th>Code</th><th>Fault</th><th>Category</th><th class="n">Repair time</th><th>Operational procedure (O)</th></tr></thead><tbody>${catalogue}</tbody></table></div>
</section>`;
  return layout({ title: "IJV technical log: defects", active: "defects", live: o.live, lastPoll: o.lastPoll, body, script: RECTIFY_SCRIPT });
}
