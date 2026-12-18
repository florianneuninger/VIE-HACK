create table if not exists control_plane (
  id text primary key,
  document jsonb not null
);
