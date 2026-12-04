-- 0069 · Zusatzauftrag über mehrere Tage: «von – bis» (T-25, 04.12.2026)
--
-- Amir: «und was wenn es mehrere Tage sind?» — bisher hatte ein Zusatzauftrag genau einen Tag (`geplant_fuer`).
-- Neu: `geplant_bis` (date, null = ein Tag wie bisher). Erlaubt nur mit einem ersten Tag und nicht vor ihm.
--
--   - Rechte: unverändert die Regeln der Tabelle `zusatzauftrag` (0041 ff.) — die Spalte gehört zur Zeile.
--   - `zusatzauftrag_nachtrag_sperre` (0063) zählt den Tag nicht zum Unterschriebenen: auch `geplant_bis` bleibt nach
--     der Unterschrift planbar (die Funktion vergleicht nur Baustelle, Tätigkeit, Text, Besteller, Kanal).
--   - `nachtrag_anlegen` nimmt den letzten Tag als freiwilligen Parameter `p_geplant_bis` (Standard null). Eine App
--     ohne den Parameter ruft die Funktion wie bisher auf.
--   - Sicht `zusatzauftrag_stand` (jüngste Fassung 0063): Spalte `geplant_bis` am Schluss (Sicht bleibt verträglich);
--     «ohne Meldung» erst, wenn der LETZTE geplante Tag vorbei ist.
-- Wiederholbar.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Spalte + Prüfregel
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table zusatzauftrag add column if not exists geplant_bis date;

alter table zusatzauftrag drop constraint if exists zusatzauftrag_geplant_bis_check;
-- Ausdrücklich «is not null» (0050: «null in (…)» liess halbe Angaben durch)
alter table zusatzauftrag add constraint zusatzauftrag_geplant_bis_check
  check (geplant_bis is null or (geplant_fuer is not null and geplant_bis >= geplant_fuer));

comment on column zusatzauftrag.geplant_bis is 'Letzter geplanter Tag (T-25, 0069). null = nur geplant_fuer (ein Tag).';

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Nachtrag anlegen mit «bis» (wie 0063, dazu p_geplant_bis)
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Die alte Fassung (9 Parameter) weg, sonst wären beide Aufrufe mehrdeutig. Die neue hat den 10. Parameter mit Standard
-- → eine App, die ihn nicht kennt, ruft sie unverändert auf.
drop function if exists nachtrag_anlegen(uuid, uuid, text, text, text, text, date, text, text);

create or replace function nachtrag_anlegen(
  p_client_uuid uuid, p_baustelle uuid, p_besteller text, p_besteller_rolle text, p_kanal text,
  p_taetigkeit text, p_geplant date, p_text text, p_email text, p_geplant_bis date default null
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
  -- Gleicher Tag = ein Tag (null), damit «ein Tag» nur eine Schreibweise hat
  bis date := case when p_geplant_bis is not null and p_geplant_bis = p_geplant then null else p_geplant_bis end;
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
  if bis is not null and (p_geplant is null or bis < p_geplant) then
    raise exception 'Der letzte Tag darf nicht vor dem ersten liegen' using errcode = '22023';
  end if;
  -- Baustelle der eigenen Firma (der Auslöser firma_bezuege_pruefen prüft dasselbe noch einmal)
  if not exists (select 1 from baustelle b where b.id = p_baustelle and b.firma_id = f) then
    raise exception 'Baustelle nicht gefunden' using errcode = '42501';
  end if;
  insert into zusatzauftrag (client_uuid, baustelle_id, besteller_name, besteller_rolle, kanal, taetigkeit, geplant_fuer, geplant_bis, notiz, status, firma_id)
  values (p_client_uuid, p_baustelle, btrim(p_besteller), nullif(btrim(coalesce(p_besteller_rolle, '')), ''), p_kanal, p_taetigkeit, p_geplant, bis, text_sauber, 'offen', f)
  returning id into id_neu;
  insert into nachtrag (zusatzauftrag_id, firma_id, kunde_email) values (id_neu, f, mail);
  return id_neu;
end;
$$;

revoke all on function nachtrag_anlegen(uuid, uuid, text, text, text, text, date, text, text, date) from public, anon;
grant execute on function nachtrag_anlegen(uuid, uuid, text, text, text, text, date, text, text, date) to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Sicht: wie 0063, dazu `geplant_bis` (am Schluss) und «ohne Meldung» erst nach dem letzten Tag
-- ────────────────────────────────────────────────────────────────────────────────────────────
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
    z.status = 'offen'::text AND r.id IS NULL AND m.id IS NULL AND z.geplant_fuer IS NOT NULL
      AND COALESCE(z.geplant_bis, z.geplant_fuer) < (now() AT TIME ZONE 'Europe/Zurich'::text)::date
      AND COALESCE(n.stand, 'unterschrieben'::text) = 'unterschrieben'::text AS ohne_meldung,
    b.kunde_id,
    k.name AS kunde_name,
    k.email AS kunde_email,
    k.ansprechperson AS kunde_ansprechperson,
    COALESCE(k.anzeige_noetig, true) AS anzeige_noetig,
    z.angezeigt_am,
    z.angezeigt_an,
    n.stand AS nachtrag_stand,
    z.geplant_bis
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

notify pgrst, 'reload schema';
