import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import type { ThesisStatus } from '../campaigns.types.js';

const THESIS_STATUSES: ThesisStatus[] = [
  'assigned',
  'topic_submitted',
  'topic_approved',
  'in_progress',
  'ready_for_defense',
  'defended',
  'failed',
  'withdrawn',
];

const trimOrNull = ({ value }: { value: unknown }) => {
  if (value === null) return null;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class UpdateThesisDto {
  @ApiPropertyOptional({ example: 202 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор наукового керівника має бути цілим числом' })
  @Min(1)
  supervisorUserId?: number;

  @ApiPropertyOptional({ enum: THESIS_STATUSES })
  @IsOptional()
  @IsIn(THESIS_STATUSES, { message: 'Некоректний статус кваліфікаційної роботи' })
  status?: ThesisStatus;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Тема українською має бути рядком' })
  @MaxLength(500, { message: 'Тема не може перевищувати 500 символів' })
  titleUk?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Тема англійською має бути рядком' })
  @MaxLength(500, { message: 'Тема не може перевищувати 500 символів' })
  titleEn?: string | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean({ message: 'Прапорець ignoreQuota має бути булевим значенням' })
  ignoreQuota?: boolean;
}
