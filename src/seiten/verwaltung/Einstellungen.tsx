/**
 * Verwaltung → Einstellungen: wie diese Firma arbeitet (Entscheid 02.10.2026, einfacher seit T-70, 09.12.2026).
 * Vier Gruppen statt zwölf Karten (Amir: «viel zu kompliziert und viel zu viel»): Arbeitstag (eine Karte mit
 * Zeitleiste), Kontrolle, Firma, Funktionen — dazu die Material-Schnellwahl, wenn die Firma die Materialliste hat.
 * Jede Einstellung: Titel, eine Zeile Text, Bedienung. Was für die Firma nicht gilt, steht nicht da (Lieferwagen ohne
 * Externe, Briefkopf ohne Regie, Feierabend ohne Live-Standort). Was nur zum Vorführen dient (Land, Sprache, Modus),
 * steht im Reiter «Demo» (DemoEinstellungen.tsx). Die Schalter gelten für alle Geräte der Firma; gespeichert wird wie
 * bisher sofort (einstellungSetzen & Co.), die Grenzen kommen aus einstellungen.ts/zeiten.ts.
 */
import { useEffect, useReducer, useState } from 'react';
import { Minus, Plus, Puzzle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { AdressSuche } from '../../ui/AdressSuche';
import {
  einstellungen, einstellungSetzen, schalterGelesen, eigeneFirma,
  briefkopf, briefkopfSetzen, normaltagMin, normaltagAusDatenbank, NORMALTAG_BEREICH,
  markierenAbMin, markierenAusDatenbank, znueni, znueniAusDatenbank, znueniSetzen, lieferwagenTagRp,
  arbeitstag, arbeitstagAusDatenbank, arbeitstagSetzen, funktion, standortFenster, feierabendAusDatenbank,
  notizPflichtAbMin, notizAusDatenbank, firmenLand,
  funktionSetzen, funktionenAusDatenbank, sichtbareZusatzfunktionen, NUR_MIT_REGIE,
  type Briefkopf, type Einstellungen, type Zusatzfunktion,
} from '../../lib/einstellungen';
import { ARBEITSTAG_BEREICH, uhrzeit } from '../../lib/zeiten';
import { FEIERABEND_BEREICH } from '../../lib/standort';
import { arbeitstagLeiste, briefkopfGeaendert, briefkopfKurz, briefkopfSchritt, briefkopfStart, lieferwagenZeigen, type Leiste } from '../../lib/verwaltung';
import { Segment } from '../../ui/Segment';
import { Schalter } from '../../ui/Schalter';
import { Meldung } from '../../ui/Meldung';
import { Auswahl } from '../../ui/Auswahl';
import { istDemoFirma } from '../../lib/demo';
import { b, begriffe, mwstSatzText } from '../../lib/land';
import { Daten } from '../../ui/Daten';
import { MaterialFavoriten } from './MaterialFavoriten';
import { Gruppe, Karte, NochNicht, Zeile, useSpeichern } from './EinstellungTeile';

/** Häufige Normaltage im Bau: 8.0 · 8.2 · 8.4 (42-h-Woche) · 8.5 · 9.0 h. */
const NORMALTAG_VORSCHLAEGE = [480, 492, 504, 510, 540];
const alsStunden = (min: number) => (min / 60).toFixed(1);
const VIERTELSTUNDEN = (von: number, bis: number) => Array.from({ length: Math.max(0, (bis - von) / 15 + 1) }, (_, i) => von + i * 15);
const MITTAG_DAUER = [30, 45, 60, 90];
const PAUSE_DAUER = [10, 15, 20, 30, 45];
const mitWert = (liste: number[], w: number) => (liste.includes(w) ? liste : [...liste, w].sort((x, y) => x - y));
const dauerText = (d: number) => (d % 60 === 0 ? `${d / 60} h` : `${d} Min.`);

/* ------------------------------------------------------------------------------------------------------------------ */
/* Arbeitstag                                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------ */

const LEISTE_FARBE = {
  arbeit: 'bg-steel',
  pause: 'bg-amber',
  mittag: 'bg-[repeating-linear-gradient(135deg,var(--color-line-strong)_0_3px,transparent_3px_7px)] bg-surface-2',
  ueber: 'bg-steel/25',
} as const;

/** Wie der Tag aussieht: Beginn, Pause, Mittag, und wann der normale Arbeitstag voll ist. */
function TagesLeiste({ l, normaltag }: { l: Leiste; normaltag: number }) {
  const spanne = Math.max(1, l.bis - l.von);
  const breite = (von: number, bis: number) => `${((bis - von) / spanne) * 100}%`;
  const pause = l.teile.find((t) => t.art === 'pause');
  const mittag = l.teile.find((t) => t.art === 'mittag')!;
  const vollPos = ((l.voll - l.von) / spanne) * 100;
  const zeigeVoll = l.voll < l.bis && vollPos > 8 && vollPos < 92;
  return (
    <div className="pb-4 pt-3" aria-label={`Arbeitstag: Beginn ${uhrzeit(l.von)}, ${normaltag / 60} Stunden voll um ${uhrzeit(l.voll)}`}>
      <div className="relative">
        <div className="flex h-3 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
          {l.teile.map((t) => (
            <span key={t.art + t.von} style={{ width: breite(t.von, t.bis) }}
              className={LEISTE_FARBE[t.art] + (t.art === 'pause' && t.bezahlt ? ' opacity-45' : '') + ' h-full border-r border-white/70 last:border-r-0'} />
          ))}
        </div>
        {zeigeVoll && <span aria-hidden="true" className="absolute -top-1 h-5 w-0.5 rounded-full bg-ink" style={{ left: `${vollPos}%` }} />}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-ink3" aria-hidden="true">
        <span>{uhrzeit(l.von)}</span>
        <span>{uhrzeit(l.bis)}</span>
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink2">
        <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-steel" aria-hidden="true" /><span>Arbeit ab <b className="font-semibold text-ink">{uhrzeit(l.von)}</b></span></span>
        {pause && <span className="inline-flex items-center gap-1.5"><i className={'h-2 w-2 rounded-full bg-amber' + (pause.bezahlt ? ' opacity-45' : '')} aria-hidden="true" />Pause {uhrzeit(pause.von)}–{uhrzeit(pause.bis)}</span>}
        <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-line-strong" aria-hidden="true" />Mittag {uhrzeit(mittag.von)}–{uhrzeit(mittag.bis)}</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2 w-0.5 rounded-full bg-ink" aria-hidden="true" /><span>{alsStunden(normaltag)} h voll um <b className="font-semibold text-ink">{uhrzeit(l.voll)}</b>, danach Überstunden</span></span>
      </p>
    </div>
  );
}

/**
 * Eine Karte für den ganzen Tag (vorher fünf: Arbeitszeiten, Pause am Morgen, Normaler Arbeitstag, Live-Standort):
 * Zeitleiste oben, darunter je Einstellung eine Zeile. Gleiche Wirkung und Grenzen wie vorher:
 * - Arbeitsbeginn/Mittag (0047): Mittag frühestens 2 h nach Beginn, Dauer aus 30/45/60/90 Min. (+ gespeicherter Wert)
 * - Pause am Morgen (0036/0044): Beginn ½ h nach Arbeitsbeginn bis 1 h vor Mittag, Dauer 10–45 Min., abziehen immer/
 *   nur wenn der Bauherr nicht zahlt; verschiebt man den Beginn, endet sie höchstens beim Mittag
 * - Normaler Arbeitstag (0026): 6.0–10.0 h in 6-Min.-Schritten, gespeichert erst mit «Speichern»
 * - Feierabend (0067): nur mit Live-Standort, frühestens 4 h nach Beginn, halbe Stunden
 */
function ArbeitstagKarte() {
  const [a, setA] = useState(arbeitstag);
  const [z, setZ] = useState(znueni);
  const [gespeichert, setGespeichert] = useState(normaltagMin);
  const [min, setMin] = useState(normaltagMin);
  const [fenster, setFenster] = useState(standortFenster);
  const standort = funktion('standort');
  const s = useSpeichern();
  const ber = ARBEITSTAG_BEREICH;
  const mittagDauer = a.mittagBis - a.mittagVon;
  const pauseDauer = z.bis - z.von;
  const { min: unten, max: oben, schritt } = NORMALTAG_BEREICH;

  function neuLesen() { setA(arbeitstag()); setZ(znueni()); setFenster(standortFenster()); }

  const zeitenSetzen = (beginn: number, mittagVon: number, mittagBis: number) =>
    void s.los(() => arbeitstagSetzen(beginn, mittagVon, mittagBis), 'Arbeitszeiten gespeichert ✓').then((ok) => { if (ok) neuLesen(); });
  const pauseSetzen = (f: () => Promise<string | null>) =>
    void s.los(f, 'Pause am Morgen gespeichert ✓').then((ok) => { if (ok) neuLesen(); });
  const normaltagSpeichern = () =>
    void s.los(() => einstellungSetzen('normaltagMin', min), 'Normaler Arbeitstag gespeichert ✓').then((ok) => { if (ok) setGespeichert(min); });
  const feierabendSetzen = (neu: number) =>
    void s.los(() => einstellungSetzen('feierabendMin', neu), 'Feierabend gespeichert ✓').then((ok) => { if (ok) neuLesen(); });
  const stellen = (neu: number) => setMin(Math.min(oben, Math.max(unten, neu)));

  // Nur Zeiten, die die Prüfregel zulässt: Mittag frühestens 2 h nach Arbeitsbeginn
  const beginnListe = VIERTELSTUNDEN(ber.beginnMin, ber.beginnMax).filter((m) => m <= a.mittagVon - ber.vormittagMin);
  const mittagListe = VIERTELSTUNDEN(ber.mittagMin, ber.mittagMax).filter((m) => m >= a.beginn + ber.vormittagMin);
  // Pause im Vormittag der Firma: ½ h nach Arbeitsbeginn bis 1 h vor dem Mittag (Gerüst GmbH: 7:30 … 11:00)
  const pauseBeginnListe = mitWert(VIERTELSTUNDEN(Math.ceil((a.beginn + 30) / 15) * 15, Math.floor((a.mittagVon - 60) / 15) * 15), z.von);
  const feierabendListe = mitWert(VIERTELSTUNDEN(FEIERABEND_BEREICH.min, FEIERABEND_BEREICH.max).filter((m) => m % 30 === 0 && m >= fenster.beginn + 240), fenster.feierabend);

  const leiste = arbeitstagLeiste(a, z, min, standort ? fenster.feierabend : null);
  const fehlt = (x: boolean | null) => x === false;

  return (
    <Karte>
      <TagesLeiste l={leiste} normaltag={min} />

      <Zeile titel="Arbeitsbeginn" text={fehlt(arbeitstagAusDatenbank()) ? <NochNicht>Noch nicht eingerichtet — es gilt 7:00, Mittag 12–13 Uhr.</NochNicht> : 'Das Teamgerät schlägt diese Zeit vor.'}>
        <Auswahl id="arbeitsbeginn" label="Arbeitsbeginn" wert={String(a.beginn)} suche={false} art="pille"
          aendern={(v) => zeitenSetzen(Number(v), a.mittagVon, a.mittagBis)}
          optionen={beginnListe.map((m) => ({ wert: String(m), text: uhrzeit(m) }))} />
      </Zeile>

      <Zeile titel="Pause am Morgen" text={fehlt(znueniAusDatenbank()) ? <NochNicht>Noch nicht eingerichtet — es gilt 9:00–9:30.</NochNicht> : 'Steht im Teamgerät schon geteilt da.'}>
        <Auswahl id="pause-beginn" label="Beginn der Pause" wert={String(z.von)} suche={false} art="pille"
          aendern={(v) => { const von = Number(v); pauseSetzen(() => znueniSetzen(von, Math.min(von + pauseDauer, a.mittagVon))); }}
          optionen={pauseBeginnListe.map((m) => ({ wert: String(m), text: uhrzeit(m) }))} />
        <Auswahl id="pause-dauer" label="Dauer der Pause" wert={String(pauseDauer)} suche={false} art="pille"
          aendern={(v) => { const d = Number(v); pauseSetzen(() => znueniSetzen(z.von, z.von + d)); }}
          optionen={mitWert(PAUSE_DAUER, pauseDauer).map((d) => ({ wert: String(d), text: `${d} Min.` }))} />
      </Zeile>

      <Zeile titel="Pause abziehen" text={z.immer ? 'Wird bei jeder Meldung abgezogen.' : 'Nur mit «− Pause» beim Melden, wenn der Bauherr sie nicht zahlt.'}>
        <Segment label="Pause abziehen" optionen={[{ wert: 1, text: 'immer' }, { wert: 0, text: 'nur wenn Bauherr nicht zahlt' }]}
          wert={z.immer ? 1 : 0} aendern={(v) => { if ((v === 1) !== z.immer) pauseSetzen(() => einstellungSetzen('znueniImmer', v === 1)); }} />
      </Zeile>

      <Zeile titel="Mittag" text="Unbezahlt — die App zieht nichts ab, er steht als Lücke da.">
        <Auswahl id="mittag-ab" label="Beginn des Mittags" wert={String(a.mittagVon)} suche={false} art="pille"
          aendern={(v) => { const von = Number(v); zeitenSetzen(a.beginn, von, von + mittagDauer); }}
          optionen={mittagListe.map((m) => ({ wert: String(m), text: uhrzeit(m) }))} />
        <Auswahl id="mittag-dauer" label="Dauer des Mittags" wert={String(mittagDauer)} suche={false} art="pille"
          aendern={(v) => zeitenSetzen(a.beginn, a.mittagVon, a.mittagVon + Number(v))}
          optionen={mitWert(MITTAG_DAUER, mittagDauer).map((d) => ({ wert: String(d), text: dauerText(d) }))} />
      </Zeile>

      <Zeile titel="Normaler Arbeitstag"
        text={fehlt(normaltagAusDatenbank()) ? <NochNicht>Noch nicht eingerichtet — es gilt 8.4 h.</NochNicht> : `Was darüber liegt, sind Überstunden · ${alsStunden(min * 5)} h pro Woche.`}
        unten={min !== gespeichert && (
          <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
            <span className="text-[11px] text-ink3">Gilt für neue Meldungen und Korrekturen.</span>
            <button type="button" onClick={() => setMin(gespeichert)} className="btn-ghost py-2 text-sm">Zurück</button>
            <button type="button" disabled={s.speichert} onClick={normaltagSpeichern} className="cta w-auto px-5 py-2.5 text-sm disabled:opacity-50">
              {s.speichert ? 'Speichert …' : `${alsStunden(min)} h speichern`}
            </button>
          </div>
        )}>
        <span className="inline-flex items-center gap-1">
          <button type="button" onClick={() => stellen(min - schritt)} disabled={min <= unten} aria-label="6 Minuten weniger"
            className="grid h-9 w-9 place-items-center rounded-full border border-line bg-white text-ink2 transition hover:text-ink disabled:opacity-40">
            <Minus size={16} aria-hidden="true" />
          </button>
          <span className="min-w-[4.5rem] text-center font-display text-xl font-semibold tabular-nums">{alsStunden(min)}<span className="ml-0.5 text-sm text-ink3">h</span></span>
          <button type="button" onClick={() => stellen(min + schritt)} disabled={min >= oben} aria-label="6 Minuten mehr"
            className="grid h-9 w-9 place-items-center rounded-full border border-line bg-white text-ink2 transition hover:text-ink disabled:opacity-40">
            <Plus size={16} aria-hidden="true" />
          </button>
        </span>
        <Segment label="Normaler Arbeitstag" optionen={NORMALTAG_VORSCHLAEGE.map((v) => ({ wert: v, text: `${alsStunden(v)} h` }))}
          wert={NORMALTAG_VORSCHLAEGE.includes(min) ? min : -1} aendern={stellen} />
      </Zeile>

      {standort && (
        <Zeile titel="Feierabend" text={fehlt(feierabendAusDatenbank()) ? <NochNicht>Noch nicht eingerichtet — bis dahin wird kein Standort geteilt.</NochNicht> : `Bis dann teilt das Teamgerät seinen Standort (ab ${uhrzeit(fenster.beginn)}).`}>
          <Auswahl id="feierabend" label="Feierabend" wert={String(fenster.feierabend)} suche={false} art="pille"
            aendern={(v) => feierabendSetzen(Number(v))}
            optionen={feierabendListe.map((m) => ({ wert: String(m), text: uhrzeit(m) }))} />
        </Zeile>
      )}
      {s.anzeige}
    </Karte>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Kontrolle                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

/** 0 steht im Umschalter für null = wie der normale Arbeitstag bzw. jede Überstunde. */
const MARKIEREN_VORSCHLAEGE = [0, 510, 540, 570, 600];
const NOTIZ_VORSCHLAEGE = [0, 510, 540, 570, 600];

/**
 * Gelb markieren ab (0028) und Sprachnotiz Pflicht ab (0045/0046) — beide ein Tagestotal einer Person, gleich gebaut.
 * Gezählt (Lohn, Export) wird weiter ab dem normalen Arbeitstag; Regie braucht immer eine Sprachnotiz.
 */
function KontrolleKarte() {
  const [gelb, setGelb] = useState(markierenAbMin);
  const [notiz, setNotiz] = useState(notizPflichtAbMin);
  const s = useSpeichern();
  const normaltag = alsStunden(normaltagMin());
  // Ein Wert ausserhalb der Vorschläge (z. B. 8.9 h aus der Umrechnung von «30 Min.») steht als eigene Wahl da
  const notizWahl = notiz !== null ? mitWert(NOTIZ_VORSCHLAEGE, notiz) : NOTIZ_VORSCHLAEGE;

  const gelbSetzen = (v: number) => {
    const ziel = v === 0 ? null : v;
    if (ziel === gelb) return;
    void s.los(() => einstellungSetzen('markierenAbMin', ziel), '«Gelb markieren ab» gespeichert ✓').then((ok) => { if (ok) setGelb(ziel); });
  };
  const notizSetzen = (v: number) => {
    const ziel = v === 0 ? null : v;
    if (ziel === notiz) return;
    void s.los(() => einstellungSetzen('notizPflichtAbMin', ziel), 'Pflicht für die Sprachnotiz gespeichert ✓').then((ok) => { if (ok) setNotiz(ziel); });
  };

  return (
    <Karte>
      <Zeile titel="Gelb markieren ab"
        text={markierenAusDatenbank() === false ? <NochNicht>Noch nicht eingerichtet — jede Überstunde wird gelb.</NochNicht>
          : `Erst ab so vielen Stunden einer Person wird der Tag gelb. Überstunden zählen weiter ab ${normaltag} h.`}>
        <Auswahl id="gelb-ab" label="Gelb markieren ab" wert={String(gelb ?? 0)} suche={false} art="pille"
          aendern={(v) => gelbSetzen(Number(v))}
          optionen={(gelb !== null ? mitWert(MARKIEREN_VORSCHLAEGE, gelb) : MARKIEREN_VORSCHLAEGE).map((v) => ({ wert: String(v), text: v === 0 ? 'wie Arbeitstag' : `${alsStunden(v)} h` }))} />
      </Zeile>
      <Zeile titel="Sprachnotiz Pflicht ab"
        text={notizAusDatenbank() === false ? <NochNicht>Noch nicht eingerichtet — es gilt 9.0 h.</NochNicht>
          : 'Ab so vielen Stunden sagt der Chefmonteur beim Melden kurz, warum. Bei Regie immer.'}>
        <Auswahl id="notiz-ab" label="Sprachnotiz Pflicht ab" wert={String(notiz ?? 0)} suche={false} art="pille"
          aendern={(v) => notizSetzen(Number(v))}
          optionen={notizWahl.map((v) => ({ wert: String(v), text: v === 0 ? 'jede Überstunde' : `${alsStunden(v)} h` }))} />
      </Zeile>
      {s.anzeige}
    </Karte>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Firma                                                                                                                */
/* ------------------------------------------------------------------------------------------------------------------ */

/**
 * Werkhof (0050): Treffpunkt «Werkhof» bei den Einsätzen, Haus auf der Tageskarte, Mittelpunkt der Adresssuche.
 * Gesucht wie eine Baustelle (geo.admin.ch), zuerst mit der Adresse aus dem Briefkopf.
 */
function WerkhofZeile() {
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
    <Zeile titel="Werkhof"
      text={fehlt ? <NochNicht>Noch nicht eingerichtet.</NochNicht> : 'Treffpunkt bei den Einsätzen und Haus auf der Tageskarte.'}
      unten={<>
        {offen && wert && (
          <div className="mt-3">
            <AdressSuche start={briefkopf().adresse} naehe={null}
              onWaehlen={(t) => void speichern({ adresse: `${t.strasse}, ${t.plz} ${t.ort}`, lat: t.lat, lon: t.lon })}
              fuss={wert.adresse && <button type="button" onClick={() => void speichern({ adresse: null, lat: null, lon: null })} className="font-semibold text-ink3 hover:text-accent-deep">Werkhof entfernen</button>} />
          </div>
        )}
        {meldung?.art === 'fehler' && <p role="alert" className="mt-2 text-xs font-semibold text-accent-deep">{meldung.text}</p>}
        <Meldung text={meldung?.art === 'ok' && meldung.text} weg={() => setMeldung(null)} />
      </>}>
      {!fehlt && wert && (
        <>
          <span className={'min-w-0 text-sm ' + (wert.adresse ? 'font-medium text-ink' : 'text-ink3')}><Daten>{wert.adresse ?? 'Noch nicht erfasst'}</Daten></span>
          <button type="button" onClick={() => setOffen(!offen)} className="btn-ghost py-1.5 text-xs">{offen ? 'Schliessen' : wert.adresse ? 'Ändern' : 'Adresse suchen'}</button>
        </>
      )}
    </Zeile>
  );
}

/** Häufige Beträge pro Tag in Rappen; 0 = aus (kein Haken beim Melden). */
const LIEFERWAGEN_VORSCHLAEGE = [0, 5000, 8000, 10000, 12000, 15000];

/**
 * Lieferwagen für Subunternehmer (0036): Teams mit Leuten der Anstellung «extern» sehen beim Melden den Haken
 * «Lieferwagen der Firma gebraucht»; pro Tag und Team zählt der Betrag einmal (Export, Blatt «Lieferwagen»).
 * Steht nur da, wenn es die Firma betrifft (`lieferwagenZeigen`).
 */
function LieferwagenZeile({ rp: start }: { rp: number }) {
  const [rp, setRp] = useState(start);
  const s = useSpeichern();
  const waehlen = (neu: number) => {
    if (neu === rp) return;
    void s.los(() => einstellungSetzen('lieferwagenTagRp', neu), 'Lieferwagen gespeichert ✓').then((ok) => { if (ok) setRp(neu); });
  };
  return (
    <Zeile titel="Lieferwagen für Subunternehmer" text="Betrag pro Tag, wenn Externe den Lieferwagen der Firma brauchen." unten={s.anzeige}>
      <Auswahl id="lieferwagen" label="Lieferwagen: Betrag pro Tag" wert={String(rp)} suche={false} art="pille"
        aendern={(v) => waehlen(Number(v))}
        optionen={mitWert(LIEFERWAGEN_VORSCHLAEGE, rp).map((v) => ({ wert: String(v), text: v === 0 ? 'aus' : b().waehrung === '€' ? `${v / 100} € pro Tag` : `Fr. ${v / 100} pro Tag` }))} />
    </Zeile>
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
 * Briefkopf für den Regierapport als PDF (0021) — nur mit Regie (ohne Regie entsteht nie ein PDF). Selten geändert,
 * darum eingeklappt: die Zeile zeigt, was draufsteht, «Bearbeiten» öffnet das Formular.
 */
function BriefkopfZeile() {
  // E-83: die Zeile zeigt den gespeicherten Stand; Schliessen mit ungespeicherten Änderungen fragt nach (briefkopfSchritt)
  const [z, tun] = useReducer(briefkopfSchritt<Briefkopf>, briefkopf(), briefkopfStart);
  const s = useSpeichern();
  const kurz = briefkopfKurz(z.gespeichert);

  const speichern = () => void s.los(() => briefkopfSetzen(z.entwurf), 'Briefkopf gespeichert ✓').then((ok) => { if (ok) tun({ typ: 'gespeichert' }); });

  return (
    <Zeile titel="Briefkopf auf dem Rapport" text="Steht oben auf dem PDF, das der Kunde bekommt."
      unten={<>
        {z.offen && (
          <div className="mt-3 space-y-3 rounded-mittel border border-line bg-ground/60 p-3.5">
            <div className="grid gap-2.5 sm:grid-cols-2">
              {BRIEFKOPF_FELDER.map((f) => briefkopfFeldLand(f)).map((f) => (
                <div key={f.feld} className={f.breit ? 'sm:col-span-2' : ''}>
                  <label className="lbl" htmlFor={'bk-' + f.feld}>{f.label}</label>
                  <input id={'bk-' + f.feld} value={z.entwurf[f.feld]} placeholder={f.platzhalter} className="field"
                    onChange={(e) => tun({ typ: 'aendern', feld: f.feld, wert: e.target.value })} />
                </div>
              ))}
            </div>
            {z.fragen ? (
              <div role="alertdialog" aria-label="Änderungen verwerfen?" className="flex flex-wrap items-center gap-3 rounded-mittel border border-amber/40 bg-amber-soft px-3.5 py-2.5">
                <span className="text-sm font-semibold text-amber-deep">Änderungen nicht gespeichert — verwerfen?</span>
                <button type="button" onClick={() => tun({ typ: 'verwerfen' })} className="btn-ghost py-1.5 text-xs">Verwerfen</button>
                <button type="button" onClick={() => tun({ typ: 'weiter' })} className="btn-ghost py-1.5 text-xs">Weiter bearbeiten</button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={s.speichert || !briefkopfGeaendert(z.entwurf, z.gespeichert)} onClick={speichern} className="cta w-auto px-5 py-2.5 text-sm disabled:opacity-60">
                  {s.speichert ? 'Speichert …' : 'Briefkopf speichern'}
                </button>
                <span className="text-[11px] text-ink3">Leere Felder werden weggelassen.</span>
              </div>
            )}
          </div>
        )}
        {s.anzeige}
      </>}>
      <span className={'min-w-0 truncate text-sm ' + (kurz ? 'font-medium text-ink' : 'text-ink3')}><Daten>{kurz || 'Noch leer'}</Daten></span>
      <button type="button" onClick={() => tun({ typ: z.offen ? 'schliessen' : 'oeffnen' })} aria-expanded={z.offen} className="btn-ghost py-1.5 text-xs">{z.offen ? 'Schliessen' : 'Bearbeiten'}</button>
    </Zeile>
  );
}

/** Eine echte Firma in Deutschland sieht ihr Land zum Ansehen (umstellen nur PureFlow, T-54); Schweizer Firmen nicht. */
function LandZeile() {
  const land = firmenLand();
  return (
    <div data-bleibt-deutsch>
      <Zeile titel="Land" text="Begriffe, Währung und Rundung. Umstellen lässt es sich bei PureFlow.">
        <span className="text-sm font-medium text-ink">{begriffe(land).landName}</span>
        <span className="text-xs text-ink3">{begriffe(land).regierapport} · MwSt {mwstSatzText(land)}</span>
      </Zeile>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Funktionen (Komponente unverändert aus der Zeit vor T-70 — T-69 ergänzt dort `bautagebuch`)                          */
/* ------------------------------------------------------------------------------------------------------------------ */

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
 * Wie viele aktive Leute mit Anstellung «extern» die Firma hat — nur, damit der Lieferwagen nicht bei Firmen ohne
 * Subunternehmer herumsteht. `undefined` = lädt noch, `null` = unbekannt (dann lieber zeigen).
 */
function useExterne(): number | null | undefined {
  const [n, setN] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    if (!supabase) { setN(null); return; }
    void supabase.from('mitarbeiter').select('id', { count: 'exact', head: true }).eq('typ', 'extern').eq('aktiv', true)
      .then(({ count, error }) => setN(error ? null : count ?? 0));
  }, []);
  return n;
}

export function Einstellungen({ anker = null }: { anker?: 'material' | null }) {
  const [werte] = useState(einstellungen());
  const firma = eigeneFirma();
  // Kam beim Start nichts aus der Datenbank, gilt der letzte bekannte Stand — das muss dastehen
  const ohneDatenbank = schalterGelesen() === false;
  // Zusatzfunktionen schaltet nur die Demo-Firma selbst um (bei echten Firmen PureFlow, `firma_schutz`)
  const demo = istDemoFirma();
  const regie = werte.erfassung === 'regie';
  const rp = lieferwagenTagRp();
  const externe = useExterne();
  const lieferwagen = externe !== undefined && lieferwagenZeigen(rp, externe);
  const funktionenSichtbar = sichtbareZusatzfunktionen(werte.funktionen, demo).length > 0;
  const material = funktion('material');

  // Alter Link #material (früher eigener Reiter): direkt zur Material-Schnellwahl
  useEffect(() => {
    if (anker !== 'material') return;
    const t = window.setTimeout(() => document.getElementById('material')?.scrollIntoView({ block: 'start' }), 150);
    return () => window.clearTimeout(t);
  }, [anker]);

  return (
    // Lesespalte statt drei Spalten (T-70): Titel der Gruppe links, Einstellungen rechts — wie grosse Apps
    <div className="max-w-[64rem] space-y-6">
      <p className="text-sm text-ink2">
        Gilt für alle Geräte von <Daten>{firma?.name ?? 'dieser Firma'}</Daten>. Änderungen gelten sofort für neue Meldungen — gemeldete Tage bleiben, wie sie sind.
      </p>
      {ohneDatenbank && (
        <p className="rounded-mittel border border-amber/40 bg-amber-soft px-4 py-2.5 text-sm text-amber-deep">
          Die Einstellungen konnten nicht geladen werden. Es gilt der zuletzt bekannte Stand; ändern geht erst wieder, wenn
          die Verbindung steht. Bleibt es so, bitte PureFlow melden.
        </p>
      )}

      <Gruppe id="arbeitstag" titel="Arbeitstag" text="Wann gearbeitet wird und ab wann Überstunden zählen.">
        <ArbeitstagKarte />
      </Gruppe>

      <Gruppe id="kontrolle" titel="Kontrolle" text="Was beim Prüfen der Stunden auffällt.">
        <KontrolleKarte />
      </Gruppe>

      <Gruppe id="firma" titel="Firma" text="Feste Angaben zur Firma, zum Beispiel der Werkhof.">
        <Karte>
          <WerkhofZeile />
          {lieferwagen && rp !== null && <LieferwagenZeile rp={rp} />}
          {regie && <BriefkopfZeile />}
          {!demo && firmenLand() === 'DE' && <LandZeile />}
        </Karte>
      </Gruppe>

      {funktionenSichtbar && (
        <Gruppe id="funktionen" titel="Funktionen" text={demo ? 'In der Demo hier umschaltbar — bei Kunden stellt PureFlow sie ein.' : 'Was eure Firma zusätzlich nutzt.'}>
          <ZusatzfunktionenKarte werte={werte} waehlbar={demo} />
        </Gruppe>
      )}

      {material && (
        <Gruppe id="material" titel="Material-Schnellwahl" text="Was der Chefmonteur in der Materialliste antippt, statt es zu schreiben.">
          <MaterialFavoriten ohneKopf />
        </Gruppe>
      )}
    </div>
  );
}
