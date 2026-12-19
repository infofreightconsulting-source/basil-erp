-- Screens for the people who had none: housekeeping, lab technician, theatre coordinator and gate guards.
ALTER TABLE beds ADD COLUMN IF NOT EXISTS cleaning_started_at timestamptz;
ALTER TABLE beds ADD COLUMN IF NOT EXISTS cleaning_by int;
ALTER TABLE lab_orders ADD COLUMN IF NOT EXISTS collected_by int;
ALTER TABLE lab_orders ADD COLUMN IF NOT EXISTS resulted_by int;

-- A security supervisor sends a guard to an incident; the guard says on the way, then resolved.
CREATE TABLE IF NOT EXISTS guard_tasks (
  id           serial PRIMARY KEY,
  alert_id     int,
  title        text NOT NULL,
  place        text,
  note         text,
  guard_staff_id int REFERENCES staff(id),
  sent_by      text NOT NULL,
  status       text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','on_way','resolved')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  on_way_at    timestamptz,
  resolved_at  timestamptz,
  outcome      text
);
CREATE INDEX IF NOT EXISTS guard_tasks_status_idx ON guard_tasks(status, created_at);

INSERT INTO roles (code, name, modules) VALUES
  ('ot', 'Theatre Coordinator', ARRAY['home','alerts','theatre']),
  ('guard', 'Security Guard', ARRAY['home','guard'])
ON CONFLICT (code) DO UPDATE SET modules = EXCLUDED.modules, name = EXCLUDED.name;
UPDATE roles SET modules = ARRAY['home','alerts','housekeeping'] WHERE code='housekeeping';
UPDATE roles SET name='Lab Technician', modules = ARRAY['home','lab'] WHERE code='technician';
UPDATE roles SET modules = modules || ARRAY['guard'] WHERE code IN ('security','admin') AND NOT ('guard' = ANY(modules));
UPDATE roles SET modules = modules || ARRAY['housekeeping','lab','theatre'] WHERE code='admin' AND NOT ('lab' = ANY(modules));
UPDATE roles SET modules = modules || ARRAY['theatre'] WHERE code='coo' AND NOT ('theatre' = ANY(modules));
