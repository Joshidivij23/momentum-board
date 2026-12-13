/**
 * Example cards for the public build. They are never saved: they are only what the board shows while the
 * board state has nothing in it. The first real add or import fills the state, so they disappear and can
 * never be exported, synced or merged. Fake data only ("Example Co").
 *
 * Plain ESM (its imports are plain too) so Node tests can load it directly.
 */
import { HOME_ZONE, addDays, dateIn } from './deadlines.js';
import { hasBoardData } from './syncMerge.js';

const HOUR = 36e5;
const DAY = 24 * HOUR;
export const DEMO_PREFIX = 'demo-';

/** True for a demo card, or a demo card's id. */
export const isDemo = (cardOrId) => String((cardOrId && typeof cardOrId === 'object' ? cardOrId.id : cardOrId) ?? '').startsWith(DEMO_PREFIX);

export function demoCards(now = Date.now()) {
  const day = (n) => addDays(dateIn(now, HOME_ZONE), n); // n days from today
  // A made-up match score (1-5) and company, shown like a real role's.
  const role = (title, score) => ({ co: { title, company: 'Example Co', score, flags: [] } });
  const card = (n, column, type, title, notes, ageDays, extra) => ({
    id: `${DEMO_PREFIX}${n}`,
    column,
    type,
    title,
    notes,
    dueDate: '',
    createdAt: now - ageDays * DAY,
    lastTouched: now - ageDays * DAY,
    demo: true,
    ...extra,
  });
  return [
    card(1, 'ideas', 'job', 'Software Intern @ Example Co', 'Example card: add your own to replace these.', 1, {
      ...role('Software Intern', 4.6),
      dueDate: day(2),
    }),
    card(2, 'ideas', 'project', 'Portfolio refresh', 'Example card.', 6),
    card(3, 'applied', 'job', 'Data Analyst Intern @ Example Co', 'Example card.', 1, {
      ...role('Data Analyst Intern', 4.1),
      appliedAt: day(-1),
    }),
    card(4, 'interviewing', 'call', 'Recruiter call — Example Co', 'Example card.', 2),
    card(5, 'follow-up', 'other', 'Thank-you note to Example Co', 'Example card.', 9),
    card(6, 'ideas', 'job', 'Embedded Engineer @ Example Co', 'Example card.', 2, role('Embedded Engineer', 4.3)),
    card(7, 'ideas', 'job', 'QA Engineer @ Example Co', 'Example card.', 4, role('QA Engineer', 3.4)),
    card(8, 'deadlines', 'project', 'Finish coding assessment', 'Example card.', 1, { dueDate: day(1) }),
    card(9, 'deadlines', 'other', 'Career fair sign-up', 'Example card.', 2, { dueDate: day(4) }),
  ];
}

/**
 * A made-up candidate for the public build, so a visitor can see the JD match work. The PC build scores against
 * your real CV (feed.profile from `npm run sync`) and never uses this. Same shape as that profile.
 */
export const DEMO_PROFILE = {
  sample: true,
  skills: ['C', 'C++', 'Python', 'FreeRTOS', 'Git', 'Docker'],
  evidence:
    'Built firmware in C on STM32 with FreeRTOS for a sensor board. Wrote SPI and I2C drivers and a CAN bus logger. ' +
    'Debugged with JTAG and an oscilloscope. Set up CMake builds and unit tests in CI. Wrote a small REST API in Python ' +
    'to collect device data over MQTT.',
  maxYears: 3,
  compFloor: 50000,
  compTarget: 70000,
  graduation: '2027-05',
};

const DEMO_JDS = [
  {
    title: 'Embedded Backend Engineer, New Grad',
    location: 'Remote, United States',
    posted: -1,
    description: `About the team:
Example Co builds connected sensors for small farms. You will write the firmware on our devices and the API they talk to.
What you will do:
- Write and test firmware in C for STM32 microcontrollers running FreeRTOS
- Bring up new sensors over SPI and I2C
- Extend the device API that collects readings over MQTT
Requirements:
- 0-2 years of experience, including internships or academic projects
- C and Python
- Debugging with JTAG and an oscilloscope
- CMake and Git
Nice to have:
- CAN bus
- Docker
Compensation:
- $80,000 - $95,000 per year`,
  },
  {
    title: 'Backend Engineer, Device Platform',
    location: 'Austin, TX',
    posted: -4,
    description: `What you will do:
- Build the services that update and monitor our devices in the field
- Work with the firmware team on the device API
Requirements:
- 2+ years of professional experience in software development
- Zephyr or another RTOS
- Linux and TCP/IP networking
- C++ and Python
Nice to have:
- Rust
- Kubernetes
- FPGA experience is a plus`,
  },
  {
    title: 'Firmware API Engineer',
    location: 'Huntsville, AL',
    posted: -9,
    description: `What you will do:
- Write firmware in C for flight hardware on ARM Cortex-M microcontrollers
- Build the API that ground systems use to talk to the hardware
Requirements:
- 1+ years of experience in embedded software
- C, SPI and UART
- Must be a U.S. citizen due to ITAR requirements`,
  },
];

/**
 * Example postings for the public build's Postings page, shaped like postings you add yourself (see myPostingFrom in
 * src/careerOps.js), each with a full description so it gets a JD match you can click open. Never saved.
 */
export function demoPostings(now = Date.now()) {
  const today = dateIn(now, HOME_ZONE);
  return DEMO_JDS.map((j, i) => ({
    key: `${DEMO_PREFIX}posting-${i + 1}`,
    url: `https://example.com/jobs/${i + 1}`,
    title: j.title,
    company: 'Example Co',
    location: j.location,
    source: 'example',
    sourceLabel: 'Example',
    score: null,
    status: 'pending',
    postedAt: addDays(today, j.posted),
    addedOn: addDays(today, j.posted),
    addedAt: now,
    description: j.description,
    flags: [],
    checkedText: true,
    hardReject: null,
    cvFile: null,
  }));
}

/** Demo cards show only when the board has nothing of its own. */
export const showDemo = (state, enabled = true) => enabled && !hasBoardData(state);

/** The cards to draw: the board's own, or the examples while it is empty. Never written back to state. */
export const visibleCards = (state, { enabled = true, now = Date.now() } = {}) =>
  showDemo(state, enabled) ? demoCards(now) : state?.cards ?? [];
