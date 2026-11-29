import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

const trimOrNull = ({ value }: { value: unknown }) => {
  if (value === null) return null;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class AssignThesisDto {
  @ApiProperty({ example: 101 })
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор студента має бути цілим числом' })
  @Min(1)
  studentUserId!: number;

  @ApiProperty({ example: 201 })
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор наукового керівника має бути цілим числом' })
  @Min(1)
  supervisorUserId!: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Тема українською має бути рядком' })
  @MaxLength(500, { message: 'Тема не може перевищувати 500 символів' })
  titleUk?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Тема англійською має бути рядком' })
  @MaxLength(500, { message: 'Тема не може перевищувати 500 символів' })
  titleEn?: string | null;

  @ApiPropertyOptional({
    default: false,
    description: 'Дозволити адміністратору перевищити квоту керівника при ручному призначенні',
  })
  @IsOptional()
  @IsBoolean({ message: 'Прапорець ignoreQuota має бути булевим значенням' })
  ignoreQuota?: boolean;
}
