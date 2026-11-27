ALTER TABLE "undertakings" ADD COLUMN "maturity" varchar(24) DEFAULT 'planned' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_reports" ADD COLUMN "standing" varchar(24) DEFAULT 'reported' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_reports" ADD COLUMN "hash_anchor" text;--> statement-breakpoint
ALTER TABLE "undertakings" ADD CONSTRAINT "undertakings_maturity_check" CHECK ("undertakings"."maturity" in ('planned', 'prototype', 'operational', 'retired'));--> statement-breakpoint
ALTER TABLE "work_reports" ADD CONSTRAINT "work_reports_standing_check" CHECK ("work_reports"."standing" in ('unassessed', 'reported', 'supported', 'verified', 'disputed', 'rejected', 'expired'));--> statement-breakpoint
-- Legacy backfill (docs/design/undertaking-state-axes.md §3 item 4):
-- replays only recorded lifecycle events; asserts no assessment.
UPDATE "undertakings" SET "maturity" = 'prototype' WHERE "status" in ('active', 'closed');