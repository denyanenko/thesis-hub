import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsInt,
  Min,
} from 'class-validator';

export class ReorderSupervisionRequestsDto {
  @ApiProperty({
    description:
      'Повний упорядкований перелік ID резервних заявок студента у статусі «У черзі» (від найвищого до найнижчого пріоритету)',
    type: [Number],
    example: [14, 12],
  })
  @IsArray({ message: 'Список ідентифікаторів заявок має бути масивом' })
  @ArrayNotEmpty({
    message: 'Передайте щонайменше одну заявку для впорядкування черги',
  })
  @ArrayUnique({ message: 'Ідентифікатори заявок у черзі не можуть повторюватися' })
  @IsInt({
    each: true,
    message: 'Кожен ідентифікатор заявки має бути цілим числом',
  })
  @Min(1, {
    each: true,
    message: 'Кожен ідентифікатор заявки має бути додатним числом',
  })
  requestIds!: number[];
}
