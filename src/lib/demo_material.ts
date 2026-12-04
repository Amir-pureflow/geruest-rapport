/**
 * Demo-Daten der Materialliste (T-17, 0064) — nur, wenn die Demo-Firma die Zusatzfunktion `funk_material` an hat
 * (`demoLaden` in demo.ts). Favoriten, die ein Gerüstbaulager wirklich führt, und Listen in allen Stadien:
 *   heute     — Team 1 angefangen (zwei Positionen bereit), Team 2 erledigt, Team 4 offen
 *   nächster Arbeitstag — Team 1 und Team 3 offen, eine mit Bemerkung
 *   gestern   — zwei erledigt (Reiter «Erledigt»)
 * Angelegt wie in der App: über `materialliste_speichern` und `material_abhaken` (die Datenbank erlaubt das dem Büro nur
 * in der Demo-Firma). Ohne Baustelle im Plan des Teams fällt die Liste weg.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { addTage, iso } from './datum';
import { tagWahl, type ListeFassung } from './material';
import type { DemoBetrieb, Protokoll } from './demo';

export const DEMO_FAVORITEN = [
  'Rahmen 2.0 m', 'Rahmen 1.0 m', 'Belag 3.0 m', 'Belag 2.5 m', 'Bordbrett 3.0 m', 'Geländer 3.0 m', 'Diagonale 3.0 m',
  'Spindel', 'Fussplatte', 'Gerüsthalter', 'Ringschrauben', 'Normalkupplungen', 'Drehkupplungen', 'Konsole 0.7 m',
  'Gerüstnetz', 'Durchstieg mit Leiter',
];

/** Positionen als «Menge|Bezeichnung», Menge leer = ohne. */
const VORLAGEN: { positionen: string[]; bemerkung?: string }[] = [
  { positionen: ['24|Rahmen 2.0 m', '30|Belag 3.0 m', '12|Geländer 3.0 m', '6|Diagonale 3.0 m', '40|Normalkupplungen'] },
  { positionen: ['10|Gerüsthalter', '10|Ringschrauben', '2 Rollen|Gerüstnetz'] },
  { positionen: ['8|Konsole 0.7 m', '16|Belag 2.5 m', '|Durchstieg mit Leiter'], bemerkung: 'Abholung 6:30 beim Tor, Lieferwagen 2' },
  { positionen: ['12|Spindel', '12|Fussplatte', '|Kantholz für Unterlage'] },
  { positionen: ['20|Bordbrett 3.0 m', '20|Drehkupplungen'] },
  { positionen: ['6|Rahmen 1.0 m', '4|Belag 3.0 m'] },
  { positionen: ['1|Bauzaun-Element Ersatz', '30|Normalkupplungen'] },
];

export interface DemoListe { fassung: ListeFassung; haken: 'offen' | 'angefangen' | 'erledigt' }

/** Deterministisch aus dem Demo-Betrieb: welche Listen, für wen, in welchem Stand. */
export function erzeugeDemoMaterial(d: DemoBetrieb, heute: Date, neueId: () => string = () => crypto.randomUUID()): DemoListe[] {
  const tage = tagWahl(heute);
  const heuteTag = tage.find((t) => t.wort === 'Heute')?.tag ?? null;
  const naechster = tage[tage.length - 1].tag;
  const gestern = iso(addTage(heute, -1));
  const teams = [...d.teams].sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de', { numeric: true }));
  const name = (teamId: string) => {
    const t = d.teams.find((x) => x.id === teamId);
    return d.mitarbeiter.find((m) => m.id === t?.chefmonteur_id)?.name;
  };
  const baustelleAm = (teamId: string, tag: string) => d.jahresplan.find((j) => j.team_id === teamId && j.von <= tag && j.bis >= tag)?.baustelle_id
    ?? d.jahresplan.find((j) => j.team_id === teamId)?.baustelle_id ?? null;

  const plan: { team: number; tag: string | null; vorlage: number; haken: DemoListe['haken'] }[] = [
    { team: 0, tag: heuteTag, vorlage: 0, haken: 'angefangen' },
    { team: 1, tag: heuteTag, vorlage: 1, haken: 'erledigt' },
    { team: 3, tag: heuteTag, vorlage: 3, haken: 'offen' },
    { team: 0, tag: naechster, vorlage: 4, haken: 'offen' },
    { team: 2, tag: naechster, vorlage: 2, haken: 'offen' },
    { team: 1, tag: gestern, vorlage: 5, haken: 'erledigt' },
    { team: 2, tag: gestern, vorlage: 6, haken: 'erledigt' },
  ];
  const aus: DemoListe[] = [];
  for (const p of plan) {
    const team = teams[p.team];
    if (!team || !p.tag) continue;
    const baustelle = baustelleAm(team.id, p.tag);
    if (!baustelle) continue;
    const v = VORLAGEN[p.vorlage];
    aus.push({
      haken: p.haken,
      fassung: {
        id: neueId(), baustelle_id: baustelle, team_id: team.id, tag: p.tag, bemerkung: v.bemerkung ?? null,
        positionen: v.positionen.map((z) => { const [m, b] = z.split('|'); return { id: neueId(), bezeichnung: b, menge: m || null }; }),
        ...(name(team.id) ? { erstellt_von_name: name(team.id)! } : {}),
      },
    });
  }
  return aus;
}

/** Favoriten und Listen in die Datenbank (nach `demoZuruecksetzen`). Fehlt 0064, wird übersprungen. */
export async function demoMaterialLaden(client: SupabaseClient, d: DemoBetrieb, log: Protokoll): Promise<number> {
  const fav = await client.from('material_favorit').insert(DEMO_FAVORITEN.map((bezeichnung, i) => ({ bezeichnung, reihenfolge: (i + 1) * 10 })));
  if (fav.error) {
    if (/material_favorit|schema cache|does not exist/i.test(fav.error.message)) { log('Materialliste übersprungen — Migration 0064 fehlt noch'); return 0; }
    throw new Error('material_favorit: ' + fav.error.message);
  }
  log(`material_favorit: ${DEMO_FAVORITEN.length}`);
  const listen = erzeugeDemoMaterial(d, new Date());
  for (const l of listen) {
    const { error } = await client.rpc('materialliste_speichern', { p: l.fassung });
    if (error) throw new Error('materialliste: ' + error.message);
    if (l.haken === 'erledigt') {
      const { error: e } = await client.rpc('material_abhaken', { p_liste: l.fassung.id, p_position: null, p_erledigt: true });
      if (e) throw new Error('material_abhaken: ' + e.message);
    } else if (l.haken === 'angefangen') {
      for (const p of l.fassung.positionen.slice(0, 2)) {
        const { error: e } = await client.rpc('material_abhaken', { p_liste: l.fassung.id, p_position: p.id, p_erledigt: true });
        if (e) throw new Error('material_abhaken: ' + e.message);
      }
    }
  }
  log(`materialliste: ${listen.length}`);
  return listen.length;
}
