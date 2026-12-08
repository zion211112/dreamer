-- B22: the four Better Auth tables leave the schema, and the person-to-account
-- mapping becomes the uuid it already is on the identity side.
--
-- Edited by hand after generation for one reason: the identity SQL layer
-- (server/db/rls/0000_supabase_identity.sql) may have applied the same change
-- first. `IF EXISTS` and the explicit cast make this migration safe in either
-- order, without changing what it does.
ALTER TABLE IF EXISTS "account" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE IF EXISTS "session" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE IF EXISTS "user" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE IF EXISTS "verification" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE IF EXISTS "account" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "session" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "user" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "verification" CASCADE;--> statement-breakpoint
ALTER TABLE "apt_persons" DROP CONSTRAINT IF EXISTS "apt_persons_auth_user_id_user_id_fk";
--> statement-breakpoint
-- text to uuid needs an explicit cast, and the identity SQL layer may already
-- have made this change: both forms are idempotent.
ALTER TABLE "apt_persons" ALTER COLUMN "auth_user_id" SET DATA TYPE uuid USING "auth_user_id"::uuid;