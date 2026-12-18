-- Cuentas de Casa RV · tabla de gastos para Supabase
-- Va en el MISMO proyecto que Menú de Casa RV y reutiliza su hogar (mc_households / mc_members),
-- así que quienes ya están en la casa del menú ven las mismas cuentas sin volver a invitarse.
-- Pégalo completo en Supabase → SQL Editor → New query → Run. Se puede correr más de una vez.
-- Requiere que antes se haya corrido supabase.sql de Menú de Casa RV (crea mc_is_member).

-- Documentos JSON del hogar: g/<id> (cada gasto o pago) y meta/people (nombres de los dos)
create table if not exists public.cc_docs (
  household_id text not null references public.mc_households on delete cascade,
  path text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (household_id, path)
);

alter table public.cc_docs enable row level security;

-- Solo los miembros del hogar leen y escriben sus cuentas
drop policy if exists cc_docs_all on public.cc_docs;
create policy cc_docs_all on public.cc_docs for all to authenticated
  using (public.mc_is_member(household_id)) with check (public.mc_is_member(household_id));

grant select, insert, update, delete on public.cc_docs to authenticated;

-- Cambios en tiempo real (lo que anota uno aparece al instante en el teléfono del otro)
alter table public.cc_docs replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.cc_docs;
exception when duplicate_object then null; end $$;
