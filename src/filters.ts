// Result filters for the flight list. Type-only imports, so tests run it directly.
import type { Itinerary } from './flights';

export type Range = [number, number];
export type Filters = {
  stops: number[]; // 0, 1, 2 (= 2 or more); empty = any
  price: Range | null; // null = the full range, so not filtering
  airlines: string[]; // empty = any
  depart: Range | null; // minutes after local midnight
  arrive: Range | null;
  maxMinutes: number | null;
  layovers: string[]; // allowed connecting airports; empty = any
  layoverLen: Range | null; // every layover must fit
  noOvernight: boolean;
};
export const noFilters: Filters = {
  stops: [],
  price: null,
  airlines: [],
  depart: null,
  arrive: null,
  maxMinutes: null,
  layovers: [],
  layoverLen: null,
  noOvernight: false,
};

export const stopCount = (it: Itinerary) => Math.min(it.layovers.length, 2);
// "YYYY-MM-DD HH:MM" → minutes after midnight
export const clock = (s: string | null) =>
  s ? Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16)) : null;
const airlines = (it: Itinerary) => [
  ...new Set(it.legs.map((l) => l.airline).filter((a): a is string => !!a)),
];
const hubs = (it: Itinerary) => [
  ...new Set(it.layovers.map((l) => l.airport).filter((a): a is string => !!a)),
];
// A narrowed range drops flights whose value is unavailable.
const within = (v: number | null, r: Range | null) =>
  r === null || (v !== null && v >= r[0] && v <= r[1]);

export function matches(it: Itinerary, f: Filters): boolean {
  return (
    (!f.stops.length || f.stops.includes(stopCount(it))) &&
    within(it.price, f.price) &&
    (!f.airlines.length || airlines(it).some((a) => f.airlines.includes(a))) &&
    within(clock(it.legs[0].depart), f.depart) &&
    within(clock(it.legs[it.legs.length - 1].arrive), f.arrive) &&
    (f.maxMinutes === null ||
      (it.minutes !== null && it.minutes <= f.maxMinutes)) &&
    // Nonstop flights have no layover, so they pass the layover filters.
    (!f.layovers.length ||
      it.layovers.every((l) => f.layovers.includes(l.airport ?? ''))) &&
    it.layovers.every((l) => within(l.minutes, f.layoverLen)) &&
    (!f.noOvernight || !it.layovers.some((l) => l.overnight))
  );
}

export const activeCount = (f: Filters) =>
  (Object.keys(noFilters) as (keyof Filters)[]).filter(
    (k) => JSON.stringify(f[k]) !== JSON.stringify(noFilters[k]),
  ).length;

const nums = (xs: (number | null)[]) =>
  xs.filter((x): x is number => x !== null);
const bounds = (xs: number[]): Range | null =>
  xs.length ? [Math.min(...xs), Math.max(...xs)] : null;
const tally = (xs: string[]) =>
  [
    ...xs.reduce(
      (m, x) => m.set(x, (m.get(x) ?? 0) + 1),
      new Map<string, number>(),
    ),
  ].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

// What the loaded flights offer: counts for checkboxes and the ends of each slider.
export function facets(its: Itinerary[]) {
  return {
    stops: [0, 1, 2].map((n) => {
      const m = its.filter((it) => stopCount(it) === n);
      return {
        n,
        count: m.length,
        from: bounds(nums(m.map((it) => it.price)))?.[0] ?? null,
      };
    }),
    price: bounds(nums(its.map((it) => it.price))),
    minutes: bounds(nums(its.map((it) => it.minutes))),
    layoverLen: bounds(
      nums(its.flatMap((it) => it.layovers.map((l) => l.minutes))),
    ),
    airlines: tally(its.flatMap(airlines)),
    layovers: tally(its.flatMap(hubs)),
  };
}
export type Facets = ReturnType<typeof facets>;
