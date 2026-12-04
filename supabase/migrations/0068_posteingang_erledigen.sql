-- 0068 · Posteingang: «Als erledigt markieren» (T-24, Konzept A, Amir 04.12.2026)
--
-- Bisher setzte nur die Datenbank `erledigt_am` (Rückfrage beantwortet, Frist bestätigt, Nachtrag neu gesendet …).
-- Jetzt kann auch ein Mensch einen Eintrag in der Vorschau erledigen — und das mit «Rückgängig» zurücknehmen.
--
--   erledigt_von   wer gedrückt hat; null = von der Datenbank erledigt (das bleibt erledigt, kein «Rückgängig»).
--   posteingang_erledigen(p_ids uuid[])   setzt erledigt_am/erledigt_von für die offenen davon, schliesst ein offenes
--                                          Bündel ab (die nächste Änderung beginnt ein neues, wie nach «gelesen»).
--   posteingang_wieder_offen(p_id uuid)   nimmt eine Erledigung von Hand zurück (nur, wenn erledigt_von gesetzt).
--
-- Rechte: genau die Einträge, die der Aufrufer nach `posteingang_lesen` (0051) sehen darf — eigene Firma; Büro alles der
-- Firma, Chefmonteur seine Teams und die eigenen, Monteur die eigenen; Lagerist nichts (0064). Nie eine fremde Firma,
-- nie ein anderes Team. Die Tabelle selbst bleibt für authenticated ohne Schreibrecht.
-- Wiederholbar. Fehler-Code bei fehlendem Recht: keine Ausnahme, es wird einfach nichts geändert (0 / false).

alter table posteingang add column if not exists erledigt_von uuid references auth.users(id) on delete set null;

-- Dieselbe Regel wie die Policy `posteingang_lesen` (0051) + `posteingang_nicht_lager` (0064), als Funktion für die RPCs.
create or replace function posteingang_darf(p posteingang)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and p.firma_id = aktuelle_firma()
     and aktuelle_rolle() is distinct from 'lager'
     and (
          ist_buero()
       or (p.an = 'team' and aktuelle_rolle() = 'chef'
           and exists (select 1 from team t where t.id = p.team_id and t.chefmonteur_id = eigene_person()))
       or (p.an = 'person' and p.mitarbeiter_id = eigene_person())
     );
$$;
revoke all on function posteingang_darf(posteingang) from public, anon, authenticated;

create or replace function posteingang_erledigen(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if auth.uid() is null then return 0; end if;
  update posteingang p
     set erledigt_am = now(), erledigt_von = auth.uid(), buendel = null
   where p.id = any(coalesce(p_ids, '{}'::uuid[]))
     and p.erledigt_am is null
     and posteingang_darf(p);
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function posteingang_wieder_offen(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if auth.uid() is null then return false; end if;
  update posteingang p
     set erledigt_am = null, erledigt_von = null
   where p.id = p_id
     and p.erledigt_am is not null
     and p.erledigt_von is not null      -- von der Datenbank erledigt bleibt erledigt
     and posteingang_darf(p);
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

revoke all on function posteingang_erledigen(uuid[]) from public, anon;
revoke all on function posteingang_wieder_offen(uuid) from public, anon;
grant execute on function posteingang_erledigen(uuid[]) to authenticated;
grant execute on function posteingang_wieder_offen(uuid) to authenticated;

notify pgrst, 'reload schema';
