create table jow_private.flix_admin_photos (
  usuario uuid primary key references auth.users(id) on delete cascade,
  photo text not null check (length(photo) <= 150000 and photo ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]*={0,2}$')
);
alter table jow_private.flix_admin_photos enable row level security;

create table jow_private.flix_reviews (
  video text references public.video_arquivos(id) on delete cascade,
  viewer uuid references auth.users(id) on delete cascade,
  primary key (video, viewer)
);
alter table jow_private.flix_reviews enable row level security;

create function jow_private.flix_admin_photo(p_photo text, p_save boolean)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'jow_role','') <> 'admin' then
    raise exception 'Acesso administrativo necessário.' using errcode = '42501';
  end if;
  if p_save then
    if p_photo is null then
      delete from jow_private.flix_admin_photos where usuario = auth.uid();
    else
      insert into jow_private.flix_admin_photos (usuario, photo) values (auth.uid(), p_photo)
      on conflict (usuario) do update set photo = excluded.photo;
    end if;
  end if;
  return (select photo from jow_private.flix_admin_photos where usuario = auth.uid());
end
$$;

create function jow_private.flix_review(p_video text,p_seen boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'jow_role','') <> 'admin' then
    raise exception 'Acesso administrativo necessário.' using errcode = '42501';
  end if;
  if p_seen then
    if not exists (select 1 from public.video_arquivos where id = p_video and removido_em is null) then
      raise exception 'Vídeo indisponível.';
    end if;
    insert into jow_private.flix_reviews (video,viewer) values (p_video,auth.uid()) on conflict do nothing;
  else
    delete from jow_private.flix_reviews where video = p_video and viewer = auth.uid();
  end if;
end
$$;

create function jow_private.flix_reviews_for_month(p_month date)
returns table (nome text,foto text,propria boolean,videos text[])
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(trim(u.raw_user_meta_data->>'nome'),''),'Administrador'),
    p.photo, r.viewer = auth.uid(), array_agg(r.video order by r.video)
  from jow_private.flix_reviews r
  join public.video_arquivos v on v.id = r.video
  join public.colaboradoras c on c.id = v.colaboradora
  join auth.users u on u.id = r.viewer
  left join jow_private.flix_admin_photos p on p.usuario = r.viewer
  where auth.uid() is not null and v.removido_em is null
    and v.dia >= p_month and v.dia < p_month + interval '1 month'
    and (c.usuario = auth.uid() or auth.jwt()->'app_metadata'->>'jow_role' = 'admin')
  group by r.viewer, u.raw_user_meta_data, p.photo
  order by r.viewer
$$;

create function public.jow_flix_admin_photo(p_photo text,p_save boolean)
returns text language sql security invoker set search_path = '' as $$
  select jow_private.flix_admin_photo(p_photo,p_save)
$$;
create function public.jow_flix_review(p_video text,p_seen boolean)
returns void language sql security invoker set search_path = '' as $$
  select jow_private.flix_review(p_video,p_seen)
$$;
create function public.jow_flix_reviews_for_month(p_month date)
returns table (nome text,foto text,propria boolean,videos text[])
language sql stable security invoker set search_path = '' as $$
  select * from jow_private.flix_reviews_for_month(p_month)
$$;

revoke execute on function jow_private.flix_admin_photo(text,boolean), jow_private.flix_review(text,boolean), jow_private.flix_reviews_for_month(date),
  public.jow_flix_admin_photo(text,boolean), public.jow_flix_review(text,boolean), public.jow_flix_reviews_for_month(date) from public, anon;
grant execute on function jow_private.flix_admin_photo(text,boolean), jow_private.flix_review(text,boolean), jow_private.flix_reviews_for_month(date),
  public.jow_flix_admin_photo(text,boolean), public.jow_flix_review(text,boolean), public.jow_flix_reviews_for_month(date) to authenticated;
