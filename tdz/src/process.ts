import type { TdzConfig } from "./config";
import { scoreTouchdown, type Score } from "./score";
import { analyzeCda, CDA_CONFIG, describeCda, type CdaResult } from "./cda";
import { checkUnlimitedFuel, type FuelVerdict } from "./fuel-check";
import type { PirepPilot, PirepSummary, PointEntry, VamsysPort } from "./vamsys";

/** Subset of Workers KV we use (easy to fake in tests). */
export interface Store {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export interface Options {
  dryRun: boolean;
  /** Re-score even if this PIREP was already handled in this mode. */
  force?: boolean;
}

export type Outcome = "scored" | "skipped" | "error";

export interface Result {
  pirepId: number;
  callsign: string | null;
  outcome: Outcome;
  reason?: string;
  dryRun: boolean;
  runway?: string | null;
  score?: Score;
  cda?: CdaResult | null;
  /** vAMSYS scoring entries of the PIREP (pirep_data.scores), for the auto-AOG rules. */
  scores?: { name: string; points: number }[];
  /** Who flew it (for the Discord posts). */
  pilot?: PirepPilot | null;
  /** Unlimited-fuel check on the PIREP's fuel data. */
  fuel?: FuelVerdict;
  bonusEntries?: PointEntry[];
  rejected?: boolean;
  comment?: string;
  at: string;
}

const SKIP_STATUSES = new Set(["rejected", "invalidated", "invalid"]);
const RESULT_TTL = 60 * 60 * 24 * 60; // 60 days
/** A PIREP that keeps failing (API errors) is retried on this many cycles, then given up on. */
export const MAX_ATTEMPTS = 3;
export const NO_TD = "no touchdown data";
/** PIREPs without touchdown data yet are re-checked every cycle for this many cycles (12 × 5 min = 1 h). */
export const MAX_TD_WAIT_CYCLES = 12;

interface Waiting { id: number; tries: number }

const doneKey = (id: number, dryRun: boolean) => `done:${dryRun ? "dry" : "live"}:${id}`;

const fmt = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Existing bonus entries (event, rank, activity...) minus our own (TDZ, CDA), which get re-added. */
function existingBonusEntries(pirepData: Record<string, unknown> | null, prefixes: string[]) {
  const raw = pirepData?.["bonus_scores"];
  const all = (Array.isArray(raw) ? raw : []).filter(
    (e): e is PointEntry => typeof e === "object" && e !== null && typeof (e as PointEntry).name === "string",
  );
  const others = all
    .filter((e) => !prefixes.some((p) => e.name.startsWith(p)))
    .map(({ name, points, type, id }) => ({ name, points: Number(points), ...(type ? { type } : {}), ...(id ? { id } : {}) }));
  const had = (p: string) => all.some((e) => e.name.startsWith(p));
  return { others, had };
}

export async function processPirep(
  api: VamsysPort,
  store: Store,
  pirep: PirepSummary,
  cfg: TdzConfig,
  opts: Options,
): Promise<Result> {
  const base = { pirepId: pirep.id, callsign: pirep.callsign, dryRun: opts.dryRun, at: new Date().toISOString() };
  const finish = async (r: Result) => {
    await store.put(`result:${pirep.id}`, JSON.stringify(r), { expirationTtl: RESULT_TTL });
    // "no touchdown data" is not final: vAMSYS may attach the touchdowns shortly after the PIREP is filed.
    if (r.outcome !== "error" && r.reason !== NO_TD) await store.put(doneKey(pirep.id, opts.dryRun), "1", { expirationTtl: RESULT_TTL });
    return r;
  };

  if (!opts.force && (await store.get(doneKey(pirep.id, opts.dryRun)))) {
    return { ...base, outcome: "skipped", reason: "already processed" };
  }
  if (SKIP_STATUSES.has(pirep.status)) return finish({ ...base, outcome: "skipped", reason: `status ${pirep.status}` });
  if (pirep.type === "claim") return finish({ ...base, outcome: "skipped", reason: "claim" });

  try {
    const touchdowns = await api.getTouchdowns(pirep.id);
    // The final touchdown is the landing that counts (earlier ones are bounces / go-arounds).
    const td = [...touchdowns].reverse().find((t) => t.distance_from_start_ft != null);
    if (!td) return finish({ ...base, outcome: "skipped", reason: NO_TD });

    // vAMSYS `lda` is the runway REMAINING after touchdown, so the runway length is distance + lda.
    const dist = td.distance_from_start_ft!;
    const runwayFt = td.lda != null ? dist + td.lda : null;
    const score = scoreTouchdown(dist, runwayFt, cfg);
    const distM = Math.round(score.distM);
    const runway = td.runway;

    const detail = await api.getPirep(pirep.id);
    const scores = Array.isArray(detail.pirep_data?.["scores"]) ? (detail.pirep_data!["scores"] as { name: string; points: number }[]) : [];
    const { others: entries, had } = existingBonusEntries(detail.pirep_data, [cfg.entryPrefix, CDA_CONFIG.entryPrefix]);
    // vAMSYS rejects an empty bonus list (422), so when a re-score has to replace our old entry
    // with a 0-point result we write a 0-point entry instead of removing it.
    const writeTdz = score.points !== 0 || had(cfg.entryPrefix);
    if (writeTdz) {
      entries.push({ name: `${cfg.entryPrefix} ${score.label} (${distM} m, ${runway ?? "rwy ?"})`, points: score.points });
    }

    // Continuous descent (CDA): a failure here never blocks the TDZ score.
    let cda: CdaResult | null = null;
    try {
      cda = analyzeCda(await api.getPositionReports(pirep.id), CDA_CONFIG);
    } catch {
      cda = null;
    }
    const cdaPoints = cda?.continuous ? CDA_CONFIG.points : 0;
    const writeCda = cdaPoints !== 0 || had(CDA_CONFIG.entryPrefix);
    if (writeCda) {
      entries.push({
        name: `${CDA_CONFIG.entryPrefix} ${cda?.continuous ? CDA_CONFIG.label : "Descent with level-offs"}`,
        points: cdaPoints,
      });
    }
    const writeBonus = writeTdz || writeCda;

    const comment =
      `**Touchdown zone:** ${distM} m from the start of ${runway ?? "the runway"} ` +
      `(TDZ markings end at ${Math.round(score.tdzEndM)} m) → ${score.label}, ${fmt(score.points)} pts.` +
      (score.action === "reject" ? " Landed beyond the touchdown zone: PIREP rejected." : "") +
      (score.label === cfg.beyond.label && score.action === "none"
        ? ` Landed beyond the touchdown zone; runway under ${cfg.noRejectBelowRunwayM} m, so the PIREP is not rejected.`
        : "") +
      (score.action === "review" ? " Touchdown before the threshold, flagged for staff review." : "") +
      (cda ? `\n\n${describeCda(cda, CDA_CONFIG)}` : "");

    const willReject = score.action === "reject" && pirep.status !== "rejected";

    if (!opts.dryRun) {
      // Write when we add an entry, or when a re-score must remove our old one.
      if (writeBonus) await api.putBonusPoints(pirep.id, entries);
      await api.addComment(pirep.id, comment);
      if (willReject) await api.reject(pirep.id);
    }

    const fuel = checkUnlimitedFuel({ flight_length: detail.flight_length ?? pirep.flight_length, fuel_used: detail.fuel_used, pirep_data: detail.pirep_data, log: detail.log });
    const pilot = detail.pilot ? { id: detail.pilot.id, username: detail.pilot.username, name: detail.pilot.name, discord_id: detail.pilot.discord_id } : null;
    return finish({ ...base, outcome: "scored", runway, score, cda, scores, pilot, fuel, bonusEntries: entries, rejected: willReject, comment });
  } catch (err) {
    return finish({ ...base, outcome: "error", reason: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * One poll: process every PIREP newer than the last one seen, oldest first.
 * The very first run only records the newest id (no backfill of history).
 * On an API error the cycle stops without moving past that PIREP, so it is retried next cycle
 * (up to MAX_ATTEMPTS times, then it is skipped so one broken PIREP can't block the queue).
 */
export async function runCycle(
  api: VamsysPort,
  store: Store,
  cfg: TdzConfig,
  opts: Options,
  maxPerRun = 100,
  maxScan = 1000,
  /** Called once per new PIREP, when the poller moves past it (used by the maintenance module). */
  onAdvance?: (p: PirepSummary, r: Result) => Promise<void>,
): Promise<Result[]> {
  const lastSeen = Number((await store.get("lastSeenId")) ?? 0);

  const fresh: PirepSummary[] = []; // newest first
  let cursor: string | undefined;
  outer: do {
    const page = await api.listPireps(50, cursor);
    if (!lastSeen) {
      const newest = page.data[0];
      if (newest) await store.put("lastSeenId", String(newest.id));
      return [];
    }
    for (const p of page.data) {
      if (p.id <= lastSeen || fresh.length >= maxScan) break outer;
      fresh.push(p);
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  const batch = fresh.reverse().slice(0, maxPerRun); // oldest first; the rest waits for the next cycle
  const results: Result[] = [];

  // 1) Re-check PIREPs that had no touchdown data yet.
  const waiting = JSON.parse((await store.get("waitingForTouchdown")) ?? "[]") as Waiting[];
  const stillWaiting: Waiting[] = [];
  // At most 2 re-checks per run (request budget); the rest wait their turn without using up a try.
  for (const w of waiting.slice(2)) stillWaiting.push(w);
  for (const w of waiting.slice(0, 2)) {
    try {
      const pirep = await api.getPirep(w.id);
      const r = await processPirep(api, store, pirep, cfg, opts);
      if (r.reason === NO_TD && w.tries + 1 < MAX_TD_WAIT_CYCLES) stillWaiting.push({ id: w.id, tries: w.tries + 1 });
      else results.push(r);
    } catch {
      if (w.tries + 1 < MAX_TD_WAIT_CYCLES) stillWaiting.push({ id: w.id, tries: w.tries + 1 });
    }
  }

  for (const p of batch) {
    const r = await processPirep(api, store, p, cfg, opts);
    results.push(r);
    if (r.outcome === "error") {
      const attempts = Number((await store.get(`attempts:${p.id}`)) ?? 0) + 1;
      await store.put(`attempts:${p.id}`, String(attempts), { expirationTtl: 60 * 60 * 24 * 7 });
      if (attempts < MAX_ATTEMPTS) break; // retry this PIREP next cycle
    }
    if (r.reason === NO_TD) stillWaiting.push({ id: p.id, tries: 0 });
    if (onAdvance) {
      try {
        await onAdvance(p, r);
      } catch (e) {
        console.log(JSON.stringify({ onAdvanceError: String(e), pirepId: p.id }));
      }
    }
    await store.put("lastSeenId", String(p.id));
  }
  // Only write when it changed (KV free tier: 1,000 writes/day).
  if (JSON.stringify(stillWaiting) !== JSON.stringify(waiting)) await store.put("waitingForTouchdown", JSON.stringify(stillWaiting));
  return results;
}
