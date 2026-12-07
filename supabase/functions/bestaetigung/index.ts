// Kundenlink — bewusst OHNE JWT (verify_jwt false): Die Bauleitung hat kein Konto.
// Auth läuft über den unerratbaren link_token (UUID, unique auf regierapport).
// GET  ?token=…        → Rapport, Positionen, Fotos (signierte Links, 1 h) + protokolliert 'link_geklickt'
// POST {token, aktion} → 'bestaetigt' | 'rueckfrage' + Protokoll
//
// Quelle der Wahrheit ist DIESE Datei im Repo. Deploy: Supabase-MCP `deploy_edge_function`
// (verify_jwt: false!) oder `supabase functions deploy bestaetigung --no-verify-jwt`.
//
// Seit 13.10.2026: bestätigen/zurückfragen nur, solange der Rapport beim Kunden ist (versendet, Rückfrage, Frist
// abgelaufen) — nicht im Entwurf, auch nicht nach «zurück auf Entwurf». Kommentar höchstens 2000 Zeichen.
// Seit 28.11.2026 (Prüfung): Positionen nur nach Tarifklasse, ohne Namen der Mitarbeitenden (wie das PDF); Total aus
// den Zeilen, auf 5 Rappen gerundet; Bestätigen nur, wenn der Stand in DERSELBEN Änderung noch «beim Kunden» ist —
// die Datenbank hält den bestätigten Betrag fest und sperrt danach Betrag und Positionen (Migration 0056).
// Fotos und PDF nur aus den Ordnern dieses Rapports bzw. seiner Meldung (siehe ../_shared/zugang.ts).
// Seit 03.12.2026 (T-8, Migration 0062): Hat die Firma DES RAPPORTS Regie und den Schalter `funk_unterschrift`, verlangt
// das Bestätigen eine Unterschrift (PNG, höchstens 200 KB, echt geprüft) und den Namen in Druckschrift. Entschieden wird
// hier auf dem Server — der Kunde ist nicht angemeldet, der Schalter der App gilt für ihn nicht. Reihenfolge: prüfen →
// Bild hochladen (eigener Name je Versuch, nie überschreiben) → Stand, Name und Pfad in EINER bedingten Änderung. Scheitert
// das Hochladen, ändert sich nichts; scheitert die Änderung, bleibt nur eine unbenutzte Datei liegen (nie löschen, Regel #8).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { pfadPasst } from '../_shared/zugang.ts';
import { bestaetigtPdfPfad, rapportPdfErzeugen } from '../_shared/rapport_pdf.ts';
import { gruppieren, totalAusZeilen, type Position } from '../_shared/tarifklassen.ts';
import { landDerFirma } from '../_shared/land.ts';
import { ABGELAUFEN_TEXT, linkAbgelaufen } from '../_shared/linkfrist.ts';
import { arbeitstagLaden, arbeitstagWaehlen } from '../_shared/arbeitstag.ts';
import { nameBereinigen, namePruefen, unterschriftPfad, unterschriftPruefen, unterschriftTinte, unterschriftVerlangt } from '../_shared/unterschrift.ts';

/** In diesen Ständen liegt der Rapport beim Kunden — nur dann zählt seine Antwort. */
const BEIM_KUNDEN = ['versendet', 'rueckfrage', 'frist_abgelaufen'];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function antwort(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

type Supa = ReturnType<typeof createClient>;

/** Allgemeine Texte für den Kunden — nie interne Fehlermeldungen (Härtung nach der Prüfung T-8). */
const UNGUELTIG_TEXT = 'Ungültige Anfrage.';
const SPAETER_TEXT = 'Bitte später nochmals versuchen.';
const FEHLER_TEXT = 'Das hat nicht geklappt — bitte später nochmals versuchen.';

/** Abfrage gescheitert, aber nicht wegen einer fehlenden Spalte → nicht raten, sondern 503 (Härtung T-8). */
class NichtErreichbar extends Error {}

/** Fehlt die Spalte (Migration noch nicht eingespielt)? Nur dann gilt das alte Verhalten. */
function spalteFehlt(e: { code?: string; message?: string } | null): boolean {
  return !!e && (e.code === '42703' || e.code === 'PGRST204' || /column .* does not exist/i.test(e.message ?? ''));
}

/**
 * Unterschrift für diesen Rapport: verlangt? schon geleistet (Name)? Getrennt abgefragt, damit der Link ohne 0061/0062
 * weiterläuft wie bisher — fehlt eine Spalte, gilt «keine Unterschrift verlangt». Scheitert eine Abfrage aus einem
 * anderen Grund (Netz, Datenbank), wird NICHT stillschweigend ohne Unterschrift bestätigt: `NichtErreichbar` → 503.
 */
async function unterschriftStand(supa: Supa, rapportId: string, firmaId: string | null): Promise<{ verlangt: boolean; von: string | null }> {
  const [{ data: f, error: e1 }, { data: u, error: e2 }] = await Promise.all([
    firmaId ? supa.from('firma').select('modus_erfassung, funk_unterschrift').eq('id', firmaId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    supa.from('regierapport').select('unterschrieben_von').eq('id', rapportId).maybeSingle(),
  ]);
  if (e1 && !spalteFehlt(e1)) throw new NichtErreichbar('firma: ' + e1.message);
  if (e2 && !spalteFehlt(e2)) throw new NichtErreichbar('regierapport: ' + e2.message);
  if (e2) return { verlangt: false, von: null }; // 0062 fehlt: nichts, wo die Unterschrift hin könnte
  const von = (u as { unterschrieben_von?: string | null } | null)?.unterschrieben_von ?? null;
  return { verlangt: !e1 && unterschriftVerlangt(f as { modus_erfassung?: string; funk_unterschrift?: boolean } | null), von };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const supa = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  try {
    if (req.method === 'GET') {
      const token = new URL(req.url).searchParams.get('token');
      if (!token) return antwort(400, { fehler: 'token fehlt' });
      const { data: r } = await supa
        .from('regierapport')
        .select('id, firma_id, nummer, status, betrag_rappen, bestaetigt_betrag_rappen, bestaetigt_am, versendet_am, frist_bis, empfaenger_email, tagesmeldung_id, beschrieb, pdf_pfad, baustelle:baustelle_id(bezeichnung, konto_nr), tagesmeldung:tagesmeldung_id(datum, client_uuid)')
        .eq('link_token', token)
        .single();
      if (!r) return antwort(404, { fehler: 'Dieser Link ist ungültig.' });
      // Land der Firma (0075, T-54): die Seite zeigt damit «Stundenlohnzettel» und Euro; ohne Spalte CH
      const land = await landDerFirma(supa as never, (r as { firma_id?: string | null }).firma_id ?? null);
      // Im Entwurf (Büro überarbeitet nach einer Rückfrage) keine Beträge, Positionen, Fotos oder PDF — der Kunde sah
      // sonst den halbfertigen Zwischenstand über den alten Link (Prüfung 28.11.2026). Er bekommt den Rapport neu per Mail.
      if (r.status === 'entwurf') {
        return antwort(200, { status: 'entwurf', nummer: (r as { nummer?: string | null }).nummer ?? null, land });
      }
      // 60 Tage nach Versand bzw. 30 Tage nach Bestätigung (Entscheid Amir 28.11.2026) — dann nichts mehr zeigen
      if (linkAbgelaufen(r as { status: string; versendet_am: string | null; bestaetigt_am?: string | null }, Date.now())) {
        return antwort(410, { fehler: ABGELAUFEN_TEXT, land }); // E-49: auch der Fehler in den Begriffen der Firma
      }
      await supa.from('zustellung_log').insert({
        regierapport_id: r.id,
        an: r.empfaenger_email ?? 'kunde',
        ereignis: 'link_geklickt',
      });

      // Positionen — der Kunde soll sehen, wofür er zeichnet
      const { data: pos } = await supa
        .from('regie_position')
        .select('tarif_code, bezeichnung, menge_hundertstel, ansatz_rappen, betrag_rappen')
        .eq('regierapport_id', r.id)
        .order('tarif_code');
      const zeilen = (pos ?? []) as Position[];
      const { personal, rest } = gruppieren(zeilen);
      const { rundung, total } = totalAusZeilen(zeilen, r.betrag_rappen, land);

      // Fotos: von der Team-Meldung und nachgereichte am Rapport — signierte Links, 1 Stunde
      const { data: fotos } = await supa
        .from('foto')
        .select('pfad, erstellt_am')
        .or(`regierapport_id.eq.${r.id}${r.tagesmeldung_id ? `,tagesmeldung_id.eq.${r.tagesmeldung_id}` : ''}`)
        .order('erstellt_am');
      let fotoUrls: string[] = [];
      const meldungUuid = (r.tagesmeldung as unknown as { client_uuid?: string } | null)?.client_uuid;
      const eigeneFotos = (fotos ?? []).filter((f: { pfad: string }) => pfadPasst(f.pfad, `fotos/rapport/${r.id}/`, meldungUuid ? `fotos/${meldungUuid}/` : ''));
      if (eigeneFotos.length > 0) {
        const { data: signiert } = await supa.storage
          .from('anhaenge')
          .createSignedUrls(eigeneFotos.map((f: { pfad: string }) => f.pfad), 3600);
        fotoUrls = (signiert ?? []).map((s: { signedUrl: string | null }) => s.signedUrl).filter((u: string | null): u is string => !!u);
      }

      const bs = r.baustelle as unknown as { bezeichnung: string | null; konto_nr: string } | null;
      const tm = r.tagesmeldung as unknown as { datum: string } | null;
      // PDF wie der SORBA-Ausdruck — zum Herunterladen und Ausdrucken, 1 Stunde gültig
      const pdfPfad = (r as { pdf_pfad?: string | null }).pdf_pfad ?? null;
      let pdfUrl: string | null = null;
      // rapporte/<id>.pdf (Versand), …/bestaetigt-….pdf (nach der Unterschrift), …/fassung-….pdf (spätere Fassung, E-4)
      if (pdfPfad && pfadPasst(pdfPfad, `rapporte/${r.id}.`, `rapporte/${r.id}/bestaetigt-`, `rapporte/${r.id}/fassung-`)) {
        const { data: s } = await supa.storage.from('anhaenge').createSignedUrl(pdfPfad, 3600, { download: `${(r as { nummer?: string | null }).nummer ?? 'Regierapport'}.pdf` });
        pdfUrl = s?.signedUrl ?? null;
      }
      const unterschrift = await unterschriftStand(supa, r.id, (r as { firma_id?: string | null }).firma_id ?? null);
      return antwort(200, {
        land,
        nummer: (r as { nummer?: string | null }).nummer ?? null,
        pdf_url: pdfUrl,
        status: r.status,
        // Unterschrift (0062): verlangt nur bei Regie + Schalter der Firma; nach der Bestätigung der Name und die Zeit
        unterschrift_verlangt: unterschrift.verlangt,
        unterschrieben_von: r.status === 'bestaetigt' ? unterschrift.von : null,
        bestaetigt_am: r.status === 'bestaetigt' ? (r as { bestaetigt_am?: string | null }).bestaetigt_am ?? null : null,
        // Bestätigt → der festgehaltene Betrag; sonst das Total aus den Zeilen (= Kopf, seit 0056 von der DB nachgeführt)
        betrag_rappen: (r as { bestaetigt_betrag_rappen?: number | null }).bestaetigt_betrag_rappen ?? (zeilen.length ? total : r.betrag_rappen),
        rundung_rappen: zeilen.length ? rundung : 0,
        versendet_am: r.versendet_am,
        frist_bis: r.frist_bis,
        bezeichnung: bs?.bezeichnung ?? null,
        konto_nr: bs?.konto_nr ?? null,
        // Arbeitstag (0071) mit Rückfall auf die Meldung — ein Rapport ohne Meldung zeigt sonst keinen Tag
        datum: arbeitstagWaehlen(await arbeitstagLaden(supa, r.id), tm?.datum),
        beschrieb: (r as { beschrieb?: string | null }).beschrieb ?? null,
        positionen: [...personal, ...rest].map((z) => ({
          bezeichnung: z.me === 'h' ? `${z.text} · ${(z.menge / 100).toFixed(2)} h` : z.text,
          betrag_rappen: z.summe,
        })),
        fotos: fotoUrls,
      });
    }

    if (req.method === 'POST') {
      // Ungültiges JSON oder kein Objekt → 400 mit allgemeinem Text (nie die interne Meldung des Parsers)
      const roh: unknown = await req.json().catch(() => undefined);
      if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return antwort(400, { fehler: UNGUELTIG_TEXT });
      const { token, aktion, kommentar, name, unterschrift } = roh as Record<string, unknown>;
      if (typeof token !== 'string' || typeof aktion !== 'string' || !token || !['bestaetigt', 'rueckfrage'].includes(aktion)) {
        return antwort(400, { fehler: 'token und aktion (bestaetigt|rueckfrage) nötig' });
      }
      const { data: r } = await supa
        .from('regierapport')
        .select('id, firma_id, status, empfaenger_email, versendet_am, bestaetigt_am')
        .eq('link_token', token)
        .single();
      if (!r) return antwort(404, { fehler: 'Dieser Link ist ungültig.' }); // Firma unbekannt — kein Land
      // Land der Firma auch bei Fehlern mitgeben (E-49): die Seite stellt nur um, wenn `land` in der Antwort steht
      const land = await landDerFirma(supa as never, (r as { firma_id?: string | null }).firma_id ?? null);
      if (linkAbgelaufen(r, Date.now())) return antwort(410, { fehler: ABGELAUFEN_TEXT, land });
      if (r.status === 'bestaetigt') return antwort(200, { status: 'bestaetigt', land }); // idempotent
      if (!BEIM_KUNDEN.includes(r.status)) {
        return antwort(409, { fehler: 'Dieser Rapport wird gerade überarbeitet. Sie erhalten ihn neu per Mail.', land });
      }
      const notiz = typeof kommentar === 'string' ? kommentar.trim().slice(0, 2000) : '';

      const update: Record<string, string> =
        aktion === 'bestaetigt'
          ? { status: 'bestaetigt', bestaetigt_am: new Date().toISOString() }
          : { status: 'rueckfrage' };

      // Unterschrift (0062): nur beim Bestätigen und nur, wenn die Firma DES RAPPORTS sie verlangt
      let unterschriebenVon: string | null = null;
      if (aktion === 'bestaetigt' && (await unterschriftStand(supa, r.id, (r as { firma_id?: string | null }).firma_id ?? null)).verlangt) {
        const nameFehler = namePruefen(name);
        if (nameFehler) return antwort(400, { fehler: nameFehler, feld: 'name' });
        const bild = unterschriftPruefen(unterschrift);
        if (!bild.ok) return antwort(400, { fehler: bild.fehler, feld: 'unterschrift' });
        // Leeres oder fast leeres Bild (nur ein Punkt) → abgelehnt: die Tinte im Bild selbst wird gezählt
        const tinte = await unterschriftTinte(bild.bytes);
        if (!tinte.ok) return antwort(400, { fehler: tinte.fehler, feld: 'unterschrift' });
        // Eigener Dateiname je Versuch: nie überschreiben (Regel #8), zwei gleichzeitige Klicks kommen sich nicht in die Quere
        const pfad = unterschriftPfad(r.id, crypto.randomUUID());
        const { error: hoch } = await supa.storage.from('anhaenge').upload(pfad, bild.bytes, { contentType: 'image/png', upsert: false });
        if (hoch) return antwort(500, { fehler: 'Die Unterschrift konnte nicht gespeichert werden — bitte nochmals versuchen.' });
        unterschriebenVon = nameBereinigen(name);
        update.unterschrieben_von = unterschriebenVon;
        update.unterschrift_pfad = pfad;
      }
      // Nur, wenn der Rapport in DIESEM Moment noch beim Kunden ist (vorher: erst prüfen, dann ohne Bedingung schreiben —
      // dazwischen konnte das Büro ihn auf Entwurf zurücknehmen). Die DB prüft dasselbe noch einmal (Migration 0056).
      const { data: geaendert, error: fehlerUpdate } = await supa
        .from('regierapport')
        .update(update)
        .eq('id', r.id)
        .in('status', BEIM_KUNDEN)
        .select('id, status, betrag_rappen, bestaetigt_betrag_rappen');
      if (fehlerUpdate || !geaendert || geaendert.length === 0) {
        const { data: jetzt } = await supa.from('regierapport').select('status').eq('id', r.id).single();
        if (jetzt?.status === 'bestaetigt') return antwort(200, { status: 'bestaetigt', land });
        return antwort(409, { fehler: 'Dieser Rapport wird gerade überarbeitet. Sie erhalten ihn neu per Mail.', land });
      }
      // Nach der Unterschrift ist das gespeicherte PDF die unterschriebene Fassung (Entscheid Lead T-8): neue Datei,
      // das versandte PDF bleibt liegen (Regel #8), pdf_pfad zeigt auf die neue. Scheitert das, bleibt die Bestätigung
      // gültig — das Büro drückt wie bisher «PDF mit Unterschrift»; der Fehler steht im Log der Function und im Verlauf.
      let pdfNeu: string | null = null;
      let pdfFehler: string | null = null;
      if (unterschriebenVon) {
        try {
          pdfNeu = (await rapportPdfErzeugen(supa, r.id, { pfad: bestaetigtPdfPfad(r.id, crypto.randomUUID()) })).pfad;
        } catch (e) {
          pdfFehler = (e instanceof Error ? e.message : String(e)).slice(0, 500);
          console.error('bestaetigung: unterschriebenes PDF nicht erzeugt', r.id, pdfFehler);
        }
      }
      await supa.from('zustellung_log').insert({
        regierapport_id: r.id,
        an: r.empfaenger_email ?? 'kunde',
        ereignis: aktion,
        // Welcher Betrag galt, als der Kunde geantwortet hat — steht im Zustellnachweis (Prüfung 28.11.2026)
        detail: {
          ...(notiz ? { kommentar: notiz } : {}),
          betrag_rappen: geaendert[0].bestaetigt_betrag_rappen ?? geaendert[0].betrag_rappen,
          // Wer unterschrieben hat — steht im Verlauf des Büros (0062); dazu das unterschriebene PDF oder sein Fehler
          ...(unterschriebenVon ? { unterschrieben_von: unterschriebenVon, unterschrift: true } : {}),
          ...(pdfNeu ? { pdf: pdfNeu } : {}),
          ...(pdfFehler ? { pdf_fehler: pdfFehler } : {}),
        },
      });
      return antwort(200, { status: update.status, land, ...(unterschriebenVon ? { unterschrieben_von: unterschriebenVon } : {}) });
    }

    return antwort(405, { fehler: 'Methode nicht erlaubt' });
  } catch (e) {
    // Intern protokollieren, dem Kunden nur allgemein antworten
    console.error('bestaetigung:', e instanceof Error ? e.message : String(e));
    if (e instanceof NichtErreichbar) return antwort(503, { fehler: SPAETER_TEXT });
    return antwort(500, { fehler: FEHLER_TEXT });
  }
});
