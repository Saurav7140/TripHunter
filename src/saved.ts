// Saved searches, fare checks, monitoring and alert settings. No Electron or DOM here, so main, renderer and tests share it.
import {
  CABINS,
  CODE,
  CURRENCIES,
  MAX_ADULTS,
  REGIONS,
  STOPS,
  codes,
} from './flights.ts';
import type {
  Booking,
  Itinerary,
  SearchForm,
  SearchQuery,
  SearchResult,
} from './flights';

export type Check = {
  at: string; // ISO time of the check
  price: number | null; // the saved flight's fare; null = not in that check's results
  currency: string | null;
  sample: boolean;
};
// One way; a round trip's outbound alone (Google's total with its cheapest return); or an outbound and return pair.
export type SavedKind = 'oneway' | 'outbound' | 'pair';
export type Saved = {
  id: string;
  form: SearchForm; // the search that finds this flight again, normalized from the validated query
  kind: SavedKind;
  out: Itinerary; // as saved; tokens dropped
  ret: Itinerary | null; // pair only
  budget: number | null; // alert at or below this fare
  watch: boolean; // has a price alert: shown in Alerts and checked in the background
  bookmarked: boolean; // shown in Saved; a flight in neither list is deleted
  created: string;
  checks: Check[]; // oldest first, capped at MAX_CHECKS
  tried: string | null; // last background attempt, so failures are not retried every tick
  error: string | null; // last check's failure
  alerted: number | null; // lowest fare already alerted while under budget
  booking?: { at: string; currency: string | null; data: Booking }; // baggage and sellers, once loaded
};
export type Settings = {
  monitor: boolean;
  hours: number; // between checks of one saved search
  cap: number; // most background searches per calendar month
  startup: boolean;
  desktop: boolean;
  email: {
    on: boolean;
    host: string;
    port: number;
    secure: boolean; // TLS from the start (465); otherwise STARTTLS
    user: string;
    to: string;
  };
  ntfy: { on: boolean; topic: string };
  telegram: { on: boolean; chatId: string };
  sample: boolean; // use sample data even when a key is saved
  cache: boolean; // let SerpApi answer repeats within an hour from its free cache
  warnBelow: number; // 0 = off; under this many searches left, warn and pause background checks
  home: string; // From airports for a new search, comma-separated codes
  currency: string;
  round: boolean; // new searches start as round trips
  sort: 'price' | 'duration';
  cabin: number; // starting values for a new search's options (SearchForm)
  adults: number;
  stops: number;
  region: string;
  theme: 'light' | 'dark' | 'system';
  accent: 'teal' | 'blue' | 'amber' | 'plum';
  density: 'comfortable' | 'compact';
  clock12: boolean; // 6:45 PM instead of 18:45
  textSize: number; // percent, TEXT_SIZES
  reduceMotion: boolean; // false = follow Windows
  personaStyle: 'document' | 'columns' | 'map'; // the unlocked Persona page's design
  alertOn: 'budget' | 'low'; // at or below the budget, or any new lowest fare
  quiet: { on: boolean; from: string; to: string }; // local HH:MM; alerts are held, then sent together
  lockMins: number; // Persona locks after this many idle minutes (LOCK_MINS)
  clipSecs: number; // copied Persona values leave the clipboard after this (CLIP_SECS)
};
export const LOCK_MINS = [1, 5, 15, 30];
export const CLIP_SECS = [15, 30, 60];
export const TEXT_SIZES = [90, 100, 110, 125];
export type AlertLog = {
  at: string; // when the fare was found
  text: string; // as sent
  results: string[]; // one line per channel tried (alerts.ts sendTo), or why nothing was sent
  saved?: string; // the saved flight's id; entries from before Alerts design A have no id, title or detail
  title?: string; // route and flight numbers
  detail?: string; // fare and why it alerted
  held?: boolean; // found during quiet hours
  sent?: string; // when a held alert went out
};
export type Usage = { month: string; used: number };
export type MonitorState = {
  settings: Settings;
  usage: Usage;
  log: AlertLog[];
  paused: string | null; // since when background checks wait because searches left fell under warnBelow
  secrets: { smtp: boolean; telegram: boolean }; // whether each is saved; values never leave main
  packaged: boolean; // start-with-Windows needs the installed app
};
export type SecretName = keyof MonitorState['secrets'];

export type Channel = 'desktop' | 'email' | 'ntfy' | 'telegram';
export const CHANNELS: Channel[] = ['desktop', 'email', 'ntfy', 'telegram'];

// Persona: one traveller. Values live only in main (vault.ts); the UI gets personaView's masked copy.
// The third column is how much the unlocked screen shows without Reveal: 0 all, -1 nothing, n the last n characters.
export const PERSONA_FIELDS = [
  ['name', 'Full legal name', 0],
  ['dob', 'Date of birth', -1],
  ['sex', 'Sex', 0],
  ['birthplace', 'Place of birth', 0],
  ['mobile', 'Mobile number', 4],
  ['email', 'Email address', -1],
  ['address', 'Home address', -1],
  ['emergencyName', 'Emergency contact', -1],
  ['emergencyRelation', 'Their relation to you', 0],
  ['emergencyPhone', 'Their phone', 4],
  ['seat', 'Seat preference', 0],
  ['meal', 'Meal preference', 0],
] as const;
export type PersonaField = (typeof PERSONA_FIELDS)[number][0];
export const PERSONA_DATES: PersonaField[] = ['dob'];
export const DOC_KINDS = [
  ['passport', 'Passport'],
  ['visa', 'Visa'],
  ['permit', 'Residence permit'],
  ['id', 'National ID'],
  ['other', 'Other ID'],
] as const;
export type DocKind = (typeof DOC_KINDS)[number][0];
// A passport, visa, permit or ID. country is an ISO code (countries.json); dates are YYYY-MM-DD or ''.
export type PersonaDoc = {
  id: string;
  kind: DocKind;
  country: string;
  type: string; // e.g. B1/B2 visitor, Residence, Aadhaar
  nationality: string; // passports only
  number: string;
  issued: string;
  expires: string; // '' = never expires
  entries: '' | 'single' | 'multiple';
  cover?: Cover; // passports only; missing = navy
};
// Passport cover colours the user can pick; there is no reliable per-country source to set them for you.
export const COVERS = [
  ['navy', 'Navy', '#1d2a5a'],
  ['burgundy', 'Burgundy', '#6b1d2a'],
  ['green', 'Green', '#1f4a33'],
  ['black', 'Black', '#17171a'],
] as const;
export type Cover = (typeof COVERS)[number][0];
export type Persona = Partial<Record<PersonaField, string>> & {
  docs?: PersonaDoc[];
};
export type PersonaStatus = {
  exists: boolean;
  unlocked: boolean;
  view: Persona | null; // personaView of the unlocked vault
  pin: boolean; // the vault file opens with a PIN (older vaults: passphrase only)
  needsPin: boolean; // unlocked with the passphrase or a backup: a PIN must be chosen
};
// What the UI asks main to reveal or copy: a field, or doc:<id> for a document's number.
export type PersonaKey = PersonaField | `doc:${string}`;
export const DOC_MASK = 3;
export type PersonaPatch = {
  fields?: Partial<Record<PersonaField, string>>; // '' clears a field
  doc?: PersonaDoc; // replaces the document with its id, or adds it (id '')
  removeDoc?: string;
};

export const mask = (v: string, show: number) =>
  show === 0
    ? v
    : '•'.repeat(show < 0 ? 8 : Math.max(3, v.length - show)) +
      (show > 0 ? v.slice(-show) : '');

// The vault as the unlocked screen may see it: secret values masked.
export function personaView(p: Persona): Persona {
  const out: Persona = {};
  for (const [k, , show] of PERSONA_FIELDS) {
    const v = p[k];
    if (v) out[k] = mask(v, show);
  }
  out.docs = (p.docs ?? []).map((d) => ({
    ...d,
    number: d.number && mask(d.number, DOC_MASK),
  }));
  return out;
}

// Passports get the six-month warning many countries ask for; anything else 90 days.
export function expiry(date: string, today: string, passport = false) {
  if (!date) return { state: 'none' as const, days: null };
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  const state =
    days < 0 ? 'expired' : days < (passport ? 183 : 90) ? 'renew' : 'valid';
  return { state: state as 'expired' | 'renew' | 'valid', days };
}

export const MIN_PASSPHRASE = 10;

// True when version a (GitHub tag, a leading v allowed) is newer than b, by SemVer: 0.1.0 > 0.1.0-beta.2 > 0.1.0-beta.1.
export function newerVersion(a: string, b: string): boolean {
  const split = (v: string) => {
    const [core, pre] = v.replace(/^v/, '').split(/-(.*)/s);
    return {
      core: core.split('.').map(Number),
      pre: pre ? pre.split('.') : [],
    };
  };
  const x = split(a),
    y = split(b);
  for (let i = 0; i < 3; i++)
    if ((x.core[i] || 0) !== (y.core[i] || 0))
      return (x.core[i] || 0) > (y.core[i] || 0);
  if (!x.pre.length || !y.pre.length) return !x.pre.length && !!y.pre.length;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i],
      q = y.pre[i];
    if (p === q) continue;
    if (p === undefined || q === undefined) return q === undefined;
    const n = /^\d+$/.test(p),
      m = /^\d+$/.test(q);
    if (n && m) return Number(p) > Number(q);
    return n !== m ? m : p > q; // numbers sort before words
  }
  return false;
}

// Six digits, not one digit repeated or a straight run like 123456.
export const pinProblem = (pin: string) =>
  !/^\d{6}$/.test(pin)
    ? 'Use six digits.'
    : /^(\d)\1{5}$/.test(pin) ||
        '0123456789'.includes(pin) ||
        '9876543210'.includes(pin)
      ? 'That PIN is easy to guess. Try another.'
      : null;

export const MAX_CHECKS = 200;
export const HOURS = [3, 6, 12, 24];

export const defaultSettings = (topic: string): Settings => ({
  monitor: false,
  hours: 12,
  cap: 100,
  startup: false,
  desktop: true,
  email: { on: false, host: '', port: 587, secure: false, user: '', to: '' },
  ntfy: { on: false, topic },
  telegram: { on: false, chatId: '' },
  sample: false,
  cache: true,
  warnBelow: 25,
  home: '',
  currency: 'USD',
  round: false,
  sort: 'price',
  cabin: 1,
  adults: 1,
  stops: 0,
  region: 'us',
  theme: 'light',
  accent: 'teal',
  density: 'comfortable',
  clock12: false,
  textSize: 100,
  reduceMotion: false,
  personaStyle: 'document',
  alertOn: 'budget',
  quiet: { on: false, from: '23:00', to: '07:00' },
  lockMins: 5,
  clipSecs: 30,
});

export const formOf = (q: SearchQuery): SearchForm => ({
  from: q.from.join(', '),
  to: q.to.join(', '),
  date: q.date,
  back: q.back ?? '',
  currency: q.currency,
  cabin: q.cabin,
  adults: q.adults,
  stops: q.stops,
  region: q.region,
});
// Searches saved before options existed count as the defaults.
const optionKey = (f: SearchForm) =>
  `${f.cabin ?? 1}/${f.adults ?? 1}/${f.stops ?? 0}/${f.region ?? 'us'}`;
export const sameForm = (a: SearchForm, b: SearchForm) =>
  a.from === b.from &&
  a.to === b.to &&
  a.date === b.date &&
  a.back === b.back &&
  a.currency === b.currency &&
  optionKey(a) === optionKey(b);

// A flight is found again by its flight numbers and departure times; ids are only list positions.
export const flightKey = (it: Itinerary) =>
  it.legs.map((l) => `${l.flightNumber}@${l.depart}`).join(',');
export const trackable = (it: Itinerary) =>
  it.legs.every((l) => l.flightNumber && l.depart);
export const findFlight = (list: Itinerary[], it: Itinerary) =>
  list.find((x) => flightKey(x) === flightKey(it)) ?? null;
type Ident = Pick<Saved, 'kind' | 'form' | 'out' | 'ret'>;
export const sameSaved = (a: Ident, b: Ident) =>
  a.kind === b.kind &&
  sameForm(a.form, b.form) &&
  flightKey(a.out) === flightKey(b.out) &&
  (a.ret ? flightKey(a.ret) : '') === (b.ret ? flightKey(b.ret) : '');
// Searches one check spends: a pair also loads its outbound's return flights.
export const searchesPerCheck = (s: Pick<Saved, 'kind'>) =>
  s.kind === 'pair' ? 2 : 1;

// A flight from the renderer or a backup file: untrusted, so only known fields of the right type.
// Null when it can't be found again (a leg without its flight number or departure time).
export function cleanFlight(input: unknown): Itinerary | null {
  const o = (input ?? {}) as Partial<Itinerary>;
  const str = (v: unknown, max: number) =>
    typeof v === 'string' && v.trim() ? v.slice(0, max) : null;
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  if (!Array.isArray(o.legs) || !o.legs.length || o.legs.length > 8)
    return null;
  const it: Itinerary = {
    id: 'saved',
    price: num(o.price),
    minutes: num(o.minutes),
    legs: o.legs.map((l: Partial<Itinerary['legs'][number]>) => ({
      airline: str(l?.airline, 80),
      flightNumber: str(l?.flightNumber, 16),
      from: str(l?.from, 4),
      to: str(l?.to, 4),
      depart: str(l?.depart, 16),
      arrive: str(l?.arrive, 16),
      minutes: num(l?.minutes),
    })),
    layovers: (Array.isArray(o.layovers) ? o.layovers : [])
      .slice(0, 8)
      .map((l: Partial<Itinerary['layovers'][number]>) => ({
        airport: str(l?.airport, 4),
        minutes: num(l?.minutes),
        overnight: l?.overnight === true,
      })),
    topPick: false,
    bookingToken: null,
    departureToken: null,
  };
  return trackable(it) ? it : null;
}

export function checkOf(r: SearchResult, at: string): Check {
  const prices = r.itineraries
    .map((it) => it.price)
    .filter((p): p is number => p !== null);
  return {
    at,
    price: prices.length ? Math.min(...prices) : null,
    currency: r.currency,
    sample: r.sample,
  };
}

export const lastCheck = (s: Saved): Check | null => s.checks.at(-1) ?? null;
export const expired = (s: Saved, today: string) => s.form.date < today;

// Due when neither the last check nor the last failed attempt is within `hours`.
export function isDue(s: Saved, hours: number, now: number): boolean {
  const last = Math.max(
    ...[lastCheck(s)?.at, s.tried].map((t) => (t ? Date.parse(t) : 0)),
  );
  return now - last >= hours * 3_600_000;
}

// One alert when a fare first reaches the budget, and again only if it drops further; rising above resets.
export function alertFor(
  price: number | null,
  budget: number | null,
  alerted: number | null,
): { alert: boolean; alerted: number | null } {
  if (price === null || budget === null) return { alert: false, alerted };
  if (price > budget) return { alert: false, alerted: null };
  if (alerted === null || price < alerted)
    return { alert: true, alerted: price };
  return { alert: false, alerted };
}

// A live fare below every earlier live fare of this search in the same currency; a first fare is no new low.
export function isNewLow(c: Check, earlier: Check[]): boolean {
  const prev = earlier
    .filter((x) => !x.sample && x.price !== null && x.currency === c.currency)
    .map((x) => x.price!);
  return c.price !== null && prev.length > 0 && c.price < Math.min(...prev);
}

// Inside quiet hours at local time `now`; a window like 23:00–07:00 runs past midnight.
export function isQuiet(q: Settings['quiet'], now: Date): boolean {
  if (!q.on || q.from === q.to) return false;
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const n = now.getHours() * 60 + now.getMinutes();
  const [a, b] = [m(q.from), m(q.to)];
  return a < b ? n >= a && n < b : n >= a || n < b;
}

export const monthOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

const fmt = (n: number, currency: string | null) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency ?? 'USD',
    maximumFractionDigits: 0,
  }).format(n);

// Flight, route and price only: alerts never carry Persona data. title and detail are the Alerts page's lines.
export function alertOf(
  s: Saved,
  c: Check,
  low = false,
): { text: string; title: string; detail: string } {
  const trip =
    s.kind === 'pair'
      ? `${s.form.date} to ${s.form.back}, round trip`
      : s.kind === 'outbound'
        ? `${s.form.date}, outbound of a round trip back ${s.form.back}`
        : `${s.form.date}, one way`;
  const legs = s.ret ? [...s.out.legs, ...s.ret.legs] : s.out.legs;
  const flights = legs.map((l) => l.flightNumber).join(' · ');
  const party = (s.form.adults ?? 1) > 1 ? ` for ${s.form.adults} adults` : '';
  const route = `${s.out.legs[0].from} → ${s.out.legs.at(-1)!.to}`;
  const detail = `${fmt(c.price!, c.currency)}${party}, ${low ? 'the lowest fare seen for this flight' : `at or below your ${fmt(s.budget!, c.currency)} budget`}.`;
  return {
    text: `${route}, ${flights} (${trip}): ${detail}`,
    title: `${route} · ${flights}`,
    detail,
  };
}

// ---- Alerts page ----

// Where a watched flight sorts: at or under budget, needs the user (no budget to alert on,
// missing from the last check, or the check failing), or still watching. Live checks only.
export function groupOf(s: Saved, low: boolean): 'under' | 'needs' | 'watch' {
  const c = s.checks.filter((x) => !x.sample).at(-1);
  if ((!low && s.budget === null) || s.error || c?.price === null)
    return 'needs';
  return c && s.budget !== null && c.price! <= s.budget ? 'under' : 'watch';
}

// A fare chart's y scale: a round step, half a step of room under the lowest value, at most 5 steps.
export function scaleOf(values: number[]) {
  const [min, max] = [Math.min(...values), Math.max(...values)];
  // Steps start at a tenth of the fare's magnitude, so a flat history isn't drawn on a $1 scale.
  for (let e = 10 ** Math.max(0, Math.floor(Math.log10(max)) - 1); ; e *= 10)
    for (const step of [e, 2 * e, 2.5 * e, 5 * e]) {
      if (!Number.isInteger(step)) continue;
      const lo = Math.floor((min - step / 2) / step) * step;
      const hi = Math.ceil(max / step) * step;
      if ((hi - lo) / step <= 5) return { lo, hi, step };
    }
}

// The day this month's background-search cap runs out at `perDay`; null if it lasts the month.
export function capEnd(perDay: number, left: number, now: Date): Date | null {
  if (perDay <= 0) return null;
  const end = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + Math.floor(Math.max(left, 0) / perDay),
  );
  return end < new Date(now.getFullYear(), now.getMonth() + 1, 1) ? end : null;
}

// Saved searches from a backup file: the valid ones not already saved, up to `room`. Untrusted input.
// `formOk` re-validates a search form (main's own check), returning null for a bad or past one.
export function importable(
  input: unknown,
  have: Saved[],
  formOk: (f: unknown) => SearchForm | null,
  room: number,
): Saved[] {
  const out: Saved[] = [];
  const okCheck = (c: Partial<Check>) =>
    typeof c?.at === 'string' &&
    !Number.isNaN(Date.parse(c.at)) &&
    (c.price === null || (typeof c.price === 'number' && c.price >= 0)) &&
    (c.currency === null || typeof c.currency === 'string') &&
    typeof c.sample === 'boolean';
  for (const x of Array.isArray(input) ? (input as Partial<Saved>[]) : []) {
    if (out.length >= room) break;
    const form = formOk(x?.form);
    const kind = (['oneway', 'outbound', 'pair'] as const).find(
      (k) => k === x?.kind,
    );
    const flight = cleanFlight(x?.out);
    const ret = kind === 'pair' ? cleanFlight(x?.ret) : null;
    if (
      !form ||
      !kind ||
      !flight ||
      (kind === 'pair' && !ret) ||
      (kind === 'oneway') === !!form.back
    )
      continue;
    const s = { kind, form, out: flight, ret };
    if ([...have, ...out].some((h) => sameSaved(h, s))) continue;
    const b = Number(x.budget);
    out.push({
      id: crypto.randomUUID(),
      ...s,
      budget:
        x.budget !== null && b > 0 && b <= 1_000_000 ? Math.round(b) : null,
      watch: x.watch !== false,
      bookmarked: x.bookmarked !== false || x.watch === false, // never in neither list
      created:
        typeof x.created === 'string' && !Number.isNaN(Date.parse(x.created))
          ? x.created
          : new Date().toISOString(),
      checks: (Array.isArray(x.checks) ? x.checks : [])
        .filter(okCheck)
        .map(({ at, price, currency, sample }) => ({
          at,
          price,
          currency,
          sample,
        }))
        .slice(-MAX_CHECKS),
      tried: null,
      error: null,
      alerted: null,
    });
  }
  return out;
}

// Untrusted settings from the renderer: keep only known fields of the right type.
export function cleanSettings(input: unknown, old: Settings): Settings {
  const i = (input ?? {}) as Partial<Settings>;
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const s = (v: unknown, d: string, max = 200) =>
    typeof v === 'string' ? v.trim().slice(0, max) : d;
  const e = (i.email ?? {}) as Partial<Settings['email']>;
  const n = (i.ntfy ?? {}) as Partial<Settings['ntfy']>;
  const t = (i.telegram ?? {}) as Partial<Settings['telegram']>;
  const port = Number(e.port);
  const cap = Number(i.cap);
  const topic = s(n.topic, old.ntfy.topic, 64);
  const warn = Number(i.warnBelow);
  const one = <T>(v: unknown, ok: readonly T[]) =>
    ok.includes(v as T) ? (v as T) : null;
  const int = (v: unknown, min: number, max: number) =>
    Number.isInteger(v) && (v as number) >= min && (v as number) <= max
      ? (v as number)
      : null;
  const home = typeof i.home === 'string' ? codes(i.home) : null;
  const q = (i.quiet ?? {}) as Partial<Settings['quiet']>;
  const hhmm = (v: unknown, d: string) =>
    typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d;
  return {
    monitor: bool(i.monitor, old.monitor),
    hours: HOURS.includes(Number(i.hours)) ? Number(i.hours) : old.hours,
    cap: Number.isInteger(cap) && cap >= 1 && cap <= 10_000 ? cap : old.cap,
    startup: bool(i.startup, old.startup),
    desktop: bool(i.desktop, old.desktop),
    email: {
      on: bool(e.on, old.email.on),
      host: s(e.host, old.email.host),
      port:
        Number.isInteger(port) && port > 0 && port < 65536
          ? port
          : old.email.port,
      secure: bool(e.secure, old.email.secure),
      user: s(e.user, old.email.user),
      to: s(e.to, old.email.to),
    },
    ntfy: {
      on: bool(n.on, old.ntfy.on),
      // ntfy topics are letters, digits, - and _; anything else keeps the old one.
      topic: /^[\w-]{1,64}$/.test(topic) ? topic : old.ntfy.topic,
    },
    telegram: {
      on: bool(t.on, old.telegram.on),
      chatId: /^-?\d{1,20}$|^@\w{5,32}$|^$/.test(s(t.chatId, '', 40))
        ? s(t.chatId, '', 40)
        : old.telegram.chatId,
    },
    sample: bool(i.sample, old.sample),
    cache: bool(i.cache, old.cache),
    warnBelow:
      Number.isInteger(warn) && warn >= 0 && warn <= 10_000
        ? warn
        : old.warnBelow,
    home:
      home && home.length <= 10 && home.every((c) => CODE.test(c))
        ? [...new Set(home)].join(', ')
        : old.home,
    currency: CURRENCIES.find((c) => c === i.currency) ?? old.currency,
    round: bool(i.round, old.round),
    sort: i.sort === 'price' || i.sort === 'duration' ? i.sort : old.sort,
    cabin: int(i.cabin, 1, CABINS.length) ?? old.cabin,
    adults: int(i.adults, 1, MAX_ADULTS) ?? old.adults,
    stops: int(i.stops, 0, STOPS.length - 1) ?? old.stops,
    region: REGIONS.find(([r]) => r === i.region)?.[0] ?? old.region,
    theme: one(i.theme, ['light', 'dark', 'system'] as const) ?? old.theme,
    accent:
      one(i.accent, ['teal', 'blue', 'amber', 'plum'] as const) ?? old.accent,
    density: one(i.density, ['comfortable', 'compact'] as const) ?? old.density,
    clock12: bool(i.clock12, old.clock12),
    textSize: one(i.textSize, TEXT_SIZES) ?? old.textSize,
    reduceMotion: bool(i.reduceMotion, old.reduceMotion),
    personaStyle:
      one(i.personaStyle, ['document', 'columns', 'map'] as const) ??
      old.personaStyle,
    alertOn: one(i.alertOn, ['budget', 'low'] as const) ?? old.alertOn,
    quiet: {
      on: bool(q.on, old.quiet.on),
      from: hhmm(q.from, old.quiet.from),
      to: hhmm(q.to, old.quiet.to),
    },
    lockMins: one(i.lockMins, LOCK_MINS) ?? old.lockMins,
    clipSecs: one(i.clipSecs, CLIP_SECS) ?? old.clipSecs,
  };
}
