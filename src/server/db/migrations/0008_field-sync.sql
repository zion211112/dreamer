CREATE TABLE "field_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"undertaking_id" uuid NOT NULL,
	"author_person_id" uuid NOT NULL,
	"work_package_title" varchar(160) NOT NULL,
	"summary" text NOT NULL,
	"device_summary" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"device_id" varchar(80) NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"conflict_status" varchar(16) DEFAULT 'none' NOT NULL,
	"resolution" varchar(16),
	"resolution_note" varchar(500),
	"resolved_by_person_id" uuid,
	CONSTRAINT "field_activities_conflict_check" CHECK ("field_activities"."conflict_status" in ('none', 'conflict', 'resolved')),
	CONSTRAINT "field_activities_resolution_check" CHECK ("field_activities"."resolution" is null or "field_activities"."resolution" in ('adopt_field', 'adopt_server'))
);
--> statement-breakpoint
ALTER TABLE "field_activities" ADD CONSTRAINT "field_activities_undertaking_id_undertakings_id_fk" FOREIGN KEY ("undertaking_id") REFERENCES "public"."undertakings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_activities" ADD CONSTRAINT "field_activities_author_person_id_apt_persons_id_fk" FOREIGN KEY ("author_person_id") REFERENCES "public"."apt_persons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_activities" ADD CONSTRAINT "field_activities_resolved_by_person_id_apt_persons_id_fk" FOREIGN KEY ("resolved_by_person_id") REFERENCES "public"."apt_persons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "field_activities_undertaking_idx" ON "field_activities" USING btree ("undertaking_id","synced_at");