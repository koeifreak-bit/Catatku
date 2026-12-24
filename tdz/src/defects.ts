/**
 * Simulated technical-log defects (e-AFL), modelled on real e-techlog practice:
 *   pilot write-up (ATA chapter, description) → MEL assessment → GO: deferred with category deadline
 *   (A per item, B 3 d, C 10 d, D 120 d, counted from the day after discovery) / NO-GO: aircraft AOG
 *   → simulated repair → automatic CRS when the repair time has elapsed (staff can close earlier).
 * Real-world defect data can be imported to build per-type fault weights (see buildModel / pickFault).
 */

export type MelCat = "A" | "B" | "C" | "D" | "NOGO";

export interface Fault {
  code: string;
  ata: number;
  title: string;
  cat: MelCat;
  /** Simulated repair time (hours) until the automatic CRS. */
  repairH: number;
  /** Category A: rectification interval in days (B/C/D use the standard intervals). */
  aDays?: number;
  /** Operational (O) note shown to crews while deferred. */
  ops?: string;
  /** Words used to match imported real-world reports to this fault. */
  keys: string[];
}

export const FAULTS: Fault[] = [
  { code: "21-01", ata: 21, title: "Pack 1 inoperative", cat: "C", repairH: 24, ops: "Single-pack ops: max FL315, consider cabin temp.", keys: ["pack", "air cycle", "acm"] },
  { code: "21-02", ata: 21, title: "Cabin temperature control fault", cat: "C", repairH: 12, ops: "Monitor cabin temperature.", keys: ["temperature", "temp control", "trim air", "zone"] },
  { code: "21-03", ata: 21, title: "Recirculation fan inoperative", cat: "C", repairH: 8, keys: ["recirc", "fan"] },
  { code: "23-01", ata: 23, title: "PA / cabin interphone partially inoperative", cat: "C", repairH: 6, ops: "Brief cabin crew on alternate communication.", keys: ["pa ", "public address", "interphone", "speaker", "audio"] },
  { code: "23-02", ata: 23, title: "VHF 3 / ACARS datalink inoperative", cat: "C", repairH: 8, keys: ["vhf", "acars", "datalink", "satcom", "radio"] },
  { code: "24-01", ata: 24, title: "Engine generator 1 inoperative", cat: "C", repairH: 24, ops: "APU generator must be operative and running.", keys: ["generator", "idg", "csd", "electrical", "bus"] },
  { code: "25-01", ata: 25, title: "Passenger seat inoperative", cat: "D", repairH: 6, ops: "Seat blocked, placarded INOP.", keys: ["seat", "recline", "tray table", "armrest", "seatbelt"] },
  { code: "25-02", ata: 25, title: "Galley oven / boiler inoperative", cat: "D", repairH: 8, ops: "Inform cabin crew; catering affected.", keys: ["oven", "galley", "boiler", "coffee", "chiller"] },
  { code: "25-03", ata: 25, title: "IFE / passenger reading light faulty", cat: "D", repairH: 6, keys: ["ife", "entertainment", "reading light", "psu"] },
  { code: "26-01", ata: 26, title: "Cargo smoke detector fault", cat: "NOGO", repairH: 12, keys: ["smoke detect", "fire detect", "cargo smoke", "fire loop"] },
  { code: "27-01", ata: 27, title: "Flight control / flap system fault", cat: "NOGO", repairH: 36, keys: ["flap", "slat", "aileron", "elevator", "rudder", "spoiler", "flight control", "stabilizer", "trim"] },
  { code: "28-01", ata: 28, title: "Fuel boost pump inoperative", cat: "C", repairH: 24, ops: "Check fuel imbalance; see MEL (O) procedure.", keys: ["fuel pump", "boost pump", "fuel quantity", "fqi", "fuel leak"] },
  { code: "29-01", ata: 29, title: "Hydraulic leak / low quantity", cat: "NOGO", repairH: 24, keys: ["hydraulic", "hyd ", "leak", "actuator"] },
  { code: "30-01", ata: 30, title: "Wing anti-ice inoperative", cat: "C", repairH: 24, ops: "No dispatch into known or forecast icing.", keys: ["anti-ice", "anti ice", "de-ice", "ice detect", "probe heat", "window heat"] },
  { code: "31-01", ata: 31, title: "Cockpit printer / clock inoperative", cat: "D", repairH: 4, keys: ["printer", "clock", "fdr", "recorder", "display"] },
  { code: "32-01", ata: 32, title: "Brake wear limit reached", cat: "NOGO", repairH: 8, keys: ["brake", "wear pin", "antiskid", "anti-skid"] },
  { code: "32-02", ata: 32, title: "Tyre worn / cut beyond limits", cat: "NOGO", repairH: 4, keys: ["tire", "tyre", "wheel"] },
  { code: "32-03", ata: 32, title: "Nose-wheel steering fault", cat: "NOGO", repairH: 18, keys: ["steering", "nose gear", "landing gear", "gear door", "strut", "shock"] },
  { code: "33-01", ata: 33, title: "Landing light inoperative", cat: "C", repairH: 4, ops: "One landing light INOP: day VMC preferred.", keys: ["landing light"] },
  { code: "33-02", ata: 33, title: "Taxi / runway turnoff light inoperative", cat: "C", repairH: 4, keys: ["taxi light", "turnoff", "turn off light", "runway light"] },
  { code: "33-03", ata: 33, title: "Logo / wing inspection light inoperative", cat: "D", repairH: 3, keys: ["logo light", "wing light", "inspection light", "strobe", "beacon", "nav light", "position light"] },
  { code: "33-04", ata: 33, title: "Cabin lighting partially inoperative", cat: "D", repairH: 4, keys: ["cabin light", "lighting", "emergency light", "exit sign", "light"] },
  { code: "34-01", ata: 34, title: "Weather radar inoperative", cat: "C", repairH: 12, ops: "No dispatch into forecast thunderstorms / CB.", keys: ["weather radar", "wx radar", "radar"] },
  { code: "34-02", ata: 34, title: "Transponder 2 inoperative", cat: "C", repairH: 8, keys: ["transponder", "atc", "tcas", "adsb", "ads-b"] },
  { code: "34-03", ata: 34, title: "ADIRU / navigation sensor fault", cat: "C", repairH: 24, keys: ["adiru", "irs", "gps", "ils", "vor", "dme", "adf", "fms", "pitot", "static", "altimeter", "nav"] },
  { code: "35-01", ata: 35, title: "Crew oxygen pressure low", cat: "NOGO", repairH: 4, keys: ["oxygen", "o2"] },
  { code: "36-01", ata: 36, title: "Engine bleed 1 fault", cat: "C", repairH: 24, ops: "Single bleed: max FL315, no icing.", keys: ["bleed", "prv", "hpv", "pneumatic", "duct"] },
  { code: "38-01", ata: 38, title: "Lavatory inoperative", cat: "D", repairH: 12, ops: "Lavatory locked and placarded INOP.", keys: ["lavatory", "lav ", "toilet", "flush", "waste", "vacuum"] },
  { code: "38-02", ata: 38, title: "Potable water system inoperative", cat: "C", repairH: 12, ops: "Bottled water for cabin service.", keys: ["water", "potable", "faucet", "drain"] },
  { code: "49-01", ata: 49, title: "APU inoperative", cat: "C", repairH: 48, ops: "Request GPU and ground air (ASU) at stand; engine start with ground air.", keys: ["apu", "auxiliary power"] },
  { code: "52-01", ata: 52, title: "Door / escape slide fault", cat: "NOGO", repairH: 12, keys: ["door", "slide", "escape", "hatch", "seal"] },
  { code: "56-01", ata: 56, title: "Cockpit windshield cracked", cat: "NOGO", repairH: 24, keys: ["windshield", "windscreen", "window crack", "window"] },
  { code: "71-01", ata: 71, title: "Engine oil leak / high consumption", cat: "NOGO", repairH: 36, keys: ["oil", "engine leak", "nacelle", "cowl"] },
  { code: "72-01", ata: 72, title: "Engine vibration high / bird strike inspection", cat: "NOGO", repairH: 48, keys: ["vibration", "bird", "fod", "blade", "fan blade", "compressor", "turbine", "engine"] },
  { code: "73-01", ata: 73, title: "FADEC / engine control fault", cat: "NOGO", repairH: 24, keys: ["fadec", "eec", "fuel control", "fmu", "thrust"] },
  { code: "00-00", ata: 0, title: "Other (describe)", cat: "C", repairH: 24, keys: [] },
];

export const faultByCode = (code: string) => FAULTS.find((f) => f.code === code);

export type DefectStatus = "open" | "deferred" | "rectified";

export interface Defect {
  /** Tech-log reference, e.g. "PK-GFF/0007". */
  ref: string;
  aircraftId: number;
  fleetId: number;
  registration: string;
  code: string;
  ata: number;
  title: string;
  description: string;
  cat: MelCat;
  status: DefectStatus;
  reportedAt: string;
  reportedBy: { name: string; username?: string | null; discordId?: string | null; via: "discord" | "web" | "simulated" };
  flight?: string | null;
  /** MEL rectification deadline (GO items). */
  deadline?: string;
  /** Simulated repair complete → automatic CRS. */
  repairDue: string;
  ops?: string;
  rectifiedAt?: string;
  action?: string;
  crs?: string;
}

const DAY = 86_400_000;
const CAT_DAYS: Record<Exclude<MelCat, "A" | "NOGO">, number> = { B: 3, C: 10, D: 120 };

/** MEL deadline: end of the Nth calendar day after the day of discovery (UTC). */
export function melDeadline(cat: MelCat, reported: Date, aDays = 1): Date | undefined {
  if (cat === "NOGO") return undefined;
  const days = cat === "A" ? aDays : CAT_DAYS[cat];
  const startOfDay = Date.UTC(reported.getUTCFullYear(), reported.getUTCMonth(), reported.getUTCDate());
  return new Date(startOfDay + (days + 1) * DAY - 60_000); // 23:59 UTC on the last day
}

export function newDefect(
  fault: Fault,
  ac: { id: number; fleetId: number; registration: string },
  seq: number,
  input: { description?: string; reportedBy: Defect["reportedBy"]; flight?: string | null; now?: Date },
): Defect {
  const now = input.now ?? new Date();
  const deadline = melDeadline(fault.cat, now, fault.aDays);
  return {
    ref: `${ac.registration}/${String(seq).padStart(4, "0")}`,
    aircraftId: ac.id,
    fleetId: ac.fleetId,
    registration: ac.registration,
    code: fault.code,
    ata: fault.ata,
    title: fault.title,
    description: (input.description ?? "").trim().slice(0, 500),
    cat: fault.cat,
    status: fault.cat === "NOGO" ? "open" : "deferred",
    reportedAt: now.toISOString(),
    reportedBy: input.reportedBy,
    flight: input.flight ?? null,
    ...(deadline ? { deadline: deadline.toISOString() } : {}),
    repairDue: new Date(now.getTime() + fault.repairH * 3600_000).toISOString(),
    ...(fault.ops ? { ops: fault.ops } : {}),
  };
}

export function rectify(d: Defect, now: Date, by: "auto" | "staff"): Defect {
  return {
    ...d,
    status: "rectified",
    rectifiedAt: now.toISOString(),
    action:
      by === "auto"
        ? `Fault rectified IAW AMM ATA ${String(d.ata).padStart(2, "0")}. Operational test satisfactory.`
        : `Rectified and closed by maintenance control.`,
    crs: by === "auto" ? "Auto CRS (simulated repair complete)" : "CRS by staff",
  };
}

/** One line per open item for the vAMSYS internal remarks (crew/dispatch see what is deferred). */
export function remarksLine(open: Defect[]): string | null {
  const items = open.filter((d) => d.status !== "rectified");
  if (!items.length) return null;
  return items
    .map((d) => `${d.cat === "NOGO" ? "NO-GO" : `MEL ${d.code} Cat ${d.cat}`} ${d.title}${d.ops ? ` (${d.ops})` : ""}`)
    .join(" | ");
}

// ---------------------------------------------------------------------------------------------
// Storage (KV): defects:ac:<id> = Defect[] (open first, newest first; closed trimmed to 50),
// defects:open = { ref: { aircraftId, repairDue } } index for the cron, defects:seq:<id> = counter.

export interface Store {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export async function loadDefects(store: Store, aircraftId: number): Promise<Defect[]> {
  return JSON.parse((await store.get(`defects:ac:${aircraftId}`)) ?? "[]") as Defect[];
}

async function saveDefects(store: Store, aircraftId: number, list: Defect[]) {
  const open = list.filter((d) => d.status !== "rectified");
  const closed = list.filter((d) => d.status === "rectified").slice(0, 50);
  await store.put(`defects:ac:${aircraftId}`, JSON.stringify([...open, ...closed]));
}

export type OpenIndex = Record<string, { aircraftId: number; repairDue: string }>;

export async function openIndex(store: Store): Promise<OpenIndex> {
  return JSON.parse((await store.get("defects:open")) ?? "{}") as OpenIndex;
}

export async function addDefect(store: Store, fault: Fault, ac: { id: number; fleetId: number; registration: string }, input: Parameters<typeof newDefect>[3]) {
  const seq = Number((await store.get(`defects:seq:${ac.id}`)) ?? "0") + 1;
  await store.put(`defects:seq:${ac.id}`, String(seq));
  const d = newDefect(fault, ac, seq, input);
  const list = await loadDefects(store, ac.id);
  const all = [d, ...list];
  await saveDefects(store, ac.id, all);
  const idx = await openIndex(store);
  idx[d.ref] = { aircraftId: ac.id, repairDue: d.repairDue };
  await store.put("defects:open", JSON.stringify(idx));
  return { defect: d, open: all.filter((x) => x.status !== "rectified") };
}

/** Close one defect (staff) or every defect whose repair time has elapsed (auto). Returns closed items per aircraft. */
export async function closeDefects(store: Store, opts: { now?: Date; ref?: string }) {
  const now = opts.now ?? new Date();
  const idx = await openIndex(store);
  const due = Object.entries(idx).filter(([ref, v]) => (opts.ref ? ref === opts.ref : new Date(v.repairDue).getTime() <= now.getTime()));
  const byAc = new Map<number, string[]>();
  for (const [ref, v] of due) byAc.set(v.aircraftId, [...(byAc.get(v.aircraftId) ?? []), ref]);
  const out: { aircraftId: number; closed: Defect[]; open: Defect[] }[] = [];
  for (const [aircraftId, refs] of byAc) {
    const list = await loadDefects(store, aircraftId);
    const closed: Defect[] = [];
    const next = list.map((d) => {
      if (!refs.includes(d.ref) || d.status === "rectified") return d;
      const r = rectify(d, now, opts.ref ? "staff" : "auto");
      closed.push(r);
      return r;
    });
    await saveDefects(store, aircraftId, next.sort((a, b) => (a.status === "rectified" ? 1 : 0) - (b.status === "rectified" ? 1 : 0) || b.reportedAt.localeCompare(a.reportedAt)));
    for (const r of refs) delete idx[r];
    out.push({ aircraftId, closed, open: next.filter((d) => d.status !== "rectified") });
  }
  if (due.length) await store.put("defects:open", JSON.stringify(idx));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Real-world data import → per-type fault model.

export interface DefectModel {
  at: string;
  records: number;
  matched: number;
  /** ICAO type (e.g. B738) → fault code → count. "*" = all types. */
  types: Record<string, { n: number; weights: Record<string, number> }>;
}

/** Minimal CSV parser (quotes, commas, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === "," || c === ";" || c === "\t") row.push(cell), (cell = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell), rows.push(row), (row = []), (cell = "");
    } else cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((x) => x.trim()));
}

const pickCol = (header: string[], names: string[]) => header.findIndex((h) => names.includes(h.trim().toLowerCase().replace(/[\s-]+/g, "_")));

/** Map one real report (ATA / JASC code + free text) to a catalogue fault. */
export function matchFault(ataRaw: string, text: string): Fault | undefined {
  const digits = (ataRaw.match(/\d+/)?.[0] ?? "").padStart(2, "0");
  const ata = digits ? Number(digits.length >= 4 ? digits.slice(0, 2) : digits.slice(0, 2)) : NaN;
  const t = ` ${text.toLowerCase()} `;
  const inChapter = FAULTS.filter((f) => f.ata === ata);
  const pool = inChapter.length ? inChapter : FAULTS;
  let best: Fault | undefined;
  let bestLen = 0;
  for (const f of pool) for (const k of f.keys) if (t.includes(k) && k.length > bestLen) (best = f), (bestLen = k.length);
  return best ?? inChapter[0];
}

const normType = (s: string) => {
  const x = s.toUpperCase();
  if (/737.?8|B738|737-8/.test(x)) return "B738";
  if (/737.?9|B739/.test(x)) return "B739";
  if (/737.?MAX|B38M/.test(x)) return "B38M";
  if (/A320.?N|A20N|NEO/.test(x)) return "A20N";
  if (/A320|A32[01]/.test(x)) return "A320";
  if (/A330.?9|A339/.test(x)) return "A339";
  if (/A330.?3|A333/.test(x)) return "A333";
  if (/A330.?2|A332/.test(x)) return "A332";
  if (/777.?3|B77W/.test(x)) return "B77W";
  if (/ATR.?72|AT7/.test(x)) return "AT76";
  if (/CRJ/.test(x)) return "CRJX";
  return x.replace(/[^A-Z0-9]/g, "").slice(0, 6) || "*";
};

/**
 * Build the model from a CSV of real defect reports (e.g. FAA SDR export, operator tech-log export).
 * Recognised columns (any order, case-insensitive): type|aircraft_type|model|aircraft_model|make_model,
 * ata|ata_chapter|jasc|jasc_code, description|remarks|discrepancy|nature|text, optional count.
 */
export function buildModel(csv: string, now = new Date()): DefectModel {
  const rows = parseCsv(csv);
  const header = rows.shift() ?? [];
  const cType = pickCol(header, ["type", "aircraft_type", "model", "aircraft_model", "make_model", "aircraft", "actype", "ac_type", "icao_type"]);
  const cAta = pickCol(header, ["ata", "ata_chapter", "chapter", "jasc", "jasc_code", "ata_code"]);
  const cText = pickCol(header, ["description", "remarks", "discrepancy", "nature", "text", "defect", "problem", "nature_of_condition", "part_condition"]);
  const cCount = pickCol(header, ["count", "n", "occurrences"]);
  if (cAta < 0 && cText < 0) throw new Error("CSV needs an ATA/JASC column or a description column");
  const model: DefectModel = { at: now.toISOString(), records: 0, matched: 0, types: {} };
  for (const r of rows) {
    const n = cCount >= 0 ? Math.max(1, Number(r[cCount]) || 1) : 1;
    model.records += n;
    const f = matchFault(cAta >= 0 ? r[cAta] ?? "" : "", cText >= 0 ? r[cText] ?? "" : "");
    if (!f) continue;
    model.matched += n;
    for (const t of new Set(["*", cType >= 0 ? normType(r[cType] ?? "") : "*"])) {
      const e = (model.types[t] ??= { n: 0, weights: {} });
      e.n += n;
      e.weights[f.code] = (e.weights[f.code] ?? 0) + n;
    }
  }
  return model;
}

/**
 * The algorithm: after a sector, raise a fault with probability `baseRate`; choose which fault in proportion
 * to how often it appears in the real data for that aircraft type (falls back to all types).
 * `rand` is injectable so the choice is testable.
 */
export function pickFault(model: DefectModel | null, icaoType: string, rand: () => number, baseRate: number): Fault | null {
  if (rand() >= baseRate) return null;
  const w = model?.types[icaoType]?.n ? model.types[icaoType]!.weights : model?.types["*"]?.weights;
  if (!w || !Object.keys(w).length) return null;
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  let x = rand() * total;
  for (const [code, n] of Object.entries(w)) {
    x -= n;
    if (x < 0) return faultByCode(code) ?? null;
  }
  return null;
}
