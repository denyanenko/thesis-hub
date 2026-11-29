import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { CriterionDirection } from '../review-criteria.types.js';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const trimOptionalString = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class CreateReviewCriterionDto {
  @ApiPropertyOptional({
    example: 'CRIT_DEFENSE_PREP',
    description:
      'Внутрішній системний код критерію (необовʼязково — генерується автоматично)',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Код критерію має бути рядком' })
  @Matches(/^[A-Za-z0-9_-]{1,32}$/, {
    message:
      'Код критерію має містити від 1 до 32 символів (латинські літери, цифри, «_» або «-»)',
  })
  code?: string;

  @ApiProperty({
    example: 'Підтримка підготовки до захисту',
    description: 'Назва критерію оцінювання наукового керівника',
  })
  @Transform(trimString)
  @IsString({ message: 'Назва критерію має бути рядком' })
  @MinLength(2, { message: 'Назва критерію має містити щонайменше 2 символи' })
  @MaxLength(200, { message: 'Назва критерію не може перевищувати 200 символів' })
  name!: string;

  @ApiPropertyOptional({
    example:
      'Допомога з репетицією доповіді, оформленням презентації та підготовкою до запитань комісії',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString({ message: 'Опис має бути рядком' })
  @MaxLength(1000, { message: 'Опис не може перевищувати 1000 символів' })
  description?: string | null;

  @ApiPropertyOptional({
    enum: ['max', 'min'],
    default: 'max',
    description: 'Напрям оптимізації в TOPSIS за замовчуванням (max або min)',
  })
  @IsOptional()
  @IsIn(['max', 'min'], {
    message: 'Напрям оптимізації має бути max або min',
  })
  direction?: CriterionDirection;

  @ApiPropertyOptional({
    example: 120,
    default: 100,
    description: 'Порядок сортування (ціле число від 0 до 10000)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Порядок сортування має бути цілим числом' })
  @Min(0, { message: 'Порядок сортування не може бути відʼємним' })
  @Max(10000, { message: 'Порядок сортування не може перевищувати 10000' })
  sortOrder?: number;
}
