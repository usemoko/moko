CREATE TABLE `handoff_code` (
	`id` text PRIMARY KEY,
	`code` text NOT NULL UNIQUE,
	`challenge` text NOT NULL,
	`session_token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL
);
