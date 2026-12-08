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
import type { SearchForm, SearchQuery, SearchResult } from './flights';

export type Check = {
  at: string; // ISO time of the check
  price: number | null; // lowest fare found; null = no flights found
  currency: string | null;
  sample: boolean;
};
export type Saved = {
  id: string;
  form: SearchForm; // normalized from the validated query
  budget: number | null; // alert at or below this fare
  watch: boolean; // checked in the background
  created: string;
  checks: Check[]; // oldest first, capped at MAX_CHECKS
  tried: string | null; // last background attempt, so failures are not retried every tick
  error: string | null; // last check's failure
  alerted: number | null; // lowest fare already alerted while under budget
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
  alertOn: 'budget' | 'low'; // at or below the budget, or any new lowest fare
  quiet: { on: boolean; from: string; to: string }; // local HH:MM; alerts are held, then sent together
  lockMins: number; // Persona locks after this many idle minutes (LOCK_MINS)
  clipSecs: number; // copied Persona values leave the clipboard after this (CLIP_SECS)
};
export const LOCK_MINS = [1, 5, 15, 30];
export const CLIP_SECS = [15, 30, 60];
export const TEXT_SIZES = [90, 100, 110, 125];
export type AlertLog = { at: string; text: string; results: string[] };
export type Usage = { month: string; used: number };
export type MonitorState = {
  settings: Settings;
  usage: Usage;
  log: AlertLog[];
  secrets: { smtp: boolean; telegram: boolean }; // whether each is saved; values never leave main
  packaged: boolean; // start-with-Windows needs the installed app
};
export type SecretName = keyof MonitorState['secrets'];

export type Channel = 'desktop' | 'email' | 'ntfy' | 'telegram';
export const CHANNELS: Channel[] = ['desktop', 'email', 'ntfy', 'telegram'];

// Persona fields; the values themselves live only in main (vault.ts).
export const PERSONA_FIELDS = [
  ['name', 'Full legal name'],
  ['passport', 'Passport number'],
  ['passportExpiry', 'Passport expiry'],
  ['visa', 'Visa number'],
  ['visaExpiry', 'Visa expiry'],
  ['mobile', 'Mobile number'],
  ['email', 'Email address'],
  ['address', 'Home address'],
] as const;
export type PersonaField = (typeof PERSONA_FIELDS)[number][0];
export type Persona = Partial<Record<PersonaField, string>>;
export type PersonaStatus = {
  exists: boolean;
  unlocked: boolean;
  filled: PersonaField[]; // which fields hold a value; the values stay in main
};

export const MIN_PASSPHRASE = 10;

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

// Route and price only: alerts never carry Persona data.
export function alertText(s: Saved, c: Check, low = false): string {
  const trip = s.form.back
    ? `${s.form.date} to ${s.form.back}, round trip`
    : `${s.form.date}, one way`;
  const party = (s.form.adults ?? 1) > 1 ? ` for ${s.form.adults} adults` : '';
  return `${s.form.from} → ${s.form.to} (${trip}): ${fmt(c.price!, c.currency)}${party}, ${low ? 'the lowest fare seen for this search' : `at or below your ${fmt(s.budget!, c.currency)} budget`}.`;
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
    if (!form || [...have, ...out].some((s) => sameForm(s.form, form)))
      continue;
    const b = Number(x.budget);
    out.push({
      id: crypto.randomUUID(),
      form,
      budget:
        x.budget !== null && b > 0 && b <= 1_000_000 ? Math.round(b) : null,
      watch: typeof x.watch === 'boolean' ? x.watch : true,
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
