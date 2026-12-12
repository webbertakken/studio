CREATE TABLE `assetDelivery` (
	`id` text PRIMARY KEY NOT NULL,
	`appId` text NOT NULL,
	`destinationId` text NOT NULL,
	`asset` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer NOT NULL,
	`nextAttemptAt` integer,
	`lastError` text,
	`sentBy` text NOT NULL,
	`sentAt` integer NOT NULL,
	`deliveredAt` integer,
	FOREIGN KEY (`sentBy`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `assetDelivery_asset_idx` ON `assetDelivery` (`asset`);--> statement-breakpoint
CREATE INDEX `assetDelivery_due_idx` ON `assetDelivery` (`status`,`nextAttemptAt`);