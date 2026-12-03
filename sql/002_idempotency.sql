CREATE TABLE IF NOT EXISTS idempotency_records (
  key TEXT COLLATE "C" PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 255),
  fingerprint TEXT NOT NULL,
  response_status SMALLINT,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (CASE
    WHEN response_status IS NULL OR response_status = 204 THEN response_body IS NULL
    ELSE response_status IN (200, 404, 409) AND response_body IS NOT NULL
  END)
);
