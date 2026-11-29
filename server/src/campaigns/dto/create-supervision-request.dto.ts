import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

const trimToNull = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class CreateSupervisionRequestDto {
  @ApiProperty({
    description: 'Ідентифікатор наукового керівника (users.id)',
    example: 42,
  })
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор керівника має бути цілим числом' })
  @Min(1, { message: 'Некоректний ідентифікатор керівника' })
  supervisorUserId!: number;

  @ApiPropertyOptional({
    description: 'Орієнтовна тема кваліфікаційної роботи українською (необов’язково)',
    example: 'Веб-система підтримки вибору наукового керівника з використанням методу TOPSIS',
    nullable: true,
    maxLength: 500,
  })
  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'Орієнтовна тема має бути рядком' })
  @MaxLength(500, {
    message: 'Орієнтовна тема не може перевищувати 500 символів',
  })
  proposedTitleUk?: string | null;

  @ApiPropertyOptional({
    description: 'Супровідне повідомлення / мотивація студента (необов’язково)',
    example: 'Маю досвід розробки на TypeScript і NestJS, цікавлюся багатокритеріальним аналізом.',
    nullable: true,
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'Супровідне повідомлення має бути рядком' })
  @MaxLength(2000, {
    message: 'Супровідне повідомлення не може перевищувати 2000 символів',
  })
  motivationMessage?: string | null;
}
