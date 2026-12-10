# Rapporto (Arbeitstitel bis 15.09.: Gerüst Rapport) — Zeiterfassung und Rapporte

Digitales Erfassungswerkzeug für eine Gerüstbaufirma im Raum Bern.
45 Festangestellte + ~30 Temporäre in der Hochsaison, 217 aktive Baustellen.
5 Bauführer. 20 Teams à 2–3 Monteure mit je einem Chefmonteur (Telefonat 27.08.2026).
SORBA wird **gefüttert, nicht ersetzt** — Regierapport und Rechnung entstehen dort.

**Regie ist pro Firma zuschaltbar (02.10.2026).** Vom 20.09. bis 02.10. war sie ganz draussen — der Bauführer (Demo
durch Erin): «Regierapporte und alles, was damit zu tun hat, brauche ich in der App nicht — SORBA macht das, das wäre
doppelte Arbeit.» Amir braucht beides: die Gerüst GmbH (Arbnor) bleibt ohne Regie, einer anderen Firma wird die Fassung
**mit** Regie vorgestellt. Darum **ein Code mit Schaltern**, keine zwei Zweige (Entscheid «Weg B»).
Siehe «Firmen-Schalter» unten. `archiv/regie-und-board/` bleibt als Nachschlagewerk stehen, ist aber nicht mehr die Quelle.

**Regie im Teamgerät (11.10.2026, Amir):** Hat das Team Überstunden und tippt «Tag melden», fragt die App einmal:
«1.6 h Überstunden je Person — war das Regie?» — «Ja» führt in den Regie-Ablauf (Überstunden vorbelegt), «Nein»
speichert normal. Sonst rutscht Regie als gewöhnliche Überstunden durch. Nur im Regie-Modus; die Gerüst GmbH
(Wochenblatt) sieht nichts davon. **Seit 13.10.2026 der einzige Weg zur Regie:** die drei Kacheln «War etwas anders?»
(Regie ausgeführt / warten müssen / etwas kaputt) unter «Tag melden» sind weg (Amir: «es gibt ja Tag melden — man kann
ja sagen, ob es Regie war, wenn man Überstunden macht»). Alte Meldungen mit «Wartezeit»/«etwas kaputt» werden weiter
angezeigt. Der Knopf heisst immer «Tag melden» (nicht mehr «Alles wie geplant»).
**Sprachnotiz bei Überstunden Pflicht — auch bei Regie** (13.10.2026, Amir: «ich will, dass man erkennt, dass man eine
Sprachnotiz machen muss»): Schild «Pflicht» an der Karte, Zeile «Zuerst die Sprachnotiz» im grünen Knopf; «Tag melden»
ohne Notiz springt zum Mikrofon — noch vor «War das Regie?». Das Feld selbst zeigt, was fehlt (rote Strichlinie läuft
ums Feld, einmal anstupsen, «Fehlt noch …»; `.notiz-*` in index.css) — keine rote Karte, kein roter Satz. Das Mikrofon
bleibt dabei neutral (14.10.: rote Ringe sahen aus wie eine laufende Aufnahme); ohne Mikrofon auf dem Gerät keine Markierung.
**Pflicht erst ab einem Tagestotal** (0045/0046, 14.10.2026, Amir «ab wie viel Überstunden muss man reden»; «bei Arbnor
ab 9 h muss man erklären»): `firma.notiz_pflicht_ab_min` = Tagestotal einer Person in Minuten, null = jede Überstunde,
360–720 (Gerüst 540 = 9.0 h, We-Plan 534 = 8.9 h aus «30 Min.», neue Firmen 540). Gebaut wie «Gelb markieren ab»;
Verwaltung → Einstellungen «Sprachnotiz bei Überstunden — Pflicht ab». Massgebend ist die Person mit den meisten
Überstunden (`ueberMax`, Tagestotal = Arbeitstag + Überstunden); darunter Schild «freiwillig». Regie immer Pflicht. Im Regie-Schritt ebenso Pflicht (vorher
«freiwillig»). Ohne Mikrofon auf dem Gerät geht es trotzdem (`notizPflichtPruefen` in Erfassung.tsx).
«War das Regie?» steht nicht mehr als Schalter in der Karte («verwirrend») — nur noch einmal als Frage beim Melden.
Überstunden (Anzeige «h über», Karte, «Pflicht», Regie-Frage) erst, wenn die Zeiten fertig sind (`ueberFertig`): vorher
zeigte ein schon gemeldeter Tag mit vorgefülltem Morgen sofort «4.6 h über», ohne dass etwas eingetragen war.

Kontext-Dokumente (eine Ebene höher):
- `../PRODUKTKONZEPT_ZEITERFASSUNG_RAPPORTE_REGIE.md` — Fachkonzept (Regie-Teile historisch)
- `../BAUPLAN_UMSETZUNG.md` — Phasen, Integrationen, Datenmodell
- `../Feedback_Bauführer_Prototyp.docx` — elf Punkte vom 20.09.

## Stack & Befehle

- Vite + React 19 + TypeScript, PWA (vite-plugin-pwa), Tailwind v4
- Dexie (IndexedDB) für die Offline-Warteschlange
- Supabase: Postgres + RLS, Auth (anonym), Storage, Edge Function `transkribieren`
- Transkription: Mistral (Voxtral) hinter Adapter — Anbieter-Spike für 13 Sprachen ausstehend

```
npm run dev     # Dev-Server
npm test        # Vitest, einmalig
npm run build   # Typecheck + Produktionsbuild
```

## Sprache

Schweizer Hochdeutsch, **«ss» statt «ß»**. UI-Texte für Monteure: kurze Sätze,
keine Fachsprache, keine Anglizismen. Gesprochene Eingabe kann in vielen Sprachen sein (pro Person hinterlegt, nie
geraten) — die Ausgabe ist immer Deutsch. **Kein Dialekt-Thema: es geht um Hochdeutsch + Fremdsprachen.**

## Glossar — verbindlich, nicht umbenennen

- **Wochenrapport**: das Papierblatt des Monteurs. Spalten: Tag, Konto-Nr.,
  Strasse/Hausnummer/Ort, KM, Normal Std, Überstunden, Total Std. Mo–So, mehrere Zeilen pro Tag.
- **Konto-Nr.**: sechsstellige Baustellennummer, z. B. 903673.
- **Bauführer**: leitet, kontrolliert, gibt Stunden frei, tippt sie in SORBA. **Es gibt keinen Polier.**
- **Team**: 20 Teams à 2–3 Monteure, je ein **Chefmonteur** — Arbnors Wort, nicht «Kolonne».
  Ein Teamgerät meldet für alle; mehrere Teams pro Baustelle sind möglich.
- **Tagesmeldung**: die Meldung des Teams am Tagesende (ein Knopf).
- **Gast**: Person, die heute mithilft, aber nicht fest zum Team gehört (20.09.).
- **Bemerkung zum Tag**: die Sprachnotiz an der Tagesmeldung — immer möglich, bei Überstunden Pflicht (20.09.).
- **Regie / Zusatzauftrag / Board**: gibt es in der App nicht mehr (siehe oben). Die Wörter tauchen nur noch in
  Kommentaren zu alten Daten (`abweichung_typ`) auf.

## Harte Regeln

1. Das System behauptet **nie**, dass Stunden korrekt sind. Es zeigt, was das Team gemeldet hat.
   Formulierungen wie «unplausibel» oder «falsch» sind in UI-Texten verboten — stattdessen: «Team meldet X».
2. Keine Freitext-Tastatureingabe in der Monteur-/Team-Erfassung. Nirgends. (Chefmonteur-Ausnahmen: Konto-Nr. als
   Ziffern, Name eines Gastes ab 2 Buchstaben — beides wählt aus einer Liste.)
3. Keine Auswahlliste mit mehr als 5 Einträgen in der Erfassung.
4. **Offline zuerst**: Jede Erfassungsfunktion muss ohne Netz vollständig
   funktionieren. Schreiben geht immer in die Dexie-Queue, nie direkt ins Netz.
5. Sync ist idempotent: jede Meldung hat eine clientseitige `client_uuid`,
   der Server macht Upsert mit `on conflict (client_uuid) do nothing`.
6. **Zeit in Minuten als Integer.** Nie Dezimalstunden im Datenmodell. Uhrzeiten als Minuten seit Mitternacht.
7. Jede Änderung an Stunden wird protokolliert: wer, wann, von, auf, warum (`freigabe_log`).
8. Audio und Fotos werden nie gelöscht — sie sind der Beleg. Transkript ist Arbeitshilfe, nicht Ersatz.
9. Sprachcode kommt aus dem Mitarbeiterprofil (`sprache`), wird nie automatisch pro Aufnahme geraten.
10. **Die App rechnet keine Pausen** (20.09.). Sie zählt, was eingetragen ist — kein stiller Abzug, kein Zuschlag.
    Ausnahme je Firma (Migration 0036, Arbnor 10.10.2026): Die Pause am Morgen wird bei der Gerüst GmbH **immer**
    abgezogen (9:00–9:15, Vormittag 7–12 = 4.75 h). Auch das sichtbar: der Vormittag steht schon geteilt da
    (7:00–9:00, 9:15–12:00), gezählt wird weiter, was dasteht. In Texten heisst sie «Pause», nie «Znüni» (Amir 11.10.).

## Ansichten und Rechte (09.09., Anmeldung zurück am 02.10.)

Zuerst meldet sich die **Firma** an (`src/seiten/Anmelden.tsx`, Mail + Passwort). Danach wählt man die Ansicht:
**Bauführer, Sekretariat, Chefmonteur, Monteur** (mit `funk_material` dazu **Lager**, T-17). Die Wahl liegt im Gerät (`localStorage.ansicht`,
`src/lib/ansicht.ts`), die Seiten je Ansicht liefert `seitenFuer()`. Das Gerät bleibt angemeldet, bis jemand abmeldet:
auf der Baustelle tippt niemand jeden Abend ein Passwort.

Vom 09.09. bis 02.10. gab es gar keine Anmeldung und die Datenbank bekam eine anonyme Sitzung. Nachgemessen am
02.10.: mit nichts als dem öffentlichen Schlüssel aus dem JavaScript liessen sich Mitarbeiternamen, Stunden, Kunden,
Regiebeträge und das Freigabe-Protokoll lesen. Darum die Anmeldung und `0019`.

**Zwischen Firmen trennt die Datenbank, seit `0041` (13.10.2026) auch zwischen Rollen.** Firmen-Zugänge (Teamgerät,
Inhaber) und persönliche Konten (`0033`/`0034`) gehören über `benutzer` zu einer Firma; im `freigabe_log` steht die
Sitzung, die freigegeben hat.

**Persönliche Zugänge für alle Rollen (09.10.2026 `0033`, aus der Verwaltung seit 10.10. `0034`).**
Das Büro legt sie selbst an: Verwaltung → Mitarbeitende → Person → **Benutzerkonto** (`verwaltung/Konto.tsx`).
**Vier Rollen**: Monteur, Chefmonteur, Bauführer, Sekretariat (Erin 10.10.: «Was ist, wenn eine Sekretärin kommt?»)
— mit `funk_material` als fünfte **Lagerist** (`ansicht = 'lager'`, 0064, `kontoRollen(material)`; vergibt keine Konten),
vorgeschlagen aus der Funktion (`rolleVorschlag()`). Passwort vorgeschlagen («Anker-4827»), ein Knopf; Adresse und
Passwort erscheinen **einmal** zum Kopieren. Später: Rolle ändern, Passwort neu setzen, Konto löschen. Neue Person:
nach dem Speichern bleibt der Dialog offen, damit das Konto gleich folgt.
- **Funktion «Büro / Sekretariat»** (`FUNKTION_BUERO = 'buero'`, kein SGUV-Tarif): für Leute im Büro. Sie erscheinen
  im Teamgerät nicht als Gast und lassen sich keinem Team zuteilen. Tariflookups fallen auf den Monteursansatz zurück.
- **Wer darf was** (`konten_recht()` in 0034, gespiegelt in `darfVergeben()`): Firmen-Zugang (Inhaber) und Sekretariat
  alle Rollen; Bauführer alles **ausser Sekretariat** (sonst könnte er sich Lohn-Zugang geben — «Lohn sieht nur das
  Sekretariat»); Monteur/Chefmonteur nichts. Das eigene Konto löschen oder die eigene Rolle ändern geht nicht.
- **Adresse** `vorname.nachname@<firma.mail_domain>` (Erin 10.10.: «vorname.nachname@firma»), Gerüst GmbH `geruest.ch`,
  ohne Domain `rapporto.pureflow-ai.com`. Doppelname → `…2@`. Es geht nie eine Mail raus, die Adresse ist nur der Login.
  Arbnors Firmen-Zugang heisst seit `0034` **`arbnor.arifi@geruest.ch`** (vorher `arbnor@rapporto.pureflow-ai.com`,
  Passwort gleich). Logik + Tests: `src/lib/benutzername.ts`.
- Angelegt über **Datenbankfunktionen**, nicht Edge Functions (die liessen sich nicht ausliefern, daran scheiterte
  `0032`): `konto_anlegen`, `konto_rolle`, `konto_passwort`, `konto_loeschen`, `konten_der_firma`. Sie schreiben
  direkt in `auth.users` + `auth.identities` — ⚠ ändert Supabase dort Pflichtspalten, `konto_anlegen` nachführen.
- **Inaktiv = kein Zugang:** `aktuelle_firma()` liefert für einen Personen-Zugang nur etwas, solange
  `mitarbeiter.aktiv`. Person gelöscht → `benutzer`-Zeile weg (cascade).
- In `benutzer` stehen `mitarbeiter_id` und `ansicht`; nach der Anmeldung setzt `personLaden()` (`src/lib/konto.ts`)
  Ansicht und Person selbst, der Chefmonteur bekommt sein Team vorgewählt (`team.chefmonteur_id`). Mit fester Ansicht
  gibt es kein «Ansicht wechseln» und kein «Nicht ich» (`festeAnsicht()` in `ansicht.ts`). Firmen-Zugänge lassen
  beide Felder leer und wählen frei. Das Gerät bleibt angemeldet (Regel #4).
- Der **Einladungslink per WhatsApp** (`0032`, `/e/:token`, Edge Function `einladung`) ist am 09.10. verworfen
  worden (Erin: «das wollen wir nicht mehr machen»); `0033` entfernt seine Tabellen wieder. Nicht wieder einbauen.
- **Rechte je Rolle in der Datenbank** (`0041`, Amir 13.10.: «Die App darf keine Fehler haben»). `aktuelle_rolle()`
  liefert `buero` (Firmen-Zugang ohne Ansicht, Bauführer, Sekretariat), `chef`, `monteur` oder (0064) `lager` — nur bei aktiver
  Person. RESTRICTIVE-Regeln zusätzlich zu den Firmen-Regeln, Lesen bleibt für alle Rollen der Firma offen:
  - **Büro**: alles in der eigenen Firma.
  - **Chefmonteur**: Tagesmeldung, Zeilen (nur `offen`) und Fotos melden; offene Meldung ersetzen (löschen, solange
    keine Zeile freigegeben ist); an der Meldung nur `audio_pfad` nachreichen; an sich selbst nur `sprache` ändern
    (Auslöser `rolle_spalten_pruefen`). Sonst nichts — kein Freigeben, keine Stammdaten, keine Einstellungen.
  - **Monteur**: nur lesen.
  - `freigabe_log`/`zustellung_log` nur anhängen; löschen nur in der Demo-Firma (Zurücksetzen).
  - **Regie lesen nur das Büro** (`0048`, 24.10.2026 — vorher konnte jeder persönliche Zugang über die API Beträge und
    Ansätze lesen): `regierapport`, `regie_position`, `zustellung_log` und damit die Sichten mit Beträgen. Der Chefmonteur
    bekommt den Stand eines Auftrags über `zusatzauftrag_rapport()` (ohne Betrag, steckt in `zusatzauftrag_stand`),
    «Frühere ersetzen» fragt `meldung_regierapporte()` (nur die Zahl). Neue Seiten für Chefmonteur/Monteur dürfen
    Regie-Tabellen nicht direkt lesen.
  - Jede Zeile zeigt nur auf Zeilen der eigenen Firma (Auslöser `firma_bezuege_pruefen`).
  - `zeit_freigeben`/`zeit_korrigieren`/`zeit_team_setzen` nur Büro, nur eigene Firma, «wer» = Sitzung.
  - `firma.name`, `mail_domain`, `aktiv`, `ist_demo` ändert nur PureFlow per SQL (`firma_schutz`). Die Demo erkennt
    die Datenbank an `firma.ist_demo`, nicht am Namen. Seit `0061` auch die Zusatzfunktionen `funk_*` — ausser in der
    Demo-Firma.
  - Wer in der App etwas Neues schreiben lässt (neue Tabelle, neue Spalte für den Chefmonteur), muss die Regel in
    `0041` mitdenken — sonst sagt die Datenbank «row-level security policy» bzw. «Das darf nur das Büro ändern.»
- Bauführer: Tagesübersicht, Wochenübersicht (freigeben, korrigieren), SORBA-Raster, Verwaltung, Erfassung (Test).
- Sekretariat (17.09.): Übersicht Stunden je Mitarbeiter, Export (Lohn, Überstunden, Temporärbüros), Verwaltung —
  nur ansehen im Cockpit. **Lohn sieht nur das Sekretariat** (Bauführer 20.09.: «kein Zugriff hier drauf»).

Korrekturen in der Wochenübersicht brauchen einen Grund aus vier Vorgaben (Regel #7) und laufen über die RPCs aus 0009;
fehlt die Migration, fällt der Code auf den zweistufigen Weg zurück.
Farben (Stil A «Firmenrot, flach», T-34, 05.12.2026, Amir: «bitte A nehmen ausser Primärknopf so lassen wie es ist»):
Rot nur für den Hauptknopf (`.cta` bleibt mit Verlauf/Schatten/Glanz), das Häkchen (`.hak`), den Fokus und Fehler/Fristen.
Auswahl: grauer Schalter mit weissem gewähltem Teil (`Segment`/`.schiene`), einzelne Kachel `chip-on` = dunkler Rand,
gewählte Karte `.wahl` + `.hak`, Schrittnummern `ui/Schritt.tsx`. Karten mit feiner Linie, Beträge schwarz. Warnung Bernstein (`amber`).
Bausteine (T-36): `ui/Schalter.tsx` (`Schalter` = Umschalter, ein dunkel; `Haken` = Kästchen, gewählt rot) statt jeder
Browser-Checkbox · `ui/Meldung.tsx` = Toast für Rückmeldungen zur ganzen Seite (kein grünes/rotes Band im Seitenfluss;
Fehler zu einem Feld bleiben beim Feld) · `ui/Wisch.tsx` = wischbare Reihe mit Randmaske. `chip-on` ist graue Fläche
(kein schwarzer Rahmen); wenige Optionen immer `Segment`. Rundungen nur `rounded-klein|mittel|gross` (8/12/16). Am Handy
Tippflächen ≥ 44 px (kleine Text-Knöpfe: `.tippflaeche`). Seitenleiste 1024–1199 px nur Symbole (`.buero-raster`).

## Mehrere Firmen in einer Datenbank (02.10.2026, Migration `0019`)

**Eine Datenbank für alle Firmen, nicht eine je Firma.** Der erste Entwurf (ein Supabase-Projekt pro Kunde) wurde
verworfen: zehn Kunden wären zehn Datenbanken, zehn Deployments, jede Migration zehnmal von Hand, zehn Abonnemente.
Amir: «das ist doch gar nicht gut.» Eine neue Firma ist jetzt **eine Zeile und ein Zugang**.

- Tabelle `firma` hält Name und Schalter. Tabelle `benutzer` verbindet ein Auth-Konto mit einer Firma.
- Neun Tabellen tragen `firma_id` direkt (`mitarbeiter`, `team`, `baustelle`, `kunde`, `jahresplan`, `tagesmeldung`,
  `zeiteintrag`, `zusatzauftrag`, `regierapport`), die Kindtabellen erben über ihren Vater.
- **Die Datenbank trennt, nicht die Oberfläche.** Jede Policy vergleicht mit `aktuelle_firma()`. Wer als Gerüst GmbH
  angemeldet ist, bekommt We-Plans Zeilen nicht einmal mit einem eigenen Programm und dem öffentlichen Schlüssel.
- Neue Zeilen bekommen die Firma automatisch: `default aktuelle_firma()` auf der Spalte. Die App schickt nichts mit.
- **Anmeldung ist Pflicht.** Keine anonyme Sitzung mehr: ohne Eintrag in `benutzer` gibt es keine Firma und damit
  keine einzige sichtbare Zeile. Einzige Ausnahme ist der Kundenlink `/b/:token`, der über eine Edge Function mit
  Service-Role läuft — die Bauleitung hat kein Konto und soll keines brauchen.
- Die Edge Functions nutzen die Service-Role und umgehen RLS. Seit 13.10.2026 fragt jede zuerst
  `aufrufer(req)` (`supabase/functions/_shared/zugang.ts`: Firma + Rolle über `aktuelle_firma()`/`aktuelle_rolle()`
  mit dem JWT des Aufrufers) und vergleicht die `firma_id` der Zeile — `verify_jwt` allein liess auch den
  öffentlichen anon-Schlüssel durch. Pfade aus Tabellen (`audio_pfad`, `foto.pfad`, `anhang_pfad`, `pdf_pfad`) werden
  nur gelesen, wenn sie im Ordner ihrer eigenen Zeile liegen (`pfadPasst`). Links in Mails/PDF immer aus
  `konfiguration.APP_URL`, nie aus der Anfrage. Neue Function: dasselbe Muster.
- **Dateien** (`0020`): der Eimer `anhaenge` ist über `anhang_gehoert_firma()` abgesichert. Der Pfad verrät den
  Besitzer (`audio/<client_uuid>`, `fotos/<client_uuid>/`, `fotos/rapport/<rapport_id>/`, `rapporte/<rapport_id>.pdf`,
  `rapporte/<rapport_id>/<eigenes Dokument>` — die beiden Rapport-Pfade erst seit `0042`, vorher scheiterte das
  Hochladen dort), der hängt an einer Zeile mit Firma; Rapport-Dateien nur fürs Büro. Löschen bleibt gesperrt (Regel #8). Ein neuer Pfad ohne Eintrag in dieser Funktion ist gesperrt — daran
  denken, wer einen neuen Ordner einführt.
- **Rapportnummern** (`0020`): je Firma ab 1, eindeutig nur innerhalb der Firma.
- **Briefkopf auf dem PDF** (`0021`): Spalten `briefkopf_*` in `firma`, gepflegt in Verwaltung → Einstellungen
  (nur im Regie-Modus sichtbar). Leere Felder fallen auf die globalen `konfiguration.FIRMA_*` zurück. Die beiden
  Edge Functions `regierapport-pdf` und `regierapport-senden` lesen sie — **nach einer Änderung neu ausliefern**.

### Die Schalter je Firma

Sie stehen als Spalten in `firma` (vorher global in `konfiguration`, Migration `0017`). Gelesen wird **nach der
Anmeldung**, einmal (`einstellungenLaden()`), danach aus dem Zwischenspeicher (`src/lib/einstellungen.ts`, zusätzlich
`localStorage`) — die Erfassung läuft offline und darf auf keine Abfrage warten. Gesetzt in **Verwaltung → Einstellungen**.

| Spalte | Werte | Standard | Wirkung |
|---|---|---|---|
| `modus_erfassung` | `wochenblatt` · `regie` | `wochenblatt` | `regie` bringt Zusatzauftrag, Regierapporte, Auswertung, Planung, Kundenlink, Ansicht «Kunde», den Abweichungs-Ablauf im Teamgerät und den Regie-Entscheid in der Wochenübersicht |
| `modus_sekretariat` | `stunden` · `voll` | `stunden` | `voll` gibt dem Sekretariat dieselben Bereiche wie dem Bauführer (ohne Teamgerät) und, mit Regie, Fristen + Regie je Monat auf der Übersicht |
| `funk_unterschrift` | boolean | aus | Zusatzfunktion: Unterschrift des Kunden bei Regie — wirkt nur mit `modus_erfassung = regie` |
| `funk_nachtrag` | boolean | aus | Zusatzfunktion: Nachtrag mit Unterschrift vor der Arbeit — wirkt nur mit `modus_erfassung = regie` |
| `funk_material` | boolean | aus | Zusatzfunktion: Materialliste und Lager (Rolle Lagerist) |
| `funk_serien` | boolean | aus | Zusatzfunktion: Serien in der Planung |
| `funk_chat` | boolean | aus | Zusatzfunktion: Baustellen-Chat und Unterlagen |
| `funk_standort` | boolean | aus | Zusatzfunktion: Live-Standort der Teamgeräte während der Arbeitszeit (0067, siehe unten) |
| `funk_leitstand` | boolean | aus | Zusatzfunktion: Startseite des Bauführers am PC als Leitstand (0070) |
| `funk_hintergrund_alt` | boolean | aus | Zusatzfunktion: Seitengrund wie vor T-34 (0072, T-40) — Gerüst GmbH an, siehe unten |
| `funk_bautagebuch` | boolean | aus | Zusatzfunktion: Bautagebuch als PDF (0076, T-69) — Demo-Firmen an, siehe «Bautagebuch» |
| `land` | `CH` · `DE` | `CH` | Deutschland-Fassung (0075, T-54): deutsche Begriffe, Euro, Rundung auf den Cent — siehe «Deutschland-Fassung» |

**Zusatzfunktionen (0061, 03.12.2026):** Ausbaustufe für eine neue Gerüstbaufirma, jede Funktion hinter einem eigenen
Schalter. 0061 legt nur die Schalter an — die Funktionen selbst kommen einzeln. Abfragen nur über
`funktion('unterschrift')` (einstellungen.ts): dort gelten Unterschrift und Nachtrag nur mit Regie. Fehlt die Spalte
(0061 nicht eingespielt), sind alle aus; kurz kein Netz = letzter Stand. **Umlegen bei echten Firmen nur PureFlow per
SQL** — die Datenbank sperrt das Büro (`firma_schutz`, Fehlercode 42501); in der Demo-Firma (`firma.ist_demo`) schaltet
das Büro unter Verwaltung → Einstellungen → «Zusatzfunktionen» selbst um (`funktionSetzen`, lädt danach neu). Echte
Firmen sehen die Karte nur, wenn etwas eingeschaltet ist, und nur zum Ansehen — die Gerüst GmbH (alles aus) sieht
nichts. We-Plan: alles ausser Live-Standort eingeschaltet (0067 schaltet `funk_standort` beim ersten Lauf bei allen
Firmen aus, auch bei We-Plan — live stand er dort nach 0061 auf an). Wer eine dieser Funktionen baut, versteckt alles (Menü,
Seiten, Knöpfe, Rollen) hinter `funktion(…)`.

**Klassischer Hintergrund (T-40, 0072, 05.12.2026):** Amir: «bei Arbnor, also Gerüst GmbH, Hintergrund wie früher
machen, sonst gleich lassen wie jetzt.» Schalter `funk_hintergrund_alt` (`funktion('hintergrund')`, für sich gelesen wie
`leitstand`: fehlt 0072, ist nur er aus). `lib/hintergrund.ts` setzt die Klasse `hintergrund-alt` an `<html>` (beim Start
aus dem Zwischenspeicher, nach `einstellungenLaden()` frisch), index.css zeigt damit genau den Grund von vor T-34
(roter + bernsteinfarbener Schleier, 44-px-Raster `body::before`). Alle Ansichten der Firma, auch Teamgerät/Handy; **nicht**
auf den Kundenlinks /b/ und /n/ (die sieht der Kunde). Karten, Knöpfe, Menü bleiben Konzept A. In Verwaltung → Einstellungen steht die Zeile nur in der Demo-Firma
(`NUR_IN_DEMO_SICHTBAR`, `sichtbareZusatzfunktionen`): bei echten Firmen zählt sie nicht mit, die Gerüst GmbH sieht
weiterhin keine Karte «Zusatzfunktionen». 0072 schaltet beim
ersten Lauf nur die Gerüst GmbH ein (Name + Mail-Domain `geruest.ch` + keine Demo). Rechte-Test:
`tests/lokal/rechte_0072_hintergrund_alt.sql` (zurückgerollt, 23 Fälle) + `tests/rls/zusatzfunktionen.test.ts`.

Die Mehrkostenanzeige («Bauleitung informieren», Schalter `modus_mehrkostenanzeige`) ist am 06.10.2026 auf Wunsch von Amir
ganz aus der App entfernt worden; Spalten und Edge Function `mehrkosten-anzeigen` stehen nur noch in der Datenbank.

Heute: **Gerüst GmbH** (Arbnor) = Wochenblatt, ein Team (Nuhi Vaiti als Gruppenleiter, Ismail Vaiti als
Gerüstbaumitarbeiter). **We-Plan** = Regie, Sekretariat voll, der ganze Demobetrieb.

**Regeln dazu:**
- Liefert die Datenbank nichts (Migration fehlt, offline, Zugang ohne Firma), bleibt der **letzte bekannte Stand**
  gültig — nie ein Rückfall auf die Standardwerte. Eine Störung darf einer Regie-Firma nicht die Regie wegnehmen.
- Was von den Schaltern abhängt, ist **eine Funktion, keine Konstante** (`ansichten()`, `gruppen()`, `seitenFuer()`,
  `navFuer()`). Eine Modulkonstante stünde fest, bevor die Schalter geladen sind.
- Der Standard ist immer der Stand der Gerüst GmbH. Wer einen Schalter einbaut, lässt deren Ansicht unverändert.

Wo die Schalter wirken: `src/lib/ansicht.ts`, `src/ui/Shell.tsx`, `src/main.tsx` (Routen, nachgeladen),
`src/seiten/Erfassung.tsx`, `Cockpit.tsx`, `Start.tsx`, `StartChef.tsx`, `StartSekretariat.tsx`, `Zusatzauftrag.tsx`,
`verwaltung/Kunden.tsx`, `src/lib/demo.ts` (lädt `demo_regie.ts` nur im Regie-Modus).

### Umstellung (Reihenfolge einhalten)

1. Supabase › Authentication › Sign In / Providers › Email: **«Confirm email» aus**.
2. Die Firmen-Zugänge anlegen (ein Befehl, Passwörter nie in einer Datei).
3. Migration `0019` im SQL-Editor ausführen. Sie sucht die Zugänge an ihrer Mailadresse.
4. Erst dann die neue App-Fassung ausliefern. Vorher sperrt sie alle aus, weil es noch keine Zugänge gibt.

Danach darf im Dashboard auch «Allow anonymous sign-ins» aus.

## Deutschland-Fassung je Firma (T-54, 0075, 07.12.2026)

Amir: Zugang für einen Bauführer aus Deutschland (Ömer). Spalte `firma.land` (`CH` Standard, `DE`), Prüfregel
`firma_land_check`. Umstellen wie die Zusatzfunktionen: bei echten Firmen **nur PureFlow per SQL** (`firma_schutz`,
42501 «Das Land der Firma stellt nur PureFlow ein.»), in der Demo-Firma das Büro unter Verwaltung → Demo →
«Für Vorführungen» → «Land» (seit T-70; Schalter `.schiene`, lädt neu). Echte CH-Firmen sehen die Karte nicht; eine DE-Firma sieht ihr Land zum Ansehen.
**Bestehende Firmen ändern sich um keinen Pixel:** jede Hilfe gibt für CH genau das Alte zurück, und der Übersetzer
im DOM ist bei CH nie eingeschaltet.
- **Eine Quelle:** `supabase/functions/_shared/land.ts` (Begriffe `BEGRIFFE`, `geld`/`betragZahl`/`geldTeile`,
  `rundTotal`, `mwstRappen`/`mwstSatzText`, `landText` mit `ERSETZUNGEN_DE`, `landDerFirma` für die Functions).
  `src/lib/land.ts` hält das aktuelle Land (`landSetzen` aus einstellungen.ts bzw. auf /b/ aus der Antwort von
  `bestaetigung`), `t()` für Texte ausserhalb des DOM (Teilen, CSV, Dateinamen) und `landAnzeigeAnwenden()`: bei DE
  schreibt ein Übersetzer (uebersetzer.ts, wie Albanisch) alle sichtbaren Texte um. Neue Texte brauchen darum nichts
  Besonderes — nur keine eigenen `if (land === 'DE')`. Geld nur über `formatChf()` (folgt dem Land) bzw. `geldTeileJetzt()`.
- **Daten werden nie umgeschrieben (Skeptiker E-47/E-50):** «Bauhof Franken GmbH», «Regiebau AG», «Theater Regie
  GmbH», «Treffpunkt Fr. 7 Uhr», «Fr. 4.12.», «Fr. 12.30 Uhr» bleiben. Darum: nur ganze Wörter und eine feste Liste
  bekannter Zusammensetzungen (`REGIE_ZUSAMMEN`/`REGIE_BINDESTRICH` in land.ts — neue Zusammensetzung in der
  Oberfläche → dort eintragen); «Regie» nicht vor GmbH/AG/&…; «Fr.» nur vor einem Betrag mit Hochkomma, Rappen oder
  «.–», nie vor «Uhr»/«h»/Zeitspanne und nie als Datum ohne Jahr («Fr. 4.12.»); «Franken»/«Rappen» nur in «in
  Franken»/«auf 5 Rappen». **Im Browser jeden Freitext und Namen in `<Daten>` (src/ui/Daten.tsx) packen** —
  Transkript, Kommentar, Notiz, `x.hinweis`, Beschrieb, Bezeichnung, Kunde, Name, Adresse, Treffpunkt. `<Daten>` gibt
  bei CH nur den Inhalt zurück (bestehende Firmen: gleiches DOM), bei DE `<span data-daten>`, den der Übersetzer der
  Deutschland-Fassung überspringt (`DATEN_SELEKTOR`; Albanisch/Englisch weiter nur `data-bleibt-deutsch`).
  `land_daten.test.ts` prüft mit `daten_pruefung.ts` über den Syntaxbaum **alle** .tsx in src — eine neue Seite mit
  einem ungeschützten `{p.name}` macht den Test rot. Zeilen aus Hilfen (Posteingang) mit `data-daten` am Element.
  PDF: `t()` schreibt Text unverändert, Begriffe aus `begriffe(land)`, nur Vorlagensätze über `v()`. Mail:
  `landVorlage(land)` — Daten als `D(x)` bzw. im HTML `D(h(x))`, `L()` schreibt nur den Rest um. Teilen-Text
  (WhatsApp) mit `b().regierapport`, nicht über `t()`.
- **Ersetzt bei DE:** Regierapport(e/s/en) → Stundenlohnzettel(s/n) · Regiearbeit(en) → Stundenlohnarbeit(en) ·
  Regie → Stundenlohnarbeiten («War das Regie?» → «Waren das Stundenlohnarbeiten?») · Regie-X/RegieX → Stundenlohn-X
  (nur bekannte, nie «Regierung»/«Regiebau») · «Fr. 1'234.50» → «1.234,50 €» · CHF → EUR · «in Franken» → «in Euro» ·
  «auf 5 Rappen» → «auf den Cent» · MWST → MwSt. ·
  Znüni → Frühstückspause · Natel → Handy · Offerte → Angebot · innert → innerhalb von · retournieren → zurücksenden.
  Kachel auf der Startseite kurz «Stundenlohn» (`b().regieKurz`). Briefkopf: «USt-IdNr.», IBAN DE. CSV: EUR + Dezimalkomma.
  Wörter, die auch in Namen stehen (Spital, Velo, Trottoir), bewusst nicht.
- **Rundung:** CH Total auf 5 Rappen, DE auf den Cent — App (`rundTotal` in tarif.ts), PDF/Kundenlink
  (`totalAusZeilen(…, land)`) und Datenbank (`regie_runden(betrag, firma)` in 0075; `regie_betrag_nachfuehren` und
  `regierapport_betrag_schutz` rufen sie). Spalten heissen weiter `_rappen` (bei DE = Cent).
- **MwSt:** CH 8.1 %, DE 19 % (`MWST_ZEHNTELPROZENT`). Die App rechnet heute nirgends MwSt dazu (Beträge netto).
- **PDF/Mail/Kundenlink:** `rapport_pdf.ts` (Tarif-Titel «Stundenlohnsätze 2026/27», Beträge «1.234,50», Menge
  «17,50» statt «17.500» — E-48), `regierapport-senden` (Betreff, HTML, Text), `bestaetigung` (liefert `land`, auch bei
  410/409 und nach POST — E-49; die Seite übernimmt es nur über `landAusAntwort()`, fehlt es, bleibt das Land) —
  **nach dem Einspielen von 0075 neu ausliefern.** Ohne Spalte gilt überall CH.
- **Offen:** Feiertage (Bern, auch in SQL 0051), «ss» statt «ß», SGUV-Tarifliste (Ansätze in CHF erscheinen als €),
  Albanisch/Englisch zusammen mit DE (die Wörterbücher kennen nur die CH-Texte), Bilder in «Neu in Rapporto»
  (NeuBilder.tsx, Beispiel «Fr. 476.00»), Nachtrag-Link /n/ (kennt das Land nicht), Platzhalter im Briefkopf (031 …, .ch).

## Erfassung wie das Wochenblatt (16.09., erweitert 20.09.)

Je Person zwei Werte: **Normal** (Standard 8.4 h = `NORMALTAG_MIN`, Obergrenze) und **Überstunden** (Standard 0),
`zeiteintrag.normal_min` / `ueber_min`. Zwei Team-Regler oben setzen alle gleich, die Zeilen darunter je Person.
Jede Meldung ist `normalfall = true`; `abweichung_typ` / `wer_hats_gewollt` bleiben nur für alte Daten.

**Zeiten von–bis** (Bauführer 20.09.): Umschalter «Stundenzahl | von – bis» fürs Team, je Person überschreibbar. Bis zu
zwei Spannen (Vormittag, Nachmittag), native Uhrzeit-Wahl, Vorgabe **7:00–12:00 und 13:00–offen** — der Mittag 12–13
ist unbezahlt (Amir 20.09., «denke ich» — mit Arbnor bestätigen) und darum als Lücke vorgegeben, **nie abgezogen**.
**Arbeitsbeginn und Mittag je Firma** (0047, Amir 15.10.2026): `firma.arbeitsbeginn_min` / `mittag_von_min` /
`mittag_bis_min`, gelesen über `arbeitstag()` in einstellungen.ts, gesetzt in Verwaltung → Einstellungen → «Arbeitszeiten»
(`arbeitstagSetzen`). Daraus kommen Vorgabe (`standardSpannen(znueni(), arbeitstag())`), Mittag-Hinweis, «Nachmittag»-
Beschriftung und die zwei Wechselzeiten bei zwei Baustellen (vor/nach dem Mittag, die gewählte markiert). Standard =
Gerüst GmbH (7:00, 12–13); Texte sagen bei vollen Stunden weiter «Mittag 12–13» (`mittagText()`, englische Demo). Ohne
«bis» lässt sich nicht speichern; überlappende Spannen auch nicht. Zählt der Mittag mit, sagt es ein Hinweis (kein
Abzug). Summe → Normal (bis 8.4 h) + Überstunden. Spalten `zeiteintrag.von_min/bis_min/von2_min/bis2_min`
(Migration 0016), nur gesetzt, wenn Zeiten eingetragen wurden; Cockpit und «Meine Woche» zeigen sie. Logik + Tests in
`src/lib/zeiten.ts`. Arbeitszeit laut Bauführer 7:00–17:00. Pause am Morgen je Firma (0036, `znueni()` in einstellungen.ts): Standard 9:00–9:30
bezahlt, Abzug nur auf Knopfdruck «− Pause»; Gerüst GmbH 9:00–9:15, immer abgezogen. Seit 0047 muss sie im Vormittag
der Firma liegen (Arbeitsbeginn bis Mittag) — wer die Arbeitszeiten ändert, muss eine Pause, die nicht mehr passt, zuerst verschieben.
**Offen mit Arbnor:** Mittag wirklich unbezahlt? Weitere Pausen? Trägt der Chefmonteur für alle ein? (Die Zeiten selbst stellt jede Firma ein.)

**Überstunden** brauchen ein Warum: die **Sprachnotiz** (Pflicht, ausser das Mikrofon fehlt). Seit 20.09. ist sie immer
da — als **Bemerkung zum Tag**, freiwillig. Der Bauführer sieht Überstunden gelb in der Wochenübersicht, liest die Notiz,
gibt frei. Ob etwas dem Kunden verrechnet wird, entscheidet er in SORBA — die App fragt das nicht.

**Zwei Baustellen am Tag** (0036-Paket, Arbnor 10.10.2026: «bequemer, auf einmal»): «+ Zweite Baustelle heute» unter den
Kacheln, Wechselzeit (Standard 13:00). Die Zeiten bleiben für den ganzen Tag eingetragen; beim Speichern teilt
`spannenTeilen()` sie am Wechsel, `teileAufteilen()` füllt den normalen Tag in der Reihenfolge und gibt den Rest als
Überstunden dem späteren Teil — so zählt der Tag gleich wie auf einer Baustelle. Zwei Meldungen, ein Durchgang; Anreise
nur am ersten Teil der Person, Notiz/Fotos an die Meldung mit den Überstunden. Keine Migration nötig.

**Gäste** (20.09.): «Person hinzufügen» — aus der Mitarbeiterliste, Name ab 2 Buchstaben, max. 5 Treffer, dazu
«Zuletzt dabei» je Team (`localStorage teamgeraet-gaeste-<teamId>`). Gäste landen nur im `zeiteintrag`, nicht in
`team_mitglied`.

**Nur Auto** (20.09.): `OEV_AKTIV = false` in Erfassung.tsx — öV-Chip ausgeblendet, `oev` bleibt im Datenmodell.
Ob öV ganz weg soll: klären, dann Spalte und `oev_standard` aufräumen.

## Sprachnotiz: prüfen in der eigenen Sprache, dann Deutsch (15.09., umgebaut 04.10.)

Der Sprecher kann Deutsch nicht beurteilen — sein Albanisch/Polnisch/Arabisch/Portugiesisch schon (Entscheid Amir,
04.10.2026). Darum drei Schritte:

1. **Erkennen** — die Erfassung schickt das Audio an `transkribieren` (`schritt: 'erkennen'`, `audio_base64` +
   `team_id`). Zurück kommt der Text in der **Sprache des Sprechers** (aus dem Profil, Regel #9: nie raten).
2. **Prüfen** — der Sprecher sieht sein Original, korrigiert es und bestätigt (Frage und Knopf in seiner Sprache,
   `PRUEF_TEXTE` in Erfassung.tsx, `dir="auto"` wegen Arabisch). Spricht er Deutsch, entfällt dieser Schritt.
3. **Übersetzen** — erst der **bestätigte** Text geht an `transkribieren` (`schritt: 'uebersetzen'`) und wird zu
   Schweizer Hochdeutsch. Gespeichert: `transkript` (deutsch), `transkript_quelle` (bestätigtes Original),
   `transkript_sprache`.

Offline oder nicht bestätigt: `db.ts` stösst die nachträgliche Transkription an (beide Schritte automatisch, ohne
Prüfung — der Monteur ist dann nicht mehr da). Die Aufnahme bleibt der Beleg (Regel #8). Cockpit: Notizen ohne
Überstunden erscheinen als Karte «Bemerkung zum Tag».

**Sprachen** (Stand 11.10.2026): de, sq, pt, it, fr, **es**, ar, pl, en — eine neue Sprache braucht: Check-Regeln
`mitarbeiter_sprache_check` + `tagesmeldung_transkript_sprache_check` (Migration), `SPRACHEN` + `AZURE_GEBIET` in der
Function, `PRUEF_TEXTE` in Erfassung.tsx (Frage + Knopf in der Sprache), die Namenslisten in Mitarbeiter.tsx,
Cockpit.tsx, Tag.tsx, RegieDetail.tsx, ui/Sprachnotiz.tsx. Die Übersetzung hat ein **Glossar der Gerüstbau-Wörter**
(andamio/ponteggio/… = Gerüst, nivel = Lage, tablón = Belag …) in `ANWEISUNG`. Spanisch geprüft 11.10. mit Azure-Stimmen
aus Spanien, Mexiko und Kolumbien: Erkennung wortgenau, Übersetzung fachlich richtig.

**Übersetzung geprüft 13.10.2026** (Amir: «Albanisch übersetzt nicht gut», «Italienisch, Arabisch, Polnisch, Spanisch müssen
perfekt sein»): Prüfstand mit Azure-Stimmen, 46 Baustellensätzen in 7 Sprachen inkl. Kosovo-Albanisch, levantinischem
Arabisch, Lateinamerika-Spanisch und deutschen Wörtern im Satz. Ergebnis: Übersetzung aus *bestätigtem* Text in allen
Sprachen richtig. Darum in `_shared/uebersetzung.ts`: `REGELN` (Person, Verneinung, verlangt≠erlaubt, Rollen fest:
capo/jefe = Chef, capocantiere/encargado = Polier, jefe de obra = Bauführer, direzione lavori = Bauleitung; deutsche Wörter
im fremden Satz; lieber «…» als erfinden), `MUNDART` je Sprache, Kontext (Baustelle + Leute im Team, `_shared/kontext.ts`,
die Erfassung schickt `team_id`/`baustelle_id`) — damit wird «artrase» wieder «Aarstrasse». 429 von Mistral → Wiederholung.
`mistral-large-latest` war NICHT besser (erfand mehr) und lief in die Mengenbremse. Die Erkennung (Azure) bleibt die
Schwachstelle bei Mundart und deutschen Wörtern («Gerüst» → «Jerust»); eine Phrasenliste hilft Azure nachweislich nicht.
Darum ist der Prüfschritt (Sprecher korrigiert sein Original) wichtig.

Das Ohr ist austauschbar: nur `stt()` in `supabase/functions/_shared/ohr.ts`. Heute Mistral Voxtral
(kann kein Albanisch, Arabisch/Polnisch schwach); geplant Azure AI Speech, Region Schweiz Nord — siehe
«Offene Entscheidungen». Die Übersetzung aus bestätigtem Text ist geprüft für sq/pl/pt/ar (04.10.).

## Oberfläche auf Albanisch für die Baustelle (19.11.2026, Erin)

Chefmonteur (auch Teamgerät) und Monteur schalten oben rechts mit **«Shqip»** die Oberfläche auf Albanisch, mit
**«Deutsch»** zurück (`ui/SpracheKnopf.tsx`, Wahl im Gerät `localStorage oberflaeche-sq`). Kein Neuladen — eine halb
ausgefüllte Tagesmeldung bleibt. Büro-Ansichten bleiben immer deutsch, auch auf demselben Gerät.
- Übersetzt wird im DOM wie bei der englischen Demo, aber umkehrbar (`lib/uebersetzer.ts`, `lib/albanisch.ts`).
  Wörterbuch + Muster in `lib/albanisch_woerter.ts` (+ Tests). Fehlt ein Text, bleibt er deutsch — nie raten.
- **Bleibt deutsch:** Baustelle, Adresse, Treffpunkt («Werkhof»), Hinweise des Büros, Namen. Markieren mit
  `data-bleibt-deutsch` (Tageskarte in StartChef.tsx). «Werkhof» steht absichtlich nicht im Wörterbuch.
- Gespeichert wird weiter alles deutsch; der Bauführer merkt nichts. Der «Teilen»-Text für den Team-Chat bleibt deutsch.
- **Wer neue Texte in Chefmonteur-/Monteur-Seiten einbaut, ergänzt sie in `albanisch_woerter.ts`** (Textknoten einzeln:
  `Noch {n} Meldung{en}` = drei Schlüssel). Begriffe: Bauführer = shefi i kantierit, Chefmonteur = shefi i ekipit,
  Überstunden = orë shtesë, Sprachnotiz = mesazh zanor, Gast = ndihmës, Regie bleibt Regie — mit Leuten von der
  Baustelle prüfen.

## Materialliste und Lager (T-17, 0064, 04.12.2026)

Nur mit `funk_material` (0061); ohne Schalter ändert sich nichts. Demo-Firma: «Demo laden» legt Favoriten und Listen an.
- **Chefmonteur** (Teamgerät/Handy, `/material`, Karte auf StartChef): meldet je Baustelle eine Liste für **heute oder
  den nächsten Arbeitstag** (`tagWahl`), freie Positionen (Menge freiwillig) + Schnellwahl aus den Firmen-Favoriten.
  Mehrere Listen pro Tag; ändern/zurückziehen, solange nichts abgehakt ist. **Bewusste Ausnahme von Regel #2**
  (Freitext), so bestellt. Offline über die Dexie-Warteschlange (`material`, ganze Fassung je Liste, Regel #5).
- **Lagerist** (Rolle `lager`, eigenes Konto über die Kontenverwaltung, `StartLager`): sieht nur Materiallisten der
  eigenen Firma (Offen/Erledigt, je Tag und Baustelle), hakt Positionen oder die ganze Liste ab. Keine Stunden, keine
  Regie, keine Personendaten: RESTRICTIVE `<tabelle>_nicht_lager` auf allen übrigen Tabellen, `mitarbeiter` nur die
  eigene Zeile, kein Speicher (`anhaenge_nicht_lager`). Albanisch wie Chefmonteur.
- **Büro/Bauführer**: `/material` lesen + abhaken. Favoriten: Verwaltung → «Material» (`MaterialFavoriten.tsx`).
- **Teilen**: Text per `mailto:`, WhatsApp (`wa.me/?text=`), `navigator.share` (`teilenText` in `material.ts`).
- **Datenbank (0064)**: `material_favorit`, `materialliste`, `materialposition` (Lesen je Firma, alle Rollen);
  geschrieben nur über `materialliste_speichern(p)` (Chefmonteur; Büro nur Demo; Tag gestern..+7; abgehakt → RPM01),
  `materialliste_loeschen(id)` und `material_abhaken(liste, position, erledigt)` (Büro/Lager, Liste schliesst/öffnet
  sich selbst). Schalter aus → `material_erlaubt()` sperrt Anlegen, Abhaken, Favoriten und Lager-Konten (ausser Demo).
  `konto_anlegen`/`konto_rolle` kennen `lager`. Läuft 0063 nach 0064 ein, 0064 nochmals einspielen (Regel auf `nachtrag`).

- **Darstellung (T-29, 05.12.2026, Amir):** Lager/Büro am PC (ab lg) «Kommissionier-Board» (Konzept A): Kopf mit
  Zusammenfassung (`zusammenfassung`), je Tag eine Spalte (`boardSpalten`; «Überfällig» nur wenn nötig, bernstein),
  mehr als drei Spalten waagrecht mit Pfeil. Handy/iPad «Tagesplan/Lieferschein» (Konzept C): Tag blättern + Kärtchen
  (`handyTage`), je Baustelle ein Blatt, grosse Abhak-Zeilen, «Alles bereit · Team N» klebt unten. Beide und der
  Chefmonteur zeigen jede Bestellung gleich (`Packliste`/`Zeilen`). Tagesüberschrift über `tagTitel` (nie doppelt),
  Zeit = Bestellzeit (`bestellZeit`) — eine Abholzeit gibt es nicht. Shell-Prop `board` macht auch den Lageristen am PC breit.

## Kundenlink mit Unterschrift (T-8, 0062, 03.12.2026)

Der Geschäftsführer einer neuen Gerüstbaufirma will eine echte Unterschrift im Regierapport statt eines Klicks.
- **Wann:** nur, wenn die Firma **des Rapports** Regie hat UND `funk_unterschrift` (0061). Das entscheidet die Edge Function
  `bestaetigung` auf dem Server (`unterschriftVerlangt` in `_shared/unterschrift.ts`) und meldet es im GET als
  `unterschrift_verlangt` — der Kunde ist nicht angemeldet, `funktion()` der App gilt für ihn nicht. Ohne Schalter ist
  alles wie vorher (Klick, mitgeschickte Unterschrift wird ignoriert). Fehlen 0061/0062, gilt «nicht verlangt».
- **Seite** (`Bestaetigung.tsx`): Unterschriftsfeld + Pflichtfeld «Name in Druckschrift»; «Unterschreiben und
  bestätigen» erst, wenn beides da ist («Es fehlt noch: …»). Rückfrage wie bisher, ohne Unterschrift.
- **Feld** `src/ui/Unterschrift.tsx` — **wiederverwendbar** (Nachtrag T-9): Pointer Events mit `getCoalescedEvents`,
  Kurven durch die Mitten, Fläche × devicePixelRatio (max. 3), `touch-action: none` nur auf dem Feld, «Löschen»,
  Stand vorgelesen (aria-live). Gibt nach jedem Strich ein PNG (Ausschnitt, durchsichtig, max. 1200 × 500) oder null.
  Zu kurz = Gesamtstrich < 90 px oder schmaler als 40 px. Logik + Tests in `src/lib/unterschrift.ts`.
- **Speichern** (Edge Function, Service-Role): Name (2–80 Zeichen, ≥ 2 Buchstaben, bereinigt) und PNG prüfen (echte
  PNG-Signatur, IHDR, IEND, Masse 20–4000 px, ≤ 200 KB; sonst 400 mit `feld`) → Bild nach
  `rapporte/<id>/unterschrift-<uuid>.png` (eigener Name je Versuch, nie überschreiben) → Stand, `bestaetigt_am`,
  `unterschrieben_von`, `unterschrift_pfad` in **einer** Änderung mit `.in('status', BEIM_KUNDEN)`. Scheitert das
  Hochladen, ändert sich nichts; scheitert die Änderung, bleibt nur eine unbenutzte Datei (Regel #8). Zeit = `bestaetigt_am`.
  `zustellung_log.detail` bekommt `unterschrieben_von` + `unterschrift: true`.
- **Datenbank (0062):** Spalten `regierapport.unterschrieben_von`, `unterschrift_pfad` (beides oder nichts, Pfad nur im
  eigenen Ordner), `versendet_von`. Auslöser `regierapport_unterschrift_schutz`: setzen nur Service-Role und nur zusammen mit «bestätigt»;
  nach der Bestätigung gesperrt für alle. Speicher-Regel `anhaenge_firma_schreiben`: das Büro darf in `rapporte/…`
  keine Datei «unterschrift…», «bestaetigt-…» oder «fassung-…» hochladen (sonst Fälschung). Demo-Firma (`ist_demo`) ausgenommen, wie 0060.
- **PDF** (`rapport_pdf.ts`): unterschrieben → Block «Bestätigt durch» mit Bild, Name, «Digital unterschrieben am
  03.12.2026, 14:32 Uhr» (Europe/Zurich, `zeitCh`) statt Unterschriftszeile/Fristsatz; rutscht bei Platzmangel auf
  Seite 2. **Nach der Unterschrift erzeugt `bestaetigung` das PDF sofort neu** (Entscheid Lead T-8: Kunde und Büro
  bekommen nie ein PDF ohne Unterschrift als «bestätigt»): neue Datei `rapporte/<id>/bestaetigt-<uuid>.pdf`
  (`bestaetigtPdfPfad`, `upsert: false`), das versandte `rapporte/<id>.pdf` bleibt liegen (Regel #8), `pdf_pfad` zeigt
  auf die neue — der Kundenlink bietet sie zum Herunterladen an. Scheitert das PDF, bleibt die Bestätigung gültig:
  `console.error` + `detail.pdf_fehler` im Verlauf («Unterschriebenes PDF nicht erstellt»), das Büro drückt wie bisher
  «PDF mit Unterschrift» (`regierapport-pdf`). Gelungen: `detail.pdf` = neuer Pfad.
- **Versandter Beleg bleibt (E-4/E-6, Regel #8):** Kein PDF wird je überschrieben (`upsert: false`). `rapporte/<id>.pdf`
  nur, solange der Rapport **nie versendet** war (`versendet_am` leer, `pdfZiel` in `rapport_pdf.ts`) und die Datei noch
  nicht existiert — sonst `fassung-<uuid>.pdf`. Nach dem Versand immer eine neue Datei:
  bestätigt → `bestaetigt-<uuid>.pdf`, sonst (auch nach «Korrigieren») → `fassung-<uuid>.pdf`; `pdf_pfad` zeigt auf die
  neueste. Gilt für Büro-«PDF», «PDF mit Unterschrift» und erneuten Versand.
- **Beleg-Schutz (E-5/E-6, Auslöser `regierapport_beleg_schutz`):** `versendet_von` und `versendet_am` setzt nur der
  Server (Service-Role; nie leeren, nie ändern — die App schreibt `versendet_am` nur bei «Demo laden»),
  `pdf_pfad` nach dem Versand nur der Server; vor dem Versand wie bisher. Demo-Firma ausgenommen (wie 0060).
- **Härtung Kundenlink:** Der Server zählt die Tinte im PNG (`unterschriftTinte`: entpacken mit `DecompressionStream`,
  Filter rückgängig, ≥ 100 deckende Pixel über ≥ 30 px) — leeres Feld oder Punkt → 400. Bewusst das Bild statt
  mitgeschickter Strichlängen: gespeichert und gezeigt wird das Bild, Strichdaten könnte jeder ebenso erfinden.
  Ungültiges JSON → 400 «Ungültige Anfrage.»; 500 nur allgemein (Details nur im Log). Scheitert die Abfrage von
  Schalter/Firma aus anderem Grund als fehlender Spalte → 503 «Bitte später nochmals versuchen» statt ohne Unterschrift.
- **Sachbearbeiter im PDF:** `regierapport-senden` speichert den Namen aus der Sitzung des Aufrufers in
  `regierapport.versendet_von` (0062; Zeitplan/Erinnerung ohne Aufrufer lässt ihn stehen). `rapportPdfErzeugen` nimmt
  den Aufrufer, sonst `versendet_von`, sonst wie bisher die Firma (alte Rapporte ohne Wert).
- **Büro** (`RegieDetail.tsx`): Karte «Unterschrift der Bauleitung» (signierter Link 5 Min., Name, Zeit) über dem Verlauf;
  im Verlauf «unterschrieben von …». Lesen nur Büro (0048 + `anhang_gehoert_firma`).
- **Demo:** mit eingeschaltetem Schalter bekommen bestätigte Demo-Rapporte eine erfundene Unterschrift (`demoStriche`,
  im Browser zu PNG) und einen ganzen erfundenen Namen («M. Huber» → «Marco Huber», `demoDruckname`).
- Nach Änderungen: `bestaetigung`, `regierapport-pdf`, `regierapport-senden` neu ausliefern (alle nutzen `_shared`).

## Nachtrag: Kunde unterschreibt vor der Arbeit (T-9, 0063, 03.12.2026)

Amir: «Das mit Nachtrag soll einfach sein, wenn der Kunde was extra will. Der Kunde sagt dem Büro, was er zusätzlich
will. Der Bauführer macht das dann.» Kein Preis. Nur mit Regie + `funk_nachtrag` (0061) — geprüft auf dem Server
(RPC und beide Edge Functions, Firma des Auftrags). Ohne Schalter ist der Zusatzauftrag genau wie vorher.
- **Erfassen** (`Zusatzauftrag.tsx`, nur Büro): mit Schalter Schritt 5 «Unterschrift vom Kunden» (Ja, vor der Arbeit /
  Nein, nur erfassen; Standard Ja). Bei Ja: Pflichttext «Was genau?» (= `zusatzauftrag.notiz`, das unterschreibt der
  Kunde), E-Mail des Kunden mit Vorschlägen (Kunden-Mail, `weitere_emails`), Tag = «gewünschter Termin». Knopf
  «Nachtrag senden». **Braucht Netz** (bewusst nicht über die Offline-Warteschlange — ohne Link nützt der Nachtrag
  nichts): RPC `nachtrag_anlegen` legt Auftrag + Nachtrag in **einer** Transaktion an (wiederholbar über
  `client_uuid`), dann `nachtrag-senden`. Scheitert nur der Versand: Auftrag steht als «noch nicht gesendet» mit Knopf
  «An den Kunden senden».
- **Stand** (abgeleitet in `zusatzauftrag_stand`, nie geklickt): `wartet_unterschrift` (Nachtrag erstellt/gesendet,
  nicht unterschrieben) und `abgelehnt` («Nicht so — bitte melden») kommen nach den Regierapport-Ständen und vor
  `gemeldet`. Beide sind **nicht** «bestellt» → erscheinen weder beim Team (StartChef) noch in der Regie-Vorschau, und
  `ohne_meldung` gilt nicht. Neue Spalte `nachtrag_stand` ('entwurf' | 'wartet' | 'unterschrieben' | 'abgelehnt' |
  null) über `zusatzauftrag_nachtrag()` (security definer, nur eigene Firma — der Chefmonteur sieht den Stand, aber
  weder Token noch Kunden-Mail). Mit Unterschrift → wieder `bestellt` usw.
- **Kein Rapport ohne Unterschrift** (Server, nicht nur die Oberfläche): Auslöser `regierapport_nachtrag_pruefen`
  auf `regierapport` (insert und update of `zusatzauftrag_id`) lehnt jeden Rapport auf einen Nachtrag ohne
  Unterschrift ab — auch abgelehnt, auch über `regierapport_anlegen` oder Umhängen. Aufträge ohne Nachtrag: wie bisher.
- **Nur unterschreiben, was gesehen wurde** (E-8): `nachtrag-senden` schickt ZUERST die Mail und setzt erst danach Inhalt,
  Adresse, Token und Fassung (`versendet_am`) in EINER bedingten Änderung (`versenden()`/`versandAenderung()` in
  `_shared/nachtrag.ts`). Mailfehler (502) → nichts geändert, der alte Link gilt weiter. `nachtrag_schutz` erzwingt es
  auch in der DB (Inhalt/Adresse/Token nur mit neuer Fassung, auch für die Service-Role). Beim Unterschreiben und
  Ablehnen ist `fassung` **Pflicht** (`fassungPasst`), fehlt sie oder ist sie alt → 409 «Seite neu laden».
- **Leere Unterschrift** (durchsichtig, nur ein Punkt) → 400 über `unterschriftTinte` aus T-8 (E-7). 500er-Antworten
  beider Functions nur mit allgemeinem Text, Einzelheiten ins Log.
- **Tabelle `nachtrag`** (1:1 zum Zusatzauftrag, eigene Tabelle statt Spalten: Token und Kundendaten liest nur das
  Büro, die Offline-Warteschlange bleibt unberührt): `token`, `kunde_email`, `inhalt` (beim Versand festgehalten — das
  liest und unterschreibt der Kunde, spätere Änderungen am Auftrag zählen nicht), `versendet_am/_von`, `angesehen_am`,
  `unterschrieben_am/_von`, `unterschrift_pfad`, `pdf_pfad`, `abgelehnt_am`, `ablehnung_text`, `verlauf` (jsonb).
  Rechte: lesen nur Büro der Firma; schreiben direkt nur die Demo-Firma, sonst nur über RPC und Edge Functions
  (Service-Role). Auslöser `nachtrag_schutz`: Unterschrift/Ablehnung/PDF nur Service-Role; nach der Unterschrift
  gesperrt (nur `pdf_pfad`, `verlauf`, `angesehen_am`), Löschen dann verboten («bleibt als Beleg»).
  `zusatzauftrag_nachtrag_sperre`: nach der Unterschrift sind Baustelle, Tätigkeit, Text, Besteller, Kanal am Auftrag
  fest (der Tag bleibt planbar). Demo-Firma ausgenommen.
- **Kundenlink `/n/:token`** (`NachtragLink.tsx`, ohne Login wie `/b/`; `main.tsx` `kundenlink()`): liest den
  festgehaltenen Inhalt, Unterschriftsfeld (`src/ui/Unterschrift.tsx`) + «Name in Druckschrift» Pflicht, oder «Nicht so
  — bitte melden» mit Text (Pflicht, ≤ 2000). Antworten deutet `src/lib/nachtraglink.ts`. Edge Function `nachtrag`
  (--no-verify-jwt): GET 404 für unbekannt/nie gesendet/Schalter aus, 410 abgelaufen (60 Tage nach Versand, 30 nach
  Unterschrift/Ablehnung), setzt einmal `angesehen_am`. POST prüft Name und PNG wie T-8 (`_shared/unterschrift.ts`,
  400 mit `feld`), `fassung` (= `versendet_am`) muss stimmen (sonst 409 «inzwischen geändert»), doppelt unterschreiben
  = harmlos (erste Zeit bleibt), nach «Nicht so» erst wieder nach erneutem Senden.
- **Senden** (`nachtrag-senden`, nur Büro, `aufrufer()`): Empfänger wie Regie (Kunden-Mail, weitere, gleiche Domain,
  Testempfänger; sonst 403 mit `feld`), reservierte Domains nur simuliert, Absender «<Firma> via Rapporto», Antwort an
  Briefkopf-Mail, Link aus `konfiguration.APP_URL`. Nochmals senden (auch nach «Nicht so», mit angepasstem Text) geht bis
  zur Unterschrift; an eine neue Adresse → neuer Token (alter Link 404).
- **Nach der Unterschrift**: PNG nach `nachtraege/<id>/unterschrift-<uuid>.png`, PDF «Nachtrag» (`_shared/nachtrag_pdf.ts`,
  Briefkopf wie Regie, Auftraggeber/Objekt/Sachbearbeiter, Arbeit + Text, gewünschter Termin, Block «Unterschrieben
  durch» mit Bild, Name, «Digital unterschrieben am … Uhr über den Link zum Nachtrag») nach
  `nachtraege/<id>/nachtrag-<uuid>.pdf`, per Mail an den Kunden (simuliert für Test-Domains); Fehler nur im `verlauf`.
  Dateien in `nachtraege/` lesen nur das Büro (`anhang_gehoert_firma`), hochladen nur Service-Role und Demo
  (einschränkende Regel `anhaenge_nachtraege_nur_server`).
- **Mehrere Tage** (T-25, 0069): «Wann?» mit Umschalter «Ein Tag | Mehrere Tage» (`src/ui/TerminWahl.tsx`, gekapselt
  für den Umbau der Seite), `geplant_bis` null = ein Tag. Anzeige überall über `terminText(von, bis)` («Mo 7.12. –
  Fr 11.12.2026», `_shared/termin.ts`, in der App `lib/termin.ts`): Liste, Chefmonteur «für 7.12.–11.12.», Regierapport,
  Kundenlink, Mail und PDF (`wunschTermin`, ein Tag wie bisher «07.12.2026»). Ohne 0069 (Spalte fehlt): kein Umschalter,
  Abfragen ohne die Spalte, `nachtrag-senden` liest ohne; ein wartender Auftrag mit «bis» geht mit «bis …» in der Notiz
  raus (`ohneBis` in db.ts). Rechte-Test `tests/lokal/rechte_0069_zusatzauftrag_bis.sql` (zurückgerollt, 34 Fälle).
- **Büro sieht den Stand**: Liste «Offen» enthält wartende/abgelehnte Nachträge («wartet auf Unterschrift» neutral,
  «Kunde: nicht so» Bernstein mit Text und «Anpassen und neu senden»), unterschrieben mit Name, Zeit und «PDF ›».
  Posteingang (neue Art `nachtrag`, nur Auslöser `posteingang_nachtrag`): «Nachtrag unterschrieben» (→ einplanen) und
  «Nachtrag abgelehnt» (→ anrufen; erledigt, sobald neu gesendet). Startkarte «Regie und Zusatzaufträge»: «n Nachträge
  warten auf die Unterschrift des Kunden» als Hinweis (keine Aufgabe), Schritte «Nachtrag abgelehnt — Kunde anrufen»
  (dringend) und «Nachtrag unterschrieben — einplanen» (in die Planungswoche des gewünschten Tags; verschwindet, wenn
  der Tag vorbei ist oder das Team gemeldet hat — Zusatzauftrag und Planung sind nicht verbunden).
- **Demo**: mit Schalter drei Nachträge (wartet, unterschrieben mit gezeichneter erfundener Unterschrift, «Nicht so»);
  Unterschrift/Ablehnung als Änderung nach dem Einfügen, damit der Posteingang sie zeigt. Ohne 0063 übersprungen.
- Nach Änderungen: `nachtrag` (**--no-verify-jwt**) und `nachtrag-senden` ausliefern; beide bündeln `_shared/nachtrag.ts`,
  `nachtrag` auch `nachtrag_pdf.ts`, `unterschrift.ts`, `linkfrist.ts`, `zugang.ts`.

## Baustellen-Chat mit Fotos und Unterlagen (T-19, 0066, 04.12.2026)

Nur mit `funk_chat` (0061, `funktion('chat')`) — ohne Schalter kein Menüpunkt, keine Route, keine Karte, und die DB
nimmt keine neue Nachricht/Unterlage/Datei an (`RPC10`, auch in der Demo-Firma). Alte Nachrichten bleiben lesbar (Belege).
- **Wer:** je Baustelle ein Chat zwischen Büro (Bauführer, Sekretariat voll, Firmen-Zugang/Teamgerät) und dem
  Chefmonteur der Teams, die dort eingeplant sind oder waren (`jahresplan`) oder gemeldet haben (`tagesmeldung`).
  **Monteur: bewusst nicht** (Leitung Büro ↔ Chefmonteur, kein Gruppenchat aller Leute). **Lagerist (0064): nichts** —
  alle Regeln in 0066 lassen nur `aktuelle_rolle() in ('buero','chef')` zu (Liste, kein Ausschluss), auch die Dateien.
  Der Chefmonteur schreibt immer als eines seiner Teams (`seite='team'`); das Teamgerät (Rolle Büro) darf als Team
  schreiben, aber nur für ein Team, das auf der Baustelle ist oder war.
- **Chat ≠ Erfassung (Regel #2):** freier Text ist hier erlaubt — es ist eine Nachricht, keine Zeit/Meldung. Für die
  Baustelle trotzdem Schnellantworten («Verstanden», «Erledigt», «Wir sind unterwegs», «Bitte zurückrufen», «Material
  fehlt»): die Taste zeigt die Sprache des Geräts (Albanisch), geschickt wird der deutsche Text. Inhalte bleiben, wie sie
  geschrieben wurden (`data-bleibt-deutsch`).
- **Nachrichten** (`chat_nachricht`): Text (≤ 4000), Foto (`fotoVerkleinern`), Datei (PDF/Plan ≤ 20 MB; keine
  ausführbaren/HTML/SVG). Neueste unten, Tagestrenner, Zeit und Absender. Absender, Konto, Person, Team-Name und
  `erstellt_am` setzt der Auslöser `chat_nachricht_pruefen` aus der Sitzung (`geschrieben_am` vom Gerät, höchstens 7 Tage
  zurück — «geschrieben 7:40», wenn offline geschrieben). Der Auslöser ist **security invoker** (sonst wäre
  `current_user` immer der Eigentümer und der Schutz griffe nie). **Nichts löschen, nichts ändern** (keine Rechte für
  update/delete); nur **zurückziehen** durch den Absender innert 5 Minuten (`chat_zurueckziehen`, `RPC11` danach) — der
  Inhalt bleibt in der DB (Beleg), in der App ist die Nachricht **ganz weg** (T-50, 0073, Amir: «wenn man zurückzieht soll
  es weg sein»): Verlauf filtert zentral (`sichtbar` in `zusammenfuehren`/`nachTagen`, auch Tagestrenner und Kopf), die
  Listen-Vorschau (`chat_uebersicht`) zeigt die letzte nicht zurückgezogene, `letzte_zurueck` ist immer false; das offene
  Posteingang-Bündel zählt sie nicht mehr (leer → Eintrag weg). Test: `tests/lokal/rechte_0073_chat_zurueck.sql` (25 Fälle).
- **Unterlagen** (`baustelle_unterlage`): nur das Büro legt ab (Titel, Datei), das Team sieht sie am Handy (Tab
  «Unterlagen», `/chat/<id>?tab=unterlagen`, Link auch aus Verwaltung → Baustellen). Alte Fassungen **ausblenden**
  (`ausgeblendet_am`) statt löschen — das Team sieht ausgeblendete nicht mehr, das Büro schon (wieder einblenden geht).
- **Dateien** im Eimer `anhaenge`: `baustellen/<baustelle>/chat/<nachricht>/<datei>` und
  `baustellen/<baustelle>/unterlagen/<id>.<endung>`. `anhang_gehoert_firma` (Fassung 0063 + Ordner `baustellen`): lesen,
  wer den Chat sehen darf. Einschränkende Regel `anhaenge_baustellen_schreiben`: nur mit Schalter, Unterlagen nur Büro,
  Chat nur im Ordner einer Nachricht. Die 20 MB prüft die Spalte und die App (nicht die Speicher-Regel).
- **Ungelesen:** `chat_gelesen` (je Zugang, Baustelle, Leser 'buero' oder Team) über `chat_gelesen_setzen`; Liste über
  `chat_uebersicht(p_team)` (Büro: Baustellen mit Nachrichten/Unterlagen und ±14 Tage eingeplante; Team: eingeplant ±30
  Tage, gemeldet in 30 Tagen oder mit Nachrichten). Zähler auf der Startkarte des Chefmonteurs (`ChatKarte`).
- **Posteingang/Push** (wie 0051/0052): Auslöser `chat_nach_neu` bündelt je Baustelle und Empfänger («3 neue
  Nachrichten · <Baustelle>», Art `chat`, Ziel `/chat/<id>`); Team schreibt → Büro; Büro oder anderes Team schreibt →
  die **aktuellen** Teams (eingeplant ±14 Tage oder in 30 Tagen geschrieben) + Push (`push_ausgang` Art `chat`, höchstens
  eine pro Minute, Team und Baustelle, nicht für nachträglich eingefügte). Gelesen im Chat schliesst das Bündel.
  Live-Aktualisierung: beide Tabellen in `supabase_realtime` (0055), `useChatLive`.
- **Offline** (`db.ts`, Dexie v6 `chat` + `chatDateien`): Nachricht und Datei gehen in die Warteschlange (`enqueueChat`),
  `flushChat` lädt die Datei hoch und fügt mit `on conflict do nothing` ein (id vom Gerät). Liste und Verlauf aus dem
  Vorrat (`chatliste:<team|buero>`, `chat:<baustelle>`). Unterlagen ablegen braucht Netz.
- **Löschen einer Baustelle:** Nachrichten und Unterlagen zählen als Belege (`entfernen.ts`) → nur «inaktiv».
- **Demo** (`demo_chat.ts`): mit Schalter drei Gespräche auf heute eingeplanten Baustellen (eine Nachricht vom Team ist
  für das Büro neu) und ein gezeichneter Gerüstplan als PDF (ohne Bibliothek). Absender und Zeit darf nur die Demo-Firma
  setzen; «Alles leeren» ruft `chat_demo_leeren()` (Dateien bleiben im Speicher, an keiner Zeile, niemand liest sie).
- **Teams auf der Baustelle (T-52, Amir 06.12.2026: «welches Team und wer im Team ist»):** oberster Abschnitt der
  Infospalte (Büro am PC, ab 1280 px rechts, darunter in der Schublade «Infos»). Dieselbe Karte wie vorher «Eingeplant»
  (Kürzel, Teamname, «Heute und morgen · 3 Leute»), darunter die Namen «Francesco Gallo (Chef) · Kevin Keller · …».
  Reihenfolge je Team einmal: heute/morgen eingeplant, sonst nächster Einsatz («ab Fr 11.12.»), letzter («zuletzt Mi
  2.12.»), beides aus `jahresplan` ±30 Tage, sonst «schreibt im Chat» (Team-Nachrichten im Verlauf). Leute wie die
  Planung: `besetzung()` aus `team_mitglied` (fest) und `einsatz_person` des Tages (heute, morgen, Beginn bzw. Ende des
  Einsatzes); «n Leute» zählt die Namen. Ohne Team: Satz + «In der Planung einteilen ›» (nur wer die Planung hat).
  Liste links (Büro): nach der Konto-Nr. das erste Team derselben Reihenfolge, bei mehreren «Team 1 +1»
  (`listenTeamsLaden`, clientseitig, `chat_uebersicht` unverändert). Keine Migration. Teamgerät/Chefmonteur sehen die
  Infospalte nicht (unverändert). `teamsAus`, `leuteEinsetzen`, `teamText`, `teamNamenText`, `listenTeamsAus` in `chat.ts`.
- Seiten: `src/seiten/Chat.tsx` (`/chat`, `/chat/:id`), `src/lib/chat.ts`, `src/ui/ChatKarte.tsx`. Edge Function
  `push-senden` unverändert (nimmt `ziel` und `bezug_id` schon mit).

## «Neu in Rapporto» — Einführung nach dem Update (T-21, 04.12.2026)

Amir: «wie bei den grossen Apps, wenn man introduced wird». Einmal nach dem Update je Zugang (Auth-Konto) und Gruppe
(Büro = Bauführer/Sekretariat/Firmen-Zugang, Chefmonteur, Lager, Monteur): `localStorage neu-gesehen:<user>:<gruppe>` =
`NEU_VERSION` (`lib/neu.ts`, heute `2026-12b`). **Neue Einführung = neue Karten + neue Version.** Am Handy ganze Seite, am PC
Fenster in der Mitte (`ui/NeuEinfuehrung.tsx`); Bilder sind Nachbauten der echten Bedienelemente (`ui/NeuBilder.tsx`).
Wischen, Pfeiltasten, Escape, Fokus-Falle, «Weniger Bewegung». Nie von selbst in `/erfassung`, `/ansicht`, Kundenlinks.
Wieder aufrufbar: Konto-Menü → «Was ist neu» (nur wenn es Karten gibt).
- Karten nur, wenn `funktion(…)` an ist UND die Ansicht die Seite hat (`seitenFuer`); 0 Karten = nichts. Begleitende
  Karten erscheinen nie allein. Gerüst GmbH sieht nichts; Monteur hat keine Karten.
- Live-Standort-Karte zusätzlich nur, wenn `ui/StandortTeilen.tsx` existiert (T-20, `STANDORT_GEBAUT` in `ui/neuKarten.ts`).
  **T-20 ist auf main** (seit dem Merge in T-21): die Standort-Karten erscheinen jetzt — Büro «Wo die Teams gerade sind»
  (→ `/karte`), Chefmonteur «Standort teilen».
- **Kleine Handys** (E-15): Bühnenhöhe nur aus der Bildschirmhöhe (`clamp(150px, 100dvh − 454px, 420px)`, PC 312 px),
  springt zwischen Karten nicht; das Bild wird darin eingepasst (`Einpassen`, nur verkleinern). Geprüft 360×640 bis
  390×844 und 1366: Titel, Text und «Ansehen» ohne Scrollen sichtbar. Bildteile dürfen sich nicht überdecken (E-16).
- Chefmonteur/Lager albanisch: Texte in den Blöcken `NEU_IN_RAPPORTO` und `NEU_IN_RAPPORTO_2` in `albanisch_woerter.ts`.
  Englische Demo übersetzt (Block `NEU_IN_RAPPORTO` in `englisch_woerter.ts`, alle Karten und Knöpfe, Test in neu.test.ts).
- **Zweite Fassung `2026-12b` (Inhalt T-41, übernommen in T-44 am 06.12.2026 ohne die Optik von T-34 bis T-37):**
  Neuestes zuerst, **höchstens 7 je Gruppe** (`MAX_KARTEN`); Karten der Erstfassung (`frueher`) füllen nur auf,
  begleitende (`begleitend`: Chef-Korrekturtabelle) stehen am Schluss und nie allein. Büro: Leitstand (nur Bauführer,
  `funk_leitstand`), Regierapport selbst erstellen (Seite `regie`), Material als Board, Zusatzaufträge über mehrere Tage,
  Posteingang «Als erledigt markieren» (`/posteingang`). Chefmonteur: Zusatzarbeit über mehrere Tage (nur Regie-Modus,
  Feld `regie`), Chat mit Absender, Material, Standort, Korrekturen als Tabelle. Lager: «Wie ein Lieferschein».
  Büro zusätzlich «Alles in einer Tabelle» (Regierapporte als Tabelle, T-35, Seite `regie`).
  **Nicht** übernommen (Optik zurückgenommen): «Ruhiger und übersichtlicher» / «… leichter zu tippen». Einführung und
  Bilder im flachen Stil von main seit c41f4bd (Stil A aus T-41, ohne die Optik-Karten).
- **Echte Firmen** (nicht `istDemoFirma()`, Lead-Entscheid T-41): Einführung nur, wenn mindestens eine gezeigte Karte an
  einem Firmen-Schalter `funk_*` hängt. Karten ohne Schalter kommen nur mit. Die Gerüst GmbH (alles aus) sieht also
  weiterhin nichts; Demo-Firmen sehen alles, was gilt.

## Startseite Bauführer am PC als «Leitstand» (T-27, 0070, 04.12.2026)

Konzept B («Leitstand — die ganze Woche auf einen Blick»), **nur mit dem Firmen-Schalter `funk_leitstand`** (0070,
Standard aus, wie die übrigen `funk_*`: bei echten Firmen nur PureFlow, Demo-Firma auch das Büro; Verwaltung →
Einstellungen «Startseite als Leitstand»). Amir: die Gerüst GmbH behält ihre Startseite unverändert. Gelesen wird der
Schalter **für sich** (fehlt 0070, ist nur er aus — die Schalter aus 0061 bleiben gültig). Nur ab lg; Handy und iPad
sehen die Kacheln wie bisher. Am PC entfallen Team-Board und Diagramm-Karten (keine doppelten Zahlen).
Aufbau (`seiten/StartLeitstand.tsx`): Kopf «Bauführer · Woche N» + Datum (ohne «+ Zusatzarbeit»/«Planung»), eine weisse
Zahlenleiste (Teams heute, Zur Freigabe, Überstunden Vorwoche, Regie beim Kunden nur mit Regie), die Freigabe-Woche als
Tabelle (Team-Stunden je Tag mit `stunden()`, frei/wartet/Notiz/abends/–, jede Zelle → Wochenübersicht auf Tag und
Team), rechts «Braucht dich» (Fristen, Rückfragen, Nachträge aus `brauchtDich()`, dazu die Tage mit Hinweis — auch ohne
Regie), «Regie und Zusatz» (nur Regie), «Heute im Einsatz» (gemeldete, sonst geplante Baustelle). **Freigeben** «N
freigeben» je Team und «N Tage freigeben»: dieselbe Regel und Funktion wie die Wochenübersicht — `lib/freigabe.ts`
(`hinweisKontext`, `zellStatus`, `teamTage`, `ohneHinweis`, `zeitFreigeben`), Cockpit nutzt sie ebenso. Rechnerei der
Tabelle in `lib/leitstand.ts`.
**Kennzahl-Karten und Wochentabelle seit T-32 (Konzept B, Amir 05.12.2026):** statt der Zahlenleiste vier getrennte
Karten (ohne Regie drei; Raster per subgrid, Zahlen auf einer Linie): Label normal geschrieben, grosse Zahl, eine
Kontextzeile (bricht um, nie abgeschnitten), keine Balken, kein «›»; ganze Karte = Link. Feine Linie oben: **Blau immer
bei «Teams heute»/«Nächster Einsatz»** (Amir), Bernstein bei offenen Tagen bzw. Überstunden-Notizen, Rot bei abgelaufener
Frist — nur dann unten die Handlung («Freigeben →», «Notiz lesen →», «Kunde nachfragen →»). Offene Tage ohne Hinweis
zählen als Handlungsbedarf. «Team 3 noch nicht» / «Team 3, 5 noch nicht» / «3 noch nicht» aus `teamStand`.
**Farben seit T-33 (Konzept B «Icon-Kachel und Status-Pille», Amir 05.12.2026, Vorlage Render-Cache/Rapporto Konzepte
Farben/F_B*.png) — ersetzt die feine Linie oben:** getöntes Symbol-Quadrat vor dem Titel (Leute/Kalender, Haken, Uhr,
Rapport) in der Zustandsfarbe, rechts neben der Zahl eine Pille. Blau = Info («Teams heute»/«Nächster Einsatz», keine
Pille), Bernstein «offen», Grün «erledigt» (auch Zur Freigabe ohne offene Tage und Überstunden Vorwoche mit 0) bzw. «in der
Frist», Rot «Frist!» NUR bei abgelaufener Frist. Handlung unten grau, nur «Freigeben» grün und «Kunde nachfragen» rot. Unter
xl (1024 px) keine Pille, das Quadrat trägt die Farbe. Passt die Pille nicht neben die Zahl (langer Betrag, Englisch, 1280 px), steht sie rechts in der Titelzeile (gemessen, E-39). «Zur Freigabe» ohne Meldungen in der Woche: weder Pille noch Farbe. In der Wochentabelle nur die Freigabe-Knöpfe grün (Sammelknopf
kräftig, Zeilenknopf hellgrün) — sonst unverändert. `ton`, `pille`, `aktionFarbe` aus `kennzahlKarten()`. Regie-Ladefehler:
«–», «Konnte nicht laden · Erneut» (Karte dann kein Link). Texte/Zustände: `kennzahlKarten()`, `nochNicht()`, `franken()`. Die Karte selbst ist seit T-35 der gemeinsame Baustein `ui/Kennzahl.tsx` (auch Regierapporte, Auswertung).
Wochentabelle «Aktion beim Hover»: Zellen nur Stunden auf blasser Fläche (Notiz mit Punkt), heute = roter Punkt im Kopf,
Infokarte beim Überfahren/Tastatur; rechts Marke «N offen» / «N Notiz(en)» / «✓ alles frei», beim Überfahren oder Fokus
der Zeile der blassrote Knopf «N freigeben» (Touch `(hover:none)`: Knopf immer sichtbar). Sammelleiste oben «N Tage ohne
Hinweis warten auf dich · M Tag(e) mit Notiz bleibt/bleiben offen» + roter Knopf «Alle N freigeben» — der schwarze Knopf
unten ist weg. Texte: `zeilenMarke()`, `sammelLeiste()`, `zellStand()`. Freigabe-Logik unverändert aus `lib/freigabe.ts`.
**Wenig Teams (T-48, 06.12.2026):** Hat nur **ein** Team Tage ohne Hinweis, gibt es keinen Zeilenknopf (er meinte
dieselben Tage wie der Sammelknopf) und keinen Hinweis «Zeile überfahren zum Freigeben»; der Sammelknopf heisst dann
«N Tage freigeben» statt «Alle N freigeben» (`zeilenKnoepfe()`, `sammelLeiste(l)` mit `zeilen`). Bei höchstens zwei
Zeilen (`wenigTeams()`) rückt die Karte «Regie und Zusatz»/«Einsatz» ab xl unter die Tabelle (Abschnitte nebeneinander),
rechts bleibt nur «Braucht dich»; unter xl wie bisher. Ab drei Teams unverändert.

## Regierapport ohne Regie-Meldung (T-31, 0071, 05.12.2026)

Haben die Monteure vergessen, Regie zu melden, erstellt das **Büro** den Rapport selbst: «+ Regierapport erstellen» in
der RegieListe und «Regierapport erstellen ›» im aufgeklappten Tag der Wochenübersicht (nur Regie-Modus, Route
`/regie/erstellen?baustelle=&tag=` hinter `hat('regie')`). Baustelle + Tag (heute bis 366 Tage zurück) wählen, dann:
- **Fall 1 — Meldung da:** Karte «Team N war dort · X Leute · Y h» → «Daraus vorrechnen» übernimmt die Leute, ganz oder
  «Nur Überstunden», je Person in Viertelstunden kürzbar (nie über das Gemeldete). Gespeichert über das bisherige
  `regierapport_anlegen` (mit der Meldung verbunden, eine pro Meldung). Hat die Meldung schon einen Rapport → Link dorthin.
- **Fall 2 — keine Meldung:** Leute aus den Mitarbeitenden (Funktion → SGUV-Ansatz, Büro/unbekannt = Monteur) oder das
  eingeplante Team mit einem Klick, Stunden selbst. RPC **`regierapport_ohne_meldung`** (0071, security invoker): nur
  Rolle `buero`, nur `modus_erfassung = 'regie'` (Gerüst GmbH sieht nichts), Baustelle der eigenen Firma, Tag nicht in
  der Zukunft / höchstens 366 Tage zurück, 1–40 Positionen, id vom Gerät (wiederholbar). **Keine `zeiteintrag`-Zeilen** —
  die Stunden gehen nur in die Verrechnung, nicht in den Lohn.
- Danach ein normaler Entwurf (Kundenlink, Unterschrift, PDF). Beschrieb und Fotos (höchstens 6) gleich im Formular.
- **`regierapport.arbeitstag`** (0071): Tag der Arbeit; mit Meldung setzt ihn der Auslöser `regierapport_arbeitstag_setzen`
  aus `tagesmeldung.datum` (bestehende Rapporte nachgetragen, alte ohne Meldung bleiben leer — kein Tag behauptet);
  nach dem Versand fest. Lesen überall über die Kette Spalte → Meldung → nichts: App `arbeitstagVon`
  (`lib/regie_erstellen.ts`), Server `_shared/arbeitstag.ts` (PDF, Kundenlink, Textvorschlag).
- **`regierapport.erfasst_vom_buero`** (0071): eigenes Kennzeichen statt «tagesmeldung_id is null», weil es alte Rapporte
  ohne Meldung gibt, die nicht vom Büro erfasst sind; nachträglich nicht änderbar (Demo ausgenommen). Sichtbar nur
  intern (Pille in RegieDetail, Abschnitt «Ursprung»); **nicht auf dem Kunden-PDF** — der Kunde bestätigt die Arbeit,
  nicht den Weg der Erfassung.
- **Am Formular vorbei:** `erfasst_vom_buero` setzt der Browser nicht direkt — nur die RPC schaltet es für ihr eigenes
  Insert frei (`rapporto.ohne_meldung`); einen selbst gesetzten Arbeitstag begrenzt der Auslöser für `authenticated`
  (nicht Zukunft, höchstens 366 Tage). Demo ausgenommen.
- **Doppelt verrechnen:** «selbst eintragen», obwohl es an dem Tag auf der Baustelle schon Rapporte gibt (aus der
  Meldung oder vom Büro) → gelbe Warnung mit Link und den Namen, die schon drin sind; Speichern erst nach Häkchen
  «Das ist andere Arbeit» (`doppeltePruefen`). Kein Verbot. Netzfehler auf Deutsch (`regieFehlerText`).
- Demo: `demo_regie` legt einen Entwurf «vom Büro erfasst» an (feste id `…0000000b2031`).

## Büroseiten am PC breit (T-30, Konzept A «Einfach breiter», Amir 05.12.2026)

Regierapporte, Regierapport-Detail, Auswertung und Verwaltung (alle Reiter) nutzen `Shell breitAbPc` wie Zusatzaufträge:
Handy und iPad (unter lg) unverändert, ab lg bis 1204 px. **Ausnahme seit T-35 (E-43, Entscheid Lead):** die Auswertung
nutzt die Kennzahl-Karten und den neuen Stil (Liste, feiner Balken) in allen Breiten, auch am Handy. Breite per JS: `useBreite()` in `lib/breite.ts` (PC, XL, 1400).
- **Regierapporte** (`RegieTabelle` in `RegieListe.tsx`): die drei farbigen Köpfe als Filter-Bänder (`?stand=…`, Klick =
  nur dieser Stand), Rückfrage als eine Zeile, darunter die nach Stand gruppierte Tabelle (Nummer, Baustelle, Kunde,
  Erstellt · Versand, Frist, Betrag). Kunde kommt aus `baustelle → kunde` (nur gelesen). Konto-Nr. steht unter dem
  Namen, die Nummer unter 1400 px ebenso, der Kunde unter 1280 px, die Daten unter 1280 px unter der Frist (E-34: bei 1440
  stehen normale Namen ganz). Rückfrage-Kommentar unter 1280 px in eigener Zeile, bis zwei Zeilen (E-35). **Keine Spalte «Stand»**: die Tabelle wird nie breiter als 1124 px, mit ihr wurden
  die Baustellen abgeschnitten; der Stand steht in der Gruppenzeile. Texte in `lib/regie_liste.ts` (+ Tests).
- **Auswertung**: «Pro Baustelle» als Tabelle mit den Spalten der CSV und Totalzeile **erst ab 1280 px** — darunter (auch
  1024) die bisherige Liste, dort bricht der Name um statt gekürzt zu werden (E-37). Ab 1400 px Kunde als Spalte und Balken
  unter dem Namen. Kacheln unter 1280 px zwei je Reihe, «Pro Kunde» erst ab 1280 px daneben.
- **Stil der Tabellen seit T-35** (Konzept A der Tabellen-Runde, Amir 05.12.2026, Vorlage Render-Cache/Rapporto Konzepte
  Tabellen/T_A_*.png): über beiden Tabellen **Kennzahl-Karten wie im Leitstand** (gemeinsamer Baustein `ui/Kennzahl.tsx`,
  `Kennzahl` + `LEISTE_KZ`; der Leitstand nutzt ihn ebenso und sieht gleich aus wie vorher). Regierapporte: je Stand eine
  Karte (Quadrat bernstein/blau/grün, Betrag mit kleinem «Fr.» und Rappen, Pille «offen» / «Frist!» rot nur bei verstrichener
  Frist, sonst «Rückfrage» bernstein / «bereit» grün; Klick = `?stand=`, «nur diese →» bzw. «alle zeigen ×»). Gruppen als
  leichte Überschrift mit kurzem farbigem Strich (keine grauen Bänder), Köpfe normal geschrieben, «Frist verstrichen» Hauch
  Rosa + roter Rand links + roter Punkt, «Frist heute»/Rückfrage nur Bernstein-Text mit Punkt. Das Datum der Fristspalte wird nie gekürzt
  (`fristTeile()`, E-44; Englisch «Overdue · 22.11.»); Spalte «Frist» ab 1280 px 192 px (vorher 184), damit «Frist verstrichen · 22.11.» ganz steht. Auswertung: vier Karten
  (Regie total blau, Entwurf bernstein «offen», Beim Kunden blau «Frist!» nur bei `frist_abgelaufen` im Monat, Bestätigt grün
  «bereit»; Links auf `/regie?stand=…`). «Frist!» nach derselben Regel wie die Liste (`fristVerstrichen()`: Status oder
  Frist-Datum vor heute, Monat wie `regie_auswertung` über `auswertungsMonat()`), Tabellenkopf ohne Fläche, Total weiss mit kräftigerer Linie, Balken fein und in Teilen.
  `Kachel` (ui/Karten.tsx) bleibt für Export, Start, Zusatzauftrag, Team-Board (Sekretariat seit T-53 mit `Kennzahl`).
- **Beträge brechen nie um** (E-36): `whitespace-nowrap tabular-nums`, Geldspalten für «Fr. 99'999.95» bemessen (Regie
  Betrag 148/152 px bei 14 px, Auswertung 136/140 px bei 13 px). Neue Spalten dürfen diese Breiten nicht wegnehmen.
- **Verwaltung**: Mitarbeitende mit Team (aus `team_mitglied`), Telefon (ab 1400 px) und «zuletzt …» (`letzte_anmeldung`
  aus `konten_der_firma`, `lib/zuletzt.ts`); Kunden und Baustellen als Tabellen (Baustelle aufgeklappt: Adresse/Karte links,
  Rest rechts); Abwesenheiten und Einstellungen zweispaltig; Formulare höchstens `max-w-3xl`.

## Büroseiten am PC ganz breit (T-49, Amir 06.12.2026)

Übersicht (Leitstand), Tagesübersicht, Verwaltung (alle Reiter), Regierapport-Detail, «Regierapport erstellen» und
Auswertung nutzen am PC dieselbe Breite wie `Shell breit`: volle Breite neben der Seitenleiste, ab 2xl höchstens 1760 px.
Neue Shell-Prop **`breitAmPc`** (Handy/iPad wie Standard, ab lg `max-w-none`, 2xl 1760 px); die Tagesübersicht nimmt
`breit` (die Begrenzung `mittel` auf 1200 px vom 11.11. ist weg, die Prop gelöscht). `breitAbPc` (1204 px) bleibt für
Regierapporte-Liste und Zusatzaufträge. Bei 1440 px ändert sich die Breite kaum (1204 px bleibt), der Unterschied kommt ab
~1500 px. Damit nichts nur gestreckt wird, ordnet ab **`3xl` = 1760 px** (eigener Breakpoint in `index.css`; `min-[1760px]:`
sortiert Tailwind v4 vor sm…2xl, dann gewinnt `xl:`) der Inhalt um:
- **Leitstand**: «Braucht dich» und «Regie und Zusatz»/«Einsatz» als zwei Spalten neben der Tabelle (bei wenig Teams wie T-48).
- **Tagesübersicht**: Team-Spalte 240 px, Baustelle und Leute gleich breit (Namen in einer Reihe), Fortschrittsbalken ab 2xl bis zu den Zahlen rechts, Notiztext höchstens 90 Zeichen breit.
- **Regierapport-Detail**: seit T-51 Stand-Leiste + zwei Spalten (siehe unten).
- **Auswertung**: «Pro Kunde» und «ohne Regie» in einer 440-px-Spalte rechts der Tabelle.
- **Verwaltung**: Einstellungen seit T-70 als Lesespalte (Gruppen, höchstens 64rem — siehe unten), Teams vier Karten je Reihe,
  Abwesenheiten Formular 600 px + Liste, Material-Favoriten ab xl in Spalten (2, ab 3xl 3). Demo bleibt eine Lesespalte (`max-w-3xl`).
- RegieVorschau (`/regie/neu`) bleibt `schmal`: kurze Vorschau, mit bestehendem Rapport leitet sie ins Detail weiter.

## Verwaltung einfacher (T-70, Amir 09.12.2026)

Amir: «die Verwaltung bzw. Einstellungen ist viel zu kompliziert und viel zu viel.» Vorher 8 Reiter, Einstellungen mit
14 Karten und ~950 Wörtern; jetzt **5 Reiter** und **4 Gruppen** (Demo-Firma We-Plan: 488 Wörter, Gerüst-artige Firma ~260).
- **Reiter** (`reiterListe` in `lib/verwaltung.ts`): Mitarbeitende · Teams · Abwesenheiten · Baustellen · Einstellungen.
  Kunden stehen unter Baustellen (Umschalter «Baustellen | Kunden», `Segment klein`). Demo-Firmen: «Demo» abgesetzt als
  kleiner gestrichelter Zusatz. **Alte Links bleiben gültig** (`zielAusHash`): `#kunden` → Baustellen/Kunden, `#material` →
  Einstellungen, scrollt zur Gruppe «Material-Schnellwahl» (nur mit `funk_material`), `#demo` nur in Demo-Firmen, Unbekanntes
  → Mitarbeitende. Beim Umschalten schreibt die Seite `#baustellen`/`#kunden`/`#einstellungen` … (`hashFuer`).
- **Einstellungen** (`verwaltung/Einstellungen.tsx`, Bausteine `EinstellungTeile.tsx`: `Gruppe` = Titel links/Karte rechts ab lg,
  `Zeile` = Titel + eine Zeile Text links, Bedienung rechts ab Kartenbreite 42rem, am Handy darunter; `useSpeichern` =
  Toast + Fehlersatz). Gruppen: **Arbeitstag** (eine Karte: Zeitleiste `arbeitstagLeiste` — Arbeit, Pause, Mittag, «8.4 h voll
  um 16:39, danach Überstunden»; Zeilen Arbeitsbeginn, Pause am Morgen, Pause abziehen, Mittag, Normaler Arbeitstag,
  Feierabend nur mit Live-Standort) · **Kontrolle** (Gelb markieren ab, Sprachnotiz Pflicht ab) · **Firma** (Werkhof,
  Lieferwagen nur wenn `lieferwagenZeigen` — aktive Externe oder Betrag ≠ 0, Briefkopf nur mit Regie und eingeklappt
  «Bearbeiten», Land nur bei echter DE-Firma zum Ansehen) · **Funktionen** (`ZusatzfunktionenKarte` **inhaltlich
  unverändert**, nur umhüllt — T-69 ergänzt dort `bautagebuch`) · **Material-Schnellwahl** (`MaterialFavoriten ohneKopf`).
  Dauer, Gelb, Pflicht, Lieferwagen als `Auswahl` (Segmente mit 5–6 Teilen brachen am Handy um). Grenzen, Speichern und
  Neuladen wie vorher (einstellungSetzen, arbeitstagSetzen, znueniSetzen, briefkopfSetzen; der Normaltag erst mit
  «x h speichern»). Keine DB-/Rechte-Änderung.
- **Keine Technik in der Oberfläche:** Fehler laufen durch `ohneTechnik()` (Migrationsnummern → «… noch nicht eingerichtet.
  Bitte PureFlow melden.»); fehlende Spalte = leise Zeile «Noch nicht eingerichtet — es gilt …». Ausnahme: der Text in der
  unveränderten Zusatzfunktionen-Karte (nur Demo).
- **Reiter «Demo»**: Demo-Betrieb (Demo.tsx) + «Für Vorführungen» (`DemoEinstellungen.tsx`): Was der Chefmonteur meldet,
  Was das Sekretariat sieht, Land, Sprache der Oberfläche — vorher lose Karten zwischen den echten Einstellungen.
- **Briefkopf** (E-83): die Zeile zeigt immer den gespeicherten Stand; «Schliessen» mit ungespeicherten Änderungen fragt
  «verwerfen?» («Verwerfen» stellt den gespeicherten Stand her) — `briefkopfSchritt` in lib/verwaltung.ts (+ Tests).
- **Wegweiser in Texten** (E-82): «Verwaltung → Baustellen → Kunden» (App, englische Demo, Edge Functions
  `regierapport-senden`, `nachtrag-senden`, `mehrkosten-anzeigen`). Neuer Reiter/Unterbereich → alle Texte mit
  «Verwaltung →» mitziehen (`grep -rn "Verwaltung →" src supabase/functions`).
- Prüfbilder: `Render-Cache/rapporto/macher2-t70/` (vorher/nachher, 1440 + 390, `shot.py` gegen lokale Supabase).

## Startseite Sekretariat im Stil des Leitstands (T-53, Amir 06.12.2026)

Amir: «bitte fürs Sekretariat auch komplette Breite und im Stil vom Bauführer, was Cards usw. angeht».
- `Shell breitAmPc` (T-49): am PC so breit wie die Übersicht des Bauführers, ab 2xl höchstens 1760 px; Handy/iPad wie bisher.
- Kopf `LeitKopf` mit `rolle="Sekretariat"` und `titel` («Sekretariat · Woche 49» / «Stunden KW 49 · 30.11. – 6.12.»),
  rechts der Umschalter (U_A-Segment). Karte/Überschrift/Titel/Link gemeinsam in `ui/leitstil.ts` (`KARTE`, `LBL`, `TITEL`, `LNK`).
- Vier Kennzahl-Karten mit dem Baustein `Kennzahl` (Texte in `lib/sekretariat.ts`, `sekretariatKarten`): Stunden blau ohne
  Pille, Überstunden bernstein (nur wenn > 0), Freigegeben grün mit «Zum Lohn-Excel →» (nur wenn > 0), Offen bernstein
  «offen» / grün «erledigt» / ohne Stunden ohne Farbe. Alle Karten führen wie vorher in den Export. Kein Rot.
- Tabelle «Stunden je Mitarbeiter» in `KARTE` mit den Tabellenregeln der Regierapporte/Auswertung (Kopf normal geschrieben,
  Zahlen rechts in Mono, Total weiss mit kräftiger Linie), Satz «X von Y h freigegeben» (`tabellenSatz`), «Lohn-Excel
  herunterladen ›» als Link wie «Wochenübersicht ›». Stand als ruhige Pille (`standPille`): grün «freigegeben», grau «offen»,
  bernstein «X h offen». Ab lg feste Spalten, am Handy wie bisher quer scrollbar.
- **Seiten** (Amir: «mit 70 Leuten zu viel auf einmal»): 20 Zeilen je Seite (`PRO_SEITE`), unten in der Karte eine ruhige
  Leiste «1–20 von 70» mit ‹ 1 2 3 4 › — Pfeile als Zweitknopf (Z_B, `.btn-ghost`), Seitenzahlen als Umschalter
  (`Segment klein`, gewählte Seite weiss), ab 8 Seiten mit «…» (`seitenNummern`). Die Total-Zeile rechnet weiter über alle.
  Wechsel Woche/Monat und Suchen springen auf Seite 1. Rechts oben «Name suchen» (ohne Gross/Klein und Akzente, alle
  Wörter, `nameTrifft`). Rechnerei in `lib/sekretariat.ts` (+ Tests).
- Ab **2xl** (1536 px) rechts eine Spalte (340 px, ab 3xl 400 px): «Noch nicht freigegeben» (der bisherige Hinweis),
  Temporärbüros, mit Regie «Beim Kunden» und «Regie je Monat». Darunter (1440) stehen diese Karten unter der Tabelle,
  ab lg zwei nebeneinander, der Hinweis bleibt über der Tabelle — bei 1440 hätten die Namen neben der Spalte keinen Platz.

## Regierapport-Detail «Kopf mit Status + zwei Spalten» (T-51, Amir 06.12.2026)

Amir: Detailseite am PC «irgendwie komisch, nicht so clean, unübersichtlich». Aus zwei Fassungen gewählt: **B «Kopf mit
Status + zwei Spalten»** (A «Dokument + Seitenleiste» verworfen; Bilder in `Render-Cache/Rapporto Pruefung/T-51/`).
- Shell bleibt `breitAmPc` (T-49). Die drei gleich gewichteten Spalten ab 3xl sind weg.
- **Stand-Leiste** unter dem Titel, volle Breite (ersetzt die Stand-Pille im Kopf): farbiger Punkt, Titel, ein Satz,
  rechts die Hauptaktion. Entwurf: E-Mail der Bauleitung + «Regierapport senden», darunter PDF ansehen, eigenes Dokument,
  «Entwurf verwerfen». Frist abgelaufen: roter Strich links, «Nochmals nachfragen», Kundenlink, WhatsApp. Bestätigt:
  Unterschrift klein + «PDF mit Unterschrift». Beim Kunden / Rückfrage: nur Satz und Kundenlink. Fehler stehen in der Leiste.
- Darunter zwei Spalten (ab lg): links «Was gemacht wurde» + Positionen, rechts Bilder, Verlauf (Zeitleiste, nicht beim
  Entwurf) und Ursprung. Die letzte Karte je Spalte wächst (`lg:flex-1`), damit beide gleich hoch enden. Eine offene
  Rückfrage steht über der Leiste. Am Handy: Leiste zuoberst, dann die Karten untereinander.
- Hauptknöpfe rot (`.cta-accent`), am Handy volle Breite; **ein** «Kundenlink kopieren» (vorher doppelt), «Text kopieren»
  als leiser Text-Knopf. «PDF mit Unterschrift» und «Korrigieren — zurück auf Entwurf» bleiben graue Zweitknöpfe.

## Regie-Mails: Postfach statt Spam (20.10.2026)

Amir: «Sie dürfen nicht im Spam landen.» Regeln in `supabase/functions/regierapport-senden`:
- **Nie an reservierte Domains** (`.example`, `.test`, `.invalid`, `.localhost` — die erfundenen Demo-Kunden): der Versand
  wird nur simuliert (`resend_id: 'simuliert'`, `detail.simuliert`). Jede Fehlzustellung drückt den Ruf der Absenderdomain.
- **Antwortadresse = echtes Postfach**: `firma.briefkopf_mail`, sonst `MAIL_ANTWORT_AN` — nie die Anmelde-Adresse des
  Bauführers (`vorname.nachname@<mail_domain>` ist nur ein Login; `geruest.ch` gehört nicht einmal der Gerüst GmbH).
- **Absender** `«<Firma> via Rapporto» <regie@mail.pureflow-ai.com>` — kein Firmenname allein vor fremder Domain.
- **Vollständiges HTML-Dokument** (`<html>`/`<body>`) plus Text-Teil; kein Phishing-Wortlaut («ohne Anmeldung bestätigen»).
- **Link-Domain**: `APP_URL` soll eine eigene Domain sein (`rapporto.pureflow-ai.com`), nicht `*.vercel.app` —
  vercel.app-Links stufen Spamfilter als verdächtig ein.
- DNS (Hostpoint): SPF + DKIM für `mail.pureflow-ai.com` bei Resend, DMARC von `pureflow-ai.com` (`p=quarantine`).
  In Resend Klick-/Öffnen-Tracking für die Domain AUS lassen (Tracking schreibt Links um).

## Export (20.09.)

Bauführer sieht unter `/export` nur das SORBA-Raster (Nav «SORBA-Raster»). Sekretariat: dazu Lohnstunden, Überstunden
(Zeitraum + seit Jahresbeginn) und **je Temporärbüro ein eigenes Excel** mit nur dessen Leuten (`excelGruppe('buero')`, Datei
`Temporaer_<Büro>_<Zeitraum>.xlsx`) — die Datei, die ans Büro geht. `lohnSichtbar` in Export.tsx.
**Subunternehmer genauso** (13.10.2026, Amir: «für Subunternehmer auch Export-Liste wie Temporärbüro»): Reiter
«Subunternehmer», je Firma eine Karte, ein Blatt im Gesamt-Excel (nach den Büros) und ein eigenes Excel
(`excelGruppe('sub')`, Datei `Subunternehmer_<Firma>_<Zeitraum>.xlsx`). Gruppiert nach `mitarbeiter.subunternehmer_firma`
(0040) bei Anstellung «extern» (`subunternehmerBlaetter` in lohn.ts); Externe ohne Firma → gelber Hinweis, kein eigenes
Excel. Lohn-Blatt: Spalte «Büro / Firma» (Temporärbüro bzw. Firma des Subunternehmers, `firmaVon`).

Das Excel baut `src/lib/excel.ts` mit **ExcelJS** (Amir 20.09.: «schöner vom Design und Layout her»): Titel + Untertitel
(Zeitraum, Team, Filter, Stand) auf jedem Blatt, dunkle Kopfzeile, Zebrastreifen, Summenzeilen als echte SUM-Formeln,
fixierte Kopfzeile, Autofilter, Querformat auf eine Seitenbreite. Stunden exakt (min/60, Format 0.00), nicht gerundet.
Temporärbüro-/Subunternehmer-Blatt: nach Person gruppiert mit Zwischensumme, darunter «Summe je Person» und Total. SORBA-Raster mit
senkrechten Personennamen und Totalspalte. ExcelJS (~1 MB) wird per dynamischem Import erst beim Klick geladen. SheetJS
(`xlsx`) ist raus — die freie Ausgabe kann keine Formatierung schreiben.

**Lieferwagen für Subunternehmer** (0036, Arbnor 10.10.2026): Sind Leute mit Anstellung «extern» dabei, zeigt das
Teamgerät den Haken «Lieferwagen der Firma gebraucht» (`tagesmeldung.lieferwagen`). Betrag pro Tag in Verwaltung →
Einstellungen (`firma.lieferwagen_tag_rp`, 0 = aus; Gerüst GmbH Fr. 100). Export: Reiter + Blatt «Lieferwagen», pro Team
und Tag einmal (`src/lib/lieferwagen.ts`), mit Spalte «Subunternehmer» = die Externen, die an dem Tag in der Meldung
standen (13.10.2026, Amir), und Spalte «Firma» = `mitarbeiter.subunternehmer_firma` (0040, Verwaltung → Mitarbeitende, nur bei
«extern»; schon erfasste Firmen als Vorschlag zum Antippen). Offen bei Arbnor: wer zahlt, wenn zwei Subunternehmer im Team sind.

**Abwesenheiten** (0036, Arbnor 10.10.2026): Verwaltung → Abwesenheiten (Sekretariat/Bauführer). Tabelle `abwesenheit`,
eine Zeile je Person und Werktag (Zeitraum → Mo–Fr), `minuten` = bezahlte Zeit (Vorschlag `normaltagMin()`, halb, 0 bei
unbezahlt). Wirkung: Teamgerät hakt Abwesende ab (mit Pille, antippen geht trotzdem), «Meine Woche» zeigt den Tag,
Export: Spalte «Abwesend» im Lohn (nicht im Total), Reiter + Blatt «Abwesenheiten». Logik in `src/lib/abwesenheit.ts`,
`mitAbwesenheiten()` in lohn.ts.

**Keine Browser-Auswahllisten** (12.10.2026, Amir: «mach das cleaner», überall): `src/ui/Auswahl.tsx` — Feld wie die
anderen (`art="feld"`) oder Pille für Werkzeugleisten (`art="pille"`, am rechten Rand rechtsbündig); Liste mit Suche ab
elf Einträgen, Einträge mit Bild vorne, Unterzeile, Marken, Trennlinie; immer nur eine Liste offen. `PersonWahl.tsx` =
Auswahl mit Avatar und «Beispiel» statt «(Bsp.)» (`src/lib/namen.ts`). Im Einsatz: Abwesenheiten (mit «Alle
Mitarbeitenden»), Team-Dialog, Team im «Einsatz planen», Team-Filter im Export, Kunde bei Baustellen, Funktion und Sprache
bei Mitarbeitenden (Anstellung als `Segment`). Kein `<select>` mehr in `src/` — neue Auswahlen damit bauen.

**Modus nicht wählbar bei Kunden** (12.10.2026, Amir: «die zwei Optionen bei Arbnor und beim Sekretariat weg»): «Was der
Chefmonteur am Abend meldet» und «Was das Sekretariat sieht» stehen nur noch in der Demo-Firma unter Einstellungen
(`istDemoFirma()`); bei echten Firmen stellt PureFlow das ein (`konfiguration` per SQL).

**Markierter Tag in der Wochenübersicht** (Sprung `?tag=` aus der Freigabe-Karte): bleibt, solange man im markierten Tag
arbeitet; einen anderen Tag öffnen oder die Woche wechseln hebt sie auf, auch in der Adresse (`markierungWeg()` in
Cockpit.tsx, 12.10.2026). **Nur die offenen** (25.10.2026, Amir: «alle Tage gekennzeichnet, obwohl nur einer offen
ist»): Kachel mit einem offenen Team → `?tag&team` (dessen Tag gleich aufgeklappt), mit mehreren → `?tag&teams=a,b`
(nur diese Zellen markiert); ganz freigegebene Tage wie bisher den ganzen Tag (`offeneTeams` in `wochenTeams()`).

## Planung je Tag (0036, Mehmeti 10./11.10.2026)

`/planung` volle Breite (`Shell breit`), alle Tage gleich breit, Teamspalte bleibt beim Scrollen stehen und zeigt die
festen Leute. Unter den Balken je Team eine **Tageszeile**: Leute an dem Tag, +eingeteilt, −in anderem Team, abwesend,
für vergangene Tage **Plan gegen Ist** (✓ wie geplant, ≠ andere Baustelle, – nichts gemeldet) — alte Wochen = Archiv.
Antippen öffnet den Tag: Leute versetzen (nur dieser Tag / bis Freitag), dazunehmen, «nur an diesem Tag andere
Baustelle» (schneidet den Einsatz, `ohneTag()`, Verlauf in `planaenderung`). «+ Team» legt ein Zusatzteam an. Tabelle
`einsatz_person` (Person × Tag × Team); keine Zeile = festes Team. Das Teamgerät übernimmt die Einteilung (Versetzte
abgehakt mit «in Team X», Eingeteilte als «eingeteilt»). Rechnerei in `src/lib/planung.ts` (`besetzung`, `planIst`).

**Entwurf, Archiv, Verlauf** (0038, Mehmeti): Ein Auslöser schreibt jede Änderung an `jahresplan` und
`einsatz_person` in `plan_verlauf` (neu/geändert/gelöscht, vorher/nachher, Zeit, wer) — die App liest nur. Wochenstatus
im Kopf: keiner mehr («Entwurf · Woche läuft» / «Archiv» / «Plan» seit 13.10. weg, Amir — die Ansicht-Wahl sagt es). Für Wochen mit vergangenen Tagen drei Ansichten: Aktueller Plan,
**Plan vom Montag** (`planAm()`: vom heutigen Stand rückwärts durch den Verlauf bis Mo 06:00) und **Tatsächlich**
(`istBalken()` aus den Meldungen); vergangene Wochen öffnen auf «Wirklich gewesen», darunter gestrichelt, was am Montag
anders geplant war. Die Verlaufsliste unter dem Raster gab es kurz und ist wieder weg (Amir 11.10.: verwirrend). Testdaten
direkt per SQL nur mit abgeschalteten Auslösern einfügen, sonst entstehen Verlaufszeilen mit falscher Zeit.

**Einfacher (11.10.2026, Amir):** ein Klick pro Tag (Balken antippen öffnet den angetippten Tag, dort «Ganzen Einsatz
ändern»), Tageszeile in Worten («+ Marco», «− Luan», «Pedro Ferien» statt +1/−1), Erste-Schritte-Karte (wegklickbar,
`localStorage planung-hilfe-v1`). **Umplanung erreicht das Team:** `planHinweise()` aus `plan_verlauf` (letzte 72 h, heute +
nächster Arbeitstag) → Startseite Chefmonteur «Plan geändert» («Montag: Viktoriastrasse — statt Eigerplatz», «Marco ist
in Team 3»); im Teamgerät steht die heute geplante Baustelle zuerst, nach einer Umplanung «neu geplant». Baustellen-Hinweis
nur, wenn für den Tag vorher schon etwas geplant war — ein neu verplanter Tag ist keine Umplanung (sonst hätte jedes Team
am Montag «Plan geändert», weil am Freitag geplant wurde). «Demo laden» und «Alles leeren» leeren danach den Verlauf
der Demo-Firma (`demo_verlauf_leeren()`, 0039, nur We-Plan) — sonst wäre jeder Demo-Einsatz 72 h lang «neu» und eine
Umplanung in der Vorführung erschiene nicht.

**Einsatzfelder, Konfliktliste, Feiertage (0049, 24.10.2026, Caturix-Analyse «Als Nächstes» Nr. 1):**
- **Einsatzfelder:** Ein Einsatz (`jahresplan`) hat freiwillig `soll_leute` («Leute nötig», neuer Einsatz = feste Leute des
  Teams), `beginn_min` (leer = Arbeitsbeginn der Firma), `treffpunkt` ('werkhof' | 'baustelle') und `hinweis` (≤ 200
  Zeichen). Sie stehen im Tag-Dialog, im Tooltip des Balkens (Sprechblase = Hinweis) und kommen mit Schritt 3 aufs
  Teamgerät. Zerschneiden («nur an diesem Tag») kopiert sie in den Rest (`felderVon()`). Ohne 0049 blendet die Planung die
  Felder aus (`felderFehlen`).
- **Konfliktliste «Zu lösen»** über dem Raster: `konflikte()` + `konflikteBuendeln()` in `planung.ts` (Tests). Nur ab heute,
  nur Arbeitstage. Regeln: niemand da, Chefmonteur fehlt, unter Soll (nur mit «Leute nötig»), abwesend aber eingeteilt,
  eingeteilt ohne Baustelle, Team ohne Baustelle (nur heute/nächster Arbeitstag). Mehrere Teams auf einer Baustelle und
  ein Team auf zwei Baustellen sind **kein** Konflikt. Gleiche Konflikte an Folgetagen = eine Zeile. Jede Zeile hat einen
  Lösungsknopf (Leute dazunehmen öffnet den Tag mit offener Liste, Einteilung löschen, Einsatz planen). Tageszeile: «3/4»,
  Bernstein-Punkt = zu lösen. «Alles besetzt» nur, wenn ab heute etwas geplant ist.
- **Feiertage Kanton Bern** (`lib/feiertage.ts`, Ostern berechnet): grau mit Namen im Kopf, nie ein Konflikt, nicht
  «nächster Arbeitstag», nicht als Arbeitstag gezählt. `werktage()` der Abwesenheiten bleibt bewusst ohne Feiertage
  («Feiertag für alle» wird dort eingetragen).
- **Rückfrage bei Abwesenheit** (`verwaltung/Abwesenheiten.tsx`): nach «Eintragen» — eingeteilt? → «Einteilung löschen» /
  «So lassen»; fehlt dem festen Team an geplanten Tagen → Hinweis + Link `/planung?woche=…` (die Planung liest `?woche=`).
- **Überschreibschutz:** «Einsatz ändern/entfernen» ändern nur, was noch so dasteht wie im Dialog (`.match()`), sonst
  Hinweis und neu laden — wie schon «nur an diesem Tag».
- Demo: laufende Einsätze haben «Leute nötig» = feste Leute, Team 1 einen mehr (steht unter «Zu lösen»), Team 2/3 Treffpunkt
  und Hinweis.

**Serien (T-18, 0065, 04.12.2026, nur mit `funk_serien`):** «Einsatz planen» → **Wiederholen** (Nicht · Jede Woche · Alle 2
Wochen), Wochentage, Enddatum (Pflicht, höchstens 12 Monate, `bisGrenze`). Vorschau «jeden Freitag bis … ergibt 9 Einsätze:
Fr 11.12., …» — Feiertage (Bern) und Tage, an denen das Team schon woanders ist, werden **angesagt** mit der Wahl
«Auslassen» (Standard) / «Trotzdem planen» bzw. «Zusätzlich planen»; Wochenende als Hinweis. Gespeichert werden **echte
Einzeleinsätze** (je Tag eine `jahresplan`-Zeile, von = bis) mit `serie_id` → `plan_serie` (Regel), angelegt vom Server in
einer Transaktion (`serie_anlegen`, Tage aus `serie_tage` = `serienTage` in `lib/serie.ts`, getestet gegeneinander;
ausgelassene Tage als `p_ohne`). Ändern/Entfernen eines Serien-Einsatzes: «Nur diesen Tag» (wie jeder Einsatz, über die
Tabelle) oder «Diesen und alle folgenden» (`serie_aendern`/`serie_loeschen`, eine Transaktion, Überschreibschutz RPS01,
Terminhistorie je Einsatz, dann ohne Datumsfelder). **Vergangene Serien-Tage bleiben** (Auslöser
`serie_vergangen_schutz`, ausser Demo-Firma). Balken mit kleinem `Repeat`-Zeichen, Regel im Tooltip und im Tag.
`plan_verlauf.anlass` = {art, serie_id, umfang, ab} für alles, was eine Serien-Funktion schreibt. Schalter aus → die
Datenbank legt keine Serie an (auch nicht per SQL); bestehende bleiben bedienbar. «Nur an diesem Tag andere Baustelle»
auf einem Serien-Tag behält die Serien-Kennung. Demo: das letzte Team jeden Freitag ab 13:00 «Gerüstkontrolle», zehn
Wochen, Feiertage ausgelassen (`demoSerieLaden`).

## Ort der Baustelle, Navigieren, Tageskarte (0050, 24.10.2026, Amir: «Karte, die den Ort der Baustelle darstellt»)

- **Adresse prüfen** (Verwaltung → Baustellen, `ui/AdressSuche.tsx`, `lib/adresse.ts` mit Tests): Adresssuche des Bundes
  (geo.admin.ch SearchServer, kein Schlüssel, CORS offen, «© swisstopo» sichtbar). Das Büro tippt den Treffer an —
  gespeichert werden `strasse`, `plz`, `ort` (Spalten seit 0001) und `lat`, `lon`, `lage_quelle`, `lage_geprueft_am`.
  Nie ungefragt übernehmen: unscharfe Suche findet Unsinn («Fassade Monbijoustrasse 55» → Soglio). Darum: Projektwörter
  raus (`suchText`), zuerst im Umkreis 60 km um das Firmengebiet suchen (`bbox` nur in **LV03**, `wgsZuLv03`), gleiche PLZ
  und Nähe zuerst (`trefferSortieren`), Hinweis wenn die Hausnummer fehlt (`hausnummerFehlt`). Filter «ohne geprüften Ort».
  Neue Baustelle → Adresssuche geht gleich auf.
- **Werkhof** (Verwaltung → Einstellungen): `firma.werkhof_adresse/lat/lon` — Haus auf der Tageskarte.
- **Demo-Orte** (27.10.2026, fürs Launch-Video): die 44 benannten Demo-Baustellen bekommen beim «Demo laden» echte Adressen
  in der Region Bern (`DEMO_ORTE` in `demo.ts`, gesucht mit `scripts/demo_orte_suchen.py`, `lage_quelle = 'suche'`); die
  übrigen stehen ohne Ort da. Steht im Namen eine Adresse, zeigt die Karte genau diese (Koordinaten vom nächsten Treffer).
- **Karte «Heute» / nächster Arbeitstag** auf der Startseite Chefmonteur (`lib/tageskarte.ts` mit Tests): Baustelle,
  Adresse, Beginn (Einsatz oder Firma), Treffpunkt, Hinweis, Leute des Tages (`leuteAm` = `besetzung`), **Navigieren**
  (nur ein Link: Google Karten, iPhone/iPad Apple Karten; mit Koordinaten genau, sonst Text + «Schweiz») und **Teilen**
  (fertiger Text für den Team-Chat, `navigator.share`, sonst Zwischenablage). Stand im Vorrat (`tageskarten:<team>`),
  ohne Netz mit Uhrzeit. Frischt sich beim Zurückholen der App auf.
- **Tageskarte** `/karte` (wer planen darf): links der Tag mit Suche und Liste, rechts MapLibre (BSD-3, `ui/Landkarte.tsx`,
  nur dort nachgeladen) mit den Vektorkarten von swisstopo — «Karte» = **Basiskarte hell** (`ch.swisstopo.lightbasemap.vt`),
  «Luftbild» = **Luftbild mit Strassen und Namen** (`ch.swisstopo.imagerybasemap.vt`); am 25.10.2026 von Amir im Vergleich
  gewählt (die graue Landeskarte wirkte technisch und unruhig; Google Maps hätte Konto, Kreditkarte und Daten an Google
  bedeutet). Braucht WebGL, sonst ein Satz statt der Karte. Erscheint erst, wenn alle Kacheln geladen sind (sanft
  eingeblendet, vorher «Karte lädt …») — sonst baute sie sich sichtbar auf (zuerst nur Relief); solange niemand selbst
  verschiebt, bleiben bei Grössenänderungen alle Punkte im Bild. **Blase am Punkt** (25.10.2026, Amir: «auf der Karte sehen,
  wer im Team ist — einfach Details zum Team»): Klick auf Punkt oder Listeneintrag öffnet direkt über dem Punkt eine
  Blase (MapLibre-Popup, Inhalt per React-Portal) mit je Team Chefmonteur, Beginn, Treffpunkt, Hinweis, «x von y» und den
  Leuten mit Namen (da, eingeteilt, fehlt, abwesend, weg — `leuteAm` wie auf dem Teamgerät); × oder Klick daneben schliesst.
  Zuerst stand das als Box oben links — Amir wollte es beim Team. «In der Planung öffnen →» springt mit
  `?woche&tag&team=a,b&baustelle` in die Planung: Tag als blaue Pille und blaue Spalte, Teamzeile mit blauem Strich, der
  Einsatz mit blauem Umriss, die Tageszelle weiss; scrollt hin (am Handy auch seitlich). Weg bei anderer Woche, anderem
  geöffnetem Tag oder «Markierung aufheben» — wie die Tagesmarkierung der Wochenübersicht.
- **Ort von Hand** (Schritt 7, 25.10.2026): Verwaltung → Baustellen → aufklappen: Karte unter der Adresse (`ui/OrtWahl.tsx`,
  nachgeladen) — Nadel ziehen oder auf die Karte tippen, dann «Punkt speichern» (`lage_quelle = 'von_hand'`), auch ganz
  ohne Adresse; Karte/Luftbild. Für Areale, Neubauten ohne Nummer, Zufahrt auf der Rückseite. «Navigieren» und die
  Tageskarte nehmen den Punkt. Kartenbibliothek, Worker und Stile gemeinsam in `ui/kartenstil.ts` (nicht im Vorab-Download
  der PWA: `globIgnores` für Landkarte, kartenstil, OrtWahl). **Ladezeit** (02.11.2026, Amir: «warum braucht die Karte so
  lang»): MapLibre nimmt in Chrome nur einen Worker → `setWorkerCount` (Kerne/2, max. 4) — das Zerlegen der Kacheln war der
  Engpass, nicht das Netz. Eingeblendet beim ersten vollständigen Bild mit den Baustellen (`render` + `m.loaded()`, Prop
  `wartet`), nicht bei `idle`; Ausschnitt schon beim Anlegen, wenn die Punkte da sind. Büro am PC (Ansicht mit Planung,
  ≥ 1024 px) lädt Seite, MapLibre, Worker (`prewarm`) und Stil nach dem Start vor (`karteVorladen` in main.tsx); Teamgeräte
  und Handys nicht. `vercel.json`: `/assets/*` immutable (Dateinamen mit Hash). Gemessen lokal (GPU): aus der Übersicht
  1,7–3,1 s → 1,1–1,8 s, direkt 4,2–5,2 s → meist 3,6–4,0 s. Ein Punkt je Baustelle mit Teams und Leuten
  (`lib/karte.ts`), Werkhof als Haus, Baustellen ohne Ort in eigener Liste mit «Orte prüfen →».
- **Adressen nachtragen** (25.10.2026, 217 Konten der Gerüst GmbH ohne Adresse): Verwaltung → Baustellen, Karte «x Baustellen
  ohne Ort» → «Adressen suchen» (`verwaltung/AdressenNachtragen.tsx`). Liest die Adresse aus der Bezeichnung
  (`aufbereiten`: «Worbstr.262», «2-15», «19,21,23», «_») und teilt nach `trefferBewerten` ein: **sicher** nur, wenn
  Strasse und Nummer genau so dastehen und es die Adresse nicht auch in einem nahen anderen Ort gibt — sonst «Bitte
  prüfen» (bis drei Treffer zum Antippen, «selbst suchen» klappt die Baustelle unten auf) oder «Nicht gefunden». Ohne
  bekanntes Gebiet zuerst schweizweit, dann die unklaren nochmals im Umkreis der sicheren. Gespeichert wird erst mit
  «x Adressen übernehmen» (wie ein Treffer der Suche: `lage_quelle = 'suche'`). Probelauf mit den 217 echten
  Bezeichnungen: 174 sicher, 37 prüfen, 6 ohne Treffer; Stichprobe ohne Fehltreffer. Zeigt Baustellen, **nie
  Personen** — einzige Ausnahme ist der Live-Standort der **Teams** hinter `funk_standort` (0067, Entscheid Amir
  03.12.2026, Abschnitt unten).

- **Liste neben der Karte = Teamkarten** (T-23, Konzept C, Amir 04.12.2026 — die Spalte «6:30 / –» gefiel nicht): je Team
  und Baustelle eine Karte: farbiges Kürzel «T2» (`teamTon`/`teamKurz` in `lib/teamStil.ts`, dieselbe Farbe als Kreis in
  der Fahne und als Live-Punkt), «Team 2 · Chefmonteur … · n Leute», Baustelle + Konto-Nr. leise, unten Live-Status (nur
  mit `funk_standort`: «gerade eben»/«vor n Min.» grün, «pausiert» Bernstein, «kein Standort») und «Beginn hh:mm» (eigener
  Beginn, sonst Arbeitsbeginn der Firma, nie «–»; `teamKarten`, `beginnText`, `liveStatus`, `kurzOrt` in `lib/karte.ts`).
  Fahne = weisse Pille mitten auf dem Ort mit Teamkreisen + Ort kurz; Live-Punkte liegen darunter. Farben: Stahlblau,
  Grün, Bernstein, Lila (`--color-lila`, neu mit T-23), Petrol — nach Teamnummer.

## Live-Standort der Teams während der Arbeitszeit (T-20, 0067, Entscheid Amir 03.12.2026)

Amir: «nein bitte live standort während arbeitszeit bauen!» — Ausnahme von «Laufende Standortverfolgung — nicht bauen»,
mit diesen Grenzen (revDSG, alle auch in der Datenbank geprüft):
- **Nur mit Schalter** `funk_standort` (0061, Standard aus, auch in der We-Plan-Demo aus — einschalten Lead/Amir). 0067
  schaltet ihn beim **ersten Lauf** bei allen Firmen aus (Entscheid Amir 04.12.2026, E-13; live stand er bei We-Plan auf
  an); «erster Lauf» = Spalte `feierabend_min` fehlt noch, ein zweiter Lauf lässt einen bewusst eingeschalteten Schalter
  stehen. Ohne Schalter bindet die Shell `ui/StandortTeilen.tsx` nicht ein und die Karte lädt nichts: kein Code fragt den Ort ab.
- **Wer sendet:** nur das **Teamgerät** = Gerät in der Ansicht Chefmonteur mit gewähltem Team (persönlicher
  Chefmonteur-Zugang des Teams — Chefmonteur oder festes Mitglied — oder der Firmen-Zugang). Persönliche Monteur-Handys,
  Bauführer und Sekretariat mit eigenem Konto senden nie (`standort_darf_senden`). Ein Punkt je **Team**, nicht je Person.
- **Wann:** nur solange Rapporto offen und sichtbar ist (kein Hintergrund, kein Service Worker), nur an Arbeitstagen
  (Kanton Bern, `arbeitstag_bern`) von Arbeitsbeginn (`arbeitsbeginn_min`, 0047) bis **Feierabend** (`firma.feierabend_min`,
  neu in 0067, Standard 18:00, 15:00–22:00, Verwaltung → Einstellungen → Arbeitstag → «Feierabend» (T-70), nur mit Schalter). Die
  Datenbank lehnt Senden ausserhalb mit Fehlercode **RPS01** ab. Takt: alle 60 s ein ungenauer Ort (`enableHighAccuracy:
  false`, höchstens 1 Min. alt), gesendet bei > 50 m Bewegung, sonst alle 2 Min.; Orte ungenauer als 1 km nicht.
- **Kein Verlauf:** Tabelle `standort` hält je Team nur den letzten Punkt (Upsert), auf 0.0005° (~50 m) gerundet,
  Genauigkeit auf 10 m. Älter als **15 Min.** = veraltet (die Regel gibt ihn nicht mehr heraus). Gelöscht von
  `standort_aufraeumen()` (pg_cron alle 5 Min. `standort_aufraeumen`, dazu bei jedem Senden): veraltet, von gestern,
  ausserhalb der Arbeitszeit, Schalter aus. Schalter aus → Auslöser `standort_schalter_aus` löscht sofort.
- **Lesen nur das Büro** (Rolle `buero`: Firmen-Zugang, Bauführer, Sekretariat) der eigenen Firma, nur mit Schalter, nur in
  der Arbeitszeit (Demo ausgenommen). Chefmonteur, Monteur und jede andere Rolle (Lagerist 0064, unbekannte) sehen nichts.
  Direkt in die Tabelle schreibt niemand — nur `standort_melden`, `standort_pausieren`, `standort_demo`.
  Die Hilfen `standort_an(firma)` / `standort_fenster_offen(firma)` antworten der App nur für die **eigene** Firma (sonst
  `false`); die Fassungen `…_intern` nehmen jede Firma, sind für die App gesperrt und nur für die Funktionen in 0067 und
  den Zeitplan (pg_cron hat keine Sitzung).
- **Transparenz am Gerät** (`ui/StandortTeilen.tsx`, im klebenden Kopf der Shell): erstmalige Einwilligung je Gerät
  (`localStorage standort-einwilligung-v1`, «Einverstanden» / «Nicht teilen» — abgelehnt bleibt eine stille Zeile «Doch
  teilen»); solange geteilt wird dauernd grün «Standort wird geteilt (Arbeitszeit)» mit «Pausieren». **Pause** gilt bis
  Tagesende (`standort-pause`), löscht den Ort in der Datenbank, das Büro sieht «pausiert». **Zurücknehmen** (E-14): in
  der kleinen Zeile «Nicht mehr teilen» (geteilt und pausiert) setzt die Einwilligung auf «nein», hebt die Pause auf und
  löscht den Ort sofort (`standort_pausieren`, `einwilligungZuruecknehmen` in `lib/standort.ts`); danach die stille
  Zeile «Doch teilen». Browser-Recht abgelehnt →
  Bernstein-Hinweis, nichts erzwungen, erst «Nochmals» fragt wieder. Texte in `albanisch_woerter.ts`.
- **Büro** (`seiten/Karte.tsx`, nur heute): Teams als runde blaue Punkte «Team 2 · vor 3 Min.» (blasser ab 5 Min.), in der
  Liste «Live-Standort» mit «vor X Min.» oder «pausiert»; liest jede Minute, solange die Seite sichtbar ist.
- **Bewusst nicht über die Offline-Warteschlange** (Regel #4 gilt der Erfassung): ein alter Ort wäre bloss Verlauf.
- **Demo:** «Demo laden» setzt mit eingeschaltetem Schalter erfundene Punkte bei den heutigen Baustellen
  (`standort_demo()`, nur Demo-Firma/Büro, jedes sechste Team «pausiert»); sie veralten wie echte, die Karte setzt sie in
  der Demo einmal je Besuch nach. Logik + Tests: `lib/standort.ts`, `tests/rls/standort.test.ts`.

## Posteingang (0051, 24.10.2026, Caturix-Analyse Schritt 4)

- **Glocke** in der Kopfzeile (Handy, iPad) mit Zahl der neuen Einträge; am PC «Posteingang» in der Seitenleiste unter
  der Übersicht. Seite `/posteingang`: Neu / Früher, «Alle gelesen», Tipp = gelesen + dorthin, wo man handelt.
- **Wer bekommt was** (geschrieben nur von Auslösern in der Datenbank, auch aus alten App-Fassungen und Edge Functions):
  Team (Teamgerät, Chefmonteur) — Plan für **heute (nur an Arbeitstagen) und den nächsten Arbeitstag** geändert: andere
  Baustelle, Beginn, Treffpunkt, Hinweis, Leute dazu/weg, jemand fehlt; Stunden vom Büro korrigiert (`freigabe_log` ohne
  Freigaben). Person mit eigenem Zugang — in einem anderen Team eingeteilt, eigene Stunden korrigiert. Büro — Rückfrage
  des Kunden (erledigt, sobald neu gesendet oder bestätigt), bestätigt, Frist abgelaufen, Meldung mit Abweichung (erledigt
  mit Regie-Entscheid oder Rapport; «länger» ohne Kunde nicht, wie im Cockpit).
- **Bündel und Aufrechnung:** je Team und Tag ein Eintrag mit `inhalt.posten` = Stand vorher (vor der ersten Änderung)
  und jetzt. Zurückgenommen = Posten weg, leer = Eintrag weg (live geprüft: Änderung → Rücknahme über die App → nichts
  bleibt). **Gelesen = abgeschlossen:** die nächste Änderung beginnt ein neues Bündel (sonst verschwände eine gelesene
  Umplanung beim Zurücknehmen). Erstmals verplanter Tag ist keine Umplanung (wie `planHinweise`). «Feiertag» ist keine Nachricht.
- **Texte in der App** (`eintragText()` in `lib/posteingang.ts`, getestet), die Datenbank speichert nur Daten. Feiertage Bern
  in SQL (`arbeitstag_bern`, `naechster_arbeitstag`, `heute_ch()` — wie `feiertage.ts`).
- **Gelesen je Zugang** (`posteingang_gelesen`, nur eigene, nur sichtbare). Teamgerät mit Firmen-Zugang liest die Einträge
  des gewählten Teams, ohne Person. Lesen: Büro alles der Firma, Chefmonteur seine Teams + eigene, Monteur eigene.
- **«Plan geändert»** auf der Team-Startseite zeigt seit 0051 dieselben Zeilen (aus dem Posteingang); die alte Berechnung
  aus `plan_verlauf` nur noch, wenn die Tabelle fehlt.
- Fehler im Posteingang verhindern **nie** das Speichern (jeder Auslöser fängt sie ab).
- **Liste und Vorschau** (T-23, Konzept A, Amir 04.12.2026 — «zu schmal, nicht clean»): Büro ab 1024 px zwei Spalten
  (Liste 400 px, rechts Vorschau mit `naechsterSchritt()` als Knopf zum `ziel`); Filter «Alle / Regie / Team / Chat /
  Plan» nur, was es gibt (`FILTER_VON` nach `art`), Gruppen «Heute / Früher» nach `geaendert_am`, Zeichen je Art
  (`zeichenVon`). Wählen = gelesen. Schmaler und Baustelle: dieselbe Liste, Tippen führt direkt zum Ziel.
- **«Als erledigt markieren»** (T-24, 0068, Konzept A): weisser Knopf mit feinem Rand neben dem roten in der Vorschau, nur
  bei offenen Einträgen. Danach «✓ Erledigt» + kleines «Rückgängig» — Rückgängig nur bei `erledigt_von` (von Hand);
  was die Datenbank erledigt hat (bestätigt, neu gesendet …, `erledigt_von` null) bleibt erledigt. Erledigt gilt für den
  Eintrag (nicht je Zugang), zählt nicht für die Glocke, schliesst ein offenes Bündel ab. Sofort in der Anzeige, gespeichert
  über `posteingang_erledigen(p_ids)` / `posteingang_wieder_offen(p_id)` (Rechte wie `posteingang_lesen`); ohne Netz liegt
  der Wunsch in `vorrat:posteingang-erledigt` und geht beim nächsten Laden raus. Ohne 0068 (Spalte fehlt) kein Knopf.
  Rechte-Test: `tests/lokal/rechte_0068_posteingang.sql` (zurückgerollt, 28 Fälle).
  Erledigt steht genau **einmal** (Zustand in Liste/Vorschau, nie zusätzlich als Zeile); «Neu gesendet» nur, wenn die
  Datenbank erledigt hat (`erledigt_von` null) — von Hand erledigt behauptet keine Systemhandlung (E-23/E-24).
  **Achtung vor einer Ausweitung auf Chefmonteur/Handy:** Wird ein Plan-Bündel an ein Team erledigt, bevor der Push
  verschickt ist, geht der Push nie raus (Skeptiker T-24) — erst lösen, dann den Knopf dort zeigen.
- **Chat-Einträge**: Titel ohne Konto-Nr. («3 neue Nachrichten · Kramgasse 41»), die Nummer steht im Fuss der Vorschau.
- **Benachrichtigungen (0052, 25.10.2026, Amir: «es soll eine Benachrichtigung kommen, mehr nicht — oder bei einer
  Änderung»):** keine Quittung, kein «gesehen», keine Erinnerung. An Teamgerät/Chefmonteur (nicht Monteur): **16:00** an
  Arbeitstagen «Plan für <nächster Arbeitstag>» (Baustelle · ab · Treffpunkt · Hinweis, `push_plan_text`) und bei jeder
  **Änderung** am Plan für heute/den nächsten Arbeitstag (Bündel des Posteingangs, 2 Minuten nach der letzten Änderung,
  `push_aenderung_text`). Ein verschicktes Bündel bleibt wie verschickt (wie «gelesen»), sonst käme die Rücknahme nie an.
  Ablauf: `push_ausgang` → pg_net → Edge Function `push-senden` → Web Push an `push_abo` (je Gerät und Team). Einschalten
  auf der Team-Startseite (`ui/PushKarte.tsx`, `lib/push.ts`), Empfang in `public/push-sw.js` (workbox.importScripts).
  iPhone nur als App auf dem Home-Bildschirm. Schlüssel in `konfiguration` (siehe supabase/functions/README.md). Aufräumen nach 90 Tagen (pg_cron
  `posteingang_aufraeumen`), Demo: `demo_verlauf_leeren()` leert auch den Posteingang. Ohne Netz: letzter Stand aus dem Vorrat.

## «Fehlt melden» mit Ersatzvorschlag (0053, 25.10.2026, Caturix-Analyse Schritt 6)

- **Teamgerät:** auf der Karte «Heute» / «Morgen» einen Namen antippen → «Fehlt melden» (statt am Morgen anzurufen,
  freiwillig). Gemeldete stehen als «Pascal · fehlt»; nochmals antippen nimmt die Meldung zurück, solange sie offen ist.
  Ohne Netz: «bitte im Büro anrufen» (keine Warteschlange — das Büro muss es sofort wissen).
- **Fehlmeldung ≠ Abwesenheit** (`fehlmeldung`, status offen/bestätigt/verworfen): Abwesenheiten zählen für den Lohn und
  trägt nur das Büro ein. Offen zählt die Person in Planung, Tageskarte, Team-Karte und Tagesmeldung wie abwesend
  (Pille «Fehlt gemeldet»). Erledigt wird sie in der Planung: «Als krank eintragen» (Abwesenheit ganzer Tag → die
  Datenbank setzt sie auf bestätigt, auch bei jeder anderen Abwesenheit für Person und Tag) oder «Ist doch da».
- **Büro:** Posteingang «Team 1: Pascal Müller fehlt morgen» → Planung der Woche, dort zuoberst in «Zu lösen» mit
  Ersatzvorschlag (`ersatzVorschlaege` in planung.ts, getestet): zuerst frei (Team ohne Baustelle, ohne festes Team), dann
  überzählig (mehr Leute als «Leute nötig», nie der Chefmonteur), höchstens drei, mit Grund. Ein Klick «Alessandro dazu»
  teilt ein — beide Teams erfahren es über Posteingang und Benachrichtigung. Ersatz da → «Ersatz: Alessandro ✓».
  «Unter Soll» wird nur ausgeblendet, solange die Lücke allein von der Fehlmeldung kommt und noch offen ist.
- Rechte (nur über Funktionen): Chefmonteur für sein Team, heute oder nächster Arbeitstag, nur Leute, die an dem Tag in
  seinem Team sind; Büro für jedes Team ab heute; erledigen nur das Büro.

## Wetter in der Planung (0054, 25.10.2026, Amir: «Regen oder Sturm am Mittwoch»)

- **Quelle:** MeteoSchweiz, Lokalprognose (Open Data, auch für Firmen frei; «Quelle: MeteoSchweiz» steht in der Legende).
  Die Edge Function `wetter-laden` holt alle zwei Stunden (pg_cron `wetter_laden`, 25 */2) Tageswerte (Piktogramm,
  Höchst-/Tiefstwert, Regen) und — in einem zweiten Aufruf — die stärkste Böe 06–18 Uhr aus den Stundenwerten (33 MB,
  gestreamt; je Aufruf unter der Rechenzeit der Function). Nur Punkte, die eine offene Baustelle oder ein Gebiet braucht.
- **Ort → Wetterpunkt:** mit Koordinaten der nächste PLZ-Mittelpunkt, sonst die PLZ; ohne beides kein Baustellenwetter.
  **Gebiet der Firma** = Werkhof, sonst Mitte der Baustellen mit Ort. App liest nur über `wetter_tage(von, bis)`
  (eigene Firma, eingeplante Baustellen; Tabellen ohne Schreibrechte).
- **Anzeige:** Kopf der Planung je Tag Zeichen + Höchstwert im Gebiet (farbig bei Warnung); Tageszeile eines Teams ein
  Warnzeichen, wenn an seiner Baustelle etwas ist; im Tag eine Zeile «Sturm, Böen bis 84 km/h · Viel Regen, 14 mm ·
  6–9 °C». **Warnungen nach Zahlen** (`lib/wetter.ts`): Böen ab 50 km/h windig, ab 75 Sturm; Regen ab 2 mm, ab 10 viel;
  Schnee/Gewitter nach Piktogramm; Frost ab −2 °C. Eigene Zeichen (lucide) — die Grafiken von MeteoSchweiz sind nicht frei.

## Bautagebuch (T-69, 0076, 10.12.2026)

Auf Knopfdruck ein Bautagebuch je Baustelle und Zeitraum als PDF für Bauherr und GU — **nie ein Betrag**.
Zusatzfunktion `funk_bautagebuch` (`funktion('bautagebuch')`, für sich gelesen wie die anderen Schalter seit 0061;
0076 schaltet beim ersten Lauf nur Demo-Firmen an, `firma_schutz` ergänzt; echte Firmen nur PureFlow per SQL).

- **Wo:** Menü «Bautagebuch» (Büro: Bauführer und Sekretariat, `/bautagebuch`): ohne Baustelle eine Liste mit Suche
  (in den letzten 30 Tagen gemeldet zuerst), mit `?baustelle=…&art=…&namen=aus&fotos=0` links die Wahl (sticky), rechts
  die Vorschau. Knopf `BautagebuchKnopf` (Fenster `BautagebuchDialog`: Zeitraum, Schalter, «Vorschau ansehen», «PDF
  herunterladen») in Verwaltung → Baustellen (aufgeklappt) und im Chat (Info); Link «Bautagebuch ›» im Leitstand
  («Heute im Einsatz»). «Neu in Rapporto»-Karte (NEU_VERSION `2026-12c`, `funktion: 'bautagebuch'`).
- **Zeitraum:** Diese Woche · Letzte Woche · Dieser Monat · Ganze Baustelle (erste bis letzte Meldung, `ganzZuschneiden`)
  · Von–bis (höchstens `MAX_TAGE` = 1096). Tage nach heute werden abgeschnitten. Heute ohne Meldung = «Meldung von heute
  folgt» (`ausstehend`), keine Lücke.
- **Daten:** eine Abfrage, RPC `bautagebuch_daten(p_baustelle, p_von, p_bis)` (security definer, nur Büro der eigenen
  Firma; Fehler 42501 nicht Büro, RPB01 Schalter aus, RPB02 fremde Baustelle, RPB03 Zeitraum ungültig). Liefert Meldungen
  mit Zeiten (ohne `ersetzt_am`), Einsätze, Wetter, Fotos (Meldung, Regierapport, Chat, Bild-Unterlagen), Material,
  Zusatzaufträge/Nachträge, Regierapporte (Nummer, Stand, Bestätigung — **keine Beträge**), Ausfälle (Fehlt melden,
  Abwesenheit ohne Grund, nur «Feiertag» genannt). Material/Chat/Regie/Nachtrag nur, wenn die Firma die Funktion hat.
- **Wetter als Beleg:** Tabelle `baustelle_wetter` (je Baustelle und Tag, Quelle `meteoschweiz` | `demo`, `gebiet` = ohne
  Ort an der Baustelle das Gebiet der Firma). `wetter_festhalten()` (intern, nur service_role) hält gestern und heute für
  jede Baustelle mit Meldung oder Einsatz fest — aufgerufen von `wetter_anstossen()` (pg_cron aus 0054), **bevor** der
  Cache ältere Tage löscht. Neuere Prognose ersetzt ältere, Demo-Werte bleiben. Das Archiv beginnt erst mit dem
  Einspielen von 0076 — ältere Tage stehen ohne Wetter da. Demo-Büro darf nur `quelle = 'demo'` schreiben.
  Nur nahe Punkte (`wetter_punkt_nah`): Ort höchstens ~25 km vom nächsten MeteoSchweiz-Punkt, sonst PLZ; Firma mit Land
  ≠ CH bekommt **kein** Wetter (MeteoSchweiz gilt nur in der Schweiz). Hinweis im PDF ehrlich (`wetterHinweis`,
  `wetterFuss`): «Lokalprognose … für den Ort der Baustelle» nur bei echtem Ort, «Region» bei Gebiet, Demo-Werte als
  «Beispielwetter (Demo)», nie «Quelle MeteoSchweiz».
- **Inhalt je Tag** (`lib/bautagebuch.ts`, rein, getestet): Datum und Wochentag, Wetter mit Warnungen (`lib/wetter.ts`),
  «Team 1 meldet 3 Personen · 27.0 h» mit Zeiten je Person (Minuten, ganze Zahlen; DE mit Komma), Sprachnotiz (übersetzt,
  Originalsprache vermerkt), Einsatz-Hinweis am ersten Tag, Material, Zusatzauftrag/Nachtrag, Regierapport, Ausfälle,
  Fotos. Eingeplant ohne Meldung = Warnung; leere Wochenenden/Feiertage zu einer Zeile zusammengefasst; Tage mit starker
  Warnung hervorgehoben. «Namen ausblenden»: nur Teams und Anzahl; keine «z. H.»-Zeile, «Bestellt vom Kunden
  (Bauleiter)», Unterschrift → «vom Kunden unterschrieben/bestätigt am …», «Erstellt» → Firmenname. Freitexte
  (`namenErsetzen(text, mitarbeitende, kontakte)`): ganzer Name und Name nach Anrede (Frau, Herr, Hr., Fr.) immer →
  «[Name]» (Anrede bleibt); Mitarbeitende (alle der Firma, RPC `namen`) auch einzeln, ausser der Teil ist ein normales
  Wort (`NAME_IST_WORT`: Keller, Bauer, Koch …) oder steht nach «im/am/beim …»; Kundenkontakte nie einzeln («Netz im
  Keller» bleibt). Dialog sagt ehrlich: freie Texte vor dem Versand prüfen.
- **Fotos nur aus dem eigenen Ordner** (wie `pfadPasst`, ohne «..»): Meldung `fotos/<client_uuid>/`, Regie
  `fotos/rapport/<id>/` (oder Ordner der verknüpften Meldung derselben Baustelle), Chat `baustellen/<b>/chat/<id>/`, Unterlage
  `baustellen/<b>/unterlagen/<id>.` — ein Pfad auf eine andere Baustelle kommt nie ins Bautagebuch.
  Land: `begriffe(land)`, dd.mm.yyyy, Glossar («Pause», nie «Znüni»).
- **PDF** (`lib/bautagebuch_pdf.ts`): eigener PDF-Schreiber ohne Bibliothek, im Browser (keine Edge Function): Helvetica
  (WinAnsi, Breiten aus `lib/pdf_schrift.ts`), Fotos als JPEG (DCTDecode). Deckblatt mit Briefkopf (wie Regierapport),
  Baustelle, Auftraggeber, Zeitraum, Erstellt am/von, Kennzahlen, Übersicht aller Tage; danach «Tag für Tag» — ein Tag
  wird nicht zerrissen, solange er auf eine Seite passt. Fusszeile «Seite x von y», Quelle MeteoSchweiz.
  **Grenze:** höchstens `MAX_FOTOS_PDF` = 240 Fotos (verkleinert auf 800×600, je ~60–90 KB; das PDF bleibt unter ~25 MB);
  weitere nennt die App («… weitere sehen Sie in der Vorschau»). Getestet: 45 Tage mit 180 Fotos in unter 3 s.
- **Demo** (`lib/demo_bautagebuch.ts`, nur mit Schalter): die aktuelle Baustelle von Team 3 bekommt zweieinhalb Wochen
  Geschichte — Frost (Beginn 8:00), Dauerregen (Schluss 15:00), Sturm (Schluss 9:30), Tag ohne Meldung, Schnee,
  Sprachnotizen auf Italienisch, 8 gezeichnete Fotos, Materialliste, unterschriebener Nachtrag, Wetter jeden Tag.
  «Alles leeren» löscht `baustelle_wetter` mit.

## iPad (20.09.)

Büro-Ansichten: ab `md` (iPad hochkant) quer scrollbare Bereichsleiste unter der Kopfzeile und breitere Spalte
(`md:max-w-3xl`); ab `lg` (iPad quer, PC) Seitenleiste. Kacheln/Diagramm/Team-Board ab `md`; Handy-Karten der Startseite
nur unter `md`.

## Offen: Sprachen (Bauführer 20.09., Punkt A)

Dreizehn Sprachen statt vier: Albanisch, Italienisch, Serbokroatisch, Portugiesisch, Spanisch, Polnisch, Ungarisch,
Mazedonisch, Arabisch, Türkisch, Englisch, Griechisch + Deutsch. `mitarbeiter.sprache` und `tagesmeldung.transkript_sprache`
kennen heute nur de/ar/pl/en (Check-Constraint). Kommt mit dem Transkriptions-Spike (Whisper / Google / Anthropic) —
**bewusst noch nicht gebaut.**

## Nicht bauen

- SORBA ersetzen oder in SORBA schreiben (kein DB-Write, keine UI-Automation)
- Regie, Zusatzaufträge, Kundenlink, Planung **ohne Schalter** — sie gehören hinter `MODUS_ERFASSUNG` und dürfen bei
  der Gerüst GmbH nirgends auftauchen
- Automatische Freigabe «plausibler» Stunden
- Mitarbeiter-Scoring oder -Bewertung
- Laufende Standortverfolgung von **Personen** oder mit Verlauf (GPS nur punktuell, freiwillig, optional). **Ausnahme
  (Entscheid Amir 03.12.2026):** Live-Standort der **Teamgeräte** hinter `funk_standort`, nur Arbeitszeit, nur App offen,
  nur letzter Punkt, nur Büro liest (0067, Abschnitt «Live-Standort»). Nicht ausweiten: kein Hintergrund-Tracking,
  kein Verlauf, keine Monteur-Handys.
- Automatische Kürzung von Stunden, stiller Pausenabzug (die Pause am Morgen je Firma, 0036, steht sichtbar als eigene Zeile da)
- Eigenes Backend-Framework, native Apps, Microservices

## Arbeitsweise

- **Vertikal schneiden**: ein Durchstich pro Feature (UI → Queue → DB → Anzeige).
- **Fixtures sind die Wahrheit**: die Baustellenliste. Keine erfundenen Testdaten mit `test@example.com`.
- **Rechenlogik nur mit Tests**: `src/lib/lohn.ts`, `src/lib/zeiten.ts` werden nie ohne Vitest-Fälle geändert.
- Ein Feature, ein Commit.
- Auf Amirs PC (bayan) gibt es weder Node noch git: Typecheck/Tests laufen dort nicht — vor dem Push auf einem Gerät
  mit Node `npm run build` und `npm test` ausführen.

## Migrationen einspielen (seit 11.10.2026 per CLI, kein SQL-Editor nötig)

Wer Mitglied der Supabase-Organisation ist und sich einmal mit `npx supabase login` angemeldet hat (Windows-PowerShell:
`npx.cmd`), spielt eine Migration so ein — über die Management-API, ohne die Migrationshistorie anzufassen:

```
npx supabase db query --linked --project-ref rilknynqwzamgpimniyz -f supabase/migrations/00NN_name.sql
```

Lesende Prüfung genauso, mit SQL statt `-f` (z. B. `select … from information_schema.columns …`). Regeln:
- **Nie `supabase db push`** — die Historie der Datenbank kennt die früheren Migrationen nicht (sie liefen im
  SQL-Editor); `push` würde ab 0001 alles nochmals ausführen.
- Jede Migration wiederholbar schreiben (`if not exists`, `create or replace`, `drop … if exists`) und vorher lesend
  prüfen, was sie antrifft (z. B. Funktionen mit anderen Parameternamen → `create or replace` scheitert).
- Eine Datei läuft als ein Block: scheitert eine Zeile, bleibt die ganze Datei draussen. Danach mit einer Abfrage
  bestätigen, nicht glauben.
- Am Ende einer Migration mit neuen Spalten/Tabellen: `notify pgrst, 'reload schema';`.
- **Stand:** 0067 (Live-Standort, T-20) am 04.12.2026 vom Lead per `db query --linked` eingespielt (vorher zurückgerollter Probelauf), lesend bestätigt: `funk_standort` bei allen 4 Firmen aus (auch We-Plan), `firma.feierabend_min` = 1080, Tabelle `standort` mit 1 Policy, pg_cron-Job `standort_aufraeumen` (*/5), 10 Funktionen `standort_*`, `…_intern` und `standort_aufraeumen` für authenticated gesperrt. Keine Edge Function geändert.
- **Stand:** 0068 (Posteingang «Als erledigt markieren», T-24) am 04.12.2026 vom Lead per `db query --linked` eingespielt (vorher zurückgerollter Probelauf), lesend bestätigt: Spalte `posteingang.erledigt_von` da, `posteingang_erledigen`/`posteingang_wieder_offen` security definer, nur authenticated (anon nein), `posteingang_darf` für authenticated gesperrt, 0 Einträge von Hand erledigt. Keine Edge Function geändert.
- **Stand:** 0069 (Zusatzauftrag über mehrere Tage, T-25) am 04.12.2026 vom Lead per `db query --linked` eingespielt (vorher zurückgerollter Probelauf), lesend bestätigt: Spalte `zusatzauftrag.geplant_bis`, Sicht `zusatzauftrag_stand` 32 Spalten (security_invoker), `nachtrag_anlegen` nur noch eine Fassung mit 10 Parametern (anon nein, authenticated ja). Danach Edge Functions `nachtrag-senden` und `nachtrag` ausgeliefert (Version 2, Sicherung der alten Fassung unter `%USERPROFILE%\.pureflow-synapse\sicherung\rapporto\…-2026-12-04`), Aufruf mit ungültigem Link antwortet 404 «Dieser Link ist ungültig.». **Achtung:** 0063 lässt sich nach 0069 nicht mehr nochmals einspielen (die Sicht hat dann eine Spalte mehr — «cannot drop columns from view», rollt ganz zurück); nötigenfalls nur die betroffenen Teile von 0063 einspielen.
- **Stand:** 0064 (Materialliste + Rolle Lagerist, T-17) am 04.12.2026 vom Lead per `db query --linked` eingespielt (vorher zurückgerollter Probelauf), lesend bestätigt: 3 Tabellen `material*`, `benutzer.ansicht` erlaubt `lager`, 24 Policies `*_nicht_lager`, `material_erlaubt()`. Keine Edge Function geändert.
- **Stand:** 0065 (Serien in der Planung, T-18) am 04.12.2026 vom Lead per `db query --linked` eingespielt (vorher zurückgerollter Probelauf; `plan_verlauf_schreiben` live mit 0038 verglichen), lesend bestätigt: `plan_serie` mit 2 Policies, `jahresplan.serie_id`, `plan_verlauf.anlass`, Auslöser `jahresplan_serie_schalter`/`_vergangen`/`plan_serie_schalter`, Funktionen `serie_anlegen/aendern/loeschen`, `team_loeschen`, `baustelle_loeschen`. Bestehende 34 Einsätze unverändert. Keine Edge Function geändert.
- **Stand:** 0066 (Baustellen-Chat und Unterlagen, T-19) am 04.12.2026 vom Lead per `db query --linked` eingespielt (vorher zurückgerollter Probelauf; `anhang_gehoert_firma` und die Art-Prüfungen live verglichen: nur `baustellen` bzw. `chat` dazu), lesend bestätigt: 3 Tabellen mit 6 Policies, Speicher-Regel `anhaenge_baustellen_schreiben`, Posteingang- und Push-Art `chat`, 11 Funktionen `chat_*`. `push-senden` unverändert (behandelt die Art generisch).
- **Stand:** 0072 (Klassischer Hintergrund, T-40) am 06.12.2026 vom Lead per `db query` eingespielt (vorher zurückgerollter Probelauf live: nur Gerüst GmbH an, Büro der Gerüst GmbH → 42501), lesend bestätigt: nur Gerüst GmbH `funk_hintergrund_alt = true`. Davor 0071 (Regierapport ohne Meldung, T-31) am 05.12.2026 vom Lead per `db query --linked` eingespielt (vorher zurückgerollter Probelauf mit Rechte-Test: Büro Gerüst GmbH → «Regierapporte gibt es nur im Regie-Modus.», Demo-Büro legt an mit `erfasst_vom_buero`, keine neuen Zeiteinträge), lesend bestätigt: `regierapport.arbeitstag` bei allen Rapporten gefüllt, Summe der Beträge unverändert, alle Auslöser aktiv, RPC nur für authenticated. Danach ausgeliefert: `regierapport-pdf` v10, `regierapport-senden` v19, `bestaetigung` v11 (ohne JWT), `beschrieb-vorschlagen` v6; Sicherung der Vorversionen unter `%USERPROFILE%\.pureflow-synapse\sicherung\rapporto\<name>-2026-12-05`. Davor 0070 (Leitstand, T-27). 0073 (Chat zurückgezogen weg, T-50) am 06.12.2026 vom Lead per `db query` eingespielt (vorher zurückgerollter Probelauf live), lesend bestätigt: `chat_uebersicht` filtert Zurückgezogenes, `chat_zurueckziehen` ruft `chat_posteingang_zurueck`. 0074 (klassischer Hintergrund für alle Firmen, Standard an) am 06.12.2026 eingespielt, lesend bestätigt: alle 4 Firmen `funk_hintergrund_alt = true`. 0075 (Land je Firma, T-54) liegt bereit, noch nicht eingespielt (lokal gegen eine Wegwerf-Postgres mit 0056/0060 zweimal gelaufen: CH 95593 → 95595, DE → 95593, echte Firma als authenticated → 42501, Demo erlaubt, `AT` von der Prüfregel abgelehnt); danach `regierapport-pdf`, `regierapport-senden`, `bestaetigung` ausliefern. 0076 (Bautagebuch, T-69) am 10.12.2026 vom Lead per `db query` eingespielt (vorher live: `wetter_anstossen` = Stand 0054, `firma_schutz` mit `land`; zurückgerollter Probelauf live ok; Rechte-Test lokal 49 von 49), lesend bestätigt: `wetter_festhalten` da, `wetter_anstossen` ruft es und lädt weiter (Cron «succeeded», `baustelle_wetter` füllt sich). `funk_bautagebuch` an: HBB Gerüstbau AG + Demo-Firmen; aus: Gerüst GmbH (Amir 10.12.: «jede Firma ausser Arbnor») und Gerüst GmbH (Test). 0075 ist live (Spalte `firma.land` vorhanden). Keine Function neu auszuliefern (`wetter-laden` unverändert; das Festhalten läuft in SQL). Nächste freie Nummer: 0077.
- **Stand:** 0063 (Nachtrag, T-9) am 04.12.2026 von Amir im SQL-Editor eingespielt, vom Lead lesend bestätigt (Tabelle mit RLS + 4 Policies, `nachtrag_anlegen`, `nachtrag_schutz`, `regierapport_nachtrag_pruefen`, Posteingang-Art, Ordner `nachtraege/`); dazu `nachtrag` (--no-verify-jwt) und `nachtrag-senden` ausgeliefert. 0062 (Unterschrift im Kundenlink, T-8) am 03.12.2026 von Amir im SQL-Editor eingespielt, vom Lead lesend bestätigt (3 Spalten, 2 Auslöser, 3 Prüfregeln, Speicher-Regel); dazu `bestaetigung` (--no-verify-jwt), `regierapport-pdf`, `regierapport-senden` ausgeliefert (Sicherung der alten Fassungen unter `%USERPROFILE%\.pureflow-synapse\sicherung\rapporto\*-2026-12-03`). 0061 (Zusatzfunktionen je Firma, `funk_*` + erweitertes `firma_schutz`) am 03.12.2026 vom Lead per CLI
  eingespielt, vorher zurückgerollt getestet (Büro echte Firma gesperrt 42501, andere Spalte erlaubt, Demo-Büro erlaubt,
  fremde Firma 0 Zeilen, postgres erlaubt, zwei Läufe ändern die Demo nicht); bestätigt: We-Plan alles ausser Standort an,
  echte Firmen alles aus. 0060 (Regie-Sperren nicht für Demo) ist live (`regie_ist_demo` vorhanden). 0059 (Nachtarbeit: Enden bis 2880 Min., zählt zum Starttag) am 28.11.2026 im SQL-Editor eingespielt und bestätigt. 0058 (getippt_am = Zeit des Tippens für «gemeldet um», von der DB begrenzt) am 28.11.2026 im SQL-Editor eingespielt und bestätigt. 0056 (Regie-Betrag aus den Zeilen, 5 Rappen, bestätigt = eingefroren) und 0057 (eine Normalmeldung je Team, Tag und Baustelle, Fehlercode RPD01) am 28.11.2026 von Amir im SQL-Editor eingespielt, danach lesend bestätigt — der Supabase-Connector von claude.ai lehnt Schreiben in VS Code still ab («declined»), darum SQL-Editor. 0001–0054 sind eingespielt (0054 = Wetter, am 25.10.2026 nach zurückgerolltem Test: Punkt nach Koordinaten vor PLZ, nur eigene Firma, Hilfsfunktionen und Schreiben gesperrt, Zeitplan; 0053 = Fehlt melden, am 25.10.2026 nach zurückgerolltem Test: Rechte je Rolle,
  Tag und Team, Zurücknehmen, Erledigen, Abwesenheit erledigt automatisch, Posteingang; 0052 = Benachrichtigungen, am 25.10.2026 nach zurückgerolltem Test: Rechte je Rolle,
  16:00 nur an Arbeitstagen und nur einmal, Änderung erst nach 2 Minuten Ruhe, Rücknahme nach Versand kommt an; 0051 = Posteingang, am 24.10.2026 nach zurückgerolltem Test mit Büro, Chefmonteur,
  fremder Firma, Bündeln, Aufrechnen und «gelesen = abgeschlossen»; 0050 = Ort der Baustelle und Werkhof, am 24.10.2026 nach zurückgerolltem Test — Prüfregeln mit ausdrücklichem «is not null», sonst liess «null in (…)» halbe Angaben durch; 0048 = Regie lesen nur Büro, am 24.10.2026 nach zurückgerolltem Test mit Büro, Chefmonteur, Monteur und fremder Firma; 0049 = Einsatzfelder, am 24.10.2026 nach zurückgerolltem Test (Büro schreibt, Chefmonteur nur lesen, Prüfregeln); 0034 neue Fassung, 0035–0039 am 11.10.2026, 0040–0044 am 13.10.2026, 0045/0046 am 14.10.2026, 0047 am 15.10.2026; 0044 = Pause am Morgen mit eigenem Beginn `znueni_von_min`, Dauer 5–60 Min., Ende ≤ 12:00 — gespeichert beides zusammen über `znueniSetzen`). 0047 = Arbeitsbeginn und Mittag je Firma, beide Firmen auf 7:00 / 12–13; Prüfregeln vorher zurückgerollt getestet.
- Eine Migration mit Rechten zuerst **zurückgerollt testen**: Migration + Testfälle je Rolle (`set local role
  authenticated` + `request.jwt.claims`) in eine Datei, am Ende `raise exception` mit den Ergebnissen — der Fehler
  rollt alles zurück und zeigt, was erlaubt/gesperrt war. So geprüft: 0041 (34 Fälle), 0042 (8 Fälle).
- Edge Functions genauso: `npx supabase functions deploy <name> --project-ref rilknynqwzamgpimniyz --use-api`. Vorher
  die laufende Fassung mit `functions download … --workdir <tmp>` holen und mit dem Repo vergleichen.

## Dateikarte

```
src/seiten/Ansicht.tsx            Erste Seite: Welche Ansicht? (vier Knöpfe, kein Login)
src/seiten/Start.tsx              Verteiler je Ansicht; Bauführer-Dashboard: Kacheln Teams heute, Freigabe, Überstunden (+ im Regie-Modus «Regie»: Betrag beim Kunden, Hinweis bei abgelaufener Frist — Konzept A 03.12.2026), «Freigabe diese Woche», im Regie-Modus Karte «Regie und Zusatzaufträge» (Offen = Aufträge ohne Rapport, 60 Tage, + Entwürfe · Beim Kunden = alle Rapporte beim Kunden, gleiche Zahl wie Kachel und /regie · Bestätigt = letzte 60 Tage; höchstens 3 nächste Schritte, auch Rapporte ohne Auftrag; Ladefehler sichtbar), Team-Board
src/seiten/StartChef.tsx          Chefmonteur: Team, heute, laufende Woche
src/seiten/StartMonteur.tsx       Monteur: «Meine Woche» — eigene Stunden (mit Zeiten), nur lesen
src/seiten/StartSekretariat.tsx   Sekretariat: Stunden je Mitarbeiter, Temporärbüros, Export, Verwaltung (Stil des Leitstands, T-53; Texte lib/sekretariat.ts)
src/seiten/Material.tsx           Materialliste (funk_material): Chefmonteur meldet (ListeEditor), Lager/Büro haken ab (LagerListen), StartLager, Teilen
src/lib/material.ts               Materialliste: Tage, Bereinigen, Fortschritt, Teilen-Text/Links, Laden, Abhaken (+ Tests)
src/lib/demo_material.ts          Demo-Favoriten und -Listen in allen Stadien (nur mit funk_material)
src/seiten/verwaltung/MaterialFavoriten.tsx  Favoriten der Schnellwahl: hinzufügen, umbenennen, sortieren, alphabetisch
src/lib/ansicht.ts                Ansicht lesen/setzen, Seiten je Ansicht (seitenFuer — hängt an den Schaltern)
src/lib/einstellungen.ts          Schalter der angemeldeten Firma: lesen, zwischenspeichern, setzen; Zusatzfunktionen `funktion()` (+ Tests)
src/lib/land.ts                   Deutschland-Fassung (T-54): aktuelles Land, t(), Übersetzer im DOM bei DE; Kern in supabase/functions/_shared/land.ts (+ Tests)
src/ui/Daten.tsx                  <Daten> um Freitexte/Namen (T-54/E-50): bei DE nie umschreiben; Prüfung aller Seiten in src/lib/daten_pruefung.ts
src/lib/konto.ts                  Anmelden, abmelden, «ist jemand angemeldet», personLaden (persönlicher Zugang → feste Ansicht)
src/seiten/Anmelden.tsx           Anmeldung der Firma — die erste Seite
src/seiten/verwaltung/Konto.tsx   Im Mitarbeiter-Dialog: Benutzerkonto anlegen, Passwort neu, löschen (RPCs aus 0034)
src/lib/benutzername.ts           vorname.nachname, Adresse mit Firmen-Domain, Passwortvorschlag (+ Tests)
src/seiten/verwaltung/Einstellungen.tsx  Einstellungen in 4 Gruppen (T-70): Arbeitstag mit Zeitleiste, Kontrolle, Firma, Funktionen (+ Material-Schnellwahl)
src/seiten/verwaltung/EinstellungTeile.tsx  Gruppe, Karte, Zeile, useSpeichern (T-70)
src/seiten/verwaltung/DemoEinstellungen.tsx  Reiter Demo → «Für Vorführungen»: Modus, Land, Sprache (nur Demo-Firma)
src/lib/verwaltung.ts             Reiter, alte Links (#kunden/#material/#demo), Lieferwagen zeigen?, Zeitleiste, Fehler ohne Technik (+ Tests)
src/ui/Karten.tsx                 NavKarte, Kachel (optional `hinweis` = Bernstein-Pille), MONATE — gemeinsam für alle Startseiten
src/ui/Kennzahl.tsx               Kennzahl-Karte (Symbol-Quadrat, Zahl, Status-Pille, Handlung) + LEISTE_KZ — Leitstand, Regierapporte, Auswertung (T-35)
src/seiten/Tag.tsx                Tagesübersicht: welche Teams haben gemeldet, welche nicht
src/seiten/Erfassung.tsx          Teamgerät: Kacheln, Anwesenheit (+ Gäste), Stundenzahl oder Zeiten von–bis, Sprachnotiz als Bemerkung zum Tag, Fotos
src/seiten/Cockpit.tsx            Wochenübersicht: Raster Team × Tag (Farbe = Stand), Tag öffnen = Personen mit Stunden/Zeiten, Korrektur, Überstunden-Karte, Bemerkung, Freigabe
src/seiten/Export.tsx             Bauführer: SORBA-Raster. Sekretariat: dazu Lohn, Überstunden, je Temporärbüro und je Subunternehmer eigenes Excel
src/seiten/verwaltung/*           Mitarbeitende, Teams, Kunden, Baustellen, Demo (auf Amirs PC nur Demo.tsx und Kunden.tsx, Rest nur auf GitHub)
src/lib/excel.ts                  Excel-Ausgabe mit ExcelJS: Blätter Lohn, Überstunden, je Büro, SORBA-Raster — Layout, Formeln, Druck
src/lib/db.ts                     Dexie-Queue: Meldungen + Zeiteinträge + Audio + Fotos + Zusatzaufträge + Materiallisten (Version 6) + Chat-Nachrichten/Dateien (Version 7)
src/lib/zeiten.ts                 Zeiten von–bis: Uhrzeit ↔ Minuten, Spannen summieren (ohne Pausenrechnung), Mittag-Hinweis, Normal/Über aufteilen + Tests
src/lib/lohn.ts                   Lohn-/Temporärbüro-/Subunternehmer-/Überstunden-Aggregation (reine Funktionen) + Tests
src/lib/kennzahlen.ts             Diagramm «Freigabe Vorwoche» und Team-Board
src/lib/demo.ts                   Deterministischer Demo-Betrieb (Meldungen mit Überstunden + Notizen) + Tests
src/lib/demo_regie.ts             Demodaten für den Regie-Modus: Zusatzaufträge, Regierapporte in allen Stadien, Zustellnachweise
src/lib/regie.ts                  Regierapport: Stand ableiten, Fristen, Nummern + Tests
src/lib/zusatzuebersicht.ts       Startseite Regie: Aufträge (zusatzauftrag_stand) + Regierapporte → Offen/Beim Kunden/Bestätigt, nächste Schritte, Kachel «Regie», Anzeige bei Ladefehler (+ Tests)
src/lib/funktionsfehler.ts        Fehler aus Edge Functions lesbar machen (Grund der Function statt «non-2xx») + Tests
src/lib/kundenlink.ts             Kundenlink: Antwort der Function deuten (404/409/410, schon bestätigt) + Tests
src/lib/tarif.ts                  SGUV-Tarife, Materialmiete, Etappenzuschlag + Tests (Modellfall Fr. 955.93)
src/lib/zusatzauftrag.ts          Tätigkeits- und Grundtexte (nie der DB-Code auf dem Bildschirm)
src/seiten/Zusatzauftrag.tsx      Regie-Modus: Kundenbestellung am Telefon festhalten; mit funk_nachtrag Nachtrag erfassen, senden, Stand (0063)
src/seiten/NachtragLink.tsx       Kundenlink Nachtrag ohne Login (/n/:token): lesen, unterschreiben oder «Nicht so — bitte melden» (0063)
src/lib/nachtraglink.ts           Kundenlink Nachtrag: Antwort der Function deuten (+ Tests) — nicht verwechseln mit lib/nachtrag.ts (Nachtragen-Frist)
supabase/functions/_shared/nachtrag.ts      Nachtrag: Linkfrist, Schalter, Empfänger, Mails, Pfade (+ tests/einheit/nachtrag.test.ts)
supabase/functions/_shared/nachtrag_pdf.ts  PDF «Nachtrag» mit Unterschrift (Briefkopf wie Regie)
supabase/functions/nachtrag/      Kundenlink: GET Inhalt, POST unterschreiben/ablehnen, PDF + Mail (--no-verify-jwt)
supabase/functions/nachtrag-senden/  Büro: Link an den Kunden senden (Inhalt festhalten, Empfänger prüfen)
src/seiten/Chat.tsx               Baustellen-Chat (funk_chat, 0066): Liste /chat, Verlauf /chat/:id mit Fotos/Dateien, Zurückziehen, Schnellantworten, Tab Unterlagen
src/lib/chat.ts                   Chat: Dateien prüfen, Pfade, Anzeige (Absender, Tage, ungelesen), Laden mit Vorrat, Unterlagen, Live (+ Tests chat.test.ts)
src/ui/ChatKarte.tsx              Startseite Chefmonteur: Baustellen-Chat mit Ungelesenen (funk_chat)
src/lib/demo_chat.ts              Demo: Beispiel-Chat + Gerüstplan als PDF (ohne Bibliothek) (+ Tests in chat.test.ts)
src/seiten/RegieListe.tsx         Regie-Modus: Entwurf → beim Kunden → bestätigt, offene Rückfragen zuoberst
src/seiten/RegieVorschau.tsx      Regie-Modus: Rapport vorrechnen (Positionen aus den Stunden)
src/seiten/RegieErstellen.tsx     Regierapport erstellen (Büro, T-31): Baustelle + Tag, aus Meldung vorrechnen oder ohne Meldung selbst eintragen
src/lib/regie_erstellen.ts        Vorrechnung/Teilstunden/Tag für «Regierapport erstellen», arbeitstagVon, RPC regierapport_ohne_meldung + Tests
src/seiten/RegieDetail.tsx        Regie-Modus: senden, Zustellnachweis, Rückfrage, PDF, Unterschrift der Bauleitung (0062)
src/seiten/Auswertung.tsx         Regie-Modus: Regie je Baustelle, Kunde, Monat
src/seiten/Planung.tsx            Regie-Modus: Planung Team × Tag (ersetzt 06.10.2026 das Board) — Einsatz für Tag/Woche/länger planen, ändern, entfernen; schreibt jahresplan + planaenderung; mit funk_serien «Wiederholen» und «nur dieser / alle folgenden» (RPCs aus 0065)
src/lib/planung.ts                Spuren, Ausschnitt, Schnellwahl der Zeiträume, Konfliktliste (+ Tests)
src/lib/serie.ts                  Serien (0065): Tage einer Regel (wie SQL `serie_tage`), Grenzen, Vorschau mit Feiertagen, Texte (+ Tests)
src/lib/feiertage.ts              Feiertage Kanton Bern, istArbeitstag (+ Tests)
src/lib/adresse.ts                Adresssuche geo.admin.ch, Adresszeile, Navigieren-Link, LV03 (+ Tests)
src/lib/tageskarte.ts             Karte «Heute/Morgen» des Chefmonteurs: Leute des Tages, Text zum Teilen (+ Tests)
src/lib/karte.ts                  Tageskarte: ein Punkt je Baustelle, Suche (+ Tests)
src/seiten/Karte.tsx              Tageskarte /karte (Liste + Landkarte; mit funk_standort Live-Standort der Teams, 0067)
src/lib/standort.ts               Live-Standort: Arbeitszeitfenster, Rundung, Senden ja/nein, Veraltung, «vor X Min.» (+ Tests)
src/lib/standort_dienst.ts        Live-Standort: senden, pausieren, lesen (Büro), Demo-Punkte (RPCs aus 0067)
src/ui/StandortTeilen.tsx         Teamgerät: Einwilligung, «Standort wird geteilt (Arbeitszeit)», Pausieren, «Nicht mehr teilen», blockiert
src/lib/posteingang.ts            Posteingang: Texte der Einträge, wer liest was, Laden/gelesen, Glocke (+ Tests)
src/seiten/Posteingang.tsx        Posteingang /posteingang (Neu / Früher)
src/ui/Landkarte.tsx              (siehe oben) — blendet erst ein, wenn alles geladen ist
src/ui/kartenstil.ts              MapLibre, Worker und swisstopo-Stile für alle Karten (nur aus nachgeladenen Teilen)
src/ui/OrtWahl.tsx                Ort der Baustelle: Karte mit verschiebbarer Nadel (Verwaltung → Baustellen)
src/lib/push.ts                   Benachrichtigungen ein-/ausschalten, Abo dem Team des Geräts zuordnen (+ Tests)
src/lib/albanisch.ts              Oberfläche auf Albanisch (Baustelle): ein/aus, nur Chefmonteur/Monteur; Wörterbuch albanisch_woerter.ts (+ Tests)
src/lib/uebersetzer.ts            DOM-Übersetzer mit Wörterbuch und Mustern, umkehrbar (ohne Neuladen)
src/ui/PushKarte.tsx              Hinweis «Plan für morgen aufs Handy» auf der Team-Startseite
public/push-sw.js                 Empfang im Service Worker (Anzeigen, Tippen öffnet die App)
supabase/functions/push-senden/   Versand (Web Push, Schlüssel aus konfiguration)
supabase/functions/_shared/webpush.ts  VAPID + aes128gcm nur mit WebCrypto
src/ui/Landkarte.tsx              MapLibre mit swisstopo-Vektorkarten (nur von Karte.tsx nachgeladen)
src/ui/AdressSuche.tsx            Adresssuche mit Trefferliste (Baustellen, Werkhof)
src/seiten/Bestaetigung.tsx       Kundenlink ohne Login (/b/:token) — nur im Regie-Modus; mit funk_unterschrift Unterschrift + Name (0062)
src/ui/Unterschrift.tsx           Unterschriftsfeld (Finger/Stift/Maus), wiederverwendbar — Kundenlink, Nachtrag
src/lib/unterschrift.ts           Unterschrift: gültig/zu kurz, glatte Linie, PNG-Ausschnitt, Demo-Unterschrift (+ Tests)
supabase/functions/_shared/unterschrift.ts  Prüfung auf dem Server: PNG, Name, Pfad, Schweizer Zeit, «verlangt?»
src/lib/datum.ts                  Wochen-/Datumshelfer, NORMALTAG_MIN
src/lib/foto.ts                   Fotos verkleinern (1600 px, JPEG) vor Queue/Upload
src/ui/Diagramm.tsx               DiagrammKarte, WochenTeams — je Tag eine Zeile mit Spur (Flächen, keine Bibliothek, kein SVG); ZusatzStufen (ersetzt 03.12.2026 den Trichter), RegieMonate, Fristen
src/lib/bautagebuch.ts            Bautagebuch: Zeitraum, Tage, Summen, Namen ausblenden, Wetter je Tag — rein (+ Tests, Testdaten bautagebuch_testdaten.ts)
src/lib/bautagebuch_pdf.ts        Bautagebuch als PDF ohne Bibliothek: Deckblatt, Übersicht, Tag für Tag, Fotos (JPEG), Seite x von y (+ Tests)
src/lib/bautagebuch_laden.ts      Bautagebuch: RPC, Fehlertexte, Fotos signiert laden und verkleinern (höchstens 240), Adresse ↔ Wahl, Herunterladen
src/lib/pdf_schrift.ts            Zeichenbreiten Helvetica/Helvetica-Bold (WinAnsi) für den PDF-Schreiber
src/lib/demo_bautagebuch.ts       Demo fürs Bautagebuch: Frost, Regen, Sturm, Lücke, Fotos (Canvas), Wetter, Nachtrag (+ Tests)
src/seiten/Bautagebuch.tsx        /bautagebuch: Baustellen-Liste, Wahl links, Vorschau rechts (Handy untereinander)
src/ui/BautagebuchWahl.tsx        Zeitraum/Schalter, Fenster und Knopf «Bautagebuch», PDF erstellen mit Fortschritt
src/lib/wetter.ts                 Wetter: Piktogramm → Art, Warnungen (Sturm, Regen, Schnee, Frost), Text (+ Tests)
src/ui/WetterZeichen.tsx          Wetter im Kopf der Planung, Warnzeichen der Tageszeile, Zeile im Tag
src/seiten/verwaltung/AdressenNachtragen.tsx  Adressen gesammelt aus den Bezeichnungen (sicher / prüfen / nicht gefunden)
src/ui/TeamBoard.tsx              Tagesstand aller Teams (gemeldet / Überstunden / noch nicht)
src/ui/FotoGalerie.tsx            Vorschau aus dem Bucket «anhaenge» (signierte Links)
src/ui/Sprachnotiz.tsx            Pegelbalken während der Aufnahme, Text-Enthüllung nach dem Speichern
src/ui/Shell.tsx                  Rahmen: Büro-Ansichten mit Bereichsleiste (md) / Seitenleiste (lg), Baustellen-Ansichten Handy-Spalte; Breiten schmal/breit/breitAbPc/breitAmPc/board/vollbild
supabase/functions/transkribieren Sprachnotiz → Text (Mistral)
supabase/migrations/              0001–0015 historisch (inkl. Regie-Tabellen) · 0016 Zeiten von–bis · 0017 Firmen-Schalter (durch 0019 abgelöst) · 0019 mehrere Firmen, Rechte je Firma · 0020 Dateien und Rapportnummern je Firma · 0021 Briefkopf je Firma · 0026 normaler Arbeitstag je Firma · 0027 Zusatzauftrag «erledigt» ohne Regie · 0028 «Gelb markieren ab» je Firma · 0029 dritte Zeitspanne (Znüni-Pause abziehen) · 0030 absichtlich leer · 0031 Korrekturen nach normalem Arbeitstag der Firma · 0032 Einladung und Gerät (verworfen) · 0033 persönliche Zugänge, entfernt 0032 wieder · 0034 Konten aus der Verwaltung, Mail-Domain je Firma, inaktiv = kein Zugang · 0035 Funktionen nie ohne Anmeldung · 0036 Wünsche Arbnor/Mehmeti 10.10. (Pause je Firma, Lieferwagen, Abwesenheiten, Einsatz je Person) · 0037 Spanisch (es, Azure es-ES) · 0038 Verlauf der Planung (plan_verlauf + Auslöser) · 0039 Demo: Verlauf nach «Demo laden» leeren · 0040 Firma der Subunternehmer · 0041 Rechte je Rolle · 0042 Dateien am Regierapport · 0043 Meldung ersetzen in einer Transaktion · 0044 Pause am Morgen frei einstellbar · 0045 Sprachnotiz Pflicht ab (Grenze je Firma) · 0046 dieselbe Grenze als Tagestotal · 0047 Arbeitsbeginn und Mittag je Firma (Pause im Vormittag der Firma) · 0048 Regie-Beträge liest nur das Büro · 0049 Einsatzfelder (Leute nötig, Beginn, Treffpunkt, Hinweis) · 0050 Ort der Baustelle (Koordinaten) und Werkhof · 0051 Posteingang (Auslöser, Bündel, gelesen je Zugang, Feiertage Bern in SQL) · 0052 Benachrichtigungen (push_abo, push_ausgang, 16:00 und Änderungen) · 0053 Fehlt melden (fehlmeldung, Posteingang, Ersatz in der Planung) · 0054 Wetter in der Planung (MeteoSchweiz, wetter_ort + wetter, `wetter_tage(von, bis)`) · 0055 Live-Aktualisierung (Tabellen in der Publikation supabase_realtime) · 0056 Regie-Betrag aus den Zeilen, auf 5 Rappen, beim Bestätigen eingefroren (bestaetigt_betrag_rappen) · 0057 eine normale Meldung je Team, Tag und Baustelle (Trigger, Fehlercode RPD01) · 0058 «gemeldet um» = getippt_am vom Teamgerät (von der DB begrenzt) · 0059 Nachtarbeit (Enden bis 2880 Min., zählt zum Starttag) · 0060 Regie-Sperren aus 0056 gelten nicht für Demo-Firmen (`ist_demo`) · 0061 Zusatzfunktionen je Firma (`funk_*`, nur PureFlow, ausser Demo) · 0062 Unterschrift im Kundenlink (`unterschrieben_von`, `unterschrift_pfad`, `versendet_von`, Schutz-Auslöser für Unterschrift und Beleg, keine «unterschrift…»/«bestaetigt-…»/«fassung-…»-Datei vom Büro) · 0063 Nachtrag (Tabelle `nachtrag`, `nachtrag_anlegen`, Stände `wartet_unterschrift`/`abgelehnt` + `nachtrag_stand` in `zusatzauftrag_stand`, Ordner `nachtraege/`, Posteingang-Art `nachtrag`, kein Regierapport auf einen Nachtrag ohne Unterschrift) · 0064 Materialliste und Rolle Lagerist (`materialliste`, `materialposition`, `material_favorit`, `lager` in Konten und Rechten, Sperren `<tabelle>_nicht_lager`) · 0065 Serien in der Planung (`plan_serie`, `jahresplan.serie_id`, `plan_verlauf.anlass`, `serie_anlegen`/`serie_aendern`/`serie_loeschen`, Schalter- und Vergangenheits-Schutz, `team_loeschen`/`baustelle_loeschen` in einer Transaktion, Lagerist liest keine Serien) · 0066 Baustellen-Chat und Unterlagen (`chat_nachricht`, `baustelle_unterlage`, `chat_gelesen`, `chat_uebersicht`/`chat_gelesen_setzen`/`chat_zurueckziehen`/`chat_demo_leeren`, Ordner `baustellen/`, Posteingang- und Push-Art `chat`) · 0067 Live-Standort (`firma.feierabend_min`, Tabelle `standort` ein Punkt je Team, `standort_melden`/`_pausieren`/`_demo`/`_aufraeumen`, Hilfen nur für die eigene Firma + `…_intern`, Fehlercode RPS01, pg_cron alle 5 Min., erster Lauf schaltet `funk_standort` überall aus) · 0068 Posteingang «Als erledigt markieren» (`posteingang.erledigt_von`, `posteingang_erledigen`/`posteingang_wieder_offen`, Hilfe `posteingang_darf` = Regel von `posteingang_lesen`) · 0069 Zusatzauftrag über mehrere Tage (`zusatzauftrag.geplant_bis`, Prüfregel bis ≥ von, `nachtrag_anlegen(…, p_geplant_bis default null)`, Sicht `zusatzauftrag_stand` mit `geplant_bis` am Schluss, «ohne Meldung» erst nach dem letzten Tag) · 0070 Startseite als Leitstand (`funk_leitstand`) · 0071 Regierapport ohne Meldung (`regierapport.arbeitstag`, `erfasst_vom_buero`, RPC `regierapport_ohne_meldung`, nur Büro im Regie-Modus) · 0072 Klassischer Hintergrund (`funk_hintergrund_alt`, beim ersten Lauf nur Gerüst GmbH an, `firma_schutz` ergänzt) · 0073 Chat: zurückgezogene Nachricht ganz weg (`chat_uebersicht` ohne Zurückgezogenes, `chat_zurueckziehen` führt das Posteingang-Bündel nach, Hilfe `chat_posteingang_zurueck` nur intern) · 0074 klassischer Hintergrund für alle Firmen (Standard an) · 0075 Land je Firma (`firma.land` CH/DE, `firma_schutz` ergänzt, `regie_runden` — DE rundet auf den Cent) · 0076 Bautagebuch (`funk_bautagebuch`, Tabelle `baustelle_wetter` + `wetter_festhalten` aus `wetter_anstossen`, RPC `bautagebuch_daten`, Fehler RPB01–RPB03, `firma_schutz` ergänzt) — **nächste freie Nummer: 0077** ( vor dem Anlegen `git pull`, damit nicht zwei dieselbe Nummer nehmen)
archiv/regie-und-board/           Stand vom 20.09. als Nachschlagewerk — nicht mehr die Quelle (Regie ist zurück, hinter Schaltern)
```

## Produktions-Check 13.10.2026 — Regeln, die seither gelten

Amir: «Die App darf keine Fehler haben.» Fünf Prüfungen (Senden, 1000-Zeilen-Grenze, Datum/Geld, Sicherheit, Abläufe).
Was daraus als Regel bleibt:
- **Nie mehr als 1000 Zeilen erwarten.** Die API schneidet still ab, `.limit(5000)` hilft nicht. Alles, was wachsen
  kann, mit `alle()` aus `lib/abfrage.ts` (seitenweise, zuletzt nach `id` sortiert); lange `.in()`-Listen mit `stuecke()`.
- **Büroseiten frisch halten:** `useAuffrischen()` (sichtbar/Fokus/alle 5 Min., still) und `useNeuesteAnfrage()` gegen
  langsame Antworten beim schnellen Blättern (`lib/auffrischen.ts`). Fehler anzeigen, nie als «keine Daten» tarnen.
- **Export:** Anker Montag (Woche) bzw. der 1. (Monat) — `lib/zeitraum.ts`; Excel lädt vorher neu, «Stand» = Ladezeit.
- **Wochenübersicht:** Zeilen nach dem Team der *Meldung*, nicht der Person (Gäste, Versetzte); inaktive Teams mit
  Stunden bleiben sichtbar.
- **Warteschlange am Handy** (`lib/db.ts`): jeder Eintrag kennt Firma und Benutzer und geht nur mit dieser Firma raus;
  nichts wird verworfen (abgelehnte Zeile/Kopf → Grund am Bildschirm, Chefmonteur entscheidet); eine Sperre
  (`exklusiv`) für Senden/Ändern/Ersetzen; Senden bei Sichtbarkeit und alle 60 s; Zeitlimits in `supabase.ts`.
  «Frühere ersetzen» nur über `tagesmeldung_entfernen` (0043, prüft und löscht in einer Transaktion) — Meldungen mit
  Freigabe, Korrektur, Fotos, Sprachnotiz oder Rapport werden nie ersetzt.
- **App-Update** (`registerType: 'prompt'`, `lib/aktualisierung.ts`): nie mitten in einer Meldung; im Hintergrund oder
  beim Seitenwechsel, spätestens nach einem halben Tag.
- **Abmelden** räumt `teamgeraet-*`, Baustellen-Zwischenspeicher und Ansicht weg und warnt bei ungesendeten Meldungen.
- **Überstunden bei zwei Meldungen am Tag:** der Normaltag zählt über alle Meldungen der Person (`lib/tagesrest.ts`).
- **Regie-Beträge** = Menge (Hundertstel) × Ansatz, nicht Minuten × Ansatz — sonst stimmt die PDF-Zeile nicht.
- **Nachtragen** höchstens 7 Tage zurück, überall dieselbe Regel (`lib/nachtrag.ts`).

## Offene Entscheidungen (nicht raten — nachfragen oder Annahme markieren)

- Transkriptions-Anbieter für 13 Sprachen (Spike mit echten Aufnahmen ausstehend)
- Mittag unbezahlt — Annahme Amir, mit Arbnor bestätigen; weitere Pausen? (Uhrzeiten stellt seit 0047 jede Firma selbst ein.)
- öV ganz weg oder nur nicht Vorgabe?
- Sieht der Bauführer alle Baustellen oder nur seine? (Rechte pro Bauführer)
- ~~Login pro Rolle vor echten Kundendaten~~ — erledigt: persönliche Konten (0033/0034), Rechte je Rolle (0041)
- SORBA hat **keinen Import** (Arbnor, 27.08.) — die Rasteransicht ist der Endzustand.
