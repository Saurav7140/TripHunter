// Saved searches, fare checks, monitoring and alert settings. No Electron or DOM here, so main, renderer and tests share it.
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
};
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
});

export const formOf = (q: SearchQuery): SearchForm => ({
  from: q.from.join(', '),
  to: q.to.join(', '),
  date: q.date,
  back: q.back ?? '',
  currency: q.currency,
});
export const sameForm = (a: SearchForm, b: SearchForm) =>
  a.from === b.from &&
  a.to === b.to &&
  a.date === b.date &&
  a.back === b.back &&
  a.currency === b.currency;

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

export const monthOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

const fmt = (n: number, currency: string | null) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency ?? 'USD',
    maximumFractionDigits: 0,
  }).format(n);

// Route and price only: alerts never carry Persona data.
export function alertText(s: Saved, c: Check): string {
  const trip = s.form.back
    ? `${s.form.date} to ${s.form.back}, round trip`
    : `${s.form.date}, one way`;
  return `${s.form.from} → ${s.form.to} (${trip}): ${fmt(c.price!, c.currency)}, at or below your ${fmt(s.budget!, c.currency)} budget.`;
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
  };
}
