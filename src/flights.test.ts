import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseResults,
  validateQuery,
  matchingQuery,
  formatMinutes,
  dayOffset,
  parseBooking,
  isBookingUrl,
  bookingPage,
  serpParams,
  serpError,
  optionsOf,
  to12h,
} from './flights.ts';

const load = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../fixtures/serpapi/${name}.json`, import.meta.url),
      'utf8',
    ),
  );

test('reads the one-way sample', () => {
  const r = parseResults(load('one-way'));
  assert.equal(r.currency, 'USD');
  assert.equal(r.itineraries.length, 12);
  const gf = r.itineraries[0];
  assert.equal(gf.topPick, true);
  assert.equal(gf.price, 416);
  assert.deepEqual(
    gf.legs.map((l) => l.flightNumber),
    ['GF 90', 'GF 134'],
  );
  assert.deepEqual(gf.layovers[0], {
    airport: 'BAH',
    minutes: 365,
    overnight: false,
  });
  assert.deepEqual(r.insight, {
    lowest: 387,
    level: 'high',
    typical: [320, 370],
  });
});

test('reads the round-trip samples, linked by their tokens', () => {
  const out = parseResults(load('round-trip-outbound')).itineraries;
  assert.equal(out.length, 13);
  assert.ok(out.every((it) => it.departureToken && !it.bookingToken));
  const back = load('round-trip-return');
  const chosen = out.find(
    (it) => it.departureToken === back.search_parameters.departure_token,
  );
  assert.equal(chosen?.price, 734);
  const returns = parseResults(back).itineraries;
  assert.equal(returns.length, 1);
  assert.equal(returns[0].price, 734); // return prices are round-trip totals
  assert.equal(returns[0].legs[0].from, 'BOM');
  const booking = load('round-trip-booking');
  assert.equal(
    returns[0].bookingToken,
    booking.search_parameters.booking_token,
  );
  const b = parseBooking(booking);
  assert.equal(b.options.length, 5);
  assert.ok(b.options.every((o) => o.together?.request));
});

test('keeps missing data missing instead of guessing', () => {
  const r = parseResults({
    best_flights: [{ flights: [{ airline: 'X' }] }, { flights: [] }],
  });
  assert.equal(r.itineraries.length, 1); // an itinerary with no flights is dropped
  const it = r.itineraries[0];
  assert.equal(it.price, null);
  assert.equal(it.legs[0].depart, null);
  assert.equal(r.insight, null);
  assert.equal(r.currency, null);
});

// A search's default options.
const D = { cabin: 1, adults: 1, stops: 0, region: 'us' as const };

test('formats 12-hour times', () => {
  assert.deepEqual(['00:05', '09:30', '12:00', '18:45'].map(to12h), [
    '12:05 AM',
    '9:30 AM',
    '12:00 PM',
    '6:45 PM',
  ]);
});

test('describes non-default search options', () => {
  const f = { from: 'JFK', to: 'DEL', date: '', back: '', currency: 'USD' };
  assert.equal(optionsOf(f), '');
  assert.equal(
    optionsOf({ ...f, adults: 2, cabin: 3, stops: 1, region: 'in' }),
    '2 adults · Business · Nonstop · India prices',
  );
});

test('validates the search form', () => {
  const ok = validateQuery(
    {
      from: 'jfk',
      to: 'DEL, bom DEL',
      date: '2027-03-10',
      back: '',
      currency: 'INR',
    },
    '2026-12-06',
  );
  assert.deepEqual(ok, {
    query: {
      from: ['JFK'],
      to: ['DEL', 'BOM'],
      date: '2027-03-10',
      back: null,
      currency: 'INR',
      ...D,
    },
  });
  const rt = (back: string, more = {}) =>
    validateQuery(
      {
        from: 'JFK',
        to: 'DEL',
        date: '2027-03-10',
        back,
        currency: 'GBP',
        ...more,
      },
      '2026-12-06',
    );
  assert.deepEqual(rt('2027-03-24'), {
    query: {
      from: ['JFK'],
      to: ['DEL'],
      date: '2027-03-10',
      back: '2027-03-24',
      currency: 'USD', // unsupported currency falls back to USD
      ...D,
    },
  });
  assert.ok('error' in rt('2027-03-24', { adults: 10 }));
  const opts = rt('2027-03-24', {
    adults: 2,
    cabin: 3,
    stops: 9,
    region: 'in',
  });
  assert.ok('query' in opts);
  assert.deepEqual(
    [opts.query.adults, opts.query.cabin, opts.query.stops, opts.query.region],
    [2, 3, 0, 'in'], // an unknown stops value falls back to any
  );
  assert.ok('error' in rt('2027-03-09'));
  assert.ok('error' in rt('24/03/2027'));
  assert.ok(
    'error' in
      validateQuery(
        {
          from: 'JFKX',
          to: 'DEL',
          date: '2027-03-10',
          back: '',
          currency: 'USD',
        },
        '2026-12-06',
      ),
  );
  assert.ok(
    'error' in
      validateQuery(
        {
          from: 'JFK',
          to: 'JFK',
          date: '2027-03-10',
          back: '',
          currency: 'USD',
        },
        '2026-12-06',
      ),
  );
  assert.ok(
    'error' in
      validateQuery(
        {
          from: 'JFK',
          to: 'DEL',
          date: '2026-01-01',
          back: '',
          currency: 'USD',
        },
        '2026-12-06',
      ),
  );
  assert.ok(
    'error' in
      validateQuery(
        { from: '', to: 'DEL', date: '2027-03-10', back: '', currency: 'USD' },
        '2026-12-06',
      ),
  );
});

test('filters to the requested airports', () => {
  const all = parseResults(load('one-way')).itineraries;
  const bom = matchingQuery(all, {
    from: ['JFK'],
    to: ['BOM'],
    date: '2027-03-10',
    back: null,
    currency: 'USD',
    ...D,
  });
  assert.equal(bom.length, 5);
  assert.ok(
    matchingQuery(all, {
      ...D,
      from: ['JFK'],
      to: ['BOM'],
      date: '',
      back: null,
      currency: 'USD',
      stops: 1,
    }).every((it) => it.legs.length === 1),
  );
  assert.equal(
    matchingQuery(all, {
      from: ['EWR'],
      to: ['BOM'],
      date: '2027-03-10',
      back: null,
      currency: 'USD',
      ...D,
    }).length,
    0,
  );
});

test('reads the booking options sample', () => {
  const b = parseBooking(load('booking-options'));
  assert.deepEqual(b.baggage, {
    together: ['1 free carry-on', '2 free checked bags'],
    departing: [],
    returning: [],
  });
  assert.equal(b.options.length, 10);
  assert.equal(b.options[0].together?.seller, 'Gulf Air');
  assert.equal(b.options[0].together?.airline, true);
  assert.equal(b.options[1].together?.price, 405);
  assert.ok(b.options.every((o) => o.together?.request && !o.departing));
  assert.equal(
    parseResults(load('one-way')).itineraries[0].bookingToken,
    load('booking-options').search_parameters.booking_token,
  );
});

test('only trusts Google Flights booking links', () => {
  assert.ok(isBookingUrl('https://www.google.com/travel/clk/f'));
  assert.ok(!isBookingUrl('http://www.google.com/travel/clk/f'));
  assert.ok(!isBookingUrl('https://www.google.com.evil.io/travel/clk/f'));
  assert.ok(!isBookingUrl('https://evil.io/travel/clk/f'));
  assert.ok(!isBookingUrl('javascript:alert(1)'));
  const b = parseBooking({
    booking_options: [
      {
        together: {
          booking_request: { url: 'https://evil.io/', post_data: 'u=1' },
        },
      },
      {},
    ],
  });
  assert.equal(b.options.length, 1); // an empty option is dropped
  assert.equal(b.options[0].together?.request, null);
  assert.equal(b.options[0].together?.seller, null);
});

test('reads separately ticketed options', () => {
  const ticket = (seller: string, price: number) => ({
    book_with: seller,
    price,
    baggage_prices: ['1 carry-on'],
    booking_request: {
      url: 'https://www.google.com/travel/clk/f',
      post_data: 'u=1',
    },
  });
  const b = parseBooking({
    baggage_prices: { departing: ['1 carry-on'], returning: ['No carry-on'] },
    booking_options: [
      {
        separate_tickets: true,
        together: { book_with: 'Delta and American', price: 303 },
        departing: ticket('Delta', 134),
        returning: ticket('American', 169),
      },
    ],
  });
  const o = b.options[0];
  assert.equal(o.together?.request, null);
  assert.equal(o.departing?.seller, 'Delta');
  assert.equal(o.returning?.price, 169);
  assert.ok(o.returning?.request);
  assert.deepEqual(b.baggage.returning, ['No carry-on']);
});

test('builds SerpApi parameters', () => {
  const q = {
    from: ['JFK', 'EWR'],
    to: ['DEL'],
    date: '2027-03-10',
    back: null,
    currency: 'AED' as const,
    ...D,
    adults: 2,
  };
  assert.deepEqual(serpParams(q), {
    engine: 'google_flights',
    hl: 'en',
    gl: 'us',
    currency: 'AED',
    travel_class: '1',
    adults: '2',
    stops: '0',
    departure_id: 'JFK,EWR',
    arrival_id: 'DEL',
    outbound_date: '2027-03-10',
    type: '2',
  });
  const rt = serpParams({ ...q, back: '2027-03-24' });
  assert.equal(rt.type, '1');
  assert.equal(rt.return_date, '2027-03-24');
});

test('turns SerpApi failures into plain messages', () => {
  assert.match(serpError(401, { error: 'Invalid API key.' })!, /rejected/);
  assert.match(
    serpError(429, { error: 'Your account has run out of searches.' })!,
    /no searches left/,
  );
  assert.match(serpError(429, {})!, /hourly/);
  assert.match(serpError(500, null)!, /could not complete/);
  assert.equal(
    serpError(200, {
      error: "Google Flights hasn't returned any results for this query.",
    }),
    null,
  );
  assert.equal(serpError(200, { best_flights: [] }), null);
});

test('builds an escaped booking form', () => {
  const html = bookingPage({
    url: 'https://www.google.com/travel/clk/f',
    postData: 'u=a"><script>x</script>&v=1+2',
  });
  assert.ok(!html.includes('<script>x'));
  assert.ok(html.includes('name="u" value="a&#34;&#62;&#60;script&#62;x'));
  assert.ok(html.includes('name="v" value="1 2"'));
  assert.ok(html.includes('action="https://www.google.com/travel/clk/f"'));
});

test('formats durations and day offsets', () => {
  assert.equal(formatMinutes(1340), '22h 20m');
  assert.equal(formatMinutes(120), '2h');
  assert.equal(formatMinutes(null), 'Duration unavailable');
  assert.equal(dayOffset('2027-03-10 11:55', '2027-03-11 20:45'), 1);
  assert.equal(dayOffset('2027-03-10 11:55', null), null);
});
