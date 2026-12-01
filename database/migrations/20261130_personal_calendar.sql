CREATE TABLE calendar_worker_status (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_success timestamptz NOT NULL
);
CREATE TABLE calendar_accounts (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  preferences jsonb NOT NULL DEFAULT '{}',
  processed_until timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calendar_accounts_cursor ON calendar_accounts(processed_until);
CREATE TABLE calendar_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES calendar_accounts ON DELETE CASCADE,
  name varchar(80) NOT NULL, color varchar(7) NOT NULL, icon varchar(32),
  archived boolean NOT NULL DEFAULT false, UNIQUE(owner_id,id), UNIQUE(owner_id,name)
);
CREATE TABLE calendar_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES calendar_accounts ON DELETE CASCADE,
  starts date NOT NULL, stops date, split_before date, span_days smallint NOT NULL DEFAULT 0, payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,id)
);
CREATE INDEX calendar_series_range ON calendar_series(owner_id,starts,stops);
CREATE TABLE calendar_exceptions (
  owner_id uuid NOT NULL, series_id uuid NOT NULL, original date NOT NULL,
  effective_date date NOT NULL, payload jsonb, cancelled boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  PRIMARY KEY(owner_id,series_id,original),
  FOREIGN KEY(owner_id,series_id) REFERENCES calendar_series(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX calendar_exception_dates ON calendar_exceptions(owner_id,effective_date);
CREATE INDEX calendar_completed ON calendar_exceptions(owner_id,completed_at) WHERE completed_at IS NOT NULL;
CREATE INDEX calendar_task_series ON calendar_series(owner_id,starts) WHERE payload->>'type'='Tarefa';
CREATE TABLE calendar_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES calendar_accounts ON DELETE CASCADE,
  series_id uuid NOT NULL, original date NOT NULL, reason text NOT NULL,
  scheduled timestamptz NOT NULL, snapshot jsonb NOT NULL,
  read_at timestamptz, archived boolean NOT NULL DEFAULT false,
  presented_at timestamptz, snooze_until timestamptz,
  UNIQUE(owner_id,series_id,original,reason,scheduled)
);
CREATE INDEX calendar_inbox ON calendar_notifications(owner_id,archived,scheduled DESC,id);
