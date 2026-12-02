-- Run this in the Supabase SQL Editor AFTER the Node server is online.
--
-- Visitors no longer read the database directly: the Node server reads the
-- published posts with the secret key, after checking the access-code cookie.
-- Anonymous requests with the public (publishable) key get nothing anymore.
-- Logged-in team members (role "authenticated") keep their access as before.

revoke all on table public.posts from anon;
revoke all on table public.profiles from anon;
revoke all on table public.team_drafts from anon;
revoke all on table public.team_messages from anon;

-- The old browser-side code check is replaced by the server.
-- Its salt and hash were in this public repo, so the old code must not be reused.
drop function if exists public.verify_site_access(text);
drop table if exists public.site_access;

-- Check: this should now return "permission denied" for anon.
-- In a terminal:  curl "<SUPABASE_URL>/rest/v1/posts?select=id&limit=1" -H "apikey: <publishable key>"
