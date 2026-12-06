import {
  app,
  BrowserWindow,
  ipcMain,
  safeStorage,
  session,
  shell,
} from 'electron';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import started from 'electron-squirrel-startup';
import oneWay from '../fixtures/serpapi/one-way.json';
import roundTrip from '../fixtures/serpapi/round-trip-outbound.json';
import oneWayBooking from '../fixtures/serpapi/booking-options.json';
import roundTripReturn from '../fixtures/serpapi/round-trip-return.json';
import roundTripBooking from '../fixtures/serpapi/round-trip-booking.json';
import {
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
  KeyStatus,
  SearchForm,
  SearchQuery,
  SearchResult,
  TicketPart,
} from './flights';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

const createWindow = () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
    },
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  // Open the DevTools in development only.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) mainWindow.webContents.openDevTools();
};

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
async function searchesLeft(key: string): Promise<number | null> {
  const left = (
    (await serp('account.json', {}, key)) as Record<string, unknown>
  )?.total_searches_left;
  return typeof left === 'number' ? left : null;
}

async function status(): Promise<KeyStatus> {
  const key = await readKey();
  if (!key) return { live: false, searchesLeft: null };
  return {
    live: true,
    searchesLeft: await searchesLeft(key).catch(() => null),
  };
}

async function saveKey(input: unknown): Promise<KeyStatus> {
  const key = text(input).trim();
  if (!/^[A-Za-z0-9]{20,128}$/.test(key))
    throw new Error("That doesn't look like a SerpApi key.");
  if (!(await safeStorage.isAsyncEncryptionAvailable()))
    throw new Error(
      "Windows can't encrypt the key on this PC, so it wasn't saved.",
    );
  const left = await searchesLeft(key); // fails on a bad key before anything is stored
  await storeKey(key);
  return { live: true, searchesLeft: left };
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
  const key = await readKey();
  if (key) return live(await serp('search.json', serpParams(q), key));
  return sampleResult(
    sampleSearches.find(
      (f) =>
        params(f).outbound_date === q.date &&
        (params(f).return_date ?? null) === q.back,
    ),
    q,
    'Sample data covers only JFK to DEL or BOM: one way on 10 Mar 2027, or round trip 10–24 Mar 2027. Add a SerpApi key in Settings for live flights.',
  );
}

// Return flights for one chosen outbound flight of a round trip.
async function returns(input: unknown, token: unknown): Promise<SearchResult> {
  const q = queryOf(input);
  if (!q.back || typeof token !== 'string')
    throw new Error('Return flights need a round trip and an outbound flight.');
  const key = await readKey();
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
    'Sample return flights exist only for the cheapest outbound flight. Add a SerpApi key in Settings for live flights.',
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
  const key = await readKey();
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
async function book(token: unknown, index: unknown, part: unknown) {
  const p = PARTS.find((x) => x === part);
  const req =
    typeof token === 'string' && typeof index === 'number' && p
      ? bookings.get(token)?.options[index]?.[p]?.request
      : null;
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

// The app window never navigates away or opens other windows; links go to the browser via book() and bagRules().
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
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
  ipcMain.handle('key:save', (_e, key: unknown) => saveKey(key));
  ipcMain.handle('key:remove', () => rm(keyFile(), { force: true }));
  createWindow();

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
