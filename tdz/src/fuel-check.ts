/**
 * Unlimited-fuel check (TRISTAN, 9 Dec 2026): a PIREP is rejected automatically when the simulator's unlimited-fuel
 * setting was ON and ACARS logged it — i.e. the ACARS flight log (or flight data) records unlimited fuel as on/enabled.
 * Fuel figures that merely look odd (no burn, fuel going up) are only flagged for staff, never rejected on their own.
 */
export interface FuelCheckInput {
  flight_length?: number | null; // seconds airborne
  fuel_used?: number | null; // kg
  pirep_data?: Record<string, unknown> | null;
  log?: unknown;
}

export interface FuelVerdict {
  /** ACARS recorded unlimited fuel ON → reject. */
  unlimited: boolean;
  reason: string | null;
  /** Fuel numbers look odd (no reject on their own; for staff review). */
  suspicious: boolean;
  suspicion: string | null;
  takeoffKg: number | null;
  landingKg: number | null;
  usedKg: number | null;
}

export const FUEL_RULES = { minFlightSec: 20 * 60, maxUsedFraction: 0.005, refuelToleranceKg: 20, refuelToleranceFraction: 0.005 };

const num = (v: unknown) => {
  const n = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};
const toKg = (v: number | null, unit: unknown) => (v == null ? null : /lb/i.test(String(unit ?? "")) ? v * 0.45359237 : v);

function firstFuel(arr: unknown, which: "first" | "last"): number | null {
  if (!Array.isArray(arr) || !arr.length) return null;
  const e = (which === "first" ? arr[0] : arr[arr.length - 1]) as Record<string, unknown>;
  return toKg(num(e?.["fuel"]), e?.["fuel_unit"]);
}

export function checkUnlimitedFuel(p: FuelCheckInput): FuelVerdict {
  const pd = p.pirep_data ?? {};
  const takeoffKg = firstFuel(pd["takeoffs"], "first");
  const landingKg = firstFuel(pd["landings"], "last");
  const usedKg = num(p.fuel_used);
  let suspicious = false;
  let suspicion: string | null = null;
  const out = (unlimited: boolean, reason: string | null): FuelVerdict => ({ unlimited, reason, suspicious, suspicion, takeoffKg, landingKg, usedKg });

  // Fuel figures: suspicion only.
  if (takeoffKg && takeoffKg > 0 && landingKg != null && landingKg > 0) {
    const tol = Math.max(FUEL_RULES.refuelToleranceKg, takeoffKg * FUEL_RULES.refuelToleranceFraction);
    if (landingKg > takeoffKg + tol) {
      suspicious = true;
      suspicion = `fuel increased in flight: ${Math.round(takeoffKg)} kg at takeoff → ${Math.round(landingKg)} kg at landing`;
    } else if ((p.flight_length ?? 0) >= FUEL_RULES.minFlightSec && takeoffKg - landingKg < takeoffKg * FUEL_RULES.maxUsedFraction) {
      suspicious = true;
      suspicion = `fuel did not decrease: ${Math.round(takeoffKg)} kg at takeoff, ${Math.round(landingKg)} kg at landing after ${Math.round((p.flight_length ?? 0) / 60)} min airborne`;
    }
  }

  // Reject only when ACARS recorded the unlimited-fuel setting as ON.
  const hit = acarsUnlimitedFuel(p);
  if (hit) return out(true, hit);
  return out(false, null);
}

const ON = /\b(on|enabled?|activated?|true|yes|1)\b/i;
const OFF = /\b(off|disabled?|deactivated?|false|no|0)\b/i;
const UNL = /unlimited\s*[-_]?\s*fuel/i;

/** Text of the ACARS evidence that unlimited fuel was ON, or null. */
export function acarsUnlimitedFuel(p: FuelCheckInput): string | null {
  // Flight log lines, e.g. "Unlimited fuel is ON" (IJV's ACARS wording) / "Unlimited fuel enabled". A line that only says it was turned
  // off doesn't count; a line that just mentions unlimited fuel without on/off is treated as ON.
  if (Array.isArray(p.log)) {
    for (const l of p.log as { message?: unknown }[]) {
      const m = String(l?.message ?? "");
      if (!UNL.test(m)) continue;
      const rest = m.replace(UNL, " ");
      if (OFF.test(rest) && !ON.test(rest)) continue;
      return `ACARS log: "${m.slice(0, 120)}"`;
    }
  }
  // Flight data keys such as pirep_data.unlimited_fuel = true / [{status:"on"}]
  for (const [k, v] of Object.entries(p.pirep_data ?? {})) {
    if (!UNL.test(k.replace(/_/g, " "))) continue;
    const vals = Array.isArray(v) ? v : [v];
    for (const x of vals) {
      const t = typeof x === "object" && x ? JSON.stringify(x) : String(x);
      if (x === true || (ON.test(t) && !OFF.test(t.replace(ON, "")))) return `ACARS flight data: ${k} = ${t.slice(0, 80)}`;
    }
  }
  return null;
}
