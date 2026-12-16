// Local app data (saved searches, settings, alert log) and encrypted secrets, in the app's data folder. Main process only.
import { app, safeStorage } from 'electron';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { cleanSettings, defaultSettings } from './saved';
import type { AlertLog, Saved, SecretName, Settings, Usage } from './saved';

export type Data = {
  saved: Saved[];
  settings: Settings;
  usage: Usage;
  log: AlertLog[];
  held: string[]; // alert texts held during quiet hours
};

export const dataPath = (name: string) =>
  path.join(app.getPath('userData'), name);

// Written to a temp file first, so a crash mid-write never leaves half a file.
export async function writeAtomic(name: string, data: string | Buffer) {
  const tmp = dataPath(`${name}.tmp`);
  await writeFile(tmp, data);
  await rename(tmp, dataPath(name));
}

async function read(): Promise<Data> {
  const fresh: Data = {
    saved: [],
    settings: defaultSettings(
      `triphunter-${randomBytes(12).toString('base64url')}`,
    ),
    usage: { month: '', used: 0 },
    log: [],
    held: [],
  };
  let raw: string;
  try {
    raw = await readFile(dataPath('data.json'), 'utf8');
  } catch {
    return fresh; // first run
  }
  try {
    const d = JSON.parse(raw) as Partial<Data>;
    return {
      // Saved searches from before saved flights have no flight: dropped, as the user chose.
      // Flights saved before alerts were separate were all in Saved.
      saved: Array.isArray(d.saved)
        ? d.saved
            .filter((s) => s?.out)
            .map((s) => ({ ...s, bookmarked: s.bookmarked ?? true }))
        : [],
      settings: cleanSettings(d.settings, fresh.settings),
      usage: d.usage ?? fresh.usage,
      log: Array.isArray(d.log) ? d.log : [],
      held: Array.isArray(d.held)
        ? d.held.filter((t) => typeof t === 'string')
        : [],
    };
  } catch {
    // Keep the damaged file for the user rather than overwriting their saved searches.
    await rename(
      dataPath('data.json'),
      dataPath(`data.damaged-${Date.now()}.json`),
    ).catch(() => {});
    return fresh;
  }
}

let loaded: Promise<Data> | null = null;
export const load = () => (loaded ??= read());

let queue: Promise<void> = Promise.resolve();
// Writes run one at a time, each with the latest data.
export async function save() {
  const d = await load();
  queue = queue
    .catch(() => {})
    .then(() => writeAtomic('data.json', JSON.stringify(d, null, 1)));
  return queue;
}

// SMTP password and Telegram bot token, encrypted by Windows (DPAPI) like the SerpApi key.
type Secrets = Partial<Record<SecretName, string>>;

async function readSecrets(): Promise<Secrets> {
  try {
    return JSON.parse(
      safeStorage.decryptString(await readFile(dataPath('secrets'))),
    ) as Secrets;
  } catch {
    return {};
  }
}

export const getSecret = async (name: SecretName) =>
  (await readSecrets())[name] ?? null;

export async function hasSecrets(): Promise<Record<SecretName, boolean>> {
  const s = await readSecrets();
  return { smtp: !!s.smtp, telegram: !!s.telegram };
}

export async function setSecret(name: SecretName, value: string | null) {
  const s = await readSecrets();
  if (value) s[name] = value;
  else delete s[name];
  if (!Object.keys(s).length) return rm(dataPath('secrets'), { force: true });
  if (!safeStorage.isEncryptionAvailable())
    throw new Error(
      "Windows can't encrypt secrets on this PC, so it wasn't saved.",
    );
  await writeAtomic('secrets', safeStorage.encryptString(JSON.stringify(s)));
}
