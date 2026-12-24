/** Serviceability page: generated telex, MCC telex import and the imported plan. */
import type { AogState } from "./aog";
import { entryState, TELEX_NOTE, type TelexEntry } from "./telex";
import { esc, layout, tag, utc } from "./ui";

export function renderTelexPage(o: {
  text: string;
  plan: { importedAt: string; issued: string; ref: string | null; saving: string[]; entries: (TelexEntry & { registration?: string; aircraftId?: number })[] } | null;
  aog: AogState;
  live: boolean;
  msg: string | null;
}) {
  const now = Date.now();
  const rows = (o.plan?.entries ?? [])
    .map((e) => {
      const state = entryState(e, now);
      const held = e.aircraftId ? o.aog.aog[String(e.aircraftId)] : undefined;
      const status = !e.aircraftId
        ? tag("Not in IJV fleet", "mute")
        : state === "scheduled"
          ? tag("Scheduled", "info")
          : state === "ended"
            ? tag("Ended", "mute")
            : held?.note?.startsWith(TELEX_NOTE)
              ? tag(e.grounded ? "Grounded" : "In maintenance", e.grounded ? "crit" : "warn")
              : held
                ? tag("AOG (other reason)", "hold")
                : tag("Pending", "warn");
      return `<tr><td class="mono">${esc(e.type)}</td><td>${e.registration ? `<a class="mono reg" href="/afl/${encodeURIComponent(e.registration)}">${esc(e.registration)}</a>` : `<span class="mono dim">PK-${esc(e.reg3)}</span>`}</td>
<td class="mono">${esc(utc(e.from))}</td><td class="mono">${e.until ? esc(utc(e.until)) : "—"}</td><td class="caps">${esc(e.reason)}</td><td class="mono">${esc(e.station ?? "")}</td><td>${status}</td></tr>`;
    })
    .join("");

  const body = `
<style>.caps{text-transform:uppercase;font-family:"IBM Plex Mono",monospace;font-size:12px}.msg{padding:10px 14px;background:var(--info-bg);color:var(--info);border:1px solid var(--line);margin-bottom:12px}
textarea{width:100%;min-height:180px;font-family:"IBM Plex Mono",monospace;font-size:12px}</style>
<div class="crumbs">Fleet Technical Services / Serviceability telex</div>
<div class="head"><div><h1>Aircraft serviceability</h1><div class="sub">14-day forecast from maintenance periods, the imported MCC plan, AOG and open NO-GO defects. Also on Discord: <span class="mono">/serviceability</span></div></div>
<div><a class="btn" href="/reports/serviceability">Plain text</a></div></div>
${o.msg ? `<div class="msg">${esc(o.msg)}</div>` : ""}
<section class="panel"><div class="ph"><h2>Generated telex</h2><span class="meta">IJV fleet · times UTC</span></div>
<pre class="mono" style="margin:0;padding:14px;overflow-x:auto;line-height:1.5">${esc(o.text)}</pre></section>

<section class="panel"><div class="ph"><h2>Import MCC telex</h2><span class="meta">Paste a real "AIRCRAFT SERVICEABILITY PERIOD" message</span></div>
<form method="post" action="/reports/telex/import" style="padding:12px 14px">
<textarea name="telex" required placeholder="2B88FC RCVD 23DEC26 1357Z&#10;…&#10;SUBJ AIRCRAFT SERVICEABILITY PERIOD 24DEC26-06JAN27&#10;…"></textarea>
<div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap"><button class="btn pri">Import and apply</button>
<span class="dim">Maintenance lines hide the aircraft for their period (local time WIB; "NOON" = 12:00 WIB, a date alone = until the end of that day). GROUNDED aircraft stay hidden until a newer telex or staff release them. Importing replaces the previous plan.</span></div>
</form></section>

${
  o.plan
    ? `<section class="panel"><div class="ph"><h2>Imported plan</h2><span class="meta">${esc(o.plan.ref ?? "Telex")} · issued ${esc(utc(o.plan.issued))} UTC · imported ${esc(utc(o.plan.importedAt))} UTC</span></div>
<div class="scroll"><table class="grid"><thead><tr><th>Type</th><th>A/C</th><th>From (UTC)</th><th>Until (UTC)</th><th>Work</th><th>Sta</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
${o.plan.saving.length ? `<div class="note"><b>FH/FC saving requested:</b><br>${o.plan.saving.map((x) => `<span class="mono">${esc(x)}</span>`).join("<br>")}</div>` : ""}
<form method="post" action="/reports/telex/clear" style="padding:0 14px 12px" onsubmit="return confirm('Clear the imported plan and release its aircraft?')"><button class="btn">Clear plan</button></form>
</section>`
    : ""
}`;
  return layout({ title: "IJV aircraft serviceability", active: "telex", live: o.live, lastPoll: o.aog.lastPoll, body });
}
