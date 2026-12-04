import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

function trimRequired({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function trimOrNull({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class SubmitThesisTopicDto {
  @ApiProperty({
    description: 'Назва кваліфікаційної роботи українською мовою',
    minLength: 5,
    maxLength: 500,
  })
  @Transform(trimRequired)
  @IsString({ message: 'Назва теми українською має бути рядком' })
  @MinLength(5, {
    message: 'Назва теми українською має містити щонайменше 5 символів',
  })
  @MaxLength(500, {
    message: 'Назва теми українською не може перевищувати 500 символів',
  })
  titleUk!: string;

  @ApiPropertyOptional({
    description: 'Переклад назви кваліфікаційної роботи англійською мовою',
    maxLength: 500,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Переклад теми англійською має бути рядком' })
  @MaxLength(500, {
    message: 'Переклад теми англійською не може перевищувати 500 символів',
  })
  titleEn?: string | null;

  @ApiPropertyOptional({
    description: 'Коментар студента до поданої теми (опціонально)',
    maxLength: 1000,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Коментар має бути рядком' })
  @MaxLength(1000, {
    message: 'Коментар не може перевищувати 1000 символів',
  })
  comment?: string | null;
}

export class DecideThesisTopicDto {
  @ApiProperty({
    enum: ['approve', 'reject'],
    description: 'Рішення наукового керівника щодо поданої теми',
  })
  @IsIn(['approve', 'reject'], {
    message: 'Рішення має бути approve або reject',
  })
  decision!: 'approve' | 'reject';

  @ApiPropertyOptional({
    description: 'Коментар керівника (обов’язковий у разі відхилення)',
    maxLength: 1000,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Коментар має бути рядком' })
  @MaxLength(1000, {
    message: 'Коментар не може перевищувати 1000 символів',
  })
  comment?: string | null;
}

export class UpdateThesisTopicDto {
  @ApiProperty({
    description: 'Затверджена назва роботи українською мовою',
    minLength: 5,
    maxLength: 500,
  })
  @Transform(trimRequired)
  @IsString({ message: 'Назва теми українською має бути рядком' })
  @MinLength(5, {
    message: 'Назва теми українською має містити щонайменше 5 символів',
  })
  @MaxLength(500, {
    message: 'Назва теми українською не може перевищувати 500 символів',
  })
  titleUk!: string;

  @ApiPropertyOptional({
    description: 'Затверджений переклад назви роботи англійською мовою',
    maxLength: 500,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Переклад теми англійською має бути рядком' })
  @MaxLength(500, {
    message: 'Переклад теми англійською не може перевищувати 500 символів',
  })
  titleEn?: string | null;

  @ApiPropertyOptional({
    description: 'Примітка керівника або адміністратора (опціонально)',
    maxLength: 1000,
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Коментар має бути рядком' })
  @MaxLength(1000, {
    message: 'Коментар не може перевищувати 1000 символів',
  })
  comment?: string | null;
}
