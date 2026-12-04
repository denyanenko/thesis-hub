import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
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

const toOptionalIntOrNull = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    return Number(trimmed);
  }
  return value;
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

  @ApiPropertyOptional({
    nullable: true,
    minimum: 0,
    maximum: 100,
    example: 92,
    description: 'Підсумкова оцінка захисту (0–100). Допускається лише для статусу «Захищено».',
  })
  @IsOptional()
  @Transform(toOptionalIntOrNull)
  @IsInt({ message: 'Оцінка захисту має бути цілим числом від 0 до 100' })
  @Min(0, { message: 'Оцінка захисту не може бути меншою за 0' })
  @Max(100, { message: 'Оцінка захисту не може перевищувати 100' })
  defenseGrade?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-06-18T12:00:00.000Z',
    description: 'Дата захисту (ISO 8601). Допускається лише для статусу «Захищено».',
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsISO8601(
    { strict: true },
    { message: 'Дата захисту має бути у коректному форматі ISO 8601' },
  )
  defendedAt?: string | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean({ message: 'Прапорець ignoreQuota має бути булевим значенням' })
  ignoreQuota?: boolean;
}
