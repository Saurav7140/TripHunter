// Persona vault encryption: AES-256-GCM with a key derived from the user's passphrase (scrypt). Node only.
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
  scrypt,
} from 'node:crypto';
import { COVERS, DOC_KINDS, PERSONA_DATES, PERSONA_FIELDS } from './saved.ts'; // with .ts so node's test runner can load it
import type { Persona, PersonaDoc } from './saved';

// OWASP's scrypt minimum is N=2^17, r=8, p=1; that needs ~128 MiB, above Node's 32 MiB default.
const N = 2 ** 17,
  r = 8,
  p = 1;

type Sealed = {
  v: 1;
  n: number;
  salt: string;
  iv: string;
  tag: string;
  data: string;
};

const derive = (pass: string, salt: Buffer, n: number) =>
  new Promise<Buffer>((ok, fail) =>
    scrypt(
      pass.normalize('NFC'),
      salt,
      32,
      { N: n, r, p, maxmem: 256 * 1024 * 1024 },
      (e, key) => (e ? fail(e) : ok(key)),
    ),
  );

export const seal = (persona: Persona, pass: string) =>
  sealText(JSON.stringify(persona), pass);

export async function sealText(text: string, pass: string): Promise<string> {
  const salt = randomBytes(16),
    iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', await derive(pass, salt, N), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  const sealed: Sealed = {
    v: 1,
    n: N,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: c.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
  return JSON.stringify(sealed);
}

// Throws one plain message for a wrong passphrase and for a damaged or foreign file alike.
export const unseal = async (text: string, pass: string): Promise<Persona> =>
  cleanPersona(JSON.parse(await unsealText(text, pass)));

export async function unsealText(text: string, pass: string): Promise<string> {
  try {
    const s = JSON.parse(text) as Sealed;
    if (s.v !== 1 || ![2 ** 15, 2 ** 16, 2 ** 17, 2 ** 18].includes(s.n))
      throw new Error();
    const d = createDecipheriv(
      'aes-256-gcm',
      await derive(pass, Buffer.from(s.salt, 'base64'), s.n),
      Buffer.from(s.iv, 'base64'),
    );
    d.setAuthTag(Buffer.from(s.tag, 'base64'));
    const json = Buffer.concat([
      d.update(Buffer.from(s.data, 'base64')),
      d.final(),
    ]).toString('utf8');
    JSON.parse(json); // a damaged or foreign file fails here, inside the one message
    return json;
  } catch {
    throw new Error(
      "Wrong passphrase, or this isn't a TripHunter Persona file.",
    );
  }
}

const text = (v: unknown, max = 500) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';
const date = (v: unknown) => {
  const t = text(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t)) ? t : '';
};
const country = (v: unknown) =>
  /^[A-Z]{2}$/.test(text(v, 2)) ? text(v, 2) : '';

function cleanDoc(input: unknown): PersonaDoc | null {
  const d = (input ?? {}) as Record<string, unknown>;
  const kind = DOC_KINDS.find(([k]) => k === d.kind)?.[0];
  if (!kind) return null;
  const id = text(d.id, 40);
  return {
    id: /^[\w-]+$/.test(id) ? id : randomUUID(),
    kind,
    country: country(d.country),
    type: text(d.type, 100),
    nationality: text(d.nationality, 100),
    number: text(d.number, 100),
    issued: date(d.issued),
    expires: date(d.expires),
    entries:
      d.entries === 'single' || d.entries === 'multiple' ? d.entries : '',
    ...(kind === 'passport' && COVERS.some(([c]) => c === d.cover)
      ? { cover: d.cover as PersonaDoc['cover'] }
      : {}),
  };
}

// Keeps only known fields, as trimmed strings of a sane length. Older vaults kept one passport
// (passport, passportCountry, passportIssued, passportExpiry, nationality) and one visa (visa, visaExpiry)
// as fields: each becomes a document, the passport first.
export function cleanPersona(input: unknown): Persona {
  const i = (input ?? {}) as Record<string, unknown>;
  const out: Persona = {};
  for (const [k] of PERSONA_FIELDS) {
    const v = PERSONA_DATES.includes(k) ? date(i[k]) : text(i[k]);
    if (v) out[k] = v;
  }
  const passport =
    text(i.passport) ||
    country(i.passportCountry) ||
    date(i.passportIssued) ||
    date(i.passportExpiry) ||
    text(i.nationality)
      ? [
          {
            kind: 'passport',
            number: i.passport,
            country: i.passportCountry,
            nationality: i.nationality,
            issued: i.passportIssued,
            expires: i.passportExpiry,
          },
        ]
      : [];
  const docs = Array.isArray(i.docs)
    ? i.docs
    : text(i.visa) || date(i.visaExpiry)
      ? [{ kind: 'visa', number: i.visa, expires: i.visaExpiry }]
      : [];
  out.docs = [...passport, ...docs]
    .slice(0, 40)
    .map(cleanDoc)
    .filter((d): d is PersonaDoc => !!d);
  return out;
}
