import { useEffect, useRef, useState } from 'react';
import { departOf, formatMinutes } from './flights';
import type {
  Booking,
  Itinerary,
  SearchForm,
  Ticket,
  TicketPart,
} from './flights';
import { airlinesOf, day, errText, money, time } from './Results';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type BookingState = Booking | null | 'idle' | 'loading';

// Live loads cost a search, so they wait for a click; callers remount per flight.
function useBooking(
  form: SearchForm,
  token: string | null,
  live: boolean,
  onSpent: () => void,
  initial: Booking | null = null,
) {
  const [booking, setBooking] = useState<BookingState>(
    initial ?? (token ? (live ? 'idle' : 'loading') : null),
  );
  const [error, setError] = useState<string | null>(null);
  function load() {
    setBooking('loading');
    setError(null);
    window.triphunter
      .booking(form, token!)
      .then(setBooking)
      .catch((e) => {
        setBooking('idle');
        setError(errText(e));
      })
      .finally(onSpent);
  }
  // Sample mode loads once per mounted flight.
  useEffect(() => void (booking === 'loading' && load()), []);
  return { booking, error, setError, load };
}

const isLoaded = (b: BookingState): b is Booking =>
  typeof b === 'object' && b !== null;
const missingOf = (b: BookingState, live: boolean) =>
  isLoaded(b)
    ? 'Unavailable for this flight.'
    : b === 'loading'
      ? 'Loading…'
      : live
        ? 'Unavailable for this flight.'
        : 'Unavailable. Booking options for this flight are not in the sample data.';

function Bags({ booking, live }: { booking: BookingState; live: boolean }) {
  return isLoaded(booking) &&
    BAG_LABELS.some(([k]) => booking.baggage[k].length) ? (
    BAG_LABELS.map(
      ([k, label]) =>
        booking.baggage[k].length > 0 && (
          <div key={k}>
            {label && <span className="muted small">{label}</span>}
            <ul className="bags">
              {booking.baggage[k].map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        ),
    )
  ) : (
    <p className="muted small">{missingOf(booking, live)}</p>
  );
}

function Journey({ it, title }: { it: Itinerary; title: string }) {
  const stops = it.layovers.length
    ? `${it.layovers.length} stop${it.layovers.length > 1 ? 's' : ''} via ${it.layovers.map((l) => l.airport ?? '?').join(', ')}`
    : 'Nonstop';
  return (
    <section className="box" aria-label={title}>
      <div className="box-head">
        <strong>
          {title} · {formatMinutes(it.minutes)}
        </strong>
        <span>{stops}</span>
      </div>
      {it.legs.map((l, i) => (
        <div key={i}>
          <div className="leg">
            <strong>{time(l.depart)}</strong>
            <span className="dot" aria-hidden="true" />
            <span>
              {l.from ?? 'Airport unavailable'}{' '}
              <span className="muted small">· {day(l.depart)}</span>
            </span>
            <span />
            <span className="line" aria-hidden="true" />
            <span className="muted small">
              {l.flightNumber ?? 'Flight number unavailable'} ·{' '}
              {formatMinutes(l.minutes)} in the air ·{' '}
              {l.airline ?? 'Airline unavailable'}
            </span>
            <strong>{time(l.arrive)}</strong>
            <span className="dot full" aria-hidden="true" />
            <span>
              {l.to ?? 'Airport unavailable'}{' '}
              <span className="muted small">· {day(l.arrive)}</span>
            </span>
          </div>
          {it.layovers[i] && (
            <div className="layover">
              Layover in {it.layovers[i].airport ?? 'unknown airport'} ·{' '}
              {formatMinutes(it.layovers[i].minutes)}
              {it.layovers[i].overnight ? ' · overnight' : ''}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

function TicketRow({
  t,
  label,
  currency,
  onBook,
}: {
  t: Ticket;
  label: string | null;
  currency: string | null;
  onBook: () => void;
}) {
  const seller = t.seller ?? 'Seller unavailable';
  return (
    <div className="seller">
      <span>
        {label ? `${label}: ${seller}` : seller}
        {t.airline && <span className="tag"> Airline</span>}
        <span className="muted small">
          {t.baggage.length ? t.baggage.join(' · ') : 'Baggage unavailable'}
        </span>
      </span>
      <strong>{money(t.price, currency)}</strong>
      <button
        className="ghost"
        disabled={!t.request}
        aria-label={`Book ${label ? `${label.toLowerCase()} ticket ` : ''}with ${t.seller ?? 'this seller'} in your browser`}
        onClick={onBook}
      >
        Book
      </button>
    </div>
  );
}

const BAG_LABELS: [TicketPart, string | null][] = [
  ['together', null],
  ['departing', 'Outbound'],
  ['returning', 'Return'],
];

// A return flight shown on its own, before it's picked: its total and baggage, no booking yet.
export function ReturnPreview({
  r,
  out,
  cheapest,
  form,
  currency,
  live,
  onSpent,
  onPick,
  onClose,
}: {
  r: Itinerary;
  out: Itinerary;
  cheapest: boolean;
  form: SearchForm;
  currency: string | null;
  live: boolean;
  onSpent: () => void;
  onPick: (booking: Booking | null) => void;
  onClose: () => void;
}) {
  const { booking, error, load } = useBooking(
    form,
    r.bookingToken,
    live,
    onSpent,
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100vh-4rem)] overflow-y-auto bg-[#f7faf9] sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Return flight preview · {day(departOf(r))}</DialogTitle>
          <div className="price big">{money(r.price, currency)}</div>
          <DialogDescription>
            total for both flights with your {airlinesOf(out)} outbound
            {cheapest ? ' · cheapest return' : ''} · economy · 1 adult
          </DialogDescription>
        </DialogHeader>
        <Journey it={r} title="Return" />
        <section className="box" aria-label="Baggage">
          <strong>
            Baggage <span className="muted small">for this round trip</span>
          </strong>
          {booking === 'idle' ? (
            <>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button className="ghost self-start" onClick={load}>
                Load baggage · uses 1 search
              </button>
            </>
          ) : (
            <Bags booking={booking} live={live} />
          )}
          <p className="muted small">
            Weight and size limits are not given by Google Flights. They depend
            on the airline and fare.
          </p>
        </section>
        <p className="muted small">
          Where to book shows after you pick this return.
        </p>
        <DialogFooter className="bg-white sm:justify-start">
          <button
            className="primary"
            onClick={() => onPick(isLoaded(booking) ? booking : null)}
          >
            Pick this return
          </button>
          <button className="ghost" onClick={onClose}>
            Close
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Details({
  it,
  outbound,
  initial,
  form,
  currency,
  live,
  onSpent,
  onClose,
}: {
  it: Itinerary;
  outbound: Itinerary | null; // set when `it` is a return flight; null with form.back = an outbound alone
  initial: Booking | null; // options already loaded in the return preview
  form: SearchForm;
  currency: string | null;
  live: boolean;
  onSpent: () => void;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // A round-trip outbound alone has no booking options until a return is picked.
  const partial = !!form.back && !outbound;
  const token = partial ? null : it.bookingToken;
  const { booking, error, setError, load } = useBooking(
    form,
    token,
    live,
    onSpent,
    initial,
  );
  const airlines = [
    ...new Set(
      [outbound, it].flatMap((x) => x?.legs.map((l) => l.airline) ?? []),
    ),
  ].filter((a): a is string => !!a);

  async function book(index: number, part: TicketPart) {
    setError(null);
    try {
      await window.triphunter.book(token!, index, part);
    } catch {
      setError('Could not open this booking link.');
    }
  }
  // Only the overlay (narrow window) takes focus; the docked pane leaves it in the list.
  useEffect(() => {
    if (matchMedia('(max-width: 1180px)').matches) closeRef.current?.focus();
  }, [it.id]);
  useEffect(() => {
    // Esc over the return preview closes only the preview.
    const onKey = (e: KeyboardEvent) =>
      e.key === 'Escape' &&
      !document.querySelector('[role="dialog"]') &&
      onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const cost = live ? ' · uses 1 search' : '';
  const errorLine = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );

  return (
    <>
      <button
        className="shade"
        aria-label="Close flight details"
        onClick={onClose}
      />
      <aside className="pane" aria-label="Flight details">
        <div className="pane-head">
          <div>
            <div className="price big">
              {partial && 'from '}
              {money(it.price, currency)}
            </div>
            <div className="airline">
              {airlinesOf(it)}{' '}
              <span className="muted">
                {it.legs.map((l) => l.flightNumber ?? '?').join(' · ')}
              </span>
            </div>
            <div className="muted small">
              {form.back ? 'round trip' : 'one way'} · economy · 1 adult
            </div>
          </div>
          <button
            ref={closeRef}
            className="icon"
            aria-label="Close flight details"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="pane-body scroll">
          {outbound && <Journey it={outbound} title="Outbound" />}
          <Journey
            it={it}
            title={outbound ? 'Return' : partial ? 'Outbound' : 'Itinerary'}
          />
          {partial ? (
            <section className="box" aria-label="Baggage and booking options">
              <strong>Baggage and where to book</strong>
              <p className="muted small">
                Available after you pick a return flight for this outbound.
              </p>
            </section>
          ) : booking === 'idle' ? (
            <section className="box" aria-label="Booking options">
              <strong>Baggage and where to book</strong>
              <p className="muted small">
                Not loaded yet. Repeating a load within an hour is free.
              </p>
              {errorLine}
              <button className="primary" onClick={load}>
                Load booking options{cost}
              </button>
            </section>
          ) : (
            <>
              <section className="box" aria-label="Baggage">
                <strong>Baggage</strong>
                <Bags booking={booking} live={live} />
                <p className="muted small">
                  Weight and size limits: not given by Google Flights. They
                  depend on the airline and fare, so check before you book.
                </p>
                {airlines.map((a) => (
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
                ))}
              </section>
              <section className="box" aria-label="Booking options">
                <strong>Where to book</strong>
                {isLoaded(booking) && booking.options.length ? (
                  <>
                    <ul className="sellers">
                      {booking.options.map((o, i) =>
                        o.departing || o.returning ? (
                          <li key={i}>
                            <span className="muted small">
                              2 separate tickets
                              {o.together?.price != null &&
                                ` · ${money(o.together.price, currency)} total`}
                            </span>
                            {o.departing && (
                              <TicketRow
                                t={o.departing}
                                label="Outbound"
                                currency={currency}
                                onBook={() => book(i, 'departing')}
                              />
                            )}
                            {o.returning && (
                              <TicketRow
                                t={o.returning}
                                label="Return"
                                currency={currency}
                                onBook={() => book(i, 'returning')}
                              />
                            )}
                          </li>
                        ) : (
                          o.together && (
                            <li key={i}>
                              <TicketRow
                                t={o.together}
                                label={null}
                                currency={currency}
                                onBook={() => book(i, 'together')}
                              />
                            </li>
                          )
                        ),
                      )}
                    </ul>
                    {errorLine}
                    <p className="muted small">
                      Opens in your browser through Google Flights. Prices and
                      seats can change before checkout.
                    </p>
                  </>
                ) : (
                  <p className="muted small">{missingOf(booking, live)}</p>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
