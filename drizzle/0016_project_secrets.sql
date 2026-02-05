-- Project Secrets: encrypted key-value store scoped to projects
CREATE TABLE IF NOT EXISTS "project_secrets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "key" varchar(255) NOT NULL,
  "encrypted_value" text NOT NULL,
  "encryption_iv" varchar(32) NOT NULL,
  "encryption_tag" varchar(32) NOT NULL,
  "description" text,
  "is_required" boolean NOT NULL DEFAULT false,
  "source" varchar(50) NOT NULL DEFAULT 'user',
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "project_secrets_project_key_unique" UNIQUE("project_id", "key")
);

CREATE INDEX IF NOT EXISTS "project_secrets_project_id_idx" ON "project_secrets" ("project_id");
