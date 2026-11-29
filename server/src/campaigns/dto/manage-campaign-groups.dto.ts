import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, ArrayUnique, IsArray, IsInt, Min } from 'class-validator';

export class ManageCampaignGroupsDto {
  @ApiProperty({ type: [Number], example: [1, 2] })
  @IsArray({ message: 'Список груп має бути масивом' })
  @ArrayMinSize(1, { message: 'Оберіть принаймні одну академічну групу' })
  @ArrayUnique({ message: 'Список груп містить дублікати' })
  @Type(() => Number)
  @IsInt({ each: true, message: 'Кожен ідентифікатор групи має бути цілим числом' })
  @Min(1, { each: true })
  groupIds!: number[];
}
