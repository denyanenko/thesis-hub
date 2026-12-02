import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MailModule } from '../mail/mail.module.js';
import { OrgUnitsModule } from '../org-units/org-units.module.js';
import { ChatNotificationsService } from './chat-notifications.service.js';
import { ChatRealtimeService } from './chat-realtime.service.js';
import { ChatsController } from './chats.controller.js';
import { ChatsGateway } from './chats.gateway.js';
import { ChatsService } from './chats.service.js';

@Module({
  imports: [AuthModule, MailModule, OrgUnitsModule],
  controllers: [ChatsController],
  providers: [
    ChatRealtimeService,
    ChatNotificationsService,
    ChatsService,
    ChatsGateway,
  ],
  exports: [ChatsService, ChatRealtimeService, ChatNotificationsService],
})
export class ChatsModule {}
