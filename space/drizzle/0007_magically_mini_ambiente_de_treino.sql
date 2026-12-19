CREATE TABLE magically_examples (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  kind text NOT NULL DEFAULT 'codigo',
  prompt text NOT NULL,
  response text NOT NULL,
  source text NOT NULL DEFAULT '',
  approved integer DEFAULT true NOT NULL,
  created_at integer NOT NULL,
  updated_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE magically_readings (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  topic text NOT NULL DEFAULT '',
  title text NOT NULL,
  url text NOT NULL,
  excerpt text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT '',
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX magically_readings_url_idx ON magically_readings (url);
--> statement-breakpoint
CREATE TABLE magically_runs (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  kind text NOT NULL DEFAULT 'avaliacao',
  title text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  detail text NOT NULL DEFAULT '',
  score integer,
  created_at integer NOT NULL
);
