PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  identity_key TEXT NOT NULL UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS marks (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  year INTEGER NOT NULL CHECK(year BETWEEN 1 AND 3),
  semester INTEGER NOT NULL CHECK(semester BETWEEN 1 AND 2),
  subject TEXT NOT NULL CHECK(subject IN (
    'English','Mathematics','Social Studies','Computing','Chemistry',
    'Biology','Physics','Additional Mathematics','PEH'
  )),
  mark TEXT NOT NULL CHECK(CAST(mark AS REAL) BETWEEN 0 AND 100),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(student_id, year, semester, subject)
);
CREATE INDEX IF NOT EXISTS marks_student_idx ON marks(student_id);


CREATE TABLE IF NOT EXISTS auth_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attempt_key TEXT NOT NULL,
  attempted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_attempts_lookup_idx ON auth_attempts(attempt_key, attempted_at);
