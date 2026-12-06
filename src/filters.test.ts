import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeCount, facets, matches, noFilters } from './filters.ts';
import type { Itinerary } from './flights.ts';

const leg = (airline: string, depart: string, arrive: string) => ({
  airline,
  flightNumber: null,
  from: null,
  to: null,
  depart: `2027-03-10 ${depart}`,
  arrive: `2027-03-11 ${arrive}`,
  minutes: null,
});
const it = (over: Partial<Itinerary>): Itinerary => ({
  id: 'x',
  price: 400,
  minutes: 1000,
  legs: [leg('Gulf Air', '11:55', '20:45')],
  layovers: [],
  topPick: false,
  bookingToken: null,
  departureToken: null,
  ...over,
});
const nonstop = it({
  id: 'n',
  price: 517,
  minutes: 890,
  legs: [leg('American', '20:15', '21:35')],
});
const viaBah = it({
  id: 'b',
  price: 416,
  minutes: 1340,
  layovers: [{ airport: 'BAH', minutes: 365, overnight: true }],
});
const viaAuh = it({
  id: 'a',
  price: 445,
  minutes: 1050,
  legs: [leg('Etihad', '15:00', '19:00')],
  layovers: [{ airport: 'AUH', minutes: 110, overnight: false }],
});
const all = [nonstop, viaBah, viaAuh];
const ids = (f: Partial<typeof noFilters>) =>
  all.filter((x) => matches(x, { ...noFilters, ...f })).map((x) => x.id);

test('filters flights', () => {
  assert.deepEqual(ids({}), ['n', 'b', 'a']);
  assert.deepEqual(ids({ stops: [1] }), ['b', 'a']);
  assert.deepEqual(ids({ price: [400, 450] }), ['b', 'a']);
  assert.deepEqual(ids({ airlines: ['Etihad', 'American'] }), ['n', 'a']);
  assert.deepEqual(ids({ depart: [12 * 60, 21 * 60] }), ['n', 'a']);
  assert.deepEqual(ids({ arrive: [0, 20 * 60] }), ['a']);
  assert.deepEqual(ids({ maxMinutes: 1050 }), ['n', 'a']);
  assert.deepEqual(ids({ layovers: ['AUH'] }), ['n', 'a']);
  assert.deepEqual(ids({ layoverLen: [60, 120] }), ['n', 'a']);
  assert.deepEqual(ids({ noOvernight: true }), ['n', 'a']);
  assert.deepEqual(ids({ price: [0, 1000], stops: [0] }), ['n']);
  // A narrowed range drops a flight with no price.
  assert.equal(
    matches(it({ price: null }), { ...noFilters, price: [0, 999] }),
    false,
  );
  assert.equal(activeCount({ ...noFilters, stops: [1], noOvernight: true }), 2);
});

test('summarizes loaded flights for the filter controls', () => {
  const f = facets(all);
  assert.deepEqual(f.stops, [
    { n: 0, count: 1, from: 517 },
    { n: 1, count: 2, from: 416 },
    { n: 2, count: 0, from: null },
  ]);
  assert.deepEqual(f.price, [416, 517]);
  assert.deepEqual(f.layoverLen, [110, 365]);
  assert.deepEqual(f.airlines, [
    ['American', 1],
    ['Etihad', 1],
    ['Gulf Air', 1],
  ]);
  assert.deepEqual(f.layovers, [
    ['AUH', 1],
    ['BAH', 1],
  ]);
});
