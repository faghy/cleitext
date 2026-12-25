-- DarCalend: a copy of each event's dates, to list and order events by date
-- (the entries themselves keep the values, in their `darcalend` fields).
-- Times are the event's wall time (the site's time zone), without a zone.

CREATE TABLE events (
  site_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  locale text NOT NULL,
  type text NOT NULL,
  starts_at timestamp NOT NULL,
  -- NULL: no end given.
  ends_at timestamp,
  all_day boolean NOT NULL DEFAULT false,
  status text NOT NULL,
  published boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site_id, entry_id)
);
CREATE INDEX events_start_idx ON events (site_id, published, starts_at);
CREATE INDEX events_until_idx ON events (site_id, published, (COALESCE(ends_at, starts_at)));
SELECT cleitext_enable_tenant_rls('events');
