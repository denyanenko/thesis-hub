import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

const trimToNull = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class DecideSupervisionRequestDto {
  @ApiProperty({
    description: 'Рішення наукового керівника щодо заявки',
    enum: ['accept', 'reject'],
    example: 'accept',
  })
  @IsIn(['accept', 'reject'], {
    message: 'Рішення має бути «accept» або «reject»',
  })
  decision!: 'accept' | 'reject';

  @ApiPropertyOptional({
    description: 'Коментар керівника для студента (необов’язково)',
    example: 'Із задоволенням візьму на керівництво. Обговорімо деталі на консультації.',
    nullable: true,
    maxLength: 1000,
  })
  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'Коментар має бути рядком' })
  @MaxLength(1000, {
    message: 'Коментар не може перевищувати 1000 символів',
  })
  comment?: string | null;
}
