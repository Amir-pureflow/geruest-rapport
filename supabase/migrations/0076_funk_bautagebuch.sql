-- 0076 · Zusatzfunktion «Bautagebuch» (T-69, 09.12.2026)
--
-- Konkurrenz (Taifun) wirbt mit «Bautagebuch». Rapporto hat die Daten fast alle: Meldungen der Teams mit Zeiten,
-- Sprachnotizen, Fotos, Planung, Material, Nachträge, Regie, Wetter. Büro und Bauführer erzeugen je Baustelle und
-- Zeitraum mit einem Knopf ein Bautagebuch (Vorschau + PDF im Browser) — Beleg bei Streit mit Bauherr oder GU,
-- z. B. «wegen Sturm nicht gearbeitet».
--
--   funk_bautagebuch   Bautagebuch je Baustelle und Zeitraum (Büro: Firmen-Zugang, Bauführer, Sekretariat)
--
-- Wer darf umschalten: wie 0061/0070/0072 — bei echten Firmen nur PureFlow per SQL, in der Demo-Firma (`ist_demo`)
-- auch das Büro. `firma_schutz` wird unverändert aus 0075 übernommen und um die neue Spalte ergänzt. Beim ersten Lauf
-- (Spalte neu) werden die Demo-Firmen eingeschaltet; ein zweiter Lauf lässt umgestellte Schalter, wie sie sind.
--
-- Lesen: eine Funktion `bautagebuch_daten(baustelle, von, bis)` (security definer) mit Firmen-, Rollen- und
-- Schalterprüfung. Die Tabellen selbst darf jede Rolle der Firma lesen (0041) — ohne eigene Funktion könnte der
-- Chefmonteur dasselbe zusammentragen, und «nur Büro» wäre nur eine Behauptung der Oberfläche. Die Funktion gibt
-- **keine Beträge** heraus (Regierapport ohne betrag_rappen, Nachtrag ohne Token und Kunden-Mail).
--
-- Wetter: `wetter` (0054) hält nur heute und die nächsten Tage — `wetter_anstossen()` löscht alles vor gestern.
-- Für das Bautagebuch wird das Wetter darum **je Baustelle und Tag festgehalten** (`baustelle_wetter`): bei jedem Lauf
-- von `wetter_anstossen()` (alle zwei Stunden) für gestern und heute, für jede Baustelle mit Meldung oder Einsatz an
-- dem Tag. Der Wert von gestern ist die letzte Prognose von MeteoSchweiz für diesen Tag (Lokalprognose, kein Messwert —
-- so steht es auch im Bautagebuch). Ohne Ort der Baustelle: Wetter im Gebiet der Firma (`gebiet = true`).
-- Demo-Firmen schreiben eigene Werte (`quelle = 'demo'`), echte Firmen schreiben nie (nur die Funktion).
--
-- Braucht 0075 (firma.land) — sonst bricht die Datei ab, bevor sie etwas ändert. Wiederholbar.

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'firma' and column_name = 'land') then
    raise exception '0076 braucht 0075 (firma.land) — zuerst 0075 einspielen.';
  end if;
end;
$$;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Der Schalter (Demo-Firmen: beim ersten Lauf an)
-- ────────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'firma' and column_name = 'funk_bautagebuch'
  ) then
    alter table firma add column funk_bautagebuch boolean not null default false;
    -- firma_schutz (0075) kennt die Spalte noch nicht — ein Update als postgres ist ohnehin erlaubt
    update firma set funk_bautagebuch = true where ist_demo;
  end if;
end;
$$;

comment on column firma.funk_bautagebuch is 'Zusatzfunktion: Bautagebuch je Baustelle und Zeitraum (Vorschau + PDF). Setzt nur PureFlow, ausser in der Demo-Firma (0076).';

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Schutz: Fassung aus 0075 unverändert übernommen, dazu funk_bautagebuch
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
  -- Zusatzfunktionen (0061, 0070, 0072, 0076) und Land (0075): bei echten Firmen nur PureFlow, in der Demo-Firma auch
  -- das Büro. old.ist_demo, weil ist_demo selbst oben schon gesperrt ist.
  if current_user in ('authenticated', 'anon') and not old.ist_demo and (
       new.funk_unterschrift    is distinct from old.funk_unterschrift
    or new.funk_nachtrag        is distinct from old.funk_nachtrag
    or new.funk_material        is distinct from old.funk_material
    or new.funk_serien          is distinct from old.funk_serien
    or new.funk_chat            is distinct from old.funk_chat
    or new.funk_standort        is distinct from old.funk_standort
    or new.funk_leitstand       is distinct from old.funk_leitstand
    or new.funk_hintergrund_alt is distinct from old.funk_hintergrund_alt
    or new.funk_bautagebuch     is distinct from old.funk_bautagebuch
  ) then
    raise exception 'Zusatzfunktionen stellt nur PureFlow ein.' using errcode = '42501';
  end if;
  if current_user in ('authenticated', 'anon') and not old.ist_demo and new.land is distinct from old.land then
    raise exception 'Das Land der Firma stellt nur PureFlow ein.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists firma_schutz on firma;
create trigger firma_schutz before update on firma for each row execute function firma_schutz();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Wetter je Baustelle und Tag festhalten
-- ────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists baustelle_wetter (
  firma_id        uuid not null default aktuelle_firma() references firma(id) on delete cascade,
  baustelle_id    uuid not null references baustelle(id) on delete cascade,
  datum           date not null,
  symbol          smallint,
  tmax            real,
  tmin            real,
  regen_mm        real,
  boe_kmh         real,
  lauf            timestamptz,
  -- true = kein Ort an der Baustelle, Wetter im Gebiet der Firma (Werkhof bzw. Mitte der Baustellen)
  gebiet          boolean not null default false,
  quelle          text not null default 'meteoschweiz' check (quelle in ('meteoschweiz', 'demo')),
  festgehalten_am timestamptz not null default now(),
  primary key (baustelle_id, datum)
);
create index if not exists baustelle_wetter_firma on baustelle_wetter (firma_id, datum);
-- Das Bautagebuch und das Festhalten suchen Einsätze je Baustelle
create index if not exists jahresplan_baustelle_zeit_idx on jahresplan (baustelle_id, von, bis);

-- Wetterpunkt nur, wenn er wirklich nahe liegt: MeteoSchweiz deckt die Schweiz ab. Mit Koordinaten der nächste Ort,
-- aber höchstens 25 km entfernt (sonst wäre es nicht das Wetter der Baustelle); ohne Koordinaten die Schweizer PLZ.
-- Firmen mit Land DE bekommen keinen Punkt (eine deutsche PLZ träfe sonst zufällig eine Schweizer).
create or replace function wetter_punkt_nah(p_plz text, p_lat double precision, p_lon double precision, p_land text)
returns table (typ smallint, punkt_id integer)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(p_land, 'CH') <> 'CH' then return; end if;
  if p_lat is not null and p_lon is not null then
    return query
      select o.typ, o.punkt_id from wetter_ort o
       where o.typ = 2
         and 111.2 * sqrt((o.lat - p_lat) ^ 2 + ((o.lon - p_lon) * 0.68) ^ 2) <= 25
       order by (o.lat - p_lat) ^ 2 + ((o.lon - p_lon) * 0.68) ^ 2
       limit 1;
    return;
  end if;
  if p_plz is not null then
    return query select o.typ, o.punkt_id from wetter_ort o where o.typ = 2 and o.plz = p_plz order by o.punkt_id limit 1;
  end if;
end;
$$;
revoke all on function wetter_punkt_nah(text, double precision, double precision, text) from public, anon, authenticated;

comment on table baustelle_wetter is 'Wetter je Baustelle und Tag, festgehalten aus der Lokalprognose von MeteoSchweiz (wetter, 0054) — Beleg fürs Bautagebuch (0076). Demo-Firmen schreiben eigene Werte.';

alter table baustelle_wetter enable row level security;

-- Lesen: nur das Büro der eigenen Firma (das Bautagebuch liest ohnehin über bautagebuch_daten)
drop policy if exists baustelle_wetter_lesen on baustelle_wetter;
create policy baustelle_wetter_lesen on baustelle_wetter for select to authenticated
  using (firma_id = aktuelle_firma() and aktuelle_rolle() = 'buero');

-- Schreiben: nur das Büro einer Demo-Firma, nur eigene Baustellen, nur Demo-Werte («Demo laden» / «Alles leeren»)
drop policy if exists baustelle_wetter_demo_schreiben on baustelle_wetter;
create policy baustelle_wetter_demo_schreiben on baustelle_wetter for insert to authenticated
  with check (firma_id = aktuelle_firma() and ist_demo_firma() and aktuelle_rolle() = 'buero' and quelle = 'demo'
              and exists (select 1 from baustelle b where b.id = baustelle_id and b.firma_id = aktuelle_firma()));
drop policy if exists baustelle_wetter_demo_aendern on baustelle_wetter;
create policy baustelle_wetter_demo_aendern on baustelle_wetter for update to authenticated
  using (firma_id = aktuelle_firma() and ist_demo_firma() and aktuelle_rolle() = 'buero')
  with check (firma_id = aktuelle_firma() and ist_demo_firma() and aktuelle_rolle() = 'buero' and quelle = 'demo'
              and exists (select 1 from baustelle b where b.id = baustelle_id and b.firma_id = aktuelle_firma()));
drop policy if exists baustelle_wetter_demo_loeschen on baustelle_wetter;
create policy baustelle_wetter_demo_loeschen on baustelle_wetter for delete to authenticated
  using (firma_id = aktuelle_firma() and ist_demo_firma() and aktuelle_rolle() = 'buero');

revoke all on baustelle_wetter from anon;
grant select, insert, update, delete on baustelle_wetter to authenticated;

-- Festhalten (intern, ohne Sitzung — pg_cron über wetter_anstossen): gestern und heute, jede Baustelle mit Meldung
-- oder Einsatz an dem Tag. Neuere Prognose ersetzt ältere; Demo-Werte bleiben unberührt.
create or replace function wetter_festhalten()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  with tage as (
    select d::date as datum from generate_series(heute_ch() - 1, heute_ch(), interval '1 day') d
  ),
  bedarf as (
    select distinct b.id as bid, b.firma_id, b.plz, b.lat, b.lon, t.datum,
           coalesce(to_jsonb(fx) ->> 'land', 'CH') as land
      from tage t
      join baustelle b on exists (select 1 from tagesmeldung m where m.baustelle_id = b.id and m.datum = t.datum)
                       or exists (select 1 from jahresplan j where j.baustelle_id = b.id and t.datum between j.von and j.bis)
      join firma fx on fx.id = b.firma_id
  ),
  -- Nur Punkte in der Nähe (wetter_punkt_nah): ohne nahen Punkt an der Baustelle das Gebiet der Firma (als «gebiet»
  -- vermerkt), ohne nahen Punkt im Gebiet gar nichts. Land DE: nie.
  punkte as (
    select x.bid, x.firma_id, x.datum, p.typ, p.punkt_id, false as gebiet
      from bedarf x cross join lateral wetter_punkt_nah(x.plz, x.lat, x.lon, x.land) p
    union all
    select x.bid, x.firma_id, x.datum, p.typ, p.punkt_id, true
      from bedarf x
      cross join lateral wetter_gebiet(x.firma_id) g
      cross join lateral wetter_punkt_nah(null, g.lat, g.lon, x.land) p
     where not exists (select 1 from wetter_punkt_nah(x.plz, x.lat, x.lon, x.land))
  )
  insert into baustelle_wetter as bw (firma_id, baustelle_id, datum, symbol, tmax, tmin, regen_mm, boe_kmh, lauf, gebiet, quelle, festgehalten_am)
  select distinct on (p.bid, p.datum) p.firma_id, p.bid, p.datum, w.symbol, w.tmax, w.tmin, w.regen_mm, w.boe_kmh, w.lauf, p.gebiet, 'meteoschweiz', now()
    from punkte p
    join wetter w on w.typ = p.typ and w.punkt_id = p.punkt_id and w.datum = p.datum
   order by p.bid, p.datum, p.gebiet
  on conflict (baustelle_id, datum) do update
    set symbol = excluded.symbol, tmax = excluded.tmax, tmin = excluded.tmin, regen_mm = excluded.regen_mm,
        boe_kmh = excluded.boe_kmh, lauf = excluded.lauf, gebiet = excluded.gebiet, festgehalten_am = now()
   where bw.quelle = 'meteoschweiz' and (bw.lauf is null or excluded.lauf is null or excluded.lauf >= bw.lauf);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function wetter_festhalten() from public, anon, authenticated;
grant execute on function wetter_festhalten() to service_role;

-- wetter_anstossen: Fassung aus 0054 unverändert, dazu zuerst festhalten (bevor «vor gestern» gelöscht wird)
create or replace function wetter_anstossen()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  basis text;
  geheim text;
begin
  -- Bautagebuch (0076): Wetter von gestern und heute je Baustelle festhalten. Ein Fehler hier hält das Laden nie auf.
  begin
    perform wetter_festhalten();
  exception when others then
    raise warning 'wetter_festhalten: %', sqlerrm;
  end;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then return; end if;
  select wert into basis from konfiguration where schluessel = 'SUPABASE_URL';
  select wert into geheim from konfiguration where schluessel = 'WETTER_GEHEIM';
  if basis is null or geheim is null then return; end if;
  perform net.http_post(
    url     := rtrim(basis, '/') || '/functions/v1/wetter-laden',
    body    := '{"teil":"tage"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-wetter-geheim', geheim),
    timeout_milliseconds := 60000);
  perform net.http_post(
    url     := rtrim(basis, '/') || '/functions/v1/wetter-laden',
    body    := '{"teil":"boeen"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-wetter-geheim', geheim),
    timeout_milliseconds := 60000);
  -- Vergangenes weg (gestern bleibt für den Vergleich) — das Bautagebuch hat seine Werte in baustelle_wetter
  delete from wetter where datum < (now() at time zone 'Europe/Zurich')::date - 1;
end;
$$;
revoke all on function wetter_anstossen() from public, anon, authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 4. Daten fürs Bautagebuch — eine Abfrage, nur Büro, nur eigene Firma, nur mit Schalter, keine Beträge
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Fehlercodes: 42501 nicht Büro · RPB01 Schalter aus · RPB02 Baustelle nicht in der eigenen Firma · RPB03 Zeitraum.
create or replace function bautagebuch_daten(p_baustelle uuid, p_von date, p_bis date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  f uuid := aktuelle_firma();
  fi record;
  b record;
  regie boolean;
  erg jsonb;
begin
  if f is null or aktuelle_rolle() is distinct from 'buero' then
    raise exception 'Das Bautagebuch erstellt nur das Büro.' using errcode = '42501';
  end if;
  select * into fi from firma where id = f;
  if not coalesce(fi.funk_bautagebuch, false) then
    raise exception 'Das Bautagebuch ist für diese Firma nicht eingeschaltet.' using errcode = 'RPB01';
  end if;
  select * into b from baustelle where id = p_baustelle and firma_id = f;
  if not found then
    raise exception 'Baustelle nicht gefunden.' using errcode = 'RPB02';
  end if;
  if p_von is null or p_bis is null or p_bis < p_von or p_bis - p_von > 1096 then
    raise exception 'Zeitraum ungültig (höchstens drei Jahre).' using errcode = 'RPB03';
  end if;
  regie := fi.modus_erfassung = 'regie';

  with
  meld as (
    select m.* from tagesmeldung m
     where m.baustelle_id = p_baustelle and m.firma_id = f and m.datum between p_von and p_bis and m.ersetzt_am is null
  ),
  -- Teams, die an einem Tag hier eingeplant waren (für Abwesenheit, Fehlmeldung, «eingeplant — keine Meldung»)
  geplant as (
    select distinct j.team_id, d::date as datum
      from jahresplan j
      cross join lateral generate_series(greatest(j.von, p_von), least(j.bis, p_bis), interval '1 day') d
     where j.baustelle_id = p_baustelle and j.firma_id = f and j.von <= p_bis and j.bis >= p_von
  ),
  teams_hier as (
    select team_id, datum from geplant
    union
    select team_id, datum from meld
  ),
  -- Leute dieser Teams am Tag: fest im Team oder an dem Tag eingeteilt
  leute_hier as (
    select distinct t.datum, t.team_id, tm.mitarbeiter_id
      from teams_hier t
      join team_mitglied tm on tm.team_id = t.team_id and tm.von <= t.datum and (tm.bis is null or tm.bis >= t.datum)
     where not exists (select 1 from einsatz_person e where e.mitarbeiter_id = tm.mitarbeiter_id and e.datum = t.datum and e.team_id <> t.team_id)
    union
    select e.datum, e.team_id, e.mitarbeiter_id
      from einsatz_person e join teams_hier t on t.team_id = e.team_id and t.datum = e.datum
     where e.firma_id = f
  )
  select jsonb_build_object(
    'baustelle', jsonb_build_object('id', b.id, 'konto_nr', b.konto_nr, 'bezeichnung', b.bezeichnung, 'strasse', b.strasse,
                                    'plz', b.plz, 'ort', b.ort, 'status', b.status, 'fertigstellung_am', b.fertigstellung_am),
    'kunde', (select jsonb_build_object('name', k.name, 'adresse', k.adresse, 'ansprechperson', k.ansprechperson)
                from kunde k where k.id = b.kunde_id and k.firma_id = f),
    'firma', jsonb_build_object('name', fi.name, 'land', coalesce(to_jsonb(fi) ->> 'land', 'CH'), 'regie', regie,
                                'material', coalesce(fi.funk_material, false), 'chat', coalesce(fi.funk_chat, false),
                                'nachtrag', coalesce(fi.funk_nachtrag, false) and regie),
    'erstellt_von', (select coalesce(mi.name, bu.bezeichnung, fi.name)
                       from benutzer bu left join mitarbeiter mi on mi.id = bu.mitarbeiter_id
                      where bu.auth_user_id = auth.uid() limit 1),
    'erste_meldung', (select min(m.datum) from tagesmeldung m where m.baustelle_id = p_baustelle and m.firma_id = f and m.ersetzt_am is null),
    'letzte_meldung', (select max(m.datum) from tagesmeldung m where m.baustelle_id = p_baustelle and m.firma_id = f and m.ersetzt_am is null),
    -- Alle Mitarbeitenden der Firma (auch frühere): «Namen ausblenden» ersetzt sie in jedem freien Text
    'namen', coalesce((select jsonb_agg(distinct mi.name) from mitarbeiter mi where mi.firma_id = f and mi.name is not null), '[]'::jsonb),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.bezeichnung) order by t.bezeichnung)
                         from team t where t.firma_id = f and t.id in (select team_id from teams_hier)), '[]'::jsonb),
    'meldungen', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'datum', m.datum, 'team_id', m.team_id, 'normalfall', m.normalfall, 'abweichung_typ', m.abweichung_typ,
        'transkript', m.transkript, 'transkript_sprache', m.transkript_sprache, 'transkript_quelle', m.transkript_quelle,
        'audio', m.audio_pfad is not null, 'gemeldet_am', coalesce(m.getippt_am, m.erfasst_am), 'status', m.status,
        'zeiten', coalesce((select jsonb_agg(jsonb_build_object(
              'mitarbeiter_id', z.mitarbeiter_id, 'name', mi.name, 'normal_min', z.normal_min, 'ueber_min', z.ueber_min,
              'von_min', z.von_min, 'bis_min', z.bis_min, 'von2_min', z.von2_min, 'bis2_min', z.bis2_min,
              'von3_min', z.von3_min, 'bis3_min', z.bis3_min, 'status', z.status) order by mi.name)
            from zeiteintrag z left join mitarbeiter mi on mi.id = z.mitarbeiter_id
           where z.tagesmeldung_id = m.id), '[]'::jsonb)
      ) order by m.datum, coalesce(m.getippt_am, m.erfasst_am)) from meld m), '[]'::jsonb),
    'einsaetze', coalesce((select jsonb_agg(jsonb_build_object(
        'team_id', j.team_id, 'von', j.von, 'bis', j.bis, 'beginn_min', j.beginn_min, 'treffpunkt', j.treffpunkt,
        'hinweis', j.hinweis) order by j.von)
      from jahresplan j where j.baustelle_id = p_baustelle and j.firma_id = f and j.von <= p_bis and j.bis >= p_von), '[]'::jsonb),
    'wetter', coalesce((select jsonb_agg(jsonb_build_object(
        'datum', x.datum, 'symbol', x.symbol, 'tmax', x.tmax, 'tmin', x.tmin, 'regen_mm', x.regen_mm, 'boe_kmh', x.boe_kmh,
        'gebiet', x.gebiet, 'quelle', x.quelle) order by x.datum)
      from (
        select bw.datum, bw.symbol, bw.tmax, bw.tmin, bw.regen_mm, bw.boe_kmh, bw.gebiet, bw.quelle
          from baustelle_wetter bw where bw.baustelle_id = p_baustelle and bw.datum between p_von and p_bis
        union all
        -- Noch nicht festgehalten (heute, gestern, kommende Tage): direkt aus der Prognose
        select w.datum, w.symbol, w.tmax, w.tmin, w.regen_mm, w.boe_kmh, false, 'meteoschweiz'
          from wetter_punkt_nah(b.plz, b.lat, b.lon, coalesce(to_jsonb(fi) ->> 'land', 'CH')) p
          join wetter w on w.typ = p.typ and w.punkt_id = p.punkt_id
         where w.datum between p_von and p_bis
           and not exists (select 1 from baustelle_wetter bw where bw.baustelle_id = p_baustelle and bw.datum = w.datum)
      ) x), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(jsonb_build_object('pfad', y.pfad, 'datum', y.datum, 'zeit', y.zeit, 'quelle', y.quelle,
                                                          'titel', y.titel, 'team_id', y.team_id) order by y.datum, y.zeit)
      from (
        -- Jeder Pfad nur aus dem Ordner seiner eigenen Zeile (wie `pfadPasst` in den Functions, ohne «..»): ein Pfad, der
        -- auf eine andere Meldung, einen anderen Rapport oder eine andere Baustelle zeigt, kommt nicht ins Bautagebuch
        select fo.pfad, m.datum, fo.erstellt_am as zeit, 'meldung'::text as quelle, null::text as titel, m.team_id
          from foto fo join meld m on m.id = fo.tagesmeldung_id
         where starts_with(fo.pfad, 'fotos/' || m.client_uuid || '/') and strpos(fo.pfad, '..') = 0
        union all
        -- ältere Meldungen mit einem Foto direkt an der Meldung (foto_pfad, vor der Tabelle foto)
        select m.foto_pfad, m.datum, m.erfasst_am, 'meldung', null, m.team_id
          from meld m where m.foto_pfad is not null and not exists (select 1 from foto fo where fo.pfad = m.foto_pfad)
           and starts_with(m.foto_pfad, 'fotos/' || m.client_uuid || '/') and strpos(m.foto_pfad, '..') = 0
        union all
        select fo.pfad, coalesce(r.arbeitstag, (r.erstellt_am at time zone 'Europe/Zurich')::date), fo.erstellt_am, 'regie', r.nummer, null::uuid
          from foto fo join regierapport r on r.id = fo.regierapport_id
         where regie and r.baustelle_id = p_baustelle and r.firma_id = f
           and strpos(fo.pfad, '..') = 0
           and (starts_with(fo.pfad, 'fotos/rapport/' || r.id || '/')
                or exists (select 1 from tagesmeldung tm where tm.id = r.tagesmeldung_id and tm.firma_id = f
                             and tm.baustelle_id = p_baustelle
                             and starts_with(fo.pfad, 'fotos/' || tm.client_uuid || '/')))
           and coalesce(r.arbeitstag, (r.erstellt_am at time zone 'Europe/Zurich')::date) between p_von and p_bis
        union all
        select c.datei_pfad, (c.geschrieben_am at time zone 'Europe/Zurich')::date, c.geschrieben_am, 'chat',
               coalesce(c.absender_name, c.team_name), c.team_id
          from chat_nachricht c
         where coalesce(fi.funk_chat, false) and c.baustelle_id = p_baustelle and c.firma_id = f and c.art = 'foto'
           and c.zurueckgezogen_am is null and c.datei_pfad is not null
           and starts_with(c.datei_pfad, 'baustellen/' || p_baustelle || '/chat/' || c.id || '/') and strpos(c.datei_pfad, '..') = 0
           and (c.geschrieben_am at time zone 'Europe/Zurich')::date between p_von and p_bis
        union all
        select u.datei_pfad, (u.erstellt_am at time zone 'Europe/Zurich')::date, u.erstellt_am, 'unterlage', u.titel, null::uuid
          from baustelle_unterlage u
         where coalesce(fi.funk_chat, false) and u.baustelle_id = p_baustelle and u.firma_id = f and u.ausgeblendet_am is null
           and u.datei_typ like 'image/%'
           and starts_with(u.datei_pfad, 'baustellen/' || p_baustelle || '/unterlagen/' || u.id || '.') and strpos(u.datei_pfad, '..') = 0
           and (u.erstellt_am at time zone 'Europe/Zurich')::date between p_von and p_bis
      ) y), '[]'::jsonb),
    'material', case when coalesce(fi.funk_material, false) then coalesce((select jsonb_agg(jsonb_build_object(
        'tag', l.tag, 'team_id', l.team_id, 'bemerkung', l.bemerkung, 'erledigt', l.erledigt_am is not null,
        'positionen', coalesce((select jsonb_agg(jsonb_build_object('bezeichnung', p.bezeichnung, 'menge', p.menge, 'erledigt', p.erledigt)
                                   order by p.reihenfolge) from materialposition p where p.liste_id = l.id), '[]'::jsonb)
      ) order by l.tag, l.erstellt_am)
      from materialliste l where l.baustelle_id = p_baustelle and l.firma_id = f and l.tag between p_von and p_bis), '[]'::jsonb)
      else '[]'::jsonb end,
    'auftraege', case when regie then coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'taetigkeit', a.taetigkeit, 'notiz', a.notiz, 'status', a.status,
        'tag', coalesce(a.geplant_fuer, (a.bestellt_am at time zone 'Europe/Zurich')::date), 'geplant_bis', a.geplant_bis,
        'besteller_name', a.besteller_name, 'besteller_rolle', a.besteller_rolle, 'kanal', a.kanal, 'bestellt_am', a.bestellt_am,
        'nachtrag', (select jsonb_build_object('versendet_am', n.versendet_am, 'unterschrieben_am', n.unterschrieben_am,
                                               'unterschrieben_von', n.unterschrieben_von, 'abgelehnt_am', n.abgelehnt_am)
                       from nachtrag n where n.zusatzauftrag_id = a.id and n.firma_id = f)
      ) order by coalesce(a.geplant_fuer, (a.bestellt_am at time zone 'Europe/Zurich')::date))
      from zusatzauftrag a
      where a.baustelle_id = p_baustelle and a.firma_id = f
        and coalesce(a.geplant_fuer, (a.bestellt_am at time zone 'Europe/Zurich')::date) <= p_bis
        and coalesce(a.geplant_bis, a.geplant_fuer, (a.bestellt_am at time zone 'Europe/Zurich')::date) >= p_von), '[]'::jsonb)
      else '[]'::jsonb end,
    -- Regie: nur Nummer, Tag, Stand, Beschrieb, Bestätigung — nie ein Betrag
    'regie', case when regie then coalesce((select jsonb_agg(jsonb_build_object(
        'nummer', r.nummer, 'tag', coalesce(r.arbeitstag, (r.erstellt_am at time zone 'Europe/Zurich')::date), 'status', r.status,
        'beschrieb', r.beschrieb, 'bestaetigt_am', r.bestaetigt_am, 'unterschrieben_von', r.unterschrieben_von,
        'vom_buero', coalesce(r.erfasst_vom_buero, false)
      ) order by coalesce(r.arbeitstag, (r.erstellt_am at time zone 'Europe/Zurich')::date), r.nummer)
      from regierapport r
      where r.baustelle_id = p_baustelle and r.firma_id = f
        and coalesce(r.arbeitstag, (r.erstellt_am at time zone 'Europe/Zurich')::date) between p_von and p_bis), '[]'::jsonb)
      else '[]'::jsonb end,
    -- Ausfälle: «Fehlt melden» (0053) und Abwesenheiten (0036) der Leute, die an dem Tag hier im Team waren.
    -- Der Grund einer Abwesenheit (krank, Unfall …) bleibt draussen — nur «Feiertag» wird genannt.
    'ausfaelle', coalesce((select jsonb_agg(jsonb_build_object('datum', a.datum, 'team_id', a.team_id, 'mitarbeiter_id', a.mitarbeiter_id,
                                                              'name', mi.name, 'art', a.art) order by a.datum, mi.name)
      from (
        select fm.datum, fm.team_id, fm.mitarbeiter_id, 'fehlt'::text as art
          from fehlmeldung fm join teams_hier t on t.team_id = fm.team_id and t.datum = fm.datum
         where fm.firma_id = f and fm.status <> 'verworfen'
        union
        select l.datum, l.team_id, l.mitarbeiter_id, case when ab.art = 'feiertag' then 'feiertag' else 'abwesend' end
          from leute_hier l join abwesenheit ab on ab.mitarbeiter_id = l.mitarbeiter_id and ab.datum = l.datum
         where ab.firma_id = f
      ) a left join mitarbeiter mi on mi.id = a.mitarbeiter_id), '[]'::jsonb)
  ) into erg;
  return erg;
end;
$$;
revoke all on function bautagebuch_daten(uuid, date, date) from public, anon;
grant execute on function bautagebuch_daten(uuid, date, date) to authenticated;

notify pgrst, 'reload schema';
