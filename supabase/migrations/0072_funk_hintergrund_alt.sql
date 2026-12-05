-- 0072 · Zusatzfunktion «Klassischer Hintergrund» (T-40, 05.12.2026)
--
-- Seit T-34 (Konzept A) ist der Seitengrund für alle ruhig grau. Amir 05.12.2026: «bitte bei Arbnor, also Gerüst GmbH,
-- Hintergrund wie früher machen, sonst gleich lassen wie jetzt.» Früher = der Grund vor T-34: roter und bernsteinfarbener
-- Schleier oben, ein feiner 44-px-Raster, der nach unten ausblendet. Ein Schalter je Firma nach dem Muster der übrigen
-- Zusatzfunktionen (0061, 0070), Standard aus — alles andere (Karten, Knöpfe, Menü) bleibt Konzept A.
--
--   funk_hintergrund_alt   Seitengrund wie vor T-34 (Schleier + Raster), in allen Ansichten der Firma, auch Teamgerät
--                          und Handy. Die Kundenlinks /b/ und /n/ bleiben ruhig (die sieht der Kunde, nicht die Firma).
--
-- Wer darf umschalten: wie 0061/0070 — bei echten Firmen nur PureFlow per SQL, in der Demo-Firma (`ist_demo`) auch das
-- Büro. `firma_schutz` wird darum unverändert aus 0070 übernommen und um die neue Spalte ergänzt.
--
-- Eingeschaltet wird der Schalter nur für die Gerüst GmbH — und nur beim ersten Lauf (wenn die Spalte neu angelegt
-- wird); ein zweiter Lauf lässt einen inzwischen umgestellten Schalter, wie er ist. Wiederholbar.
--
-- Auswahl der Gerüst GmbH: über den Namen, so wie 0019, 0021, 0033 und 0034 sie finden — eine feste UUID gibt es nicht
-- (sie entstand beim Einspielen von 0019). Der Name ist eindeutig (`firma.name unique`, 0019) und nur PureFlow ändert
-- ihn (`firma_schutz`). Zur Sicherheit zusätzlich Mail-Domain `geruest.ch` (0034) und keine Demo-Firma: passt eines
-- davon nicht, wird nichts eingeschaltet (dann von Hand per SQL nachholen), statt eine falsche Firma zu treffen.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Der Schalter (Gerüst GmbH: beim ersten Lauf an)
-- ────────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'firma' and column_name = 'funk_hintergrund_alt'
  ) then
    alter table firma add column funk_hintergrund_alt boolean not null default false;
    -- firma_schutz (0070) kennt die Spalte noch nicht — ein Update als postgres ist ohnehin erlaubt
    update firma set funk_hintergrund_alt = true
     where name = 'Gerüst GmbH' and mail_domain = 'geruest.ch' and not ist_demo;
  end if;
end;
$$;

comment on column firma.funk_hintergrund_alt is 'Zusatzfunktion: Seitengrund wie vor T-34 (roter Schleier + Raster). Setzt nur PureFlow, ausser in der Demo-Firma (0072).';

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Schutz: Fassung aus 0070 unverändert übernommen, dazu funk_hintergrund_alt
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
  -- Zusatzfunktionen (0061, 0070, 0072): bei echten Firmen nur PureFlow, in der Demo-Firma auch das Büro.
  -- old.ist_demo, weil ist_demo selbst oben schon gesperrt ist.
  if current_user in ('authenticated', 'anon') and not old.ist_demo and (
       new.funk_unterschrift    is distinct from old.funk_unterschrift
    or new.funk_nachtrag        is distinct from old.funk_nachtrag
    or new.funk_material        is distinct from old.funk_material
    or new.funk_serien          is distinct from old.funk_serien
    or new.funk_chat            is distinct from old.funk_chat
    or new.funk_standort        is distinct from old.funk_standort
    or new.funk_leitstand       is distinct from old.funk_leitstand
    or new.funk_hintergrund_alt is distinct from old.funk_hintergrund_alt
  ) then
    raise exception 'Zusatzfunktionen stellt nur PureFlow ein.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists firma_schutz on firma;
create trigger firma_schutz before update on firma for each row execute function firma_schutz();

notify pgrst, 'reload schema';
