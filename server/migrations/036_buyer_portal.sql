-- One independent agency per installation. Retain the decision after a user or
-- org is deleted: a reused address or fresh account must never inherit a link.
create table buyer_portal_link (
  singleton boolean primary key default true check (singleton),
  org_id uuid not null,
  user_id uuid not null,
  owner_email text not null,
  buyer_id text,
  -- Rotated whenever the owner unlinks or re-arms pairing.
  generation uuid not null,
  enabled boolean not null
);
alter table buyer_portal_link enable row level security;

-- Legacy sessions keep their original expiry and meaning. Unlink can end only
-- the sessions actually issued via the portal.
alter table sessions add column buyer_portal boolean not null default false;
