/**
 * ATA 100 / iSpec 2200 chapter and section reference used for AML/CML subjects and FIC
 * (Fault Identification Code = chapter + section, e.g. 4910 = APU power plant).
 */

export interface AtaChapter {
  ch: number;
  title: string;
  /** Section number (two digits) → title. "00" = general. */
  sections: Record<string, string>;
  /** Default assessment for an "other" write-up in this chapter (MCC may change it). */
  other: { cat: "C" | "D" | "NAI" | "NOGO"; log: "AML" | "CML" };
}

const ch = (n: number, title: string, sections: [string, string][], other: AtaChapter["other"] = { cat: "C", log: "AML" }): AtaChapter => ({
  ch: n,
  title,
  sections: Object.fromEntries([["00", "General"], ...sections]),
  other,
});

const NOGO = { cat: "NOGO", log: "AML" } as const;
const CABIN = { cat: "NAI", log: "CML" } as const;

export const ATA: AtaChapter[] = [
  ch(5, "TIME LIMITS / MAINTENANCE CHECKS", [["10", "Time limits"], ["20", "Scheduled maintenance checks"], ["50", "Unscheduled maintenance checks (hard landing, lightning strike, bird strike)"]], NOGO),
  ch(12, "SERVICING", [["10", "Replenishing"], ["20", "Scheduled servicing"], ["30", "Unscheduled servicing"]]),
  ch(21, "AIR CONDITIONING", [["10", "Compression"], ["20", "Distribution"], ["30", "Pressurization control"], ["40", "Heating"], ["50", "Cooling (packs)"], ["60", "Temperature control"], ["70", "Moisture / air contaminant control"]]),
  ch(22, "AUTO FLIGHT", [["10", "Autopilot"], ["20", "Speed / attitude correction (yaw damper)"], ["30", "Auto throttle / autothrust"], ["40", "System monitor"], ["50", "Aerodynamic load alleviating"]]),
  ch(23, "COMMUNICATIONS", [["10", "Speech communications (HF / VHF)"], ["15", "SATCOM"], ["20", "Data transmission and automatic calling (ACARS / SELCAL)"], ["30", "Passenger address and entertainment"], ["40", "Interphone"], ["50", "Audio integrating"], ["60", "Static discharging"], ["70", "Audio and video monitoring (CVR)"], ["80", "Integrated automatic tuning"]]),
  ch(24, "ELECTRICAL POWER", [["10", "Generator drive (IDG / CSD)"], ["20", "AC generation"], ["30", "DC generation (TRU / battery)"], ["40", "External power"], ["50", "AC electrical load distribution"], ["60", "DC electrical load distribution"]]),
  ch(25, "EQUIPMENT / FURNISHINGS", [["10", "Flight compartment"], ["20", "Passenger compartment"], ["30", "Galley"], ["40", "Lavatories"], ["50", "Cargo compartments"], ["60", "Emergency equipment"], ["70", "Accessory compartments"], ["80", "Insulation"]], CABIN),
  ch(26, "FIRE PROTECTION", [["10", "Detection"], ["15", "Smoke detection"], ["20", "Extinguishing"], ["30", "Explosion suppression"]], NOGO),
  ch(27, "FLIGHT CONTROLS", [["10", "Aileron and tab"], ["20", "Rudder and tab"], ["30", "Elevator and tab"], ["40", "Horizontal stabilizer (trim)"], ["50", "Flaps"], ["60", "Spoilers / speed brakes"], ["70", "Gust lock and dampener"], ["80", "Lift augmenting (slats)"], ["90", "Fly-by-wire computers"]], NOGO),
  ch(28, "FUEL", [["10", "Storage"], ["20", "Distribution (pumps / valves)"], ["30", "Dump / jettison"], ["40", "Indicating"]]),
  ch(29, "HYDRAULIC POWER", [["10", "Main"], ["20", "Auxiliary (PTU / RAT / standby)"], ["30", "Indicating"]], NOGO),
  ch(30, "ICE AND RAIN PROTECTION", [["10", "Airfoil"], ["20", "Air intakes"], ["30", "Pitot and static"], ["40", "Windows, windshields and doors"], ["50", "Antennas and radomes"], ["60", "Propellers / rotors"], ["70", "Water lines"], ["80", "Detection"]]),
  ch(31, "INDICATING / RECORDING SYSTEMS", [["10", "Instrument and control panels"], ["20", "Independent instruments (clock)"], ["30", "Recorders (FDR / QAR)"], ["40", "Central computers"], ["50", "Central warning systems"], ["60", "Central display systems"], ["70", "Automatic data reporting (printer)"]]),
  ch(32, "LANDING GEAR", [["10", "Main gear and doors"], ["20", "Nose gear and doors"], ["30", "Extension and retraction"], ["40", "Wheels and brakes"], ["50", "Steering"], ["60", "Position and warning"], ["70", "Supplementary gear (tail skid)"]], NOGO),
  ch(33, "LIGHTS", [["10", "Flight compartment"], ["20", "Passenger compartment"], ["30", "Cargo and service compartments"], ["40", "Exterior"], ["50", "Emergency lighting"]]),
  ch(34, "NAVIGATION", [["10", "Flight environment data (ADC / pitot-static)"], ["20", "Attitude and direction (IRS / ADIRU)"], ["30", "Landing and taxiing aids (ILS / MLS)"], ["40", "Independent position determining (WXR / TCAS / EGPWS)"], ["50", "Dependent position determining (VOR / DME / ATC / GPS)"], ["60", "Flight management computing (FMS)"]]),
  ch(35, "OXYGEN", [["10", "Crew"], ["20", "Passenger"], ["30", "Portable"]], NOGO),
  ch(36, "PNEUMATIC", [["10", "Distribution (bleed)"], ["20", "Indicating"]]),
  ch(38, "WATER / WASTE", [["10", "Potable"], ["20", "Wash"], ["30", "Waste disposal (toilets)"], ["40", "Air supply"]], { cat: "D", log: "CML" }),
  ch(44, "CABIN SYSTEMS", [["10", "Cabin core system"], ["20", "In-flight entertainment"], ["30", "External communication (Wi-Fi)"], ["40", "Cabin mass memory"], ["50", "Cabin monitoring"], ["60", "Miscellaneous cabin systems"]], CABIN),
  ch(45, "CENTRAL MAINTENANCE SYSTEM", [["10", "Central maintenance computer"], ["20", "Fault reporting / BITE"]], { cat: "D", log: "AML" }),
  ch(46, "INFORMATION SYSTEMS", [["10", "Airplane general information systems"], ["20", "Flight deck information systems (EFB)"], ["30", "Maintenance information systems"], ["40", "Passenger cabin information systems"]]),
  ch(47, "INERT GAS SYSTEM", [["10", "Generation / storage"], ["20", "Distribution"], ["30", "Control"], ["40", "Indicating"]]),
  ch(49, "AIRBORNE AUXILIARY POWER", [["10", "Power plant"], ["20", "Engine"], ["30", "Engine fuel and control"], ["40", "Ignition / starting"], ["50", "Air (APU bleed)"], ["60", "Engine controls"], ["70", "Indicating"], ["80", "Exhaust"], ["90", "Oil"]]),
  ch(51, "STANDARD PRACTICES / STRUCTURES", [["10", "Investigation, clean-up and aerodynamic smoothness"], ["70", "Repairs"], ["80", "Electrical bonding"]], NOGO),
  ch(52, "DOORS", [["10", "Passenger / crew"], ["20", "Emergency exit"], ["30", "Cargo"], ["40", "Service and miscellaneous"], ["50", "Fixed interior"], ["60", "Entrance stairs"], ["70", "Door warning"], ["80", "Landing gear doors"]], NOGO),
  ch(53, "FUSELAGE", [["10", "Forward section"], ["30", "Centre section"], ["50", "Aft section"], ["60", "Tail cone"]], NOGO),
  ch(54, "NACELLES / PYLONS", [["10", "Nacelle section"], ["50", "Pylon"]], NOGO),
  ch(55, "STABILIZERS", [["10", "Horizontal stabilizer"], ["20", "Elevator"], ["30", "Vertical stabilizer"], ["40", "Rudder"]], NOGO),
  ch(56, "WINDOWS", [["10", "Flight compartment"], ["20", "Passenger compartment"], ["30", "Door"], ["40", "Inspection and observation"]], NOGO),
  ch(57, "WINGS", [["10", "Centre wing"], ["20", "Outer wing"], ["30", "Wing tip / winglet"], ["40", "Leading edge"], ["50", "Trailing edge"], ["60", "Ailerons"], ["70", "Spoilers"]], NOGO),
  ch(61, "PROPELLERS", [["10", "Propeller assembly"], ["20", "Controlling"], ["30", "Braking"], ["40", "Indicating"]], NOGO),
  ch(71, "POWER PLANT", [["10", "Cowling"], ["20", "Mounts"], ["30", "Fireseals"], ["50", "Electrical harness"], ["60", "Air intakes"], ["70", "Engine drains"]], NOGO),
  ch(72, "ENGINE", [["10", "Reduction gear (turboprop)"], ["20", "Air inlet section (fan)"], ["30", "Compressor section"], ["40", "Combustion section"], ["50", "Turbine section"], ["60", "Accessory drives"], ["70", "By-pass section"]], NOGO),
  ch(73, "ENGINE FUEL AND CONTROL", [["10", "Distribution"], ["20", "Controlling (FADEC / EEC)"], ["30", "Indicating"]], NOGO),
  ch(74, "IGNITION", [["10", "Electrical power supply"], ["20", "Distribution"], ["30", "Switching"]]),
  ch(75, "AIR (ENGINE)", [["10", "Engine anti-icing"], ["20", "Cooling"], ["30", "Compressor control (bleed valves / VSV)"], ["40", "Indicating"]]),
  ch(76, "ENGINE CONTROLS", [["10", "Power control"], ["20", "Emergency shutdown"]], NOGO),
  ch(77, "ENGINE INDICATING", [["10", "Power (N1 / N2 / torque)"], ["20", "Temperature (EGT / ITT)"], ["30", "Analyzers (vibration)"], ["40", "Integrated engine instrument systems"]]),
  ch(78, "EXHAUST", [["10", "Collector / nozzle"], ["20", "Noise suppressor"], ["30", "Thrust reverser"], ["40", "Supplementary air"]]),
  ch(79, "OIL", [["10", "Storage"], ["20", "Distribution"], ["30", "Indicating"]], NOGO),
  ch(80, "STARTING", [["10", "Cranking (starter / start valve)"]]),
];

export const ataChapter = (n: number) => ATA.find((c) => c.ch === n);
export const ataTitle = (n: number) => ataChapter(n)?.title ?? "GENERAL";
export const ataSection = (n: number, sec: string) => ataChapter(n)?.sections[sec];
export const fmtAta = (n: number) => String(n).padStart(2, "0");
