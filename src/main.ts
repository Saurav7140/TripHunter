import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  powerMonitor,
  safeStorage,
  session,
  shell,
  Tray,
} from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  access,
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import oneWay from '../fixtures/serpapi/one-way.json';
import roundTrip from '../fixtures/serpapi/round-trip-outbound.json';
import oneWayBooking from '../fixtures/serpapi/booking-options.json';
import roundTripReturn from '../fixtures/serpapi/round-trip-return.json';
import roundTripBooking from '../fixtures/serpapi/round-trip-booking.json';
import {
  CURRENCIES,
  bookingPage,
  matchingQuery,
  parseBooking,
  parseResults,
  serpError,
  serpParams,
  validateQuery,
} from './flights';
import type {
  Booking,
  BookingRequest,
  Itinerary,
  KeyStatus,
  SearchForm,
  SearchQuery,
  SearchResult,
  TicketPart,
} from './flights';
import trayPng from '../assets/tray.png?inline';
import {
  dataPath,
  hasSecrets,
  load,
  save,
  setSecret,
  writeAtomic,
} from './store';
import { enabled, sendTo } from './alerts';
import {
  CHANNELS,
  MAX_CHECKS,
  MIN_PASSPHRASE,
  newerVersion,
  pinProblem,
  PERSONA_FIELDS,
  alertFor,
  alertOf,
  cleanFlight,
  cleanSettings,
  expired,
  findFlight,
  formOf,
  importable,
  isDue,
  isNewLow,
  isQuiet,
  monthOf,
  sameSaved,
  personaView,
} from './saved';
import type {
  Check,
  MonitorState,
  Persona,
  PersonaStatus,
  Saved,
  Settings,
} from './saved';
import { cleanPersona, seal, sealText, unseal, unsealText } from './vault';

// A second copy quits at once, after showing the first one.
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

// Theme and text size from Settings; the page's CSS follows nativeTheme through prefers-color-scheme.
function applyLook(s: Settings) {
  nativeTheme.themeSource = s.theme;
  win?.webContents.setZoomFactor(s.textSize / 100);
}

function createWindow(show = true) {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b1a19' : '#eef2f1', // no white flash before the page paints
    minWidth: 900,
    minHeight: 600,
    show,
    icon: nativeImage.createFromDataURL(trayPng),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
    },
  });
  // With monitoring on, closing hides to the tray so fare checks keep running.
  win.on('close', (e) => {
    if (quitting || !tray) return;
    e.preventDefault();
    win?.hide();
    lockPersona();
  });
  // Windows is shutting down or logging off: let the window close.
  win.on('query-session-end', () => (quitting = true));
  win.on('closed', () => (win = null));
  win.webContents.on('did-finish-load', () =>
    load().then((d) => applyLook(d.settings)),
  );

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  // Open the DevTools in development only.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) win.webContents.openDevTools();
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// A small log for problem reports. Only app events and error messages: never Persona data, keys or alert text.
const logFile = () => path.join(app.getPath('logs'), 'triphunter.log');
let logging: Promise<void> = Promise.resolve();
function log(line: string) {
  const text = `${new Date().toISOString()} ${line.replace(/api_key=[^&\s]+/g, 'api_key=…').slice(0, 500)}\n`;
  logging = logging
    .then(async () => {
      // Keeps one older file once this one passes 1 MB.
      await mkdir(app.getPath('logs'), { recursive: true });
      if (((await stat(logFile()).catch(() => null))?.size ?? 0) > 1_000_000)
        await rename(logFile(), `${logFile()}.old`);
      await appendFile(logFile(), text);
    })
    .catch(() => {});
}

// Tells the UI that saved searches, the alert log or the searches-left count changed.
const changed = () => win?.webContents.send('data:changed');

const text = (v: unknown) => (typeof v === 'string' ? v : '');

// The renderer's form is untrusted: every call re-validates it here.
function queryOf(input: unknown): SearchQuery {
  const form = (input ?? {}) as Partial<SearchForm>;
  const today = new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD
  const checked = validateQuery(
    {
      from: text(form.from),
      to: text(form.to),
      date: text(form.date),
      back: text(form.back),
      currency: text(form.currency),
      cabin: form.cabin,
      adults: form.adults,
      stops: form.stops,
      region: text(form.region),
    },
    today,
  );
  if ('error' in checked) throw new Error(checked.error);
  return checked.query;
}

// The SerpApi key is stored encrypted by Windows (DPAPI) and never leaves the main process.
const keyFile = () => path.join(app.getPath('userData'), 'serpapi-key');

const storeKey = async (key: string) =>
  writeFile(keyFile(), await safeStorage.encryptStringAsync(key));

async function readKey(): Promise<string | null> {
  try {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(
      await readFile(keyFile()),
    );
    // Windows rotated its key: store ours under the new one so it stays readable.
    if (shouldReEncrypt) await storeKey(result).catch(() => {});
    return result;
  } catch {
    return null; // no key saved, or saved by another Windows user
  }
}

async function serp(
  file: 'search.json' | 'account.json',
  params: Record<string, string>,
  key: string,
): Promise<unknown> {
  // SerpApi serves an identical search from its cache for an hour, free; no_cache forces a paid fresh one.
  if (file === 'search.json' && !(await load()).settings.cache)
    params = { ...params, no_cache: 'true' };
  let res: Response;
  try {
    res = await fetch(
      `https://serpapi.com/${file}?${new URLSearchParams({ ...params, api_key: key })}`,
      { signal: AbortSignal.timeout(30_000) },
    );
  } catch {
    throw new Error(
      "Couldn't reach SerpApi. Check your internet connection and try again.",
    );
  }
  const json: unknown = await res.json().catch(() => null);
  const error = serpError(res.status, json);
  if (error) throw new Error(error);
  return json;
}

// The account call is free; it doesn't use a search.
async function account(key: string) {
  const a = (await serp('account.json', {}, key)) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' ? v : null);
  return {
    searchesLeft: n(a?.total_searches_left),
    perMonth: n(a?.searches_per_month),
  };
}

// The key for live searches, or null for sample data (no key, or sample data chosen in Settings).
const liveKey = async () => ((await load()).settings.sample ? null : readKey());

async function status(test = false): Promise<KeyStatus> {
  const key = await readKey();
  if (!key) {
    if (test) throw new Error('No SerpApi key is saved.');
    return { live: false, saved: false, searchesLeft: null, perMonth: null };
  }
  // A test shows SerpApi's error (bad key, offline); a status check just leaves the counts unknown.
  const a = test
    ? await account(key)
    : await account(key).catch(() => ({ searchesLeft: null, perMonth: null }));
  return { live: !(await load()).settings.sample, saved: true, ...a };
}

async function saveKey(input: unknown): Promise<KeyStatus> {
  const key = text(input).trim();
  if (!/^[A-Za-z0-9]{20,128}$/.test(key))
    throw new Error("That doesn't look like a SerpApi key.");
  if (!(await safeStorage.isAsyncEncryptionAvailable()))
    throw new Error(
      "Windows can't encrypt the key on this PC, so it wasn't saved.",
    );
  const a = await account(key); // fails on a bad key before anything is stored
  await storeKey(key);
  return { live: !(await load()).settings.sample, saved: true, ...a };
}

// Sample mode (no key): real saved responses for one route.
const sampleSearches: unknown[] = [oneWay, roundTrip];
const sampleReturns: unknown[] = [roundTripReturn];
const sampleBookings: unknown[] = [oneWayBooking, roundTripBooking];
const params = (f: unknown) =>
  (f as { search_parameters: Record<string, string | undefined> })
    .search_parameters;

function sampleResult(
  json: unknown,
  q: SearchQuery | null,
  note: string,
): SearchResult {
  const parsed = parseResults(json ?? {});
  return {
    ...parsed,
    itineraries: q ? matchingQuery(parsed.itineraries, q) : parsed.itineraries,
    sample: true,
    note,
  };
}

const live = (json: unknown): SearchResult => ({
  ...parseResults(json),
  sample: false,
  note: null,
});

async function search(input: unknown): Promise<SearchResult> {
  const q = queryOf(input);
  const key = await liveKey();
  // The saved responses are for 1 adult in economy at US prices; other parties or cabins would be made-up fares.
  const covered = q.adults === 1 && q.cabin === 1 && q.region === 'us';
  const r = key
    ? live(await serp('search.json', serpParams(q), key))
    : sampleResult(
        covered
          ? sampleSearches.find(
              (f) =>
                params(f).outbound_date === q.date &&
                (params(f).return_date ?? null) === q.back,
            )
          : null,
        q,
        'Sample data covers only JFK to DEL or BOM for 1 adult in economy at US prices: one way on 10 Mar 2027, or round trip 10–24 Mar 2027. For live flights, add a SerpApi key or turn on live data in Settings.',
      );
  return r;
}

// Return flights for one chosen outbound flight of a round trip.
async function returns(input: unknown, token: unknown): Promise<SearchResult> {
  const q = queryOf(input);
  if (!q.back || typeof token !== 'string')
    throw new Error('Return flights need a round trip and an outbound flight.');
  const key = await liveKey();
  if (key)
    return live(
      await serp(
        'search.json',
        { ...serpParams(q), departure_token: token },
        key,
      ),
    );
  return sampleResult(
    sampleReturns.find((f) => params(f).departure_token === token),
    null,
    'Sample return flights exist only for the cheapest outbound flight. For live flights, add a SerpApi key or turn on live data in Settings.',
  );
}

// Loaded options, so Book never spends another search.
const bookings = new Map<string, Booking>();

async function booking(
  input: unknown,
  token: unknown,
): Promise<Booking | null> {
  if (typeof token !== 'string') return null;
  const q = queryOf(input);
  const key = await liveKey();
  const json = key
    ? await serp('search.json', { ...serpParams(q), booking_token: token }, key)
    : sampleBookings.find((f) => params(f).booking_token === token);
  if (!json) return null;
  const b = parseBooking(json);
  bookings.set(token, b);
  return b;
}

const PARTS: TicketPart[] = ['together', 'departing', 'returning'];

// Booking links are POSTs, so a small auto-submitting page hands them to the user's browser.
const requestOf = (b: Booking | undefined, index: unknown, part: unknown) => {
  const p = PARTS.find((x) => x === part);
  return (
    (typeof index === 'number' && p && b?.options[index]?.[p]?.request) || null
  );
};

const book = (token: unknown, index: unknown, part: unknown) =>
  openRequest(
    typeof token === 'string'
      ? requestOf(bookings.get(token), index, part)
      : null,
  );

async function openRequest(req: BookingRequest | null) {
  if (!req) throw new Error('This booking link is unavailable.');
  const file = path.join(
    app.getPath('temp'),
    `triphunter-book-${randomUUID()}.html`,
  );
  await writeFile(file, bookingPage(req));
  await shell.openExternal(pathToFileURL(file).href);
  // The page holds only Google's click token; the browser has read it well before this.
  setTimeout(() => rm(file, { force: true }).catch(() => {}), 60_000);
}

// Google Flights gives no bag weights or airline links, so this searches the airline's own rules.
function bagRules(airline: unknown) {
  if (typeof airline !== 'string' || !airline.trim() || airline.length > 80)
    throw new Error('Airline unavailable.');
  return shell.openExternal(
    `https://www.google.com/search?q=${encodeURIComponent(`${airline} baggage allowance`)}`,
  );
}

// ---- Saved searches and fare checks ----

function budgetOf(v: unknown): number | null {
  if (v === null || v === '' || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000)
    throw new Error('Enter a budget above 0, or leave it empty.');
  return Math.round(n);
}

async function findSaved(id: unknown): Promise<Saved> {
  const s = (await load()).saved.find((x) => x.id === id);
  if (!s) throw new Error('This saved flight no longer exists.');
  return s;
}

// Saving costs no search: the flight and its fare come from results already on screen.
// With `alert` (the bell) it gets a price alert instead of going to Saved; a flight already
// kept for the other one gains this one.
async function addSaved(
  input: unknown,
  kindIn: unknown,
  outIn: unknown,
  retIn: unknown,
  currencyIn: unknown,
  alertIn?: { budget?: unknown },
): Promise<Saved> {
  const form = formOf(queryOf(input));
  const kind = (['oneway', 'outbound', 'pair'] as const).find(
    (k) => k === kindIn,
  );
  const out = cleanFlight(outIn);
  const ret = kind === 'pair' ? cleanFlight(retIn) : null;
  if (!kind || (kind === 'oneway') === !!form.back)
    throw new Error("This flight doesn't match its search.");
  if (!out || (kind === 'pair' && !ret))
    throw new Error(
      "This flight can't be tracked: its flight number or departure time is unavailable.",
    );
  const alert = !!alertIn;
  const budget = alertIn ? budgetOf(alertIn.budget) : null;
  const d = await load();
  const have = d.saved.find((s) => sameSaved(s, { kind, form, out, ret }));
  if (have && (alert ? have.watch : have.bookmarked))
    throw new Error(
      alert
        ? 'This flight already has an alert.'
        : 'This flight is already saved.',
    );
  if (have) {
    if (alert) Object.assign(have, { watch: true, budget, alerted: null });
    else have.bookmarked = true;
    await save();
    return have;
  }
  if (d.saved.length >= 100)
    throw new Error('You can save up to 100 flights. Delete one first.');
  const price = (ret ?? out).price;
  const currency = CURRENCIES.find((c) => c === currencyIn) ?? form.currency;
  // Baggage and sellers already loaded for this exact flight are kept: free.
  const token = (
    kind === 'pair' ? retIn : kind === 'oneway' ? outIn : null
  ) as Partial<Itinerary> | null;
  const loaded =
    typeof token?.bookingToken === 'string'
      ? bookings.get(token.bookingToken)
      : undefined;
  const s: Saved = {
    id: randomUUID(),
    form,
    kind,
    out,
    ret,
    budget,
    watch: alert,
    bookmarked: !alert,
    created: new Date().toISOString(),
    checks: [
      {
        at: new Date().toISOString(),
        price,
        // The results' own currency: sample fares are USD whatever the setting.
        currency,
        sample: !(await liveKey()),
      },
    ],
    tried: null,
    error: null,
    alerted: null,
    ...(loaded && {
      booking: { at: new Date().toISOString(), currency, data: loaded },
    }),
  };
  d.saved.push(s);
  await save();
  return s;
}

async function updateSaved(id: unknown, patch: unknown): Promise<Saved> {
  const s = await findSaved(id);
  const p = (patch ?? {}) as Partial<Saved>;
  if ('budget' in p) {
    s.budget = budgetOf(p.budget);
    s.alerted = null; // a new budget gets its own first alert
  }
  if (typeof p.watch === 'boolean') s.watch = p.watch;
  if (typeof p.bookmarked === 'boolean') s.bookmarked = p.bookmarked;
  // Out of both Saved and Alerts: nothing shows it any more.
  if (!s.watch && !s.bookmarked) {
    const d = await load();
    d.saved = d.saved.filter((x) => x !== s);
  }
  await save();
  return s;
}

async function removeSaved(id: unknown) {
  const d = await load();
  d.saved = d.saved.filter((s) => s.id !== id);
  await save();
}

// Baggage and sellers for a saved flight: a fresh check finds it again, then 1 booking search.
async function loadSavedBooking(id: unknown): Promise<Saved> {
  const s = await findSaved(id);
  if (s.kind === 'outbound')
    throw new Error('Baggage and booking need a return. Pick one first.');
  const { token } = await checkSaved(s);
  if (!token)
    throw new Error(
      "This flight isn't in today's results, so its booking options can't be loaded.",
    );
  const b = await booking(s.form, token);
  if (!b) throw new Error('Booking options are unavailable for this flight.');
  s.booking = {
    at: new Date().toISOString(),
    currency: s.checks.at(-1)?.currency ?? null,
    data: b,
  };
  await save();
  changed();
  return s;
}

const bookSaved = async (id: unknown, index: unknown, part: unknown) =>
  openRequest(requestOf((await findSaved(id)).booking?.data, index, part));

// Return flights offered for a saved outbound, kept so the pick can be checked against them.
const offered = new Map<string, { out: Itinerary; back: SearchResult }>();
async function savedReturns(id: unknown): Promise<SearchResult> {
  const s = await findSaved(id);
  if (s.kind !== 'outbound')
    throw new Error('This flight already has a return.');
  const r = await search(s.form);
  const out = findFlight(r.itineraries, s.out);
  if (!out?.departureToken)
    throw new Error(
      "This outbound isn't in today's results, so returns can't be loaded.",
    );
  const back = await returns(s.form, out.departureToken);
  offered.set(s.id, { out, back });
  return back;
}

// The picked return turns the outbound-only save into the pair; Undo restores it this session.
const beforePair = new Map<string, Saved>();
async function pairSaved(id: unknown, retIn: unknown): Promise<Saved> {
  const s = await findSaved(id);
  const o = offered.get(s.id);
  const picked = cleanFlight(retIn);
  const ret = o && picked && findFlight(o.back.itineraries, picked);
  const out = o && cleanFlight(o.out);
  if (s.kind !== 'outbound' || !ret || !out)
    throw new Error('Load the return flights again, then pick one.');
  const clean = cleanFlight(ret);
  if (!clean) throw new Error("This return can't be tracked.");
  const pair = { kind: 'pair' as const, form: s.form, out, ret: clean };
  if ((await load()).saved.some((x) => sameSaved(x, pair)))
    throw new Error('This round trip is already saved.');
  beforePair.set(s.id, structuredClone(s));
  const at = new Date().toISOString();
  const loaded = ret.bookingToken ? bookings.get(ret.bookingToken) : undefined;
  Object.assign(s, pair, {
    // Earlier fares were with whichever return was cheapest, so history starts again.
    checks: [
      {
        at,
        price: ret.price,
        currency: o.back.currency,
        sample: o.back.sample,
      },
    ],
    alerted: null,
    error: null,
    booking: loaded
      ? { at, currency: o.back.currency, data: loaded }
      : undefined,
  });
  offered.delete(s.id);
  await save();
  changed();
  return s;
}

async function unpairSaved(id: unknown) {
  const d = await load();
  const i = d.saved.findIndex((s) => s.id === id);
  const old = typeof id === 'string' ? beforePair.get(id) : undefined;
  if (i < 0 || !old) throw new Error("This change can't be undone.");
  d.saved[i] = old;
  beforePair.delete(old.id);
  await save();
  changed();
}

async function deliver(text: string, s: Settings) {
  const channels = enabled(s);
  return channels.length
    ? sendTo(channels, text, s, showWindow)
    : ['No alert channels are turned on.'];
}

async function alert(a: ReturnType<typeof alertOf>, saved: string) {
  const d = await load();
  const held = isQuiet(d.settings.quiet, new Date());
  if (held) d.held = [...d.held, a.text].slice(-50);
  const results = held
    ? ['Held for quiet hours.']
    : await deliver(a.text, d.settings);
  d.log = [
    { at: new Date().toISOString(), ...a, saved, results, held },
    ...d.log,
  ].slice(0, 50);
}

// Alerts held during quiet hours go out together once they end; their log entries get the delivery.
async function sendHeld() {
  const d = await load();
  if (!d.held.length || isQuiet(d.settings.quiet, new Date())) return;
  const text =
    d.held.length === 1
      ? d.held[0]
      : `${d.held.length} fare alerts from quiet hours:\n${d.held.join('\n')}`;
  d.held = [];
  const results = await deliver(text, d.settings);
  const sent = new Date().toISOString();
  for (const l of d.log)
    if (l.held && !l.sent) Object.assign(l, { results, sent });
  await save();
  changed();
}

// Today's fare of a saved flight: reruns its search and finds the flight again (1 search when live);
// a pair also loads that outbound's return flights (1 more). Null price: not in today's results.
// Also gives the found flight's booking token (one way or the pair's return), valid for a while.
async function fareNow(
  s: Saved,
): Promise<{ check: Check; spent: number; token: string | null }> {
  const r = await search(s.form);
  let spent = r.sample ? 0 : 1;
  const out = findFlight(r.itineraries, s.out);
  let found = s.kind === 'oneway' ? out : null;
  let price = out?.price ?? null;
  let currency = r.currency;
  if (s.kind === 'pair') {
    price = null;
    if (out?.departureToken) {
      const back = await returns(s.form, out.departureToken);
      if (!back.sample) spent++;
      found = findFlight(back.itineraries, s.ret!);
      price = found?.price ?? null;
      currency = back.currency;
    }
  }
  return {
    check: { at: new Date().toISOString(), price, currency, sample: r.sample },
    spent,
    token: found?.bookingToken ?? null,
  };
}

// Records the saved flight's fare now and alerts on live fares only. Returns the searches spent.
async function checkSaved(
  s: Saved,
): Promise<{ spent: number; token: string | null }> {
  try {
    const { check: c, spent, token } = await fareNow(s);
    const earlier = s.checks;
    s.checks = [...earlier, c].slice(-MAX_CHECKS);
    s.error = null;
    if (!c.sample) {
      const a = alertFor(c.price, s.budget, s.alerted);
      s.alerted = a.alerted;
      const low = (await load()).settings.alertOn === 'low';
      if (low ? isNewLow(c, earlier) : a.alert)
        await alert(alertOf(s, c, low), s.id);
    }
    return { spent, token };
  } catch (e) {
    s.error = e instanceof Error ? e.message : 'The check failed.';
    throw e;
  } finally {
    await save();
    changed();
  }
}

// ---- Background monitoring ----

const localToday = () => new Date().toLocaleDateString('en-CA');

let ticking = false;
let paused: string | null = null; // since when checks wait for the low-quota warning; logged once, not every tick
// Checks each watched, due search while the monthly cap allows; runs only with a SerpApi key.
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    await sendHeld().catch(() => {});
    const d = await load();
    // Alert-only flights whose departure date passed show nowhere and can't be booked: deleted.
    const keep = d.saved.filter(
      (s) => s.bookmarked || !expired(s, localToday()),
    );
    if (keep.length < d.saved.length) {
      d.saved = keep;
      await save();
    }
    const key = await liveKey();
    if (!d.settings.monitor || !key) return;
    let low: boolean | undefined; // asked once, only when a search is due
    for (const s of d.saved) {
      if (!d.settings.monitor) break; // turned off mid-run
      if (
        !d.saved.includes(s) || // deleted mid-run
        !s.watch ||
        expired(s, localToday()) ||
        !isDue(s, d.settings.hours, Date.now())
      )
        continue;
      const month = monthOf(new Date());
      if (d.usage.month !== month) d.usage = { month, used: 0 };
      if (d.usage.used >= d.settings.cap) break;
      // Low-quota warning: leave the remaining searches for the user's own.
      low ??=
        d.settings.warnBelow > 0 &&
        ((await account(key).catch(() => null))?.searchesLeft ?? Infinity) <
          d.settings.warnBelow;
      if (low) {
        if (!paused)
          log(
            'Background checks paused: searches left are below the warning level.',
          );
        paused ??= new Date().toISOString();
        break;
      }
      paused = null;
      s.tried = new Date().toISOString();
      await checkSaved(s)
        .then(({ spent }) => (d.usage.used += spent))
        .catch((e) =>
          // The error is kept on the saved search; the log gets route and message only.
          log(
            `Check failed, ${s.form.from} → ${s.form.to}: ${e instanceof Error ? e.message : 'unknown error'}`,
          ),
        );
      await save();
    }
  } finally {
    ticking = false;
    changed();
  }
}

function syncTray(on: boolean) {
  if (on && !tray) {
    tray = new Tray(nativeImage.createFromDataURL(trayPng));
    tray.setToolTip('TripHunter · checking saved fares');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open TripHunter', click: showWindow },
        { label: 'Check due searches now', click: () => void tick() },
        { type: 'separator' },
        {
          label: 'Quit TripHunter',
          click: () => {
            quitting = true;
            app.quit();
          },
        },
      ]),
    );
    tray.on('click', showWindow);
  } else if (!on && tray) {
    tray.destroy();
    tray = null;
  }
}

// Squirrel installs run the app through Update.exe; dev runs are never registered.
function syncStartup(on: boolean) {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({
    openAtLogin: on,
    path: path.resolve(path.dirname(process.execPath), '..', 'Update.exe'),
    args: [
      '--processStart',
      `"${path.basename(process.execPath)}"`,
      '--process-start-args',
      '"--hidden"',
    ],
  });
}

async function monitorState(): Promise<MonitorState> {
  const d = await load();
  const month = monthOf(new Date());
  return {
    settings: d.settings,
    usage: d.usage.month === month ? d.usage : { month, used: 0 },
    log: d.log,
    paused: d.settings.monitor ? paused : null,
    secrets: await hasSecrets(),
    packaged: app.isPackaged,
  };
}

async function saveSettings(input: unknown): Promise<MonitorState> {
  const d = await load();
  d.settings = cleanSettings(input, d.settings);
  await save();
  applyLook(d.settings);
  syncTray(d.settings.monitor);
  syncStartup(d.settings.monitor && d.settings.startup);
  if (d.settings.monitor) setTimeout(() => void tick(), 5_000);
  return monitorState();
}

async function saveSecret(name: unknown, value: unknown) {
  if (name !== 'smtp' && name !== 'telegram')
    throw new Error('Unknown secret.');
  const v = typeof value === 'string' ? value.trim() : '';
  if (v.length > 500) throw new Error('That is too long.');
  if (name === 'telegram' && v && !/^\d{5,20}:[\w-]{20,64}$/.test(v))
    throw new Error("That doesn't look like a Telegram bot token.");
  await setSecret(name, v || null);
  return monitorState();
}

// Sends only when the user presses Test; the text says it's a test.
async function testAlert(channel: unknown): Promise<string> {
  const c = CHANNELS.find((x) => x === channel);
  if (!c) throw new Error('Unknown channel.');
  const [line] = await sendTo(
    [c],
    'TripHunter test alert. Fare alerts show the route and price here.',
    (await load()).settings,
    showWindow,
  );
  return line;
}

// ---- Persona vault ----
// The file holds two sealed copies (vault.ts): one opened by the 6-digit PIN (it also carries the passphrase,
// for backups), one by the recovery passphrase. Windows (DPAPI) encrypts the whole file again, which is what
// keeps a copied file's PIN copy from being guessed on another PC. Older files: the passphrase copy alone.
// The UI sees a masked view (personaView); full values only on an explicit reveal; the vault locks after the idle time in Settings and when hidden.

const VAULT = 'persona.vault';
// pin is null after a passphrase or backup unlock, until a PIN is chosen.
let vault: { persona: Persona; pass: string; pin: string | null } | null = null;
let lockTimer: ReturnType<typeof setTimeout> | undefined;

function lockPersona() {
  if (!vault) return;
  vault = null;
  clearTimeout(lockTimer);
  win?.webContents.send('persona:changed');
}

function unlocked() {
  if (!vault) throw new Error('Persona is locked. Unlock it first.');
  void load().then((d) => {
    clearTimeout(lockTimer);
    if (vault)
      lockTimer = setTimeout(lockPersona, d.settings.lockMins * 60_000);
  });
  return vault;
}

const vaultExists = () =>
  access(dataPath(VAULT)).then(
    () => true,
    () => false,
  );

async function writeVault(persona: Persona, pass: string, pin: string | null) {
  if (!safeStorage.isEncryptionAvailable())
    throw new Error(
      "Windows can't encrypt data on this PC, so Persona wasn't saved.",
    );
  const rec = seal(persona, pass);
  const text = pin
    ? JSON.stringify({
        v: 2,
        pin: await sealText(JSON.stringify({ persona, pass }), pin),
        rec: await rec,
      })
    : await rec;
  await writeAtomic(VAULT, safeStorage.encryptString(text));
  vault = { persona, pass, pin };
  unlocked();
}

async function readVault(): Promise<{ pin?: string; rec: string }> {
  if (!(await vaultExists())) throw new Error('There is no Persona vault yet.');
  let text: string;
  try {
    text = safeStorage.decryptString(await readFile(dataPath(VAULT)));
  } catch {
    throw new Error(
      "This PC's Windows account can't open the vault. Restore it from a backup file.",
    );
  }
  let f: { v?: number; pin: string; rec: string } | null = null;
  try {
    f = JSON.parse(text);
  } catch {} // damaged: unseal below gives its one plain message
  return f?.v === 2 ? f : { rec: text };
}

function pinOf(v: unknown): string {
  const problem = typeof v === 'string' ? pinProblem(v) : 'Use six digits.';
  if (problem) throw new Error(problem);
  return v as string;
}

function passOf(v: unknown): string {
  if (typeof v !== 'string' || v.length < MIN_PASSPHRASE || v.length > 1000)
    throw new Error(
      `Use a passphrase of at least ${MIN_PASSPHRASE} characters.`,
    );
  return v;
}

async function personaStatus(): Promise<PersonaStatus> {
  const exists = await vaultExists();
  return {
    exists,
    unlocked: !!vault,
    view: vault ? personaView(vault.persona) : null,
    pin: vault
      ? !!vault.pin
      : exists && !!(await readVault().catch(() => null))?.pin,
    needsPin: !!vault && !vault.pin,
  };
}

async function createPersona(input: unknown) {
  const { pin, pass } = (input ?? {}) as Record<string, unknown>;
  const p = passOf(pass),
    n = pinOf(pin);
  if (await vaultExists()) throw new Error('A Persona vault already exists.');
  await writeVault({}, p, n);
  return personaStatus();
}

// { pin } for every day; { pass } for an older vault or a forgotten PIN, which then asks for a new PIN.
async function unlockPersona(input: unknown) {
  const { pin, pass } = (input ?? {}) as Record<string, unknown>;
  const f = await readVault();
  if (typeof pin === 'string') {
    if (!f.pin) throw new Error('This vault opens with your passphrase.');
    let o: { persona: unknown; pass: string };
    try {
      o = JSON.parse(await unsealText(f.pin, pin));
    } catch {
      throw new Error("That PIN didn't match.");
    }
    vault = { persona: cleanPersona(o.persona), pass: o.pass, pin };
  } else {
    if (typeof pass !== 'string' || !pass)
      throw new Error('Enter your passphrase.');
    vault = { persona: await unseal(f.rec, pass), pass, pin: null };
  }
  unlocked();
  return personaStatus();
}

async function setPersonaPin(pin: unknown) {
  const v = unlocked();
  await writeVault(v.persona, v.pass, pinOf(pin));
  return personaStatus();
}

// A field's value, or doc:<id> for that document's number.
function valueOf(key: unknown): string {
  const p = unlocked().persona;
  if (typeof key === 'string' && key.startsWith('doc:'))
    return p.docs?.find((d) => 'doc:' + d.id === key)?.number ?? '';
  const k = PERSONA_FIELDS.find(([x]) => x === key)?.[0];
  if (!k) throw new Error('Unknown Persona field.');
  return p[k] ?? '';
}

// One edit: some fields (empty clears one), one document added or replaced, or one removed.
async function savePersona(patch: unknown) {
  const v = unlocked();
  const { fields, doc, removeDoc } = (patch ?? {}) as Record<string, unknown>;
  if (JSON.stringify(patch ?? null).length > 20_000)
    throw new Error('That edit is too long.');
  const next: Record<string, unknown> = { ...v.persona };
  if (fields && typeof fields === 'object')
    for (const [k] of PERSONA_FIELDS)
      if (k in fields) next[k] = (fields as Record<string, unknown>)[k];
  let docs = v.persona.docs ?? [];
  if (doc && typeof doc === 'object') {
    const d = doc as Record<string, unknown>;
    if (
      !['country', 'type', 'nationality', 'number', 'issued', 'expires'].some(
        (k) => typeof d[k] === 'string' && d[k].trim(),
      )
    )
      throw new Error('Fill in at least one detail first.');
    const id = (doc as { id?: unknown }).id;
    docs = docs.some((d) => d.id === id)
      ? docs.map((d) => (d.id === id ? (doc as typeof d) : d))
      : [...docs, { ...(doc as object), id: '' } as (typeof docs)[number]];
  }
  if (typeof removeDoc === 'string')
    docs = docs.filter((d) => d.id !== removeDoc);
  await writeVault(cleanPersona({ ...next, docs }), v.pass, v.pin);
  return personaStatus();
}

// Dev builds only: a made-up traveller replaces the vault, so the Persona screens can be tried without retyping.
async function samplePersona() {
  if (app.isPackaged)
    throw new Error('Sample data is only in development builds.');
  const doc = (d: Record<string, string>) => ({ id: '', ...d });
  await writeVault(
    cleanPersona({
      name: 'Maya Quinn',
      dob: '1991-03-09',
      sex: 'Female',
      birthplace: 'Belfast',
      mobile: '+971 50 412 7789',
      email: 'maya.quinn@example.com',
      address: 'Apt 1204, Marina Gate 2, Dubai',
      emergencyName: 'Ruth Quinn',
      emergencyRelation: 'Mother',
      emergencyPhone: '+44 7700 900461',
      seat: 'Aisle',
      meal: 'Vegetarian (VGML)',
      docs: [
        doc({
          kind: 'passport',
          country: 'GB',
          nationality: 'British',
          number: '548213907',
          issued: '2017-05-02',
          expires: '2027-04-02',
        }),
        doc({
          kind: 'passport',
          country: 'IE',
          nationality: 'Irish',
          cover: 'burgundy',
          number: 'PA4829163',
          issued: '2023-08-14',
          expires: '2033-08-13',
        }),
        doc({
          kind: 'visa',
          country: 'US',
          type: 'B1/B2 visitor',
          number: 'R7731406',
          issued: '2022-02-10',
          expires: '2032-02-08',
          entries: 'multiple',
        }),
        doc({
          kind: 'permit',
          country: 'AE',
          type: 'Residence',
          number: '784199455218732',
          issued: '2025-01-10',
          expires: '2027-01-09',
        }),
      ],
    }),
    unlocked().pass,
    unlocked().pin,
  );
  return personaStatus();
}

const reveal = (key: unknown) => valueOf(key) || null;

// The clipboard is cleared after the time in Settings unless something else was copied since.
async function copyField(key: unknown) {
  const value = valueOf(key);
  if (!value) throw new Error('This field is empty.');
  await clipboard.writeText(value);
  setTimeout(
    async () => {
      if ((await clipboard.readText().catch(() => '')) === value)
        clipboard.clear();
    },
    (await load()).settings.clipSecs * 1000,
  );
}

const FILTERS = [
  { name: 'TripHunter Persona backup', extensions: ['thpersona'] },
];
const windowOf = (e: IpcMainInvokeEvent) =>
  BrowserWindow.fromWebContents(e.sender)!;

// The backup stays sealed with the passphrase, so it is never written unencrypted.
async function exportPersona(e: IpcMainInvokeEvent): Promise<boolean> {
  const v = unlocked();
  const { canceled, filePath } = await dialog.showSaveDialog(windowOf(e), {
    title: 'Export Persona backup',
    defaultPath: 'TripHunter Persona.thpersona',
    filters: FILTERS,
  });
  if (canceled || !filePath) return false;
  await writeFile(filePath, await seal(v.persona, v.pass));
  return true;
}

async function importPersona(e: IpcMainInvokeEvent, pass: unknown) {
  if (typeof pass !== 'string' || !pass)
    throw new Error("Enter the backup's passphrase.");
  const { canceled, filePaths } = await dialog.showOpenDialog(windowOf(e), {
    title: 'Restore Persona backup',
    filters: FILTERS,
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return null;
  if ((await stat(filePaths[0])).size > 1_000_000)
    throw new Error("That isn't a TripHunter Persona file.");
  const persona = await unseal(await readFile(filePaths[0], 'utf8'), pass);
  await writeVault(persona, pass, null); // passphrase-only until a PIN is chosen
  return personaStatus();
}

async function deletePersona() {
  await rm(dataPath(VAULT), { force: true });
  lockPersona();
  return personaStatus();
}

// ---- Check for updates (Settings › About): asks GitHub only when clicked; Update now installs it ----
const REPO = 'Saurav7140/TripHunter';
// The newer release's page and installer; the UI can't pass a link of its own.
let update: {
  page: string;
  setup: { url: string; sha256: string; name: string } | null;
} | null = null;

async function checkUpdate(): Promise<{
  version: string;
  inApp: boolean; // Update now can install it; otherwise only the release page
} | null> {
  const res = await fetch(
    `https://api.github.com/repos/${REPO}/releases?per_page=10`,
    {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15_000),
    },
  ).catch(() => null);
  if (!res?.ok) throw new Error("Couldn't reach GitHub. Try again later.");
  const releases = (await res.json()) as {
    tag_name: string;
    html_url: string;
    draft: boolean;
    assets?: { name: string; browser_download_url: string; digest?: string }[];
  }[];
  // Betas are GitHub pre-releases, which /releases/latest leaves out.
  const top = releases
    .filter((r) => !r.draft && typeof r.tag_name === 'string')
    .reduce<(typeof releases)[number] | null>(
      (best, r) =>
        !best || newerVersion(r.tag_name, best.tag_name) ? r : best,
      null,
    );
  const ok =
    top &&
    newerVersion(top.tag_name, app.getVersion()) &&
    top.html_url.startsWith(`https://github.com/${REPO}/releases/`);
  if (!ok) return (update = null);
  // Only this repo's installer with the SHA-256 GitHub records for it.
  const a = top.assets?.find(
    (x) =>
      /^TripHunter-Setup-[\w.-]+\.exe$/.test(x.name) &&
      x.browser_download_url.startsWith(
        `https://github.com/${REPO}/releases/download/`,
      ) &&
      /^sha256:[0-9a-f]{64}$/.test(x.digest ?? ''),
  );
  update = {
    page: top.html_url,
    setup: a
      ? {
          url: a.browser_download_url,
          sha256: a.digest!.slice(7),
          name: a.name,
        }
      : null,
  };
  return {
    version: top.tag_name.replace(/^v/, ''),
    inApp: !!update.setup && app.isPackaged,
  };
}

// Downloads the installer, checks it against GitHub's SHA-256, runs it silently and quits; it reopens the app.
async function installUpdate() {
  const s = update?.setup;
  if (!s || !app.isPackaged)
    throw new Error('This update can only be downloaded from its page.');
  const file = await fetch(s.url, { signal: AbortSignal.timeout(10 * 60_000) })
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .catch(() => null);
  if (!file) throw new Error("Couldn't download the update. Try again later.");
  const data = Buffer.from(file);
  if (createHash('sha256').update(data).digest('hex') !== s.sha256)
    throw new Error(
      "The download didn't match the release, so it wasn't installed.",
    );
  const exe = path.join(app.getPath('temp'), s.name);
  await writeFile(exe, data);
  await new Promise<void>((ok, fail) => {
    const c = spawn(
      exe,
      ['/SILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'],
      { detached: true, stdio: 'ignore' },
    );
    c.once('spawn', () => (c.unref(), ok()));
    c.once('error', () => fail(new Error("Couldn't start the installer.")));
  });
  quitting = true;
  app.quit();
}

// ---- Your data: backup, price history, delete everything ----

const BACKUP = [{ name: 'TripHunter backup', extensions: ['json'] }];

// Saved searches and settings only: keys, alert passwords and Persona live in other files and never go in.
async function exportData(e: IpcMainInvokeEvent): Promise<boolean> {
  const { canceled, filePath } = await dialog.showSaveDialog(windowOf(e), {
    title: 'Back up saved flights and settings',
    defaultPath: `TripHunter backup ${localToday()}.json`,
    filters: BACKUP,
  });
  if (canceled || !filePath) return false;
  const d = await load();
  await writeFile(
    filePath,
    JSON.stringify(
      { app: 'TripHunter', v: 1, saved: d.saved, settings: d.settings },
      null,
      1,
    ),
  );
  return true;
}

// Adds the file's saved flights that aren't here yet and takes its settings; nothing saved here is removed.
async function importData(e: IpcMainInvokeEvent): Promise<string | null> {
  const { canceled, filePaths } = await dialog.showOpenDialog(windowOf(e), {
    title: 'Restore a TripHunter backup',
    filters: BACKUP,
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return null;
  const bad = "That isn't a TripHunter backup file.";
  if ((await stat(filePaths[0])).size > 10_000_000) throw new Error(bad);
  let file: { app?: unknown; saved?: unknown; settings?: unknown };
  try {
    file = JSON.parse(await readFile(filePaths[0], 'utf8'));
  } catch {
    throw new Error(bad);
  }
  if (file?.app !== 'TripHunter') throw new Error(bad);
  const d = await load();
  const all = Array.isArray(file.saved) ? file.saved.length : 0;
  const added = importable(
    file.saved,
    d.saved,
    (f) => {
      try {
        return formOf(queryOf(f));
      } catch {
        return null; // invalid or already departed
      }
    },
    100 - d.saved.length,
  );
  d.saved.push(...added);
  await saveSettings(file.settings);
  changed();
  const skipped = all - added.length;
  return `Added ${added.length} saved flight${added.length === 1 ? '' : 's'}${skipped ? `, skipped ${skipped} already saved, past or invalid` : ''}. Settings restored.`;
}

async function clearHistory() {
  const d = await load();
  for (const s of d.saved) {
    s.checks = [];
    s.alerted = null;
  }
  await save();
  changed();
}

// Our files in the app's data folder; Chromium's own caches there hold no TripHunter data.
async function wipe() {
  const dir = app.getPath('userData');
  const ours = (await readdir(dir)).filter((f) =>
    /^(data(\.damaged-\d+)?\.json|secrets|serpapi-key|persona\.vault)(\.tmp)?$/.test(
      f,
    ),
  );
  await Promise.all(
    [...ours.map((f) => path.join(dir, f)), app.getPath('logs')].map((f) =>
      rm(f, { force: true, recursive: true }),
    ),
  );
  await rm(dataPath('wipe'), { force: true });
}

// Marks the data for deletion and restarts; the next start deletes it before anything is loaded, so no write can race it.
async function deleteAll() {
  await writeFile(dataPath('wipe'), '');
  syncStartup(false);
  app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') });
  app.exit(0);
}

// The app window never navigates away or opens other windows; links go to the browser via book() and bagRules().
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (e) => {
    // Dev only: Vite reloads the page from its own server, and blocking that aborts the first load (blank window).
    const dev = MAIN_WINDOW_VITE_DEV_SERVER_URL;
    if (dev && new URL(e.url).origin === new URL(dev).origin) return;
    e.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  if (!primary) return;
  // "Delete everything" was confirmed before the restart; a failed wipe keeps the mark and retries next start.
  if (
    await access(dataPath('wipe')).then(
      () => true,
      () => false,
    )
  )
    await wipe().catch(() => {});
  log(`TripHunter ${app.getVersion()} started.`);
  // The installed app has no File/Edit/View menu; dev keeps it for DevTools and reload.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  // Monitor only: Electron still handles the crash as before.
  process.on('uncaughtExceptionMonitor', (e) => log(`Error: ${e.message}`));
  session.defaultSession.setPermissionRequestHandler((_wc, _p, done) =>
    done(false),
  );
  ipcMain.handle('flights:search', (_e, form: unknown) => search(form));
  ipcMain.handle('flights:returns', (_e, form: unknown, token: unknown) =>
    returns(form, token),
  );
  ipcMain.handle('flights:booking', (_e, form: unknown, token: unknown) =>
    booking(form, token),
  );
  ipcMain.handle(
    'flights:book',
    (_e, token: unknown, i: unknown, part: unknown) => book(token, i, part),
  );
  ipcMain.handle('web:bag-rules', (_e, airline: unknown) => bagRules(airline));
  ipcMain.handle('key:status', () => status());
  ipcMain.handle('key:test', () => status(true));
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('app:update', () => checkUpdate());
  ipcMain.handle(
    'app:download',
    () => update && shell.openExternal(update.page),
  );
  ipcMain.handle('app:install-update', () => installUpdate());
  // Fixed addresses only: the UI can't open arbitrary links.
  ipcMain.handle('web:serpapi', () =>
    shell.openExternal('https://serpapi.com/users/sign_up'),
  );
  ipcMain.handle('app:logs', async () => {
    log('Log folder opened.');
    await logging;
    const err = await shell.openPath(app.getPath('logs'));
    if (err) throw new Error("Couldn't open the log folder.");
  });
  ipcMain.handle('app:data-folder', () => app.getPath('userData'));
  ipcMain.handle('app:open-data', async () => {
    const err = await shell.openPath(app.getPath('userData'));
    if (err) throw new Error("Couldn't open the data folder.");
  });
  ipcMain.handle('data:export', (e) => exportData(e));
  ipcMain.handle('data:import', (e) => importData(e));
  ipcMain.handle('data:clear-history', () => clearHistory());
  ipcMain.handle('data:delete-all', () => deleteAll());
  ipcMain.handle('key:save', (_e, key: unknown) => saveKey(key));
  ipcMain.handle('key:remove', () => rm(keyFile(), { force: true }));

  ipcMain.handle('saved:list', async () => (await load()).saved);
  ipcMain.handle(
    'saved:add',
    (
      _e,
      form: unknown,
      kind: unknown,
      out: unknown,
      ret: unknown,
      currency: unknown,
      alert?: { budget?: unknown },
    ) => addSaved(form, kind, out, ret, currency, alert),
  );
  ipcMain.handle('saved:booking', (_e, id: unknown) => loadSavedBooking(id));
  ipcMain.handle('saved:book', (_e, id: unknown, i: unknown, part: unknown) =>
    bookSaved(id, i, part),
  );
  ipcMain.handle('saved:returns', (_e, id: unknown) => savedReturns(id));
  ipcMain.handle('saved:pair', (_e, id: unknown, ret: unknown) =>
    pairSaved(id, ret),
  );
  ipcMain.handle('saved:unpair', (_e, id: unknown) => unpairSaved(id));
  ipcMain.handle('saved:update', (_e, id: unknown, patch: unknown) =>
    updateSaved(id, patch),
  );
  ipcMain.handle('saved:remove', (_e, id: unknown) => removeSaved(id));
  ipcMain.handle('saved:check', async (_e, id: unknown) => {
    const s = await findSaved(id);
    await checkSaved(s);
    return s;
  });

  ipcMain.handle('monitor:state', () => monitorState());
  ipcMain.handle('monitor:save', (_e, s: unknown) => saveSettings(s));
  ipcMain.handle('monitor:secret', (_e, name: unknown, value: unknown) =>
    saveSecret(name, value),
  );
  ipcMain.handle('monitor:test', (_e, channel: unknown) => testAlert(channel));
  ipcMain.handle('monitor:run', () => tick());

  ipcMain.handle('persona:status', () => personaStatus());
  ipcMain.handle('persona:create', (_e, pass: unknown) => createPersona(pass));
  ipcMain.handle('persona:unlock', (_e, input: unknown) =>
    unlockPersona(input),
  );
  ipcMain.handle('persona:pin', (_e, pin: unknown) => setPersonaPin(pin));
  ipcMain.handle('persona:lock', () => lockPersona());
  ipcMain.handle('persona:save', (_e, patch: unknown) => savePersona(patch));
  ipcMain.handle('persona:sample', () => samplePersona());
  ipcMain.handle('persona:reveal', (_e, f: unknown) => reveal(f));
  ipcMain.handle('persona:copy', (_e, f: unknown) => copyField(f));
  ipcMain.handle('persona:export', (e) => exportPersona(e));
  ipcMain.handle('persona:import', (e, pass: unknown) =>
    importPersona(e, pass),
  );
  ipcMain.handle('persona:delete', () => deletePersona());

  const { settings } = await load();
  applyLook(settings); // before the window, so it opens in the right theme
  syncTray(settings.monitor);
  // Started with Windows: stay in the tray while monitoring is on.
  createWindow(!(process.argv.includes('--hidden') && settings.monitor));
  app.on('second-instance', showWindow);
  app.on('before-quit', () => (quitting = true));
  powerMonitor.on('lock-screen', lockPersona);
  powerMonitor.on('suspend', lockPersona);
  powerMonitor.on('resume', () => setTimeout(() => void tick(), 60_000));
  setTimeout(() => void tick(), 60_000);
  setInterval(() => void tick(), 10 * 60_000);

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
