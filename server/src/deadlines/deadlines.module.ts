import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrgUnitsModule } from '../org-units/org-units.module.js';
import { DeadlineRemindersService } from './deadline-reminders.service.js';
import { DeadlinesController } from './deadlines.controller.js';
import { DeadlinesService } from './deadlines.service.js';

@Module({
  imports: [OrgUnitsModule, NotificationsModule],
  controllers: [DeadlinesController],
  providers: [DeadlinesService, DeadlineRemindersService],
  exports: [DeadlinesService],
})
export class DeadlinesModule {}
