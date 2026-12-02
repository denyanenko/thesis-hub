import { Injectable } from '@nestjs/common';
import type { Server } from 'socket.io';
import type {
  SystemSocketNotificationEvent,
  SystemSocketNotificationReadEvent,
} from '../notifications/notifications.types.js';
import type {
  ChatSocketNewMessageEvent,
  ChatSocketPresenceEvent,
  ChatSocketReadSyncEvent,
  ChatSocketRoomUpdatedEvent,
  ChatSocketTypingEvent,
} from './chats.types.js';

export function getUserSocketRoom(userId: number): string {
  return `user:${userId}`;
}

@Injectable()
export class ChatRealtimeService {
  private server: Server | null = null;
  private readonly userSockets = new Map<number, Set<string>>();
  private readonly socketFocusedRoom = new Map<string, number | null>();

  attachServer(server: Server): void {
    this.server = server;
  }

  /** Повертає true, якщо користувач щойно перейшов у статус «у мережі» (0 -> 1 активних з'єднань). */
  registerSocket(userId: number, socketId: string): boolean {
    let sockets = this.userSockets.get(userId);
    const wasOffline = !sockets || sockets.size === 0;
    if (!sockets) {
      sockets = new Set<string>();
      this.userSockets.set(userId, sockets);
    }
    sockets.add(socketId);
    this.socketFocusedRoom.set(socketId, null);
    return wasOffline;
  }

  /** Повертає true, якщо користувач щойно перейшов у статус «офлайн» (закрито останнє з'єднання). */
  unregisterSocket(userId: number, socketId: string): boolean {
    let wentOffline = false;
    const sockets = this.userSockets.get(userId);
    if (sockets) {
      sockets.delete(socketId);
      if (sockets.size === 0) {
        this.userSockets.delete(userId);
        wentOffline = true;
      }
    }
    this.socketFocusedRoom.delete(socketId);
    return wentOffline;
  }

  setFocusedRoom(socketId: string, roomId: number | null): void {
    if (!this.socketFocusedRoom.has(socketId)) return;
    this.socketFocusedRoom.set(socketId, roomId);
  }

  isUserOnline(userId: number): boolean {
    const sockets = this.userSockets.get(userId);
    return Boolean(sockets && sockets.size > 0);
  }

  isUserFocusingRoom(userId: number, roomId: number): boolean {
    const sockets = this.userSockets.get(userId);
    if (!sockets || sockets.size === 0) return false;
    for (const socketId of sockets) {
      if (this.socketFocusedRoom.get(socketId) === roomId) {
        return true;
      }
    }
    return false;
  }

  emitNewMessage(
    recipientUserIds: number[],
    payload: ChatSocketNewMessageEvent,
  ): void {
    if (!this.server || recipientUserIds.length === 0) return;
    for (const userId of recipientUserIds) {
      this.server.to(getUserSocketRoom(userId)).emit('chat:message', payload);
    }
  }

  emitReadSync(userId: number, payload: ChatSocketReadSyncEvent): void {
    if (!this.server) return;
    this.server.to(getUserSocketRoom(userId)).emit('chat:read', payload);
  }

  emitTyping(
    recipientUserIds: number[],
    payload: ChatSocketTypingEvent,
  ): void {
    if (!this.server || recipientUserIds.length === 0) return;
    for (const userId of recipientUserIds) {
      this.server.to(getUserSocketRoom(userId)).emit('chat:typing', payload);
    }
  }

  emitRoomUpdated(
    recipientUserIds: number[],
    payload: ChatSocketRoomUpdatedEvent,
  ): void {
    if (!this.server || recipientUserIds.length === 0) return;
    for (const userId of recipientUserIds) {
      this.server
        .to(getUserSocketRoom(userId))
        .emit('chat:room_updated', payload);
    }
  }

  emitPresence(
    recipientUserIds: number[],
    payload: ChatSocketPresenceEvent,
  ): void {
    if (!this.server || recipientUserIds.length === 0) return;
    for (const userId of recipientUserIds) {
      this.server.to(getUserSocketRoom(userId)).emit('chat:presence', payload);
    }
  }

  emitSystemNotification(
    userId: number,
    payload: SystemSocketNotificationEvent,
  ): void {
    if (!this.server) return;
    this.server
      .to(getUserSocketRoom(userId))
      .emit('system:notification', payload);
  }

  emitSystemNotificationRead(
    userId: number,
    payload: SystemSocketNotificationReadEvent,
  ): void {
    if (!this.server) return;
    this.server
      .to(getUserSocketRoom(userId))
      .emit('system:notification_read', payload);
  }
}
