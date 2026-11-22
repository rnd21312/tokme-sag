BEGIN;
CREATE TABLE IF NOT EXISTS assistant_memories (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic text NOT NULL,
  content text NOT NULL,
  source_turn_id integer REFERENCES assistant_turns(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_memories_user_id_idx ON assistant_memories (user_id, id);
CREATE TABLE IF NOT EXISTS habit_reminder_plans (
  habit_id integer PRIMARY KEY REFERENCES habits(id) ON DELETE CASCADE,
  trigger text NOT NULL CHECK (trigger IN ('fixed', 'wake')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wake_check_ins (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS habit_reminder_deliveries (
  habit_id integer NOT NULL REFERENCES habit_reminder_plans(habit_id) ON DELETE CASCADE,
  day text NOT NULL,
  status text NOT NULL DEFAULT 'claimed' CHECK (status IN ('claimed', 'sent', 'failed')),
  PRIMARY KEY (habit_id, day)
);
COMMIT;
