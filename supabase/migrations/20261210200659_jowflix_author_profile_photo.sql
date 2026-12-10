create function jow_private.flix_author_photo(p_author uuid)
returns text language sql stable security definer set search_path = '' as $$
  select p.photo
  from jow_private.profile_photos p
  join public.colaboradoras c on c.id = p.colaboradora
  where c.id = p_author and auth.uid() is not null
    and (c.usuario = auth.uid() or auth.jwt()->'app_metadata'->>'jow_role' = 'admin')
$$;

create function public.jow_flix_author_photo(p_author uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select jow_private.flix_author_photo(p_author)
$$;

revoke execute on function jow_private.flix_author_photo(uuid), public.jow_flix_author_photo(uuid) from public, anon;
grant execute on function jow_private.flix_author_photo(uuid), public.jow_flix_author_photo(uuid) to authenticated;
