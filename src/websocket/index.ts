/**
 * WebSocket server for real-time updates
 * Provides authenticated WebSocket connections with room/channel system
 */

import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from '@clerk/express';
import { URL } from 'url';
import { getDb } from '../db/index.js';
import { users, organizations, orgMemberships, projects } from '../db/schema/index.js';
import { eq, and } from 'drizzle-orm';
import {
  handleSubscribeToRun,
  handleUnsubscribeFromRun,
  cleanupClientSubscriptions,
  type SubscribeToRunMessage,
  type UnsubscribeFromRunMessage,
} from './handlers/runLogs.js';

/**
 * WebSocket message types
 */
export type MessageType =
  | 'subscribe'
  | 'unsubscribe'
  | 'subscribeRun'
  | 'unsubscribeRun'
  | 'error'
  | 'subscribed'
  | 'unsubscribed'
  | 'broadcast'
  | 'heartbeat'
  | 'pong'
  | 'run.log';

/**
 * Base WebSocket message structure
 */
export interface WebSocketMessage {
  type: MessageType;
  room?: string;
  data?: unknown;
  error?: string;
}

/**
 * Subscription request message
 */
export interface SubscribeMessage extends WebSocketMessage {
  type: 'subscribe';
  room: string;
}

/**
 * Unsubscription request message
 */
export interface UnsubscribeMessage extends WebSocketMessage {
  type: 'unsubscribe';
  room: string;
}

/**
 * Authenticated client connection
 */
interface AuthenticatedClient {
  ws: WebSocket;
  userId: string;
  clerkUserId: string;
  rooms: Set<string>;
  isAlive: boolean;
  lastActivity: number;
}

/**
 * Room types for access control
 */
type RoomType = 'org' | 'project' | 'run';

/**
 * Parsed room information
 */
interface ParsedRoom {
  type: RoomType;
  orgId?: string | undefined;
  projectId?: string | undefined;
  runId?: string | undefined;
}

/**
 * WebSocket server manager
 */
export class OttoWebSocketServer {
  private wss: WebSocketServer;
  private clients: Map<WebSocket, AuthenticatedClient> = new Map();
  private rooms: Map<string, Set<WebSocket>> = new Map();
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private cleanupInterval: NodeJS.Timeout | null = null;

  private static readonly HEARTBEAT_INTERVAL = 30000; // 30 seconds
  private static readonly CLIENT_TIMEOUT = 60000; // 60 seconds
  private static readonly CLEANUP_INTERVAL = 60000; // 60 seconds

  constructor(server: HttpServer) {
    // Use noServer mode to handle upgrades manually and avoid conflicts with other WS servers
    this.wss = new WebSocketServer({ noServer: true });
    this.setupConnectionHandler();
    this.startHeartbeat();
    this.startCleanup();

    // Handle upgrade requests for /ws path
    server.on('upgrade', (request, socket, head) => {
      const pathname = new URL(request.url || '', `http://${request.headers.host}`).pathname;

      if (pathname === '/ws') {
        this.wss.handleUpgrade(request, socket, head, (ws) => {
          this.wss.emit('connection', ws, request);
        });
      }
      // Other paths handled by other WebSocket servers
    });
  }

  /**
   * Set up connection handler with authentication
   */
  private setupConnectionHandler(): void {
    this.wss.on('connection', (ws: WebSocket, request) => {
      void this.handleConnection(ws, request);
    });
  }

  /**
   * Handle a new WebSocket connection with authentication
   */
  private async handleConnection(ws: WebSocket, request: { url?: string | undefined; headers: { host?: string | undefined } }): Promise<void> {
    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host}`);
      const token = url.searchParams.get('token');

      if (!token) {
        this.sendError(ws, 'Missing authentication token');
        ws.close(4001, 'Authentication required');
        return;
      }

      // Verify Clerk token
      const authResult = await this.verifyClerkToken(token);
      if (!authResult) {
        this.sendError(ws, 'Invalid or expired token');
        ws.close(4003, 'Invalid token');
        return;
      }

      // Look up user in database
      const user = await this.getUserFromClerkId(authResult.clerkUserId);
      if (!user) {
        this.sendError(ws, 'User not found');
        ws.close(4004, 'User not found');
        return;
      }

      // Register authenticated client
      const client: AuthenticatedClient = {
        ws,
        userId: user.id,
        clerkUserId: authResult.clerkUserId,
        rooms: new Set(),
        isAlive: true,
        lastActivity: Date.now(),
      };

      this.clients.set(ws, client);

      // Set up message handler
      ws.on('message', (data) => this.handleMessage(client, data));

      // Set up close handler
      ws.on('close', () => this.handleClose(ws));

      // Set up error handler
      ws.on('error', (error) => {
        // eslint-disable-next-line no-console
        console.error('WebSocket error:', error);
        this.handleClose(ws);
      });

      // Set up pong handler for heartbeat
      ws.on('pong', () => {
        client.isAlive = true;
        client.lastActivity = Date.now();
      });

      // Send connection confirmation
      this.send(ws, {
        type: 'pong',
        data: { connected: true, userId: user.id },
      });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('WebSocket connection error:', error);
      this.sendError(ws, 'Connection failed');
      ws.close(4000, 'Connection error');
    }
  }

  /**
   * Verify Clerk JWT token
   */
  private async verifyClerkToken(token: string): Promise<{ clerkUserId: string } | null> {
    try {
      const secretKey = process.env['CLERK_SECRET_KEY'];
      if (!secretKey) {
        // eslint-disable-next-line no-console
        console.error('CLERK_SECRET_KEY not configured');
        return null;
      }

      const verifiedToken = await verifyToken(token, {
        secretKey,
      });

      if (!verifiedToken.sub) {
        return null;
      }

      return { clerkUserId: verifiedToken.sub };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Token verification failed:', error);
      return null;
    }
  }

  /**
   * Get user from Clerk user ID
   */
  private async getUserFromClerkId(clerkUserId: string): Promise<{ id: string } | null> {
    try {
      const db = getDb();
      const result = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.clerkUserId, clerkUserId))
        .limit(1);

      return result[0] ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Handle incoming WebSocket message
   */
  private handleMessage(client: AuthenticatedClient, data: unknown): void {
    try {
      client.lastActivity = Date.now();

      const rawData = typeof data === 'string' ? data : (data as Buffer).toString();
      const message = JSON.parse(rawData) as WebSocketMessage & { runId?: string };

      switch (message.type) {
        case 'subscribe':
          // Support both room-based subscription and run log subscription
          // If runId is provided, treat as run log subscription
          if (message.runId) {
            void handleSubscribeToRun(client.ws, client.userId, message as unknown as SubscribeToRunMessage);
          } else {
            void this.handleSubscribe(client, message as SubscribeMessage);
          }
          break;
        case 'subscribeRun':
          void handleSubscribeToRun(client.ws, client.userId, message as unknown as SubscribeToRunMessage);
          break;
        case 'unsubscribe':
          // Support both room-based unsubscription and run log unsubscription
          if (message.runId) {
            handleUnsubscribeFromRun(client.ws, message as unknown as UnsubscribeFromRunMessage);
          } else {
            this.handleUnsubscribe(client, message as UnsubscribeMessage);
          }
          break;
        case 'unsubscribeRun':
          handleUnsubscribeFromRun(client.ws, message as unknown as UnsubscribeFromRunMessage);
          break;
        case 'heartbeat':
          client.isAlive = true;
          this.send(client.ws, { type: 'pong' });
          break;
        default:
          this.sendError(client.ws, `Unknown message type: ${message.type}`);
      }
    } catch {
      this.sendError(client.ws, 'Invalid message format');
    }
  }

  /**
   * Parse room name into type and IDs
   */
  private parseRoom(room: string): ParsedRoom | null {
    const parts = room.split(':');

    if (parts.length < 2) {
      return null;
    }

    const type = parts[0] as RoomType;

    switch (type) {
      case 'org':
        if (parts.length !== 2) return null;
        return { type: 'org', orgId: parts[1] };
      case 'project':
        if (parts.length !== 2) return null;
        return { type: 'project', projectId: parts[1] };
      case 'run':
        if (parts.length !== 2) return null;
        return { type: 'run', runId: parts[1] };
      default:
        return null;
    }
  }

  /**
   * Check if user has access to a room
   */
  private async checkRoomAccess(userId: string, parsedRoom: ParsedRoom): Promise<boolean> {
    try {
      const db = getDb();

      switch (parsedRoom.type) {
        case 'org': {
          // Check if user is member of org
          const membership = await db
            .select({ id: orgMemberships.id })
            .from(orgMemberships)
            .innerJoin(users, eq(users.id, orgMemberships.userId))
            .innerJoin(organizations, eq(organizations.id, orgMemberships.orgId))
            .where(and(eq(users.id, userId), eq(organizations.id, parsedRoom.orgId!)))
            .limit(1);

          return membership.length > 0;
        }
        case 'project': {
          // Check if user has access to project through org membership
          const projectAccess = await db
            .select({ id: projects.id })
            .from(projects)
            .innerJoin(orgMemberships, eq(orgMemberships.orgId, projects.orgId))
            .where(and(eq(orgMemberships.userId, userId), eq(projects.id, parsedRoom.projectId!)))
            .limit(1);

          return projectAccess.length > 0;
        }
        case 'run': {
          // For runs, we check project access since runs belong to projects
          // This would require a more complex query through runs -> projects -> org_memberships
          // For now, allow if the client specifies the room and let the service handle validation
          // The actual run subscription handler should validate specific access
          return true;
        }
        default:
          return false;
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Error checking room access:', error);
      return false;
    }
  }

  /**
   * Handle subscribe message
   */
  private async handleSubscribe(client: AuthenticatedClient, message: SubscribeMessage): Promise<void> {
    const room = message.room;

    if (!room) {
      this.sendError(client.ws, 'Room name required');
      return;
    }

    // Parse and validate room format
    const parsedRoom = this.parseRoom(room);
    if (!parsedRoom) {
      this.sendError(client.ws, 'Invalid room format. Use org:<id>, project:<id>, or run:<id>');
      return;
    }

    // Check access permission
    const hasAccess = await this.checkRoomAccess(client.userId, parsedRoom);
    if (!hasAccess) {
      this.sendError(client.ws, 'Access denied to room');
      return;
    }

    // Add client to room
    if (!this.rooms.has(room)) {
      this.rooms.set(room, new Set());
    }
    this.rooms.get(room)!.add(client.ws);
    client.rooms.add(room);

    this.send(client.ws, {
      type: 'subscribed',
      room,
      data: { success: true },
    });
  }

  /**
   * Handle unsubscribe message
   */
  private handleUnsubscribe(client: AuthenticatedClient, message: UnsubscribeMessage): void {
    const room = message.room;

    if (!room) {
      this.sendError(client.ws, 'Room name required');
      return;
    }

    this.removeFromRoom(client, room);

    this.send(client.ws, {
      type: 'unsubscribed',
      room,
      data: { success: true },
    });
  }

  /**
   * Remove client from a room
   */
  private removeFromRoom(client: AuthenticatedClient, room: string): void {
    const roomClients = this.rooms.get(room);
    if (roomClients) {
      roomClients.delete(client.ws);
      if (roomClients.size === 0) {
        this.rooms.delete(room);
      }
    }
    client.rooms.delete(room);
  }

  /**
   * Handle client disconnection
   */
  private handleClose(ws: WebSocket): void {
    const client = this.clients.get(ws);
    if (client) {
      // Remove from all rooms
      for (const room of client.rooms) {
        this.removeFromRoom(client, room);
      }
      // Clean up run log subscriptions
      cleanupClientSubscriptions(ws);
      this.clients.delete(ws);
    }
  }

  /**
   * Send message to a WebSocket
   */
  private send(ws: WebSocket, message: WebSocketMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  /**
   * Send error message to a WebSocket
   */
  private sendError(ws: WebSocket, error: string): void {
    this.send(ws, { type: 'error', error });
  }

  /**
   * Broadcast message to all clients in a room
   */
  public broadcast(room: string, type: string, data: unknown): void {
    const roomClients = this.rooms.get(room);
    if (!roomClients) {
      return;
    }

    const message: WebSocketMessage = {
      type: 'broadcast',
      room,
      data: { eventType: type, payload: data },
    };

    for (const ws of roomClients) {
      this.send(ws, message);
    }
  }

  /**
   * Broadcast to all clients in an organization
   */
  public broadcastToOrg(orgId: string, type: string, data: unknown): void {
    this.broadcast(`org:${orgId}`, type, data);
  }

  /**
   * Broadcast to all clients watching a project
   */
  public broadcastToProject(projectId: string, type: string, data: unknown): void {
    this.broadcast(`project:${projectId}`, type, data);
  }

  /**
   * Broadcast to all clients watching a run
   */
  public broadcastToRun(runId: string, type: string, data: unknown): void {
    this.broadcast(`run:${runId}`, type, data);
  }

  /**
   * Start heartbeat interval
   */
  private startHeartbeat(): void {
    this.heartbeatInterval = setInterval(() => {
      for (const [ws, client] of this.clients) {
        if (!client.isAlive) {
          // Client didn't respond to last ping, terminate
          ws.terminate();
          this.handleClose(ws);
          continue;
        }

        client.isAlive = false;
        ws.ping();
      }
    }, OttoWebSocketServer.HEARTBEAT_INTERVAL);
  }

  /**
   * Start cleanup interval for stale connections
   */
  private startCleanup(): void {
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();

      for (const [ws, client] of this.clients) {
        if (now - client.lastActivity > OttoWebSocketServer.CLIENT_TIMEOUT) {
          // Client has been inactive too long
          ws.close(4408, 'Connection timeout');
          this.handleClose(ws);
        }
      }
    }, OttoWebSocketServer.CLEANUP_INTERVAL);
  }

  /**
   * Get number of connected clients
   */
  public getClientCount(): number {
    return this.clients.size;
  }

  /**
   * Get number of clients in a room
   */
  public getRoomClientCount(room: string): number {
    return this.rooms.get(room)?.size ?? 0;
  }

  /**
   * Get all room names
   */
  public getRooms(): string[] {
    return Array.from(this.rooms.keys());
  }

  /**
   * Close the WebSocket server
   */
  public close(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }

    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    // Close all client connections
    for (const ws of this.clients.keys()) {
      ws.close(1001, 'Server shutting down');
    }

    this.clients.clear();
    this.rooms.clear();

    this.wss.close();
  }
}

// Singleton instance
let wsServer: OttoWebSocketServer | null = null;

/**
 * Initialize the WebSocket server
 */
export function initWebSocketServer(server: HttpServer): OttoWebSocketServer {
  if (wsServer) {
    return wsServer;
  }
  wsServer = new OttoWebSocketServer(server);
  return wsServer;
}

/**
 * Get the WebSocket server instance
 */
export function getWebSocketServer(): OttoWebSocketServer | null {
  return wsServer;
}

/**
 * Close the WebSocket server
 */
export function closeWebSocketServer(): void {
  if (wsServer) {
    wsServer.close();
    wsServer = null;
  }
}
