-- MySupply : base de données du compte (à coller UNE FOIS dans Supabase : « SQL Editor » → « New query » → coller → « Run »).
-- Ce fichier ne contient aucun secret. Il peut être relancé sans danger (il ne recrée pas ce qui existe déjà).
--
-- Une seule table : `sync_rows`, une ligne par élément de progression (une leçon, un jour d'XP, un favori, un badge…).
-- Chacun ne peut lire, écrire ou supprimer QUE ses propres lignes (Row Level Security).

-- ───────────────────────── 1. La table ─────────────────────────
create table if not exists public.sync_rows (
  -- à qui appartient la ligne ; supprimé automatiquement avec le compte
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  -- table de l'appli (activity, lessons…) et clé de la ligne dans cette table
  tbl        text        not null check (tbl in ('activity', 'lessons', 'workshop', 'english', 'rvLots', 'rvProgress', 'seen', 'badges', 'favorites')),
  key        text        not null check (char_length(key) between 1 and 300),
  -- le contenu de la ligne (null seulement pour une suppression)
  data       jsonb,
  deleted    boolean     not null default false,
  -- heure du serveur (jamais celle de l'appareil) : sert à ne récupérer que les nouveautés
  updated_at timestamptz not null default now(),
  primary key (user_id, tbl, key),
  check (deleted or data is not null),
  -- une ligne ne dépasse pas 1,5 Mo (un gros lot de révisions tient largement)
  check (data is null or octet_length(data::text) <= 1500000)
);

create index if not exists sync_rows_user_updated on public.sync_rows (user_id, updated_at);

-- À chaque écriture, l'heure est fixée par le serveur
create or replace function public.sync_rows_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists sync_rows_touch on public.sync_rows;
create trigger sync_rows_touch
  before insert or update on public.sync_rows
  for each row execute function public.sync_rows_touch();

-- ───────────────────────── 2. Sécurité : Row Level Security ─────────────────────────
alter table public.sync_rows enable row level security;

-- Personne de non connecté n'a le moindre accès
revoke all on public.sync_rows from anon;
revoke all on public.sync_rows from public;
grant select, insert, update, delete on public.sync_rows to authenticated;

-- `(select auth.uid())` : identifiant de la personne connectée, calculé une seule fois par requête
drop policy if exists "sync_rows_select_own" on public.sync_rows;
create policy "sync_rows_select_own" on public.sync_rows
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "sync_rows_insert_own" on public.sync_rows;
create policy "sync_rows_insert_own" on public.sync_rows
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "sync_rows_update_own" on public.sync_rows;
create policy "sync_rows_update_own" on public.sync_rows
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "sync_rows_delete_own" on public.sync_rows;
create policy "sync_rows_delete_own" on public.sync_rows
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ───────────────────────── 3. Suppression du compte ─────────────────────────
-- Appelée par le bouton « Supprimer mon compte » : supprime le compte de la personne connectée (et seulement le sien),
-- ce qui supprime aussi, en cascade, toutes ses lignes de `sync_rows`.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Non connecté';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public;
revoke all on function public.delete_my_account() from anon;
grant execute on function public.delete_my_account() to authenticated;
