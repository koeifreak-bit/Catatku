import { expect, it } from "vitest";
import { acarsUnlimitedFuel, checkUnlimitedFuel } from "../src/fuel-check";

const pd = (to: number | string, ld: number | string, unit = "kg") => ({ takeoffs: [{ fuel: String(to), fuel_unit: unit }], landings: [{ fuel: String(ld), fuel_unit: unit + "s" }] });

it("ACARS logging unlimited fuel ON → reject", () => {
  // "Unlimited fuel is ON" = the exact line IJV's ACARS writes (seen on PIREP 4199818, 9 Dec 2026)
  for (const message of ["Unlimited fuel is ON", "Unlimited fuel enabled", "Unlimited Fuel: ON", "UNLIMITED FUEL ACTIVATED", "Unlimited fuel detected", "Unlimited_Fuel = true"]) {
    const v = checkUnlimitedFuel({ log: [{ message: "Engine 1 on" }, { message }] });
    expect(v.unlimited, message).toBe(true);
    expect(v.reason).toBe(`ACARS log: "${message}"`);
  }
});

it("ACARS logging it OFF, or nothing about it → no reject", () => {
  for (const message of ["Unlimited fuel is OFF", "Unlimited fuel disabled", "Unlimited Fuel: OFF", "Unlimited fuel deactivated"]) {
    expect(checkUnlimitedFuel({ log: [{ message }] }).unlimited, message).toBe(false);
  }
  expect(checkUnlimitedFuel({ log: [{ message: "Fuel 7812 kg" }, { message: "Parking brake on" }] }).unlimited).toBe(false);
  expect(checkUnlimitedFuel({}).unlimited).toBe(false);
});

it("unlimited fuel recorded in the flight data", () => {
  expect(acarsUnlimitedFuel({ pirep_data: { unlimited_fuel: true } })).toContain("unlimited_fuel");
  expect(acarsUnlimitedFuel({ pirep_data: { unlimited_fuel: [{ status: "on", time: "x" }] } })).toContain("unlimited_fuel");
  expect(acarsUnlimitedFuel({ pirep_data: { unlimited_fuel: false } })).toBeNull();
  expect(acarsUnlimitedFuel({ pirep_data: { unlimited_fuel: [{ status: "off" }] } })).toBeNull();
});

it("odd fuel numbers alone never reject — only flagged for staff", () => {
  const flat = checkUnlimitedFuel({ flight_length: 5400, fuel_used: 0, pirep_data: pd(7800, 7800) });
  expect(flat).toMatchObject({ unlimited: false, suspicious: true });
  expect(flat.suspicion).toBe("fuel did not decrease: 7800 kg at takeoff, 7800 kg at landing after 90 min airborne");
  expect(checkUnlimitedFuel({ flight_length: 3000, pirep_data: pd(5000, 9000) })).toMatchObject({ unlimited: false, suspicious: true });
  // normal flight (GIA162: 7,812 → 2,854 kg)
  expect(checkUnlimitedFuel({ flight_length: 5100, pirep_data: pd(7812, 2854) })).toMatchObject({ unlimited: false, suspicious: false });
  // with the ACARS line as well → reject
  expect(checkUnlimitedFuel({ flight_length: 5400, pirep_data: pd(7800, 7800), log: [{ message: "Unlimited fuel enabled" }] }).unlimited).toBe(true);
});
