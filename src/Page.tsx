import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { errText } from './Results';

// A full-width screen under the top nav (Saved, Alerts, Persona).
export function Page({
  title,
  sub,
  wide = false,
  children,
}: {
  title: string;
  sub: string;
  wide?: boolean; // full window width, e.g. Saved's three columns
  children: React.ReactNode;
}) {
  return (
    <main className="results" aria-labelledby="page-h">
      <div className="results-head">
        <div>
          <h1 id="page-h">{title}</h1>
          <p className="muted small">{sub}</p>
        </div>
      </div>
      <div className="scroll min-h-0 flex-1">
        <div className="page" style={wide ? { maxWidth: 'none' } : undefined}>
          {children}
        </div>
      </div>
    </main>
  );
}

// Runs one action at a time and keeps its error message for display.
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(name: string, task: () => Promise<T>) {
    setBusy(name);
    setError(null);
    try {
      return await task();
    } catch (e) {
      setError(errText(e));
      return undefined;
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, setError, run };
}

export function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <p className="error" role="alert">
      {text}
    </p>
  ) : null;
}

export function Confirm({
  title,
  body,
  action,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  action: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="bg-card">
          <button className="ghost" onClick={onCancel}>
            Cancel
          </button>
          <button className="danger" onClick={onConfirm}>
            {action}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
