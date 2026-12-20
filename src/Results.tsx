import {
  arriveOf,
  dayOffset,
  departOf,
  formatMinutes,
  fromOf,
  to12h,
  toOf,
} from './flights';
import type { Itinerary } from './flights';
import { cn } from '@/lib/utils';

// shortcut: a module setting the App flips from Settings (it re-renders after); a context if more formats appear.
let clock12 = false;
export const setClock12 = (on: boolean) => void (clock12 = on);
export const time = (s: string | null) =>
  s ? (clock12 ? to12h(s.slice(11)) : s.slice(11)) : '--:--';
export const day = (s: string | null) =>
  s
    ? new Date(`${s.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : 'date unavailable';
export const money = (n: number | null, currency: string | null) =>
  n === null
    ? 'Price unavailable'
    : new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency ?? 'USD',
        maximumFractionDigits: 0,
      }).format(n);
// IPC errors arrive as "Error invoking remote method '…': Error: <message>".
export const errText = (e: unknown) =>
  String((e as Error).message).replace(/^.*Error: /, '');
export const airlinesOf = (it: Itinerary) =>
  [...new Set(it.legs.map((l) => l.airline ?? 'Airline unavailable'))].join(
    ', ',
  );
export function stopsOf(it: Itinerary) {
  const n = it.layovers.length;
  if (n === 0) return 'Nonstop';
  const where = it.layovers
    .map((l) => `${l.airport ?? '?'} ${formatMinutes(l.minutes)}`)
    .join(', ');
  return `${n} stop${n > 1 ? 's' : ''} (${where})`;
}

// Segments grow with their duration but never get narrower than their label, so labels stay readable.
export function Timeline({ it }: { it: Itinerary }) {
  const parts: {
    key: string;
    minutes: number | null;
    label: string;
    lay: boolean;
  }[] = [];
  it.legs.forEach((l, i) => {
    parts.push({
      key: `f${i}`,
      minutes: l.minutes,
      label: l.flightNumber ?? '',
      lay: false,
    });
    const lay = it.layovers[i];
    if (lay)
      parts.push({
        key: `l${i}`,
        minutes: lay.minutes,
        label: `${lay.airport ?? '?'} ${formatMinutes(lay.minutes)}`,
        lay: true,
      });
  });
  if (parts.some((p) => p.minutes === null)) return null;
  // shortcut: many stops in a narrow column can still overflow and get clipped; wrap or abbreviate if 3+ stops show up.
  return (
    <span aria-hidden="true" className="flex h-5 gap-0.5 overflow-hidden">
      {parts.map((p) => (
        <span
          key={p.key}
          style={{ flexGrow: p.minutes! }}
          className={cn(
            'flex min-w-max items-center rounded-[3px] px-[5px] text-[11px] font-semibold whitespace-nowrap',
            p.lay
              ? 'bg-(--lay) text-[var(--amber-ink)]'
              : 'bg-primary text-primary-foreground',
          )}
        >
          {p.label}
        </span>
      ))}
    </span>
  );
}

type CardProps = {
  it: Itinerary;
  ret?: Itinerary | null; // a picked return flight: the card shows the round-trip pair
  kinds?: string[]; // leg labels for round trips, e.g. ['Outbound', 'Return']
  from?: boolean; // the price is the cheapest total with this outbound, not a final one
  pending?: [string, string] | null; // the return slot while no return is picked
  dim?: boolean; // another card's return flights are being chosen
  currency: string | null;
  tag: string | null;
  trip: string;
  selected: boolean; // highlighted by a click
  open?: boolean; // its details are in the side panel
  action: string; // what clicking the card does
  onSelect: () => void;
  save?: React.ReactNode; // the bookmark, just left of the actions
  actions: React.ReactNode;
  children?: React.ReactNode;
};

export function ResultCard({
  it,
  ret = null,
  kinds,
  from,
  pending,
  dim,
  currency,
  tag,
  trip,
  selected,
  open,
  action,
  onSelect,
  save,
  actions,
  children,
}: CardProps) {
  const flights = ret ? [it, ret] : [it];
  const price = (ret ?? it).price; // return prices are round-trip totals
  const summary = `${from ? 'from ' : ''}${money(price, currency)}, ${flights.map((x) => `${airlinesOf(x)}, ${formatMinutes(x.minutes)}, ${stopsOf(x)}`).join('; return ')}`;
  return (
    <li
      className={cn('card', dim && 'opacity-60')}
      data-selected={selected}
      data-pair={!!ret}
    >
      <button
        className="hit"
        aria-pressed={selected}
        aria-label={`${action}: ${summary}`}
        onClick={onSelect}
      >
        <span className="h-price">
          {from && <span className="from">from</span>}
          <span className="price">{money(price, currency)}</span>
          <span className="muted small">{trip} · economy</span>
          {tag && (
            <span className={tag === 'Lowest price shown' ? 'tag low' : 'tag'}>
              {tag}
            </span>
          )}
        </span>
        <span className="h-times">
          {flights.map((x, i) => {
            const plus = dayOffset(departOf(x), arriveOf(x));
            return (
              <span key={i} className="h-leg">
                {kinds && (
                  <span className="lbl">
                    {kinds[i]} · {day(departOf(x))}
                  </span>
                )}
                <span className="times">
                  <span>
                    <strong>{time(departOf(x))}</strong> {fromOf(x)}
                  </span>
                  <span>
                    <strong>{time(arriveOf(x))}</strong>
                    {plus ? <sup> +{plus}</sup> : null} {toOf(x)}
                  </span>
                </span>
                <Timeline it={x} />
                <span className="small">
                  <strong>{formatMinutes(x.minutes)}</strong> · {stopsOf(x)}
                </span>
              </span>
            );
          })}
          {pending && (
            <span className="h-leg">
              <span className="slot">
                <span className="lbl">{pending[0]}</span>
                <span>{pending[1]}</span>
              </span>
            </span>
          )}
        </span>
        <span className="h-air">
          <span className="airline">
            {[...new Set(flights.map(airlinesOf))].join(', ')}
          </span>
          {flights.map((x, i) => (
            <span key={i} className="muted small">
              {x.legs.map((l) => l.flightNumber ?? '?').join(' · ')}
            </span>
          ))}
          <span className="muted small">Baggage unavailable until loaded</span>
        </span>
      </button>
      {save}
      <div className="act">
        {actions}
        {open && <span className="sel-note">Details open →</span>}
      </div>
      {children}
    </li>
  );
}
