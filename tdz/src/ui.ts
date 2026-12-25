/**
 * Shared look: fleet-performance style (dark navy application bar with right-aligned views, light grey work
 * area, white cards and dense data grids, square status tags). IJV branding only.
 * No external scripts; one web font (IBM Plex) from Google Fonts, with system fallbacks.
 */

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const utc = (iso?: string | null) => (iso ? iso.slice(0, 16).replace("T", " ") : "—");
export const utcDate = (iso?: string | null) => (iso ? iso.slice(0, 10) : "—");
export const hhmm = (sec?: number | null) =>
  sec == null || !Number.isFinite(sec) ? "—" : `${Math.floor(sec / 3600)}:${String(Math.round((sec % 3600) / 60)).padStart(2, "0")}`;

export type Tone = "ok" | "warn" | "crit" | "hold" | "info" | "mute";

export const tag = (text: string, tone: Tone) => `<span class="tag t-${tone}">${esc(text)}</span>`;

const CSS = `
:root{--bar:#111a2e;--bar2:#1f2a44;--bar-ink:#ffffff;--bar-mute:#b4bccb;--bg:#f2f3f5;--panel:#fff;--line:#dcdfe5;--line2:#eceef1;
--ink:#1d2433;--ink2:#4a5263;--mute:#7a8191;--acc:#00205b;--link:#005eb8;--hot:#d8232a;--acc-ink:#fff;--row:#f7f8fa;
--ok:#18794e;--ok-bg:#e6f4ec;--warn:#9a5b00;--warn-bg:#fdf1dc;--crit:#b42318;--crit-bg:#fdeceb;--hold:#4338ca;--hold-bg:#eceefe;--info:#0b5cc4;--info-bg:#e7f0fc;--mute-bg:#eef1f4}
@media (prefers-color-scheme:dark){:root{--bar:#0a101d;--bar2:#18223a;--bg:#10151f;--panel:#171e2b;--line:#2b3445;--line2:#222a39;--ink:#e2e6ee;--ink2:#b1b9c8;--mute:#8790a2;--acc:#7da6ff;--link:#7db3ff;--row:#1b2331;
--ok:#4cc38a;--ok-bg:#12301f;--warn:#e9b44c;--warn-bg:#33270f;--crit:#ff7b72;--crit-bg:#3a1a17;--hold:#a5a8ff;--hold-bg:#22244a;--info:#7fb0ff;--info-bg:#152a47;--mute-bg:#1d2836}}
*{box-sizing:border-box}html,body{margin:0}body{background:var(--bg);color:var(--ink);font:13px/1.45 Roboto,"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
.mono{font-family:"IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.appbar{background:var(--bar);color:var(--bar-ink);display:flex;align-items:stretch;height:46px;padding:0 0 0 18px;gap:0;position:sticky;top:0;z-index:20}
.brand{display:flex;align-items:center;gap:14px;white-space:nowrap}
.brand .mk{font:700 21px/1 Roboto,sans-serif;letter-spacing:-.5px;text-transform:lowercase}.brand .mk i{font-style:normal;color:#9fb6e8;font-weight:400}
.brand .div{width:1px;height:22px;background:#ffffff55}.brand b{font-weight:400;font-size:14px;letter-spacing:.1px}
.nav{display:flex;align-items:stretch;margin-left:auto}.nav a{color:#fff;display:flex;align-items:center;padding:0 16px;font-weight:500;font-size:13px;border-bottom:3px solid transparent}
.nav a:hover{background:#ffffff12;text-decoration:none}.nav a.on{background:var(--bar2);border-bottom-color:var(--hot)}
.appbar .right{display:flex;align-items:center;gap:16px;color:#fff;font-size:12.5px;white-space:nowrap;padding:0 16px;border-left:1px solid #ffffff26}
.dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#3ccf8e;margin-right:6px;vertical-align:1px}.dot.off{background:#e9b44c}
.wrap{max-width:1440px;margin:0 auto;padding:16px}
.crumbs{color:var(--mute);font-size:12px;margin:2px 0 6px}.crumbs a{color:var(--mute)}
.head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:12px}
h1{font-size:20px;font-weight:600;margin:0}h2{font-size:13px;font-weight:600;margin:0;text-transform:uppercase;letter-spacing:.6px;color:var(--ink2)}
.sub{color:var(--mute);margin-top:2px}
.strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));background:var(--panel);border:1px solid var(--line);margin-bottom:12px}
.strip>div{padding:10px 14px;border-right:1px solid var(--line2)}.strip>div:last-child{border-right:0}
.strip .k{font-size:11px;color:var(--mute);text-transform:uppercase;letter-spacing:.5px}.strip .v{font-size:20px;font-weight:600;margin-top:2px;font-variant-numeric:tabular-nums}
.strip .v small{font-size:12px;color:var(--mute);font-weight:400;margin-left:4px}
.panel{background:var(--panel);border:1px solid var(--line);margin-bottom:12px}
.ph{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;border-bottom:1px solid var(--line)}
.ph .meta{color:var(--mute);font-size:12px}
.tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 14px;border-bottom:1px solid var(--line);background:var(--row)}
input,select,textarea{font:inherit;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:2px;padding:6px 8px}
input:focus,select:focus,textarea:focus{outline:2px solid var(--acc);outline-offset:-1px}
input[type=search]{min-width:240px}
.btn{font:inherit;font-weight:500;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:2px;padding:5px 10px;cursor:pointer;white-space:nowrap}
.btn:hover{border-color:var(--ink2)}.btn.pri{background:var(--acc);border-color:var(--acc);color:var(--acc-ink)}.btn.hot{background:var(--hot);border-color:var(--hot);color:#fff}.btn:disabled{opacity:.5;cursor:wait}
.grid{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.grid th{text-align:left;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--mute);background:var(--row);border-bottom:1px solid var(--line);padding:7px 10px;white-space:nowrap}
.grid td{border-bottom:1px solid var(--line2);padding:7px 10px;vertical-align:top}
.grid tr:hover td{background:var(--row)}.grid td.n{text-align:right}.grid th.n{text-align:right}
.grid td.mono{white-space:nowrap}.grid .reg{font-weight:600}h1 .mono{font-size:inherit}.grid .dim{color:var(--mute)}
.scroll{overflow-x:auto}
.tag{display:inline-block;font-size:11px;font-weight:600;letter-spacing:.3px;text-transform:uppercase;padding:2px 6px;border-radius:2px;border:1px solid transparent;white-space:nowrap}
.t-ok{color:var(--ok);background:var(--ok-bg)}.t-warn{color:var(--warn);background:var(--warn-bg)}.t-crit{color:var(--crit);background:var(--crit-bg)}
.t-hold{color:var(--hold);background:var(--hold-bg)}.t-info{color:var(--info);background:var(--info-bg)}.t-mute{color:var(--mute);background:var(--mute-bg)}
.kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}.kv>div{padding:10px 14px;border-right:1px solid var(--line2);border-bottom:1px solid var(--line2)}
.kv .k{font-size:11px;color:var(--mute);text-transform:uppercase;letter-spacing:.5px}.kv .v{margin-top:3px}
.note{color:var(--mute);font-size:12px;padding:10px 14px}
.empty{color:var(--mute);padding:18px 14px}
#msg{min-height:18px;color:var(--ink2);font-size:12px}
details.bulk summary{cursor:pointer;color:var(--acc);font-weight:500}details.bulk[open]{padding-bottom:4px}
.foot{color:var(--mute);font-size:11px;margin:10px 0 24px}
@media (max-width:760px){.appbar{gap:10px;padding:0 10px;overflow-x:auto}.brand small,.appbar .right .hide-s{display:none}.wrap{padding:10px}input[type=search]{min-width:0;width:100%}}
@media print{.appbar,.tools,.btn{display:none!important}body{background:#fff}.panel{border-color:#999}}
`;

export function layout(opts: { title: string; active: "aog" | "maintenance" | "afl" | "defects" | "telex"; live: boolean; lastPoll: string | null; body: string; script?: string }) {
  const nav = (href: string, key: string, label: string) => `<a href="${href}" class="${opts.active === key ? "on" : ""}">${label}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600;700&family=Roboto:wght@400;500;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
<header class="appbar">
  <div class="brand"><span class="mk">ijv<i>.tech</i></span><span class="div"></span><b>Fleet Performance</b></div>
  <nav class="nav">${nav("/aog", "aog", "Fleet View")}${nav("/maintenance", "maintenance", "Maintenance")}${nav("/defects", "defects", "Tech Records")}${nav("/reports/serviceability?format=html", "telex", "Serviceability")}${opts.active === "afl" ? `<a class="on">e-AFL</a>` : ""}</nav>
  <div class="right"><span><span class="dot${opts.live ? "" : " off"}"></span>${opts.live ? "Live" : "Test mode"}</span><span class="hide-s">${esc(new Date().toUTCString().slice(5, 22))} UTC</span></div>
</header>
<main class="wrap">${opts.body}
<div class="foot">Real-world movement data © adsb.lol contributors (ODbL). PIREP data: vAMSYS. All times UTC.</div></main>
${opts.script ? `<script>${opts.script}</script>` : ""}
</body></html>`;
}
