import { useEffect, useRef, useState } from 'react';
import { Wisch } from '../../ui/Wisch';
import { Shell } from '../../ui/Shell';
import { Mitarbeiter } from './Mitarbeiter';
import { Teams } from './Teams';
import { Abwesenheiten } from './Abwesenheiten';
import { Kunden } from './Kunden';
import { Baustellen } from './Baustellen';
import { Demo } from './Demo';
import { Einstellungen } from './Einstellungen';
import { MaterialFavoriten } from './MaterialFavoriten';
import { funktion } from '../../lib/einstellungen';
import { istDemoFirma } from '../../lib/demo';

type Tab = 'mitarbeiter' | 'teams' | 'abwesenheiten' | 'kunden' | 'baustellen' | 'material' | 'einstellungen' | 'demo';

const TABS: [Tab, string][] = [
  ['mitarbeiter', 'Mitarbeitende'],
  ['teams', 'Teams'],
  ['abwesenheiten', 'Abwesenheiten'],
  ['kunden', 'Kunden'],
  ['baustellen', 'Baustellen'],
  ['material', 'Material'],
  ['einstellungen', 'Einstellungen'],
  ['demo', 'Demo'],
];

/** Der Demo-Tab ersetzt alle Bewegungsdaten — nur in Demo-Firmen (We-Plan), nie bei einem echten Betrieb. */
const tabsFuerFirma = (): [Tab, string][] => TABS
  .filter(([t]) => t !== 'demo' || istDemoFirma())
  // Favoriten der Materialliste (T-17): nur mit der Zusatzfunktion `funk_material`
  .filter(([t]) => t !== 'material' || funktion('material'));

/** Stammdaten — das, was die App braucht, bevor sie mit echten Leuten läuft. */
export function Verwaltung() {
  const tabs = tabsFuerFirma();
  const [tab, setTab] = useState<Tab>(() => {
    const t = location.hash.replace('#', '') as Tab;
    return tabs.some(([x]) => x === t) ? t : 'mitarbeiter';
  });

  // Am Handy ist die Reiter-Reihe wischbar — der gewählte Reiter soll sichtbar sein (z. B. nach #einstellungen)
  const aktiv = useRef<HTMLButtonElement>(null);
  useEffect(() => { aktiv.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [tab]);

  function wechseln(t: Tab) {
    setTab(t);
    history.replaceState(null, '', '#' + t);
  }

  return (
    <Shell zurueck breitAbPc>
      <div className="space-y-5">
        <header>
          <p className="lbl mb-0.5">Planung &amp; Daten</p>
          <h1 className="font-display text-2xl font-semibold">Verwaltung</h1>
          <p className="mt-1 text-sm text-ink3">Mitarbeitende, Teams, Abwesenheiten, Kunden und Baustellen — das, was die App braucht, bevor sie mit echten Leuten läuft.</p>
        </header>
        {/* Eine waagrecht wischbare Reihe statt drei Zeilen am Handy; scrollt nur in sich, nie die Seite */}
        {/* Weicher Rand und Pfeil, solange rechts noch Reiter kommen (T-36: «Demo» stand bei 1024 halb da) */}
        <Wisch className="-mx-1" innen="px-1">
          <div className="inline-flex schiene schiene-wisch" role="tablist">
          {tabs.map(([t, label]) => (
            <button key={t} ref={tab === t ? aktiv : undefined} type="button" role="tab" aria-selected={tab === t} onClick={() => wechseln(t)} className={'text-sm ' + (tab === t ? 'schiene-an' : '')}>
              {label}
            </button>
          ))}
          </div>
        </Wisch>
        {tab === 'mitarbeiter' && <Mitarbeiter />}
        {tab === 'teams' && <Teams />}
        {tab === 'abwesenheiten' && <Abwesenheiten />}
        {tab === 'kunden' && <Kunden />}
        {tab === 'baustellen' && <Baustellen />}
        {tab === 'material' && funktion('material') && <MaterialFavoriten />}
        {tab === 'einstellungen' && <Einstellungen />}
        {/* Am PC (T-30) nicht über die ganze Breite: ein Formular, keine Liste */}
        {tab === 'demo' && istDemoFirma() && <div className="lg:max-w-3xl"><Demo /></div>}
      </div>
    </Shell>
  );
}
