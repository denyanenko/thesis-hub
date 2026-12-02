import { Module } from '@nestjs/common';
import { ChatsModule } from '../chats/chats.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrgUnitsModule } from '../org-units/org-units.module.js';
import { CampaignAnalyticsService } from './campaign-analytics.service.js';
import { CampaignRequestsService } from './campaign-requests.service.js';
import { CampaignsController } from './campaigns.controller.js';
import { CampaignsService } from './campaigns.service.js';

@Module({
  imports: [OrgUnitsModule, ChatsModule, NotificationsModule],
  controllers: [CampaignsController],
  providers: [
    CampaignsService,
    CampaignRequestsService,
    CampaignAnalyticsService,
  ],
  exports: [CampaignsService],
})
export class CampaignsModule {}
