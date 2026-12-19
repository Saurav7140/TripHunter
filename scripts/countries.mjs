// Rebuilds src/countries.json from OurAirports (public domain): node scripts/countries.mjs
// [ISO code, name, lat, lon]: the position is the mean of the country's large airports
// (else medium, else any), good enough to place a pin on the Persona map.
import { writeFileSync } from 'node:fs';
import { parse } from './csv.mjs';

const BASE = 'https://davidmegginson.github.io/ourairports-data/';
const get = async (f) => {
  const res = await fetch(BASE + f);
  if (!res.ok) throw new Error(`Download failed: ${f} ${res.status}`);
  const [head, ...rows] = parse(await res.text());
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};
const [countries, airports] = await Promise.all([
  get('countries.csv'),
  get('airports.csv'),
]);

const rank = { large_airport: 0, medium_airport: 1 };
const best = new Map(); // country -> { rank, points }
for (const a of airports) {
  const r = rank[a.type] ?? 2,
    lat = Number(a.latitude_deg),
    lon = Number(a.longitude_deg);
  if (a.type === 'closed' || !Number.isFinite(lat) || !Number.isFinite(lon))
    continue;
  const b = best.get(a.iso_country);
  if (!b || r < b.rank)
    best.set(a.iso_country, { rank: r, points: [[lat, lon]] });
  else if (r === b.rank) b.points.push([lat, lon]);
}
const out = [];
for (const c of countries) {
  const b = best.get(c.code);
  if (!/^[A-Z]{2}$/.test(c.code) || !b) continue;
  const sum = (f) => b.points.reduce((s, p) => s + f(p), 0);
  const rad = Math.PI / 180;
  // Longitude as a circular mean, so countries across the date line (Kiribati, Fiji) stay in the Pacific.
  const lon =
    Math.atan2(
      sum((p) => Math.sin(p[1] * rad)),
      sum((p) => Math.cos(p[1] * rad)),
    ) / rad;
  out.push([
    c.code,
    c.name,
    Math.round((sum((p) => p[0]) / b.points.length) * 10) / 10,
    Math.round(lon * 10) / 10,
  ]);
}
out.sort((a, b) => a[1].localeCompare(b[1]));
writeFileSync(
  new globalThis.URL('../src/countries.json', import.meta.url),
  JSON.stringify(out),
);
console.log(`${out.length} countries written`);
