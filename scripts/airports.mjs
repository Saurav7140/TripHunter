// Rebuilds src/airports.json from OurAirports (public domain): node scripts/airports.mjs
// Keeps airports with an IATA code and scheduled passenger service:
// [code, name, city, country, size (0 large, 1 medium, 2 small), keywords?].
import { writeFileSync } from 'node:fs';

const URL = 'https://davidmegginson.github.io/ourairports-data/airports.csv';

// RFC 4180 rows: quoted fields may hold commas, newlines and doubled quotes.
function parse(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += c;
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

const res = await fetch(URL);
if (!res.ok) throw new Error(`Download failed: ${res.status}`);
const [head, ...rows] = parse(await res.text());
const col = (name) => head.indexOf(name);
const [iata, name, city, country, service, type, keywords] = [
  'iata_code',
  'name',
  'municipality',
  'iso_country',
  'scheduled_service',
  'type',
  'keywords',
].map(col);

const seen = new Set();
const out = [];
for (const r of rows) {
  const code = r[iata]?.trim();
  if (!/^[A-Z]{3}$/.test(code ?? '') || r[service] !== 'yes' || seen.has(code))
    continue;
  if (r[type] === 'closed') continue;
  seen.add(code);
  const size = { large_airport: 0, medium_airport: 1 }[r[type]] ?? 2;
  // Keywords hold other names people search by, like Madras for Chennai.
  const alt = r[keywords].trim();
  out.push([
    code,
    r[name],
    r[city] || '',
    r[country],
    size,
    ...(alt ? [alt] : []),
  ]);
}
out.sort((a, b) => a[0].localeCompare(b[0]));
writeFileSync(
  new globalThis.URL('../src/airports.json', import.meta.url),
  JSON.stringify(out),
);
console.log(`${out.length} airports written`);
