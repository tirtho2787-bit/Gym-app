-- A workout is a gym's own plan of exercises. `days` is JSON: [{ name, items: [{ ex or name, sets, reps }] }], checked in src/workouts.ts.
CREATE TABLE workouts (
  id INTEGER PRIMARY KEY, gym_id INTEGER NOT NULL REFERENCES gyms(id), name TEXT NOT NULL, days TEXT NOT NULL
);
CREATE INDEX idx_workouts_gym ON workouts(gym_id);
ALTER TABLE members ADD COLUMN workout_id INTEGER REFERENCES workouts(id);
CREATE INDEX idx_members_workout ON members(workout_id);
