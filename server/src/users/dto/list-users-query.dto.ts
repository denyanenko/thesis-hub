import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { UserAccountStatus, UserRole } from '../users.types.js';

const USER_ROLES: readonly UserRole[] = ['student', 'supervisor', 'admin'];
const USER_STATUSES: readonly UserAccountStatus[] = [
  'active',
  'pending_activation',
  'deactivated',
];

function emptyToUndefined({ value }: { value: unknown }): unknown {
  if (value === '' || value === null || value === undefined) {
    return undefined;
  }
  return value;
}

export class ListUsersQueryDto {
  @ApiPropertyOptional({
    enum: USER_ROLES,
    description: 'Фільтр за роллю користувача',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(USER_ROLES, {
    message: 'Роль має бути однією з: student, supervisor, admin',
  })
  role?: UserRole;

  @ApiPropertyOptional({
    enum: USER_STATUSES,
    description: 'Фільтр за статусом облікового запису',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(USER_STATUSES, {
    message:
      'Статус має бути одним із: active, pending_activation, deactivated',
  })
  status?: UserAccountStatus;

  @ApiPropertyOptional({
    type: Number,
    description:
      'ID підрозділу оргструктури (фільтрує користувачів цього підрозділу та всього його піддерева)',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'ID підрозділу має бути цілим числом' })
  @Min(1, { message: 'ID підрозділу має бути додатним числом' })
  unitId?: number;

  @ApiPropertyOptional({
    type: Number,
    description: 'ID освітньої програми (фільтрує студентів цієї ОП)',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'ID освітньої програми має бути цілим числом' })
  @Min(1, { message: 'ID освітньої програми має бути додатним числом' })
  programId?: number;

  @ApiPropertyOptional({
    type: Number,
    description: 'ID академічної групи (фільтрує студентів цієї групи)',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'ID академічної групи має бути цілим числом' })
  @Min(1, { message: 'ID академічної групи має бути додатним числом' })
  groupId?: number;

  @ApiPropertyOptional({
    type: String,
    description:
      'Пошуковий запит (ПІБ, email, номер студентського квитка, назва групи, посада)',
  })
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  })
  @IsOptional()
  @IsString({ message: 'Пошуковий запит має бути рядком' })
  @MaxLength(150, {
    message: 'Пошуковий запит не може перевищувати 150 символів',
  })
  q?: string;

  @ApiPropertyOptional({
    type: Number,
    default: 1,
    description: 'Номер сторінки (починаючи з 1)',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Номер сторінки має бути цілим числом' })
  @Min(1, { message: 'Номер сторінки не може бути меншим за 1' })
  page?: number;

  @ApiPropertyOptional({
    type: Number,
    default: 25,
    description: 'Кількість записів на сторінці (від 1 до 100)',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Розмір сторінки має бути цілим числом' })
  @Min(1, { message: 'Розмір сторінки не може бути меншим за 1' })
  @Max(100, { message: 'Розмір сторінки не може перевищувати 100' })
  pageSize?: number;
}
