import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Auth } from '../auth/decorators/auth.decorator.js';
import type { JwtPayload } from '../auth/auth.service.js';
import { UpdateSupervisorProfileDto } from './dto/update-supervisor-profile.dto.js';
import { ProfileService } from './profile.service.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Профіль')
@Controller('profile')
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Auth()
  @Get()
  @ApiOperation({ summary: 'Отримати профіль поточного користувача' })
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.profileService.getByUserId(req.user.sub);
  }

  @Auth()
  @Get('users/:id')
  @ApiParam({
    name: 'id',
    type: Number,
    description: 'Ідентифікатор користувача',
  })
  @ApiOperation({
    summary: 'Отримати публічний профіль користувача',
    description:
      'Повертає публічну інформацію про студента, наукового керівника (зі статистикою, діаграмою оцінок 1–5 і анонімними відгуками) або адміністратора.',
  })
  getPublicUserProfile(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.profileService.getPublicUserProfile(id, {
      userId: req.user.sub,
      role: req.user.role,
    });
  }

  @Auth('supervisor')
  @Patch('supervisor')
  @ApiOperation({
    summary: 'Оновити академічні показники наукового керівника',
    description:
      'Дозволяє науковому керівнику оновлювати кількість публікацій, кількість захищених робіт до системи та напрями досліджень.',
  })
  updateSupervisorProfile(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateSupervisorProfileDto,
  ) {
    return this.profileService.updateSupervisorProfile(req.user.sub, dto);
  }
}
