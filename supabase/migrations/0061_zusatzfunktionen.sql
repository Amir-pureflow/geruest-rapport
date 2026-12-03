-- 0061 · Zusatzfunktionen je Firma: sechs Schalter, die nur PureFlow umlegt (03.12.2026)
--
-- Für eine neue Gerüstbaufirma kommt eine Ausbaustufe: Unterschrift des Kunden bei Regie, Nachtrag mit Unterschrift
-- vor der Arbeit, Materialliste und Lager, Serien in der Planung, Baustellen-Chat und Unterlagen, Live-Standort.
-- Wie Regie (Entscheid «Weg B», 02.10.2026) gibt es dafür keinen zweiten Zweig, sondern Schalter in der Zeile der
-- Firma. Diese Migration legt NUR die Schalter an — die Funktionen selbst kommen einzeln danach.
--
--   funk_unterschrift  Unterschrift des Kunden bei Regie            (wirkt nur zusammen mit modus_erfassung = 'regie')
--   funk_nachtrag      Nachtrag mit Unterschrift vor der Arbeit     (wirkt nur zusammen mit modus_erfassung = 'regie')
--   funk_material      Materialliste und Lager (Rolle Lagerist)
--   funk_serien        Serien in der Planung
--   funk_chat          Baustellen-Chat und Unterlagen
--   funk_standort      Live-Standort
--
-- Standard überall aus: die Gerüst GmbH (Wochenblatt) sieht keinen Unterschied.
--
-- Wer darf umschalten: Was eine Firma bekommt, ist Teil des Vertrags — darum stellt es bei echten Firmen nur PureFlow
-- per SQL ein, nie das Büro in der App (wie modus_erfassung/modus_sekretariat, «Modus nicht wählbar bei Kunden»,
-- 12.10.2026). Dort sperrte bisher nur die Oberfläche; hier sperrt die Datenbank: `firma_schutz` (0041) wird um die
-- sechs Spalten erweitert. Ausnahme ist die Demo-Firma (`firma.ist_demo`), dort schaltet das Büro für Vorführungen
-- selbst um. Chefmonteur und Monteur ändern `firma` ohnehin nie (Regel `firma_rolle_aendern`, 0041), fremde Firmen
-- sehen die Zeile nicht einmal.
--
-- Die Demo-Firma (We-Plan) bekommt alles ausser dem Live-Standort eingeschaltet — aber nur, solange dort noch alle
-- Schalter aus sind (also beim ersten Lauf). Ein zweiter Lauf lässt umgestellte Demo-Schalter, wie sie sind.
-- Wiederholbar.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Die Schalter
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table firma add column if not exists funk_unterschrift boolean not null default false;
alter table firma add column if not exists funk_nachtrag     boolean not null default false;
alter table firma add column if not exists funk_material     boolean not null default false;
alter table firma add column if not exists funk_serien       boolean not null default false;
alter table firma add column if not exists funk_chat         boolean not null default false;
alter table firma add column if not exists funk_standort     boolean not null default false;

comment on column firma.funk_unterschrift is 'Zusatzfunktion: Unterschrift des Kunden bei Regie (nur mit modus_erfassung = regie). Setzt nur PureFlow, ausser in der Demo-Firma (0061).';
comment on column firma.funk_nachtrag     is 'Zusatzfunktion: Nachtrag mit Unterschrift vor der Arbeit (nur mit modus_erfassung = regie). Setzt nur PureFlow, ausser in der Demo-Firma (0061).';
comment on column firma.funk_material     is 'Zusatzfunktion: Materialliste und Lager (Rolle Lagerist). Setzt nur PureFlow, ausser in der Demo-Firma (0061).';
comment on column firma.funk_serien       is 'Zusatzfunktion: Serien in der Planung. Setzt nur PureFlow, ausser in der Demo-Firma (0061).';
comment on column firma.funk_chat         is 'Zusatzfunktion: Baustellen-Chat und Unterlagen. Setzt nur PureFlow, ausser in der Demo-Firma (0061).';
comment on column firma.funk_standort     is 'Zusatzfunktion: Live-Standort. Setzt nur PureFlow, ausser in der Demo-Firma (0061).';

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Schutz: Fassung aus 0041 unverändert übernommen, dazu die Zusatzfunktionen
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function firma_schutz()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.id is distinct from old.id
    or new.name is distinct from old.name
    or new.mail_domain is distinct from old.mail_domain
    or new.aktiv is distinct from old.aktiv
    or new.ist_demo is distinct from old.ist_demo
  ) then
    raise exception 'Name, Mail-Domain und Status der Firma ändert nur PureFlow.' using errcode = '42501';
  end if;
  -- Zusatzfunktionen (0061): bei echten Firmen nur PureFlow, in der Demo-Firma auch das Büro.
  -- old.ist_demo, weil ist_demo selbst oben schon gesperrt ist.
  if current_user in ('authenticated', 'anon') and not old.ist_demo and (
       new.funk_unterschrift is distinct from old.funk_unterschrift
    or new.funk_nachtrag     is distinct from old.funk_nachtrag
    or new.funk_material     is distinct from old.funk_material
    or new.funk_serien       is distinct from old.funk_serien
    or new.funk_chat         is distinct from old.funk_chat
    or new.funk_standort     is distinct from old.funk_standort
  ) then
    raise exception 'Zusatzfunktionen stellt nur PureFlow ein.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists firma_schutz on firma;
create trigger firma_schutz before update on firma for each row execute function firma_schutz();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Demo-Firma: alles ausser Live-Standort eingeschaltet (nur, solange dort noch alles aus ist)
-- ────────────────────────────────────────────────────────────────────────────────────────────
update firma
   set funk_unterschrift = true, funk_nachtrag = true, funk_material = true, funk_serien = true, funk_chat = true,
       funk_standort = false
 where ist_demo
   and not (funk_unterschrift or funk_nachtrag or funk_material or funk_serien or funk_chat or funk_standort);

notify pgrst, 'reload schema';
