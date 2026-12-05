-- Break the RLS cycle between quote_groups and quote_requests.
-- quote_groups_vendor read quote_requests, whose customer policy reads quote_groups:
-- real Postgres rejects that as infinite recursion. The vendor check now runs in a
-- security definer function (owner bypasses RLS), with the same rule as before.

create function app.vendor_in_quote_group(gid uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, public, app as $$
  select exists (
    select 1 from commerce.quote_requests r
    where r.group_id = gid and r.vendor_id in (select app.my_vendor_ids())
  )
$$;
revoke all on function app.vendor_in_quote_group(uuid) from public;
grant execute on function app.vendor_in_quote_group(uuid) to bm_user;

drop policy quote_groups_vendor on commerce.quote_groups;
create policy quote_groups_vendor on commerce.quote_groups for select to bm_user
  using (app.vendor_in_quote_group(id));
