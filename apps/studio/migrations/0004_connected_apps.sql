CREATE TABLE `connectedApp` (
	`id` text PRIMARY KEY NOT NULL,
	`origin` text NOT NULL,
	`manifest` text NOT NULL,
	`status` text NOT NULL,
	`approvedScopes` text NOT NULL,
	`sealedSecret` text,
	`addedBy` text NOT NULL,
	`addedAt` integer NOT NULL,
	`approvedAt` integer,
	`readAt` integer NOT NULL,
	`readErrors` text,
	FOREIGN KEY (`addedBy`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connectedApp_origin_unique` ON `connectedApp` (`origin`);