# vamsys-tdz: touchdown zone scoring for vAMSYS

A free Cloudflare Worker. Every 5 minutes it reads new PIREPs from the vAMSYS Operations API, scores where the aircraft
touched down, and writes the result back to the PIREP as a bonus entry and a comment. It rejects the PIREP when the
landing was past the touchdown zone. See [SPEC.md](SPEC.md) for the rules.

| Touchdown distance from runway start | Points | Action |
|---|---|---|
| 0 – 280 m | 0 | — |
| 280 – 460 m (just before the 300 m marking pair through the end of the aiming point) | **+100** | — |
| 460 – 600 m | **+15** | — |
| 600 m – end of last TDZ marking | 0 | — |
| past the last TDZ marking, runway ≥ 2500 m | **−200** | **PIREP rejected** |
| past the last TDZ marking, runway < 2500 m | **−200** | not rejected |
| before the threshold | 0 | flagged for staff review |

The TDZ ends at the far end of the last ICAO touchdown-zone marking (Annex 14). The number of marking pairs depends on
runway length: < 900 m → 1 pair (ends 172.5 m) · 900–1200 → 2 (322.5 m) · 1200–1500 → 3 (472.5 m) ·
1500–2400 → 4 (622.5 m) · ≥ 2400 m → 6 (**922.5 m**). Runway length = `distance_from_start_ft + lda`, because vAMSYS's
`lda` is the runway *remaining* after touchdown.

Bands live in `src/config.ts`.

## Deploy (no install needed, free tier)

1. **vAMSYS:** in Orwell → Settings → API v3, create a *Client Credentials — Operations API* client
   with scopes `ops:read`, `ops:flights:write` and `ops:moderation:write`. Copy the ID and secret into step 3. Never paste them anywhere else.
2. **Cloudflare:** dashboard → Workers & Pages → Create → *Import a repository*, then pick this repo.
   Set the root directory to `tdz` and leave the deploy command as `npx wrangler deploy`.
3. In the Worker's **Settings → Variables and Secrets**, add these as **Secret**:
   - `VAMSYS_CLIENT_ID`
   - `VAMSYS_CLIENT_SECRET`
   - `ADMIN_TOKEN`: any long random password. It protects the admin URLs below.
4. Open `https://vamsys-tdz.<you>.workers.dev/health`. It should show `{"ok":true,"dryRun":true}`.

## Going live safely

Live since 8 Nov 2026 at https://vamsys-tdz.koeifreak.workers.dev (`DRY_RUN` = `false`). With `DRY_RUN` = `true` it scores PIREPs but writes nothing.

1. Leave it running for a day, then check `GET /recent?token=ADMIN_TOKEN` to see what it *would* have done.
2. Test one PIREP for real (it gets a bonus entry and a comment, and a reject if the landing was past the TDZ):
   `curl -X POST "https://vamsys-tdz.<you>.workers.dev/process/<PIREP_ID>?live=1&token=ADMIN_TOKEN"`
   In Orwell, check that the TDZ entry appears under Rewards **and that any other bonuses are still there**.
3. Set the variable `DRY_RUN` to `false` (in `wrangler.jsonc` or the dashboard) and redeploy.

The first run only records the newest PIREP id, so history is never rescored.
To rescore one PIREP, use `/process/<id>?live=1`. It replaces its own TDZ entry instead of adding a second one.

## Admin routes (`?token=ADMIN_TOKEN` or `Authorization: Bearer ADMIN_TOKEN`)

| Route | What |
|---|---|
| `GET /health` | status (no token) |
| `GET /recent` | the last 100 results |
| `POST /run` | poll now |
| `POST /process/:id` | rescore one PIREP (dry run unless `live=1`) |

## Develop

```bash
npm install
npm test
npm run typecheck
VAMSYS_CLIENT_ID=... VAMSYS_CLIENT_SECRET=... npx tsx scripts/dry-run.ts 20   # score recent PIREPs, no writes
```

## Aircraft maintenance (auto-hide)

The same Worker tracks each aircraft (registration) from its PIREPs and **hides it in Phoenix** while it is in
maintenance, then shows it again when the check is over (`src/maintenance.ts`, numbers in `src/maintenance-config.ts`).

| Trigger | Limit | Aircraft hidden for |
|---|---|---|
| A-check | every 50 flight hours or 40 cycles | 24 h |
| C-check | every 500 flight hours or 400 cycles | 5 days |
| Hard landing | worse than −600 fpm, or ≥ 2.0 g | 24 h |
| Severe hard landing | worse than −800 fpm, or ≥ 2.3 g | 72 h |

- Counters start from 0 at deployment and are kept per aircraft. A C-check also resets the A-check counter.
- **Historic fleets are excluded**: MD-11, 747-200/-400, CRJ1000, all 737 Classics, the "Historical" A320-232 and 777-300ER,
  A300, F28, RJ85, ATR 42-500, ATR 72-500 and the 737-800 Heritage Flight.
- Hiding is immediate (existing bookings may still be flown, but no new ones can be made).
- The aircraft's staff remarks get one `[MX-AUTO] …` line, which is removed again on release. Other remarks are untouched.
  An aircraft staff had already hidden stays hidden afterwards.
- `MX_DRY_RUN` = `true` (default): track and log only. Set it to `false` to really hide and show aircraft.

| Route | What |
|---|---|
| `GET /maintenance` | public: aircraft currently in maintenance |
| `GET /maintenance/log` | admin: last 200 maintenance events |
| `POST /maintenance/:aircraftId/release` | admin: end a check early |

## AOG from real-world aircraft movement

Every 15 minutes the Worker asks the free ADS-B feed **adsb.lol** whether the **real** aircraft behind each IJV registration
is airborne, using the ICAO hex code stored on the aircraft in vAMSYS (e.g. PK-GFF = `8a023e`). If the real aircraft has
**not been seen flying for 3 days**, it is declared **AOG** and hidden in Phoenix. It is shown again as soon as the real aircraft
is seen flying (`src/aog.ts`, settings in `src/maintenance-config.ts`).

- Same historic-fleet exclusions as maintenance. Aircraft without a hex code in vAMSYS are not tracked.
- Safety: nothing is declared AOG unless the feed has been healthy for 3 days in a row. A feed error, or the whole fleet
  vanishing at once, counts as an outage and restarts that clock.
- Works together with maintenance: an aircraft held by both is shown again only when both are over. Each module only
  removes its own `[AOG-AUTO]` / `[MX-AUTO]` remark line.
- `AOG_DRY_RUN` = `true` (default): track and log only.

| Route | What |
|---|---|
| `GET /aog` | public: aircraft currently AOG, number tracked, feed status |
| `GET /aog/log` | admin: last 200 AOG events |
| `POST /run?aog=1` | admin: run a full cycle including an ADS-B check now |

Flight data © adsb.lol contributors, ODbL.

### Staff-declared AOG (parked / stored)

For aircraft that are parked or stored in real life (e.g. per planespotters.net), staff can declare AOG immediately:

```bash
curl -X POST "https://vamsys-tdz.koeifreak.workers.dev/aog/park?regs=PK-GFH,GFG&note=planespotters%3A%20stored" -H "Authorization: Bearer $ADMIN_TOKEN"
curl -X POST "https://vamsys-tdz.koeifreak.workers.dev/aog/unpark?regs=PK-GFH" -H "Authorization: Bearer $ADMIN_TOKEN"
```

Short registrations (`GFH`) work too. They are shown as **Parked (staff)** and only staff can lift it. If the real aircraft is
seen flying on ADS-B, the page flags it ("consider unparking"). At most 12 aircraft per request (Cloudflare free-plan limit):
the answer lists `remaining`, so send the same request again.

**On the web:** the `/aog` page has a **Park (AOG)** / **Unpark** button on every aircraft and a "Park several aircraft" box;
the `/maintenance` page has **End maintenance** for aircraft in a check. No login (TRISTAN's choice), so anyone with the
link can use them.

## Continuous descent arrival (CDA) bonus

Scored together with the TDZ (`src/cda.ts`), from the PIREP's vAMSYS position reports (one every ~4 s):

- **Window:** top of descent (first report in the descent phase) down to **2,000 ft above the arrival field**
  (field elevation = altitude right after touchdown, so high airports are fair).
- **Broken by** any level segment (altitude within ±100 ft) lasting **more than 60 s**. Level flight below 2,000 ft AAL,
  e.g. to intercept the glideslope, doesn't count.
- **+10** bonus entry `CDA: Continuous descent`, no penalty (was +50 until 18 Nov 2026; earlier PIREPs keep their +50). The PIREP comment lists any level-offs found.
- If position reports are missing or the lookup fails, the TDZ is still scored and CDA is simply left out.

On 12 recent IJV flights, 6 qualified.

### Auto AOG from scoring, and automatic release

Tail strike, wing strike, liftoff pitch and overweight landing (vAMSYS scoring rules that deducted points) put the
aircraft **AOG (incident)**. It is released automatically after the inspection time: tail strike 72 h, wing strike 72 h,
liftoff pitch 48 h, overweight landing 24 h (longest wins; `src/auto-aog.ts`). Planespotters-parked aircraft are released
automatically as soon as the real aircraft is seen flying again. Staff can still release early from the AOG page.

## Discord bot

Served by the same Worker (`src/discord.ts`), nothing else to host.

- **Slash commands:** `/aog`, `/maintenance`, `/fleet`, `/aircraft registration:PK-GFF`. Discord sends them to
  `https://vamsys-tdz.koeifreak.workers.dev/discord/interactions` (requests are verified with the app's public key).
- **Channel posts** when aircraft go into or come out of maintenance / AOG (incl. incident AOG and parking), via a channel
  webhook.

Settings (Worker variables/secrets): `DISCORD_PUBLIC_KEY` (from the Discord app's General Information page) and
`DISCORD_WEBHOOK_URL` (secret; channel → Integrations → Webhooks → Copy URL).

## VVIP movements (Discord)

IJV flights with callsign **GIA1–GIA9** are announced in their own Discord channel (`src/vvip.ts`):
- **VVIP movement**: once, when the flight appears on the vAMSYS live flight map (checked every 5 min).
- **VVIP airborne**: once, when it reaches takeoff/climb/cruise.
- **VVIP arrival**: when the PIREP is filed (landing rate, touchdown distance, flight time).

Set the channel's webhook URL as the Worker secret `DISCORD_VVIP_WEBHOOK_URL`. The first run after that posts a
"connected" message.

## Unlimited fuel → automatic reject

Every new PIREP is checked (`src/fuel-check.ts`). It is **rejected**, with a comment, only when ACARS recorded the
simulator's unlimited-fuel setting as ON: a flight-log line such as "Unlimited fuel enabled" / "Unlimited Fuel: ON"
(a line that says it was turned off doesn't count), or an unlimited-fuel entry in the flight data.

Fuel figures that merely look odd (no burn over ≥ 20 min, or more fuel at landing than at takeoff) are **not** rejected;
they are recorded for staff in KV `fuel:log`. Worker variable `FUEL_CHECK`: `reject` (default), `log` or `off`.
