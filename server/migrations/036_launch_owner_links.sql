create table launch_owner_links (
  user_id uuid primary key references users(id) on delete cascade,
  org_id uuid not null references orgs(id) on delete cascade,
  buyer_id text not null unique,
  subject text not null unique
);
create table launch_owner_flows (
  id text primary key,
  challenge text not null,
  session_hash text,
  expires_at timestamptz not null
);
create index launch_owner_flows_expiry on launch_owner_flows (expires_at);
