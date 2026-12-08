import { useEffect, useState } from 'react';
import { optionsOf, validateQuery } from './flights';
import type { SearchForm } from './flights';
import { expired, formOf, lastCheck, sameForm } from './saved';
import type { Saved } from './saved';
import { day, money } from './Results';
import { Confirm, ErrorLine, Page, useTask, when } from './Page';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const today = () => new Date().toLocaleDateString('en-CA');

export const tripOf = (f: SearchForm) =>
  (f.back
    ? `${day(f.date)} – ${day(f.back)} · round trip`
    : `${day(f.date)} · one way`) + (optionsOf(f) ? ` · ${optionsOf(f)}` : '');

// Budget text from an input: '' = no budget, otherwise a positive number (main validates again).
const budgetOf = (s: string) => (s.trim() ? Number(s) : null);

// "Save search" next to search results, or a link to it when it's already saved.
export function SaveSearch({
  form,
  saved,
  live,
  onSaved,
  onGo,
}: {
  form: SearchForm;
  saved: Saved[] | null;
  live: boolean;
  onSaved: () => void;
  onGo: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [budget, setBudget] = useState('');
  const { busy, error, setError, run } = useTask();
  const q = validateQuery(form, ''); // '' skips the past-date check: only the route and dates matter here
  if (!saved || 'error' in q) return null;
  if (saved.some((s) => sameForm(s.form, formOf(q.query))))
    return (
      <button className="ghost" onClick={onGo}>
        Saved · view
      </button>
    );
  return (
    <>
      <button
        className="ghost"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        Save search
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-[440px]">
            <form
              className="grid gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await run('save', () =>
                  window.triphunter.save(form, budgetOf(budget)),
                );
                if (ok) {
                  setOpen(false);
                  onSaved();
                }
              }}
            >
              <DialogHeader>
                <DialogTitle>Save this search</DialogTitle>
                <DialogDescription>
                  {formOf(q.query).from} → {formOf(q.query).to} · {tripOf(form)}
                  . Its lowest fare is recorded now, and each check adds to its
                  price history.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-2">
                <Label htmlFor="budget">
                  Alert me at or below ({formOf(q.query).currency}
                  {q.query.adults > 1
                    ? `, total for ${q.query.adults} adults`
                    : ''}
                  )
                </Label>
                <Input
                  id="budget"
                  type="number"
                  min="1"
                  step="1"
                  inputMode="numeric"
                  className="h-9 bg-card"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  aria-describedby="budget-hint"
                />
                <span id="budget-hint" className="muted small">
                  Optional. Alerts need background checks, set up in Settings
                  {live ? '; each check uses 1 search' : ''}.
                </span>
              </div>
              <ErrorLine text={error} />
              <DialogFooter className="bg-card">
                <button
                  type="button"
                  className="ghost"
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </button>
                <button className="primary" disabled={!!busy}>
                  {busy ? 'Saving…' : 'Save search'}
                </button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function History({ s }: { s: Saved }) {
  if (!s.checks.length) return null;
  const rows = [...s.checks].reverse();
  return (
    <details className="history">
      <summary>
        Price history · {s.checks.length} check
        {s.checks.length === 1 ? '' : 's'}
      </summary>
      <table>
        <thead>
          <tr>
            <th scope="col">Checked</th>
            <th scope="col">Lowest fare</th>
            <th scope="col">Change</th>
            <th scope="col">Source</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c, i) => {
            const prev = rows[i + 1];
            const diff =
              c.price !== null && prev?.price != null
                ? c.price - prev.price
                : null;
            return (
              <tr key={c.at + i}>
                <td>{when(c.at)}</td>
                <td>
                  {c.price === null
                    ? 'No flights found'
                    : money(c.price, c.currency)}
                </td>
                <td>
                  {diff === null
                    ? '–'
                    : diff === 0
                      ? 'Same'
                      : `${diff < 0 ? '↓' : '↑'} ${money(Math.abs(diff), c.currency)}`}
                </td>
                <td>{c.sample ? 'Sample data' : 'Google Flights'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

function SavedCard({
  s,
  live,
  monitor,
  onOpen,
  onReload,
}: {
  s: Saved;
  live: boolean;
  monitor: boolean;
  onOpen: () => void;
  onReload: () => void;
}) {
  const { busy, error, run } = useTask();
  const [budget, setBudget] = useState<string | null>(null); // non-null while editing
  const [confirm, setConfirm] = useState(false);
  const c = lastCheck(s);
  const past = expired(s, today());
  const under =
    c &&
    !c.sample &&
    c.price !== null &&
    s.budget !== null &&
    c.price <= s.budget;
  const act = async (name: string, task: () => Promise<unknown>) => {
    const ok = (await run(name, task)) !== undefined;
    if (ok) onReload();
    return ok;
  };

  return (
    <li className="box">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-[17px]">
            {s.form.from} → {s.form.to}
          </h2>
          <span className="muted small">
            {tripOf(s.form)} · economy · 1 adult
          </span>
          <span className="flex flex-wrap gap-1.5">
            {past && <Badge variant="secondary">Departure date passed</Badge>}
            {under && <Badge>At or under budget</Badge>}
            {c?.sample && (
              <Badge className="bg-(--amber-bg) text-(--amber-ink)">
                Sample data
              </Badge>
            )}
          </span>
        </div>
        <div className="flex flex-col items-end gap-0.5 text-right">
          <span className="price">
            {c
              ? c.price === null
                ? 'No flights'
                : money(c.price, c.currency)
              : '–'}
          </span>
          <span className="muted small">
            {c ? `lowest fare · checked ${when(c.at)}` : 'Not checked yet'}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {budget === null ? (
          <span>
            {s.budget === null
              ? 'No budget set'
              : `Alert at or below ${money(s.budget, s.form.currency)}`}{' '}
            <button
              className="link"
              onClick={() =>
                setBudget(s.budget === null ? '' : String(s.budget))
              }
            >
              {s.budget === null ? 'Set budget' : 'Change'}
            </button>
          </span>
        ) : (
          <form
            className="flex items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await act('budget', () =>
                  window.triphunter.updateSaved(s.id, {
                    budget: budgetOf(budget),
                  }),
                )
              )
                setBudget(null);
            }}
          >
            <Label htmlFor={`b-${s.id}`}>Budget ({s.form.currency})</Label>
            <Input
              id={`b-${s.id}`}
              type="number"
              min="1"
              step="1"
              className="h-9 w-28 bg-card"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              autoFocus
            />
            <button className="ghost" disabled={busy === 'budget'}>
              Save
            </button>
            <button
              type="button"
              className="link"
              onClick={() => setBudget(null)}
            >
              Cancel
            </button>
          </form>
        )}
        <span className="flex items-center gap-2">
          <Switch
            id={`w-${s.id}`}
            checked={s.watch}
            disabled={!!busy}
            onCheckedChange={(watch) =>
              act('watch', () => window.triphunter.updateSaved(s.id, { watch }))
            }
          />
          <Label htmlFor={`w-${s.id}`}>Check in the background</Label>
        </span>
      </div>
      {s.watch && !past && !(monitor && live) && (
        <p className="muted small">
          {live
            ? 'Background checks are off. Turn them on in Settings.'
            : 'Background checks need a SerpApi key in Settings. Sample data is never monitored.'}
        </p>
      )}
      {s.error && <p className="error">Last check failed: {s.error}</p>}
      <ErrorLine text={error} />

      <div className="flex flex-wrap items-center gap-2">
        <button className="primary" disabled={past} onClick={onOpen}>
          Show flights
        </button>
        <button
          className="ghost"
          disabled={past || !!busy}
          onClick={() => act('check', () => window.triphunter.check(s.id))}
        >
          {busy === 'check' ? 'Checking…' : 'Check now'}
        </button>
        <button className="ghost" onClick={() => setConfirm(true)}>
          Delete
        </button>
        {live && !past && (
          <span className="muted small">
            Show flights and Check now each use 1 search
          </span>
        )}
      </div>
      <History s={s} />
      {confirm && (
        <Confirm
          title="Delete this saved search?"
          body={`${s.form.from} → ${s.form.to}, ${tripOf(s.form)}. Its price history is deleted too.`}
          action="Delete"
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            act('delete', () =>
              window.triphunter.removeSaved(s.id).then(() => true),
            );
          }}
        />
      )}
    </li>
  );
}

export function SavedView({
  saved,
  live,
  onOpen,
  onReload,
  onSearch,
}: {
  saved: Saved[] | null;
  live: boolean;
  onOpen: (form: SearchForm) => void;
  onReload: () => void;
  onSearch: () => void;
}) {
  const [monitor, setMonitor] = useState(false);
  useEffect(() => {
    window.triphunter
      .monitor()
      .then((m) => setMonitor(m.settings.monitor))
      .catch(() => {});
  }, [saved]);
  return (
    <Page
      title="Saved searches"
      sub="Each check records the lowest fare Google Flights shows for the search. Prices can change before checkout."
    >
      {saved === null ? (
        <p className="muted" role="status">
          Loading saved searches…
        </p>
      ) : saved.length === 0 ? (
        <div className="box items-start">
          <strong>No saved searches yet</strong>
          <p className="muted small">
            Search for flights, then press Save search to track that route's
            lowest fare and get alerts at your budget.
          </p>
          <button className="primary" onClick={onSearch}>
            Go to Search
          </button>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {saved.map((s) => (
            <SavedCard
              key={s.id}
              s={s}
              live={live}
              monitor={monitor}
              onOpen={() => onOpen(s.form)}
              onReload={onReload}
            />
          ))}
        </ul>
      )}
    </Page>
  );
}
