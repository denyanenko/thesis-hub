import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { CampaignStudentOverrideType } from '../campaigns.types.js';

const OVERRIDE_TYPES: CampaignStudentOverrideType[] = ['include', 'exclude'];

const trimOrNull = ({ value }: { value: unknown }) => {
  if (value === null) return null;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class UpsertStudentOverrideDto {
  @ApiProperty({ enum: OVERRIDE_TYPES, example: 'include' })
  @IsIn(OVERRIDE_TYPES, { message: 'Оберіть коректний тип правила участі' })
  overrideType!: CampaignStudentOverrideType;

  @ApiPropertyOptional({ example: 'Повторний захист', nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Причина має бути рядком' })
  @MaxLength(500, { message: 'Причина не може перевищувати 500 символів' })
  reason?: string | null;
}
