import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, Info, X } from 'lucide-react';

/**
 * Rückmeldung als ruhiger Toast (T-36, Stil A): weiss, feine Linie, kleines Status-Symbol — statt grüner und roter
 * Bänder mitten in der Seite, die das Layout verschoben. Liegt unten über der Seite (am Handy über die Breite, am PC
 * unten rechts) und verschwindet selbst: «ok»/«info» nach 4 s, «fehler» nach 8 s (oder mit ×).
 *
 * Vorlesen: Die zwei Bereiche (`aria-live` polite / assertive) bleiben fest im Dokument; die Meldung wird hineingesetzt
 * und darum angesagt. Fehler, die zu einem Feld gehören, bleiben beim Feld — dieser Baustein ist für Rückmeldungen
 * zur ganzen Seite («Gespeichert ✓», «Konnte nicht speichern: …»).
 *
 * Gebrauch: `<Meldung text={rueckmeldung} art="ok" weg={() => setRueckmeldung(null)} />` — `text` leer = nichts.
 */
export type MeldungArt = 'ok' | 'fehler' | 'info';

function bereich(art: MeldungArt): HTMLElement {
  const id = art === 'fehler' ? 'meldung-alarm' : 'meldung-status';
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    el.className = 'meldung-bereich';
    el.setAttribute('aria-live', art === 'fehler' ? 'assertive' : 'polite');
    el.setAttribute('role', art === 'fehler' ? 'alert' : 'status');
    document.body.appendChild(el);
  }
  return el;
}

/** Beide Ansage-Bereiche gleich beim Start anlegen (main.tsx, T-36/E-45): Bildschirmleser melden nur Änderungen in
 *  Bereichen, die schon da waren — sonst ginge die erste Meldung verloren. */
export function meldungsBereicheAnlegen() {
  bereich('ok');
  bereich('fehler');
}

const SYMBOL = { ok: Check, fehler: AlertCircle, info: Info } as const;

export function Meldung({ text, art = 'ok', weg, dauer }: {
  text: string | null | undefined | false;
  art?: MeldungArt;
  /** Wird nach Ablauf (oder mit ×) gerufen — der Aufrufer leert seinen Zustand */
  weg: () => void;
  /** Millisekunden bis zum Ausblenden; Standard 4 s, Fehler 8 s */
  dauer?: number;
}) {
  const [ziel, setZiel] = useState<HTMLElement | null>(null);
  const wegRef = useRef(weg);
  wegRef.current = weg;
  useEffect(() => { setZiel(bereich(art)); }, [art]);
  useEffect(() => {
    if (!text) return;
    const t = window.setTimeout(() => wegRef.current(), dauer ?? (art === 'fehler' ? 8000 : 4000));
    return () => window.clearTimeout(t);
  }, [text, art, dauer]);
  if (!text || !ziel) return null;
  const Symbol = SYMBOL[art];
  return createPortal(
    <div className="meldung">
      <span className={'meldung-symbol meldung-' + art} aria-hidden="true"><Symbol size={13} strokeWidth={2.6} /></span>
      <span className="min-w-0 flex-1">{text}</span>
      <button type="button" onClick={() => wegRef.current()} aria-label="Meldung schliessen" className="meldung-zu"><X size={15} aria-hidden="true" /></button>
    </div>,
    ziel,
  );
}
