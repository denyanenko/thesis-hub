import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import type { DegreeLevel } from '../../educational-programs/educational-programs.types.js';
import type { CampaignStatus } from '../campaigns.types.js';

const CAMPAIGN_STATUSES: CampaignStatus[] = [
  'draft',
  'supervisor_selection',
  'in_progress',
  'defense',
  'completed',
];

const DEGREE_LEVELS: DegreeLevel[] = ['bachelor', 'master', 'phd'];

export class ListCampaignsQueryDto {
  @ApiPropertyOptional({ enum: CAMPAIGN_STATUSES })
  @IsOptional()
  @IsIn(CAMPAIGN_STATUSES, { message: 'Некоректний статус кампанії' })
  status?: CampaignStatus;

  @ApiPropertyOptional({ enum: DEGREE_LEVELS })
  @IsOptional()
  @IsIn(DEGREE_LEVELS, { message: 'Некоректний освітній рівень' })
  degreeLevel?: DegreeLevel;

  @ApiPropertyOptional({ example: '2025/2026' })
  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @Matches(/^[0-9]{4}\/[0-9]{4}$/, {
    message: 'Навчальний рік має бути у форматі РРРР/РРРР (напр. 2025/2026)',
  })
  academicYear?: string;

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор підрозділу має бути цілим числом' })
  @Min(1)
  orgUnitId?: number;

  @ApiPropertyOptional({ example: 'ІСТ' })
  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @MaxLength(120)
  q?: string;
}
