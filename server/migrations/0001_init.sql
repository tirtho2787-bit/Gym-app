-- Money is whole rupees. Dates are Indian calendar days, 'YYYY-MM-DD'. Times are UTC ISO strings.
-- Every gym is a separate customer. Each record belongs to one gym, and every query must filter by it.
CREATE TABLE gyms (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner_name TEXT NOT NULL DEFAULT '', owner_phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, logo_key TEXT, rules TEXT NOT NULL DEFAULT '',
  upi_id TEXT NOT NULL DEFAULT '', upi_name TEXT NOT NULL DEFAULT '', whatsapp_after_days INTEGER NOT NULL DEFAULT 3,
  block_expired INTEGER NOT NULL DEFAULT 0, door_code TEXT NOT NULL UNIQUE, created_on TEXT NOT NULL
);
CREATE TABLE plans (
  id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL,
  length INTEGER NOT NULL CHECK (length > 0), unit TEXT NOT NULL CHECK (unit IN ('day','month')),
  price INTEGER NOT NULL CHECK (price >= 0), active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_plans_gym ON plans(gym_id);
CREATE TABLE members (
  id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL, phone TEXT NOT NULL, pin_hash TEXT NOT NULL,
  joined_on TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, notes TEXT NOT NULL DEFAULT '', photo_key TEXT,
  UNIQUE (gym_id, phone)
);
-- Sign-in looks a member up by phone alone; one person may belong to two gyms.
CREATE INDEX idx_members_phone ON members(phone);
CREATE TABLE subscriptions (
  id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id), plan_id INTEGER NOT NULL REFERENCES plans(id),
  plan_name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price >= 0),
  start_date TEXT NOT NULL, end_date TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0,
  payment_id INTEGER UNIQUE, created_at TEXT NOT NULL
);
CREATE INDEX idx_subs_member ON subscriptions(member_id, end_date);
CREATE TABLE payments (
  id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES members(id),
  purpose TEXT NOT NULL CHECK (purpose IN ('dues','renewal')), plan_id INTEGER REFERENCES plans(id),
  amount INTEGER NOT NULL CHECK (amount > 0), method TEXT NOT NULL CHECK (method IN ('upi','cash','card')),
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','rejected','void')),
  utr TEXT, receipt_no INTEGER, receipt_token TEXT UNIQUE,
  paid_on TEXT NOT NULL, created_at TEXT NOT NULL, confirmed_at TEXT,
  UNIQUE (gym_id, receipt_no)
);
CREATE INDEX idx_pay_member ON payments(member_id, status);
CREATE INDEX idx_pay_status ON payments(gym_id, status, paid_on);
-- One bank reference can back only one live payment at a gym.
CREATE UNIQUE INDEX idx_pay_utr ON payments(gym_id, utr) WHERE utr IS NOT NULL AND status IN ('pending','confirmed');
-- One claim at a time per member.
CREATE UNIQUE INDEX idx_pay_one_pending ON payments(member_id) WHERE status = 'pending';
CREATE TABLE checkins (
  id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), member_id INTEGER NOT NULL REFERENCES members(id),
  day TEXT NOT NULL, at TEXT NOT NULL, method TEXT NOT NULL CHECK (method IN ('qr','desk')), UNIQUE (member_id, day)
);
CREATE INDEX idx_checkins_day ON checkins(gym_id, day);
CREATE TABLE enquiries (
  id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL, phone TEXT NOT NULL, plan_id INTEGER REFERENCES plans(id),
  quoted INTEGER, notes TEXT NOT NULL DEFAULT '', follow_up_on TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','joined','lost')),
  member_id INTEGER REFERENCES members(id), created_on TEXT NOT NULL
);
CREATE INDEX idx_enq_status ON enquiries(gym_id, status, follow_up_on);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id), subscription_id INTEGER,
  kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, dedupe TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_notif_member ON notifications(member_id, id);
CREATE INDEX idx_notif_day ON notifications(day);
CREATE TABLE whatsapp_log (
  id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id), day TEXT NOT NULL, at TEXT NOT NULL
);
CREATE INDEX idx_wa_member ON whatsapp_log(member_id, day);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('platform','admin','member')),
  gym_id INTEGER REFERENCES gyms(id), member_id INTEGER REFERENCES members(id), expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_member ON sessions(member_id);
CREATE INDEX idx_sessions_gym ON sessions(gym_id, role);
CREATE TABLE login_attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, resets_at INTEGER NOT NULL);

CREATE VIEW member_summary AS
SELECT m.id, m.gym_id, m.name, m.phone, m.joined_on, m.active, m.notes, m.photo_key,
  s.id AS sub_id, s.plan_id, s.plan_name, s.start_date, s.end_date,
  COALESCE((SELECT SUM(price) FROM subscriptions x WHERE x.member_id = m.id AND x.cancelled = 0), 0)
  - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.member_id = m.id AND p.status = 'confirmed'), 0) AS balance,
  (SELECT COUNT(*) FROM payments p WHERE p.member_id = m.id AND p.status = 'pending') AS pending
FROM members m LEFT JOIN subscriptions s ON s.id =
  (SELECT y.id FROM subscriptions y WHERE y.member_id = m.id AND y.cancelled = 0 ORDER BY y.end_date DESC, y.id DESC LIMIT 1);
