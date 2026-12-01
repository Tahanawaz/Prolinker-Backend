-- =============================================================================
-- 0010 · Super admin, audit log, worker search & dashboard RPCs
--
-- New functions are private by default (see default privileges in 0008), so
-- every grant below is explicit.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Role helper: platform owner
-- ---------------------------------------------------------------------------
create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_user_role() = 'super_admin', false);
$$;

-- ---------------------------------------------------------------------------
-- Keep profiles.email in sync when a user changes their login email
-- ---------------------------------------------------------------------------
create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
     set email = nullif(lower(btrim(coalesce(new.email, ''))), '')
   where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.sync_profile_email();

-- ---------------------------------------------------------------------------
-- audit_logs — append-only record of privileged actions
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid references public.profiles (id) on delete set null,
  action       text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  target_type  text not null check (char_length(target_type) <= 40),
  target_id    uuid,
  metadata     jsonb not null default '{}'::jsonb,
  ip_address   inet,
  created_at   timestamptz not null default now()
);

comment on table public.audit_logs is 'Who did what to whom. Written by the API (service role) only; never updated or deleted.';

create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);
create index audit_logs_target_idx on public.audit_logs (target_type, target_id);

create or replace function public.prevent_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'AUDIT_LOG_IMMUTABLE' using errcode = '42501';
end;
$$;

create trigger prevent_audit_mutation
  before update or delete on public.audit_logs
  for each row execute function public.prevent_audit_mutation();

alter table public.audit_logs enable row level security;

create policy audit_logs_select_super_admin on public.audit_logs
  for select to authenticated
  using ((select public.is_super_admin()));

-- ---------------------------------------------------------------------------
-- search_workers — public directory search in ONE round trip.
-- Uses the safe public view (no CNIC / documents) and the indexed
-- worker_categories(category_id, worker_id) for category filters.
-- ---------------------------------------------------------------------------
create or replace function public.search_workers(
  p_category_id     uuid default null,
  p_city            text default null,
  p_min_rating      numeric default null,
  p_tevta_only      boolean default false,
  p_available_only  boolean default false,
  p_search          text default null,
  p_limit           integer default 20,
  p_offset          integer default 0
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with filtered as (
    select v.*
      from public.worker_public_profiles v
     where (p_category_id is null or exists (
              select 1 from public.worker_categories wc
               where wc.worker_id = v.profile_id and wc.category_id = p_category_id))
       and (p_city is null or lower(v.city) = lower(btrim(p_city)))
       and (p_min_rating is null or v.avg_rating >= p_min_rating)
       and (not coalesce(p_tevta_only, false) or v.tevta_certified)
       and (not coalesce(p_available_only, false) or v.is_available)
       and (p_search is null
            or strpos(lower(v.full_name), lower(btrim(p_search))) > 0
            or strpos(lower(array_to_string(v.skills, ' ')), lower(btrim(p_search))) > 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'items', coalesce((
      select jsonb_agg(to_jsonb(page))
        from (
          select *
            from filtered
           -- TEVTA-verified workers get search priority, then quality signals.
           order by tevta_certified desc, avg_rating desc, total_jobs desc, profile_id
           limit least(greatest(coalesce(p_limit, 20), 1), 100)
          offset greatest(coalesce(p_offset, 0), 0)
        ) page
    ), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------------
-- Dashboard aggregates (single round trip each)
-- ---------------------------------------------------------------------------
create or replace function public.admin_dashboard_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'usersByRole', coalesce((
      select jsonb_object_agg(role, total)
        from (select role, count(*) as total from public.profiles group by role) s), '{}'::jsonb),
    'activeUsers', (select count(*) from public.profiles where is_active),
    'newUsersLast30Days', (select count(*) from public.profiles where created_at > now() - interval '30 days'),
    'workersByVerification', coalesce((
      select jsonb_object_agg(verification_status, total)
        from (select verification_status, count(*) as total from public.workers group by verification_status) s), '{}'::jsonb),
    'tevtaCertifiedWorkers', (select count(*) from public.workers where tevta_certified),
    'bookingsByStatus', coalesce((
      select jsonb_object_agg(status, total)
        from (select status, count(*) as total from public.bookings group by status) s), '{}'::jsonb),
    'revenue', (
      select jsonb_build_object(
        'gross', coalesce(sum(amount), 0),
        'commission', coalesce(sum(commission_amount), 0),
        'workerPayouts', coalesce(sum(worker_amount), 0),
        'emergencyFundContributions', coalesce(sum(emergency_fund_amount), 0))
        from public.payments where status = 'paid'),
    'emergencyFundBalance', (
      select coalesce(sum(case when type = 'contribution' then amount else -amount end), 0)
        from public.emergency_fund_transactions),
    'pendingFundRequests', (select count(*) from public.emergency_fund_requests where status = 'pending'),
    'openComplaints', (select count(*) from public.complaints where status in ('open', 'in_review'))
  );
$$;

create or replace function public.user_booking_stats(p_user_id uuid, p_as public.user_role)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(status, total), '{}'::jsonb)
    from (
      select status, count(*) as total
        from public.bookings
       where (p_as = 'worker' and worker_id = p_user_id)
          or (p_as = 'customer' and customer_id = p_user_id)
       group by status
    ) s;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
grant execute on function public.is_super_admin() to anon, authenticated, service_role;
grant execute on function public.search_workers(uuid, text, numeric, boolean, boolean, text, integer, integer)
  to anon, authenticated, service_role;
grant execute on function public.admin_dashboard_stats() to service_role;
grant execute on function public.user_booking_stats(uuid, public.user_role) to service_role;

grant select on public.audit_logs to authenticated;
grant all on public.audit_logs to service_role;
