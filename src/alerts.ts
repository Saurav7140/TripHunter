// Sends a fare alert to each channel the user turned on. Main process only. Alert text is route and price, never Persona data.
import { Notification } from 'electron';
import nodemailer from 'nodemailer';
import { getSecret } from './store';
import { CHANNELS } from './saved';
import type { Channel, Settings } from './saved';
const TITLE = 'TripHunter fare alert';

const timeout = () => AbortSignal.timeout(20_000);

async function post(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, method: 'POST', signal: timeout() });
  } catch {
    // The URL can hold a bot token, so the network error itself is not shown.
    throw new Error("couldn't connect. Check your internet connection.");
  }
}

async function send(
  channel: Channel,
  text: string,
  s: Settings,
  onClick: () => void,
) {
  if (channel === 'desktop') {
    if (!Notification.isSupported())
      throw new Error('not supported on this PC.');
    const n = new Notification({ title: TITLE, body: text });
    n.on('click', onClick);
    n.show();
    return;
  }
  if (channel === 'email') {
    const pass = await getSecret('smtp');
    if (!s.email.host || !s.email.user || !s.email.to || !pass)
      throw new Error('set the server, login, password and recipient first.');
    await nodemailer
      .createTransport({
        host: s.email.host,
        port: s.email.port,
        secure: s.email.secure,
        requireTLS: !s.email.secure, // never send the password unencrypted
        auth: { user: s.email.user, pass },
        connectionTimeout: 20_000,
        greetingTimeout: 20_000,
        socketTimeout: 20_000,
      })
      .sendMail({
        from: s.email.user,
        to: s.email.to,
        subject: TITLE,
        text,
      });
    return;
  }
  if (channel === 'ntfy') {
    const res = await post(
      `https://ntfy.sh/${encodeURIComponent(s.ntfy.topic)}`,
      { body: text, headers: { Title: TITLE, Tags: 'airplane' } },
    );
    if (!res.ok) throw new Error(`ntfy.sh answered ${res.status}.`);
    return;
  }
  const token = await getSecret('telegram');
  if (!token || !s.telegram.chatId)
    throw new Error('set the bot token and chat ID first.');
  const res = await post(`https://api.telegram.org/bot${token}/sendMessage`, {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: s.telegram.chatId, text }),
  });
  if (!res.ok) {
    const d = (await res.json().catch(() => null)) as {
      description?: unknown;
    } | null;
    throw new Error(
      typeof d?.description === 'string'
        ? `${d.description}.`
        : `Telegram answered ${res.status}.`,
    );
  }
}

const NAMES: Record<Channel, string> = {
  desktop: 'Desktop',
  email: 'Email',
  ntfy: 'ntfy',
  telegram: 'Telegram',
};

// One line per channel tried, e.g. "Email: sent" or "ntfy: failed, ntfy.sh answered 429."
export async function sendTo(
  channels: Channel[],
  text: string,
  s: Settings,
  onClick: () => void,
): Promise<string[]> {
  return Promise.all(
    channels.map((c) =>
      send(c, text, s, onClick).then(
        () => `${NAMES[c]}: sent`,
        (e: unknown) =>
          `${NAMES[c]}: failed, ${e instanceof Error ? e.message : 'unknown error.'}`,
      ),
    ),
  );
}

export const enabled = (s: Settings): Channel[] =>
  CHANNELS.filter((c) => (c === 'desktop' ? s.desktop : s[c].on));
