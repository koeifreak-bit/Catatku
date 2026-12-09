/**
 * VVIP movements (TRISTAN, 9 Dec 2026): IJV flights with callsign GIA1–GIA9 are announced in their own Discord
 * channel — once when the flight appears on the vAMSYS live flight map, once when it is airborne, and once when the
 * PIREP is filed (arrival). Nothing is posted for any other callsign.
 */
import type { Store } from "./process";

/** GIA1 … GIA9 (also "GIA 1", "gia01"); not GIA10+. */
export const isVvipCallsign = (cs: string | null | undefined) => !!cs && /^GIA\s*0*[1-9]$/i.test(cs.trim());

export interface LiveFlight {
  bookingId: number;
  phase: number;
  pilot?: { username?: string; rank?: { name?: string; abbreviation?: string } };
  booking?: { callsign?: string; flightNumber?: string; network?: string | null; passengers?: number };
  aircraft?: { name?: string; type?: string; code?: string; registration?: string; image?: string | null };
  departureAirport?: { name?: string; icao?: string; iata?: string };
  arrivalAirport?: { name?: string; icao?: string; iata?: string };
  progress?: { eta?: string | null; estimatedArrivalTime?: string | null; altitude?: number; groundSpeed?: number; distanceRemaining?: number; timeRemaining?: string | null };
}

/** vAMSYS phase numbers (seen in position reports). */
export const PHASES: Record<number, string> = {
  0: "Boarding", 1: "Pushback", 2: "Taxi out", 3: "Takeoff", 4: "Climb", 5: "Cruise", 6: "Descent",
  7: "Approach", 8: "Final", 9: "Landed", 10: "Taxi in", 11: "Arrived", 12: "Arrived",
};
const AIRBORNE = (p: number) => p >= 3 && p <= 8;

const GOLD = 0xc9a227;
const apt = (a?: { icao?: string; name?: string }) => (a?.icao ? `${a.icao}${a.name ? ` (${a.name})` : ""}` : "?");

export type VvipStage = "active" | "airborne" | "arrived";

export interface VvipPost {
  stage: VvipStage;
  callsign: string;
  embed: Record<string, unknown>;
}

function base(f: LiveFlight, title: string, description: string) {
  const ac = f.aircraft ?? {};
  return {
    title,
    description,
    color: GOLD,
    fields: [
      { name: "Callsign", value: `${f.booking?.callsign ?? "?"}${f.booking?.flightNumber ? ` · ${f.booking.flightNumber}` : ""}`, inline: true },
      { name: "Aircraft", value: `${ac.registration ?? "?"}${ac.type ? ` · ${ac.type}` : ""}`, inline: true },
      { name: "Pilot", value: `${f.pilot?.username ?? "?"}${f.pilot?.rank?.name ? ` · ${f.pilot.rank.name}` : ""}`, inline: true },
      { name: "Route", value: `${apt(f.departureAirport)} → ${apt(f.arrivalAirport)}` },
      ...(f.booking?.network ? [{ name: "Network", value: f.booking.network, inline: true }] : []),
    ],
    ...(ac.image ? { thumbnail: { url: ac.image } } : {}),
    footer: { text: "IJV VVIP movement · Indonesia Journey Virtual" },
  };
}

/**
 * Compare the live flight map with what was already announced; returns posts to send.
 * State per booking in KV (`vvip:b:<bookingId>`) so each stage is posted once.
 */
export async function checkLive(store: Store, flights: LiveFlight[]): Promise<VvipPost[]> {
  const posts: VvipPost[] = [];
  for (const f of flights) {
    const cs = f.booking?.callsign;
    if (!isVvipCallsign(cs)) continue;
    const key = `vvip:b:${f.bookingId}`;
    const done = new Set(((await store.get(key)) ?? "").split(",").filter(Boolean));
    const add: VvipStage[] = [];
    if (!done.has("active")) add.push("active");
    if (AIRBORNE(f.phase) && !done.has("airborne")) add.push("airborne");
    if (!add.length) continue;
    for (const stage of add) {
      const phase = PHASES[f.phase] ?? `phase ${f.phase}`;
      const eta = f.progress?.estimatedArrivalTime ?? f.progress?.eta;
      const etaTxt = eta && !Number.isNaN(Date.parse(eta)) ? ` · ETA <t:${Math.floor(Date.parse(eta) / 1000)}:t>` : "";
      posts.push({
        stage,
        callsign: cs!,
        embed:
          stage === "active"
            ? base(f, `🇮🇩 VVIP movement · ${cs}`, `A VVIP flight is now active. Status: **${phase}**.`)
            : base(f, `🛫 VVIP airborne · ${cs}`, `**${phase}**${f.progress?.altitude ? ` · ${Math.round(f.progress.altitude).toLocaleString("en-US")} ft` : ""}${etaTxt}`),
      });
      done.add(stage);
    }
    await store.put(key, [...done].join(","), { expirationTtl: 60 * 60 * 24 * 3 });
  }
  return posts;
}

export interface ArrivalInfo {
  callsign: string;
  pirepId: number;
  registration?: string | null;
  pilot?: string | null;
  dep?: string | null;
  arr?: string | null;
  landingRate?: number | null;
  tdzM?: number | null;
  runway?: string | null;
  flightLength?: number | null;
}

export function arrivalPost(a: ArrivalInfo): VvipPost {
  const fields = [
    { name: "Callsign", value: a.callsign, inline: true },
    ...(a.registration ? [{ name: "Aircraft", value: a.registration, inline: true }] : []),
    ...(a.pilot ? [{ name: "Pilot", value: a.pilot, inline: true }] : []),
    ...(a.dep || a.arr ? [{ name: "Route", value: `${a.dep ?? "?"} → ${a.arr ?? "?"}` }] : []),
    ...(a.landingRate != null ? [{ name: "Landing rate", value: `${a.landingRate} fpm`, inline: true }] : []),
    ...(a.tdzM != null ? [{ name: "Touchdown", value: `${Math.round(a.tdzM)} m${a.runway ? ` on ${a.runway}` : ""}`, inline: true }] : []),
    ...(a.flightLength ? [{ name: "Flight time", value: `${Math.floor(a.flightLength / 3600)}h ${String(Math.round((a.flightLength % 3600) / 60)).padStart(2, "0")}m`, inline: true }] : []),
  ];
  return {
    stage: "arrived",
    callsign: a.callsign,
    embed: { title: `🛬 VVIP arrival · ${a.callsign}`, description: `PIREP ${a.pirepId} filed.`, color: GOLD, fields, footer: { text: "IJV VVIP movement · Indonesia Journey Virtual" } },
  };
}

export async function postVvip(url: string | undefined, posts: VvipPost[], fetchFn: typeof fetch = (i, init) => fetch(i, init)) {
  if (!url || !posts.length) return;
  for (let i = 0; i < posts.length; i += 10) {
    await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "IJV VVIP Movements", embeds: posts.slice(i, i + 10).map((p) => p.embed), allowed_mentions: { parse: [] } }),
    });
  }
}
