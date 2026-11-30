-- Row-level security for Supabase deployments.
--
-- The application never queries Postgres from the browser. It connects from the
-- server with a privileged role (DATABASE_URL) and enforces organization,
-- location, role and customer isolation in lib/services + route guards.
--
-- Supabase also exposes tables through PostgREST to the `anon` and
-- `authenticated` roles. This script enables RLS on every public table with NO
-- permissive policies, so those roles can read/write nothing (deny-by-default).
-- Apply after migrations:  psql "$DATABASE_URL" -f supabase/rls.sql
--
-- If you later add browser-side Supabase queries, add narrowly scoped policies
-- (e.g. customers reading their own rows via auth.uid() mapped to users.id).

do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
    execute format('alter table public.%I force row level security', r.tablename);
    execute format('revoke all on public.%I from anon, authenticated', r.tablename);
  end loop;
end $$;

-- The server role used in DATABASE_URL must bypass RLS (table owner or BYPASSRLS).
-- Example: alter role tintit_app bypassrls;
