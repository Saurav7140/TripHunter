// The unlocked Persona page in its three styles (Settings > Appearance > Persona style):
// Document (A), Columns (B) and Map (E). All three draw the same model from vaultModel.
import { useEffect, useRef, useState } from 'react';
import { Download, FlaskConical, RotateCcw } from 'lucide-react';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/anton';
import '@fontsource-variable/hanken-grotesk';
import 'flag-icons/css/flag-icons.min.css';
import { COVERS, DOC_KINDS, expiry } from './saved';
import type {
  DocKind,
  Persona,
  PersonaDoc,
  PersonaField,
  PersonaKey,
} from './saved';
import countries from './countries.json';
import { LAND, MAP_CREDIT } from './worldDots';

const COUNTRY = new Map(
  (countries as [string, string, number, number][]).map((c) => [c[0], c]),
);
export const COUNTRIES = countries as [string, string, number, number][];
export const countryName = (code: string) => COUNTRY.get(code)?.[1] ?? '';

// 2027-05-02 as 2 May 2027.
export const day = (iso: string) =>
  iso
    ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '';

export type Fact = {
  label: string;
  value: string; // as shown now: masked, revealed or open
  key?: PersonaKey; // set when main can reveal or copy it
  secret: boolean; // masked until revealed
  warn?: boolean;
};
export type Card = {
  id: string; // the document's id
  shape: 'book' | 'foil' | 'card';
  kind: string;
  short: string;
  title: string;
  country: string;
  number: string;
  issued: string;
  expires: string;
  state: 'expired' | 'renew' | 'valid' | 'none';
  days: number | null;
  line: string; // Runs out in 136 days
  facts: Fact[];
  doc?: PersonaDoc;
  cover?: string; // passports: the cover colour
};
export type EditTarget =
  | 'you'
  | 'contact'
  | { doc: PersonaDoc }
  | { add: DocKind };

// Everything a style needs: the model plus the actions PersonaView wires to main.
export type Vault = {
  name: string;
  cards: Card[];
  you: Fact[];
  contact: Fact[];
  home: string; // the first passport's issuing country, the map's home pin
  warnings: Card[];
  allShown: boolean;
  lockMins: number;
  note: string | null;
  toggle: (key: PersonaKey) => void;
  copy: (key: PersonaKey) => void;
  toggleAll: () => void;
  edit: (t: EditTarget) => void;
  lock: () => void;
  exportBackup: () => void;
  restore: () => void;
  remove: () => void;
  sample?: () => void; // development builds only
};

const KIND_SHORT: Record<string, string> = {
  passport: 'passport',
  visa: 'visa',
  permit: 'permit',
  id: 'ID',
  other: 'ID',
};

const lineOf = (state: Card['state'], days: number | null, expires: string) =>
  state === 'none'
    ? 'Never runs out'
    : state === 'expired'
      ? `Ran out ${-days!} day${days === -1 ? '' : 's'} ago`
      : state === 'renew'
        ? `Runs out in ${days} day${days === 1 ? '' : 's'}`
        : `Good until ${day(expires)}`;

const fact = (
  label: string,
  value: string | undefined,
  key?: PersonaKey,
  secret = false,
  shown: Partial<Record<PersonaKey, string>> = {},
): Fact => ({
  label,
  value: (key && shown[key]) ?? value ?? '',
  key: value ? key : undefined,
  secret: secret && !!value,
});

// One document as a card; number is what to show (masked, revealed, or typed in the edit dialog).
export function docCard(
  d: PersonaDoc,
  number: string,
  today: string,
  shown: Partial<Record<PersonaKey, string>> = {},
): Card {
  const passport = d.kind === 'passport';
  const e = expiry(d.expires, today, passport);
  const kind = DOC_KINDS.find(([k]) => k === d.kind)?.[1] ?? 'Document';
  const key: PersonaKey = `doc:${d.id}`;
  const expires = {
    ...fact('Expires', d.expires ? day(d.expires) : 'Does not expire'),
    warn: e.state === 'expired' || e.state === 'renew',
  };
  return {
    id: d.id,
    shape: passport ? 'book' : d.kind === 'visa' ? 'foil' : 'card',
    cover: passport
      ? (COVERS.find(([k]) => k === d.cover) ?? COVERS[0])[2]
      : undefined,
    kind,
    short: d.country ? `${d.country} ${KIND_SHORT[d.kind]}` : kind,
    title: [kind, countryName(d.country)].filter(Boolean).join(' · '),
    country: d.country,
    number,
    issued: d.issued,
    expires: d.expires,
    state: e.state,
    days: e.days,
    line: lineOf(e.state, e.days, d.expires),
    facts: passport
      ? [
          fact('Passport number', d.number, key, true, shown),
          fact('Issuing country', countryName(d.country)),
          fact('Nationality', d.nationality),
          fact('Issued', day(d.issued)),
          expires,
        ]
      : [
          fact('Number', d.number, key, true, shown),
          fact('Type', d.type),
          fact('Issued', day(d.issued)),
          expires,
          ...(d.kind === 'visa'
            ? [
                fact(
                  'Entries',
                  d.entries && (d.entries === 'single' ? 'Single' : 'Multiple'),
                ),
              ]
            : []),
        ],
    doc: d,
  };
}

const ORDER = DOC_KINDS.map(([k]) => k as string);

// Builds the cards and fact lists from the masked view and what has been revealed.
export function vaultModel(
  view: Persona,
  shown: Partial<Record<PersonaKey, string>>,
  today: string,
) {
  const f = (k: PersonaField, label: string, secret = false) =>
    fact(label, view[k], k, secret, shown);
  // Passports first, then visas, permits and IDs, each kind in the order added.
  const cards = [...(view.docs ?? [])]
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
    .map((d) => docCard(d, shown[`doc:${d.id}`] ?? d.number, today, shown));
  return {
    name: view.name ?? '',
    cards,
    warnings: cards.filter((c) => c.state === 'renew' || c.state === 'expired'),
    home: cards.find((c) => c.shape === 'book')?.country ?? '',
    you: [
      f('name', 'Full legal name'),
      fact('Date of birth', view.dob, 'dob', true, shown),
      f('sex', 'Sex'),
      f('birthplace', 'Place of birth'),
    ].map((x) =>
      x.label === 'Date of birth' && shown.dob
        ? { ...x, value: day(shown.dob) }
        : x,
    ),
    contact: [
      f('mobile', 'Mobile', true),
      f('email', 'Email', true),
      f('address', 'Home address', true),
      f('emergencyName', 'Emergency contact', true),
      f('emergencyRelation', 'Relation'),
      f('emergencyPhone', 'Emergency phone', true),
      f('seat', 'Seat'),
      f('meal', 'Meal'),
    ],
  };
}

// Expiry said aloud on picker buttons, since the dots are visual only.
const warnOf = (c: Card) =>
  c.state === 'renew' || c.state === 'expired'
    ? `, ${c.line.toLowerCase()}`
    : '';

// Show and Copy under one value. Copy goes through main, which clears the clipboard later.
function Actions({ f, v, cls }: { f: Fact; v: Vault; cls: string }) {
  if (!f.key) return null;
  const key = f.key;
  return (
    <span className={cls}>
      {f.secret && (
        <button
          aria-label={`${f.value.includes('•') ? 'Show' : 'Hide'} ${f.label.toLowerCase()}`}
          onClick={() => v.toggle(key)}
        >
          {f.value.includes('•') ? 'Show' : 'Hide'}
        </button>
      )}
      <button
        aria-label={`Copy ${f.label.toLowerCase()}`}
        onClick={() => v.copy(key)}
      >
        Copy
      </button>
    </span>
  );
}

function FactGrid({
  facts,
  v,
  cols = 3,
  prefix,
}: {
  facts: Fact[];
  v: Vault;
  cols?: number;
  prefix: string;
}) {
  return (
    <dl
      className={`${prefix}-facts`}
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {facts.map((f) => (
        <div key={f.label}>
          <dt>{f.label}</dt>
          <dd className={f.value ? (f.warn ? 'warn' : '') : 'none'}>
            {f.value || 'Not added'}
          </dd>
          <Actions f={f} v={v} cls={`${prefix}-act`} />
        </div>
      ))}
    </dl>
  );
}

function VaultLinks({ v, cls }: { v: Vault; cls: string }) {
  return (
    <span className={cls}>
      <button onClick={v.exportBackup}>Export backup</button>
      <button onClick={v.restore}>Restore from a backup</button>
      <button onClick={v.remove}>Delete vault</button>
      {v.sample && (
        <button onClick={v.sample}>Fill with sample data (dev)</button>
      )}
    </span>
  );
}

const ASKS: Record<DocKind, string> = {
  passport: 'Number, nationality, issue and expiry',
  visa: 'Country, type, entries and expiry',
  permit: 'Country, type, number and expiry',
  id: 'Country, number and expiry',
  other: 'Any other travel ID',
};

// Every style's Add button: a menu of document kinds; picking one opens that kind's form.
export function AddMenu({
  v,
  place,
  box,
  className,
  label,
  children,
}: {
  v: Vault;
  place: 'below' | 'above' | 'below-end' | 'left';
  box?: string;
  className?: string;
  label?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const items = () => [
    ...ref.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]'),
  ];
  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const away = (e: PointerEvent) =>
      !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const more = v.cards.some((c) => c.shape === 'book');
  return (
    <span
      ref={ref}
      className={`pa-add ${box ?? ''}`}
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === 'Escape') {
          setOpen(false);
          ref.current?.querySelector('button')?.focus();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const list = items();
          const i = list.indexOf(document.activeElement as HTMLButtonElement);
          list[
            (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length
          ].focus();
        }
      }}
    >
      <button
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {children}
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Add a document"
          className={`pa-menu ${place}`}
        >
          {DOC_KINDS.map(([k, name]) => (
            <button
              key={k}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                v.edit({ add: k });
              }}
            >
              <span
                aria-hidden="true"
                className={`chip${k === 'passport' ? ' book' : ''}`}
                style={
                  k === 'passport'
                    ? undefined
                    : {
                        background:
                          LOOK[
                            k === 'visa'
                              ? 'foil'
                              : k === 'permit'
                                ? 'card'
                                : 'id'
                          ].chip,
                      }
                }
              />
              <span>
                <b>{k === 'passport' && more ? 'Another passport' : name}</b>
                <small>{ASKS[k]}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

const Note = ({ v }: { v: Vault }) =>
  v.note ? (
    <p className="persona-note" role="status">
      {v.note}
    </p>
  ) : (
    <span role="status" className="sr-only" />
  );

// ---- A · Document: the selected document drawn large, details beside it ----

const LOOK: Record<string, { paper: string; band: string; chip: string }> = {
  foil: { paper: '#eef3f6', band: '#1f4e79', chip: '#9fbcd4' },
  card: { paper: '#f3ede2', band: '#7a5c2a', chip: '#c9ad7d' },
  id: { paper: '#e9eee9', band: '#2f5d50', chip: '#8fb0a1' },
};
const lookOf = (c: Card) =>
  c.shape === 'foil'
    ? LOOK.foil
    : c.doc?.kind === 'permit'
      ? LOOK.card
      : LOOK.id;

function Globe() {
  return (
    <svg width="120" height="120" viewBox="-50 -50 100 100" aria-hidden="true">
      <circle r="44" fill="none" stroke="currentColor" strokeWidth="4" />
      <ellipse
        rx="20"
        ry="44"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
      />
      <path
        d="M-44 0H44M-38-22H38M-38 22H38"
        stroke="currentColor"
        strokeWidth="3"
      />
    </svg>
  );
}

export function DocObject({ c, name }: { c: Card; name: string }) {
  if (c.shape === 'book')
    return (
      <div className="pa-book" style={{ background: c.cover }}>
        <span className="spine" />
        <div>
          <span className="pa-book-country">
            {(countryName(c.country) || 'Passport').toUpperCase()}
          </span>
          <Globe />
          <span className="pa-book-word">PASSPORT</span>
        </div>
      </div>
    );
  const look = lookOf(c);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  // The flag is stretched into a ribbon; the small flag beside the name keeps its true shape.
  const flag = c.country ? `fi fi-${c.country.toLowerCase()}` : '';
  if (c.shape === 'foil')
    return (
      <div className="pa-visa">
        <span aria-hidden="true" className={`ribbon ${flag}`} />
        <div>
          <span className="kind">VISA</span>
          <span className="country">
            {flag && <span aria-hidden="true" className={flag} />}
            {countryName(c.country) || 'Visa'}
          </span>
          <dl>
            <div>
              <dt>Type</dt>
              <dd>{c.doc?.type || '—'}</dd>
            </div>
            <div>
              <dt>Entries</dt>
              <dd>
                {c.doc?.entries
                  ? c.doc.entries === 'single'
                    ? 'Single'
                    : 'Multiple'
                  : '—'}
              </dd>
            </div>
            <div>
              <dt>Visa number</dt>
              <dd>{c.number || '—'}</dd>
            </div>
            <div>
              <dt>Valid from</dt>
              <dd>{day(c.issued) || '—'}</dd>
            </div>
          </dl>
          <span className="until">
            <span>Valid until</span>
            <b>{day(c.expires) || '—'}</b>
          </span>
        </div>
      </div>
    );
  return (
    <div className="pa-card" style={{ background: look.paper }}>
      <div className="band" style={{ background: look.band }}>
        <span>{countryName(c.country) || c.kind}</span>
        <span>{c.kind}</span>
      </div>
      <div className="body">
        <span
          className="mono"
          style={{ color: look.band, background: look.chip + '66' }}
        >
          {initials || '—'}
        </span>
        <dl>
          <div>
            <dt>Number</dt>
            <dd>{c.number || '—'}</dd>
          </div>
          <div>
            <dt>Expires</dt>
            <dd>{c.expires ? day(c.expires) : 'Does not expire'}</dd>
          </div>
          <div>
            <dt>Holder</dt>
            <dd>{name || '—'}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

const STAMP: Record<string, string> = {
  renew: 'RENEW SOON',
  expired: 'EXPIRED',
};

export function PersonaDocument({ v }: { v: Vault }) {
  const [pick, setPick] = useState('');
  const cur = v.cards.find((c) => c.id === pick) ?? v.cards[0];
  // Two or more passports share one stacked tile; a switch on the stage picks between them.
  const books = v.cards.filter((c) => c.shape === 'book');
  const stack = books.length > 1;
  const worst =
    books.find((c) => c.state === 'expired') ??
    books.find((c) => c.state === 'renew') ??
    books[0];
  const tile = (c: Card) => (
    <button
      key={c.id}
      role="tab"
      aria-selected={c.id === cur?.id}
      aria-label={c.short + warnOf(c)}
      onClick={() => setPick(c.id)}
    >
      <span
        aria-hidden="true"
        className={`chip ${c.shape}${c.shape === 'foil' && c.country ? ` fi fi-${c.country.toLowerCase()}` : ''}`}
        style={
          c.shape === 'book'
            ? { background: c.cover }
            : c.shape === 'foil' && c.country
              ? undefined
              : { background: lookOf(c).chip }
        }
      />
      <span className="label">{c.short}</span>
      <span aria-hidden="true" className={`dot ${c.state}`} />
    </button>
  );
  return (
    <div className="pa">
      <section className="pa-stage" aria-label="Selected document">
        <div className="pa-show">
          {cur ? (
            <>
              {stack && cur.shape === 'book' && (
                <div className="pa-seg" role="group" aria-label="Passports">
                  {books.map((c) => (
                    <button
                      key={c.id}
                      aria-pressed={c.id === cur.id}
                      aria-label={c.short + warnOf(c)}
                      onClick={() => setPick(c.id)}
                    >
                      {c.country || 'Passport'}
                      <span aria-hidden="true" className={`dot ${c.state}`} />
                    </button>
                  ))}
                </div>
              )}
              <div className="pa-object">
                <DocObject c={cur} name={v.name} />
                {STAMP[cur.state] && (
                  <span className={`pa-stamp ${cur.state}`}>
                    {STAMP[cur.state]}
                  </span>
                )}
              </div>
              <p className={`pa-line ${cur.state}`}>{cur.line}</p>
              <p className="pa-title">{cur.title}</p>
            </>
          ) : (
            <>
              <p className="pa-line">No travel documents yet</p>
              <p className="pa-title">
                Persona works without them. Add one when a booking asks for it.
              </p>
              <AddMenu v={v} place="below" className="pa-primary">
                Add a document
              </AddMenu>
            </>
          )}
        </div>
        <div className="pa-picker" role="tablist" aria-label="Documents">
          {stack ? (
            <button
              role="tab"
              className="stack"
              aria-selected={cur?.shape === 'book'}
              aria-label={`Passports, ${books.length}${warnOf(worst)}`}
              onClick={() => cur?.shape !== 'book' && setPick(books[0].id)}
            >
              <span
                aria-hidden="true"
                className="chip stack"
                style={
                  {
                    '--front': books[0].cover,
                    '--back': books[1].cover,
                  } as React.CSSProperties
                }
              />
              <span className="label">Passports · {books.length}</span>
              <span aria-hidden="true" className={`dot ${worst.state}`} />
            </button>
          ) : (
            books.map(tile)
          )}
          {v.cards.filter((c) => c.shape !== 'book').map(tile)}
          <AddMenu v={v} place="above" label="Add a document">
            <span aria-hidden="true" className="chip add">
              +
            </span>
            <span className="label" aria-hidden="true">
              Add
            </span>
          </AddMenu>
        </div>
      </section>

      <div className="pa-side scroll">
        <div className="pa-head">
          <div>
            <h1 id="page-h">{v.name || 'Your Persona'}</h1>
            <p>
              Encrypted on this PC. Locks after {v.lockMins} idle minute
              {v.lockMins === 1 ? '' : 's'}.
            </p>
          </div>
          <span className="flex gap-2">
            <button className="pa-ghost" onClick={v.toggleAll}>
              {v.allShown ? 'Hide all' : 'Show all'}
            </button>
            <button className="pa-primary" onClick={v.lock}>
              Lock now
            </button>
          </span>
        </div>
        <Note v={v} />
        {cur && (
          <section aria-labelledby="pa-doc">
            <div className="pa-sec">
              <h2 id="pa-doc">{cur.title}</h2>
              <button onClick={() => v.edit({ doc: cur.doc! })}>Edit</button>
            </div>
            <FactGrid facts={cur.facts} v={v} prefix="pa" />
          </section>
        )}
        <section aria-labelledby="pa-you">
          <div className="pa-sec">
            <h2 id="pa-you">You</h2>
            <button onClick={() => v.edit('you')}>Edit</button>
          </div>
          <FactGrid facts={v.you} v={v} prefix="pa" />
        </section>
        <section aria-labelledby="pa-contact">
          <div className="pa-sec">
            <h2 id="pa-contact">Contact and preferences</h2>
            <button onClick={() => v.edit('contact')}>Edit</button>
          </div>
          <FactGrid facts={v.contact} v={v} prefix="pa" />
        </section>
        <section className="pa-backup" aria-labelledby="pa-backup">
          <h2 id="pa-backup">Backups</h2>
          <p>
            A backup file stays sealed with your passphrase. Restore it on this
            PC or another one.
          </p>
          <span className="flex flex-wrap gap-2.5">
            <button className="pa-primary" onClick={v.exportBackup}>
              <Download aria-hidden="true" size={16} />
              Export backup
            </button>
            <button className="pa-ghost" onClick={v.restore}>
              <RotateCcw aria-hidden="true" size={16} />
              Restore from a backup
            </button>
          </span>
        </section>
        <div className="pa-delete">
          <p>Delete removes your Persona from this PC for good.</p>
          <button onClick={v.remove}>Delete vault</button>
        </div>
        {v.sample && (
          <button className="pa-dev" onClick={v.sample}>
            <FlaskConical aria-hidden="true" size={14} />
            Fill with sample data (dev)
          </button>
        )}
      </div>
    </div>
  );
}

// ---- B · Columns: one loud flat column per document ----

const COLS = [
  ['#ff5c1f', '#111111'],
  ['#ffd23d', '#111111'],
  ['#262626', '#ffffff'],
  ['#c9d4cf', '#111111'],
  ['#8ec5ff', '#111111'],
  ['#f7a8c4', '#111111'],
];
const MON = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

function used(c: Card, today: string) {
  if (!c.issued || !c.expires) return null;
  const a = Date.parse(c.issued),
    b = Date.parse(c.expires);
  return b > a
    ? Math.max(0, Math.min(1, (Date.parse(today) - a) / (b - a)))
    : null;
}

export function PersonaColumns({ v, today }: { v: Vault; today: string }) {
  const [pick, setPick] = useState('');
  const cols = [
    ...v.cards.map((c, i) => ({
      id: c.id,
      card: c,
      bg: c.shape === 'book' ? '#2141d6' : COLS[i % COLS.length][0],
      ink: c.shape === 'book' ? '#ffffff' : COLS[i % COLS.length][1],
      spine: c.short.toUpperCase(),
      big: c.short.toUpperCase(),
    })),
    {
      id: 'you',
      card: null,
      bg: '#efe8d8',
      ink: '#111111',
      spine: 'YOU',
      big: 'YOU',
    },
    {
      id: 'contact',
      card: null,
      bg: '#1fae6f',
      ink: '#111111',
      spine: 'CONTACT',
      big: 'CONTACT',
    },
  ];
  const open = cols.find((c) => c.id === pick) ?? cols[0];
  return (
    <div className="pb">
      <div className="pb-head">
        <h1 id="page-h">{(v.name || 'Your Persona').toUpperCase()}</h1>
        <span className="flex flex-wrap items-center gap-2">
          {v.warnings.map((c) => (
            <button
              key={c.id}
              className={`pb-pill ${c.state}`}
              onClick={() => setPick(c.id)}
            >
              {c.short}:{' '}
              {c.state === 'renew' ? `${c.days} days left` : 'expired'}
            </button>
          ))}
          <button className="pb-pill ghost" onClick={v.toggleAll}>
            {v.allShown ? 'Hide all' : 'Show all'}
          </button>
          <button className="pb-pill light" onClick={v.lock}>
            Lock
          </button>
        </span>
      </div>
      <Note v={v} />
      <div className="pb-cols" role="tablist" aria-label="Persona">
        {cols.map((c) => {
          const on = c.id === open.id;
          const card = c.card;
          return (
            <div
              key={c.id}
              className={`pb-col${on ? ' open' : ''}`}
              style={{ background: c.bg, color: c.ink }}
            >
              {!on ? (
                <button
                  role="tab"
                  aria-selected="false"
                  aria-label={
                    card?.title ??
                    (c.id === 'you' ? 'You' : 'Contact and preferences')
                  }
                  onClick={() => setPick(c.id)}
                >
                  <span
                    aria-hidden="true"
                    className={`dot ${card?.state ?? ''}`}
                  />
                  <span className="spine">{c.spine}</span>
                  <span className="year">
                    {card
                      ? card.expires
                        ? card.expires.slice(0, 4)
                        : '∞'
                      : ''}
                  </span>
                </button>
              ) : (
                <section
                  role="tabpanel"
                  aria-label={
                    card?.title ??
                    (c.id === 'you' ? 'You' : 'Contact and preferences')
                  }
                >
                  <div className="pb-top">
                    <span>
                      {card?.title ??
                        (c.id === 'you' ? 'You' : 'Contact and preferences')}
                    </span>
                    <button
                      style={{ borderColor: c.ink }}
                      onClick={() =>
                        v.edit(
                          card
                            ? { doc: card.doc! }
                            : (c.id as 'you' | 'contact'),
                        )
                      }
                    >
                      Edit
                    </button>
                  </div>
                  <h2>{c.big}</h2>
                  {card ? (
                    <>
                      {card.facts[0].value && (
                        <div className="pb-num">
                          <span>{card.facts[0].value}</span>
                          {card.facts[0].key && (
                            <>
                              <button
                                style={{ background: c.ink, color: c.bg }}
                                onClick={() => v.toggle(card.facts[0].key!)}
                              >
                                {card.facts[0].value.includes('•')
                                  ? 'Show'
                                  : 'Hide'}
                              </button>
                              <button
                                style={{ borderColor: c.ink }}
                                onClick={() => v.copy(card.facts[0].key!)}
                              >
                                Copy
                              </button>
                            </>
                          )}
                        </div>
                      )}
                      {(() => {
                        const u = used(card, today);
                        return u === null ? null : (
                          <div className="pb-life">
                            <div
                              role="img"
                              aria-label={`${Math.round(u * 100)}% of its validity used`}
                              style={{
                                background:
                                  c.ink === '#ffffff'
                                    ? 'rgba(255,255,255,.22)'
                                    : 'rgba(0,0,0,.16)',
                              }}
                            >
                              <span
                                style={{
                                  width: `${Math.round(u * 100)}%`,
                                  background: c.ink,
                                }}
                              />
                            </div>
                            <p>
                              <span>Issued {day(card.issued)}</span>
                              <span>{Math.round(u * 100)}% used</span>
                              <span>Ends {day(card.expires)}</span>
                            </p>
                          </div>
                        );
                      })()}
                      <div className="pb-big">
                        <FactGrid
                          facts={card.facts.slice(1).filter(
                            // the validity bar already shows both dates
                            (f) =>
                              used(card, today) === null ||
                              (f.label !== 'Issued' && f.label !== 'Expires'),
                          )}
                          v={v}
                          cols={2}
                          prefix="pb"
                        />
                      </div>
                      {card.state !== 'none' && (
                        <span className={`pb-sticker ${card.state}`}>
                          <b>
                            {card.state === 'renew'
                              ? card.days
                              : card.state === 'expired'
                                ? 'EXPIRED'
                                : card.expires.slice(0, 4)}
                          </b>
                          <small>
                            {card.state === 'renew'
                              ? 'DAYS LEFT'
                              : card.state === 'expired'
                                ? day(card.expires).toUpperCase()
                                : `GOOD UNTIL ${MON[Number(card.expires.slice(5, 7)) - 1]}`}
                          </small>
                        </span>
                      )}
                    </>
                  ) : c.id === 'you' ? (
                    <div className="pb-big">
                      <FactGrid facts={v.you} v={v} cols={2} prefix="pb" />
                    </div>
                  ) : (
                    <>
                      <div className="pb-prefs">
                        {v.contact.slice(4).map((f) => (
                          <div key={f.label}>
                            <span>{f.label}</span>
                            <b>{(f.value || 'Not added').toUpperCase()}</b>
                          </div>
                        ))}
                      </div>
                      <div className="pb-mid">
                        <FactGrid
                          facts={v.contact.slice(0, 4)}
                          v={v}
                          cols={2}
                          prefix="pb"
                        />
                      </div>
                      <VaultLinks v={v} cls="pb-vault" />
                    </>
                  )}
                </section>
              )}
            </div>
          );
        })}
        <AddMenu
          v={v}
          place="left"
          box="pb-addbox"
          className="pb-add"
          label="Add a document"
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </AddMenu>
      </div>
    </div>
  );
}

// ---- E · Map: where the documents reach, from home ----

const TOP = 75,
  H = 132; // LAND covers 75N to 57S
const INK: Record<Card['state'], string> = {
  renew: '#c2560c',
  expired: '#b42318',
  valid: '#17734a',
  none: '#0f1f19',
};

export function PersonaMap({ v }: { v: Vault }) {
  const [pick, setPick] = useState('');
  const cur = v.cards.find((c) => c.id === pick) ?? v.cards[0];
  const at = (code: string) => {
    const c = COUNTRY.get(code);
    return c ? { x: c[3] + 180, y: TOP - c[2] } : null;
  };
  const home = at(v.home);
  const places = [
    ...new Set(v.cards.map((c) => c.country).filter((c) => at(c))),
  ];
  // Chips start beside their pin and step down past any chip already placed (in % of the map).
  const placed: { x: number; y: number }[] = [];
  const chips = v.cards.flatMap((c) => {
    const p = at(c.country);
    if (!p) return [];
    const right = p.x / 360 < 0.68;
    // ex: the chip edge nearest its pin; x: its estimated left edge, for the overlap check
    const ex = (p.x / 360) * 100 + (right ? 1.4 : -1.4),
      x = right ? ex : ex - 17,
      y0 = (p.y / H) * 100 - 4;
    let y = y0;
    while (placed.some((q) => Math.abs(q.x - x) < 17 && Math.abs(q.y - y) < 10))
      y += 10.5;
    placed.push({ x, y });
    return [{ c, p, ex, y, right, moved: y !== y0 }];
  });
  const unplaced = v.cards.filter((c) => !at(c.country));
  const countryCount = new Set(v.cards.map((c) => c.country).filter(Boolean))
    .size;
  const passports = v.cards
    .filter((c) => c.shape === 'book')
    .map((c) => countryName(c.country))
    .filter(Boolean);
  return (
    <div className="pe">
      <div className="pe-bar">
        <div>
          <h1 id="page-h">{v.name || 'Your Persona'}</h1>
          <p>
            {[
              passports.length &&
                `${passports.join(' and ')} passport${passports.length > 1 ? 's' : ''}`,
              countryCount > 0 &&
                `documents for ${countryCount} place${countryCount === 1 ? '' : 's'}`,
              v.warnings.length
                ? `${v.warnings.length} need${v.warnings.length === 1 ? 's' : ''} you`
                : '',
            ]
              .filter(Boolean)
              .join(', ')
              .replace(/^./, (s) => s.toUpperCase())}
            .
          </p>
        </div>
        <span className="flex flex-wrap items-center gap-2">
          <button className="pe-btn" onClick={v.toggleAll}>
            {v.allShown ? 'Hide all' : 'Show all'}
          </button>
          <AddMenu v={v} place="below-end" className="pe-btn">
            Add a document
          </AddMenu>
          <button className="pe-btn dark" onClick={v.lock}>
            Lock
          </button>
        </span>
      </div>
      <Note v={v} />
      <div className="pe-map">
        <svg
          viewBox={`0 0 360 ${H}`}
          role="img"
          aria-label={`World map of your documents: ${places.map(countryName).join(', ') || 'none placed yet'}`}
        >
          <path
            d={LAND}
            stroke="#c3cdc6"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
          {home &&
            places
              .filter((code) => code !== v.home)
              .map((code) => {
                const p = at(code)!,
                  d = Math.hypot(p.x - home.x, p.y - home.y);
                const c = v.cards.find((x) => x.country === code)!;
                const sel = cur?.country === code;
                return (
                  <path
                    key={code}
                    className="pe-arc"
                    d={`M${home.x} ${home.y} Q${(home.x + p.x) / 2} ${(home.y + p.y) / 2 - d * 0.32} ${p.x} ${p.y}`}
                    fill="none"
                    stroke={INK[c.state]}
                    strokeWidth={sel ? 1.2 : 0.75}
                    strokeLinecap="round"
                  />
                );
              })}
          {chips
            .filter((k) => k.moved)
            .map(({ c, p, ex, y }) => (
              <line
                key={c.id}
                x1={p.x}
                y1={p.y}
                x2={(ex / 100) * 360}
                y2={((y + 4) / 100) * H}
                stroke={INK[c.state]}
                strokeWidth="0.5"
                strokeDasharray="1.2 1"
              />
            ))}
        </svg>
        {places.map((code) => {
          const p = at(code)!,
            state =
              code === v.home
                ? 'none'
                : v.cards.find((c) => c.country === code)!.state;
          return (
            <span
              key={code}
              aria-hidden="true"
              className="pe-pin"
              style={{
                left: `${(p.x / 360) * 100}%`,
                top: `${(p.y / H) * 100}%`,
                background: INK[state],
              }}
            />
          );
        })}
        <div role="tablist" aria-label="Documents">
          {chips.map(({ c, ex, y, right }) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={c.id === cur?.id}
              className="pe-chip"
              style={
                right
                  ? { left: `${ex}%`, top: `${y}%` }
                  : { right: `${100 - ex}%`, top: `${y}%` }
              }
              onClick={() => setPick(c.id)}
            >
              <span aria-hidden="true" style={{ background: INK[c.state] }} />
              <b>{c.short}</b>
              {c.state === 'valid'
                ? `to ${day(c.expires).split(' ').slice(1).join(' ')}`
                : c.state === 'none'
                  ? 'No expiry'
                  : c.state === 'renew'
                    ? `${c.days} days left`
                    : 'Expired'}
            </button>
          ))}
        </div>
        {unplaced.length > 0 && (
          <div className="pe-unplaced">
            <span>No country set:</span>
            {unplaced.map((c) => (
              <button
                key={c.id}
                className="pe-chip static"
                aria-pressed={c.id === cur?.id}
                onClick={() => setPick(c.id)}
              >
                <span aria-hidden="true" style={{ background: INK[c.state] }} />
                <b>{c.short}</b>
              </button>
            ))}
          </div>
        )}
        <span className="pe-legend">
          <span>
            <i style={{ background: INK.valid }} />
            Valid
          </span>
          <span>
            <i style={{ background: INK.renew }} />
            Renew soon
          </span>
          <span>
            <i style={{ background: INK.expired }} />
            Expired
          </span>
        </span>
      </div>
      <div className="pe-panels">
        <section className="pe-doc" aria-labelledby="pe-doc">
          {cur ? (
            <>
              <div className="pe-sec">
                <div>
                  <h2 id="pe-doc">{cur.title}</h2>
                  <span style={{ color: INK[cur.state] }}>{cur.line}</span>
                </div>
                <button onClick={() => v.edit({ doc: cur.doc! })}>Edit</button>
              </div>
              <FactGrid facts={cur.facts} v={v} prefix="pe" />
            </>
          ) : (
            <div className="pe-sec">
              <h2 id="pe-doc">No travel documents yet</h2>
              <AddMenu v={v} place="below-end">
                Add a document
              </AddMenu>
            </div>
          )}
        </section>
        <section className="pe-side" aria-labelledby="pe-you">
          <div className="pe-sec">
            <h2 id="pe-you">You</h2>
            <button onClick={() => v.edit('you')}>Edit</button>
          </div>
          <FactGrid facts={v.you} v={v} cols={2} prefix="pe" />
        </section>
        <section className="pe-side" aria-labelledby="pe-contact">
          <div className="pe-sec">
            <h2 id="pe-contact">Contact and preferences</h2>
            <button onClick={() => v.edit('contact')}>Edit</button>
          </div>
          <FactGrid facts={v.contact} v={v} cols={2} prefix="pe" />
          <VaultLinks v={v} cls="pe-vault" />
        </section>
      </div>
      <p className="pe-credit">{MAP_CREDIT}</p>
    </div>
  );
}
