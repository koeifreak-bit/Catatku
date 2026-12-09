import { describe, expect, it } from "vitest";
import { arrivalPost, checkLive, isVvipCallsign, postVvip, type LiveFlight } from "../src/vvip";
import type { Store } from "../src/process";

class MemStore implements Store {
  m = new Map<string, string>();
  async get(k: string) { return this.m.get(k) ?? null; }
  async put(k: string, v: string) { this.m.set(k, v); }
}
const flight = (o: Partial<LiveFlight> & { cs: string; phase: number }): LiveFlight => ({
  bookingId: 900,
  pilot: { username: "IJV0002", rank: { name: "Captain" } },
  booking: { callsign: o.cs, flightNumber: "GA1", network: "VATSIM" },
  aircraft: { registration: "PK-GRD", type: "Airbus A340-542", image: "https://example.com/grd.jpg" },
  departureAirport: { icao: "WIII", name: "Soekarno-Hatta" }, arrivalAirport: { icao: "WADD", name: "Ngurah Rai" },
  progress: { altitude: 35000, estimatedArrivalTime: "2026-12-10T05:00:00Z" },
  ...o,
});

it("only GIA1–GIA9 are VVIP", () => {
  for (const cs of ["GIA1", "GIA9", "gia2", "GIA 1", "GIA01"]) expect(isVvipCallsign(cs)).toBe(true);
  for (const cs of ["GIA10", "GIA162", "GIA0", "CTV1", "IJV1", "", null, undefined]) expect(isVvipCallsign(cs)).toBe(false);
});

describe("live flight map", () => {
  it("posts 'active' once, then 'airborne' once, and ignores other callsigns", async () => {
    const s = new MemStore();
    expect((await checkLive(s, [flight({ cs: "GIA1", phase: 0 }), flight({ cs: "GIA162", phase: 5, bookingId: 1 })])).map((p) => p.stage)).toEqual(["active"]);
    expect(await checkLive(s, [flight({ cs: "GIA1", phase: 2 })])).toEqual([]); // still on the ground: nothing new
    const air = await checkLive(s, [flight({ cs: "GIA1", phase: 5 })]);
    expect(air.map((p) => p.stage)).toEqual(["airborne"]);
    expect(air[0]!.embed).toMatchObject({ title: "🛫 VVIP airborne · GIA1", thumbnail: { url: "https://example.com/grd.jpg" } });
    expect(String((air[0]!.embed as { description: string }).description)).toContain("35,000 ft");
    expect(await checkLive(s, [flight({ cs: "GIA1", phase: 6 })])).toEqual([]); // never twice
  });

  it("a flight first seen already airborne gets both posts in one go", async () => {
    const p = await checkLive(new MemStore(), [flight({ cs: "GIA2", phase: 5 })]);
    expect(p.map((x) => x.stage)).toEqual(["active", "airborne"]);
    const fields = (p[0]!.embed as { fields: { name: string; value: string }[] }).fields;
    expect(fields.find((f) => f.name === "Route")!.value).toBe("WIII (Soekarno-Hatta) → WADD (Ngurah Rai)");
    expect(fields.find((f) => f.name === "Aircraft")!.value).toBe("PK-GRD · Airbus A340-542");
  });
});

it("arrival post from the PIREP, and webhook batching without pings", async () => {
  const a = arrivalPost({ callsign: "GIA1", pirepId: 4200001, registration: "PK-GRD", pilot: "IJV0002 Tristan", landingRate: -142, tdzM: 351, runway: "RW09", flightLength: 6300 });
  const f = (a.embed as { fields: { name: string; value: string }[] }).fields;
  expect(a.embed).toMatchObject({ title: "🛬 VVIP arrival · GIA1" });
  expect(f.map((x) => `${x.name}: ${x.value}`)).toEqual(["Callsign: GIA1", "Aircraft: PK-GRD", "Pilot: IJV0002 Tristan", "Landing rate: -142 fpm", "Touchdown: 351 m on RW09", "Flight time: 1h 45m"]);
  const sent: { allowed_mentions: unknown; embeds: unknown[] }[] = [];
  await postVvip("https://discord.example/wh", Array(12).fill(a), async (_u, init) => { sent.push(JSON.parse(String(init!.body))); return new Response(null, { status: 204 }); });
  expect(sent.map((x) => x.embeds.length)).toEqual([10, 2]);
  expect(sent[0]!.allowed_mentions).toEqual({ parse: [] });
  await postVvip(undefined, [a], async () => { throw new Error("must not post"); });
});
