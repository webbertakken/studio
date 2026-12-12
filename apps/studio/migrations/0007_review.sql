CREATE TABLE `reviewItem` (
	`id` text PRIMARY KEY NOT NULL,
	`asset` text NOT NULL,
	`project` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`model` text,
	`status` text NOT NULL,
	`sentBy` text NOT NULL,
	`sentAt` integer NOT NULL,
	`decidedBy` text,
	`decidedAt` integer,
	`reason` text,
	FOREIGN KEY (`sentBy`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`decidedBy`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `reviewItem_queue_idx` ON `reviewItem` (`project`,`status`,`sentAt`);--> statement-breakpoint
CREATE INDEX `reviewItem_asset_idx` ON `reviewItem` (`asset`);
