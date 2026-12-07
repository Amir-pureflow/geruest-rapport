/**
 * Posteingang (24.10.2026, Migration 0051): alles, was sich für diese Ansicht geändert hat. Texte aus `eintragText()`
 * (lib/posteingang.ts).
 *
 * T-23 (Konzept A «Liste und Vorschau», Amir 04.12.2026 — vorher «zu schmal, nicht clean»): Büro ab 1024 px wie ein
 * E-Mail-Programm über die volle Breite — links die Liste (400 px) mit Filter «Alle / Regie / Team / Chat / Plan» (nur
 * was es gibt), Gruppen «Heute / Früher», je Eintrag ein Zeichen in der Farbe der Art; rechts die Vorschau mit dem
 * nächsten Schritt als Knopf. Wählen markiert gelesen. Schmaler (Handy, Teamgerät): dieselbe Liste, Tippen markiert
 * gelesen und führt direkt dorthin, wo man handelt.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Segment } from '../ui/Segment';
import { useNavigate } from 'react-router-dom';
import { Calendar, Check, CheckCircle2, ClipboardPen, Clock, FileText, Inbox, MessageSquare, TriangleAlert, UserRound, X, type LucideIcon } from 'lucide-react';
import { Shell } from '../ui/Shell';
import { useAnsicht } from '../lib/ansicht';
import { iso } from '../lib/datum';
import {
  alsErledigt, alsGelesen, ART_NAME, einzeiler, eintragText, FILTER_TEXT, FILTER_VON, filterDa, istNeu, istVonHeute,
  kannErledigen, kannRueckgaengig, listenZeit, naechsterSchritt, usePosteingang, vorschau, wiederOffen, zeichenVon, zeitLang,
  type Eintrag, type PostFilter, type Zeichen,
} from '../lib/posteingang';

const ZEICHEN: Record<Zeichen, { icon: LucideIcon; ton: string }> = {
  regie: { icon: FileText, ton: 'bg-steel-soft text-steel' },
  ok: { icon: Check, ton: 'bg-good-soft text-good' },
  chat: { icon: MessageSquare, ton: 'bg-lila-soft text-lila' },
  fehlt: { icon: UserRound, ton: 'bg-amber-soft text-amber-deep' },
  abweichung: { icon: TriangleAlert, ton: 'bg-amber-soft text-amber-deep' },
  frist: { icon: Clock, ton: 'bg-accent-soft text-accent' },
  abgelehnt: { icon: X, ton: 'bg-accent-soft text-accent' },
  plan: { icon: Calendar, ton: 'bg-surface-2 text-ink2' },
  korrektur: { icon: ClipboardPen, ton: 'bg-steel-soft text-steel' },
};

function ZeichenFeld({ e }: { e: Eintrag }) {
  const z = ZEICHEN[zeichenVon(e)];
  return (
    <span className={'grid h-[34px] w-[34px] shrink-0 place-items-center rounded-mittel ' + z.ton} aria-hidden="true">
      <z.icon size={17} strokeWidth={1.8} />
    </span>
  );
}

/** Rückfrage, Frist, Abweichung, fehlt und abgelehnter Nachtrag zeigen, wenn sie erledigt sind — und alles, was jemand
 * von Hand als erledigt markiert hat (T-24) */
const zeigtErledigt = (e: Eintrag) => !!e.erledigt_am && (!!e.erledigt_von || e.art === 'rueckfrage' || e.art === 'frist' || e.art === 'abweichung' || e.art === 'fehlt' || (e.art === 'nachtrag' && e.inhalt.ergebnis === 'abgelehnt'));

const BREIT = '(min-width: 1024px)';
function abonnierenBreite(cb: () => void) {
  const m = window.matchMedia(BREIT);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
}
const istBreit = () => window.matchMedia(BREIT).matches;

function Zeile({ e, an, zweiSpalten, heuteIso, jetzt, onWahl }: { e: Eintrag; an: boolean; zweiSpalten: boolean; heuteIso: string; jetzt: Date; onWahl: (e: Eintrag) => void }) {
  const t = eintragText(e, heuteIso);
  const neu = istNeu(e);
  const zeile = einzeiler(e, t);
  return (
    <li>
      <button
        type="button"
        onClick={() => onWahl(e)}
        aria-current={an || undefined}
        className={'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors '
          + (an ? 'bg-[#fbf3f1] shadow-[inset_3px_0_0_var(--color-accent)]' : 'hover:bg-ground')}
      >
        <ZeichenFeld e={e} />
        <span className="min-w-0 flex-1">
          {/* Titel darf umbrechen (E-18): am Handy bis 3, am PC bis 2 Zeilen — sonst fehlt das Wichtige («… korri…»).
              Zeilenhöhe wie im Konzept (13.5 px auf 19 px); der rote Punkt steht hinter dem letzten Wort */}
          <span className={'text-[13.5px] leading-[19px] text-ink ' + (zweiSpalten ? 'line-clamp-2 ' : 'line-clamp-3 ') + (neu ? 'font-semibold' : 'font-medium')}>
            {neu ? (() => {
              // Punkt hängt am letzten Wort — sonst rutscht er allein in die nächste Zeile
              const i = t.titel.lastIndexOf(' ');
              return <>{t.titel.slice(0, i + 1)}<span className="whitespace-nowrap">{t.titel.slice(i + 1)}<span className="pe-neu align-[1px]" role="img" aria-label="neu" /></span></>;
            })() : t.titel}
          </span>
          {zeile && (
            // Chat: Nachricht bleibt wie geschrieben (auch in der albanischen Oberfläche). Die Zeile darunter trägt
            // Baustelle, Kommentar des Kunden, Namen — Daten, bei DE nie umschreiben (T-54/E-50)
            <span className="mt-0.5 block truncate text-[12.5px] leading-[1.45] text-ink3" {...(e.art === 'chat' ? { 'data-bleibt-deutsch': '' } : { 'data-daten': '' })}>{zeile}</span>
          )}
          {zeigtErledigt(e) && (
            <span className="mt-1 inline-flex items-center gap-1 text-[11.5px] text-good-deep"><CheckCircle2 size={12} aria-hidden="true" /> erledigt</span>
          )}
        </span>
        <time className="shrink-0 whitespace-nowrap text-[11.5px] text-ink3" dateTime={e.geaendert_am}>{listenZeit(e.geaendert_am, jetzt)}</time>
      </button>
    </li>
  );
}

function Vorschau({ e, heuteIso, jetzt, onZiel, erledigenGeht }: { e: Eintrag | null; heuteIso: string; jetzt: Date; onZiel: (ziel: string) => void; erledigenGeht: boolean }) {
  if (!e) {
    return (
      <div className="m-auto flex max-w-xs flex-col items-center gap-2 text-center text-ink3">
        <Inbox size={22} strokeWidth={1.7} aria-hidden="true" />
        <p className="text-[13.5px]">Einen Eintrag links wählen — hier steht dann der Inhalt und der nächste Schritt.</p>
      </div>
    );
  }
  const t = eintragText(e, heuteIso);
  const v = vorschau(e, t);
  const bleibt = e.art === 'chat' ? { 'data-bleibt-deutsch': '' } : { 'data-daten': '' };
  return (
    <>
      <div className="flex items-center gap-3">
        <ZeichenFeld e={e} />
        <div className="min-w-0">
          <p className="text-[12px] text-ink3">{ART_NAME[e.art]} · {zeitLang(e.geaendert_am, jetzt)}</p>
          <h2 className="text-[19px] font-semibold leading-[normal] tracking-[-0.01em] text-ink">{t.titel}</h2>
        </div>
      </div>
      <div className="rounded-gross bg-white px-[22px] py-5 shadow-[0_1px_2px_rgb(17_17_19/0.04),0_14px_32px_-18px_rgb(17_17_19/0.22)]">
        {v.kopf && <p className="mb-1.5 text-[12px] text-ink3">{v.kopf}</p>}
        {v.zeilen.length > 0
          ? <div className="space-y-1 text-[15px] leading-[1.55] text-ink" {...bleibt}>{v.zeilen.map((z, i) => <p key={i}>{z}</p>)}</div>
          : <p className="text-[15px] leading-[1.55] text-ink3">Keine weiteren Angaben.</p>}
        {(v.konto || v.fuss.length > 0) && (
          <p className="mt-4 border-t border-line pt-3 text-[12.5px] text-ink3">
            {v.konto && <span className="knr !text-[12.5px] !font-normal">{v.konto}</span>}{v.konto && v.fuss.length > 0 ? ' ' : ''}{v.fuss.join(' · ')}
          </p>
        )}
      </div>
      <div className={'flex flex-wrap items-center ' + (erledigenGeht ? 'gap-2' : 'gap-4')}>
        <button type="button" onClick={() => onZiel(t.ziel)}
          className="cta !inline-block !w-auto shrink-0 whitespace-nowrap !rounded-mittel !px-[18px] !py-[10px] !text-[13.5px] !tracking-normal">
          {naechsterSchritt(e)}
        </button>
        {erledigenGeht && kannErledigen(e) ? (
          // Konzept A: weisser Knopf mit feinem Rand neben dem roten (T-24, 0068)
          <button type="button" onClick={() => alsErledigt([e.id])}
            className="shrink-0 whitespace-nowrap rounded-mittel border border-line bg-white px-[14px] py-[10px] text-[13.5px] leading-[normal] text-ink2 transition-colors hover:border-line-strong hover:text-ink">
            Als erledigt markieren
          </button>
        ) : (
          // Zustand, kein Knopf: gelesen wird ein Eintrag beim Wählen; erledigt von Hand oder von der Datenbank (bestätigt …)
          <span className={'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] ' + (erledigenGeht ? 'ml-2 ' : '') + (e.erledigt_am ? 'text-good-deep' : 'text-ink3')} role="status">
            <Check size={14} aria-hidden="true" />
            {e.erledigt_am ? 'Erledigt' : 'Gelesen'}
          </span>
        )}
        {erledigenGeht && kannRueckgaengig(e) && (
          <button type="button" onClick={() => wiederOffen(e.id)}
            className="shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-[12px] text-ink3 underline decoration-line-strong underline-offset-[3px] transition-colors hover:text-ink">
            Rückgängig
          </button>
        )}
      </div>
    </>
  );
}

export function Posteingang() {
  const ansicht = useAnsicht();
  const navigate = useNavigate();
  const p = usePosteingang(ansicht);
  const jetzt = new Date();
  const heuteIso = iso(jetzt);
  const buero = ansicht === 'bauf' || ansicht === 'sekretariat';
  // Liste und Vorschau nebeneinander nur im Büro und ab 1024 px; Teamgerät und Handy führen direkt zum Ziel
  const breitSchirm = useSyncExternalStore(abonnierenBreite, istBreit, () => false);
  const zweiSpalten = buero && breitSchirm;
  const [filter, setFilter] = useState<PostFilter | null>(null);
  const [wahlId, setWahlId] = useState<string | null>(null);

  const filterListe = filterDa(p.eintraege);
  const aktiv = filter && filterListe.length >= 2 && filterListe.includes(filter) ? filter : null;
  useEffect(() => { if (filter && !filterListe.includes(filter)) setFilter(null); }, [filter, filterListe]);
  const gezeigt = aktiv ? p.eintraege.filter((e) => FILTER_VON[e.art] === aktiv) : p.eintraege;
  const heute = gezeigt.filter((e) => istVonHeute(e, jetzt));
  const frueher = gezeigt.filter((e) => !istVonHeute(e, jetzt));
  const neu = p.eintraege.filter(istNeu);
  const gewaehlt = zweiSpalten ? p.eintraege.find((e) => e.id === wahlId) ?? null : null;

  function waehlen(e: Eintrag) {
    void alsGelesen([e.id]);
    if (zweiSpalten) setWahlId(e.id);
    else navigate(eintragText(e, heuteIso).ziel);
  }

  const leer = buero
    ? 'Hier erscheinen Leute, die das Team als «fehlt» meldet, Rückfragen und Bestätigungen der Kunden zu Regierapporten, unterschriebene oder abgelehnte Nachträge, abgelaufene Fristen und Meldungen mit Abweichung.'
    : ansicht === 'chef'
      ? 'Hier erscheint, wenn das Büro den Plan für heute oder den nächsten Arbeitstag ändert, jemand fehlt oder Stunden korrigiert werden.'
      : 'Hier erscheint, wenn du in einem anderen Team eingeteilt wirst oder das Büro deine Stunden korrigiert.';

  const gruppe = (titel: string, liste: Eintrag[]) => liste.length > 0 && (
    <section aria-label={titel}>
      <h2 className="px-[18px] pt-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink3">{titel}</h2>
      <ul>
        {liste.map((e) => <Zeile key={e.id} e={e} an={gewaehlt?.id === e.id} zweiSpalten={zweiSpalten} heuteIso={heuteIso} jetzt={jetzt} onWahl={waehlen} />)}
      </ul>
    </section>
  );

  const liste = (
    <>
      <div className="px-[18px] pt-[18px] pb-[10px]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[17px] font-bold leading-[normal] tracking-normal text-ink">Posteingang</h1>
            <p className="mt-0.5 text-[12.5px] text-ink3">{neu.length === 0 ? 'Nichts Neues' : neu.length === 1 ? '1 neu' : `${neu.length} neu`}</p>
          </div>
          {neu.length > 0 && (
            <button type="button" className="tipp44 shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium text-ink2 transition-colors hover:bg-surface-2 hover:text-ink" onClick={() => void alsGelesen(neu.map((e) => e.id))}>
              Alle gelesen
            </button>
          )}
        </div>
        {/* Filter erst ab zwei Arten (Monteur mit nur «Team»-Einträgen braucht keinen Filter) */}
        {filterListe.length >= 2 && (
          /* Grauer Schalter mit weissem gewähltem Teil (T-36/E-45) — vorher «Alle» als schwarze Pille */
          <div className="mt-2.5">
            <Segment label="Filter" klein wert={aktiv ?? 'alle'} aendern={(w) => setFilter(w === 'alle' ? null : w)}
              optionen={[{ wert: 'alle' as PostFilter | 'alle', text: 'Alle' }, ...filterListe.map((f) => ({ wert: f as PostFilter | 'alle', text: FILTER_TEXT[f] }))]} />
          </div>
        )}
      </div>

      {p.fehler && (
        <p className="mx-[18px] my-2 rounded-mittel border border-amber/40 bg-amber-soft px-4 py-3 text-sm text-amber-deep" role="status">
          {navigator.onLine ? 'Posteingang konnte gerade nicht geladen werden.' : 'Ohne Netz — gezeigt wird der letzte Stand.'}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        {!p.geladen ? (
          <p className="px-[18px] py-6 text-sm text-ink3">Lädt …</p>
        ) : p.eintraege.length === 0 ? (
          <div className="flex items-start gap-3 px-[18px] py-4">
            <Inbox size={20} className="mt-0.5 shrink-0 text-ink3" aria-hidden="true" />
            <p className="text-sm text-ink2">{leer}</p>
          </div>
        ) : (
          <>
            {gruppe('Heute', heute)}
            {gruppe('Früher', frueher)}
            <p className="px-[18px] pt-3 text-[11.5px] text-ink3">Einträge der letzten 30 Tage.</p>
          </>
        )}
      </div>
    </>
  );

  const flaeche = 'overflow-hidden rounded-gross leading-[normal] shadow-[0_30px_60px_-30px_rgb(17_17_19/0.35)]';
  return (
    <Shell schmal={!zweiSpalten} breit={zweiSpalten}>
      {zweiSpalten ? (
        <div className={flaeche + ' flex h-[calc(100vh-150px)] min-h-[560px] bg-ground'}>
          <div className="flex w-[400px] shrink-0 flex-col border-r border-line bg-white">{liste}</div>
          <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-9 py-7">
            <Vorschau e={gewaehlt} heuteIso={heuteIso} jetzt={jetzt} onZiel={(z) => navigate(z)} erledigenGeht={p.kannErledigen} />
          </div>
        </div>
      ) : (
        <div className={flaeche + ' flex flex-col bg-white'}>{liste}</div>
      )}
    </Shell>
  );
}
