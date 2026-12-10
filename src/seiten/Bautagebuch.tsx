/**
 * Bautagebuch (T-69, Migration 0076, Schalter `funk_bautagebuch`) — /bautagebuch
 *
 *   ohne Baustelle   Liste der Baustellen (zuerst die mit Meldungen in den letzten 30 Tagen) mit Suche.
 *   ?baustelle=…     Leiste mit Zeitraum, «Namen ausblenden», «Fotos mitnehmen» und «PDF herunterladen»; darunter die
 *                    Vorschau wie im PDF: Kopf, Zusammenfassung, dann Tag für Tag (Wetter, Teams mit den gemeldeten
 *                    Zeiten, Notizen, Hinweise, Fotos). Am PC links die Leiste, rechts die Vorschau; am Handy untereinander.
 *
 * Nur das Büro (Bauführer, Sekretariat) — die Datenbank prüft es nochmals (`bautagebuch_daten`). Nirgends ein Betrag.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Camera, Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Download, FileText,
  Mic, NotebookText, Package, PhoneCall, Search, Sun, UserX, CalendarX, type LucideIcon,
} from 'lucide-react';
import { Shell } from '../ui/Shell';
import { Daten } from '../ui/Daten';
import { KARTE } from '../ui/leitstil';
import { BautagebuchOptionen, usePdfErstellen } from '../ui/BautagebuchWahl';
import { supabase } from '../lib/supabase';
import { alle } from '../lib/abfrage';
import { baustellenSuchen } from '../lib/suche';
import { addTage, iso } from '../lib/datum';
import { h as stundenText, zeitraumText, wetterHinweis, type Bautagebuch as Tagebuch, type Hinweis, type Tag, type TeamTag } from '../lib/bautagebuch';
import type { WetterArt } from '../lib/wetter';
import { BautagebuchFehler, bautagebuchErstellen, fotoLinks, wahlAdresse, wahlAusAdresse, type Wahl } from '../lib/bautagebuch_laden';

interface BaustelleZeile { id: string; konto_nr: string; bezeichnung: string | null; ort: string | null; status: string }

const WETTER: Record<WetterArt, LucideIcon> = {
  sonnig: Sun, teils: CloudSun, bewoelkt: Cloud, nebel: CloudFog, regen: CloudRain, schneeregen: CloudSnow, schnee: CloudSnow, gewitter: CloudLightning,
};
const HINWEIS_ICON: Record<Hinweis['art'], LucideIcon> = {
  einsatz: NotebookText, material: Package, auftrag: PhoneCall, nachtrag: FileText, regie: FileText, ausfall: UserX, plan: CalendarX,
};
const TON: Record<NonNullable<Hinweis['ton']>, string> = { gut: 'text-good', warn: 'text-amber-deep', neutral: 'text-ink3' };

export function Bautagebuch() {
  const [p, setP] = useSearchParams();
  const baustelleId = p.get('baustelle');
  return (
    <Shell breitAmPc krume={baustelleId ? 'Vorschau' : undefined}>
      {baustelleId ? <Vorschau baustelleId={baustelleId} wahl={wahlAusAdresse(p)} setzen={(w) => setP(new URLSearchParams(wahlAdresse(baustelleId, w).split('?')[1]), { replace: true })} /> : <BaustellenWahl />}
    </Shell>
  );
}

// ── Baustelle wählen ─────────────────────────────────────────────────────────────────────────────────────────────

function BaustellenWahl() {
  const [liste, setListe] = useState<BaustelleZeile[]>([]);
  const [aktiv, setAktiv] = useState<Set<string>>(new Set());
  const [suche, setSuche] = useState('');
  const [fehler, setFehler] = useState('');
  useEffect(() => {
    if (!supabase) return;
    const c = supabase;
    const seit = iso(addTage(new Date(), -30));
    void Promise.all([
      alle<BaustelleZeile>((von, bis) => c.from('baustelle').select('id,konto_nr,bezeichnung,ort,status').order('bezeichnung').order('id').range(von, bis)),
      c.from('tagesmeldung').select('baustelle_id').gte('datum', seit).is('ersetzt_am', null).limit(2000),
    ]).then(([b, m]) => {
      setListe(b);
      setAktiv(new Set(((m.data ?? []) as { baustelle_id: string }[]).map((x) => x.baustelle_id)));
    }).catch((e: unknown) => setFehler('Baustellen konnten nicht geladen werden: ' + (e instanceof Error ? e.message : String(e))));
  }, []);
  const sichtbar = useMemo(() => {
    const q = suche.trim();
    if (q) return baustellenSuchen(liste, q, 40);
    return [...liste].filter((b) => aktiv.has(b.id) || b.status === 'aktiv').sort((a, b) => Number(aktiv.has(b.id)) - Number(aktiv.has(a.id))).slice(0, 40);
  }, [liste, suche, aktiv]);

  return (
    <div className="space-y-5">
      <Kopf />
      <div className={KARTE + ' p-4 sm:p-5'}>
        <label className="relative block lg:max-w-md">
          <span className="sr-only">Baustelle suchen</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink3" aria-hidden="true" />
          <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Baustelle oder Konto-Nr. suchen" className="field w-full pl-9" autoFocus />
        </label>
        {fehler && <p className="mt-3 text-sm text-accent-deep" role="alert">{fehler}</p>}
        <ul className="mt-3 grid gap-x-6 lg:grid-cols-2 3xl:grid-cols-3">
          {sichtbar.map((b) => (
            <li key={b.id} className="border-b border-line">
              <Link to={wahlAdresse(b.id, wahlAusAdresse(new URLSearchParams()))} className="flex items-center gap-3 rounded-mittel px-2 py-3 hover:bg-surface-2">
                <span className="rounded-md bg-surface-2 px-2 py-0.5 font-mono text-xs text-ink2">{b.konto_nr}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink"><Daten>{b.bezeichnung ?? `Konto ${b.konto_nr}`}</Daten></span>
                {aktiv.has(b.id) && <span className="shrink-0 rounded-full bg-good-soft px-2 py-0.5 text-[11px] font-semibold text-good-deep">gemeldet in den letzten 30 Tagen</span>}
                <span className="text-ink3" aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
          {sichtbar.length === 0 && !fehler && <li className="col-span-full px-2 py-6 text-center text-sm text-ink3">{suche ? 'Keine Baustelle gefunden.' : 'Noch keine Baustellen.'}</li>}
        </ul>
      </div>
    </div>
  );
}

function Kopf({ children }: { children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] lg:text-[26px] lg:font-bold">Bautagebuch</h1>
        <p className="mt-1 text-sm text-ink2">Je Arbeitstag Wetter, Teams, gemeldete Zeiten, Notizen und Fotos — als PDF für Bauherr und GU. Ohne Beträge.</p>
      </div>
      {children}
    </div>
  );
}

// ── Vorschau ─────────────────────────────────────────────────────────────────────────────────────────────────────

function Vorschau({ baustelleId, wahl, setzen }: { baustelleId: string; wahl: Wahl; setzen: (w: Wahl) => void }) {
  const [bt, setBt] = useState<Tagebuch | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laedt, setLaedt] = useState(true);
  const [links, setLinks] = useState<Record<string, string>>({});
  const pdf = usePdfErstellen();
  const schluessel = JSON.stringify(wahl);

  useEffect(() => {
    let weg = false;
    setLaedt(true); setFehler(null);
    bautagebuchErstellen(baustelleId, wahl).then(({ bt: neu }) => {
      if (weg) return;
      setBt(neu);
      const pfade = neu.tage.flatMap((t) => t.fotos.map((f) => f.pfad));
      if (pfade.length) void fotoLinks(pfade).then((l) => { if (!weg) setLinks(l); });
    }).catch((e: unknown) => {
      if (!weg) setFehler(e instanceof BautagebuchFehler ? e.message : `Das Bautagebuch konnte nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`);
    }).finally(() => { if (!weg) setLaedt(false); });
    return () => { weg = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baustelleId, schluessel]);

  const leiste = (
    <div className={KARTE + ' space-y-5 p-4 sm:p-5'}>
      <BautagebuchOptionen wahl={wahl} aendern={setzen} kompakt />
      <div className="border-t border-line pt-4">
        <button type="button" onClick={() => void pdf.erstellen(baustelleId, wahl)} disabled={pdf.laeuft !== null || !bt}
          className="cta cta-accent inline-flex w-full items-center justify-center gap-2">
          <Download size={17} aria-hidden="true" /> {pdf.laeuft ?? 'PDF herunterladen'}
        </button>
        {pdf.fehler && <p className="mt-3 rounded-mittel bg-accent-soft px-3 py-2 text-sm text-accent-deep" role="alert">{pdf.fehler}</p>}
        {pdf.mitteilung && <p className="mt-3 rounded-mittel bg-amber-soft px-3 py-2 text-sm text-amber-deep" role="status">{pdf.mitteilung}</p>}
        <p className="mt-3 text-xs leading-snug text-ink3">Zeiten wie von den Teams gemeldet.{bt ? ' ' + (bt.wetterHerkunft === 'demo' ? 'Wetter: Beispielwetter (Demo).' : bt.wetterHerkunft === 'keins' ? '' : 'Wetter: Quelle MeteoSchweiz.') : ''}</p>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <Kopf>
        <Link to="/bautagebuch" className="btn-ghost inline-flex items-center gap-2"><ArrowLeft size={16} aria-hidden="true" /> Andere Baustelle</Link>
      </Kopf>
      <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        <div className="lg:sticky lg:top-6">{leiste}</div>
        <div className="min-w-0">
          {fehler && <p className="rounded-mittel border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent-deep" role="alert">{fehler}</p>}
          {!fehler && !bt && laedt && <div className={KARTE + ' p-8 text-center text-sm text-ink3'}>Bautagebuch wird zusammengestellt …</div>}
          {bt && !fehler && <Blatt bt={bt} links={links} laedt={laedt} />}
        </div>
      </div>
    </div>
  );
}

function Blatt({ bt, links, laedt }: { bt: Tagebuch; links: Record<string, string>; laedt: boolean }) {
  const z = bt.zusammenfassung;
  const land = bt.land;
  const kacheln: { zahl: string; text: string; ton?: string; unter?: ReactNode }[] = [
    { zahl: String(z.arbeitstage), text: z.arbeitstage === 1 ? 'Arbeitstag mit Meldung' : 'Arbeitstage mit Meldung' },
    { zahl: stundenText(z.personenMin, land).replace(' h', ''), text: 'Personenstunden (gemeldet)' },
    { zahl: String(z.personen), text: z.personen === 1 ? 'Person' : 'Personen' },
    { zahl: String(z.teams.length), text: z.teams.length === 1 ? 'Team' : 'Teams', unter: <Daten>{z.teams.join(', ')}</Daten> },
    { zahl: String(z.tageRegen), text: 'Tage mit Regen', ton: z.tageRegen ? 'text-steel' : undefined },
    { zahl: String(z.tageSturm), text: 'Tage mit Sturm', ton: z.tageSturm ? 'text-accent-deep' : undefined },
    { zahl: String(z.tageFrost + z.tageSchnee), text: z.tageSchnee ? 'Tage mit Frost/Schnee' : 'Tage mit Frost', ton: z.tageFrost + z.tageSchnee ? 'text-steel' : undefined },
    { zahl: String(z.fotos), text: 'Fotos' },
    ...(bt.regie ? [{ zahl: String(z.nachtraege + z.zusatzauftraege), text: 'Nachträge / Zusatzaufträge' }, { zahl: String(z.regierapporte), text: 'Regierapporte' }] : []),
    ...(z.tageOhneMeldungGeplant ? [{ zahl: String(z.tageOhneMeldungGeplant), text: z.tageOhneMeldungGeplant === 1 ? 'Tag ohne Meldung' : 'Tage ohne Meldung', ton: 'text-amber-deep', unter: 'Team eingeplant, nichts gemeldet' }] : []),
  ];
  return (
    <article className={KARTE + ' overflow-hidden transition-opacity ' + (laedt ? 'opacity-60' : '')} aria-busy={laedt}>
      <header className="border-b border-line px-5 pb-5 pt-6 sm:px-8 sm:pt-8">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-accent">Bautagebuch</p>
        <h2 className="mt-1.5 font-display text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[28px]"><Daten>{bt.baustelle.name}</Daten></h2>
        <p className="mt-1 text-[15px] text-ink2">{zeitraumText({ von: bt.zeitraum.von, bis: bt.zeitraumBisAnzeige })}{bt.zeitraumBisAnzeige < bt.zeitraum.bis ? ' (bis heute)' : ''}</p>
        <dl className="mt-5 grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
          <Angabe titel="Baustelle"><Daten>{bt.baustelle.name}</Daten>{bt.baustelle.adresse && <span className="block text-ink2"><Daten>{bt.baustelle.adresse}</Daten></span>}<span className="block text-ink3">Konto {bt.baustelle.kontoNr}</span></Angabe>
          <Angabe titel="Auftraggeber">{bt.kunde ? <><Daten>{bt.kunde.name}</Daten>{bt.kunde.adresse && <span className="block whitespace-pre-line text-ink2"><Daten>{bt.kunde.adresse}</Daten></span>}{bt.kunde.ansprechperson && <span className="block text-ink3">z. H. <Daten>{bt.kunde.ansprechperson}</Daten></span>}</> : <span className="text-ink3">—</span>}</Angabe>
        </dl>
      </header>

      <section className="border-b border-line px-5 py-5 sm:px-8" aria-label="Zusammenfassung">
        <h3 className="text-[15px] font-semibold text-ink">Zusammenfassung</h3>
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
          {kacheln.map((k) => (
            <div key={k.text} className="rounded-[12px] bg-surface-2/70 px-3.5 py-3">
              <p className={'font-display text-[22px] font-bold leading-none tabular-nums ' + (k.ton ?? 'text-ink')}>{k.zahl}</p>
              <p className="mt-1.5 text-[12px] leading-tight text-ink2">{k.text}</p>
              {k.unter && <p className="mt-0.5 text-[11px] leading-snug text-ink3">{k.unter}</p>}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs leading-snug text-ink3">
          Zeiten und Stunden stehen so, wie die Teams sie gemeldet haben. {wetterHinweis(bt.wetterHerkunft, bt.land)}
          {bt.namenAusblenden && ' Namen ausgeblendet: statt Personen stehen Teams und die Anzahl; Namen von Mitarbeitenden und Kundenkontakten sind ersetzt.'}
        </p>
      </section>

      <section className="px-3 py-4 sm:px-6 sm:py-6" aria-label="Tag für Tag">
        <h3 className="mb-3 px-2 text-[15px] font-semibold text-ink">Tag für Tag</h3>
        {bt.eintraege.length === 0 && <p className="px-2 py-6 text-center text-sm text-ink3">In diesem Zeitraum gibt es noch keine Tage.</p>}
        <ol className="space-y-3">
          {bt.eintraege.map((e) => e.art === 'leer'
            ? <li key={e.block.von} className="px-3 py-1.5 text-[12.5px] text-ink3">{e.block.text} · {e.block.grund} · keine Meldung</li>
            : <li key={e.tag.datum}><TagKarte t={e.tag} links={links} land={land} /></li>)}
        </ol>
      </section>
    </article>
  );
}

function Angabe({ titel, children }: { titel: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink3">{titel}</dt>
      <dd className="mt-1 leading-snug text-ink">{children}</dd>
    </div>
  );
}

function WetterTeil({ t, klein = false }: { t: Tag; klein?: boolean }) {
  if (!t.wetter) return <span className="text-xs text-ink3">kein Wetter gespeichert</span>;
  const Icon = WETTER[t.wetter.art];
  return (
    <span className={'inline-flex min-w-0 items-center gap-1.5 ' + (klein ? 'text-xs' : 'text-[13px]') + ' text-ink2'} title={t.wetter.demo ? 'Beispielwetter (Demo)' : 'Quelle: MeteoSchweiz'}>
      <Icon size={klein ? 14 : 16} className={t.wetter.stark ? 'shrink-0 text-amber-deep' : 'shrink-0 text-ink3'} aria-hidden="true" />
      <span className="min-w-0 sm:truncate">{t.wetter.text}{t.wetter.gebiet ? ' (Region)' : ''}</span>
    </span>
  );
}

function TagKarte({ t, links, land }: { t: Tag; links: Record<string, string>; land: Tagebuch['land'] }) {
  const voll = t.teams.length > 0 || t.fotos.length > 0 || t.hinweise.some((x) => x.art !== 'plan');
  const kopfTon = t.wetterTag ? 'bg-amber-soft' : voll ? 'bg-surface-2' : 'bg-surface-2/50';
  const warn = t.wetter?.warnungen ?? [];
  if (!voll) {
    return (
      <div className={'relative flex flex-wrap items-center justify-between gap-x-4 gap-y-1 overflow-hidden rounded-[12px] px-4 py-2.5 ' + kopfTon}>
        {t.wetterTag && <span className="absolute inset-y-0 left-0 w-[3px] bg-amber" aria-hidden="true" />}
        <span className="min-w-0 text-sm">
          <b className="font-semibold text-ink">{t.wochentag}, {t.datumText}</b>
          <span className={'ml-2 ' + (t.geplantOhneMeldung.length ? 'text-amber-deep' : 'text-ink3')}>
            {t.ausstehend.length ? <>Meldung von heute folgt · <Daten>{t.ausstehend.join(', ')}</Daten> eingeplant</>
              : <>{t.feiertag ? `${t.feiertag} · ` : ''}keine Meldung{t.geplantOhneMeldung.length ? <> · <Daten>{t.geplantOhneMeldung.join(', ')}</Daten> eingeplant</> : null}</>}
          </span>
          {t.wetterTag && warn.length > 0 && <span className="block text-xs font-semibold text-amber-deep">{warn.map((w) => w.text).join(' · ')}</span>}
        </span>
        <WetterTeil t={t} klein />
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-[14px] border border-line">
      <div className={'relative flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 ' + kopfTon}>
        {t.wetterTag && <span className="absolute inset-y-0 left-0 w-[3px] bg-amber" aria-hidden="true" />}
        <p className="text-[15px] font-semibold text-ink">{t.wochentag}, {t.datumText}{t.feiertag && <span className="ml-2 text-xs font-normal text-ink3">Feiertag ({t.feiertag})</span>}</p>
        <WetterTeil t={t} />
      </div>
      {warn.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-4 pt-3">
          {warn.map((w) => (
            <span key={w.art} className={'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ' + (w.stark ? 'bg-accent-soft text-accent-deep' : 'bg-amber-soft text-amber-deep')}>
              <AlertTriangle size={12} aria-hidden="true" /> {w.text}
            </span>
          ))}
        </div>
      )}
      <div className="space-y-4 px-4 py-4">
        {t.teams.map((x) => <TeamTeil key={x.teamId} x={x} land={land} />)}
        {t.hinweise.filter((x) => x.art !== 'plan' || t.teams.length > 0).length > 0 && (
          <ul className="space-y-1.5">
            {t.hinweise.filter((x) => x.art !== 'plan' || t.teams.length > 0).map((hw, i) => {
              const Icon = HINWEIS_ICON[hw.art];
              return (
                <li key={i} className="flex gap-2 text-[13px] leading-snug">
                  <Icon size={15} className={'mt-px shrink-0 ' + TON[hw.ton ?? 'neutral']} aria-hidden="true" />
                  <span className="min-w-0"><b className="font-semibold text-ink"><Daten>{hw.titel}</Daten></b> <span className="text-ink2"><Daten>{hw.text}</Daten></span></span>
                </li>
              );
            })}
          </ul>
        )}
        {t.fotos.length > 0 && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
            {t.fotos.map((f) => (
              <figure key={f.pfad} className="min-w-0">
                {links[f.pfad]
                  ? <a href={links[f.pfad]} target="_blank" rel="noreferrer"><img src={links[f.pfad]} alt={f.text} loading="lazy" className="aspect-[4/3] w-full rounded-[10px] bg-surface-2 object-cover" /></a>
                  : <div className="grid aspect-[4/3] w-full place-items-center rounded-[10px] bg-surface-2 text-ink3"><Camera size={18} aria-hidden="true" /></div>}
                <figcaption className="mt-1 truncate text-[11px] text-ink3"><Daten>{f.text}</Daten></figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TeamTeil({ x, land }: { x: TeamTag; land: Tagebuch['land'] }) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[14px] font-semibold text-ink">
          <Daten>{x.satz}</Daten>
          {x.abweichung && <span className="ml-2 rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-semibold text-amber-deep">Abweichung: {x.abweichung}</span>}
        </p>
        {x.gemeldetUm && <span className="text-xs text-ink3">gemeldet um {x.gemeldetUm} Uhr</span>}
      </div>
      {x.personen.length > 0 && (
        <>
        {/* Handy: Name und Stunden oben, Zeiten darunter — drei Spalten wären bei 390 px zu eng */}
        <ul className="mt-1.5 divide-y divide-line text-[13px] sm:hidden">
          {x.personen.map((p, i) => (
            <li key={i} className="py-1.5 pl-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-ink"><Daten>{p.name}</Daten></span>
                <span className="whitespace-nowrap font-medium tabular-nums text-ink">{stundenText(p.totalMin, land)}</span>
              </div>
              <p className="text-xs tabular-nums text-ink3">{p.zeiten ?? '—'}{p.ueberMin > 0 ? ` · davon ${stundenText(p.ueberMin, land)} über` : ''}</p>
            </li>
          ))}
        </ul>
        <table className="mt-1.5 hidden w-full text-[13px] sm:table">
          <tbody className="divide-y divide-line">
            {x.personen.map((p, i) => (
              <tr key={i}>
                <td className="py-1.5 pl-3 pr-3 text-ink"><Daten>{p.name}</Daten></td>
                <td className="py-1.5 pr-3 tabular-nums text-ink2">{p.zeiten ?? '—'}</td>
                <td className="py-1.5 pr-3 text-right text-xs text-ink3">{p.ueberMin > 0 ? `davon ${stundenText(p.ueberMin, land)} über` : ''}</td>
                <td className="py-1.5 text-right font-medium tabular-nums text-ink">{stundenText(p.totalMin, land)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </>
      )}
      {x.notiz && (
        <blockquote className="mt-2 border-l-2 border-line-strong pl-3">
          <p className="flex items-center gap-1 text-[11px] font-semibold text-ink3"><Mic size={12} aria-hidden="true" />{x.notiz.uebersetzt && x.notiz.sprache ? `Sprachnotiz · übersetzt aus ${x.notiz.sprache}` : x.notiz.sprache ? 'Sprachnotiz' : 'Notiz'}</p>
          <p className="mt-0.5 text-[13.5px] italic leading-snug text-ink"><Daten>{x.notiz.text}</Daten></p>
        </blockquote>
      )}
      {x.nurAudio && <p className="mt-1.5 flex items-center gap-1 text-xs text-ink3"><Mic size={12} aria-hidden="true" /> Sprachnotiz vorhanden (ohne Text)</p>}
    </div>
  );
}
