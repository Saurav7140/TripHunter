import { useEffect, useRef, useState } from 'react';
import { COVERS, DOC_KINDS, PERSONA_FIELDS } from './saved';
import type {
  DocKind,
  Persona,
  PersonaDoc,
  PersonaField,
  PersonaKey,
  PersonaStatus,
  Settings,
} from './saved';
import { Confirm, ErrorLine, Page, useTask } from './Page';
import { VaultLock, VaultSetup } from './VaultScreens';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';
import {
  COUNTRIES,
  DocObject,
  docCard,
  PersonaDocument,
  vaultModel,
} from './PersonaStyles';
import type { EditTarget, Vault } from './PersonaStyles';

const SHOW = Object.fromEntries(
  PERSONA_FIELDS.map(([k, , n]) => [k, n]),
) as Record<PersonaField, number>;
const LABEL = Object.fromEntries(
  PERSONA_FIELDS.map(([k, l]) => [k, l]),
) as Record<PersonaField, string>;
const YOU: PersonaField[] = ['name', 'dob', 'sex', 'birthplace'];
const CONTACT: PersonaField[] = [
  'mobile',
  'email',
  'address',
  'seat',
  'meal',
  'emergencyName',
  'emergencyRelation',
  'emergencyPhone',
];
const CHOICES: Partial<Record<PersonaField, string[]>> = {
  sex: ['Female', 'Male', 'X'],
  seat: ['Aisle', 'Window', 'No preference'],
};
const EMPTY_DOC: PersonaDoc = {
  id: '',
  kind: 'visa',
  country: '',
  type: '',
  nationality: '',
  number: '',
  issued: '',
  expires: '',
  entries: '',
};
const A_KIND: Record<DocKind, string> = {
  passport: 'a passport',
  visa: 'a visa',
  permit: 'a residence permit',
  id: 'a national ID',
  other: 'another ID',
};

function Country({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <NativeSelect
      id={id}
      className="w-full"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <NativeSelectOption value="">Not set</NativeSelectOption>
      {COUNTRIES.map(([code, name]) => (
        <NativeSelectOption key={code} value={code}>
          {name}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

function Text({
  id,
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  wide,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: 'text' | 'date';
  placeholder?: string;
  wide?: boolean;
}) {
  return (
    <div className={wide ? 'wide' : ''}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        autoComplete="off"
        spellCheck={false}
        maxLength={type === 'date' ? undefined : 500}
        className="h-9 bg-card"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

// You, Contact, or one document. A document's form shows it drawn beside the fields, updating as you type.
// Hidden values are fetched from main when it opens, so the form starts with the real ones.
function EditDialog({
  target,
  view,
  onClose,
  onSaved,
}: {
  target: EditTarget;
  view: Persona;
  onClose: () => void;
  onSaved: (s: PersonaStatus) => void;
}) {
  const isDoc = typeof target === 'object';
  const old = isDoc && 'doc' in target ? target.doc : null;
  const keys = target === 'you' ? YOU : target === 'contact' ? CONTACT : [];
  const [vals, setVals] = useState<Record<string, string> | null>(null);
  const [doc, setDoc] = useState<PersonaDoc>(
    old ?? {
      ...EMPTY_DOC,
      kind: isDoc && 'add' in target ? target.add : 'visa',
    },
  );
  const [sure, setSure] = useState(false);
  const { busy, error, run } = useTask();
  useEffect(() => {
    if (isDoc) {
      if (!old?.number) return setVals({});
      run('load', () => window.triphunter.reveal(`doc:${old.id}`)).then((n) => {
        setDoc((d) => ({ ...d, number: n ?? '' }));
        setVals({});
      });
      return;
    }
    run('load', () =>
      Promise.all(
        keys.map((k) =>
          SHOW[k] !== 0 && view[k]
            ? window.triphunter.reveal(k)
            : (view[k] ?? ''),
        ),
      ),
    ).then(
      (list) =>
        list &&
        setVals(Object.fromEntries(keys.map((k, i) => [k, list[i] ?? '']))),
    );
  }, []);
  const passport = doc.kind === 'passport';
  const card = docCard(doc, doc.number, new Date().toLocaleDateString('en-CA'));
  const title = !isDoc
    ? target === 'you'
      ? 'You'
      : 'Contact and preferences'
    : old
      ? `Edit ${card.title.replace(/^./, (c) => c.toLowerCase())}`
      : passport && view.docs?.some((d) => d.kind === 'passport')
        ? 'Add another passport'
        : `Add ${A_KIND[doc.kind]}`;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = await run('save', () =>
      window.triphunter.savePersona(isDoc ? { doc } : { fields: vals ?? {} }),
    );
    if (s) onSaved(s);
  };
  const set = (k: string, v: string) => setVals((x) => ({ ...x, [k]: v }));
  const put = (k: keyof PersonaDoc) => (v: string) =>
    setDoc((d) => ({ ...d, [k]: v }));
  const form =
    vals === null ? (
      <p className="muted" role="status">
        {error ?? 'Loading…'}
      </p>
    ) : (
      <form id="persona-edit" className="persona-form" onSubmit={save}>
        {!isDoc &&
          keys.map((k) =>
            CHOICES[k] ? (
              <div key={k}>
                <Label htmlFor={`pe-${k}`}>{LABEL[k]}</Label>
                <NativeSelect
                  id={`pe-${k}`}
                  className="w-full"
                  value={vals[k] ?? ''}
                  onChange={(e) => set(k, e.target.value)}
                >
                  <NativeSelectOption value="">Not set</NativeSelectOption>
                  {CHOICES[k]!.map((c) => (
                    <NativeSelectOption key={c} value={c}>
                      {c}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            ) : (
              <Text
                key={k}
                id={`pe-${k}`}
                label={LABEL[k]}
                type={k === 'dob' ? 'date' : 'text'}
                wide={k === 'address'}
                placeholder={
                  k === 'meal'
                    ? 'e.g. Vegetarian (VGML)'
                    : k === 'emergencyRelation'
                      ? 'e.g. Mother'
                      : undefined
                }
                value={vals[k] ?? ''}
                onChange={(v) => set(k, v)}
              />
            ),
          )}
        {isDoc && (
          <>
            {!passport && doc.kind !== 'visa' && (
              <div>
                <Label htmlFor="pd-kind">Kind</Label>
                <NativeSelect
                  id="pd-kind"
                  className="w-full"
                  value={doc.kind}
                  onChange={(e) => put('kind')(e.target.value)}
                >
                  {DOC_KINDS.filter(
                    ([k]) => k !== 'passport' && k !== 'visa',
                  ).map(([k, l]) => (
                    <NativeSelectOption key={k} value={k}>
                      {l}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            )}
            <div>
              <Label htmlFor="pd-country">
                {passport ? 'Issuing country' : 'Country'}
              </Label>
              <Country
                id="pd-country"
                value={doc.country}
                onChange={put('country')}
              />
            </div>
            {passport ? (
              <Text
                id="pd-nationality"
                label="Nationality"
                placeholder="e.g. Indian"
                value={doc.nationality}
                onChange={put('nationality')}
              />
            ) : (
              <Text
                id="pd-type"
                label="Type"
                placeholder={
                  doc.kind === 'visa' ? 'e.g. B1/B2 visitor' : 'e.g. Aadhaar'
                }
                value={doc.type}
                onChange={put('type')}
              />
            )}
            <Text
              id="pd-number"
              label={passport ? 'Passport number' : 'Number'}
              value={doc.number}
              onChange={put('number')}
            />
            <Text
              id="pd-issued"
              label="Issued"
              type="date"
              value={doc.issued}
              onChange={put('issued')}
            />
            <Text
              id="pd-expires"
              label={passport ? 'Expires' : 'Expires (empty if it never does)'}
              type="date"
              value={doc.expires}
              onChange={put('expires')}
            />
            {passport && (
              <fieldset className="pd-cover wide">
                <legend>Cover colour</legend>
                {COVERS.map(([k, l, hex]) => (
                  <label key={k} title={l}>
                    <input
                      type="radio"
                      name="pd-cover"
                      className="sr-only"
                      checked={(doc.cover ?? 'navy') === k}
                      onChange={() => setDoc((d) => ({ ...d, cover: k }))}
                    />
                    <span aria-hidden="true" style={{ background: hex }} />
                    <span className="sr-only">{l}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {doc.kind === 'visa' && (
              <div>
                <Label htmlFor="pd-entries">Entries</Label>
                <NativeSelect
                  id="pd-entries"
                  className="w-full"
                  value={doc.entries}
                  onChange={(e) => put('entries')(e.target.value)}
                >
                  <NativeSelectOption value="">Not set</NativeSelectOption>
                  <NativeSelectOption value="single">Single</NativeSelectOption>
                  <NativeSelectOption value="multiple">
                    Multiple
                  </NativeSelectOption>
                </NativeSelect>
              </div>
            )}
          </>
        )}
        {!isDoc && (
          <p className="wide muted small">Save a field empty to clear it.</p>
        )}
      </form>
    );
  const body = (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      {form}
      <ErrorLine text={vals === null ? null : error} />
      <DialogFooter className="mt-auto bg-card">
        {old && (
          <button
            type="button"
            className="danger mr-auto"
            disabled={!!busy}
            onClick={async () => {
              if (!sure) return setSure(true);
              const s = await run('remove', () =>
                window.triphunter.savePersona({ removeDoc: old.id }),
              );
              if (s) onSaved(s);
            }}
          >
            {sure ? 'Remove it for good' : 'Remove document'}
          </button>
        )}
        <button type="button" className="ghost" onClick={onClose}>
          Cancel
        </button>
        <button
          type="submit"
          form="persona-edit"
          className="primary"
          disabled={!!busy || vals === null}
        >
          {busy === 'save' ? 'Saving…' : 'Save'}
        </button>
      </DialogFooter>
    </>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      {isDoc ? (
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[940px] sm:grid-cols-[400px_minmax(0,1fr)]">
          <div className="pa-preview max-sm:hidden" aria-hidden="true">
            <DocObject c={card} name={view.name ?? ''} />
            <p className="pa-title">
              {old ? card.title : `New ${card.kind.toLowerCase()}`}
            </p>
          </div>
          <div className="flex flex-col gap-4 p-4">{body}</div>
        </DialogContent>
      ) : (
        <DialogContent className="sm:max-w-[560px]">{body}</DialogContent>
      )}
    </Dialog>
  );
}

// Revealed values hide again 20 seconds after the last reveal.
function Unlocked({
  status,
  settings,
  notice,
  onStatus,
  onRestore,
  onDelete,
}: {
  status: PersonaStatus;
  settings: Settings | null;
  notice: string | null; // from PersonaView, e.g. after a restore
  onStatus: (s: PersonaStatus) => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const view = status.view ?? {};
  const clipSecs = settings?.clipSecs ?? 30;
  const [shown, setShown] = useState<Partial<Record<PersonaKey, string>>>({});
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [sampling, setSampling] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const { error, run } = useTask();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => (clearTimeout(timer.current), clearTimeout(noteTimer.current)),
    [],
  );
  useEffect(() => setShown({}), [status]);
  const show = (next: Partial<Record<PersonaKey, string>>) => {
    setShown(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown({}), 20_000);
  };
  const secret: PersonaKey[] = [
    ...PERSONA_FIELDS.filter(([k, , n]) => n !== 0 && view[k]).map(([k]) => k),
    ...(view.docs ?? [])
      .filter((d) => d.number)
      .map((d) => `doc:${d.id}` as const),
  ];
  const allShown = secret.length > 0 && secret.every((k) => shown[k] != null);
  const say = (t: string) => {
    setNote(t);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), 5_000);
  };
  const today = new Date().toLocaleDateString('en-CA');
  const v: Vault = {
    ...vaultModel(view, shown, today),
    allShown,
    lockMins: settings?.lockMins ?? 5,
    note: error ?? note ?? notice,
    toggle: async (key) => {
      if (shown[key] != null) {
        const { [key]: _, ...rest } = shown;
        return setShown(rest);
      }
      const value = await run('reveal', () => window.triphunter.reveal(key));
      if (value != null) show({ ...shown, [key]: value });
    },
    copy: async (key) => {
      if (
        await run('copy', () =>
          window.triphunter.copyField(key).then(() => true),
        )
      )
        say(
          `Copied. The clipboard clears in ${clipSecs} seconds; Windows clipboard history (Win+V) may still keep it.`,
        );
    },
    toggleAll: async () => {
      if (allShown) return setShown({});
      const list = await run('reveal', () =>
        Promise.all(secret.map((k) => window.triphunter.reveal(k))),
      );
      if (list)
        show(Object.fromEntries(secret.map((k, i) => [k, list[i] ?? ''])));
    },
    edit: setEditing,
    lock: () => window.triphunter.lockPersona(),
    exportBackup: async () => {
      if (await run('export', () => window.triphunter.exportPersona()))
        say('Backup saved.');
    },
    restore: onRestore,
    remove: onDelete,
    sample: import.meta.env.DEV ? () => setSampling(true) : undefined,
  };
  // shortcut: the beta ships the Document style only; PersonaColumns and PersonaMap (PersonaStyles.tsx)
  // return with the personaStyle setting once they have the Document style's latest changes.
  return (
    <main className="results persona-main" aria-labelledby="page-h">
      <PersonaDocument v={v} />
      {sampling && (
        <Confirm
          title="Replace your vault with sample data?"
          body="Development builds only. Everything in the vault is replaced by a made-up traveller with two passports, a visa and a permit. Export a backup first if you might need what's there."
          action="Replace"
          onCancel={() => setSampling(false)}
          onConfirm={async () => {
            setSampling(false);
            const s = await run('sample', () =>
              window.triphunter.samplePersona(),
            );
            if (s) {
              onStatus(s);
              say('Sample data loaded.');
            }
          }}
        />
      )}
      {editing && (
        <EditDialog
          target={editing}
          view={view}
          onClose={() => setEditing(null)}
          onSaved={(s) => {
            setEditing(null);
            onStatus(s);
            say('Saved.');
          }}
        />
      )}
    </main>
  );
}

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

export function PersonaView({ settings }: { settings: Settings | null }) {
  const [status, setStatus] = useState<PersonaStatus | null>(null);
  const [pass, setPass] = useState('');
  const [restore, setRestore] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'restore' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { busy, error, setError, run } = useTask();

  // A note outlives the screen that set it (delete, restore), so it shows briefly on the next one.
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5_000);
    return () => clearTimeout(t);
  }, [note]);
  const openRestore = () => {
    setRestore(true);
    setNote(null);
  };
  const refresh = () =>
    run('load', () => window.triphunter.persona().then(setStatus));
  useEffect(() => {
    refresh();
    return window.triphunter.onPersonaChanged(refresh);
  }, []);
  const done = (s: PersonaStatus | null | undefined) => {
    if (s) setStatus(s);
    setPass('');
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

  const dialogs = (
    <>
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
    </>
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
  else if (!status.exists || !status.unlocked || status.needsPin)
    return (
      <>
        {!status.exists ? (
          <VaultSetup
            mode="create"
            notice={note}
            onStatus={done}
            onRestore={openRestore}
          />
        ) : status.unlocked ? (
          <VaultSetup mode="pin" onStatus={done} />
        ) : (
          <VaultLock
            hasPin={status.pin}
            onStatus={done}
            onRestore={openRestore}
            onDelete={() => setConfirm('delete')}
          />
        )}
        {dialogs}
      </>
    );
  else
    return (
      <>
        <Unlocked
          status={status}
          settings={settings}
          notice={note}
          onStatus={setStatus}
          onRestore={openRestore}
          onDelete={() => setConfirm('delete')}
        />
        {dialogs}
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
      {dialogs}
    </Page>
  );
}
