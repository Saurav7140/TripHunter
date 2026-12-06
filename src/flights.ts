// Flight data types and the SerpApi Google Flights reader. No Electron or DOM here, so main, renderer and tests share it.

export type Leg = {
  airline: string | null;
  flightNumber: string | null;
  from: string | null;
  to: string | null;
  depart: string | null; // local time at `from`, "YYYY-MM-DD HH:MM"
  arrive: string | null; // local time at `to`
  minutes: number | null;
};
export type Layover = {
  airport: string | null;
  minutes: number | null;
  overnight: boolean;
};
export type Itinerary = {
  id: string;
  price: number | null;
  minutes: number | null;
  legs: Leg[];
  layovers: Layover[];
  topPick: boolean; // Google Flights' own "best flights" ranking
  bookingToken: string | null; // one-way and return flights
  departureToken: string | null; // round-trip outbound: fetches its return flights
};
export type BookingRequest = { url: string; postData: string };
export type Ticket = {
  seller: string | null;
  airline: boolean;
  price: number | null;
  baggage: string[];
  request: BookingRequest | null;
};
// Same shape as SerpApi: one ticket ("together"), or two sold separately.
export type BookingOption = {
  together: Ticket | null;
  departing: Ticket | null;
  returning: Ticket | null;
};
export type TicketPart = keyof BookingOption;
export type Booking = {
  baggage: Record<TicketPart, string[]>;
  options: BookingOption[];
};
export type PriceInsight = {
  lowest: number | null;
  level: string | null;
  typical: [number, number] | null;
};
export const CURRENCIES = ['USD', 'INR', 'AED'] as const;
export type Currency = (typeof CURRENCIES)[number];
export type SearchQuery = {
  from: string[];
  to: string[];
  date: string;
  back: string | null; // return date; null = one way
  currency: Currency; // SerpApi returns Google's prices in it; no conversion
};
export type SearchForm = {
  from: string;
  to: string;
  date: string;
  back: string;
  currency: string;
};
export type SearchResult = {
  currency: string | null;
  itineraries: Itinerary[];
  insight: PriceInsight | null;
  sample: boolean;
  savedAt: string | null; // when SerpApi fetched it (cached results keep their first time)
  note: string | null;
};
export type KeyStatus = { live: boolean; searchesLeft: number | null };

const num = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function readItinerary(
  raw: unknown,
  id: string,
  topPick: boolean,
): Itinerary | null {
  const it = obj(raw);
  const legs = arr(it.flights).map((f): Leg => {
    const l = obj(f),
      dep = obj(l.departure_airport),
      arv = obj(l.arrival_airport);
    return {
      airline: str(l.airline),
      flightNumber: str(l.flight_number),
      from: str(dep.id),
      to: str(arv.id),
      depart: str(dep.time),
      arrive: str(arv.time),
      minutes: num(l.duration),
    };
  });
  if (legs.length === 0) return null;
  const layovers = arr(it.layovers).map((x): Layover => {
    const l = obj(x);
    return {
      airport: str(l.id),
      minutes: num(l.duration),
      overnight: l.overnight === true,
    };
  });
  return {
    id,
    price: num(it.price),
    minutes: num(it.total_duration),
    legs,
    layovers,
    topPick,
    bookingToken: str(it.booking_token),
    departureToken: str(it.departure_token),
  };
}

const strs = (v: unknown) =>
  arr(v)
    .map(str)
    .filter((s): s is string => s !== null);

// Booking links must go through Google Flights' click handler and nowhere else.
export function isBookingUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      u.hostname === 'www.google.com' &&
      u.pathname.startsWith('/travel/clk/')
    );
  } catch {
    return false;
  }
}

function readTicket(raw: unknown): Ticket | null {
  const t = obj(raw);
  if (Object.keys(t).length === 0) return null;
  const r = obj(t.booking_request),
    url = str(r.url),
    postData = str(r.post_data);
  return {
    seller: str(t.book_with),
    airline: t.airline === true,
    price: num(t.price),
    baggage: strs(t.baggage_prices),
    request: url && postData && isBookingUrl(url) ? { url, postData } : null,
  };
}

export function parseBooking(json: unknown): Booking {
  const j = obj(json),
    bags = obj(j.baggage_prices);
  return {
    baggage: {
      together: strs(bags.together),
      departing: strs(bags.departing),
      returning: strs(bags.returning),
    },
    options: arr(j.booking_options)
      .map((raw): BookingOption => {
        const o = obj(raw);
        return {
          together: readTicket(o.together),
          departing: readTicket(o.departing),
          returning: readTicket(o.returning),
        };
      })
      .filter((o) => o.together || o.departing || o.returning),
  };
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// A page that POSTs the booking request, opened in the user's own browser.
export function bookingPage(r: BookingRequest): string {
  const inputs = [...new URLSearchParams(r.postData)]
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join('');
  return `<!doctype html><meta charset="utf-8"><title>Opening booking site</title><form method="post" action="${esc(r.url)}">${inputs}<button>Continue to the booking site</button></form><script>document.forms[0].submit()</script>`;
}

export function parseResults(
  json: unknown,
): Pick<SearchResult, 'currency' | 'itineraries' | 'insight' | 'savedAt'> {
  const j = obj(json);
  const read = (list: unknown, kind: string, top: boolean) =>
    arr(list)
      .map((x, i) => readItinerary(x, `${kind}-${i}`, top))
      .filter((x): x is Itinerary => x !== null);
  const pi = obj(j.price_insights);
  const range = arr(pi.typical_price_range).map(num);
  return {
    currency: str(obj(j.search_parameters).currency),
    savedAt: str(obj(j.search_metadata).created_at),
    itineraries: [
      ...read(j.best_flights, 'best', true),
      ...read(j.other_flights, 'other', false),
    ],
    insight: j.price_insights
      ? {
          lowest: num(pi.lowest_price),
          level: str(pi.price_level),
          typical:
            range.length === 2 && range[0] !== null && range[1] !== null
              ? [range[0], range[1]]
              : null,
        }
      : null,
  };
}

const CODE = /^[A-Z]{3}$/;
const codes = (s: string) =>
  s
    .toUpperCase()
    .split(/[\s,]+/)
    .filter(Boolean);

// Checks form input; used by the renderer for messages and by main as the trust boundary.
export function validateQuery(
  input: SearchForm,
  today: string,
): { query: SearchQuery } | { error: string } {
  const from = codes(input.from),
    to = codes(input.to);
  if (from.length === 0 || to.length === 0)
    return { error: 'Enter at least one airport code in From and in To.' };
  const bad = [...from, ...to].find((c) => !CODE.test(c));
  if (bad)
    return {
      error: `"${bad}" is not an airport code. Use 3-letter codes like JFK.`,
    };
  if (from.some((c) => to.includes(c)))
    return { error: 'From and To cannot share an airport.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date))
    return { error: 'Choose a departure date.' };
  if (input.date < today)
    return { error: 'The departure date is in the past.' };
  const back = input.back || null;
  if (back && !/^\d{4}-\d{2}-\d{2}$/.test(back))
    return { error: 'Choose a return date, or leave it empty for one way.' };
  if (back && back < input.date)
    return { error: 'The return date is before the departure date.' };
  return {
    query: {
      from: [...new Set(from)],
      to: [...new Set(to)],
      date: input.date,
      back,
      currency: CURRENCIES.find((c) => c === input.currency) ?? 'USD',
    },
  };
}

// SerpApi Google Flights parameters for a search; follow-up calls add a token to the same set.
export function serpParams(q: SearchQuery): Record<string, string> {
  return {
    engine: 'google_flights',
    hl: 'en',
    gl: 'us',
    currency: q.currency,
    departure_id: q.from.join(','),
    arrival_id: q.to.join(','),
    outbound_date: q.date,
    ...(q.back ? { type: '1', return_date: q.back } : { type: '2' }),
  };
}

// A plain message for a failed SerpApi call, or null when the response is usable (no results is not a failure).
export function serpError(status: number, json: unknown): string | null {
  const error = str(obj(json).error);
  if (status === 401) return 'SerpApi rejected this key. Check it in Settings.';
  if (status === 429)
    return /run out/i.test(error ?? '')
      ? 'Your SerpApi account has no searches left this month.'
      : "SerpApi's hourly search limit was reached. Try again later.";
  if (error && /returned any results/i.test(error)) return null;
  if (status !== 200 || error)
    return `SerpApi could not complete the request${error ? `: ${error}` : '.'}`;
  return null;
}

const first = (it: Itinerary) => it.legs[0];
const last = (it: Itinerary) => it.legs[it.legs.length - 1];

// Keeps only itineraries that start and end at airports the user asked for.
export function matchingQuery(
  itineraries: Itinerary[],
  q: SearchQuery,
): Itinerary[] {
  return itineraries.filter(
    (it) =>
      q.from.includes(first(it).from ?? '') && q.to.includes(last(it).to ?? ''),
  );
}

export const departOf = (it: Itinerary) => first(it).depart;
export const arriveOf = (it: Itinerary) => last(it).arrive;
export const fromOf = (it: Itinerary) => first(it).from;
export const toOf = (it: Itinerary) => last(it).to;

export function formatMinutes(m: number | null): string {
  if (m === null) return 'Duration unavailable';
  const h = Math.floor(m / 60),
    r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

// Calendar days between two local "YYYY-MM-DD HH:MM" times (the +1 marker).
export function dayOffset(
  depart: string | null,
  arrive: string | null,
): number | null {
  if (!depart || !arrive) return null;
  const day = (s: string) =>
    Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((day(arrive) - day(depart)) / 86_400_000);
}
