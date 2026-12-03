-- 0062 · Unterschrift des Kunden im Bestätigungslink (T-8, 03.12.2026)
--
-- Der Geschäftsführer einer neuen Gerüstbaufirma will eine echte Unterschrift im Regierapport, nicht nur einen Klick.
-- Hat die Firma des Rapports den Schalter `funk_unterschrift` (0061) UND Regie, verlangt die Edge Function
-- `bestaetigung` beim Bestätigen eine Unterschrift (PNG) und den Namen in Druckschrift. Ohne Schalter bleibt alles,
-- wie es war.
--
--   unterschrieben_von   Name in Druckschrift, wie die Bauleitung ihn eingetippt hat (2–80 Zeichen)
--   unterschrift_pfad    rapporte/<rapport_id>/unterschrift-<…>.png im Eimer «anhaenge»
--   Zeitpunkt            = bestaetigt_am (beide werden in derselben Änderung gesetzt)
--   versendet_von        Name des Sachbearbeiters, der den Rapport versendet hat (setzt `regierapport-senden` aus der
--                        Sitzung). Nach der Unterschrift erzeugt `bestaetigung` das PDF neu — ohne angemeldeten
--                        Aufrufer steht dort dieser Name als «Sachbearbeiter» (alte Rapporte ohne Wert: wie bisher).
--   Das unterschriebene PDF liegt als rapporte/<id>/bestaetigt-<…>.pdf neben dem versandten (nie überschreiben);
--   spätere Fassungen eines versandten, noch nicht bestätigten Rapports als rapporte/<id>/fassung-<…>.pdf.
--
-- Beleg-Schutz (Auslöser `regierapport_beleg_schutz`, Einwände E-5/E-6): `versendet_von` und `versendet_am` setzt nur
-- der Server (Service-Role, nie leeren, nie ändern); `pdf_pfad` nach dem Versand (versendet_am gesetzt) nur der Server — das Büro könnte sonst den
-- Verweis auf das versandte bzw. unterschriebene PDF auf eine eigene Datei biegen. Vor dem Versand wie bisher.
--
-- Regeln, die die Datenbank selbst durchsetzt (Auslöser `regierapport_unterschrift_schutz`):
--   - Nur der Kundenlink (Service-Role) setzt die Unterschrift, und nur zusammen mit der Bestätigung. Das Büro kann
--     sie weder setzen noch fälschen (Fehlercode 42501).
--   - Nach der Bestätigung sind Name und Bild gesperrt — für alle, wie Betrag und Stand (0056).
--   - Ausnahme Demo-Firma (`firma.ist_demo`, wie 0060): «Demo laden» legt bestätigte Rapporte samt
--     Beispiel-Unterschrift direkt an.
--   - Datei: Das Büro darf in `rapporte/<id>/` weiter eigene Dokumente hochladen (0042), aber keine Datei, die mit
--     «unterschrift» beginnt — sonst liesse sich eine Unterschrift unterschieben. Ausser in der Demo-Firma.
--     Gelesen wird sie wie die anderen Rapport-Dateien nur vom Büro (`anhang_gehoert_firma`, 0042). Gelöscht wird
--     nie (Regel #8).
-- Wiederholbar.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Spalten
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table regierapport add column if not exists unterschrieben_von text;
alter table regierapport add column if not exists unterschrift_pfad  text;
alter table regierapport add column if not exists versendet_von      text;

comment on column regierapport.unterschrieben_von is 'Name in Druckschrift der Person, die im Kundenlink unterschrieben hat (0062). Zeit = bestaetigt_am.';
comment on column regierapport.unterschrift_pfad  is 'Unterschrift als PNG im Eimer anhaenge: rapporte/<id>/unterschrift-….png (0062). Setzt nur der Kundenlink.';
comment on column regierapport.versendet_von      is 'Name des Sachbearbeiters beim Versand (regierapport-senden, 0062) — Sachbearbeiter im unterschriebenen PDF.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'regierapport_unterschrift_paar') then
    -- Beides oder nichts: eine Unterschrift ohne Namen (oder umgekehrt) gibt es nicht
    alter table regierapport add constraint regierapport_unterschrift_paar
      check ((unterschrieben_von is null) = (unterschrift_pfad is null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'regierapport_unterschrieben_von_laenge') then
    alter table regierapport add constraint regierapport_unterschrieben_von_laenge
      check (unterschrieben_von is null or char_length(btrim(unterschrieben_von)) between 2 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'regierapport_unterschrift_pfad_ordner') then
    -- Nur im Ordner dieses Rapports, nur PNG, kein «..»
    alter table regierapport add constraint regierapport_unterschrift_pfad_ordner
      check (unterschrift_pfad is null or (
        starts_with(unterschrift_pfad, 'rapporte/' || id::text || '/unterschrift')
        and right(unterschrift_pfad, 4) = '.png'
        and position('..' in unterschrift_pfad) = 0
      ));
  end if;
end $$;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Wer die Unterschrift setzen darf, und wann sie gesperrt ist
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function regierapport_unterschrift_schutz()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  demo boolean := coalesce((select ist_demo from firma where id = new.firma_id), false);
begin
  if demo then
    return new;   -- Vorführfirma: «Demo laden» legt bestätigte Rapporte mit Beispiel-Unterschrift an (wie 0060)
  end if;
  if tg_op = 'INSERT' then
    if new.unterschrieben_von is not null or new.unterschrift_pfad is not null then
      raise exception 'Die Unterschrift setzt nur der Kundenlink beim Bestätigen' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.unterschrieben_von is not distinct from old.unterschrieben_von
     and new.unterschrift_pfad is not distinct from old.unterschrift_pfad then
    return new;
  end if;
  if old.status = 'bestaetigt' then
    raise exception 'Regierapport ist bestätigt — die Unterschrift ist gesperrt' using errcode = 'P0001';
  end if;
  -- Trigger ohne security definer: current_user ist die Rolle der Sitzung (PostgREST: authenticated / service_role)
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'Die Unterschrift setzt nur der Kundenlink beim Bestätigen' using errcode = '42501';
  end if;
  if new.status is distinct from 'bestaetigt' then
    raise exception 'Die Unterschrift gibt es nur zusammen mit der Bestätigung' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists regierapport_unterschrift_schutz on regierapport;
create trigger regierapport_unterschrift_schutz before insert or update on regierapport
  for each row execute function regierapport_unterschrift_schutz();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2b. Beleg-Schutz: wer versendet hat und welches PDF gilt (E-5)
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function regierapport_beleg_schutz()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  demo boolean := coalesce((select ist_demo from firma where id = new.firma_id), false);
begin
  -- Server (Edge Functions mit Service-Role) und Datenbank-Verwaltung dürfen; Vorführfirma wie 0060
  if demo or current_user in ('service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.versendet_von is not null then
      raise exception 'Wer versendet hat, trägt nur der Versand ein' using errcode = '42501';
    end if;
    if new.versendet_am is not null then
      raise exception 'Den Versand trägt nur der Versand ein' using errcode = '42501';
    end if;
    if new.pdf_pfad is not null and new.versendet_am is not null then
      raise exception 'Das PDF eines versendeten Rapports setzt nur der Server' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.versendet_von is distinct from old.versendet_von then
    raise exception 'Wer versendet hat, trägt nur der Versand ein' using errcode = '42501';
  end if;
  -- E-6: versendet_am setzt nur der Versand (regierapport-senden). Leeren hiesse: Beleg überschreibbar, pdf_pfad offen,
  -- Linkablauf verschoben. Die App selbst schreibt versendet_am nirgends (ausser «Demo laden», oben ausgenommen).
  if new.versendet_am is distinct from old.versendet_am then
    raise exception 'Den Versand trägt nur der Versand ein' using errcode = '42501';
  end if;
  if new.pdf_pfad is distinct from old.pdf_pfad and (old.versendet_am is not null or old.status <> 'entwurf') then
    raise exception 'Das PDF eines versendeten Rapports setzt nur der Server' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists regierapport_beleg_schutz on regierapport;
create trigger regierapport_beleg_schutz before insert or update on regierapport
  for each row execute function regierapport_beleg_schutz();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Datei: keine untergeschobene Unterschrift
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Wie 0020, dazu: in rapporte/… keine Datei, die mit «unterschrift», «bestaetigt-» (unterschriebenes PDF) oder
-- «fassung-» (spätere Fassung nach dem Versand) beginnt
-- (ausser Demo-Firma). Die Edge Function
-- schreibt mit der Service-Role und ist davon nicht betroffen. Überschreiben und Löschen bleiben gesperrt (0020).
drop policy if exists anhaenge_firma_schreiben on storage.objects;
create policy anhaenge_firma_schreiben on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'anhaenge'
    and anhang_gehoert_firma(name)
    and (
      not ((storage.foldername(name))[1] = 'rapporte'
           and (lower(storage.filename(name)) like 'unterschrift%'
                or lower(storage.filename(name)) like 'bestaetigt-%'
                or lower(storage.filename(name)) like 'fassung-%'))
      or ist_demo_firma()
    )
  );

notify pgrst, 'reload schema';
