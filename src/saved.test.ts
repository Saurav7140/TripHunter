import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertFor,
  alertText,
  checkOf,
  cleanSettings,
  defaultSettings,
  importable,
  isDue,
  isNewLow,
  isQuiet,
  monthOf,
} from './saved.ts';
import type { Saved } from './saved.ts';
import { seal, unseal } from './vault.ts';

const saved = (over: Partial<Saved> = {}): Saved => ({
  id: 'a',
  form: {
    from: 'JFK',
    to: 'DEL, BOM',
    date: '2027-03-10',
    back: '',
    currency: 'USD',
  },
  budget: 400,
  watch: true,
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

test('alert text has route and price only', () => {
  const s = saved({ form: { ...saved().form, back: '2027-03-24' } });
  assert.equal(
    alertText(s, { at: '', price: 385, currency: 'USD', sample: false }),
    'JFK → DEL, BOM (2027-03-10 to 2027-03-24, round trip): $385, at or below your $400 budget.',
  );
  assert.equal(monthOf(new Date(2027, 0, 5)), '2027-01');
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
    { name: 'Test Person', passport: 'X1234567' },
    'correct horse battery',
  );
  assert.equal(sealed.includes('X1234567'), false);
  assert.deepEqual(await unseal(sealed, 'correct horse battery'), {
    name: 'Test Person',
    passport: 'X1234567',
  });
  await assert.rejects(unseal(sealed, 'wrong passphrase'), /Wrong passphrase/);
  await assert.rejects(unseal('not json', 'x'), /Wrong passphrase/);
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

test('imports only valid, new saved searches from a backup', () => {
  const ok = (f: unknown) =>
    (f as { date?: string })?.date === '2027-03-10'
      ? (f as Saved['form'])
      : null;
  const have = [saved()];
  const other = { ...saved().form, to: 'BOM' };
  const got = importable(
    [
      { form: saved().form }, // already saved
      { form: { ...other, date: '2020-01-01' } }, // past
      'junk',
      {
        form: other,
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
      { form: other }, // a duplicate within the file
    ],
    have,
    ok,
    10,
  );
  assert.equal(got.length, 1);
  assert.equal(got[0].form.to, 'BOM');
  assert.equal(got[0].budget, null);
  assert.equal(got[0].watch, false);
  assert.equal(got[0].alerted, null);
  assert.deepEqual(
    got[0].checks.map((c) => c.price),
    [410],
  );
  assert.equal(importable([{ form: other }], have, ok, 0).length, 0); // no room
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
