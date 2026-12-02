import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.service.js';
import { Auth } from '../auth/decorators/auth.decorator.js';
import { ChatNotificationsService } from './chat-notifications.service.js';
import { ChatsService } from './chats.service.js';
import {
  CreateAdminDirectChatDto,
  CreateSupervisorGroupChatDto,
  DeletePushSubscriptionDto,
  ListAdminContactsQueryDto,
  ListMessagesQueryDto,
  MarkChatReadDto,
  SendMessageDto,
  ToggleChatMuteDto,
  UpdateNotificationPreferencesDto,
  UpsertPushSubscriptionDto,
} from './dto/chats.dto.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Чати та сповіщення')
@Controller('chats')
@Auth()
export class ChatsController {
  constructor(
    private readonly chatsService: ChatsService,
    private readonly notificationsService: ChatNotificationsService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Отримати список усіх чатів поточного користувача з лічильниками непрочитаних',
  })
  listRooms(@Req() req: AuthenticatedRequest) {
    return this.chatsService.listRooms(req.user.sub);
  }

  @Get('unread-summary')
  @ApiOperation({
    summary: 'Отримати загальну кількість непрочитаних повідомлень користувача',
  })
  getUnreadSummary(@Req() req: AuthenticatedRequest) {
    return this.chatsService.getUnreadSummary(req.user.sub);
  }

  @Get('contacts')
  @Auth('admin')
  @ApiOperation({
    summary:
      'Отримати список користувачів, яким адміністратор може написати (свій рівень і нижче + адмін на рівень вище)',
  })
  listAdminContacts(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListAdminContactsQueryDto,
  ) {
    return this.chatsService.listAdminContacts(req.user.sub, query.search);
  }

  @Post('supervision-request/:requestId')
  @Auth('supervisor')
  @ApiOperation({
    summary:
      'Ініціювати або відкрити чат зі студентом під час розгляду його заявки на керівництво',
  })
  openSupervisionRequestChat(
    @Req() req: AuthenticatedRequest,
    @Param('requestId', ParseIntPipe) requestId: number,
  ) {
    return this.chatsService.openOrCreateSupervisionRequestChat(
      req.user.sub,
      requestId,
    );
  }

  @Post('theses/:thesisId')
  @Auth('supervisor', 'student')
  @ApiOperation({
    summary: 'Відкрити чат за затвердженою кваліфікаційною роботою',
  })
  openThesisChat(
    @Req() req: AuthenticatedRequest,
    @Param('thesisId', ParseIntPipe) thesisId: number,
  ) {
    return this.chatsService.openOrCreateThesisChat(req.user.sub, thesisId);
  }

  @Post('supervisor-group/:campaignId')
  @Auth('supervisor')
  @ApiOperation({
    summary:
      'Створити або відкрити груповий чат керівника з усіма його підопічними в кампанії',
  })
  openSupervisorGroupChat(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId', ParseIntPipe) campaignId: number,
    @Body() dto: CreateSupervisorGroupChatDto,
  ) {
    return this.chatsService.openOrCreateSupervisorGroupChat(
      req.user.sub,
      campaignId,
      dto,
    );
  }

  @Post('admin-direct')
  @Auth('admin')
  @ApiOperation({
    summary:
      'Ініціювати або відкрити прямий чат адміністратора з доступним користувачем',
  })
  openAdminDirectChat(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateAdminDirectChatDto,
  ) {
    return this.chatsService.openOrCreateAdminDirectChat(req.user.sub, dto);
  }

  @Get('notifications/preferences')
  @ApiOperation({
    summary: 'Отримати налаштування сповіщень чату поточного користувача',
  })
  getNotificationPreferences(@Req() req: AuthenticatedRequest) {
    return this.notificationsService.getPreferences(req.user.sub);
  }

  @Patch('notifications/preferences')
  @ApiOperation({
    summary:
      'Оновити налаштування сповіщень чату (In-app, Web Push, Email-дайджест)',
  })
  updateNotificationPreferences(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.notificationsService.updatePreferences(req.user.sub, dto);
  }

  @Post('notifications/push-subscriptions')
  @ApiOperation({
    summary: 'Зареєструвати Web Push-підписку поточного браузера',
  })
  upsertPushSubscription(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpsertPushSubscriptionDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.notificationsService.upsertPushSubscription(
      req.user.sub,
      dto,
      userAgent ?? null,
    );
  }

  @Delete('notifications/push-subscriptions')
  @ApiOperation({
    summary: 'Видалити Web Push-підписку поточного браузера',
  })
  deletePushSubscription(
    @Req() req: AuthenticatedRequest,
    @Body() dto: DeletePushSubscriptionDto,
  ) {
    return this.notificationsService.deletePushSubscription(
      req.user.sub,
      dto.endpoint,
    );
  }

  @Post('notifications/push-test')
  @ApiOperation({
    summary: 'Надіслати тестове Web Push-сповіщення на підключені пристрої',
  })
  sendTestPush(@Req() req: AuthenticatedRequest) {
    return this.notificationsService.sendTestWebPush(req.user.sub);
  }

  @Get(':roomId')
  @ApiOperation({ summary: 'Отримати деталі чату та список учасників' })
  getRoomDetail(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
  ) {
    return this.chatsService.getRoomDetail(req.user.sub, roomId);
  }

  @Get(':roomId/messages')
  @ApiOperation({
    summary:
      'Отримати сторінку повідомлень чату (cursor-пагінація або вікно навколо непрочитаних)',
  })
  getMessages(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Query() query: ListMessagesQueryDto,
  ) {
    return this.chatsService.getMessages(req.user.sub, roomId, query);
  }

  @Post(':roomId/messages')
  @ApiOperation({
    summary: 'Надіслати повідомлення у чат (REST-альтернатива WebSocket)',
  })
  sendMessage(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Body() dto: SendMessageDto,
  ) {
    return this.chatsService.sendMessage(req.user.sub, roomId, dto);
  }

  @Put(':roomId/read')
  @ApiOperation({
    summary:
      'Позначити повідомлення в чаті як прочитані до вказаного messageId',
  })
  markAsRead(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Body() dto: MarkChatReadDto,
  ) {
    return this.chatsService.markAsRead(req.user.sub, roomId, dto.messageId);
  }

  @Patch(':roomId/mute')
  @ApiOperation({
    summary: 'Увімкнути або вимкнути сповіщення для конкретного чату',
  })
  toggleMute(
    @Req() req: AuthenticatedRequest,
    @Param('roomId', ParseIntPipe) roomId: number,
    @Body() dto: ToggleChatMuteDto,
  ) {
    return this.chatsService.toggleMute(req.user.sub, roomId, dto.isMuted);
  }
}
