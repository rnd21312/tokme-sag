BEGIN;
CREATE TABLE IF NOT EXISTS custom_pages (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  definition jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS custom_pages_user_id_idx ON custom_pages (user_id, id);
CREATE TABLE IF NOT EXISTS custom_records (
  id serial PRIMARY KEY,
  page_id integer NOT NULL REFERENCES custom_pages(id) ON DELETE CASCADE,
  "values" jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS custom_records_page_id_idx ON custom_records (page_id, id);
CREATE TABLE IF NOT EXISTS receivable_payments (
  id serial PRIMARY KEY,
  record_id integer NOT NULL REFERENCES custom_records(id) ON DELETE CASCADE,
  amount_toman integer NOT NULL CHECK (amount_toman > 0),
  request_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS receivable_payments_record_request_idx ON receivable_payments (record_id, request_key);
COMMIT;
