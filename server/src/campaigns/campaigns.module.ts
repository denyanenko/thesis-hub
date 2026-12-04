import { Module } from '@nestjs/common';
import { ChatsModule } from '../chats/chats.module.js';
import { DeadlinesModule } from '../deadlines/deadlines.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrgUnitsModule } from '../org-units/org-units.module.js';
import { CampaignAnalyticsService } from './campaign-analytics.service.js';
import { CampaignDefenseService } from './campaign-defense.service.js';
import { CampaignExportService } from './campaign-export.service.js';
import { CampaignRequestsService } from './campaign-requests.service.js';
import { CampaignTopicsService } from './campaign-topics.service.js';
import { CampaignsController } from './campaigns.controller.js';
import { CampaignsService } from './campaigns.service.js';

@Module({
  imports: [OrgUnitsModule, ChatsModule, NotificationsModule, DeadlinesModule],
  controllers: [CampaignsController],
  providers: [
    CampaignsService,
    CampaignRequestsService,
    CampaignAnalyticsService,
    CampaignTopicsService,
    CampaignDefenseService,
    CampaignExportService,
  ],
  exports: [CampaignsService],
})
export class CampaignsModule {}
