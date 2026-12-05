-- Phase 8: commission proposals carry who proposed them; notification delivery retries.
alter table commerce.commission_rules
  add column created_by uuid references users(id),
  add column note text,
  add column deactivated_at timestamptz;

alter table notifications add column next_attempt_at timestamptz;
drop index if exists notifications_pending_idx;
create index notifications_pending_idx on notifications(status, next_attempt_at nulls first, created_at) where status = 'pending';

-- Banners: only https or site-relative links (enforced again in the app).
alter table banners add constraint banners_link_safe check (link ~ '^(/[^/]|/$|https://)');

-- Earlier seeds added an inactive 0% default as a placeholder; it would show as a pending proposal. Remove it if never used.
delete from commerce.commission_rules r
 where r.scope = 'default' and r.rate_bps = 0 and r.fixed_minor = 0 and not r.is_active and r.approved_by is null and r.created_by is null
   and not exists (select 1 from commerce.vendor_orders vo where vo.commission_rule_id = r.id);
