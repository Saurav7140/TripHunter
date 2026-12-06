import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/space-grotesk';
import './index.css';
import {
  arriveOf,
  dayOffset,
  departOf,
  formatMinutes,
  fromOf,
  toOf,
  validateQuery,
  CURRENCIES,
} from './flights';
import type {
  Booking,
  Itinerary,
  KeyStatus,
  SearchForm,
  SearchResult,
} from './flights';
import {
  ResultCard,
  airlinesOf,
  day,
  errText,
  money,
  stopsOf,
  time,
} from './Results';
import { Details, ReturnPreview } from './Details';
import { SaveSearch, SavedView } from './SavedView';
import { AlertsView } from './AlertsView';
import { PersonaView } from './PersonaView';
import { Home, TripType } from './Home';
import { AirportField } from './AirportField';
import { FilterPanel, filterChips } from './FilterPanel';
import { activeCount, facets, matches, noFilters } from './filters';
import type { Filters } from './filters';
import { X } from 'lucide-react';
import type { Saved } from './saved';
import { cn } from '@/lib/utils';

type View = 'Search' | 'Saved' | 'Alerts' | 'Persona' | 'Settings';
// A picked round trip; `returns` is the list it came from, so changing the return costs no search.
type Pair = {
  out: Itinerary;
  ret: Itinerary;
  returns: SearchResult;
  booking: Booking | null;
};

// Shown on the outbound card while its return flights are being chosen.
function Steps() {
  return (
    <ol
      aria-label="Round-trip steps"
      className="order-first m-0 flex basis-full list-none gap-5 p-0 text-[13px] font-semibold text-muted-foreground"
    >
      {['Outbound', 'Return', 'Review & book'].map((s, i) => (
        <li
          key={s}
          aria-current={i === 1 ? 'step' : undefined}
          className={cn('flex items-center gap-1.5', i < 2 && 'text-primary')}
        >
          <span
            aria-hidden="true"
            className={cn(
              'grid size-5 place-items-center rounded-full border border-current text-[11px]',
              i === 0 && 'bg-primary text-primary-foreground',
            )}
          >
            {i === 0 ? '✓' : i + 1}
          </span>
          {s}
          {i === 0 && <span className="sr-only"> (done)</span>}
        </li>
      ))}
    </ol>
  );
}

const views: View[] = ['Search', 'Saved', 'Alerts', 'Persona', 'Settings'];

function TopNav({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <header className="topnav">
      <div className="brand">
        Trip
        <br />
        <span>Hunter</span>
      </div>
      <nav aria-label="Main">
        {views.map((name) => (
          <button
            key={name}
            className="nav-item"
            aria-current={name === view ? 'page' : undefined}
            onClick={() => onView(name)}
          >
            {name}
          </button>
        ))}
      </nav>
    </header>
  );
}

function Settings({
  status,
  onStatus,
  currency,
  onCurrency,
}: {
  status: KeyStatus | null;
  onStatus: (s: KeyStatus) => void;
  currency: string;
  onCurrency: (c: string) => void;
}) {
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(task: () => Promise<KeyStatus>) {
    setBusy(true);
    setError(null);
    try {
      onStatus(await task());
      setKey('');
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="search scroll"
      aria-labelledby="settings-h"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => window.triphunter.saveKey(key));
      }}
    >
      <h1 id="settings-h">Settings</h1>
      <label>
        SerpApi key
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          aria-describedby="key-hint"
        />
      </label>
      <span id="key-hint" className="muted small">
        Your own key from serpapi.com. It's checked, then saved encrypted on
        this PC and never shown again.
      </span>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy || !key.trim()}>
        {busy ? 'Checking…' : status?.live ? 'Replace key' : 'Save key'}
      </button>
      {status?.live ? (
        <div className="insight" role="status">
          <span className="eyebrow">Live mode</span>
          <span className="small">
            Key saved.{' '}
            {status.searchesLeft === null
              ? 'Searches left: unavailable.'
              : `${status.searchesLeft} searches left this month.`}
          </span>
          <span className="small muted">
            Each search, return-flight list and booking-options load uses 1
            search. Repeating one within an hour is free.
          </span>
          <button
            type="button"
            className="ghost"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await window.triphunter.removeKey();
                return { live: false, searchesLeft: null };
              })
            }
          >
            Remove key
          </button>
        </div>
      ) : (
        <p className="sample" role="status">
          <strong>No key saved.</strong> The app shows sample data.
        </p>
      )}
      <label>
        Currency
        <select
          value={currency}
          onChange={(e) => onCurrency(e.target.value)}
          aria-describedby="currency-hint"
        >
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <span id="currency-hint" className="muted small">
        Google's own prices in this currency, from your next search. Saved
        searches keep the currency they were saved in. Sample data is in USD.
      </span>
    </form>
  );
}

function App() {
  const [view, setView] = useState<View>('Search');
  const [status, setStatus] = useState<KeyStatus | null>(null);
  const [form, setForm] = useState<SearchForm>({
    from: 'JFK',
    to: 'DEL, BOM',
    date: '2027-03-10',
    back: '',
    currency: localStorage.getItem('currency') ?? 'USD',
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  // Round trip: the outbound whose return flights are open under its card, and the picked pair.
  const [outbound, setOutbound] = useState<Itinerary | null>(null);
  const [returns, setReturns] = useState<SearchResult | null>(null);
  const [pair, setPair] = useState<Pair | null>(null);
  const [undo, setUndo] = useState<{ old: Pair; now: Pair } | null>(null);
  const [preview, setPreview] = useState<Itinerary | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [returnError, setReturnError] = useState<{
    id: string;
    text: string;
  } | null>(null);
  const [sort, setSort] = useState<'price' | 'duration'>('price');
  const [arrival, setArrival] = useState('all');
  const [filters, setFilters] = useState<Filters>(noFilters);
  const [tab, setTab] = useState<'search' | 'filters'>('search');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [searched, setSearched] = useState<SearchForm>(form);
  const [round, setRound] = useState(!!form.back);
  // One way clears Return, so a hidden date never turns the search into a round trip.
  function onRound(r: boolean) {
    setRound(r);
    if (!r) setForm({ ...form, back: '' });
  }
  function fillForm(f: SearchForm) {
    setForm(f);
    setRound(!!f.back);
  }

  const [saved, setSaved] = useState<Saved[] | null>(null);
  const [cleared, setCleared] = useState(false); // Clear search keeps the results layout instead of Home

  const refresh = useCallback(() => {
    window.triphunter
      .status()
      .then(setStatus)
      .catch(() => {});
  }, []);
  const reloadSaved = useCallback(() => {
    window.triphunter
      .saved()
      .then(setSaved)
      .catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    reloadSaved();
    // A background check changed saved searches and spent searches.
    return window.triphunter.onChanged(() => {
      refresh();
      reloadSaved();
    });
  }, [refresh, reloadSaved]);

  async function runSearch(f: SearchForm) {
    const checked = validateQuery(f, new Date().toLocaleDateString('en-CA'));
    if ('error' in checked) return setError(checked.error);
    setError(null);
    setLoading(true);
    try {
      setResult(await window.triphunter.search(f));
      setSearched(f);
      closeReturns();
      setPair(null);
      setUndo(null);
      setReturnError(null);
      setSelectedId(null);
      setArrival('all');
      setFilters(noFilters);
    } catch (err) {
      setError(errText(err));
    } finally {
      setLoading(false);
      refresh();
    }
  }

  function onSearch(e: React.FormEvent) {
    e.preventDefault();
    if (round && !form.back)
      return setError('Pick a return date, or choose One way.');
    runSearch(form);
  }

  function clearSearch() {
    setFilters(noFilters);
    setTab('search');
    setCleared(true);
    setResult(null);
    closeReturns();
    setPair(null);
    setUndo(null);
    setReturnError(null);
    setSelectedId(null);
    setEditing(false);
    setError(null);
    fillForm({ from: '', to: '', date: '', back: '', currency: form.currency });
  }

  function closeReturns() {
    setOutbound(null);
    setReturns(null);
    setPreview(null);
  }
  // Opens an outbound card's return flights; loading them costs 1 live search.
  async function openReturns(it: Itinerary) {
    setLoadingId(it.id);
    setReturnError(null);
    try {
      const r = await window.triphunter.returns(searched, it.departureToken!);
      setOutbound(it);
      setReturns(r);
      setPreview(null);
      setUndo(null);
      setSelectedId(null);
    } catch (err) {
      setReturnError({ id: it.id, text: errText(err) });
    } finally {
      setLoadingId(null);
      refresh();
    }
  }

  const shownResult = returns ?? result;
  const trip = searched.back ? 'round trip' : 'one way';
  const all = result?.itineraries ?? [];
  const airports = [...new Set(all.map(toOf).filter((c): c is string => !!c))];
  const byKey = (k: 'price' | 'minutes') => (a: Itinerary, b: Itinerary) =>
    (a[k] ?? Infinity) - (b[k] ?? Infinity); // missing values sort last
  const shown = useMemo(
    () =>
      all
        .filter((it) => arrival === 'all' || toOf(it) === arrival)
        .filter((it) => matches(it, filters))
        .sort(byKey(sort === 'price' ? 'price' : 'minutes')),
    [all, arrival, sort, filters],
  );
  const offered = useMemo(() => facets(all), [all]);
  const active = activeCount(filters);
  const chips = filterChips(filters, result?.currency ?? null);
  const tabs = all.length > 0 && (
    <div className="tabs" role="group" aria-label="Sidebar">
      {(['search', 'filters'] as const).map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={tab === t}
          onClick={() => setTab(t)}
        >
          {t === 'search' ? 'Search' : 'Filters'}
          {t === 'filters' && active > 0 && (
            <span className="count" aria-label={`${active} on`}>
              {active}
            </span>
          )}
        </button>
      ))}
    </div>
  );
  const lowest = Math.min(...shown.map((it) => it.price ?? Infinity));
  const cheapestReturn = Math.min(
    ...(returns?.itineraries ?? []).map((r) => r.price ?? Infinity),
  );
  const card = shown.find((it) => it.id === selectedId) ?? null;
  // A picked pair's details show its return with the outbound.
  const pairOpen = !!card && card.id === pair?.out.id;
  const selected = pairOpen ? pair.ret : card;
  const detailsFrom = pairOpen ? pair.returns : result;

  // One pair at a time: picking for another outbound replaces it, with Undo.
  function pick(r: Itinerary, booking: Booking | null) {
    const now = { out: outbound!, ret: r, returns: returns!, booking };
    setUndo(pair && pair.out.id !== now.out.id ? { old: pair, now } : null);
    setPair(now);
    closeReturns();
  }
  const panelShown = view === 'Settings' || !selected || editing;
  const close = useCallback(() => setSelectedId(null), []);
  function go(v: View) {
    setView(v);
    setSelectedId(null);
  }
  const field =
    (k: keyof SearchForm) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm({ ...form, [k]: e.target.value });
  const onAirports = (k: 'from' | 'to', v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  const route = `${searched.from.toUpperCase()} → ${searched.to.toUpperCase()}`;
  const step = searched.back ? 'outbound flight' : 'one-way flight';
  const fetched =
    result && !result.sample && result.savedAt
      ? ` · fetched ${result.savedAt}`
      : '';

  return (
    <div className="app">
      <TopNav view={view} onView={go} />
      <div className="body">
        {view === 'Saved' ? (
          <SavedView
            saved={saved}
            live={!!status?.live}
            onReload={reloadSaved}
            onSearch={() => setView('Search')}
            onOpen={(f) => {
              fillForm(f);
              setView('Search');
              setEditing(false);
              runSearch(f);
            }}
          />
        ) : view === 'Alerts' ? (
          <AlertsView live={!!status?.live} saved={saved} />
        ) : view === 'Persona' ? (
          <PersonaView />
        ) : view === 'Search' && !result && !cleared ? (
          <Home
            form={form}
            field={field}
            onAirports={onAirports}
            round={round}
            onRound={onRound}
            loading={loading}
            error={error}
            onSubmit={onSearch}
            status={status}
            saved={saved}
            onUse={fillForm}
            onView={go}
          />
        ) : (
          <>
            {panelShown &&
              (view === 'Settings' ? (
                <Settings
                  currency={form.currency}
                  onCurrency={(c) => {
                    localStorage.setItem('currency', c);
                    setForm((f) => ({ ...f, currency: c }));
                  }}
                  status={status}
                  onStatus={(s) => {
                    // Results from the other mode carry tokens the new mode can't use.
                    if (s.live !== status?.live) {
                      setResult(null);
                      closeReturns();
                      setPair(null);
                      setUndo(null);
                      setSelectedId(null);
                    }
                    setStatus(s);
                  }}
                />
              ) : tab === 'filters' && tabs ? (
                <aside className="search fpanel" aria-label="Filters">
                  {tabs}
                  <FilterPanel
                    filters={filters}
                    facets={offered}
                    round={!!searched.back}
                    currency={result?.currency ?? null}
                    shown={shown.length}
                    total={all.length}
                    onChange={setFilters}
                  />
                </aside>
              ) : (
                <form
                  className="search scroll"
                  aria-labelledby="search-h"
                  onSubmit={onSearch}
                >
                  {tabs}
                  <h1 id="search-h" className={tabs ? 'sr-only' : undefined}>
                    Search
                  </h1>
                  <TripType round={round} onRound={onRound} />
                  <div className="field">
                    <label htmlFor="side-from">From airports</label>
                    <AirportField
                      id="side-from"
                      value={form.from}
                      onChange={(v) => onAirports('from', v)}
                      placeholder="City, airport or code"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="side-to">To airports</label>
                    <AirportField
                      id="side-to"
                      value={form.to}
                      onChange={(v) => onAirports('to', v)}
                      placeholder="City, airport or code"
                      describedBy="to-hint"
                    />
                  </div>
                  <span id="to-hint" className="muted small">
                    Add as many as you like. All count as 1 search.
                  </span>
                  <label>
                    Depart
                    <input
                      type="date"
                      value={form.date}
                      onChange={field('date')}
                    />
                  </label>
                  {round && (
                    <label>
                      Return
                      <input
                        type="date"
                        value={form.back}
                        min={form.date}
                        onChange={field('back')}
                      />
                    </label>
                  )}
                  {error && (
                    <p className="error" role="alert">
                      {error}
                    </p>
                  )}
                  <button className="primary" disabled={loading}>
                    {loading ? 'Searching…' : 'Search flights'}
                  </button>
                  {shownResult?.insight && (
                    <div className="insight">
                      <span className="eyebrow">Google price insight</span>
                      <span className="insight-level">
                        Prices are {shownResult.insight.level ?? 'unrated'}
                      </span>
                      <span className="small">
                        Lowest{' '}
                        {money(
                          shownResult.insight.lowest,
                          shownResult.currency,
                        )}
                        .
                        {shownResult.insight.typical &&
                          ` Typical ${money(shownResult.insight.typical[0], shownResult.currency)}–${money(shownResult.insight.typical[1], shownResult.currency)}.`}{' '}
                        An estimate, not a forecast.
                      </span>
                    </div>
                  )}
                  {status?.live ? (
                    <p className="live" role="status">
                      <strong>Live</strong> · Google Flights via SerpApi
                      {status.searchesLeft !== null &&
                        ` · ${status.searchesLeft} searches left this month`}
                    </p>
                  ) : (
                    <p className="sample" role="status">
                      <strong>Sample data</strong>
                      {result?.savedAt
                        ? `, saved ${result.savedAt.slice(0, 10)}`
                        : ''}
                      . Not live. Add a SerpApi key in Settings for live
                      flights.
                    </p>
                  )}
                  {all.length > 0 && (
                    <div
                      className="chips"
                      role="group"
                      aria-label="Filter by arrival airport"
                    >
                      {['all', ...airports].map((c) => (
                        <button
                          key={c}
                          type="button"
                          className="chip"
                          aria-pressed={arrival === c}
                          onClick={() => setArrival(c)}
                        >
                          {c === 'all' ? 'All' : c}{' '}
                          {c === 'all'
                            ? all.length
                            : all.filter((it) => toOf(it) === c).length}
                        </button>
                      ))}
                    </div>
                  )}
                </form>
              ))}

            <main className="results">
              <div className="results-head">
                <div>
                  <h2>{result ? route : 'Flights'}</h2>
                  <p className="muted small">
                    {result
                      ? `${shown.length}${active ? ` of ${all.length}` : ''} ${step}${shown.length === 1 && !active ? '' : 's'} · ${searched.back ? `${searched.date} – ${searched.back}` : searched.date}${fetched} · times are local. ${searched.back ? 'Choose an outbound flight, then pick its return. ' : ''}Top pick = Google Flights' ranking by price, duration and stops.`
                      : 'Search to see flights.'}
                  </p>
                  {result && (
                    <div className="folded">
                      {!panelShown && (
                        <button
                          className="ghost"
                          onClick={() => setEditing(true)}
                        >
                          Edit search
                        </button>
                      )}
                      <SaveSearch
                        form={searched}
                        saved={saved}
                        live={!result.sample}
                        onSaved={reloadSaved}
                        onGo={() => setView('Saved')}
                      />
                      <button
                        className="ghost"
                        disabled={loading}
                        onClick={() => runSearch(searched)}
                      >
                        {loading ? 'Refreshing…' : 'Refresh'}
                      </button>
                      <button className="ghost" onClick={clearSearch}>
                        Clear search
                      </button>
                      {!panelShown && result.sample && (
                        <span className="sample-tag">
                          Sample data · not live
                        </span>
                      )}
                    </div>
                  )}
                </div>
                {all.length > 0 && (
                  <div className="chips" role="group" aria-label="Sort">
                    <button
                      className="chip"
                      aria-pressed={sort === 'price'}
                      onClick={() => setSort('price')}
                    >
                      Cheapest
                    </button>
                    <button
                      className="chip"
                      aria-pressed={sort === 'duration'}
                      onClick={() => setSort('duration')}
                    >
                      Fastest
                    </button>
                  </div>
                )}
                {chips.length > 0 && (
                  <div
                    className="active-filters"
                    role="group"
                    aria-label="Active filters"
                  >
                    {chips.map((c) => (
                      <span key={c.label} className="af">
                        {c.label}
                        <button
                          aria-label={`Remove filter: ${c.label}`}
                          onClick={() => setFilters({ ...filters, ...c.clear })}
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                    <button
                      className="link"
                      onClick={() => setFilters(noFilters)}
                    >
                      Clear all filters
                    </button>
                  </div>
                )}
              </div>
              <div className="list scroll">
                {result && shown.length === 0 && (
                  <p className="empty">
                    {all.length > 0 && active > 0 ? (
                      <>
                        No flights match these filters.{' '}
                        <button
                          className="link"
                          onClick={() => setFilters(noFilters)}
                        >
                          Clear all filters
                        </button>
                      </>
                    ) : (
                      <>No flights found. {result.note}</>
                    )}
                  </p>
                )}
                <ul>
                  {(pair
                    ? [...shown].sort(
                        (a, b) =>
                          +(b.id === pair.out.id) - +(a.id === pair.out.id),
                      )
                    : shown
                  ).map((it) => {
                    const tag =
                      it.price !== null && it.price === lowest
                        ? 'Lowest price shown'
                        : it.topPick
                          ? 'Google top pick'
                          : null;
                    const details = () => {
                      setSelectedId(it.id);
                      setEditing(false);
                    };
                    const card = {
                      it,
                      currency: result!.currency,
                      trip,
                      selected: it.id === selectedId,
                      action: 'Show details',
                      onSelect: details,
                    };
                    if (!searched.back)
                      return (
                        <ResultCard
                          key={it.id}
                          {...card}
                          tag={tag}
                          actions={
                            <button className="primary" onClick={details}>
                              View details
                            </button>
                          }
                        />
                      );
                    const open = outbound?.id === it.id;
                    const picked = pair?.out.id === it.id ? pair : null;
                    const loadingThis = loadingId === it.id;
                    return (
                      <ResultCard
                        key={it.id}
                        {...card}
                        ret={picked?.ret}
                        kinds={['Outbound', 'Return']}
                        from={!picked}
                        dim={!!outbound && !open}
                        pending={
                          picked || open
                            ? null
                            : [
                                `Return · ${day(searched.back)} · ${searched.to.toUpperCase().replace(/\s*,\s*/g, ' or ')} → ${searched.from.toUpperCase()}`,
                                'Not chosen yet. Choose a return to see its times and the exact total.',
                              ]
                        }
                        tag={picked ? 'Your round trip' : tag}
                        actions={
                          picked ? (
                            <>
                              <button className="primary" onClick={details}>
                                View details
                              </button>
                              <button
                                className="ghost"
                                onClick={() => {
                                  setOutbound(picked.out);
                                  setReturns(picked.returns);
                                  setPair(null);
                                  setUndo(null);
                                  setSelectedId(null);
                                }}
                              >
                                Change return
                              </button>
                            </>
                          ) : open ? (
                            <button className="ghost" onClick={closeReturns}>
                              Change outbound
                            </button>
                          ) : (
                            <>
                              <button
                                className="primary"
                                disabled={loadingThis || !it.departureToken}
                                onClick={() => openReturns(it)}
                              >
                                {loadingThis ? 'Loading…' : 'Return flights'}
                              </button>
                              <button className="ghost" onClick={details}>
                                View details
                              </button>
                              {returnError?.id === it.id ? (
                                <p className="error" role="alert">
                                  {returnError.text}
                                </p>
                              ) : (
                                !result!.sample && (
                                  <span className="muted small">
                                    Return flights use 1 search
                                  </span>
                                )
                              )}
                            </>
                          )
                        }
                      >
                        {open && returns && (
                          <>
                            <Steps />
                            <div className="returns">
                              <span className="small">
                                <strong>Step 2 · Pick your return</strong> ·{' '}
                                {day(searched.back)} · each price is the total
                                for both flights
                              </span>
                              {returns.itineraries.length === 0 && (
                                <p className="empty">
                                  No return flights found. {returns.note}
                                </p>
                              )}
                              <ul aria-label="Return flights">
                                {[...returns.itineraries]
                                  .sort(byKey('price'))
                                  .map((r) => {
                                    const plus = dayOffset(
                                      departOf(r),
                                      arriveOf(r),
                                    );
                                    const more =
                                      r.price !== null &&
                                      r.price > cheapestReturn
                                        ? r.price - cheapestReturn
                                        : null;
                                    const name = `${airlinesOf(r)} return, ${time(departOf(r))} ${fromOf(r) ?? ''}, ${money(r.price, returns.currency)} total`;
                                    return (
                                      <li
                                        key={r.id}
                                        className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border bg-card px-3 py-2.5"
                                      >
                                        <span className="flex min-w-0 flex-[1_1_220px] flex-col gap-0.5">
                                          <span>
                                            <strong>{time(departOf(r))}</strong>{' '}
                                            {fromOf(r)} →{' '}
                                            <strong>{time(arriveOf(r))}</strong>
                                            {plus ? (
                                              <sup className="text-[#8a4b00]">
                                                {' '}
                                                +{plus}
                                              </sup>
                                            ) : null}{' '}
                                            {toOf(r)}
                                          </span>
                                          <span className="muted small">
                                            {formatMinutes(r.minutes)} ·{' '}
                                            {stopsOf(r)}
                                          </span>
                                        </span>
                                        <span className="flex min-w-0 flex-[0_1_150px] flex-col gap-0.5">
                                          <span className="airline">
                                            {airlinesOf(r)}
                                          </span>
                                          <span className="muted small">
                                            {r.legs
                                              .map((l) => l.flightNumber ?? '?')
                                              .join(' · ')}
                                          </span>
                                        </span>
                                        <span className="flex flex-[0_0_110px] flex-col">
                                          <span>
                                            <strong className="text-base">
                                              {money(r.price, returns.currency)}
                                            </strong>{' '}
                                            <span className="muted small">
                                              total
                                            </span>
                                          </span>
                                          {r.price === cheapestReturn ? (
                                            <span className="tag low">
                                              Cheapest
                                            </span>
                                          ) : more !== null ? (
                                            <span className="muted small">
                                              +{money(more, returns.currency)}
                                            </span>
                                          ) : null}
                                        </span>
                                        <span className="flex gap-2">
                                          <button
                                            className="ghost"
                                            aria-label={`Preview ${name}`}
                                            onClick={() => setPreview(r)}
                                          >
                                            Preview
                                          </button>
                                          <button
                                            className="primary"
                                            aria-label={`Pick ${name}`}
                                            onClick={() => pick(r, null)}
                                          >
                                            Pick
                                          </button>
                                        </span>
                                      </li>
                                    );
                                  })}
                              </ul>
                            </div>
                          </>
                        )}
                      </ResultCard>
                    );
                  })}
                </ul>
              </div>
              {undo && (
                <div
                  role="status"
                  className="mx-5 mb-4 flex items-center justify-between gap-4 rounded-lg bg-sidebar px-4 py-2.5 text-sm text-sidebar-foreground"
                >
                  <span>
                    Your round trip is now the{' '}
                    {money(undo.now.ret.price, undo.now.returns.currency)}{' '}
                    {airlinesOf(undo.now.out)} pair. The{' '}
                    {money(undo.old.ret.price, undo.old.returns.currency)}{' '}
                    {airlinesOf(undo.old.out)} pair was cleared.
                  </span>
                  <button
                    className="ghost"
                    onClick={() => {
                      setPair(undo.old);
                      setUndo(null);
                    }}
                  >
                    Undo
                  </button>
                </div>
              )}
            </main>

            {preview && outbound && returns && (
              <ReturnPreview
                key={preview.id}
                r={preview}
                out={outbound}
                cheapest={preview.price === cheapestReturn}
                form={searched}
                currency={returns.currency}
                live={!returns.sample}
                onSpent={refresh}
                onPick={(b) => pick(preview, b)}
                onClose={() => setPreview(null)}
              />
            )}

            {selected && (
              <Details
                key={`${pairOpen ? pair.out.id : ''}/${selected.id}`}
                it={selected}
                outbound={pairOpen ? pair.out : null}
                initial={pairOpen ? pair.booking : null}
                form={searched}
                currency={detailsFrom!.currency}
                live={!detailsFrom!.sample}
                onSpent={refresh}
                onClose={close}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
