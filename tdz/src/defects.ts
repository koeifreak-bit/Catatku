/**
 * Simulated aircraft technical records for the e-AFL, following the Garuda Indonesia Technical Handling Manual
 * (THM Issue 2 Rev 17) as the reference:
 *  - IV-3/IV-4 Aircraft Maintenance Log (AML): one squawk per slip, sequence 00–99, ATA-100 subject, FIC,
 *    complaint in English capitals, MEL RI / EXTS boxes, action STA / date / UTC time / auth.
 *  - IV-5 Cabin Maintenance Log (CML): cabin write-ups, sequence C00–C99.
 *  - I-6 Deferred maintenance: deferral → Hold Item List (HIL control sheet), repair interval A/B/C/D,
 *    non-airworthiness items (NAI) until the next maintenance opportunity; extension for Cat B/C only,
 *    once, up to the maximum repair interval; an overdue HIL grounds the aircraft until closed.
 *  - I-10 Repeat discrepancy: same fault again within 30 days of being closed, or open more than 15 days.
 *  - I-7 / IV-4 i ETOPS: an open ETOPS-significant item downgrades the aircraft to NON-ETOPS ("NE").
 * Rectification in the sim is a timer: when the repair time is over the item is closed automatically
 * (staff can close earlier). Real-world defect data can be imported to weight a fault generator.
 */

export type MelCat = "A" | "B" | "C" | "D" | "NAI" | "NOGO";
export type LogBook = "AML" | "CML";

export interface Fault {
  code: string;
  ata: number;
  /** Fault Identification Code (4-digit ATA chapter/section). */
  fic: string;
  log: LogBook;
  title: string;
  cat: MelCat;
  /** Simulated repair time (hours) until the item is closed automatically. */
  repairH: number;
  /** Category A: repair interval in days (B/C/D use the standard intervals). */
  aDays?: number;
  /** Operational (O) procedure for the crew while deferred. */
  ops?: string;
  /** Maintenance (M) procedure performed before the deferral. */
  maint?: string;
  /** Affects ETOPS capability (A330 / 777 downgrade to NE while open). */
  etops?: boolean;
  /** Rectification text for the closing entry. */
  fix: string;
  /** Words used to match imported real-world reports to this fault. */
  keys: string[];
}

/** ATA 100 subjects as written in the AML "Subject" box. */
export const ATA_SUBJECT: Record<number, string> = {
  0: "GENERAL", 21: "AIR CONDITIONING", 23: "COMMUNICATIONS", 24: "ELECTRICAL POWER", 25: "EQUIPMENT / FURNISHINGS", 26: "FIRE PROTECTION",
  27: "FLIGHT CONTROLS", 28: "FUEL", 29: "HYDRAULIC POWER", 30: "ICE AND RAIN PROTECTION", 31: "INSTRUMENTS", 32: "LANDING GEAR", 33: "LIGHTS",
  34: "NAVIGATION", 35: "OXYGEN", 36: "PNEUMATIC", 38: "WATER / WASTE", 49: "AIRBORNE AUXILIARY POWER", 52: "DOORS", 56: "WINDOWS",
  71: "POWER PLANT", 72: "ENGINE", 73: "ENGINE FUEL AND CONTROL",
};

export const FAULTS: Fault[] = [
  { code: "21-01", ata: 21, fic: "2150", log: "AML", title: "Pack 1 inoperative", cat: "C", repairH: 24, etops: true, maint: "Pack valve closed and secured", ops: "Single-pack ops: max FL315, consider cabin temp.", fix: "REPLACED PACK FLOW CONTROL VALVE", keys: ["pack", "air cycle", "acm"] },
  { code: "21-02", ata: 21, fic: "2160", log: "AML", title: "Cabin temperature control fault", cat: "C", repairH: 12, ops: "Monitor cabin temperature.", fix: "REPLACED ZONE TEMPERATURE SENSOR", keys: ["temperature", "temp control", "trim air", "zone"] },
  { code: "21-03", ata: 21, fic: "2125", log: "AML", title: "Recirculation fan inoperative", cat: "C", repairH: 8, fix: "REPLACED RECIRCULATION FAN", keys: ["recirc", "fan"] },
  { code: "23-01", ata: 23, fic: "2331", log: "CML", title: "PA / cabin interphone partially inoperative", cat: "C", repairH: 6, ops: "Brief cabin crew on alternate communication.", fix: "REPLACED CABIN HANDSET", keys: ["pa ", "public address", "interphone", "speaker", "audio"] },
  { code: "23-02", ata: 23, fic: "2312", log: "AML", title: "VHF 3 / ACARS datalink inoperative", cat: "C", repairH: 8, fix: "REPLACED VHF 3 TRANSCEIVER", keys: ["vhf", "acars", "datalink", "satcom", "radio"] },
  { code: "24-01", ata: 24, fic: "2421", log: "AML", title: "Engine generator 1 inoperative", cat: "C", repairH: 24, etops: true, maint: "IDG disconnected", ops: "APU generator must be operative and running.", fix: "REPLACED GENERATOR CONTROL UNIT 1", keys: ["generator", "idg", "csd", "electrical", "bus"] },
  { code: "25-01", ata: 25, fic: "2520", log: "CML", title: "Passenger seat inoperative", cat: "NAI", repairH: 6, ops: "Seat blocked, placarded INOP.", fix: "REPAIRED SEAT RECLINE MECHANISM", keys: ["seat", "recline", "tray table", "armrest", "seatbelt"] },
  { code: "25-02", ata: 25, fic: "2530", log: "CML", title: "Galley oven / boiler inoperative", cat: "NAI", repairH: 8, ops: "Inform cabin crew; catering affected.", fix: "REPLACED GALLEY OVEN", keys: ["oven", "galley", "boiler", "coffee", "chiller"] },
  { code: "25-03", ata: 25, fic: "2524", log: "CML", title: "IFE / passenger reading light faulty", cat: "NAI", repairH: 6, fix: "REPLACED PSU READING LIGHT", keys: ["ife", "entertainment", "reading light", "psu"] },
  { code: "26-01", ata: 26, fic: "2615", log: "AML", title: "Cargo smoke detector fault", cat: "NOGO", repairH: 12, fix: "REPLACED CARGO SMOKE DETECTOR", keys: ["smoke detect", "fire detect", "cargo smoke", "fire loop"] },
  { code: "27-01", ata: 27, fic: "2750", log: "AML", title: "Flight control / flap system fault", cat: "NOGO", repairH: 36, fix: "REPLACED FLAP POSITION PICK-OFF UNIT", keys: ["flap", "slat", "aileron", "elevator", "rudder", "spoiler", "flight control", "stabilizer", "trim"] },
  { code: "28-01", ata: 28, fic: "2822", log: "AML", title: "Fuel boost pump inoperative", cat: "C", repairH: 24, etops: true, ops: "Check fuel imbalance; see MEL (O) procedure.", fix: "REPLACED FUEL BOOST PUMP", keys: ["fuel pump", "boost pump", "fuel quantity", "fqi", "fuel leak"] },
  { code: "29-01", ata: 29, fic: "2910", log: "AML", title: "Hydraulic leak / low quantity", cat: "NOGO", repairH: 24, fix: "REPLACED HYDRAULIC LINE SEAL, SYSTEM REPLENISHED", keys: ["hydraulic", "hyd ", "leak", "actuator"] },
  { code: "30-01", ata: 30, fic: "3011", log: "AML", title: "Wing anti-ice inoperative", cat: "C", repairH: 24, ops: "No dispatch into known or forecast icing.", fix: "REPLACED WING ANTI-ICE VALVE", keys: ["anti-ice", "anti ice", "de-ice", "ice detect", "probe heat", "window heat"] },
  { code: "31-01", ata: 31, fic: "3130", log: "AML", title: "Cockpit printer / clock inoperative", cat: "D", repairH: 4, fix: "REPLACED COCKPIT PRINTER", keys: ["printer", "clock", "fdr", "recorder", "display"] },
  { code: "32-01", ata: 32, fic: "3242", log: "AML", title: "Brake wear limit reached", cat: "NOGO", repairH: 8, fix: "REPLACED BRAKE ASSEMBLY", keys: ["brake", "wear pin", "antiskid", "anti-skid"] },
  { code: "32-02", ata: 32, fic: "3245", log: "AML", title: "Tyre worn / cut beyond limits", cat: "NOGO", repairH: 4, fix: "REPLACED WHEEL AND TYRE ASSEMBLY", keys: ["tire", "tyre", "wheel"] },
  { code: "32-03", ata: 32, fic: "3251", log: "AML", title: "Nose-wheel steering fault", cat: "NOGO", repairH: 18, fix: "REPLACED NOSE WHEEL STEERING ACTUATOR", keys: ["steering", "nose gear", "landing gear", "gear door", "strut", "shock"] },
  { code: "33-01", ata: 33, fic: "3342", log: "AML", title: "Landing light inoperative", cat: "C", repairH: 4, ops: "One landing light INOP: day VMC preferred.", fix: "REPLACED LANDING LIGHT LAMP", keys: ["landing light"] },
  { code: "33-02", ata: 33, fic: "3343", log: "AML", title: "Taxi / runway turnoff light inoperative", cat: "C", repairH: 4, fix: "REPLACED TAXI LIGHT LAMP", keys: ["taxi light", "turnoff", "turn off light", "runway light"] },
  { code: "33-03", ata: 33, fic: "3344", log: "AML", title: "Logo / wing inspection light inoperative", cat: "D", repairH: 3, fix: "REPLACED LOGO LIGHT LAMP", keys: ["logo light", "wing light", "inspection light", "strobe", "beacon", "nav light", "position light"] },
  { code: "33-04", ata: 33, fic: "3320", log: "CML", title: "Cabin lighting partially inoperative", cat: "D", repairH: 4, fix: "REPLACED CABIN LIGHT BALLAST", keys: ["cabin light", "lighting", "emergency light", "exit sign", "light"] },
  { code: "34-01", ata: 34, fic: "3441", log: "AML", title: "Weather radar inoperative", cat: "C", repairH: 12, ops: "No dispatch into forecast thunderstorms / CB.", fix: "REPLACED WEATHER RADAR TRANSCEIVER", keys: ["weather radar", "wx radar", "radar"] },
  { code: "34-02", ata: 34, fic: "3452", log: "AML", title: "Transponder 2 inoperative", cat: "C", repairH: 8, fix: "REPLACED ATC TRANSPONDER 2", keys: ["transponder", "atc", "tcas", "adsb", "ads-b"] },
  { code: "34-03", ata: 34, fic: "3412", log: "AML", title: "ADIRU / navigation sensor fault", cat: "C", repairH: 24, etops: true, fix: "REPLACED ADIRU 3", keys: ["adiru", "irs", "gps", "ils", "vor", "dme", "adf", "fms", "pitot", "static", "altimeter", "nav"] },
  { code: "35-01", ata: 35, fic: "3510", log: "AML", title: "Crew oxygen pressure low", cat: "NOGO", repairH: 4, fix: "REPLACED CREW OXYGEN CYLINDER", keys: ["oxygen", "o2"] },
  { code: "36-01", ata: 36, fic: "3611", log: "AML", title: "Engine bleed 1 fault", cat: "C", repairH: 24, etops: true, maint: "Bleed valve closed and secured", ops: "Single bleed: max FL315, no icing.", fix: "REPLACED BLEED PRESSURE REGULATING VALVE", keys: ["bleed", "prv", "hpv", "pneumatic", "duct"] },
  { code: "38-01", ata: 38, fic: "3830", log: "CML", title: "Lavatory inoperative", cat: "D", repairH: 12, maint: "Lavatory door locked, toilet isolated", ops: "Lavatory locked and placarded INOP.", fix: "REPLACED LAVATORY FLUSH CONTROL UNIT", keys: ["lavatory", "lav ", "toilet", "flush", "waste", "vacuum"] },
  { code: "38-02", ata: 38, fic: "3810", log: "CML", title: "Potable water system inoperative", cat: "C", repairH: 12, ops: "Bottled water for cabin service.", fix: "REPLACED POTABLE WATER PRESSURE SWITCH", keys: ["water", "potable", "faucet", "drain"] },
  { code: "49-01", ata: 49, fic: "4910", log: "AML", title: "APU inoperative", cat: "C", repairH: 48, etops: true, maint: "APU deactivated, fire bottle checked", ops: "Request GPU and ground air (ASU) at stand; engine start with ground air.", fix: "REPLACED APU STARTER GENERATOR", keys: ["apu", "auxiliary power"] },
  { code: "52-01", ata: 52, fic: "5210", log: "AML", title: "Door / escape slide fault", cat: "NOGO", repairH: 12, fix: "REPLACED DOOR SLIDE PRESSURE GAUGE", keys: ["door", "slide", "escape", "hatch", "seal"] },
  { code: "56-01", ata: 56, fic: "5610", log: "AML", title: "Cockpit windshield cracked", cat: "NOGO", repairH: 24, fix: "REPLACED COCKPIT WINDSHIELD", keys: ["windshield", "windscreen", "window crack", "window"] },
  { code: "71-01", ata: 71, fic: "7100", log: "AML", title: "Engine oil leak / high consumption", cat: "NOGO", repairH: 36, fix: "REPLACED ENGINE OIL SUPPLY LINE SEAL, LEAK CHECK SATISFACTORY", keys: ["oil", "engine leak", "nacelle", "cowl"] },
  { code: "72-01", ata: 72, fic: "7200", log: "AML", title: "Engine vibration high / bird strike inspection", cat: "NOGO", repairH: 48, fix: "BORESCOPE INSPECTION PERFORMED, FAN BLADES WITHIN LIMITS", keys: ["vibration", "bird", "fod", "blade", "fan blade", "compressor", "turbine", "engine"] },
  { code: "73-01", ata: 73, fic: "7321", log: "AML", title: "FADEC / engine control fault", cat: "NOGO", repairH: 24, fix: "REPLACED ENGINE ELECTRONIC CONTROL", keys: ["fadec", "eec", "fuel control", "fmu", "thrust"] },
  { code: "00-00", ata: 0, fic: "0000", log: "AML", title: "Other (describe)", cat: "C", repairH: 24, fix: "TROUBLESHOOTING PERFORMED, FAULT RECTIFIED", keys: [] },
];

export const faultByCode = (code: string) => FAULTS.find((f) => f.code === code);

export type DefectStatus = "open" | "hil" | "closed";

export interface Defect {
  /** Unique slip reference, e.g. "GFF-AML-0107" (book 01, seq 07) or "GFF-CML-01C07". */
  ref: string;
  log: LogBook;
  /** Slip sequence as printed: "07" (AML) or "C07" (CML). */
  seq: string;
  aircraftId: number;
  fleetId: number;
  registration: string;
  code: string;
  ata: number;
  fic: string;
  subject: string;
  title: string;
  /** Complaint as written in the log (English capitals). */
  complaint: string;
  cat: MelCat;
  status: DefectStatus;
  reportedAt: string;
  reportedBy: { name: string; username?: string | null; discordId?: string | null; via: "discord" | "web" | "simulated" };
  flight?: string | null;
  /** Station where the write-up was made (arrival station). */
  station?: string | null;
  /** Hold Item List entry (deferred items). */
  hil?: { no: number; issued: string; due?: string; extended?: { at: string; due: string; ref: string } };
  /** Action box of the write-up slip (deferral wording, or empty while the NO-GO item is worked). */
  action?: string;
  actionAt?: string;
  /** Simulated repair complete → item closed. */
  repairDue: string;
  ops?: string;
  maint?: string;
  etops?: boolean;
  /** I-10: why this is a repeat discrepancy. */
  repeat?: string;
  /** Closing entry. */
  closedAt?: string;
  closeRef?: string;
  rectification?: string;
  auth?: string;
}

const DAY = 86_400_000;
const CAT_DAYS: Record<"B" | "C" | "D", number> = { B: 3, C: 10, D: 120 };
/** Simulated authorisation numbers: auto closure vs maintenance control. */
export const AUTH_AUTO = "SIM-AUTO";
export const AUTH_MCC = "MCC";

export const reg3 = (reg: string) => reg.replace(/^PK-?/i, "").toUpperCase();
export const ddmmyy = (iso: string) => `${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(2, 4)}`;
const melRi = (cat: MelCat) => (cat === "A" || cat === "B" || cat === "C" || cat === "D" ? cat : null);

/** Repair interval due: end of the Nth calendar day after the day of discovery (UTC). NAI / NO-GO: none. */
export function melDeadline(cat: MelCat, reported: Date, aDays = 1): Date | undefined {
  if (cat === "NOGO" || cat === "NAI") return undefined;
  const days = cat === "A" ? aDays : CAT_DAYS[cat];
  const startOfDay = Date.UTC(reported.getUTCFullYear(), reported.getUTCMonth(), reported.getUTCDate());
  return new Date(startOfDay + (days + 1) * DAY - 60_000); // 23:59 UTC on the last day
}

/** Slip numbering: books of 100 slips, 00–99 (AML) / C00–C99 (CML). */
export function slip(log: LogBook, reg: string, n: number) {
  const book = String(Math.floor((n - 1) / 100) + 1).padStart(2, "0");
  const s = String((n - 1) % 100).padStart(2, "0");
  const seq = log === "CML" ? `C${s}` : s;
  return { seq, ref: `${reg3(reg)}-${log}-${book}${seq}` };
}

export const ETOPS_TYPES = /^(A33|A35|B77|B78)/;

/** ETOPS status for the AML status box: "180" when capable, "NE" while an ETOPS-significant item is open. */
export function etopsStatus(fleetCode: string | undefined, open: Defect[]): "180" | "NE" | null {
  if (!fleetCode || !ETOPS_TYPES.test(fleetCode)) return null;
  return open.some((d) => d.status !== "closed" && d.etops) ? "NE" : "180";
}

export function newDefect(
  fault: Fault,
  ac: { id: number; fleetId: number; registration: string },
  n: number,
  hilNo: number,
  input: { description?: string; reportedBy: Defect["reportedBy"]; flight?: string | null; station?: string | null; now?: Date; history?: Defect[] },
): Defect {
  const now = input.now ?? new Date();
  const { seq, ref } = slip(fault.log, ac.registration, n);
  const desc = (input.description ?? "").trim().slice(0, 500);
  const complaint = (desc ? desc : fault.title).toUpperCase();
  // I-10: the same fault closed less than 30 days ago → repeat discrepancy (extra troubleshooting time).
  const prev = (input.history ?? []).find((d) => d.code === fault.code && d.status === "closed" && d.closedAt && now.getTime() - Date.parse(d.closedAt) < 30 * DAY);
  const repairH = fault.repairH * (prev ? 1.5 : 1);
  const due = melDeadline(fault.cat, now, fault.aDays);
  const ri = melRi(fault.cat);
  const deferred = fault.cat !== "NOGO";
  const d: Defect = {
    ref,
    log: fault.log,
    seq,
    aircraftId: ac.id,
    fleetId: ac.fleetId,
    registration: ac.registration,
    code: fault.code,
    ata: fault.ata,
    fic: fault.fic,
    subject: ATA_SUBJECT[fault.ata] ?? "GENERAL",
    title: fault.title,
    complaint,
    cat: fault.cat,
    status: deferred ? "hil" : "open",
    reportedAt: now.toISOString(),
    reportedBy: input.reportedBy,
    flight: input.flight ?? null,
    station: input.station ?? null,
    repairDue: new Date(now.getTime() + repairH * 3600_000).toISOString(),
    ...(fault.ops ? { ops: fault.ops } : {}),
    ...(fault.maint ? { maint: fault.maint } : {}),
    ...(fault.etops ? { etops: true } : {}),
    ...(prev ? { repeat: `REPEAT DISCREPANCY: same fault closed ${prev.closedAt!.slice(0, 10)} (${prev.ref})` } : {}),
  };
  if (deferred) {
    d.hil = { no: hilNo, issued: now.toISOString(), ...(due ? { due: due.toISOString() } : {}) };
    d.action = ri
      ? `DUE TO NIL SPARE THIS ITEM TRANSFERRED TO HIL, REFER TO MEL ITEM ${fault.code} CAT '${ri}'${fault.maint ? `. MAINT. PROC. PERFORMED: ${fault.maint.toUpperCase()}` : ""}.`
      : `NON-AIRWORTHINESS ITEM. TRANSFERRED TO HIL FOR RECTIFICATION AT NEXT MAINTENANCE OPPORTUNITY.`;
    d.actionAt = now.toISOString();
  }
  return d;
}

/** Closing entry (THM IV-4 5.d): rectification text, "HIL SEQ … CLOSED", next slip sequence, auth. */
export function close(d: Defect, now: Date, closeRef: string, by: "auto" | "staff"): Defect {
  const fault = faultByCode(d.code);
  const amm = `REF. AMM ${String(d.ata).padStart(2, "0")}-${d.fic.slice(2)}-00`;
  const text = `${fault?.fix ?? "FAULT RECTIFIED"}. OPERATIONAL CHECK FOUND SATISFACTORY. ${amm}.`;
  return {
    ...d,
    status: "closed",
    closedAt: now.toISOString(),
    closeRef,
    rectification: d.hil ? `${text} HIL SEQ ${d.seq}/${ddmmyy(d.hil.issued)} CLOSED.` : text,
    auth: by === "auto" ? AUTH_AUTO : AUTH_MCC,
  };
}

/** One line per open item for the vAMSYS internal remarks (dispatch sees what is deferred). */
export function remarksLine(open: Defect[], fleetCode?: string): string | null {
  const items = open.filter((d) => d.status !== "closed");
  if (!items.length) return null;
  const parts = items.map((d) =>
    d.cat === "NOGO"
      ? `NO-GO ${d.title}`
      : `HIL ${d.hil?.no ?? ""} ${d.cat === "NAI" ? "NAI" : `MEL ${d.code} Cat ${d.cat}`} ${d.title}${d.ops ? ` (O: ${d.ops})` : ""}`,
  );
  if (etopsStatus(fleetCode, items) === "NE") parts.push("ETOPS STATUS DOWN GRADE (NE)");
  return parts.join(" | ");
}

// ---------------------------------------------------------------------------------------------
// Storage (KV): defects:ac:<id> = Defect[] (open first, newest first; closed trimmed to 60),
// defects:open = { ref: { aircraftId, repairDue, due? } } index for the cron,
// defects:seq:<id>:<AML|CML> and defects:hil:<id> = counters.

export interface Store {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export async function loadDefects(store: Store, aircraftId: number): Promise<Defect[]> {
  return JSON.parse((await store.get(`defects:ac:${aircraftId}`)) ?? "[]") as Defect[];
}

const sortItems = (list: Defect[]) =>
  [...list].sort((a, b) => (a.status === "closed" ? 1 : 0) - (b.status === "closed" ? 1 : 0) || b.reportedAt.localeCompare(a.reportedAt));

async function saveDefects(store: Store, aircraftId: number, list: Defect[]) {
  const sorted = sortItems(list);
  const open = sorted.filter((d) => d.status !== "closed");
  const closed = sorted.filter((d) => d.status === "closed").slice(0, 60);
  await store.put(`defects:ac:${aircraftId}`, JSON.stringify([...open, ...closed]));
}

async function next(store: Store, key: string) {
  const n = Number((await store.get(key)) ?? "0") + 1;
  await store.put(key, String(n));
  return n;
}

export type OpenIndex = Record<string, { aircraftId: number; repairDue: string; due?: string }>;

export async function openIndex(store: Store): Promise<OpenIndex> {
  return JSON.parse((await store.get("defects:open")) ?? "{}") as OpenIndex;
}

export async function addDefect(
  store: Store,
  fault: Fault,
  ac: { id: number; fleetId: number; registration: string },
  input: Omit<Parameters<typeof newDefect>[4], "history">,
) {
  const list = await loadDefects(store, ac.id);
  const n = await next(store, `defects:seq:${ac.id}:${fault.log}`);
  const hilNo = fault.cat === "NOGO" ? 0 : await next(store, `defects:hil:${ac.id}`);
  const d = newDefect(fault, ac, n, hilNo, { ...input, history: list });
  const all = [d, ...list];
  await saveDefects(store, ac.id, all);
  const idx = await openIndex(store);
  idx[d.ref] = { aircraftId: ac.id, repairDue: d.repairDue, ...(d.hil?.due ? { due: d.hil.due } : {}) };
  await store.put("defects:open", JSON.stringify(idx));
  return { defect: d, open: all.filter((x) => x.status !== "closed") };
}

/** HIL repair-interval extension (THM IV-4 5.c): Cat B and C only, one time, up to the maximum repair interval. */
export async function extendHil(store: Store, ref: string, now = new Date()) {
  const idx = await openIndex(store);
  const e = idx[ref];
  if (!e) return { error: "no open item with that reference" };
  const list = await loadDefects(store, e.aircraftId);
  const d = list.find((x) => x.ref === ref);
  if (!d || d.status !== "hil" || !d.hil?.due) return { error: "not a deferred MEL item" };
  if (d.cat !== "B" && d.cat !== "C") return { error: "only Cat B and C items may be extended" };
  if (d.hil.extended) return { error: "already extended once (maximum)" };
  const n = await next(store, `defects:seq:${d.aircraftId}:${d.log}`);
  const extRef = slip(d.log, d.registration, n).ref;
  const due = new Date(Date.parse(d.hil.due) + CAT_DAYS[d.cat] * DAY).toISOString();
  d.hil.extended = { at: now.toISOString(), due, ref: extRef };
  await saveDefects(store, d.aircraftId, list);
  idx[ref] = { ...e, due };
  await store.put("defects:open", JSON.stringify(idx));
  return { defect: d };
}

/** Effective repair interval due (after extension). */
export const hilDue = (d: Defect) => d.hil?.extended?.due ?? d.hil?.due;

/** Close one item (staff) or every item whose repair time has elapsed (auto). Returns closed items per aircraft. */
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
    const nextList: Defect[] = [];
    for (const d of list) {
      if (!refs.includes(d.ref) || d.status === "closed") {
        nextList.push(d);
        continue;
      }
      const n = await next(store, `defects:seq:${aircraftId}:${d.log}`);
      const c = close(d, now, slip(d.log, d.registration, n).ref, opts.ref ? "staff" : "auto");
      closed.push(c);
      nextList.push(c);
    }
    await saveDefects(store, aircraftId, nextList);
    for (const r of refs) delete idx[r];
    out.push({ aircraftId, closed, open: nextList.filter((d) => d.status !== "closed") });
  }
  if (due.length) await store.put("defects:open", JSON.stringify(idx));
  return out;
}

/** I-6 h: deferred items past their (extended) repair interval → the aircraft must be grounded. */
export function overdue(idx: OpenIndex, now = new Date()) {
  return Object.entries(idx).filter(([, v]) => v.due && Date.parse(v.due) < now.getTime());
}

/** I-10: open items whose troubleshooting has lasted more than 15 days. */
export const longOpen = (d: Defect, now = Date.now()) => d.status !== "closed" && now - Date.parse(d.reportedAt) > 15 * DAY;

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
  const cAta = pickCol(header, ["ata", "ata_chapter", "chapter", "jasc", "jasc_code", "ata_code", "fic"]);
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
