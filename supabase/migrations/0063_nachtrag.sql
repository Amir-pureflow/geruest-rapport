-- 0063 · Nachtrag: der Kunde unterschreibt, BEVOR gearbeitet wird (T-9, 03.12.2026)
--
-- Amir: «Das mit Nachtrag soll einfach sein, wenn der Kunde was extra will. Der Kunde sagt dem Büro, was er zusätzlich
-- will. Der Bauführer macht das dann.» Ablauf: Kunde ruft an → Bauführer erfasst den Zusatzauftrag als Nachtrag
-- (ohne Preis) → der Kunde bekommt einen Link per Mail (/n/<token>), liest und unterschreibt — oder meldet «Nicht so».
-- Erst mit der Unterschrift ist der Auftrag freigegeben (Stand «bestellt»), vorher «wartet_unterschrift».
--
-- Nur mit `firma.funk_nachtrag` (0061) UND Regie. Ohne Schalter ändert sich am Zusatzauftrag nichts: es gibt keine
-- Zeile in `nachtrag`, die Sicht rechnet wie bisher.
--
-- Warum eine eigene Tabelle statt Spalten an `zusatzauftrag` (Abweichung vom Vorschlag, begründet):
--   - Der Token im Link erlaubt, im Namen des Kunden zu unterschreiben. `zusatzauftrag` liest jede Rolle der Firma
--     (0041) — Chefmonteur und Monteur dürfen den Token nie sehen. `nachtrag` liest nur das Büro; der Chefmonteur
--     bekommt den Stand über `zusatzauftrag_nachtrag()` (nur das Wort, wie `zusatzauftrag_rapport()` aus 0048).
--   - Die Offline-Warteschlange der Zusatzaufträge (db.ts) bleibt unberührt; `zusatzauftrag.status` behält seine zwei
--     Werte — der Stand des Nachtrags wird wie alles andere in `zusatzauftrag_stand` abgeleitet (0006: nie geklickt).
--
-- Was die Datenbank selbst durchsetzt:
--   - Anlegen nur über `nachtrag_anlegen()` (Büro, Schalter an) — Zusatzauftrag und Nachtrag in EINER Transaktion,
--     damit nie ein Auftrag ohne seinen Nachtrag als «bestellt» (freigegeben) dasteht.
--   - Versand, Unterschrift, Ablehnung schreiben nur die Edge Functions (Service-Role). Das Büro kann `nachtrag` nicht
--     ändern (Ausnahme Demo-Firma, wie 0060/0062). Nach der Unterschrift sind Inhalt und Unterschrift gesperrt — für
--     alle; ein unterschriebener Nachtrag lässt sich nicht löschen (Beleg, Regel #8).
--   - Datei: `nachtraege/<zusatzauftrag_id>/…` liest nur das Büro der Firma (`anhang_gehoert_firma`); hochladen darf
--     dort niemand ausser der Service-Role (und die Demo-Firma) — keine untergeschobene Unterschrift, kein falsches PDF.
--   - Posteingang des Büros: «Nachtrag unterschrieben» / «Nachtrag abgelehnt» (Auslöser, neue Art 'nachtrag').
--   - Kein Regierapport auf einen Nachtrag ohne Unterschrift (auch abgelehnt) — Auslöser auf `regierapport`, jeder Weg.
--   - Inhalt, Adresse und Token wechseln nur zusammen mit einer neuen Fassung (`versendet_am`) — der Kunde unterschreibt
--     nur, was er gesehen hat (E-8).
-- Wiederholbar.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Tabelle
-- ────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists nachtrag (
  zusatzauftrag_id   uuid primary key references zusatzauftrag(id) on delete cascade,
  firma_id           uuid not null default aktuelle_firma() references firma(id),
  -- Unerratbar, wie regierapport.link_token (0004). Neuer Token, wenn an eine andere Adresse gesendet wird.
  token              uuid not null unique default gen_random_uuid(),
  kunde_email        text,
  -- Was der Kunde liest und unterschreibt — beim Versand festgehalten (Baustelle, Tätigkeit, Text, Besteller …).
  inhalt             jsonb not null default '{}'::jsonb,
  versendet_am       timestamptz,
  versendet_von      text,
  angesehen_am       timestamptz,
  unterschrieben_am  timestamptz,
  unterschrieben_von text,
  unterschrift_pfad  text,
  pdf_pfad           text,
  abgelehnt_am       timestamptz,
  ablehnung_text     text,
  -- Ereignisse für das Büro: gesendet, abgelehnt, unterschrieben, pdf … (nur anhängen)
  verlauf            jsonb not null default '[]'::jsonb,
  erstellt_am        timestamptz not null default now()
);

comment on table nachtrag is 'Nachtrag (T-9, 0063): Kunde unterschreibt einen Zusatzauftrag vor der Arbeit. Liest nur das Büro; schreiben nur Edge Functions.';

create index if not exists nachtrag_firma_idx on nachtrag (firma_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'nachtrag_unterschrift_drei') then
    -- Zeit, Name und Bild: alle drei oder keins
    alter table nachtrag add constraint nachtrag_unterschrift_drei check (
      (unterschrieben_am is null) = (unterschrieben_von is null) and (unterschrieben_von is null) = (unterschrift_pfad is null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'nachtrag_unterschrieben_von_laenge') then
    alter table nachtrag add constraint nachtrag_unterschrieben_von_laenge
      check (unterschrieben_von is null or char_length(btrim(unterschrieben_von)) between 2 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'nachtrag_pfade_ordner') then
    alter table nachtrag add constraint nachtrag_pfade_ordner check (
      (unterschrift_pfad is null or (starts_with(unterschrift_pfad, 'nachtraege/' || zusatzauftrag_id::text || '/unterschrift-')
                                     and right(unterschrift_pfad, 4) = '.png' and position('..' in unterschrift_pfad) = 0))
      and (pdf_pfad is null or (starts_with(pdf_pfad, 'nachtraege/' || zusatzauftrag_id::text || '/nachtrag-')
                                and right(pdf_pfad, 4) = '.pdf' and position('..' in pdf_pfad) = 0)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'nachtrag_entweder_oder') then
    -- Unterschrieben und abgelehnt zugleich gibt es nicht
    alter table nachtrag add constraint nachtrag_entweder_oder check (unterschrieben_am is null or abgelehnt_am is null);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'nachtrag_ablehnung_laenge') then
    alter table nachtrag add constraint nachtrag_ablehnung_laenge
      check ((abgelehnt_am is null) = (ablehnung_text is null) and (ablehnung_text is null or char_length(ablehnung_text) between 1 and 2000));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'nachtrag_mail_form') then
    alter table nachtrag add constraint nachtrag_mail_form
      check (kunde_email is null or kunde_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
  end if;
end $$;

-- Firma der Zeile = Firma des Zusatzauftrags (wie alle Verweise seit 0041)
drop trigger if exists nachtrag_firma_bezuege on nachtrag;
create trigger nachtrag_firma_bezuege before insert or update on nachtrag
  for each row execute function firma_bezuege_pruefen('zusatzauftrag_id:zusatzauftrag');

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Rechte: lesen nur das Büro der Firma; schreiben nur die Demo-Firma direkt (sonst Funktionen/Edge Functions)
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table nachtrag enable row level security;
revoke all on nachtrag from anon;
grant select, insert, update, delete on nachtrag to authenticated;

drop policy if exists nachtrag_lesen on nachtrag;
create policy nachtrag_lesen on nachtrag for select to authenticated
  using (firma_id = aktuelle_firma() and ist_buero());

drop policy if exists nachtrag_demo_neu on nachtrag;
create policy nachtrag_demo_neu on nachtrag for insert to authenticated
  with check (firma_id = aktuelle_firma() and ist_buero() and ist_demo_firma());
drop policy if exists nachtrag_demo_aendern on nachtrag;
create policy nachtrag_demo_aendern on nachtrag for update to authenticated
  using (firma_id = aktuelle_firma() and ist_buero() and ist_demo_firma())
  with check (firma_id = aktuelle_firma() and ist_buero() and ist_demo_firma());
drop policy if exists nachtrag_demo_loeschen on nachtrag;
create policy nachtrag_demo_loeschen on nachtrag for delete to authenticated
  using (firma_id = aktuelle_firma() and ist_buero() and ist_demo_firma());

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Schutz: Unterschrift nur vom Kundenlink, danach gesperrt; unterschrieben = nicht löschbar
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function nachtrag_schutz()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  zeile nachtrag := case when tg_op = 'DELETE' then old else new end;
  demo boolean := coalesce((select ist_demo from firma where id = zeile.firma_id), false);
  -- Trigger ohne security definer: current_user ist die Rolle der Sitzung (PostgREST: authenticated / service_role)
  server boolean := current_user in ('service_role', 'postgres', 'supabase_admin');
begin
  if demo then
    return zeile;   -- Vorführfirma: «Demo laden» legt Nachträge in allen Ständen direkt an, «Alles leeren» löscht sie
  end if;
  if tg_op = 'DELETE' then
    if old.unterschrieben_am is not null then
      raise exception 'Der Nachtrag ist unterschrieben — er bleibt als Beleg' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.unterschrieben_am is not null or new.unterschrift_pfad is not null or new.abgelehnt_am is not null then
      raise exception 'Unterschrift und Ablehnung setzt nur der Kundenlink' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE
  if old.unterschrieben_am is not null then
    -- Nach der Unterschrift ändern sich nur noch PDF-Pfad, Verlauf und «angesehen»
    if (to_jsonb(new) - array['pdf_pfad', 'verlauf', 'angesehen_am']) is distinct from (to_jsonb(old) - array['pdf_pfad', 'verlauf', 'angesehen_am']) then
      raise exception 'Der Nachtrag ist unterschrieben — Inhalt und Unterschrift sind gesperrt' using errcode = 'P0001';
    end if;
    if new.pdf_pfad is distinct from old.pdf_pfad and not server then
      raise exception 'Das PDF des Nachtrags setzt nur der Kundenlink' using errcode = '42501';
    end if;
    return new;
  end if;
  if not server and (
       new.unterschrieben_am is distinct from old.unterschrieben_am or new.unterschrieben_von is distinct from old.unterschrieben_von
    or new.unterschrift_pfad is distinct from old.unterschrift_pfad or new.abgelehnt_am is distinct from old.abgelehnt_am
    or new.ablehnung_text is distinct from old.ablehnung_text or new.pdf_pfad is distinct from old.pdf_pfad) then
    raise exception 'Unterschrift und Ablehnung setzt nur der Kundenlink' using errcode = '42501';
  end if;
  -- Was der Kunde liest (Inhalt), wohin der Link geht (Adresse, Token) und die Fassung, gegen die seine Unterschrift
  -- geprüft wird (versendet_am), wechseln nur ZUSAMMEN — sonst könnte er einen Text unterschreiben, den er nie gesehen
  -- hat (Einwand E-8 der Prüfung T-9). Gilt auch für die Service-Role.
  if (new.inhalt is distinct from old.inhalt or new.kunde_email is distinct from old.kunde_email or new.token is distinct from old.token)
     and new.versendet_am is not distinct from old.versendet_am then
    raise exception 'Inhalt, Adresse und Link ändern sich nur mit einem neuen Versand (neue Fassung)' using errcode = 'P0001';
  end if;
  if new.unterschrieben_am is not null and new.versendet_am is null then
    raise exception 'Unterschreiben geht erst nach dem Versand' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists nachtrag_schutz on nachtrag;
create trigger nachtrag_schutz before insert or update or delete on nachtrag
  for each row execute function nachtrag_schutz();

-- Was der Kunde unterschrieben hat, bleibt auch am Zusatzauftrag stehen (Baustelle, Tätigkeit, Text, Besteller, Kanal).
-- Der Tag (geplant_fuer), «erledigt» und «wieder öffnen» bleiben änderbar.
create or replace function zusatzauftrag_nachtrag_sperre()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.baustelle_id, new.taetigkeit, new.notiz, new.besteller_name, new.besteller_rolle, new.kanal)
     is not distinct from (old.baustelle_id, old.taetigkeit, old.notiz, old.besteller_name, old.besteller_rolle, old.kanal) then
    return new;
  end if;
  if exists (select 1 from nachtrag n join firma f on f.id = n.firma_id
              where n.zusatzauftrag_id = old.id and n.unterschrieben_am is not null and not f.ist_demo) then
    raise exception 'Der Nachtrag ist unterschrieben — der Auftrag lässt sich nicht mehr ändern' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists zusatzauftrag_nachtrag_sperre on zusatzauftrag;
create trigger zusatzauftrag_nachtrag_sperre before update on zusatzauftrag
  for each row execute function zusatzauftrag_nachtrag_sperre();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 4. Anlegen: Zusatzauftrag + Nachtrag in einer Transaktion (Büro, Schalter an)
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Wiederholbar über client_uuid (zweiter Tipp oder zweiter Versuch nach Netzfehler → derselbe Auftrag).
create or replace function nachtrag_anlegen(
  p_client_uuid uuid, p_baustelle uuid, p_besteller text, p_besteller_rolle text, p_kanal text,
  p_taetigkeit text, p_geplant date, p_text text, p_email text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  f uuid := aktuelle_firma();
  id_neu uuid;
  text_sauber text := nullif(btrim(coalesce(p_text, '')), '');
  mail text := lower(btrim(coalesce(p_email, '')));
begin
  if f is null or not ist_buero() then
    raise exception 'Nachträge erfasst das Büro' using errcode = '42501';
  end if;
  if not exists (select 1 from firma where id = f and modus_erfassung = 'regie' and funk_nachtrag) then
    raise exception 'Nachtrag ist für diese Firma nicht eingeschaltet' using errcode = '42501';
  end if;
  if p_client_uuid is null then
    raise exception 'client_uuid fehlt' using errcode = '22023';
  end if;
  select z.id into id_neu from zusatzauftrag z where z.client_uuid = p_client_uuid and z.firma_id = f;
  if id_neu is not null then
    if not exists (select 1 from nachtrag where zusatzauftrag_id = id_neu) then
      raise exception 'Diesen Auftrag gibt es schon ohne Nachtrag' using errcode = 'P0001';
    end if;
    return id_neu;
  end if;
  if text_sauber is null or char_length(text_sauber) > 1000 then
    raise exception 'Bitte kurz beschreiben, was gemacht wird (höchstens 1000 Zeichen)' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_besteller, '')), '') is null then
    raise exception 'Wer hat die Arbeit verlangt? Name eintragen.' using errcode = '22023';
  end if;
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Bitte eine gültige E-Mail-Adresse des Kunden eintragen' using errcode = '22023';
  end if;
  -- Baustelle der eigenen Firma (der Auslöser firma_bezuege_pruefen prüft dasselbe noch einmal)
  if not exists (select 1 from baustelle b where b.id = p_baustelle and b.firma_id = f) then
    raise exception 'Baustelle nicht gefunden' using errcode = '42501';
  end if;
  insert into zusatzauftrag (client_uuid, baustelle_id, besteller_name, besteller_rolle, kanal, taetigkeit, geplant_fuer, notiz, status, firma_id)
  values (p_client_uuid, p_baustelle, btrim(p_besteller), nullif(btrim(coalesce(p_besteller_rolle, '')), ''), p_kanal, p_taetigkeit, p_geplant, text_sauber, 'offen', f)
  returning id into id_neu;
  insert into nachtrag (zusatzauftrag_id, firma_id, kunde_email) values (id_neu, f, mail);
  return id_neu;
end;
$$;

revoke all on function nachtrag_anlegen(uuid, uuid, text, text, text, text, date, text, text) from public, anon;
grant execute on function nachtrag_anlegen(uuid, uuid, text, text, text, text, date, text, text) to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 5. Stand des Nachtrags zu einem Auftrag — nur das Wort, nur eigene Firma (für jede Rolle, wie 0048)
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- null = kein Nachtrag · 'entwurf' = angelegt, noch nicht gesendet · 'wartet' · 'unterschrieben' · 'abgelehnt'
create or replace function zusatzauftrag_nachtrag(p_zusatzauftrag uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
           when n.unterschrieben_am is not null then 'unterschrieben'
           when n.abgelehnt_am is not null then 'abgelehnt'
           when n.versendet_am is not null then 'wartet'
           else 'entwurf'
         end
    from nachtrag n
   where n.zusatzauftrag_id = p_zusatzauftrag
     and n.firma_id = aktuelle_firma();
$$;

revoke all on function zusatzauftrag_nachtrag(uuid) from public, anon;
grant execute on function zusatzauftrag_nachtrag(uuid) to authenticated, service_role;

-- Wie 0048, dazu der Nachtrag: ohne Unterschrift «wartet_unterschrift», abgelehnt «abgelehnt» — beides ist NICHT
-- «bestellt» und erscheint darum weder beim Team (StartChef) noch als offener Auftrag für einen Rapport (RegieVorschau).
-- Ein Rapport oder «erledigt ohne Regie» gehen vor. Neue Spalte `nachtrag_stand` am Schluss (Sicht bleibt verträglich).
create or replace view zusatzauftrag_stand with (security_invoker = true) as
 SELECT z.id,
    z.client_uuid,
    z.baustelle_id,
    z.besteller_name,
    z.besteller_rolle,
    z.bestellt_am,
    z.kanal,
    z.taetigkeit,
    z.geplant_fuer,
    z.notiz,
    z.status,
    z.erledigt_grund,
    z.erledigt_am,
    z.erledigt_von,
    b.konto_nr,
    b.bezeichnung AS baustelle_bezeichnung,
        CASE
            WHEN z.status = 'erledigt_ohne_regie'::text THEN 'erledigt_ohne_regie'::text
            WHEN r.status = 'bestaetigt'::text THEN 'bestaetigt'::text
            WHEN r.status = ANY (ARRAY['versendet'::text, 'rueckfrage'::text, 'frist_abgelaufen'::text]) THEN 'beim_kunden'::text
            WHEN r.id IS NOT NULL THEN 'im_regierapport'::text
            WHEN n.stand = ANY (ARRAY['entwurf'::text, 'wartet'::text]) THEN 'wartet_unterschrift'::text
            WHEN n.stand = 'abgelehnt'::text THEN 'abgelehnt'::text
            WHEN m.id IS NOT NULL THEN 'gemeldet'::text
            ELSE 'bestellt'::text
        END AS stand,
    m.datum AS gemeldet_am,
    m.team_bezeichnung AS gemeldet_von_team,
    r.id AS regierapport_id,
    r.nummer AS regierapport_nummer,
    r.status AS regierapport_status,
    z.status = 'offen'::text AND r.id IS NULL AND m.id IS NULL AND z.geplant_fuer IS NOT NULL AND z.geplant_fuer < (now() AT TIME ZONE 'Europe/Zurich'::text)::date
      AND COALESCE(n.stand, 'unterschrieben'::text) = 'unterschrieben'::text AS ohne_meldung,
    b.kunde_id,
    k.name AS kunde_name,
    k.email AS kunde_email,
    k.ansprechperson AS kunde_ansprechperson,
    COALESCE(k.anzeige_noetig, true) AS anzeige_noetig,
    z.angezeigt_am,
    z.angezeigt_an,
    n.stand AS nachtrag_stand
   FROM zusatzauftrag z
     JOIN baustelle b ON b.id = z.baustelle_id
     LEFT JOIN kunde k ON k.id = b.kunde_id
     LEFT JOIN LATERAL zusatzauftrag_rapport(z.id) r ON true
     LEFT JOIN LATERAL ( SELECT zusatzauftrag_nachtrag(z.id) AS stand) n ON true
     LEFT JOIN LATERAL ( SELECT t.id,
            t.datum,
            tm.bezeichnung AS team_bezeichnung
           FROM tagesmeldung t
             LEFT JOIN team tm ON tm.id = t.team_id
          WHERE t.baustelle_id = z.baustelle_id AND t.datum >= (z.bestellt_am AT TIME ZONE 'Europe/Zurich'::text)::date AND (t.normalfall = false AND (t.abweichung_typ = ANY (ARRAY['zusaetzlich'::text, 'kaputt'::text])) OR (EXISTS ( SELECT 1
                   FROM zeiteintrag ze
                  WHERE ze.tagesmeldung_id = t.id AND ze.ueber_min > 0)))
          ORDER BY t.datum
         LIMIT 1) m ON true;

grant select on zusatzauftrag_stand to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 6. Dateien: nachtraege/<zusatzauftrag_id>/… — lesen Büro, hochladen nur Service-Role (und Demo)
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Wie 0042, dazu der Ordner 'nachtraege'. Die übrigen Zweige unverändert.
create or replace function anhang_gehoert_firma(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, storage
as $$
  select case (storage.foldername(p_name))[1]
    when 'audio' then exists (
      select 1 from tagesmeldung m
       where m.firma_id = aktuelle_firma()
         and m.client_uuid::text = regexp_replace(storage.filename(p_name), '\.[^.]+$', '')
    )
    when 'fotos' then case
      when (storage.foldername(p_name))[2] = 'rapport' then ist_buero() and exists (
        select 1 from regierapport r
         where r.firma_id = aktuelle_firma()
           and r.id::text = (storage.foldername(p_name))[3]
      )
      else exists (
        select 1 from tagesmeldung m
         where m.firma_id = aktuelle_firma()
           and m.client_uuid::text = (storage.foldername(p_name))[2]
      )
    end
    -- rapporte/<id>.pdf (erzeugtes PDF) oder rapporte/<id>/<datei> (eigenes Dokument)
    when 'rapporte' then ist_buero() and exists (
      select 1 from regierapport r
       where r.firma_id = aktuelle_firma()
         and r.id::text = coalesce((storage.foldername(p_name))[2], regexp_replace(storage.filename(p_name), '\.[^.]+$', ''))
    )
    -- nachtraege/<zusatzauftrag_id>/unterschrift-….png bzw. nachtrag-….pdf (0063) — nur das Büro. Bezug ist der
    -- Zusatzauftrag (nicht die Zeile in `nachtrag`), damit «Demo laden» die Unterschrift vor dem Nachtrag hochladen kann.
    when 'nachtraege' then ist_buero() and exists (
      select 1 from zusatzauftrag z
       where z.firma_id = aktuelle_firma()
         and z.id::text = (storage.foldername(p_name))[2]
    )
    else false
  end;
$$;

-- Zusätzliche, einschränkende Regel (unabhängig von anhaenge_firma_schreiben aus 0062): in 'nachtraege' lädt nur die
-- Edge Function hoch (Service-Role, nicht betroffen) — das Büro kann weder Unterschrift noch PDF unterschieben.
drop policy if exists anhaenge_nachtraege_nur_server on storage.objects;
create policy anhaenge_nachtraege_nur_server on storage.objects as restrictive
  for insert to authenticated
  with check (
    bucket_id <> 'anhaenge'
    or (storage.foldername(name))[1] is distinct from 'nachtraege'
    or ist_demo_firma()
  );

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 7. Posteingang des Büros: «Nachtrag unterschrieben» / «Nachtrag abgelehnt»
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table posteingang drop constraint if exists posteingang_art_check;
alter table posteingang add constraint posteingang_art_check
  check (art in ('plan', 'korrektur', 'rueckfrage', 'bestaetigt', 'frist', 'abweichung', 'fehlt', 'nachtrag'));

create or replace function posteingang_nachtrag()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  z record;
  kopf jsonb;
begin
  begin
    select za.baustelle_id, za.taetigkeit into z from zusatzauftrag za where za.id = new.zusatzauftrag_id;
    kopf := jsonb_strip_nulls(jsonb_build_object('baustelle', posteingang_baustelle(z.baustelle_id), 'taetigkeit', z.taetigkeit));
    if new.unterschrieben_am is not null and old.unterschrieben_am is null then
      -- Eine frühere Ablehnung ist damit erledigt
      update posteingang set erledigt_am = now() where bezug_id = new.zusatzauftrag_id and art = 'nachtrag' and erledigt_am is null;
      insert into posteingang (firma_id, an, art, bezug_id, buendel, inhalt)
      values (new.firma_id, 'buero', 'nachtrag', new.zusatzauftrag_id, 'nachtrag-unterschrieben:' || new.zusatzauftrag_id,
              kopf || jsonb_build_object('ergebnis', 'unterschrieben', 'von', new.unterschrieben_von))
      on conflict do nothing;
    elsif new.abgelehnt_am is not null and old.abgelehnt_am is null then
      insert into posteingang (firma_id, an, art, bezug_id, buendel, inhalt)
      values (new.firma_id, 'buero', 'nachtrag', new.zusatzauftrag_id, 'nachtrag-abgelehnt:' || new.zusatzauftrag_id || ':' || extract(epoch from new.abgelehnt_am)::bigint,
              kopf || jsonb_build_object('ergebnis', 'abgelehnt', 'text', left(new.ablehnung_text, 500)))
      on conflict do nothing;
    elsif new.versendet_am is distinct from old.versendet_am and new.versendet_am is not null then
      -- Neu gesendet: die Ablehnung ist beantwortet
      update posteingang set erledigt_am = now() where bezug_id = new.zusatzauftrag_id and art = 'nachtrag' and erledigt_am is null;
    end if;
  exception when others then
    raise warning 'Posteingang (nachtrag): %', sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists nachtrag_posteingang on nachtrag;
create trigger nachtrag_posteingang after update on nachtrag
  for each row execute function posteingang_nachtrag();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 8. Kein Rapport auf einen Nachtrag ohne Unterschrift
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Gilt für jeden Weg: regierapport_anlegen, direkte Inserts und das Umhängen (update of zusatzauftrag_id).
-- Aufträge ohne Nachtrag sind nicht betroffen. Keine Demo-Ausnahme nötig: die Demo hängt keine Rapporte an Nachträge.
create or replace function regierapport_nachtrag_pruefen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.zusatzauftrag_id is null
     or (tg_op = 'UPDATE' and new.zusatzauftrag_id is not distinct from old.zusatzauftrag_id) then
    return new;
  end if;
  if exists (select 1 from nachtrag n where n.zusatzauftrag_id = new.zusatzauftrag_id and n.unterschrieben_am is null) then
    raise exception 'Der Nachtrag ist noch nicht vom Kunden unterschrieben — erst danach gibt es einen Rapport dazu'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function regierapport_nachtrag_pruefen() from public, anon;

drop trigger if exists regierapport_nachtrag_pruefen on regierapport;
create trigger regierapport_nachtrag_pruefen before insert or update of zusatzauftrag_id on regierapport
  for each row execute function regierapport_nachtrag_pruefen();

-- Live-Aktualisierung der Büroseiten (wie 0055), wenn die Publikation existiert
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nachtrag') then
    execute 'alter publication supabase_realtime add table nachtrag';
  end if;
end $$;

notify pgrst, 'reload schema';
