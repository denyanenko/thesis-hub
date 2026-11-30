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
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Auth } from '../auth/decorators/auth.decorator.js';
import type { JwtPayload } from '../auth/auth.service.js';
import { CampaignAnalyticsService } from './campaign-analytics.service.js';
import { CampaignRequestsService } from './campaign-requests.service.js';
import { CampaignsService } from './campaigns.service.js';
import { AssignThesisDto } from './dto/assign-thesis.dto.js';
import { CreateCampaignDto } from './dto/create-campaign.dto.js';
import { CreateSupervisionRequestDto } from './dto/create-supervision-request.dto.js';
import { DecideSupervisionRequestDto } from './dto/decide-supervision-request.dto.js';
import { ListCampaignsQueryDto } from './dto/list-campaigns-query.dto.js';
import { ManageCampaignGroupsDto } from './dto/manage-campaign-groups.dto.js';
import { ReorderSupervisionRequestsDto } from './dto/reorder-supervision-requests.dto.js';
import { SaveSelectionSessionDto } from './dto/save-selection-session.dto.js';
import { SubmitSupervisorReviewDto } from './dto/submit-supervisor-review.dto.js';
import { UpdateCampaignStatusDto } from './dto/update-campaign-status.dto.js';
import { UpdateCampaignDto } from './dto/update-campaign.dto.js';
import { UpdateMySupervisorQuotaDto } from './dto/update-my-supervisor-quota.dto.js';
import { UpdateThesisDto } from './dto/update-thesis.dto.js';
import { UpsertCampaignSupervisorDto } from './dto/upsert-campaign-supervisor.dto.js';
import { UpsertStudentOverrideDto } from './dto/upsert-student-override.dto.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Кампанії кваліфікаційних робіт')
@Auth()
@Controller('campaigns')
export class CampaignsController {
  constructor(
    private readonly campaignsService: CampaignsService,
    private readonly campaignRequestsService: CampaignRequestsService,
    private readonly campaignAnalyticsService: CampaignAnalyticsService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Отримати список кампаній кваліфікаційних робіт',
    description:
      'Для адміністратора — кампанії у межах його зони відповідальності; для наукового керівника — кампанії, у яких він бере участь; для студента — кампанії його групи або з індивідуальним допуском/роботою.',
  })
  findAll(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListCampaignsQueryDto,
  ) {
    return this.campaignsService.findAll(req.user.sub, req.user.role, query);
  }

  @Get('catalog')
  @Auth('admin')
  @ApiOperation({
    summary: 'Довідник підрозділів, кафедр і груп для створення кампаній',
  })
  getCatalog(@Req() req: AuthenticatedRequest) {
    return this.campaignsService.getCatalog(req.user.sub);
  }

  @Post()
  @Auth('admin')
  @ApiOperation({
    summary: 'Створити кампанію (або масово створити окремі кампанії по кафедрах)',
  })
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateCampaignDto) {
    return this.campaignsService.create(req.user.sub, dto);
  }

  @Get(':id/workspace')
  @ApiOperation({
    summary: 'Отримати динамічний робочий простір кампанії залежно від ролі та етапу',
  })
  getWorkspace(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.campaignsService.getWorkspace(id, req.user.sub, req.user.role);
  }

  @Get(':id/analytics')
  @ApiOperation({
    summary: 'Отримати агреговані обʼєктивні показники керівників (C1–C11) для підбору TOPSIS',
  })
  getAnalytics(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.campaignAnalyticsService.getCampaignAnalytics(
      id,
      req.user.sub,
      req.user.role,
    );
  }

  @Get(':id/selection-session')
  @Auth('student')
  @ApiOperation({
    summary: 'Завантажити збережену сесію двофазового вибору керівника (TOPSIS)',
  })
  getSelectionSession(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.campaignAnalyticsService.getSelectionSession(id, req.user.sub);
  }

  @Put(':id/selection-session')
  @Auth('student')
  @ApiOperation({
    summary: 'Зберегти поточний стан сесії двофазового вибору керівника (TOPSIS)',
  })
  saveSelectionSession(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SaveSelectionSessionDto,
  ) {
    return this.campaignAnalyticsService.saveSelectionSession(
      id,
      req.user.sub,
      dto,
    );
  }

  @Post(':id/my-thesis/review')
  @Auth('student')
  @ApiOperation({
    summary: 'Залишити анонімний відгук про наукового керівника після захисту роботи',
    description:
      'Оцінки зберігаються без жодного звʼязку зі студентом або роботою; факт голосування фіксується окремо для захисту від повторного подання.',
  })
  submitMyThesisReview(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SubmitSupervisorReviewDto,
  ) {
    return this.campaignAnalyticsService.submitMyThesisReview(
      id,
      req.user.sub,
      dto,
    );
  }

  @Post(':id/requests')
  @Auth('student')
  @ApiOperation({
    summary: 'Подати заявку науковому керівнику (або додати резервну заявку в пріоритетну чергу)',
  })
  createRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateSupervisionRequestDto,
  ) {
    return this.campaignRequestsService.createRequest(req.user.sub, id, dto);
  }

  @Patch(':id/requests/reorder')
  @Auth('student')
  @ApiOperation({
    summary: 'Змінити порядок пріоритетності резервних заявок студента в черзі',
  })
  reorderQueuedRequests(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReorderSupervisionRequestsDto,
  ) {
    return this.campaignRequestsService.reorderQueuedRequests(
      req.user.sub,
      id,
      dto,
    );
  }

  @Post(':id/requests/:requestId/withdraw')
  @Auth('student')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Відкликати власну активну заявку або прибрати резервну заявку з черги',
  })
  withdrawRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('requestId', ParseIntPipe) requestId: number,
  ) {
    return this.campaignRequestsService.withdrawRequest(
      req.user.sub,
      id,
      requestId,
    );
  }

  @Post(':id/requests/:requestId/decision')
  @Auth('supervisor')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Прийняти або відхилити вхідну заявку студента на керівництво',
  })
  decideRequest(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('requestId', ParseIntPipe) requestId: number,
    @Body() dto: DecideSupervisionRequestDto,
  ) {
    return this.campaignRequestsService.decideRequest(
      req.user.sub,
      id,
      requestId,
      dto,
    );
  }

  @Patch(':id')
  @Auth('admin')
  @ApiOperation({
    summary: 'Редагувати параметри та дедлайни кампанії',
  })
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCampaignDto,
  ) {
    return this.campaignsService.update(req.user.sub, id, dto);
  }

  @Post(':id/status')
  @Auth('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Перемкнути поточний етап (фазу) кампанії',
  })
  updateStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCampaignStatusDto,
  ) {
    return this.campaignsService.updateStatus(req.user.sub, id, dto);
  }

  @Delete(':id')
  @Auth('admin')
  @ApiOperation({
    summary: 'Видалити порожню кампанію у статусі «Чернетка»',
  })
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.campaignsService.remove(req.user.sub, id);
    return { message: 'Кампанію успішно видалено' };
  }

  @Post(':id/groups')
  @Auth('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Підключити академічні групи до кампанії',
  })
  attachGroups(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ManageCampaignGroupsDto,
  ) {
    return this.campaignsService.attachGroups(req.user.sub, id, dto);
  }

  @Delete(':id/groups/:groupId')
  @Auth('admin')
  @ApiOperation({
    summary: 'Відключити академічну групу від кампанії',
  })
  detachGroup(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('groupId', ParseIntPipe) groupId: number,
  ) {
    return this.campaignsService.detachGroup(req.user.sub, id, groupId);
  }

  @Get(':id/candidate-students')
  @Auth('admin')
  @ApiOperation({
    summary: 'Пошук студентів для індивідуального допуску до кампанії',
  })
  @ApiQuery({ name: 'q', required: false, type: String })
  searchCandidateStudents(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query('q') q?: string,
  ) {
    return this.campaignsService.searchCandidateStudents(req.user.sub, id, q);
  }

  @Put(':id/student-overrides/:studentUserId')
  @Auth('admin')
  @ApiOperation({
    summary: 'Задати індивідуальне правило участі студента (допустити або виключити)',
  })
  upsertStudentOverride(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('studentUserId', ParseIntPipe) studentUserId: number,
    @Body() dto: UpsertStudentOverrideDto,
  ) {
    return this.campaignsService.upsertStudentOverride(
      req.user.sub,
      id,
      studentUserId,
      dto,
    );
  }

  @Delete(':id/student-overrides/:studentUserId')
  @Auth('admin')
  @ApiOperation({
    summary: 'Скинути індивідуальне правило участі студента',
  })
  removeStudentOverride(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('studentUserId', ParseIntPipe) studentUserId: number,
  ) {
    return this.campaignsService.removeStudentOverride(
      req.user.sub,
      id,
      studentUserId,
    );
  }

  @Get(':id/candidate-supervisors')
  @Auth('admin')
  @ApiOperation({
    summary: 'Пошук викладачів для запрошення зовнішнього керівника до кампанії',
  })
  @ApiQuery({ name: 'q', required: false, type: String })
  searchCandidateSupervisors(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query('q') q?: string,
  ) {
    return this.campaignsService.searchCandidateSupervisors(
      req.user.sub,
      id,
      q,
    );
  }

  @Patch(':id/my-quota')
  @Auth('supervisor')
  @ApiOperation({
    summary: 'Оновити власну квоту та примітку наукового керівника в кампанії',
  })
  updateMyQuota(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMySupervisorQuotaDto,
  ) {
    return this.campaignsService.updateMyQuota(req.user.sub, id, dto);
  }

  @Put(':id/supervisors/:supervisorUserId')
  @Auth('admin')
  @ApiOperation({
    summary: 'Налаштувати участь/квоту керівника або запросити зовнішнього керівника',
  })
  upsertSupervisorSetting(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('supervisorUserId', ParseIntPipe) supervisorUserId: number,
    @Body() dto: UpsertCampaignSupervisorDto,
  ) {
    return this.campaignsService.upsertSupervisorSetting(
      req.user.sub,
      id,
      supervisorUserId,
      dto,
    );
  }

  @Delete(':id/supervisors/:supervisorUserId')
  @Auth('admin')
  @ApiOperation({
    summary: 'Скинути індивідуальні налаштування керівника (або прибрати зовнішнього)',
  })
  removeSupervisorSetting(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('supervisorUserId', ParseIntPipe) supervisorUserId: number,
  ) {
    return this.campaignsService.removeSupervisorSetting(
      req.user.sub,
      id,
      supervisorUserId,
    );
  }

  @Post(':id/theses')
  @Auth('admin')
  @ApiOperation({
    summary: 'Вручну призначити наукового керівника студенту в кампанії',
  })
  assignThesis(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AssignThesisDto,
  ) {
    return this.campaignsService.assignThesis(req.user.sub, id, dto);
  }

  @Patch(':id/theses/:thesisId')
  @Auth('admin')
  @ApiOperation({
    summary: 'Оновити керівника, тему або статус кваліфікаційної роботи',
  })
  updateThesis(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('thesisId', ParseIntPipe) thesisId: number,
    @Body() dto: UpdateThesisDto,
  ) {
    return this.campaignsService.updateThesis(req.user.sub, id, thesisId, dto);
  }

  @Delete(':id/theses/:thesisId')
  @Auth('admin')
  @ApiOperation({
    summary: 'Зняти початкове призначення керівника (у статусі assigned)',
  })
  removeThesis(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('thesisId', ParseIntPipe) thesisId: number,
  ) {
    return this.campaignsService.removeThesis(req.user.sub, id, thesisId);
  }
}
