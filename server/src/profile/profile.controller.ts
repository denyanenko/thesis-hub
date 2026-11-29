import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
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
