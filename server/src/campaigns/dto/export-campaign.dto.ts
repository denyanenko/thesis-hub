import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  Min,
} from 'class-validator';

export const EXPORT_GROUP_BY_OPTIONS = [
  'single',
  'group',
  'department',
  'faculty',
  'supervisor',
] as const;
export type ExportGroupBy = (typeof EXPORT_GROUP_BY_OPTIONS)[number];

export const EXPORT_TOPIC_FILTER_OPTIONS = [
  'all_participants',
  'assigned_only',
  'approved_only',
  'pending_topic',
] as const;
export type ExportTopicFilter = (typeof EXPORT_TOPIC_FILTER_OPTIONS)[number];

export const EXPORT_COLUMN_KEYS = [
  'index',
  'studentFullName',
  'studentNumber',
  'studentEmail',
  'groupName',
  'degreeLevel',
  'specialty',
  'educationalProgram',
  'departmentName',
  'facultyName',
  'titleUk',
  'titleEn',
  'topicApprovalStatus',
  'thesisStatus',
  'supervisorFullName',
  'supervisorCredentials',
  'supervisorDepartment',
  'supervisorEmail',
  'deadlinesMetPercent',
  'defenseGrade',
  'assignedAt',
  'topicApprovedAt',
] as const;
export type ExportColumnKey = (typeof EXPORT_COLUMN_KEYS)[number];

export const EXPORT_PRESET_KEYS = [
  'order_topics',
  'full_report',
  'custom',
] as const;
export type ExportPresetKey = (typeof EXPORT_PRESET_KEYS)[number];

export class ExportCampaignXlsxDto {
  @ApiPropertyOptional({
    enum: EXPORT_PRESET_KEYS,
    default: 'order_topics',
    description: 'Шаблон набору колонок',
  })
  @IsOptional()
  @IsIn(EXPORT_PRESET_KEYS, { message: 'Некоректний шаблон експорту' })
  preset?: ExportPresetKey;

  @ApiPropertyOptional({
    enum: EXPORT_GROUP_BY_OPTIONS,
    default: 'single',
    description: 'Спосіб розбиття даних на аркуші Excel',
  })
  @IsOptional()
  @IsIn(EXPORT_GROUP_BY_OPTIONS, {
    message: 'Некоректний спосіб групування аркушів',
  })
  groupBy?: ExportGroupBy;

  @ApiPropertyOptional({
    enum: EXPORT_TOPIC_FILTER_OPTIONS,
    default: 'assigned_only',
    description: 'Фільтр за статусом закріплення та затвердження теми',
  })
  @IsOptional()
  @IsIn(EXPORT_TOPIC_FILTER_OPTIONS, {
    message: 'Некоректний фільтр студентів/тем',
  })
  topicFilter?: ExportTopicFilter;

  @ApiPropertyOptional({
    type: [String],
    enum: EXPORT_COLUMN_KEYS,
    description: 'Перелік колонок для вивантаження (для preset = custom або перевизначення)',
  })
  @IsOptional()
  @IsArray({ message: 'Перелік колонок має бути масивом' })
  @ArrayNotEmpty({ message: 'Оберіть хоча б одну колонку для експорту' })
  @ArrayUnique({ message: 'Перелік колонок містить дублікати' })
  @IsIn(EXPORT_COLUMN_KEYS, {
    each: true,
    message: 'Перелік містить невідому колонку експорту',
  })
  columns?: ExportColumnKey[];

  @ApiPropertyOptional({
    type: [Number],
    description: 'Фільтр за ідентифікаторами академічних груп (опціонально)',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  groupIds?: number[];

  @ApiPropertyOptional({
    type: [Number],
    description: 'Фільтр за ідентифікаторами кафедр (опціонально)',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  departmentIds?: number[];

  @ApiPropertyOptional({
    default: true,
    description: 'Додавати заголовок кампанії над таблицею на кожному аркуші',
  })
  @IsOptional()
  @IsBoolean()
  includeTitleHeader?: boolean;

  @ApiPropertyOptional({
    default: true,
    description: 'Додавати зведений аркуш підсумків при розбитті на кілька аркушів',
  })
  @IsOptional()
  @IsBoolean()
  includeSummarySheet?: boolean;
}
