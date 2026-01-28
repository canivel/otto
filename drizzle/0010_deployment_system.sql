-- Deployment System Migration
-- Enables project deployment to cloud providers with environment management

-- ============================================================================
-- ADD INFRASTRUCTURE ENGINEER AGENT TYPE
-- ============================================================================

-- Add infrastructure_engineer to agent_type enum
ALTER TYPE agent_type ADD VALUE IF NOT EXISTS 'infrastructure_engineer';

-- ============================================================================
-- ENUM TYPES
-- ============================================================================

-- Provider types for deployment
CREATE TYPE deployment_provider_type AS ENUM (
  'vercel',
  'railway',
  'supabase',
  'aws_ecs',
  'aws_lambda',
  'aws_s3_cloudfront',
  'gcp_cloud_run',
  'gcp_firebase',
  'azure_app_service',
  'azure_static_web_apps'
);

-- Project type classification
CREATE TYPE project_type AS ENUM (
  'frontend',
  'backend',
  'fullstack',
  'static',
  'api'
);

-- Infrastructure as Code tool
CREATE TYPE iac_tool AS ENUM (
  'terraform',
  'pulumi',
  'none'
);

-- Environment type
CREATE TYPE environment_type AS ENUM (
  'development',
  'staging',
  'production'
);

-- Deployment run status
CREATE TYPE deployment_status AS ENUM (
  'pending',
  'building',
  'deploying',
  'succeeded',
  'failed',
  'cancelled',
  'rolled_back'
);

-- Deployment trigger type
CREATE TYPE deployment_trigger AS ENUM (
  'auto_merge',
  'manual',
  'preview',
  'rollback'
);

-- ============================================================================
-- DEPLOYMENT PROVIDERS TABLE (Organization-level)
-- ============================================================================

CREATE TABLE IF NOT EXISTS "deployment_providers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "org_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,

  -- Provider details
  "provider" deployment_provider_type NOT NULL,
  "name" varchar(255) NOT NULL,

  -- Encrypted credentials (AES-256-GCM)
  "encrypted_credentials" text NOT NULL,
  "encryption_iv" varchar(32) NOT NULL,
  "encryption_tag" varchar(32) NOT NULL,

  -- Provider-specific configuration (non-sensitive)
  "config" jsonb NOT NULL DEFAULT '{}',

  -- Default provider for this org
  "is_default" boolean NOT NULL DEFAULT false,

  -- Audit timestamps
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),

  -- Each name must be unique within an org
  UNIQUE("org_id", "name")
);

-- Indexes for deployment_providers
CREATE INDEX IF NOT EXISTS "deployment_providers_org_idx" ON "deployment_providers" ("org_id");
CREATE INDEX IF NOT EXISTS "deployment_providers_provider_idx" ON "deployment_providers" ("provider");

-- ============================================================================
-- PROJECT DEPLOYMENTS TABLE (Project-level configuration)
-- ============================================================================

CREATE TABLE IF NOT EXISTS "project_deployments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL UNIQUE REFERENCES "projects"("id") ON DELETE CASCADE,

  -- Provider reference (can be null if not yet configured)
  "provider_id" uuid REFERENCES "deployment_providers"("id") ON DELETE SET NULL,

  -- Project classification
  "project_type" project_type NOT NULL,
  "detected_frameworks" jsonb NOT NULL DEFAULT '[]',

  -- IaC configuration
  "iac_tool" iac_tool NOT NULL DEFAULT 'none',

  -- Auto-deployment settings
  "auto_deploy_on_merge" boolean NOT NULL DEFAULT true,
  "preview_environments" boolean NOT NULL DEFAULT true,

  -- Build configuration
  "build_command" varchar(500),
  "output_directory" varchar(255),
  "install_command" varchar(500),
  "root_directory" varchar(255),

  -- Additional provider-specific config
  "config" jsonb NOT NULL DEFAULT '{}',

  -- Audit timestamps
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

-- Indexes for project_deployments
CREATE INDEX IF NOT EXISTS "project_deployments_project_idx" ON "project_deployments" ("project_id");
CREATE INDEX IF NOT EXISTS "project_deployments_provider_idx" ON "project_deployments" ("provider_id");

-- ============================================================================
-- DEPLOYMENT ENVIRONMENTS TABLE
-- ============================================================================

CREATE TABLE IF NOT EXISTS "deployment_environments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "deployment_id" uuid NOT NULL REFERENCES "project_deployments"("id") ON DELETE CASCADE,

  -- Environment details
  "type" environment_type NOT NULL,
  "name" varchar(100) NOT NULL,

  -- Deployment target
  "url" varchar(2048),
  "branch" varchar(255),

  -- Provider-specific environment config
  "config" jsonb NOT NULL DEFAULT '{}',

  -- External IDs from providers
  "external_id" varchar(255),
  "external_project_id" varchar(255),

  -- Display and status
  "display_order" integer NOT NULL DEFAULT 0,
  "is_active" boolean NOT NULL DEFAULT true,

  -- Audit timestamps
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),

  -- Each environment type can only exist once per deployment config
  UNIQUE("deployment_id", "type")
);

-- Indexes for deployment_environments
CREATE INDEX IF NOT EXISTS "deployment_environments_deployment_idx" ON "deployment_environments" ("deployment_id");
CREATE INDEX IF NOT EXISTS "deployment_environments_type_idx" ON "deployment_environments" ("type");
CREATE INDEX IF NOT EXISTS "deployment_environments_active_idx" ON "deployment_environments" ("is_active") WHERE "is_active" = true;

-- ============================================================================
-- DEPLOYMENT SECRETS TABLE (Encrypted Environment Variables)
-- ============================================================================

CREATE TABLE IF NOT EXISTS "deployment_secrets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "environment_id" uuid NOT NULL REFERENCES "deployment_environments"("id") ON DELETE CASCADE,

  -- Secret key (plain text, e.g., DATABASE_URL)
  "key" varchar(255) NOT NULL,

  -- Encrypted value (AES-256-GCM)
  "encrypted_value" text NOT NULL,
  "encryption_iv" varchar(32) NOT NULL,
  "encryption_tag" varchar(32) NOT NULL,

  -- Audit timestamps
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),

  -- Each key must be unique within an environment
  UNIQUE("environment_id", "key")
);

-- Indexes for deployment_secrets
CREATE INDEX IF NOT EXISTS "deployment_secrets_environment_idx" ON "deployment_secrets" ("environment_id");

-- ============================================================================
-- DEPLOYMENT RUNS TABLE (Deployment History)
-- ============================================================================

CREATE TABLE IF NOT EXISTS "deployment_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "environment_id" uuid NOT NULL REFERENCES "deployment_environments"("id") ON DELETE CASCADE,

  -- Optional link to Otto run that triggered this deployment
  "run_id" uuid REFERENCES "runs"("id") ON DELETE SET NULL,

  -- Deployment status
  "status" deployment_status NOT NULL DEFAULT 'pending',
  "trigger" deployment_trigger NOT NULL,

  -- Git context
  "commit_sha" varchar(40),
  "branch" varchar(255),
  "commit_message" text,
  "commit_author" varchar(255),

  -- Deployment output
  "preview_url" varchar(2048),
  "deployment_url" varchar(2048),

  -- External deployment ID from provider
  "external_deployment_id" varchar(255),

  -- Logs (can be large)
  "build_logs" text,
  "deploy_logs" text,

  -- Error handling
  "error_message" text,
  "error_code" varchar(100),

  -- Timing
  "duration_ms" integer,
  "started_at" timestamp with time zone,
  "completed_at" timestamp with time zone,

  -- Additional metadata
  "metadata" jsonb NOT NULL DEFAULT '{}',

  -- Audit timestamps
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);

-- Indexes for deployment_runs
CREATE INDEX IF NOT EXISTS "deployment_runs_environment_idx" ON "deployment_runs" ("environment_id");
CREATE INDEX IF NOT EXISTS "deployment_runs_run_idx" ON "deployment_runs" ("run_id");
CREATE INDEX IF NOT EXISTS "deployment_runs_status_idx" ON "deployment_runs" ("status");
CREATE INDEX IF NOT EXISTS "deployment_runs_created_idx" ON "deployment_runs" ("created_at" DESC);
CREATE INDEX IF NOT EXISTS "deployment_runs_commit_idx" ON "deployment_runs" ("commit_sha");
