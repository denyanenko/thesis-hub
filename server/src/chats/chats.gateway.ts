import { Inject, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { parse as parseCookie } from 'cookie';
import { eq } from 'drizzle-orm';
import type { Server, Socket } from 'socket.io';
import { ACCESS_COOKIE } from '../auth/auth-cookies.util.js';
import type { JwtPayload } from '../auth/auth.service.js';
import { AppConfigService } from '../config/app-config.service.js';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import { users } from '../database/schema.js';
import {
  ChatRealtimeService,
  getUserSocketRoom,
} from './chat-realtime.service.js';
import { ChatsService } from './chats.service.js';

interface AuthenticatedSocketData {
  userId?: number;
  role?: JwtPayload['role'];
}

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isPrivateNetworkOrigin(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);
    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1'
    ) {
      return true;
    }
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

@WebSocketGateway({
  namespace: '/chats',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class ChatsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(ChatsGateway.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly jwtService: JwtService,
    private readonly config: AppConfigService,
    private readonly realtime: ChatRealtimeService,
    private readonly chatsService: ChatsService,
  ) {}

  afterInit(server: Server): void {
    this.realtime.attachServer(server);
    server.use((socket, next) => {
      void this.authenticateSocket(socket).then(
        () => next(),
        (err: Error) => next(err),
      );
    });
    this.logger.log('WebSocket-шлюз чатів (/chats) ініціалізовано');
  }

  private async authenticateSocket(client: Socket): Promise<void> {
    const origin = client.handshake.headers.origin;
    const allowedOrigin = this.config.get('FRONTEND_URL').replace(/\/+$/, '');
    const normalizedOrigin = origin?.replace(/\/+$/, '');
    const isDev = this.config.get('NODE_ENV') === 'development';

    if (
      normalizedOrigin &&
      normalizedOrigin !== allowedOrigin &&
      !(isDev && isPrivateNetworkOrigin(normalizedOrigin))
    ) {
      this.logger.warn(
        `Відхилено WebSocket-підключення з недозволеного Origin: ${origin} (очікується ${allowedOrigin})`,
      );
      throw new Error('FORBIDDEN_ORIGIN');
    }

    const cookieHeader = client.handshake.headers.cookie;
    if (!cookieHeader) {
      throw new Error('UNAUTHORIZED');
    }

    const parsedCookies = parseCookie(cookieHeader);
    const token = parsedCookies[ACCESS_COOKIE];
    if (!token) {
      throw new Error('UNAUTHORIZED');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.config.get('JWT_ACCESS_SECRET'),
      });
    } catch {
      throw new Error('UNAUTHORIZED');
    }

    const [userRow] = await this.db
      .select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);

    if (!userRow || !userRow.isActive) {
      throw new Error('UNAUTHORIZED');
    }

    const data = client.data as AuthenticatedSocketData;
    data.userId = userRow.id;
    data.role = payload.role;
  }

  async handleConnection(client: Socket): Promise<void> {
    const userId = this.getSocketUserId(client);
    if (!userId) {
      client.disconnect(true);
      return;
    }

    await client.join(getUserSocketRoom(userId));
    const wentOnline = this.realtime.registerSocket(userId, client.id);
    if (wentOnline) {
      void this.chatsService.broadcastPresence(userId, true).catch(() => {});
    }
  }

  handleDisconnect(client: Socket): void {
    const data = client.data as AuthenticatedSocketData;
    if (typeof data.userId === 'number') {
      const wentOffline = this.realtime.unregisterSocket(
        data.userId,
        client.id,
      );
      if (wentOffline) {
        void this.chatsService
          .broadcastPresence(data.userId, false)
          .catch(() => {});
      }
    }
  }

  @SubscribeMessage('chat:focus')
  handleFocus(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): void {
    const userId = this.getSocketUserId(client);
    if (!userId) return;

    const rawRoomId =
      body && typeof body === 'object'
        ? (body as { roomId?: unknown }).roomId
        : null;

    if (
      typeof rawRoomId === 'number' &&
      Number.isInteger(rawRoomId) &&
      rawRoomId > 0
    ) {
      this.realtime.setFocusedRoom(client.id, rawRoomId);
    } else {
      this.realtime.setFocusedRoom(client.id, null);
    }
  }

  @SubscribeMessage('chat:send')
  async handleSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<
    | { ok: true; message: Awaited<ReturnType<ChatsService['sendMessage']>> }
    | { ok: false; error: string }
  > {
    const userId = this.getSocketUserId(client);
    if (!userId) {
      return { ok: false, error: 'Необхідна автентифікація' };
    }

    if (!body || typeof body !== 'object') {
      return { ok: false, error: 'Некоректний формат запиту' };
    }

    const payload = body as {
      roomId?: unknown;
      content?: unknown;
      clientMessageId?: unknown;
    };

    const roomId = Number(payload.roomId);
    if (!Number.isInteger(roomId) || roomId <= 0) {
      return { ok: false, error: 'Некоректний ідентифікатор чату' };
    }

    if (typeof payload.content !== 'string') {
      return { ok: false, error: 'Текст повідомлення має бути рядком' };
    }

    const trimmed = payload.content.trim();
    if (!trimmed) {
      return { ok: false, error: 'Повідомлення не може бути порожнім' };
    }
    if (trimmed.length > 4000) {
      return {
        ok: false,
        error: 'Повідомлення не може перевищувати 4000 символів',
      };
    }

    const clientMessageId =
      typeof payload.clientMessageId === 'string' &&
      UUID_V4_RE.test(payload.clientMessageId)
        ? payload.clientMessageId
        : undefined;

    try {
      const message = await this.chatsService.sendMessage(userId, roomId, {
        content: trimmed,
        clientMessageId,
      });
      return { ok: true, message };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Не вдалося надіслати повідомлення';
      return { ok: false, error: message };
    }
  }

  @SubscribeMessage('chat:read')
  async handleRead(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<{ ok: boolean }> {
    const userId = this.getSocketUserId(client);
    if (!userId || !body || typeof body !== 'object') {
      return { ok: false };
    }

    const payload = body as { roomId?: unknown; messageId?: unknown };
    const roomId = Number(payload.roomId);
    const messageId = Number(payload.messageId);
    if (
      !Number.isInteger(roomId) ||
      roomId <= 0 ||
      !Number.isInteger(messageId) ||
      messageId <= 0
    ) {
      return { ok: false };
    }

    try {
      await this.chatsService.markAsRead(userId, roomId, messageId);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  @SubscribeMessage('chat:typing')
  async handleTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const userId = this.getSocketUserId(client);
    if (!userId || !body || typeof body !== 'object') return;

    const payload = body as { roomId?: unknown; isTyping?: unknown };
    const roomId = Number(payload.roomId);
    if (!Number.isInteger(roomId) || roomId <= 0) return;

    try {
      await this.chatsService.broadcastTyping(
        userId,
        roomId,
        Boolean(payload.isTyping),
      );
    } catch {
      // Ігноруємо некритичні помилки індикатора набору тексту
    }
  }

  private getSocketUserId(client: Socket): number | null {
    const data = client.data as AuthenticatedSocketData;
    return typeof data.userId === 'number' ? data.userId : null;
  }
}
