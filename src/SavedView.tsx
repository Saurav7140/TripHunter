import { useEffect, useId, useRef, useState } from 'react';
import { Popover } from 'radix-ui';
import {
  Bell,
  BellRing,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronUp,
  Trash2,
} from 'lucide-react';
import {
  arriveOf,
  dayOffset,
  departOf,
  formatMinutes,
  fromOf,
  optionsOf,
  toOf,
  validateQuery,
} from './flights';
import type { Itinerary, SearchForm, SearchResult } from './flights';
import {
  expired,
  formOf,
  lastCheck,
  sameSaved,
  searchesPerCheck,
  trackable,
} from './saved';
import type { Saved, SavedKind } from './saved';
import { airlinesOf, day, errText, money, stopsOf, time } from './Results';
import { Bags, Journey, ReturnPreview, Sellers } from './Details';
import { Confirm, ErrorLine, Page, useTask, when } from './Page';
import { Badge } from '@/components/ui/badge';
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

const today = () => new Date().toLocaleDateString('en-CA');

export const kindOf = (s: Pick<Saved, 'kind' | 'form'>) =>
  (s.kind === 'pair'
    ? `${day(s.form.date)} – ${day(s.form.back)} · round trip`
    : s.kind === 'outbound'
      ? `${day(s.form.date)} · outbound only, return ${day(s.form.back)}`
      : `${day(s.form.date)} · one way`) +
  (optionsOf(s.form) ? ` · ${optionsOf(s.form)}` : '');

export const routeOf = (s: Pick<Saved, 'out'>) =>
  `${fromOf(s.out) ?? '?'} → ${toOf(s.out) ?? '?'}`;

const checksText = (n: number) => `${n} search${n === 1 ? '' : 'es'}`;

// One line per flight: times, airline and flight numbers, duration and stops.
function FlightLine({ it, label }: { it: Itinerary; label?: string }) {
  const plus = dayOffset(departOf(it), arriveOf(it));
  return (
    <span className="flex flex-col gap-0.5">
      <span>
        {label && <span className="muted small">{label} · </span>}
        <strong>{time(departOf(it))}</strong> {fromOf(it)} →{' '}
        <strong>{time(arriveOf(it))}</strong>
        {plus ? <sup> +{plus}</sup> : null} {toOf(it)}
      </span>
      <span className="muted small">
        {airlinesOf(it)} · {it.legs.map((l) => l.flightNumber).join(' · ')} ·{' '}
        {formatMinutes(it.minutes)} · {stopsOf(it)}
      </span>
    </span>
  );
}

// Budget text from an input: '' = no budget, otherwise a positive number (main validates again).
const budgetOf = (s: string) => (s.trim() ? Number(s) : null);

// An alert budget form (the bell's popover, Alerts); submit gets the budget, onDone(true) after it.
export function BudgetForm({
  id,
  budget: start,
  cur,
  adults,
  action = 'Save',
  submit,
  onDone,
}: {
  id: string; // unique on the page, for the input's label
  budget: number | null;
  cur: string; // the fare's currency: sample fares are USD
  adults: number;
  action?: string;
  submit: (budget: number | null) => Promise<unknown>;
  onDone: (saved: boolean) => void;
}) {
  const [budget, setBudget] = useState(start === null ? '' : String(start));
  const { busy, error, run } = useTask();
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run('budget', () => submit(budgetOf(budget)));
        if (ok) onDone(true);
      }}
    >
      <Label htmlFor={`b-in-${id}`}>
        Alert at or below ({cur}
        {adults > 1 ? `, total for ${adults} adults` : ''})
      </Label>
      <Input
        id={`b-in-${id}`}
        type="number"
        min="1"
        step="1"
        className="h-9 w-28 bg-card"
        value={budget}
        onChange={(e) => setBudget(e.target.value)}
        autoFocus
      />
      <button className="ghost" disabled={!!busy}>
        {action}
      </button>
      <button type="button" className="link" onClick={() => onDone(false)}>
        Cancel
      </button>
      <ErrorLine text={error} />
    </form>
  );
}

// The bell on a result or Saved card: sets, changes or stops one flight's price alert in a popover.
// `start` sets it on a flight with no record yet (results only).
export function AlertBell({
  mine,
  name,
  kind,
  cur,
  adults,
  start,
  onDone,
}: {
  mine: Saved | undefined; // the flight's record, if it is saved or has an alert
  name: string; // the flight, for its label
  kind: SavedKind;
  cur: string;
  adults: number;
  start?: (budget: number | null) => Promise<unknown>;
  onDone: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useTask();
  const uid = useId();
  const on = !!mine?.watch;
  const close = (text: string) => {
    setOpen(false);
    onDone(text);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          className={`icon grid place-items-center${on ? ' on' : ''}`}
          aria-label={
            on
              ? `Price alert on for ${name}. Change or stop it`
              : `Set a price alert on ${name}`
          }
          title={on ? 'Price alert on' : 'Set a price alert'}
        >
          {on ? (
            <BellRing size={18} aria-hidden="true" />
          ) : (
            <Bell size={18} aria-hidden="true" />
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          className="z-50 flex w-[340px] flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-lg"
        >
          <strong className="head text-base">
            {on ? 'Price alert' : 'Set a price alert'}
          </strong>
          <BudgetForm
            id={`bell${uid}`}
            budget={mine?.budget ?? null}
            cur={cur}
            adults={adults}
            action={on ? 'Update' : 'Start alert'}
            submit={(budget) =>
              mine
                ? window.triphunter.updateSaved(mine.id, {
                    watch: true,
                    budget,
                  })
                : start!(budget)
            }
            onDone={(ok) =>
              ok ? close(on ? 'Alert updated' : 'Alert set') : setOpen(false)
            }
          />
          <p className="muted small m-0">
            {mine?.bookmarked ? '' : 'It shows in Alerts, not in Saved. '}
            Each background check uses {checksText(searchesPerCheck({ kind }))},
            on the schedule in Settings.
          </p>
          {on && (
            <button
              className="ghost self-start"
              disabled={!!busy}
              onClick={async () => {
                const ok = await run('stop', () =>
                  window.triphunter.updateSaved(mine!.id, { watch: false }),
                );
                if (ok !== undefined) close('Alert stopped');
              }}
            >
              Stop alert
            </button>
          )}
          <ErrorLine text={error} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

// Removing from Saved: a flight with a price alert asks whether to keep watching it.
function Unsave({
  s,
  label,
  onCancel,
  onRemove,
}: {
  s: Saved;
  label: string; // the flight
  onCancel: () => void;
  onRemove: (keepAlert: boolean) => void;
}) {
  if (!s.watch)
    return (
      <Confirm
        title="Remove this saved flight?"
        body={`${label}. Its price history and loaded baggage and booking options are deleted too.`}
        action="Remove"
        onCancel={onCancel}
        onConfirm={() => onRemove(false)}
      />
    );
  const cur = lastCheck(s)?.currency ?? s.form.currency;
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Remove from Saved?</DialogTitle>
          <DialogDescription>
            {label}. It has a price alert
            {s.budget === null ? '' : ` at or below ${money(s.budget, cur)}`}.
            Keep the alert and it stays in Alerts with its fare history; remove
            both and they are deleted too.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="bg-card">
          <button className="ghost" onClick={onCancel}>
            Cancel
          </button>
          <button className="ghost" onClick={() => onRemove(true)}>
            Keep the alert
          </button>
          <button className="danger" onClick={() => onRemove(false)}>
            Remove both
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Takes a flight out of Saved, keeping or deleting its alert.
const unsave = (s: Saved, keepAlert: boolean) =>
  (keepAlert
    ? window.triphunter.updateSaved(s.id, { bookmarked: false })
    : window.triphunter.removeSaved(s.id)
  ).then(() => true);

// A note for the results screen after a bookmark click; id = the flight just saved (View, Undo).
export type Toast = { text: string; id?: string };

// The bell and the bookmark on a result card. The bookmark saves the flight in one click
// (no search spent); on a saved flight it asks, then removes it. The bell is AlertBell.
export function SaveFlight({
  form,
  out,
  ret,
  currency,
  saved,
  onSaved,
  onToast,
}: {
  form: SearchForm;
  out: Itinerary;
  ret: Itinerary | null;
  currency: string | null;
  saved: Saved[] | null;
  onSaved: () => void;
  onToast: (t: Toast) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const { busy, run } = useTask();
  const q = validateQuery(form, ''); // '' skips the past-date check: only the route and dates matter here
  if (!saved || 'error' in q) return null;
  const kind: SavedKind = !form.back ? 'oneway' : ret ? 'pair' : 'outbound';
  const f = formOf(q.query);
  const flight = kind === 'pair' ? 'round trip' : 'flight';
  const what = `${airlinesOf(out)} ${[...out.legs, ...(ret?.legs ?? [])].map((l) => l.flightNumber).join(' · ')}`;
  if (!trackable(out) || (ret && !trackable(ret)))
    return (
      <>
        <button
          className="icon grid place-items-center"
          disabled
          aria-label={`Can't set an alert on this ${flight}: a flight number or time is unavailable`}
          title="Can't set an alert: a flight number or time is unavailable"
        >
          <Bell size={18} aria-hidden="true" />
        </button>
        <button
          className="icon grid place-items-center"
          disabled
          aria-label={`Can't save this ${flight}: a flight number or time is unavailable`}
          title="Can't save: a flight number or time is unavailable"
        >
          <Bookmark size={18} aria-hidden="true" />
        </button>
      </>
    );
  const mine = saved.find((s) => sameSaved(s, { kind, form: f, out, ret }));
  const kept = !!mine?.bookmarked;
  // Errors go to the toast: a card's bookmark has no room for them.
  const act = <T,>(task: () => Promise<T>) =>
    run('save', () =>
      task().catch((e) => {
        onToast({ text: errText(e) });
        throw e;
      }),
    );
  return (
    <>
      <AlertBell
        mine={mine}
        name={`this ${flight}`}
        kind={kind}
        cur={currency ?? f.currency}
        adults={f.adults ?? 1}
        start={(budget) =>
          window.triphunter.save(form, kind, out, ret, currency, { budget })
        }
        onDone={(text) => {
          onSaved();
          onToast({ text: `${text} · ${what}` });
        }}
      />
      <button
        className={`icon grid place-items-center${kept ? ' on' : ''}`}
        aria-label={
          kept
            ? `Saved. Remove this ${flight} from Saved`
            : `Save this ${flight}`
        }
        aria-pressed={kept}
        title={kept ? 'Saved · click to remove' : `Save this ${flight}`}
        disabled={!!busy}
        onClick={async () => {
          if (kept) return setConfirm(true);
          const s = await act(() =>
            window.triphunter.save(form, kind, out, ret, currency),
          );
          if (!s) return;
          onSaved();
          onToast({
            text: `Saved · ${what}, ${money((ret ?? out).price, currency)}${kind === 'outbound' ? ' with the cheapest return' : ''}`,
            id: s.id,
          });
        }}
      >
        {kept ? (
          <BookmarkCheck size={18} aria-hidden="true" />
        ) : (
          <Bookmark size={18} aria-hidden="true" />
        )}
      </button>
      {confirm && mine && (
        <Unsave
          s={mine}
          label={`${routeOf(mine)}, ${kindOf(mine)}, ${what}`}
          onCancel={() => setConfirm(false)}
          onRemove={(keep) => {
            setConfirm(false);
            act(() => unsave(mine, keep)).then((ok) => ok && onSaved());
          }}
        />
      )}
    </>
  );
}

function History({ s }: { s: Saved }) {
  if (!s.checks.length) return null;
  const rows = [...s.checks].reverse();
  return (
    <details className="history">
      <summary>
        Price history · {s.checks.length} check
        {s.checks.length === 1 ? '' : 's'}
      </summary>
      <table>
        <thead>
          <tr>
            <th scope="col">Checked</th>
            <th scope="col">Fare</th>
            <th scope="col">Change</th>
            <th scope="col">Source</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c, i) => {
            const prev = rows[i + 1];
            const diff =
              c.price !== null && prev?.price != null
                ? c.price - prev.price
                : null;
            return (
              <tr key={c.at + i}>
                <td>{when(c.at)}</td>
                <td>
                  {c.price === null
                    ? 'Not in results'
                    : money(c.price, c.currency)}
                </td>
                <td>
                  {diff === null
                    ? '–'
                    : diff === 0
                      ? 'Same'
                      : `${diff < 0 ? '↓' : '↑'} ${money(Math.abs(diff), c.currency)}`}
                </td>
                <td>{c.sample ? 'Sample data' : 'Google Flights'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

// Baggage and sellers of a saved flight: kept from when they were loaded, or loaded on demand.
function BagsAndBooking({
  s,
  live,
  onReload,
}: {
  s: Saved;
  live: boolean;
  onReload: () => void;
}) {
  const { busy, error, setError, run } = useTask();
  const airlines = [
    ...new Set([...s.out.legs, ...(s.ret?.legs ?? [])].map((l) => l.airline)),
  ].filter((a): a is string => !!a);
  const rules = airlines.map((a) => (
    <button
      key={a}
      className="ghost self-start"
      aria-label={`${a} baggage rules, opens a web search in your browser`}
      onClick={() =>
        window.triphunter
          .bagRules(a)
          .catch(() => setError('Could not open the browser.'))
      }
    >
      {a} baggage rules ↗
    </button>
  ));
  const n = searchesPerCheck(s) + 1;
  const load = (again: boolean) => (
    <button
      className={again ? 'link self-start' : 'primary self-start'}
      disabled={!!busy}
      onClick={async () => {
        if (
          (await run('load', () => window.triphunter.savedBooking(s.id))) !==
          undefined
        )
          onReload();
      }}
    >
      {busy ? 'Loading…' : again ? 'Load again' : 'Load baggage and booking'}
      {live ? ` · uses ${checksText(n)}` : ''}
    </button>
  );
  if (s.kind === 'outbound' || !s.booking)
    return (
      <section className="box" aria-label="Baggage and where to book">
        <strong>Baggage and where to book</strong>
        <p className="muted small">
          {s.kind === 'outbound'
            ? 'Unavailable until a return is picked. Google gives baggage and sellers only for a full round trip.'
            : `Not loaded for this flight yet. Loading finds it again (${checksText(n - 1)}, which also refreshes its fare), then gets its options (1 search).`}
        </p>
        <ErrorLine text={error} />
        {s.kind !== 'outbound' && load(false)}
        {rules}
      </section>
    );
  const b = s.booking;
  return (
    <>
      <section className="box" aria-label="Baggage">
        <strong>Baggage</strong>
        <Bags booking={b.data} live={live} />
        <p className="muted small">
          Weight and size limits: not given by Google Flights. They depend on
          the airline and fare.
        </p>
        {rules}
      </section>
      <section className="box" aria-label="Where to book">
        <strong>Where to book</strong>
        {b.data.options.length ? (
          <Sellers
            booking={b.data}
            currency={b.currency}
            onBook={(i, part) =>
              window.triphunter
                .bookSaved(s.id, i, part)
                .catch(() => setError('Could not open this booking link.'))
            }
          />
        ) : (
          <p className="muted small">Unavailable for this flight.</p>
        )}
        <ErrorLine text={error} />
        <p className="muted small">
          Loaded {when(b.at)}. Fares, seats and links can change; if Book fails,
          load again.
        </p>
        {load(true)}
      </section>
    </>
  );
}

// A saved outbound's return: picking one makes the card the round trip.
function PickReturn({
  s,
  live,
  onPaired,
}: {
  s: Saved;
  live: boolean;
  onPaired: () => void;
}) {
  const [back, setBack] = useState<SearchResult | null>(null);
  const [preview, setPreview] = useState<Itinerary | null>(null);
  const { busy, error, run } = useTask();
  const cheapest = Math.min(
    ...(back?.itineraries ?? []).map((r) => r.price ?? Infinity),
  );
  const close = () => {
    setBack(null);
    setPreview(null);
  };
  return (
    <section className="box" aria-label="Return">
      <strong>Return · {day(s.form.back)}</strong>
      <p>Not chosen yet</p>
      <p className="muted small">
        The fare shown is Google's round-trip fare with whichever return was
        cheapest at the last check. It can be a different return each time.
      </p>
      <ErrorLine text={error} />
      <button
        className="primary self-start"
        disabled={!!busy}
        onClick={async () => {
          const r = await run('returns', () =>
            window.triphunter.savedReturns(s.id),
          );
          if (r) setBack(r);
        }}
      >
        {busy === 'returns' ? 'Loading returns…' : 'Pick a return'}
        {live ? ' · uses 2 searches' : ''}
      </button>
      {back && !preview && (
        <Dialog open onOpenChange={(o) => !o && close()}>
          <DialogContent className="max-h-[calc(100vh-4rem)] overflow-y-auto sm:max-w-[560px]">
            <DialogHeader>
              <DialogTitle>Pick a return · {day(s.form.back)}</DialogTitle>
              <DialogDescription>
                Returns with your {airlinesOf(s.out)} outbound. Fares are the
                round-trip total. Picking one turns this saved flight into that
                round trip; each check then uses 2 searches.
              </DialogDescription>
            </DialogHeader>
            {back.itineraries.length ? (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {back.itineraries.map((r) => (
                  <li key={r.id}>
                    <button
                      className="flex w-full items-center justify-between gap-3 rounded-md border bg-card px-3 py-2.5 text-left"
                      onClick={() => setPreview(r)}
                    >
                      <FlightLine it={r} />
                      <strong>{money(r.price, back.currency)}</strong>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">
                {back.note ?? 'No return flights found for this outbound.'}
              </p>
            )}
            <DialogFooter className="bg-card">
              <button className="ghost" onClick={close}>
                Cancel
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {back && preview && (
        <ReturnPreview
          key={preview.id}
          r={preview}
          out={s.out}
          cheapest={preview.price === cheapest}
          form={s.form}
          currency={back.currency}
          live={!back.sample}
          onSpent={() => {}}
          onClose={() => setPreview(null)}
          onPick={async () => {
            const ok = await run('pair', () =>
              window.triphunter.pairSaved(s.id, preview),
            );
            close();
            if (ok) onPaired();
          }}
        />
      )}
    </section>
  );
}

function SavedCard({
  s,
  live,
  monitor,
  open,
  onToggle,
  onOpen,
  onReload,
}: {
  s: Saved;
  live: boolean;
  monitor: boolean;
  open: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onReload: () => void;
}) {
  const { busy, error, run } = useTask();
  const [confirm, setConfirm] = useState(false);
  const [paired, setPaired] = useState(false); // just turned into a pair: offers Undo
  const ref = useRef<HTMLLIElement>(null);
  // Opened on arrival (View in Saved): bring it into view.
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const c = lastCheck(s);
  const cur = c?.currency ?? s.form.currency; // the fare's currency: sample fares are USD
  const past = expired(s, today());
  const under =
    c &&
    !c.sample &&
    c.price !== null &&
    s.budget !== null &&
    c.price <= s.budget;
  const act = async (name: string, task: () => Promise<unknown>) => {
    const ok = (await run(name, task)) !== undefined;
    if (ok) onReload();
    return ok;
  };
  const flights = [...s.out.legs, ...(s.ret?.legs ?? [])]
    .map((l) => l.flightNumber)
    .join(' · ');
  const body = `b-${s.id}`;

  return (
    <li ref={ref} className={`box gap-0 p-0${open ? ' border-(--teal)' : ''}`}>
      {paired && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-t-lg bg-accent px-5 py-2 text-sm"
        >
          Return added. This is now a round trip; each check uses 2 searches
          instead of 1.
          <button
            className="link"
            disabled={!!busy}
            onClick={async () => {
              if (
                await act('unpair', () =>
                  window.triphunter.unpairSaved(s.id).then(() => true),
                )
              )
                setPaired(false);
            }}
          >
            Undo
          </button>
        </div>
      )}
      <div className="flex items-center gap-2 pr-4">
        <button
          className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_20px] items-center gap-4 bg-transparent px-5 py-3.5 text-left"
          aria-expanded={open}
          aria-controls={body}
          onClick={onToggle}
        >
          <span className="flex flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px]">{routeOf(s)}</h2>
              {s.kind === 'outbound' && (
                <Badge variant="secondary">Outbound only</Badge>
              )}
              {past && <Badge variant="secondary">Departure date passed</Badge>}
              {under && <Badge>At or under budget</Badge>}
              {c?.sample && (
                <Badge className="bg-(--amber-bg) text-(--amber-ink)">
                  Sample data
                </Badge>
              )}
            </span>
            <span className="muted small">
              {kindOf(s)} · {airlinesOf(s.out)} {flights}
            </span>
          </span>
          <span className="flex flex-col items-end gap-0.5 text-right">
            <span className="price">
              {c
                ? c.price === null
                  ? 'Not in results'
                  : money(c.price, c.currency)
                : '–'}
            </span>
            <span className="muted small">
              {s.kind === 'outbound' ? 'round trip, cheapest return · ' : ''}
              {!c
                ? 'Not checked yet'
                : c.price === null
                  ? `not in the results checked ${when(c.at)}`
                  : s.checks.length === 1
                    ? `saved ${when(c.at)}`
                    : `checked ${when(c.at)}`}
            </span>
          </span>
          {open ? (
            <ChevronUp size={18} aria-hidden="true" />
          ) : (
            <ChevronDown size={18} aria-hidden="true" />
          )}
        </button>
        {/* Outside the toggle, so these never open the card. */}
        <AlertBell
          mine={s}
          name={`${routeOf(s)}, ${airlinesOf(s.out)} ${flights}`}
          kind={s.kind}
          cur={cur}
          adults={s.form.adults ?? 1}
          onDone={onReload}
        />
        <button
          className="icon grid place-items-center text-destructive"
          aria-label={`Remove ${routeOf(s)}, ${airlinesOf(s.out)} ${flights}, from Saved`}
          title="Remove from Saved"
          disabled={!!busy}
          onClick={() => setConfirm(true)}
        >
          <Trash2 size={18} aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div id={body} className="flex flex-col gap-3 border-t px-5 py-4">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] items-start gap-3">
            <Journey
              it={s.out}
              title={
                s.form.back ? `Outbound · ${day(s.form.date)}` : 'Itinerary'
              }
            />
            {s.ret ? (
              <Journey it={s.ret} title={`Return · ${day(s.form.back)}`} />
            ) : s.kind === 'outbound' ? (
              <PickReturn
                s={s}
                live={live}
                onPaired={() => {
                  setPaired(true);
                  onReload();
                }}
              />
            ) : null}
            {s.form.back ? (
              <div className="flex flex-col gap-3">
                <BagsAndBooking s={s} live={live} onReload={onReload} />
              </div>
            ) : (
              <BagsAndBooking s={s} live={live} onReload={onReload} />
            )}
          </div>

          <p className="m-0">
            {!s.watch
              ? 'No price alert. Use the bell to set one.'
              : s.budget === null
                ? 'Price alert on, no budget set.'
                : `Price alert at or below ${money(s.budget, cur)}.`}
          </p>
          {s.watch && !past && !(monitor && live) && (
            <p className="muted small">
              {live
                ? 'Background checks are off. Turn them on in Settings.'
                : 'Background checks need a SerpApi key in Settings. Sample data is never monitored.'}
            </p>
          )}
          {s.error && <p className="error">Last check failed: {s.error}</p>}
          <ErrorLine text={error} />

          <div className="flex flex-wrap items-center gap-2">
            <button
              className="primary"
              disabled={past || !!busy}
              onClick={() => act('check', () => window.triphunter.check(s.id))}
            >
              {busy === 'check' ? 'Refreshing…' : 'Refresh price'}
            </button>
            <button className="ghost" disabled={past} onClick={onOpen}>
              Search this route
            </button>
            <button className="ghost" onClick={() => setConfirm(true)}>
              Remove
            </button>
            {live && !past && (
              <span className="muted small">
                Refresh uses {checksText(searchesPerCheck(s))}, Search uses 1
              </span>
            )}
          </div>
          <History s={s} />
        </div>
      )}
      {confirm && (
        <Unsave
          s={s}
          label={`${routeOf(s)}, ${kindOf(s)}`}
          onCancel={() => setConfirm(false)}
          onRemove={(keep) => {
            setConfirm(false);
            act('delete', () => unsave(s, keep));
          }}
        />
      )}
    </li>
  );
}

export function SavedView({
  saved,
  live,
  focus,
  onOpen,
  onReload,
  onSearch,
}: {
  saved: Saved[] | null;
  live: boolean;
  focus: string | null; // a flight to show opened, e.g. from the Saved toast
  onOpen: (form: SearchForm) => void;
  onReload: () => void;
  onSearch: () => void;
}) {
  const [monitor, setMonitor] = useState(false);
  // Each card stays open until its own toggle is clicked again.
  const [open, setOpen] = useState(() => new Set(focus ? [focus] : []));
  useEffect(() => {
    window.triphunter
      .monitor()
      .then((m) => setMonitor(m.settings.monitor))
      .catch(() => {});
  }, [saved]);
  return (
    <Page
      title="Saved flights"
      wide
      sub="Flights you bookmarked, so you don't have to search again. Each shows the fare from its last check; open one for its timeline, baggage and where to book. Prices can change before checkout."
    >
      {saved === null ? (
        <p className="muted" role="status">
          Loading saved flights…
        </p>
      ) : !saved.some((s) => s.bookmarked) ? (
        <div className="box items-start">
          <strong>No saved flights yet</strong>
          <p className="muted small">
            Search for flights, then press the bookmark on a flight to keep it
            here.
          </p>
          <button className="primary" onClick={onSearch}>
            Go to Search
          </button>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {saved
            .filter((s) => s.bookmarked)
            .map((s) => (
              <SavedCard
                key={s.id}
                s={s}
                live={live}
                monitor={monitor}
                open={open.has(s.id)}
                onToggle={() =>
                  setOpen((o) => {
                    const n = new Set(o);
                    if (!n.delete(s.id)) n.add(s.id);
                    return n;
                  })
                }
                onOpen={() => onOpen(s.form)}
                onReload={onReload}
              />
            ))}
        </ul>
      )}
    </Page>
  );
}
