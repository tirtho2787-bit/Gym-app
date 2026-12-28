-- Money is whole rupees. Dates are Indian calendar days, 'YYYY-MM-DD'. Times are UTC ISO strings.
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE plans (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, months INTEGER NOT NULL CHECK (months > 0),
  price INTEGER NOT NULL CHECK (price >= 0), active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE members (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, pin_hash TEXT NOT NULL,
  joined_on TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE subscriptions (
  id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id), plan_id INTEGER NOT NULL REFERENCES plans(id),
  plan_name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price >= 0),
  start_date TEXT NOT NULL, end_date TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0,
  payment_id INTEGER UNIQUE, created_at TEXT NOT NULL
);
CREATE INDEX idx_subs_member ON subscriptions(member_id, end_date);
CREATE TABLE payments (
  id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id),
  purpose TEXT NOT NULL CHECK (purpose IN ('dues','renewal')), plan_id INTEGER REFERENCES plans(id),
  amount INTEGER NOT NULL CHECK (amount > 0), method TEXT NOT NULL CHECK (method IN ('upi','cash','card')),
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','rejected','void')),
  utr TEXT, receipt_no INTEGER UNIQUE, receipt_token TEXT UNIQUE,
  paid_on TEXT NOT NULL, created_at TEXT NOT NULL, confirmed_at TEXT
);
CREATE INDEX idx_pay_member ON payments(member_id, status);
CREATE INDEX idx_pay_status ON payments(status, paid_on);
-- One bank reference can back only one live payment.
CREATE UNIQUE INDEX idx_pay_utr ON payments(utr) WHERE utr IS NOT NULL AND status IN ('pending','confirmed');
-- One claim at a time per member.
CREATE UNIQUE INDEX idx_pay_one_pending ON payments(member_id) WHERE status = 'pending';
CREATE TABLE checkins (
  id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id), day TEXT NOT NULL, at TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('qr','desk')), UNIQUE (member_id, day)
);
CREATE INDEX idx_checkins_day ON checkins(day);
CREATE TABLE enquiries (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, plan_id INTEGER REFERENCES plans(id),
  quoted INTEGER, notes TEXT NOT NULL DEFAULT '', follow_up_on TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','joined','lost')),
  member_id INTEGER REFERENCES members(id), created_on TEXT NOT NULL
);
CREATE INDEX idx_enq_status ON enquiries(status, follow_up_on);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id), subscription_id INTEGER,
  kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, dedupe TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_notif_member ON notifications(member_id, id);
CREATE TABLE whatsapp_log (
  id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id), day TEXT NOT NULL, at TEXT NOT NULL
);
CREATE INDEX idx_wa_member ON whatsapp_log(member_id, day);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('admin','member')),
  member_id INTEGER REFERENCES members(id), expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_member ON sessions(member_id);
CREATE TABLE login_attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, resets_at INTEGER NOT NULL);

CREATE VIEW member_summary AS
SELECT m.id, m.name, m.phone, m.joined_on, m.active, m.notes,
  s.id AS sub_id, s.plan_id, s.plan_name, s.start_date, s.end_date,
  COALESCE((SELECT SUM(price) FROM subscriptions x WHERE x.member_id = m.id AND x.cancelled = 0), 0)
  - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.member_id = m.id AND p.status = 'confirmed'), 0) AS balance,
  (SELECT COUNT(*) FROM payments p WHERE p.member_id = m.id AND p.status = 'pending') AS pending
FROM members m LEFT JOIN subscriptions s ON s.id =
  (SELECT y.id FROM subscriptions y WHERE y.member_id = m.id AND y.cancelled = 0 ORDER BY y.end_date DESC, y.id DESC LIMIT 1);

INSERT INTO settings (key, value) VALUES
  ('gym_name', 'My Gym'), ('upi_id', ''), ('upi_name', ''), ('whatsapp_after_days', '3'),
  ('door_code', lower(hex(randomblob(12))));
INSERT INTO plans (name, months, price) VALUES ('Monthly', 1, 1000), ('Quarterly', 3, 2700), ('Half-yearly', 6, 5000), ('Yearly', 12, 9000);
