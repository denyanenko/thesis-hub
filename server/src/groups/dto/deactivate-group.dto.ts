import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class DeactivateGroupDto {
  @ApiPropertyOptional({
    description:
      'Також деактивувати всіх активних студентів цієї групи, завершити їхні сесії та відкликати невикористані запрошення',
    default: false,
  })
  @IsOptional()
  @IsBoolean({
    message: 'Параметр deactivateStudents має бути булевим значенням',
  })
  deactivateStudents?: boolean;
}
