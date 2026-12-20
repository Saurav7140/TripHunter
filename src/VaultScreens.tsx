// The Persona vault's full-screen setup (checklist) and lock (final approach) screens, over a night airport.
import { useState } from 'react';
import { MIN_PASSPHRASE, pinProblem } from './saved';
import type { PersonaStatus } from './saved';
import { errText } from './Results';

const at = (t: number) => {
  const k = (1 - t) ** 1.8;
  return { y: 520 + 280 * k, l: 730 - 290 * k, r: 770 + 290 * k, k };
};
const EDGES = Array.from({ length: 10 }, (_, i) => at(i / 10)).flatMap((p) => [
  { x: p.l - 5 * p.k, y: p.y, r: 1 + 3 * p.k },
  { x: p.r + 5 * p.k, y: p.y, r: 1 + 3 * p.k },
]);
const MARKS = Array.from({ length: 8 }, (_, i) => {
  const p = at(i / 8 + 0.04),
    w = 2 + 8 * p.k;
  return { x: 750 - w / 2, y: p.y - 6 * p.k - 3, w, h: 4 + 22 * p.k };
});
const TAXI = Array.from({ length: 10 }, (_, i) => {
  const t = i / 9;
  return {
    x: 800 + 260 * t,
    y: 600 - 64 * t + 30 * Math.sin(t * Math.PI),
    r: 2.6 - 1.4 * t,
  };
});
const WINS = Array.from({ length: 22 }, (_, i) => ({
  x: 912 + i * 15,
  o: [1, 0.5, 1, 1, 0.3, 1, 0.8][i % 7],
}));
const BUILDINGS = [
  [0, 482, 40, 38],
  [44, 460, 26, 60],
  [74, 490, 50, 30],
  [128, 470, 22, 50],
  [154, 496, 60, 24],
  [218, 476, 30, 44],
  [252, 492, 70, 28],
  [326, 484, 24, 36],
  [354, 500, 80, 20],
];
const STARS = [
  [640, 70],
  [820, 140],
  [1000, 60],
  [1220, 190],
  [700, 250],
  [1140, 300],
  [60, 90],
  [380, 40],
];

// jet: centre x, y and scale in the 1280×800 scene.
function Scene({
  jet,
  lit,
  caption,
}: {
  jet: number[];
  lit: boolean;
  caption: string;
}) {
  return (
    <>
      <svg
        className="vs-art"
        viewBox="0 0 1280 800"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <rect y="210" width="1280" height="170" fill="#0a0e18" />
        <rect y="380" width="1280" height="90" fill="#0f1524" />
        <rect y="470" width="1280" height="50" fill="#182033" />
        {STARS.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={1.2} fill="#d9dde4" opacity={0.7} />
        ))}
        {BUILDINGS.map(([x, y, w, h], i) => (
          <rect key={i} x={x} y={y} width={w} height={h} fill="#0c111d" />
        ))}
        <rect y="520" width="1280" height="280" fill="#07090f" />
        <path d="M900 520 V478 H1250 V520Z" fill="#141b2b" />
        <path d="M930 478 L960 464 H1220 L1240 478Z" fill="#182033" />
        {WINS.map((w, i) => (
          <rect
            key={i}
            x={w.x}
            y={492}
            width={9}
            height={12}
            fill="#fbd38d"
            opacity={w.o}
          />
        ))}
        <path
          d="M950 520 L940 540 M1040 520 L1030 548 M1130 520 L1124 544"
          stroke="#2b3242"
          strokeWidth="6"
        />
        <rect x="852" y="376" width="16" height="144" fill="#141b2b" />
        <path d="M834 352 H886 L880 378 H840Z" fill="#182033" />
        <rect
          x="842"
          y="358"
          width="36"
          height="12"
          fill="#fbd38d"
          opacity=".5"
        />
        <circle className="vs-bcn" cx="860" cy="344" r="4" fill="#4ade80" />
        <path d="M730 520 L770 520 L1060 800 L440 800Z" fill="#10141d" />
        {EDGES.map((e, i) => (
          <circle key={i} cx={e.x} cy={e.y} r={e.r} fill="#e8eaee" />
        ))}
        {MARKS.map((m, i) => (
          <rect
            key={i}
            className={lit ? 'vs-rabbit' : undefined}
            x={m.x}
            y={m.y}
            width={m.w}
            height={m.h}
            fill={lit ? 'var(--lit)' : '#2b3242'}
            style={{ animationDelay: i * 0.1 + 's' }}
          />
        ))}
        {TAXI.map((t, i) => (
          <circle key={i} cx={t.x} cy={t.y} r={t.r} fill="#60a5fa" />
        ))}
        <g
          className="vs-jet"
          style={{
            transform: `translate(${jet[0]}px, ${jet[1]}px) scale(${jet[2]})`,
          }}
        >
          <g transform="translate(-80 -40)">
            <circle cx="58" cy="46" r="16" fill="#fbd38d" opacity=".18" />
            <circle cx="102" cy="46" r="16" fill="#fbd38d" opacity=".18" />
            <path d="M4 40 L66 34 H94 L156 40 L94 44 H66Z" fill="#b6bdc9" />
            <path d="M68 52 L80 20 L92 52Z" fill="#d9dde4" />
            <ellipse cx="80" cy="40" rx="11" ry="12" fill="#e8eaee" />
            <circle cx="80" cy="36" r="4" fill="#182033" />
            <circle cx="58" cy="46" r="5" fill="#fff" />
            <circle cx="102" cy="46" r="5" fill="#fff" />
            <circle cx="6" cy="40" r="2.5" fill="#ef4444" />
            <circle cx="154" cy="40" r="2.5" fill="#22c55e" />
          </g>
        </g>
      </svg>
      <p className="vs-foot">
        Encrypted on this PC · No payment cards · Never sent anywhere
      </p>
      <p className="vs-foot vs-right">{caption}</p>
    </>
  );
}

// Six digits typed into a hidden field; onFull returns an error to shake and clear, or nothing.
function usePin(onFull: (pin: string) => Promise<string | null | undefined>) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const type = async (v: string) => {
    if (wrong) return;
    setPin(v);
    if (v) setErr(null);
    if (v.length < 6) return;
    const e = await onFull(v);
    if (!e) return;
    setErr(e);
    setWrong(true);
    setTimeout(() => {
      setPin('');
      setWrong(false);
    }, 900);
  };
  return { pin, err, wrong, type, clear: () => setPin('') };
}

function PinField({
  p,
  label,
}: {
  p: ReturnType<typeof usePin>;
  label: string;
}) {
  const [focused, setFocused] = useState(true);
  return (
    <label className="vs-pinbox">
      <span className={'vs-dots' + (p.wrong ? ' vs-shake' : '')}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className="vs-dot"
            data-on={i < p.pin.length || undefined}
            data-wrong={p.wrong || undefined}
            data-last={(i === p.pin.length - 1 && !p.wrong) || undefined}
          />
        ))}
      </span>
      <span role="status" className={'vs-status' + (p.err ? ' vs-err' : '')}>
        {p.err ??
          (focused ? `${p.pin.length} of 6` : 'Click here, then type your PIN')}
      </span>
      <input
        value={p.pin}
        onChange={(e) => p.type(e.target.value.replace(/\D/g, '').slice(0, 6))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        aria-label={label}
      />
    </label>
  );
}

function Field({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <label className="vs-label">
      {label}
      <input
        className="vs-field"
        type="password"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

const Check = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 14 14"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    aria-hidden="true"
  >
    <path d="M2.5 7.5 L5.5 10.5 L11.5 3.5" />
  </svg>
);

function Row({
  n,
  step,
  title,
  hint,
  onBack,
  children,
}: {
  n: number;
  step: number;
  title: string;
  hint: string;
  onBack?: () => void;
  children?: React.ReactNode;
}) {
  const state = step > n ? 'done' : step === n ? 'active' : 'pending';
  return (
    <div className="vs-row" data-state={state}>
      <div className="vs-row-head">
        <span className="vs-num">{state === 'done' ? <Check /> : n}</span>
        <span className="vs-row-text">
          <span className="vs-row-t">{title}</span>
          <span className="vs-row-h">{hint}</span>
        </span>
        {state === 'active' && onBack && (
          <button type="button" className="vs-link" onClick={onBack}>
            Back
          </button>
        )}
      </div>
      {state === 'active' && <div className="vs-row-body">{children}</div>}
    </div>
  );
}

const JET = [
  [1075, 512, 0.3],
  [1040, 545, 0.42],
  [905, 585, 0.62],
  [800, 600, 0.8],
  [752, 470, 0.28],
];
const PHASE = [
  'At the gate',
  'Pushing back',
  'Taxiing',
  'Holding short',
  'Cleared for take-off',
];

// 'create': a new vault (PIN, then recovery passphrase). 'pin': unlocked by passphrase or backup, choose a PIN.
export function VaultSetup({
  mode,
  notice,
  onStatus,
  onRestore,
}: {
  mode: 'create' | 'pin';
  notice?: string | null; // e.g. "Vault deleted." after a delete
  onStatus: (s: PersonaStatus) => void;
  onRestore?: () => void;
}) {
  const create = mode === 'create';
  const [step, setStep] = useState(create ? 0 : 1);
  const [first, setFirst] = useState('');
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [passErr, setPassErr] = useState<string | null>(null);
  const [made, setMade] = useState<PersonaStatus | null>(null);

  const p = usePin(async (v) => {
    if (step === 1) {
      const problem = pinProblem(v);
      if (problem) return problem;
      setTimeout(() => {
        setFirst(v);
        setStep(2);
        p.clear();
      }, 250);
      return null;
    }
    if (v !== first) {
      setTimeout(() => setStep(1), 900);
      return "Those PINs didn't match. Choose your PIN again.";
    }
    if (create) {
      setTimeout(() => setStep(3), 250);
      return null;
    }
    try {
      onStatus(await window.triphunter.setPersonaPin(v));
      return null;
    } catch (e) {
      return errText(e);
    }
  });
  const back = () => {
    p.clear();
    setStep(step - 1);
  };
  const len = pass.length,
    match = len >= MIN_PASSPHRASE && again === pass;
  const hint =
    passErr ??
    (len < MIN_PASSPHRASE
      ? `${MIN_PASSPHRASE - len} more character${MIN_PASSPHRASE - len === 1 ? '' : 's'}`
      : !again
        ? 'Now type it again'
        : again !== pass
          ? "The two don't match yet"
          : 'They match');
  const done = step === 4;

  return (
    <main className="vault-scene" aria-labelledby="vault-h">
      <Scene jet={JET[step]} lit={done} caption={`Gate B4 · ${PHASE[step]}`} />
      <div className="vs-col vs-col-setup">
        <span className="vs-eyebrow">Persona vault</span>
        <h1 id="vault-h" className="vs-h1 vs-h1-sm">
          {done
            ? 'Ready for departure.'
            : create
              ? 'Set up your vault.'
              : 'Choose a PIN.'}
        </h1>
        <p className="vs-sub">
          {done
            ? "Your vault is ready. Export a backup from Persona once you've added your details."
            : create
              ? 'Three quick steps. It all stays on this PC, encrypted.'
              : 'Persona now opens with a 6-digit PIN. The passphrase you just used stays as your recovery passphrase.'}
        </p>
        {notice && step === 0 && (
          <p role="status" className="vs-status vs-ok">
            {notice}
          </p>
        )}
        <div className="vs-rows">
          <Row
            n={1}
            step={step}
            title="Choose a 6-digit PIN"
            hint="For opening Persona each day"
          >
            <PinField p={p} label="Choose a 6-digit PIN" />
          </Row>
          <Row
            n={2}
            step={step}
            title="Confirm your PIN"
            hint="Same six digits, just to be sure"
            onBack={back}
          >
            <PinField p={p} label="Type the same 6-digit PIN again" />
          </Row>
          <Row
            n={3}
            step={create ? step : 4}
            title="Recovery passphrase"
            hint={
              create
                ? 'If you forget your PIN. Lose both and nobody can open it.'
                : 'Kept from the passphrase you just used'
            }
            onBack={back}
          >
            <form
              className="vs-form"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!match || busy) return;
                setBusy(true);
                setPassErr(null);
                try {
                  setMade(await window.triphunter.createPersona(first, pass));
                  setStep(4);
                } catch (err) {
                  setPassErr(errText(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <span className="vs-pair">
                <Field
                  label={`At least ${MIN_PASSPHRASE} characters`}
                  value={pass}
                  onChange={setPass}
                  autoFocus
                />
                <Field
                  label="Type it again"
                  value={again}
                  onChange={setAgain}
                />
              </span>
              <span
                role="status"
                className={
                  'vs-status' + (passErr ? ' vs-err' : match ? ' vs-ok' : '')
                }
              >
                {hint}
              </span>
              <span>
                <button className="vs-primary" disabled={!match || busy}>
                  {busy ? 'Setting up…' : 'Finish setup'}
                </button>
              </span>
            </form>
          </Row>
        </div>
        {step === 0 && (
          <span className="vs-actions">
            <button
              type="button"
              className="vs-primary"
              onClick={() => setStep(1)}
            >
              Start
            </button>
            {onRestore && (
              <button type="button" className="vs-link" onClick={onRestore}>
                Restore from a backup
              </button>
            )}
          </span>
        )}
        {done && made && (
          <span className="vs-actions">
            <button
              type="button"
              className="vs-primary"
              autoFocus
              onClick={() => onStatus(made)}
            >
              Open Persona
            </button>
          </span>
        )}
      </div>
    </main>
  );
}

// PIN on a vault that has one; the passphrase on an older vault or after "Forgot PIN?".
export function VaultLock({
  hasPin,
  onStatus,
  onRestore,
  onDelete,
}: {
  hasPin: boolean;
  onStatus: (s: PersonaStatus) => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const [forgot, setForgot] = useState(false);
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [passErr, setPassErr] = useState<string | null>(null);
  const p = usePin(async (pin) => {
    try {
      const s = await window.triphunter.unlockPersona({ pin });
      setOpen(true);
      setTimeout(() => onStatus(s), 700);
      return null;
    } catch (e) {
      return errText(e);
    }
  });
  const usePass = !hasPin || forgot;
  const t = open ? 1 : usePass ? 0 : p.pin.length / 6;
  const x = 1150 - 400 * t,
    y = 120 + 440 * t;

  return (
    <main className="vault-scene" aria-labelledby="vault-h">
      <Scene
        jet={open ? [x, y + 70, 2.2] : [x, y, 0.35 + 1.5 * t]}
        lit={open}
        caption={`Runway 27 · ${open ? 'Touchdown' : 3000 - p.pin.length * 500 + ' ft'}`}
      />
      <div className="vs-col vs-col-lock">
        {usePass ? (
          <>
            <h1 id="vault-h" className="vs-h1 vs-h1-sm">
              {forgot ? 'Forgot your PIN?' : 'Persona now opens with a PIN.'}
            </h1>
            <p className="vs-sub">
              {forgot
                ? 'Enter your recovery passphrase, then choose a new PIN.'
                : 'Enter your passphrase once more. It becomes your recovery passphrase, then you choose a PIN.'}
            </p>
            <form
              className="vs-form"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!pass || busy) return;
                setBusy(true);
                setPassErr(null);
                try {
                  onStatus(await window.triphunter.unlockPersona({ pass }));
                } catch (err) {
                  setPassErr(errText(err));
                  setBusy(false);
                }
              }}
            >
              <span className="vs-one">
                <Field
                  label={forgot ? 'Recovery passphrase' : 'Passphrase'}
                  value={pass}
                  onChange={setPass}
                  autoFocus
                />
              </span>
              <span role="alert" className="vs-status vs-err">
                {passErr}
              </span>
              <span className="vs-actions">
                <button className="vs-primary" disabled={!pass || busy}>
                  {busy ? 'Unlocking…' : 'Continue'}
                </button>
                {forgot && (
                  <button
                    type="button"
                    className="vs-link"
                    onClick={() => {
                      setForgot(false);
                      setPassErr(null);
                    }}
                  >
                    Back to PIN
                  </button>
                )}
              </span>
            </form>
          </>
        ) : (
          <>
            <h1 id="vault-h" className="vs-h1">
              {open ? 'Welcome back.' : 'Persona is locked.'}
            </h1>
            <p className="vs-sub vs-sub-lg">
              {open
                ? 'Touchdown. Your passport, visas and IDs are open.'
                : 'Type your 6-digit PIN to bring it in to land.'}
            </p>
            <PinField p={p} label="6-digit PIN" />
          </>
        )}
        <span className="vs-actions vs-links">
          {!usePass && (
            <button
              type="button"
              className="vs-link"
              onClick={() => setForgot(true)}
            >
              Forgot PIN?
            </button>
          )}
          <button type="button" className="vs-link" onClick={onRestore}>
            Restore from a backup
          </button>
          <button
            type="button"
            className="vs-link vs-danger"
            onClick={onDelete}
          >
            Delete vault
          </button>
        </span>
      </div>
    </main>
  );
}
