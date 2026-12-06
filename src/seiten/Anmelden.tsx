/**
 * Anmeldung der Firma — die erste Seite, wenn `MODUS_ANMELDUNG = login` gesetzt ist (02.10.2026).
 *
 * Eine Anmeldung je Firma. Danach kommt wie bisher «Welche Ansicht?» mit Bauführer, Chefmonteur,
 * Monteur und Sekretariat. An der Arbeit danach ändert sich nichts.
 *
 * Das Gerät bleibt angemeldet, bis jemand abmeldet. Das ist Absicht: das Teamgerät steht auf der
 * Baustelle und niemand tippt dort jeden Abend ein Passwort.
 */
import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Marke, Wortmarke } from '../ui/Shell';
import { anmelden, personLaden } from '../lib/konto';
import { festeAnsicht } from '../lib/ansicht';
import { supabase } from '../lib/supabase';

export function Anmelden() {
  const [email, setEmail] = useState('');
  const [passwort, setPasswort] = useState('');
  const [zeigePasswort, setZeigePasswort] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');

  async function absenden(ev: React.FormEvent) {
    ev.preventDefault();
    if (laeuft) return;
    if (!email.trim() || !passwort) { setFehler('E-Mail und Passwort eingeben.'); return; }
    setLaeuft(true);
    setFehler('');
    const f = await anmelden(email, passwort);
    setLaeuft(false);
    if (f) { setFehler(f); return; }
    // Persönlicher Zugang (0033): Ansicht steht fest → direkt los. Sonst (Firmen-Zugang) zur Rollenwahl.
    // Ganz neu laden, nicht nur die Adresse wechseln: die App prüft die Anmeldung beim Start, sonst
    // stünde man nach dem Anmelden wieder vor dem Formular.
    await personLaden().catch(() => undefined);
    location.replace(festeAnsicht() ? '/' : '/ansicht');
  }

  return (
    <div className="flex min-h-screen flex-col">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-10">
        <div className="mb-8 text-center">
          <div className="mb-4 flex justify-center"><Marke className="h-16 w-16 rounded-[18px]" /></div>
          <p><Wortmarke gross /></p>
          {/* Zweiter Satz zusammen (21.10.2026): sonst brach es «… Freigabe. Ohne» / «Papier, ohne Suchen.» */}
          <p className="mx-auto mt-2 max-w-xs text-sm text-ink2">Tagesmeldung, Stunden und Freigabe. <span className="whitespace-nowrap">Ohne Papier, ohne Suchen.</span></p>
        </div>

        <form onSubmit={(e) => void absenden(e)} className="card space-y-3">
          <div>
            <h1 className="font-display text-[17px] font-semibold">Anmelden</h1>
            <p className="mt-0.5 text-xs text-ink3">Mit deiner Adresse, z. B. vorname.nachname@firma.ch.</p>
          </div>

          <div>
            <label className="lbl" htmlFor="firma-email">E-Mail</label>
            <input
              id="firma-email"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="vorname.nachname@firma.ch"
              className="field"
            />
          </div>

          <div>
            <label className="lbl" htmlFor="firma-passwort">Passwort</label>
            {/* T-39 (übernommen in T-44): Auge im Feld statt Knopf «zeigen» daneben */}
            <div className="relative">
              <input
                id="firma-passwort"
                type={zeigePasswort ? 'text' : 'password'}
                autoComplete="current-password"
                value={passwort}
                onChange={(e) => setPasswort(e.target.value)}
                className="field pr-12"
              />
              <button
                type="button"
                onClick={() => setZeigePasswort((z) => !z)}
                className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-[12px] text-ink3 transition-colors hover:text-ink"
                aria-pressed={zeigePasswort}
                aria-label={zeigePasswort ? 'Passwort verbergen' : 'Passwort zeigen'}
                title={zeigePasswort ? 'Passwort verbergen' : 'Passwort zeigen'}
              >
                {zeigePasswort ? <EyeOff size={18} strokeWidth={1.8} aria-hidden="true" /> : <Eye size={18} strokeWidth={1.8} aria-hidden="true" />}
              </button>
            </div>
          </div>

          {fehler && <p className="rounded-[10px] border border-accent/40 bg-accent-soft px-3 py-2 text-sm text-accent-deep">{fehler}</p>}

          <button type="submit" disabled={laeuft} className="cta disabled:opacity-70">
            {laeuft ? 'Einen Moment …' : 'Anmelden'}
          </button>

          <p className="text-[11px] text-ink3">
            Das Gerät bleibt angemeldet, bis jemand abmeldet. Auf dem Teamgerät soll niemand jeden Abend ein Passwort tippen.
          </p>
        </form>

        {!supabase && (
          <p className="mt-5 text-center text-xs text-ink3">Offline-Modus. Ohne Datenverbindung geht die Anmeldung nicht.</p>
        )}
      </main>
    </div>
  );
}
