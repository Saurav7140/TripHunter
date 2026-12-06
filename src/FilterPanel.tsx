import { useEffect, useRef, useState } from 'react';
import data from './airports.json';
import type { Airport } from './airports';
import { formatMinutes } from './flights';
import { noFilters } from './filters';
import type { Facets, Filters, Range } from './filters';
import { money } from './Results';
import { Slider } from '@/components/ui/slider';

const DAY: Range = [0, 1440];
const PARTS: [string, number, number][] = [
  ['Morning', 300, 720],
  ['Afternoon', 720, 1080],
  ['Evening', 1080, 1440],
  ['Night', 0, 300],
];
const STOPS = ['Nonstop', '1 stop', '2+ stops'];
const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const cityOf = (code: string) =>
  (data as Airport[]).find((a) => a[0] === code)?.[2] ?? null;
const toggle = <T,>(xs: T[], x: T) =>
  xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];
const same = (a: Range, b: Range) => a[0] === b[0] && a[1] === b[1];
const span = (r: Range | null): r is Range => !!r && r[0] < r[1];

// The chips above the results: one per active filter, each with what removing it resets.
export function filterChips(f: Filters, currency: string | null) {
  const chips: { label: string; clear: Partial<Filters> }[] = [];
  const add = (on: boolean, label: string, clear: Partial<Filters>) =>
    on && chips.push({ label, clear });
  add(
    !!f.stops.length,
    [...f.stops]
      .sort()
      .map((n) => STOPS[n])
      .join(', '),
    { stops: [] },
  );
  add(
    !!f.price,
    f.price
      ? `${money(f.price[0], currency)}–${money(f.price[1], currency)}`
      : '',
    { price: null },
  );
  add(!!f.airlines.length, f.airlines.join(', '), { airlines: [] });
  add(
    !!f.depart,
    f.depart ? `Departs ${hhmm(f.depart[0])}–${hhmm(f.depart[1])}` : '',
    { depart: null },
  );
  add(
    !!f.arrive,
    f.arrive ? `Arrives ${hhmm(f.arrive[0])}–${hhmm(f.arrive[1])}` : '',
    { arrive: null },
  );
  add(f.maxMinutes !== null, `Up to ${formatMinutes(f.maxMinutes)}`, {
    maxMinutes: null,
  });
  add(!!f.layovers.length, `Via ${f.layovers.join(', ')}`, { layovers: [] });
  add(
    !!f.layoverLen,
    f.layoverLen
      ? `Layovers ${formatMinutes(f.layoverLen[0])}–${formatMinutes(f.layoverLen[1])}`
      : '',
    { layoverLen: null },
  );
  add(f.noOvernight, 'No overnight layovers', { noOvernight: false });
  return chips;
}

function Check({
  label,
  note,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  note: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <label className="ck">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      {label}
      <span className="muted small">{note}</span>
    </label>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="fsec" aria-label={title}>
      <h3 className="eyebrow">{title}</h3>
      {children}
    </section>
  );
}

// A slider over `full`; values at both ends mean "not filtering", stored as null.
function RangeSlider({
  name,
  full,
  value,
  step,
  show,
  onChange,
}: {
  name: string;
  full: Range;
  value: Range | null;
  step: number;
  show: (n: number) => string;
  onChange: (r: Range | null) => void;
}) {
  const v = value ?? full;
  return (
    <>
      <div className="frow">
        <span>{name}</span>
        <span>
          {show(v[0])} – {show(v[1])}
        </span>
      </div>
      <Slider
        min={full[0]}
        max={full[1]}
        step={step}
        minStepsBetweenThumbs={1}
        value={v}
        labels={[`${name} from`, `${name} to`]}
        onValueChange={([a, b]) => onChange(same([a, b], full) ? null : [a, b])}
      />
    </>
  );
}

// Morning / Afternoon / Evening / Night shortcuts that set a time slider; pressing the active one clears it.
function TimeOfDay({
  name,
  value,
  onChange,
}: {
  name: string;
  value: Range | null;
  onChange: (r: Range | null) => void;
}) {
  return (
    <div className="parts" role="group" aria-label={`${name} time of day`}>
      {PARTS.map(([part, a, b]) => {
        const on = !!value && same(value, [a, b]);
        return (
          <button
            key={part}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? null : [a, b])}
          >
            {part}
          </button>
        );
      })}
    </div>
  );
}

export function FilterPanel({
  filters: f,
  facets,
  round,
  currency,
  shown,
  total,
  onChange,
}: {
  filters: Filters;
  facets: Facets;
  round: boolean;
  currency: string | null;
  shown: number;
  total: number;
  onChange: (f: Filters) => void;
}) {
  const set = (p: Partial<Filters>) => onChange({ ...f, ...p });
  // The fade at the bottom hints there's more below; it goes once the list is scrolled to the end.
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const check = () => {
    const el = list.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  };
  useEffect(() => {
    check();
    const ro = new ResizeObserver(check);
    if (list.current) ro.observe(list.current);
    return () => ro.disconnect();
  }, [facets, round]);

  const minutes = facets.minutes;
  return (
    <>
      <div
        ref={list}
        className="filters"
        data-more={more}
        tabIndex={0}
        aria-label="Filter list"
        onScroll={check}
      >
        <Section title="Stops">
          {facets.stops.map((s) => (
            <Check
              key={s.n}
              label={STOPS[s.n]}
              note={
                s.count
                  ? `${s.count} · from ${money(s.from, currency)}`
                  : 'none found'
              }
              checked={f.stops.includes(s.n)}
              disabled={!s.count && !f.stops.includes(s.n)}
              onChange={() => set({ stops: toggle(f.stops, s.n) })}
            />
          ))}
        </Section>
        {span(facets.price) && (
          <Section title="Price">
            <RangeSlider
              name="Price"
              full={facets.price}
              value={f.price}
              step={1}
              show={(n) => money(n, currency)}
              onChange={(price) => set({ price })}
            />
          </Section>
        )}
        {facets.airlines.length > 0 && (
          <Section title="Airlines">
            {facets.airlines.map(([a, n]) => (
              <Check
                key={a}
                label={a}
                note={String(n)}
                checked={f.airlines.includes(a)}
                onChange={() => set({ airlines: toggle(f.airlines, a) })}
              />
            ))}
          </Section>
        )}
        <Section title="Departure time">
          <RangeSlider
            name="Departure"
            full={DAY}
            value={f.depart}
            step={30}
            show={hhmm}
            onChange={(depart) => set({ depart })}
          />
          <TimeOfDay
            name="Departure"
            value={f.depart}
            onChange={(depart) => set({ depart })}
          />
        </Section>
        {round && (
          <Section title="Arrival time">
            <RangeSlider
              name="Arrival"
              full={DAY}
              value={f.arrive}
              step={30}
              show={hhmm}
              onChange={(arrive) => set({ arrive })}
            />
            <TimeOfDay
              name="Arrival"
              value={f.arrive}
              onChange={(arrive) => set({ arrive })}
            />
          </Section>
        )}
        {span(minutes) && (
          <Section title="Max duration">
            <div className="frow">
              <span>Up to</span>
              <span>{formatMinutes(f.maxMinutes ?? minutes[1])}</span>
            </div>
            <Slider
              min={minutes[0]}
              max={minutes[1]}
              step={5}
              value={[f.maxMinutes ?? minutes[1]]}
              labels={['Max duration']}
              onValueChange={([m]) =>
                set({ maxMinutes: m === minutes[1] ? null : m })
              }
            />
          </Section>
        )}
        {facets.layovers.length > 0 && (
          <Section title="Layovers">
            {facets.layovers.map(([code, n]) => {
              const city = cityOf(code);
              return (
                <Check
                  key={code}
                  label={city ? `${code} · ${city}` : code}
                  note={String(n)}
                  checked={f.layovers.includes(code)}
                  onChange={() => set({ layovers: toggle(f.layovers, code) })}
                />
              );
            })}
            {span(facets.layoverLen) && (
              <RangeSlider
                name="Layover length"
                full={facets.layoverLen}
                value={f.layoverLen}
                step={5}
                show={formatMinutes}
                onChange={(layoverLen) => set({ layoverLen })}
              />
            )}
            <Check
              label="No overnight layovers"
              note=""
              checked={f.noOvernight}
              onChange={() => set({ noOvernight: !f.noOvernight })}
            />
          </Section>
        )}
      </div>
      <p className="muted small filters-foot" role="status">
        {shown} of {total} flights shown
      </p>
    </>
  );
}
