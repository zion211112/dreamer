CREATE TABLE "work_report_artifacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"label" varchar(120) NOT NULL,
	"kind" varchar(24) NOT NULL,
	"summary" varchar(1000) NOT NULL,
	"sha256" char(64) NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	CONSTRAINT "work_report_artifacts_kind_check" CHECK ("work_report_artifacts"."kind" in ('photo', 'receipt', 'inspection_sheet', 'measurement', 'community_account', 'other'))
);
--> statement-breakpoint
ALTER TABLE "audit_events" ADD COLUMN "seq" bigint;--> statement-breakpoint
ALTER TABLE "audit_events" ADD COLUMN "prev_log_hash" char(64);--> statement-breakpoint
ALTER TABLE "audit_events" ADD COLUMN "entry_hash" char(64);--> statement-breakpoint
ALTER TABLE "audit_events" ADD COLUMN "payload_hash" char(64);--> statement-breakpoint
ALTER TABLE "undertakings" ADD COLUMN "evidence_required" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "work_reports" ADD COLUMN "contradicts_report_id" uuid;--> statement-breakpoint
ALTER TABLE "work_report_artifacts" ADD CONSTRAINT "work_report_artifacts_report_id_work_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."work_reports"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_report_artifacts_report_idx" ON "work_report_artifacts" USING btree ("report_id");--> statement-breakpoint
ALTER TABLE "work_reports" ADD CONSTRAINT "work_reports_contradicts_report_id_work_reports_id_fk" FOREIGN KEY ("contradicts_report_id") REFERENCES "public"."work_reports"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_events_seq_idx" ON "audit_events" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "work_reports_contradicts_idx" ON "work_reports" USING btree ("contradicts_report_id");--> statement-breakpoint
-- Backfill the tamper-evident chain for pre-existing audit rows (Phase 6).
-- The append-only trigger blocks UPDATE, so it is dropped for the backfill
-- and recreated against the function migration 0005 installed.
DROP TRIGGER audit_events_append_only ON audit_events;--> statement-breakpoint
UPDATE audit_events SET payload_hash = encode(sha256(convert_to(
	'{"actorPersonId":"' || actor_person_id || '","action":"' || replace(action, '"', '\"') ||
	'","details":' || replace(details::text, '"', '\"') ||
	',"occurredAt":"' || to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ||
	'","organizationId":' || coalesce('"' || organization_id || '"', 'null') ||
	',"subjectId":"' || subject_id || '","subjectType":"' || replace(subject_type, '"', '\"') || '"}'
, 'UTF8')), 'hex');--> statement-breakpoint
WITH RECURSIVE ordered AS (
	SELECT id, row_number() OVER (ORDER BY occurred_at, id) AS seq, action, actor_person_id,
		to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created,
		payload_hash
	FROM audit_events
),
chain AS (
	SELECT id, seq, action, actor_person_id, payload_hash,
		repeat('0', 64)::text AS prev_log_hash,
		encode(sha256(convert_to(
			'{"action":"' || replace(action, '"', '\"') || '","actorPersonId":"' || actor_person_id ||
			'","createdAt":"' || created || '","payloadHash":"' || payload_hash ||
			'","prevLogHash":"' || repeat('0', 64) || '","seq":' || seq::text || '}'
		, 'UTF8')), 'hex') AS entry_hash
	FROM ordered WHERE seq = 1
	UNION ALL
	SELECT o.id, o.seq, o.action, o.actor_person_id, o.payload_hash,
		c.entry_hash AS prev_log_hash,
		encode(sha256(convert_to(
			'{"action":"' || replace(o.action, '"', '\"') || '","actorPersonId":"' || o.actor_person_id ||
			'","createdAt":"' || o.created || '","payloadHash":"' || o.payload_hash ||
			'","prevLogHash":"' || c.entry_hash || '","seq":' || o.seq::text || '}'
		, 'UTF8')), 'hex') AS entry_hash
	FROM chain c
	JOIN ordered o ON o.seq = c.seq + 1
)
UPDATE audit_events SET seq = c.seq, prev_log_hash = c.prev_log_hash, entry_hash = c.entry_hash FROM chain c WHERE audit_events.id = c.id;--> statement-breakpoint
CREATE TRIGGER audit_events_append_only
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION apt_audit_events_no_mutation();
