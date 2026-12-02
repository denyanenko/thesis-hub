import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

export class ListNotificationsQueryDto {
  @ApiPropertyOptional({
    description: 'Максимальна кількість сповіщень за один запит (1–50)',
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit має бути цілим числом' })
  @Min(1, { message: 'limit має бути не менше 1' })
  @Max(50, { message: 'limit має бути не більше 50' })
  limit?: number;

  @ApiPropertyOptional({
    description: 'Завантажити сповіщення старіші за вказаний ID (пагінація)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'beforeId має бути цілим числом' })
  @Min(1, { message: 'beforeId має бути додатним числом' })
  beforeId?: number;

  @ApiPropertyOptional({
    description: 'Повертати лише непрочитані сповіщення',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  unreadOnly?: boolean;
}
