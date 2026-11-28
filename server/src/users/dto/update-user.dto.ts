import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function trimNullableString({ value }: { value: unknown }): unknown {
  if (value === null) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return value;
}

export class UpdateUserDto {
  @ApiPropertyOptional({
    example: 'student@kpi.ua',
    description: 'Електронна пошта користувача',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Введіть коректну електронну пошту' })
  @MaxLength(255, {
    message: 'Електронна пошта не може перевищувати 255 символів',
  })
  email?: string;

  @ApiPropertyOptional({
    example: 'Олександр',
    description: 'Ім’я користувача',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Ім’я має бути рядком' })
  @IsNotEmpty({ message: 'Ім’я не може бути порожнім' })
  @MaxLength(100, { message: 'Ім’я не може перевищувати 100 символів' })
  firstName?: string;

  @ApiPropertyOptional({
    example: 'Петренко',
    description: 'Прізвище користувача',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Прізвище має бути рядком' })
  @IsNotEmpty({ message: 'Прізвище не може бути порожнім' })
  @MaxLength(100, { message: 'Прізвище не може перевищувати 100 символів' })
  lastName?: string;

  @ApiPropertyOptional({
    example: 'Іванович',
    nullable: true,
    description: 'По батькові користувача (null або порожній рядок для очищення)',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_obj, value) => value !== null && value !== undefined)
  @IsString({ message: 'По батькові має бути рядком' })
  @MaxLength(100, { message: 'По батькові не може перевищувати 100 символів' })
  patronymic?: string | null;

  @ApiPropertyOptional({
    example: 'КВ12345678',
    description: 'Номер студентського квитка (лише для студентів)',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Номер студентського квитка має бути рядком' })
  @IsNotEmpty({ message: 'Номер студентського квитка не може бути порожнім' })
  @MaxLength(64, {
    message: 'Номер студентського квитка не може перевищувати 64 символи',
  })
  studentNumber?: string;

  @ApiPropertyOptional({
    example: 12,
    description: 'ID академічної групи (лише для студентів)',
  })
  @IsOptional()
  @IsInt({ message: 'ID академічної групи має бути цілим числом' })
  @Min(1, { message: 'ID академічної групи має бути додатним числом' })
  groupId?: number;

  @ApiPropertyOptional({
    example: 5,
    nullable: true,
    description:
      'ID підрозділу: кафедра для керівника або підрозділ (чи null для головного адміна) для адміністратора',
  })
  @IsOptional()
  @ValidateIf((_obj, value) => value !== null && value !== undefined)
  @IsInt({ message: 'ID підрозділу має бути цілим числом' })
  @Min(1, { message: 'ID підрозділу має бути додатним числом' })
  orgUnitId?: number | null;

  @ApiPropertyOptional({
    example: 'Доцент',
    nullable: true,
    description: 'Посада (для керівників та адміністраторів)',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_obj, value) => value !== null && value !== undefined)
  @IsString({ message: 'Посада має бути рядком' })
  @MaxLength(150, { message: 'Посада не може перевищувати 150 символів' })
  position?: string | null;

  @ApiPropertyOptional({
    example: 'к.т.н.',
    nullable: true,
    description: 'Науковий ступінь (лише для керівників)',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_obj, value) => value !== null && value !== undefined)
  @IsString({ message: 'Науковий ступінь має бути рядком' })
  @MaxLength(150, {
    message: 'Науковий ступінь не може перевищувати 150 символів',
  })
  academicDegree?: string | null;

  @ApiPropertyOptional({
    example: 'Доцент',
    nullable: true,
    description: 'Вчене звання (лише для керівників)',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_obj, value) => value !== null && value !== undefined)
  @IsString({ message: 'Вчене звання має бути рядком' })
  @MaxLength(150, {
    message: 'Вчене звання не може перевищувати 150 символів',
  })
  academicTitle?: string | null;
}
