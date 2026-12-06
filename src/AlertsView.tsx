import { useEffect, useState } from 'react';
import { HOURS } from './saved';
import type {
  Channel,
  MonitorState,
  Saved,
  SecretName,
  Settings,
} from './saved';
import { ErrorLine, Page, useTask, when } from './Page';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';

function Toggle({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <span className="flex items-center gap-2">
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      <Label htmlFor={id}>{label}</Label>
    </span>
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
        className="h-9 bg-white"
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
          className="h-9 bg-white"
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

export function AlertsView({
  live,
  saved,
}: {
  live: boolean;
  saved: Saved[] | null;
}) {
  const [state, setState] = useState<MonitorState | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [tested, setTested] = useState<Partial<Record<Channel, string>>>({});
  const { busy, error, run } = useTask();
  const load = (m: MonitorState) => {
    setState(m);
    setDraft(m.settings);
  };
  useEffect(() => {
    run('load', () => window.triphunter.monitor().then(load));
    // Background checks add to the log and the usage count.
    return window.triphunter.onChanged(() =>
      window.triphunter
        .monitor()
        .then(setState)
        .catch(() => {}),
    );
  }, []);

  if (!state || !draft)
    return (
      <Page title="Alerts" sub="Background fare checks and where alerts go.">
        {error ? (
          <ErrorLine text={error} />
        ) : (
          <p className="muted" role="status">
            Loading…
          </p>
        )}
      </Page>
    );

  const set = (patch: Partial<Settings>) => setDraft({ ...draft, ...patch });
  const dirty = JSON.stringify(draft) !== JSON.stringify(state.settings);
  const save = () =>
    run('save', () => window.triphunter.saveMonitor(draft).then(load));
  // Tests use the saved settings, so unsaved edits are saved first.
  const test = (c: Channel) =>
    run(`test-${c}`, async () => {
      if (dirty) load(await window.triphunter.saveMonitor(draft));
      const line = await window.triphunter.testAlert(c);
      setTested((t) => ({ ...t, [c]: line }));
    });
  const testButton = (c: Channel) => (
    <span className="flex flex-wrap items-center gap-3">
      <button
        className="ghost"
        disabled={!!busy}
        onClick={() => test(c)}
        aria-describedby={tested[c] ? `t-${c}` : undefined}
      >
        {busy === `test-${c}` ? 'Sending…' : 'Send test'}
      </button>
      {tested[c] && (
        <span id={`t-${c}`} className="small" role="status">
          {tested[c]}
        </span>
      )}
    </span>
  );

  const today = new Date().toLocaleDateString('en-CA');
  const watched = (saved ?? []).filter(
    (s) => s.watch && s.form.date >= today,
  ).length;
  const perMonth = Math.round((watched * 24 * 30) / draft.hours);

  return (
    <Page
      title="Alerts"
      sub="TripHunter checks your saved searches and alerts you when a fare is at or below your budget. Alerts show the route and price only."
    >
      <section className="box" aria-labelledby="bg-h">
        <h2 id="bg-h" className="text-[17px]">
          Background checks
        </h2>
        {!live && (
          <p className="sample">
            Background checks need a SerpApi key in Settings. Sample data is
            never monitored.
          </p>
        )}
        <Toggle
          id="monitor"
          label="Check saved searches in the background"
          checked={draft.monitor}
          onChange={(monitor) => set({ monitor })}
        />
        <p className="muted small">
          Checks run only while your PC is on and TripHunter is running. With
          checks on, closing the window keeps TripHunter in the system tray;
          quit it from the tray icon.
        </p>
        <div className="flex flex-wrap gap-6">
          <div className="grid gap-1.5">
            <Label htmlFor="hours">Check each search every</Label>
            <NativeSelect
              id="hours"
              className="bg-white"
              value={draft.hours}
              onChange={(e) => set({ hours: Number(e.target.value) })}
            >
              {HOURS.map((h) => (
                <NativeSelectOption key={h} value={h}>
                  {h} hours
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="cap">Most searches per month</Label>
            <Input
              id="cap"
              type="number"
              min="1"
              step="1"
              className="h-9 w-32 bg-white"
              value={draft.cap}
              onChange={(e) => set({ cap: Number(e.target.value) })}
            />
          </div>
        </div>
        <p className="small">
          Used this month: <strong>{state.usage.used}</strong> of {draft.cap}{' '}
          background searches. With {watched} watched search
          {watched === 1 ? '' : 'es'} every {draft.hours} hours, checks need
          about {perMonth} searches a month
          {perMonth > draft.cap
            ? `, more than your limit: checks stop at ${draft.cap} until next month.`
            : '.'}{' '}
          SerpApi's free plan has 250 searches a month, shared with your own
          searches.
        </p>
        <Toggle
          id="startup"
          label="Start with Windows, in the tray"
          checked={draft.startup}
          disabled={!state.packaged || !draft.monitor}
          onChange={(startup) => set({ startup })}
        />
        {!state.packaged && (
          <p className="muted small">
            Available in the installed app, not in development.
          </p>
        )}
        <span className="flex flex-wrap gap-2">
          <button
            className="ghost"
            disabled={!!busy || !live || !state.settings.monitor}
            onClick={() => run('run', () => window.triphunter.runChecks())}
          >
            {busy === 'run' ? 'Checking…' : 'Check due searches now'}
          </button>
        </span>
      </section>

      <section className="box" aria-labelledby="ch-h">
        <h2 id="ch-h" className="text-[17px]">
          Where alerts go
        </h2>

        <fieldset className="channel">
          <legend>Desktop notification</legend>
          <Toggle
            id="desktop"
            label="Show a Windows notification"
            checked={draft.desktop}
            onChange={(desktop) => set({ desktop })}
          />
          {testButton('desktop')}
        </fieldset>

        <fieldset className="channel">
          <legend>Email</legend>
          <Toggle
            id="email"
            label="Send an email through your own mail account"
            checked={draft.email.on}
            onChange={(on) => set({ email: { ...draft.email, on } })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Text
              id="host"
              label="SMTP server"
              value={draft.email.host}
              onChange={(host) => set({ email: { ...draft.email, host } })}
              hint="For example smtp.gmail.com"
            />
            <Text
              id="port"
              label="Port"
              type="number"
              value={String(draft.email.port)}
              onChange={(p) =>
                set({ email: { ...draft.email, port: Number(p) } })
              }
              hint="587 for STARTTLS, 465 for TLS"
            />
            <Text
              id="user"
              label="Login (your email address)"
              value={draft.email.user}
              onChange={(user) => set({ email: { ...draft.email, user } })}
            />
            <Text
              id="to"
              label="Send alerts to"
              value={draft.email.to}
              onChange={(to) => set({ email: { ...draft.email, to } })}
            />
          </div>
          <Toggle
            id="secure"
            label="Use TLS from the start (port 465)"
            checked={draft.email.secure}
            onChange={(secure) => set({ email: { ...draft.email, secure } })}
          />
          <Secret
            name="smtp"
            label="Password or app password"
            saved={state.secrets.smtp}
            onSaved={setState}
          />
          <p className="muted small">
            Gmail and Outlook need an app password, not your normal one. The
            password is encrypted by Windows and sent only to your mail server,
            always over an encrypted connection.
          </p>
          {testButton('email')}
        </fieldset>

        <fieldset className="channel">
          <legend>Phone push with ntfy</legend>
          <Toggle
            id="ntfy"
            label="Send a push through ntfy.sh"
            checked={draft.ntfy.on}
            onChange={(on) => set({ ntfy: { ...draft.ntfy, on } })}
          />
          <Text
            id="topic"
            label="Topic"
            value={draft.ntfy.topic}
            onChange={(topic) => set({ ntfy: { ...draft.ntfy, topic } })}
            hint="Install the free ntfy app and subscribe to this topic. Anyone who knows it can read your alerts, so keep it long and random. Letters, digits, - and _ only."
          />
          {testButton('ntfy')}
        </fieldset>

        <fieldset className="channel">
          <legend>Telegram</legend>
          <Toggle
            id="telegram"
            label="Send a message from your own Telegram bot"
            checked={draft.telegram.on}
            onChange={(on) => set({ telegram: { ...draft.telegram, on } })}
          />
          <Secret
            name="telegram"
            label="Bot token"
            saved={state.secrets.telegram}
            onSaved={setState}
          />
          <Text
            id="chat"
            label="Chat ID"
            value={draft.telegram.chatId}
            onChange={(chatId) =>
              set({ telegram: { ...draft.telegram, chatId } })
            }
            hint="Create a bot with @BotFather, send your bot a message, then use your numeric chat ID."
          />
          {testButton('telegram')}
        </fieldset>
      </section>

      <div className="save-bar">
        <ErrorLine text={error} />
        <button className="primary" disabled={!dirty || !!busy} onClick={save}>
          {busy === 'save' ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
        </button>
        {dirty && (
          <button
            className="ghost"
            disabled={!!busy}
            onClick={() => setDraft(state.settings)}
          >
            Discard
          </button>
        )}
      </div>

      <section className="box" aria-labelledby="log-h">
        <h2 id="log-h" className="text-[17px]">
          Recent alerts
        </h2>
        {state.log.length === 0 ? (
          <p className="muted small">No fare alerts yet.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {state.log.map((a) => (
              <li key={a.at} className="flex flex-col gap-0.5 small">
                <span>
                  <strong>{when(a.at)}</strong> · {a.text}
                </span>
                <span className="muted">{a.results.join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Page>
  );
}
