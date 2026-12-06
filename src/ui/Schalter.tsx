import { useId, type ReactNode } from 'react';
import { Check } from 'lucide-react';

/**
 * Ein/Aus (T-36, 05.12.2026; seit T-45 in Rot) — ersetzt jede Browser-Checkbox. Zwei Formen:
 * - `Schalter`: Umschalter für Einstellungen, die sofort gelten («nur Freigegebenes», Zusatzfunktionen).
 *   Ein = rote Spur (T-45, Amir: moderne Bedienelemente, aber im Firmenrot).
 * - `Haken`: ruhiges Kästchen für «gehört dazu» in Formularen und Listen (öV, aktiv, Zeilen übernehmen).
 *   Gewählt = rotes Kästchen mit weissem Haken, wie `.hak`.
 * Beides ist ein echter Knopf (`role="switch"` bzw. `role="checkbox"`): Tab erreicht ihn, Leertaste/Enter schaltet,
 * der Fokus zeigt den roten Ring. Die ganze Zeile mit Text ist Tippfläche, am Handy mindestens 44 px hoch.
 */

export function Schalter({ an, aendern, text, label, gesperrt = false, klein = false, className = '' }: {
  an: boolean;
  aendern: (an: boolean) => void;
  text?: ReactNode;
  /** Name für Bildschirmleser, wenn `text` allein nicht sagt, was geschaltet wird (z. B. nur «ein»/«aus») */
  label?: string;
  /** Während des Speicherns nicht antippbar */
  gesperrt?: boolean;
  /** Kleine Schrift (in Werkzeugleisten) */
  klein?: boolean;
  className?: string;
}) {
  return (
    <button type="button" role="switch" aria-checked={an} aria-label={label} disabled={gesperrt} onClick={() => aendern(!an)}
      className={'schalter ' + (klein ? 'text-xs ' : 'text-sm ') + className}>
      <span className={'schalter-spur' + (an ? ' schalter-an' : '')} aria-hidden="true"><span className="schalter-knopf" /></span>
      {text != null && <span className="min-w-0">{text}</span>}
    </button>
  );
}

export function Haken({ an, aendern, text, label, gesperrt = false, hinweis, className = '' }: {
  an: boolean;
  aendern: (an: boolean) => void;
  text?: ReactNode;
  label?: string;
  gesperrt?: boolean;
  /** Leise Zeile unter dem Text */
  hinweis?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <button type="button" role="checkbox" aria-checked={an} aria-label={label} aria-describedby={hinweis ? id : undefined}
      disabled={gesperrt} onClick={() => aendern(!an)} className={'haken-zeile ' + className}>
      <span className={'haken' + (an ? ' haken-an' : '')} aria-hidden="true">{an && <Check size={12} strokeWidth={3} />}</span>
      {(text != null || hinweis) && (
        <span className="min-w-0 text-left">
          {text != null && <span className="block">{text}</span>}
          {hinweis && <span id={id} className="block text-xs text-ink3">{hinweis}</span>}
        </span>
      )}
    </button>
  );
}

/**
 * Zeichen vorne in einer Auswahlkarte (T-45): gewählt = rotes Häkchen (`.hak`), sonst ein leerer Kreis (`.hak-leer`).
 * Die Karte selbst trägt `wahl-karte` und gewählt zusätzlich `wahl-karte-an` (roter Rand, keine rosa Fläche).
 */
export function WahlKreis({ an, klein = false }: { an: boolean; klein?: boolean }) {
  const gr = klein ? ' h-4 w-4' : '';
  return an
    ? <span className={'hak' + gr} aria-hidden="true"><Check size={klein ? 10 : 12} strokeWidth={3} /></span>
    : <span className={'hak-leer' + gr} aria-hidden="true" />;
}
