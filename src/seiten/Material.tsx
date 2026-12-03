/**
 * Materialliste (T-17, Migration 0064) — nur mit der Zusatzfunktion `funk_material` (0061).
 *
 *   /material als Chefmonteur  Listen des eigenen Teams für heute und den nächsten Arbeitstag, neue Liste, ändern bis
 *                              das Lager abgehakt hat, zurückziehen. Schreiben über die Warteschlange (offline zuerst).
 *   /material im Büro          alle Listen der Firma: offen / erledigt, nach Tag und Baustelle, abhaken, teilen.
 *   Startseite «Lager»         dasselbe, schlank fürs Handy (StartLager). Der Lagerist sieht nichts anderes.
 *
 * Texte der Chefmonteur- und Lager-Seiten stehen auch in `albanisch_woerter.ts` (Oberfläche auf Albanisch). Was geteilt
 * wird (Mail, WhatsApp), bleibt deutsch — es geht ans Lager bzw. an den Lieferanten.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, Mail, MessageCircle, Package, Plus, Share2, Trash2, X, Clock, RotateCcw } from 'lucide-react';
import { Shell } from '../ui/Shell';
import { supabase } from '../lib/supabase';
import { useAnsicht } from '../lib/ansicht';
import { funktion } from '../lib/einstellungen';
import { useAuffrischen } from '../lib/auffrischen';
import { addTage, iso } from '../lib/datum';
import { vorratLesen, vorratSchreiben } from '../lib/vorrat';
import { baustellenSuchen } from '../lib/suche';
import {
  enqueueMaterial, flushNachSupabase, materialVergessen, wartendeMaterial, warteschlangeBeobachten, type LokaleMaterialliste,
} from '../lib/db';
import {
  abhaken, abhakenLokal, adresseZeile, aenderbar, favoritEinfuegen, favoritenLaden, fortschritt, listenLaden, mailLink,
  mitWarteschlange, nachTagUndBaustelle, positionenBereinigen, stand, tagKurz, tagWahl, tagWort, teilenText,
  textBereinigen, whatsappLink, zurueckziehbar, MAX_BEMERKUNG, MAX_BEZEICHNUNG, MAX_MENGE,
  type Favorit, type ListeFassung, type MaterialBaustelle, type Materialliste,
} from '../lib/material';

/** Dieselben Schlüssel wie StartChef.tsx / Erfassung.tsx. */
const TEAM_KEY = 'teamgeraet-team-id';
/** Neue Listen und Abhaken sofort sehen (0064 nimmt beide Tabellen in die Live-Publikation). */
const LIVE = ['materialliste', 'materialposition'] as const;

const uhr = (ts?: string | null) => (ts ? new Date(ts).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }) : '');

// ════════════════════════════════════════════════════════════════════════════════════════════
// Seite /material
// ════════════════════════════════════════════════════════════════════════════════════════════

export function Material() {
  const ansicht = useAnsicht();
  if (ansicht === 'chef') return <ChefMaterial />;
  return (
    <Shell mittel>
      <div className="space-y-5">
        <header>
          <p className="lbl mb-0.5">Lager</p>
          <h1 className="font-display text-2xl font-semibold">Material</h1>
          <p className="mt-1 text-sm text-ink3">Was die Teams beim Lager bestellt haben — nach Tag und Baustelle. Abhaken, was bereitsteht.</p>
        </header>
        <LagerListen />
      </div>
    </Shell>
  );
}

/** Startseite der Rolle «Lager»: nur die Materiallisten, sonst nichts. */
export function StartLager() {
  const heute = new Date();
  return (
    <Shell>
      <div className="space-y-5">
        <header>
          <p className="lbl mb-0.5">{`Lager · ${tagKurz(iso(heute))}`}</p>
          <h1 className="font-display text-2xl font-semibold">Materiallisten</h1>
        </header>
        {funktion('material')
          ? <LagerListen />
          : <p className="card text-sm text-ink3">Die Materialliste ist für eure Firma nicht eingeschaltet. Bitte im Büro melden.</p>}
      </div>
    </Shell>
  );
}

// ════════════════════════════════════════════════════════════════════════════════════════════
// Lager und Büro: offen / erledigt, nach Tag und Baustelle, abhaken
// ════════════════════════════════════════════════════════════════════════════════════════════

function LagerListen() {
  const [listen, setListen] = useState<Materialliste[] | null>(() => vorratLesen<Materialliste[]>('material:lager'));
  const [fehler, setFehler] = useState<string | null>(null);
  const [reiter, setReiter] = useState<'offen' | 'erledigt'>('offen');
  const [stand_, setStand] = useState<string | null>(null);
  const laeuft = useRef(0);

  const laden = useCallback(async () => {
    if (!supabase) return;
    if (laeuft.current > 0) return; // während eines Abhakens nicht mit älterem Stand überschreiben
    try {
      const l = await listenLaden(supabase, { von: iso(addTage(new Date(), -14)) });
      if (laeuft.current > 0) return;
      setListen(l);
      setFehler(null);
      setStand(null);
      vorratSchreiben('material:lager', l);
    } catch (e) {
      const m = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      setFehler(navigator.onLine ? m : null);
      setStand(navigator.onLine ? null : 'Ohne Netz — gezeigt wird der letzte Stand.');
    }
  }, []);
  useEffect(() => { void laden(); }, [laden]);
  useAuffrischen(laden, undefined, LIVE);

  async function haken(l: Materialliste, positionId: string | null, erledigt: boolean) {
    if (!supabase) return;
    const vorher = listen;
    setListen((a) => (a ?? []).map((x) => (x.id === l.id ? abhakenLokal(x, positionId, erledigt) : x)));
    laeuft.current += 1;
    try {
      await abhaken(supabase, l.id, positionId, erledigt);
      setFehler(null);
    } catch (e) {
      setListen(vorher);
      setFehler(e instanceof Error ? e.message : String(e));
    } finally {
      laeuft.current -= 1;
    }
    if (laeuft.current === 0) void laden();
  }

  const offen = useMemo(() => (listen ?? []).filter((l) => !l.erledigt_am), [listen]);
  const erledigt = useMemo(() => (listen ?? []).filter((l) => l.erledigt_am), [listen]);
  const gruppen = useMemo(
    () => (reiter === 'offen' ? nachTagUndBaustelle(offen, 'auf') : nachTagUndBaustelle(erledigt, 'ab')),
    [reiter, offen, erledigt],
  );
  const heute = new Date();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex schiene" role="tablist" aria-label="Stand">
          <button type="button" role="tab" aria-selected={reiter === 'offen'} onClick={() => setReiter('offen')} className={'rounded-full px-4 py-1.5 text-sm font-semibold ' + (reiter === 'offen' ? 'schiene-an' : '')}>
            <span>Offen</span>{offen.length > 0 && <span className="zahl ml-1.5 tabular-nums">{offen.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={reiter === 'erledigt'} onClick={() => setReiter('erledigt')} className={'rounded-full px-4 py-1.5 text-sm font-semibold ' + (reiter === 'erledigt' ? 'schiene-an' : '')}>
            Erledigt
          </button>
        </div>
      </div>

      {fehler && <p className="rounded-[12px] border border-amber/40 bg-amber-soft px-4 py-3 text-sm text-amber-deep" role="alert">{fehler}</p>}
      {stand_ && <p className="text-[11px] text-amber-deep">{stand_}</p>}

      {listen === null ? (
        <p className="text-sm text-ink3">Lädt …</p>
      ) : gruppen.length === 0 ? (
        <div className="card flex items-center gap-3 text-sm text-ink3">
          <Package size={18} strokeWidth={1.7} aria-hidden="true" />
          <span>{reiter === 'offen' ? 'Keine offenen Listen. Neue erscheinen hier, sobald ein Team bestellt.' : 'In den letzten zwei Wochen nichts erledigt.'}</span>
        </div>
      ) : (
        gruppen.map((g) => (
          <section key={g.tag} className="space-y-2.5" aria-label={tagKurz(g.tag)}>
            <h2 className="flex items-baseline gap-2 border-b border-line pb-1.5">
              <span className="text-[15px] font-semibold text-ink">{tagWort(g.tag, heute)}</span>
              <span className="text-xs text-ink3">{tagKurz(g.tag)}</span>
              {reiter === 'offen' && g.tag < iso(heute) && <span className="rounded-md bg-amber-soft px-1.5 py-0.5 text-[10px] font-semibold text-amber-deep">überfällig</span>}
            </h2>
            {g.baustellen.map((b) => (
              <div key={b.baustelle_id} className="space-y-2">
                <BaustelleKopf b={b.baustelle} />
                {b.listen.map((l) => <ListeKarte key={l.id} liste={l} onHaken={(p, e) => void haken(l, p, e)} />)}
              </div>
            ))}
          </section>
        ))
      )}
    </div>
  );
}

function BaustelleKopf({ b }: { b: MaterialBaustelle | null }) {
  const adr = adresseZeile(b);
  return (
    <div className="flex min-w-0 items-baseline gap-2 px-0.5" data-bleibt-deutsch>
      {b && <span className="knr">{b.konto_nr}</span>}
      <span className="min-w-0 truncate text-sm font-medium text-ink">{b?.bezeichnung ?? 'Baustelle'}</span>
      {adr && <span className="hidden min-w-0 truncate text-xs text-ink3 sm:inline">{adr}</span>}
    </div>
  );
}

/** Eine Liste mit Haken je Position. `onHaken` fehlt = nur lesen (Chefmonteur). */
function ListeKarte({ liste: l, onHaken, aktionen }: {
  liste: Materialliste;
  onHaken?: (positionId: string | null, erledigt: boolean) => void;
  aktionen?: ReactNode;
}) {
  const f = fortschritt(l);
  const s = stand(l);
  return (
    <article className={'card space-y-2.5 py-3 ' + (s === 'erledigt' ? 'opacity-80' : '')}>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm">
          <span className="font-semibold text-ink">{l.team?.bezeichnung ?? 'Team'}</span>
          {l.erstellt_von_name && <span className="text-ink3" data-bleibt-deutsch> · {l.erstellt_von_name}</span>}
          {l.erstellt_am && !l.lokal && <span className="text-ink3"> · {uhr(l.erstellt_am)}</span>}
        </p>
        <span className="flex shrink-0 items-center gap-1.5">
          {l.lokal ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-deep"><Clock size={13} aria-hidden="true" /><span>wartet</span></span>
          ) : s === 'erledigt' ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-good-deep"><Check size={14} aria-hidden="true" /><span>erledigt</span></span>
          ) : (
            <span className="font-mono text-xs tabular-nums text-ink3" aria-label={`${f.erledigt} von ${f.total} bereit`}>{f.erledigt}/{f.total}</span>
          )}
          <TeilenKnoepfe liste={l} />
        </span>
      </div>

      <ul className="divide-y divide-line/70 border-t border-line/70">
        {l.positionen.map((p) => (
          <li key={p.id}>
            {onHaken ? (
              <button type="button" onClick={() => onHaken(p.id, !p.erledigt)} aria-pressed={p.erledigt}
                className="flex min-h-11 w-full items-center gap-3 py-2 text-left">
                <Haken an={p.erledigt} />
                <PositionZeile bezeichnung={p.bezeichnung} menge={p.menge} erledigt={p.erledigt} />
              </button>
            ) : (
              <div className="flex min-h-10 items-center gap-3 py-2">
                {p.erledigt ? <Haken an /> : <span className="h-5 w-5 shrink-0 rounded-[6px] border border-line" aria-hidden="true" />}
                <PositionZeile bezeichnung={p.bezeichnung} menge={p.menge} erledigt={p.erledigt} />
              </div>
            )}
          </li>
        ))}
      </ul>

      {l.bemerkung && <p className="rounded-[10px] bg-surface-2/70 px-3 py-2 text-sm text-ink2" dir="auto">{l.bemerkung}</p>}

      {(onHaken || aktionen) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          {s === 'erledigt'
            ? <p className="text-xs text-ink3">{`Erledigt ${uhr(l.erledigt_am)}`}{l.erledigt_von ? <span data-bleibt-deutsch> · {l.erledigt_von}</span> : null}</p>
            : <span />}
          <span className="flex flex-wrap gap-2">
            {aktionen}
            {onHaken && (s === 'erledigt'
              ? <button type="button" onClick={() => onHaken(null, false)} className="btn-ghost inline-flex items-center gap-1.5 text-xs"><RotateCcw size={13} aria-hidden="true" /><span>Wieder öffnen</span></button>
              : <button type="button" onClick={() => onHaken(null, true)} className="cta cta-good inline-flex w-auto items-center gap-1.5 px-4 py-2 text-sm"><Check size={16} strokeWidth={2.2} aria-hidden="true" /><span>Alles bereit</span></button>)}
          </span>
        </div>
      )}
    </article>
  );
}

function Haken({ an }: { an: boolean }) {
  return (
    <span className={'grid h-5 w-5 shrink-0 place-items-center rounded-[6px] border transition-colors ' + (an ? 'border-good bg-good text-white' : 'border-line-strong bg-surface')} aria-hidden="true">
      {an && <Check size={13} strokeWidth={3} />}
    </span>
  );
}

function PositionZeile({ bezeichnung, menge, erledigt }: { bezeichnung: string; menge: string | null; erledigt: boolean }) {
  return (
    <span className={'flex min-w-0 flex-1 items-baseline gap-2 text-[15px] ' + (erledigt ? 'text-ink3 line-through decoration-ink3/50' : 'text-ink')} data-bleibt-deutsch>
      {menge && <span className="shrink-0 font-mono text-sm font-semibold tabular-nums">{menge}</span>}
      <span className="min-w-0 break-words" dir="auto">{bezeichnung}</span>
    </span>
  );
}

/** Mail, WhatsApp, und — wo das Gerät es kann — «Teilen» (Systemdialog). */
function TeilenKnoepfe({ liste }: { liste: Materialliste }) {
  const [offen, setOffen] = useState(false);
  const kannTeilen = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  async function systemTeilen() {
    try { await navigator.share({ title: 'Materialliste', text: teilenText(liste) }); } catch { /* abgebrochen */ }
    setOffen(false);
  }
  return (
    <span className="relative">
      <button type="button" onClick={() => setOffen((o) => !o)} aria-expanded={offen} aria-label="Liste teilen" title="Teilen — Mail oder WhatsApp"
        className="grid h-8 w-8 place-items-center rounded-[10px] text-ink3 transition-colors hover:bg-surface-2 hover:text-ink">
        <Share2 size={15} aria-hidden="true" />
      </button>
      {offen && (
        <span className="absolute right-0 top-9 z-10 flex w-44 flex-col overflow-hidden rounded-[12px] border border-line bg-surface py-1 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.25)]" role="menu">
          <a role="menuitem" href={mailLink(liste)} onClick={() => setOffen(false)} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-surface-2"><Mail size={15} className="text-ink3" aria-hidden="true" /><span>Per Mail</span></a>
          <a role="menuitem" href={whatsappLink(liste)} target="_blank" rel="noreferrer" onClick={() => setOffen(false)} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-surface-2"><MessageCircle size={15} className="text-ink3" aria-hidden="true" /><span>Per WhatsApp</span></a>
          {kannTeilen && <button type="button" role="menuitem" onClick={() => void systemTeilen()} className="flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2"><Share2 size={15} className="text-ink3" aria-hidden="true" /><span>Andere App …</span></button>}
        </span>
      )}
    </span>
  );
}

// ════════════════════════════════════════════════════════════════════════════════════════════
// Chefmonteur: Listen des Teams, neue Liste, ändern, zurückziehen
// ════════════════════════════════════════════════════════════════════════════════════════════

interface BaustelleWahl { id: string; konto_nr: string; bezeichnung: string | null }
type Fassung = { art: 'speichern' | 'loeschen'; fassung?: ListeFassung; id: string };

function ChefMaterial() {
  const teamId = (() => { try { return localStorage.getItem(TEAM_KEY); } catch { return null; } })();
  const [team, setTeam] = useState<string | null>(null);
  const [server, setServer] = useState<Materialliste[]>(() => (teamId ? vorratLesen<Materialliste[]>(`material:${teamId}`) ?? [] : []));
  const [warte, setWarte] = useState<LokaleMaterialliste[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [bearbeiten, setBearbeiten] = useState<Materialliste | 'neu' | null>(null);
  const [favoriten, setFavoriten] = useState<Favorit[]>(() => vorratLesen<Favorit[]>('material:favoriten') ?? []);
  const heute = new Date();
  const ab = iso(heute);

  const laden = useCallback(async () => {
    setWarte(await wartendeMaterial().catch(() => []));
    if (!supabase || !teamId) return;
    try {
      const [l, f, t] = await Promise.all([
        listenLaden(supabase, { von: iso(addTage(new Date(), -1)), teamId }),
        favoritenLaden(supabase).catch(() => null),
        supabase.from('team').select('bezeichnung').eq('id', teamId).maybeSingle(),
      ]);
      setServer(l);
      vorratSchreiben(`material:${teamId}`, l);
      if (f) { setFavoriten(f); vorratSchreiben('material:favoriten', f); }
      if (t.data) setTeam((t.data as { bezeichnung: string }).bezeichnung);
      setFehler(null);
    } catch (e) {
      if (navigator.onLine) setFehler(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
    }
  }, [teamId]);
  useEffect(() => { void laden(); }, [laden]);
  useEffect(() => warteschlangeBeobachten(() => { void laden(); }), [laden]);
  useAuffrischen(laden, undefined, LIVE);

  const vorrat = teamId ? vorratLesen<{ kacheln: BaustelleWahl[]; geplant: BaustelleWahl[] }>(`team:${teamId}`) : null;
  const bekannt = useMemo(() => {
    const m = new Map<string, MaterialBaustelle>();
    for (const b of [...(vorrat?.kacheln ?? []), ...(vorrat?.geplant ?? [])]) m.set(b.id, b);
    for (const l of server) if (l.baustelle) m.set(l.baustelle.id, l.baustelle);
    return m;
  }, [server, vorrat]);

  const lokal: Fassung[] = warte.filter((w) => w.status === 'lokal').map((w) => {
    const p = w.payload as { art: 'speichern' | 'loeschen'; fassung?: ListeFassung };
    return { art: p.art, fassung: p.fassung, id: w.client_uuid };
  });
  const verworfen = warte.filter((w) => w.status === 'verworfen');
  const listen = mitWarteschlange(server, lokal, bekannt, new Map(teamId && team ? [[teamId, team]] : []))
    .filter((l) => l.tag >= ab && (!teamId || l.team_id === teamId));

  if (!teamId) {
    return (
      <Shell>
        <div className="space-y-4">
          <h1 className="font-display text-2xl font-semibold">Material</h1>
          <p className="card text-sm text-ink3">Zuerst auf der Startseite das Team wählen.</p>
          <Link to="/" className="btn-ghost block w-full text-center">Zur Startseite</Link>
        </div>
      </Shell>
    );
  }

  if (bearbeiten) {
    return (
      <Shell>
        <ListeEditor
          teamId={teamId}
          liste={bearbeiten === 'neu' ? null : bearbeiten}
          favoriten={favoriten}
          vorrat={vorrat}
          onFertig={() => { setBearbeiten(null); void laden(); }}
        />
      </Shell>
    );
  }

  const tage = nachTagUndBaustelle(listen, 'auf');

  return (
    <Shell>
      <div className="space-y-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="lbl mb-0.5">{team ?? 'Team'}</p>
            <h1 className="font-display text-2xl font-semibold">Material</h1>
            <p className="mt-1 text-sm text-ink3">Was ihr vom Lager braucht — für heute oder den nächsten Arbeitstag.</p>
          </div>
        </header>

        {verworfen.map((w) => (
          <section key={w.client_uuid} className="space-y-2 rounded-[12px] border border-amber/40 bg-amber-soft px-4 py-3 text-sm text-amber-deep" role="alert">
            <p>{w.fehlerText ?? 'Eine Änderung kam nicht durch.'}</p>
            <button type="button" className="btn-ghost text-xs" onClick={() => void materialVergessen(w.client_uuid).then(laden)}>Verstanden</button>
          </section>
        ))}
        {fehler && <p className="rounded-[12px] border border-amber/40 bg-amber-soft px-4 py-3 text-sm text-amber-deep">{fehler}</p>}

        <button type="button" onClick={() => setBearbeiten('neu')} className="cta flex items-center justify-center gap-2 py-4 text-[17px]">
          <Plus size={20} strokeWidth={2.2} aria-hidden="true" /><span>Material bestellen</span>
        </button>

        {tage.length === 0 ? (
          <p className="text-center text-sm text-ink3">Noch keine Liste für heute oder morgen.</p>
        ) : tage.map((g) => (
          <section key={g.tag} className="space-y-2.5">
            <h2 className="flex items-baseline gap-2 border-b border-line pb-1.5">
              <span className="text-[15px] font-semibold text-ink">{tagWort(g.tag, heute)}</span>
              <span className="text-xs text-ink3">{tagKurz(g.tag)}</span>
            </h2>
            {g.baustellen.map((b) => (
              <div key={b.baustelle_id} className="space-y-2">
                <BaustelleKopf b={b.baustelle} />
                {b.listen.map((l) => (
                  <ListeKarte key={l.id} liste={l} aktionen={
                    <>
                      {zurueckziehbar(l) && <Zurueckziehen onJa={() => void enqueueMaterial(l.id, { art: 'loeschen' }).then(() => { if (supabase) void flushNachSupabase(supabase).catch(() => undefined); void laden(); })} />}
                      {aenderbar(l) && <button type="button" onClick={() => setBearbeiten(l)} className="btn-ghost text-xs font-semibold">Ändern</button>}
                    </>
                  } />
                ))}
              </div>
            ))}
          </section>
        ))}
        {listen.some((l) => !aenderbar(l)) && <p className="text-center text-[11px] text-ink3">Abgehakte Listen lassen sich nicht mehr ändern — für Nachschub eine neue Liste.</p>}
      </div>
    </Shell>
  );
}

function Zurueckziehen({ onJa }: { onJa: () => void }) {
  const [frage, setFrage] = useState(false);
  if (!frage) {
    return <button type="button" onClick={() => setFrage(true)} className="btn-ghost inline-flex items-center gap-1 text-xs text-ink3" aria-label="Liste zurückziehen"><Trash2 size={13} aria-hidden="true" /><span>Zurückziehen</span></button>;
  }
  return (
    <span className="flex items-center gap-2 text-xs">
      <span>Liste zurückziehen?</span>
      <button type="button" onClick={onJa} className="btn-ghost text-xs font-semibold text-accent-deep">Ja</button>
      <button type="button" onClick={() => setFrage(false)} className="btn-ghost text-xs">Nein</button>
    </span>
  );
}

interface EntwurfPosition { id: string; bezeichnung: string; menge: string | null; erledigt: boolean }

function ListeEditor({ teamId, liste, favoriten, vorrat, onFertig }: {
  teamId: string;
  liste: Materialliste | null;
  favoriten: Favorit[];
  vorrat: { kacheln: BaustelleWahl[]; geplant: BaustelleWahl[] } | null;
  onFertig: () => void;
}) {
  const heute = new Date();
  const tage = tagWahl(heute);
  const [tag, setTag] = useState<string>(liste?.tag ?? tage[0].tag);
  const [baustelle, setBaustelle] = useState<BaustelleWahl | null>(liste?.baustelle ?? null);
  const [positionen, setPositionen] = useState<EntwurfPosition[]>(() => (liste?.positionen ?? []).map((p) => ({ id: p.id, bezeichnung: p.bezeichnung, menge: p.menge, erledigt: p.erledigt })));
  const [bemerkung, setBemerkung] = useState(liste?.bemerkung ?? '');
  const [neu, setNeu] = useState('');
  const [neuMenge, setNeuMenge] = useState('');
  const [geplant, setGeplant] = useState<BaustelleWahl[]>([]);
  const [suche, setSuche] = useState('');
  const [treffer, setTreffer] = useState<BaustelleWahl[]>([]);
  const [suchen, setSuchen] = useState(false);
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const mengeRef = useRef<Record<string, HTMLInputElement | null>>({});
  const neuRef = useRef<HTMLInputElement | null>(null);

  // Geplante Baustellen des Teams am gewählten Tag — zuerst, dann die zuletzt gebrauchten (Vorrat der Erfassung)
  useEffect(() => {
    if (!supabase) return;
    let weg = false;
    void supabase.from('jahresplan').select('baustelle:baustelle_id(id,konto_nr,bezeichnung)').eq('team_id', teamId).lte('von', tag).gte('bis', tag)
      .then(({ data }) => {
        if (weg || !data) return;
        const b = (data as unknown as { baustelle: BaustelleWahl | null }[]).map((x) => x.baustelle).filter((x): x is BaustelleWahl => !!x);
        setGeplant(b);
        if (!liste && b.length > 0) setBaustelle((alt) => alt ?? b[0]);
      });
    return () => { weg = true; };
  }, [teamId, tag, liste]);

  const vorschlaege = useMemo(() => {
    const m = new Map<string, BaustelleWahl>();
    for (const b of [...geplant, ...(vorrat?.kacheln ?? [])]) if (!m.has(b.id)) m.set(b.id, b);
    if (baustelle && !m.has(baustelle.id)) m.set(baustelle.id, baustelle);
    return [...m.values()].slice(0, 4); // Regel #3: höchstens fünf zur Wahl (vier + «Andere»)
  }, [geplant, vorrat, baustelle]);

  // Andere Baustelle: Konto-Nr. ab 3 Ziffern oder Name ab 2 Buchstaben, höchstens fünf Treffer (wie die Erfassung)
  useEffect(() => {
    const q = suche.trim();
    const nurZiffern = /^\d+$/.test(q);
    if (!supabase || q.length < (nurZiffern ? 3 : 2)) { setTreffer([]); return; }
    const client = supabase;
    const t = setTimeout(() => {
      const muster = q.replace(/[,()*]/g, ' ');
      const filter = nurZiffern ? `konto_nr.like.${muster}%` : `konto_nr.like.${muster}%,bezeichnung.ilike.%${muster}%`;
      void client.from('baustelle').select('id,konto_nr,bezeichnung').or(filter).order('konto_nr').limit(60).then(({ data }) => {
        if (data) setTreffer(baustellenSuchen(data as BaustelleWahl[], q, 5));
      });
    }, 200);
    return () => clearTimeout(t);
  }, [suche]);

  const gesperrt = (p: EntwurfPosition) => p.erledigt;

  function hinzufuegen(text: string, menge: string) {
    const b = textBereinigen(text, MAX_BEZEICHNUNG);
    if (!b) return;
    setPositionen((a) => [...a, { id: crypto.randomUUID(), bezeichnung: b, menge: textBereinigen(menge, MAX_MENGE) || null, erledigt: false }]);
    setNeu('');
    setNeuMenge('');
    neuRef.current?.focus();
  }

  function favorit(bez: string) {
    const r = favoritEinfuegen(positionen, bez, () => crypto.randomUUID());
    setPositionen(r.liste as EntwurfPosition[]);
    // Menge gleich tippen können
    setTimeout(() => mengeRef.current[r.id]?.focus(), 0);
  }

  async function speichern() {
    setFehler('');
    if (!baustelle) { setFehler('Zuerst die Baustelle wählen.'); return; }
    const pos = positionenBereinigen(positionen);
    if (!pos) { setFehler('Die Liste ist noch leer.'); return; }
    const fassung: ListeFassung = {
      id: liste?.id ?? crypto.randomUUID(), baustelle_id: baustelle.id, team_id: teamId, tag,
      bemerkung: textBereinigen(bemerkung, MAX_BEMERKUNG) || null, positionen: pos,
    };
    setLaeuft(true);
    try {
      await enqueueMaterial(fassung.id, { art: 'speichern', fassung: fassung as unknown as Record<string, unknown> });
      if (supabase) void flushNachSupabase(supabase).catch(() => undefined);
      onFertig();
    } catch (e) {
      setFehler('Speichern ging nicht: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setLaeuft(false);
    }
  }

  const favoritenFrei = favoriten.filter((f) => !positionen.some((p) => p.bezeichnung.toLocaleLowerCase('de-CH') === f.bezeichnung.toLocaleLowerCase('de-CH')));

  return (
    <div className="space-y-5 pb-24">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="lbl mb-0.5">Material</p>
          <h1 className="font-display text-2xl font-semibold">{liste ? 'Liste ändern' : 'Neue Liste'}</h1>
        </div>
        <button type="button" onClick={onFertig} className="btn-ghost p-2" aria-label="Abbrechen"><X size={18} aria-hidden="true" /></button>
      </header>

      {/* Tag */}
      <section className="space-y-2">
        <p className="lbl">Für wann?</p>
        <div className="flex gap-2" role="group" aria-label="Tag">
          {tage.map((t) => (
            <button key={t.tag} type="button" onClick={() => setTag(t.tag)} aria-pressed={tag === t.tag}
              className={'chip flex-1 flex-col py-2.5 ' + (tag === t.tag ? 'chip-on' : '')}>
              <span className="block text-[15px] font-semibold">{t.wort}</span>
              <span className="block text-xs text-ink3">{tagKurz(t.tag)}</span>
            </button>
          ))}
          {liste && !tage.some((t) => t.tag === liste.tag) && (
            <button type="button" onClick={() => setTag(liste.tag)} aria-pressed={tag === liste.tag} className={'chip flex-1 flex-col py-2.5 ' + (tag === liste.tag ? 'chip-on' : '')}>
              <span className="block text-[15px] font-semibold">{tagKurz(liste.tag)}</span>
            </button>
          )}
        </div>
      </section>

      {/* Baustelle */}
      <section className="space-y-2">
        <p className="lbl">Baustelle</p>
        <div className="grid gap-2">
          {vorschlaege.map((b) => (
            <button key={b.id} type="button" onClick={() => { setBaustelle(b); setSuchen(false); }} aria-pressed={baustelle?.id === b.id}
              className={'chip justify-start gap-2.5 px-3 py-2.5 text-left ' + (baustelle?.id === b.id ? 'chip-on' : '')} data-bleibt-deutsch>
              <span className="knr">{b.konto_nr}</span>
              <span className="min-w-0 truncate text-sm font-medium">{b.bezeichnung ?? ''}</span>
            </button>
          ))}
          {!suchen ? (
            <button type="button" onClick={() => setSuchen(true)} className="text-left text-xs font-semibold text-steel">Andere Baustelle ›</button>
          ) : (
            <div className="space-y-1.5">
              <input value={suche} onChange={(e) => setSuche(e.target.value)} inputMode="search" autoFocus className="field" placeholder="Konto-Nr. oder Name" aria-label="Baustelle suchen" />
              {treffer.map((b) => (
                <button key={b.id} type="button" onClick={() => { setBaustelle(b); setSuchen(false); setSuche(''); }}
                  className="chip w-full justify-start gap-2.5 px-3 py-2 text-left" data-bleibt-deutsch>
                  <span className="knr">{b.konto_nr}</span>
                  <span className="min-w-0 truncate text-sm">{b.bezeichnung ?? ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Favoriten */}
      {favoritenFrei.length > 0 && (
        <section className="space-y-2">
          <p className="lbl">Schnellwahl</p>
          <div className="flex flex-wrap gap-1.5">
            {favoritenFrei.map((f) => (
              <button key={f.id} type="button" onClick={() => favorit(f.bezeichnung)} className="pille" data-bleibt-deutsch>
                <Plus size={13} aria-hidden="true" /><span>{f.bezeichnung}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Positionen */}
      <section className="space-y-2">
        <p className="lbl">Liste</p>
        <ul className="card divide-y divide-line/70 p-0">
          {positionen.length === 0 && <li className="px-4 py-3 text-sm text-ink3">Noch nichts — unten eintippen oder oben antippen.</li>}
          {positionen.map((p) => (
            <li key={p.id} className="flex items-center gap-2 px-3 py-2">
              {gesperrt(p) ? (
                <>
                  <Haken an />
                  <PositionZeile bezeichnung={p.bezeichnung} menge={p.menge} erledigt />
                  <span className="text-[11px] text-ink3">bereit</span>
                </>
              ) : (
                <>
                  <input ref={(el) => { mengeRef.current[p.id] = el; }} value={p.menge ?? ''} maxLength={MAX_MENGE} placeholder="Menge" aria-label={`Menge für ${p.bezeichnung}`}
                    onChange={(e) => setPositionen((a) => a.map((x) => (x.id === p.id ? { ...x, menge: e.target.value || null } : x)))}
                    className="field w-20 shrink-0 px-2 py-1.5 text-center font-mono text-sm tabular-nums" />
                  <input value={p.bezeichnung} maxLength={MAX_BEZEICHNUNG} aria-label="Bezeichnung" dir="auto"
                    onChange={(e) => setPositionen((a) => a.map((x) => (x.id === p.id ? { ...x, bezeichnung: e.target.value } : x)))}
                    className="field min-w-0 flex-1 px-2 py-1.5 text-[15px]" />
                  <button type="button" onClick={() => setPositionen((a) => a.filter((x) => x.id !== p.id))} className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-ink3 hover:bg-surface-2 hover:text-ink" aria-label={`${p.bezeichnung} entfernen`}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); hinzufuegen(neu, neuMenge); }}>
          <input value={neuMenge} onChange={(e) => setNeuMenge(e.target.value)} maxLength={MAX_MENGE} placeholder="Menge" aria-label="Menge" className="field w-20 shrink-0 px-2 text-center font-mono tabular-nums" />
          <input ref={neuRef} value={neu} onChange={(e) => setNeu(e.target.value)} maxLength={MAX_BEZEICHNUNG} placeholder="Was braucht ihr?" aria-label="Neue Position" dir="auto" className="field min-w-0 flex-1" />
          <button type="submit" disabled={!neu.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-ink text-white disabled:opacity-30" aria-label="Hinzufügen"><Plus size={18} aria-hidden="true" /></button>
        </form>
      </section>

      <section className="space-y-1.5">
        <p className="lbl">Bemerkung fürs Lager <span className="font-normal normal-case text-ink3">(freiwillig)</span></p>
        <textarea value={bemerkung} onChange={(e) => setBemerkung(e.target.value)} maxLength={MAX_BEMERKUNG} rows={2} dir="auto" className="field" placeholder="z. B. Abholung 6:30 beim Tor" />
      </section>

      {fehler && <p className="text-sm font-semibold text-accent-deep" role="alert">{fehler}</p>}

      <div className="sticky bottom-3 z-10">
        <button type="button" disabled={laeuft} onClick={() => void speichern()} className="cta cta-good flex items-center justify-center gap-2 py-4 text-[17px] shadow-[0_10px_30px_-12px_rgba(0,0,0,0.35)]">
          <Check size={20} strokeWidth={2.2} aria-hidden="true" /><span>{liste ? 'Änderung senden' : 'An das Lager senden'}</span>
        </button>
      </div>
    </div>
  );
}
