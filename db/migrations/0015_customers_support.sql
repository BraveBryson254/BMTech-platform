-- Customer administration and the support desk.

-- Customer account history: every suspend/reactivate keeps its reason.
alter table users add column status_changed_at timestamptz, add column status_changed_by uuid references users(id);

create table customer_notes (
  id bigint generated always as identity primary key,
  user_id uuid not null references users(id) on delete cascade,
  author_id uuid not null references users(id),
  body text not null check (length(body) between 2 and 2000),
  created_at timestamptz not null default now()
);
create index customer_notes_user_idx on customer_notes(user_id, created_at desc);
-- Staff-only: no grants to bm_user.
alter table customer_notes enable row level security;

-- Support desk.
alter table support_tickets drop constraint support_tickets_status_check;
alter table support_tickets add constraint support_tickets_status_check
  check (status in ('open', 'in_progress', 'awaiting_customer', 'escalated', 'resolved', 'closed'));
alter table support_tickets
  add column priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  add column assigned_to uuid references users(id),
  add column escalated_at timestamptz,
  add column escalation_reason text,
  add column first_response_at timestamptz,
  add column resolution text,
  add column resolved_at timestamptz,
  add column last_customer_message_at timestamptz;
create index support_tickets_queue_idx on support_tickets(status, priority, created_at);
create index support_tickets_user_idx on support_tickets(user_id, created_at desc);

-- Internal notes never reach the customer.
alter table ticket_messages add column internal boolean not null default false;
alter table ticket_messages add constraint ticket_internal_staff check (not internal or is_staff);
drop policy ticket_messages_own on ticket_messages;
create policy ticket_messages_own on ticket_messages for select to bm_user
  using (not internal and exists (select 1 from support_tickets t where t.id = ticket_id and t.user_id = app.uid()));

-- A support role that answers tickets and nothing else: no finance, no verification documents.
insert into roles (code, name, description)
values ('support', 'Support', 'Answers support tickets and complaints; no finance or verification access')
on conflict (code) do nothing;
insert into role_permissions (role_code, permission_code)
select 'support', 'support.manage' where exists (select 1 from permissions where code = 'support.manage')
on conflict do nothing;

insert into settings (key, value, description) values
  ('support.max_open_per_customer', '5', 'Open tickets one customer may have at a time'),
  ('support.first_response_hours', '24', 'Target time to a first staff reply; older tickets are flagged')
on conflict (key) do nothing;
