import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

const trimOptionalString = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class DeactivateReviewCriterionDto {
  @ApiPropertyOptional({
    example: 'Критерій обʼєднано з іншим показником',
    nullable: true,
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString({ message: 'Причина деактивації має бути рядком' })
  @MaxLength(500, {
    message: 'Причина деактивації не може перевищувати 500 символів',
  })
  reason?: string | null;
}
