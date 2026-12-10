/**
 * Reiter «Demo» → «Für Vorführungen» (T-70): was nur die Demo-Firma umstellt — Sprache der Oberfläche (14.10.2026),
 * Land (T-54, 0075), was der Chefmonteur meldet und was das Sekretariat sieht (12.10.2026, Amir: «nimm das bei Arbnor
 * weg»). Vorher standen diese Karten zwischen den echten Einstellungen. Wirkung unverändert: jede Wahl speichert sofort
 * und lädt die App neu (Menü, Begriffe und Startseiten hängen daran). Bei Kunden stellt PureFlow das per SQL ein.
 */
import { useState } from 'react';
import { einstellungen, einstellungSetzen, firmenLand, landAusDatenbank, landSetzenDb, type Einstellungen } from '../../lib/einstellungen';
import { englischGewaehlt, englischSetzen } from '../../lib/englisch';
import { begriffe, mwstSatzText, type Land } from '../../lib/land';
import { Segment } from '../../ui/Segment';
import { Karte, NochNicht, Zeile, useSpeichern } from './EinstellungTeile';

export function DemoEinstellungen() {
  const [werte, setWerte] = useState(einstellungen);
  const [land, setLand] = useState<Land>(firmenLand);
  const en = englischGewaehlt();
  const s = useSpeichern();

  // Menü, Startseiten, Begriffe und Erfassung hängen daran — neu laden ist ehrlicher als halb umgestellt
  const neuLaden = () => setTimeout(() => location.reload(), 400);

  function modus<K extends 'erfassung' | 'sekretariat'>(feld: K, wert: Einstellungen[K]) {
    if (werte[feld] === wert) return;
    void s.los(() => einstellungSetzen(feld, wert), 'Gespeichert ✓ — die App lädt neu.').then((ok) => {
      if (!ok) return;
      setWerte({ ...werte, [feld]: wert });
      neuLaden();
    });
  }
  function landWaehlen(neu: Land) {
    if (neu === land) return;
    void s.los(() => landSetzenDb(neu), 'Land gespeichert ✓ — die App lädt neu.').then((ok) => {
      if (!ok) return;
      setLand(neu);
      neuLaden();
    });
  }

  return (
    <section aria-labelledby="vorfuehrung-titel" className="space-y-2.5">
      <div>
        <h2 id="vorfuehrung-titel" className="font-display text-base font-semibold">Für Vorführungen</h2>
        <p className="mt-0.5 text-xs text-ink3">Nur in der Demo-Firma. Bei Kunden stellt PureFlow das ein. Nach dem Umstellen lädt die App neu.</p>
      </div>
      <Karte>
        <Zeile titel="Was der Chefmonteur meldet" text={werte.erfassung === 'regie' ? 'Bei Überstunden fragt die App, ob es Regie war.' : 'Baustelle, Leute, Stunden — Überstunden mit Sprachnotiz.'}>
          <Segment label="Was der Chefmonteur meldet" wert={werte.erfassung}
            optionen={[{ wert: 'wochenblatt', text: 'Nur Stunden', gesperrt: s.speichert }, { wert: 'regie', text: 'Stunden und Regie', gesperrt: s.speichert }]}
            aendern={(v) => modus('erfassung', v)} />
        </Zeile>
        <Zeile titel="Was das Sekretariat sieht" text={werte.sekretariat === 'voll' ? 'Dazu Tages- und Wochenübersicht, mit Regie auch die Rapporte.' : 'Stunden je Person, Lohn-Export und Stammdaten.'}>
          <Segment label="Was das Sekretariat sieht" wert={werte.sekretariat}
            optionen={[{ wert: 'stunden', text: 'Nur Stunden', gesperrt: s.speichert }, { wert: 'voll', text: 'Alles wie Bauführer', gesperrt: s.speichert }]}
            aendern={(v) => modus('sekretariat', v)} />
        </Zeile>
        <div data-bleibt-deutsch>
          <Zeile titel="Land"
            text={landAusDatenbank() === false ? <NochNicht>Noch nicht eingerichtet — es gilt Schweiz.</NochNicht> : `${begriffe(land).regierapport} · ${land === 'DE' ? '1.234,50 €' : "Fr. 1'234.50"} · MwSt ${mwstSatzText(land)}`}>
            <Segment<Land> label="Land" wert={land} aendern={landWaehlen}
              optionen={(['CH', 'DE'] as Land[]).map((l) => ({ wert: l, text: begriffe(l).landName, gesperrt: s.speichert }))} />
          </Zeile>
        </div>
        <Zeile titel="Sprache der Oberfläche" text="Nur auf diesem Gerät. Sprachnotizen und Daten bleiben, wie sie sind.">
          <Segment label="Sprache der Oberfläche" wert={en ? 'en' : 'de'}
            optionen={[{ wert: 'de', text: 'Deutsch' }, { wert: 'en', text: 'English' }]}
            aendern={(v) => { if ((v === 'en') !== en) englischSetzen(v === 'en'); }} />
        </Zeile>
        {s.anzeige}
      </Karte>
    </section>
  );
}
