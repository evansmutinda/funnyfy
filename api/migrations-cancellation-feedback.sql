CREATE TABLE IF NOT EXISTS cancellation_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason VARCHAR(40) NOT NULL,
  note VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cancellation_feedback_created
  ON cancellation_feedback (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cancellation_feedback_user
  ON cancellation_feedback (user_id, created_at DESC);

COMMENT ON TABLE cancellation_feedback IS 'Optional reason and note collected before a subscriber opens the store to cancel.';
