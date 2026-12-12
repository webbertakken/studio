CREATE TABLE `jobDeliveryTarget` (
	`jobId` text PRIMARY KEY NOT NULL,
	`appId` text NOT NULL,
	`destinationId` text NOT NULL,
	`asset` text NOT NULL,
	`requestedBy` text NOT NULL,
	`deliveryId` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`requestedBy`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
