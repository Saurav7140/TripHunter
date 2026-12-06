import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  safeStorage,
  session,
  shell,
  Tray,
} from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { access, readFile, rm, stat, writeFile } from 'node:fs/promises';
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
  PERSONA_FIELDS,
  alertFor,
  alertText,
  checkOf,
  cleanSettings,
  expired,
  formOf,
  isDue,
  monthOf,
  sameForm,
} from './saved';
import type {
  Check,
  MonitorState,
  Persona,
  PersonaField,
  PersonaStatus,
  Saved,
} from './saved';
import { cleanPersona, seal, unseal } from './vault';

// Squirrel install/uninstall events quit at once; so does a second copy, after showing the first one.
const primary = !started && app.requestSingleInstanceLock();
if (!primary) app.quit();

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

function createWindow(show = true) {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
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

// The last search's fare, so saving that search records it without spending another.
let lastSearch: { form: SearchForm; check: Check } | null = null;

async function search(input: unknown): Promise<SearchResult> {
  const q = queryOf(input);
  const key = await readKey();
  const r = key
    ? live(await serp('search.json', serpParams(q), key))
    : sampleResult(
        sampleSearches.find(
          (f) =>
            params(f).outbound_date === q.date &&
            (params(f).return_date ?? null) === q.back,
        ),
        q,
        'Sample data covers only JFK to DEL or BOM: one way on 10 Mar 2027, or round trip 10–24 Mar 2027. Add a SerpApi key in Settings for live flights.',
      );
  lastSearch = { form: formOf(q), check: checkOf(r, new Date().toISOString()) };
  return r;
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
  if (!s) throw new Error('This saved search no longer exists.');
  return s;
}

async function addSaved(input: unknown, budget: unknown): Promise<Saved> {
  const form = formOf(queryOf(input));
  const b = budgetOf(budget);
  const d = await load();
  if (d.saved.some((s) => sameForm(s.form, form)))
    throw new Error('This search is already saved.');
  if (d.saved.length >= 100)
    throw new Error('You can save up to 100 searches. Delete one first.');
  const s: Saved = {
    id: randomUUID(),
    form,
    budget: b,
    watch: true,
    created: new Date().toISOString(),
    checks:
      lastSearch && sameForm(lastSearch.form, form) ? [lastSearch.check] : [],
    tried: null,
    error: null,
    alerted: null,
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
  await save();
  return s;
}

async function removeSaved(id: unknown) {
  const d = await load();
  d.saved = d.saved.filter((s) => s.id !== id);
  await save();
}

async function alert(text: string) {
  const d = await load();
  const channels = enabled(d.settings);
  const results = channels.length
    ? await sendTo(channels, text, d.settings, showWindow)
    : ['No alert channels are turned on.'];
  d.log = [{ at: new Date().toISOString(), text, results }, ...d.log].slice(
    0,
    50,
  );
}

// Runs the saved search (1 search when live), records its lowest fare, and alerts on live fares only.
async function checkSaved(s: Saved): Promise<Saved> {
  try {
    const c = checkOf(await search(s.form), new Date().toISOString());
    s.checks = [...s.checks, c].slice(-MAX_CHECKS);
    s.error = null;
    if (!c.sample) {
      const a = alertFor(c.price, s.budget, s.alerted);
      s.alerted = a.alerted;
      if (a.alert) await alert(alertText(s, c));
    }
    return s;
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
// Checks each watched, due search while the monthly cap allows; runs only with a SerpApi key.
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const d = await load();
    if (!d.settings.monitor || !(await readKey())) return;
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
      s.tried = new Date().toISOString();
      await checkSaved(s)
        .then(() => d.usage.used++)
        .catch(() => {}); // the error is kept on the saved search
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
    secrets: await hasSecrets(),
    packaged: app.isPackaged,
  };
}

async function saveSettings(input: unknown): Promise<MonitorState> {
  const d = await load();
  d.settings = cleanSettings(input, d.settings);
  await save();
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
// The file is sealed with the user's passphrase (vault.ts), then encrypted again by Windows (DPAPI).
// Values reach the UI only on an explicit reveal; the vault locks after 5 idle minutes and when hidden.

const VAULT = 'persona.vault';
let vault: { persona: Persona; pass: string } | null = null;
let lockTimer: ReturnType<typeof setTimeout> | undefined;

function lockPersona() {
  if (!vault) return;
  vault = null;
  clearTimeout(lockTimer);
  win?.webContents.send('persona:changed');
}

function unlocked() {
  if (!vault) throw new Error('Persona is locked. Unlock it first.');
  clearTimeout(lockTimer);
  lockTimer = setTimeout(lockPersona, 5 * 60_000);
  return vault;
}

const vaultExists = () =>
  access(dataPath(VAULT)).then(
    () => true,
    () => false,
  );

async function writeVault(persona: Persona, pass: string) {
  if (!safeStorage.isEncryptionAvailable())
    throw new Error(
      "Windows can't encrypt data on this PC, so Persona wasn't saved.",
    );
  await writeAtomic(
    VAULT,
    safeStorage.encryptString(await seal(persona, pass)),
  );
  vault = { persona, pass };
  unlocked();
}

function passOf(v: unknown): string {
  if (typeof v !== 'string' || v.length < MIN_PASSPHRASE || v.length > 1000)
    throw new Error(
      `Use a passphrase of at least ${MIN_PASSPHRASE} characters.`,
    );
  return v;
}

async function personaStatus(): Promise<PersonaStatus> {
  return {
    exists: await vaultExists(),
    unlocked: !!vault,
    filled: vault ? (Object.keys(vault.persona) as PersonaField[]) : [],
  };
}

async function createPersona(pass: unknown) {
  const p = passOf(pass);
  if (await vaultExists()) throw new Error('A Persona vault already exists.');
  await writeVault({}, p);
  return personaStatus();
}

async function unlockPersona(pass: unknown) {
  if (typeof pass !== 'string' || !pass)
    throw new Error('Enter your passphrase.');
  if (!(await vaultExists())) throw new Error('There is no Persona vault yet.');
  let sealed: string;
  try {
    sealed = safeStorage.decryptString(await readFile(dataPath(VAULT)));
  } catch {
    throw new Error(
      "This PC's Windows account can't open the vault. Restore it from a backup file.",
    );
  }
  vault = { persona: await unseal(sealed, pass), pass };
  unlocked();
  return personaStatus();
}

const fieldOf = (f: unknown): PersonaField => {
  const k = PERSONA_FIELDS.find(([x]) => x === f)?.[0];
  if (!k) throw new Error('Unknown Persona field.');
  return k;
};

async function setField(f: unknown, value: unknown) {
  const v = unlocked();
  if (typeof value !== 'string' || value.length > 500)
    throw new Error('Use at most 500 characters.');
  await writeVault(cleanPersona({ ...v.persona, [fieldOf(f)]: value }), v.pass);
  return personaStatus();
}

const reveal = (f: unknown) => unlocked().persona[fieldOf(f)] ?? null;

// The clipboard is cleared after 30 seconds unless something else was copied since.
async function copyField(f: unknown) {
  const value = unlocked().persona[fieldOf(f)];
  if (!value) throw new Error('This field is empty.');
  await clipboard.writeText(value);
  setTimeout(async () => {
    if ((await clipboard.readText().catch(() => '')) === value)
      clipboard.clear();
  }, 30_000);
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
  await writeVault(persona, pass);
  return personaStatus();
}

async function deletePersona() {
  await rm(dataPath(VAULT), { force: true });
  lockPersona();
  return personaStatus();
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

  ipcMain.handle('saved:list', async () => (await load()).saved);
  ipcMain.handle('saved:add', (_e, form: unknown, budget: unknown) =>
    addSaved(form, budget),
  );
  ipcMain.handle('saved:update', (_e, id: unknown, patch: unknown) =>
    updateSaved(id, patch),
  );
  ipcMain.handle('saved:remove', (_e, id: unknown) => removeSaved(id));
  ipcMain.handle('saved:check', async (_e, id: unknown) =>
    checkSaved(await findSaved(id)),
  );

  ipcMain.handle('monitor:state', () => monitorState());
  ipcMain.handle('monitor:save', (_e, s: unknown) => saveSettings(s));
  ipcMain.handle('monitor:secret', (_e, name: unknown, value: unknown) =>
    saveSecret(name, value),
  );
  ipcMain.handle('monitor:test', (_e, channel: unknown) => testAlert(channel));
  ipcMain.handle('monitor:run', () => tick());

  ipcMain.handle('persona:status', () => personaStatus());
  ipcMain.handle('persona:create', (_e, pass: unknown) => createPersona(pass));
  ipcMain.handle('persona:unlock', (_e, pass: unknown) => unlockPersona(pass));
  ipcMain.handle('persona:lock', () => lockPersona());
  ipcMain.handle('persona:set', (_e, f: unknown, v: unknown) => setField(f, v));
  ipcMain.handle('persona:reveal', (_e, f: unknown) => reveal(f));
  ipcMain.handle('persona:copy', (_e, f: unknown) => copyField(f));
  ipcMain.handle('persona:export', (e) => exportPersona(e));
  ipcMain.handle('persona:import', (e, pass: unknown) =>
    importPersona(e, pass),
  );
  ipcMain.handle('persona:delete', () => deletePersona());

  const { settings } = await load();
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
