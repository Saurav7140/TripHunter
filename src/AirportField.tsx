import { useRef, useState } from 'react';
import data from './airports.json';
import { codesOf, findAirports } from './airports';
import type { Airport } from './airports';

const airports = data as Airport[];
const byCode = new Map(airports.map((a) => [a[0], a]));

// From/To airports: type a city, airport name or code, pick from the list, and each pick becomes a chip.
// The value stays a comma-separated code list ("MAA, BLR") so search and saved searches are unchanged.
export function AirportField({
  id,
  value,
  onChange,
  placeholder,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  describedBy?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const codes = codesOf(value);
  const typed = q.trim().toUpperCase();

  const matches = findAirports(airports, q, codes);
  // A 3-letter code missing from the list can still be searched, as before.
  const custom =
    /^[A-Z]{3}$/.test(typed) && !byCode.has(typed) && !codes.includes(typed)
      ? typed
      : null;
  const options = [...matches.map((a) => a[0]), ...(custom ? [custom] : [])];
  const listId = `${id}-list`;
  const statusId = `${id}-status`;
  const shown = open && q.trim() !== '';
  const status = !q.trim()
    ? null
    : !shown
      ? `“${q.trim()}” isn't added yet. Pick an airport from the list.`
      : codes.includes(typed)
        ? `${typed} is already added.`
        : options.length === 0
          ? `No airports match “${q.trim()}”. Try a city, airport name or 3-letter code.`
          : null;

  const set = (next: string[]) => onChange(next.join(', '));
  function add(code: string) {
    if (!codes.includes(code)) set([...codes, code]);
    setQ('');
    setActive(0);
    setOpen(false);
  }
  function remove(code: string) {
    set(codes.filter((c) => c !== code));
    input.current?.focus();
  }

  function onType(text: string) {
    // Pasted or typed "MAA, BLR,": every part before the last comma that is a code becomes a chip.
    const parts = text.split(',');
    const done = parts.slice(0, -1).map((p) => p.trim().toUpperCase());
    if (done.length && done.every((c) => /^[A-Z]{3}$/.test(c))) {
      set([...new Set([...codes, ...done])]);
      text = parts.at(-1)!.trimStart();
    }
    setQ(text);
    setActive(0);
    setOpen(true);
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (shown && options.length)
        setActive((i) =>
          e.key === 'ArrowDown'
            ? Math.min(i + 1, options.length - 1)
            : Math.max(i - 1, 0),
        );
    } else if (e.key === 'Enter' && q.trim()) {
      // Never submit the search with half-typed text in the field.
      e.preventDefault();
      if (options[active]) add(options[active]);
      else setOpen(true);
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Backspace' && !q && codes.length) {
      remove(codes.at(-1)!);
    }
  }

  return (
    <div className="ap" onClick={() => input.current?.focus()}>
      {codes.map((c) => {
        const city = byCode.get(c)?.[2];
        return (
          <span key={c} className="ap-chip">
            <strong>{c}</strong>
            {city && <span className="ap-city">{city}</span>}
            <button
              type="button"
              aria-label={`Remove ${c}${city ? `, ${city}` : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                remove(c);
              }}
            >
              <svg
                aria-hidden="true"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </span>
        );
      })}
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown && options.length > 0}
        aria-controls={listId}
        aria-activedescendant={
          shown && options.length ? `${listId}-${active}` : undefined
        }
        aria-describedby={
          [status ? statusId : '', describedBy ?? ''].join(' ').trim() ||
          undefined
        }
        autoComplete="off"
        spellCheck={false}
        value={q}
        placeholder={codes.length ? 'Add another' : placeholder}
        onChange={(e) => onType(e.target.value)}
        onKeyDown={onKey}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          // A known code typed in capitals ("JFK") is kept, as typing codes always worked.
          // Not "Abu" or "che": those are also codes (Atambua, a Tallinn heliport) but mean a city.
          if (q.trim() === typed && byCode.has(typed) && !codes.includes(typed))
            add(typed);
        }}
      />
      {shown && options.length > 0 && (
        <ul id={listId} role="listbox" className="ap-list">
          {options.map((c, i) => {
            const a = byCode.get(c);
            return (
              <li
                key={c}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => add(c)}
              >
                <span className="ap-code">{c}</span>
                {a ? (
                  <span>
                    <span className="ap-where">
                      {a[2] || a[1]}, {a[3]}
                    </span>
                    <span className="ap-name">{a[1]}</span>
                  </span>
                ) : (
                  <span className="ap-where">Use {c} as an airport code</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {status && (
        <p id={statusId} role="status" className="ap-status">
          {status}
        </p>
      )}
    </div>
  );
}
