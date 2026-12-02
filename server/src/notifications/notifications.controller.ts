import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.service.js';
import { Auth } from '../auth/decorators/auth.decorator.js';
import { ListNotificationsQueryDto } from './dto/notifications.dto.js';
import { NotificationsService } from './notifications.service.js';
import type {
  SystemNotificationItem,
  SystemNotificationsListResponse,
  SystemNotificationUnreadCountResponse,
} from './notifications.types.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Сповіщення')
@Controller('notifications')
@Auth()
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'Список системних сповіщень поточного користувача' })
  list(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListNotificationsQueryDto,
  ): Promise<SystemNotificationsListResponse> {
    return this.notificationsService.listForUser(req.user.sub, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Кількість непрочитаних системних сповіщень' })
  getUnreadCount(
    @Req() req: AuthenticatedRequest,
  ): Promise<SystemNotificationUnreadCountResponse> {
    return this.notificationsService.getUnreadCount(req.user.sub);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Позначити одне сповіщення як прочитане' })
  markAsRead(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ notification: SystemNotificationItem; unreadCount: number }> {
    return this.notificationsService.markAsRead(req.user.sub, id);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Позначити всі сповіщення як прочитані' })
  markAllAsRead(
    @Req() req: AuthenticatedRequest,
  ): Promise<{ updatedCount: number; unreadCount: number }> {
    return this.notificationsService.markAllAsRead(req.user.sub);
  }
}
