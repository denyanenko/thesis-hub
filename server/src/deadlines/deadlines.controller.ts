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
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.service.js';
import { Auth } from '../auth/decorators/auth.decorator.js';
import { DeadlinesService } from './deadlines.service.js';
import type {
  CalendarEventItem,
  CalendarResponse,
  DeadlineSubmissionDetailItem,
  DeadlineSubmissionsListResponse,
  DeadlineSubmissionSummary,
} from './deadlines.types.js';
import {
  CalendarQueryDto,
  CreateDeadlineDto,
  ReviewDeadlineSubmissionDto,
  SubmitDeadlineDto,
  UpdateDeadlineDto,
} from './dto/deadlines.dto.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Дедлайни та календар')
@Controller('deadlines')
export class DeadlinesController {
  constructor(private readonly deadlinesService: DeadlinesService) {}

  @Get('calendar')
  @Auth()
  @ApiOperation({
    summary:
      'Отримати календар дедлайнів та системних подій для поточного користувача',
  })
  getCalendar(
    @Req() req: AuthenticatedRequest,
    @Query() query: CalendarQueryDto,
  ): Promise<CalendarResponse> {
    return this.deadlinesService.getCalendar(
      req.user.sub,
      req.user.role,
      query,
    );
  }

  @Get('campaigns/:campaignId')
  @Auth()
  @ApiOperation({
    summary: 'Отримати дедлайни та ключові дати конкретної кампанії',
  })
  listCampaignDeadlines(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId', ParseIntPipe) campaignId: number,
  ): Promise<CalendarResponse> {
    return this.deadlinesService.listCampaignDeadlines(
      campaignId,
      req.user.sub,
      req.user.role,
    );
  }

  @Post()
  @Auth()
  @ApiOperation({
    summary:
      'Створити новий дедлайн (кампанії, групи, керівника, роботи або особистий)',
  })
  createDeadline(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateDeadlineDto,
  ): Promise<CalendarEventItem> {
    return this.deadlinesService.createDeadline(
      req.user.sub,
      req.user.role,
      dto,
    );
  }

  @Patch(':id')
  @Auth()
  @ApiOperation({ summary: 'Оновити параметри дедлайну' })
  updateDeadline(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDeadlineDto,
  ): Promise<CalendarEventItem> {
    return this.deadlinesService.updateDeadline(
      id,
      req.user.sub,
      req.user.role,
      dto,
    );
  }

  @Delete(':id')
  @Auth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Видалити дедлайн' })
  deleteDeadline(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    return this.deadlinesService.deleteDeadline(
      id,
      req.user.sub,
      req.user.role,
    );
  }

  @Post(':id/submit')
  @Auth('student')
  @ApiOperation({
    summary: 'Позначити дедлайн виконаним (надіслати на підтвердження керівнику)',
  })
  submitDeadline(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SubmitDeadlineDto,
  ): Promise<DeadlineSubmissionSummary> {
    return this.deadlinesService.submitDeadline(id, req.user.sub, dto);
  }

  @Post(':id/personal-toggle')
  @Auth()
  @ApiOperation({
    summary: 'Перемкнути статус виконання власного особистого дедлайну',
  })
  togglePersonalDeadline(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<DeadlineSubmissionSummary | null> {
    return this.deadlinesService.togglePersonalDeadline(id, req.user.sub);
  }

  @Get(':id/submissions')
  @Auth('supervisor', 'admin')
  @ApiOperation({
    summary: 'Переглянути стан виконання дедлайну студентами',
  })
  getDeadlineSubmissions(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<DeadlineSubmissionsListResponse> {
    return this.deadlinesService.getDeadlineSubmissions(
      id,
      req.user.sub,
      req.user.role,
    );
  }

  @Post(':id/review')
  @Auth('supervisor', 'admin')
  @ApiOperation({
    summary:
      'Підтвердити виконання дедлайну студентом, повернути на доопрацювання або скинути статус',
  })
  reviewSubmission(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReviewDeadlineSubmissionDto,
  ): Promise<DeadlineSubmissionDetailItem> {
    return this.deadlinesService.reviewSubmission(
      id,
      req.user.sub,
      req.user.role,
      dto,
    );
  }
}
