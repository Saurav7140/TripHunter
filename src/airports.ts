// Airport lookup for the From/To fields. Data: src/airports.json, built by scripts/airports.mjs.
// [IATA code, airport name, city, country code, size (0 large, 1 medium, 2 small), other names]
export type Airport = [string, string, string, string, number, string?];

// Lowercase without accents, so "sao" finds "São Paulo".
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const words = (s: string) => plain(s).split(/[^a-z0-9]+/);

type Indexed = { a: Airport; city: string; name: string; all: string[] };
const index = new WeakMap<Airport[], Indexed[]>();

function indexed(list: Airport[]): Indexed[] {
  let x = index.get(list);
  if (!x) {
    x = list.map((a) => ({
      a,
      city: plain(a[2]),
      name: plain(a[1]),
      all: [...words(a[1]), ...words(a[2]), ...words(a[5] ?? '')],
    }));
    index.set(list, x);
  }
  return x;
}

// Lower is better; null = no match.
function score(x: Indexed, q: string): number | null {
  const code = x.a[0].toLowerCase();
  // An exact code ties with a city prefix, so size decides: "abu" is Abu Dhabi before Atambua's ABU.
  if (code === q || x.city.startsWith(q)) return 1;
  if (code.startsWith(q)) return 2;
  if (x.name.startsWith(q)) return 3;
  if (x.all.some((w) => w.startsWith(q))) return 4;
  if (x.city.includes(q) || x.name.includes(q)) return 5;
  return null;
}

// Best matches for what the user typed, leaving out codes already chosen.
export function findAirports(
  list: Airport[],
  query: string,
  chosen: string[],
  limit = 8,
): Airport[] {
  const q = plain(query.trim());
  if (!q) return [];
  const hits: { a: Airport; s: number }[] = [];
  for (const x of indexed(list)) {
    if (chosen.includes(x.a[0])) continue;
    const s = score(x, q);
    if (s !== null) hits.push({ a: x.a, s });
  }
  // Same kind of match: bigger airports first, then shorter city names ("lon": London before Long Beach).
  // shortcut: no traffic data, so Abuja still ranks next to Abu Dhabi; add passenger counts to the data if ranking matters more.
  hits.sort(
    (p, r) =>
      p.s - r.s ||
      p.a[4] - r.a[4] ||
      p.a[2].length - r.a[2].length ||
      p.a[0].localeCompare(r.a[0]),
  );
  return hits.slice(0, limit).map((h) => h.a);
}

// The form keeps airports as "MAA, BLR", the format search and saved searches already use.
export const codesOf = (value: string) =>
  value
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
