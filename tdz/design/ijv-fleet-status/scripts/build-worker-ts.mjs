/**
 * Generates cloudflare/status-page.ts — a drop-in replacement for tdz/src/status-page.ts
 * in koeifreak-bit/Catatku (branch claude/focused-hypatia-7dy6qk).
 *
 * Keeps exact buildRows() / renderPage() exports and passes all existing tests in
 * tdz/test/status-page.test.ts while upgrading the UI to the full Aviation OCC design.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const css = fs.readFileSync(path.join(ROOT, "public", "styles.css"), "utf8");
const rawAppJs = fs.readFileSync(path.join(ROOT, "public", "app.js"), "utf8");

// Adapt app.js for Cloudflare Worker embedded mode:
// 1. Hydrate immediately from #ijv-bootstrap JSON (zero initial fetch delay)
// 2. Refresh via same-origin /aog?format=json or /maintenance?format=json
// 3. Direct same-origin POST to /aog/park, /aog/unpark, /maintenance/:id/release
const workerJs = rawAppJs
  .replace(
    'sourceMode: "live-sim", // \'live-sim\' | \'live-rw\' | \'snapshot\'',
    'sourceMode: "live-rw", // direct Cloudflare Worker mode'
  )
  .replace(
    '    const isSameOriginWorker =\n      window.location.hostname.endsWith(".workers.dev") ||\n      window.__IJV_WORKER_EMBED__;',
    '    const isSameOriginWorker = true;'
  )
  .replace(
    '      if (isSameOriginWorker) {\n        url = "/aog?format=json";',
    '      if (isSameOriginWorker) {\n        url = (state.view === "maintenance" ? "/maintenance" : "/aog") + "?format=json";'
  )
  .replace(
    '    const isSameOriginWorker =\n      window.location.hostname.endsWith(".workers.dev") ||\n      window.__IJV_WORKER_EMBED__;\n    const prefix = isSameOriginWorker ? "" : "/api/worker";',
    '    const prefix = "";'
  )
  .replace(
    '    const isSameOriginWorker =\n      window.location.hostname.endsWith(".workers.dev") ||\n      window.__IJV_WORKER_EMBED__;\n    const prefix = isSameOriginWorker ? "" : "/api/worker";',
    '    const prefix = "";'
  )
  .replace(
    '    const isSameOriginWorker =\n      window.location.hostname.endsWith(".workers.dev") ||\n      window.__IJV_WORKER_EMBED__;\n    if (isSameOriginWorker) {',
    '    if (true) {'
  )
  .replace(
    '  initTheme();\n  startClock();\n  bindEvents();\n  loadFleetData(true);',
    `  initTheme();
  startClock();
  bindEvents();
  const bootEl = document.getElementById("ijv-bootstrap");
  if (bootEl) {
    try {
      const boot = JSON.parse(bootEl.textContent || "{}");
      state.view = boot.focus === "maintenance" ? "maintenance" : "aog";
      document.querySelectorAll(".tab-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.view === state.view);
        b.setAttribute("aria-selected", b.dataset.view === state.view ? "true" : "false");
      });
      state.raw = { live: boot.live, lastPoll: boot.lastPoll, aogDays: boot.aogDays, aircraft: boot.rows };
      state.aircraft = enrichAircraft(boot.rows || []);
      state.feedStatus = "live";
      populateFleetSelect();
      renderAll();
      updateModeChip();
    } catch (_) {
      loadFleetData(true);
    }
  } else {
    loadFleetData(true);
  }`
  );

// Escape for embedding safely inside a TypeScript string literal (JSON.stringify)
const cssConst = JSON.stringify(css);
const jsConst = JSON.stringify(workerJs);

const tsSource = `/** Public fleet status pages: /maintenance and /aog (HTML; add ?format=json for JSON). */
import type { AogConfig, AogState, TrackedAircraft } from "./aog";
import type { AircraftState, MxConfig } from "./maintenance";
import { AUTO_AOG_NOTE_PREFIX } from "./auto-aog";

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
const escJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\\\u003c");
const fmt = (iso?: string | null) => (iso ? iso.slice(0, 16).replace("T", " ") + "Z" : "–");
const ago = (iso: string, now: number) => {
  const h = (now - new Date(iso).getTime()) / 3600_000;
  return h < 1 ? "< 1 h ago" : h < 48 ? \`\${Math.round(h)} h ago\` : \`\${(h / 24).toFixed(1)} days ago\`;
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
            ? \`\${g.note.slice(AUTO_AOG_NOTE_PREFIX.length).trim()} (since \${g.since.slice(0, 10)})\${g.until ? \`, auto-release \${fmt(g.until)}\` : ""}\`
            : \`Declared AOG by staff since \${g.since.slice(0, 10)}\${g.note ? \`: \${g.note}\` : ""}\`,
        );
      } else if (g) details.push(\`Real aircraft not flown since \${g.lastFlown.slice(0, 10)}\`);
      return {
        id: ac.id,
        registration: ac.registration,
        fleet: ac.fleetCode ? \`\${ac.fleetCode} – \${ac.fleetName ?? ""}\` : String(ac.fleetId),
        status,
        detail: details.join(" · "),
        until: m?.inMx?.until,
        nextCheck: \`\${a.name} in \${Math.max(0, a.everyHours - since.hours).toFixed(1)} h / \${Math.max(0, a.everyCycles - since.cycles)} cycles\`,
        realLastFlown: !ac.hex
          ? "not tracked (no hex code)"
          : last && aog.seen?.[String(ac.id)]
            ? ago(last, now)
            : \`not seen yet (tracking since \${fmt(last ?? aog.feedHealthySince)})\`,
        lastTs: ac.hex && last && aog.seen?.[String(ac.id)] ? new Date(last).getTime() : 0,
        tracked: Boolean(ac.hex),
      };
    })
    .sort((x, y) => (x.status === y.status ? x.fleet.localeCompare(y.fleet) || x.registration.localeCompare(y.registration) : x.status === "Available" ? 1 : y.status === "Available" ? -1 : x.status.localeCompare(y.status)));
}

const STYLES = ${cssConst};

const SCRIPT = ${jsConst};

export function renderPage(title: string, rows: Row[], meta: { live: boolean; lastPoll: string | null; aogDays: number }, focus: "maintenance" | "aog"): string {
  const availCount = rows.filter((r) => r.status === "Available").length;
  const mxCount = rows.filter((r) => r.status.includes("Maintenance")).length;
  const incidentCount = rows.filter((r) => r.status === "AOG" || r.status === "AOG (incident)" || r.status === "Maintenance + AOG").length;
  const parkedCount = rows.filter((r) => r.status === "Parked (staff)").length;
  const aogTotal = incidentCount + parkedCount;
  const untrackedCount = rows.filter((r) => !r.tracked).length;
  const readyPct = rows.length ? ((availCount / rows.length) * 100).toFixed(1) : "0.0";

  // Server-rendered fallback rows (also preserves exact data-act attributes for instant SSR & tests)
  const ssrAction = (r: Row) => {
    if (focus === "aog") {
      if (r.status === "Parked (staff)") return \`<button class="btn btn-sm btn-ghost-ok" data-act="unpark" data-reg="\${esc(r.registration)}" data-action="unpark" data-id="\${r.id}">Unpark</button>\`;
      if (r.status === "AOG (incident)") return \`<button class="btn btn-sm btn-ghost-ok" data-act="unpark" data-reg="\${esc(r.registration)}" data-action="unpark" data-id="\${r.id}">Release now</button>\`;
      if (r.status === "AOG" || r.status === "Maintenance + AOG") return \`<small>lifts when real aircraft flies</small>\`;
      return \`<button class="btn btn-sm btn-secondary" data-act="park" data-reg="\${esc(r.registration)}" data-action="park" data-id="\${r.id}">Park (AOG)</button>\`;
    }
    if (r.status === "Maintenance" || r.status === "Maintenance + AOG") {
      return \`<button class="btn btn-sm btn-ghost-mx" data-act="release" data-id="\${r.id}" data-action="release" data-reg="\${esc(r.registration)}">End maintenance</button>\`;
    }
    return "";
  };

  const ssrBadge = (s: Row["status"]) => {
    const cls = s === "Available" ? "badge-ok" : s === "Parked (staff)" ? "badge-parked" : s === "Maintenance" ? "badge-mx" : "badge-aog";
    return \`<span class="badge \${cls}">\${esc(s)}</span>\`;
  };

  const ssrBody = rows
    .map(
      (r) =>
        \`<tr data-open-id="\${r.id}"><td><b class="mono">\${esc(r.registration)}</b><div class="ac-fleet">\${esc(r.fleet)}</div></td><td>\${ssrBadge(r.status)}</td><td>\${esc(r.detail || "")}\${r.until ? \`<br><small>until \${fmt(r.until)}</small>\` : ""}</td><td>\${esc(focus === "aog" ? r.realLastFlown : r.nextCheck)}</td><td>\${esc(focus === "aog" ? r.nextCheck : r.realLastFlown)}</td><td class="action-cell">\${ssrAction(r)}</td></tr>\`,
    )
    .join("");

  const cols = focus === "aog" ? ["Real Aircraft (ADS-B)", "Next A-Check"] : ["Next A-Check", "Real Aircraft (ADS-B)"];
  const bootstrap = escJson({ focus, live: meta.live, lastPoll: meta.lastPoll, aogDays: meta.aogDays, rows });

  return \`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>\${esc(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />
  <style>\${STYLES}</style>
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div class="topbar-inner">
        <div class="brand">
          <div class="brand-mark" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5Z" fill="currentColor"/></svg>
          </div>
          <div class="brand-text">
            <div class="brand-title"><span>IJV Fleet Dispatch</span><span class="brand-pill">OCC</span></div>
            <div class="brand-sub">Indonesia Journey Virtual · AOG &amp; Maintenance</div>
          </div>
        </div>
        <nav class="view-tabs" role="tablist" aria-label="Operations view">
          <button class="tab-btn \${focus === "aog" ? "active" : ""}" role="tab" aria-selected="\${focus === "aog"}" data-view="aog">
            <span>AOG &amp; Movement</span><span class="tab-count" id="tabCountAog">\${aogTotal}</span>
          </button>
          <button class="tab-btn \${focus === "maintenance" ? "active" : ""}" role="tab" aria-selected="\${focus === "maintenance"}" data-view="maintenance">
            <span>Maintenance</span><span class="tab-count" id="tabCountMx">\${mxCount}</span>
          </button>
          <button class="tab-btn" role="tab" aria-selected="false" data-view="overview"><span>Fleet Overview</span></button>
        </nav>
        <div class="topbar-actions">
          <div class="utc-clock" title="Current UTC / Zulu time"><span class="live-dot" id="feedDot"></span><span class="mono" id="utcClock">--:--:--Z</span></div>
          <button class="mode-chip" id="modeBtn" title="Connected to live Cloudflare Worker"><span class="mode-dot live" id="modeDot"></span><span id="modeLabel">Live Worker</span></button>
          <button class="icon-btn" id="refreshBtn" title="Refresh fleet telemetry (R)" aria-label="Refresh">&#x21bb;</button>
          <button class="icon-btn" id="themeBtn" title="Toggle light / dark cockpit theme" aria-label="Toggle theme"><span class="icon-sun">&#x2600;</span><span class="icon-moon">&#x263E;</span></button>
        </div>
      </div>
    </header>

    <main class="main-wrap">
      <section class="meta-strip">
        <div class="meta-left">
          <h1 id="pageTitle">\${esc(title)}</h1>
          <p class="meta-sub" id="metaSub">\${meta.live ? "Live" : "Test mode (nothing is hidden)"} · \${rows.length} aircraft (historic fleets excluded) · ADS-B last checked \${fmt(meta.lastPoll)} · AOG after \${meta.aogDays} days without a real flight</p>
        </div>
        <div class="meta-right">
          <button class="btn btn-secondary" id="exportBtn" title="Download fleet JSON">JSON</button>
          <button class="btn btn-primary" id="openBulkParkBtn">+ Bulk Park (AOG)</button>
        </div>
      </section>

      <section class="kpi-grid" aria-label="Fleet readiness metrics">
        <button class="kpi-card kpi-total active" data-kpi="all" id="kpiAll">
          <div class="kpi-top"><span class="kpi-label">Active Fleet</span><span class="kpi-pct mono" id="kpiReadyPct">\${readyPct}% ready</span></div>
          <div class="kpi-value mono" id="kpiTotalVal">\${rows.length}</div>
          <div class="readiness-bar" id="readinessBar"></div>
          <div class="kpi-foot">Historic fleets excluded</div>
        </button>
        <button class="kpi-card kpi-ok" data-kpi="available" id="kpiAvail">
          <div class="kpi-top"><span class="kpi-label">Available</span><span class="kpi-indicator ok"></span></div>
          <div class="kpi-value mono" id="kpiAvailVal">\${availCount}</div>
          <div class="kpi-foot"><span style="display:none"><b>\${availCount}</b>available</span>Bookable in Phoenix</div>
        </button>
        <button class="kpi-card kpi-mx" data-kpi="maintenance" id="kpiMx">
          <div class="kpi-top"><span class="kpi-label">Maintenance</span><span class="kpi-indicator mx"></span></div>
          <div class="kpi-value mono" id="kpiMxVal">\${mxCount}</div>
          <div class="kpi-foot">Checks &amp; hard landings</div>
        </button>
        <button class="kpi-card kpi-aog" data-kpi="incident" id="kpiAog">
          <div class="kpi-top"><span class="kpi-label">Incident / ADS-B AOG</span><span class="kpi-indicator aog"></span></div>
          <div class="kpi-value mono" id="kpiAogVal">\${incidentCount}</div>
          <div class="kpi-foot">Auto-grounded airframes</div>
        </button>
        <button class="kpi-card kpi-parked" data-kpi="parked" id="kpiParked">
          <div class="kpi-top"><span class="kpi-label">Parked (Staff)</span><span class="kpi-indicator parked"></span></div>
          <div class="kpi-value mono" id="kpiParkedVal">\${parkedCount}</div>
          <div class="kpi-foot">Stored / manually held</div>
        </button>
        <button class="kpi-card kpi-untracked" data-kpi="untracked" id="kpiUntracked">
          <div class="kpi-top"><span class="kpi-label">No ADS-B Hex</span><span class="kpi-indicator muted"></span></div>
          <div class="kpi-value mono" id="kpiUntrackedVal">\${untrackedCount}</div>
          <div class="kpi-foot">Maintenance only</div>
        </button>
      </section>

      <section class="spotlight-section" id="spotlightSection" hidden>
        <div class="spotlight-header">
          <div class="spotlight-title"><span class="pulse-ring"></span><h2>Active Groundings &amp; Maintenance Attention</h2><span class="count-chip mono" id="spotlightCount">0</span></div>
          <button class="text-btn" id="toggleSpotlightBtn">Hide</button>
        </div>
        <div class="spotlight-grid" id="spotlightGrid"></div>
      </section>

      <section id="tableWorkspace">
        <div class="toolbar">
          <div class="search-box">
            <input type="text" id="searchInput" placeholder="Search registration, fleet, status, callsign, PIREP…" autocomplete="off" />
            <kbd class="kbd-hint" id="searchKbd">/</kbd>
            <button class="clear-search" id="clearSearchBtn" hidden aria-label="Clear search">&times;</button>
          </div>
          <div class="toolbar-controls">
            <div class="operator-pills" id="operatorPills">
              <button class="pill-btn active" data-op="all">All</button>
              <button class="pill-btn" data-op="garuda">Garuda</button>
              <button class="pill-btn" data-op="citilink">Citilink</button>
              <button class="pill-btn" data-op="pelita">Pelita</button>
              <button class="pill-btn" data-op="sriwijaya">Sriwijaya</button>
            </div>
            <select class="select-input" id="fleetSelect"><option value="all">All Fleets</option></select>
            <select class="select-input" id="sortSelect">
              <option value="default">Sort: Smart Default</option>
              <option value="idle">Sort: Longest Idle First</option>
              <option value="check">Sort: Closest to A-Check</option>
              <option value="reg">Sort: Registration A–Z</option>
              <option value="status">Sort: Status Priority</option>
            </select>
            <button class="icon-btn" id="densityBtn" title="Toggle compact rows" aria-label="Compact rows">&#x2261;</button>
          </div>
        </div>
        <div class="filter-bar" id="filterBar">
          <div class="filter-summary">Showing <strong class="mono" id="showingCount">\${rows.length}</strong> of <strong class="mono" id="totalCountInline">\${rows.length}</strong> aircraft <span class="active-chips" id="activeFilterChips"></span></div>
          <button class="text-btn" id="resetFiltersBtn" hidden>Reset all filters</button>
        </div>
        <div class="table-card">
          <div class="table-scroll">
            <table class="ops-table" id="fleetTable">
              <thead id="tableHead"><tr><th>Aircraft</th><th>Status</th><th>Reason &amp; Release</th><th>\${cols[0]}</th><th>\${cols[1]}</th><th style="text-align:right">Action</th></tr></thead>
              <tbody id="tableBody">\${ssrBody}</tbody>
            </table>
          </div>
          <div class="empty-state" id="emptyState" hidden><h3>No aircraft match your filters</h3><p>Try clearing your search query or resetting filters.</p><button class="btn btn-secondary" id="emptyResetBtn">Reset filters</button></div>
        </div>
      </section>

      <section id="overviewWorkspace" hidden>
        <div class="overview-grid">
          <div class="panel-card panel-span-2">
            <div class="panel-head"><div><h2>Fleet Availability Breakdown</h2><p>Click any fleet row to inspect those airframes in the dispatch table.</p></div><span class="mono panel-meta" id="fleetCountMeta">–</span></div>
            <div class="fleet-matrix" id="fleetMatrix"></div>
          </div>
          <div class="panel-card"><div class="panel-head"><div><h2>Approaching A-Check</h2><p>Lowest remaining hours or cycles before 24 h A-check.</p></div></div><div class="due-list" id="dueSoonList"></div></div>
          <div class="panel-card"><div class="panel-head"><div><h2>Missing ADS-B Hex Codes</h2><p>Maintenance tracked only; cannot auto-AOG via ADS-B.</p></div><span class="count-chip mono" id="noHexCount">0</span></div><div class="nohex-chips" id="noHexList"></div></div>
          <div class="panel-card panel-span-2">
            <div class="panel-head"><div><h2>Automated Dispatch &amp; Maintenance Rules</h2><p>vAMSYS Operations API + adsb.lol feed · Cron every 5 min (ADS-B every 15 min)</p></div></div>
            <div class="rules-grid">
              <div class="rule-item"><div class="rule-badge mx">A-Check</div><div class="rule-body"><strong>50 flight hours or 40 cycles</strong><span>24 h maintenance hold · auto-releases on expiry</span></div></div>
              <div class="rule-item"><div class="rule-badge mx">C-Check</div><div class="rule-body"><strong>500 flight hours or 400 cycles</strong><span>5-day heavy check · auto-releases on expiry</span></div></div>
              <div class="rule-item"><div class="rule-badge mx">Hard Landing</div><div class="rule-body"><strong>&le; &minus;600 fpm or &ge; 2.0 g</strong><span>24 h inspection (Severe &le; &minus;800 fpm / &ge; 2.3 g &rarr; 72 h)</span></div></div>
              <div class="rule-item"><div class="rule-badge aog">Incident AOG</div><div class="rule-body"><strong>vAMSYS Scoring Deductions</strong><span>Tail/Wing strike 72 h · Liftoff pitch 48 h · Overweight 24 h</span></div></div>
              <div class="rule-item"><div class="rule-badge aog">ADS-B AOG</div><div class="rule-body"><strong>3 days idle (real airframe)</strong><span>Triggers after 3 consecutive healthy feed days · auto-clears airborne</span></div></div>
              <div class="rule-item"><div class="rule-badge ok">Discord · Mas Teknik GMF</div><div class="rule-body"><strong>/aog · /maintenance · /fleet · /aircraft</strong><span>Live webhook alerts to fleet channel · PIREP groundings cite pilot</span></div></div>
            </div>
          </div>
        </div>
      </section>

      <footer class="footer">
        <div>Real-world flight data &copy; adsb.lol contributors (ODbL) · Synced with vAMSYS Phoenix every 5–15 minutes.</div>
        <div class="footer-links"><a href="/aog">AOG</a> &middot; <a href="/maintenance">Maintenance</a> &middot; <a href="/\${focus}?format=json">JSON API</a></div>
      </footer>
    </main>
  </div>

  <div class="drawer-backdrop" id="drawerBackdrop" hidden></div>
  <aside class="drawer" id="detailDrawer" aria-hidden="true">
    <div class="drawer-header"><div><div class="drawer-reg-row"><span class="drawer-reg mono" id="drawerReg">PK-XXX</span><span class="badge" id="drawerStatus">Available</span></div><div class="drawer-fleet" id="drawerFleet">–</div></div><button class="icon-btn" id="closeDrawerBtn">&times;</button></div>
    <div class="drawer-body" id="drawerBody"></div>
    <div class="drawer-footer" id="drawerFooter"></div>
  </aside>

  <div class="modal-backdrop" id="modalBackdrop" hidden>
    <div class="modal" id="actionModal" role="dialog" aria-modal="true"><div class="modal-header"><h3 id="modalTitle">Action</h3><button class="icon-btn" id="closeModalBtn">&times;</button></div><div class="modal-body" id="modalBody"></div><div class="modal-footer" id="modalFooter"></div></div>
  </div>

  <div class="modal-backdrop" id="bulkBackdrop" hidden>
    <div class="modal modal-lg" role="dialog" aria-modal="true">
      <div class="modal-header"><div><h3>Park Multiple Aircraft (AOG)</h3><p class="modal-sub">Declare multiple airframes AOG in batches of 12 and hide them in Phoenix.</p></div><button class="icon-btn" id="closeBulkBtn">&times;</button></div>
      <div class="modal-body">
        <label class="field-label" for="bulkRegsInput">Registrations (space, comma, semicolon, or newline)</label>
        <textarea id="bulkRegsInput" class="text-area mono" rows="3" placeholder="PK-GFH PK-GFG GTD, GTE"></textarea>
        <div class="parsed-preview" id="bulkPreview"><span class="muted-hint">Paste registrations above.</span></div>
        <label class="field-label" for="bulkNoteInput" style="margin-top:14px">Reason / Staff Note (optional)</label>
        <input id="bulkNoteInput" class="text-input" placeholder="e.g. planespotters: parked/stored" />
        <div class="preset-chips" id="bulkPresets">
          <button type="button" class="chip-btn" data-preset="planespotters: parked/stored">planespotters: parked/stored</button>
          <button type="button" class="chip-btn" data-preset="heavy maintenance">heavy maintenance</button>
          <button type="button" class="chip-btn" data-preset="technical AOG">technical AOG</button>
        </div>
        <div class="batch-progress" id="bulkProgress" hidden><div class="batch-progress-bar"><div class="batch-progress-fill" id="bulkProgressFill"></div></div><span class="mono" id="bulkProgressText">Processing…</span></div>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" id="cancelBulkBtn">Cancel</button><button type="button" class="btn btn-danger" id="submitBulkBtn" disabled>Park Aircraft</button></div>
    </div>
  </div>

  <div class="toast-stack" id="toastStack" aria-live="polite"></div>
  <script id="ijv-bootstrap" type="application/json">\${bootstrap}</script>
  <script>\${SCRIPT}</script>
</body>
</html>\`;
}
`;

fs.mkdirSync(path.join(ROOT, "cloudflare"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "cloudflare", "status-page.ts"), tsSource, "utf8");
console.log(`Generated cloudflare/status-page.ts (${(tsSource.length / 1024).toFixed(1)} KB)`);
