import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const trimOptionalString = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class ReviewCriterionScoreDto {
  @ApiProperty({ example: 1, description: 'ID критерію з довідника review_criteria' })
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор критерію має бути цілим числом' })
  @Min(1, { message: 'Ідентифікатор критерію має бути додатним' })
  criterionId!: number;

  @ApiProperty({ example: 5, description: 'Оцінка від 1 до 5' })
  @Type(() => Number)
  @IsInt({ message: 'Оцінка має бути цілим числом' })
  @Min(1, { message: 'Оцінка не може бути меншою за 1' })
  @Max(5, { message: 'Оцінка не може бути більшою за 5' })
  score!: number;
}

export class SubmitSupervisorReviewDto {
  @ApiProperty({
    type: [ReviewCriterionScoreDto],
    description: 'Оцінки (1–5) за всіма активними критеріями оцінювання керівника',
  })
  @IsArray({ message: 'Оцінки мають бути передані у вигляді масиву' })
  @ArrayMinSize(1, { message: 'Необхідно передати оцінки за активними критеріями' })
  @ValidateNested({ each: true })
  @Type(() => ReviewCriterionScoreDto)
  scores!: ReviewCriterionScoreDto[];

  @ApiPropertyOptional({
    example: 'Чіткі консультації та конструктивні зауваження на кожному етапі.',
    nullable: true,
    description: 'Необовʼязковий анонімний текстовий коментар (до 2000 символів)',
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString({ message: 'Коментар має бути рядком' })
  @MaxLength(2000, { message: 'Коментар не може перевищувати 2000 символів' })
  comment?: string | null;
}
