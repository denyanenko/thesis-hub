import { ApiProperty } from '@nestjs/swagger';
import { IsObject } from 'class-validator';

export class SaveSelectionSessionDto {
  @ApiProperty({
    description:
      'Стан двофазової сесії вибору керівника (ваги критеріїв, напрями, ручні підстановки пропусків, шортлист і власні критерії)',
    type: Object,
  })
  @IsObject({ message: 'Стан сесії вибору має бути JSON-обʼєктом' })
  state!: Record<string, unknown>;
}
