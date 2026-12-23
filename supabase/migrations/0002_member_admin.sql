-- 소유자가 앱에서 직원 권한을 주고 바꾸고 회수한다.

-- 가입한 사람 전체(권한 없는 사람 포함). 소유자만 볼 수 있다.
create or replace function public.list_users()
returns table (user_id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz, role text)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'owner only' using errcode = '42501';
  end if;
  return query
    select u.id, u.email::text, u.created_at, u.last_sign_in_at, m.role
    from auth.users u left join public.members m on m.user_id = u.id
    order by (m.role is null) desc, u.created_at;
end $$;

-- 권한 주기/바꾸기/회수(new_role = null). 소유자만, 자기 자신은 못 바꾼다.
create or replace function public.set_role(target uuid, new_role text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'owner' then
    raise exception 'owner only' using errcode = '42501';
  end if;
  if target = auth.uid() then
    raise exception '자기 권한은 바꿀 수 없습니다';
  end if;
  if new_role is null then
    delete from public.members where user_id = target;
  elsif new_role in ('editor', 'viewer') then
    insert into public.members (user_id, role, email)
    values (target, new_role, (select email from auth.users where id = target))
    on conflict (user_id) do update set role = excluded.role;
  else
    raise exception '알 수 없는 권한: %', new_role;
  end if;
end $$;

revoke all on function public.list_users() from public, anon;
grant execute on function public.list_users() to authenticated;
revoke all on function public.set_role(uuid, text) from public, anon;
grant execute on function public.set_role(uuid, text) to authenticated;
