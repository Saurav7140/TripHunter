import { useCallback, useEffect, useState } from 'react';
import { CABINS, MAX_ADULTS, STOPS } from './flights';
import type { KeyStatus, SearchForm } from './flights';
import { money } from './Results';
import { kindOf, routeOf } from './SavedView';
import { when } from './Page';
import { AirportField } from './AirportField';
import { expired, lastCheck } from './saved';
import { codesOf } from './airports';
import type { MonitorState, Saved } from './saved';

type Field = (
  k: keyof SearchForm,
) => (e: React.ChangeEvent<HTMLInputElement>) => void;

// Round trip / One way; One way hides Return.
export function TripType({
  round,
  onRound,
}: {
  round: boolean;
  onRound: (r: boolean) => void;
}) {
  return (
    <div className="pills" role="group" aria-label="Trip type">
      {[true, false].map((r) => (
        <button
          key={String(r)}
          type="button"
          className="pill"
          aria-pressed={round === r}
          onClick={() => onRound(r)}
        >
          {r ? 'Round trip' : 'One way'}
        </button>
      ))}
    </div>
  );
}

// Adults, cabin and stops for one search; Settings gives a new search its starting values.
export function TripOptions({
  form,
  onChange,
}: {
  form: SearchForm;
  onChange: (patch: Partial<SearchForm>) => void;
}) {
  const pick = (
    label: string,
    value: number,
    options: string[],
    first: number,
    key: 'adults' | 'cabin' | 'stops',
  ) => (
    <select
      className="opt"
      aria-label={label}
      value={value}
      onChange={(e) => onChange({ [key]: Number(e.target.value) })}
    >
      {options.map((o, i) => (
        <option key={o} value={i + first}>
          {o}
        </option>
      ))}
    </select>
  );
  return (
    <div className="opts" role="group" aria-label="Travellers, cabin and stops">
      {pick(
        'Adults',
        form.adults ?? 1,
        Array.from({ length: MAX_ADULTS }, (_, i) =>
          i ? `${i + 1} adults` : '1 adult',
        ),
        1,
        'adults',
      )}
      {pick('Cabin', form.cabin ?? 1, CABINS, 1, 'cabin')}
      {pick('Stops', form.stops ?? 0, STOPS, 0, 'stops')}
    </div>
  );
}

// The Search screen before the first search: the form fills the page, with the user's own data below.
export function Home({
  form,
  field,
  onAirports,
  onOptions,
  round,
  onRound,
  loading,
  error,
  onSubmit,
  status,
  saved,
  onUse,
  onView,
}: {
  form: SearchForm;
  field: Field;
  onAirports: (k: 'from' | 'to', v: string) => void;
  onOptions: (patch: Partial<SearchForm>) => void;
  round: boolean;
  onRound: (r: boolean) => void;
  loading: boolean;
  error: string | null;
  onSubmit: (e: React.FormEvent) => void;
  status: KeyStatus | null;
  saved: Saved[] | null;
  onUse: (f: SearchForm) => void;
  onView: (v: 'Saved' | 'Alerts' | 'Settings') => void;
}) {
  const [monitor, setMonitor] = useState<MonitorState | null>(null);
  const load = useCallback(() => {
    window.triphunter
      .monitor()
      .then(setMonitor)
      .catch(() => {});
  }, []);
  useEffect(() => {
    load();
    return window.triphunter.onChanged(load);
  }, [load]);

  const routes = codesOf(form.from).length * codesOf(form.to).length;
  const today = new Date().toLocaleDateString('en-CA');
  const kept = saved && saved.filter((s) => s.bookmarked); // in Saved; the rest only have an alert
  const watched = (saved ?? []).filter(
    (s) => s.watch && !expired(s, today),
  ).length;
  const alert = monitor?.log[0];

  return (
    <main className="home scroll" aria-labelledby="home-h">
      <div className="home-in">
        <div className="hero">
          <p className="eyebrow">Your next trip</p>
          <h1 id="home-h">Where would you like to go?</h1>
          <p className="muted">
            Add several airports on each side. Every route between them is
            checked in one search.
          </p>
        </div>

        <form className="find" onSubmit={onSubmit} aria-label="Search flights">
          <div className="find-top">
            <span className="flex flex-wrap items-center gap-3">
              <TripType round={round} onRound={onRound} />
              <TripOptions form={form} onChange={onOptions} />
            </span>
            {routes > 0 && (
              <span className="muted small">
                {routes} route{routes === 1 ? '' : 's'} · counts as 1 search
              </span>
            )}
          </div>
          <div className="find-row">
            <div className="fbox">
              <label className="lbl" htmlFor="home-from">
                From
              </label>
              <AirportField
                id="home-from"
                value={form.from}
                onChange={(v) => onAirports('from', v)}
                placeholder="City, airport or code"
              />
            </div>
            <div className="fbox">
              <label className="lbl" htmlFor="home-to">
                To
              </label>
              <AirportField
                id="home-to"
                value={form.to}
                onChange={(v) => onAirports('to', v)}
                placeholder="City, airport or code"
              />
            </div>
            <label className="fbox">
              <span className="lbl">Depart</span>
              <span>
                <input type="date" value={form.date} onChange={field('date')} />
              </span>
            </label>
            {round && (
              <label className="fbox">
                <span className="lbl">Return</span>
                <span>
                  <input
                    type="date"
                    value={form.back}
                    min={form.date}
                    onChange={field('back')}
                  />
                </span>
              </label>
            )}
            <button className="primary find-go" disabled={loading}>
              {loading ? 'Searching…' : 'Search'}
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>

        <div className="quick">
          <button className="q" onClick={() => onView('Settings')}>
            <span className="muted small">
              {status?.live ? 'Live · Google Flights' : 'Sample data'}
            </span>
            <strong>
              {status?.live
                ? status.searchesLeft === null
                  ? 'Searches left: unavailable'
                  : `${status.searchesLeft} searches left this month`
                : status?.saved
                  ? 'Sample data is on. Switch to live data'
                  : 'Add a SerpApi key for live fares'}
            </strong>
          </button>
          <button
            className="q"
            onClick={() =>
              onView(monitor?.settings.monitor ? 'Alerts' : 'Settings')
            }
          >
            <span className="muted small">Background checks</span>
            <strong>
              {!monitor
                ? '…'
                : monitor.settings.monitor
                  ? `On · every ${monitor.settings.hours} h · ${watched} watched`
                  : 'Off · turn on in Settings'}
            </strong>
          </button>
          <button className="q" onClick={() => onView('Alerts')}>
            <span className="muted small">
              {alert ? `Latest alert · ${when(alert.at)}` : 'Latest alert'}
            </span>
            <strong>{alert ? alert.text : 'No alerts yet'}</strong>
          </button>
        </div>

        <div className="home-panels">
          <section className="panel" aria-labelledby="fares-h">
            <div className="panel-head">
              <div>
                <h2 id="fares-h">Your saved fares</h2>
                <p className="muted small">
                  Each flight's fare from its last check. Pick one to fill the
                  search above.
                </p>
              </div>
              <button className="link small" onClick={() => onView('Saved')}>
                All saved
              </button>
            </div>
            {kept === null ? (
              <p className="muted small">Loading…</p>
            ) : kept.length === 0 ? (
              <p className="muted small">
                No saved flights yet. Search, then press the bookmark on a
                flight.
              </p>
            ) : (
              <ul className="fares">
                {kept.slice(0, 5).map((s) => {
                  const c = lastCheck(s);
                  const route = routeOf(s);
                  const diff =
                    c?.price != null && s.budget !== null
                      ? c.price - s.budget
                      : null;
                  return (
                    <li key={s.id}>
                      <button
                        onClick={() => onUse(s.form)}
                        aria-label={`Fill the search with ${route}, ${kindOf(s)}`}
                      >
                        <span>
                          <strong>{route}</strong>
                          <span className="muted small">
                            {expired(s, today)
                              ? 'Departure date passed'
                              : `${kindOf(s)}${s.budget !== null ? ` · budget ${money(s.budget, c?.currency ?? s.form.currency)}` : ''}`}
                          </span>
                        </span>
                        <span className="fare">
                          <strong>
                            {c ? money(c.price, c.currency) : 'Not checked'}
                          </strong>
                          {diff !== null && (
                            <span className={diff <= 0 ? 'under' : 'over'}>
                              {diff <= 0
                                ? 'at or under budget'
                                : `${money(diff, c!.currency)} over`}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className="panel tips" aria-labelledby="tips-h">
            <h2 id="tips-h">Get more from one search</h2>
            <div>
              <strong>Add nearby airports</strong>
              <p>MAA, BLR, CCJ in one field still costs a single search.</p>
            </div>
            <div>
              <strong>Bookmark a flight, then set an alert</strong>
              <p>
                In Saved, Alert me… pings you once when its fare reaches your
                budget, and again only if it drops further.
              </p>
            </div>
            <div>
              <strong>Repeat searches are free for an hour</strong>
              <p>Running the same search again within an hour costs nothing.</p>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
