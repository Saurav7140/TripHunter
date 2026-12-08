import { useEffect, useState } from 'react';
import type { MonitorState } from './saved';
import type { Section } from './SettingsView';
import { ErrorLine, Page, useTask, when } from './Page';

export function AlertsView({
  live,
  onSettings,
}: {
  live: boolean;
  onSettings: (at: Section) => void;
}) {
  const [state, setState] = useState<MonitorState | null>(null);
  const { error, run } = useTask();
  useEffect(() => {
    run('load', () => window.triphunter.monitor().then(setState));
    // Background checks add to the log and the usage count.
    return window.triphunter.onChanged(() =>
      window.triphunter
        .monitor()
        .then(setState)
        .catch(() => {}),
    );
  }, []);

  if (!state)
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

  const s = state.settings;
  const to = [
    s.desktop && 'desktop',
    s.email.on && 'email',
    s.ntfy.on && 'ntfy',
    s.telegram.on && 'Telegram',
  ].filter(Boolean);

  return (
    <Page
      title="Alerts"
      sub="TripHunter checks your saved searches and alerts you when a fare is at or below your budget, or at a new low if you chose that. Alerts show the route and price only."
    >
      <p className="small" role="status">
        {!s.monitor
          ? 'Background checks are off.'
          : !live
            ? 'Background checks are on but need live data.'
            : `Background checks are on, every ${s.hours} hours.`}{' '}
        Used this month: <strong>{state.usage.used}</strong> of {s.cap}.{' '}
        <button className="link" onClick={() => onSettings('monitor')}>
          Change in Settings
        </button>
      </p>
      <p className="small">
        {to.length
          ? `Alerts go to ${to.join(', ')}.`
          : 'No alert channels are turned on.'}{' '}
        <button className="link" onClick={() => onSettings('notify')}>
          Change in Settings
        </button>
      </p>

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
