-- Wave F, tester decision 1 (2026-11-30): a deal's own names for the rows and columns of its tables. Idempotent.
-- Keys are the catalogue in contracts/labels.json; a row exists only where a TAO Admin changed a name.
create table if not exists deal_label (
  deal_slug   text not null references deal(slug),
  key         text not null,
  label       text not null,
  updated_at  timestamptz not null default now(),
  updated_by  text,
  primary key (deal_slug, key)
);
