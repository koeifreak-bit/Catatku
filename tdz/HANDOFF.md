# Handoff: IJV vAMSYS automation (`vamsys-tdz`)

_Last updated 30 Nov 2026. Owner: TRISTAN (IJV staff)._

## What it is

One **Cloudflare Worker** (free plan) that automates scoring and fleet status for Indonesia Journey Virtual on vAMSYS.
It runs every 5 minutes, reads new PIREPs through the vAMSYS Operations API, and writes results back into vAMSYS
(bonus entries, comments, rejects, aircraft hidden/shown). There is no server to maintain.

| | |
|---|---|
| Live URL | https://vamsys-tdz.koeifreak.workers.dev |
| Code | GitHub `koeifreak-bit/Catatku`, folder `tdz/`, branch `claude/focused-hypatia-7dy6qk` (not merged, no PR) |
| Cloudflare | account of Koeifreak@gmail.com → Workers → `vamsys-tdz`; KV namespace `9fba588f2ae145149a6bba2f7c01c64f` |
| vAMSYS | Operations API client **1355** (all scopes) |
| Tests | `cd tdz && npm test` (123 passing) · `npm run typecheck` |
| Deploy | `cd tdz && npx wrangler deploy` (needs a Cloudflare API token) |

Status on 30 Nov 2026: all features live; 160 aircraft listed, 150 tracked by ADS-B; 129 available, 25 parked, 4 incident
AOG, 2 in maintenance.

## Features (all live)

### 1. Touchdown zone (TDZ) score: `src/score.ts`, `src/config.ts`
Distance = vAMSYS `distance_from_start_ft`. Runway length = distance + `lda` (vAMSYS `lda` is the runway *remaining*).

| Touchdown | Points |
|---|---|
| 0–280 m | 0 |
| 280–460 m (aiming point) | +100 |
| 460–600 m | +15 |
| 600 m – end of last TDZ marking | 0 |
| Past the last marking | −200, and **rejected** if runway ≥ 2500 m |

The last marking follows ICAO Annex 14 pairs by runway length (922.5 m on runways of 2400 m or more). The bot writes a
`TDZ:` bonus entry and a PIREP comment. PIREPs whose touchdown data isn't attached yet are retried for 1 h.

### 2. Continuous descent (CDA/CDO) bonus: `src/cda.ts`
From top of descent down to 2,000 ft above the field, no level segment (±100 ft) longer than 60 s → **+10**
(it was +50 until 18 Nov; earlier PIREPs keep +50). Uses vAMSYS position reports.

### 3. Maintenance: `src/maintenance.ts`, `src/maintenance-config.ts`
Per registration; hides the aircraft in Phoenix and shows it again automatically when the check ends.

| Trigger | Hidden for |
|---|---|
| A-check: 50 FH or 40 cycles | 24 h |
| C-check: 500 FH or 400 cycles | 5 days |
| Hard landing: ≤ −600 fpm or ≥ 2.0 g | 24 h |
| Severe: ≤ −800 fpm or ≥ 2.3 g | 72 h |

### 4. AOG: `src/aog.ts`, `src/auto-aog.ts`
- **Real-world ADS-B (adsb.lol)**, checked every 15 min by the hex code stored in vAMSYS. If the real aircraft hasn't
  flown for 3 days → AOG; it is released when the real aircraft flies again. Feed outages don't trigger AOG.
- **Incident (auto AOG)**: when a vAMSYS scoring rule *deducts* points for Tailstrike Potential, Wing Strike Potential,
  Liftoff Pitch Attitude, or "Landing weight is outside MLW tolerance". Auto-released after tail/wing strike 72 h,
  liftoff pitch 48 h, overweight 24 h.
- **Parked by staff** (e.g. per planespotters): released automatically when the real aircraft is seen flying.

Maintenance and AOG are coordinated: an aircraft held by both comes back only when both are over. Each module adds and
removes only its own `[MX-AUTO]` / `[AOG-AUTO]` line in the aircraft's internal remarks.
Staff-hidden aircraft stay hidden.

**Historic fleets excluded** from maintenance and AOG: MD-11, 747-200/-400, CRJ1000, all 737 Classics, the "Historical"
A320-232 and 777-300ER, A300, F28, RJ85, ATR 42-500, ATR 72-500, 737-800 Heritage Flight (`excludedFleetIds` in `maintenance-config.ts`).

### 5. Web pages (public, no login)
- `/aog` and `/maintenance`: every aircraft with status, reason, release time, next A-check and the real aircraft's
  last flight.
- Buttons: **Park (AOG)**, **Unpark / Release now**, **End maintenance**, plus bulk park.
- Anyone with the link can use the buttons (TRISTAN's choice). Add `?format=json` for raw data.

### 6. Discord bot: `src/discord.ts`
- **Slash commands:** `/aog`, `/maintenance`, `/fleet`, `/aircraft registration:<reg>`, served at
  `/discord/interactions` (Ed25519-verified). App ID `1569925637009973298`.
- **Channel posts** (webhook) whenever an aircraft goes into or out of maintenance/AOG. PIREP-triggered groundings name
  the pilot (IJV no., name, non-pinging Discord tag, flight).

## Admin routes (need `Authorization: Bearer <ADMIN_TOKEN>`)

| Route | What |
|---|---|
| `GET /recent` | last 100 PIREP results |
| `POST /run[?aog=1]` | run a cycle now |
| `POST /process/<pirepId>[?live=1]` | re-score one PIREP (dry run unless `live=1`) |
| `GET /maintenance/log`, `GET /aog/log` | event logs |
| `POST /discord/register` `{botToken}` | re-register slash commands (token used once, not stored) |
| `POST /discord/test` | test post to the channel |

`/aog/park`, `/aog/unpark`, `/maintenance/<id>/release` and `/discord/interactions` are open (no token).

## Settings & secrets (Cloudflare → Workers → vamsys-tdz → Settings → Variables and Secrets)

| Name | Kind | Note |
|---|---|---|
| `VAMSYS_CLIENT_ID`, `VAMSYS_CLIENT_SECRET` | secret | client 1355 |
| `ADMIN_TOKEN` | secret | generated in a past session; **set your own** (see below) |
| `DISCORD_WEBHOOK_URL` | secret | channel webhook |
| `DRY_RUN`, `MX_DRY_RUN`, `AOG_DRY_RUN` | var (in `wrangler.jsonc`) | `"false"` = live; `"true"` = log only |
| `DISCORD_APP_ID`, `DISCORD_PUBLIC_KEY` | var (in `wrangler.jsonc`) | not secret |

`wrangler deploy` replaces dashboard **variables** with those in `wrangler.jsonc`, but **secrets survive**.
Add new sensitive values as *Secret*.

## Open items / to do

1. **Rotate credentials that appeared in chat:** the vAMSYS client 1355 secret (create a new client, update the two
   `VAMSYS_*` secrets, delete 1355; also delete unused client 1354), the Discord **bot token** (Bot → Reset Token), the
   Discord OAuth2 client secret, and optionally the Discord webhook (create a new one and update the secret).
2. **Set your own `ADMIN_TOKEN`** in Cloudflare: the current one was only kept in a temporary session file.
3. **Confirm the Discord setup:** the Interactions Endpoint URL must be saved in the Developer Portal, and the app
   invited with `https://discord.com/oauth2/authorize?client_id=1569925637009973298&scope=applications.commands`.
4. **10 aircraft have no hex code** (no ADS-B AOG): PK-GPA, GPC, GPD, GPE, GPF, GPG, PK-PAP, PK-WNL, PK-WNU, PK-IJ01.
5. **Move `tdz/` to its own repo**, e.g. `koeifreak-bit/vamsys-tdz` (requested earlier, not done).
6. **Route import:** upload `tdz/reports/routeImport-IJV3697-fixed-v2.csv` directly (don't re-save it in Excel). The 34
   new 777 World Tours legs are set **hidden**.
7. **Ideas not built:** E-AML / tech log (defects from PIREPs plus pilot reports), an IJV OptiClimb-style climb
   advisory, deceleration-based reverse/brake review.

## Limits to keep in mind

- **Cloudflare free plan:** 50 outgoing requests per run (max 4 PIREPs per run; parking does 12 per request) and
  1,000 KV writes per day (writes are minimised).
- **vAMSYS rate-limits** heavy API use (HTTP 429). Bulk data pulls must be slow (≈1 request every 2 s), because they
  share client 1355 with the live bot.
- vAMSYS landing G reads high (median 1.23 g), hence the 2.0 / 2.3 g limits.
- adsb.lol coverage has gaps over remote areas; a real aircraft only flying uncovered short hops could be marked AOG.

## Reports produced (`tdz/reports/`)

- Landing statistics workbook with charts: `IJV-landing-stats-2026-09-16_2026-11-08.xlsx` (fleet, monthly, pilots).
- Green-ops charts: by fleet, and by fleet family.
- Markdown summary, plus the scripts used to build them.
