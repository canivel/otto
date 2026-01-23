/**
 * API Documentation Page
 * Embeds Swagger UI for interactive API exploration
 */

import { useState, useEffect } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card'
import { Button } from '../components/ui/button'
import { Skeleton } from '../components/ui/skeleton'
import {
  ExternalLink,
  Code2,
  Webhook,
  Key,
  Server,
  Copy,
  Check,
} from 'lucide-react'

// Webhook event documentation
const WEBHOOK_EVENTS = [
  {
    event: 'run.started',
    description: 'Triggered when a new agent run begins',
    payload: `{
  "event": "run.started",
  "timestamp": "2024-01-15T10:30:00Z",
  "data": {
    "runId": "run_abc123",
    "projectId": "proj_xyz789",
    "storyId": "US-001",
    "agent": "claude"
  }
}`,
  },
  {
    event: 'run.completed',
    description: 'Triggered when an agent run completes successfully',
    payload: `{
  "event": "run.completed",
  "timestamp": "2024-01-15T10:35:00Z",
  "data": {
    "runId": "run_abc123",
    "projectId": "proj_xyz789",
    "storyId": "US-001",
    "status": "success",
    "commitSha": "abc123def456",
    "durationMs": 300000,
    "tokensUsed": 15000,
    "cost": "0.50"
  }
}`,
  },
  {
    event: 'run.failed',
    description: 'Triggered when an agent run fails',
    payload: `{
  "event": "run.failed",
  "timestamp": "2024-01-15T10:35:00Z",
  "data": {
    "runId": "run_abc123",
    "projectId": "proj_xyz789",
    "storyId": "US-001",
    "status": "failed",
    "errorMessage": "Build failed with 3 errors",
    "durationMs": 180000
  }
}`,
  },
  {
    event: 'story.completed',
    description: 'Triggered when a story is marked as done',
    payload: `{
  "event": "story.completed",
  "timestamp": "2024-01-15T10:35:00Z",
  "data": {
    "storyId": "US-001",
    "projectId": "proj_xyz789",
    "title": "Implement user authentication",
    "completedAt": "2024-01-15T10:35:00Z"
  }
}`,
  },
]

// Code examples
const CODE_EXAMPLES = {
  curl: {
    title: 'cURL',
    listProjects: `curl -X GET "https://api.ottoagent.dev/api/projects" \\
  -H "Authorization: Bearer otto_xxxxxxxxxxxxx" \\
  -H "x-org-id: org_xxxxxxxxxxxxx"`,
    createRun: `curl -X POST "https://api.ottoagent.dev/api/projects/{projectId}/runs" \\
  -H "Authorization: Bearer otto_xxxxxxxxxxxxx" \\
  -H "x-org-id: org_xxxxxxxxxxxxx" \\
  -H "Content-Type: application/json" \\
  -d '{"storyId": "US-001", "agent": "claude"}'`,
    createWebhook: `curl -X POST "https://api.ottoagent.dev/api/projects/{projectId}/webhooks" \\
  -H "Authorization: Bearer otto_xxxxxxxxxxxxx" \\
  -H "x-org-id: org_xxxxxxxxxxxxx" \\
  -H "Content-Type: application/json" \\
  -d '{
    "url": "https://example.com/webhook",
    "events": ["run.completed", "run.failed"]
  }'`,
  },
  javascript: {
    title: 'JavaScript',
    listProjects: `const response = await fetch('https://api.ottoagent.dev/api/projects', {
  headers: {
    'Authorization': 'Bearer otto_xxxxxxxxxxxxx',
    'x-org-id': 'org_xxxxxxxxxxxxx'
  }
});
const { projects } = await response.json();`,
    createRun: `const response = await fetch(
  'https://api.ottoagent.dev/api/projects/{projectId}/runs',
  {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer otto_xxxxxxxxxxxxx',
      'x-org-id': 'org_xxxxxxxxxxxxx',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      storyId: 'US-001',
      agent: 'claude'
    })
  }
);
const { run } = await response.json();`,
    createWebhook: `const response = await fetch(
  'https://api.ottoagent.dev/api/projects/{projectId}/webhooks',
  {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer otto_xxxxxxxxxxxxx',
      'x-org-id': 'org_xxxxxxxxxxxxx',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      url: 'https://example.com/webhook',
      events: ['run.completed', 'run.failed']
    })
  }
);
const { webhook } = await response.json();
// Store webhook.secret securely - it's only shown once!`,
  },
  python: {
    title: 'Python',
    listProjects: `import requests

response = requests.get(
    'https://api.ottoagent.dev/api/projects',
    headers={
        'Authorization': 'Bearer otto_xxxxxxxxxxxxx',
        'x-org-id': 'org_xxxxxxxxxxxxx'
    }
)
projects = response.json()['projects']`,
    createRun: `import requests

response = requests.post(
    'https://api.ottoagent.dev/api/projects/{projectId}/runs',
    headers={
        'Authorization': 'Bearer otto_xxxxxxxxxxxxx',
        'x-org-id': 'org_xxxxxxxxxxxxx',
        'Content-Type': 'application/json'
    },
    json={
        'storyId': 'US-001',
        'agent': 'claude'
    }
)
run = response.json()['run']`,
    createWebhook: `import requests

response = requests.post(
    'https://api.ottoagent.dev/api/projects/{projectId}/webhooks',
    headers={
        'Authorization': 'Bearer otto_xxxxxxxxxxxxx',
        'x-org-id': 'org_xxxxxxxxxxxxx',
        'Content-Type': 'application/json'
    },
    json={
        'url': 'https://example.com/webhook',
        'events': ['run.completed', 'run.failed']
    }
)
webhook = response.json()['webhook']
# Store webhook['secret'] securely - it's only shown once!`,
  },
}

function CodeBlock({
  code,
  language,
}: {
  code: string
  language: string
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="relative group">
      <pre className="bg-muted p-4 rounded-lg overflow-x-auto text-sm">
        <code className={`language-${language}`}>{code}</code>
      </pre>
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity h-8 w-8"
        onClick={handleCopy}
      >
        {copied ? (
          <Check className="h-4 w-4 text-green-500" />
        ) : (
          <Copy className="h-4 w-4" />
        )}
      </Button>
    </div>
  )
}

export function DocsPage() {
  const [iframeLoaded, setIframeLoaded] = useState(false)
  const [selectedLanguage, setSelectedLanguage] = useState<
    'curl' | 'javascript' | 'python'
  >('curl')

  useEffect(() => {
    const timer = setTimeout(() => {
      setIframeLoaded(true)
    }, 1000)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">API Documentation</h1>
        <p className="text-muted-foreground mt-2">
          Integrate with Otto Cloud using our REST API
        </p>
      </div>

      <Tabs defaultValue="explorer" className="space-y-4">
        <TabsList>
          <TabsTrigger value="explorer" className="gap-2">
            <Server className="h-4 w-4" />
            API Explorer
          </TabsTrigger>
          <TabsTrigger value="examples" className="gap-2">
            <Code2 className="h-4 w-4" />
            Code Examples
          </TabsTrigger>
          <TabsTrigger value="webhooks" className="gap-2">
            <Webhook className="h-4 w-4" />
            Webhooks
          </TabsTrigger>
          <TabsTrigger value="authentication" className="gap-2">
            <Key className="h-4 w-4" />
            Authentication
          </TabsTrigger>
        </TabsList>

        {/* API Explorer Tab */}
        <TabsContent value="explorer" className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Interactive API Explorer</CardTitle>
                  <CardDescription>
                    Try out API endpoints directly in your browser
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <a
                    href="/api/docs"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gap-2"
                  >
                    <ExternalLink className="h-4 w-4" />
                    Open in New Tab
                  </a>
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="relative rounded-lg border overflow-hidden bg-background">
                {!iframeLoaded && (
                  <div className="absolute inset-0 p-4 space-y-4">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-8 w-1/3" />
                    <Skeleton className="h-32 w-full" />
                    <Skeleton className="h-32 w-full" />
                  </div>
                )}
                <iframe
                  src="/api/docs"
                  title="API Documentation"
                  className="w-full h-[600px] border-0"
                  onLoad={() => setIframeLoaded(true)}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Code Examples Tab */}
        <TabsContent value="examples" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Code Examples</CardTitle>
              <CardDescription>
                Quick start examples for common operations
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Language selector */}
              <div className="flex gap-2">
                {Object.entries(CODE_EXAMPLES).map(([key, { title }]) => (
                  <Button
                    key={key}
                    variant={selectedLanguage === key ? 'default' : 'outline'}
                    size="sm"
                    onClick={() =>
                      setSelectedLanguage(key as 'curl' | 'javascript' | 'python')
                    }
                  >
                    {title}
                  </Button>
                ))}
              </div>

              {/* Examples */}
              <div className="space-y-6">
                <div>
                  <h3 className="font-semibold mb-2">List Projects</h3>
                  <CodeBlock
                    code={CODE_EXAMPLES[selectedLanguage].listProjects}
                    language={selectedLanguage}
                  />
                </div>

                <div>
                  <h3 className="font-semibold mb-2">Start an Agent Run</h3>
                  <CodeBlock
                    code={CODE_EXAMPLES[selectedLanguage].createRun}
                    language={selectedLanguage}
                  />
                </div>

                <div>
                  <h3 className="font-semibold mb-2">Create a Webhook</h3>
                  <CodeBlock
                    code={CODE_EXAMPLES[selectedLanguage].createWebhook}
                    language={selectedLanguage}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Webhooks Tab */}
        <TabsContent value="webhooks" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Webhook Events</CardTitle>
              <CardDescription>
                Otto Cloud can send webhook notifications for various events
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {WEBHOOK_EVENTS.map((event) => (
                <div key={event.event} className="space-y-2">
                  <div className="flex items-center gap-2">
                    <code className="bg-primary/10 text-primary px-2 py-1 rounded text-sm font-mono">
                      {event.event}
                    </code>
                    <span className="text-muted-foreground text-sm">
                      {event.description}
                    </span>
                  </div>
                  <CodeBlock code={event.payload} language="json" />
                </div>
              ))}

              <div className="border-t pt-6 space-y-4">
                <h3 className="font-semibold">Webhook Signature Verification</h3>
                <p className="text-muted-foreground text-sm">
                  All webhooks are signed using HMAC-SHA256. Verify the signature
                  to ensure the webhook is from Otto Cloud.
                </p>
                <CodeBlock
                  code={`const crypto = require('crypto');

function verifyWebhookSignature(payload, signature, secret) {
  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(JSON.stringify(payload))
    .digest('hex');

  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expectedSignature)
  );
}

// In your webhook handler:
const signature = req.headers['x-otto-signature'];
const isValid = verifyWebhookSignature(req.body, signature, webhookSecret);`}
                  language="javascript"
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Authentication Tab */}
        <TabsContent value="authentication" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Authentication</CardTitle>
              <CardDescription>
                Learn how to authenticate with the Otto Cloud API
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-4">
                <h3 className="font-semibold">API Keys</h3>
                <p className="text-muted-foreground text-sm">
                  API keys are the recommended authentication method for
                  server-to-server integrations and CLI tools. Generate API keys
                  from your{' '}
                  <a href="/settings" className="text-primary underline">
                    Settings page
                  </a>
                  .
                </p>
                <CodeBlock
                  code={`curl -X GET "https://api.ottoagent.dev/api/projects" \\
  -H "Authorization: Bearer otto_xxxxxxxxxxxxx" \\
  -H "x-org-id: org_xxxxxxxxxxxxx"`}
                  language="bash"
                />
              </div>

              <div className="space-y-4">
                <h3 className="font-semibold">Organization Context</h3>
                <p className="text-muted-foreground text-sm">
                  Most API endpoints require an organization context. Include your
                  organization ID in the <code>x-org-id</code> header.
                </p>
                <CodeBlock
                  code={`// Required headers for API requests
{
  "Authorization": "Bearer otto_xxxxxxxxxxxxx",
  "x-org-id": "org_xxxxxxxxxxxxx"
}`}
                  language="json"
                />
              </div>

              <div className="space-y-4">
                <h3 className="font-semibold">Device Authorization (CLI)</h3>
                <p className="text-muted-foreground text-sm">
                  The Otto CLI uses the OAuth 2.0 Device Authorization Grant for
                  authentication. Run <code>otto login</code> to authenticate.
                </p>
                <CodeBlock
                  code={`# Install the CLI
npm install -g @otto-cloud/cli

# Authenticate
otto login

# The CLI will display a code and URL
# Open the URL in your browser and enter the code
# After authorization, the CLI stores credentials locally`}
                  language="bash"
                />
              </div>

              <div className="space-y-4">
                <h3 className="font-semibold">Rate Limits</h3>
                <p className="text-muted-foreground text-sm">
                  The API enforces rate limits to ensure fair usage:
                </p>
                <ul className="list-disc list-inside text-sm text-muted-foreground space-y-1">
                  <li>Authentication endpoints: 10 requests/minute</li>
                  <li>API endpoints: 100 requests/minute</li>
                  <li>Run creation: 10 requests/minute</li>
                </ul>
                <p className="text-muted-foreground text-sm mt-2">
                  Rate limit headers are included in all responses:
                </p>
                <CodeBlock
                  code={`X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1705312800`}
                  language="http"
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
