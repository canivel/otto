-- Claude Credentials table for SaaS-friendly authentication
-- Stores encrypted OAuth credentials for Claude Code CLI per organization

CREATE TABLE IF NOT EXISTS "claude_credentials" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
    "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,

    -- Encrypted OAuth tokens (AES-256-GCM)
    "encrypted_credentials" text NOT NULL,
    "encryption_iv" varchar(32) NOT NULL,
    "encryption_tag" varchar(32) NOT NULL,

    -- Metadata
    "status" varchar(20) NOT NULL DEFAULT 'active',
    "expires_at" timestamp with time zone,
    "last_used_at" timestamp with time zone,
    "last_refreshed_at" timestamp with time zone,

    -- Audit
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now(),

    -- One active credential per org
    UNIQUE("org_id")
);

-- Indexes for efficient lookups
CREATE INDEX IF NOT EXISTS "claude_credentials_org_idx" ON "claude_credentials" ("org_id");
CREATE INDEX IF NOT EXISTS "claude_credentials_status_idx" ON "claude_credentials" ("status");
