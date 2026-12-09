/**
 * Unlimited-fuel check (TRISTAN, 9 Dec 2026): a PIREP flown with unlimited fuel is rejected automatically.
 * vAMSYS has no "unlimited fuel" flag, so it is inferred from the ACARS fuel data:
 *  - fuel on board barely changes over a real flight (used < 0.5 % of takeoff fuel, flight >= 20 min), or
 *  - there is more fuel at landing than at takeoff (fuel added in flight), or
 *  - the ACARS flight log mentions unlimited fuel.
 * Missing or zero fuel data never triggers a reject.
 */
export interface FuelCheckInput {
  flight_length?: number | null; // seconds airborne
  fuel_used?: number | null; // kg
  pirep_data?: Record<string, unknown> | null;
  log?: unknown;
}

export interface FuelVerdict {
  unlimited: boolean;
  reason: string | null;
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
  const out = (unlimited: boolean, reason: string | null): FuelVerdict => ({ unlimited, reason, takeoffKg, landingKg, usedKg });

  // 1) ACARS log text
  if (Array.isArray(p.log)) {
    const hit = (p.log as { message?: unknown }[]).find((l) => /unlimited\s*fuel/i.test(String(l?.message ?? "")) && !/(off|disabled|false)\b/i.test(String(l?.message ?? "")));
    if (hit) return out(true, `ACARS log: "${String(hit.message).slice(0, 120)}"`);
  }
  if (!takeoffKg || takeoffKg <= 0 || landingKg == null || landingKg <= 0) return out(false, null);
  const long = (p.flight_length ?? 0) >= FUEL_RULES.minFlightSec;

  // 2) more fuel at landing than at takeoff
  const tol = Math.max(FUEL_RULES.refuelToleranceKg, takeoffKg * FUEL_RULES.refuelToleranceFraction);
  if (landingKg > takeoffKg + tol) {
    return out(true, `fuel increased in flight: ${Math.round(takeoffKg)} kg at takeoff → ${Math.round(landingKg)} kg at landing`);
  }
  // 3) fuel did not go down over a real flight
  const burned = takeoffKg - landingKg;
  if (long && burned < takeoffKg * FUEL_RULES.maxUsedFraction) {
    const mins = Math.round((p.flight_length ?? 0) / 60);
    return out(true, `fuel did not decrease: ${Math.round(takeoffKg)} kg at takeoff, ${Math.round(landingKg)} kg at landing after ${mins} min airborne`);
  }
  return out(false, null);
}
