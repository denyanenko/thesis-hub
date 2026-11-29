import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Auth } from '../auth/decorators/auth.decorator.js';
import type { JwtPayload } from '../auth/auth.service.js';
import { CreateReviewCriterionDto } from './dto/create-review-criterion.dto.js';
import { DeactivateReviewCriterionDto } from './dto/deactivate-review-criterion.dto.js';
import { UpdateReviewCriterionDto } from './dto/update-review-criterion.dto.js';
import { ReviewCriteriaService } from './review-criteria.service.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Критерії оцінювання керівників')
@Controller('review-criteria')
export class ReviewCriteriaController {
  constructor(private readonly reviewCriteriaService: ReviewCriteriaService) {}

  @Auth()
  @Get('active')
  @ApiOperation({
    summary: 'Отримати активні критерії анонімного оцінювання керівників',
    description:
      'Повертає впорядкований перелік активних університетських критеріїв для форми відгуку студента та аналітики TOPSIS.',
  })
  findActivePublic() {
    return this.reviewCriteriaService.findActivePublic();
  }

  @Auth('admin')
  @Get()
  @ApiOperation({
    summary: 'Отримати довідник критеріїв оцінювання керівників',
    description:
      'Перегляд доступний усім адміністраторам; створення, редагування та деактивація — лише головному адміністратору.',
  })
  @ApiQuery({
    name: 'includeInactive',
    required: false,
    type: Boolean,
    description: 'Включити деактивовані критерії',
  })
  findAll(
    @Req() req: AuthenticatedRequest,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.reviewCriteriaService.findAll(
      req.user.sub,
      includeInactive === 'true',
    );
  }

  @Auth('admin')
  @Post()
  @ApiOperation({
    summary: 'Створити критерій оцінювання (лише головний адміністратор)',
  })
  create(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateReviewCriterionDto,
  ) {
    return this.reviewCriteriaService.create(req.user.sub, dto);
  }

  @Auth('admin')
  @Patch(':id')
  @ApiOperation({
    summary: 'Оновити критерій оцінювання (лише головний адміністратор)',
  })
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateReviewCriterionDto,
  ) {
    return this.reviewCriteriaService.update(req.user.sub, id, dto);
  }

  @Auth('admin')
  @Post(':id/deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Деактивувати критерій оцінювання (лише головний адміністратор)',
  })
  deactivate(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DeactivateReviewCriterionDto,
  ) {
    return this.reviewCriteriaService.deactivate(req.user.sub, id, dto);
  }

  @Auth('admin')
  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Повторно активувати критерій оцінювання (лише головний адміністратор)',
  })
  activate(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.reviewCriteriaService.activate(req.user.sub, id);
  }

  @Auth('admin')
  @Delete(':id')
  @ApiOperation({
    summary:
      'Видалити критерій без збережених оцінок (лише головний адміністратор)',
  })
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.reviewCriteriaService.remove(req.user.sub, id);
    return { message: 'Критерій оцінювання успішно видалено' };
  }
}
