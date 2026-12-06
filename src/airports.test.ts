import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { codesOf, findAirports } from './airports.ts';
import type { Airport } from './airports.ts';

const list = JSON.parse(
  readFileSync(new URL('./airports.json', import.meta.url), 'utf8'),
) as Airport[];
const top = (q: string, chosen: string[] = []) =>
  findAirports(list, q, chosen).map((a) => a[0]);

test('finds airports by code, city, name and other names', () => {
  assert.equal(top('jfk')[0], 'JFK');
  // Big airports before Abu Simbel or Atambua's ABU code.
  assert.ok(top('Abu').slice(0, 2).includes('AUH'));
  assert.ok(top('Abu').indexOf('ABU') > top('Abu').indexOf('ABS'));
  assert.ok(top('lon').slice(0, 2).includes('LHR'));
  assert.ok(top('chennai').includes('MAA'));
  assert.ok(top('madras').includes('MAA'));
  assert.ok(top('heathrow').includes('LHR'));
  assert.ok(top('sao paulo').includes('GRU')); // accents ignored
  assert.deepEqual(top('   '), []);
  assert.deepEqual(top('zzzzqq'), []);
  assert.ok(top('lon').length <= 8);
});

test('leaves out airports already chosen', () => {
  assert.ok(!top('jfk', ['JFK']).includes('JFK'));
  assert.ok(top('dubai', ['DXB']).every((c) => c !== 'DXB'));
});

test('reads the form value as codes', () => {
  assert.deepEqual(codesOf(' maa, BLR ,,'), ['MAA', 'BLR']);
  assert.deepEqual(codesOf(''), []);
});
