import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trimOrNull = ({ value }: { value: unknown }) => {
  if (value === null) return null;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const toNullableNumber = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined || value === '') return value === '' ? null : value;
  return Number(value);
};

export class UpdateCampaignDto {
  @ApiPropertyOptional({ example: 'ІСТ — Бакалаври 2026' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Назва кампанії має бути рядком' })
  @IsNotEmpty({ message: 'Назва кампанії не може бути порожньою' })
  @MaxLength(200, { message: 'Назва кампанії не може перевищувати 200 символів' })
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Опис має бути рядком' })
  @MaxLength(4000, { message: 'Опис не може перевищувати 4000 символів' })
  description?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(toNullableNumber)
  @IsInt({ message: 'Типова квота має бути цілим числом' })
  @Min(0, { message: 'Типова квота не може бути від’ємною' })
  @Max(200, { message: 'Типова квота не може перевищувати 200' })
  defaultSupervisorQuota?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Ліміт заявок має бути цілим числом' })
  @Min(1, { message: 'Ліміт заявок має бути не менше 1' })
  @Max(20, { message: 'Ліміт заявок не може перевищувати 20' })
  maxActiveRequests?: number;

  @ApiPropertyOptional({
    description: 'Обов’язковість перекладу теми роботи англійською мовою',
  })
  @IsOptional()
  @IsBoolean({ message: 'Поле обов’язковості перекладу теми має бути булевим значенням' })
  requireEnglishTitle?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsDateString({}, { message: 'Некоректна дата початку вибору керівника' })
  selectionStartsAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsDateString({}, { message: 'Некоректна дата завершення вибору керівника' })
  selectionEndsAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsDateString({}, { message: 'Некоректна дата початку захисту' })
  defenseStartsAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsDateString({}, { message: 'Некоректна дата завершення захисту' })
  defenseEndsAt?: string | null;
}
