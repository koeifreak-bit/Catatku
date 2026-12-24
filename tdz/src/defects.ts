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

import { ATA, ataChapter, ataSection, fmtAta } from "./ata";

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

/** ATA 100 subjects as written in the AML "Subject" box (full chapter list in ata.ts). */
export const ATA_SUBJECT: Record<number, string> = Object.fromEntries([[0, "GENERAL"], ...ATA.map((c) => [c.ch, c.title])]);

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
  // --- further chapters (ATA 100 / iSpec 2200) ---
  { code: "05-01", ata: 5, fic: "0550", log: "AML", title: "Lightning strike reported", cat: "NOGO", repairH: 8, fix: "LIGHTNING STRIKE INSPECTION PERFORMED IAW AMM 05-51-24, NO DAMAGE FOUND", keys: ["lightning"] },
  { code: "05-02", ata: 5, fic: "0550", log: "AML", title: "Bird strike reported", cat: "NOGO", repairH: 6, fix: "BIRD STRIKE INSPECTION PERFORMED IAW AMM 05-51-14, NO DAMAGE FOUND", keys: ["bird strike", "birdstrike"] },
  { code: "21-04", ata: 21, fic: "2130", log: "AML", title: "Cabin pressure controller 1 fault", cat: "C", repairH: 12, etops: true, ops: "Use remaining controller; monitor cabin altitude.", fix: "REPLACED CABIN PRESSURE CONTROLLER 1", keys: ["pressur", "outflow", "cabin altitude", "cpc"] },
  { code: "22-01", ata: 22, fic: "2210", log: "AML", title: "Autopilot 2 inoperative", cat: "C", repairH: 8, ops: "Autoland CAT III not available.", fix: "REPLACED FLIGHT CONTROL COMPUTER 2", keys: ["autopilot", "a/p", "fcc", "fmgc"] },
  { code: "22-02", ata: 22, fic: "2230", log: "AML", title: "Autothrottle / autothrust inoperative", cat: "C", repairH: 8, ops: "Manual thrust; increased crew workload considered.", fix: "REPLACED AUTOTHROTTLE SERVO", keys: ["autothrottle", "autothrust", "a/thr", "a/t "] },
  { code: "22-03", ata: 22, fic: "2220", log: "AML", title: "Yaw damper inoperative", cat: "C", repairH: 8, ops: "Max FL and speed per MEL (O) procedure.", fix: "REPLACED YAW DAMPER ACTUATOR", keys: ["yaw damper"] },
  { code: "23-03", ata: 23, fic: "2310", log: "AML", title: "HF 1 inoperative", cat: "C", repairH: 6, ops: "Not for routes requiring two HF.", fix: "REPLACED HF 1 ANTENNA COUPLER", keys: ["hf ", "high frequency"] },
  { code: "23-04", ata: 23, fic: "2320", log: "AML", title: "SELCAL inoperative", cat: "C", repairH: 4, ops: "Maintain continuous listening watch.", fix: "REPLACED SELCAL DECODER", keys: ["selcal"] },
  { code: "23-05", ata: 23, fic: "2370", log: "AML", title: "Cockpit voice recorder fault", cat: "NOGO", repairH: 6, fix: "REPLACED COCKPIT VOICE RECORDER", keys: ["cvr", "voice recorder"] },
  { code: "23-06", ata: 23, fic: "2360", log: "AML", title: "Static discharger missing", cat: "C", repairH: 2, fix: "INSTALLED NEW STATIC DISCHARGER", keys: ["static wick", "discharger"] },
  { code: "24-02", ata: 24, fic: "2430", log: "AML", title: "Battery charger fault", cat: "C", repairH: 6, fix: "REPLACED BATTERY CHARGER", keys: ["battery", "charger", "tru", "transformer rectifier"] },
  { code: "24-03", ata: 24, fic: "2440", log: "AML", title: "External power receptacle fault", cat: "D", repairH: 4, ops: "Use APU for ground power.", fix: "REPLACED EXTERNAL POWER RECEPTACLE", keys: ["external power", "ground power", "gpu receptacle"] },
  { code: "25-04", ata: 25, fic: "2510", log: "AML", title: "Flight crew seat adjustment inoperative", cat: "C", repairH: 6, fix: "REPAIRED CREW SEAT ADJUSTMENT MECHANISM", keys: ["crew seat", "pilot seat", "captain seat", "fo seat"] },
  { code: "25-05", ata: 25, fic: "2560", log: "AML", title: "Emergency equipment missing / expired (life vest, torch)", cat: "C", repairH: 2, ops: "Seats without life vest blocked.", fix: "REPLACED EMERGENCY EQUIPMENT, CHECKED SERVICEABLE", keys: ["life vest", "lifevest", "torch", "flashlight", "megaphone", "first aid", "emergency equipment", "elt", "fire extinguisher"] },
  { code: "25-06", ata: 25, fic: "2550", log: "AML", title: "Cargo compartment lining damaged", cat: "C", repairH: 6, ops: "Affected cargo compartment not used.", fix: "REPAIRED CARGO LINER PANEL", keys: ["cargo liner", "lining", "cargo panel"] },
  { code: "25-07", ata: 25, fic: "2540", log: "CML", title: "Lavatory mirror / fitting damaged", cat: "NAI", repairH: 4, fix: "REPLACED LAVATORY FITTING", keys: ["mirror", "soap", "lavatory door", "tissue"] },
  { code: "25-08", ata: 25, fic: "2520", log: "CML", title: "Overhead bin latch broken", cat: "NAI", repairH: 3, ops: "Bin placarded, not used.", fix: "REPLACED OVERHEAD BIN LATCH", keys: ["bin", "stowage", "overhead"] },
  { code: "26-02", ata: 26, fic: "2610", log: "AML", title: "Engine fire detection loop fault", cat: "NOGO", repairH: 8, fix: "REPLACED ENGINE FIRE DETECTION LOOP", keys: ["fire loop", "fire detection", "fire warning"] },
  { code: "26-03", ata: 26, fic: "2615", log: "AML", title: "Lavatory smoke detector inoperative", cat: "NOGO", repairH: 4, fix: "REPLACED LAVATORY SMOKE DETECTOR", keys: ["lavatory smoke", "lav smoke"] },
  { code: "27-02", ata: 27, fic: "2740", log: "AML", title: "Stabilizer trim fault", cat: "NOGO", repairH: 24, fix: "REPLACED STABILIZER TRIM MOTOR", keys: ["stab trim", "stabilizer trim", "pitch trim"] },
  { code: "27-03", ata: 27, fic: "2760", log: "AML", title: "Speed brake / spoiler fault", cat: "C", repairH: 12, ops: "Spoiler panel deactivated and stowed; landing distance increased.", fix: "REPLACED SPOILER ACTUATOR", keys: ["speed brake", "speedbrake", "ground spoiler"] },
  { code: "27-04", ata: 27, fic: "2780", log: "AML", title: "Slat asymmetry / fault", cat: "NOGO", repairH: 36, fix: "REPLACED SLAT POSITION SENSOR", keys: ["slat"] },
  { code: "28-02", ata: 28, fic: "2840", log: "AML", title: "Fuel quantity indication inoperative (one tank)", cat: "C", repairH: 12, maint: "Fuel quantity verified by dipstick / MLI", ops: "Verify fuel quantity by measuring stick before each departure.", fix: "REPLACED FUEL QUANTITY PROBE", keys: ["fuel quantity", "fqi", "fuel indication"] },
  { code: "28-03", ata: 28, fic: "2820", log: "AML", title: "Fuel crossfeed valve inoperative", cat: "C", repairH: 12, etops: true, maint: "Valve secured closed", fix: "REPLACED CROSSFEED VALVE ACTUATOR", keys: ["crossfeed", "cross feed"] },
  { code: "29-02", ata: 29, fic: "2920", log: "AML", title: "PTU / standby hydraulic pump fault", cat: "C", repairH: 12, etops: true, fix: "REPLACED POWER TRANSFER UNIT", keys: ["ptu", "standby pump", "rat", "electric pump"] },
  { code: "29-03", ata: 29, fic: "2930", log: "AML", title: "Hydraulic quantity indication inoperative", cat: "C", repairH: 6, maint: "Quantity verified at reservoir sight gauge", fix: "REPLACED HYDRAULIC QUANTITY INDICATOR", keys: ["hyd quantity", "hydraulic quantity", "hyd qty"] },
  { code: "30-02", ata: 30, fic: "3040", log: "AML", title: "Windshield heat inoperative", cat: "C", repairH: 8, ops: "No dispatch into known icing; FL limits per MEL.", fix: "REPLACED WINDOW HEAT CONTROLLER", keys: ["window heat", "windshield heat"] },
  { code: "30-03", ata: 30, fic: "3030", log: "AML", title: "Pitot probe heat inoperative", cat: "C", repairH: 6, ops: "No dispatch into known or forecast icing.", fix: "REPLACED PITOT PROBE HEATER", keys: ["probe heat", "pitot heat"] },
  { code: "30-04", ata: 30, fic: "3020", log: "AML", title: "Engine intake anti-ice valve fault", cat: "C", repairH: 8, maint: "Valve locked open", ops: "Thrust/fuel penalty with valve locked open.", fix: "REPLACED NACELLE ANTI-ICE VALVE", keys: ["nacelle anti", "engine anti", "cowl anti"] },
  { code: "31-02", ata: 31, fic: "3130", log: "AML", title: "Flight data recorder fault", cat: "NOGO", repairH: 6, fix: "REPLACED FLIGHT DATA RECORDER", keys: ["fdr", "flight data recorder", "dfdr"] },
  { code: "31-03", ata: 31, fic: "3160", log: "AML", title: "Display unit flickering", cat: "C", repairH: 6, fix: "REPLACED DISPLAY UNIT", keys: ["display", "flicker", "du ", "pfd", "nd ", "ecam", "eicas"] },
  { code: "31-04", ata: 31, fic: "3150", log: "AML", title: "Master caution / warning light inoperative", cat: "C", repairH: 3, fix: "REPLACED MASTER CAUTION LAMP", keys: ["master caution", "master warning"] },
  { code: "32-04", ata: 32, fic: "3240", log: "AML", title: "Brake temperature indication inoperative", cat: "C", repairH: 6, maint: "Brake temperature checked manually", ops: "Observe brake cooling times.", fix: "REPLACED BRAKE TEMPERATURE SENSOR", keys: ["brake temp"] },
  { code: "32-05", ata: 32, fic: "3260", log: "AML", title: "Landing gear position indication fault", cat: "NOGO", repairH: 8, fix: "REPLACED GEAR PROXIMITY SENSOR", keys: ["gear indication", "gear position", "gear unsafe", "three green"] },
  { code: "32-06", ata: 32, fic: "3210", log: "AML", title: "Main gear shock strut low / leaking", cat: "NOGO", repairH: 6, fix: "SERVICED MLG SHOCK STRUT NITROGEN AND OIL", keys: ["shock strut", "strut", "oleo"] },
  { code: "33-05", ata: 33, fic: "3350", log: "AML", title: "Emergency escape path lighting inoperative", cat: "NOGO", repairH: 4, fix: "REPLACED EMERGENCY LIGHT POWER SUPPLY", keys: ["escape path", "floor path", "emergency light"] },
  { code: "33-06", ata: 33, fic: "3340", log: "AML", title: "Anti-collision / strobe light inoperative", cat: "C", repairH: 3, ops: "Night ops per MEL (O) procedure.", fix: "REPLACED STROBE LIGHT POWER SUPPLY", keys: ["strobe", "anti-collision", "anticollision", "beacon"] },
  { code: "33-07", ata: 33, fic: "3310", log: "AML", title: "Cockpit dome / panel lighting inoperative", cat: "D", repairH: 3, fix: "REPLACED PANEL LIGHTING DIMMER", keys: ["dome light", "panel light", "flood light", "integral light"] },
  { code: "34-04", ata: 34, fic: "3440", log: "AML", title: "TCAS inoperative", cat: "C", repairH: 8, ops: "Not for airspace requiring TCAS II.", fix: "REPLACED TCAS COMPUTER", keys: ["tcas"] },
  { code: "34-05", ata: 34, fic: "3440", log: "AML", title: "EGPWS inoperative", cat: "C", repairH: 8, fix: "REPLACED EGPWS COMPUTER", keys: ["egpws", "gpws", "terrain"] },
  { code: "34-06", ata: 34, fic: "3430", log: "AML", title: "ILS receiver 1 inoperative", cat: "C", repairH: 6, ops: "CAT II / III not available.", fix: "REPLACED ILS RECEIVER 1", keys: ["ils", "localizer", "glide slope", "glideslope", "mmr"] },
  { code: "34-07", ata: 34, fic: "3450", log: "AML", title: "DME 2 inoperative", cat: "C", repairH: 6, fix: "REPLACED DME INTERROGATOR 2", keys: ["dme"] },
  { code: "34-08", ata: 34, fic: "3460", log: "AML", title: "FMC / MCDU fault", cat: "C", repairH: 8, etops: true, fix: "REPLACED MCDU", keys: ["fmc", "mcdu", "cdu", "fms"] },
  { code: "34-09", ata: 34, fic: "3410", log: "AML", title: "Air data computer / airspeed disagree", cat: "NOGO", repairH: 12, fix: "REPLACED PITOT PROBE AND FLUSHED PITOT LINES, LEAK CHECK SATISFACTORY", keys: ["airspeed disagree", "ias disagree", "unreliable airspeed", "adc", "air data"] },
  { code: "35-02", ata: 35, fic: "3520", log: "AML", title: "Passenger oxygen mask door open / deployed", cat: "C", repairH: 3, ops: "Affected seat row blocked.", fix: "RESTOWED PASSENGER OXYGEN MASKS, DOOR LATCHED", keys: ["oxygen mask", "mask door", "pso"] },
  { code: "35-03", ata: 35, fic: "3530", log: "AML", title: "Portable oxygen bottle low pressure", cat: "C", repairH: 2, fix: "REPLACED PORTABLE OXYGEN BOTTLE", keys: ["portable oxygen", "po2"] },
  { code: "36-02", ata: 36, fic: "3610", log: "AML", title: "Bleed duct leak / overheat", cat: "NOGO", repairH: 18, fix: "REPLACED BLEED DUCT CLAMP AND SEAL, LEAK CHECK SATISFACTORY", keys: ["duct leak", "bleed leak", "overheat"] },
  { code: "38-03", ata: 38, fic: "3830", log: "CML", title: "Waste tank full indication / vacuum generator fault", cat: "C", repairH: 8, ops: "Lavatories limited per MEL.", fix: "REPLACED VACUUM GENERATOR", keys: ["waste tank", "vacuum generator"] },
  { code: "44-01", ata: 44, fic: "4420", log: "CML", title: "In-flight entertainment system inoperative", cat: "NAI", repairH: 6, fix: "RESET AND REPLACED IFE HEAD-END SERVER", keys: ["ife system", "in-flight entertainment", "seat monitor", "avod"] },
  { code: "44-02", ata: 44, fic: "4430", log: "CML", title: "Cabin Wi-Fi inoperative", cat: "NAI", repairH: 4, fix: "REPLACED CABIN WIRELESS ACCESS POINT", keys: ["wifi", "wi-fi", "wireless"] },
  { code: "46-01", ata: 46, fic: "4620", log: "AML", title: "EFB mount / power fault", cat: "C", repairH: 4, ops: "Use portable EFB on internal battery / paper backup.", fix: "REPLACED EFB POWER MODULE", keys: ["efb", "electronic flight bag", "tablet"] },
  { code: "47-01", ata: 47, fic: "4710", log: "AML", title: "Nitrogen generation system inoperative", cat: "C", repairH: 12, fix: "REPLACED AIR SEPARATION MODULE", keys: ["nitrogen", "inert", "ngs", "fuel tank inerting"] },
  { code: "49-02", ata: 49, fic: "4950", log: "AML", title: "APU bleed air inoperative", cat: "C", repairH: 12, etops: true, ops: "Engine start with ground air (ASU); packs from engine bleed.", fix: "REPLACED APU BLEED VALVE", keys: ["apu bleed"] },
  { code: "49-03", ata: 49, fic: "4990", log: "AML", title: "APU oil low / leak", cat: "C", repairH: 8, etops: true, maint: "APU deactivated", fix: "REPLACED APU OIL SEAL, REPLENISHED OIL", keys: ["apu oil"] },
  { code: "52-02", ata: 52, fic: "5230", log: "AML", title: "Cargo door seal damaged", cat: "NOGO", repairH: 8, fix: "REPLACED CARGO DOOR SEAL", keys: ["cargo door", "door seal"] },
  { code: "52-03", ata: 52, fic: "5270", log: "AML", title: "Door warning indication fault", cat: "C", repairH: 4, maint: "Door verified closed and locked visually", fix: "REPLACED DOOR PROXIMITY SENSOR", keys: ["door warning", "door indication", "door light"] },
  { code: "53-01", ata: 53, fic: "5310", log: "AML", title: "Fuselage dent / damage (ground handling)", cat: "NOGO", repairH: 24, fix: "DAMAGE ASSESSED WITHIN SRM LIMITS, DAMAGE CHART UPDATED", keys: ["dent", "fuselage damage", "hit by", "ground equipment", "catering truck"] },
  { code: "55-01", ata: 55, fic: "5540", log: "AML", title: "Rudder / elevator surface damage", cat: "NOGO", repairH: 24, fix: "DAMAGE ASSESSED WITHIN SRM LIMITS", keys: ["rudder damage", "elevator damage"] },
  { code: "57-01", ata: 57, fic: "5730", log: "AML", title: "Winglet / wing tip damage", cat: "NOGO", repairH: 24, fix: "WINGLET DAMAGE ASSESSED, TEMPORARY REPAIR IAW SRM", keys: ["winglet", "wing tip", "wingtip", "sharklet"] },
  { code: "57-02", ata: 57, fic: "5740", log: "AML", title: "Leading edge erosion / missing seal (CDL)", cat: "C", repairH: 6, ops: "CDL performance penalty applied.", fix: "REPLACED LEADING EDGE SEAL", keys: ["leading edge", "erosion", "cdl", "missing panel"] },
  { code: "61-01", ata: 61, fic: "6120", log: "AML", title: "Propeller de-ice / control fault (turboprop)", cat: "NOGO", repairH: 12, fix: "REPLACED PROPELLER ELECTRONIC CONTROL", keys: ["propeller", "prop ", "pec", "feather"] },
  { code: "71-02", ata: 71, fic: "7110", log: "AML", title: "Engine cowling latch damaged", cat: "NOGO", repairH: 4, fix: "REPLACED FAN COWL LATCH", keys: ["cowl latch", "fan cowl", "latch"] },
  { code: "73-02", ata: 73, fic: "7330", log: "AML", title: "Fuel flow indication inoperative", cat: "C", repairH: 6, fix: "REPLACED FUEL FLOW TRANSMITTER", keys: ["fuel flow"] },
  { code: "74-01", ata: 74, fic: "7420", log: "AML", title: "Igniter / ignition channel fault", cat: "C", repairH: 6, ops: "Continuous ignition not available on affected channel.", fix: "REPLACED IGNITER PLUG", keys: ["igniter", "ignition", "ignitor"] },
  { code: "75-01", ata: 75, fic: "7530", log: "AML", title: "Engine bleed / VSV control fault", cat: "C", repairH: 12, fix: "REPLACED VARIABLE BLEED VALVE ACTUATOR", keys: ["vsv", "vbv", "compressor control", "stall"] },
  { code: "77-01", ata: 77, fic: "7720", log: "AML", title: "EGT indication inoperative", cat: "NOGO", repairH: 6, fix: "REPLACED EGT THERMOCOUPLE HARNESS", keys: ["egt", "itt", "exhaust temperature"] },
  { code: "77-02", ata: 77, fic: "7730", log: "AML", title: "Engine vibration monitoring inoperative", cat: "C", repairH: 6, fix: "REPLACED ENGINE VIBRATION MONITORING UNIT", keys: ["vibration monitor", "evm", "avm"] },
  { code: "78-01", ata: 78, fic: "7830", log: "AML", title: "Thrust reverser inoperative (deactivated)", cat: "C", repairH: 24, maint: "Thrust reverser deactivated and locked IAW MEL (M) procedure", ops: "Landing distance per MEL; no reverse thrust on affected engine.", fix: "REPLACED THRUST REVERSER HYDRAULIC CONTROL UNIT, REVERSER REACTIVATED", keys: ["reverser", "thrust reverse", "t/r"] },
  { code: "79-01", ata: 79, fic: "7930", log: "AML", title: "Engine oil pressure indication fault", cat: "NOGO", repairH: 6, fix: "REPLACED OIL PRESSURE TRANSMITTER", keys: ["oil pressure", "oil press"] },
  { code: "79-02", ata: 79, fic: "7910", log: "AML", title: "Engine oil consumption high (repeated uplift)", cat: "NOGO", repairH: 12, fix: "OIL CONSUMPTION CHECK PERFORMED, LEAK RECTIFIED", keys: ["oil consumption", "oil uplift"] },
  { code: "80-01", ata: 80, fic: "8010", log: "AML", title: "Engine start valve inoperative", cat: "C", repairH: 8, maint: "Start valve manually operated IAW MEL (M) procedure", ops: "Manual start valve operation by ground engineer.", fix: "REPLACED ENGINE STARTER VALVE", keys: ["start valve", "starter valve", "starter"] },
  { code: "00-00", ata: 0, fic: "0000", log: "AML", title: "Other (describe)", cat: "C", repairH: 24, fix: "TROUBLESHOOTING PERFORMED, FAULT RECTIFIED", keys: [] },
];

/**
 * "Other" write-up for any ATA chapter/section: code "O-21-50" (chapter 21, section 50). Assessment by the chapter
 * default (e.g. cabin chapters NAI in the CML, structures and engines NO-GO until inspected).
 */
export function otherFault(chapter: number, section = "00"): Fault | undefined {
  const c = ataChapter(chapter);
  if (!c) return undefined;
  const sec = c.sections[section] ? section : "00";
  const secTitle = c.sections[sec]!;
  return {
    code: `O-${fmtAta(chapter)}-${sec}`,
    ata: chapter,
    fic: `${fmtAta(chapter)}${sec}`,
    log: c.other.log,
    title: `${c.title.charAt(0) + c.title.slice(1).toLowerCase()}${sec !== "00" ? `: ${secTitle}` : ""} (other)`,
    cat: c.other.cat,
    repairH: c.other.cat === "NOGO" ? 24 : 12,
    fix: "TROUBLESHOOTING PERFORMED IAW TSM, FAULT RECTIFIED",
    keys: [],
  };
}

export function faultByCode(code: string): Fault | undefined {
  const m = code.match(/^O-(\d{2})-(\d{2})$/);
  if (m) return otherFault(Number(m[1]), m[2]);
  return FAULTS.find((f) => f.code === code);
}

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

/** Keyword at the start of a word ("light" must not match "flight"). */
const wordHit = (text: string, k: string) => new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}`).test(text);

/** Map one real report (ATA chapter, 4-digit FIC / JASC code, free text) to a catalogue fault. */
export function matchFault(ataRaw: string, text: string): Fault | undefined {
  const digits = ataRaw.match(/\d+/)?.[0] ?? "";
  const ata = digits ? Number(digits.padStart(2, "0").slice(0, 2)) : NaN;
  const fic = digits.length >= 4 ? digits.slice(0, 4) : "";
  const t = ` ${text.toLowerCase()} `;
  const hit = (pool: Fault[]) => {
    let best: Fault | undefined;
    let len = 0;
    for (const f of pool) for (const k of f.keys) if (k.length > len && wordHit(t, k)) (best = f), (len = k.length);
    return best;
  };
  const inSection = fic ? FAULTS.filter((f) => f.fic === fic) : [];
  const inChapter = Number.isFinite(ata) ? FAULTS.filter((f) => f.ata === ata) : [];
  return (
    hit(inSection) ??
    hit(inChapter) ??
    (Number.isFinite(ata) ? undefined : hit(FAULTS)) ??
    inSection[0] ??
    (Number.isFinite(ata) && ataChapter(ata) ? otherFault(ata, fic ? fic.slice(2) : "00") : inChapter[0])
  );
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
