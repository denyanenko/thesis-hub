import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { DegreeLevel } from '../../educational-programs/educational-programs.types.js';

const DEGREE_LEVELS: DegreeLevel[] = ['bachelor', 'master', 'phd'];
const CREATE_MODES = ['single', 'per_department'] as const;
export type CampaignCreateMode = (typeof CREATE_MODES)[number];

const trimOrUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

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

export class CreateCampaignDto {
  @ApiPropertyOptional({
    enum: CREATE_MODES,
    default: 'single',
    description:
      'single — одна кампанія на обраному підрозділі; per_department — окрема кампанія для кожної обраної кафедри',
  })
  @IsOptional()
  @IsIn(CREATE_MODES, { message: 'Некоректний режим створення кампанії' })
  mode?: CampaignCreateMode;

  @ApiProperty({
    example: 10,
    description:
      'Підрозділ-власник (для режиму single) або батьківський підрозділ (для режиму per_department)',
  })
  @Type(() => Number)
  @IsInt({ message: 'Ідентифікатор підрозділу має бути цілим числом' })
  @Min(1)
  orgUnitId!: number;

  @ApiProperty({
    example: 'Бакалаври — 2025/2026',
    description:
      'Назва кампанії (або базова назва для режиму per_department)',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Назва кампанії має бути рядком' })
  @IsNotEmpty({ message: 'Вкажіть назву кампанії' })
  @MaxLength(200, { message: 'Назва кампанії не може перевищувати 200 символів' })
  name!: string;

  @ApiProperty({ enum: DEGREE_LEVELS, example: 'bachelor' })
  @IsIn(DEGREE_LEVELS, { message: 'Оберіть коректний освітній рівень' })
  degreeLevel!: DegreeLevel;

  @ApiProperty({ example: '2025/2026' })
  @Transform(trimOrUndefined)
  @IsString({ message: 'Навчальний рік має бути рядком' })
  @Matches(/^[0-9]{4}\/[0-9]{4}$/, {
    message: 'Навчальний рік має бути у форматі РРРР/РРРР (напр. 2025/2026)',
  })
  academicYear!: string;

  @ApiPropertyOptional({ example: 'Оберіть наукового керівника до 15 жовтня.' })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString({ message: 'Опис має бути рядком' })
  @MaxLength(4000, { message: 'Опис не може перевищувати 4000 символів' })
  description?: string | null;

  @ApiPropertyOptional({
    example: 5,
    nullable: true,
    description:
      'Типова квота студентів на одного керівника (null — без обмеження, 0 — задається вручну)',
  })
  @IsOptional()
  @Transform(toNullableNumber)
  @IsInt({ message: 'Типова квота має бути цілим числом' })
  @Min(0, { message: 'Типова квота не може бути від’ємною' })
  @Max(200, { message: 'Типова квота не може перевищувати 200' })
  defaultSupervisorQuota?: number | null;

  @ApiPropertyOptional({
    example: 3,
    default: 3,
    description: 'Максимальна кількість одночасних активних заявок студента',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Ліміт заявок має бути цілим числом' })
  @Min(1, { message: 'Ліміт заявок має бути не менше 1' })
  @Max(20, { message: 'Ліміт заявок не може перевищувати 20' })
  maxActiveRequests?: number;

  @ApiPropertyOptional({
    default: true,
    description: 'Обов’язковість перекладу теми роботи англійською мовою',
  })
  @IsOptional()
  @IsBoolean({ message: 'Поле обов’язковості перекладу теми має бути булевим значенням' })
  requireEnglishTitle?: boolean;

  @ApiPropertyOptional({ example: '2025-09-15T00:00:00.000Z', nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsDateString({}, { message: 'Некоректна дата початку вибору керівника' })
  selectionStartsAt?: string | null;

  @ApiPropertyOptional({ example: '2025-10-15T23:59:00.000Z', nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsDateString({}, { message: 'Некоректна дата завершення вибору керівника' })
  selectionEndsAt?: string | null;

  @ApiPropertyOptional({ example: '2026-06-01T00:00:00.000Z', nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsDateString({}, { message: 'Некоректна дата початку захисту' })
  defenseStartsAt?: string | null;

  @ApiPropertyOptional({ example: '2026-06-20T23:59:00.000Z', nullable: true })
  @IsOptional()
  @Transform(trimOrNull)
  @IsDateString({}, { message: 'Некоректна дата завершення захисту' })
  defenseEndsAt?: string | null;

  @ApiPropertyOptional({
    type: [Number],
    description: 'Академічні групи для підключення (для режиму single)',
  })
  @IsOptional()
  @IsArray({ message: 'Список груп має бути масивом' })
  @ArrayUnique({ message: 'Список груп містить дублікати' })
  @Type(() => Number)
  @IsInt({ each: true, message: 'Кожен ідентифікатор групи має бути цілим числом' })
  @Min(1, { each: true })
  groupIds?: number[];

  @ApiPropertyOptional({
    type: [Number],
    description: 'Обрані кафедри для масового створення (для режиму per_department)',
  })
  @IsOptional()
  @IsArray({ message: 'Список кафедр має бути масивом' })
  @ArrayUnique({ message: 'Список кафедр містить дублікати' })
  @Type(() => Number)
  @IsInt({
    each: true,
    message: 'Кожен ідентифікатор кафедри має бути цілим числом',
  })
  @Min(1, { each: true })
  departmentIds?: number[];

  @ApiPropertyOptional({
    default: true,
    description:
      'У режимі per_department автоматично додавати коротку назву кафедри на початок назви кампанії',
  })
  @IsOptional()
  @IsBoolean({ message: 'Прапорець авто-назви має бути булевим значенням' })
  prependDepartmentName?: boolean;

  @ApiPropertyOptional({
    default: false,
    description:
      'У режимі per_department автоматично підключати всі активні групи кафедри відповідного освітнього рівня',
  })
  @IsOptional()
  @IsBoolean({ message: 'Прапорець авто-підключення груп має бути булевим значенням' })
  autoAttachDepartmentGroups?: boolean;

  @ApiPropertyOptional({
    example: 2022,
    nullable: true,
    description:
      'У режимі per_department з автопідключенням — підключати лише активні групи вказаного року вступу',
  })
  @IsOptional()
  @Transform(toNullableNumber)
  @IsInt({ message: 'Рік вступу має бути цілим числом' })
  @Min(1990, { message: 'Рік вступу не може бути меншим за 1990' })
  @Max(2100, { message: 'Рік вступу не може перевищувати 2100' })
  autoAttachEnrollmentYear?: number | null;
}
