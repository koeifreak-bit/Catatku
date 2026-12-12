/* ==========================================================================
   IJV Fleet Dispatch · Frontend Application Logic
   ========================================================================== */

(function () {
  "use strict";

  const state = {
    raw: null,
    aircraft: [],
    view: "aog", // 'aog' | 'maintenance' | 'overview'
    kpiFilter: "all", // 'all' | 'available' | 'maintenance' | 'incident' | 'parked' | 'untracked'
    operatorFilter: "all",
    fleetFilter: "all",
    search: "",
    sort: "default",
    compact: false,
    spotlightHidden: false,
    selectedId: null,
    sourceMode: "live-sim", // 'live-sim' | 'live-rw' | 'snapshot'
    feedStatus: "loading",
    lastUpdated: null,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  /* ------------------------------------------------------------------------
     Theme & Clock
     ------------------------------------------------------------------------ */
  function initTheme() {
    const saved = localStorage.getItem("ijv-theme");
    const prefersDark =
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    document.documentElement.setAttribute("data-theme", theme);
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("ijv-theme", next);
  }

  function startClock() {
    const tick = () => {
      const now = new Date();
      const pad = (n) => String(n).padStart(2, "0");
      $("utcClock").textContent =
        `${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}Z`;
    };
    tick();
    setInterval(tick, 1000);
  }

  /* ------------------------------------------------------------------------
     Parsing & Telemetry Enrichment
     ------------------------------------------------------------------------ */
  function inferOperator(fleetStr) {
    const f = (fleetStr || "").toLowerCase();
    if (f.includes("citilink")) return { key: "citilink", label: "Citilink" };
    if (f.includes("pelita")) return { key: "pelita", label: "Pelita Air" };
    if (f.includes("sriwijaya")) return { key: "sriwijaya", label: "Sriwijaya" };
    if (f.includes("cessna") || f.includes("air tractor"))
      return { key: "other", label: "General / Special" };
    return { key: "garuda", label: "Garuda / IJV" };
  }

  function parseFleet(fleetStr) {
    const parts = (fleetStr || "").split(/\s+[–-]\s+/);
    if (parts.length >= 2) {
      return { icao: parts[0].trim(), model: parts.slice(1).join(" – ").trim() };
    }
    return { icao: "ACFT", model: fleetStr || "Unknown Fleet" };
  }

  function classifyStatus(statusStr) {
    const s = (statusStr || "").toLowerCase();
    if (s.includes("maintenance") && s.includes("aog")) {
      return {
        key: "dual",
        badgeClass: "badge-dual",
        label: statusStr,
        isAog: true,
        isMx: true,
        isIncident: true,
        isParked: false,
        priority: 0,
      };
    }
    if (s.includes("incident") || (s.includes("aog") && !s.includes("parked"))) {
      return {
        key: "incident",
        badgeClass: "badge-aog",
        label: statusStr,
        isAog: true,
        isMx: false,
        isIncident: true,
        isParked: false,
        priority: 1,
      };
    }
    if (s.includes("maintenance")) {
      return {
        key: "maintenance",
        badgeClass: "badge-mx",
        label: statusStr,
        isAog: false,
        isMx: true,
        isIncident: false,
        isParked: false,
        priority: 2,
      };
    }
    if (s.includes("parked")) {
      return {
        key: "parked",
        badgeClass: "badge-parked",
        label: statusStr,
        isAog: true,
        isMx: false,
        isIncident: false,
        isParked: true,
        priority: 3,
      };
    }
    return {
      key: "available",
      badgeClass: "badge-ok",
      label: statusStr || "Available",
      isAog: false,
      isMx: false,
      isIncident: false,
      isParked: false,
      priority: 4,
    };
  }

  function parseNextCheck(str) {
    const text = str || "";
    const m = text.match(/([\d.]+)\s*h\s*\/\s*(\d+)\s*cycle/i);
    if (!m) {
      return {
        raw: text,
        hours: 999,
        cycles: 999,
        pct: 100,
        tier: "ok",
        parsed: false,
      };
    }
    const hours = parseFloat(m[1]);
    const cycles = parseInt(m[2], 10);
    const pct = Math.max(
      0,
      Math.min(100, Math.min((hours / 50) * 100, (cycles / 40) * 100))
    );
    let tier = "ok";
    if (hours <= 5 || cycles <= 4) tier = "crit";
    else if (hours <= 12 || cycles <= 8) tier = "warn";
    return { raw: text, hours, cycles, pct, tier, parsed: true };
  }

  function parseDetail(detailStr, untilIso) {
    const raw = (detailStr || "").trim();
    if (!raw && !untilIso) {
      return { raw: "", headline: "", callsign: null, pirep: null, releaseDate: null, telemetry: null };
    }

    const pirepMatch = raw.match(/PIREP\s+(\d+)/i);
    const callsignMatch = raw.match(/\bon\s+([A-Z0-9]{3,8})\b/);
    const teleMatch = raw.match(/\(([-\d.]+\s*fpm[^)]*)\)/i);
    const autoRelMatch = raw.match(/auto-release\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}Z)/i);

    let releaseDate = null;
    if (untilIso) {
      const d = new Date(untilIso);
      if (!isNaN(d.getTime())) releaseDate = d;
    } else if (autoRelMatch) {
      const iso = autoRelMatch[1].replace(" ", "T").replace("Z", ":00Z");
      const d = new Date(iso);
      if (!isNaN(d.getTime())) releaseDate = d;
    }

    let headline = raw
      .replace(/,?\s*auto-release\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}Z/i, "")
      .replace(/\s*\(PIREP\s+\d+\)/i, "")
      .replace(/\s*\(since\s+[\d-]+\)/i, "")
      .trim();

    return {
      raw,
      headline,
      callsign: callsignMatch ? callsignMatch[1] : null,
      pirep: pirepMatch ? pirepMatch[1] : null,
      telemetry: teleMatch ? teleMatch[1] : null,
      releaseDate,
    };
  }

  function formatCountdown(date) {
    if (!date) return null;
    const diffMs = date.getTime() - Date.now();
    if (diffMs <= 0) return "Due for release";
    const mins = Math.floor(diffMs / 60000);
    const days = Math.floor(mins / 1440);
    const hrs = Math.floor((mins % 1440) / 60);
    const remMins = mins % 60;
    if (days > 0) return `${days}d ${hrs}h left`;
    if (hrs > 0) return `${hrs}h ${remMins}m left`;
    return `${remMins}m left`;
  }

  function formatUtcShort(isoOrDate) {
    if (!isoOrDate) return "—";
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (isNaN(d.getTime())) return String(isoOrDate);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}Z`;
  }

  function parseAdsb(item) {
    if (!item.tracked) {
      return {
        tier: "none",
        primary: "No hex code",
        sub: "ADS-B disabled",
        idleSort: Number.MAX_SAFE_INTEGER,
      };
    }
    const text = item.realLastFlown || "";
    const low = text.toLowerCase();
    if (low.includes("not seen yet") || item.lastTs === 0) {
      const m = text.match(/tracking since\s+([^)]+)/i);
      return {
        tier: "stale",
        primary: "Not seen yet",
        sub: m ? `since ${m[1]}` : "no airborne fix",
        idleSort: 0,
      };
    }
    if (low.includes("< 1 h") || low.includes("min")) {
      return { tier: "fresh", primary: text, sub: "Active real airframe", idleSort: item.lastTs || Date.now() };
    }
    const daysMatch = text.match(/([\d.]+)\s*day/i);
    if (daysMatch) {
      const days = parseFloat(daysMatch[1]);
      return {
        tier: days >= 3 ? "stale" : "warn",
        primary: text,
        sub: days >= 3 ? "Over 3-day AOG limit" : "Idle watch",
        idleSort: item.lastTs || 1,
      };
    }
    return {
      tier: "recent",
      primary: text || "Seen recently",
      sub: "ADS-B active",
      idleSort: item.lastTs || Date.now(),
    };
  }

  function enrichAircraft(rawList) {
    return (rawList || []).map((item) => {
      const fleetInfo = parseFleet(item.fleet);
      const op = inferOperator(item.fleet);
      const st = classifyStatus(item.status);
      const check = parseNextCheck(item.nextCheck);
      const detail = parseDetail(item.detail, item.until);
      const adsb = parseAdsb(item);
      const searchBlob = [
        item.registration,
        item.fleet,
        fleetInfo.icao,
        op.label,
        item.status,
        item.detail,
        item.nextCheck,
        item.realLastFlown,
      ]
        .join(" ")
        .toLowerCase();

      return {
        ...item,
        _icao: fleetInfo.icao,
        _model: fleetInfo.model,
        _op: op,
        _status: st,
        _check: check,
        _detail: detail,
        _adsb: adsb,
        _search: searchBlob,
      };
    });
  }

  /* ------------------------------------------------------------------------
     Data Loading & Mode Handling
     ------------------------------------------------------------------------ */
  async function loadFleetData(silent = false) {
    const refreshBtn = $("refreshBtn");
    refreshBtn.classList.add("spinning");

    const isSameOriginWorker =
      window.location.hostname.endsWith(".workers.dev") ||
      window.__IJV_WORKER_EMBED__;

    if (isSameOriginWorker) {
      state.sourceMode = "live-rw";
    }

    try {
      let url;
      if (isSameOriginWorker) {
        url = "/aog?format=json";
      } else if (state.sourceMode === "snapshot") {
        url = "/api/snapshot";
      } else {
        url = "/api/fleet";
      }

      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();

      state.raw = json;
      state.aircraft = enrichAircraft(json.aircraft || []);
      state.lastUpdated = new Date();
      state.feedStatus = json._source === "snapshot" ? "snapshot" : "live";
      if (json._source === "snapshot" && state.sourceMode !== "snapshot") {
        state.sourceMode = "snapshot";
      }

      populateFleetSelect();
      renderAll();
      if (!silent) {
        showToast(
          `Synced ${state.aircraft.length} aircraft (${formatUtcShort(json.lastPoll)})`,
          "ok"
        );
      }
    } catch (err) {
      // Fallback to local snapshot if available
      if (state.sourceMode !== "snapshot") {
        try {
          const snapRes = await fetch("/api/snapshot");
          if (snapRes.ok) {
            const snap = await snapRes.json();
            state.raw = snap;
            state.aircraft = enrichAircraft(snap.aircraft || []);
            state.sourceMode = "snapshot";
            state.feedStatus = "snapshot";
            populateFleetSelect();
            renderAll();
            showToast("Live Worker unreachable — loaded local 159-aircraft snapshot.", "warn");
            return;
          }
        } catch (_) {}
      }
      showToast(`Failed to load fleet telemetry: ${err.message}`, "err");
    } finally {
      refreshBtn.classList.remove("spinning");
      updateModeChip();
    }
  }

  function updateModeChip() {
    const dot = $("modeDot");
    const label = $("modeLabel");
    dot.className = "mode-dot";
    if (state.sourceMode === "live-rw") {
      dot.classList.add("danger");
      label.textContent = "Live Worker (R/W)";
    } else if (state.sourceMode === "live-sim") {
      dot.classList.add("live");
      label.textContent = "Live Feed · Safe Sim";
    } else {
      label.textContent = "Offline Snapshot · Sim";
    }
  }

  /* ------------------------------------------------------------------------
     Filtering & Sorting
     ------------------------------------------------------------------------ */
  function getFilteredAircraft() {
    const q = state.search.trim().toLowerCase();
    let list = state.aircraft.filter((ac) => {
      if (state.kpiFilter === "available" && ac._status.key !== "available") return false;
      if (state.kpiFilter === "maintenance" && !ac._status.isMx) return false;
      if (state.kpiFilter === "incident" && !ac._status.isIncident) return false;
      if (state.kpiFilter === "parked" && !ac._status.isParked) return false;
      if (state.kpiFilter === "untracked" && ac.tracked) return false;

      if (state.operatorFilter !== "all" && ac._op.key !== state.operatorFilter)
        return false;
      if (state.fleetFilter !== "all" && ac.fleet !== state.fleetFilter)
        return false;
      if (q && !ac._search.includes(q)) return false;
      return true;
    });

    const sortMode =
      state.sort === "default"
        ? state.view === "maintenance"
          ? "mx-smart"
          : "aog-smart"
        : state.sort;

    list = list.slice();
    list.sort((a, b) => {
      if (sortMode === "aog-smart") {
        // Active incidents first, then maintenance, then parked, then longest real-world idle
        if (a._status.priority !== b._status.priority) {
          return a._status.priority - b._status.priority;
        }
        if (a._adsb.idleSort !== b._adsb.idleSort) {
          return a._adsb.idleSort - b._adsb.idleSort;
        }
        return a.registration.localeCompare(b.registration);
      }
      if (sortMode === "mx-smart") {
        // Active maintenance & incidents first, then closest to A-check
        const mxPrio = (x) =>
          x._status.isMx ? 0 : x._status.isIncident ? 1 : x._status.isParked ? 3 : 2;
        if (mxPrio(a) !== mxPrio(b)) return mxPrio(a) - mxPrio(b);
        if (a._check.hours !== b._check.hours) return a._check.hours - b._check.hours;
        return a.registration.localeCompare(b.registration);
      }
      if (sortMode === "idle") {
        if (a._adsb.idleSort !== b._adsb.idleSort)
          return a._adsb.idleSort - b._adsb.idleSort;
        return a.registration.localeCompare(b.registration);
      }
      if (sortMode === "check") {
        if (a._check.hours !== b._check.hours) return a._check.hours - b._check.hours;
        return a._check.cycles - b._check.cycles;
      }
      if (sortMode === "reg") {
        return a.registration.localeCompare(b.registration);
      }
      if (sortMode === "status") {
        if (a._status.priority !== b._status.priority)
          return a._status.priority - b._status.priority;
        return a.registration.localeCompare(b.registration);
      }
      return 0;
    });

    return list;
  }

  /* ------------------------------------------------------------------------
     Rendering
     ------------------------------------------------------------------------ */
  function renderAll() {
    renderHeaderAndMeta();
    renderKpis();
    renderSpotlight();
    if (state.view === "overview") {
      $("tableWorkspace").hidden = true;
      $("overviewWorkspace").hidden = false;
      renderOverview();
    } else {
      $("tableWorkspace").hidden = false;
      $("overviewWorkspace").hidden = true;
      renderTable();
    }
    if (state.selectedId != null) {
      const ac = state.aircraft.find((x) => x.id === state.selectedId);
      if (ac) renderDrawerContent(ac);
    }
  }

  function renderHeaderAndMeta() {
    const total = state.aircraft.length;
    const poll = state.raw?.lastPoll ? formatUtcShort(state.raw.lastPoll) : "—";
    const liveLabel = state.raw?.live ? "Live" : "Dry-run";

    const aogTotal = state.aircraft.filter((x) => x._status.isAog).length;
    const mxTotal = state.aircraft.filter((x) => x._status.isMx).length;

    $("tabCountAog").textContent = aogTotal;
    $("tabCountMx").textContent = mxTotal;

    const titles = {
      aog: "AOG & Real-World Aircraft Movement",
      maintenance: "Scheduled Maintenance & Hard Landings",
      overview: "Fleet Readiness Overview & Dispatch Rules",
    };
    $("pageTitle").textContent = titles[state.view];

    $("metaSub").innerHTML =
      `<strong>${esc(liveLabel)}</strong> &middot; ${total} active aircraft (historic fleets excluded) &middot; ADS-B checked <span class="mono">${esc(poll)}</span> &middot; AOG after 3 days without a real flight`;
  }

  function renderKpis() {
    const total = state.aircraft.length || 1;
    const avail = state.aircraft.filter((x) => x._status.key === "available").length;
    const mx = state.aircraft.filter((x) => x._status.isMx).length;
    const incident = state.aircraft.filter((x) => x._status.isIncident).length;
    const parked = state.aircraft.filter((x) => x._status.isParked).length;
    const untracked = state.aircraft.filter((x) => !x.tracked).length;

    const readyPct = ((avail / total) * 100).toFixed(1);
    $("kpiTotalVal").textContent = state.aircraft.length;
    $("kpiReadyPct").textContent = `${readyPct}% ready`;
    $("kpiAvailVal").textContent = avail;
    $("kpiMxVal").textContent = mx;
    $("kpiAogVal").textContent = incident;
    $("kpiParkedVal").textContent = parked;
    $("kpiUntrackedVal").textContent = untracked;

    $("readinessBar").innerHTML = `
      <div class="rb-seg rb-ok" style="width:${(avail / total) * 100}%"></div>
      <div class="rb-seg rb-mx" style="width:${(mx / total) * 100}%"></div>
      <div class="rb-seg rb-aog" style="width:${(incident / total) * 100}%"></div>
      <div class="rb-seg rb-parked" style="width:${(parked / total) * 100}%"></div>
    `;

    document.querySelectorAll(".kpi-card").forEach((el) => {
      el.classList.toggle("active", el.dataset.kpi === state.kpiFilter);
    });
  }

  function renderSpotlight() {
    const urgent = state.aircraft.filter(
      (x) => x._status.isIncident || x._status.isMx
    );
    const sec = $("spotlightSection");
    if (!urgent.length || state.view === "overview") {
      sec.hidden = true;
      return;
    }
    sec.hidden = false;
    $("spotlightCount").textContent = urgent.length;
    $("toggleSpotlightBtn").textContent = state.spotlightHidden ? "Show" : "Hide";
    const grid = $("spotlightGrid");
    grid.hidden = state.spotlightHidden;
    if (state.spotlightHidden) return;

    grid.innerHTML = urgent
      .map((ac) => {
        const typeClass = ac._status.isIncident ? "type-aog" : "type-mx";
        const cd = formatCountdown(ac._detail.releaseDate);
        const btnHtml = ac._status.isMx
          ? `<button class="btn btn-sm btn-ghost-mx" data-action="release" data-id="${ac.id}" data-reg="${esc(ac.registration)}">End maintenance</button>`
          : `<button class="btn btn-sm btn-ghost-ok" data-action="unpark" data-id="${ac.id}" data-reg="${esc(ac.registration)}">Release now</button>`;

        return `
          <div class="spot-card ${typeClass}" data-open-id="${ac.id}">
            <div class="spot-top">
              <div class="spot-ident">
                <span class="spot-reg mono">${esc(ac.registration)}</span>
                <span class="icao-tag">${esc(ac._icao)}</span>
              </div>
              <span class="badge ${ac._status.badgeClass}">${esc(ac._status.label)}</span>
            </div>
            <div class="spot-reason">${esc(ac._detail.headline || ac.detail || "Active hold")}</div>
            <div class="spot-meta">
              <div class="spot-tags">
                ${ac._detail.callsign ? `<span class="mini-tag">${esc(ac._detail.callsign)}</span>` : ""}
                ${ac._detail.pirep ? `<span class="mini-tag">PIREP #${esc(ac._detail.pirep)}</span>` : ""}
                ${cd ? `<span class="mini-tag ${ac._status.isIncident ? "countdown-aog" : "countdown"}">${esc(cd)}</span>` : ""}
              </div>
              ${btnHtml}
            </div>
          </div>
        `;
      })
      .join("");
  }

  function populateFleetSelect() {
    const counts = new Map();
    for (const ac of state.aircraft) {
      counts.set(ac.fleet, (counts.get(ac.fleet) || 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const sel = $("fleetSelect");
    const prev = state.fleetFilter;
    sel.innerHTML =
      `<option value="all">All Fleets (${state.aircraft.length})</option>` +
      sorted
        .map(
          ([fleet, n]) =>
            `<option value="${esc(fleet)}">${esc(fleet)} (${n})</option>`
        )
        .join("");
    sel.value = counts.has(prev) ? prev : "all";
  }

  function renderFilterBar(shownCount) {
    $("showingCount").textContent = shownCount;
    $("totalCountInline").textContent = state.aircraft.length;

    const chips = [];
    if (state.kpiFilter !== "all") {
      const labels = {
        available: "Status: Available",
        maintenance: "Status: Maintenance",
        incident: "Status: Incident / ADS-B AOG",
        parked: "Status: Parked (Staff)",
        untracked: "Filter: Missing ADS-B Hex",
      };
      chips.push(labels[state.kpiFilter]);
    }
    if (state.operatorFilter !== "all") {
      chips.push(`Airline: ${state.operatorFilter}`);
    }
    if (state.fleetFilter !== "all") {
      chips.push(`Fleet: ${state.fleetFilter.split("–")[0].trim()}`);
    }
    if (state.search.trim()) {
      chips.push(`Search: "${state.search.trim()}"`);
    }

    $("activeFilterChips").innerHTML = chips
      .map((c) => `<span class="filter-chip">${esc(c)}</span>`)
      .join("");
    $("resetFiltersBtn").hidden = chips.length === 0;
  }

  function renderTable() {
    const isMxView = state.view === "maintenance";
    const head = $("tableHead");
    head.innerHTML = isMxView
      ? `<tr>
          <th>Aircraft</th>
          <th>Status</th>
          <th>Next A-Check</th>
          <th>Reason &amp; Release</th>
          <th>Real Aircraft (ADS-B)</th>
          <th style="text-align:right">Action</th>
        </tr>`
      : `<tr>
          <th>Aircraft</th>
          <th>Status</th>
          <th>Reason &amp; Release</th>
          <th>Real Aircraft (ADS-B)</th>
          <th>Next A-Check</th>
          <th style="text-align:right">Action</th>
        </tr>`;

    const rows = getFilteredAircraft();
    renderFilterBar(rows.length);

    const tbody = $("tableBody");
    const empty = $("emptyState");
    $("fleetTable").classList.toggle("compact", state.compact);

    if (!rows.length) {
      tbody.innerHTML = "";
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    tbody.innerHTML = rows
      .map((ac) => {
        const acCell = `
          <td>
            <div class="ac-cell">
              <span class="op-stripe op-${ac._op.key}" title="${esc(ac._op.label)}"></span>
              <div>
                <div class="ac-reg-line">
                  <span class="ac-reg mono">${esc(ac.registration)}</span>
                  <span class="icao-tag">${esc(ac._icao)}</span>
                </div>
                <div class="ac-fleet">${esc(ac._model)}</div>
              </div>
            </div>
          </td>`;

        const statusCell = `
          <td>
            <span class="badge ${ac._status.badgeClass}">${esc(ac._status.label)}</span>
          </td>`;

        const cd = formatCountdown(ac._detail.releaseDate);
        const reasonCell = `
          <td>
            ${
              ac._detail.raw
                ? `<div class="reason-wrap">
                    <div>${esc(ac._detail.headline || ac._detail.raw)}</div>
                    ${
                      ac._detail.callsign || ac._detail.pirep || cd
                        ? `<div class="inline-tags">
                            ${ac._detail.callsign ? `<span class="mini-tag">${esc(ac._detail.callsign)}</span>` : ""}
                            ${ac._detail.pirep ? `<span class="mini-tag">PIREP #${esc(ac._detail.pirep)}</span>` : ""}
                            ${cd ? `<span class="mini-tag ${ac._status.isIncident ? "countdown-aog" : "countdown"}" title="Release at ${esc(formatUtcShort(ac._detail.releaseDate))}">${esc(cd)}</span>` : ""}
                          </div>`
                        : ""
                    }
                  </div>`
                : `<span class="reason-empty">—</span>`
            }
          </td>`;

        const checkCell = `
          <td>
            ${
              ac._check.parsed
                ? `<div class="check-cell">
                    <div class="check-nums">
                      <span class="check-hrs mono ${ac._check.tier}">${ac._check.hours.toFixed(1)} h</span>
                      <span class="check-cyc mono">${ac._check.cycles} cyc</span>
                    </div>
                    <div class="check-bar" title="${esc(ac._check.raw)}">
                      <div class="check-fill ${ac._check.tier}" style="width:${ac._check.pct.toFixed(0)}%"></div>
                    </div>
                  </div>`
                : `<span class="mono" style="font-size:12px;color:var(--fg-muted)">${esc(ac.nextCheck || "—")}</span>`
            }
          </td>`;

        const adsbCell = `
          <td>
            <div class="adsb-cell">
              <span class="signal-dot signal-${ac._adsb.tier}"></span>
              <div>
                <div class="${ac._adsb.tier === "fresh" ? "mono" : ""}">${esc(ac._adsb.primary)}</div>
                <span class="adsb-sub">${esc(ac._adsb.sub)}</span>
              </div>
            </div>
          </td>`;

        const actionBtn = renderRowActionButton(ac);

        return `<tr data-open-id="${ac.id}">
          ${acCell}
          ${statusCell}
          ${isMxView ? checkCell + reasonCell + adsbCell : reasonCell + adsbCell + checkCell}
          <td class="action-cell">${actionBtn}</td>
        </tr>`;
      })
      .join("");
  }

  function renderRowActionButton(ac) {
    if (ac._status.isMx) {
      return `<button class="btn btn-sm btn-ghost-mx" data-action="release" data-id="${ac.id}" data-reg="${esc(ac.registration)}">End MX</button>`;
    }
    if (ac._status.isIncident) {
      return `<button class="btn btn-sm btn-ghost-ok" data-action="unpark" data-id="${ac.id}" data-reg="${esc(ac.registration)}">Release now</button>`;
    }
    if (ac._status.isParked) {
      return `<button class="btn btn-sm btn-ghost-ok" data-action="unpark" data-id="${ac.id}" data-reg="${esc(ac.registration)}">Unpark</button>`;
    }
    return `<button class="btn btn-sm btn-secondary" data-action="park" data-id="${ac.id}" data-reg="${esc(ac.registration)}">Park (AOG)</button>`;
  }

  /* ------------------------------------------------------------------------
     Fleet Overview Tab
     ------------------------------------------------------------------------ */
  function renderOverview() {
    const groups = new Map();
    for (const ac of state.aircraft) {
      if (!groups.has(ac.fleet)) {
        groups.set(ac.fleet, {
          fleet: ac.fleet,
          icao: ac._icao,
          model: ac._model,
          op: ac._op,
          total: 0,
          avail: 0,
          mx: 0,
          incident: 0,
          parked: 0,
        });
      }
      const g = groups.get(ac.fleet);
      g.total++;
      if (ac._status.key === "available") g.avail++;
      else if (ac._status.isMx) g.mx++;
      else if (ac._status.isIncident) g.incident++;
      else if (ac._status.isParked) g.parked++;
    }

    const sortedFleets = [...groups.values()].sort((a, b) => b.total - a.total);
    $("fleetCountMeta").textContent = `${sortedFleets.length} active fleets`;

    $("fleetMatrix").innerHTML = sortedFleets
      .map((g) => {
        const pct = Math.round((g.avail / g.total) * 100);
        return `
          <div class="fleet-row-card" data-jump-fleet="${esc(g.fleet)}">
            <div class="fleet-row-top">
              <div class="fleet-row-name">
                <span class="icao-tag">${esc(g.icao)}</span>
                <span title="${esc(g.model)}">${esc(g.model)}</span>
              </div>
              <span class="mono" style="font-size:12px;font-weight:700">${g.avail}/${g.total} (${pct}%)</span>
            </div>
            <div class="readiness-bar">
              <div class="rb-seg rb-ok" style="width:${(g.avail / g.total) * 100}%"></div>
              <div class="rb-seg rb-mx" style="width:${(g.mx / g.total) * 100}%"></div>
              <div class="rb-seg rb-aog" style="width:${(g.incident / g.total) * 100}%"></div>
              <div class="rb-seg rb-parked" style="width:${(g.parked / g.total) * 100}%"></div>
            </div>
            <div class="fleet-row-stats">
              <span>${esc(g.op.label)}</span>
              <span class="mono">
                ${[g.mx ? `${g.mx} MX` : "", g.incident ? `${g.incident} AOG` : "", g.parked ? `${g.parked} Parked` : ""].filter(Boolean).join(" · ") || "100% dispatchable"}
              </span>
            </div>
          </div>
        `;
      })
      .join("");

    // Approaching A-check (top 8 lowest hours)
    const dueSoon = state.aircraft
      .filter((x) => x._check.parsed && !x._status.isMx)
      .slice()
      .sort((a, b) => a._check.hours - b._check.hours)
      .slice(0, 8);

    $("dueSoonList").innerHTML = dueSoon
      .map(
        (ac) => `
        <div class="due-item" data-open-id="${ac.id}">
          <div>
            <div class="ac-reg-line">
              <strong class="mono">${esc(ac.registration)}</strong>
              <span class="icao-tag">${esc(ac._icao)}</span>
            </div>
            <div style="font-size:11.5px;color:var(--fg-muted)">${esc(ac._model)}</div>
          </div>
          <div style="text-align:right">
            <div class="mono check-hrs ${ac._check.tier}" style="font-size:13px">${ac._check.hours.toFixed(1)} h</div>
            <div class="mono" style="font-size:11px;color:var(--fg-muted)">${ac._check.cycles} cycles left</div>
          </div>
        </div>
      `
      )
      .join("");

    // Missing ADS-B Hex
    const noHex = state.aircraft.filter((x) => !x.tracked);
    $("noHexCount").textContent = noHex.length;
    $("noHexList").innerHTML = noHex
      .map(
        (ac) => `
        <div class="nohex-chip" data-open-id="${ac.id}">
          <strong class="mono">${esc(ac.registration)}</strong>
          <span>${esc(ac._icao)} · ${esc(ac._op.label)}</span>
        </div>
      `
      )
      .join("");
  }

  /* ------------------------------------------------------------------------
     Aircraft Inspector Drawer
     ------------------------------------------------------------------------ */
  function openDrawer(id) {
    const ac = state.aircraft.find((x) => x.id === Number(id));
    if (!ac) return;
    state.selectedId = ac.id;
    renderDrawerContent(ac);
    $("drawerBackdrop").hidden = false;
    $("detailDrawer").classList.add("open");
    $("detailDrawer").setAttribute("aria-hidden", "false");
  }

  function closeDrawer() {
    state.selectedId = null;
    $("detailDrawer").classList.remove("open");
    $("detailDrawer").setAttribute("aria-hidden", "true");
    $("drawerBackdrop").hidden = true;
  }

  function renderDrawerContent(ac) {
    $("drawerReg").textContent = ac.registration;
    $("drawerStatus").className = `badge ${ac._status.badgeClass}`;
    $("drawerStatus").textContent = ac._status.label;
    $("drawerFleet").textContent = `${ac.fleet} · vAMSYS #${ac.id}`;

    const cd = formatCountdown(ac._detail.releaseDate);
    const remarkPreview = ac._status.isMx
      ? `[MX-AUTO] ${ac.detail || "In scheduled maintenance"}${ac.until ? ` (until ${formatUtcShort(ac.until)})` : ""}`
      : ac._status.isAog
      ? `[AOG-AUTO] ${ac.detail || "Grounded"}`
      : "No automated [MX-AUTO] or [AOG-AUTO] remark active.";

    $("drawerBody").innerHTML = `
      <div class="drawer-card">
        <h4>Dispatch Summary</h4>
        <div class="kv-list">
          <span class="kv-k">Phoenix Booking</span>
          <span class="kv-v" style="color:${ac._status.key === "available" ? "var(--ok)" : "var(--aog)"}">
            ${ac._status.key === "available" ? "Visible & Bookable" : "Hidden (Out of Service)"}
          </span>
          <span class="kv-k">Operator Group</span>
          <span class="kv-v">${esc(ac._op.label)}</span>
          <span class="kv-k">Aircraft Type</span>
          <span class="kv-v mono">${esc(ac._icao)}</span>
          ${
            ac._detail.releaseDate
              ? `<span class="kv-k">Auto-Release (UTC)</span>
                 <span class="kv-v mono">${esc(formatUtcShort(ac._detail.releaseDate))} (${esc(cd)})</span>`
              : ""
          }
        </div>
      </div>

      <div class="drawer-card">
        <h4>Maintenance &amp; A-Check Budget</h4>
        <div class="kv-list" style="margin-bottom:10px">
          <span class="kv-k">Flight Hours Left</span>
          <span class="kv-v mono">${ac._check.parsed ? `${ac._check.hours.toFixed(1)} / 50.0 h` : esc(ac.nextCheck)}</span>
          <span class="kv-k">Cycles Left</span>
          <span class="kv-v mono">${ac._check.parsed ? `${ac._check.cycles} / 40 cycles` : "—"}</span>
        </div>
        ${
          ac._check.parsed
            ? `<div class="check-bar"><div class="check-fill ${ac._check.tier}" style="width:${ac._check.pct.toFixed(0)}%"></div></div>`
            : ""
        }
      </div>

      <div class="drawer-card">
        <h4>Real-World ADS-B Telemetry</h4>
        <div class="kv-list">
          <span class="kv-k">ADS-B Tracking</span>
          <span class="kv-v">${ac.tracked ? "Active (Hex present)" : "Disabled (No Hex)"}</span>
          <span class="kv-k">Last Seen Airborne</span>
          <span class="kv-v">${esc(ac.realLastFlown || "—")}</span>
          <span class="kv-k">Auto-AOG Threshold</span>
          <span class="kv-v mono">3 days idle</span>
        </div>
      </div>

      <div class="drawer-card">
        <h4>vAMSYS Staff Remarks Preview</h4>
        <div class="remark-box">${esc(remarkPreview)}</div>
      </div>
    `;

    const footer = $("drawerFooter");
    const btns = [];
    if (ac._status.isMx) {
      btns.push(
        `<button class="btn btn-ok" data-action="release" data-id="${ac.id}" data-reg="${esc(ac.registration)}">End Maintenance</button>`
      );
    }
    if (ac._status.isAog) {
      btns.push(
        `<button class="btn btn-ok" data-action="unpark" data-id="${ac.id}" data-reg="${esc(ac.registration)}">${ac._status.isIncident ? "Release Incident AOG" : "Unpark Aircraft"}</button>`
      );
    }
    if (!ac._status.isAog) {
      btns.push(
        `<button class="btn btn-danger" data-action="park" data-id="${ac.id}" data-reg="${esc(ac.registration)}">Park (Declare AOG)</button>`
      );
    }
    footer.innerHTML = btns.join("");
  }

  /* ------------------------------------------------------------------------
     Action Execution (Safe Simulation OR Live Worker POST)
     ------------------------------------------------------------------------ */
  function isLiveWrite() {
    return state.sourceMode === "live-rw";
  }

  async function apiBatchAog(path, regs, note, onProgress) {
    if (!isLiveWrite()) {
      // Safe local simulation
      const matched = [];
      const notFound = [];
      for (const token of regs) {
        const ac = findAircraftByToken(token);
        if (!ac) {
          notFound.push(token);
          continue;
        }
        matched.push(ac.registration);
        if (path === "/aog/park") {
          const today = new Date().toISOString().slice(0, 10);
          ac.status = ac._status.isMx ? "Maintenance + AOG" : "Parked (staff)";
          ac.detail = `Declared AOG by staff since ${today}${note ? `: ${note}` : ""}`;
        } else if (path === "/aog/unpark") {
          ac.status = ac._status.isMx ? "Maintenance" : "Available";
          if (!ac._status.isMx) {
            ac.detail = "";
            ac.until = undefined;
          }
        }
      }
      if (onProgress) onProgress(100, `Simulated ${matched.length} aircraft`);
      state.aircraft = enrichAircraft(state.aircraft);
      renderAll();
      return {
        done: matched,
        problems: notFound.map((x) => `${x} (not found)`),
        simulated: true,
      };
    }

    // Live Cloudflare Worker POST (max 12 per request)
    const isSameOriginWorker =
      window.location.hostname.endsWith(".workers.dev") ||
      window.__IJV_WORKER_EMBED__;
    const prefix = isSameOriginWorker ? "" : "/api/worker";

    let left = regs.slice();
    const total = left.length;
    const done = [];
    const problems = [];

    for (let i = 0; i < 15 && left.length; i++) {
      const q = new URLSearchParams({ regs: left.join(",") });
      if (note) q.set("note", note);
      const res = await fetch(`${prefix}${path}?${q}`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      done.push(...(j.parked || j.released || []));
      problems.push(
        ...(j.notFound || []).map((x) => `${x} (not found)`),
        ...(j.notParked || []).map((x) => `${x} (not parked)`)
      );
      left = j.remaining || [];
      if (onProgress) {
        const pct = Math.round(((total - left.length) / total) * 100);
        onProgress(pct, `Processed ${total - left.length} / ${total}`);
      }
    }
    await loadFleetData(true);
    return { done, problems, simulated: false };
  }

  async function apiReleaseMaintenance(id, reg) {
    if (!isLiveWrite()) {
      const ac = state.aircraft.find((x) => x.id === Number(id));
      if (ac) {
        ac.status = "Available";
        ac.detail = "";
        ac.until = undefined;
        state.aircraft = enrichAircraft(state.aircraft);
        renderAll();
      }
      return { simulated: true, reg };
    }
    const isSameOriginWorker =
      window.location.hostname.endsWith(".workers.dev") ||
      window.__IJV_WORKER_EMBED__;
    const prefix = isSameOriginWorker ? "" : "/api/worker";
    const res = await fetch(`${prefix}/maintenance/${id}/release`, {
      method: "POST",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await loadFleetData(true);
    return { simulated: false, reg };
  }

  function findAircraftByToken(tok) {
    const clean = tok.trim().toUpperCase();
    if (!clean) return null;
    return (
      state.aircraft.find((a) => a.registration.toUpperCase() === clean) ||
      state.aircraft.find(
        (a) => a.registration.toUpperCase() === `PK-${clean}`
      ) ||
      null
    );
  }

  /* ------------------------------------------------------------------------
     Modals: Single Park, Confirm Unpark/Release, Mode Selector, Bulk Park
     ------------------------------------------------------------------------ */
  function openModal(title, bodyHtml, footerHtml) {
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = bodyHtml;
    $("modalFooter").innerHTML = footerHtml;
    $("modalBackdrop").hidden = false;
  }

  function closeModal() {
    $("modalBackdrop").hidden = true;
  }

  function openParkModal(ac) {
    const simNote = isLiveWrite()
      ? `<div class="info-banner warn"><strong>Live Worker Mode:</strong> This will immediately hide <code>${esc(ac.registration)}</code> in vAMSYS Phoenix and post to Discord.</div>`
      : `<div class="info-banner"><strong>Safe Simulation Mode:</strong> Changes apply locally in this browser session only. Switch mode in the top bar to write live.</div>`;

    openModal(
      `Park ${ac.registration} (Declare AOG)`,
      `
        <p style="margin:0 0 12px;color:var(--fg-secondary);font-size:13px">
          Declaring <strong>${esc(ac.registration)}</strong> (${esc(ac._model)}) AOG hides it from pilot booking in Phoenix until unparked or seen flying via ADS-B.
        </p>
        <label class="field-label" for="singleNoteInput">Staff Note (optional)</label>
        <input id="singleNoteInput" class="text-input" placeholder="e.g. planespotters: parked/stored" autofocus />
        <div class="preset-chips" id="singlePresets">
          <button type="button" class="chip-btn" data-sp="planespotters: parked/stored">planespotters: parked/stored</button>
          <button type="button" class="chip-btn" data-sp="technical AOG">technical AOG</button>
          <button type="button" class="chip-btn" data-sp="heavy maintenance">heavy maintenance</button>
          <button type="button" class="chip-btn" data-sp="repaint / lease">repaint / lease</button>
        </div>
        ${simNote}
      `,
      `
        <button class="btn btn-secondary" id="modalCancelBtn">Cancel</button>
        <button class="btn btn-danger" id="modalConfirmParkBtn">Park ${esc(ac.registration)}</button>
      `
    );

    $("singlePresets").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sp]");
      if (b) $("singleNoteInput").value = b.dataset.sp;
    });

    $("modalCancelBtn").onclick = closeModal;
    $("modalConfirmParkBtn").onclick = async () => {
      const btn = $("modalConfirmParkBtn");
      const note = $("singleNoteInput").value.trim();
      btn.disabled = true;
      btn.textContent = "Parking…";
      try {
        const res = await apiBatchAog("/aog/park", [ac.registration], note);
        closeModal();
        showToast(
          `${res.simulated ? "[SIM] " : ""}Parked ${ac.registration}${note ? ` (${note})` : ""}.`,
          "ok"
        );
      } catch (err) {
        showToast(`Failed to park ${ac.registration}: ${err.message}`, "err");
        btn.disabled = false;
        btn.textContent = `Park ${ac.registration}`;
      }
    };
  }

  function openConfirmReleaseModal(ac, type) {
    const isMx = type === "release";
    const title = isMx
      ? `End Maintenance · ${ac.registration}`
      : `${ac._status.isIncident ? "Release Incident AOG" : "Unpark"} · ${ac.registration}`;
    const desc = isMx
      ? `End the active maintenance hold for <strong>${esc(ac.registration)}</strong> early? Its <code>[MX-AUTO]</code> remark will be removed and the aircraft becomes bookable in Phoenix (unless hidden by staff or AOG).`
      : `Clear the AOG / parked hold for <strong>${esc(ac.registration)}</strong>? Its <code>[AOG-AUTO]</code> remark will be removed and it becomes bookable in Phoenix (unless previously hidden by staff).`;

    openModal(
      title,
      `
        <p style="margin:0 0 10px;color:var(--fg-secondary);font-size:13.5px">${desc}</p>
        ${ac.detail ? `<div class="remark-box">${esc(ac.detail)}</div>` : ""}
        ${
          !isLiveWrite()
            ? `<div class="info-banner"><strong>Safe Simulation Mode:</strong> Applies locally without modifying live vAMSYS state.</div>`
            : `<div class="info-banner warn"><strong>Live Worker Mode:</strong> Updates vAMSYS Phoenix immediately.</div>`
        }
      `,
      `
        <button class="btn btn-secondary" id="modalCancelBtn">Cancel</button>
        <button class="btn btn-ok" id="modalConfirmActBtn">${isMx ? "End Maintenance" : "Confirm Release"}</button>
      `
    );

    $("modalCancelBtn").onclick = closeModal;
    $("modalConfirmActBtn").onclick = async () => {
      const btn = $("modalConfirmActBtn");
      btn.disabled = true;
      btn.textContent = "Working…";
      try {
        if (isMx) {
          const r = await apiReleaseMaintenance(ac.id, ac.registration);
          closeModal();
          showToast(
            `${r.simulated ? "[SIM] " : ""}Ended maintenance for ${ac.registration}.`,
            "ok"
          );
        } else {
          const r = await apiBatchAog("/aog/unpark", [ac.registration]);
          closeModal();
          showToast(
            `${r.simulated ? "[SIM] " : ""}Released ${ac.registration} back to service.`,
            "ok"
          );
        }
      } catch (err) {
        showToast(`Action failed: ${err.message}`, "err");
        btn.disabled = false;
        btn.textContent = isMx ? "End Maintenance" : "Confirm Release";
      }
    };
  }

  function openModeModal() {
    const isSameOriginWorker =
      window.location.hostname.endsWith(".workers.dev") ||
      window.__IJV_WORKER_EMBED__;
    if (isSameOriginWorker) {
      showToast("Connected directly to live Cloudflare Worker (vamsys-tdz).", "ok");
      return;
    }

    openModal(
      "Data Source & Dispatch Write Mode",
      `
        <div class="mode-options" id="modeOptions">
          <label class="mode-opt ${state.sourceMode === "live-sim" ? "selected" : ""}" data-m="live-sim">
            <input type="radio" name="srcMode" value="live-sim" ${state.sourceMode === "live-sim" ? "checked" : ""} />
            <div>
              <strong>Live Telemetry + Safe Simulation (Recommended)</strong>
              <span>Reads real-time fleet data from <code>vamsys-tdz.koeifreak.workers.dev</code>. Park / Release actions simulate locally so you can test safely.</span>
            </div>
          </label>
          <label class="mode-opt ${state.sourceMode === "live-rw" ? "selected" : ""}" data-m="live-rw">
            <input type="radio" name="srcMode" value="live-rw" ${state.sourceMode === "live-rw" ? "checked" : ""} />
            <div>
              <strong>Live Worker (Read + Write)</strong>
              <span>Sends real POST actions to the production Cloudflare Worker and modifies live vAMSYS Phoenix aircraft visibility.</span>
            </div>
          </label>
          <label class="mode-opt ${state.sourceMode === "snapshot" ? "selected" : ""}" data-m="snapshot">
            <input type="radio" name="srcMode" value="snapshot" ${state.sourceMode === "snapshot" ? "checked" : ""} />
            <div>
              <strong>Offline Snapshot (159 Aircraft)</strong>
              <span>Uses the saved local JSON snapshot with simulated actions. Works completely offline.</span>
            </div>
          </label>
        </div>
      `,
      `<button class="btn btn-primary" id="saveModeBtn">Apply Mode</button>`
    );

    $("modeOptions").addEventListener("click", (e) => {
      const opt = e.target.closest(".mode-opt");
      if (!opt) return;
      document
        .querySelectorAll("#modeOptions .mode-opt")
        .forEach((x) => x.classList.remove("selected"));
      opt.classList.add("selected");
      opt.querySelector("input").checked = true;
    });

    $("saveModeBtn").onclick = () => {
      const picked = document.querySelector('input[name="srcMode"]:checked')?.value;
      if (picked) {
        state.sourceMode = picked;
        closeModal();
        loadFleetData(false);
      }
    };
  }

  /* ------------------------------------------------------------------------
     Bulk Park Modal (fixes /[\s,;]+/ bug + live preview)
     ------------------------------------------------------------------------ */
  function parseBulkTokens(text) {
    return text
      .split(/[\s,;]+/)
      .map((t) => t.trim().toUpperCase())
      .filter(Boolean);
  }

  function updateBulkPreview() {
    const tokens = parseBulkTokens($("bulkRegsInput").value);
    const preview = $("bulkPreview");
    const submitBtn = $("submitBulkBtn");

    if (!tokens.length) {
      preview.innerHTML = `<span class="muted-hint">Paste registrations above — short suffixes like <code>GFH</code> are auto-matched to <code>PK-GFH</code>.</span>`;
      submitBtn.disabled = true;
      submitBtn.textContent = "Park Aircraft";
      return;
    }

    const unique = [...new Set(tokens)];
    let matchedCount = 0;
    preview.innerHTML = unique
      .map((t) => {
        const found = findAircraftByToken(t);
        if (found) {
          matchedCount++;
          return `<span class="token-pill token-valid">${esc(found.registration)}</span>`;
        }
        return `<span class="token-pill token-unknown" title="Not in current 159-aircraft list">${esc(t)} ?</span>`;
      })
      .join("");

    const batches = Math.ceil(unique.length / 12);
    submitBtn.disabled = matchedCount === 0;
    submitBtn.textContent =
      matchedCount === unique.length
        ? `Park ${matchedCount} Aircraft${batches > 1 ? ` (${batches} batches)` : ""}`
        : `Park ${matchedCount} Matched (${unique.length - matchedCount} unknown)`;
  }

  function openBulkModal() {
    $("bulkRegsInput").value = "";
    $("bulkNoteInput").value = "";
    $("bulkProgress").hidden = true;
    $("bulkProgressFill").style.width = "0%";
    updateBulkPreview();
    $("bulkBackdrop").hidden = false;
    setTimeout(() => $("bulkRegsInput").focus(), 40);
  }

  function closeBulkModal() {
    $("bulkBackdrop").hidden = true;
  }

  /* ------------------------------------------------------------------------
     Toast Notifications
     ------------------------------------------------------------------------ */
  function showToast(message, type = "ok") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    $("toastStack").appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = "all 0.2s ease";
      setTimeout(() => el.remove(), 220);
    }, 3600);
  }

  /* ------------------------------------------------------------------------
     Event Listeners
     ------------------------------------------------------------------------ */
  function bindEvents() {
    // View tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => {
          b.classList.toggle("active", b === btn);
          b.setAttribute("aria-selected", b === btn ? "true" : "false");
        });
        state.view = btn.dataset.view;
        renderAll();
      });
    });

    // KPI filter cards
    document.querySelectorAll(".kpi-card").forEach((card) => {
      card.addEventListener("click", () => {
        const k = card.dataset.kpi;
        state.kpiFilter = state.kpiFilter === k && k !== "all" ? "all" : k;
        if (state.view === "overview") {
          state.view = state.kpiFilter === "maintenance" ? "maintenance" : "aog";
          document.querySelectorAll(".tab-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.view === state.view);
          });
        }
        renderAll();
      });
    });

    // Operator pills
    $("operatorPills").addEventListener("click", (e) => {
      const btn = e.target.closest(".pill-btn");
      if (!btn) return;
      document
        .querySelectorAll("#operatorPills .pill-btn")
        .forEach((b) => b.classList.toggle("active", b === btn));
      state.operatorFilter = btn.dataset.op;
      renderTable();
    });

    // Fleet & sort selects
    $("fleetSelect").addEventListener("change", (e) => {
      state.fleetFilter = e.target.value;
      renderTable();
    });

    $("sortSelect").addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderTable();
    });

    // Search
    const searchInput = $("searchInput");
    searchInput.addEventListener("input", () => {
      state.search = searchInput.value;
      $("clearSearchBtn").hidden = !state.search;
      $("searchKbd").hidden = !!state.search;
      renderTable();
    });
    $("clearSearchBtn").addEventListener("click", () => {
      searchInput.value = "";
      state.search = "";
      $("clearSearchBtn").hidden = true;
      $("searchKbd").hidden = false;
      renderTable();
      searchInput.focus();
    });

    // Reset filters
    const resetAll = () => {
      state.kpiFilter = "all";
      state.operatorFilter = "all";
      state.fleetFilter = "all";
      state.search = "";
      state.sort = "default";
      searchInput.value = "";
      $("clearSearchBtn").hidden = true;
      $("searchKbd").hidden = false;
      $("fleetSelect").value = "all";
      $("sortSelect").value = "default";
      document
        .querySelectorAll("#operatorPills .pill-btn")
        .forEach((b) => b.classList.toggle("active", b.dataset.op === "all"));
      renderAll();
    };
    $("resetFiltersBtn").addEventListener("click", resetAll);
    $("emptyResetBtn").addEventListener("click", resetAll);

    // Density toggle
    $("densityBtn").addEventListener("click", () => {
      state.compact = !state.compact;
      $("densityBtn").classList.toggle("active", state.compact);
      renderTable();
    });

    // Spotlight toggle
    $("toggleSpotlightBtn").addEventListener("click", () => {
      state.spotlightHidden = !state.spotlightHidden;
      renderSpotlight();
    });

    // Header actions
    $("refreshBtn").addEventListener("click", () => loadFleetData(false));
    $("themeBtn").addEventListener("click", toggleTheme);
    $("modeBtn").addEventListener("click", openModeModal);
    $("openBulkParkBtn").addEventListener("click", openBulkModal);

    // Export JSON
    $("exportBtn").addEventListener("click", () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        lastPoll: state.raw?.lastPoll,
        count: state.aircraft.length,
        aircraft: state.aircraft.map(({ _icao, _model, _op, _status, _check, _detail, _adsb, _search, ...clean }) => clean),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `ijv-fleet-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast("Downloaded fleet telemetry JSON.", "ok");
    });

    // Delegated clicks for row actions, inspector drawer, fleet jump
    document.addEventListener("click", (e) => {
      const actionBtn = e.target.closest("button[data-action]");
      if (actionBtn) {
        e.stopPropagation();
        const ac = state.aircraft.find(
          (x) => x.id === Number(actionBtn.dataset.id)
        );
        if (!ac) return;
        const act = actionBtn.dataset.action;
        if (act === "park") openParkModal(ac);
        else if (act === "unpark") openConfirmReleaseModal(ac, "unpark");
        else if (act === "release") openConfirmReleaseModal(ac, "release");
        return;
      }

      const jumpCard = e.target.closest("[data-jump-fleet]");
      if (jumpCard) {
        state.fleetFilter = jumpCard.dataset.jumpFleet;
        $("fleetSelect").value = state.fleetFilter;
        state.view = "aog";
        document.querySelectorAll(".tab-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.view === "aog");
        });
        renderAll();
        return;
      }

      const openTarget = e.target.closest("[data-open-id]");
      if (openTarget) {
        openDrawer(openTarget.dataset.openId);
      }
    });

    // Drawer & Modal close
    $("closeDrawerBtn").addEventListener("click", closeDrawer);
    $("drawerBackdrop").addEventListener("click", closeDrawer);
    $("closeModalBtn").addEventListener("click", closeModal);
    $("modalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("modalBackdrop")) closeModal();
    });

    // Bulk modal handlers
    $("closeBulkBtn").addEventListener("click", closeBulkModal);
    $("cancelBulkBtn").addEventListener("click", closeBulkModal);
    $("bulkBackdrop").addEventListener("click", (e) => {
      if (e.target === $("bulkBackdrop")) closeBulkModal();
    });
    $("bulkRegsInput").addEventListener("input", updateBulkPreview);
    $("bulkPresets").addEventListener("click", (e) => {
      const b = e.target.closest("[data-preset]");
      if (b) $("bulkNoteInput").value = b.dataset.preset;
    });
    $("submitBulkBtn").addEventListener("click", async () => {
      const regs = [...new Set(parseBulkTokens($("bulkRegsInput").value))];
      if (!regs.length) return;
      const note = $("bulkNoteInput").value.trim();
      const btn = $("submitBulkBtn");
      btn.disabled = true;
      $("bulkProgress").hidden = false;
      try {
        const res = await apiBatchAog("/aog/park", regs, note, (pct, txt) => {
          $("bulkProgressFill").style.width = `${pct}%`;
          $("bulkProgressText").textContent = txt;
        });
        closeBulkModal();
        const extra = res.problems.length
          ? ` (${res.problems.length} skipped: ${res.problems.slice(0, 3).join(", ")})`
          : "";
        showToast(
          `${res.simulated ? "[SIM] " : ""}Parked ${res.done.length} aircraft${extra}.`,
          res.done.length ? "ok" : "warn"
        );
      } catch (err) {
        showToast(`Bulk park failed: ${err.message}`, "err");
        btn.disabled = false;
      }
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      const inField = ["INPUT", "TEXTAREA", "SELECT"].includes(
        document.activeElement?.tagName
      );
      if (e.key === "Escape") {
        closeModal();
        closeBulkModal();
        closeDrawer();
      } else if (e.key === "/" && !inField) {
        e.preventDefault();
        if (state.view === "overview") {
          state.view = "aog";
          document.querySelectorAll(".tab-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.view === "aog");
          });
          renderAll();
        }
        $("searchInput").focus();
      } else if (e.key.toLowerCase() === "r" && !inField && !e.metaKey && !e.ctrlKey) {
        loadFleetData(false);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */
  initTheme();
  startClock();
  bindEvents();
  loadFleetData(true);

  // Refresh live countdown badges every 30s
  setInterval(() => {
    if (state.aircraft.length) {
      renderSpotlight();
      if (state.view !== "overview") renderTable();
    }
  }, 30000);
})();
