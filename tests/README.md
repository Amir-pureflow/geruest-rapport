# Prüfumgebung Rapporto (Branch `pruefung`)

Alles hier läuft **nur auf dem eigenen Rechner**. Die Tests können nicht gegen die echte Datenbank oder die Live-App
laufen, und es gehen keine Aufrufe an bezahlte Dienste (Azure, Mistral, Resend) hinaus.

## Warum es nicht aus Versehen live schreiben kann

- `tests/vitest.config.ts` liest die Adresse aus `tests/umgebung/.env.test` (lokal), **nie** die echte `.env`.
- `tests/sperre.ts` läuft vor jedem Test: Ist eine nicht-lokale Supabase-Adresse gesetzt, bricht der ganze Lauf ab.
  Jede Netzanfrage an einen anderen Rechner als `127.0.0.1` scheitert mit «GESPERRT».
- Die Browser-Skripte blockieren jede nicht-lokale Anfrage. Eine Anfrage an `*.supabase.co` oder `*.vercel.app`
  beendet das Skript sofort.
- Die lokale Supabase (`tests/lokal`) ist mit keinem Cloud-Projekt verbunden. `vorbereiten.sh` bricht ab, falls doch.

## Einmal einrichten

Voraussetzungen: Node, Python mit Playwright (`pip install playwright && playwright install chromium`), Docker Desktop.

```bash
bash tests/lokal/vorbereiten.sh                          # Migrationen + Functions in die lokale Kopie
npx supabase@2 start --workdir tests/lokal               # lokale Datenbank (beim ersten Mal ~2–3 GB Download)
```

## Prüfen

```bash
# 1) Rechnen (ohne Datenbank) + Firmen-Trennung, Kunden-Link, Geräte/Funkloch (mit lokaler Datenbank)
npx supabase@2 functions serve --workdir tests/lokal     # in einem zweiten Fenster laufen lassen
npx vitest run --config tests/vitest.config.ts
# Läuft die Function-Laufzeit für eine andere Arbeitskopie: eigene Laufzeit + RAPPORTO_FN_URL=http://127.0.0.1:<port>

# 2) Browser: App gegen die lokale Datenbank starten (drittes Fenster) …
VITE_SUPABASE_URL=http://127.0.0.1:64321 VITE_SUPABASE_ANON_KEY=<ANON aus tests/umgebung/.env.test> npx vite --port 3000 --strictPort --host 127.0.0.1
# … dann
node tests/lokal/testdaten.mjs && python tests/browser/rundgang.py
node tests/lokal/testdaten.mjs && python tests/browser/ablaeufe.py
node tests/lokal/testdaten.mjs && python tests/browser/freigabe_verwaltung.py
```

Bildschirmfotos und Ergebnisse landen in `C:\Users\El Dragon\Render-Cache\Rapporto Pruefung\` (nicht in OneDrive).

## Aufräumen

```bash
npx supabase@2 stop --workdir tests/lokal
```

## Was wo geprüft wird

| Datei | Was |
|---|---|
| `einheit/stunden.test.ts` | Stunden, Pause, Mittag, zwei Baustellen, Normal/Überstunden — von Hand nachgerechnet |
| `einheit/regie.test.ts` | Tarif, Positionen, Lieferwagen, Etappe, Materialmiete, Total; PDF mit dem echten Baustein |
| `einheit/lohn_excel.test.ts` | Lohn je Woche, Abwesenheiten, Überstunden, Temporärbüro, Excel wieder eingelesen |
| `einheit/sperre.test.ts` | Die Sperre selbst |
| `rls/firmen.test.ts` | Firma A sieht/ändert nichts von Firma B (jede Tabelle, jede Rolle, Speicher) |
| `rls/kundenlink.test.ts` | Kunden-Link: was er zeigt, was der Kunde tun kann; PDF-Function; Unterschrift (0062): mit/ohne Schalter, ungültiges PNG, zu gross, fehlender Name, doppelt, fremder Pfad, Büro fälscht nicht; unterschriebenes PDF automatisch (neue Datei, altes bleibt, Fehlerfall, `versendet_von`), Beleg nie überschrieben (md5, auch bei geleertem versendet_am), Beleg-Schutz je Rolle (versendet_von, versendet_am, pdf_pfad), leere Unterschrift, ungültiges JSON, 503 |
| `einheit/unterschrift.test.ts` | Unterschrift: Prüfung auf dem Server (PNG, Name, Zeit) und Block «Bestätigt durch» im PDF; `rapportPdfErzeugen` mit nachgebauter DB (Pfad, nie überschreiben, Sachbearbeiter, pdfZiel), Tinte im PNG (alle Filter, Farbtypen, leer, Punkt). Text echter PDFs: `hilfen/pdftext.ts` |
| `rls/regie_betrag.test.ts` | Regie-Betrag aus den Zeilen, 5 Rappen, Sperre im Versand/nach Bestätigung (Migration 0056) |
| `rls/nachtrag.test.ts` | Nachtrag (0063): ohne Schalter wie heute, Rechte je Rolle (Chefmonteur sieht nur den Stand), fremde Firma, Senden (simuliert, fremde Adresse 403, neuer Token), Kundenlink (falscher/abgelaufener Token, Schalter aus), unterschreiben (PDF, Posteingang, doppelt), PNG/Name 400, «Nicht so» + neu senden, `fassung` 409, Fälschung (Büro ändert/lädt nicht hoch), Sperren nach der Unterschrift, Demo |
| `rls/chat.test.ts` | Baustellen-Chat (0066): Schalter aus → nichts Neues (`RPC10`), Absender/Zeit vom Server, Chefmonteur nur als sein Team und nur auf Baustellen seines Teams, Teamgerät als Team, nichts ändern/löschen, zurückziehen (Absender, 5 Min., `RPC11`), Monteur/Lagerist/fremde Firma nichts, Unterlagen nur Büro + ausblenden, Dateien je Rolle und Ordner, Posteingang-Bündel + Push (1/Min.), gelesen/ungelesen, Demo |
| `einheit/nachtrag.test.ts` | Nachtrag: Linkfrist, Schalter, Empfänger, Ablehnungstext, Pfade, Mails (ohne Preis), PDF «Nachtrag» mit dem echten Baustein |
| `rls/material.test.ts` | Materialliste + Rolle Lagerist (0064): Konto nur mit Schalter, Lager liest nichts ausser Material (Tabellen, Speicher), melden/ändern/zurückziehen je Rolle, Abhaken je Rolle, RPM01, Tagesfenster, fremde Firma, Schalter aus, Demo |
| `rls/serien.test.ts` | Serien (0065): Schalter (auch per SQL), nur Büro, Tage SQL = App, ausgelassene Tage, «alle folgenden» ändern/löschen mit Historie und Verlauf-Anlass, Überschreibschutz, vergangene Tage gesperrt (ausser Demo), Team/Baustelle ohne Belege trotz vergangener Serien-Tage löschen — alles oder nichts (`team_loeschen`/`baustelle_loeschen`), Lagerist liest keine Serie |
| `rls/standort.test.ts` | Live-Standort (0067): erster Lauf schaltet `funk_standort` überall aus (zweiter Lauf nicht), Hilfen nur für die eigene Firma, Schalter aus = abgelehnt/gelöscht, nur Teamgerät sendet (Chefmonteur, Firmen-Zugang; nie Monteur, Bauführer-Konto, Lagerist, fremde Firma), nur Büro liest, Arbeitszeit auf dem Server (Zürcher Zeit, Wochenende, Feiertage, RPS01), Rundung, ein Punkt je Team, 15 Min. veraltet, Pause, Aufräumen, Demo |
| `rls/zusatzfunktionen.test.ts` | Zusatzfunktionen `funk_*` (0061): echte Firma nur PureFlow, Demo-Büro darf, Chefmonteur/Monteur/fremde Firma nie |
| `einheit/zeitfeld.test.ts` | Uhrzeit-Feld lehnt «1775» ab |
| `rls/geraete.test.ts` | Funkloch, App schliessen, zwei Geräte gleichzeitig (echte Warteschlange der App) |
| `browser/*.py` | Rundgang je Rolle auf 360/390/1366 px; Tag melden, Kunde bestätigt, Excel, Freigabe, Verwaltung |

**«BEKANNTER FEHLER»-Tests** (`it.fails`) beschreiben, wie es richtig wäre, und schlagen heute fehl — darum sind sie
grün. Wird ein Fehler behoben, wird der Test rot: dann `.fails` entfernen.

Testdaten sind erfunden («Testbau A AG», «Testbau B AG»). Nie echte Kundendaten hierher kopieren.
