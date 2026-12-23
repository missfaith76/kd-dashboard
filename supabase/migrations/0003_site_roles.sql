-- 현장별 권한 (12-23 사용자 확인)
-- 전체 권한: owner(소유자, 모든 현장 금액까지) / manager(법인장, 현장을 새로 만들 수 있음) / staff(배정된 현장만)
-- 현장 권한(site_members): manager(그 현장 전부, 금액 포함) / editor(입력, 금액 안 보임) / viewer(보기만, 금액 안 보임)
-- 현장을 만든 사람은 자동으로 그 현장의 manager.

alter table public.members drop constraint if exists members_role_check;
update public.members set role = 'staff' where role in ('editor', 'viewer');
alter table public.members add constraint members_role_check check (role in ('owner', 'manager', 'staff'));

create table if not exists public.site_members (
  site_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('manager', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (site_id, user_id)
);
alter table public.site_members enable row level security;

-- 기록에 현장 표시
alter table public.records add column if not exists site_id text;
update public.records set site_id = case when kind = 'sites' then id else data->>'siteId' end where site_id is null;
create index if not exists records_site on public.records (site_id);

create or replace function public.site_role(s text) returns text
language sql stable security definer set search_path = public as $$
  select case when public.my_role() = 'owner' then 'owner'
    else (select role from public.site_members where site_id = s and user_id = auth.uid()) end
$$;
revoke all on function public.site_role(text) from public, anon;
grant execute on function public.site_role(text) to authenticated;

create or replace function public.can_read(k text, s text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.my_role() is null then false
    when public.my_role() = 'owner' then true
    when k = 'settings' then true
    else coalesce(public.site_role(s) = 'manager' or (public.site_role(s) in ('editor', 'viewer') and not public.is_money_kind(k)), false)
  end
$$;
create or replace function public.can_write(k text, s text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.my_role() is null then false
    when public.my_role() = 'owner' then true
    when k = 'settings' then public.my_role() = 'manager' or exists (select 1 from public.site_members where user_id = auth.uid() and role in ('manager', 'editor'))
    else coalesce(public.site_role(s) = 'manager' or (public.site_role(s) = 'editor' and not public.is_money_kind(k)), false)
  end
$$;
revoke all on function public.can_read(text, text) from public, anon;
revoke all on function public.can_write(text, text) from public, anon;
grant execute on function public.can_read(text, text) to authenticated;
grant execute on function public.can_write(text, text) to authenticated;

drop policy if exists records_read on public.records;
create policy records_read on public.records for select to authenticated using (public.can_read(kind, site_id));
drop policy if exists records_insert on public.records;
create policy records_insert on public.records for insert to authenticated
  with check (
    public.can_write(kind, site_id)
    -- 법인장이 새 현장을 만들 때 (아직 그 현장 권한이 없음)
    or (kind = 'sites' and site_id = id and public.my_role() = 'manager'
        and not exists (select 1 from public.site_members sm where sm.site_id = records.id))
  );
drop policy if exists records_update on public.records;
create policy records_update on public.records for update to authenticated
  using (public.can_write(kind, site_id)) with check (public.can_write(kind, site_id));

-- 현장을 새로 만든 사람(소유자 제외)은 그 현장의 manager
create or replace function public.records_new_site() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'sites' and public.my_role() in ('manager', 'staff') then
    insert into public.site_members (site_id, user_id, role) values (new.id, auth.uid(), 'manager')
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists records_new_site on public.records;
create trigger records_new_site after insert on public.records
  for each row execute function public.records_new_site();

-- 현장 권한 보기: 소유자는 전부, 나머지는 자기 것과 자기가 manager 인 현장
drop policy if exists site_members_read on public.site_members;
create policy site_members_read on public.site_members for select to authenticated
  using (public.my_role() = 'owner' or user_id = auth.uid() or public.site_role(site_id) = 'manager');

-- 파일: photo/<id>.jpg, tpl/<siteId>/... → 사진은 현장 구분이 없어 권한 있는 사람이면 읽기, 양식은 그 현장 manager
drop policy if exists files_read on storage.objects;
create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.my_role() is not null and (
    (storage.foldername(name))[1] = 'photo'
    or public.my_role() = 'owner'
    or ((storage.foldername(name))[1] = 'tpl' and public.site_role((storage.foldername(name))[2]) = 'manager')));
drop policy if exists files_write on storage.objects;
create policy files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and public.my_role() is not null and (
    public.my_role() = 'owner'
    or ((storage.foldername(name))[1] = 'photo' and (public.my_role() = 'manager' or exists (select 1 from public.site_members where user_id = auth.uid() and role in ('manager', 'editor'))))
    or ((storage.foldername(name))[1] = 'tpl' and public.site_role((storage.foldername(name))[2]) = 'manager')));
drop policy if exists files_update on storage.objects;
create policy files_update on storage.objects for update to authenticated
  using (bucket_id = 'files' and (public.my_role() = 'owner'
    or ((storage.foldername(name))[1] = 'tpl' and public.site_role((storage.foldername(name))[2]) = 'manager')));
drop policy if exists files_delete on storage.objects;
create policy files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (public.my_role() = 'owner' or (storage.foldername(name))[1] = 'photo' and public.my_role() is not null));

-- 내 권한 한 번에 (앱 시작 시)
create or replace function public.my_access() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'role', public.my_role(),
    'sites', coalesce((select json_object_agg(site_id, role) from public.site_members where user_id = auth.uid()), '{}'::json))
$$;
revoke all on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

-- 관리: 가입자 목록 (소유자·법인장)
drop function if exists public.list_users();
create or replace function public.list_users()
returns table (user_id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz, role text, sites json)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager') or public.my_role() is null then
    raise exception 'owner only' using errcode = '42501';
  end if;
  return query
    select u.id, u.email::text, u.created_at, u.last_sign_in_at, m.role,
      coalesce((select json_object_agg(sm.site_id, sm.role) from public.site_members sm
                where sm.user_id = u.id and (public.my_role() = 'owner' or public.site_role(sm.site_id) = 'manager')), '{}'::json)
    from auth.users u left join public.members m on m.user_id = u.id
    order by (m.role is null) desc, u.created_at;
end $$;

-- 전체 권한 주기/회수 (소유자만): manager / staff / null
drop function if exists public.set_role(uuid, text);
create or replace function public.set_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'owner' then raise exception 'owner only' using errcode = '42501'; end if;
  if target = auth.uid() then raise exception '자기 권한은 바꿀 수 없습니다'; end if;
  if new_role is null then
    delete from public.site_members where user_id = target;
    delete from public.members where user_id = target;
  elsif new_role in ('manager', 'staff') then
    insert into public.members (user_id, role, email) values (target, new_role, (select email from auth.users where id = target))
    on conflict (user_id) do update set role = excluded.role;
  else
    raise exception '알 수 없는 권한: %', new_role;
  end if;
end $$;

-- 현장 권한 주기/회수 (소유자, 또는 그 현장의 manager): manager / editor / viewer / null
create or replace function public.set_site_role(site text, target uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.site_role(site) not in ('owner', 'manager') or public.site_role(site) is null then
    raise exception '이 현장의 권한을 바꿀 수 없습니다' using errcode = '42501';
  end if;
  if target = auth.uid() and public.my_role() <> 'owner' then raise exception '자기 권한은 바꿀 수 없습니다'; end if;
  if new_role is null then
    delete from public.site_members where site_id = site and user_id = target;
  elsif new_role in ('manager', 'editor', 'viewer') then
    insert into public.members (user_id, role, email) values (target, 'staff', (select email from auth.users where id = target))
    on conflict (user_id) do nothing;
    insert into public.site_members (site_id, user_id, role) values (site, target, new_role)
    on conflict (site_id, user_id) do update set role = excluded.role;
  else
    raise exception '알 수 없는 권한: %', new_role;
  end if;
end $$;
revoke all on function public.list_users() from public, anon;
grant execute on function public.list_users() to authenticated;
revoke all on function public.set_role(uuid, text) from public, anon;
grant execute on function public.set_role(uuid, text) to authenticated;
revoke all on function public.set_site_role(text, uuid, text) from public, anon;
grant execute on function public.set_site_role(text, uuid, text) to authenticated;

-- 앱이 site_id 를 안 보내도 data.siteId 로 채운다(지운 기록은 앱이 보낸다)
create or replace function public.records_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return old;
  end if;
  if new.site_id is null then
    new.site_id := case when new.kind = 'sites' then new.id else new.data->>'siteId' end;
  end if;
  if new.site_id is null and tg_op = 'UPDATE' then
    new.site_id := old.site_id;
  end if;
  new.server_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end $$;
