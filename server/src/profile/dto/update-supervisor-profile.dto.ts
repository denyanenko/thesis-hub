import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trimOptionalString = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class UpdateSupervisorProfileDto {
  @ApiPropertyOptional({
    example: 24,
    description: 'Кількість наукових публікацій (використовується для критерію C1)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Кількість публікацій має бути цілим числом' })
  @Min(0, { message: 'Кількість публікацій не може бути відʼємною' })
  @Max(5000, { message: 'Кількість публікацій не може перевищувати 5000' })
  publicationsCount?: number;

  @ApiPropertyOptional({
    example: 18,
    description:
      'Кількість захищених робіт під керівництвом до впровадження системи (базовий досвід для C2)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Кількість попередніх робіт має бути цілим числом' })
  @Min(0, { message: 'Кількість попередніх робіт не може бути відʼємною' })
  @Max(2000, { message: 'Кількість попередніх робіт не може перевищувати 2000' })
  priorSupervisedCount?: number;

  @ApiPropertyOptional({
    example: 'Веб-системи, машинне навчання, інтелектуальний аналіз даних',
    nullable: true,
    description: 'Наукові інтереси та напрями досліджень',
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString({ message: 'Наукові інтереси мають бути рядком' })
  @MaxLength(1000, {
    message: 'Опис наукових інтересів не може перевищувати 1000 символів',
  })
  researchInterests?: string | null;
}
