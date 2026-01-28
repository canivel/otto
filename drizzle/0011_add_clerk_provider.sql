-- Add Clerk as a deployment provider type
-- Clerk is a modern authentication provider with great React/Next.js DX

-- Add 'clerk' to the deployment_provider_type enum
ALTER TYPE deployment_provider_type ADD VALUE IF NOT EXISTS 'clerk';
