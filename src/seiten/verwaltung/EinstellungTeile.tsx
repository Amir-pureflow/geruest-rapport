/**
 * Bausteine der Einstellungen (T-70): Gruppe (Titel links, Karten rechts), Zeile (eine Einstellung: Titel + eine Zeile
 * Text links, Bedienung rechts — am Handy darunter) und das Speichern mit Rückmeldung. Ziel: ruhig wie die
 * Einstellungen grosser Apps — wenige Gruppen, eine Zeile Text, keine Technik.
 */
import { useState, type ReactNode } from 'react';
import { Meldung } from '../../ui/Meldung';
import { ohneTechnik } from '../../lib/verwaltung';

export function Gruppe({ id, titel, text, children }: { id: string; titel: string; text?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={id + '-titel'}
      className="scroll-mt-28 grid gap-3 border-t border-line pt-6 first:border-t-0 first:pt-0 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10 lg:pt-8">
      <header className="lg:pt-1">
        <h2 id={id + '-titel'} className="font-display text-base font-semibold">{titel}</h2>
        {text && <p className="mt-0.5 text-xs leading-snug text-ink3">{text}</p>}
      </header>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}

/** Weisse Karte mit Zeilen, getrennt durch feine Linien. `@container`: die Zeilen richten sich nach der Kartenbreite. */
export function Karte({ children }: { children: ReactNode }) {
  return <div className="@container card divide-y divide-line py-1">{children}</div>;
}

export function Zeile({ titel, text, children, unten, id }: {
  titel: string;
  text?: ReactNode;
  children?: ReactNode;
  /** Unter der Zeile, volle Breite (z. B. aufgeklapptes Formular) */
  unten?: ReactNode;
  id?: string;
}) {
  return (
    <div id={id} className="py-3.5">
      <div className="flex flex-col gap-2.5 @2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-6">
        <div className="min-w-0 @2xl:w-72 @2xl:shrink">
          <h3 className="text-sm font-semibold text-ink">{titel}</h3>
          {text && <p className="mt-0.5 text-xs leading-snug text-ink3">{text}</p>}
        </div>
        {children && <div className="flex min-w-0 flex-wrap items-center gap-2 @2xl:justify-end">{children}</div>}
      </div>
      {unten}
    </div>
  );
}

/**
 * Speichern mit Rückmeldung: «Gespeichert ✓» als Toast, ein Fehler als Satz unter der Zeile (ohne Migrationsnummern).
 * Während gespeichert wird, ist ein zweites Speichern gesperrt — wie vorher in jeder Karte.
 */
export function useSpeichern() {
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState('');
  const [ok, setOk] = useState('');
  async function los(f: () => Promise<string | null>, okText: string): Promise<boolean> {
    if (speichert) return false;
    setSpeichert(true);
    setFehler('');
    setOk('');
    const e = await f();
    setSpeichert(false);
    if (e) { setFehler(ohneTechnik(e)); return false; }
    setOk(okText);
    return true;
  }
  const anzeige = (
    <>
      {fehler && <p role="alert" className="mt-2 text-xs font-semibold text-accent-deep">{fehler}</p>}
      <Meldung text={ok || false} weg={() => setOk('')} />
    </>
  );
  return { speichert, los, anzeige };
}

/** Leiser Hinweis in einer Zeile, wenn die Firma etwas noch nicht kennt — ohne Technik. */
export function NochNicht({ children }: { children: ReactNode }) {
  return <span className="text-amber-deep">{children}</span>;
}
