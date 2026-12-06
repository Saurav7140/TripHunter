// Persona vault encryption: AES-256-GCM with a key derived from the user's passphrase (scrypt). Node only.
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt,
} from 'node:crypto';
import { PERSONA_FIELDS } from './saved.ts'; // with .ts so node's test runner can load it
import type { Persona } from './saved';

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

export async function seal(persona: Persona, pass: string): Promise<string> {
  const salt = randomBytes(16),
    iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', await derive(pass, salt, N), iv);
  const data = Buffer.concat([
    c.update(JSON.stringify(persona), 'utf8'),
    c.final(),
  ]);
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
export async function unseal(text: string, pass: string): Promise<Persona> {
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
    return cleanPersona(JSON.parse(json));
  } catch {
    throw new Error(
      "Wrong passphrase, or this isn't a TripHunter Persona file.",
    );
  }
}

// Keeps only known fields, as trimmed strings of a sane length.
export function cleanPersona(input: unknown): Persona {
  const i = (input ?? {}) as Record<string, unknown>;
  const out: Persona = {};
  for (const [k] of PERSONA_FIELDS) {
    const v = i[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 500);
  }
  return out;
}
