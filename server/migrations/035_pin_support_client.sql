-- A pinned grant must remain pinned even if a client is later deleted.
-- Keep these UUIDs separate from view_client_id (whose FK uses ON DELETE SET NULL).
alter table support_login_links add column scoped_client_id uuid;
alter table sessions add column support_scoped_client_id uuid;
