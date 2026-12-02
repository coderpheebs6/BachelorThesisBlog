-- Visitors can no longer LIST the uploaded files (post photos, avatars).
-- Photos keep working on the site: public bucket links do not need these policies.
-- Logged-in team members keep the same rights as before.
do $$
declare
  policy record;
begin
  for policy in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd = 'SELECT'
      and (roles @> array['anon']::name[] or roles @> array['public']::name[])
      and (qual like '%post-media%' or qual like '%avatars%')
  loop
    execute format('alter policy %I on storage.objects to authenticated', policy.policyname);
    raise notice 'Now team-only: %', policy.policyname;
  end loop;
end $$;
