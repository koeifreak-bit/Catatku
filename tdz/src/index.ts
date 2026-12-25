import { DEFAULT_CONFIG } from "./config";
import { processPirep, runCycle, type Result } from "./process";
import { VamsysApi } from "./vamsys";
import { inMaintenance, loadState, onPirep, releaseDue, type MxEvent } from "./maintenance";
import { AOG_CONFIG, MX_CONFIG } from "./maintenance-config";
import { boardItems, buildRows, renderPage, type LiveLite, type SectorLite } from "./status-page";
import { renderAfl, buildAfl } from "./afl";
import { addDefect, buildModel, closeDefects, extendHil, faultByCode, FAULTS, hilDue, otherFault, loadDefects, openIndex, overdue, pickFault, remarksLine, type Defect, type DefectModel, type Fault } from "./defects";
import { renderDefectsPage } from "./defects-page";
import { ATA, ataTitle } from "./ata";
import { entryState, parseTelex, serviceabilityTelex, TELEX_NOTE, type TelexEntry } from "./telex";
import { renderTelexPage } from "./telex-page";
import { operatorFor } from "./afml-bbn";
import { park, unpark } from "./aog";
import { autoAogNote, matchAutoAog } from "./auto-aog";
import { checkUnlimitedFuel, type FuelVerdict } from "./fuel-check";
import { arrivalPost, checkLive, isVvipCallsign, postVvip, type VvipPost } from "./vvip";
import { COMMANDS, commandReply, postWebhook, verifyDiscord, type FleetEvent } from "./discord";
import { AdsbLol, aogState, loadTrackedAircraft, pollAog, type AogEvent, type TrackedAircraft } from "./aog";

export interface Env {
  TDZ_KV: KVNamespace;
  VAMSYS_CLIENT_ID: string;
  VAMSYS_CLIENT_SECRET: string;
  /** Protects the admin routes. */
  ADMIN_TOKEN: string;
  /** "false" turns on writing to vAMSYS. Anything else (default) = dry run. */
  DRY_RUN?: string;
  /** Maintenance module: "false" = really hide/show aircraft. Anything else (default) = dry run. */
  MX_DRY_RUN?: string;
  /** AOG module: "false" = really hide/show aircraft. Anything else (default) = dry run. */
  AOG_DRY_RUN?: string;
  /** Discord application public key (slash commands). */
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_APP_ID?: string;
  /** "on" = generate random defects after flights from the imported real-data model (default off: pilot reports only). */
  DEFECT_GEN?: string;
  /** Chance of a generated defect per sector (default 0.02). */
  DEFECT_RATE?: string;
  /** Discord channel webhook for grounded/released posts (secret). */
  DISCORD_WEBHOOK_URL?: string;
  /** Discord channel webhook for VVIP movements (GIA1–GIA9), secret. */
  DISCORD_VVIP_WEBHOOK_URL?: string;
  /** Unlimited-fuel check: "reject" (default) | "log" (record only) | "off". */
  FUEL_CHECK?: string;
}

const isDryRun = (env: Env) => env.DRY_RUN !== "false";
const isMxDryRun = (env: Env) => env.MX_DRY_RUN !== "false";
const isAogDryRun = (env: Env) => env.AOG_DRY_RUN !== "false";
const SKIP_AUTO_AOG = new Set(["rejected", "invalidated", "invalid"]);

const heldByAog = (env: Env) => async (id: number) => Boolean((await aogState(env.TDZ_KV)).aog[String(id)]);

/** Aircraft list with hex codes, refreshed from vAMSYS once a day. */
async function trackedAircraft(env: Env, client: VamsysApi, mayRefresh = true): Promise<TrackedAircraft[]> {
  const cached = await env.TDZ_KV.get("aog:aircraft:v2");
  if (cached) {
    const c = JSON.parse(cached) as { at: string; list: TrackedAircraft[] };
    if (!mayRefresh || Date.now() - new Date(c.at).getTime() < 86_400_000) return c.list;
  }
  const list = await loadTrackedAircraft(client, AOG_CONFIG.excludedFleetIds);
  await env.TDZ_KV.put("aog:aircraft:v2", JSON.stringify({ at: new Date().toISOString(), list }));
  return list;
}

async function rememberAog(env: Env, events: AogEvent[]) {
  if (!events.length) return;
  for (const e of events) console.log(JSON.stringify({ aog: e }));
  const prev = JSON.parse((await env.TDZ_KV.get("aog:log")) ?? "[]") as AogEvent[];
  await env.TDZ_KV.put("aog:log", JSON.stringify([...[...events].reverse(), ...prev].slice(0, 200)));
}

async function aogCycle(env: Env, client: VamsysApi, mayRefreshList = true) {
  const events = await pollAog(client, new AdsbLol(), env.TDZ_KV, AOG_CONFIG, await trackedAircraft(env, client, mayRefreshList), {
    dryRun: isAogDryRun(env),
    inMaintenance: (id) => inMaintenance(env.TDZ_KV, id),
  });
  await rememberAog(env, events);
  return events;
}

async function rememberMx(env: Env, events: MxEvent[]) {
  if (!events.length) return;
  for (const e of events) console.log(JSON.stringify({ mx: e }));
  const prev = JSON.parse((await env.TDZ_KV.get("mx:log")) ?? "[]") as MxEvent[];
  await env.TDZ_KV.put("mx:log", JSON.stringify([...[...events].reverse(), ...prev].slice(0, 200)));
}

/** Post grounded/released events to the Discord channel (if a webhook is configured). */
async function notifyDiscord(env: Env, mx: MxEvent[], aog: AogEvent[]) {
  const events: FleetEvent[] = [
    ...mx.filter((e) => !e.dryRun).map((e) => ({
      kind: e.kind === "start" ? ("mx-start" as const) : e.kind === "extend" ? ("mx-extend" as const) : ("mx-release" as const),
      registration: e.registration,
      pilot: e.kind === "release" ? null : e.pilot,
      callsign: e.callsign,
      reason: e.reason,
      until: e.until,
    })),
    ...aog.filter((e) => !e.dryRun).map((e) => ({
      kind: e.kind === "aog" ? ("aog" as const) : ("aog-release" as const),
      registration: e.registration,
      // Only incident AOG has a pilot; ADS-B releases carry the real-world callsign, which is not a pilot.
      pilot: e.kind === "aog" ? e.pilot : null,
      callsign: e.kind === "aog" && e.pilot ? e.callsign : undefined,
      reason: e.reason,
      lastFlown: e.lastFlown,
    })),
  ];
  try {
    await postWebhook(env.DISCORD_WEBHOOK_URL, events);
  } catch (e) {
    console.log(JSON.stringify({ discordError: String(e) }));
  }
}

/** Status rows for every non-historic aircraft (pages + Discord). */
async function statusRows(env: Env, mayRefreshList = true) {
  const client = api(env);
  const aircraft = await trackedAircraft(env, client, mayRefreshList);
  const st = await aogState(env.TDZ_KV);
  const mx = new Map<number, Awaited<ReturnType<typeof loadState>> & object>();
  await Promise.all(
    aircraft.map(async (a) => {
      const m = await loadState(env.TDZ_KV, a.id);
      if (m) mx.set(a.id, m);
    }),
  );
  return { rows: buildRows(aircraft, mx, st, MX_CONFIG, AOG_CONFIG), st };
}

/** id -> label map cached in KV for a day (airports: ICAO, pilots: name). */
async function cachedMap(env: Env, key: string, load: () => Promise<Record<string, string>>, mayRefresh = true): Promise<Record<string, string>> {
  const raw = await env.TDZ_KV.get(key);
  if (raw) {
    const c = JSON.parse(raw) as { at: string; map: Record<string, string> };
    if (!mayRefresh || Date.now() - new Date(c.at).getTime() < 86_400_000) return c.map;
  }
  if (!mayRefresh) return {};
  try {
    const map = await load();
    await env.TDZ_KV.put(key, JSON.stringify({ at: new Date().toISOString(), map }));
    return map;
  } catch (e) {
    console.log(JSON.stringify({ cachedMapError: key, error: String(e) }));
    return raw ? (JSON.parse(raw) as { map: Record<string, string> }).map : {};
  }
}

/** Airport id → ICAO, plus "i:<id>" → IATA (station codes in the AML). */
const airportMap = (env: Env, client: VamsysApi, mayRefresh = true, onLoad?: () => void) =>
  cachedMap(
    env,
    "map:airports:v2",
    async () => {
      onLoad?.();
      return Object.fromEntries(
        (await client.listAirports()).flatMap((a) => [[String(a.id), a.icao ?? a.iata ?? String(a.id)], [`i:${a.id}`, a.iata ?? a.icao ?? ""]]),
      );
    },
    mayRefresh,
  );

/** Pilot id → name, plus "u:<USERNAME>" → name (to check the pilot ID on the defect form). */
const pilotMap = (env: Env, client: VamsysApi, mayRefresh = true) =>
  cachedMap(
    env,
    "map:pilots:v2",
    async () =>
      Object.fromEntries((await client.listPilots()).flatMap((p) => [[String(p.id), p.name || p.username], [`u:${p.username.toUpperCase()}`, p.name || p.username]])),
    mayRefresh,
  );

/** "ijv 8", "IJV-0008", "0008", "8" → "IJV0008"; staff IDs like "IJV-ROBOT" stay as typed (upper case). */
export function normPilotId(raw: string): string {
  const x = raw.trim().toUpperCase().replace(/\s+/g, "");
  const m = x.match(/^(?:IJV)?-?0*(\d{1,4})$/);
  return m ? `IJV${m[1]!.padStart(4, "0")}` : x;
}

const normReg = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const findAircraft = (list: TrackedAircraft[], reg: string) =>
  list.find((a) => normReg(a.registration) === normReg(reg)) ?? (normReg(reg).length >= 3 ? list.find((a) => normReg(a.registration).endsWith(normReg(reg))) : undefined);

async function aflInput(env: Env, reg: string) {
  const client = api(env);
  // Free plan: 50 subrequests per request. Reuse the cached aircraft list, refresh at most one name map per view.
  const aircraft = await trackedAircraft(env, client, false);
  const ac = findAircraft(aircraft, reg);
  if (!ac) return null;
  const [st, mx, pireps, aogLogRaw, defects] = await Promise.all([
    aogState(env.TDZ_KV),
    loadState(env.TDZ_KV, ac.id),
    client.listPirepsByAircraft(ac.id, 50),
    env.TDZ_KV.get("aog:log"),
    loadDefects(env.TDZ_KV, ac.id),
  ]);
  let refreshed = false;
  const airports = await airportMap(env, client, true, () => (refreshed = true));
  const pilots = await pilotMap(env, client, !refreshed);
  // Keep the Fleet View's "last sector" fresh for this aircraft.
  const newest = pireps.find((p) => !["rejected", "invalidated", "invalid"].includes(p.status));
  if (newest) {
    const lastAll = JSON.parse((await env.TDZ_KV.get("fleet:last")) ?? "{}") as Record<string, SectorLite>;
    const code = (id?: number | null) => (id == null ? "" : airports[`i:${id}`] || airports[String(id)] || "");
    const v: SectorLite = { cs: newest.callsign ?? newest.flight_number ?? "", dep: code(newest.departure_airport_id), arr: code(newest.arrival_airport_id), off: newest.off_blocks_time ?? null, on: newest.on_blocks_time ?? null };
    const cur = lastAll[String(ac.id)];
    if (!cur || (cur.on ?? "") < (v.on ?? "") || (cur.on === v.on && cur.cs !== v.cs)) {
      lastAll[String(ac.id)] = v;
      await env.TDZ_KV.put("fleet:last", JSON.stringify(lastAll));
    }
  }
  const results = new Map<number, Result>();
  await Promise.all(
    pireps.map(async (p) => {
      const r = await env.TDZ_KV.get(`result:${p.id}`);
      if (r) results.set(p.id, JSON.parse(r) as Result);
    }),
  );
  const row = buildRows([ac], new Map(mx ? [[ac.id, mx]] : []), st, MX_CONFIG, AOG_CONFIG)[0]!;
  return {
    aircraft: ac, row, pireps, results, airports, pilots, mx: mx ?? null, aog: st,
    aogLog: JSON.parse(aogLogRaw ?? "[]") as AogEvent[], mxCfg: MX_CONFIG, live: !isAogDryRun(env), lastPoll: st.lastPoll,
    defects, faults: FAULTS,
  };
}

interface DiscordUser { id: string; username: string; global_name?: string | null }

const MEL_TAG = "[HIL]";
const withMelTag = (remarks: string | null, line: string | null) => {
  const kept = (remarks ?? "").split("\n").filter((l) => !l.startsWith(MEL_TAG));
  if (line) kept.push(`${MEL_TAG} ${line}`);
  return kept.join("\n").trim() || null;
};

/** Keep the open/deferred items in the aircraft's vAMSYS internal remarks (dispatch sees them). */
async function syncMelRemarks(env: Env, client: VamsysApi, ac: { id: number; fleetId: number; fleetCode?: string }, open: Defect[]) {
  if (isAogDryRun(env)) return;
  try {
    const cur = await client.getAircraft(ac.fleetId, ac.id);
    const next = withMelTag(cur.internal_remarks, remarksLine(open, ac.fleetCode));
    if (next !== cur.internal_remarks) await client.updateAircraft(ac.fleetId, ac.id, { internal_remarks: next });
  } catch (e) {
    console.log(JSON.stringify({ melRemarksError: String(e), aircraftId: ac.id }));
  }
}

async function postDefectEvents(env: Env, events: FleetEvent[]) {
  try {
    await postWebhook(env.DISCORD_WEBHOOK_URL, events);
  } catch (e) {
    console.log(JSON.stringify({ discordError: String(e) }));
  }
}

/** One-line summary of a write-up as it is entered in the log (for Discord). */
export function slipSummary(d: Defect) {
  const due = hilDue(d);
  const status =
    d.cat === "NOGO"
      ? "**NO-GO**: aircraft AOG until rectified"
      : `Transferred to **HIL ${d.hil?.no}**, ${d.cat === "NAI" ? "non-airworthiness item" : `MEL ${d.code} Cat ${d.cat}`}${due ? `, due ${due.slice(0, 10)}` : ""}${d.ops ? `\n(O) ${d.ops}` : ""}`;
  return `**${d.log} ${d.seq}** · ${d.subject} · FIC ${d.fic}\n\`${d.complaint.slice(0, 200)}\`\n${status}${d.repeat ? `\n⚠️ ${d.repeat}` : ""}`;
}

const defectEvent = (d: Defect, kind: "defect" | "defect-closed"): FleetEvent => ({
  kind,
  registration: d.registration,
  reason:
    kind === "defect"
      ? `${slipSummary(d)}\nSign: ${d.reportedBy.name}${d.flight ? ` · ${d.flight}` : ""}${d.station ? ` · ${d.station}` : ""}`
      : `**${d.log} ${d.seq}** · ${d.title}\n\`${d.rectification ?? ""}\`\nAuth ${d.auth ?? ""}`,
  until: kind === "defect" ? d.repairDue : undefined,
});

/** Raise a defect: record it, NO-GO → incident AOG until the repair is done, GO → MEL remark. */
async function raiseDefect(env: Env, client: VamsysApi, ac: TrackedAircraft, fault: Fault, input: { description?: string; reportedBy: Defect["reportedBy"]; flight?: string | null; station?: string | null }) {
  // Station of the write-up: arrival airport of the aircraft's last PIREP (IATA, as in the AML).
  let station = input.station ?? null;
  if (!station) {
    try {
      const last = (await client.listPirepsByAircraft(ac.id, 1))[0];
      const map = await airportMap(env, client, false);
      if (last?.arrival_airport_id) station = map[`i:${last.arrival_airport_id}`] || map[String(last.arrival_airport_id)] || null;
    } catch (e) {
      console.log(JSON.stringify({ stationLookupError: String(e) }));
    }
  }
  // Operators with a single combined log (BBN TM-001) have no separate cabin log.
  const f = operatorFor(ac.fleetId)?.form === "TM-001" ? { ...fault, log: "AML" as const } : fault;
  const { defect, open } = await addDefect(env.TDZ_KV, f, ac, { ...input, station });
  if (fault.cat === "NOGO") {
    const list = await trackedAircraft(env, client, false);
    const res = await park(client, env.TDZ_KV, AOG_CONFIG, list, [ac.registration], {
      dryRun: isAogDryRun(env),
      note: `Auto AOG: NO-GO defect ${defect.ref} ${fault.title}`,
      until: new Date(defect.repairDue),
      inMaintenance: (id) => inMaintenance(env.TDZ_KV, id),
    });
    await rememberAog(env, res.events);
  }
  await syncMelRemarks(env, client, ac, open);
  await postDefectEvents(env, [defectEvent(defect, "defect")]);
  return defect;
}

/** Automatic CRS for every defect whose simulated repair time is over (or one defect closed by staff). */
async function defectCycle(env: Env, client: VamsysApi, ref?: string) {
  // THM I-6 h: a Hold Item past its (extended) repair interval grounds the aircraft until the item is closed.
  if (!ref) {
    const late = overdue(await openIndex(env.TDZ_KV));
    if (late.length) {
      const list = await trackedAircraft(env, client, false);
      const st = await aogState(env.TDZ_KV);
      for (const [r, v] of late) {
        const ac = list.find((a) => a.id === v.aircraftId);
        if (!ac || st.aog[String(ac.id)]) continue;
        const res = await park(client, env.TDZ_KV, AOG_CONFIG, list, [ac.registration], {
          dryRun: isAogDryRun(env),
          note: `Auto AOG: HIL overdue ${r}`,
          until: new Date(Math.max(Date.parse(v.repairDue), Date.now() + 3600_000)),
          inMaintenance: (id) => inMaintenance(env.TDZ_KV, id),
        });
        await rememberAog(env, res.events);
        await notifyDiscord(env, [], res.events);
      }
    }
  }
  const done = await closeDefects(env.TDZ_KV, { ref });
  if (!done.length) return [];
  const list = await trackedAircraft(env, client, false);
  for (const d of done) {
    const ac = list.find((a) => a.id === d.aircraftId);
    if (!ac) continue;
    await syncMelRemarks(env, client, ac, d.open);
    // Item closed (staff, early): lift the AOG it caused (NO-GO or overdue HIL). Timed AOGs release themselves.
    if (ref) {
      const st = await aogState(env.TDZ_KV);
      if (st.aog[String(ac.id)]?.note?.includes(ref)) {
        const r = await unpark(client, env.TDZ_KV, AOG_CONFIG, list, [ac.registration], { dryRun: isAogDryRun(env), inMaintenance: (id) => inMaintenance(env.TDZ_KV, id) });
        await rememberAog(env, r.events);
      }
    }
  }
  const closed = done.flatMap((d) => d.closed);
  await postDefectEvents(env, closed.map((d) => defectEvent(d, "defect-closed")));
  return closed;
}

/** Serviceability telex from the current sim state (cached aircraft list only: fast enough for Discord). */
async function telexText(env: Env) {
  const client = api(env);
  const aircraft = await trackedAircraft(env, client, false);
  const [aog, idx] = await Promise.all([aogState(env.TDZ_KV), openIndex(env.TDZ_KV)]);
  const mx = new Map<number, Awaited<ReturnType<typeof loadState>> & object>();
  await Promise.all(
    aircraft.map(async (a) => {
      const m = await loadState(env.TDZ_KV, a.id);
      if (m) mx.set(a.id, m);
    }),
  );
  const ids = [...new Set(Object.values(idx).map((v) => v.aircraftId))];
  const defects = (await Promise.all(ids.map((id) => loadDefects(env.TDZ_KV, id)))).flat();
  const plan = await loadPlan(env);
  return serviceabilityTelex({ aircraft, mx, aog, defects, mxCfg: MX_CONFIG, plan: plan?.entries ?? [] });
}

interface TelexPlan {
  importedAt: string;
  issued: string;
  ref: string | null;
  saving: string[];
  entries: (TelexEntry & { registration?: string; aircraftId?: number })[];
}

const loadPlan = async (env: Env) => JSON.parse((await env.TDZ_KV.get("telex:plan")) ?? "null") as TelexPlan | null;

/**
 * Apply the imported MCC telex: aircraft whose period is running are hidden (AOG "MCC TELEX …", released
 * automatically at the end of the period; grounded without end until staff release them). Telex holds that the
 * current plan no longer covers (re-import, clear) are lifted. At most `max` aircraft per call (request budget).
 */
async function applyTelexPlan(env: Env, client: VamsysApi, max: number, notify = true) {
  const plan = await loadPlan(env);
  const list = await trackedAircraft(env, client, false);
  const st = await aogState(env.TDZ_KV);
  const now = Date.now();
  const events: AogEvent[] = [];
  let n = 0;
  const done = new Set<string>();
  for (const e of plan?.entries ?? []) {
    if (n >= max) break;
    if (!e.aircraftId || entryState(e, now) !== "active") continue;
    const k = String(e.aircraftId);
    if (st.aog[k] || done.has(k)) continue;
    const ac = list.find((a) => a.id === e.aircraftId);
    if (!ac) continue;
    const res = await park(client, env.TDZ_KV, AOG_CONFIG, list, [ac.registration], {
      dryRun: isAogDryRun(env),
      note: `${TELEX_NOTE} ${e.reason}${e.station ? ` | ${e.station}` : ""}`,
      ...(e.until ? { until: new Date(e.until) } : {}),
      inMaintenance: (id) => inMaintenance(env.TDZ_KV, id),
    });
    events.push(...res.events);
    done.add(k);
    n++;
  }
  for (const [k, g] of Object.entries(st.aog)) {
    if (n >= max) break;
    if (!g.note?.startsWith(TELEX_NOTE)) continue;
    if (plan?.entries.some((e) => String(e.aircraftId) === k && entryState(e, now) === "active")) continue;
    const r = await unpark(client, env.TDZ_KV, AOG_CONFIG, list, [g.registration], { dryRun: isAogDryRun(env), inMaintenance: (id) => inMaintenance(env.TDZ_KV, id) });
    events.push(...r.events);
    n++;
  }
  await rememberAog(env, events);
  if (notify) await notifyDiscord(env, [], events);
  return events;
}

/** Card data for the Fleet View: open tech-log items, last sector per aircraft, live flights. */
async function boardData(env: Env, rows: Parameters<typeof boardItems>[0]) {
  const [idx, lastRaw] = await Promise.all([openIndex(env.TDZ_KV), env.TDZ_KV.get("fleet:last")]);
  const ids = [...new Set(Object.values(idx).map((v) => v.aircraftId))];
  const defects = new Map(await Promise.all(ids.map(async (id) => [id, await loadDefects(env.TDZ_KV, id)] as const)));
  const live = new Map<string, LiveLite>();
  try {
    for (const f of await api(env).getFlightMap()) {
      const reg = f.aircraft?.registration?.toUpperCase();
      if (reg) live.set(reg, { cs: f.booking?.callsign ?? "", dep: f.departureAirport?.iata || f.departureAirport?.icao || "", arr: f.arrivalAirport?.iata || f.arrivalAirport?.icao || "", phase: f.phase });
    }
  } catch (e) {
    console.log(JSON.stringify({ flightMapError: String(e) }));
  }
  return boardItems(rows, defects, JSON.parse(lastRaw ?? "{}") as Record<string, SectorLite>, live);
}

/** One full cycle: TDZ scoring + maintenance (count new PIREPs, start/release checks). */
async function cycle(env: Env, forceAog = false) {
  const client = api(env);
  const mxEvents: MxEvent[] = [];
  const mxOpts = { dryRun: isMxDryRun(env), heldElsewhere: heldByAog(env) };
  // Cloudflare free plan: 50 outgoing requests per run. A PIREP costs up to ~8 (TDZ + CDA + maintenance), so take at
  // most 4 per run; the rest are picked up 5 minutes later.
  const incidentAog: AogEvent[] = [];
  const vvipPosts: VvipPost[] = [];
  const aircraftReg = new Map((await trackedAircraft(env, client, false).catch(() => [])).map((a) => [a.id, a.registration]));
  const lastSectors: Record<string, SectorLite> = {};
  const results = await runCycle(client, env.TDZ_KV, DEFAULT_CONFIG, { dryRun: isDryRun(env) }, 4, 1000, async (p, r) => {
    if (p.aircraft_id && !SKIP_AUTO_AOG.has(p.status)) {
      const map = await airportMap(env, client, false);
      const code = (id?: number | null) => (id == null ? "" : map[`i:${id}`] || map[String(id)] || "");
      lastSectors[String(p.aircraft_id)] = { cs: p.callsign ?? p.flight_number ?? "", dep: code(p.departure_airport_id), arr: code(p.arrival_airport_id), off: p.off_blocks_time ?? null, on: p.on_blocks_time ?? null };
    }
    // PIREP detail (pilot + scores) is normally already loaded by the TDZ step; fetch it only if not.
    let pilot = r.pilot;
    let scores = r.scores;
    const needDetail = async () => {
      if (pilot !== undefined && scores !== undefined) return;
      const d = await client.getPirep(p.id);
      pilot ??= d.pilot ? { id: d.pilot.id, username: d.pilot.username, name: d.pilot.name, discord_id: d.pilot.discord_id } : null;
      scores ??= d.pirep_data?.["scores"] as { name: string; points: number }[] | undefined;
    };
    if (isVvipCallsign(p.callsign) && !SKIP_AUTO_AOG.has(p.status)) {
      await needDetail();
      vvipPosts.push(
        arrivalPost({
          callsign: p.callsign!.trim().toUpperCase(),
          pirepId: p.id,
          registration: aircraftReg.get(p.aircraft_id ?? -1) ?? null,
          pilot: pilot ? [pilot.username, pilot.name].filter(Boolean).join(" ") : null,
          landingRate: p.landing_rate ?? null,
          tdzM: r.score?.distM ?? null,
          runway: r.runway ?? null,
          flightLength: p.flight_length ?? null,
        }),
      );
    }
    // Unlimited fuel → automatic reject (TRISTAN, 9 Dec 2026).
    const fuelMode = env.FUEL_CHECK ?? "reject";
    if (fuelMode !== "off" && !SKIP_AUTO_AOG.has(p.status) && p.type !== "claim") {
      let fuel: FuelVerdict | undefined = r.fuel;
      if (!fuel) {
        const d = await client.getPirep(p.id);
        fuel = checkUnlimitedFuel({ flight_length: p.flight_length, fuel_used: d.fuel_used, pirep_data: d.pirep_data, log: d.log });
      }
      if (!fuel.unlimited && fuel.suspicious) {
        // Odd fuel numbers without the ACARS unlimited-fuel record: log for staff, never reject.
        const prev = JSON.parse((await env.TDZ_KV.get("fuel:log")) ?? "[]") as unknown[];
        await env.TDZ_KV.put("fuel:log", JSON.stringify([{ pirepId: p.id, callsign: p.callsign, suspicion: fuel.suspicion, rejected: false, at: new Date().toISOString() }, ...prev].slice(0, 200)));
      }
      if (fuel.unlimited) {
        const live = fuelMode === "reject" && !isDryRun(env);
        if (live) {
          await client.addComment(p.id, `**Unlimited fuel:** the simulator's unlimited-fuel setting was ON (${fuel.reason}). PIREP rejected automatically (IJV policy: flights with unlimited fuel are not accepted).`);
          if (!r.rejected) await client.reject(p.id);
        }
        const prev = JSON.parse((await env.TDZ_KV.get("fuel:log")) ?? "[]") as unknown[];
        await env.TDZ_KV.put("fuel:log", JSON.stringify([{ pirepId: p.id, callsign: p.callsign, reason: fuel.reason, rejected: live, at: new Date().toISOString() }, ...prev].slice(0, 200)));
        console.log(JSON.stringify({ unlimitedFuel: p.id, reason: fuel.reason, rejected: live }));
      }
    }
    const e = await onPirep(client, env.TDZ_KV, MX_CONFIG, p, mxOpts);
    if (e) {
      if (e.kind !== "release") {
        await needDetail();
        e.pilot = pilot;
        e.callsign = p.callsign;
      }
      mxEvents.push(e);
    }
    // Optional: simulated defects from the imported real-world model (DEFECT_GEN=on). Off by default.
    if (env.DEFECT_GEN === "on" && !SKIP_AUTO_AOG.has(p.status) && p.aircraft_id && p.type !== "claim") {
      const list = await trackedAircraft(env, client, false);
      const ac = list.find((a) => a.id === p.aircraft_id);
      const model = ac ? (JSON.parse((await env.TDZ_KV.get("defects:model")) ?? "null") as DefectModel | null) : null;
      const fault = ac ? pickFault(model, ac.fleetCode ?? "*", Math.random, Number(env.DEFECT_RATE ?? "0.02")) : null;
      if (ac && fault) await raiseDefect(env, client, ac, fault, { reportedBy: { name: "Crew report (simulated)", via: "simulated" }, flight: p.callsign, description: "" });
    }
    // Auto AOG when the airline's scoring rules flag a wing strike, tail strike or overweight landing.
    if (SKIP_AUTO_AOG.has(p.status) || !p.aircraft_id) return;
    await needDetail();
    const hits = matchAutoAog(scores);
    if (!hits.length) return;
    const list = await trackedAircraft(env, client, false);
    const ac = list.find((a) => a.id === p.aircraft_id); // historic fleets aren't in the list → never auto-AOG
    if (!ac) return;
    const res = await park(client, env.TDZ_KV, AOG_CONFIG, list, [ac.registration], {
      dryRun: isAogDryRun(env),
      note: autoAogNote(hits.map((h) => h.label), p.callsign, p.id),
      until: new Date(Date.now() + Math.max(...hits.map((h) => h.durationH)) * 3600_000),
      inMaintenance: (id) => inMaintenance(env.TDZ_KV, id),
    });
    for (const ev of res.events) {
      ev.pilot = pilot;
      ev.callsign = p.callsign ?? undefined;
    }
    incidentAog.push(...res.events);
  });
  await rememberAog(env, incidentAog);
  try {
    mxEvents.push(...(await releaseDue(client, env.TDZ_KV, MX_CONFIG, mxOpts)));
  } catch (e) {
    console.log(JSON.stringify({ mxReleaseError: String(e) }));
  }
  await remember(env, results);
  if (Object.keys(lastSectors).length) {
    const prev = JSON.parse((await env.TDZ_KV.get("fleet:last")) ?? "{}") as Record<string, SectorLite>;
    for (const [k, v] of Object.entries(lastSectors)) if (!prev[k] || (v.on ?? "") >= (prev[k]!.on ?? "")) prev[k] = v;
    await env.TDZ_KV.put("fleet:last", JSON.stringify(prev));
  }
  await rememberMx(env, mxEvents);
  // ADS-B check every 15 minutes (cron runs every 5).
  let aogEvents: AogEvent[] = [];
  if (forceAog || Math.floor(new Date().getUTCMinutes() / 5) % 3 === 0) {
    try {
      // The daily aircraft-list refresh costs ~20 requests: only do it on a quiet run.
      aogEvents = await aogCycle(env, client, results.length === 0);
    } catch (e) {
      console.log(JSON.stringify({ aogError: String(e) }));
    }
  }
  await notifyDiscord(env, mxEvents, [...incidentAog, ...aogEvents]);
  try {
    await defectCycle(env, client);
  } catch (e) {
    console.log(JSON.stringify({ defectCycleError: String(e) }));
  }
  try {
    await applyTelexPlan(env, client, results.length ? 1 : 4);
  } catch (e) {
    console.log(JSON.stringify({ telexPlanError: String(e) }));
  }
  // VVIP movements (GIA1–GIA9) from the live flight map, plus arrivals collected above.
  if (env.DISCORD_VVIP_WEBHOOK_URL) {
    try {
      if (!(await env.TDZ_KV.get("vvip:connected"))) {
        await postVvip(env.DISCORD_VVIP_WEBHOOK_URL, [
          { stage: "active", callsign: "-", embed: { title: "✅ IJV VVIP Movements connected", description: "IJV flights with callsign GIA1–GIA9 will be announced here: when they become active, when airborne, and on arrival.", color: 0xc9a227 } },
        ]);
        await env.TDZ_KV.put("vvip:connected", new Date().toISOString());
      }
      vvipPosts.unshift(...(await checkLive(env.TDZ_KV, await client.getFlightMap())));
      await postVvip(env.DISCORD_VVIP_WEBHOOK_URL, vvipPosts);
    } catch (e) {
      console.log(JSON.stringify({ vvipError: String(e) }));
    }
  }
  return { results, mxEvents, aogEvents };
}
const api = (env: Env) => new VamsysApi(env.VAMSYS_CLIENT_ID, env.VAMSYS_CLIENT_SECRET);

async function remember(env: Env, results: Result[]) {
  if (!results.length) return;
  const prev = JSON.parse((await env.TDZ_KV.get("recent")) ?? "[]") as Result[];
  await env.TDZ_KV.put("recent", JSON.stringify([...[...results].reverse(), ...prev].slice(0, 100)));
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data, null, 2), { status, headers: { "content-type": "application/json" } });

function authorized(req: Request, env: Env) {
  const url = new URL(req.url);
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? url.searchParams.get("token");
  return Boolean(env.ADMIN_TOKEN) && given === env.ADMIN_TOKEN;
}

export default {
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        const { results } = await cycle(env);
        for (const r of results) console.log(JSON.stringify(r));
      })(),
    );
  },

  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/health") return json({ ok: true, dryRun: isDryRun(env), maintenanceDryRun: isMxDryRun(env), aogDryRun: isAogDryRun(env) });

    // GET /maintenance and /aog: public fleet status pages (HTML; ?format=json for JSON)
    if (req.method === "GET" && (url.pathname === "/maintenance" || url.pathname === "/aog")) {
      const { rows: allRows, st } = await statusRows(env);
      const focus = url.pathname === "/aog" ? "aog" : "maintenance";
      let rows = allRows;
      if (focus === "aog") {
        // Problems first, then the longest-idle tracked aircraft, untracked last.
        const rank = (r: (typeof rows)[number]) => (r.status !== "Available" ? 0 : r.tracked ? 1 : 2);
        rows = [...rows].sort((a, b) => rank(a) - rank(b) || a.lastTs - b.lastTs);
      }
      if (url.searchParams.get("format") === "json") {
        return json({ live: focus === "aog" ? !isAogDryRun(env) : !isMxDryRun(env), lastPoll: st.lastPoll, aircraft: rows });
      }
      const html = renderPage(
        focus === "aog" ? "IJV Fleet View" : "IJV Fleet View: operability",
        rows,
        { live: focus === "aog" ? !isAogDryRun(env) : !isMxDryRun(env), lastPoll: st.lastPoll, aogDays: AOG_CONFIG.aogAfterDays, board: await boardData(env, rows), updated: new Date().toISOString() },
        focus,
      );
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }

    // GET /afl/<registration>: electronic aircraft flight & technical log (HTML; ?format=json for JSON)
    const afl = req.method === "GET" && url.pathname.match(/^\/afl\/([^/]+)\/?$/);
    if (afl) {
      const input = await aflInput(env, decodeURIComponent(afl[1]!));
      if (!input) return new Response("Aircraft not found (or in an excluded historic fleet).", { status: 404 });
      if (url.searchParams.get("format") === "json") {
        const { sectors, defects, history, totals } = buildAfl(input);
        return json({ aircraft: input.aircraft, status: input.row, totals, techLog: input.defects, generated: defects, sectors, history, maintenance: input.mx });
      }
      return new Response(renderAfl({ ...input, msg: url.searchParams.get("msg"), page: Number(url.searchParams.get("page")) || null }), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }

    // POST /afl/<reg>/defect: pilot write-up from the e-AFL page (form: pilot, fault, details, flight)
    const rep = req.method === "POST" && url.pathname.match(/^\/afl\/([^/]+)\/defect$/);
    if (rep) {
      const f = await req.formData();
      const client = api(env);
      const ac = findAircraft(await trackedAircraft(env, client, false), decodeURIComponent(rep[1]!));
      const code = String(f.get("fault") ?? "");
      const fault = faultByCode(/^O-\d{2}$/.test(code) ? `${code}-${String(f.get("section") ?? "00").padStart(2, "0")}` : code);
      const pilotId = normPilotId(String(f.get("pilot") ?? ""));
      const back = (msg: string, status = 303) => new Response(null, { status, headers: { location: `/afl/${encodeURIComponent(ac?.registration ?? rep[1]!)}?msg=${encodeURIComponent(msg)}#report` } });
      if (!ac) return new Response("Aircraft not found", { status: 404 });
      if (!fault) return back("Choose a fault from the list.");
      const details = String(f.get("details") ?? "").trim();
      if ((fault.code === "00-00" || fault.code.startsWith("O-")) && details.length < 5) return back("Describe the fault in the complaint box for an 'Other' write-up.");
      let name = (await pilotMap(env, client))[`u:${pilotId}`];
      // New pilot since today's cache: reload the list once.
      if (!name && pilotId) {
        await env.TDZ_KV.delete("map:pilots:v2");
        name = (await pilotMap(env, client))[`u:${pilotId}`];
      }
      if (!name) return back(`Pilot ID ${pilotId || "(empty)"} not found. Use your vAMSYS pilot ID, e.g. IJV0123.`);
      const d = await raiseDefect(env, client, ac, fault, { description: details, flight: String(f.get("flight") ?? "").trim().toUpperCase().slice(0, 12) || null, reportedBy: { name: `${pilotId} ${name}`, username: pilotId, via: "web" } });
      return back(`Tech log entry ${d.ref} recorded.`);
    }

    // POST /defects/rectify?ref=PK-GFF/0003: maintenance control closes a defect now (CRS by staff)
    if (req.method === "POST" && url.pathname === "/defects/rectify") {
      const ref = url.searchParams.get("ref") ?? "";
      if (!(await openIndex(env.TDZ_KV))[ref]) return json({ error: "no open defect with that reference" }, 404);
      const closed = await defectCycle(env, api(env), ref);
      return json({ closed: closed.map((d) => d.ref) });
    }

    // POST /reports/telex/import (form "telex"): real MCC serviceability telex → sim maintenance plan
    if (req.method === "POST" && url.pathname === "/reports/telex/import") {
      const f = await req.formData();
      const text = String(f.get("telex") ?? "");
      const back = (msg: string) => new Response(null, { status: 303, headers: { location: `/reports/serviceability?format=html&msg=${encodeURIComponent(msg)}` } });
      const parsed = parseTelex(text);
      if (!parsed.entries.length) return back("No maintenance or grounded lines found in that telex.");
      const client = api(env);
      const list = await trackedAircraft(env, client, false);
      const byReg = new Map(list.map((a) => [a.registration.replace(/^PK-/, ""), a]));
      const entries = parsed.entries.map((e) => {
        const a = byReg.get(e.reg3);
        return a ? { ...e, registration: a.registration, aircraftId: a.id } : e;
      });
      await env.TDZ_KV.put("telex:plan", JSON.stringify({ importedAt: new Date().toISOString(), issued: parsed.issued, ref: parsed.ref, saving: parsed.saving, entries } satisfies TelexPlan));
      const ev = await applyTelexPlan(env, client, 12, false);
      const matched = entries.filter((e) => "aircraftId" in e && e.aircraftId);
      const active = matched.filter((e) => entryState(e) === "active").length;
      const sched = matched.filter((e) => entryState(e) === "scheduled").length;
      await postWebhook(env.DISCORD_WEBHOOK_URL, [
        { kind: "telex", reason: `**${parsed.ref ?? "Serviceability telex"}** imported: ${matched.length} entries for IJV aircraft (${active} active now, ${sched} scheduled), ${entries.length - matched.length} not in the IJV fleet.\nhttps://vamsys-tdz.koeifreak.workers.dev/reports/serviceability?format=html` },
      ]).catch(() => {});
      return back(`Imported ${parsed.ref ?? "telex"}: ${entries.length} entries, ${matched.length} matched to IJV aircraft (${active} active, ${sched} scheduled). ${ev.length} aircraft updated now; the rest follow on the next runs.`);
    }

    // POST /reports/telex/clear: drop the imported plan (telex holds are lifted over the next runs)
    if (req.method === "POST" && url.pathname === "/reports/telex/clear") {
      await env.TDZ_KV.delete("telex:plan");
      const ev = await applyTelexPlan(env, api(env), 12, false);
      return new Response(null, { status: 303, headers: { location: `/reports/serviceability?format=html&msg=${encodeURIComponent(`Telex plan cleared, ${ev.length} aircraft released now.`)}` } });
    }

    // GET /reports/serviceability: aircraft serviceability telex (text; ?format=html for the page view)
    if (req.method === "GET" && url.pathname === "/reports/serviceability") {
      const text = await telexText(env);
      if (url.searchParams.get("format") !== "html") return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
      const [st, plan] = await Promise.all([aogState(env.TDZ_KV), loadPlan(env)]);
      return new Response(
        renderTelexPage({ text, plan, aog: st, live: !isAogDryRun(env), msg: url.searchParams.get("msg") }),
        { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
      );
    }

    // POST /defects/extend?ref=…: HIL repair-interval extension (Cat B/C, one time)
    if (req.method === "POST" && url.pathname === "/defects/extend") {
      const r = await extendHil(env.TDZ_KV, url.searchParams.get("ref") ?? "");
      if ("error" in r) return json({ error: r.error }, 400);
      await postDefectEvents(env, [{ kind: "defect", registration: r.defect.registration, reason: `**HIL ${r.defect.hil?.no} extended** (${r.defect.log} ${r.defect.seq}) · ${r.defect.title}\nNew due ${hilDue(r.defect)?.slice(0, 10)} (Cat ${r.defect.cat}, maximum repair interval, one time)` }]);
      return json({ extended: r.defect.ref, due: hilDue(r.defect) });
    }

    // POST /defects/import: real-world defect data (CSV) → fault model for the generator
    if (req.method === "POST" && url.pathname === "/defects/import") {
      let csv = "";
      const type = req.headers.get("content-type") ?? "";
      if (type.includes("multipart/form-data")) {
        const f = (await req.formData()).get("file");
        csv = typeof f === "string" ? f : f ? await (f as File).text() : "";
      } else csv = await req.text();
      try {
        const model = buildModel(csv);
        if (!model.records) throw new Error("no data rows");
        await env.TDZ_KV.put("defects:model", JSON.stringify(model));
        if (type.includes("multipart/form-data")) return new Response(null, { status: 303, headers: { location: `/defects?msg=${encodeURIComponent(`Imported ${model.records} records (${model.matched} matched to faults).`)}` } });
        return json({ records: model.records, matched: model.matched, types: Object.keys(model.types).length });
      } catch (e) {
        if (type.includes("multipart/form-data")) return new Response(null, { status: 303, headers: { location: `/defects?msg=${encodeURIComponent(`Import failed: ${(e as Error).message}`)}` } });
        return json({ error: (e as Error).message }, 400);
      }
    }

    // GET /defects: fleet-wide open / deferred items + real-data model
    if (req.method === "GET" && url.pathname === "/defects") {
      const client = api(env);
      const [list, idx, modelRaw, st] = await Promise.all([trackedAircraft(env, client, false), openIndex(env.TDZ_KV), env.TDZ_KV.get("defects:model"), aogState(env.TDZ_KV)]);
      const ids = [...new Set(Object.values(idx).map((v) => v.aircraftId))];
      const lists = (await Promise.all(ids.map((id) => loadDefects(env.TDZ_KV, id)))).flat();
      const open = lists.filter((d) => d.status !== "closed");
      const extended = lists.filter((d) => d.hil?.extended);
      const model = modelRaw ? (JSON.parse(modelRaw) as DefectModel) : null;
      if (url.searchParams.get("format") === "json") return json({ open, extended, model });
      return new Response(
        renderDefectsPage({ open, extended, model, faults: FAULTS, live: !isAogDryRun(env), lastPoll: st.lastPoll, gen: env.DEFECT_GEN === "on", rate: Number(env.DEFECT_RATE ?? "0.02"), msg: url.searchParams.get("msg"), fleetTypes: [...new Set(list.map((a) => a.fleetCode ?? ""))].filter(Boolean).sort() }),
        { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
      );
    }

    // GET /api/aircraft/<reg>: records for the Fleet View detail panel (KV only)
    const apiAc = req.method === "GET" && url.pathname.match(/^\/api\/aircraft\/([^/]+)$/);
    if (apiAc) {
      const ac = findAircraft(await trackedAircraft(env, api(env), false), decodeURIComponent(apiAc[1]!));
      if (!ac) return json({ error: "not found" }, 404);
      const [mx, defects, logRaw] = await Promise.all([loadState(env.TDZ_KV, ac.id), loadDefects(env.TDZ_KV, ac.id), env.TDZ_KV.get("aog:log")]);
      const checks = MX_CONFIG.checks.map((c) => ({ name: c.name, everyHours: c.everyHours, everyCycles: c.everyCycles, ...(mx?.since[c.name] ?? { hours: 0, cycles: 0 }) }));
      const aogLog = (JSON.parse(logRaw ?? "[]") as AogEvent[]).filter((e) => e.aircraftId === ac.id).slice(0, 30);
      return json({ aircraft: ac, mx: mx ?? null, checks, defects, aogLog });
    }

    // POST /discord/interactions: Discord slash commands (signed by Discord; no admin token)
    if (req.method === "POST" && url.pathname === "/discord/interactions") {
      const body = await req.text();
      const ok = await verifyDiscord(env.DISCORD_PUBLIC_KEY ?? "", req.headers.get("x-signature-ed25519"), req.headers.get("x-signature-timestamp"), body);
      if (!ok) return new Response("invalid request signature", { status: 401 });
      const i = JSON.parse(body) as { type: number; data?: { name: string; options?: { name: string; value: string }[] } };
      if (i.type === 1) return json({ type: 1 }); // PING
      if (i.type === 4 && i.data?.name === "defect") {
        // Autocomplete for the fault option.
        const q = String(i.data.options?.find((o) => (o as { focused?: boolean }).focused)?.value ?? "").toLowerCase().trim();
        const fic = q.match(/^(\d{2})-?(\d{2})?$/);
        const others = fic ? [otherFault(Number(fic[1]), fic[2] ?? "00")].filter((x): x is Fault => Boolean(x)) : ATA.filter((c) => q.length >= 3 && c.title.toLowerCase().includes(q)).map((c) => otherFault(c.ch)!);
        const hits = [
          ...FAULTS.filter((f) => f.code !== "00-00" && (!q || `${f.ata} ${f.fic} ${f.title} ${ataTitle(f.ata)} ${f.keys.join(" ")}`.toLowerCase().includes(q))),
          ...others,
        ].slice(0, 25);
        return json({ type: 8, data: { choices: hits.map((f) => ({ name: `${f.fic.slice(0, 2)}-${f.fic.slice(2)} · ${f.title} (${f.log}, ${f.cat === "NOGO" ? "NO-GO" : f.cat === "NAI" ? "NAI" : `MEL ${f.cat}`})`.slice(0, 100), value: f.code })) } });
      }
      if (i.type === 2 && i.data?.name === "serviceability") {
        const text = await telexText(env);
        const body = text.length > 3900 ? `${text.slice(0, 3880)}\n…` : text;
        return json({ type: 4, data: { embeds: [{ title: "Aircraft serviceability", url: "https://vamsys-tdz.koeifreak.workers.dev/reports/serviceability?format=html", description: "```\n" + body + "\n```", color: 0x0b5cc4 }], allowed_mentions: { parse: [] } } });
      }
      if (i.type === 2 && i.data?.name === "defect") {
        const opt = (n: string) => String(i.data!.options?.find((o) => o.name === n)?.value ?? "").trim();
        const user = (i as { member?: { user?: DiscordUser; nick?: string | null }; user?: DiscordUser }).member?.user ?? (i as { user?: DiscordUser }).user;
        const token = (i as { token?: string }).token ?? "";
        const reply = async (content: string) => {
          await fetch(`https://discord.com/api/v10/webhooks/${env.DISCORD_APP_ID}/${token}/messages/@original`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
          });
        };
        ctx.waitUntil(
          (async () => {
            try {
              const client = api(env);
              const ac = findAircraft(await trackedAircraft(env, client, false), opt("registration"));
              const fault = faultByCode(opt("fault")) ?? FAULTS.find((f) => f.title.toLowerCase().includes(opt("fault").toLowerCase()));
              if (!ac) return reply(`Aircraft **${opt("registration")}** not found (historic fleets have no tech log).`);
              if (!fault) return reply("Pick a fault from the list (start typing, e.g. *APU*, *light*, *lavatory*, or an ATA code like *2150*).");
              if ((fault.code.startsWith("O-") || fault.code === "00-00") && opt("details").length < 5) return reply("For an *Other* write-up, describe the fault in **details**.");
              const who = user?.global_name || user?.username || "Discord user";
              const d = await raiseDefect(env, client, ac, fault, { description: opt("details"), flight: opt("flight").toUpperCase() || null, reportedBy: { name: who, discordId: user?.id ?? null, via: "discord" } });
              await reply(`📝 Entered in **${ac.registration}** ${slipSummary(d)}${d.cat === "NOGO" ? `\nRectification <t:${Math.floor(Date.parse(d.repairDue) / 1000)}:R>.` : ""}\nhttps://vamsys-tdz.koeifreak.workers.dev/afl/${ac.registration}`);
            } catch (e) {
              console.log(JSON.stringify({ defectCommandError: String(e) }));
              await reply("Could not record the defect, please try again.").catch(() => {});
            }
          })(),
        );
        return json({ type: 5 }); // "thinking…", answered above
      }
      if (i.type === 2 && i.data) {
        // Must answer within 3 s: use the cached aircraft list only.
        const { rows } = await statusRows(env, false);
        return json({ type: 4, data: commandReply(i.data.name, i.data.options, rows) });
      }
      return json({ type: 4, data: { content: "Unsupported interaction.", flags: 64 } });
    }

    // Open (no login, by TRISTAN's choice): park/unpark and ending maintenance, used by the status-page buttons.
    // POST /aog/park?regs=PK-GFH,GFG,...[&note=planespotters: stored]  and  POST /aog/unpark?regs=...
    const pk = url.pathname.match(/^\/aog\/(park|unpark)$/);
    if (req.method === "POST" && pk) {
      // Registrations from ?regs=… or the body; a JSON body may also carry {regs, note, wasHidden: {"PK-X": true}}.
      const bodyText = url.searchParams.get("regs") ? "" : await req.text();
      let body: { regs?: string[] | string; note?: string; wasHidden?: Record<string, boolean> } = {};
      try {
        body = bodyText.trim().startsWith("{") ? JSON.parse(bodyText) : { regs: bodyText };
      } catch {
        return json({ error: "invalid JSON body" }, 400);
      }
      const rawRegs = url.searchParams.get("regs") ?? (Array.isArray(body.regs) ? body.regs.join(",") : body.regs ?? "");
      const regs = rawRegs.split(/[\s,;]+/).filter(Boolean);
      if (!regs.length) return json({ error: "give registrations as ?regs=PK-AAA,PK-BBB or in the body" }, 400);
      const client = api(env);
      const list = await trackedAircraft(env, client);
      const common = { dryRun: isAogDryRun(env), inMaintenance: (id: number) => inMaintenance(env.TDZ_KV, id) };
      const r =
        pk[1] === "park"
          ? await park(client, env.TDZ_KV, AOG_CONFIG, list, regs, {
              ...common,
              note: url.searchParams.get("note") ?? body.note,
              wasHiddenOverride: body.wasHidden,
            })
          : await unpark(client, env.TDZ_KV, AOG_CONFIG, list, regs, common);
      await rememberAog(env, r.events);
      await notifyDiscord(env, [], r.events);
      const { events: _e, ...summary } = r;
      return json(summary);
    }

    // POST /maintenance/:aircraftId/release: end a check early (staff)
    const rel = url.pathname.match(/^\/maintenance\/(\d+)\/release$/);
    if (req.method === "POST" && rel) {
      const events = await releaseDue(api(env), env.TDZ_KV, MX_CONFIG, { dryRun: isMxDryRun(env), force: [Number(rel[1])], heldElsewhere: heldByAog(env) });
      await rememberMx(env, events);
      await notifyDiscord(env, events, []);
      return json(events);
    }

    // POST /process/:id[?live=1]: (re)score one PIREP. Live only when live=1 is given explicitly.
    const m = url.pathname.match(/^\/process\/(\d+)$/);
    if (req.method === "POST" && m) {
      const client = api(env);
      const pirep = await client.getPirep(Number(m[1]));
      const live = url.searchParams.get("live") === "1";
      const r = await processPirep(client, env.TDZ_KV, pirep, DEFAULT_CONFIG, { dryRun: !live, force: true });
      await remember(env, [r]);
      return json(r);
    }

    if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);

    // GET /recent: the last 100 results (dry-run and live)
    if (req.method === "GET" && url.pathname === "/recent") {
      return json(JSON.parse((await env.TDZ_KV.get("recent")) ?? "[]"));
    }

    // POST /run: run one poll now
    if (req.method === "POST" && url.pathname === "/run") return json(await cycle(env, url.searchParams.get("aog") === "1"));

    // POST /discord/register {botToken}: (re)register the slash commands. The token is used once, not stored.
    if (req.method === "POST" && url.pathname === "/discord/register") {
      const { botToken } = (await req.json()) as { botToken?: string };
      if (!botToken || !env.DISCORD_APP_ID) return json({ error: "botToken and DISCORD_APP_ID required" }, 400);
      const r = await fetch(`https://discord.com/api/v10/applications/${env.DISCORD_APP_ID}/commands`, {
        method: "PUT",
        headers: { Authorization: `Bot ${botToken.replace(/^Bot\s+/i, "").trim()}`, "Content-Type": "application/json" },
        body: JSON.stringify(COMMANDS),
      });
      const out = (await r.json().catch(() => ({}))) as unknown;
      return json({ status: r.status, commands: Array.isArray(out) ? out.map((c: { name: string }) => c.name) : out }, r.ok ? 200 : 502);
    }

    // POST /discord/test: post a test message to the channel webhook
    if (req.method === "POST" && url.pathname === "/discord/test") {
      if (!env.DISCORD_WEBHOOK_URL) return json({ error: "DISCORD_WEBHOOK_URL not set" }, 400);
      const r = await fetch(env.DISCORD_WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          username: "IJV Fleet Status",
          embeds: [{ title: "✅ IJV Fleet Status connected", description: "Aircraft going into or out of maintenance / AOG will be posted here.\nTry `/aog`, `/maintenance`, `/fleet` or `/aircraft`.", color: 0x12b76a }],
          allowed_mentions: { parse: [] },
        }),
      });
      return json({ status: r.status }, r.ok ? 200 : 502);
    }

    // GET /aog/log: last 200 AOG events
    if (req.method === "GET" && url.pathname === "/aog/log") return json(JSON.parse((await env.TDZ_KV.get("aog:log")) ?? "[]"));

    // GET /maintenance/log: last 200 maintenance events
    if (req.method === "GET" && url.pathname === "/maintenance/log") {
      return json(JSON.parse((await env.TDZ_KV.get("mx:log")) ?? "[]"));
    }

    return json({ error: "not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
