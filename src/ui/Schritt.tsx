import type { ReactNode } from 'react';

/**
 * Nummerierter Schritt (Konzept A «Firmenrot, flach», T-34): Nummer als Umriss-Kreis vor dem Titel, erledigt grau
 * gefüllt (Klassen `nr`/`nr-fertig` in index.css). `karte`: der Schritt ist eine eigene Karte (Regierapport erstellen);
 * ohne steht er als Abschnitt in einer grösseren Karte (Zusatzauftrag). `rechts`: z. B. ein Umschalter neben dem Titel.
 */
export function SchrittNr({ nr, fertig = false }: { nr: number; fertig?: boolean }) {
  return <span className={'nr' + (fertig ? ' nr-fertig' : '')} aria-hidden="true">{nr}</span>;
}

export function Schritt({ nr, titel, children, rechts, fertig = false, karte = false }: {
  nr: number;
  titel: string;
  children: ReactNode;
  rechts?: ReactNode;
  fertig?: boolean;
  karte?: boolean;
}) {
  const kopf = (
    <p className="flex items-center gap-2 text-sm font-semibold text-ink">
      <SchrittNr nr={nr} fertig={fertig} />
      {titel}
    </p>
  );
  if (karte) {
    return (
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {kopf}
          {rechts}
        </div>
        {children}
      </section>
    );
  }
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        {kopf}
        {rechts}
      </div>
      {children}
    </div>
  );
}
