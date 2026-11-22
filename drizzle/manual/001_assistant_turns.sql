BEGIN;
CREATE TABLE IF NOT EXISTS assistant_turns (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message text NOT NULL,
  content jsonb NOT NULL,
  decision text CHECK (decision IN ('applied', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_turns_user_id_id_idx ON assistant_turns (user_id, id);
COMMIT;
