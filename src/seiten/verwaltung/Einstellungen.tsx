/**
 * Verwaltung → Einstellungen: wie diese Firma arbeitet (Entscheid 02.10.2026).
 * Ein Code für alle Firmen; die Schalter stehen in `konfiguration` (Migration 0017) und gelten
 * für alle Geräte dieser Firma. Nach dem Umschalten lädt die App neu, damit Menü und Erfassung passen.
 */
import { useEffect, useState } from 'react';
import { Check, Clock3, Coffee, Globe2, Highlighter, MapPin, Mic, Minus, Plus, Puzzle, Sunrise, Truck, Warehouse } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { AdressSuche } from '../../ui/AdressSuche';
import {
  einstellungen, einstellungSetzen, schalterGelesen, eigeneFirma,
  briefkopf, briefkopfSetzen, normaltagMin, normaltagAusDatenbank, NORMALTAG_BEREICH,
  markierenAbMin, markierenAusDatenbank, znueni, znueniAusDatenbank, znueniSetzen, lieferwagenTagRp,
  arbeitstag, arbeitstagAusDatenbank, arbeitstagSetzen, funktion, standortFenster, feierabendAusDatenbank,
  notizPflichtAbMin, notizAusDatenbank, firmenLand, landAusDatenbank, landSetzenDb,
  funktionSetzen, funktionenAusDatenbank, sichtbareZusatzfunktionen, NUR_MIT_REGIE,
  type Briefkopf, type Einstellungen, type EinzelEinstellung, type Zusatzfunktion,
} from '../../lib/einstellungen';
import { stunden } from '../../lib/datum';
import { ARBEITSTAG_BEREICH, uhrzeit } from '../../lib/zeiten';
import { FEIERABEND_BEREICH } from '../../lib/standort';
import { Segment } from '../../ui/Segment';
import { Schalter } from '../../ui/Schalter';
import { Meldung } from '../../ui/Meldung';
import { Auswahl } from '../../ui/Auswahl';
import { istDemoFirma } from '../../lib/demo';
import { englischGewaehlt, englischSetzen } from '../../lib/englisch';
import { b, begriffe, mwstSatzText, type Land } from '../../lib/land';
import { Daten } from '../../ui/Daten';

/** Häufige Normaltage im Bau: 8.0 · 8.2 · 8.4 (42-h-Woche) · 8.5 · 9.0 h. */
const NORMALTAG_VORSCHLAEGE = [480, 492, 504, 510, 540];
const alsStunden = (min: number) => (min / 60).toFixed(1);
const alsUhrzeit = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;

/**
 * Normaler Arbeitstag (08.10.2026): Jede Firma bestimmt selbst, ab wann Überstunden zählen —
 * Gerüst GmbH 8.4 h, eine andere Firma vielleicht 8.2 h. Gilt für neue Meldungen und Korrekturen;
 * was schon gemeldet ist, bleibt, wie es ist (die Aufteilung steht im Zeiteintrag).
 */
function NormaltagKarte() {
  const [gespeichert, setGespeichert] = useState(normaltagMin);
  const [min, setMin] = useState(normaltagMin);
  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);
  const ausDatenbank = normaltagAusDatenbank();
  const { min: unten, max: oben, schritt } = NORMALTAG_BEREICH;
  const stellen = (neu: number) => { setMin(Math.min(oben, Math.max(unten, neu))); setMeldung(null); };
  const beispiel = 600; // 7:00–12:00 und 13:00–18:00

  async function speichern() {
    setSpeichert(true);
    const f = await einstellungSetzen('normaltagMin', min);
    setSpeichert(false);
    if (f) { setMeldung({ text: f, art: 'fehler' }); return; }
    setGespeichert(min);
    setMeldung({ text: 'Normaler Arbeitstag gespeichert ✓', art: 'ok' });
  }

  return (
    <section className="@container card space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-steel text-white shadow-[0_4px_10px_-4px_rgb(43_108_176/0.6)]">
          <Clock3 size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Normaler Arbeitstag</h2>
          <p className="mt-0.5 text-xs text-ink3">
            So viele Stunden zählen pro Tag als normal. Was darüber liegt, sind Überstunden — in der Erfassung, in der
            Wochenübersicht und im Lohn-Export.
          </p>
        </div>
      </div>

      {/* Nebeneinander erst, wenn die Karte selbst breit genug ist (nicht nach Fensterbreite — am PC stehen zwei Karten nebeneinander) */}
      <div className="flex flex-col gap-4 @xl:flex-row @xl:items-center @xl:justify-between">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => stellen(min - schritt)} disabled={min <= unten} aria-label="6 Minuten weniger"
            className="grid h-11 w-11 place-items-center rounded-full border border-line bg-white text-ink2 transition hover:text-ink disabled:opacity-40">
            <Minus size={18} aria-hidden="true" />
          </button>
          <div className="min-w-[9.5rem] text-center">
            <div className="font-display text-4xl font-semibold leading-none tabular-nums">{alsStunden(min)}<span className="ml-1 text-lg text-ink3">h</span></div>
            <div className="mt-1.5 text-xs tabular-nums text-ink3">{alsUhrzeit(min)} · {alsStunden(min * 5)} h pro Woche</div>
          </div>
          <button type="button" onClick={() => stellen(min + schritt)} disabled={min >= oben} aria-label="6 Minuten mehr"
            className="grid h-11 w-11 place-items-center rounded-full border border-line bg-white text-ink2 transition hover:text-ink disabled:opacity-40">
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="min-w-0 space-y-1.5">
          <p className="lbl">Schnellwahl</p>
          <Segment
            label="Normaler Arbeitstag"
            optionen={NORMALTAG_VORSCHLAEGE.map((v) => ({ wert: v, text: `${alsStunden(v)} h` }))}
            wert={NORMALTAG_VORSCHLAEGE.includes(min) ? min : -1}
            aendern={stellen}
          />
        </div>
      </div>

      <p className="rounded-mittel bg-ground px-3.5 py-2.5 text-xs text-ink2">
        Beispiel: 7:00–12:00 und 13:00–18:00 = {alsStunden(beispiel)} h →{' '}
        <b className="text-ink">{alsStunden(Math.min(beispiel, min))} h normal</b>
        {beispiel > min && <> + <b className="text-amber-deep">{alsStunden(beispiel - min)} h Überstunden</b></>}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={speichert || min === gespeichert} onClick={() => void speichern()} className="cta w-auto px-5 py-2.5 text-sm disabled:opacity-50">
          {speichert ? 'Speichert …' : 'Arbeitstag speichern'}
        </button>
        {meldung?.art === 'fehler' && <span className="text-sm font-semibold text-accent-deep">{meldung.text}</span>}
        <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
        <span className="text-[11px] text-ink3">Gilt ab sofort für neue Meldungen und Korrekturen. Bereits gemeldete Tage bleiben, wie sie sind.</span>
      </div>
      {ausDatenbank === false && (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">
          Die Datenbank kennt diese Einstellung noch nicht (Migration 0026 fehlt) — bis dahin gilt 8.4 h.
        </p>
      )}
    </section>
  );
}

/** «Gelb markieren ab»: 0 steht im Umschalter für null = wie der normale Arbeitstag. */
const MARKIEREN_VORSCHLAEGE = [0, 510, 540, 570, 600];

/**
 * Gelb markieren ab (09.10.2026): Arbnor will einen Tag erst gelb sehen, wenn eine Person auf 9.0 h kommt —
 * 8.4 h normal + 0.4 h Überstunden soll aussehen wie ein normaler Tag. Gezählt (Lohn, Export) wird weiter ab dem
 * normalen Arbeitstag; das hier ändert nur die Markierung. Gilt sofort, auch für schon gemeldete Tage.
 */
function MarkierenKarte() {
  const [wert, setWert] = useState(markierenAbMin);
  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);
  const ausDatenbank = markierenAusDatenbank();
  const normaltag = normaltagMin();
  // Beispiel knapp unter der Schwelle: der normale Tag plus etwas Überstunden, und trotzdem nicht gelb
  const beispiel = wert !== null && wert - 6 > normaltag ? wert - 6 : null;

  async function waehlen(neu: number) {
    const ziel = neu === 0 ? null : neu;
    if (ziel === wert || speichert) return;
    setSpeichert(true);
    setMeldung(null);
    const f = await einstellungSetzen('markierenAbMin', ziel);
    setSpeichert(false);
    if (f) { setMeldung({ text: f, art: 'fehler' }); return; }
    setWert(ziel);
    setMeldung({ text: '«Gelb markieren ab» gespeichert ✓', art: 'ok' });
  }

  return (
    <section className="@container card space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-amber text-white shadow-[0_4px_10px_-4px_rgb(217_147_15/0.6)]">
          <Highlighter size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Gelb markieren ab</h2>
          <p className="mt-0.5 text-xs text-ink3">
            Ein Tag mit Überstunden wird in der Übersicht, der Wochen- und der Tagesübersicht erst gelb, wenn eine Person
            auf so viele Stunden kommt. Darunter sieht er aus wie jeder andere Tag. Überstunden fürs Lohnbüro zählen
            weiter ab dem normalen Arbeitstag ({alsStunden(normaltag)} h).
          </p>
        </div>
      </div>

      <Segment
        label="Gelb markieren ab"
        optionen={MARKIEREN_VORSCHLAEGE.map((v) => ({ wert: v, text: v === 0 ? 'wie Arbeitstag' : `${alsStunden(v)} h` }))}
        wert={wert === null ? 0 : MARKIEREN_VORSCHLAEGE.includes(wert) ? wert : -1}
        aendern={(v) => void waehlen(v)}
      />

      <p className="rounded-mittel bg-ground px-3.5 py-2.5 text-xs text-ink2">
        {beispiel !== null ? (
          <>
            Beispiel: {alsStunden(normaltag)} h normal + <b className="text-ink">{alsStunden(beispiel - normaltag)} h Überstunden</b> = {alsStunden(beispiel)} h →
            nicht gelb. Ab <b className="text-amber-deep">{alsStunden(wert!)} h gelb</b>.
          </>
        ) : wert === null ? (
          <>Jede Überstunde wird <b className="text-amber-deep">gelb</b>, auch eine kurze.</>
        ) : (
          <>Gelb ab <b className="text-amber-deep">{alsStunden(wert)} h</b> Tagestotal einer Person.</>
        )}
      </p>

      {(meldung?.art === 'fehler' || speichert) && (
        <p className={'text-sm font-semibold ' + (speichert ? 'text-ink3' : 'text-accent-deep')}>
          {speichert ? 'Speichert …' : meldung?.text}
        </p>
      )}
      <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
      {ausDatenbank === false && (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">
          Die Datenbank kennt diese Einstellung noch nicht (Migration 0028 fehlt) — bis dahin wird jede Überstunde gelb.
        </p>
      )}
    </section>
  );
}

/**
 * Sprachnotiz bei Überstunden (0045/0046, 14.10.2026, Amir: «ab wie viel Überstunden muss man reden»; «bei Arbnor ab
 * 9 h muss man erklären»): Ab diesem Tagestotal einer Person muss der Chefmonteur beim Melden kurz sagen, warum.
 * Darunter freiwillig — gezählt und angezeigt werden die Überstunden trotzdem. Regie braucht immer eine Notiz.
 * Gebaut wie «Gelb markieren ab»: 0 steht im Umschalter für null = jede Überstunde.
 */
const NOTIZ_VORSCHLAEGE = [0, 510, 540, 570, 600];

function NotizKarte() {
  const [wert, setWert] = useState(notizPflichtAbMin);
  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);
  const ausDatenbank = notizAusDatenbank();
  const normaltag = normaltagMin();
  // Ein Wert ausserhalb der Vorschläge (z. B. 8.9 h aus der Umrechnung von «30 Min.») steht als eigene Wahl da
  const wahl = wert !== null && !NOTIZ_VORSCHLAEGE.includes(wert) ? [...NOTIZ_VORSCHLAEGE, wert].sort((a, b) => a - b) : NOTIZ_VORSCHLAEGE;
  // Beispiel knapp unter der Grenze: der normale Tag plus etwas Überstunden, und trotzdem freiwillig
  const beispiel = wert !== null && wert - 6 > normaltag ? wert - 6 : null;

  async function waehlen(neu: number) {
    const ziel = neu === 0 ? null : neu;
    if (ziel === wert || speichert) return;
    setSpeichert(true);
    setMeldung(null);
    const f = await einstellungSetzen('notizPflichtAbMin', ziel);
    setSpeichert(false);
    if (f) { setMeldung({ text: f, art: 'fehler' }); return; }
    setWert(ziel);
    setMeldung({ text: 'Pflicht für die Sprachnotiz gespeichert ✓', art: 'ok' });
  }

  return (
    <section className="@container card space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-steel text-white shadow-[0_4px_10px_-4px_rgb(17_17_19/0.35)]">
          <Mic size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Sprachnotiz bei Überstunden — Pflicht ab</h2>
          <p className="mt-0.5 text-xs text-ink3">
            Kommt eine Person auf so viele Stunden am Tag, muss der Chefmonteur beim Melden kurz sagen, warum. Darunter
            ist die Sprachnotiz freiwillig. Die Überstunden werden so oder so gezählt und dem Bauführer gezeigt. Regie
            braucht immer eine Sprachnotiz.
          </p>
        </div>
      </div>

      <Segment
        label="Sprachnotiz Pflicht ab"
        optionen={wahl.map((v) => ({ wert: v, text: v === 0 ? 'jede Überstunde' : `${alsStunden(v)} h` }))}
        wert={wert === null ? 0 : wert}
        aendern={(v) => void waehlen(v)}
      />

      <p className="rounded-mittel bg-ground px-3.5 py-2.5 text-xs text-ink2">
        {beispiel !== null ? (
          <>
            Beispiel: {alsStunden(normaltag)} h normal + {alsStunden(beispiel - normaltag)} h Überstunden = {alsStunden(beispiel)} h →
            Sprachnotiz freiwillig. Ab <b className="text-ink">{alsStunden(wert!)} h</b> Pflicht.
          </>
        ) : wert === null ? (
          <>Jede Überstunde braucht eine <b className="text-ink">Sprachnotiz</b>, auch eine kurze.</>
        ) : (
          <>Pflicht ab <b className="text-ink">{alsStunden(wert)} h</b> Tagestotal einer Person.</>
        )}
      </p>

      {(meldung?.art === 'fehler' || speichert) && (
        <p className={'text-sm font-semibold ' + (speichert ? 'text-ink3' : 'text-accent-deep')}>
          {speichert ? 'Speichert …' : meldung?.text}
        </p>
      )}
      <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
      {ausDatenbank === false && (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">
          Die Datenbank kennt diese Einstellung noch nicht (Migration 0046 fehlt) — bis dahin gilt 9.0 h.
        </p>
      )}
    </section>
  );
}

/**
 * Arbeitszeiten (Migration 0047, Amir 15.10.2026: «dass die Firma die Arbeitszeiten, Mittag und alles selbst bestimmen
 * kann»): Arbeitsbeginn und Mittag. Daraus macht das Teamgerät die Vorgabe (Vormittag Beginn–Mittag, Nachmittag ab
 * Mittagsende, Ende trägt das Team ein), den Mittag-Hinweis und die Wechselzeiten bei zwei Baustellen. Gilt für neue
 * Meldungen; was gemeldet ist, bleibt. Der Mittag ist unbezahlt und wird nie abgezogen — er ist nur als Lücke vorgegeben.
 */
const VIERTELSTUNDEN = (von: number, bis: number) => Array.from({ length: (bis - von) / 15 + 1 }, (_, i) => von + i * 15);
const MITTAG_DAUER = [30, 45, 60, 90];

function ArbeitstagKarte({ geaendert }: { geaendert: () => void }) {
  const [a, setA] = useState(arbeitstag);
  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);
  const ausDatenbank = arbeitstagAusDatenbank();
  const b = ARBEITSTAG_BEREICH;
  const dauer = a.mittagBis - a.mittagVon;

  async function speichern(beginn: number, mittagVon: number, mittagBis: number) {
    if (speichert) return;
    setSpeichert(true);
    setMeldung(null);
    const fehler = await arbeitstagSetzen(beginn, mittagVon, mittagBis);
    setSpeichert(false);
    if (fehler) { setMeldung({ text: fehler, art: 'fehler' }); return; }
    setA(arbeitstag());
    setMeldung({ text: 'Arbeitszeiten gespeichert ✓', art: 'ok' });
    geaendert();
  }

  // Nur Zeiten, die die Prüfregel zulässt: Mittag frühestens 2 h nach Arbeitsbeginn
  const beginnListe = VIERTELSTUNDEN(b.beginnMin, b.beginnMax).filter((m) => m <= a.mittagVon - b.vormittagMin);
  const mittagListe = VIERTELSTUNDEN(b.mittagMin, b.mittagMax).filter((m) => m >= a.beginn + b.vormittagMin);
  const dauerListe = MITTAG_DAUER.includes(dauer) ? MITTAG_DAUER : [...MITTAG_DAUER, dauer].sort((x, y) => x - y);

  return (
    <section className="@container card space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-amber text-white shadow-[0_4px_10px_-4px_rgb(217_147_15/0.6)]">
          <Sunrise size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Arbeitszeiten</h2>
          <p className="mt-0.5 text-xs text-ink3">
            Wann der Arbeitstag beginnt und wann Mittag ist. Das Teamgerät schlägt diese Zeiten vor — das Team ändert sie,
            wenn es anders war. Der Mittag ist unbezahlt und steht als Lücke da; die App zieht nichts ab.
          </p>
        </div>
      </div>

      <div className="grid gap-3 @md:grid-cols-2">
        <div className="space-y-1.5">
          <p className="lbl">Arbeitsbeginn</p>
          <Auswahl
            id="arbeitsbeginn"
            label="Arbeitsbeginn"
            wert={String(a.beginn)}
            aendern={(v) => void speichern(Number(v), a.mittagVon, a.mittagBis)}
            optionen={beginnListe.map((m) => ({ wert: String(m), text: uhrzeit(m) }))}
            suche={false}
            art="pille"
          />
        </div>
        <div className="space-y-1.5">
          <p className="lbl">Mittag ab</p>
          <Auswahl
            id="mittag-ab"
            label="Beginn des Mittags"
            wert={String(a.mittagVon)}
            aendern={(v) => { const von = Number(v); void speichern(a.beginn, von, von + dauer); }}
            optionen={mittagListe.map((m) => ({ wert: String(m), text: uhrzeit(m) }))}
            suche={false}
            art="pille"
          />
        </div>
        <div className="space-y-1.5 @md:col-span-2">
          <p className="lbl">Mittag dauert</p>
          <Segment
            label="Dauer des Mittags"
            optionen={dauerListe.map((d) => ({ wert: d, text: d % 60 === 0 ? `${d / 60} h` : `${d} Min.` }))}
            wert={dauer}
            aendern={(d) => void speichern(a.beginn, a.mittagVon, a.mittagVon + d)}
          />
        </div>
      </div>

      <p className="rounded-mittel bg-ground px-3.5 py-2.5 text-xs text-ink2">
        Vorgabe im Teamgerät: Vormittag <b className="text-ink">{uhrzeit(a.beginn)}–{uhrzeit(a.mittagVon)}</b>, Nachmittag ab{' '}
        <b className="text-ink">{uhrzeit(a.mittagBis)}</b> (das Ende trägt das Team ein). Mittag {uhrzeit(a.mittagVon)}–{uhrzeit(a.mittagBis)} unbezahlt.
        Bei zwei Baustellen am Tag wählt das Team den Wechsel um {uhrzeit(a.mittagVon)} oder {uhrzeit(a.mittagBis)}.
      </p>

      {(meldung?.art === 'fehler' || speichert) && (
        <p className={'text-sm font-semibold ' + (speichert ? 'text-ink3' : 'text-accent-deep')}>
          {speichert ? 'Speichert …' : meldung?.text}
        </p>
      )}
      <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
      {ausDatenbank === false && (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">
          Die Datenbank kennt diese Einstellung noch nicht (Migration 0047 fehlt) — bis dahin gilt Arbeitsbeginn 7:00, Mittag 12:00–13:00.
        </p>
      )}
    </section>
  );
}

/**
 * Live-Standort (T-20, 0067): nur mit dem Schalter sichtbar. Das Teamgerät teilt seinen Ort an Arbeitstagen von
 * Arbeitsbeginn (Karte «Arbeitszeiten») bis Feierabend — hier stellt das Büro den Feierabend ein. Die Datenbank prüft das
 * Fenster selbst; ausserhalb speichert sie nichts.
 */
function StandortKarte() {
  const [f, setF] = useState(standortFenster);
  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);
  const ausDatenbank = feierabendAusDatenbank();
  const liste = VIERTELSTUNDEN(FEIERABEND_BEREICH.min, FEIERABEND_BEREICH.max).filter((m) => m % 30 === 0 && m >= f.beginn + 240);

  async function waehlen(neu: number) {
    if (speichert) return;
    setSpeichert(true);
    setMeldung(null);
    const fehler = await einstellungSetzen('feierabendMin', neu);
    setSpeichert(false);
    if (fehler) { setMeldung({ text: fehler, art: 'fehler' }); return; }
    setF(standortFenster());
    setMeldung({ text: 'Live-Standort gespeichert ✓', art: 'ok' });
  }

  return (
    <section className="@container card space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-steel text-white shadow-[0_4px_10px_-4px_rgb(43_108_176/0.6)]">
          <MapPin size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Live-Standort</h2>
          <p className="mt-0.5 text-xs text-ink3">
            Das Teamgerät teilt seinen Ort nur an Arbeitstagen von Arbeitsbeginn bis Feierabend und nur, solange Rapporto
            offen ist. Gespeichert wird je Team nur der letzte Ort, auf etwa 50 Meter gerundet — kein Verlauf. Nach
            Feierabend ist er gelöscht. Das Team sieht dauernd, dass geteilt wird, und kann pausieren.
          </p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <p className="lbl">Ab (Arbeitsbeginn)</p>
          <p className="py-1.5 text-sm font-semibold text-ink">{uhrzeit(f.beginn)}</p>
        </div>
        <div className="space-y-1.5">
          <p className="lbl">Bis (Feierabend)</p>
          <Auswahl
            id="feierabend"
            label="Feierabend"
            wert={String(f.feierabend)}
            aendern={(v) => void waehlen(Number(v))}
            optionen={(liste.includes(f.feierabend) ? liste : [...liste, f.feierabend].sort((a, b) => a - b)).map((m) => ({ wert: String(m), text: uhrzeit(m) }))}
            suche={false}
            art="pille"
          />
        </div>
      </div>
      {(meldung?.art === 'fehler' || speichert) && (
        <p className={'text-sm font-semibold ' + (speichert ? 'text-ink3' : 'text-accent-deep')}>
          {speichert ? 'Speichert …' : meldung?.text}
        </p>
      )}
      <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
      {ausDatenbank === false && (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">
          Die Datenbank kennt den Live-Standort noch nicht (Migration 0067 fehlt) — bis dahin wird nichts geteilt.
        </p>
      )}
    </section>
  );
}

/**
 * Pause am Morgen (Migration 0036, Arbnor 10.10.2026; frei einstellbar seit 0044, 13.10.2026): Bei der Gerüst GmbH
 * dauert sie 9:00–9:15 und wird immer abgezogen — vom Vormittag 7–12 werden 4.75 h bezahlt. Andere Firmen wählen
 * Beginn und Dauer selbst und ziehen sie immer oder nur dann ab, wenn der Bauherr sie nicht zahlt («− Pause»).
 * Gilt für neue Meldungen; was gemeldet ist, bleibt.
 */
const PAUSE_DAUER = [10, 15, 20, 30, 45];

function ZnueniKarte() {
  const [z, setZ] = useState(znueni);
  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);
  const ausDatenbank = znueniAusDatenbank();
  const dauer = z.bis - z.von;
  const a = arbeitstag(); // Vormittag der Firma (0047)
  const vormittag = a.mittagVon - a.beginn;

  async function speichern(f: () => Promise<string | null>) {
    if (speichert) return;
    setSpeichert(true);
    setMeldung(null);
    const fehler = await f();
    setSpeichert(false);
    if (fehler) { setMeldung({ text: fehler, art: 'fehler' }); return; }
    setZ(znueni());
    setMeldung({ text: 'Pause am Morgen gespeichert ✓', art: 'ok' });
  }
  /** Beginn verschieben, Dauer behalten — reicht sie nicht mehr bis zum Mittag, endet sie beim Mittag */
  const beginnSetzen = (von: number) => void speichern(() => znueniSetzen(von, Math.min(von + dauer, a.mittagVon)));
  const dauerSetzen = (d: number) => void speichern(() => znueniSetzen(z.von, z.von + d));

  // Beginn im Vormittag der Firma: ½ h nach Arbeitsbeginn bis 1 h vor dem Mittag (Gerüst GmbH: 7:30 … 11:00)
  const imVormittag = VIERTELSTUNDEN(Math.ceil((a.beginn + 30) / 15) * 15, Math.floor((a.mittagVon - 60) / 15) * 15);
  const beginnListe = imVormittag.includes(z.von) ? imVormittag : [...imVormittag, z.von].sort((x, y) => x - y);
  const dauerListe = PAUSE_DAUER.includes(dauer) ? PAUSE_DAUER : [...PAUSE_DAUER, dauer].sort((x, y) => x - y);

  return (
    <section className="@container card space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-good text-white shadow-[0_4px_10px_-4px_rgb(31_157_85/0.6)]">
          <Coffee size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Pause am Morgen</h2>
          <p className="mt-0.5 text-xs text-ink3">
            Wann die Pause am Morgen beginnt, wie lange sie dauert und ob sie immer abgezogen wird. Im Teamgerät steht der
            Vormittag dann schon geteilt da — gezählt wird, was dasteht.
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="lbl">Abziehen</p>
        <Segment
          label="Pause abziehen"
          optionen={[{ wert: 1, text: 'immer' }, { wert: 0, text: 'nur wenn Bauherr nicht zahlt' }]}
          wert={z.immer ? 1 : 0}
          aendern={(v) => void speichern(() => einstellungSetzen('znueniImmer', v === 1))}
        />
      </div>

      <div className="grid gap-3 @2xl:grid-cols-[minmax(0,12rem)_1fr]">
        <div className="space-y-1.5">
          <p className="lbl">Beginn</p>
          <Auswahl
            id="pause-beginn"
            label="Beginn der Pause"
            wert={String(z.von)}
            aendern={(v) => beginnSetzen(Number(v))}
            optionen={beginnListe.map((m) => ({ wert: String(m), text: uhrzeit(m) }))}
            suche={false}
            art="pille"
          />
        </div>
        <div className="space-y-1.5">
          <p className="lbl">Dauer</p>
          <Segment
            label="Dauer der Pause"
            optionen={dauerListe.map((d) => ({ wert: d, text: `${d} Min.` }))}
            wert={dauer}
            aendern={dauerSetzen}
          />
        </div>
      </div>

      <p className="rounded-mittel bg-ground px-3.5 py-2.5 text-xs text-ink2">
        Pause {uhrzeit(z.von)}–{uhrzeit(z.bis)} ({dauer} Min.).{' '}
        {z.immer ? (
          <>Vormittag {uhrzeit(a.beginn)}–{uhrzeit(a.mittagVon)} → <b className="text-ink">{stunden(vormittag - dauer)} h bezahlt</b>. Das Teamgerät zeigt {uhrzeit(a.beginn)}–{uhrzeit(z.von)} und {uhrzeit(z.bis)}–{uhrzeit(a.mittagVon)}.</>
        ) : (
          <>Vormittag {uhrzeit(a.beginn)}–{uhrzeit(a.mittagVon)} → <b className="text-ink">{stunden(vormittag)} h</b>. Zahlt der Bauherr die Pause nicht, tippt der Chefmonteur «− Pause» → {stunden(vormittag - dauer)} h.</>
        )}
      </p>

      {(meldung?.art === 'fehler' || speichert) && (
        <p className={'text-sm font-semibold ' + (speichert ? 'text-ink3' : 'text-accent-deep')}>
          {speichert ? 'Speichert …' : meldung?.text}
        </p>
      )}
      <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
      {ausDatenbank === false && (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">
          Die Datenbank kennt diese Einstellung noch nicht (Migration 0036 fehlt) — bis dahin gilt 9:00–9:30, abgezogen nur auf Knopfdruck.
        </p>
      )}
    </section>
  );
}

/** Häufige Beträge pro Tag in Rappen; 0 = aus (kein Haken beim Melden). */
const LIEFERWAGEN_VORSCHLAEGE = [0, 5000, 8000, 10000, 12000, 15000];

/**
 * Lieferwagen für Subunternehmer (Migration 0036, Arbnor 10.10.2026): Nehmen Subunternehmer den Lieferwagen der Firma
 * mit, kostet das pro Tag einen festen Betrag. Beim Melden tippen sie an, ob sie ihn hatten; das Sekretariat sieht die
 * Tage im Export (Blatt «Lieferwagen»).
 */
function LieferwagenKarte() {
  const [rp, setRp] = useState(lieferwagenTagRp);
  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);

  async function waehlen(neu: number) {
    if (neu === rp || speichert) return;
    setSpeichert(true);
    setMeldung(null);
    const f = await einstellungSetzen('lieferwagenTagRp', neu);
    setSpeichert(false);
    if (f) { setMeldung({ text: f, art: 'fehler' }); return; }
    setRp(neu);
    setMeldung({ text: 'Lieferwagen gespeichert ✓', art: 'ok' });
  }

  return (
    <section className="@container card space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-steel text-white shadow-[0_4px_10px_-4px_rgb(43_108_176/0.6)]">
          <Truck size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Lieferwagen für Subunternehmer</h2>
          <p className="mt-0.5 text-xs text-ink3">
            Teams mit Leuten der Anstellung «extern» sehen beim Melden einen Haken «Lieferwagen der Firma gebraucht». Pro Tag
            und Team zählt der Betrag einmal — im Export als eigenes Blatt.
          </p>
        </div>
      </div>
      {rp === null ? (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">
          Die Datenbank kennt diese Einstellung noch nicht (Migration 0036 fehlt) — bis dahin gibt es den Haken beim Melden nicht.
        </p>
      ) : (
        <Segment
          label="Betrag pro Tag"
          optionen={LIEFERWAGEN_VORSCHLAEGE.map((v) => ({ wert: v, text: v === 0 ? 'aus' : b().waehrung === '€' ? `${v / 100} €` : `Fr. ${v / 100}` }))}
          wert={LIEFERWAGEN_VORSCHLAEGE.includes(rp) ? rp : -1}
          aendern={(v) => void waehlen(v)}
        />
      )}
      {(meldung?.art === 'fehler' || speichert) && (
        <p className={'text-sm font-semibold ' + (speichert ? 'text-ink3' : 'text-accent-deep')}>
          {speichert ? 'Speichert …' : meldung?.text}
        </p>
      )}
      <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
    </section>
  );
}

/**
 * Werkhof (0050, 24.10.2026): wo der Treffpunkt «Werkhof» ist — als Haus auf der Tageskarte, Mittelpunkt der
 * Adresssuche für Baustellen. Gesucht wie eine Baustelle (geo.admin.ch), zuerst mit der Adresse aus dem Briefkopf.
 */
function WerkhofKarte() {
  const firma = eigeneFirma();
  const [wert, setWert] = useState<{ adresse: string | null; lat: number | null; lon: number | null } | null>(null);
  const [fehlt, setFehlt] = useState(false);
  const [offen, setOffen] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);

  useEffect(() => {
    if (!supabase || !firma) return;
    void supabase.from('firma').select('werkhof_adresse,werkhof_lat,werkhof_lon').eq('id', firma.id).maybeSingle().then(({ data, error }) => {
      if (error) { setFehlt(true); return; }
      const d = data as { werkhof_adresse: string | null; werkhof_lat: number | null; werkhof_lon: number | null } | null;
      setWert({ adresse: d?.werkhof_adresse ?? null, lat: d?.werkhof_lat ?? null, lon: d?.werkhof_lon ?? null });
    });
  }, [firma]);

  async function speichern(neu: { adresse: string | null; lat: number | null; lon: number | null }) {
    if (!supabase || !firma) return;
    const { error } = await supabase.from('firma').update({ werkhof_adresse: neu.adresse, werkhof_lat: neu.lat, werkhof_lon: neu.lon }).eq('id', firma.id);
    if (error) { setMeldung({ text: 'Nicht gespeichert: ' + error.message, art: 'fehler' }); return; }
    setWert(neu);
    setOffen(false);
    setMeldung({ text: neu.adresse ? 'Werkhof gespeichert ✓' : 'Werkhof entfernt.', art: 'ok' });
  }

  return (
    <section className="@container card space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-steel text-white shadow-[0_4px_10px_-4px_rgb(43_108_176/0.6)]">
          <Warehouse size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Werkhof</h2>
          <p className="mt-0.5 text-xs text-ink3">
            Treffpunkt «Werkhof» bei den Einsätzen und das Haus auf der Tageskarte. Die Adresssuche für Baustellen zeigt
            Treffer in der Nähe zuerst.
          </p>
        </div>
      </div>
      {fehlt ? (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">Die Datenbank kennt den Werkhof noch nicht (Migration 0050 fehlt).</p>
      ) : wert && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-mittel border border-line bg-white px-3 py-2.5">
            <span className={'text-sm ' + (wert.adresse ? 'font-medium text-ink' : 'text-ink3')}><Daten>{wert.adresse ?? 'Noch nicht erfasst'}</Daten></span>
            <button type="button" onClick={() => setOffen(!offen)} className="btn-ghost py-1.5 text-xs">{offen ? 'Schliessen' : wert.adresse ? 'Ändern' : 'Adresse suchen'}</button>
          </div>
          {offen && (
            <AdressSuche start={briefkopf().adresse} naehe={null}
              onWaehlen={(t) => void speichern({ adresse: `${t.strasse}, ${t.plz} ${t.ort}`, lat: t.lat, lon: t.lon })}
              fuss={wert.adresse && <button type="button" onClick={() => void speichern({ adresse: null, lat: null, lon: null })} className="font-semibold text-ink3 hover:text-accent-deep">Werkhof entfernen</button>} />
          )}
        </>
      )}
      {meldung?.art === 'fehler' && <p className="text-sm font-semibold text-accent-deep">{meldung.text}</p>}
        <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
    </section>
  );
}

/** Die Felder des Briefkopfs in der Reihenfolge, in der sie auf dem Rapport stehen. */
const BRIEFKOPF_FELDER: { feld: keyof Briefkopf; label: string; platzhalter: string; breit?: boolean }[] = [
  { feld: 'name', label: 'Firmenname', platzhalter: 'Gerüst GmbH', breit: true },
  { feld: 'slogan', label: 'Zusatz (optional)', platzhalter: 'Gerüstbau seit 1998', breit: true },
  { feld: 'adresse', label: 'Adresse', platzhalter: 'Industriestrasse 12, 3052 Zollikofen', breit: true },
  { feld: 'tel', label: 'Telefon', platzhalter: '031 911 22 33' },
  { feld: 'fax', label: 'Fax (optional)', platzhalter: '031 911 22 34' },
  { feld: 'mail', label: 'E-Mail', platzhalter: 'info@firma.ch' },
  { feld: 'web', label: 'Web', platzhalter: 'www.firma.ch' },
  { feld: 'bank', label: 'Bankverbindung', platzhalter: 'IBAN CH00 0000 0000 0000 0', breit: true },
  { feld: 'mwst', label: 'MwSt-Nummer', platzhalter: 'CHE-123.456.789 MWST', breit: true },
];

/** MwSt-Nummer und Bank nach dem Land der Firma (T-54): DE «USt-IdNr.», IBAN DE … — bei CH wie bisher. */
function briefkopfFeldLand(f: (typeof BRIEFKOPF_FELDER)[number]): (typeof BRIEFKOPF_FELDER)[number] {
  if (f.feld === 'mwst') return { ...f, label: b().mwstNummer, platzhalter: b().mwstPlatzhalter };
  if (f.feld === 'bank') return { ...f, platzhalter: b().bankPlatzhalter };
  return f;
}

/**
 * Briefkopf für den Regierapport als PDF. Nur sichtbar, wenn die Firma mit Regie arbeitet —
 * ohne Regie entsteht nie ein PDF, dann wäre das Formular nur im Weg.
 */
function BriefkopfKarte() {
  const [werte, setWerte] = useState<Briefkopf>(briefkopf);
  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);

  async function speichern() {
    setSpeichert(true);
    const f = await briefkopfSetzen(werte);
    setSpeichert(false);
    setMeldung(f ? { text: f, art: 'fehler' } : { text: 'Briefkopf gespeichert ✓', art: 'ok' });
  }

  return (
    <section className="card space-y-2.5">
      <div>
        <h2 className="font-display text-[15px] font-semibold">Briefkopf auf dem Rapport</h2>
        <p className="mt-0.5 text-xs text-ink3">Steht oben auf dem PDF, das der Kunde bekommt. Leere Felder werden weggelassen.</p>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {BRIEFKOPF_FELDER.map((f) => briefkopfFeldLand(f)).map((f) => (
          <div key={f.feld} className={f.breit ? 'sm:col-span-2' : ''}>
            <label className="lbl" htmlFor={'bk-' + f.feld}>{f.label}</label>
            <input
              id={'bk-' + f.feld}
              value={werte[f.feld]}
              onChange={(e) => { setWerte({ ...werte, [f.feld]: e.target.value }); setMeldung(null); }}
              placeholder={f.platzhalter}
              className="field"
            />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" disabled={speichert} onClick={() => void speichern()} className="cta w-auto px-5 py-2.5 text-sm disabled:opacity-60">
          {speichert ? 'Speichert …' : 'Briefkopf speichern'}
        </button>
        {meldung?.art === 'fehler' && <span className="text-sm font-semibold text-accent-deep">{meldung.text}</span>}
        <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
      </div>
    </section>
  );
}

interface Wahl<K extends keyof Einstellungen> {
  feld: K;
  titel: string;
  erklaerung: string;
  optionen: { wert: Einstellungen[K]; label: string; text: string }[];
}

const WAHLEN = [
  {
    feld: 'erfassung',
    titel: 'Was der Chefmonteur am Abend meldet',
    erklaerung: 'Auf dem Handy, auf der Baustelle.',
    optionen: [
      { wert: 'wochenblatt', label: 'Nur die Stunden', text: 'Baustelle, wer war dabei, Stunden. Mehr nicht. Gibt es Überstunden, sagt er kurz ins Mikrofon, warum. Der Bauführer hört es und entscheidet.' },
      { wert: 'regie', label: 'Stunden und Zusatzarbeit', text: 'Hat das Team Überstunden, fragt die App, ob es Regie war. Bei Ja sagt er, wer es wollte, trägt die Stunden je Person ein und macht Fotos.' },
    ],
  } as Wahl<'erfassung'>,
  {
    feld: 'sekretariat',
    titel: 'Was das Sekretariat sieht',
    erklaerung: 'Für die Lohnabrechnung braucht es nur einen Teil.',
    optionen: [
      { wert: 'stunden', label: 'Nur die Stunden', text: 'Die Stunden je Mitarbeiter, der Export fürs Lohn-Excel und die Stammdaten. Sonst nichts.' },
      { wert: 'voll', label: 'Alles wie der Bauführer', text: 'Dazu die Tages- und die Wochenübersicht. Führt die Firma Zusatzarbeit, sieht das Sekretariat auch die Rapporte an die Kunden.' },
    ],
  } as Wahl<'sekretariat'>,
];

/** Was jede Zusatzfunktion tut — ein kurzer Satz, so wie ihn das Büro versteht. */
const ZUSATZ_TEXTE: Record<Zusatzfunktion, { titel: string; text: string }> = {
  unterschrift: { titel: 'Unterschrift des Kunden bei Regie', text: 'Der Kunde unterschreibt den Regierapport direkt auf dem Gerät.' },
  nachtrag: { titel: 'Nachtrag mit Unterschrift vor der Arbeit', text: 'Zusatzarbeit wird vor dem Beginn festgehalten und vom Kunden unterschrieben.' },
  material: { titel: 'Materialliste und Lager', text: 'Material je Baustelle erfassen; der Lagerist stellt es im Lager bereit.' },
  serien: { titel: 'Serien in der Planung', text: 'Einsätze, die sich wiederholen, einmal planen statt jede Woche neu.' },
  chat: { titel: 'Baustellen-Chat und Unterlagen', text: 'Nachrichten, Pläne und Fotos je Baustelle an einem Ort.' },
  standort: { titel: 'Live-Standort', text: 'Das Büro sieht auf der Karte, wo die Teams gerade arbeiten — nur während der Arbeitszeit, nur vom Teamgerät, ohne Verlauf.' },
  leitstand: { titel: 'Startseite als Leitstand', text: 'Am PC zeigt die Startseite des Bauführers die ganze Woche als Tabelle — je Team und Tag die Stunden, freigeben direkt dort. Handy und iPad bleiben wie bisher.' },
  bautagebuch: { titel: 'Bautagebuch auf Knopfdruck', text: 'Je Baustelle und Zeitraum ein PDF: Wetter, Teams, gemeldete Zeiten, Notizen, Fotos und Nachträge je Tag — Beleg für Bauherr und GU, ohne Beträge.' },
  hintergrund: { titel: 'Klassischer Hintergrund', text: 'Der Seitengrund wie früher: roter Schein oben und ein feines Raster — auf allen Geräten der Firma. Karten und Knöpfe bleiben gleich.' },
};

/**
 * Zusatzfunktionen (0061, 03.12.2026): sechs Schalter für die Ausbaustufe einer neuen Gerüstbaufirma. Was eine Firma
 * bekommt, stellt PureFlow ein (die Datenbank sperrt das Büro, `firma_schutz`) — nur die Demo-Firma schaltet hier
 * selbst um, für Vorführungen. Echte Firmen sehen die Karte nur, wenn etwas eingeschaltet ist, und dann nur zum Ansehen:
 * eine Karte mit sechs Mal «aus» wäre für die Gerüst GmbH bloss Lärm über Dinge, die sie nicht hat.
 */
function ZusatzfunktionenKarte({ werte, waehlbar }: { werte: Einstellungen; waehlbar: boolean }) {
  const [stand, setStand] = useState(werte.funktionen);
  const [speichert, setSpeichert] = useState<Zusatzfunktion | null>(null);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);
  const ausDatenbank = funktionenAusDatenbank();
  const mitRegie = werte.erfassung === 'regie';
  // Bei echten Firmen nur Eingeschaltetes, und der klassische Hintergrund (T-40) gar nicht — die Gerüst GmbH sieht die Karte nicht
  const sichtbar = sichtbareZusatzfunktionen(stand, waehlbar);
  if (sichtbar.length === 0) return null;

  async function umlegen(f: Zusatzfunktion, an: boolean) {
    if (speichert) return;
    setSpeichert(f);
    setMeldung(null);
    const fehler = await funktionSetzen(f, an);
    setSpeichert(null);
    if (fehler) { setMeldung({ text: fehler, art: 'fehler' }); return; }
    setStand({ ...stand, [f]: an });
    setMeldung({ text: 'Zusatzfunktionen gespeichert ✓ — die App lädt neu.', art: 'ok' });
    // Menü und Seiten werden einmal an diesen Schaltern hängen — neu laden ist ehrlicher als halb umgestellt
    setTimeout(() => location.reload(), 400);
  }

  return (
    <section className="@container card space-y-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-steel text-white shadow-[0_4px_10px_-4px_rgb(43_108_176/0.6)]">
          <Puzzle size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Zusatzfunktionen{waehlbar ? ' (Demo)' : ''}</h2>
          <p className="mt-0.5 text-xs text-ink3">
            {waehlbar
              ? 'Bei Kunden stellt PureFlow diese Funktionen ein. In der Demo-Firma lassen sie sich hier für Vorführungen umschalten.'
              : 'Was diese Firma zusätzlich nutzt. Ein- und ausschalten lässt es sich bei PureFlow.'}
          </p>
        </div>
      </div>

      {waehlbar && ausDatenbank === false ? (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">
          Die Datenbank kennt die Zusatzfunktionen noch nicht (Migration 0061 fehlt) — bis dahin sind alle aus.
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-mittel border border-line bg-white">
          {sichtbar.map((f) => {
            const an = stand[f];
            const ohneRegie = an && NUR_MIT_REGIE.includes(f) && !mitRegie;
            return (
              <li key={f} className="flex items-center justify-between gap-3 px-3.5 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">{ZUSATZ_TEXTE[f].titel}</p>
                  <p className="mt-0.5 text-xs leading-snug text-ink2">{ZUSATZ_TEXTE[f].text}</p>
                  {ohneRegie && <p className="mt-1 text-xs text-amber-deep">Wirkt erst, wenn die Firma mit Regie arbeitet.</p>}
                </div>
                {waehlbar ? (
                  <Schalter an={an} aendern={(neu) => void umlegen(f, neu)} text={speichert === f ? '…' : an ? 'ein' : 'aus'}
                    label={ZUSATZ_TEXTE[f].titel} gesperrt={speichert !== null} klein className="shrink-0" />
                ) : (
                  <span className="shrink-0 rounded-full bg-good-soft px-2.5 py-1 text-[11px] font-semibold text-good-deep">eingeschaltet</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {meldung?.art === 'fehler' && <p className="text-sm font-semibold text-accent-deep">{meldung.text}</p>}
        <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
    </section>
  );
}

/**
 * Land der Firma (T-54, Migration 0075): Schweiz oder Deutschland — Begriffe («Regierapport» / «Stundenlohnzettel»),
 * Währung, Rundung und MwSt-Satz. Gleiche Regel wie die Zusatzfunktionen: bei echten Firmen stellt es PureFlow ein
 * (`firma_schutz`), nur die Demo-Firma schaltet hier selbst um. Echte Schweizer Firmen sehen die Karte nicht (keine
 * Änderung für bestehende Firmen); eine deutsche Firma sieht ihr Land zum Ansehen.
 */
function LandKarte({ waehlbar }: { waehlbar: boolean }) {
  const [land, setLand] = useState<Land>(firmenLand);
  const [speichert, setSpeichert] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);
  const ausDatenbank = landAusDatenbank();
  if (!waehlbar && land !== 'DE') return null;

  async function waehlen(neu: Land) {
    if (speichert || neu === land) return;
    setSpeichert(true);
    setMeldung(null);
    const fehler = await landSetzenDb(neu);
    setSpeichert(false);
    if (fehler) { setMeldung({ text: fehler, art: 'fehler' }); return; }
    setLand(neu);
    setMeldung({ text: 'Land gespeichert ✓ — die App lädt neu.', art: 'ok' });
    // Begriffe, Beträge und Menü hängen daran — neu laden ist ehrlicher als halb umgestellt
    setTimeout(() => location.reload(), 400);
  }

  const zeile = (l: Land) => `${begriffe(l).regierapport} · ${l === 'DE' ? '1.234,50 €' : "Fr. 1'234.50"} · MwSt ${mwstSatzText(l)}`;
  return (
    <section className="@container card space-y-4" data-bleibt-deutsch>
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-mittel bg-ink2 text-white shadow-[0_4px_10px_-4px_rgb(20_20_19/0.45)]">
          <Globe2 size={19} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-[15px] font-semibold">Land{waehlbar ? ' (Demo)' : ''}</h2>
          <p className="mt-0.5 text-xs text-ink3">
            {waehlbar
              ? 'Begriffe, Währung und Rundung wie in diesem Land. Bei Kunden stellt PureFlow das Land ein.'
              : 'Begriffe, Währung und Rundung wie in diesem Land. Umstellen lässt es sich bei PureFlow.'}
          </p>
        </div>
      </div>
      {waehlbar ? (
        <Segment<Land>
          label="Land"
          wert={land}
          aendern={(neu) => void waehlen(neu)}
          optionen={(['CH', 'DE'] as Land[]).map((l) => ({ wert: l, text: begriffe(l).landName, gesperrt: speichert }))}
        />
      ) : (
        <p className="text-sm font-semibold text-ink">{begriffe(land).landName}</p>
      )}
      <p className="text-xs leading-snug text-ink2">{zeile(land)}</p>
      {waehlbar && ausDatenbank === false && (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2 text-xs text-amber-deep">
          Die Datenbank kennt das Land noch nicht (Migration 0075 fehlt) — bis dahin gilt Schweiz.
        </p>
      )}
      {meldung?.art === 'fehler' && <p className="text-sm font-semibold text-accent-deep">{meldung.text}</p>}
      <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
    </section>
  );
}

/** Nur Demo-Firma: Oberfläche auf Englisch (für Vorführungen und das englische Launch-Video, 14.10.2026). */
function SpracheKarte() {
  const en = englischGewaehlt();
  const optionen: { wert: boolean; label: string; text: string }[] = [
    { wert: false, label: 'Deutsch', text: 'Wie bei allen Kunden.' },
    { wert: true, label: 'English', text: 'Nur auf diesem Gerät und nur in der Demo-Firma — echte Firmen bleiben deutsch.' },
  ];
  return (
    <section className="card space-y-2.5">
      <div>
        <h2 className="font-display text-[15px] font-semibold">Sprache der Oberfläche (nur Demo)</h2>
        <p className="mt-0.5 text-xs text-ink3">Für Vorführungen auf Englisch. Sprachnotizen und Daten bleiben, wie sie sind.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {optionen.map((o) => {
          const aktiv = en === o.wert;
          return (
            <button key={o.label} type="button" onClick={() => { if (!aktiv) englischSetzen(o.wert); }} aria-pressed={aktiv}
              className={'rounded-mittel border p-3 text-left transition ' + (aktiv ? 'border-line-strong bg-white shadow-[0_1px_2px_rgb(20_20_19/0.04)]' : 'border-line bg-surface hover:bg-ground')}>
              <span className="flex items-center gap-2 text-sm font-semibold">{aktiv && <span className="hak h-4 w-4" aria-hidden="true"><Check size={10} strokeWidth={3} /></span>}{o.label}</span>
              <span className="mt-1 block text-xs leading-snug text-ink2">{o.text}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function Einstellungen() {
  const [werte, setWerte] = useState(einstellungen());
  // Nach dem Speichern der Arbeitszeiten neu zeichnen — die Pause-Karte rechnet dann mit dem neuen Vormittag
  const [, neuZeichnen] = useState(0);
  const [fehler, setFehler] = useState('');
  const [speichert, setSpeichert] = useState<string | null>(null);
  // Kam beim Start nichts aus der Datenbank, zeigt die Seite unten nur die Standardwerte — das muss dastehen
  const ohneDatenbank = schalterGelesen() === false;
  const firma = eigeneFirma();
  // Wie die Firma arbeitet (nur Stunden / mit Zusatzarbeit, was das Sekretariat sieht) stellt PureFlow beim Einrichten
  // ein — in echten Firmen steht die Wahl nicht mehr auf der Seite (12.10.2026, Amir: «nimm das bei Arbnor weg»).
  // Nur in der Demo-Firma bleibt sie, für Vorführungen. Umstellen bei Kunden: `konfiguration` per SQL.
  const modusWaehlbar = istDemoFirma();

  async function setzen<K extends EinzelEinstellung>(feld: K, wert: Einstellungen[K]) {
    if (werte[feld] === wert || speichert) return;
    setSpeichert(feld);
    const f = await einstellungSetzen(feld, wert);
    setSpeichert(null);
    if (f) { setFehler('Konnte nicht speichern: ' + f); return; }
    setFehler('');
    setWerte({ ...werte, [feld]: wert });
    // Menü, Startseiten und Erfassung hängen daran — neu laden ist ehrlicher als halb umgestellt
    setTimeout(() => location.reload(), 400);
  }

  return (
    // Am PC (T-30) zwei Karten nebeneinander — die Formulare werden nicht 1200 px breit. Ab 1760 px (T-49, volle Breite)
    // drei Spalten, aufgefüllt von oben nach unten (CSS-Spalten): die Karten sind verschieden hoch, im Raster blieben Lücken.
    <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0 3xl:block 3xl:columns-3 3xl:gap-4 3xl:[&>*]:mb-4 3xl:[&>*]:break-inside-avoid">
      <p className="text-sm text-ink2 lg:col-span-2 3xl:[column-span:all]">
        Gilt für <Daten>{firma?.name ?? 'diese Firma'}</Daten> und für alle ihre Geräte. Andere Firmen arbeiten in derselben App, sehen aber
        weder diese Einstellungen noch diese Daten.
      </p>
      {ohneDatenbank && !fehler && (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-4 py-2.5 text-sm text-amber-deep lg:col-span-2 3xl:[column-span:all]">
          Diese Einstellungen konnten nicht gelesen werden. Entweder fehlt Migration 0019, oder dieser Zugang hängt an
          keiner Firma. Bis dahin gilt, was unten angekreuzt ist, und Umschalten wird abgewiesen.
        </p>
      )}
      {fehler && <p className="rounded-mittel border border-accent/40 bg-accent-soft px-4 py-2.5 text-sm text-accent-deep lg:col-span-2 3xl:[column-span:all]">{fehler}</p>}

      <ArbeitstagKarte geaendert={() => neuZeichnen((n) => n + 1)} />
      {funktion('standort') && <StandortKarte />}
      <ZnueniKarte />
      <NormaltagKarte />
      <MarkierenKarte />
      <NotizKarte />
      <LieferwagenKarte />
      <WerkhofKarte />
      {modusWaehlbar && <SpracheKarte />}
      <LandKarte waehlbar={modusWaehlbar} />

      {modusWaehlbar && WAHLEN.map((w) => (
        <section key={w.feld} className="card space-y-2.5">
          <div>
            <h2 className="font-display text-[15px] font-semibold">{w.titel}</h2>
            <p className="mt-0.5 text-xs text-ink3">{w.erklaerung}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {w.optionen.map((o) => {
              const aktiv = werte[w.feld] === o.wert;
              return (
                <button
                  key={String(o.wert)}
                  type="button"
                  disabled={speichert !== null}
                  onClick={() => void setzen(w.feld, o.wert as never)}
                  aria-pressed={aktiv}
                  className={'rounded-mittel border p-3 text-left transition disabled:opacity-60 ' + (aktiv ? 'border-line-strong bg-white shadow-[0_1px_2px_rgb(20_20_19/0.04)]' : 'border-line bg-surface hover:bg-ground')}
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    {aktiv && <span className="hak h-4 w-4" aria-hidden="true"><Check size={10} strokeWidth={3} /></span>}{o.label}
                  </span>
                  <span className="mt-1 block text-xs leading-snug text-ink2">{o.text}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      <ZusatzfunktionenKarte werte={werte} waehlbar={modusWaehlbar} />

      {werte.erfassung === 'regie' && <BriefkopfKarte />}

      {modusWaehlbar && (
        <p className="text-[11px] text-ink3 lg:col-span-2 3xl:[column-span:all]">
          Nach dem Umschalten lädt die App neu. Was schon gemeldet wurde, bleibt so, wie es ist.
        </p>
      )}
    </div>
  );
}
