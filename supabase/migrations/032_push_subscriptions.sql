-- Abonnements aux notifications du téléphone (Web Push). Une ligne par
-- navigateur. L'écriture passe par une Server Action et le client
-- service-role (réattribution d'un appareil partagé). La RLS couvre un accès
-- direct : un joueur ne voit que ses lignes. La suppression de compte
-- anonymise public.users sans la supprimer, donc src/lib/account.ts retire
-- ces lignes explicitement ; le ON DELETE CASCADE couvre un vrai DELETE.

create table public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_https check (
    endpoint like 'https://%' and char_length(endpoint) <= 2000
  ),
  constraint push_subscriptions_p256dh_longueur check (char_length(p256dh) between 16 and 200),
  constraint push_subscriptions_auth_longueur check (char_length(auth) between 8 and 200)
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
alter table public.push_subscriptions force row level security;

revoke all on table public.push_subscriptions from anon, public;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;
grant all on table public.push_subscriptions to service_role;
grant usage, select on sequence public.push_subscriptions_id_seq to authenticated, service_role;

create policy "Un joueur gère ses abonnements de notification"
  on public.push_subscriptions
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
