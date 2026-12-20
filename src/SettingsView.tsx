import { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Info,
  Mail,
  Monitor,
  Palette,
  Plane,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import { CABINS, CURRENCIES, MAX_ADULTS, REGIONS, STOPS } from './flights';
import type { KeyStatus } from './flights';
import type {
  Channel,
  MonitorState,
  Saved,
  SecretName,
  Settings,
} from './saved';
import {
  CLIP_SECS,
  HOURS,
  LOCK_MINS,
  TEXT_SIZES,
  lastCheck,
  searchesPerCheck,
} from './saved';
import { AirportField } from './AirportField';
import { Confirm, ErrorLine, useTask } from './Page';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export type Section =
  | 'flight'
  | 'search'
  | 'look'
  | 'monitor'
  | 'notify'
  | 'privacy'
  | 'about';
const SECTIONS: {
  id: Section;
  label: string;
  sub: string;
  group: string;
  icon: typeof Plane;
  desc: string;
  keys: string;
  rows: string[]; // what Find a setting lists; each is the visible label of a row below
}[] = [
  {
    id: 'flight',
    label: 'Flight data',
    sub: 'API key, live data, quota',
    group: 'General',
    icon: Plane,
    desc: 'Connect your SerpApi key, choose live or sample data, and keep an eye on your monthly searches.',
    keys: 'serpapi key api live sample quota cache warning test',
    rows: [
      'SerpApi key',
      'Monthly quota',
      'Data source',
      'Reuse recent results',
      'Low-quota warning',
      'No key yet?',
    ],
  },
  {
    id: 'search',
    label: 'Search defaults',
    sub: 'Airports, currency, sort',
    group: 'General',
    icon: SlidersHorizontal,
    desc: 'What every new search starts with, so you only type what changes.',
    keys: 'currency home airports from trip round one way sort cheapest fastest cabin class economy business first passengers adults stops nonstop region market country',
    rows: [
      'Home airports',
      'Currency',
      'Trip type',
      'Cabin',
      'Passengers',
      'Stops',
      'Sort results by',
      'Region',
    ],
  },
  {
    id: 'look',
    label: 'Appearance',
    sub: 'Theme, accent, density',
    group: 'General',
    icon: Palette,
    desc: 'Make TripHunter comfortable to read, day or night.',
    keys: 'appearance theme dark light night mode colour color accent density compact text size font zoom motion animation time 12 24 hour clock',
    rows: [
      'Theme',
      'Accent colour',
      'Density',
      'Time format',
      'Text size',
      'Reduce motion',
    ],
  },
  {
    id: 'monitor',
    label: 'Monitoring',
    sub: 'Background checks, limit',
    group: 'Tracking',
    icon: Activity,
    desc: 'How often flights with a price alert are checked, and how many of your searches checks may use.',
    keys: 'monitor monitoring background check checks frequency hours every cap limit monthly startup start windows tray now',
    rows: [
      'Background checks',
      'Check each search every',
      'Monthly limit for checks',
      'Start with Windows',
      'Check now',
    ],
  },
  {
    id: 'notify',
    label: 'Notifications',
    sub: 'Desktop, email, phone',
    group: 'Tracking',
    icon: Bell,
    desc: 'Where fare alerts go. Every channel uses your own account; nothing passes through a TripHunter server.',
    keys: 'notification notifications alert alerts email smtp ntfy phone push telegram desktop quiet hours budget low',
    rows: [
      'Desktop',
      'Email',
      'Phone push',
      'Telegram',
      'Alert me when',
      'Quiet hours',
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy & data',
    sub: 'Persona lock, backup',
    group: 'Security',
    icon: ShieldCheck,
    desc: 'Everything stays on this PC. Control the Persona vault, back up your searches, or wipe it all.',
    keys: 'privacy persona lock clipboard data folder backup export import delete wipe history',
    rows: [
      'Lock Persona after',
      'Clear copied values after',
      'Data folder',
      'Back up saved flights & settings',
      'Price history',
      'Delete all app data',
    ],
  },
  {
    id: 'about',
    label: 'About',
    sub: 'Version, fare source, help',
    group: 'App',
    icon: Info,
    desc: 'Version, where fares come from, and help.',
    keys: 'about version update shortcuts logs problem report',
    rows: [
      'Check for updates',
      'Where fares come from',
      'Keyboard shortcuts',
      'Report a problem',
    ],
  },
];

type Save = (patch: Partial<Settings>) => Promise<unknown>;

function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="set-row">
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="set-label">
            {label}
          </label>
        ) : (
          <div className="set-label">{label}</div>
        )}
        {hint && <p className="set-hint">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Seg<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  disabled?: boolean;
  onChange: (v: T) => void;
}) {
  return (
    <div className="set-seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          disabled={disabled}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

// When the next background check is due, from the same rule main uses (isDue).
function nextCheck(saved: Saved[], s: Settings, live: boolean): string {
  if (!s.monitor) return 'Checks off';
  if (!live) return 'Checks need live data';
  const today = new Date().toLocaleDateString('en-CA');
  const due = saved
    .filter((x) => x.watch && x.form.date >= today)
    .map(
      (x) =>
        Math.max(
          ...[lastCheck(x)?.at, x.tried].map((t) => (t ? Date.parse(t) : 0)),
        ) +
        s.hours * 3_600_000,
    );
  if (!due.length) return 'Nothing to check';
  const mins = Math.round((Math.min(...due) - Date.now()) / 60_000);
  if (mins <= 0) return 'Check due now';
  return `Next check in ${mins < 60 ? `${mins} min` : `${Math.round(mins / 60)} h`}`;
}

const isLow = (status: KeyStatus | null, s: Settings) =>
  s.warnBelow > 0 &&
  status?.searchesLeft != null &&
  status.searchesLeft < s.warnBelow;

function FlightData({
  status,
  onStatus,
  settings,
  save,
}: {
  status: KeyStatus | null;
  onStatus: (s: KeyStatus) => void;
  settings: Settings;
  save: Save;
}) {
  const [key, setKey] = useState('');
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [tested, setTested] = useState<string | null>(null);
  const [warn, setWarn] = useState(String(settings.warnBelow));
  const { busy, error, run } = useTask();
  const saved = !!status?.saved;
  const left = status?.searchesLeft ?? null;
  const per = status?.perMonth ?? null;

  const keyForm = (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run('save', async () => {
          onStatus(await window.triphunter.saveKey(key));
          setKey('');
          setEditing(false);
          setTested(null);
        });
      }}
    >
      <label htmlFor="serp-key" className="sr-only">
        SerpApi key
      </label>
      <input
        id="serp-key"
        className="set-input w-[300px]"
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder="Paste your SerpApi key"
        value={key}
        onChange={(e) => setKey(e.target.value)}
      />
      <button className="primary" disabled={!!busy || !key.trim()}>
        {busy === 'save' ? 'Checking…' : saved ? 'Replace key' : 'Save key'}
      </button>
      {saved && (
        <button
          type="button"
          className="ghost"
          onClick={() => {
            setEditing(false);
            setKey('');
          }}
        >
          Cancel
        </button>
      )}
    </form>
  );

  return (
    <>
      <section className="set-card set-hero" aria-label="Connection">
        <div className="flex min-w-0 flex-col gap-2.5 p-6">
          <div className="flex items-center gap-2.5">
            <span
              className={saved && status?.live ? 'set-pill on' : 'set-pill'}
            >
              <span className="set-dot" aria-hidden="true" />
              {saved && status?.live ? 'Live data' : 'Sample data'}
            </span>
            <span className="set-hint m-0">Google Flights via SerpApi</span>
          </div>
          {saved ? (
            <>
              <strong className="text-[15px]">Your API key is saved</strong>
              <p className="set-hint">
                Encrypted on this PC with Windows DPAPI. It's checked when saved
                and never shown again.
              </p>
              {editing ? (
                keyForm
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <button
                    className="ghost"
                    disabled={!!busy}
                    onClick={() =>
                      run('test', async () => {
                        const s = await window.triphunter.testKey();
                        onStatus(s);
                        setTested(
                          `Connected. ${s.searchesLeft === null ? 'Searches left: unavailable.' : `${s.searchesLeft} searches left.`}`,
                        );
                      })
                    }
                  >
                    {busy === 'test' ? 'Testing…' : 'Test connection'}
                  </button>
                  <button
                    className="ghost"
                    disabled={!!busy}
                    onClick={() => setEditing(true)}
                  >
                    Replace key
                  </button>
                  <button
                    className="set-danger"
                    disabled={!!busy}
                    onClick={() => setRemoving(true)}
                  >
                    Remove key
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <strong className="text-[15px]">No key saved</strong>
              <p className="set-hint">
                TripHunter shows sample data until you add your own SerpApi key.
                It's checked, then saved encrypted on this PC.
              </p>
              {keyForm}
            </>
          )}
          {tested && (
            <p className="set-hint" role="status">
              {tested}
            </p>
          )}
          <ErrorLine text={error} />
        </div>
        {saved && (
          <div className="set-gauge">
            <span className="set-mono">Monthly quota</span>
            {left === null ? (
              <span className="set-hint">Searches left: unavailable</span>
            ) : (
              <>
                <span className="flex items-baseline gap-1.5">
                  <strong className="set-big">{left}</strong>
                  <span className="set-hint m-0">
                    {per !== null ? `of ${per} left` : 'searches left'}
                  </span>
                </span>
                {per !== null && per > 0 && (
                  <div
                    className="set-meter"
                    role="meter"
                    aria-label="Searches left this month"
                    aria-valuemin={0}
                    aria-valuemax={per}
                    aria-valuenow={left}
                  >
                    <div
                      style={{
                        width: `${Math.min(100, (left / per) * 100)}%`,
                      }}
                    />
                  </div>
                )}
                <span className="set-hint m-0">
                  {per !== null && `${Math.max(0, per - left)} used · `}
                  resets with your SerpApi plan
                </span>
              </>
            )}
          </div>
        )}
      </section>

      {isLow(status, settings) && (
        <p className="sample" role="status">
          <strong>Running low.</strong> Fewer than {settings.warnBelow} searches
          are left, so background checks are paused until your SerpApi quota
          resets.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="set-hint m-0">Each of these uses 1 search:</span>
        {[
          'A search',
          'A return-flight list',
          'Booking options & baggage',
          'A saved flight check (a pair: 2)',
        ].map((c) => (
          <span key={c} className="set-chip">
            {c}
          </span>
        ))}
      </div>

      <section className="set-card">
        <Row
          label="Data source"
          hint={
            saved
              ? 'Sample data replays real saved responses, is clearly marked, and costs nothing.'
              : 'Add a key to use live data.'
          }
        >
          <Seg
            label="Data source"
            value={saved && !settings.sample ? 'live' : 'sample'}
            options={[
              ['live', 'Live'],
              ['sample', 'Sample data'],
            ]}
            disabled={!saved || !!busy}
            onChange={(v) =>
              run('mode', async () => {
                await save({ sample: v === 'sample' });
                onStatus(await window.triphunter.status());
              })
            }
          />
        </Row>
        <Row
          label="Reuse recent results"
          hint="Repeating a search within an hour comes from SerpApi's cache and is free. Off: every search fetches fresh fares and uses 1 search."
        >
          <Switch
            aria-label="Reuse recent results"
            checked={settings.cache}
            onCheckedChange={(cache) => run('cache', () => save({ cache }))}
          />
        </Row>
        <Row
          label="Low-quota warning"
          htmlFor="warn"
          hint="Warn me, and pause background checks, when fewer searches than this are left. 0 turns it off."
        >
          <input
            id="warn"
            className="set-input w-[84px] text-right"
            type="number"
            min="0"
            step="1"
            value={warn}
            onChange={(e) => setWarn(e.target.value)}
            onBlur={() => {
              const n = Number(warn);
              // Not a whole number from 0 to 10,000: show the saved value again.
              if (warn.trim() && Number.isInteger(n) && n >= 0 && n <= 10_000)
                save({ warnBelow: n });
              else setWarn(String(settings.warnBelow));
            }}
          />
        </Row>
        <Row
          label="No key yet?"
          hint="Create a free SerpApi account, copy your key from its dashboard and paste it above."
        >
          <button
            className="link whitespace-nowrap"
            onClick={() => run('web', () => window.triphunter.openSerpApi())}
          >
            Get a free key ↗
          </button>
        </Row>
      </section>

      {removing && (
        <Confirm
          title="Remove your SerpApi key?"
          body="TripHunter switches to sample data and background checks stop until you add a key again."
          action="Remove key"
          onCancel={() => setRemoving(false)}
          onConfirm={() =>
            run('remove', async () => {
              await window.triphunter.removeKey();
              onStatus(await window.triphunter.status());
              setRemoving(false);
              setTested(null);
            })
          }
        />
      )}
    </>
  );
}

function SearchDefaults({
  settings,
  save,
}: {
  settings: Settings;
  save: Save;
}) {
  return (
    <section className="set-card">
      <Row
        label="Home airports"
        htmlFor="home"
        hint="Filled in From on every new search."
      >
        <div className="w-[300px]">
          <AirportField
            id="home"
            value={settings.home}
            onChange={(home) => save({ home })}
            placeholder="City, airport or code"
          />
        </div>
      </Row>
      <Row
        label="Currency"
        htmlFor="currency"
        hint="Google's own prices in this currency, from your next search. Saved searches keep theirs. Sample data is in USD."
      >
        <select
          id="currency"
          className="set-input min-w-[140px]"
          value={settings.currency}
          onChange={(e) => save({ currency: e.target.value })}
        >
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </Row>
      <Row label="Trip type" hint="What a new search starts as.">
        <Seg
          label="Trip type"
          value={settings.round ? 'round' : 'one'}
          options={[
            ['one', 'One way'],
            ['round', 'Round trip'],
          ]}
          onChange={(v) => save({ round: v === 'round' })}
        />
      </Row>
      <Row label="Cabin">
        <Seg
          label="Cabin"
          value={String(settings.cabin)}
          options={CABINS.map((c, i) => [
            String(i + 1),
            c.replace(' economy', ''),
          ])}
          onChange={(v) => save({ cabin: Number(v) })}
        />
      </Row>
      <Row
        label="Passengers"
        hint="Adults. Each search can change this on the Search form."
      >
        <div className="flex items-center gap-1">
          <button
            className="set-step"
            aria-label="One fewer adult"
            disabled={settings.adults <= 1}
            onClick={() => save({ adults: settings.adults - 1 })}
          >
            −
          </button>
          <span
            className="min-w-16 text-center text-sm font-semibold"
            aria-live="polite"
          >
            {settings.adults} adult{settings.adults === 1 ? '' : 's'}
          </span>
          <button
            className="set-step"
            aria-label="One more adult"
            disabled={settings.adults >= MAX_ADULTS}
            onClick={() => save({ adults: settings.adults + 1 })}
          >
            +
          </button>
        </div>
      </Row>
      <Row label="Stops">
        <Seg
          label="Stops"
          value={String(settings.stops)}
          options={STOPS.map((x, i) => [String(i), i ? x : 'Any'])}
          onChange={(v) => save({ stops: Number(v) })}
        />
      </Row>
      <Row label="Sort results by">
        <Seg
          label="Sort results by"
          value={settings.sort}
          options={[
            ['price', 'Cheapest'],
            ['duration', 'Fastest'],
          ]}
          onChange={(sort) => save({ sort })}
        />
      </Row>
      <Row
        label="Region"
        htmlFor="region"
        hint="Which Google Flights market prices come from. Saved searches keep theirs."
      >
        <select
          id="region"
          className="set-input min-w-[200px]"
          value={settings.region}
          onChange={(e) => save({ region: e.target.value })}
        >
          {REGIONS.map(([r, name]) => (
            <option key={r} value={r}>
              {name}
            </option>
          ))}
        </select>
      </Row>
    </section>
  );
}

const THEMES: [Settings['theme'], string, string][] = [
  ['light', 'Daylight', 'Light, the classic look'],
  ['dark', 'Night flight', 'Dark, easy on the eyes'],
  ['system', 'Match Windows', 'Follows your Windows theme'],
];
// Each accent's swatch in light and dark (the same values as index.css).
const ACCENTS: [Settings['accent'], string, string, string][] = [
  ['teal', 'Lagoon teal', '#0f766e', '#2dd4bf'],
  ['blue', 'Ocean blue', '#1d5fa8', '#60a5fa'],
  ['amber', 'Sunset amber', '#b45309', '#f59e0b'],
  ['plum', 'Dusk plum', '#7e3a8c', '#d08ce0'],
];

function Appearance({ settings, save }: { settings: Settings; save: Save }) {
  const size = TEXT_SIZES.indexOf(settings.textSize);
  return (
    <>
      <div className="flex flex-col gap-3">
        <h3 className="set-h3">Theme</h3>
        <div className="grid grid-cols-3 gap-3" role="group" aria-label="Theme">
          {THEMES.map(([id, name, sub]) => (
            <button
              key={id}
              className="set-theme"
              aria-pressed={settings.theme === id}
              onClick={() => save({ theme: id })}
            >
              <span className={`set-preview ${id}`} aria-hidden="true">
                <span className="bar" />
                <span className="flex flex-1 gap-1.5 p-2">
                  <span className="col" />
                  <span className="flex flex-1 flex-col gap-1.5">
                    <span className="row" />
                    <span className="row" />
                    <span className="row" />
                  </span>
                </span>
              </span>
              <span className="flex items-center justify-between px-3.5 py-3">
                <span className="flex flex-col items-start gap-0.5">
                  <span className="text-sm font-semibold">{name}</span>
                  <span className="set-sub">{sub}</span>
                </span>
                <span className="set-radio" aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      </div>
      <section className="set-card">
        <Row
          label="Accent colour"
          hint="Buttons, selection and the active tab."
        >
          <div className="flex gap-3" role="group" aria-label="Accent colour">
            {ACCENTS.map(([id, name, light, dark]) => (
              <button
                key={id}
                className="set-swatch"
                aria-label={name}
                title={name}
                aria-pressed={settings.accent === id}
                style={
                  { '--c': light, '--c-dark': dark } as React.CSSProperties
                }
                onClick={() => save({ accent: id })}
              />
            ))}
          </div>
        </Row>
        <Row label="Density" hint="Compact fits more flight cards on screen.">
          <Seg
            label="Density"
            value={settings.density}
            options={[
              ['comfortable', 'Comfortable'],
              ['compact', 'Compact'],
            ]}
            onChange={(density) => save({ density })}
          />
        </Row>
        <Row label="Time format" hint="Departure 18:45 or 6:45 PM.">
          <Seg
            label="Time format"
            value={settings.clock12 ? '12' : '24'}
            options={[
              ['24', '24-hour'],
              ['12', '12-hour'],
            ]}
            onChange={(v) => save({ clock12: v === '12' })}
          />
        </Row>
        <Row
          label="Text size"
          htmlFor="text-size"
          hint={`Scales the whole app. Now ${settings.textSize}%.`}
        >
          <span className="flex items-center gap-2.5">
            <span aria-hidden="true" className="text-xs">
              A
            </span>
            <input
              id="text-size"
              type="range"
              className="set-range"
              min={0}
              max={TEXT_SIZES.length - 1}
              step={1}
              value={size < 0 ? 1 : size}
              aria-valuetext={`${settings.textSize}%`}
              onChange={(e) =>
                save({ textSize: TEXT_SIZES[Number(e.target.value)] })
              }
            />
            <span aria-hidden="true" className="text-lg">
              A
            </span>
          </span>
        </Row>
        <Row
          label="Reduce motion"
          hint="Off follows your Windows setting. On turns off all transitions."
        >
          <Switch
            aria-label="Reduce motion"
            checked={settings.reduceMotion}
            onCheckedChange={(reduceMotion) => save({ reduceMotion })}
          />
        </Row>
      </section>
    </>
  );
}

function Monitoring({
  settings,
  save,
  saved,
  live,
}: {
  settings: Settings;
  save: Save;
  saved: Saved[] | null;
  live: boolean;
}) {
  const [state, setState] = useState<MonitorState | null>(null);
  const [cap, setCap] = useState(String(settings.cap));
  const { busy, error, run } = useTask();
  useEffect(() => {
    const load = () =>
      window.triphunter
        .monitor()
        .then(setState)
        .catch(() => {});
    load();
    // Background checks add to the usage count.
    return window.triphunter.onChanged(load);
  }, []);

  const today = new Date().toLocaleDateString('en-CA');
  const due = (saved ?? []).filter((s) => s.watch && s.form.date >= today);
  const watched = due.length;
  // A pair's check also loads its return flights: 2 searches.
  const perCheck = due.reduce((n, s) => n + searchesPerCheck(s), 0);
  const perMonth = Math.round((perCheck * 24 * 30) / settings.hours);
  const over = perMonth > settings.cap;

  return (
    <>
      {!live && (
        <p className="sample">
          Background checks need live data: add a SerpApi key in Flight data.
          Sample data is never monitored.
        </p>
      )}
      <section className="set-card">
        <Row
          label="Background checks"
          hint="Checks your flights with a price alert while this PC is on and TripHunter is running. With checks on, closing the window keeps TripHunter in the tray; quit it from the tray icon."
        >
          <Switch
            aria-label="Background checks"
            checked={settings.monitor}
            onCheckedChange={(monitor) => save({ monitor })}
          />
        </Row>
        <Row label="Check each search every">
          <Seg
            label="Check each search every"
            value={String(settings.hours)}
            options={HOURS.map((h) => [String(h), `${h} h`])}
            onChange={(v) => save({ hours: Number(v) })}
          />
        </Row>
        <Row
          label="Monthly limit for checks"
          htmlFor="cap"
          hint="Keeps the rest of your SerpApi searches for your own searches."
        >
          <span className="flex items-center gap-2">
            <input
              id="cap"
              className="set-input w-[84px] text-right"
              type="number"
              min="1"
              step="1"
              value={cap}
              onChange={(e) => setCap(e.target.value)}
              onBlur={() => {
                const n = Number(cap);
                // Not a whole number from 1 to 10,000: show the saved value again.
                if (Number.isInteger(n) && n >= 1 && n <= 10_000)
                  save({ cap: n });
                else setCap(String(settings.cap));
              }}
            />
            <span className="set-hint m-0">searches</span>
          </span>
        </Row>
      </section>
      <p className={over ? 'sample' : 'live'} role="status">
        <strong>About {perMonth} searches a month</strong> for your {watched}{' '}
        watched flight{watched === 1 ? '' : 's'}
        {over
          ? `. That is over your limit of ${settings.cap}, so checks pause once it is reached.`
          : `, within your limit of ${settings.cap}.`}{' '}
        {state && `Used this month: ${state.usage.used} of ${settings.cap}.`}
      </p>
      <section className="set-card">
        <Row
          label="Start with Windows"
          hint={
            state && !state.packaged
              ? 'Available in the installed app, not in development.'
              : 'Opens in the tray while background checks are on.'
          }
        >
          <Switch
            aria-label="Start with Windows"
            checked={settings.startup}
            disabled={!state?.packaged || !settings.monitor}
            onCheckedChange={(startup) => save({ startup })}
          />
        </Row>
        <Row
          label="Check now"
          hint="Checks every watched flight that is due, without waiting."
        >
          <button
            className="ghost"
            disabled={!!busy || !live || !settings.monitor}
            onClick={() => run('run', () => window.triphunter.runChecks())}
          >
            {busy === 'run' ? 'Checking…' : 'Check due searches now'}
          </button>
        </Row>
      </section>
      <ErrorLine text={error} />
    </>
  );
}

function Text({
  id,
  label,
  value,
  onChange,
  type = 'text',
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  hint?: string;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        spellCheck={false}
        autoComplete="off"
        className="h-9 bg-card"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {hint && (
        <span id={`${id}-hint`} className="muted small">
          {hint}
        </span>
      )}
    </div>
  );
}

// A password-style field for a secret kept encrypted in main; it is never read back.
function Secret({
  name,
  label,
  saved,
  onSaved,
}: {
  name: SecretName;
  label: string;
  saved: boolean;
  onSaved: (m: MonitorState) => void;
}) {
  const [value, setValue] = useState('');
  const { busy, error, run } = useTask();
  const save = async (v: string) => {
    const m = await run('s', () => window.triphunter.saveSecret(name, v));
    if (m) {
      onSaved(m);
      setValue('');
    }
  };
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={`sec-${name}`}>
        {label} {saved && <span className="muted">· saved</span>}
      </Label>
      <span className="flex gap-2">
        <Input
          id={`sec-${name}`}
          type="password"
          autoComplete="off"
          spellCheck={false}
          className="h-9 bg-card"
          placeholder={saved ? 'Saved. Type to replace.' : ''}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button
          className="ghost"
          disabled={!!busy || !value.trim()}
          onClick={() => save(value)}
        >
          Save
        </button>
        {saved && (
          <button className="ghost" disabled={!!busy} onClick={() => save('')}>
            Remove
          </button>
        )}
      </span>
      <ErrorLine text={error} />
    </div>
  );
}

const CHANNEL_INFO: [Channel, string, string, typeof Plane][] = [
  [
    'desktop',
    'Desktop',
    'A Windows notification while TripHunter is running.',
    Monitor,
  ],
  ['email', 'Email', 'Sent through your own mail account.', Mail],
  [
    'ntfy',
    'Phone push',
    'Through the free ntfy app, subscribed to your private topic.',
    Smartphone,
  ],
  ['telegram', 'Telegram', 'A message from your own Telegram bot.', Send],
];

// One channel's setup. Fields save together; passwords and tokens save on their own, encrypted.
function ChannelSetup({
  channel,
  settings,
  secrets,
  onSecrets,
  save,
  onClose,
}: {
  channel: Exclude<Channel, 'desktop'>;
  settings: Settings;
  secrets: MonitorState['secrets'];
  onSecrets: (m: MonitorState) => void;
  save: Save;
  onClose: () => void;
}) {
  const [email, setEmail] = useState(settings.email);
  const [topic, setTopic] = useState(settings.ntfy.topic);
  const [chatId, setChatId] = useState(settings.telegram.chatId);
  const { busy, error, run } = useTask();
  const name = CHANNEL_INFO.find(([c]) => c === channel)![1];
  const done = () =>
    run('save', async () => {
      await save(
        channel === 'email'
          ? { email }
          : channel === 'ntfy'
            ? { ntfy: { ...settings.ntfy, topic } }
            : { telegram: { ...settings.telegram, chatId } },
      );
      onClose();
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Set up {name}</DialogTitle>
          <DialogDescription>
            Alerts show the route and price only.
          </DialogDescription>
        </DialogHeader>
        {channel === 'email' ? (
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Text
                id="host"
                label="SMTP server"
                value={email.host}
                onChange={(host) => setEmail({ ...email, host })}
                hint="For example smtp.gmail.com"
              />
              <Text
                id="port"
                label="Port"
                type="number"
                value={String(email.port)}
                onChange={(p) => setEmail({ ...email, port: Number(p) })}
                hint="587 for STARTTLS, 465 for TLS"
              />
              <Text
                id="user"
                label="Login (your email address)"
                value={email.user}
                onChange={(user) => setEmail({ ...email, user })}
              />
              <Text
                id="to"
                label="Send alerts to"
                value={email.to}
                onChange={(to) => setEmail({ ...email, to })}
              />
            </div>
            <span className="flex items-center gap-2">
              <Switch
                id="secure"
                checked={email.secure}
                onCheckedChange={(secure) => setEmail({ ...email, secure })}
              />
              <Label htmlFor="secure">Use TLS from the start (port 465)</Label>
            </span>
            <Secret
              name="smtp"
              label="Password or app password"
              saved={secrets.smtp}
              onSaved={onSecrets}
            />
            <p className="muted small">
              Gmail and Outlook need an app password, not your normal one. It is
              encrypted by Windows and sent only to your mail server, always
              over an encrypted connection.
            </p>
          </div>
        ) : channel === 'ntfy' ? (
          <Text
            id="topic"
            label="Topic"
            value={topic}
            onChange={setTopic}
            hint="Install the free ntfy app and subscribe to this topic. Anyone who knows it can read your alerts, so keep it long and random. Letters, digits, - and _ only."
          />
        ) : (
          <div className="grid gap-3">
            <Secret
              name="telegram"
              label="Bot token"
              saved={secrets.telegram}
              onSaved={onSecrets}
            />
            <Text
              id="chat"
              label="Chat ID"
              value={chatId}
              onChange={setChatId}
              hint="Create a bot with @BotFather, send your bot a message, then use your numeric chat ID."
            />
          </div>
        )}
        <ErrorLine text={error} />
        <DialogFooter className="bg-card">
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!!busy} onClick={done}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Notifications({ settings, save }: { settings: Settings; save: Save }) {
  const [state, setState] = useState<MonitorState | null>(null);
  const [editing, setEditing] = useState<Exclude<Channel, 'desktop'> | null>(
    null,
  );
  const [tested, setTested] = useState<Partial<Record<Channel, string>>>({});
  const { busy, error, run } = useTask();
  useEffect(() => {
    window.triphunter
      .monitor()
      .then(setState)
      .catch(() => {});
  }, []);

  const e = settings.email;
  const ready: Record<Channel, boolean> = {
    desktop: true,
    email: !!(e.host && e.user && e.to && state?.secrets.smtp),
    ntfy: !!settings.ntfy.topic,
    telegram: !!(settings.telegram.chatId && state?.secrets.telegram),
  };
  const on: Record<Channel, boolean> = {
    desktop: settings.desktop,
    email: e.on,
    ntfy: settings.ntfy.on,
    telegram: settings.telegram.on,
  };
  const turn = (c: Channel, v: boolean) =>
    save(
      c === 'desktop'
        ? { desktop: v }
        : c === 'email'
          ? { email: { ...e, on: v } }
          : c === 'ntfy'
            ? { ntfy: { ...settings.ntfy, on: v } }
            : { telegram: { ...settings.telegram, on: v } },
    );
  const [from, to] = [settings.quiet.from, settings.quiet.to];

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        {CHANNEL_INFO.map(([c, name, desc, Icon]) => (
          <div key={c} className="set-chan">
            <div className="flex items-start justify-between">
              <span className="set-chan-icon">
                <Icon size={20} aria-hidden="true" />
              </span>
              <Switch
                aria-label={name}
                checked={on[c]}
                disabled={!ready[c] && !on[c]}
                onCheckedChange={(v) => turn(c, v)}
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[15px] font-semibold">{name}</span>
                <span
                  className={
                    !ready[c]
                      ? 'set-pill'
                      : on[c]
                        ? 'set-pill on'
                        : 'set-pill off'
                  }
                >
                  {!ready[c] ? 'Not set up' : on[c] ? 'On' : 'Off'}
                </span>
              </div>
              <p className="set-hint">{desc}</p>
            </div>
            <div className="mt-auto flex flex-wrap items-center gap-2">
              {ready[c] ? (
                <button
                  className="ghost"
                  disabled={!!busy}
                  aria-describedby={tested[c] ? `t-${c}` : undefined}
                  onClick={() =>
                    run(`test-${c}`, async () => {
                      const line = await window.triphunter.testAlert(c);
                      setTested((t) => ({ ...t, [c]: line }));
                    })
                  }
                >
                  {busy === `test-${c}` ? 'Sending…' : 'Send test'}
                </button>
              ) : null}
              {c !== 'desktop' && (
                <button
                  className={ready[c] ? 'link' : 'ghost'}
                  disabled={!state}
                  onClick={() => setEditing(c)}
                >
                  {ready[c] ? 'Edit' : 'Set up'}
                </button>
              )}
            </div>
            {tested[c] && (
              <p id={`t-${c}`} className="set-hint" role="status">
                {tested[c]}
              </p>
            )}
          </div>
        ))}
      </div>
      <ErrorLine text={error} />
      <section className="set-card">
        <Row
          label="Alert me when"
          hint={
            settings.alertOn === 'low'
              ? "A watched flight's fare beats every earlier check of it, with or without a budget."
              : "A watched flight's fare is at or below the budget set with its bell."
          }
        >
          <Seg
            label="Alert me when"
            value={settings.alertOn}
            options={[
              ['budget', 'At or below budget'],
              ['low', 'Any new low'],
            ]}
            onChange={(alertOn) => save({ alertOn })}
          />
        </Row>
        <Row
          label="Quiet hours"
          hint="Alerts in these hours are held, then arrive together when they end."
        >
          <span className="flex items-center gap-2">
            <input
              type="time"
              aria-label="Quiet from"
              className="set-input px-2"
              value={from}
              onChange={(ev) =>
                ev.target.value &&
                save({ quiet: { ...settings.quiet, from: ev.target.value } })
              }
            />
            <span className="set-hint m-0">to</span>
            <input
              type="time"
              aria-label="Quiet until"
              className="set-input px-2"
              value={to}
              onChange={(ev) =>
                ev.target.value &&
                save({ quiet: { ...settings.quiet, to: ev.target.value } })
              }
            />
            <Switch
              aria-label="Quiet hours"
              checked={settings.quiet.on}
              onCheckedChange={(v) =>
                save({ quiet: { ...settings.quiet, on: v } })
              }
            />
          </span>
        </Row>
      </section>
      <p className="set-note">
        <ShieldCheck size={16} aria-hidden="true" className="flex-none" />
        Alerts hold the route and price only, never Persona details.
      </p>
      {editing && state && (
        <ChannelSetup
          channel={editing}
          settings={settings}
          secrets={state.secrets}
          onSecrets={setState}
          save={save}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function Privacy({ settings, save }: { settings: Settings; save: Save }) {
  const [folder, setFolder] = useState('');
  const [ask, setAsk] = useState<'import' | 'history' | 'delete' | null>(null);
  const [typed, setTyped] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useTask();
  useEffect(() => {
    window.triphunter
      .dataFolder()
      .then(setFolder)
      .catch(() => {});
  }, []);
  const close = () => {
    setAsk(null);
    setTyped('');
  };

  return (
    <>
      <h3 className="set-h3">Persona vault</h3>
      <section className="set-card">
        <Row
          label="Lock Persona after"
          hint="Idle time before your passphrase is needed again. Persona also locks when the window hides or the PC locks."
        >
          <Seg
            label="Lock Persona after"
            value={String(settings.lockMins)}
            options={LOCK_MINS.map((m) => [String(m), `${m} min`])}
            onChange={(v) => save({ lockMins: Number(v) })}
          />
        </Row>
        <Row
          label="Clear copied values after"
          hint="A copied passport number or other Persona value leaves the clipboard, unless you copied something else since."
        >
          <Seg
            label="Clear copied values after"
            value={String(settings.clipSecs)}
            options={CLIP_SECS.map((x) => [String(x), `${x} s`])}
            onChange={(v) => save({ clipSecs: Number(v) })}
          />
        </Row>
      </section>

      <h3 className="set-h3">Your data</h3>
      <section className="set-card">
        <Row label="Data folder" hint={folder || '…'}>
          <button
            className="ghost"
            disabled={!!busy}
            onClick={() => run('open', () => window.triphunter.openData())}
          >
            Open folder
          </button>
        </Row>
        <Row
          label="Back up saved flights & settings"
          hint="A JSON file. Your API key, alert passwords and Persona are never included."
        >
          <span className="flex flex-none gap-2">
            <button
              className="ghost"
              disabled={!!busy}
              onClick={() => setAsk('import')}
            >
              Import…
            </button>
            <button
              className="ghost"
              disabled={!!busy}
              onClick={() =>
                run('export', async () => {
                  if (await window.triphunter.exportData())
                    setDone('Backup saved.');
                })
              }
            >
              Export…
            </button>
          </span>
        </Row>
        <Row
          label="Price history"
          hint="Fares recorded by checks. Saved searches and their budgets stay."
        >
          <button
            className="ghost"
            disabled={!!busy}
            onClick={() => setAsk('history')}
          >
            Clear history
          </button>
        </Row>
      </section>
      {done && (
        <p className="live" role="status">
          {done}
        </p>
      )}
      <ErrorLine text={error} />

      <section className="set-danger-zone">
        <div>
          <div className="set-label">Delete all app data</div>
          <p className="set-hint">
            Removes saved flights, history, settings, your API key, alert
            passwords, logs and the Persona vault from this PC, then restarts
            TripHunter. Backups you exported stay. Can't be undone.
          </p>
        </div>
        <button
          className="danger flex-none"
          disabled={!!busy}
          onClick={() => setAsk('delete')}
        >
          Delete everything…
        </button>
      </section>

      {ask === 'import' && (
        <Confirm
          title="Import a backup?"
          body="Adds the file's saved flights you don't have yet, skipping past ones, and replaces your settings with the file's. Nothing you've saved is removed."
          action="Choose file…"
          onCancel={close}
          onConfirm={() => {
            close();
            run('import', async () => {
              const line = await window.triphunter.importData();
              if (line) {
                await save({}); // picks up the imported settings
                setDone(line);
              }
            });
          }}
        />
      )}
      {ask === 'history' && (
        <Confirm
          title="Clear price history?"
          body="Removes every recorded fare from your saved flights. The flights, budgets and alerts log stay."
          action="Clear history"
          onCancel={close}
          onConfirm={() => {
            close();
            run('history', async () => {
              await window.triphunter.clearHistory();
              setDone('Price history cleared.');
            });
          }}
        />
      )}
      {ask === 'delete' && (
        <Dialog open onOpenChange={(o) => !o && close()}>
          <DialogContent className="sm:max-w-[460px]">
            <DialogHeader>
              <DialogTitle>Delete everything?</DialogTitle>
              <DialogDescription>
                Saved searches, history, settings, your SerpApi key, alert
                passwords, logs and the Persona vault are deleted from this PC
                and TripHunter restarts fresh. This can't be undone.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="confirm-delete">Type DELETE to confirm</Label>
              <Input
                id="confirm-delete"
                autoComplete="off"
                spellCheck={false}
                className="h-9 bg-card"
                value={typed}
                onChange={(ev) => setTyped(ev.target.value)}
              />
            </div>
            <DialogFooter className="bg-card">
              <button className="ghost" onClick={close}>
                Cancel
              </button>
              <button
                className="danger"
                disabled={typed !== 'DELETE' || !!busy}
                onClick={() =>
                  run('delete', () => window.triphunter.deleteAll())
                }
              >
                Delete everything
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function About() {
  const [version, setVersion] = useState('');
  const [latest, setLatest] = useState<{
    version: string;
    inApp: boolean;
  } | null>(); // undefined: not checked yet
  const { busy, error, run } = useTask();
  useEffect(() => {
    window.triphunter
      .version()
      .then(setVersion)
      .catch(() => {});
  }, []);
  return (
    <>
      <section className="set-card">
        <div className="flex items-center gap-4 px-6 py-5">
          <span className="set-badge" aria-hidden="true">
            TH
          </span>
          <div className="flex-1">
            <div className="font-heading text-lg font-semibold">TripHunter</div>
            <p className="set-hint">Version {version || '…'} · Windows</p>
            {latest !== undefined && (
              <p className="set-hint" role="status">
                {!latest
                  ? "You're on the latest version."
                  : latest.inApp
                    ? `Version ${latest.version} is out. TripHunter closes, installs it and opens again.`
                    : `Version ${latest.version} is out.`}
              </p>
            )}
          </div>
          {latest?.inApp ? (
            <button
              className="primary"
              disabled={!!busy}
              onClick={() =>
                run('install', () => window.triphunter.installUpdate())
              }
            >
              {busy === 'install' ? 'Downloading…' : 'Update now'}
            </button>
          ) : latest ? (
            <button
              className="primary"
              onClick={() =>
                run('download', () => window.triphunter.downloadUpdate())
              }
            >
              Download
            </button>
          ) : (
            <button
              className="ghost"
              disabled={!!busy}
              onClick={() =>
                run('update', async () =>
                  setLatest(await window.triphunter.checkUpdate()),
                )
              }
            >
              {busy === 'update' ? 'Checking…' : 'Check for updates'}
            </button>
          )}
        </div>
      </section>
      <section className="set-card">
        <Row
          label="Where fares come from"
          hint="Google Flights results via SerpApi. Coverage and freshness depend on Google, and prices can change before checkout."
        />
        <Row label="Keyboard shortcuts">
          <span className="flex items-center gap-2">
            <span className="set-soon">Coming soon</span>
            <button className="ghost" disabled>
              View
            </button>
          </span>
        </Row>
        <Row
          label="Report a problem"
          hint="Opens the log folder, to attach the log to your report. Logs never hold Persona details, keys or alert text."
        >
          <button
            className="ghost"
            disabled={!!busy}
            onClick={() => run('logs', () => window.triphunter.openLogs())}
          >
            Open logs
          </button>
        </Row>
      </section>
      <ErrorLine text={error} />
    </>
  );
}

export function SettingsView({
  status,
  onStatus,
  settings,
  onSettings,
  saved,
  start = 'flight',
}: {
  status: KeyStatus | null;
  onStatus: (s: KeyStatus) => void;
  settings: Settings | null;
  onSettings: Save;
  saved: Saved[] | null;
  start?: Section;
}) {
  const [section, setSection] = useState<Section>(start);
  const [q, setQ] = useState('');
  const { error, run } = useTask();
  const save: Save = (patch) => run('save', () => onSettings(patch));

  const [findOpen, setFindOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [jump, setJump] = useState<{ row: string } | null>(null);
  const query = q.trim().toLowerCase();
  // Matching rows first; a section matched only by its keywords ("dark") comes after, as a whole.
  const rowHits = query
    ? SECTIONS.flatMap((s) =>
        s.rows
          .filter((r) => r.toLowerCase().includes(query))
          .map((row) => ({ s, row })),
      )
    : [];
  const hits = [
    ...rowHits,
    ...SECTIONS.filter(
      (s) =>
        query &&
        !rowHits.some((h) => h.s === s) &&
        `${s.label} ${s.sub} ${s.keys}`.toLowerCase().includes(query),
    ).map((s) => ({ s, row: null })),
  ].slice(0, 8);
  const listShown = findOpen && !!query;
  function pick(h: (typeof hits)[number]) {
    setSection(h.s.id);
    setJump(h.row ? { row: h.row } : null);
    setQ('');
    setFindOpen(false);
  }
  // After the section renders, scroll to the picked row and flash it.
  useEffect(() => {
    if (!jump) return;
    const el = [
      ...document.querySelectorAll(
        '.set-main label, .set-main div, .set-main span, .set-main h3, .set-main button',
      ),
    ].find((e) => e.textContent?.trim() === jump.row);
    const row = el?.closest('.set-row, .set-chan') ?? el;
    const box = row?.closest('.scroll');
    if (!row || !box) return;
    // Scrolls only the pane: scrollIntoView would also shift the whole window.
    const r = row.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
    row.classList.add('set-flash');
    const t = setTimeout(() => row.classList.remove('set-flash'), 1600);
    return () => {
      clearTimeout(t);
      row.classList.remove('set-flash');
    };
  }, [jump]);
  const i = SECTIONS.findIndex((s) => s.id === section);
  const cur = SECTIONS[i];
  const watched = (saved ?? []).filter(
    (s) => s.watch && s.form.date >= new Date().toLocaleDateString('en-CA'),
  ).length;

  return (
    <div className="settings">
      <aside className="set-nav">
        <h1 className="set-h1">Settings</h1>
        <div className="relative mb-3">
          <label htmlFor="find" className="sr-only">
            Find a setting
          </label>
          <Search
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute top-2.5 left-3 text-muted-foreground"
          />
          <input
            id="find"
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={listShown}
            aria-controls="find-list"
            aria-activedescendant={
              listShown && hits.length ? `find-list-${active}` : undefined
            }
            autoComplete="off"
            className="set-input set-find w-full"
            placeholder="Find a setting"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
              setFindOpen(true);
            }}
            onFocus={() => setFindOpen(true)}
            onBlur={() => setFindOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setFindOpen(true);
                setActive((i) =>
                  e.key === 'ArrowDown'
                    ? Math.min(i + 1, hits.length - 1)
                    : Math.max(i - 1, 0),
                );
              } else if (e.key === 'Enter' && listShown && hits[active]) {
                e.preventDefault();
                pick(hits[active]);
              } else if (e.key === 'Escape' && listShown) {
                e.preventDefault();
                e.stopPropagation();
                setFindOpen(false);
              }
            }}
          />
          {listShown && (
            <ul id="find-list" role="listbox" className="ap-list set-find-list">
              {hits.map((h, n) => (
                <li
                  key={h.s.id + (h.row ?? '')}
                  id={`find-list-${n}`}
                  role="option"
                  aria-selected={n === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(n)}
                  onClick={() => pick(h)}
                >
                  <span>
                    <span className="ap-where">{h.row ?? h.s.label}</span>
                    <span className="ap-name">
                      {h.row ? h.s.label : h.s.sub}
                    </span>
                  </span>
                </li>
              ))}
              {!hits.length && (
                <li role="presentation" className="set-hint">
                  No setting matches “{q.trim()}”.
                </li>
              )}
            </ul>
          )}
        </div>
        <nav
          aria-label="Settings sections"
          className="scroll flex min-h-0 flex-1 flex-col gap-0.5"
        >
          {SECTIONS.map((s, n) => (
            <div key={s.id} className="contents">
              {s.group !== SECTIONS[n - 1]?.group && (
                <div className="set-group">{s.group}</div>
              )}
              <button
                className="set-item"
                aria-current={s.id === section ? 'page' : undefined}
                onClick={() => setSection(s.id)}
              >
                <s.icon size={18} aria-hidden="true" className="flex-none" />
                <span className="flex min-w-0 flex-col items-start">
                  <span>{s.label}</span>
                  <span className="set-sub">{s.sub}</span>
                </span>
              </button>
            </div>
          ))}
        </nav>
        <button
          className="set-ticket"
          onClick={() => {
            setSection('flight');
            setQ('');
          }}
        >
          <span className="flex items-center justify-between px-3.5 pt-3 pb-2.5">
            <span className="set-mono">
              SerpApi · {status?.live ? 'Live' : 'Sample'}
            </span>
            <span
              className={status?.live ? 'set-dot' : 'set-dot off'}
              aria-hidden="true"
            />
          </span>
          <span className="flex items-baseline gap-2 px-3.5 pb-3">
            <strong className="set-big">
              {!status?.saved ? 'No key' : (status.searchesLeft ?? '—')}
            </strong>
            {status?.saved && (
              <span className="set-sub">searches left this month</span>
            )}
          </span>
          <span className="set-perf" aria-hidden="true" />
          <span className="flex justify-between gap-2 px-3.5 pt-2 pb-2.5">
            <span className="set-sub">{watched} watched</span>
            <span className="set-sub">
              {settings && isLow(status, settings)
                ? 'Checks paused: low quota'
                : settings && saved
                  ? nextCheck(saved, settings, !!status?.live)
                  : '…'}
            </span>
          </span>
        </button>
      </aside>

      <main className="scroll min-w-0 flex-1" aria-labelledby="set-h">
        <div className="set-main">
          <div>
            <div className="set-mono">
              {String(i + 1).padStart(2, '0')} /{' '}
              {String(SECTIONS.length).padStart(2, '0')} · {cur.group}
            </div>
            <h2 id="set-h" className="set-title">
              {cur.label}
            </h2>
            <p className="set-lead">{cur.desc}</p>
          </div>
          <ErrorLine text={error} />
          {!settings ? (
            <p className="muted" role="status">
              Loading…
            </p>
          ) : section === 'flight' ? (
            <FlightData
              status={status}
              onStatus={onStatus}
              settings={settings}
              save={save}
            />
          ) : section === 'search' ? (
            <SearchDefaults settings={settings} save={save} />
          ) : section === 'look' ? (
            <Appearance settings={settings} save={save} />
          ) : section === 'monitor' ? (
            <Monitoring
              settings={settings}
              save={save}
              saved={saved}
              live={!!status?.live}
            />
          ) : section === 'notify' ? (
            <Notifications settings={settings} save={save} />
          ) : section === 'privacy' ? (
            <Privacy settings={settings} save={save} />
          ) : (
            <About />
          )}
        </div>
      </main>
    </div>
  );
}
