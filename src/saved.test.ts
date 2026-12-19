import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertFor,
  alertOf,
  capEnd,
  checkOf,
  cleanFlight,
  cleanSettings,
  defaultSettings,
  expiry,
  newerVersion,
  pinProblem,
  findFlight,
  groupOf,
  importable,
  isDue,
  isNewLow,
  isQuiet,
  monthOf,
  personaView,
  scaleOf,
} from './saved.ts';
import type { Saved } from './saved.ts';
import type { Itinerary } from './flights.ts';

// A flight as results give it: legs in order, JFK to the last leg's airport.
const flight = (
  nums: string[],
  to = 'DEL',
  price: number | null = 400,
): Itinerary => ({
  id: 'best-0',
  price,
  minutes: 900,
  legs: nums.map((n, i) => ({
    airline: 'Air India',
    flightNumber: n,
    from: i ? 'BOM' : 'JFK',
    to: i === nums.length - 1 ? to : 'BOM',
    depart: `2027-03-10 1${i}:00`,
    arrive: `2027-03-10 1${i + 1}:00`,
    minutes: 400,
  })),
  layovers: [],
  topPick: true,
  bookingToken: 'tok',
  departureToken: null,
});
import { cleanPersona, seal, unseal } from './vault.ts';

const saved = (over: Partial<Saved> = {}): Saved => ({
  id: 'a',
  form: {
    from: 'JFK',
    to: 'DEL, BOM',
    date: '2027-03-10',
    back: '',
    currency: 'USD',
  },
  kind: 'oneway',
  out: flight(['AI 102']),
  ret: null,
  budget: 400,
  watch: true,
  bookmarked: true,
  created: '2026-12-01T00:00:00.000Z',
  checks: [],
  tried: null,
  error: null,
  alerted: null,
  ...over,
});

test('alerts once at budget, again only on a further drop', () => {
  assert.deepEqual(alertFor(450, 400, null), { alert: false, alerted: null });
  assert.deepEqual(alertFor(400, 400, null), { alert: true, alerted: 400 });
  assert.deepEqual(alertFor(400, 400, 400), { alert: false, alerted: 400 });
  assert.deepEqual(alertFor(390, 400, 400), { alert: true, alerted: 390 });
  assert.deepEqual(alertFor(395, 400, 390), { alert: false, alerted: 390 });
  assert.deepEqual(alertFor(410, 400, 390), { alert: false, alerted: null });
  assert.deepEqual(alertFor(null, 400, 390), { alert: false, alerted: 390 });
  assert.deepEqual(alertFor(100, null, null), { alert: false, alerted: null });
});

test('finds the lowest fare of a result', () => {
  const it = (price: number | null) => ({ price }) as never;
  const r = {
    currency: 'USD',
    itineraries: [it(500), it(null), it(420)],
    insight: null,
    sample: false,
    savedAt: null,
    note: null,
  };
  assert.deepEqual(checkOf(r, 't'), {
    at: 't',
    price: 420,
    currency: 'USD',
    sample: false,
  });
  assert.equal(checkOf({ ...r, itineraries: [] }, 't').price, null);
});

test('is due after the interval since the last check or attempt', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  assert.equal(isDue(saved(), 12, now), true);
  const at = '2026-12-06T01:00:00Z';
  const check = { at, price: 1, currency: null, sample: false };
  assert.equal(isDue(saved({ checks: [check] }), 12, now), false);
  assert.equal(isDue(saved({ checks: [check] }), 6, now), true);
  assert.equal(
    isDue(saved({ checks: [check], tried: '2026-12-06T10:00:00Z' }), 6, now),
    false,
  );
});

test('alert text has flight, route and price only', () => {
  const s = saved({
    form: { ...saved().form, back: '2027-03-24' },
    kind: 'pair',
    ret: flight(['AI 101']),
  });
  assert.deepEqual(
    alertOf(s, { at: '', price: 385, currency: 'USD', sample: false }),
    {
      text: 'JFK → DEL, AI 102 · AI 101 (2027-03-10 to 2027-03-24, round trip): $385, at or below your $400 budget.',
      title: 'JFK → DEL · AI 102 · AI 101',
      detail: '$385, at or below your $400 budget.',
    },
  );
  assert.equal(monthOf(new Date(2027, 0, 5)), '2027-01');
});

test('alerts page: groups, chart scale and when the monthly cap runs out', () => {
  const c = (price: number | null, sample = false) => ({
    at: '2026-12-08T00:00:00Z',
    price,
    currency: 'USD',
    sample,
  });
  assert.equal(groupOf(saved({ checks: [c(390)] }), false), 'under');
  assert.equal(groupOf(saved({ checks: [c(410)] }), false), 'watch');
  assert.equal(groupOf(saved({ checks: [c(390), c(null)] }), false), 'needs');
  assert.equal(groupOf(saved({ budget: null }), false), 'needs');
  assert.equal(groupOf(saved({ budget: null }), true), 'watch'); // "any new low" needs no budget
  assert.equal(groupOf(saved({ checks: [c(300, true)] }), false), 'watch'); // sample fares never count
  assert.deepEqual(scaleOf([494, 548, 500]), { lo: 480, hi: 560, step: 20 });
  assert.deepEqual(scaleOf([879]), { lo: 870, hi: 880, step: 10 });
  assert.deepEqual(scaleOf([2740]), { lo: 2600, hi: 2800, step: 100 });
  assert.deepEqual(scaleOf([41200, 46800]), {
    lo: 40000,
    hi: 48000,
    step: 2000,
  });
  const now = new Date(2026, 11, 8, 15);
  assert.deepEqual(capEnd(12, 22, now), new Date(2026, 11, 9));
  assert.equal(capEnd(2, 100, now), null);
  assert.equal(capEnd(0, 5, now), null);
});

test('keeps only valid settings from the renderer', () => {
  const old = defaultSettings('triphunter-abc');
  const s = cleanSettings(
    {
      monitor: true,
      hours: 5,
      cap: -1,
      email: { port: 'x', host: ' smtp.example.com ', on: 'yes' },
      ntfy: { topic: 'bad topic/../' },
      telegram: { chatId: '123456' },
      extra: 1,
    },
    old,
  );
  assert.equal(s.monitor, true);
  assert.equal(s.hours, 12);
  assert.equal(s.cap, 100);
  assert.equal(s.email.port, 587);
  assert.equal(s.email.host, 'smtp.example.com');
  assert.equal(s.email.on, false);
  assert.equal(s.ntfy.topic, 'triphunter-abc');
  assert.equal(s.telegram.chatId, '123456');
  assert.equal('extra' in s, false);
  assert.equal(s.warnBelow, 25);
});

test('cleans search defaults and data-source settings', () => {
  const old = defaultSettings('t');
  const s = cleanSettings(
    {
      home: 'jfk, ewr jfk',
      currency: 'INR',
      sort: 'duration',
      round: true,
      sample: true,
      warnBelow: 0,
    },
    old,
  );
  assert.equal(s.home, 'JFK, EWR');
  assert.equal(s.currency, 'INR');
  assert.equal(s.sort, 'duration');
  assert.equal(s.round, true);
  assert.equal(s.sample, true);
  assert.equal(s.warnBelow, 0);
  const bad = cleanSettings(
    { home: 'JFK, X1', currency: 'XYZ', sort: 'up', warnBelow: -5 },
    s,
  );
  assert.equal(bad.home, 'JFK, EWR');
  assert.equal(bad.currency, 'INR');
  assert.equal(bad.sort, 'duration');
  assert.equal(bad.warnBelow, 0);
  assert.equal(cleanSettings({ home: '' }, s).home, '');
  const o = cleanSettings({ cabin: 4, adults: 3, stops: 2, region: 'in' }, s);
  assert.deepEqual([o.cabin, o.adults, o.stops, o.region], [4, 3, 2, 'in']);
  const no = cleanSettings(
    { cabin: 5, adults: 10, stops: 1.5, region: 'xx' },
    o,
  );
  assert.deepEqual([no.cabin, no.adults, no.stops, no.region], [4, 3, 2, 'in']);
  const t = cleanSettings(
    { theme: 'dark', accent: 'plum', density: 'compact', textSize: 110 },
    o,
  );
  assert.deepEqual(
    [t.theme, t.accent, t.density, t.textSize],
    ['dark', 'plum', 'compact', 110],
  );
  const bad2 = cleanSettings(
    { theme: 'neon', accent: 'red', density: 'x', textSize: 300 },
    t,
  );
  assert.deepEqual(
    [bad2.theme, bad2.accent, bad2.density, bad2.textSize],
    ['dark', 'plum', 'compact', 110],
  );
});

test('seals and opens the Persona vault', async () => {
  const sealed = await seal(
    { name: 'Test Person', mobile: '+44 7700 900123' },
    'correct horse battery',
  );
  assert.equal(sealed.includes('900123'), false);
  assert.deepEqual(await unseal(sealed, 'correct horse battery'), {
    name: 'Test Person',
    mobile: '+44 7700 900123',
    docs: [],
  });
  await assert.rejects(unseal(sealed, 'wrong passphrase'), /Wrong passphrase/);
  await assert.rejects(unseal('not json', 'x'), /Wrong passphrase/);
});

test('an old vault keeps its passport and visa as documents', () => {
  const p = cleanPersona({
    name: ' Meera Nair ',
    passport: 'Z1234567',
    passportExpiry: '2027-05-02',
    visa: 'K0418842',
    visaExpiry: '2033-08-14',
    mobile: '+91 98470 21356',
    passportCountry: 'india', // not a code: dropped
    dob: '14/02/1991', // not a date: dropped
  });
  assert.equal(p.name, 'Meera Nair');
  assert.equal(p.dob, undefined);
  assert.equal('passport' in p, false);
  assert.deepEqual(
    p.docs!.map((d) => ({ ...d, id: '' })),
    [
      {
        id: '',
        kind: 'passport',
        country: '',
        type: '',
        nationality: '',
        number: 'Z1234567',
        issued: '',
        expires: '2027-05-02',
        entries: '',
      },
      {
        id: '',
        kind: 'visa',
        country: '',
        type: '',
        nationality: '',
        number: 'K0418842',
        issued: '',
        expires: '2033-08-14',
        entries: '',
      },
    ],
  );
  assert.match(p.docs![0].id, /^[\w-]+$/);
  // A vault with documents but the passport still in fields: the passport goes first.
  const r = cleanPersona({
    nationality: 'Indian',
    passportCountry: 'IN',
    passportIssued: '2019-03-12',
    docs: [{ id: 'v1', kind: 'visa', country: 'AE' }],
  });
  assert.equal('nationality' in r, false);
  assert.deepEqual(
    r.docs!.map((d) => [d.kind, d.country, d.nationality, d.issued]),
    [
      ['passport', 'IN', 'Indian', '2019-03-12'],
      ['visa', 'AE', '', ''],
    ],
  );
  // Documents in the new shape keep their id; unknown kinds are dropped.
  const q = cleanPersona({
    docs: [{ id: 'a1', kind: 'permit', country: 'AE' }, { kind: 'card' }],
  });
  assert.deepEqual(
    q.docs!.map((d) => [d.id, d.kind, d.country]),
    [['a1', 'permit', 'AE']],
  );
});

test('the unlocked view masks secrets and shows the rest', () => {
  const v = personaView({
    name: 'Meera Nair',
    dob: '1991-02-14',
    mobile: '+91 98470 21356',
    email: 'meera@example.com',
    seat: 'Aisle',
    docs: [
      {
        id: 'a',
        kind: 'visa',
        country: 'US',
        type: '',
        nationality: '',
        number: 'K0418842',
        issued: '',
        expires: '',
        entries: '',
      },
      {
        id: 'p',
        kind: 'passport',
        country: 'IN',
        type: '',
        nationality: 'Indian',
        number: 'Z1234567',
        issued: '',
        expires: '2027-05-02',
        entries: '',
      },
    ],
  });
  assert.equal(v.name, 'Meera Nair');
  assert.equal(v.dob, '••••••••');
  assert.equal(v.docs![1].number, '•••••567');
  assert.equal(v.docs![1].expires, '2027-05-02');
  assert.equal(v.mobile, '•••••••••••1356');
  assert.equal(v.email, '••••••••');
  assert.equal(v.seat, 'Aisle');
  assert.equal(v.docs![0].number, '•••••842');
  assert.equal(v.docs![0].country, 'US');
});

test('expiry warns six months ahead for passports, 90 days otherwise', () => {
  const today = '2026-12-17';
  assert.deepEqual(expiry('2027-05-02', today, true), {
    state: 'renew',
    days: 136,
  });
  assert.deepEqual(expiry('2027-05-02', today), { state: 'valid', days: 136 });
  assert.deepEqual(expiry('2027-03-01', today), { state: 'renew', days: 74 });
  assert.deepEqual(expiry('2026-11-03', today), {
    state: 'expired',
    days: -44,
  });
  assert.deepEqual(expiry('2026-12-17', today), { state: 'renew', days: 0 });
  assert.deepEqual(expiry('', today), { state: 'none', days: null });
});

test('a new low beats every earlier live fare in the same currency', () => {
  const c = (price: number | null, sample = false, currency = 'USD') => ({
    at: '',
    price,
    currency,
    sample,
  });
  assert.equal(isNewLow(c(400), []), false); // a first fare is no new low
  assert.equal(isNewLow(c(400), [c(450), c(420)]), true);
  assert.equal(isNewLow(c(420), [c(450), c(420)]), false);
  assert.equal(isNewLow(c(400), [c(300, true)]), false); // sample fares don't count
  assert.equal(isNewLow(c(400), [c(300, false, 'INR')]), false);
  assert.equal(isNewLow(c(null), [c(450)]), false);
});

test('quiet hours, including a window past midnight', () => {
  const at = (h: number, m = 0) => new Date(2027, 0, 1, h, m);
  const night = { on: true, from: '23:00', to: '07:00' };
  assert.equal(isQuiet(night, at(23)), true);
  assert.equal(isQuiet(night, at(3)), true);
  assert.equal(isQuiet(night, at(7)), false);
  assert.equal(isQuiet(night, at(22, 59)), false);
  const day = { on: true, from: '09:00', to: '17:30' };
  assert.equal(isQuiet(day, at(12)), true);
  assert.equal(isQuiet(day, at(17, 30)), false);
  assert.equal(isQuiet({ ...night, on: false }, at(3)), false);
});

test('imports only valid, new saved flights from a backup', () => {
  const ok = (f: unknown) =>
    (f as { date?: string })?.date === '2027-03-10'
      ? (f as Saved['form'])
      : null;
  const have = [saved()];
  const other = flight(['AI 116'], 'BOM');
  const one = { kind: 'oneway', form: saved().form };
  const got = importable(
    [
      { ...one, out: saved().out }, // already saved
      { ...one, out: other, form: { ...saved().form, date: '2020-01-01' } }, // past
      { ...one, out: { legs: [{ flightNumber: 'AI 9' }] } }, // no departure time
      { ...one, kind: 'pair', out: other }, // a pair without its return
      'junk',
      {
        ...one,
        out: other,
        budget: -5,
        watch: false,
        checks: [
          {
            at: '2026-12-01T00:00:00Z',
            price: 410,
            currency: 'USD',
            sample: false,
          },
          { at: 'nope', price: 1, currency: 'USD', sample: false },
          {
            at: '2026-12-02T00:00:00Z',
            price: '9',
            currency: 'USD',
            sample: false,
          },
        ],
        alerted: 1,
      },
      { ...one, out: other }, // a duplicate within the file
    ],
    have,
    ok,
    10,
  );
  assert.equal(got.length, 1);
  assert.equal(got[0].out.legs[0].to, 'BOM');
  assert.equal(got[0].out.bookingToken, null); // tokens are never kept
  assert.equal(got[0].budget, null);
  assert.equal(got[0].watch, false);
  assert.equal(got[0].bookmarked, true); // backups from before alerts were separate
  const kept = (x: object) =>
    importable([{ ...one, out: other, ...x }], have, ok, 10)[0].bookmarked;
  assert.equal(kept({ bookmarked: false }), false); // an alert only
  assert.equal(kept({ bookmarked: false, watch: false }), true); // never in neither list
  assert.equal(got[0].alerted, null);
  assert.deepEqual(
    got[0].checks.map((c) => c.price),
    [410],
  );
  assert.equal(importable([{ ...one, out: other }], have, ok, 0).length, 0); // no room
});

test('finds a saved flight again by flight numbers and times', () => {
  const saved = cleanFlight(flight(['AI 102', 'AI 7']))!;
  assert.equal(saved.price, 400);
  assert.equal(saved.departureToken, null);
  const later = [
    flight(['AI 102'], 'DEL', 350), // same first leg, different flight
    { ...flight(['AI 102', 'AI 7']), id: 'other-3', price: 372 },
  ];
  assert.equal(findFlight(later, saved)?.price, 372);
  assert.equal(findFlight([flight(['AI 102', 'AI 8'])], saved), null);
  assert.equal(cleanFlight({ legs: [] }), null);
  assert.equal(cleanFlight('junk'), null);
});

test('cleans alert trigger, quiet hours and Persona timings', () => {
  const old = defaultSettings('t');
  const s = cleanSettings(
    {
      alertOn: 'low',
      quiet: { on: true, from: '22:30', to: '25:00' },
      lockMins: 15,
      clipSecs: 7,
    },
    old,
  );
  assert.equal(s.alertOn, 'low');
  assert.deepEqual(s.quiet, { on: true, from: '22:30', to: '07:00' });
  assert.equal(s.lockMins, 15);
  assert.equal(s.clipSecs, 30);
  assert.equal(cleanSettings({ alertOn: 'any' }, old).alertOn, 'budget');
});

test('cleanPersona keeps a known passport cover and drops anything else', () => {
  const p = cleanPersona({
    docs: [
      { kind: 'passport', cover: 'burgundy' },
      { kind: 'passport', cover: 'url(evil)' },
      { kind: 'visa', cover: 'green' },
    ],
  });
  assert.deepEqual(
    p.docs!.map((d) => d.cover),
    ['burgundy', undefined, undefined],
  );
});

test('pinProblem refuses non-digits and easy PINs', () => {
  assert.equal(pinProblem('482913'), null);
  assert.equal(pinProblem('48291'), 'Use six digits.');
  assert.equal(pinProblem('48291a'), 'Use six digits.');
  for (const easy of ['000000', '777777', '123456', '345678', '987654'])
    assert.match(pinProblem(easy) ?? '', /easy to guess/);
});

test('newerVersion follows SemVer, betas before the release', () => {
  assert.equal(newerVersion('v0.1.0-beta.2', '0.1.0-beta.1'), true);
  assert.equal(newerVersion('0.1.0-beta.10', '0.1.0-beta.9'), true);
  assert.equal(newerVersion('0.1.0', '0.1.0-beta.3'), true);
  assert.equal(newerVersion('0.2.0-beta.1', '0.1.5'), true);
  assert.equal(newerVersion('0.1.0-beta.1', '0.1.0-beta.1'), false);
  assert.equal(newerVersion('0.1.0-beta.1', '0.1.0'), false);
  assert.equal(newerVersion('v0.1.0-beta.1', '0.1.0-beta.2'), false);
});
