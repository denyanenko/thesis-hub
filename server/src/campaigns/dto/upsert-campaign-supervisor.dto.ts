import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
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

export class UpsertCampaignSupervisorDto {
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean({ message: 'Прапорець участі має бути булевим значенням' })
  isParticipating?: boolean;

  @ApiPropertyOptional({
    example: 6,
    nullable: true,
    description: 'Індивідуальна квота (null — успадкувати типову квоту кампанії)',
  })
  @IsOptional()
  @Transform(toNullableNumber)
  @IsInt({ message: 'Квота має бути цілим числом' })
  @Min(0, { message: 'Квота не може бути від’ємною' })
  @Max(200, { message: 'Квота не може перевищувати 200' })
  maxStudents?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Примітка має бути рядком' })
  @MaxLength(500, { message: 'Примітка не може перевищувати 500 символів' })
  note?: string | null;
}
