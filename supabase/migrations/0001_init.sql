-- 현장 대시보드: 클라우드 저장 (1단계)
-- 모든 기록을 한 표(records)에 종류(kind)별 JSON으로 저장한다.
-- 앱은 PC에 먼저 저장하고, 연결되면 바뀐 것만 올리고(upsert) 받는다(pull).

-- 구성원과 권한: owner(소유자) / editor(입력 담당) / viewer(보기 전용)
create table if not exists public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  email text,
  created_at timestamptz not null default now()
);
alter table public.members enable row level security;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.members where user_id = auth.uid()
$$;

-- 첫 가입자만 소유자가 된다. 이미 소유자가 있으면 아무 일도 하지 않는다.
create or replace function public.claim_owner() returns text
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if auth.uid() is null then return null; end if;
  select role into r from public.members where user_id = auth.uid();
  if r is not null then return r; end if;
  lock table public.members in exclusive mode;
  if not exists (select 1 from public.members) then
    insert into public.members (user_id, role, email)
    values (auth.uid(), 'owner', (select email from auth.users where id = auth.uid()));
    return 'owner';
  end if;
  return null;
end $$;
revoke all on function public.claim_owner() from public, anon;
grant execute on function public.claim_owner() to authenticated;
revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using (user_id = auth.uid() or public.my_role() = 'owner');
drop policy if exists members_owner_write on public.members;
create policy members_owner_write on public.members for all to authenticated
  using (public.my_role() = 'owner') with check (public.my_role() = 'owner');

-- 기록
create table if not exists public.records (
  kind text not null,
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null,               -- 기기에서 바꾼 시각
  server_at timestamptz not null default clock_timestamp(), -- 서버에 들어온 시각(받아오기 기준)
  updated_by uuid default auth.uid(),
  primary key (kind, id)
);
create index if not exists records_server_at on public.records (server_at);
alter table public.records enable row level security;

create or replace function public.records_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  -- 나중에 저장한 것이 이긴다: 더 오래된 변경이 늦게 도착하면 무시
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return old;
  end if;
  new.server_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records
  for each row execute function public.records_touch();

-- 금액이 들어 있는 종류는 소유자만 (안정성 설계: 금액 정보는 소유자만)
create or replace function public.is_money_kind(k text) returns boolean
language sql immutable set search_path = public as $$ select k in ('materials', 'workers', 'timesheets', 'cash', 'bills') $$;

drop policy if exists records_read on public.records;
create policy records_read on public.records for select to authenticated
  using (public.my_role() = 'owner' or (public.my_role() in ('editor', 'viewer') and not public.is_money_kind(kind)));
drop policy if exists records_insert on public.records;
create policy records_insert on public.records for insert to authenticated
  with check (public.my_role() = 'owner' or (public.my_role() = 'editor' and not public.is_money_kind(kind)));
drop policy if exists records_update on public.records;
create policy records_update on public.records for update to authenticated
  using (public.my_role() = 'owner' or (public.my_role() = 'editor' and not public.is_money_kind(kind)))
  with check (public.my_role() = 'owner' or (public.my_role() = 'editor' and not public.is_money_kind(kind)));
-- 삭제는 행을 지우지 않고 deleted=true 로 표시(다른 기기에도 지워졌다고 알리기 위해)

-- 파일(사진, 기성 양식): 비공개 저장소
insert into storage.buckets (id, name, public) values ('files', 'files', false)
  on conflict (id) do nothing;
drop policy if exists files_read on storage.objects;
create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and (public.my_role() = 'owner' or (public.my_role() in ('editor', 'viewer') and (storage.foldername(name))[1] = 'photo')));
drop policy if exists files_write on storage.objects;
create policy files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (public.my_role() = 'owner' or (public.my_role() = 'editor' and (storage.foldername(name))[1] = 'photo')));
drop policy if exists files_update on storage.objects;
create policy files_update on storage.objects for update to authenticated
  using (bucket_id = 'files' and public.my_role() = 'owner');
drop policy if exists files_delete on storage.objects;
create policy files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'files' and public.my_role() = 'owner');
