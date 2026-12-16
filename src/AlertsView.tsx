// Alerts, design A ("Glide path"): flights with a price alert and their fare history, and a side rail
// with the latest alerts, where alerts go and the searches background checks use.
import { useEffect, useState } from 'react';
import {
  Check as Tick,
  ChevronRight,
  Mail,
  Monitor,
  Moon,
  Send,
  Smartphone,
  X,
} from 'lucide-react';
import {
  capEnd,
  expired,
  groupOf,
  lastCheck,
  monthOf,
  scaleOf,
  searchesPerCheck,
} from './saved';
import type { AlertLog, Check, MonitorState, Saved } from './saved';
import type { Section } from './SettingsView';
import { BudgetForm, kindOf, routeOf } from './SavedView';
import { airlinesOf, money, time } from './Results';
import { ErrorLine, useTask } from './Page';

type Group = ReturnType<typeof groupOf>;

const today = () => new Date().toLocaleDateString('en-CA');
const local = (t: string | number) => new Date(t).toLocaleString('sv-SE'); // YYYY-MM-DD HH:MM:SS, local time
const clock = (t: string | number) => time(local(t).slice(0, 16));
const hm = (t: string) => time(`0000-00-00 ${t}`);
const dayOf = (t: string | number) =>
  new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const isToday = (t: string | number) => local(t).slice(0, 10) === today();
// 14:14 today, otherwise 9 Dec, 14:14.
const short = (t: string | number) =>
  isToday(t) ? clock(t) : `${dayOf(t)}, ${clock(t)}`;
// Today, 07:00 or Sat 5 Dec, 14:14.
const stamp = (t: string | number) =>
  `${isToday(t) ? 'Today' : new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${clock(t)}`;
// $6 under $500, at $500, $36 over $380
const gap = (diff: number, budget: number, cur: string | null) =>
  diff === 0
    ? `at ${money(budget, cur)}`
    : `${money(Math.abs(diff), cur)} ${diff < 0 ? 'under' : 'over'} ${money(budget, cur)}`;
const searches = (n: number) => `${n} search${n === 1 ? '' : 'es'}`;
const flightsOf = (s: Saved) =>
  [...s.out.legs, ...(s.ret?.legs ?? [])]
    .map((l) => l.flightNumber)
    .join(' · ');
const stopsText = (s: Saved) => {
  const n = s.out.layovers.length;
  return n ? `${n} stop${n > 1 ? 's' : ''}` : 'Nonstop';
};

// sendTo's lines (alerts.ts): "<Name>: sent" or "<Name>: failed, <why>". Anything else is a note.
const LABEL: Record<string, string> = {
  Desktop: 'Desktop',
  ntfy: 'Phone push',
  Email: 'Email',
  Telegram: 'Telegram',
};
function deliveries(results: string[]) {
  const chips: { label: string; ok: boolean; why: string }[] = [];
  const notes: string[] = [];
  for (const r of results) {
    const m =
      /^(Desktop|ntfy|Email|Telegram): (sent|failed)(?:, ([\s\S]*))?$/.exec(r);
    if (m)
      chips.push({
        label: `${LABEL[m[1]]}${m[2] === 'failed' ? ' failed' : ''}`,
        ok: m[2] === 'sent',
        why: m[3] ?? '',
      });
    else notes.push(r);
  }
  return { chips, notes };
}

// What a watched flight shows: its live checks (sample fares are never charted) and the facts drawn from them.
function infoOf(s: Saved, log: AlertLog[], low: boolean) {
  const checks = s.checks.filter((c) => !c.sample);
  const last = checks.at(-1) ?? null;
  const seen = checks.filter((c) => c.price !== null);
  const lowest = seen.reduce<Check | null>(
    (a, c) => (!a || c.price! < a.price! ? c : a),
    null,
  );
  const alert = log.find((l) => l.saved === s.id) ?? null; // newest first
  const cur = last?.currency ?? s.form.currency;
  const diff =
    last?.price != null && s.budget !== null ? last.price - s.budget : null;
  return {
    s,
    checks,
    last,
    lastSeen: seen.at(-1) ?? null,
    lowest,
    alert,
    cur,
    diff,
    group: groupOf(s, low),
  };
}
type Info = ReturnType<typeof infoOf>;

// Midnights between t0 and t1, at most about 7 of them; the first time if none.
function dayTicks(t0: number, t1: number) {
  const d = new Date(t0);
  d.setHours(24, 0, 0, 0);
  const every = Math.max(1, Math.ceil((t1 - t0) / 864e5 / 7));
  const out: number[] = [];
  for (let k = 0; d.getTime() <= t1; k++, d.setDate(d.getDate() + 1))
    if (k % every === 0) out.push(d.getTime());
  return out.length ? out : [t0];
}

// x by check time, y on a round scale that includes the budget; the line breaks where the flight was missing.
function plot(
  checks: Check[],
  budget: number | null,
  [x0, x1, y0, y1]: number[],
) {
  const vals = checks.flatMap((c) => (c.price === null ? [] : [c.price]));
  const { lo, hi, step } = scaleOf(budget === null ? vals : [...vals, budget]);
  const ts = checks.map((c) => Date.parse(c.at));
  const [t0, t1] = [ts[0], ts.at(-1)!];
  const xt = (t: number) =>
    t1 > t0 ? x0 + ((t - t0) / (t1 - t0)) * (x1 - x0) : x1;
  const x = (i: number) => xt(ts[i]);
  const y = (v: number) => y0 + (1 - (v - lo) / (hi - lo)) * (y1 - y0);
  let d = '';
  checks.forEach((c, i) => {
    if (c.price !== null)
      d += `${checks[i - 1]?.price != null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(c.price).toFixed(1)}`;
  });
  let dot = checks.length - 1;
  while (checks[dot].price === null) dot--;
  return {
    x,
    xt,
    y,
    d,
    lo,
    hi,
    step,
    t0,
    t1,
    dot,
    by: budget === null ? null : y(budget),
  };
}

function chartLabel(f: Info) {
  return `${f.s.out.legs.map((l) => l.flightNumber).join(' · ')}: fare at each of ${f.checks.length} checks${f.lowest ? `, lowest ${money(f.lowest.price, f.cur)}` : ''}${f.s.budget !== null ? `, budget ${money(f.s.budget, f.cur)}` : ''}`;
}

// The checked fare's last point: filled, or hollow when the flight was missing from the latest check.
function Dot({
  cx,
  cy,
  missing,
  r,
}: {
  cx: number;
  cy: number;
  missing: boolean;
  r: number;
}) {
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill={missing ? 'var(--card)' : 'var(--teal)'}
      stroke={missing ? 'var(--muted-foreground)' : 'var(--card)'}
      strokeWidth="2"
    />
  );
}

function Spark({ f }: { f: Info }) {
  const p = plot(f.checks, f.s.budget, [5, 277, 4, 44]);
  return (
    <svg
      width="282"
      height="48"
      viewBox="0 0 282 48"
      role="img"
      aria-label={chartLabel(f)}
      className="block overflow-visible"
    >
      {p.by !== null && (
        <>
          <rect
            x="0"
            y={p.by}
            width="282"
            height={44 - p.by}
            rx="3"
            fill="var(--accent)"
          />
          <line
            x1="0"
            x2="282"
            y1={p.by}
            y2={p.by}
            stroke="var(--muted-foreground)"
            strokeDasharray="4 3"
          />
        </>
      )}
      <path
        d={p.d}
        fill="none"
        stroke="var(--muted-foreground)"
        strokeOpacity="0.75"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <Dot
        cx={p.x(p.dot)}
        cy={p.y(f.checks[p.dot].price!)}
        missing={f.last?.price === null}
        r={4.5}
      />
    </svg>
  );
}

function BigChart({ f }: { f: Info }) {
  const [hov, setHov] = useState<number | null>(null);
  const { checks, cur } = f;
  const budget = f.s.budget;
  const p = plot(checks, budget, [46, 508, 24, 124]);
  const ticks: number[] = [];
  for (let v = p.lo; v <= p.hi; v += p.step) ticks.push(v);
  // The latest alert's check: the last fare seen at or before it.
  const a = f.alert
    ? checks.findLastIndex(
        (c) => c.price !== null && Date.parse(c.at) <= Date.parse(f.alert!.at),
      )
    : -1;
  const h = hov === null ? null : checks[hov];
  return (
    <div
      className="relative h-[150px] w-[520px] flex-none"
      onMouseLeave={() => setHov(null)}
    >
      <svg
        width="520"
        height="150"
        viewBox="0 0 520 150"
        role="img"
        aria-label={chartLabel(f)}
        className="block overflow-visible text-muted-foreground"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const mx = ((e.clientX - r.left) * 520) / r.width;
          let best = 0;
          checks.forEach((_, i) => {
            if (Math.abs(p.x(i) - mx) < Math.abs(p.x(best) - mx)) best = i;
          });
          setHov(best);
        }}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line
              x1="46"
              x2="508"
              y1={p.y(v)}
              y2={p.y(v)}
              stroke="var(--line-soft)"
            />
            <text
              x="40"
              y={p.y(v) + 4}
              textAnchor="end"
              fontSize="11.5"
              fill="currentColor"
            >
              {money(v, cur)}
            </text>
          </g>
        ))}
        {dayTicks(p.t0, p.t1).map((t) => (
          <text
            key={t}
            x={p.xt(t)}
            y="146"
            textAnchor="middle"
            fontSize="11.5"
            fill="currentColor"
          >
            {dayOf(t)}
          </text>
        ))}
        {p.by !== null && (
          <>
            <rect
              x="46"
              y={p.by}
              width="462"
              height={124 - p.by}
              fill="var(--accent)"
            />
            <line
              x1="46"
              x2="508"
              y1={p.by}
              y2={p.by}
              stroke="currentColor"
              strokeDasharray="4 3"
            />
            <text
              x="52"
              y={p.by - 6}
              fontSize="11.5"
              fontWeight="600"
              fill="currentColor"
            >
              Budget {money(budget, cur)}
            </text>
          </>
        )}
        {a >= 0 && (
          <>
            <line
              x1={p.x(a)}
              x2={p.x(a)}
              y1="16"
              y2={p.y(checks[a].price!) - 7}
              stroke="currentColor"
            />
            <text
              x={p.x(a)}
              y="11"
              textAnchor={p.x(a) > 200 ? 'end' : 'start'}
              fontSize="11.5"
              fontWeight="600"
              fill="var(--ink)"
            >
              Alerted at {money(checks[a].price, cur)}
            </text>
          </>
        )}
        {hov !== null && (
          <line
            x1={p.x(hov)}
            x2={p.x(hov)}
            y1="24"
            y2="124"
            stroke="currentColor"
            strokeOpacity="0.5"
          />
        )}
        <path
          d={p.d}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.75"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <Dot
          cx={p.x(p.dot)}
          cy={p.y(checks[p.dot].price!)}
          missing={f.last?.price === null}
          r={5}
        />
      </svg>
      {h && (
        <span
          className="pointer-events-none absolute rounded-md border bg-card px-2 py-1 text-xs whitespace-nowrap shadow-sm"
          style={{
            left: Math.min(Math.max(p.x(hov!) - 75, 0), 370),
            top: Math.max((h.price === null ? 60 : p.y(h.price)) - 38, 0),
          }}
        >
          {stamp(h.at)} ·{' '}
          {h.price === null
            ? 'not in that check’s results'
            : money(h.price, h.currency)}
        </span>
      )}
    </div>
  );
}

const PILL =
  'inline-flex h-[22px] items-center rounded-full px-[9px] text-xs font-semibold whitespace-nowrap';
const PILLS = {
  good: `${PILL} bg-accent text-foreground`,
  needs: `${PILL} bg-(--amber-bg) text-(--amber-ink)`,
  plain: `${PILL} bg-secondary text-muted-foreground`,
};

function Row({
  f,
  live,
  low,
  monitor,
  first,
  open,
  editing,
  onToggle,
  onEdit,
  onEdited,
  onView,
  onReload,
}: {
  f: Info;
  live: boolean;
  low: boolean;
  monitor: boolean;
  first: boolean;
  open: boolean;
  editing: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onEdited: (saved: boolean) => void;
  onView: () => void; // opens it in Saved
  onReload: () => void;
}) {
  const { s, last, lastSeen, lowest, alert, cur, diff, group } = f;
  const { busy, error, run } = useTask();
  const act = async (patch: { bookmarked?: boolean; watch?: boolean }) => {
    const ok = await run('row', () =>
      window.triphunter.updateSaved(s.id, patch),
    );
    if (ok !== undefined) onReload();
  };
  const sample = lastCheck(s);
  const chart = f.checks.some((c) => c.price !== null);
  const missing = last?.price === null;
  const route = s.kind === 'pair' ? routeOf(s).replace('→', '⇄') : routeOf(s);
  const body = `w-${s.id}`;

  let fare = '–';
  let sub = '';
  let note = '';
  let pill = { text: 'Watching', st: PILLS.plain };
  if (s.error) pill = { text: 'Check failing', st: PILLS.needs };
  else if (group === 'under') pill = { text: 'Under budget', st: PILLS.good };
  else if (group === 'needs' && !missing)
    pill = { text: 'No budget', st: PILLS.needs };
  if (missing) {
    fare = 'Not found';
    sub = lastSeen
      ? `Last ${money(lastSeen.price, cur)} · ${dayOf(lastSeen.at)}`
      : 'never in results';
    pill = { text: 'Not in results', st: PILLS.needs };
    note = `Checked ${short(last!.at)}`;
  } else if (last) {
    fare = money(last.price, cur);
    sub =
      diff !== null
        ? gap(diff, s.budget!, cur)
        : s.budget !== null
          ? ''
          : low
            ? 'alerts on new lows'
            : 'No budget set';
    note = s.error
      ? `Tried ${short(s.tried ?? last.at)}`
      : alert && group === 'under'
        ? `Alerted ${short(alert.sent ?? alert.at)}`
        : lowest && lowest.price! < last.price!
          ? `Low ${money(lowest.price, cur)} · ${dayOf(lowest.at)}`
          : '';
  } else {
    // No live check yet: the fare from when it was saved, which may be sample data.
    fare = sample ? money(sample.price, sample.currency) : '–';
    sub = sample?.sample ? 'sample fare' : 'not checked yet';
    note = s.budget === null ? 'No budget' : `Budget ${money(s.budget, cur)}`;
  }
  if (!live) pill = { text: 'Sample data', st: PILLS.plain };
  const setBudget = live && !low && s.budget === null && !s.error && !missing;

  const facts: [string, string][] = [
    [
      'Fare now',
      !last
        ? 'Not checked yet'
        : missing
          ? 'Not in the last check’s results'
          : `${money(last.price, cur)}${diff === null ? '' : `, ${gap(diff, s.budget!, cur)} budget`}`,
    ],
    [
      'Lowest seen',
      lowest
        ? `${money(lowest.price, cur)}, ${isToday(lowest.at) ? 'today' : dayOf(lowest.at)}`
        : '–',
    ],
    [
      'Alert',
      alert
        ? alert.held && !alert.sent
          ? 'Held for quiet hours'
          : `Sent ${stamp(alert.sent ?? alert.at)}`
        : !low && s.budget === null
          ? 'None: no budget set'
          : 'Not yet',
    ],
    ['Each check', searches(searchesPerCheck(s))],
  ];
  if (s.error) facts.push(['Last check', `Failed: ${s.error}`]);

  return (
    <li className={first ? '' : 'border-t border-(--line-soft)'}>
      <div className="grid grid-cols-[minmax(0,1fr)_282px_minmax(112px,auto)_128px] items-center gap-5 py-[11px] pr-5 pl-3">
        <button
          className="-my-1.5 flex min-w-0 items-start gap-2 rounded-lg border-0 bg-transparent px-2 py-1.5 text-left hover:bg-accent"
          aria-expanded={open}
          aria-controls={body}
          onClick={onToggle}
        >
          <ChevronRight
            size={16}
            aria-hidden="true"
            className="mt-0.5 flex-none text-muted-foreground transition-transform duration-150"
            style={{ transform: open ? 'rotate(90deg)' : undefined }}
          />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <span className="head text-base leading-5">{route}</span>
              {!s.bookmarked && (
                <span className={PILLS.needs}>Not in Saved</span>
              )}
            </span>
            <span className="text-[13px] leading-[18px]">
              {flightsOf(s)} · {airlinesOf(s.out)}
            </span>
            <span className="text-[12.5px] leading-[17px] text-muted-foreground">
              {kindOf(s)} · {stopsText(s)}
            </span>
          </span>
        </button>
        {chart ? (
          <Spark f={f} />
        ) : (
          <span className="flex h-12 w-[282px] items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
            {!live
              ? 'Live checks will draw the fare here'
              : monitor
                ? 'Not checked yet'
                : 'Not checked yet: checks are off'}
          </span>
        )}
        <span className="flex flex-col items-end gap-0.5 text-right">
          <span
            className={
              missing && live
                ? 'text-[15px] leading-6 font-semibold text-muted-foreground'
                : `head text-xl leading-6${last ? '' : ' text-muted-foreground'}`
            }
          >
            {fare}
          </span>
          <span
            className={`text-[12.5px] whitespace-nowrap ${live && group === 'under' && !s.error ? 'font-semibold text-(--teal)' : 'text-muted-foreground'}`}
          >
            {sub}
          </span>
        </span>
        <span className="flex flex-col items-start gap-[5px]">
          <span className={pill.st} title={s.error ?? undefined}>
            {pill.text}
          </span>
          {setBudget ? (
            <button
              className="h-[26px] rounded-md border bg-card px-2.5 font-semibold"
              style={{ fontSize: 12 }}
              onClick={onEdit}
            >
              Set budget
            </button>
          ) : (
            <span className="text-xs text-muted-foreground">{note}</span>
          )}
        </span>
      </div>

      {open && (
        <div id={body} className="flex flex-wrap gap-8 pr-5 pb-4 pl-10">
          {chart ? (
            <BigChart f={f} />
          ) : (
            <p className="m-0 w-[520px] text-[13px] text-muted-foreground">
              {!live
                ? 'Sample fares are never checked or charted. Switch to live fares in Settings to start watching.'
                : 'The fare history starts with the first check.'}
            </p>
          )}
          <div className="flex min-w-[220px] flex-1 flex-col gap-2 pt-[18px]">
            {facts.map(([l, v]) => (
              <div key={l} className="flex gap-3 text-[13px] leading-[18px]">
                <span className="w-[84px] flex-none text-muted-foreground">
                  {l}
                </span>
                <span className="font-semibold">{v}</span>
              </div>
            ))}
            {editing ? (
              <BudgetForm
                id={s.id}
                budget={s.budget}
                cur={cur}
                adults={s.form.adults ?? 1}
                submit={(budget) =>
                  window.triphunter.updateSaved(s.id, { budget })
                }
                onDone={onEdited}
              />
            ) : (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {s.bookmarked ? (
                  <button className="primary" onClick={onView}>
                    View flight
                  </button>
                ) : (
                  <button
                    className="primary"
                    disabled={!!busy}
                    onClick={() => act({ bookmarked: true })}
                  >
                    Save flight
                  </button>
                )}
                <button className="ghost" onClick={onEdit}>
                  {s.budget === null ? 'Set budget' : 'Change budget'}
                </button>
                <button
                  className="ghost"
                  disabled={!!busy}
                  onClick={() => act({ watch: false })}
                >
                  Stop alert
                </button>
              </div>
            )}
            <ErrorLine text={error} />
          </div>
        </div>
      )}
    </li>
  );
}

function LatestAlerts({ log, saved }: { log: AlertLog[]; saved: Saved[] }) {
  const [all, setAll] = useState(false);
  const month = monthOf(new Date());
  const n = log.filter((l) => monthOf(new Date(l.at)) === month).length;
  const shown = all ? log : log.slice(0, 2);
  return (
    <section aria-labelledby="log-h" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 id="log-h">Latest alerts</h2>
        <span className="text-xs text-muted-foreground">
          {log.length
            ? `${n} in ${new Date().toLocaleDateString('en-GB', { month: 'long' })}`
            : 'None yet'}
        </span>
      </div>
      {log.length === 0 ? (
        <p className="m-0 rounded-[10px] border border-dashed px-4 py-3.5 text-[13px] leading-[19px] text-muted-foreground">
          No alerts yet. When a watched fare reaches your budget, it shows here
          with where the alert went.
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
          {shown.map((l) => {
            const { chips, notes } = deliveries(l.results);
            if (l.sent)
              notes.push(`Found at ${short(l.at)}, held for quiet hours.`);
            if (l.saved && !saved.find((s) => s.id === l.saved)?.watch)
              notes.push('No longer watched.');
            return (
              <li
                key={l.at}
                className="flex flex-col gap-[3px] border-b border-(--line-soft) pb-3.5"
              >
                <span className="text-xs text-muted-foreground">
                  {stamp(l.sent ?? l.at)}
                </span>
                {l.title && (
                  <strong className="text-sm font-semibold">{l.title}</strong>
                )}
                <span className="text-[13px] leading-[18px]">
                  {l.detail ?? l.text}
                </span>
                {chips.length > 0 && (
                  <span className="mt-[5px] flex flex-wrap gap-1.5">
                    {chips.map((c) => (
                      <span
                        key={c.label}
                        title={c.why || undefined}
                        className={`${PILL} gap-1 px-2 ${c.ok ? 'bg-secondary text-foreground' : 'bg-(--danger-soft) text-destructive'}`}
                      >
                        {c.ok ? (
                          <Tick size={12} strokeWidth={3} aria-hidden="true" />
                        ) : (
                          <X size={12} strokeWidth={3} aria-hidden="true" />
                        )}
                        {c.label}
                      </span>
                    ))}
                  </span>
                )}
                {notes.map((t) => (
                  <span
                    key={t}
                    className="mt-0.5 text-xs text-muted-foreground"
                  >
                    {t}
                  </span>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      {log.length > 2 && (
        <button
          className="link self-start"
          style={{ fontSize: 13 }}
          onClick={() => setAll(!all)}
        >
          {all ? 'Show the latest 2' : `Show all ${log.length} alerts`}
        </button>
      )}
    </section>
  );
}

const CHANNELS = [
  {
    name: 'Desktop',
    label: 'Desktop',
    Icon: Monitor,
    on: (s: MonitorState['settings']) => s.desktop,
  },
  {
    name: 'ntfy',
    label: 'Phone push',
    Icon: Smartphone,
    on: (s: MonitorState['settings']) => s.ntfy.on,
  },
  {
    name: 'Email',
    label: 'Email',
    Icon: Mail,
    on: (s: MonitorState['settings']) => s.email.on,
  },
  {
    name: 'Telegram',
    label: 'Telegram',
    Icon: Send,
    on: (s: MonitorState['settings']) => s.telegram.on,
  },
];

export function AlertsView({
  live,
  saved,
  onSettings,
  onView,
  onSearch,
  onReload,
}: {
  live: boolean;
  saved: Saved[] | null;
  onSettings: (at: Section) => void;
  onView: (id: string) => void; // opens the flight in Saved
  onSearch: () => void;
  onReload: () => void;
}) {
  const [state, setState] = useState<MonitorState | null>(null);
  const [filter, setFilter] = useState<'all' | Group>('all');
  // Each row stays open until its own toggle is clicked again; undefined: only the first row.
  const [open, setOpen] = useState<Set<string>>();
  const [editing, setEditing] = useState<string | null>(null);
  const { error, run } = useTask();
  useEffect(() => {
    run('load', () => window.triphunter.monitor().then(setState));
    // Background checks add to the log and the usage count.
    return window.triphunter.onChanged(() =>
      window.triphunter
        .monitor()
        .then(setState)
        .catch(() => {}),
    );
  }, []);

  if (!state || !saved)
    return (
      <main className="page" aria-label="Alerts">
        {error ? (
          <ErrorLine text={error} />
        ) : (
          <p className="muted" role="status">
            Loading…
          </p>
        )}
      </main>
    );

  const s = state.settings;
  const low = s.alertOn === 'low';
  const now = new Date();
  const watched = saved.filter((x) => x.watch && !expired(x, today()));
  const unwatched = saved.filter((x) => x.bookmarked && !x.watch).length;
  const infos = watched.map((x) => infoOf(x, state.log, low));
  const count = (g: Group) => infos.filter((f) => f.group === g).length;
  const shown = infos.filter((f) => filter === 'all' || f.group === filter);
  const lastAt = infos
    .map((f) => f.last?.at ?? '')
    .reduce((a, b) => (b > a ? b : a), '');
  const next = Math.min(
    ...watched.map(
      (x) =>
        Math.max(
          ...[lastCheck(x)?.at, x.tried].map((t) => (t ? Date.parse(t) : 0)),
        ) +
        s.hours * 3_600_000,
    ),
  );
  const mode = !live
    ? 'sample'
    : !s.monitor
      ? 'off'
      : state.paused
        ? 'paused'
        : 'on';

  // The headline: what needs saying first.
  const under = infos.find((f) => f.group === 'under' && !f.s.error);
  const closest = infos
    .filter((f) => f.diff !== null && f.diff > 0)
    .sort((a, b) => a.diff! - b.diff!)[0];
  const [bold, rest] =
    mode === 'sample'
      ? [
          'You’re using sample data.',
          'Nothing is checked and no alerts go out until you switch to live fares.',
        ]
      : !watched.length
        ? [
            'Nothing on watch yet.',
            'Press the bell on a flight in Search or Saved to set a price alert.',
          ]
        : mode === 'off'
          ? [
              'Checks are off, so no alerts go out.',
              lastAt
                ? `Fares below are from ${stamp(lastAt).replace('Today', 'today')}.`
                : '',
            ]
          : mode === 'paused'
            ? [
                'Checks paused to save your last searches.',
                `Your SerpApi searches left are under your warning level of ${s.warnBelow}.`,
              ]
            : under
              ? [
                  `${flightsOf(under.s)} to ${under.s.out.legs.at(-1)!.to} is ${money(under.last!.price, under.cur)},`,
                  `${gap(under.diff!, under.s.budget!, under.cur)} budget.${under.alert ? ` Alerted ${short(under.alert.sent ?? under.alert.at)}.` : ''}`,
                ]
              : closest
                ? [
                    'No fare at or under budget yet.',
                    `Closest: ${flightsOf(closest.s)}, ${money(closest.diff, closest.cur)} over ${money(closest.s.budget, closest.cur)}.`,
                  ]
                : low
                  ? [
                      'Watching for new lows.',
                      'You get an alert when a watched fare drops below every fare seen before.',
                    ]
                  : [
                      'No fare at or under budget yet.',
                      'Set a budget on a flight to get alerts.',
                    ];

  const status = {
    sample: [
      'var(--muted-foreground)',
      'Checks need live data',
      s.sample ? 'Sample data is on' : 'No SerpApi key yet',
      'Change in Settings',
      'flight',
    ],
    off: [
      'var(--muted-foreground)',
      'Checks off',
      lastAt ? `Last check ${short(lastAt)}` : 'Never checked',
      'Turn on in Settings',
      'monitor',
    ],
    paused: [
      'var(--amber-ink)',
      'Checks paused',
      `Since ${short(state.paused ?? '')}`,
      'Change in Settings',
      'monitor',
    ],
    on: [
      'var(--teal)',
      `Checks on, every ${s.hours} hours`,
      !watched.length
        ? 'Nothing to check yet'
        : `${lastAt ? `Last ${short(lastAt)} · ` : ''}next ${next <= Date.now() ? 'due now' : short(next)}`,
      'Change in Settings',
      'monitor',
    ],
  }[mode] as [string, string, string, string, Section];

  // Background searches: this month's use and when the cap runs out at this pace.
  const used = state.usage.used;
  const perRound = watched.reduce((n, x) => n + searchesPerCheck(x), 0);
  const rounds = 24 / s.hours;
  const end = capEnd(perRound * rounds, s.cap - used, now);
  const nextMonth = `1 ${new Date(now.getFullYear(), now.getMonth() + 1, 1).toLocaleDateString('en-GB', { month: 'short' })}`;
  const [pace, warn] =
    mode === 'sample'
      ? ['Sample data uses no searches.', false]
      : mode === 'off'
        ? ['Checks are off, so none are being used.', false]
        : mode === 'paused'
          ? [
              'Checks restart when your SerpApi searches reset, or lower the warning level in Settings.',
              true,
            ]
          : !perRound
            ? ['Nothing on watch, so checks use none.', false]
            : used >= s.cap
              ? [
                  `This month’s limit is used. Checks restart on ${nextMonth}.`,
                  true,
                ]
              : [
                  `${searches(perRound)} a round, ${rounds} round${rounds === 1 ? '' : 's'} a day. ${end ? `At this pace checks stop on ${end.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, until ${nextMonth}.` : 'Enough for the rest of the month.'}`,
                  !!end,
                ];

  const segs: ['all' | Group, string, number][] = [
    ['all', 'All', infos.length],
    ['under', 'Under budget', count('under')],
    ['needs', 'Needs you', count('needs')],
    ['watch', 'Watching', count('watch')],
  ];

  return (
    <>
      <main className="alerts scroll min-w-0 flex-1" aria-labelledby="page-h">
        <div className="flex flex-col gap-5 px-8 py-6">
          <div className="flex items-start justify-between gap-6">
            <div className="flex min-w-0 flex-col gap-1.5">
              <h1 id="page-h">Alerts</h1>
              <p className="m-0 text-[15px] leading-[22px]">
                <strong className="font-semibold">{bold}</strong> {rest}
              </p>
            </div>
            <div className="flex flex-none flex-col items-end gap-0.5 text-right text-[13px] leading-[18px]">
              <span className="flex items-center gap-2 font-semibold">
                <span
                  className="size-2 rounded-full"
                  style={{ background: status[0] }}
                />
                {status[1]}
              </span>
              <span className="text-muted-foreground">{status[2]}</span>
              <button className="link" onClick={() => onSettings(status[4])}>
                {status[3]}
              </button>
            </div>
          </div>

          <section
            aria-labelledby="watch-h"
            className="overflow-hidden rounded-xl border bg-card"
          >
            <div className="flex min-h-[34px] items-center justify-between gap-4 border-b px-5 py-3">
              <div className="flex items-baseline gap-2.5">
                <h2 id="watch-h">On watch</h2>
                <span className="text-[13px] text-muted-foreground">
                  {watched.length} flight{watched.length === 1 ? '' : 's'}
                  {lastAt
                    ? ` · ${live ? '' : 'last live '}fares as of ${short(lastAt)}`
                    : live || !watched.length
                      ? ''
                      : ' · sample fares, never checked'}
                  {unwatched
                    ? ` · ${unwatched} more in Saved, not watched`
                    : ''}
                </span>
              </div>
              {live && infos.length > 0 && (
                <div role="group" aria-label="Show flights" className="set-seg">
                  {segs.map(([id, label, n]) => (
                    <button
                      key={id}
                      aria-pressed={filter === id}
                      onClick={() => setFilter(id)}
                    >
                      {label} {n}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {!watched.length ? (
              <div className="flex flex-col items-start gap-2.5 px-8 pt-9 pb-10">
                <h3 className="head m-0 text-lg">
                  Set an alert to start watching
                </h3>
                <p className="m-0 max-w-[620px] text-sm leading-[21px] text-muted-foreground">
                  TripHunter checks each flight with an alert every {s.hours}{' '}
                  hours and alerts you when its fare is{' '}
                  {low
                    ? 'the lowest seen so far'
                    : 'at or under the budget you set'}
                  .
                </p>
                <ol className="mt-2 mb-1.5 flex list-none gap-7 p-0 text-[13px] leading-[18px]">
                  {[
                    'Press the bell on a flight in Search or Saved',
                    low
                      ? 'TripHunter checks it in the background'
                      : 'Set a budget in its popup',
                    low
                      ? 'Get an alert at each new low'
                      : 'Get an alert at or under budget',
                  ].map((t, i) => (
                    <li key={t} className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="grid size-[22px] place-items-center rounded-full bg-accent text-xs font-bold"
                      >
                        {i + 1}
                      </span>
                      {t}
                    </li>
                  ))}
                </ol>
                <button className="primary" onClick={onSearch}>
                  Search flights
                </button>
              </div>
            ) : !shown.length ? (
              <p className="m-0 px-5 py-6 text-[13px] text-muted-foreground">
                None right now.
              </p>
            ) : (
              <ul className="m-0 list-none p-0">
                {shown.map((f, i) => {
                  const id = f.s.id;
                  const isOpen = open ? open.has(id) : i === 0;
                  const opened = () => new Set(open ?? [shown[0].s.id]);
                  return (
                    <Row
                      key={id}
                      f={f}
                      live={live}
                      low={low}
                      monitor={s.monitor}
                      first={i === 0}
                      open={isOpen}
                      editing={editing === id}
                      onToggle={() => {
                        const n = opened();
                        if (!n.delete(id)) n.add(id);
                        setOpen(n);
                        if (editing === id) setEditing(null);
                      }}
                      onEdit={() => {
                        setOpen(opened().add(id));
                        setEditing(id);
                      }}
                      onEdited={(ok) => {
                        setEditing(null);
                        if (ok) onReload();
                      }}
                      onView={() => onView(id)}
                      onReload={onReload}
                    />
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </main>

      <aside
        aria-label="Alert activity"
        className="alerts scroll flex w-[340px] flex-none flex-col gap-6 border-l bg-card px-[22px] py-6"
      >
        <LatestAlerts log={state.log} saved={saved} />

        <section aria-labelledby="ch-h" className="flex flex-col gap-1.5">
          <h2 id="ch-h" className="mb-1">
            Alerts go to
          </h2>
          {CHANNELS.map(({ name, label, Icon, on }) => {
            // The channel's latest delivery, if any alert tried it.
            const tried = state.log
              .flatMap((l) => deliveries(l.results).chips)
              .find((c) => c.label.startsWith(LABEL[name]));
            const failing = on(s) && tried && !tried.ok;
            return (
              <div key={name} className="flex min-h-7 items-center gap-2.5">
                <Icon
                  size={16}
                  aria-hidden="true"
                  className="flex-none text-muted-foreground"
                />
                <span className="flex-1 text-sm">{label}</span>
                <span
                  title={failing ? tried.why : undefined}
                  className={`text-[13px] font-semibold ${failing ? 'text-destructive' : on(s) ? 'text-(--teal)' : 'text-muted-foreground'}`}
                >
                  {failing ? 'Last send failed' : on(s) ? 'On' : 'Off'}
                </span>
              </div>
            );
          })}
          <p className="m-0 mt-1 flex gap-2 text-[12.5px] leading-[18px] text-muted-foreground">
            <Moon size={14} aria-hidden="true" className="mt-0.5 flex-none" />
            {s.quiet.on
              ? `Quiet hours ${hm(s.quiet.from)}–${hm(s.quiet.to)}. Alerts found then wait until ${hm(s.quiet.to)}.`
              : 'Quiet hours are off. Alerts go out as soon as they’re found.'}
          </p>
          <button
            className="link self-start"
            style={{ fontSize: 13 }}
            onClick={() => onSettings('notify')}
          >
            Change in Settings
          </button>
        </section>

        <section aria-labelledby="q-h" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 id="q-h">Searches this month</h2>
            <span className="text-sm font-semibold">
              {used}{' '}
              <span className="font-normal text-muted-foreground">
                of {s.cap}
              </span>
            </span>
          </div>
          <div
            role="meter"
            aria-label="Background searches used this month"
            aria-valuemin={0}
            aria-valuemax={s.cap}
            aria-valuenow={used}
            className="h-1.5 overflow-hidden rounded-[3px] bg-(--line)"
          >
            <div
              className="h-full rounded-[3px] bg-(--teal)"
              style={{ width: `${Math.min(100, (used / s.cap) * 100)}%` }}
            />
          </div>
          <p
            className={`m-0 text-[12.5px] leading-[18px] ${warn ? 'text-(--amber-ink)' : 'text-muted-foreground'}`}
          >
            {pace}
          </p>
        </section>
      </aside>
    </>
  );
}
