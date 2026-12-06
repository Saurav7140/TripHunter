import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertFor,
  alertText,
  checkOf,
  cleanSettings,
  defaultSettings,
  isDue,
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
