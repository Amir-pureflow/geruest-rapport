/**
 * Nach der Anmeldung: «Welche Ansicht?» — vier Knöpfe.
 * Die Wahl bleibt im Gerät; oben rechts lässt sie sich jederzeit wechseln.
 *
 * Bis 02.10.2026 war das die allererste Seite und es gab kein Passwort. Seither meldet sich
 * zuerst die Firma an (Anmelden.tsx); welche Daten man danach sieht, entscheidet die Datenbank.
 */
import { useNavigate } from 'react-router-dom';
import { Marke, Wortmarke } from '../ui/Shell';
import { ansichten, gruppen, ansichtSetzen, useAnsicht, type Ansicht } from '../lib/ansicht';
import { supabase } from '../lib/supabase';
import { HardHat, ClipboardList, Users, User, Handshake, ChevronRight, type LucideIcon, Package } from 'lucide-react';

const ICON: Record<Ansicht, LucideIcon> = { bauf: HardHat, sekretariat: ClipboardList, chef: Users, monteur: User, kunde: Handshake, lager: Package };

export function Ansicht() {
  const navigiere = useNavigate();
  const aktuell = useAnsicht();

  function waehlen(a: Ansicht) {
    ansichtSetzen(a);
    navigiere('/', { replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-10 md:max-w-3xl md:px-10">
        <div className="mb-8 text-center">
          <div className="mb-4 flex justify-center"><Marke className="h-16 w-16 rounded-gross" /></div>
          <p><Wortmarke gross /></p>
          <p className="mx-auto mt-2 max-w-xs text-sm text-ink2">Tagesmeldung, Stunden und Freigabe — ohne Papier, ohne Suchen.</p>
          <p className="mt-4 text-xs font-medium uppercase tracking-[0.12em] text-ink3">Wer bist du?</p>
        </div>

        {/* Zwei gleich hohe Spalten (Amir 06.12.: «von der Positionierung nicht clean»): links Büro und darunter Extern,
            rechts die Baustelle — so stehen links und rechts gleich viele Karten auf gleicher Höhe */}
        <div className="grid items-start gap-6 md:grid-cols-2 lg:gap-8">
          {[gruppen().filter((g) => g.key !== 'baustelle'), gruppen().filter((g) => g.key === 'baustelle')].filter((s) => s.length > 0).map((spalte, si) => (
          <div key={si} className="space-y-2.5">
          {spalte.map((g, gi) => (
            <section key={g.key} className="space-y-2.5">
              {/* Nur die erste Gruppe je Spalte hat eine Überschrift; «Extern» steht als kleine Marke in der Karte,
                  damit die Karten links und rechts genau auf gleicher Höhe stehen */}
              {gi === 0 && <p className="lbl mb-0">{g.titel} <span className="normal-case tracking-normal text-ink3/70">· {g.text}</span></p>}
              {ansichten().filter((a) => a.gruppe === g.key).map((a) => (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => waehlen(a.key)}
                  className={'card group flex min-h-[5.75rem] w-full items-center justify-between gap-3 text-left transition hover:-translate-y-px hover:shadow-[0_10px_24px_-14px_rgb(20_20_19/0.25)] active:bg-ground md:h-[6.5rem] ' + (aktuell === a.key ? 'ring-1 ring-accent/50' : '')}
                >
                  <span className="flex min-w-0 items-center gap-3.5">
                    {(() => { const I = ICON[a.key]; return <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-accent-soft text-accent-deep"><I size={22} strokeWidth={1.8} aria-hidden="true" /></span>; })()}
                    <span className="min-w-0">
                      <span className="flex items-baseline gap-2 font-display text-[17px] font-semibold">{a.titel}{a.gruppe === 'extern' ? <span className="rounded-full bg-surface-2 px-2 py-px font-body text-[11px] font-medium text-ink3">extern · per Link</span> : null}{aktuell === a.key ? <span className="rounded-full bg-accent-soft px-2 py-px font-body text-[11px] font-medium text-accent-deep">zuletzt</span> : null}</span>
                      <span className="mt-0.5 block text-sm leading-snug text-ink3 line-clamp-2">{a.text}</span>
                    </span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-ink3/60 transition group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden="true" />
                </button>
              ))}
            </section>
          ))}
          </div>
          ))}
        </div>

        {!supabase && (
          <p className="mt-5 text-center text-xs text-ink3">Offline-Modus — ohne .env läuft die App nur lokal.</p>
        )}
      </main>
    </div>
  );
}
