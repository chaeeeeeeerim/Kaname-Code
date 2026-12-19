CREATE TABLE `session_contexts` (
	`session_id` integer PRIMARY KEY NOT NULL,
	`content` text NOT NULL DEFAULT '',
	`updated_at` integer NOT NULL
);
