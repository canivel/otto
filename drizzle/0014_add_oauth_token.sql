-- Add OAuth token fields to claude_credentials table
-- This allows storing the simple OAuth token from `claude setup-token`
-- separately from the full credentials JSON

ALTER TABLE "claude_credentials" ADD COLUMN IF NOT EXISTS "oauth_token" text;
ALTER TABLE "claude_credentials" ADD COLUMN IF NOT EXISTS "oauth_token_iv" varchar(32);
ALTER TABLE "claude_credentials" ADD COLUMN IF NOT EXISTS "oauth_token_tag" varchar(32);
