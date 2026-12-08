/**
 * "JD match": scores a pasted job description against your profile (cv.md skills + work/project
 * bullets, and the seniority, location, pay and work-authorization rules in career-ops'
 * modes/_profile.md). Exported to the dashboard by `npm run sync` as feed.profile.
 *
 * Rule-based, not an AI evaluation: a career-ops score always replaces it. Same 1-5 scale and bands
 * as career-ops (4.5+ strong, 4.0-4.4 apply, 3.5-3.9 maybe, below 3.5 skip).
 *
 * Plain ESM (only imports src/config.js, also plain) so Node tests can load it directly. Target-role keywords,
 * labels and the pay / years / graduation fallbacks come from your settings (src/config.js).
 */
import { config, keywordRe } from './config.js';

/* ---------- skill vocabulary (embedded / robotics, with spelling variants) ---------- */

// family: related skills give partial credit (Zephyr when they ask for FreeRTOS).
// cs: case-sensitive (short tokens like C, CAN, ARM, ROS).
const SKILLS = [
  // languages
  { id: 'c', label: 'C', re: /(?<![\w+#/-])C(?![+#\w])|\bembedded C\b|\bANSI C\b/, cs: true, family: 'c-cpp' },
  { id: 'cpp', label: 'C++', re: /C\+\+|\bcpp\b/i, family: 'c-cpp' },
  { id: 'python', label: 'Python', re: /\bpython\b/i, family: 'scripting' },
  { id: 'rust', label: 'Rust', re: /\brust\b/i, family: 'c-cpp' },
  { id: 'asm', label: 'Assembly', re: /\bassembly\b|\basm\b/i },
  { id: 'matlab', label: 'MATLAB', re: /\bmatlab\b/i, family: 'matlab' },
  { id: 'simulink', label: 'Simulink', re: /\bsimulink\b/i, family: 'matlab' },
  { id: 'bash', label: 'Shell scripting', re: /\bbash\b|shell script/i, family: 'scripting' },
  { id: 'hdl', label: 'Verilog / VHDL', re: /\bverilog\b|\bvhdl\b|systemverilog/i },
  { id: 'java', label: 'Java', re: /\bjava\b(?!script)/i, web: true },
  { id: 'js', label: 'JavaScript / TypeScript', re: /javascript|typescript|\bnode\.?js\b/i, web: true },
  // RTOS / OS
  { id: 'rtos', label: 'RTOS', re: /\bRTOS\b|real[- ]time operating system/i, family: 'rtos' },
  { id: 'freertos', label: 'FreeRTOS', re: /free[- ]?rtos/i, family: 'rtos' },
  { id: 'zephyr', label: 'Zephyr', re: /\bzephyr\b/i, family: 'rtos' },
  { id: 'qnx', label: 'QNX', re: /\bqnx\b/i, family: 'rtos' },
  { id: 'threadx', label: 'ThreadX / VxWorks', re: /threadx|azure rtos|vxworks|\bsafertos\b/i, family: 'rtos' },
  { id: 'emblinux', label: 'Embedded Linux', re: /embedded linux|\byocto\b|buildroot|petalinux/i, family: 'linux' },
  { id: 'linux', label: 'Linux', re: /\blinux\b/i, family: 'linux' },
  { id: 'kernel', label: 'Linux kernel / drivers', re: /\bkernel\b/i, family: 'linux' },
  { id: 'baremetal', label: 'Bare-metal', re: /bare[- ]?metal/i, family: 'rtos' },
  // microcontrollers
  { id: 'mcu', label: 'Microcontrollers', re: /micro-?controllers?|\bMCUs?\b|\bSoCs?\b/i, family: 'mcu' },
  { id: 'arm', label: 'ARM Cortex', re: /\bcortex[- ]?[amr]\d*|\bARM\b/i, family: 'mcu' },
  { id: 'stm32', label: 'STM32', re: /\bstm32/i, family: 'mcu' },
  { id: 'esp32', label: 'ESP32', re: /\besp32|\besp8266/i, family: 'mcu' },
  { id: 'nordic', label: 'Nordic nRF', re: /\bnrf5\d|\bnordic\b/i, family: 'mcu' },
  { id: 'nxp', label: 'NXP / TI MCUs', re: /\bnxp\b|\bi\.?mx\b|kinetis|msp430|\bc2000\b|\btms320/i, family: 'mcu' },
  { id: 'riscv', label: 'RISC-V', re: /risc[- ]?v\b/i, family: 'mcu' },
  { id: 'arduino', label: 'Arduino / AVR', re: /\barduino\b|\bavr\b/i, family: 'mcu' },
  { id: 'dsp', label: 'DSP', re: /\bDSPs?\b|digital signal processing/i },
  { id: 'fpga', label: 'FPGA', re: /\bfpgas?\b/i },
  // protocols / buses
  { id: 'spi', label: 'SPI', re: /\bSPI\b/, cs: true, family: 'serial' },
  { id: 'i2c', label: 'I2C', re: /\bI2C\b|\bI²C\b|\bIIC\b/i, family: 'serial' },
  { id: 'uart', label: 'UART / serial', re: /\bUART\b|\bUSART\b|\bserial\b/i, family: 'serial' },
  { id: 'can', label: 'CAN', re: /\bCAN(?:[- ]?FD| ?bus)?\b|\bCANopen\b/, cs: true, family: 'fieldbus' },
  { id: 'lin', label: 'LIN', re: /\bLIN\b(?: bus)?/, cs: true, family: 'fieldbus' },
  { id: 'rs485', label: 'RS-485 / RS-232', re: /\bRS[- ]?(?:485|422|232)\b/i, family: 'fieldbus' },
  { id: 'modbus', label: 'Modbus', re: /\bmodbus\b/i, family: 'fieldbus' },
  { id: 'ethernet', label: 'Ethernet', re: /\bethernet\b|\bEtherCAT\b/i, family: 'network' },
  { id: 'tcpip', label: 'TCP/IP networking', re: /\bTCP\/?IP\b|\bTCP\b|\bUDP\b|networking stack/i, family: 'network' },
  { id: 'usb', label: 'USB', re: /\bUSB\b/, cs: true },
  { id: 'pcie', label: 'PCIe', re: /\bPCIe?\b/i },
  { id: 'ble', label: 'Bluetooth / BLE', re: /\bBLE\b|bluetooth/i, family: 'wireless' },
  { id: 'wifi', label: 'Wi-Fi', re: /\bwi-?fi\b|802\.11/i, family: 'wireless' },
  { id: 'lora', label: 'LoRa / Zigbee / cellular', re: /\blora(?:wan)?\b|\bzigbee\b|\bthread\b(?= protocol)|\bLTE\b|\bcellular\b/i, family: 'wireless' },
  { id: 'mqtt', label: 'MQTT', re: /\bmqtt\b/i, family: 'network' },
  { id: 'mipi', label: 'MIPI CSI', re: /\bMIPI\b|\bCSI-?2\b/i },
  // firmware concepts
  { id: 'firmware', label: 'Firmware development', re: /\bfirmware\b/i, family: 'firmware' },
  { id: 'embedded', label: 'Embedded systems', re: /\bembedded\b/i, family: 'firmware' },
  { id: 'drivers', label: 'Device drivers', re: /device drivers?|\bdrivers?\b|\bBSP\b|board support/i, family: 'firmware' },
  { id: 'bootloader', label: 'Bootloaders', re: /boot-?loaders?|\bbring-?up\b/i, family: 'firmware' },
  { id: 'interrupts', label: 'Interrupts / DMA', re: /\binterrupts?\b|\bISRs?\b|\bDMA\b/i, family: 'firmware' },
  { id: 'lowpower', label: 'Low-power / memory-constrained', re: /low[- ]power|power management|memory[- ]constrained|resource[- ]constrained/i, family: 'firmware' },
  { id: 'realtime', label: 'Real-time systems', re: /real[- ]time/i, family: 'rtos' },
  { id: 'concurrency', label: 'Multithreading / concurrency', re: /multi-?thread|concurren|\bscheduling\b|\bscheduler\b/i, family: 'rtos' },
  { id: 'debugging', label: 'Debugging / root cause', re: /\bdebug|root[- ]cause|troubleshoot/i, family: 'debug' },
  { id: 'jtag', label: 'JTAG / SWD / GDB', re: /\bJTAG\b|\bSWD\b|\bGDB\b|\bLauterbach\b|\bdebuggers?\b/i, family: 'debug' },
  { id: 'scope', label: 'Oscilloscope / logic analyzer', re: /oscilloscope|logic analy[sz]er|\bscope\b/i, family: 'lab' },
  { id: 'schematics', label: 'Reading schematics', re: /schematics?|datasheets?/i, family: 'lab' },
  { id: 'sensors', label: 'Sensor integration', re: /\bsensors?\b|\bIMU\b|\bADCs?\b|\bradar\b|\blidar\b/i, family: 'sensing' },
  { id: 'security', label: 'Embedded security', re: /secure boot|cryptograph|\bTPM\b|embedded security|cyber ?security/i },
  { id: 'iot', label: 'IoT / connected devices', re: /\bIoT\b|connected devices?|\bSCADA\b/i, family: 'wireless' },
  // robotics / controls / perception
  { id: 'controls', label: 'Control loops / PID', re: /\bPID\b|control loops?|feedback control|control systems?|controls engineering|closed[- ]loop/i, family: 'controls' },
  { id: 'motor', label: 'Motor control', re: /motor control|\bmotors?\b|\bBLDC\b|actuators?/i, family: 'controls' },
  { id: 'ros', label: 'ROS / ROS 2', re: /\bROS ?2?\b/, cs: true, family: 'robotics' },
  { id: 'robotics', label: 'Robotics', re: /\brobot/i, family: 'robotics' },
  { id: 'fusion', label: 'Sensor fusion / Kalman', re: /sensor fusion|kalman/i, family: 'sensing' },
  { id: 'vision', label: 'Computer vision / perception', re: /computer vision|\bopencv\b|perception|object detection|\byolo/i, family: 'ml' },
  { id: 'ml', label: 'ML on edge (TensorRT, CUDA)', re: /tensorrt|\bCUDA\b|\bjetson\b|edge ai|machine learning|deep learning|neural network/i, family: 'ml' },
  // tools / process
  { id: 'git', label: 'Git', re: /\bgit\b|github|gitlab|version control/i, family: 'tools' },
  { id: 'build', label: 'Make / CMake', re: /\bcmake\b|\bmakefiles?\b|\bmake\b(?= ?files?| build)|\bbazel\b/i, family: 'tools' },
  { id: 'ci', label: 'CI / automated testing', re: /\bCI\/CD\b|\bCI\b|jenkins|unit test|googletest|\bgtest\b|test automation|automated test/i, family: 'testing' },
  { id: 'hil', label: 'HIL / SIL testing', re: /\bHIL\b|\bSIL\b|hardware[- ]in[- ]the[- ]loop|software[- ]in[- ]the[- ]loop/i, family: 'testing' },
  { id: 'safety', label: 'Safety standards (MISRA, ISO 26262, DO-178)', re: /\bMISRA\b|ISO ?26262|DO-?178|IEC ?61508|functional safety|\bASPICE\b|\bAUTOSAR\b/i },
  { id: 'docker', label: 'Docker', re: /\bdocker\b|container/i, web: true },
  { id: 'cloud', label: 'Cloud (AWS / GCP / Azure)', re: /\bAWS\b|\bGCP\b|\bazure\b(?! rtos)|kubernetes|\bk8s\b/i, web: true },
  { id: 'web', label: 'Web frameworks', re: /\breact\b|angular|\bvue\b|django|flask|front[- ]?end|full[- ]?stack|REST API/i, web: true },
];

const FAMILY_LABEL = { 'c-cpp': 'C/C++', rtos: 'RTOS', mcu: 'microcontrollers', linux: 'Linux', serial: 'serial buses', fieldbus: 'field buses', network: 'networking', wireless: 'wireless' };

/* ---------- your profile ---------- */

let cachedProfile = null;
let cachedLevels = null;

/** For each vocabulary skill: 'proven' (in your work/project bullets), 'listed' (Skills only) or absent. */
function skillLevels(profile) {
  if (cachedProfile === profile) return cachedLevels;
  const listed = (profile?.skills ?? []).join(' , ');
  const proven = profile?.evidence ?? '';
  const levels = new Map();
  for (const s of SKILLS) {
    const re = s.cs ? s.re : new RegExp(s.re.source, 'i');
    if (re.test(proven)) levels.set(s.id, 'proven');
    else if (re.test(listed)) levels.set(s.id, 'listed');
  }
  const families = new Set(SKILLS.filter((s) => levels.has(s.id) && s.family).map((s) => s.family));
  cachedProfile = profile;
  cachedLevels = { levels, families };
  return cachedLevels;
}

/* ---------- reading the job description ---------- */

const BOILERPLATE =
  /without regard|regardless of|equal (?:employment )?opportunity|\bEEO\b|discriminat|protected (?:veteran|class|characteristic)|reasonable accommodation|self-identif|affirmative action|e-verify|pay transparency|background check/i;

const HEAD_REQUIRED = /requirement|qualification|what you(?:'|’)?ll (?:bring|need)|what you bring|what we(?:'|’)?re looking for|must[- ]have|you have|you bring|about you|who you are|minimum|basic|required|skills|experience/i;
const HEAD_PREFERRED = /preferred|nice[- ]to[- ]have|bonus|plus|desired|ideal(?:ly)?|additional|extra credit|stand out/i;
const HEAD_DUTIES = /responsibilit|what you(?:'|’)?ll do|what you will do|the role|day[- ]to[- ]day|duties|you will|your impact|what you do|job description|the job/i;
const HEAD_OTHER = /about (?:us|the (?:company|team))|benefits|perks|compensation|salary|pay|why join|our (?:mission|culture)|equal|location/i;

const WEIGHT = { required: 2, duties: 1.5, preferred: 1, other: 0.6, none: 1.5 };

/**
 * Splits the description into lines tagged with the section they sit in. Short lines that look like a
 * heading switch the section; a line that says "preferred / a plus" counts as preferred on its own.
 */
function sections(text) {
  let current = 'none';
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const bullet = /^\s*(?:[-*•·●▪◦>]|\d+[.)])\s/.test(raw);
    const line = raw.replace(/^[\s\-*•·●▪◦>#]+/, '').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    // A heading: not a bullet, short, and either ends in ":" or is a few words with no full stop.
    const looksHead = !bullet && line.length <= 60 && (/:$/.test(line) || (!/[.;!?$\d]/.test(line) && line.split(' ').length <= 6));
    if (looksHead) {
      const next = HEAD_PREFERRED.test(line)
        ? 'preferred'
        : HEAD_DUTIES.test(line)
          ? 'duties'
          : HEAD_REQUIRED.test(line)
            ? 'required'
            : HEAD_OTHER.test(line)
              ? 'other'
              : null;
      if (next) {
        current = next;
        continue;
      }
    }
    const inlinePreferred = /\b(?:preferred|nice to have|is a plus|a plus|bonus|desirable|ideally)\b/i.test(line);
    const inlineRequired = !inlinePreferred && /\b(?:minimum|at least|required|must)\b/i.test(line);
    const kind = current === 'other' ? 'other' : inlinePreferred ? 'preferred' : inlineRequired ? 'required' : current;
    for (const sentence of line.split(/(?<=[a-z0-9)][.!?;])\s+(?=[A-Z("])/)) out.push({ text: sentence, kind });
  }
  return out;
}

/* ---------- years of experience ---------- */

const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15 };
const N = String.raw`(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen)`;
const YEARS_RE = new RegExp(
  String.raw`(?:(minimum|at least|min\.?)\s+(?:of\s+)?)?${N}\s*(\+|plus)?\s*(?:(?:-|–|to)\s*${N}\s*\+?\s*)?(?:years?|yrs?)(?:['’]s?)?`,
  'gi'
);
const toNum = (v) => (v == null ? null : /^\d+$/.test(v) ? Number(v) : NUM[v.toLowerCase()] ?? null);
const NOT_EXPERIENCE = /years? (?:old|in business|of (?:history|operation|innovation|college|study|school|university|coursework|age))|(?:founded|over|for|than) \d+ years|-year (?:degree|program)|\d+ years? (?:ago|warranty)|years? of (?:age|service to)/i;

/** Required and preferred minimum years. "5 yrs with BS or 3 yrs with MS" takes the MS path (you have an MS). */
function yearsAsked(lines) {
  let required = null;
  let preferred = null;
  for (const { text, kind } of lines) {
    if (kind === 'other' || NOT_EXPERIENCE.test(text)) continue;
    if (!/experience|exp\b|industry|professional|hands-on|working (?:in|on|with)|in (?:embedded|firmware|software|a similar|the field)|developing|designing|programming/i.test(text)) continue;
    // Clauses split on "or" / ";" / "," so a degree-specific number ("MS with 3+ years") can be told apart.
    const clauses = text.split(/\bor\b|;|,|\//i);
    let msPath = null;
    let general = null;
    for (const clause of clauses) {
      for (const m of clause.matchAll(YEARS_RE)) {
        const low = toNum(m[2]);
        if (low == null || low > 25) continue;
        if (/ph\.?d|doctor/i.test(clause)) continue;
        if (/master|\bM\.?S\.?\b|\bMSc\b|\bM\.?Eng|graduate degree|advanced degree/i.test(clause)) msPath = msPath == null ? low : Math.min(msPath, low);
        else general = general == null ? low : Math.max(general, low);
      }
    }
    const asked = msPath ?? general;
    if (asked == null) continue;
    const entry = { years: asked, quote: text };
    // "5 years including internships, research or academic projects; recent graduates encouraged" is
    // not an industry requirement: count it as preferred.
    const soft = /including (?:internships?|co-?ops?|research|academic)|academic or personal projects|recent graduates (?:are )?(?:encouraged|welcome)/i.test(text);
    if (kind === 'preferred' || soft) {
      if (!preferred || asked > preferred.years) preferred = entry;
    } else if (!required || asked > required.years) required = entry;
  }
  return { required, preferred };
}

/* ---------- other signals ---------- */

const EXPORT_CONTROL =
  /\bITAR\b|U\.?\s?S\.? persons?\b|export[- ]control|export administration regulations|\bEAR\b(?=.{0,40}(?:eligib|complian|regulat))|deemed export|export licens(?:e|ing)|security clearance|(?:active|obtain|eligible for)[^.]{0,30}clearance|U\.?S\.? citizen(?:ship)? (?:is )?(?:required|only)|must be (?:a )?U\.?S\.? citizen|requires? U\.?S\.? citizenship/i;
const NO_SPONSOR =
  /no[- ]sponsorship|not (?:offer|provide) (?:visa )?sponsorship|without (?:the need for )?(?:visa )?sponsorship|sponsorship (?:is )?not (?:available|offered|provided)|(?:will not|won't|cannot|can't|unable to|do(?:es)? not|not able to) (?:\w+ )?sponsor|unrestricted (?:u\.?s\.? )?work auth|permanent resident|green card/i;
// "graduation between / by / in May 2026", not "a graduate degree in Computer Science".
const GRAD_WINDOW = /graduat(?:ion|ing)\b[^.]{0,60}(?:between|by|before|after|date|in (?:the )?(?:spring|summer|fall|winter|autumn|december|may|june|20\d\d))|graduate (?:between|by|before|in 20\d\d)|rising (?:junior|senior)s?|returning to (?:school|a degree)|expected graduation|new grads? (?:from|of) (?:20\d\d)/i;
const PHD_REQUIRED = /ph\.?\s?d\.?[^.]{0,30}(?:required|is required|must)|(?:must have|require[sd]?) a ph\.?\s?d/i;

const TITLE_SENIOR = /\b(senior|sr\.?|staff|principal|principle|lead|manager|director|head of|architect|distinguished|fellow)\b/i;
// Research-track roles (PhD intern, research scientist): out of your target level.
const TITLE_RESEARCH = /\bph\.?\s?d\b|research scientist|research engineer|\bscientist\b|postdoc/i;
// Off target whatever the description says (customer-facing or operating, not engineering the software).
const TITLE_HARD_OFF = /field applications? engineer|\bFAE\b|\boperator\b|test driver|technical marketing|sales engineer|solutions? engineer|technician/i;
const TITLE_EARLY = /\b(intern(?:ships?|s)?|co-?op|new grad(?:uate)?|university grad|early[- ]career|entry[- ]level|junior|jr\.?|associate|graduate|apprentice|student)\b/i;
const TITLE_OFF = /\b(sales|account (?:manager|executive)|technician|recruit|marketing|field application|customer success|support engineer|data (?:scientist|analyst|engineer)|front[- ]?end|full[- ]?stack|web developer|devops|site reliability|\bSRE\b|cloud engineer|PCB (?:designer|layout)|layout engineer|mechanical engineer|test operator)\b/i;

// Your target roles (momentum.config.json keywords.role*): primary, secondary, adjacent, systems.
const ROLE_PRIMARY = keywordRe('rolePrimary');
const ROLE_SECONDARY = keywordRe('roleSecondary');
const ROLE_ADJACENT = keywordRe('roleAdjacent');
const ROLE_SYSTEMS = keywordRe('roleSystems');
const LABEL = config.roleLabels;

const US_STATE =
  /\b(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b|united states|\bUSA\b|\bU\.S\.|remote[- ]?(?:us|usa|united states)|california|texas|washington|massachusetts|colorado|michigan|new york|arizona|oregon|georgia|florida|illinois|pennsylvania/i;
const NON_US =
  /\b(?:canada|toronto|vancouver|montreal|ontario|united kingdom|\bUK\b|london|england|germany|berlin|munich|france|paris|netherlands|amsterdam|ireland|dublin|india|bangalore|bengaluru|hyderabad|pune|china|shanghai|shenzhen|taiwan|taipei|japan|tokyo|korea|seoul|singapore|israel|tel aviv|poland|mexico|brazil|australia|sydney|spain|italy|sweden|switzerland|zurich)\b/i;

function payFrom(text) {
  const hourly = text.match(/\$\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:-|–|to)?\s*(?:\$\s?(\d{2,3}(?:\.\d{1,2})?))?\s*(?:\/|per\s)\s*(?:hour|hr)/i);
  if (hourly) return { low: Number(hourly[1]) * 2080, high: Number(hourly[2] ?? hourly[1]) * 2080, quote: hourly[0] };
  const yearly = text.match(/\$\s?(\d{2,3})(?:,(\d{3})|\s?[kK])\s*(?:-|–|to)\s*\$?\s?(\d{2,3})(?:,(\d{3})|\s?[kK])/);
  if (yearly) {
    const val = (a, b) => Number(a) * 1000 + (b ? Number(b) : 0);
    return { low: val(yearly[1], yearly[2]), high: val(yearly[3], yearly[4]), quote: yearly[0] };
  }
  return null;
}

const firstMatch = (lines, re) => lines.find((l) => re.test(l.text))?.text ?? null;
const clip = (s) => (s && s.length > 220 ? `${s.slice(0, 217)}…` : s);
const round1 = (n) => Math.round(n * 10) / 10;
const clamp = (n, lo = 1, hi = 5) => Math.max(lo, Math.min(hi, n));

export function band(score) {
  if (score >= 4.5) return { label: 'Strong', tone: 'strong' };
  if (score >= 4.0) return { label: 'Apply', tone: 'good' };
  if (score >= 3.5) return { label: 'Maybe', tone: 'maybe' };
  return { label: 'Skip', tone: 'low' };
}

/**
 * Scores a description for you. `job` = { title, location }. Returns null without a description or profile.
 */
export function scoreJd(description, job, profile) {
  const text = String(description ?? '').trim();
  if (!text || !profile) return null;
  const title = String(job?.title ?? '').trim();
  const lines = sections(text).filter((l) => !BOILERPLATE.test(l.text));
  const body = lines.map((l) => l.text).join('\n');
  const all = `${title}\n${job?.location ?? ''}\n${body}`;
  const gates = [];
  const warnings = [];
  const gate = (id, label, cap, quote) => gates.push({ id, label, cap, quote: clip(quote) });

  /* skills */
  const { levels, families } = skillLevels(profile);
  const found = [];
  for (const s of SKILLS) {
    const re = s.cs ? new RegExp(s.re.source, 'g') : new RegExp(s.re.source, 'gi');
    let weight = 0;
    let quote = null;
    for (const l of lines) {
      re.lastIndex = 0;
      if (re.test(l.text) && WEIGHT[l.kind] > weight) {
        weight = WEIGHT[l.kind];
        quote = l.text;
      }
    }
    re.lastIndex = 0;
    if (!weight && re.test(title)) weight = WEIGHT.duties;
    if (!weight) continue;
    const have = levels.get(s.id);
    const related = !have && s.family && families.has(s.family);
    const credit = have === 'proven' ? 1 : have === 'listed' ? 0.6 : related ? 0.35 : 0;
    found.push({ ...s, weight, credit, have: have ?? (related ? 'related' : null), quote, required: weight >= WEIGHT.duties });
  }
  // Very generic words ("embedded", "debugging", "real-time") shouldn't outweigh concrete skills.
  const GENERIC = new Set(['embedded', 'firmware', 'debugging', 'realtime', 'sensors', 'robotics', 'linux', 'mcu']);
  const w = (s) => s.weight * (GENERIC.has(s.id) ? 0.35 : 1);
  const totalW = found.reduce((n, s) => n + w(s), 0);
  const gotW = found.reduce((n, s) => n + w(s) * s.credit, 0);
  const coverage = totalW ? gotW / totalW : 0;
  const concrete = found.filter((s) => !GENERIC.has(s.id)).length;
  // Few skills named: lean toward the middle instead of trusting a 1-of-2 match.
  const confidence = Math.min(1, concrete / 6);
  let skillsScore = clamp(1 + 4 * coverage);
  skillsScore = 3 + (skillsScore - 3) * (0.4 + 0.6 * confidence);

  /* role fit */
  const embeddedSignals = (body.match(new RegExp(ROLE_PRIMARY.source, 'gi')) ?? []).length;
  let roleFit;
  let roleNote;
  if (TITLE_HARD_OFF.test(title) || (TITLE_OFF.test(title) && embeddedSignals < 3)) {
    roleFit = 1;
    roleNote = 'Outside your target roles';
    gate('off-target', 'Outside your target roles', 2.5, title);
  } else if (ROLE_PRIMARY.test(title)) [roleFit, roleNote] = [5, `${LABEL.primary} (primary target)`];
  else if (ROLE_SECONDARY.test(title)) [roleFit, roleNote] = [embeddedSignals >= 2 ? 4.5 : 4, `${LABEL.secondary} (secondary target)`];
  else if (ROLE_ADJACENT.test(title)) [roleFit, roleNote] = [embeddedSignals >= 2 ? 4 : 3, `${LABEL.adjacent} (adjacent)`];
  else if (ROLE_SYSTEMS.test(title) || (/software|engineer/i.test(title) && embeddedSignals >= 4)) [roleFit, roleNote] = [4, LABEL.systems];
  else if (embeddedSignals >= 2) [roleFit, roleNote] = [3.5, `General role with some ${LABEL.work} work`];
  else [roleFit, roleNote] = [2, `Little ${LABEL.work} work in the description`];
  if (/\b(validation|verification|test) engineer\b/i.test(title) && !/firmware|embedded|software/i.test(title)) {
    roleFit = Math.min(roleFit, 2.5);
    roleNote = 'Test / validation role (out of target unless it is embedded software)';
  }

  /* level */
  const { required: yReq, preferred: yPref } = yearsAsked(lines);
  const maxYears = profile.maxYears ?? config.maxYears;
  let level = TITLE_EARLY.test(title) ? 5 : 4;
  const levelNotes = [];
  if (TITLE_EARLY.test(title)) levelNotes.push('Intern / new grad / entry level');
  if (TITLE_RESEARCH.test(title) || (/\bresearch\b/i.test(title) && !ROLE_PRIMARY.test(title))) {
    level = Math.min(level, 2);
    gate('research', 'Research / PhD-track role', 2.5, title);
  }
  if (TITLE_SENIOR.test(title)) {
    level = 1;
    gate('senior', `Senior title (${title.match(TITLE_SENIOR)[0]})`, 2.0, title);
  } else if (/\b(III|IV|V)\b/.test(title)) {
    level = 2;
    levelNotes.push('Level III+ usually means 5+ years');
  } else if (/\bII\b|\b2\b(?=\s*$)/.test(title)) {
    level = Math.min(level, 4);
    levelNotes.push('Level II usually means 2-4 years');
  }
  if (yReq) {
    if (yReq.years > maxYears) {
      level = 1;
      gate('years', `Asks ${yReq.years}+ yrs (your limit is ${maxYears})`, 2.0, yReq.quote);
    } else {
      level = Math.min(level, yReq.years <= 2 ? 5 : yReq.years === 3 ? 4 : 3.5);
      levelNotes.push(`Asks ${yReq.years} yr${yReq.years === 1 ? '' : 's'} (within your ${maxYears})`);
    }
  }
  if (yPref && yPref.years > maxYears && !(yReq && yReq.years > maxYears)) {
    level = Math.max(1, level - 1);
    warnings.push({ id: 'years-preferred', label: `Prefers ${yPref.years}+ yrs (not required)`, quote: clip(yPref.quote) });
  }
  const phd = firstMatch(lines, PHD_REQUIRED);
  if (phd) {
    level = Math.min(level, 2);
    warnings.push({ id: 'phd', label: 'PhD required', quote: clip(phd) });
  }
  const grad = firstMatch(lines, GRAD_WINDOW);
  if (grad) {
    warnings.push({ id: 'graduation', label: 'Graduation window: ask recruiter first', quote: clip(grad), askRecruiter: true });
    const years = [...grad.matchAll(/20(\d\d)/g)].map((m) => 2000 + Number(m[1]));
    const gradYear = Number(String(profile.graduation ?? config.graduation).slice(0, 4));
    if (years.length && years.every((y) => y < gradYear || y > gradYear + 1)) {
      gate('graduation', `Graduation window doesn't fit ${profile.graduation ?? gradYear}`, 3.0, grad);
    } else level = Math.max(1, level - 0.5);
  }

  /* logistics: location, pay, sponsorship */
  // Starts under 4: pay, team and culture are mostly unknown from a description alone.
  let logistics = 3.5;
  const logNotes = [];
  const loc = `${job?.location ?? ''}\n${firstMatch(lines, /^(?:location|based in|office)\b/i) ?? ''}`;
  if (NON_US.test(loc) && !US_STATE.test(loc)) gate('location', 'Outside the US', 2.0, loc.trim());
  else if (/remote/i.test(all) && US_STATE.test(all)) [logistics, logNotes[0]] = [4, 'Remote in the US'];
  const pay = payFrom(body);
  const isIntern = /\bintern|co-?op\b/i.test(title);
  if (pay && !isIntern) {
    if (pay.high < (profile.compFloor ?? config.payFloor)) {
      logistics -= 1.5;
      gate('pay', `Pay below your $${Math.round((profile.compFloor ?? config.payFloor) / 1000)}K floor`, 3.5, pay.quote);
    } else if (pay.low >= (profile.compTarget ?? config.payTarget)) {
      logistics += 1;
      logNotes.push(`Pay meets your target (${pay.quote})`);
    }
  } else if (pay) logNotes.push(`Pay ${pay.quote} (never counted against internships)`);
  const exportHit = firstMatch(lines, EXPORT_CONTROL);
  if (exportHit) gate('export-control', 'Export control / citizenship', 1.0, exportHit);
  const noSponsor = lines.find((l) => NO_SPONSOR.test(l.text) && !EXPORT_CONTROL.test(l.text))?.text ?? null;
  if (noSponsor) {
    logistics -= 1;
    warnings.push({ id: 'no-sponsorship', label: 'No sponsorship: ask recruiter first', quote: clip(noSponsor), askRecruiter: true });
  }
  logistics = clamp(logistics);

  /* total */
  const dims = [
    { id: 'skills', label: 'Skills match', score: round1(skillsScore), weight: 0.45, note: `${Math.round(coverage * 100)}% of the skills they ask for` },
    { id: 'role', label: 'Role fit', score: round1(roleFit), weight: 0.2, note: roleNote },
    { id: 'level', label: 'Level fit', score: round1(level), weight: 0.2, note: levelNotes.join(' · ') || 'No level stated' },
    { id: 'logistics', label: 'Location, pay, work auth', score: round1(logistics), weight: 0.15, note: logNotes.join(' · ') || 'US role, nothing against it' },
  ];
  let score = dims.reduce((n, d) => n + d.score * d.weight, 0);
  for (const g of gates) score = Math.min(score, g.cap);
  score = round1(clamp(score));

  const byWeight = (a, b) => b.weight - a.weight || a.label.localeCompare(b.label);
  const pick = (f) => found.filter(f).sort(byWeight).map((s) => ({ label: s.label, required: s.required, have: s.have, quote: clip(s.quote) }));
  const missing = pick((s) => !s.have && !s.web);
  return {
    score,
    band: band(score),
    dims,
    gates,
    warnings,
    years: { required: yReq?.years ?? null, preferred: yPref?.years ?? null },
    skills: {
      matched: pick((s) => s.have === 'proven' || s.have === 'listed'),
      related: pick((s) => s.have === 'related').map((s) => ({ ...s, family: FAMILY_LABEL[SKILLS.find((x) => x.label === s.label)?.family] })),
      missing,
    },
    thin: text.length < 400 || concrete < 3,
  };
}

/** The flags a scored description raises, in the same shape as career-ops flags (for chips and the apply panel). */
export function flagsFromMatch(m) {
  if (!m) return [];
  const flags = [];
  for (const g of m.gates) {
    if (g.id === 'export-control') flags.push({ id: 'export-control', label: 'Export control', quote: g.quote, askRecruiter: true });
    if (g.id === 'years') flags.push({ id: 'years', label: `${m.years.required}+ yrs`, quote: g.quote, askRecruiter: false });
  }
  for (const w of m.warnings) {
    if (w.id === 'no-sponsorship') flags.push({ id: 'no-sponsorship', label: 'No sponsorship', quote: w.quote, askRecruiter: true });
    if (w.id === 'graduation') flags.push({ id: 'graduation', label: 'Graduation window', quote: w.quote, askRecruiter: true });
  }
  return flags;
}
