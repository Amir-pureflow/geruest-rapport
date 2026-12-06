/**
 * Regie-Auswertung fürs Büro: Wie viel Regie pro Baustelle und Kunde, pro Monat, in welchem Stand.
 * Liest die Sichten `regie_auswertung` und `zusatzauftrag_ohne_regie_gruende` (Migration 0009).
 * Beträge in Rappen, Ausgabe nur über formatChf. Keine Urteile — Zahlen und Stände (CLAUDE.md #1).
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Shell } from '../ui/Shell';
import { supabase } from '../lib/supabase';
import { alleOderFehler } from '../lib/abfrage';
import { formatChf } from '../lib/tarif';
import { aktuellesLand, b } from '../lib/land';
import { Banknote, CircleCheck, Download, PencilLine, Send } from 'lucide-react';
import { MONATE } from '../ui/Karten';
import { Kennzahl, LEISTE_KZ, type KennzahlDaten, type KennzahlTon } from '../ui/Kennzahl';
import { geldTeileJetzt } from '../lib/land';
import { auswertungsMonat, fristVerstrichen, type RapportStand } from '../lib/regie_liste';
import { iso } from '../lib/datum';
import { Segment } from '../ui/Segment';
import { SEHR_BREIT, XL, useBreite } from '../lib/breite';

interface Zeile {
  monat: string; // JJJJ-MM-TT (Monatsanfang)
  baustelle_id: string;
  konto_nr: string;
  baustelle_bezeichnung: string | null;
  kunde_id: string | null;
  kunde_name: string | null;
  status: string;
  anzahl: number;
  summe_rappen: number;
}
interface Grund { monat: string; erledigt_grund: string; anzahl: number }

const GRUND_TEXT: Record<string, string> = { abgesagt: 'vom Kunden abgesagt', pauschale: 'in der Pauschale', kulanz: 'Kulanz', doppelt: 'doppelt erfasst' };
const BEIM_KUNDEN = new Set(['versendet', 'rueckfrage', 'frist_abgelaufen']);
/** Geschütztes Leerzeichen */
const NBSP = String.fromCharCode(0xa0);

function monatsAnfang(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
function monatsName(iso: string): string {
  const [j, m] = iso.split('-').map(Number);
  return `${MONATE[m - 1]} ${j}`;
}

export function Auswertung() {
  const heute = new Date();
  const monate = useMemo(() => Array.from({ length: 6 }, (_, i) => monatsAnfang(new Date(heute.getFullYear(), heute.getMonth() - i, 1))), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [monat, setMonat] = useState(monate[0]);
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const [gruende, setGruende] = useState<Grund[]>([]);
  /** Rapporte beim Kunden (Stand, Frist, Daten) — für «Frist!» nach derselben Regel wie die Regierapporte (Datum oder Status) */
  const [beimKunden, setBeimKunden] = useState<RapportStand[] | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [fehler, setFehler] = useState('');
  /** Ab lg «Pro Baustelle» als Tabelle mit den Spalten der CSV (T-30, Konzept A) — Handy und iPad wie bisher */
  // Tabelle «Pro Baustelle» erst ab 1280 px, darunter die Liste (E-37); ab 1400 px Kunde als eigene Spalte
  const xl = useBreite(XL);
  const breit = useBreite(SEHR_BREIT);

  useEffect(() => {
    if (!supabase) return;
    const c = supabase;
    setLaedt(true);
    void (async () => {
      // Sechs Monate × Baustellen × Stand werden bei einer Regie-Firma schnell mehr als 1000 Zeilen — seitenweise, in fester
      // Reihenfolge (eine Zeile je Monat, Baustelle und Stand)
      const [a, g, k] = await Promise.all([
        alleOderFehler<Zeile>((von, bis) => c.from('regie_auswertung').select('*').in('monat', monate).order('monat').order('baustelle_id').order('status').range(von, bis)),
        c.from('zusatzauftrag_ohne_regie_gruende').select('*').in('monat', monate),
        alleOderFehler<RapportStand>((von, bis) => c.from('regierapport').select('status,frist_bis,erstellt_am,versendet_am,bestaetigt_am')
          .in('status', [...BEIM_KUNDEN]).order('id').range(von, bis)),
      ]);
      // Fehlt die Liste (Netz), zählt nur der Status — wie bisher
      setBeimKunden(k.error ? null : k.data ?? []);
      if (a.error) {
        setFehler(/does not exist|schema cache/i.test(a.error.message) ? 'Die Auswertung braucht Migration 0009 — bitte im Supabase-SQL-Editor ausführen.' : a.error.message);
      } else {
        setFehler('');
        setZeilen(a.data ?? []);
      }
      setGruende((g.data ?? []) as Grund[]);
      setLaedt(false);
    })();
  }, [monate]);

  // Pro Baustelle: Entwurf / beim Kunden / bestätigt / total
  const proBaustelle = useMemo(() => {
    const m = new Map<string, { konto_nr: string; bezeichnung: string; kunde: string; entwurf: number; kunde_r: number; bestaetigt: number; anzahl: number }>();
    for (const z of zeilen.filter((x) => x.monat === monat)) {
      const e = m.get(z.baustelle_id) ?? { konto_nr: z.konto_nr, bezeichnung: z.baustelle_bezeichnung ?? '', kunde: z.kunde_name ?? '—', entwurf: 0, kunde_r: 0, bestaetigt: 0, anzahl: 0 };
      if (z.status === 'entwurf') e.entwurf += z.summe_rappen;
      else if (BEIM_KUNDEN.has(z.status)) e.kunde_r += z.summe_rappen;
      else if (z.status === 'bestaetigt') e.bestaetigt += z.summe_rappen;
      e.anzahl += z.anzahl;
      m.set(z.baustelle_id, e);
    }
    return [...m.values()].sort((a, b) => b.entwurf + b.kunde_r + b.bestaetigt - (a.entwurf + a.kunde_r + a.bestaetigt));
  }, [zeilen, monat]);

  const summe = (f: (z: (typeof proBaustelle)[number]) => number) => proBaustelle.reduce((s, z) => s + f(z), 0);
  const total = summe((z) => z.entwurf + z.kunde_r + z.bestaetigt);
  const monatVorher = monate[monate.indexOf(monat) + 1];
  const totalVorher = zeilen.filter((z) => z.monat === monatVorher).reduce((s, z) => s + z.summe_rappen, 0);
  /** Rapporte dieses Monats mit verstrichener Frist — nur dann die rote Pille «Frist!» (Farblogik: Rot nur dafür) */
  // Dieselbe Regel wie in den Regierapporte (fristVerstrichen): Status oder Frist-Datum vor heute, nicht nur der Status,
  // den der nächtliche Lauf setzt. Monat wie die Sicht regie_auswertung (Versand, sonst Erstellung).
  const heuteIso = iso(new Date());
  const fristAbgelaufen = beimKunden
    ? beimKunden.filter((r) => auswertungsMonat(r) === monat && fristVerstrichen(r, heuteIso)).length
    : zeilen.filter((z) => z.monat === monat && z.status === 'frist_abgelaufen').reduce((s, z) => s + z.anzahl, 0);
  /** Eine Kennzahl-Karte: «Fr.» klein davor, Rappen klein danach; unten der Weg zu den Regierapporten */
  function karte(titel: string, rappen: number, ton: KennzahlTon, pille: [string, KennzahlTon] | null, kontext: string,
    zusatz: KennzahlDaten['zusatz'] = null): KennzahlDaten {
    return {
      titel, wert: geldTeileJetzt(rappen), kontext, zusatz, ton,
      pille: pille?.[0] ?? null, pilleTon: pille?.[1] ?? null, aktion: 'Regierapporte', aktionFarbe: 'grau', zustand: 'ok',
    };
  }

  // Pro Kunde (für den Geschäftsführer: wer bestellt Regie, wer bestätigt)
  const proKunde = useMemo(() => {
    const m = new Map<string, { kunde: string; total: number; bestaetigt: number; anzahl: number }>();
    for (const z of zeilen.filter((x) => x.monat === monat)) {
      const k = z.kunde_name ?? '— ohne Kunde —';
      const e = m.get(k) ?? { kunde: k, total: 0, bestaetigt: 0, anzahl: 0 };
      e.total += z.summe_rappen;
      if (z.status === 'bestaetigt') e.bestaetigt += z.summe_rappen;
      e.anzahl += z.anzahl;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [zeilen, monat]);

  const gruendeMonat = gruende.filter((g) => g.monat === monat);

  function csv() {
    // Land der Firma (T-54): Währung im Kopf (CHF/EUR), bei DE Dezimalkomma — sonst liest ein deutsches Excel 1234.5 falsch
    const w = b().waehrungCode;
    const zahl = (rappen: number) => (aktuellesLand() === 'DE' ? (rappen / 100).toFixed(2).replace('.', ',') : rappen / 100);
    const kopf = ['Konto-Nr', 'Baustelle', 'Kunde', 'Rapporte', `Entwurf ${w}`, `Beim Kunden ${w}`, `Bestätigt ${w}`, `Total ${w}`];
    const zeilenCsv = proBaustelle.map((z) => [z.konto_nr, z.bezeichnung, z.kunde, z.anzahl, zahl(z.entwurf), zahl(z.kunde_r), zahl(z.bestaetigt), zahl(z.entwurf + z.kunde_r + z.bestaetigt)]);
    const text = [kopf, ...zeilenCsv].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${aktuellesLand() === 'DE' ? 'stundenlohn' : 'regie'}-${monat.slice(0, 7)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Shell zurueck breitAmPc>
      <div className="space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="lbl mb-0.5">Regie</p>
            <h1 className="font-display text-2xl font-semibold">Auswertung</h1>
          </div>
          {proBaustelle.length > 0 && <button type="button" className="btn-ghost" onClick={csv}><Download size={15} aria-hidden="true" />CSV herunterladen</button>}
        </header>

        <Segment label="Monat" wert={monat} aendern={setMonat} optionen={monate.map((m) => ({ wert: m, text: monatsName(m) }))} />

        {fehler && <p className="rounded-[12px] border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep">{fehler}</p>}
        {laedt && !fehler && <p className="card text-sm text-ink3">Lädt …</p>}

        {!laedt && !fehler && (
          <>
            {/* Kennzahl-Karten wie im Leitstand (T-35, Konzept A der Tabellen-Runde) — Werte wie bisher die Kacheln. Unter
                1280 px zwei je Reihe (T-30: vier waren dort zu schmal), ohne Pille; das Quadrat trägt die Farbe. */}
            <div className={LEISTE_KZ + ' grid-cols-2 xl:grid-cols-4'}>
              <Kennzahl symbol={Banknote} zu="/regie" karte={karte('Regie total', total, 'blau', null, `im ${monatsName(monat)}`,
                // geschützte Leerzeichen: «Vormonat Fr. 2'613.65» bricht als Ganzes um, nicht zwischen «Fr.» und Betrag
                monatVorher ? { text: `Vormonat ${formatChf(totalVorher)}`.replace(/ /g, NBSP), leise: true } : null)} />
              <Kennzahl symbol={PencilLine} zu="/regie?stand=entwurf" karte={karte('Entwurf', summe((z) => z.entwurf), 'bernstein',
                summe((z) => z.entwurf) > 0 ? ['offen', 'bernstein'] : null, 'noch nicht verschickt')} />
              <Kennzahl symbol={Send} zu="/regie?stand=kunde" karte={karte('Beim Kunden', summe((z) => z.kunde_r), 'blau',
                fristAbgelaufen > 0 ? ['Frist!', 'rot'] : null, 'verschickt, wartet auf Bestätigung')} />
              <Kennzahl symbol={CircleCheck} zu="/regie?stand=bestaetigt" karte={karte('Bestätigt', summe((z) => z.bestaetigt), 'gruen',
                summe((z) => z.bestaetigt) > 0 ? ['bereit', 'gruen'] : null, 'vom Kunden bestätigt')} />
            </div>

            {/* Ab 1760 px (T-49, volle Breite): «Pro Kunde» und «ohne Regie» rechts neben der Tabelle statt darunter —
                die Tabelle behält etwa die Breite, die sie bei 1440 px hat, rechts ist sonst nur leere Fläche. */}
            <div className="space-y-5 3xl:grid 3xl:grid-cols-[minmax(0,1fr)_440px] 3xl:items-start 3xl:gap-5 3xl:space-y-0">
            <section className="card p-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
                <p className="lbl mb-0">Pro Baustelle · {proBaustelle.length}</p>
                {/* Legende wie Konzept A: kleine runde Punkte */}
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink3">
                  <span className="inline-flex items-center gap-[5px]"><span className="inline-block h-1.5 w-1.5 rounded-full bg-amber" aria-hidden="true" />Entwurf</span>
                  <span className="inline-flex items-center gap-[5px]"><span className="inline-block h-1.5 w-1.5 rounded-full bg-steel" aria-hidden="true" />beim Kunden</span>
                  <span className="inline-flex items-center gap-[5px]"><span className="inline-block h-1.5 w-1.5 rounded-full bg-good" aria-hidden="true" />bestätigt</span>
                </p>
              </div>
              {proBaustelle.length === 0 ? (
                <p className="px-4 pb-4 pt-2 text-sm text-ink3">Keine Regierapporte in diesem Monat.</p>
              ) : xl ? (
                <BaustellenTabelle zeilen={proBaustelle} breit={breit} />
              ) : (
                <div className="mt-3 divide-y divide-[#f1efea]">
                  {proBaustelle.map((z) => {
                    const t = z.entwurf + z.kunde_r + z.bestaetigt;
                    const teile = [
                      { wert: z.bestaetigt, farbe: 'bg-good', text: 'text-good-deep', label: 'bestätigt' },
                      { wert: z.kunde_r, farbe: 'bg-steel', text: 'text-steel', label: 'beim Kunden' },
                      { wert: z.entwurf, farbe: 'bg-amber', text: 'text-amber-deep', label: 'Entwurf' },
                    ].filter((x) => x.wert > 0);
                    return (
                      <div key={z.konto_nr} className="grid gap-x-4 gap-y-1.5 px-4 py-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] sm:items-center lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto]">
                        <div className="min-w-0">
                          {/* Am PC unter 1280 px (hier steht die Liste statt der Tabelle) bricht der Name um statt gekürzt zu werden (E-37) */}
                          <p className="truncate text-sm font-medium lg:whitespace-normal"><span className="knr">{z.konto_nr}</span> <span translate="no" className="ml-1">{z.bezeichnung}</span></p>
                          <p className="truncate text-xs text-ink3"><span translate="no">{z.kunde}</span> · {z.anzahl} {z.anzahl === 1 ? 'Rapport' : 'Rapporte'}</p>
                        </div>
                        <div className="min-w-0">
                          {/* Ein Balken je Baustelle: wie viel davon schon bestätigt, beim Kunden oder noch Entwurf ist */}
                          <Balken teile={teile} total={t} breit />
                          <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
                            {teile.length === 1
                              ? <span className={teile[0].text}>alles {teile[0].label}</span>
                              : teile.map((x) => <span key={x.label} className={x.text + ' whitespace-nowrap'}><span className="font-mono tabular-nums">{formatChf(x.wert)}</span> {x.label}</span>)}
                          </p>
                        </div>
                        <p className="text-right font-mono text-sm font-semibold tabular-nums">{formatChf(t)}</p>
                      </div>
                    );
                  })}
                  <div className="flex items-baseline justify-between gap-3 border-t border-line-strong px-4 py-3.5 text-sm font-semibold">
                    <span>Total · {summe((z) => z.anzahl)} Rapporte</span>
                    <span className="font-mono tabular-nums">{formatChf(total)}</span>
                  </div>
                </div>
              )}
            </section>

            {/* Nebeneinander erst ab 1280 px — bei 1024 wurden die Kundennamen sonst gekürzt */}
            <div className="grid gap-4 xl:grid-cols-2 3xl:grid-cols-1">
              <section className="card">
                <p className="lbl">Pro Kunde</p>
                {proKunde.length === 0 ? <p className="text-sm text-ink3">—</p> : (
                  <div className="divide-y divide-line">
                    {proKunde.map((k) => (
                      <div key={k.kunde} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
                        <span className="min-w-0 truncate"><span translate="no">{k.kunde}</span> <span className="text-xs text-ink3">· {k.anzahl} {k.anzahl === 1 ? 'Rapport' : 'Rapporte'}</span></span>
                        <span className="shrink-0 font-mono tabular-nums">{formatChf(k.total)}{k.bestaetigt > 0 && <span className="ml-2 text-xs text-good-deep">{Math.round((k.bestaetigt / k.total) * 100)} % bestätigt</span>}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <section className="card">
                <p className="lbl">Bestellt, aber ohne Regie erledigt</p>
                {gruendeMonat.length === 0 ? <p className="text-sm text-ink3">Keine in diesem Monat.</p> : (
                  <div className="divide-y divide-line">
                    {gruendeMonat.map((g) => (
                      <div key={g.erledigt_grund} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
                        <span>{GRUND_TEXT[g.erledigt_grund] ?? g.erledigt_grund}</span>
                        <span className="font-mono tabular-nums">{g.anzahl}</span>
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-2 text-[11px] text-ink3">Aus der Seite <Link to="/zusatzauftrag" className="link">Zusatzauftrag</Link>, Knopf «erledigt ohne Regie».</p>
              </section>
            </div>
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}

type ProBaustelle = { konto_nr: string; bezeichnung: string; kunde: string; entwurf: number; kunde_r: number; bestaetigt: number; anzahl: number };

/**
 * «Pro Baustelle» am PC ab 1280 px (T-30): dieselben Spalten wie die CSV — Konto-Nr. und Baustelle, Kunde, Rapporte,
 * Entwurf, Beim Kunden, Bestätigt, Total — mit Totalzeile. Darunter (iPad quer, 1024) bleibt die Liste, weil die Tabelle
 * dort die Namen kürzen müsste (Skeptiker E-37). Unter 1400 px steht der Kunde unter der Baustelle, ab 1400 px dort der
 * Stand-Balken. Beträge brechen nie um (E-36): Spalten für «Fr. 99'999.95» bemessen.
 * Stil seit T-35 (Konzept A der Tabellen-Runde): Kopf ohne Fläche und normal geschrieben, beim Kunden blau, bestätigt grün,
 * Total-Zeile weiss mit kräftigerer Linie, feiner Balken in Teilen.
 */
function BaustellenTabelle({ zeilen, breit }: { zeilen: ProBaustelle[]; breit: boolean }) {
  const px = 'px-3 first:pl-4 last:pr-4';
  // Konzept A (T-35): Köpfe normal geschrieben, grau, ohne Fläche
  const TH = px + ' py-[11px] text-left text-[12px] font-medium text-ink3';
  const TD = px + ' py-3 align-middle';
  // 13 px Mono: «Fr. 99'999.95» = 110 px Text + 24 px Polster (die letzte Spalte 28 px)
  const GELD = TD + ' whitespace-nowrap text-right font-mono text-[13px] tabular-nums';
  const geld = (r: number, farbe: string) => r > 0 ? <span className={farbe}>{formatChf(r)}</span> : <span className="text-[#bdb8af]">—</span>;
  const summe = (f: (z: ProBaustelle) => number) => zeilen.reduce((s, z) => s + f(z), 0);
  return (
    <table className="mt-3 w-full table-fixed border-collapse text-[14px]">
      <thead>
        <tr className="border-b border-line">
          <th scope="col" className={TH}>Baustelle</th>
          {breit && <th scope="col" className={TH + ' w-[17%]'}>Kunde</th>}
          <th scope="col" className={TH + ' w-[84px] text-right'}>Rapporte</th>
          <th scope="col" className={TH + ' w-[136px] text-right'}>Entwurf</th>
          <th scope="col" className={TH + ' w-[136px] whitespace-nowrap text-right'}>Beim Kunden</th>
          <th scope="col" className={TH + ' w-[136px] text-right'}>Bestätigt</th>
          <th scope="col" className={TH + ' w-[140px] text-right'}>Total</th>
        </tr>
      </thead>
      <tbody>
        {zeilen.map((z) => {
          const t = z.entwurf + z.kunde_r + z.bestaetigt;
          const teile = [
            { wert: z.bestaetigt, farbe: 'bg-good', label: 'bestätigt' },
            { wert: z.kunde_r, farbe: 'bg-steel', label: 'beim Kunden' },
            { wert: z.entwurf, farbe: 'bg-amber', label: 'Entwurf' },
          ].filter((x) => x.wert > 0);
          return (
            <tr key={z.konto_nr} className="border-b border-[#f1efea] last:border-0">
              <td className={TD}>
                {/* Konto-Nr. unter dem Namen: so bleibt der ganze Platz für die Bezeichnung (E-34) */}
                <span translate="no" className="block truncate font-semibold" title={z.bezeichnung}>{z.bezeichnung}</span>
                <span className="mt-0.5 flex min-w-0 items-center gap-3 text-[12.5px] text-ink3">
                  <span className="min-w-0 truncate"><span className="knr">{z.konto_nr}</span>{breit ? '' : <> · <span translate="no">{z.kunde}</span></>}</span>
                  {breit && (
                    <Balken teile={teile} total={t} />
                  )}
                </span>
              </td>
              {breit && <td translate="no" className={TD + ' truncate text-ink2'} title={z.kunde}>{z.kunde}</td>}
              <td className={TD + ' text-right font-mono tabular-nums text-ink2'}>{z.anzahl}</td>
              <td className={GELD}>{geld(z.entwurf, 'text-amber-deep')}</td>
              <td className={GELD}>{geld(z.kunde_r, 'text-steel')}</td>
              <td className={GELD}>{geld(z.bestaetigt, 'text-good-deep')}</td>
              <td className={GELD + ' font-semibold'}>{formatChf(t)}</td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        {/* Total-Zeile weiss, mit kräftigerer Linie darüber (Konzept A) */}
        <tr className="border-t border-line-strong font-semibold">
          <td className={TD + ' py-3.5'} colSpan={breit ? 2 : 1}>Total</td>
          <td className={TD + ' py-3.5 text-right font-mono tabular-nums'}>{summe((z) => z.anzahl)}</td>
          <td className={GELD + ' py-3.5'}>{formatChf(summe((z) => z.entwurf))}</td>
          <td className={GELD + ' py-3.5'}>{formatChf(summe((z) => z.kunde_r))}</td>
          <td className={GELD + ' py-3.5'}>{formatChf(summe((z) => z.bestaetigt))}</td>
          <td className={GELD + ' py-3.5'}>{formatChf(summe((z) => z.entwurf + z.kunde_r + z.bestaetigt))}</td>
        </tr>
      </tfoot>
    </table>
  );
}

/**
 * Stand-Balken je Baustelle (Konzept A, T-35): fein (4 px), in Teile getrennt — bestätigt, beim Kunden, Entwurf, jeder
 * Teil mit eigenen runden Enden und 2 px Abstand. `breit` = volle Breite (Liste unter 1280 px), sonst 96 px (Tabelle).
 */
function Balken({ teile, total, breit }: { teile: { wert: number; farbe: string; label: string }[]; total: number; breit?: boolean }) {
  return (
    <span className={'flex h-1 gap-0.5 ' + (breit ? 'w-full' : 'w-24 shrink-0')} role="img" aria-label={teile.map((x) => `${formatChf(x.wert)} ${x.label}`).join(', ')}>
      {teile.map((x) => <span key={x.label} className={'min-w-1 rounded-full ' + x.farbe} style={{ width: `${(x.wert / total) * 100}%` }} />)}
    </span>
  );
}
