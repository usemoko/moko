CREATE TABLE `enrollment` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`roadmap_id` text NOT NULL,
	`last_visited_topic_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_enrollment_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_enrollment_roadmap_id_roadmap_id_fk` FOREIGN KEY (`roadmap_id`) REFERENCES `roadmap`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_enrollment_last_visited_topic_id_topic_id_fk` FOREIGN KEY (`last_visited_topic_id`) REFERENCES `topic`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `resource` (
	`id` text PRIMARY KEY,
	`topic_id` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`type` text NOT NULL,
	`sort_order` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_resource_topic_id_topic_id_fk` FOREIGN KEY (`topic_id`) REFERENCES `topic`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `roadmap` (
	`id` text PRIMARY KEY,
	`slug` text NOT NULL UNIQUE,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `topic` (
	`id` text PRIMARY KEY,
	`roadmap_id` text NOT NULL,
	`parent_id` text,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`content` text,
	`sort_order` integer NOT NULL,
	`unlock_rule` text DEFAULT 'always' NOT NULL,
	`completion_rule` text DEFAULT 'self' NOT NULL,
	`completion_rule_count` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_topic_roadmap_id_roadmap_id_fk` FOREIGN KEY (`roadmap_id`) REFERENCES `roadmap`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_topic_parent_id_topic_id_fk` FOREIGN KEY (`parent_id`) REFERENCES `topic`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `topic_progress` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`topic_id` text NOT NULL,
	`status` text NOT NULL,
	`completed_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_topic_progress_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_topic_progress_topic_id_topic_id_fk` FOREIGN KEY (`topic_id`) REFERENCES `topic`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `enrollment_userId_roadmapId_idx` ON `enrollment` (`user_id`,`roadmap_id`);--> statement-breakpoint
CREATE INDEX `resource_topicId_idx` ON `resource` (`topic_id`);--> statement-breakpoint
CREATE INDEX `topic_roadmapId_idx` ON `topic` (`roadmap_id`);--> statement-breakpoint
CREATE INDEX `topic_parentId_idx` ON `topic` (`parent_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `topic_progress_userId_topicId_idx` ON `topic_progress` (`user_id`,`topic_id`);--> statement-breakpoint
CREATE INDEX `topic_progress_topicId_idx` ON `topic_progress` (`topic_id`);