# IJV AOG & Maintenance website: report

_Indonesia Journey Virtual · status as of 12 Dec 2026 · owner: TRISTAN (IJV staff)_

## 1. What it is

A public status website that shows, for every IJV aircraft, whether it is **available**, **in maintenance** or **AOG**.
It also takes those aircraft out of service in vAMSYS automatically: grounded aircraft are hidden in **Phoenix** (the
pilot booking site), so pilots can't book them, and they are shown again when they come back. Staff can park, release
or end maintenance from the website with one click.

| Page | URL | Shows |
|---|---|---|
| **AOG** | https://vamsys-tdz.koeifreak.workers.dev/aog | Every aircraft, longest real-world idle first, with status, reason, release time and when the **real** aircraft last flew |
| **Maintenance** | https://vamsys-tdz.koeifreak.workers.dev/maintenance | Every aircraft, with status, reason, release time and hours/cycles to the next A-check |
| JSON (either page) | add `?format=json` | Same data, machine-readable |

**Today:** 159 aircraft listed (historic fleets excluded), 149 tracked by ADS-B; **133 available, 23 parked,
2 incident AOG, 1 in maintenance**.

## 2. Where it sits

There is **no server**. Everything runs on Cloudflare's free plan.

| Piece | Where |
|---|---|
| **Program** | Cloudflare Worker **`vamsys-tdz`** (account Koeifreak@gmail.com → Workers & Pages → vamsys-tdz) |
| **Web address** | `vamsys-tdz.koeifreak.workers.dev` (Cloudflare's free `workers.dev` domain) |
| **Schedule** | Cloudflare Cron Trigger every **5 minutes** (`*/5 * * * *`); the ADS-B check runs every **15 minutes** |
| **Data storage** | Cloudflare **KV** namespace `9fba588f2ae145149a6bba2f7c01c64f` (binding `TDZ_KV`): aircraft list, maintenance and AOG state, event logs |
| **Source code** | GitHub `koeifreak-bit/Catatku`, folder **`tdz/`**, branch `claude/focused-hypatia-7dy6qk` |
| **Settings & secrets** | Cloudflare → Workers → vamsys-tdz → **Settings → Variables and Secrets** |

The same Worker also runs the TDZ/CDA scoring, the Discord bot and the VVIP announcements.

### Where its data comes from

| Source | Used for |
|---|---|
| **vAMSYS Operations API** (client `VAMSYS_CLIENT_ID/SECRET`) | Fleets and aircraft (incl. hex codes), new PIREPs (flight time, landing rate/G, scoring rules), hiding/showing aircraft and writing staff remarks |
| **adsb.lol** (free ADS-B feed, ODbL) | Is the **real** aircraft behind each registration airborne? Looked up by the hex code stored on the aircraft in vAMSYS |

## 3. Statuses and the rules behind them

| Status on the page | Set when | Comes back |
|---|---|---|
| **Available** | Not held by anything | — |
| **Maintenance** | **A-check:** 50 flight hours or 40 cycles → 24 h · **C-check:** 500 FH or 400 cycles → 5 days · **Hard landing:** ≤ −600 fpm or ≥ 2.0 g → 24 h · **Severe:** ≤ −800 fpm or ≥ 2.3 g → 72 h | Automatically when the time is up |
| **AOG** (ADS-B) | The real aircraft hasn't been seen flying for **3 days** (only after the feed has worked 3 days in a row, to rule out outages) | Automatically when the real aircraft is seen flying |
| **AOG (incident)** | A vAMSYS scoring rule **deducted points** for Tailstrike Potential, Wing Strike Potential, Liftoff Pitch Attitude, or "Landing weight is outside MLW tolerance" | Automatically after 72 h (tail/wing strike), 48 h (liftoff pitch) or 24 h (overweight) |
| **Parked (staff)** | A staff member parked it (e.g. parked/stored per planespotters) | When the real aircraft is seen flying again, or a staff member unparks it |
| **Maintenance + AOG** | Held by both | Only when **both** are over |

- Each module writes **one line** in the aircraft's staff remarks in vAMSYS (`[MX-AUTO] …` or `[AOG-AUTO] …`) and removes
  only its own line when it ends.
- An aircraft that staff had **already hidden** stays hidden afterwards.
- **Historic fleets are excluded** (never tracked, never hidden): MD-11, 747-200/-400, CRJ1000, all 737 Classics
  (incl. NAM Air and Sriwijaya), the "Historical" A320-232 and 777-300ER, A300, F28, RJ85, ATR 42-500, ATR 72-500, and the
  737-800 Heritage Flight. The A340-542 (PK-GRD) is included.
- **10 aircraft have no hex code**, so they can't go AOG from ADS-B (maintenance still applies): PK-GPA, GPC, GPD, GPE,
  GPF, GPG, PK-PAP, PK-WNL, PK-WNU, PK-IJ01.

## 4. What staff can do on the website

The buttons need **no login**, by choice, so anyone with the link can use them.

| Page | Button | Effect |
|---|---|---|
| AOG | **Park (AOG)** | Declares the aircraft AOG straight away (optional note); hides it in Phoenix |
| AOG | **Park several aircraft** | Paste registrations (`PK-GFH GFG GTD …`) + a note; does them in batches of 12 |
| AOG | **Unpark** / **Release now** | Ends a staff park or an incident AOG early |
| Maintenance | **End maintenance** | Ends a check early |
| Both | Filter box | Search by registration, type or status |

## 5. Discord tie-in

| Feature | Where |
|---|---|
| Slash commands `/aog`, `/maintenance`, `/fleet`, `/aircraft` | Answered live from the same data (bot "Mas Teknik GMF", app ID 1569925637009973298) |
| Automatic posts when an aircraft goes into or out of maintenance/AOG | Fleet channel (secret `DISCORD_WEBHOOK_URL`); PIREP-triggered groundings name the pilot |

## 6. Settings (Cloudflare → vamsys-tdz → Settings → Variables and Secrets)

| Name | Kind | Meaning |
|---|---|---|
| `MX_DRY_RUN` | variable | `false` = maintenance really hides/shows aircraft (live) · `true` = log only |
| `AOG_DRY_RUN` | variable | `false` = AOG live · `true` = log only |
| `VAMSYS_CLIENT_ID`, `VAMSYS_CLIENT_SECRET` | secret | vAMSYS Operations API client |
| `ADMIN_TOKEN` | secret | Protects the admin routes (`/recent`, `/run`, `/process`, logs) |
| `DISCORD_WEBHOOK_URL` | secret | Fleet-status Discord channel |

`MX_DRY_RUN` / `AOG_DRY_RUN` live in `tdz/wrangler.jsonc`. A deploy replaces dashboard *variables* with the file's
values, while *secrets* survive deploys.

## 7. Changing things

| To change | Where |
|---|---|
| Check intervals, durations, hard-landing limits, historic fleets | `tdz/src/maintenance-config.ts` |
| AOG days, ADS-B rules | `tdz/src/maintenance-config.ts` (`AOG_CONFIG`), `tdz/src/aog.ts` |
| Incident rules and their durations | `tdz/src/auto-aog.ts` |
| Page layout and buttons | `tdz/src/status-page.ts` |
| Routes and schedule wiring | `tdz/src/index.ts` |

Then `cd tdz && npm test` (133 tests) and `npx wrangler deploy`.

**New aircraft, fleets or hex codes** are picked up automatically once a day. To pick them up immediately, clear the KV
key `aog:aircraft:v2` (Cloudflare dashboard → KV → delete key) and open the AOG page.

## 8. Limits and known caveats

- **Cloudflare free plan:** 50 outgoing requests per run (the bot handles at most 4 PIREPs per run, the rest 5 min later)
  and 1,000 KV writes per day (writes are kept to a minimum).
- **ADS-B coverage** has gaps over remote parts of Indonesia: a real aircraft only flying uncovered short hops could be
  marked AOG by mistake. Use **Unpark** or **Release now** if that happens.
- **Feed outages** pause new ADS-B AOGs for 3 days after the feed recovers (the last outage ended 9 Dec 2026, 15:45Z).
- **Open buttons:** anyone with the link can park/unpark. A shared key can be added if that becomes a problem.
- **To do:** add hex codes for the 10 aircraft above; set your own `ADMIN_TOKEN`; rotate the credentials that appeared
  in chat (see `tdz/HANDOFF.md`).
