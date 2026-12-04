import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type {
  CalendarEventSource,
  DeadlineKind,
  DeadlineScope,
} from '../deadlines.types.js';

const DEADLINE_SCOPES: DeadlineScope[] = [
  'campaign',
  'group',
  'supervisor_group',
  'thesis',
  'personal',
];

const DEADLINE_KINDS: DeadlineKind[] = ['milestone', 'topic_approval', 'info'];

const CALENDAR_SOURCES: CalendarEventSource[] = [
  'system',
  'campaign',
  'group',
  'supervisor_group',
  'thesis',
  'personal',
];

function trimOrNull({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function trimRequired({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CalendarQueryDto {
  @ApiPropertyOptional({
    description: 'Початок періоду вибірки (ISO 8601)',
  })
  @IsOptional()
  @IsISO8601({}, { message: 'Некоректний формат початкової дати періоду' })
  from?: string;

  @ApiPropertyOptional({
    description: 'Кінець періоду вибірки (ISO 8601)',
  })
  @IsOptional()
  @IsISO8601({}, { message: 'Некоректний формат кінцевої дати періоду' })
  to?: string;

  @ApiPropertyOptional({ description: 'Фільтр за ідентифікатором кампанії' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор кампанії має бути цілим числом' })
  @Min(1)
  campaignId?: number;

  @ApiPropertyOptional({
    enum: CALENDAR_SOURCES,
    description: 'Фільтр за джерелом події',
  })
  @IsOptional()
  @IsIn(CALENDAR_SOURCES, { message: 'Некоректне джерело події' })
  source?: CalendarEventSource;
}

export class CreateDeadlineDto {
  @ApiProperty({
    enum: DEADLINE_SCOPES,
    description: 'Область дії дедлайну',
  })
  @IsIn(DEADLINE_SCOPES, { message: 'Некоректна область дії дедлайну' })
  scope!: DeadlineScope;

  @ApiPropertyOptional({
    enum: DEADLINE_KINDS,
    default: 'milestone',
    description: 'Тип дедлайну (контрольна точка, затвердження теми або інформаційна подія)',
  })
  @IsOptional()
  @IsIn(DEADLINE_KINDS, { message: 'Некоректний тип дедлайну' })
  kind?: DeadlineKind;

  @ApiPropertyOptional({ description: 'Ідентифікатор кампанії (обов’язковий для не-особистих дедлайнів)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор кампанії має бути цілим числом' })
  @Min(1)
  campaignId?: number | null;

  @ApiPropertyOptional({ description: 'Ідентифікатор групи (для scope = group)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор групи має бути цілим числом' })
  @Min(1)
  groupId?: number | null;

  @ApiPropertyOptional({ description: 'Ідентифікатор роботи (для scope = thesis)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор роботи має бути цілим числом' })
  @Min(1)
  thesisId?: number | null;

  @ApiProperty({
    description: 'Назва дедлайну',
    maxLength: 200,
    example: 'Надіслати роботу на нормоконтроль',
  })
  @Transform(trimRequired)
  @IsString({ message: 'Назва дедлайну має бути рядком' })
  @MinLength(1, { message: 'Вкажіть назву дедлайну' })
  @MaxLength(200, { message: 'Назва дедлайну не може перевищувати 200 символів' })
  title!: string;

  @ApiPropertyOptional({
    description: 'Опис, інструкції або корисні посилання',
    maxLength: 2000,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Опис дедлайну має бути рядком' })
  @MaxLength(2000, { message: 'Опис дедлайну не може перевищувати 2000 символів' })
  description?: string | null;

  @ApiPropertyOptional({
    description: 'Дата початку виконання етапу (опціонально, ISO 8601)',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsISO8601({}, { message: 'Некоректний формат початкової дати' })
  startAt?: string | null;

  @ApiProperty({
    description: 'Кінцевий строк виконання (ISO 8601)',
  })
  @IsISO8601({}, { message: 'Вкажіть коректну кінцеву дату дедлайну' })
  dueAt!: string;

  @ApiPropertyOptional({
    description: 'Чи враховувати дедлайн у статистиці дотримання дедлайнів',
    default: true,
  })
  @IsOptional()
  @IsBoolean({ message: 'Поле countsForStats має бути булевим значенням' })
  countsForStats?: boolean;
}

export class UpdateDeadlineDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @Transform(trimRequired)
  @IsString({ message: 'Назва дедлайну має бути рядком' })
  @MinLength(1, { message: 'Назва дедлайну не може бути порожньою' })
  @MaxLength(200, { message: 'Назва дедлайну не може перевищувати 200 символів' })
  title?: string;

  @ApiPropertyOptional({ maxLength: 2000, nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Опис дедлайну має бути рядком' })
  @MaxLength(2000, { message: 'Опис дедлайну не може перевищувати 2000 символів' })
  description?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsISO8601({}, { message: 'Некоректний формат початкової дати' })
  startAt?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601({}, { message: 'Некоректний формат кінцевої дати' })
  dueAt?: string;

  @ApiPropertyOptional({ enum: DEADLINE_KINDS })
  @IsOptional()
  @IsIn(DEADLINE_KINDS, { message: 'Некоректний тип дедлайну' })
  kind?: DeadlineKind;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean({ message: 'Поле countsForStats має бути булевим значенням' })
  countsForStats?: boolean;
}

export class SubmitDeadlineDto {
  @ApiPropertyOptional({
    description: 'Коментар студента щодо виконання етапу (опціонально)',
    maxLength: 1000,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Коментар має бути рядком' })
  @MaxLength(1000, { message: 'Коментар не може перевищувати 1000 символів' })
  comment?: string | null;
}

export class ReviewDeadlineSubmissionDto {
  @ApiProperty({ description: 'Ідентифікатор студента' })
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор студента має бути цілим числом' })
  @Min(1)
  studentUserId!: number;

  @ApiProperty({
    enum: ['approve', 'request_revision', 'mark_completed', 'reset'],
    description: 'Дія перевірки виконання дедлайну',
  })
  @IsIn(['approve', 'request_revision', 'mark_completed', 'reset'], {
    message: 'Некоректна дія перевірки',
  })
  action!: 'approve' | 'request_revision' | 'mark_completed' | 'reset';

  @ApiPropertyOptional({
    description: 'Коментар керівника або адміністратора',
    maxLength: 1000,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Коментар має бути рядком' })
  @MaxLength(1000, { message: 'Коментар не може перевищувати 1000 символів' })
  comment?: string | null;
}
