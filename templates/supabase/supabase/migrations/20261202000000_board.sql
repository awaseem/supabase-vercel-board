-- What board needs from Supabase beyond its own tables (which `autoMigrate` applies):
-- Supabase Queues for its timers, and a private Storage bucket for its files.
create extension if not exists pgmq;
select pgmq.create('board');
insert into storage.buckets (id, name, public) values ('board', 'board', false) on conflict (id) do nothing;
