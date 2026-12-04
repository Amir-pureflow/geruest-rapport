-- 0066 · Baustellen-Chat und Unterlagen (T-19, 04.12.2026)
--
-- Ausbaustufe für eine neue Gerüstbaufirma, hinter dem Schalter `firma.funk_chat` (0061). Pro Baustelle ein Chat
-- zwischen Büro (Bauführer, Sekretariat, Firmen-Zugang) und den Teams, die dort eingeplant sind oder waren (Chefmonteur,
-- Teamgerät). Dazu «Unterlagen»: das Büro legt Pläne und PDFs zur Baustelle ab, der Chefmonteur sieht sie am Handy.
--
-- Wer darf was (Entscheid T-19):
--   Büro        alle Baustellen der Firma: lesen, schreiben, Unterlagen ablegen und ausblenden.
--   Chefmonteur nur Baustellen, auf denen eines SEINER Teams eingeplant ist oder war (jahresplan) oder gemeldet hat
--               (tagesmeldung): lesen, schreiben (als sein Team), Unterlagen lesen.
--   Monteur     nichts. Bewusst schlank: der Chat ist die Leitung Büro ↔ Chefmonteur, nicht ein Gruppenchat aller
--               Leute; der Monteur hat sonst auch nur «Meine Woche».
--   Lagerist    nichts — auch wenn die Rolle (0064, anderer Branch) erst später dazukommt: alle Regeln hier lassen
--               nur 'buero' und 'chef' zu (Liste, nicht Ausschluss).
--   Fremde Firma nichts (jede Regel vergleicht mit aktuelle_firma()).
--
-- Was die Datenbank selbst durchsetzt:
--   - Schalter aus → keine neue Nachricht, keine neue Unterlage, kein Hochladen in baustellen/… (auch in der Demo-Firma).
--     Gelesen werden alte Nachrichten weiter (Belege), die App blendet ohne Schalter ohnehin alles aus.
--   - Nichts wird gelöscht (Regel #8): kein Löschen und kein Ändern von Nachrichten. Einzige Änderung: der Absender zieht
--     seine Nachricht innert 5 Minuten zurück (`chat_zurueckziehen`) — der Inhalt bleibt als Beleg stehen, die App zeigt
--     ihn durchgestrichen. Unterlagen kann das Büro nur ausblenden (`ausgeblendet_am`) und wieder einblenden.
--   - Absender, Zeit, Seite und Team setzt der Auslöser aus der Sitzung — die App kann sich nicht als jemand anderes
--     ausgeben. Ausnahme Demo-Firma (wie 0060/0062/0063): dort darf das Büro für «Demo laden» Absender und Zeit setzen,
--     und `chat_demo_leeren()` räumt Chat und Unterlagen wieder weg.
--   - Dateien im Eimer `anhaenge` unter `baustellen/<baustelle_id>/chat/<nachricht_id>/…` und
--     `baustellen/<baustelle_id>/unterlagen/<unterlage_id>.<endung>`; lesen nur, wer den Chat sehen darf
--     (`anhang_gehoert_firma`), Unterlagen hochladen nur das Büro. Grösse höchstens 20 MB (Spalte, App prüft vorher).
--   - Neue Nachricht → Posteingang (gebündelt je Baustelle und Empfänger, wie 0051) und an die Teams eine
--     Benachrichtigung (push_ausgang, 0052) — höchstens eine pro Minute, Team und Baustelle.
--   - Live-Aktualisierung (0055): beide Tabellen in der Publikation supabase_realtime (RLS gilt auch dort).
-- Wiederholbar.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Wer darf den Chat einer Baustelle sehen?
-- ────────────────────────────────────────────────────────────────────────────────────────────

-- Ist oder war das Team auf dieser Baustelle? (eingeplant oder gemeldet — ohne Zeitgrenze)
create or replace function chat_team_auf_baustelle(p_team uuid, p_baustelle uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from jahresplan j where j.team_id = p_team and j.baustelle_id = p_baustelle)
      or exists (select 1 from tagesmeldung m where m.team_id = p_team and m.baustelle_id = p_baustelle);
$$;

-- Darf die angemeldete Sitzung den Chat dieser Baustelle sehen? Büro: jede Baustelle der Firma. Chefmonteur: wenn eines
-- seiner Teams dort ist oder war. Alle anderen Rollen (Monteur, Lagerist, ohne Rolle): nie.
create or replace function chat_darf(p_baustelle uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from baustelle b where b.id = p_baustelle and b.firma_id = aktuelle_firma())
     and (
       ist_buero()
       or (aktuelle_rolle() = 'chef' and exists (
             select 1 from team t
              where t.firma_id = aktuelle_firma() and t.chefmonteur_id = eigene_person()
                and chat_team_auf_baustelle(t.id, p_baustelle)))
     );
$$;

-- Darf die Sitzung im Namen dieses Teams schreiben/lesen? Büro (Teamgerät mit Firmen-Zugang): jedes aktive Team der
-- Firma; Chefmonteur: seine Teams. In jedem Fall muss das Team auf der Baustelle sein oder gewesen sein.
create or replace function chat_team_darf(p_team uuid, p_baustelle uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from team t
     where t.id = p_team and t.firma_id = aktuelle_firma()
       and (ist_buero() or (aktuelle_rolle() = 'chef' and t.chefmonteur_id = eigene_person()))
       and chat_team_auf_baustelle(t.id, p_baustelle));
$$;

-- Ist der Chat für die Firma eingeschaltet? (0061)
create or replace function chat_an(p_firma uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select f.funk_chat from firma f where f.id = p_firma), false);
$$;

revoke all on function chat_team_auf_baustelle(uuid, uuid) from public, anon;
revoke all on function chat_darf(uuid) from public, anon;
revoke all on function chat_team_darf(uuid, uuid) from public, anon;
revoke all on function chat_an(uuid) from public, anon;
grant execute on function chat_team_auf_baustelle(uuid, uuid) to authenticated, service_role;
grant execute on function chat_darf(uuid) to authenticated, service_role;
grant execute on function chat_team_darf(uuid, uuid) to authenticated, service_role;
grant execute on function chat_an(uuid) to authenticated, service_role;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Tabellen
-- ────────────────────────────────────────────────────────────────────────────────────────────

-- Eine Nachricht. `id` vergibt das Gerät (Warteschlange offline, mehrfaches Senden harmlos: on conflict do nothing).
-- Seite: 'buero' (Büro schreibt) oder 'team' (Chefmonteur/Teamgerät schreibt, mit team_id). Name des Teams und des
-- Absenders werden festgehalten — ein später umbenanntes oder gelöschtes Team ändert alte Nachrichten nicht.
create table if not exists chat_nachricht (
  id                uuid primary key default gen_random_uuid(),
  firma_id          uuid not null default aktuelle_firma() references firma(id) on delete cascade,
  -- Kein «on delete cascade»: eine Baustelle mit Chat lässt sich nicht löschen (Belege, Regel #8)
  baustelle_id      uuid not null references baustelle(id),
  seite             text not null check (seite in ('buero', 'team')),
  team_id           uuid references team(id) on delete set null,
  team_name         text check (length(team_name) <= 80),
  absender_konto    uuid default auth.uid() references auth.users(id) on delete set null,
  absender_person   uuid references mitarbeiter(id) on delete set null,
  absender_name     text check (length(absender_name) <= 80),
  art               text not null default 'text' check (art in ('text', 'foto', 'datei')),
  text              text check (length(text) <= 4000),
  datei_pfad        text check (length(datei_pfad) <= 300),
  datei_name        text check (length(datei_name) <= 200),
  datei_typ         text check (length(datei_typ) <= 120),
  datei_groesse     integer check (datei_groesse between 1 and 20971520),
  -- Auf dem Gerät geschrieben (offline: früher als erstellt_am); vom Auslöser auf die letzten 7 Tage begrenzt
  geschrieben_am    timestamptz not null default now(),
  erstellt_am       timestamptz not null default now(),
  zurueckgezogen_am timestamptz,
  constraint chat_nachricht_inhalt check (
       (art = 'text' and text is not null and length(btrim(text)) > 0 and datei_pfad is null)
    or (art in ('foto', 'datei') and datei_pfad is not null and datei_name is not null)),
  constraint chat_nachricht_team check ((seite = 'buero' and team_id is null) or seite = 'team')
);
create index if not exists chat_nachricht_baustelle_idx on chat_nachricht (baustelle_id, erstellt_am desc);
create index if not exists chat_nachricht_firma_idx on chat_nachricht (firma_id, erstellt_am desc);

comment on table chat_nachricht is 'Baustellen-Chat (0066, funk_chat): Büro ↔ Teams der Baustelle. Nie löschen, nur zurückziehen (5 Min., Absender).';

-- Unterlagen der Baustelle (Pläne, PDFs, Fotos vom Büro)
create table if not exists baustelle_unterlage (
  id               uuid primary key default gen_random_uuid(),
  firma_id         uuid not null default aktuelle_firma() references firma(id) on delete cascade,
  baustelle_id     uuid not null references baustelle(id),
  titel            text not null check (length(btrim(titel)) between 1 and 120),
  datei_pfad       text not null check (length(datei_pfad) <= 300),
  datei_name       text not null check (length(datei_name) <= 200),
  datei_typ        text check (length(datei_typ) <= 120),
  datei_groesse    integer not null check (datei_groesse between 1 and 20971520),
  von_konto        uuid default auth.uid() references auth.users(id) on delete set null,
  von_name         text check (length(von_name) <= 80),
  erstellt_am      timestamptz not null default now(),
  -- Alte Fassung eines Plans: ausblenden statt löschen. Das Team sieht ausgeblendete nicht mehr.
  ausgeblendet_am  timestamptz
);
create index if not exists baustelle_unterlage_baustelle_idx on baustelle_unterlage (baustelle_id, erstellt_am desc);

comment on table baustelle_unterlage is 'Unterlagen je Baustelle (0066, funk_chat): Büro legt ab, Chefmonteur liest. Nie löschen, nur ausblenden.';

-- Bis wann gelesen — je Zugang, Baustelle und Leser ('buero' oder die Kennung des Teams: ein Teamgerät mit
-- Firmen-Zugang liest für sein Team, derselbe Zugang am PC für das Büro)
create table if not exists chat_gelesen (
  konto        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  baustelle_id uuid not null references baustelle(id) on delete cascade,
  leser        text not null check (leser = 'buero' or leser ~ '^[0-9a-f-]{36}$'),
  gelesen_bis  timestamptz not null default now(),
  primary key (konto, baustelle_id, leser)
);

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Auslöser: Absender und Zeit aus der Sitzung, Schalter, Pfade
-- ────────────────────────────────────────────────────────────────────────────────────────────

create or replace function chat_nachricht_pruefen()
returns trigger
language plpgsql
-- Bewusst ohne «security definer»: current_user muss die Sitzung zeigen (authenticated), nicht den Eigentümer —
-- sonst greift der Schutz nie. Ohne Sitzung (chat_zurueckziehen, Fremdschlüssel) läuft er als Eigentümer.
security invoker
set search_path = public
as $$
declare
  f       uuid := (select b.firma_id from baustelle b where b.id = new.baustelle_id);
  demo    boolean := coalesce((select ist_demo from firma where id = f), false);
  sitzung boolean := current_user in ('authenticated', 'anon');
  person  uuid;
begin
  if tg_op = 'UPDATE' then
    -- Eine Sitzung ändert nie (zurückziehen läuft über chat_zurueckziehen, security definer). Ohne Sitzung: das
    -- Zurückziehen selbst und die Fremdschlüssel (Team/Person/Konto gelöscht → null; Name und Team-Name bleiben).
    if sitzung then
      raise exception 'Nachrichten bleiben, wie sie geschickt wurden.' using errcode = '42501';
    end if;
    if (to_jsonb(new) - array['zurueckgezogen_am', 'team_id', 'absender_person', 'absender_konto'])
       is distinct from (to_jsonb(old) - array['zurueckgezogen_am', 'team_id', 'absender_person', 'absender_konto'])
       or (new.team_id is distinct from old.team_id and new.team_id is not null)
       or (new.absender_person is distinct from old.absender_person and new.absender_person is not null)
       or (new.absender_konto is distinct from old.absender_konto and new.absender_konto is not null) then
      raise exception 'Nachrichten bleiben, wie sie geschickt wurden.' using errcode = '42501';
    end if;
    return new;
  end if;

  if f is null then raise exception 'Baustelle unbekannt' using errcode = '23503'; end if;
  new.firma_id := f;
  if not chat_an(f) then
    raise exception 'Der Baustellen-Chat ist für diese Firma nicht eingeschaltet.' using errcode = 'RPC10';
  end if;

  if sitzung and not (demo and ist_buero()) then
    -- Absender aus der Sitzung, Zeit vom Server (das Gerät liefert nur, wann geschrieben wurde)
    person := eigene_person();
    new.absender_konto := auth.uid();
    new.absender_person := person;
    new.absender_name := (select left(m.name, 80) from mitarbeiter m where m.id = person);
    new.erstellt_am := now();
    new.zurueckgezogen_am := null;
    new.geschrieben_am := greatest(least(coalesce(new.geschrieben_am, now()), now()), now() - interval '7 days');
    -- Seite und Team: der Chefmonteur schreibt immer als eines seiner Teams. Das Büro darf als Team schreiben — das
    -- Teamgerät meldet sich mit dem Firmen-Zugang an (Rolle Büro) und schreibt als das gewählte Team.
    if aktuelle_rolle() = 'chef' and new.seite <> 'team' then
      raise exception 'Der Chefmonteur schreibt als Team.' using errcode = '42501';
    end if;
    if new.seite = 'team' and (new.team_id is null or not chat_team_darf(new.team_id, new.baustelle_id)) then
      raise exception 'Dieses Team ist nicht auf der Baustelle eingeplant.' using errcode = '42501';
    end if;
  end if;
  if new.erstellt_am is null then new.erstellt_am := now(); end if;
  if new.geschrieben_am is null or new.geschrieben_am > new.erstellt_am then new.geschrieben_am := new.erstellt_am; end if;

  if new.seite = 'team' then
    if new.team_id is null then raise exception 'Team fehlt' using errcode = '23514'; end if;
    if not exists (select 1 from team t where t.id = new.team_id and t.firma_id = f) then
      raise exception 'Verweis auf eine andere Firma (chat_nachricht.team_id)' using errcode = '42501';
    end if;
    new.team_name := (select left(t.bezeichnung, 80) from team t where t.id = new.team_id);
  else
    new.team_id := null;
    new.team_name := null;
  end if;

  -- Datei nur im Ordner dieser Nachricht
  if new.datei_pfad is not null
     and new.datei_pfad not like 'baustellen/' || new.baustelle_id || '/chat/' || new.id || '/%' then
    raise exception 'Datei gehört nicht zu dieser Nachricht' using errcode = '42501';
  end if;
  if new.text is not null then new.text := btrim(new.text); end if;
  return new;
end;
$$;

drop trigger if exists chat_nachricht_pruefen on chat_nachricht;
create trigger chat_nachricht_pruefen before insert or update on chat_nachricht
  for each row execute function chat_nachricht_pruefen();

create or replace function baustelle_unterlage_pruefen()
returns trigger
language plpgsql
-- Bewusst ohne «security definer»: current_user muss die Sitzung zeigen (authenticated), nicht den Eigentümer —
-- sonst greift der Schutz nie. Ohne Sitzung (chat_zurueckziehen, Fremdschlüssel) läuft er als Eigentümer.
security invoker
set search_path = public
as $$
declare
  f       uuid := (select b.firma_id from baustelle b where b.id = new.baustelle_id);
  demo    boolean := coalesce((select ist_demo from firma where id = f), false);
  sitzung boolean := current_user in ('authenticated', 'anon');
begin
  if tg_op = 'UPDATE' then
    -- Nur ein- und ausblenden; Datei, Titel, Baustelle und Herkunft bleiben (ohne Sitzung: auch Konto gelöscht → null)
    if sitzung and (to_jsonb(new) - 'ausgeblendet_am') is distinct from (to_jsonb(old) - 'ausgeblendet_am') then
      raise exception 'Unterlagen bleiben, wie sie abgelegt wurden — nur ausblenden geht.' using errcode = '42501';
    end if;
    return new;
  end if;

  if f is null then raise exception 'Baustelle unbekannt' using errcode = '23503'; end if;
  new.firma_id := f;
  if not chat_an(f) then
    raise exception 'Der Baustellen-Chat ist für diese Firma nicht eingeschaltet.' using errcode = 'RPC10';
  end if;
  if sitzung and not demo then
    new.von_konto := auth.uid();
    new.von_name := (select left(m.name, 80) from mitarbeiter m where m.id = eigene_person());
    new.erstellt_am := now();
    new.ausgeblendet_am := null;
  end if;
  if new.datei_pfad not like 'baustellen/' || new.baustelle_id || '/unterlagen/' || new.id || '.%' then
    raise exception 'Datei gehört nicht zu dieser Unterlage' using errcode = '42501';
  end if;
  new.titel := btrim(new.titel);
  return new;
end;
$$;

drop trigger if exists baustelle_unterlage_pruefen on baustelle_unterlage;
create trigger baustelle_unterlage_pruefen before insert or update on baustelle_unterlage
  for each row execute function baustelle_unterlage_pruefen();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 4. Rechte (RLS) — nur Büro und Chefmonteur, nur eigene Firma
-- ────────────────────────────────────────────────────────────────────────────────────────────

alter table chat_nachricht enable row level security;
drop policy if exists chat_nachricht_lesen on chat_nachricht;
drop policy if exists chat_nachricht_neu on chat_nachricht;
create policy chat_nachricht_lesen on chat_nachricht for select to authenticated
  using (firma_id = aktuelle_firma() and aktuelle_rolle() in ('buero', 'chef') and chat_darf(baustelle_id));
create policy chat_nachricht_neu on chat_nachricht for insert to authenticated
  with check (firma_id = aktuelle_firma() and aktuelle_rolle() in ('buero', 'chef') and chat_darf(baustelle_id));
-- Kein Ändern, kein Löschen (Regel #8): zurückziehen über chat_zurueckziehen, Demo leeren über chat_demo_leeren
grant select, insert on chat_nachricht to authenticated;
revoke update, delete on chat_nachricht from authenticated;
revoke all on chat_nachricht from anon;

alter table baustelle_unterlage enable row level security;
drop policy if exists baustelle_unterlage_lesen on baustelle_unterlage;
drop policy if exists baustelle_unterlage_neu on baustelle_unterlage;
drop policy if exists baustelle_unterlage_aendern on baustelle_unterlage;
-- Das Team sieht ausgeblendete Unterlagen nicht mehr
create policy baustelle_unterlage_lesen on baustelle_unterlage for select to authenticated
  using (firma_id = aktuelle_firma() and aktuelle_rolle() in ('buero', 'chef') and chat_darf(baustelle_id)
         and (ist_buero() or ausgeblendet_am is null));
create policy baustelle_unterlage_neu on baustelle_unterlage for insert to authenticated
  with check (firma_id = aktuelle_firma() and ist_buero() and chat_darf(baustelle_id));
create policy baustelle_unterlage_aendern on baustelle_unterlage for update to authenticated
  using (firma_id = aktuelle_firma() and ist_buero())
  with check (firma_id = aktuelle_firma() and ist_buero());
grant select, insert, update on baustelle_unterlage to authenticated;
revoke delete on baustelle_unterlage from authenticated;
revoke all on baustelle_unterlage from anon;

alter table chat_gelesen enable row level security;
drop policy if exists chat_gelesen_lesen on chat_gelesen;
create policy chat_gelesen_lesen on chat_gelesen for select to authenticated using (konto = auth.uid());
grant select on chat_gelesen to authenticated;
revoke insert, update, delete on chat_gelesen from authenticated;
revoke all on chat_gelesen from anon;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 5. Funktionen für die App
-- ────────────────────────────────────────────────────────────────────────────────────────────

-- Zurückziehen: nur der Absender, nur innert 5 Minuten. Der Inhalt bleibt (Beleg).
create or replace function chat_zurueckziehen(p_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  n chat_nachricht;
begin
  select * into n from chat_nachricht where id = p_id and firma_id = aktuelle_firma() for update;
  if n.id is null or not chat_darf(n.baustelle_id) then
    raise exception 'Nachricht nicht gefunden' using errcode = 'P0002';
  end if;
  if n.absender_konto is distinct from auth.uid() then
    raise exception 'Nur wer geschrieben hat, kann zurückziehen.' using errcode = '42501';
  end if;
  if n.zurueckgezogen_am is not null then return n.zurueckgezogen_am; end if;
  if n.erstellt_am < now() - interval '5 minutes' then
    raise exception 'Zurückziehen geht nur in den ersten 5 Minuten.' using errcode = 'RPC11';
  end if;
  update chat_nachricht set zurueckgezogen_am = now() where id = p_id;
  return now();
end;
$$;

-- Gelesen bis jetzt — und die Chat-Einträge dieser Baustelle im Posteingang dieses Zugangs als gelesen (die nächste
-- Nachricht beginnt dort ein neues Bündel). p_team = null: als Büro, sonst für dieses Team.
create or replace function chat_gelesen_setzen(p_baustelle uuid, p_team uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_leser text := coalesce(p_team::text, 'buero');
begin
  if auth.uid() is null or not chat_darf(p_baustelle) then
    raise exception 'Kein Zugang zu diesem Chat' using errcode = '42501';
  end if;
  if p_team is null and not ist_buero() then
    raise exception 'Kein Zugang zu diesem Chat' using errcode = '42501';
  end if;
  if p_team is not null and not chat_team_darf(p_team, p_baustelle) then
    raise exception 'Kein Zugang zu diesem Chat' using errcode = '42501';
  end if;
  insert into chat_gelesen (konto, baustelle_id, leser, gelesen_bis) values (auth.uid(), p_baustelle, v_leser, now())
  on conflict (konto, baustelle_id, leser) do update set gelesen_bis = excluded.gelesen_bis;
  insert into posteingang_gelesen (eintrag_id, konto)
  select p.id, auth.uid() from posteingang p
   where p.firma_id = aktuelle_firma() and p.art = 'chat' and p.bezug_id = p_baustelle
     and ((p_team is null and p.an = 'buero') or (p.an = 'team' and p.team_id = p_team))
  on conflict do nothing;
end;
$$;

-- Übersicht für die Liste: je Baustelle die letzte Nachricht, ungelesen, Unterlagen.
--   p_team = null (Büro): Baustellen mit Nachrichten oder Unterlagen und die heute ±2 Wochen eingeplanten.
--   p_team (Teamgerät/Chefmonteur): Baustellen des Teams — eingeplant ±30 Tage, gemeldet in 30 Tagen oder mit Nachrichten.
-- Ungelesen = Nachrichten der anderen Seite (für ein Team auch die anderer Teams), nicht zurückgezogen, nicht von
-- diesem Zugang, nach «gelesen bis».
-- Rückgabe kann sich zwischen Fassungen ändern — dann geht «create or replace» nicht
drop function if exists chat_uebersicht(uuid);
create or replace function chat_uebersicht(p_team uuid default null)
returns table (
  baustelle_id uuid, konto_nr text, bezeichnung text, adresse text,
  letzte_am timestamptz, letzte_art text, letzte_text text, letzte_von text, letzte_seite text, letzte_zurueck boolean,
  ungelesen integer, nachrichten integer, unterlagen integer, eingeplant boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  f uuid := aktuelle_firma();
  v_leser text := coalesce(p_team::text, 'buero');
  h date := heute_ch();
begin
  if f is null or aktuelle_rolle() is null or aktuelle_rolle() not in ('buero', 'chef') then return; end if;
  if p_team is null and not ist_buero() then return; end if;
  if p_team is not null and not exists (
       select 1 from team t where t.id = p_team and t.firma_id = f
          and (ist_buero() or (aktuelle_rolle() = 'chef' and t.chefmonteur_id = eigene_person()))) then
    return;
  end if;
  return query
  with kandidaten as (
    select b.id from baustelle b
     where b.firma_id = f and (
       case when p_team is null then
              exists (select 1 from chat_nachricht n where n.baustelle_id = b.id)
           or exists (select 1 from baustelle_unterlage u where u.baustelle_id = b.id)
           or exists (select 1 from jahresplan j where j.baustelle_id = b.id and j.von <= h + 14 and j.bis >= h - 14)
       else chat_team_auf_baustelle(p_team, b.id) and (
              exists (select 1 from jahresplan j where j.baustelle_id = b.id and j.team_id = p_team and j.von <= h + 30 and j.bis >= h - 30)
           or exists (select 1 from tagesmeldung m where m.baustelle_id = b.id and m.team_id = p_team and m.datum >= h - 30)
           or exists (select 1 from chat_nachricht n where n.baustelle_id = b.id))
       end)
  )
  select b.id, b.konto_nr, b.bezeichnung, nullif(concat_ws(', ', b.strasse, nullif(concat_ws(' ', b.plz, b.ort), '')), ''),
         l.erstellt_am, l.art, l.text_kurz, l.von, l.seite, l.zurueck,
         coalesce((select count(*)::int from chat_nachricht n
                    where n.baustelle_id = b.id and n.zurueckgezogen_am is null
                      and n.absender_konto is distinct from auth.uid()
                      and (case when p_team is null then n.seite = 'team' else (n.seite = 'buero' or n.team_id is distinct from p_team) end)
                      and n.erstellt_am > coalesce((select g.gelesen_bis from chat_gelesen g
                                                     where g.konto = auth.uid() and g.baustelle_id = b.id and g.leser = v_leser), '-infinity'::timestamptz)), 0),
         coalesce((select count(*)::int from chat_nachricht n where n.baustelle_id = b.id), 0),
         coalesce((select count(*)::int from baustelle_unterlage u where u.baustelle_id = b.id and (p_team is null or u.ausgeblendet_am is null)), 0),
         exists (select 1 from jahresplan j where j.baustelle_id = b.id and (p_team is null or j.team_id = p_team) and j.von <= h and j.bis >= h)
    from kandidaten k
    join baustelle b on b.id = k.id
    left join lateral (
      select n.erstellt_am, n.art, n.seite, n.zurueckgezogen_am is not null as zurueck,
             case when n.zurueckgezogen_am is not null then null when n.art = 'text' then left(n.text, 140) else n.datei_name end as text_kurz,
             coalesce(case when n.seite = 'team' then n.team_name end, n.absender_name, 'Büro') as von
        from chat_nachricht n where n.baustelle_id = b.id order by n.erstellt_am desc limit 1) l on true
   order by l.erstellt_am desc nulls last, b.konto_nr
   limit 200;
end;
$$;

-- Demo-Firma: Chat und Unterlagen leeren (für «Demo laden» / «Alles leeren»). Dateien bleiben im Speicher liegen
-- (Löschen ist dort für alle gesperrt) — sie hängen an keiner Zeile mehr und sind darum für niemanden lesbar.
create or replace function chat_demo_leeren()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  f uuid := aktuelle_firma();
  n integer;
begin
  if f is null or not ist_buero() or not exists (select 1 from firma where id = f and ist_demo) then
    raise exception 'Nur in der Demo-Firma' using errcode = '42501';
  end if;
  delete from posteingang where firma_id = f and art = 'chat';
  delete from chat_gelesen g using baustelle b where b.id = g.baustelle_id and b.firma_id = f;
  delete from baustelle_unterlage where firma_id = f;
  delete from chat_nachricht where firma_id = f;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function chat_zurueckziehen(uuid) from public, anon;
revoke all on function chat_gelesen_setzen(uuid, uuid) from public, anon;
revoke all on function chat_uebersicht(uuid) from public, anon;
revoke all on function chat_demo_leeren() from public, anon;
grant execute on function chat_zurueckziehen(uuid) to authenticated;
grant execute on function chat_gelesen_setzen(uuid, uuid) to authenticated;
grant execute on function chat_uebersicht(uuid) to authenticated;
grant execute on function chat_demo_leeren() to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 6. Dateien: baustellen/<baustelle_id>/chat/… und …/unterlagen/…
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Fassung aus 0063 unverändert übernommen, dazu der Ordner 'baustellen'.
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
    -- baustellen/<baustelle_id>/chat/<nachricht_id>/<datei> und baustellen/<baustelle_id>/unterlagen/<id>.<endung>
    -- (0066) — wer den Chat der Baustelle sehen darf (Büro, Chefmonteur eines Teams der Baustelle). Monteur und Lagerist nie.
    when 'baustellen' then coalesce(aktuelle_rolle() in ('buero', 'chef'), false)
      and (storage.foldername(p_name))[3] in ('chat', 'unterlagen')
      and exists (
        select 1 from baustelle b
         where b.firma_id = aktuelle_firma()
           and b.id::text = (storage.foldername(p_name))[2]
           and chat_darf(b.id)
      )
    else false
  end;
$$;

-- Zusätzliche, einschränkende Regel fürs Hochladen in 'baustellen': nur mit eingeschaltetem Chat, Unterlagen nur das
-- Büro, im Chat nur in den Ordner einer Nachricht (chat/<id>/<datei>). Überschreiben und Löschen bleiben gesperrt (0020).
drop policy if exists anhaenge_baustellen_schreiben on storage.objects;
create policy anhaenge_baustellen_schreiben on storage.objects as restrictive
  for insert to authenticated
  with check (
    bucket_id <> 'anhaenge'
    or (storage.foldername(name))[1] is distinct from 'baustellen'
    or (chat_an(aktuelle_firma())
        and case (storage.foldername(name))[3]
              when 'unterlagen' then ist_buero() and coalesce(array_length(storage.foldername(name), 1), 0) = 3
              when 'chat' then coalesce(array_length(storage.foldername(name), 1), 0) = 4
              else false
            end)
  );

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 7. Posteingang und Benachrichtigung
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table posteingang drop constraint if exists posteingang_art_check;
alter table posteingang add constraint posteingang_art_check
  check (art in ('plan', 'korrektur', 'rueckfrage', 'bestaetigt', 'frist', 'abweichung', 'fehlt', 'nachtrag', 'chat'));

alter table push_ausgang drop constraint if exists push_ausgang_art_check;
alter table push_ausgang add constraint push_ausgang_art_check
  check (art in ('plan_morgen', 'plan_geaendert', 'chat'));

-- Ein Bündel je Baustelle und Empfänger: «3 neue Nachrichten», die letzte mit Absender. Gelesen (im Posteingang oder im
-- Chat, chat_gelesen_setzen) = abgeschlossen; die nächste Nachricht beginnt ein neues Bündel (wie 0051).
create or replace function chat_posteingang_buendel(p_firma uuid, p_an text, p_team uuid, p_baustelle uuid, p_kopf jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  schluessel text := 'chat:' || p_baustelle || ':' || coalesce(p_team::text, 'buero');
  e posteingang;
begin
  select * into e from posteingang where firma_id = p_firma and buendel = schluessel for update;
  if e.id is not null and exists (select 1 from posteingang_gelesen g where g.eintrag_id = e.id) then
    update posteingang set buendel = null where id = e.id;
    e := null;
  end if;
  if e.id is null then
    insert into posteingang (firma_id, an, team_id, art, bezug_id, buendel, inhalt)
    values (p_firma, p_an, p_team, 'chat', p_baustelle, schluessel, p_kopf || jsonb_build_object('anzahl', 1));
  else
    update posteingang
       set inhalt = inhalt || p_kopf || jsonb_build_object('anzahl', coalesce((inhalt ->> 'anzahl')::int, 0) + 1),
           geaendert_am = now()
     where id = e.id;
  end if;
end;
$$;
revoke all on function chat_posteingang_buendel(uuid, text, uuid, uuid, jsonb) from public, anon, authenticated;

-- Wer bekommt eine neue Nachricht? Die andere Seite: schreibt ein Team, das Büro und die übrigen aktuellen Teams;
-- schreibt das Büro, die aktuellen Teams. «Aktuell» = eingeplant von 14 Tagen zurück bis 14 Tage voraus oder in den
-- letzten 30 Tagen im Chat geschrieben — nicht jedes Team, das vor einem Jahr einmal dort war.
create or replace function chat_nach_neu()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kopf jsonb;
  h date := heute_ch();
  t record;
  titel text;
  zeile text;
  baustelle_name text;
begin
  begin
    baustelle_name := posteingang_baustelle(new.baustelle_id);
    zeile := case new.art when 'text' then left(new.text, 140) when 'foto' then 'Foto' else 'Datei: ' || new.datei_name end;
    kopf := jsonb_strip_nulls(jsonb_build_object(
      'baustelle', baustelle_name,
      'konto_nr', (select konto_nr from baustelle where id = new.baustelle_id),
      'von', coalesce(case when new.seite = 'team' then new.team_name end, new.absender_name, 'Büro'),
      'person', case when new.seite = 'team' then new.absender_name end,
      'text', zeile, 'nachricht_art', new.art, 'letzte_am', new.erstellt_am));

    if new.seite = 'team' then
      perform chat_posteingang_buendel(new.firma_id, 'buero', null, new.baustelle_id, kopf);
    end if;

    for t in
      select tm.id, tm.bezeichnung from team tm
       where tm.firma_id = new.firma_id and tm.aktiv
         and tm.id is distinct from new.team_id
         and (exists (select 1 from jahresplan j where j.team_id = tm.id and j.baustelle_id = new.baustelle_id
                        and j.von <= h + 14 and j.bis >= h - 14)
              or exists (select 1 from chat_nachricht n where n.team_id = tm.id and n.baustelle_id = new.baustelle_id
                           and n.erstellt_am > now() - interval '30 days'))
    loop
      perform chat_posteingang_buendel(new.firma_id, 'team', t.id, new.baustelle_id, kopf);
      -- Benachrichtigung aufs Teamgerät/Handy: nicht für nachträglich eingefügte (Demo) und höchstens eine pro Minute
      if new.erstellt_am > now() - interval '5 minutes'
         and exists (select 1 from push_abo a where a.team_id = t.id)
         and not exists (select 1 from push_ausgang p where p.team_id = t.id and p.art = 'chat' and p.bezug_id = new.baustelle_id
                           and p.erstellt_am > now() - interval '1 minute') then
        titel := left(baustelle_name, 60) || ' · Nachricht';
        insert into push_ausgang (firma_id, team_id, art, tag, titel, text, ziel, bezug_id)
        values (new.firma_id, t.id, 'chat', h, titel,
                left(coalesce(case when new.seite = 'team' then new.team_name end, new.absender_name, 'Büro') || ': ' || zeile, 180),
                '/chat/' || new.baustelle_id, new.baustelle_id);
        perform push_anstossen();
      end if;
    end loop;
  exception when others then
    raise warning 'Posteingang (chat): %', sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists chat_nach_neu on chat_nachricht;
create trigger chat_nach_neu after insert on chat_nachricht
  for each row execute function chat_nach_neu();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 8. Live-Aktualisierung (0055)
-- ────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['chat_nachricht', 'baustelle_unterlage'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
