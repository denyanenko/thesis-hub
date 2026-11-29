import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import type { CampaignStatus } from '../campaigns.types.js';

const CAMPAIGN_STATUSES: CampaignStatus[] = [
  'draft',
  'supervisor_selection',
  'in_progress',
  'defense',
  'completed',
];

export class UpdateCampaignStatusDto {
  @ApiProperty({ enum: CAMPAIGN_STATUSES, example: 'supervisor_selection' })
  @IsIn(CAMPAIGN_STATUSES, { message: 'Оберіть коректний етап кампанії' })
  status!: CampaignStatus;
}
