ALTER TABLE sessions ADD COLUMN mode TEXT NOT NULL DEFAULT 'code';
--> statement-breakpoint
CREATE TABLE artifacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER REFERENCES sessions(id),
  title TEXT NOT NULL DEFAULT 'Artefato',
  kind TEXT NOT NULL DEFAULT 'html',
  language TEXT NOT NULL DEFAULT 'html',
  code TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE workspace_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  path TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX workspace_files_session_path_idx ON workspace_files (session_id, path);
