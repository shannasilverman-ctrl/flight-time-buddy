import { useState } from 'react';
import { Mail, Loader2, AlertCircle } from 'lucide-react';
import { gmailAvailable, importLatestItinerary } from '@/lib/gmail';
import type { ParsedItinerary } from '@/lib/itinerary';

/**
 * Renders nothing at all unless a Google client ID was baked in at build time.
 *
 * A visible "Connect Gmail" button that cannot complete consent is worse than
 * no button — it fails in front of the traveller, and it asks for mailbox
 * access the app is not yet cleared to receive.
 */
export function GmailImport({ onParsed }: { onParsed: (p: ParsedItinerary) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!gmailAvailable()) return null;

  const run = async () => {
    setBusy(true);
    setMessage(null);
    const out = await importLatestItinerary();
    setBusy(false);

    switch (out.status) {
      case 'ok':
        onParsed(out.parsed);
        setMessage(null);
        break;
      case 'none':
        setMessage("We couldn't find a recent flight confirmation. Paste one below instead.");
        break;
      case 'denied':
        setMessage('Gmail access was declined. Paste your confirmation below instead.');
        break;
      default:
        setMessage("Gmail didn't respond. Paste your confirmation below instead.");
    }
  };

  return (
    <div className="space-y-2">
      <button type="button" className="btn-ghost w-full" onClick={() => void run()} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
        {busy ? 'Checking your inbox…' : 'Find my flight in Gmail'}
      </button>
      <p className="text-xs text-muted-foreground">
        Read-only, and only your most recent confirmation. The email is read in your browser and
        never sent anywhere — we have no server to send it to.
      </p>
      {message ? (
        <p className="flex items-start gap-2 rounded-xl bg-muted px-3.5 py-2.5 text-xs text-muted-foreground">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {message}
        </p>
      ) : null}
    </div>
  );
}
