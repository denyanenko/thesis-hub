import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { ThesisStatus } from '../campaigns.types.js';

export type DefenseManagedThesisStatus = Extract<
  ThesisStatus,
  'in_progress' | 'ready_for_defense' | 'defended' | 'failed'
>;

export const DEFENSE_MANAGED_THESIS_STATUSES: DefenseManagedThesisStatus[] = [
  'in_progress',
  'ready_for_defense',
  'defended',
  'failed',
];

const emptyStringToNull = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' && value.trim() === '') return null;
  return value;
};

const toOptionalIntOrNull = ({ value }: { value: unknown }) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    return Number(trimmed);
  }
  return value;
};

export class DefenseResultEntryDto {
  @ApiProperty({ example: 42 })
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор роботи має бути цілим числом' })
  @Min(1)
  thesisId!: number;

  @ApiProperty({ enum: DEFENSE_MANAGED_THESIS_STATUSES, example: 'defended' })
  @IsIn(DEFENSE_MANAGED_THESIS_STATUSES, {
    message:
      'Для відомості захисту доступні статуси: «У виконанні», «Допущено до захисту», «Захищено», «Не захищено»',
  })
  status!: DefenseManagedThesisStatus;

  @ApiPropertyOptional({
    nullable: true,
    minimum: 0,
    maximum: 100,
    example: 95,
    description: 'Підсумковий бал захисту (0–100). Дозволено лише для статусу «Захищено».',
  })
  @IsOptional()
  @Transform(toOptionalIntOrNull)
  @IsInt({ message: 'Оцінка захисту має бути цілим числом від 0 до 100' })
  @Min(0, { message: 'Оцінка захисту не може бути меншою за 0' })
  @Max(100, { message: 'Оцінка захисту не може перевищувати 100' })
  defenseGrade?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    example: '2026-06-18T12:00:00.000Z',
    description: 'Дата захисту (ISO 8601). Дозволено лише для статусу «Захищено».',
  })
  @IsOptional()
  @Transform(emptyStringToNull)
  @IsISO8601(
    { strict: true },
    { message: 'Дата захисту має бути у коректному форматі ISO 8601' },
  )
  defendedAt?: string | null;
}

export class BatchUpdateDefenseResultsDto {
  @ApiProperty({ type: [DefenseResultEntryDto] })
  @IsArray({ message: 'Поле items має бути масивом результатів захисту' })
  @ArrayMinSize(1, {
    message: 'Передайте хоча б один запис для збереження результатів захисту',
  })
  @ArrayMaxSize(500, {
    message: 'За один запит можна зберегти не більше 500 записів',
  })
  @ValidateNested({ each: true })
  @Type(() => DefenseResultEntryDto)
  items!: DefenseResultEntryDto[];
}

export class UpdateSupervisorDefenseReadinessDto {
  @ApiProperty({
    example: true,
    description: 'true — позначити студента як «Допущено до захисту», false — повернути у статус «У виконанні».',
  })
  @IsBoolean({ message: 'Поле readyForDefense має бути булевим значенням' })
  readyForDefense!: boolean;
}
