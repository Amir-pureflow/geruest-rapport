/**
 * Bilder der Einführung «Neu in Rapporto» (T-21, zweite Fassung T-41): kleine Nachbauten der echten Bedienelemente —
 * dieselben Farben, Radien und Wörter wie auf der Seite, auf der man die Funktion findet. Stil A (T-34): ruhiger Grund,
 * weisse Karten mit feiner Linie, keine Verläufe in Flächen; nur die Hauptknöpfe (`.cta`) behalten Rot/Grün mit Verlauf
 * wie in der App. Keine Fotos, keine Symbole von der Stange. Jedes Bild bewegt sich einmal kurz (Haken setzen sich,
 * Zeilen erscheinen), «Weniger Bewegung» zeigt gleich den Endstand (index.css `.neu-*`).
 *
 * T-44: übernommen aus T-41 (Stil A, passt zum flachen Stil von main seit c41f4bd), ohne die Bilder zur Optik-Karte.
 *
 * Alles hier ist Schmuck: `aria-hidden`, nicht bedienbar. Baustellen und Namen bleiben deutsch (`data-bleibt-deutsch`),
 * Knopfwörter laufen durch die albanische Oberfläche wie auf der echten Seite.
 */
import type { CSSProperties, ReactNode } from 'react';
import {
  AlertTriangle, CalendarDays, Check, CheckCircle2, Clock, Download, FileText, Inbox, Mail, MessageCircle, Minus, Pause,
  PencilLine, Plus, Repeat, Send, Users, CloudRain, Wind,
} from 'lucide-react';
import type { NeuBild } from '../lib/neu';

/** Weisse Karte mit feiner Linie und leisem Schatten (wie `.card`, Konzept A) */
function Blatt({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div className={'neu-blatt relative rounded-gross border border-line bg-white shadow-[0_1px_2px_rgb(17_17_19/0.04),0_14px_32px_-20px_rgb(17_17_19/0.22)] ' + className} style={style}>{children}</div>;
}

/** Leise Beschriftung wie `.lbl`, nur kleiner */
const Klein = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <p className={'text-[10.5px] font-medium text-ink3 ' + className}>{children}</p>
);

/** Kontonummer wie `.knr` */
const Knr = ({ n }: { n: string }) => <span className="knr text-[10.5px]!">{n}</span>;

/** Feines Status-Etikett mit Punkt (wie in Regie und Posteingang) */
function Etikett({ ton, children, className = '' }: { ton: 'gruen' | 'bernstein' | 'blau' | 'grau' | 'rot'; children: ReactNode; className?: string }) {
  const farbe = { gruen: 'text-good-deep', bernstein: 'text-amber-deep', blau: 'text-steel', grau: 'text-ink3', rot: 'text-accent-deep' }[ton];
  const punkt = { gruen: 'bg-good', bernstein: 'bg-amber', blau: 'bg-steel', grau: 'bg-ink3', rot: 'bg-accent' }[ton];
  return (
    <span className={'inline-flex items-center gap-1.5 whitespace-nowrap text-[10.5px] font-semibold ' + farbe + ' ' + className}>
      <span className={'h-1.5 w-1.5 shrink-0 rounded-full ' + punkt} />{children}
    </span>
  );
}

/** Häkchen-Kästchen wie `Haken` (ui/Schalter.tsx): gewählt rot mit weissem Haken */
function HakenFeld({ an, v, gross = false }: { an: boolean; v?: number; gross?: boolean }) {
  const mass = gross ? 'h-[22px] w-[22px]' : 'h-[16px] w-[16px]';
  return an
    ? <span className={'haken haken-an neu-haken ' + mass + (v ? ' neu-v' + v : '')}><Check size={gross ? 14 : 11} strokeWidth={3} /></span>
    : <span className={'haken ' + mass} />;
}

/** Schritt-Nummer wie `ui/Schritt.tsx` */
const Nr = ({ n, fertig = false }: { n: number; fertig?: boolean }) => <span className={'nr scale-[0.8]' + (fertig ? ' nr-fertig' : '')}>{n}</span>;

/** Umschalter wie `Segment` (grau mit weissem gewähltem Teil) */
function Schiene({ teile, an, className = '' }: { teile: string[]; an: number; className?: string }) {
  return (
    <span className={'flex schiene schiene-klein text-[10.5px] ' + className}>
      {teile.map((t, i) => <button key={t} type="button" tabIndex={-1} className={'h-6! px-2! ' + (i === an ? 'schiene-an' : '')}>{t}</button>)}
    </span>
  );
}

/** Kennzahl-Karte im Kleinen (ui/Kennzahl.tsx): getöntes Symbol-Quadrat, Titel, grosse Zahl, Pille */
function MiniKennzahl({ ton, symbol: Symbol, titel, zahl, vor, pille, pilleTon, v }: {
  ton: 'blau' | 'bernstein' | 'gruen'; symbol: typeof Users; titel: string; zahl: string; vor?: string; pille?: string; pilleTon?: 'rot'; v: number;
}) {
  const flaeche = { blau: 'bg-steel-soft text-steel', bernstein: 'bg-amber-soft text-amber-deep', gruen: 'bg-good-soft text-good-deep' }[ton];
  const pilleFarbe = pilleTon === 'rot' ? 'bg-accent-soft text-accent-deep' : flaeche;
  return (
    <div className={'neu-auf neu-v' + v + ' min-w-0 rounded-mittel border border-line bg-white px-2 pb-1.5 pt-2'}>
      <p className="flex items-center gap-1 text-[9px] font-medium leading-none text-ink2">
        <span className={'grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[4px] ' + flaeche}><Symbol size={9} strokeWidth={2.4} /></span>
        <span className="truncate">{titel}</span>
      </p>
      <p className="mt-1.5 flex items-center justify-between gap-1">
        <span className="whitespace-nowrap font-semibold tabular-nums tracking-[-0.02em] text-ink">
          {vor && <span className="mr-0.5 text-[8.5px] font-medium text-ink3">{vor}</span>}<span className="text-[17px] leading-none">{zahl}</span>
        </span>
        {pille && <span className={'rounded-full px-1.5 py-px text-[8px] font-semibold ' + pilleFarbe}>{pille}</span>}
      </p>
    </div>
  );
}

/** Eine Unterschrift, die sich zieht (Strichlänge per pathLength=1) */
function Unterschrift({ className = '', d }: { className?: string; d: string }) {
  return (
    <svg viewBox="0 0 240 64" className={className} fill="none" aria-hidden="true">
      <path d={d} pathLength={1} className="neu-strich" stroke="#1a1917" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
const SIGNATUR_HUBER =
  'M10 44 C 14 18, 22 14, 24 40 C 26 58, 32 18, 38 20 C 44 22, 40 50, 48 48 C 56 46, 60 26, 66 30 C 72 34, 66 50, 76 48 ' +
  'C 86 46, 88 22, 94 24 C 100 26, 92 54, 104 50 C 114 46, 116 34, 124 38 C 132 42, 126 52, 136 48 C 150 42, 154 28, 164 32 ' +
  'C 174 36, 170 48, 182 44 C 198 38, 212 30, 232 26 M 58 56 C 104 52, 166 54, 226 46';
const SIGNATUR_KELLER =
  'M12 40 C 18 16, 26 20, 22 34 C 18 46, 34 30, 40 36 C 46 42, 52 22, 58 28 C 64 34, 58 46, 70 42 C 84 36, 86 20, 92 26 ' +
  'C 98 32, 94 44, 106 40 C 120 34, 124 24, 132 30 C 140 36, 136 46, 150 40 C 168 32, 186 30, 214 28';

// ── Büro: neu (T-23 bis T-36) ───────────────────────────────────────────────

/** Leitstand (T-27/T-32/T-33): Kennzahl-Karten und Wochentabelle mit «Freigeben» */
function BildLeitstand() {
  const reihen: { team: string; h: string[]; offen?: number; notiz?: boolean }[] = [
    { team: 'Team 1', h: ['8.4', '8.4', '8.4', '8.0', '–'] },
    { team: 'Team 2', h: ['8.4', '9.5', '8.4', '8.4', '–'], offen: 3 },
    { team: 'Team 3', h: ['8.0', '8.4', '10.2', '8.4', '–'], notiz: true },
  ];
  return (
    <div className="w-[316px] space-y-2">
      <div className="grid grid-cols-3 gap-1.5">
        <MiniKennzahl ton="blau" symbol={Users} titel="Teams heute" zahl="4" v={1} />
        <MiniKennzahl ton="bernstein" symbol={CheckCircle2} titel="Zur Freigabe" zahl="5" pille="offen" v={2} />
        <MiniKennzahl ton="gruen" symbol={Clock} titel="Überstunden" zahl="0" pille="erledigt" v={3} />
      </div>
      <Blatt className="overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-line px-2.5 py-1.5">
          <span className="text-[9.5px] text-ink2"><b className="font-semibold text-ink">5 Tage</b> ohne Hinweis warten auf dich</span>
          <span className="cta cta-good w-auto! shrink-0 rounded-[8px]! px-2! py-1! text-[9.5px]!">Alle 5 freigeben</span>
        </div>
        <div className="grid grid-cols-[44px_repeat(5,minmax(0,1fr))_66px] items-center gap-x-1 px-2.5 py-1 text-[8.5px] font-medium text-ink3">
          <span />
          {['Mo', 'Di', 'Mi', 'Do', 'Fr'].map((t, i) => (
            <span key={t} className="flex items-center justify-center gap-0.5">{i === 3 && <span className="h-1 w-1 rounded-full bg-accent" />}{t}</span>
          ))}
          <span />
        </div>
        {reihen.map((r, ri) => (
          <div key={r.team} className={'neu-auf neu-v' + (3 + ri * 2) + ' grid grid-cols-[44px_repeat(5,minmax(0,1fr))_66px] items-center gap-x-1 border-t border-line/70 px-2.5 py-1.5 ' + (r.offen ? 'bg-ground/70' : '')}>
            <span className="text-[9.5px] font-semibold text-ink2">{r.team}</span>
            {r.h.map((h, i) => (
              <span key={i} className={'relative grid h-5 place-items-center rounded-[5px] font-mono text-[9.5px] tabular-nums ' + (h === '–' ? 'text-ink3/60' : 'bg-surface-2/70 text-ink')}>
                {h}{r.notiz && i === 2 && <span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-amber" />}
              </span>
            ))}
            <span className="flex justify-end">
              {r.offen ? <span className="whitespace-nowrap rounded-[6px] bg-good-soft px-1.5 py-0.5 text-[9px] font-semibold text-good-deep">{r.offen} freigeben</span>
                : r.notiz ? <span className="whitespace-nowrap text-[9px] font-semibold text-amber-deep">1 Notiz</span>
                  : <span className="whitespace-nowrap text-[9px] font-semibold text-good-deep">✓ alles frei</span>}
            </span>
          </div>
        ))}
      </Blatt>
    </div>
  );
}

/** Regierapport erstellen ohne Meldung (T-31): Baustelle und Tag, Leute und Stunden, als Entwurf speichern */
function BildRegieErstellen() {
  const leute = [
    { name: 'Luan Berisha', fkt: 'Chefmonteur', h: '3.5' },
    { name: 'Arben Krasniqi', fkt: 'Gerüstbauer', h: '3.5' },
  ];
  return (
    <Blatt className="w-[300px] space-y-2.5 p-3.5">
      <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink"><Nr n={1} fertig />Baustelle und Tag</p>
      <div className="wahl px-2.5! py-2!">
        <span className="flex min-w-0 items-center gap-2">
          <span className="hak h-4! w-4!"><Check size={10} strokeWidth={3} /></span>
          <span className="min-w-0">
            <span className="block truncate text-[12px] font-semibold text-ink" data-bleibt-deutsch>Eigerplatz 5, Bern</span>
            <Knr n="903512" />
          </span>
        </span>
        <span className="aendern h-6! px-2! text-[10px]!">Ändern</span>
      </div>
      <Schiene teile={['Heute', 'Gestern', 'Vorgestern']} an={1} />
      <p className="flex items-center gap-1.5 pt-0.5 text-[11.5px] font-semibold text-ink"><Nr n={2} />Wer war dort?</p>
      <div className="space-y-1">
        {leute.map((p, i) => (
          <div key={p.name} className={'neu-auf neu-v' + (2 + i * 2) + ' flex items-center justify-between gap-2 rounded-mittel border border-line px-2.5 py-1.5'}>
            <span className="min-w-0">
              <span className="block truncate text-[11px] font-semibold text-ink" data-bleibt-deutsch>{p.name}</span>
              <span className="block text-[9.5px] text-ink3">{p.fkt}</span>
            </span>
            <span className="flex h-6 w-[52px] items-center justify-end rounded-klein border border-line-strong bg-white px-1.5 font-mono text-[10.5px] tabular-nums text-ink">{p.h} h</span>
          </div>
        ))}
      </div>
      <span className="cta neu-auf neu-v6 py-1.5! text-[11.5px]!">Als Entwurf speichern</span>
    </Blatt>
  );
}

/** Regierapporte als Tabelle (T-30/T-35): eine Kennzahl-Karte je Stand, darunter nach Stand gruppiert */
function BildRegieTabelle() {
  const zeilen = [
    { nr: '1042', bau: 'Eigerplatz 5', frist: 'verstrichen · 22.11.', betrag: "1'284.50", rot: true },
    { nr: '1047', bau: 'Viktoriastrasse 12', frist: 'bis Fr 11.12.', betrag: '631.50' },
    { nr: '1049', bau: 'Kramgasse 41', frist: 'bis Mo 14.12.', betrag: '476.00' },
  ];
  return (
    <div className="w-[316px] space-y-2">
      <div className="grid grid-cols-3 gap-1.5">
        <MiniKennzahl ton="bernstein" symbol={FileText} titel="Entwürfe" zahl="2" pille="offen" v={1} />
        <MiniKennzahl ton="blau" symbol={Send} titel="Beim Kunden" zahl="3" pille="Frist!" pilleTon="rot" v={2} />
        <MiniKennzahl ton="gruen" symbol={CheckCircle2} titel="Bestätigt" zahl="5" pille="bereit" v={3} />
      </div>
      <Blatt className="overflow-hidden pb-1">
        <p className="flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-[10px] font-semibold text-ink"><span className="h-[3px] w-3 rounded-full bg-steel" />Beim Kunden<span className="font-normal text-ink3">· 3</span></p>
        <div className="grid grid-cols-[28px_minmax(0,1fr)_84px_62px] gap-x-1.5 border-b border-line px-2.5 pb-1 text-[8.5px] font-medium text-ink3">
          <span>Nr.</span><span>Baustelle</span><span>Frist</span><span className="text-right">Betrag</span>
        </div>
        {zeilen.map((z, i) => (
          <div key={z.nr} className={'neu-auf neu-v' + (4 + i) + ' relative grid grid-cols-[28px_minmax(0,1fr)_84px_62px] items-center gap-x-1.5 border-b border-line/60 px-2.5 py-1.5 text-[9.5px] last:border-b-0 ' + (z.rot ? 'bg-accent-soft/40' : '')}>
            {z.rot && <span className="absolute inset-y-0 left-0 w-[2px] bg-accent" />}
            <span className="font-mono tabular-nums text-ink3">{z.nr}</span>
            <span className="truncate font-medium text-ink" data-bleibt-deutsch>{z.bau}</span>
            <span className={'flex items-center gap-1 whitespace-nowrap ' + (z.rot ? 'font-semibold text-accent-deep' : 'text-ink2')}>
              {z.rot && <span className="h-1 w-1 shrink-0 rounded-full bg-accent" />}{z.frist}
            </span>
            <span className="whitespace-nowrap text-right tabular-nums text-ink"><span className="text-[7.5px] text-ink3">Fr. </span>{z.betrag}</span>
          </div>
        ))}
      </Blatt>
    </div>
  );
}

/** Material-Board am PC (T-29): je Tag eine Spalte, jede Bestellung als Packliste */
function MiniPackliste({ team, kurz, ton, bau, knr, zeilen, erledigt, v }: {
  team: string; kurz: string; ton: string; bau: string; knr: string; zeilen: string[]; erledigt: number; v: number;
}) {
  const fertig = erledigt === zeilen.length;
  return (
    <div className={'neu-auf neu-v' + v + ' rounded-mittel border border-line bg-white p-2'}>
      <p className="flex items-center gap-1 text-[8.5px]">
        <span className={'grid h-3.5 w-3.5 place-items-center rounded-full text-[6.5px] font-bold text-white ' + ton}>{kurz}</span>
        <b className="font-semibold text-ink">{team}</b><span className="ml-auto tabular-nums text-ink3">6:40</span>
      </p>
      <p className="mt-1 truncate text-[9.5px] font-semibold leading-tight text-ink" data-bleibt-deutsch>{bau}</p>
      <Knr n={knr} />
      <span className="mt-1 block h-1 overflow-hidden rounded-full bg-surface-2"><span className={'block h-full rounded-full ' + (fertig ? 'bg-good' : 'bg-ink2')} style={{ width: `${(erledigt / zeilen.length) * 100}%` }} /></span>
      <div className="mt-1.5 space-y-1">
        {zeilen.map((z, i) => (
          <p key={z} className="flex items-center gap-1.5 text-[9px]">
            <HakenFeld an={i < erledigt} />
            <span className={'truncate ' + (i < erledigt ? 'text-ink3 line-through decoration-ink3/50' : 'text-ink')} data-bleibt-deutsch>{z}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

function BildMaterialBoard() {
  const spalten = [
    { wort: 'Heute', datum: 'Do 3.12.', karten: [
      { team: 'Team 2', kurz: 'T2', ton: 'bg-steel', bau: 'Marktgasse 8', knr: '903673', zeilen: ['12 Rahmen', '20 Beläge', '8 Konsolen'], erledigt: 3 },
    ] },
    { wort: 'Morgen', datum: 'Fr 4.12.', karten: [
      { team: 'Team 1', kurz: 'T1', ton: 'bg-good', bau: 'Eigerplatz 5', knr: '903512', zeilen: ['Netz 50 m', '6 Anker', 'Bordbretter'], erledigt: 1 },
    ] },
    { wort: 'Mo 7.12.', datum: '', karten: [
      { team: 'Team 4', kurz: 'T4', ton: 'bg-lila', bau: 'Kramgasse 41', knr: '903590', zeilen: ['10 Rahmen', '4 Leitern'], erledigt: 0 },
    ] },
  ];
  return (
    <Blatt className="w-[316px] bg-ground! p-2">
      <p className="flex items-baseline justify-between px-1 pb-1.5 text-[10px]">
        <b className="font-semibold text-ink">Materiallisten</b><span className="text-ink3">3 offen · 4 von 8 Positionen bereit</span>
      </p>
      <div className="grid grid-cols-3 gap-1.5">
        {spalten.map((s, si) => (
          <div key={s.wort} className="min-w-0 space-y-1.5">
            <p className="flex items-baseline gap-1 border-b border-line px-0.5 pb-1 text-[9.5px]"><b className="font-semibold text-ink">{s.wort}</b><span className="text-[8.5px] text-ink3">{s.datum}</span></p>
            {s.karten.map((k) => <MiniPackliste key={k.team} {...k} v={2 + si * 2} />)}
          </div>
        ))}
      </div>
    </Blatt>
  );
}

/** Zusatzauftrag über mehrere Tage (T-25) und die Tabelle am PC (T-26) */
function BildMehrereTage() {
  return (
    <div className="flex w-[300px] flex-col">
      <Blatt className="w-[268px] p-3.5">
        <p className="text-[11.5px] font-semibold text-ink">Wann?</p>
        <Schiene teile={['Ein Tag', 'Mehrere Tage']} an={1} className="mt-1.5 w-max" />
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[['Erster Tag', 'Mo 7.12.2026'], ['Letzter Tag', 'Fr 11.12.2026']].map(([l, d], i) => (
            <div key={l} className={'neu-auf neu-v' + (2 + i * 2)}>
              <Klein>{l}</Klein>
              <span className="mt-0.5 flex h-7 items-center gap-1.5 rounded-klein border border-line-strong bg-white px-2 text-[10.5px] text-ink"><CalendarDays size={11} className="text-ink3" />{d}</span>
            </div>
          ))}
        </div>
      </Blatt>
      <Blatt className="neu-auf neu-v6 relative z-10 -mt-3 ml-auto w-[236px] overflow-hidden">
        <div className="grid grid-cols-[minmax(0,1fr)_104px] gap-x-2 border-b border-line px-2.5 py-1 text-[8.5px] font-medium text-ink3"><span>Baustelle</span><span>Termin</span></div>
        {[['Eigerplatz 5', 'Mo 7.12. – Fr 11.12.'], ['Kramgasse 41', 'Mi 9.12.']].map(([b, t], i) => (
          <div key={b} className={'grid grid-cols-[minmax(0,1fr)_104px] items-center gap-x-2 border-b border-line/60 px-2.5 py-1.5 text-[9.5px] last:border-b-0 ' + (i === 0 ? 'bg-ground/70' : '')}>
            <span className="truncate font-medium text-ink" data-bleibt-deutsch>{b}</span>
            <span className="whitespace-nowrap tabular-nums text-ink2">{t}</span>
          </div>
        ))}
      </Blatt>
    </div>
  );
}

/** Posteingang am PC (T-23/T-24): Liste und Vorschau, «Als erledigt markieren» */
function BildPosteingang() {
  const liste = [
    { t: 'Rückfrage', s: 'Eigerplatz 5', an: true },
    { t: '3 neue Nachrichten', s: 'Kramgasse 41' },
    { t: 'Plan geändert', s: 'Team 2 · morgen' },
  ];
  return (
    <Blatt className="grid w-[316px] grid-cols-[118px_minmax(0,1fr)] overflow-hidden">
      <div className="border-r border-line py-1.5">
        <p className="px-2.5 pb-1 text-[8.5px] font-medium text-ink3">Heute</p>
        {liste.map((e) => (
          <div key={e.t} className={'relative px-2.5 py-1.5 ' + (e.an ? 'bg-surface-3/70' : '')}>
            {e.an && <span className="absolute inset-y-1 left-0 w-[2px] rounded-r-full bg-accent" />}
            <p className="truncate text-[9.5px] font-semibold text-ink">{e.t}</p>
            <p className="truncate text-[8.5px] text-ink3" data-bleibt-deutsch>{e.s}</p>
          </div>
        ))}
      </div>
      <div className="flex min-w-0 flex-col p-2.5">
        <p className="flex items-center gap-1 text-[8.5px] text-ink3"><Inbox size={10} />Regierapport 1042</p>
        <p className="mt-1 text-[11.5px] font-semibold leading-tight text-ink">Rückfrage vom Kunden</p>
        <p className="mt-1 text-[9.5px] leading-snug text-ink2" data-bleibt-deutsch>«Waren es wirklich drei Leute am Mittwoch?»</p>
        <p className="mt-1 text-[8.5px] text-ink3">Telefonisch geklärt</p>
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
          <span className="cta w-auto! rounded-[8px]! px-2! py-1! text-[9.5px]!">Zum Rapport</span>
          <span className="relative inline-grid">
            <span className="neu-weg neu-v4 col-start-1 row-start-1 whitespace-nowrap rounded-[8px] border border-line-strong bg-white px-2 py-1 text-[9.5px] font-semibold text-ink">Als erledigt markieren</span>
            <span className="neu-dazu neu-v4 col-start-1 row-start-1 flex items-center gap-1.5 self-center whitespace-nowrap text-[9.5px]">
              <span className="font-semibold text-good-deep">✓ Erledigt</span><span className="text-ink3 underline decoration-line-strong underline-offset-2">Rückgängig</span>
            </span>
          </span>
        </div>
      </div>
    </Blatt>
  );
}

function BildUnterschrift() {
  return (
    <div className="relative">
      <Blatt className="w-[272px] p-4 pb-7">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-ink">Regierapport 1042</p>
          <Etikett ton="gruen">bestätigt</Etikett>
        </div>
        <p className="mt-0.5 text-[11px] text-ink3" data-bleibt-deutsch>Eigerplatz 5, Bern</p>
        <Klein className="mt-3">Bestätigt durch</Klein>
        <Unterschrift className="-mb-1 h-[52px] w-full" d={SIGNATUR_HUBER} />
        <div className="border-t border-line pt-1.5">
          <p className="text-[12px] font-semibold text-ink" data-bleibt-deutsch>Marco Huber</p>
          <p className="text-[10px] leading-snug text-ink3">Digital unterschrieben am 03.12.2026, 14:32 Uhr</p>
        </div>
      </Blatt>
      <span className="neu-auf neu-v5 absolute -bottom-5 -right-5 inline-flex items-center gap-1.5 rounded-mittel border border-line-strong bg-white px-3 py-2 text-[12px] font-semibold text-ink shadow-[0_1px_2px_rgb(17_17_19/0.05),0_10px_22px_-12px_rgb(17_17_19/0.3)]">
        <Download size={13} strokeWidth={2.2} className="text-ink2" />PDF mit Unterschrift
      </span>
    </div>
  );
}

function BildNachtrag() {
  return (
    <Blatt className="w-[284px] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink">Nachtrag</p>
        <span className="relative inline-grid">
          <Etikett ton="grau" className="neu-weg neu-v4 col-start-1 row-start-1">wartet auf Unterschrift</Etikett>
          <Etikett ton="gruen" className="neu-dazu neu-v4 col-start-1 row-start-1 justify-end">unterschrieben</Etikett>
        </span>
      </div>
      <Klein className="mt-2.5">Was genau?</Klein>
      <p className="mt-1 rounded-mittel bg-surface-2 px-2.5 py-2 text-[11.5px] leading-snug text-ink2" data-bleibt-deutsch>Zusätzliche Lage an der Nordfassade, mit Bordbrettern.</p>
      <p className="mt-1.5 text-[10.5px] text-ink3">Gewünschter Termin · Mi 9.12.</p>
      <div className="mt-2.5 rounded-mittel border border-dashed border-line-strong px-2 pt-1">
        <Unterschrift className="h-[40px] w-full" d={SIGNATUR_KELLER} />
      </div>
      <p className="mt-1 text-[10.5px] text-ink3">Name in Druckschrift · <span className="font-semibold text-ink2" data-bleibt-deutsch>Sandra Keller</span></p>
      <span className="cta mt-2.5 py-2! text-[12px]!">Unterschreiben und bestätigen</span>
    </Blatt>
  );
}

function BildSerien() {
  const wochen = [
    { kw: 'KW 50', tage: ['7.', '8.', '9.', '10.', '11.'], feiertag: false },
    { kw: 'KW 51', tage: ['14.', '15.', '16.', '17.', '18.'], feiertag: false },
    { kw: 'KW 52', tage: ['21.', '22.', '23.', '24.', '25.'], feiertag: true },
  ];
  return (
    <Blatt className="w-[308px] p-3.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <p className="text-[12.5px] font-semibold text-ink">Team 4</p>
        <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[10.5px] font-semibold text-ink2"><Repeat size={11} strokeWidth={2.2} />Jede Woche · Fr</span>
      </div>
      <div className="mt-2 grid grid-cols-[34px_repeat(4,minmax(0,1fr))_minmax(0,2.1fr)] gap-x-1 gap-y-1.5 text-[9.5px] text-ink3">
        <span />
        {['Mo', 'Di', 'Mi', 'Do', 'Fr'].map((t) => <span key={t} className="text-center font-medium">{t}</span>)}
        {wochen.map((w, wi) => (
          <Zeile key={w.kw} kw={w.kw}>
            {w.tage.map((t, i) => {
              const fr = i === 4;
              if (fr && w.feiertag) {
                return (
                  <span key={t} className="neu-auf grid h-9 place-items-center rounded-klein bg-surface-2 px-0.5 text-center leading-tight text-ink3" style={{ animationDelay: `${0.25 + wi * 0.18}s` }}>
                    <span><span className="block text-[8.5px] font-semibold">Weihnachten</span><span className="block text-[8px]">ausgelassen</span></span>
                  </span>
                );
              }
              if (fr) {
                return (
                  <span key={t} className="neu-auf relative flex h-9 flex-col justify-center overflow-hidden rounded-klein border border-line bg-white pl-2 pr-1 text-left" style={{ animationDelay: `${0.25 + wi * 0.18}s` }}>
                    <span className="absolute inset-y-0 left-0 w-[3px] bg-steel" />
                    <span className="text-[9.5px] font-bold leading-none text-ink">13:00</span>
                    <span className="truncate text-[8.5px] font-semibold leading-tight text-ink2">Gerüstkontrolle</span>
                    <Repeat size={8} strokeWidth={2.4} className="absolute right-1 top-1 text-ink3/70" />
                  </span>
                );
              }
              return <span key={t} className="grid h-9 place-items-center rounded-klein border border-dashed border-line-strong/60 text-[9px] text-ink3/80">{t}</span>;
            })}
          </Zeile>
        ))}
      </div>
      <p className="mt-2.5 flex items-center gap-1.5 text-[10.5px] leading-snug text-amber-deep"><AlertTriangle size={11} className="shrink-0" />Fr 25.12. ist Weihnachten — wird ausgelassen.</p>
    </Blatt>
  );
}
function Zeile({ kw, children }: { kw: string; children: ReactNode }) {
  return (<><span className="self-center text-[9.5px] font-medium">{kw}</span>{children}</>);
}

/** Kleines gezeichnetes Baustellenfoto: Fassade mit Gerüst (Stiele, Lagen, Streben) — flache Flächen */
function GeruestFoto() {
  return (
    <svg viewBox="0 0 160 92" preserveAspectRatio="xMidYMid slice" className="block h-[84px] w-[200px] max-w-full" aria-hidden="true">
      <rect width="160" height="92" fill="#e4ebf2" />
      <rect x="30" y="20" width="100" height="72" fill="#e8dccb" />
      {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => <rect key={`${r}-${c}`} x={40 + c * 23} y={28 + r * 20} width="12" height="12" rx="1" fill="#c9d6e2" />))}
      <g stroke="#8a867e" strokeWidth="1.6" strokeLinecap="round">
        {[24, 52, 80, 108, 136].map((x) => <line key={x} x1={x} y1="14" x2={x} y2="92" />)}
        {[24, 44, 64, 84].map((y) => <line key={y} x1="24" y1={y} x2="136" y2={y} />)}
        <line x1="24" y1="84" x2="52" y2="64" strokeWidth="1.2" /><line x1="80" y1="64" x2="108" y2="44" strokeWidth="1.2" />
      </g>
      <g fill="#e0301e">{[44, 64, 84].map((y) => <rect key={y} x="24" y={y - 2.4} width="112" height="2.4" opacity="0.55" />)}</g>
    </svg>
  );
}

/** Blase wie im Chat (T-22): eigene dunkel, fremde weiss mit Linie; Absender mit Namen darüber */
function ChatBlase({ eigen, children, absender, zeit, v }: { eigen: boolean; children: ReactNode; absender?: string; zeit: string; v: number }) {
  return (
    <div className={'neu-auf neu-v' + v + ' flex flex-col ' + (eigen ? 'items-end' : 'items-start')}>
      {absender && <span className="mb-0.5 px-1 text-[10px] font-semibold text-ink2" data-bleibt-deutsch>{absender}</span>}
      <div className={'max-w-[88%] border px-2.5 py-1.5 text-[11.5px] leading-snug ' + (eigen ? 'rounded-[14px_14px_5px_14px] border-ink bg-ink text-[#f5f3ef]' : 'rounded-[14px_14px_14px_5px] border-line bg-white text-ink')}>
        {children}
        <span className={'mt-0.5 block text-right text-[9px] ' + (eigen ? 'text-white/60' : 'text-ink3')}>{zeit}</span>
      </div>
    </div>
  );
}

function PdfChip() {
  return (
    <span className="my-0.5 flex items-center gap-2 rounded-klein bg-white/10 py-0.5 pr-1">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-klein bg-white/15 text-white"><FileText size={13} /></span>
      <span className="min-w-0"><span className="block truncate text-[11px] font-semibold" data-bleibt-deutsch>Gerüstplan Etappe 2.pdf</span><span className="block text-[9.5px] text-white/60">PDF · 1.2 MB</span></span>
    </span>
  );
}

function ChatKopf() {
  return (
    <div className="space-y-1 border-b border-line px-3 pt-3">
      <p className="flex items-baseline gap-1.5 text-[12.5px] font-semibold text-ink" data-bleibt-deutsch>Eigerplatz 5, Bern <Knr n="903512" /></p>
      <span className="flex schiene schiene-flach gap-2.5! text-[10.5px]">
        <button type="button" tabIndex={-1} className="schiene-an h-6!">Nachrichten</button>
        <button type="button" tabIndex={-1} className="h-6!">Unterlagen</button>
      </span>
    </div>
  );
}

function BildChatBuero() {
  return (
    <Blatt className="w-[300px] overflow-hidden">
      <ChatKopf />
      <div className="space-y-2 bg-ground px-3 py-2.5">
        <ChatBlase eigen={false} absender="Team 2 · Luan Berisha" zeit="15:42" v={2}>
          <span className="-mx-1 mb-1 mt-0.5 block overflow-hidden rounded-klein"><GeruestFoto /></span>
          <span data-bleibt-deutsch>Nordseite steht, Anker gesetzt.</span>
        </ChatBlase>
        <ChatBlase eigen zeit="15:48" v={5}>
          <PdfChip />
          <span data-bleibt-deutsch>Danke! Hier der Plan für Etappe 2.</span>
        </ChatBlase>
      </div>
    </Blatt>
  );
}

function BildChatChef() {
  return (
    <Blatt className="w-[300px] overflow-hidden">
      <ChatKopf />
      <div className="space-y-2 bg-ground px-3 pb-2 pt-2.5">
        <ChatBlase eigen zeit="15:42" v={2}>
          <span className="-mx-1 mb-1 mt-0.5 block overflow-hidden rounded-klein"><GeruestFoto /></span>
          <span data-bleibt-deutsch>Nordseite steht, Anker gesetzt.</span>
        </ChatBlase>
        <ChatBlase eigen={false} absender="Büro · Marco Huber" zeit="15:48" v={5}>
          <span data-bleibt-deutsch>Danke! Der Plan für Etappe 2 liegt unter Unterlagen.</span>
        </ChatBlase>
      </div>
      <div className="neu-auf neu-v7 flex gap-1.5 overflow-hidden border-t border-line px-3 py-2">
        {['Verstanden', 'Erledigt', 'Wir sind unterwegs'].map((t) => (
          <span key={t} className="shrink-0 rounded-full border border-line bg-white px-2.5 py-1 text-[10.5px] font-semibold text-ink2">{t}</span>
        ))}
      </div>
    </Blatt>
  );
}

/** Gezeichneter Kartenausschnitt (hell wie die swisstopo-Basiskarte): Strassen, Aare, Park */
function KarteGrund() {
  return (
    <svg viewBox="0 0 300 196" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="300" height="196" fill="#f2efe9" />
      <path d="M-10 150 C 50 120, 90 170, 150 140 S 250 110, 320 140 L 320 196 L -10 196 Z" fill="#dcebf7" />
      <path d="M-10 150 C 50 120, 90 170, 150 140 S 250 110, 320 140" fill="none" stroke="#c4dbef" strokeWidth="1.5" />
      <path d="M196 18 C 236 8, 276 30, 268 62 C 260 90, 214 86, 200 66 C 188 50, 176 26, 196 18 Z" fill="#e2efdf" />
      <g stroke="#ffffff" strokeLinecap="round" fill="none">
        <path d="M-10 70 L 320 46" strokeWidth="9" /><path d="M70 -10 L 104 206" strokeWidth="7" /><path d="M150 -10 C 160 60, 170 100, 214 206" strokeWidth="6" />
        <path d="M-10 108 L 140 96 L 320 92" strokeWidth="5" /><path d="M230 -10 L 246 206" strokeWidth="4" />
      </g>
      <g fill="#e6e1d8">
        {[[20, 20, 34, 24], [118, 18, 22, 20], [20, 80, 30, 14], [176, 70, 24, 16], [112, 110, 22, 18], [262, 96, 30, 22]].map(([x, y, w, h]) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx="2" />)}
      </g>
    </svg>
  );
}

function TeamPunkt({ x, y, text, v, ton, pause = false }: { x: number; y: number; text: string; v: number; ton: string; pause?: boolean }) {
  return (
    <span className={'neu-auf neu-v' + v + ' absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center'} style={{ left: x, top: y }}>
      <span className={'mb-1 whitespace-nowrap rounded-full border border-line bg-white px-2 py-0.5 text-[10px] font-semibold ' + (pause ? 'text-amber-deep' : 'text-ink')}>{text}</span>
      <span className="relative grid h-3.5 w-3.5 place-items-center">
        {!pause && <span className={'neu-puls absolute inset-0 rounded-full opacity-40 ' + ton} />}
        <span className={'relative h-3.5 w-3.5 rounded-full border-2 border-white shadow-[0_1px_4px_rgb(17_17_19/0.3)] ' + (pause ? 'bg-ink3' : ton)} />
      </span>
    </span>
  );
}

function BildStandortBuero() {
  return (
    <Blatt className="h-[196px] w-[300px] overflow-hidden">
      <KarteGrund />
      <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-1 text-[10.5px] font-semibold text-ink">
        <span className="h-2 w-2 rounded-full bg-good" />Live-Standort · heute
      </span>
      <span className="absolute grid h-6 w-6 place-items-center rounded-klein border-2 border-white bg-ink text-white" style={{ left: 30, top: 42 }}>
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round"><path d="M4 11 12 4l8 7v9H4z" /></svg>
      </span>
      <TeamPunkt x={118} y={70} text="Team 2 · vor 3 Min." v={2} ton="bg-good" />
      <TeamPunkt x={226} y={112} text="Team 1 · vor 1 Min." v={4} ton="bg-steel" />
      <TeamPunkt x={86} y={150} text="Team 4 · pausiert" v={6} ton="bg-lila" pause />
    </Blatt>
  );
}

function BildNachfrage() {
  return (
    <Blatt className="w-[300px] overflow-hidden p-4 pl-5">
      <span className="absolute bottom-4 left-0 top-4 w-[3px] rounded-r-full bg-accent" />
      <p className="text-[13.5px] font-semibold text-ink">Frist seit 3 Tagen abgelaufen</p>
      <p className="mt-0.5 text-[11.5px] text-ink3">Der Kunde hat weder bestätigt noch zurückgefragt.</p>
      <div className="mt-3 flex items-center gap-3">
        <span className="cta cta-accent w-auto! px-3.5! py-2! text-[11.5px]!">Nochmals nachfragen</span>
        <span className="link text-[11.5px]">Per WhatsApp</span>
      </div>
      <p className="mt-2 text-[10px] text-ink3" data-bleibt-deutsch>Mail an bauleitung@keller-bau.ch mit neuer Frist.</p>
      <p className="neu-auf neu-v6 mt-2.5 flex items-center gap-1.5 border-t border-line pt-2 text-[11px] font-semibold text-good-deep"><Check size={13} strokeWidth={2.6} />Nachfrage gesendet — Frist bis Fr 11.12.</p>
    </Blatt>
  );
}

function BildBetrag() {
  return (
    <Blatt className="w-[304px] p-4">
      <Klein>Positionen</Klein>
      <div className="mt-1 divide-y divide-line/70">
        <Position text="Gerüstbauer · 7.0 h" betrag="Fr. 476.00" pille />
        <Position text="Lieferwagen" betrag="Fr. 95.00" />
        <div className="flex items-center justify-between gap-2 py-1.5 text-[11.5px]">
          <span className="min-w-0 truncate text-ink">Etappenzuschlag</span>
          <span className="flex flex-col items-end">
            <span className="neu-feld flex h-7 w-[92px] items-center justify-end rounded-klein border border-ink/40 bg-white px-2 font-mono text-[11.5px] tabular-nums text-ink ring-2 ring-ink/5">60.50<span className="ki-cursor ml-px h-3! w-[1.5px]!" /></span>
            <span className="neu-auf neu-v6 mt-0.5 text-[9.5px] text-ink3">angepasst</span>
          </span>
        </div>
      </div>
      <div className="mt-1 flex items-center justify-between border-t border-line pt-2 text-[12.5px] font-semibold">
        <span>Total</span><span className="font-mono tabular-nums">Fr. 631.50</span>
      </div>
    </Blatt>
  );
}
function Position({ text, betrag, pille = false }: { text: string; betrag: string; pille?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5 text-[11.5px]">
      <span className="min-w-0 truncate text-ink">{text}</span>
      <span className="flex items-center gap-2.5">
        {pille && (
          <span className="inline-flex h-6 items-stretch overflow-hidden rounded-full border border-line bg-white">
            <span className="grid w-6 place-items-center text-ink3"><Minus size={11} strokeWidth={2.2} /></span>
            <span className="w-px bg-line" />
            <span className="grid w-6 place-items-center text-ink3"><Plus size={11} strokeWidth={2.2} /></span>
          </span>
        )}
        <span className="w-[92px] px-2 text-right font-mono tabular-nums underline decoration-line-strong decoration-dotted underline-offset-4">{betrag}</span>
      </span>
    </div>
  );
}

// ── Chefmonteur ─────────────────────────────────────────────────────────────

/** Startseite Chefmonteur «Vom Kunden bestellt» mit Zeitraum (T-25) */
function BildAuftragChef() {
  const auftraege = [
    { was: 'Zusätzliche Lage', wer: 'Sandra Keller', wann: 'für 7.12.–11.12.', bau: 'Eigerplatz 5, Bern', knr: '903512', neu: true },
    { was: 'Netz montieren', wer: 'Peter Graf', wann: 'für 9.12.', bau: 'Kramgasse 41, Bern', knr: '903590' },
  ];
  return (
    <div className="w-[292px] rounded-gross border border-line bg-ground p-3">
      <p className="lbl mb-1.5! text-[10px]!">Vom Kunden bestellt</p>
      <div className="space-y-1.5">
        {auftraege.map((a, i) => (
          <Blatt key={a.was} className="px-3 py-2.5">
            <p className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate text-[11.5px]"><b className="font-semibold text-ink">{a.was}</b><span className="text-ink3" data-bleibt-deutsch> · {a.wer}</span></span>
            </p>
            <p className={'neu-auf neu-v' + (2 + i * 3) + ' mt-1 inline-flex items-center gap-1 whitespace-nowrap rounded-klein text-[10.5px] ' + (a.neu ? 'bg-surface-2 px-1.5 py-0.5 font-semibold text-ink' : 'text-ink3')}>
              <CalendarDays size={11} className="text-ink3" />{a.wann}
            </p>
            <p className="mt-1 flex items-baseline gap-1.5 truncate text-[10.5px] text-ink3" data-bleibt-deutsch><Knr n={a.knr} />{a.bau}</p>
          </Blatt>
        ))}
      </div>
    </div>
  );
}

/** Startseite Chefmonteur: Korrekturen des Bauführers als kleine Tabelle unter dem Tag */
function BildKorrekturChef() {
  const tage = [
    { tag: 'Di', datum: '1.12.', bau: 'Eigerplatz 5', h: '8.4', korr: [] as { name: string; alt: string; neu: string; grund: string }[] },
    { tag: 'Mi', datum: '2.12.', bau: 'Viktoriastrasse 12', h: '9.0', korr: [
      { name: 'Luan', alt: '9.5', neu: '9.0', grund: 'Pause abgezogen' },
      { name: 'Arben', alt: '9.5', neu: '9.0', grund: 'Pause abgezogen' },
    ] },
    { tag: 'Do', datum: '3.12.', bau: 'Kramgasse 41', h: '8.4', korr: [] },
  ];
  return (
    <Blatt className="w-[296px] p-3">
      <p className="text-[12px] font-semibold text-ink">Diese Woche</p>
      <div className="mt-1.5 divide-y divide-line/70">
        {tage.map((t, i) => (
          <div key={t.tag} className="py-1.5">
            <div className="flex items-center gap-2 text-[11px]">
              <span className="w-[54px] shrink-0 text-ink2"><b className="font-semibold text-ink">{t.tag}</b> {t.datum}</span>
              <span className="min-w-0 flex-1 truncate text-ink" data-bleibt-deutsch>{t.bau}</span>
              <span className="font-mono tabular-nums text-ink2">{t.h} h</span>
              <CheckCircle2 size={14} className="shrink-0 text-good" />
            </div>
            {t.korr.length > 0 && (
              <div className={'neu-auf neu-v' + (3 + i) + ' ml-[62px] mt-1 rounded-mittel bg-surface-2/70 px-2 py-1 text-[10px]'}>
                <p className="mb-0.5 flex items-center gap-1 text-[8.5px] font-semibold uppercase tracking-[.06em] text-ink3"><PencilLine size={9} /><span>Vom Bauführer korrigiert</span></p>
                {t.korr.map((k) => (
                  <div key={k.name} className="flex items-baseline gap-1.5 py-px">
                    <span className="w-9 shrink-0 truncate font-medium text-ink2" data-bleibt-deutsch>{k.name}</span>
                    <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-ink3">{k.alt} → <b className="font-semibold text-amber-deep">{k.neu}</b> h</span>
                    <span className="min-w-0 truncate text-ink3">{k.grund}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </Blatt>
  );
}

const MATERIAL = [
  { text: 'Rahmen 2.0 m', menge: '12' },
  { text: 'Beläge 3.07 m', menge: '20' },
  { text: 'Konsolen 0.73 m', menge: '8' },
  { text: 'Bordbretter', menge: '' },
];

function BildMaterialChef() {
  return (
    <Blatt className="w-[292px] p-4">
      <Schiene teile={['Heute', 'Morgen']} an={1} className="w-max" />
      <p className="mt-2.5 flex items-baseline gap-1.5 text-[12px] font-semibold text-ink" data-bleibt-deutsch><Knr n="903673" />Viktoriastrasse 12</p>
      <div className="mt-2 space-y-1.5">
        {MATERIAL.slice(0, 3).map((m, i) => (
          <div key={m.text} className={'neu-auf neu-v' + (1 + i * 2) + ' flex items-center gap-2'}>
            <span className="grid h-7 w-10 shrink-0 place-items-center rounded-klein border border-line-strong font-mono text-[11px] tabular-nums text-ink">{m.menge}</span>
            <span className="min-w-0 flex-1 truncate rounded-klein border border-line-strong px-2 py-1 text-[11.5px] text-ink" data-bleibt-deutsch>{m.text}</span>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {['Netz', 'Bordbretter', 'Anker'].map((t) => (
          <span key={t} className="pille pille-plus px-2! py-0.5! text-[10.5px]!"><span className="pille-icon h-4! w-4!"><Plus size={10} strokeWidth={2.6} /></span><span data-bleibt-deutsch>{t}</span></span>
        ))}
      </div>
      <span className="cta mt-3 inline-flex items-center justify-center gap-1.5 py-2! text-[12px]!"><Check size={14} strokeWidth={2.4} />An das Lager senden</span>
    </Blatt>
  );
}

function BildStandortChef() {
  return (
    <Blatt className="w-[292px] overflow-hidden">
      <div className="flex h-10 items-center gap-2 border-b border-line px-3">
        <span className="marke h-5 w-5 rounded-[6px]!" />
        <span className="text-[12px] font-semibold tracking-[-0.02em]">Rapport<span className="wortmarke-akzent">o</span></span>
      </div>
      <div className="neu-auf neu-v2 flex items-center gap-2 border-b border-line bg-white px-3 py-2 text-[11px]">
        <span className="neu-gruen-puls" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">Standort wird geteilt (Arbeitszeit)</span>
          <span className="block text-[9.5px] text-ink3"><span>bis 18:00</span> · <span>Nicht mehr teilen</span></span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-klein border border-line-strong bg-white px-2 py-0.5 text-[10px] font-semibold text-ink2"><Pause size={10} />Pausieren</span>
      </div>
      <div className="space-y-2 bg-ground p-3">
        <div className="rounded-mittel border border-line bg-white p-2.5">
          <p className="text-[10px] font-medium text-ink3">Heute</p>
          <p className="text-[12.5px] font-semibold text-ink" data-bleibt-deutsch>Eigerplatz 5, Bern</p>
          <div className="mt-2 h-1.5 w-2/3 rounded-full bg-surface-2" /><div className="mt-1.5 h-1.5 w-1/2 rounded-full bg-surface-2" />
        </div>
      </div>
    </Blatt>
  );
}

// ── Lager ───────────────────────────────────────────────────────────────────

/** Lieferschein am Handy (T-29): Tag blättern, je Baustelle ein Blatt, grosse Abhak-Zeilen, «Alles bereit» */
function BildMaterialLager() {
  const erledigt = [true, true, false, false];
  return (
    <div className="relative w-[268px]">
      <div className="mb-2 flex items-center gap-1.5">
        {[['Heute', 'Do 3.12.', true], ['Morgen', 'Fr 4.12.', false], ['Mo', '7.12.', false]].map(([w, d, an]) => (
          <span key={w as string} className={'flex flex-col rounded-mittel border px-2.5 py-1 text-[10px] leading-tight ' + (an ? 'border-ink bg-white' : 'border-line bg-white/60 text-ink3')}>
            <b className={'font-semibold ' + (an ? 'text-ink' : '')}>{w}</b><span className="text-[9px] text-ink3">{d}</span>
          </span>
        ))}
      </div>
      <Blatt className="p-3.5">
        <p className="text-[13px] font-semibold leading-tight text-ink" data-bleibt-deutsch>Viktoriastrasse 12, Bern</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-ink3"><Knr n="903673" /><span>Team 2 · 6:40</span></p>
        <div className="mt-2 divide-y divide-line/70">
          {MATERIAL.map((m, i) => (
            <div key={m.text} className="flex h-9 items-center gap-2.5">
              <HakenFeld an={erledigt[i]} v={2 + i * 2} gross />
              <span className={'flex min-w-0 flex-1 items-baseline gap-2 text-[12px] ' + (erledigt[i] ? 'text-ink3 line-through decoration-ink3/50' : 'text-ink')} data-bleibt-deutsch>
                <span className="w-5 shrink-0 text-right font-mono tabular-nums text-ink3">{m.menge}</span>{m.text}
              </span>
            </div>
          ))}
        </div>
        <span className="cta cta-good mt-2.5 inline-flex items-center justify-center gap-1.5 py-2! text-[12px]!"><Check size={14} strokeWidth={2.4} />Alles bereit · Team 2</span>
      </Blatt>
      <div className="neu-auf neu-v7 absolute -right-7 top-14 w-[132px] rounded-mittel border border-line bg-white p-1 text-[11px] shadow-[0_12px_26px_-14px_rgb(17_17_19/0.35)]">
        <p className="flex items-center gap-2 rounded-klein px-2 py-1.5 text-ink"><Mail size={12} className="text-ink3" />Per Mail</p>
        <p className="flex items-center gap-2 rounded-klein bg-surface-2 px-2 py-1.5 text-ink"><MessageCircle size={12} className="text-ink3" />Per WhatsApp</p>
      </div>
    </div>
  );
}

/** Das Bild zur Karte. */
/** Bautagebuch (T-69): Deckblatt mit Kennzahlen, darunter ein Sturmtag — und der Knopf «PDF herunterladen» */
function BildBautagebuch() {
  const tage = [
    { d: 'Mi 2.12.', w: <CloudRain size={11} className="text-steel" />, t: 'Team 3 · 24.0 h', warn: false },
    { d: 'Do 3.12.', w: <Wind size={11} className="text-accent-deep" />, t: 'Sturm, Böen 96 km/h', warn: true },
    { d: 'Fr 4.12.', w: <CloudRain size={11} className="text-steel" />, t: 'Team 3 eingeplant · keine Meldung', warn: false },
  ];
  return (
    <div className="flex w-[300px] flex-col">
      <Blatt className="w-[272px] p-3.5">
        <p className="text-[8.5px] font-bold uppercase tracking-[0.08em] text-accent">Bautagebuch</p>
        <p className="mt-0.5 text-[13px] font-bold text-ink" data-bleibt-deutsch>Kirchenfeldstrasse 12</p>
        <p className="text-[10px] text-ink3">23.11.2026 – 04.12.2026</p>
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {[['9', 'Arbeitstage'], ['216.0', 'Personen-h'], ['1', 'Sturmtag']].map(([z, l], i) => (
            <div key={l} className={'neu-auf neu-v' + (2 + i) + ' rounded-klein bg-surface-2/80 px-2 py-1.5'}>
              <p className={'text-[13px] font-bold leading-none tabular-nums ' + (i === 2 ? 'text-accent-deep' : 'text-ink')}>{z}</p>
              <p className="mt-1 text-[8.5px] text-ink2">{l}</p>
            </div>
          ))}
        </div>
        <div className="mt-2 space-y-1">
          {tage.map((x, i) => (
            <div key={x.d} className={'neu-auf neu-v' + (5 + i) + ' flex items-center gap-1.5 rounded-klein px-2 py-1 text-[9.5px] ' + (x.warn ? 'bg-amber-soft font-semibold text-amber-deep' : 'bg-surface-2/50 text-ink2')}>
              <span className="w-[42px] shrink-0 font-semibold text-ink">{x.d}</span>{x.w}<span className="truncate">{x.t}</span>
            </div>
          ))}
        </div>
      </Blatt>
      <span className="neu-auf neu-v8 cta cta-accent relative z-10 -mt-3 ml-auto inline-flex h-8! w-auto! items-center gap-1.5 px-3! text-[11px]!"><Download size={12} /> PDF herunterladen</span>
    </div>
  );
}

export function NeuBildAnzeige({ bild }: { bild: NeuBild }) {
  switch (bild) {
    case 'leitstand': return <BildLeitstand />;
    case 'regie-erstellen': return <BildRegieErstellen />;
    case 'regie-tabelle': return <BildRegieTabelle />;
    case 'material-board': return <BildMaterialBoard />;
    case 'mehrere-tage': return <BildMehrereTage />;
    case 'posteingang': return <BildPosteingang />;
    case 'unterschrift': return <BildUnterschrift />;
    case 'nachtrag': return <BildNachtrag />;
    case 'serien': return <BildSerien />;
    case 'chat-buero': return <BildChatBuero />;
    case 'standort-buero': return <BildStandortBuero />;
    case 'nachfrage': return <BildNachfrage />;
    case 'betrag': return <BildBetrag />;
    case 'auftrag-chef': return <BildAuftragChef />;
    case 'korrektur-chef': return <BildKorrekturChef />;
    case 'material-chef': return <BildMaterialChef />;
    case 'chat-chef': return <BildChatChef />;
    case 'standort-chef': return <BildStandortChef />;
    case 'material-lager': return <BildMaterialLager />;
    case 'bautagebuch': return <BildBautagebuch />;
  }
}
