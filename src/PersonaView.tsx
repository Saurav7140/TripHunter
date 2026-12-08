import { useEffect, useRef, useState } from 'react';
import { MIN_PASSPHRASE, PERSONA_FIELDS } from './saved';
import type { PersonaField, PersonaStatus, Settings } from './saved';
import { Confirm, ErrorLine, Page, useTask } from './Page';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const DATES: PersonaField[] = ['passportExpiry', 'visaExpiry'];

function Passphrase({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="password"
        autoComplete="off"
        spellCheck={false}
        className="h-9 max-w-sm bg-card"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

// Values are masked; Reveal fetches one from main and hides it again after 20 seconds.
function Row({
  field,
  label,
  filled,
  clipSecs,
  onStatus,
}: {
  field: PersonaField;
  label: string;
  filled: boolean;
  clipSecs: number;
  onStatus: (s: PersonaStatus) => void;
}) {
  const [shown, setShown] = useState<string | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { busy, error, run } = useTask();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hide = () => {
    clearTimeout(timer.current);
    setShown(null);
  };

  return (
    <li className="persona-row">
      <span className="font-semibold">{label}</span>
      {edit === null ? (
        <>
          <span
            className={shown === null ? 'muted' : 'font-mono'}
            aria-live="polite"
          >
            {shown ?? (filled ? '•••••••• (hidden)' : 'Empty')}
          </span>
          <span className="flex flex-wrap gap-2">
            {filled && (
              <button
                className="ghost"
                aria-label={`${shown === null ? 'Reveal' : 'Hide'} ${label}`}
                onClick={async () => {
                  if (shown !== null) return hide();
                  const v = await run('reveal', () =>
                    window.triphunter.reveal(field),
                  );
                  if (v == null) return;
                  setShown(v);
                  timer.current = setTimeout(() => setShown(null), 20_000);
                }}
              >
                {shown === null ? 'Reveal' : 'Hide'}
              </button>
            )}
            {filled && (
              <button
                className="ghost"
                aria-label={`Copy ${label}`}
                onClick={async () => {
                  if (
                    await run('copy', () =>
                      window.triphunter.copyField(field).then(() => true),
                    )
                  ) {
                    setNote(
                      `Copied. The clipboard clears in ${clipSecs} seconds.`,
                    );
                    setTimeout(() => setNote(null), 5_000);
                  }
                }}
              >
                Copy
              </button>
            )}
            <button
              className="ghost"
              aria-label={`${filled ? 'Edit' : 'Add'} ${label}`}
              onClick={async () => {
                hide();
                const v = filled
                  ? await run('reveal', () => window.triphunter.reveal(field))
                  : '';
                if (v !== undefined) setEdit(v ?? '');
              }}
            >
              {filled ? 'Edit' : 'Add'}
            </button>
          </span>
        </>
      ) : (
        <form
          className="col-span-2 flex flex-wrap items-center gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const s = await run('save', () =>
              window.triphunter.setField(field, edit),
            );
            if (s) {
              onStatus(s);
              setEdit(null);
            }
          }}
        >
          <Input
            aria-label={label}
            type={DATES.includes(field) ? 'date' : 'text'}
            autoComplete="off"
            spellCheck={false}
            maxLength={500}
            className="h-9 max-w-md flex-1 bg-card"
            value={edit}
            onChange={(e) => setEdit(e.target.value)}
            autoFocus
          />
          <button className="primary" disabled={!!busy}>
            {busy === 'save' ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="ghost" onClick={() => setEdit(null)}>
            Cancel
          </button>
          {filled && (
            <span className="muted small">Save it empty to clear it.</span>
          )}
        </form>
      )}
      {(error || note) && (
        <span className="col-span-full">
          <ErrorLine text={error} />
          {note && (
            <span className="muted small" role="status">
              {note}
            </span>
          )}
        </span>
      )}
    </li>
  );
}

export function PersonaView({ settings }: { settings: Settings | null }) {
  const clipSecs = settings?.clipSecs ?? 30;
  const lockMins = settings?.lockMins ?? 5;
  const [status, setStatus] = useState<PersonaStatus | null>(null);
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [restore, setRestore] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'restore' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { busy, error, setError, run } = useTask();

  const refresh = () =>
    run('load', () => window.triphunter.persona().then(setStatus));
  useEffect(() => {
    refresh();
    return window.triphunter.onPersonaChanged(refresh);
  }, []);
  const done = (s: PersonaStatus | null | undefined) => {
    if (s) setStatus(s);
    setPass('');
    setAgain('');
  };
  const doRestore = async () => {
    setConfirm(null);
    const s = await run('restore', () => window.triphunter.importPersona(pass));
    if (s) {
      done(s);
      setRestore(false);
      setNote('Restored from the backup file.');
    }
  };

  const restoreForm = (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (status?.exists) setConfirm('restore');
        else doRestore();
      }}
    >
      <p className="muted small">
        Choose a .thpersona backup file next, then it opens with the passphrase
        it was exported with.
        {status?.exists && ' It replaces the vault on this PC.'}
      </p>
      <Passphrase
        id="restore-pass"
        label="Backup passphrase"
        value={pass}
        onChange={setPass}
      />
      <span className="flex gap-2">
        <button className="primary" disabled={!!busy || !pass}>
          {busy === 'restore' ? 'Opening…' : 'Choose backup file'}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            setRestore(false);
            setPass('');
            setError(null);
          }}
        >
          Cancel
        </button>
      </span>
    </form>
  );

  let body: React.ReactNode;
  if (!status)
    body = error ? null : (
      <p className="muted" role="status">
        Loading…
      </p>
    );
  else if (restore)
    body = (
      <section className="box" aria-labelledby="restore-h">
        <h2 id="restore-h" className="text-[17px]">
          Restore from a backup
        </h2>
        {restoreForm}
      </section>
    );
  else if (!status.exists)
    body = (
      <section className="box" aria-labelledby="create-h">
        <h2 id="create-h" className="text-[17px]">
          Create your Persona vault
        </h2>
        <p className="small">
          Keep the details you type into booking forms: name, passport, visa,
          phone, email and address. They stay on this PC, encrypted with a
          passphrase you choose. No payment cards.
        </p>
        <p className="sample">
          If you forget the passphrase, the vault can't be opened by anyone,
          including you. Export a backup once it's set up.
        </p>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (pass !== again) return setError("The passphrases don't match.");
            done(
              await run('create', () => window.triphunter.createPersona(pass)),
            );
          }}
        >
          <Passphrase
            id="new-pass"
            label={`Passphrase (at least ${MIN_PASSPHRASE} characters)`}
            value={pass}
            onChange={setPass}
          />
          <Passphrase
            id="new-again"
            label="Type it again"
            value={again}
            onChange={setAgain}
          />
          <span className="flex flex-wrap gap-2">
            <button
              className="primary"
              disabled={!!busy || pass.length < MIN_PASSPHRASE}
            >
              {busy === 'create' ? 'Creating…' : 'Create vault'}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => setRestore(true)}
            >
              Restore from a backup
            </button>
          </span>
        </form>
      </section>
    );
  else if (!status.unlocked)
    body = (
      <section className="box" aria-labelledby="unlock-h">
        <h2 id="unlock-h" className="text-[17px]">
          Persona is locked
        </h2>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            done(
              await run('unlock', () => window.triphunter.unlockPersona(pass)),
            );
          }}
        >
          <Passphrase
            id="unlock-pass"
            label="Passphrase"
            value={pass}
            onChange={setPass}
          />
          <span className="flex flex-wrap gap-2">
            <button className="primary" disabled={!!busy || !pass}>
              {busy === 'unlock' ? 'Unlocking…' : 'Unlock'}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => setRestore(true)}
            >
              Restore from a backup
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => setConfirm('delete')}
            >
              Delete vault
            </button>
          </span>
        </form>
      </section>
    );
  else
    body = (
      <>
        <section className="box" aria-labelledby="fields-h">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="fields-h" className="text-[17px]">
              Your details
            </h2>
            <button
              className="primary"
              onClick={() => window.triphunter.lockPersona()}
            >
              Lock now
            </button>
          </div>
          <p className="muted small">
            Hidden until you reveal them. Copy puts one value on the clipboard
            and clears it after {clipSecs} seconds; Windows clipboard history
            (Win+V) may still keep it if you turned that on. Locks after{' '}
            {lockMins} idle minute{lockMins === 1 ? '' : 's'}. Change both in
            Settings.
          </p>
          <ul className="m-0 list-none p-0">
            {PERSONA_FIELDS.map(([k, label]) => (
              <Row
                key={k}
                field={k}
                label={label}
                filled={status.filled.includes(k)}
                clipSecs={clipSecs}
                onStatus={setStatus}
              />
            ))}
          </ul>
        </section>
        <section className="box" aria-labelledby="backup-h">
          <h2 id="backup-h" className="text-[17px]">
            Backup
          </h2>
          <p className="muted small">
            The backup file stays encrypted with your passphrase, so you need it
            to restore. Keep the file somewhere safe.
          </p>
          <span className="flex flex-wrap gap-2">
            <button
              className="ghost"
              disabled={!!busy}
              onClick={async () => {
                if (
                  await run('export', () => window.triphunter.exportPersona())
                )
                  setNote('Backup saved.');
              }}
            >
              Export backup
            </button>
            <button className="ghost" onClick={() => setRestore(true)}>
              Restore from a backup
            </button>
            <button className="ghost" onClick={() => setConfirm('delete')}>
              Delete vault
            </button>
          </span>
        </section>
      </>
    );

  return (
    <Page
      title="Persona"
      sub="Your traveler details for booking forms, encrypted on this PC and never sent anywhere by TripHunter."
    >
      {body}
      <ErrorLine text={error} />
      {note && (
        <p className="small" role="status">
          {note}
        </p>
      )}
      {confirm === 'delete' && (
        <Confirm
          title="Delete your Persona vault?"
          body="Every detail in it is deleted from this PC. Backup files you exported are not touched. This can't be undone."
          action="Delete vault"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            setConfirm(null);
            const s = await run('delete', () =>
              window.triphunter.deletePersona(),
            );
            if (s) {
              done(s);
              setNote('Vault deleted.');
            }
          }}
        />
      )}
      {confirm === 'restore' && (
        <Confirm
          title="Replace your vault with the backup?"
          body="The details in this PC's vault are replaced by the backup's. Export a backup first if you might need them."
          action="Replace"
          onCancel={() => setConfirm(null)}
          onConfirm={doRestore}
        />
      )}
    </Page>
  );
}
