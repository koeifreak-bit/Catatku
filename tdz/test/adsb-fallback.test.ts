import { expect, it, vi } from "vitest";
import { AdsbLol } from "../src/aog";

it("falls back to adsb.fi when adsb.lol is rate limited, and marks the answer degraded", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 });
  const calls: string[] = [];
  const fetchFn = (async (u: string) => {
    calls.push(new URL(u).host);
    if (u.includes("adsb.lol")) return new Response("", { status: 429 });
    return new Response(JSON.stringify({ ac: [{ hex: "8a023e", alt_baro: 30000, gs: 450 }] }));
  }) as unknown as typeof fetch;
  const feed = new AdsbLol(fetchFn);
  const r = await feed.lookup(["8a023e"]);
  expect(r).toHaveLength(1);
  expect(feed.degraded).toBe(true);
  expect(calls).toEqual(["api.adsb.lol", "api.adsb.lol", "opendata.adsb.fi"]);
  vi.useRealTimers();
});
