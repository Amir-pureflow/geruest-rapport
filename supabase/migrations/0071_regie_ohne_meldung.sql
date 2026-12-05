-- 0071 · Regierapport ohne Regie-Meldung (T-31, Amir 05.12.2026)
--
-- Haben die Monteure vergessen, Regie zu melden, erstellt der Bauführer den Regierapport selbst: Baustelle + Tag wählen,
-- Leute und Stunden eintragen (oder aus einer Meldung des Tages übernehmen). Bis jetzt kam das Arbeitsdatum eines
-- Rapports nur aus seiner Tagesmeldung — ohne Meldung stand auf PDF und Kundenlink gar kein Tag.
--
-- 1. `regierapport.arbeitstag date` — der Tag, an dem gearbeitet wurde.
--    · Mit Meldung gilt immer deren Datum: der Auslöser `regierapport_arbeitstag_setzen` setzt es bei jedem Einfügen
--      und beim Umhängen auf eine andere Meldung (auch für alte App-Fassungen, die die Spalte nicht kennen).
--    · Bestehende Rapporte bekommen das Datum ihrer Meldung nachgetragen. Alte Rapporte OHNE Meldung bleiben leer —
--      das PDF behauptet für sie keinen Tag, den niemand erfasst hat (wie bisher).
--    · Nach dem Versand fest (steht auf PDF und Kundenlink), ausser in der Demo-Firma (wie 0060).
-- 2. `regierapport.erfasst_vom_buero boolean` — «vom Büro erfasst»: Leute und Stunden hat das Büro eingetragen, nicht das
--    Team gemeldet. Eigene Spalte statt «tagesmeldung_id is null»: es gibt alte Rapporte ohne Meldung, die nicht vom
--    Büro erfasst wurden (älter als die Verknüpfung), und das Kennzeichen soll fest bleiben. Gesetzt nur von
--    `regierapport_ohne_meldung`; danach nicht mehr änderbar (ausser Demo). Nur intern — PDF und Kundenlink zeigen es
--    nicht (der Kunde bestätigt die Arbeit, nicht den Weg, auf dem sie erfasst wurde).
-- 3. RPC `regierapport_ohne_meldung(p_id, p_baustelle, p_arbeitstag, p_positionen, p_beschrieb, p_zusatzauftrag)`:
--    Kopf + Positionen in EINER Transaktion, wiederholbar über die id vom Gerät (Doppelklick = derselbe Rapport).
--    Nur Büro (aktuelle_rolle() = 'buero': Bauführer, Sekretariat, Firmen-Zugang), nur eigene Firma, nur mit Regie
--    (`firma.modus_erfassung = 'regie'` — die Gerüst GmbH kann es auch per API nicht), Tag höchstens 1 Jahr zurück und
--    nicht in der Zukunft. Security invoker: die Regeln aus 0041/0048 gelten zusätzlich; Auslöser aus 0056/0060/0062/0063
--    laufen wie bei jedem Rapport (Nachtrag ohne Unterschrift bleibt gesperrt). Fehlercode RPG01.
--    Mit Meldung bleibt der Weg über `regierapport_anlegen` (0009) — unverändert.
-- 4. Lohn: Stunden ohne Meldung gehen NUR in die Verrechnung. Es entstehen keine `zeiteintrag`-Zeilen.
--
-- Wiederholbar. Nur einspielen, nichts ausliefern (Edge Functions lesen die Spalte mit Rückfall auf die Meldung).

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Spalten
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table regierapport add column if not exists arbeitstag date;
alter table regierapport add column if not exists erfasst_vom_buero boolean not null default false;

comment on column regierapport.arbeitstag is
  'Tag der Arbeit (0071). Mit Tagesmeldung = deren Datum (Auslöser), ohne Meldung vom Büro gewählt. Nach dem Versand fest.';
comment on column regierapport.erfasst_vom_buero is
  'Leute und Stunden vom Büro eingetragen, keine Meldung des Teams (0071, regierapport_ohne_meldung). Nur intern.';

create index if not exists regierapport_firma_arbeitstag_idx on regierapport (firma_id, arbeitstag);

-- Bestehende Rapporte: Datum der Meldung nachtragen (nur wo noch leer). Auslöser kurz aus — sonst prüfen die
-- Sperren aus 0056/0062 jede alte Zeile, und `regierapport_betrag_schutz` würde Beträge nachrechnen.
do $$
begin
  if exists (select 1 from regierapport r join tagesmeldung t on t.id = r.tagesmeldung_id
              where r.arbeitstag is distinct from t.datum) then
    alter table regierapport disable trigger user;
    update regierapport r set arbeitstag = t.datum
      from tagesmeldung t
     where t.id = r.tagesmeldung_id and r.arbeitstag is distinct from t.datum;
    alter table regierapport enable trigger user;
  end if;
end $$;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Auslöser: Arbeitstag aus der Meldung, nach dem Versand fest; Kennzeichen fest
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function regierapport_arbeitstag_setzen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  demo boolean := coalesce((select ist_demo from firma where id = new.firma_id), false);
  -- Nur Anfragen aus der App (Browser) werden begrenzt; Service-Rolle und Datenbank-Wartung nicht.
  -- (security definer: current_user ist hier der Eigentümer — darum die Rolle aus der Anmeldung.)
  app boolean := coalesce(auth.role(), '') in ('authenticated', 'anon');
begin
  -- Mit Meldung: deren Datum, immer (auch wenn eine alte App-Fassung nichts oder etwas anderes schickt)
  if new.tagesmeldung_id is not null then
    new.arbeitstag := coalesce((select datum from tagesmeldung where id = new.tagesmeldung_id), new.arbeitstag);
  end if;
  if app and not demo then
    -- Ohne Meldung setzt der Browser den Tag selbst: wie die RPC nicht in der Zukunft, höchstens 366 Tage zurück
    if new.tagesmeldung_id is null and new.arbeitstag is not null
       and (tg_op = 'INSERT' or new.arbeitstag is distinct from old.arbeitstag)
       and (new.arbeitstag > heute_ch() or new.arbeitstag < heute_ch() - 366) then
      raise exception 'Der Arbeitstag liegt in der Zukunft oder mehr als ein Jahr zurück.' using errcode = 'RPG01';
    end if;
    -- «Vom Büro erfasst» entsteht nur über regierapport_ohne_meldung (die setzt den Schalter nur für ihr eigenes Insert)
    if tg_op = 'INSERT' and new.erfasst_vom_buero
       and coalesce(current_setting('rapporto.ohne_meldung', true), '') <> 'an' then
      raise exception '«Vom Büro erfasst» entsteht nur über «Regierapport erstellen».' using errcode = 'RPG01';
    end if;
  end if;
  if tg_op = 'UPDATE' and not demo then
    if new.erfasst_vom_buero is distinct from old.erfasst_vom_buero then
      raise exception '«Vom Büro erfasst» lässt sich nachträglich nicht ändern' using errcode = 'RPG01';
    end if;
    if new.arbeitstag is distinct from old.arbeitstag and old.status <> 'entwurf' then
      raise exception 'Der Arbeitstag ist nach dem Versand fest' using errcode = 'RPG01',
        hint = 'Zuerst auf Entwurf zurücknehmen.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function regierapport_arbeitstag_setzen() from public, anon, authenticated;

drop trigger if exists regierapport_arbeitstag_setzen on regierapport;
create trigger regierapport_arbeitstag_setzen before insert or update of tagesmeldung_id, arbeitstag, erfasst_vom_buero on regierapport
  for each row execute function regierapport_arbeitstag_setzen();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. RPC: Regierapport ohne Meldung anlegen (Büro)
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function regierapport_ohne_meldung(
  p_id uuid,
  p_baustelle uuid,
  p_arbeitstag date,
  p_positionen jsonb,
  p_beschrieb text default null,
  p_zusatzauftrag uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_firma uuid := aktuelle_firma();
  v_modus text;
  v_rid uuid;
  v_anzahl int;
  v_text text := nullif(btrim(coalesce(p_beschrieb, '')), '');
  v_heute date := (now() at time zone 'Europe/Zurich')::date;
begin
  if v_firma is null then
    raise exception 'Nicht angemeldet' using errcode = '42501';
  end if;
  if aktuelle_rolle() is distinct from 'buero' then
    raise exception 'Einen Regierapport erstellt nur das Büro.' using errcode = '42501';
  end if;
  select modus_erfassung into v_modus from firma where id = v_firma;
  if v_modus is distinct from 'regie' then
    raise exception 'Regierapporte gibt es nur im Regie-Modus.' using errcode = 'RPG01';
  end if;
  if p_id is null or p_baustelle is null or p_arbeitstag is null then
    raise exception 'Baustelle und Tag fehlen.' using errcode = 'RPG01';
  end if;
  if not exists (select 1 from baustelle where id = p_baustelle and firma_id = v_firma) then
    raise exception 'Baustelle nicht gefunden.' using errcode = 'RPG01';
  end if;
  if p_arbeitstag > v_heute then
    raise exception 'Der Tag liegt in der Zukunft.' using errcode = 'RPG01';
  end if;
  if p_arbeitstag < v_heute - 366 then
    raise exception 'Der Tag liegt mehr als ein Jahr zurück.' using errcode = 'RPG01';
  end if;
  if v_text is not null and char_length(v_text) > 4000 then
    raise exception 'Der Beschrieb ist zu lang (höchstens 4000 Zeichen).' using errcode = 'RPG01';
  end if;

  -- Schon da (Doppelklick, zweiter Versuch nach Funkloch)? Dann genau diesen zurückgeben.
  select id into v_rid from regierapport where id = p_id;
  if v_rid is not null then
    return v_rid;
  end if;

  if p_positionen is null or jsonb_typeof(p_positionen) <> 'array' then
    raise exception 'Positionen fehlen.' using errcode = 'RPG01';
  end if;
  v_anzahl := jsonb_array_length(p_positionen);
  if v_anzahl < 1 or v_anzahl > 40 then
    raise exception 'Mindestens eine Person mit Stunden (höchstens 40 Zeilen).' using errcode = 'RPG01';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_positionen) p
     where jsonb_typeof(p) <> 'object'
        or nullif(btrim(coalesce(p->>'tarif_code', '')), '') is null
        or nullif(btrim(coalesce(p->>'bezeichnung', '')), '') is null
        or char_length(p->>'bezeichnung') > 200
        or coalesce(p->>'menge_hundertstel', '') !~ '^[0-9]{1,6}$'
        or coalesce(p->>'ansatz_rappen', '') !~ '^[0-9]{1,8}$'
        or coalesce(p->>'betrag_rappen', '') !~ '^[0-9]{1,9}$'
        or (p->>'menge_hundertstel')::int < 1
        or (p->>'menge_hundertstel')::int > 2400
  ) then
    raise exception 'Ungültige Position (Stunden 0.01–24 h je Person, Beträge ohne Vorzeichen).' using errcode = 'RPG01';
  end if;

  -- Schalter nur für dieses eine Insert (Auslöser regierapport_arbeitstag_setzen prüft ihn), danach sofort wieder aus
  perform set_config('rapporto.ohne_meldung', 'an', true);
  begin
    insert into regierapport (id, baustelle_id, zusatzauftrag_id, tagesmeldung_id, arbeitstag, erfasst_vom_buero,
                              beschrieb, beschrieb_quelle, betrag_rappen)
    values (p_id, p_baustelle, p_zusatzauftrag, null, p_arbeitstag, true,
            v_text, case when v_text is null then null else 'hand' end,
            regie_rund5((select coalesce(sum((p->>'betrag_rappen')::bigint), 0)::bigint from jsonb_array_elements(p_positionen) p)));
  exception when unique_violation then
    perform set_config('rapporto.ohne_meldung', '', true);
    -- Gleichzeitig zweimal gedrückt: der andere Aufruf war schneller
    select id into v_rid from regierapport where id = p_id;
    if v_rid is null then raise; end if;
    return v_rid;
  end;
  perform set_config('rapporto.ohne_meldung', '', true);

  insert into regie_position (regierapport_id, tarif_code, bezeichnung, menge_hundertstel, ansatz_rappen, betrag_rappen)
  select p_id, btrim(x.tarif_code), btrim(x.bezeichnung), x.menge_hundertstel, x.ansatz_rappen, x.betrag_rappen
    from jsonb_to_recordset(p_positionen)
      as x(tarif_code text, bezeichnung text, menge_hundertstel int, ansatz_rappen int, betrag_rappen int);

  return p_id;
end;
$$;

revoke all on function regierapport_ohne_meldung(uuid, uuid, date, jsonb, text, uuid) from public, anon;
grant execute on function regierapport_ohne_meldung(uuid, uuid, date, jsonb, text, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
