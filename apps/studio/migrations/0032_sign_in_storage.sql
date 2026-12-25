-- What a stranger may write (architecture.md, What a stranger may write).
-- The sign-in links mailed to an e-mail in the last day, counted before the next one is made.
CREATE TABLE `signInLinkMail` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`askedAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `signInLinkMail_email_askedAt_idx` ON `signInLinkMail` (`email`,`askedAt`);
--> statement-breakpoint
-- The database's size at the end of each day, and what was reported of it (architecture.md, The size of the database).
CREATE TABLE `databaseSize` (
	`day` text PRIMARY KEY NOT NULL,
	`bytes` integer NOT NULL,
	`fullReported` integer DEFAULT false NOT NULL,
	`growthReported` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
-- The network a computer asked to join from: one network may have only so many waiting.
ALTER TABLE workerRegistrationRequests ADD COLUMN sourceNetwork TEXT;
--> statement-breakpoint
CREATE INDEX idx_studioAgentLogins_status_expiresAt ON studioAgentLogins (status, expiresAt);
