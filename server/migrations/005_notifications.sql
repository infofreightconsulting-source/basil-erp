-- Notifications: one row per recipient, built from the event stream by server/notify/worker.js.
CREATE TABLE IF NOT EXISTS notifications (
  id               bigserial PRIMARY KEY,
  user_id          int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category         text NOT NULL,
  priority         text NOT NULL CHECK (priority IN ('critical','high','medium','info')),
  title            text NOT NULL,
  body             text NOT NULL DEFAULT '',
  link             text,
  link_module      text,
  alert_id         bigint,
  patient_id       int,
  entity           text,
  entity_id        bigint,
  dedupe_key       text,
  group_key        text,
  group_count      int NOT NULL DEFAULT 1,
  meta             jsonb NOT NULL DEFAULT '{}',
  source_event_id  bigint,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  read_at          timestamptz,
  archived_at      timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS notif_dedupe_idx ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS notif_user_idx ON notifications(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS notif_unread_idx ON notifications(user_id) WHERE read_at IS NULL AND archived_at IS NULL;
CREATE INDEX IF NOT EXISTS notif_group_idx ON notifications(user_id, group_key) WHERE group_key IS NOT NULL AND read_at IS NULL;
CREATE INDEX IF NOT EXISTS notif_alert_idx ON notifications(alert_id) WHERE alert_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id        int PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  muted          text[] NOT NULL DEFAULT '{}',
  group_similar  boolean NOT NULL DEFAULT true,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- How far through the event stream the notification worker has got. Survives restarts, so nothing is missed or sent twice.
CREATE TABLE IF NOT EXISTS notifier_state (
  id             int PRIMARY KEY DEFAULT 1,
  last_event_id  bigint NOT NULL,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Events that still failed after every retry. Kept for the support team; never silently dropped.
CREATE TABLE IF NOT EXISTS notification_failures (
  id         bigserial PRIMARY KEY,
  event_id   bigint NOT NULL,
  error      text NOT NULL,
  attempts   int NOT NULL,
  at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS events_type_idx ON events(type, created_at);
