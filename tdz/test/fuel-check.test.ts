import { expect, it } from "vitest";
import { checkUnlimitedFuel } from "../src/fuel-check";

const pd = (to: number | string, ld: number | string, unit = "kg") => ({ takeoffs: [{ fuel: String(to), fuel_unit: unit }], landings: [{ fuel: String(ld), fuel_unit: unit + "s" }] });

it("normal flights pass (real IJV example GIA162: 7,812 kg → 2,854 kg in ~1.4 h)", () => {
  expect(checkUnlimitedFuel({ flight_length: 5100, fuel_used: 4958, pirep_data: pd(7812, 2854) }).unlimited).toBe(false);
  // C172: small numbers but a real burn
  expect(checkUnlimitedFuel({ flight_length: 3600, pirep_data: pd(110, 85) }).unlimited).toBe(false);
});

it("fuel that does not go down over a real flight is unlimited fuel", () => {
  const v = checkUnlimitedFuel({ flight_length: 5400, fuel_used: 0, pirep_data: pd(7800, 7800) });
  expect(v).toMatchObject({ unlimited: true });
  expect(v.reason).toBe("fuel did not decrease: 7800 kg at takeoff, 7800 kg at landing after 90 min airborne");
  expect(checkUnlimitedFuel({ flight_length: 5400, pirep_data: pd(7800, 7790) }).unlimited).toBe(true); // 10 kg in 1.5 h
});

it("more fuel at landing than at takeoff is flagged", () => {
  const v = checkUnlimitedFuel({ flight_length: 3000, pirep_data: pd(5000, 9000) });
  expect(v.unlimited).toBe(true);
  expect(v.reason).toContain("fuel increased in flight");
  // +15 kg is within the refuel tolerance, but 50 min with no burn at all is still unlimited fuel
  expect(checkUnlimitedFuel({ flight_length: 3000, pirep_data: pd(5000, 5015) }).reason).toContain("did not decrease");
});

it("short hops and missing / zero data never trigger", () => {
  expect(checkUnlimitedFuel({ flight_length: 600, pirep_data: pd(3000, 3000) }).unlimited).toBe(false); // 10 min
  expect(checkUnlimitedFuel({ flight_length: 5000, pirep_data: pd(0, 0) }).unlimited).toBe(false);
  expect(checkUnlimitedFuel({ flight_length: 5000, pirep_data: {} }).unlimited).toBe(false);
  expect(checkUnlimitedFuel({ flight_length: 5000, pirep_data: null }).unlimited).toBe(false);
});

it("pounds are converted", () => {
  expect(checkUnlimitedFuel({ flight_length: 5000, pirep_data: pd(20000, 12000, "lb") }).unlimited).toBe(false);
  expect(checkUnlimitedFuel({ flight_length: 5000, pirep_data: pd(20000, 20000, "lb") }).unlimited).toBe(true);
});

it("ACARS log line mentioning unlimited fuel (but not 'off')", () => {
  expect(checkUnlimitedFuel({ log: [{ message: "Unlimited fuel enabled" }] }).unlimited).toBe(true);
  expect(checkUnlimitedFuel({ log: [{ message: "Unlimited fuel: off" }] }).unlimited).toBe(false);
});
