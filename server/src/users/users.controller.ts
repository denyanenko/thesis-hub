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
import { Auth } from '../auth/decorators/auth.decorator.js';
import type { JwtPayload } from '../auth/auth.service.js';
import { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UsersService } from './users.service.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Користувачі')
@Auth('admin')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({
    summary:
      'Отримати сторінку користувачів із фільтрацією за роллю, статусом, оргструктурою, ОП та групою',
    description:
      'Підтримує серверний пошук, пагінацію та агреговану статистику у межах зони відповідальності адміністратора.',
  })
  findAll(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListUsersQueryDto,
  ) {
    return this.usersService.findAll(req.user.sub, query);
  }

  @Get('catalog')
  @ApiOperation({
    summary:
      'Отримати довідник підрозділів, кафедр, освітніх програм і груп для фільтрів та редагування користувачів',
  })
  getCatalog(@Req() req: AuthenticatedRequest) {
    return this.usersService.getCatalog(req.user.sub);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Отримати детальну інформацію про користувача',
  })
  findOne(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.usersService.findOne(req.user.sub, id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Редагувати дані та прив’язку користувача',
  })
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService.update(req.user.sub, id, dto);
  }

  @Post(':id/deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Деактивувати обліковий запис користувача та відкликати активні сесії',
  })
  deactivate(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.usersService.deactivate(req.user.sub, id);
  }

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Повторно активувати деактивований обліковий запис користувача',
  })
  activate(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.usersService.activate(req.user.sub, id);
  }

  @Delete(':id')
  @ApiOperation({
    summary:
      'Фізично видалити неактивованого або деактивованого користувача без пов’язаних предметних записів',
    description:
      'Дозволено для облікових записів зі статусом «Очікує активації» (із автоматичним відкликанням запрошення) або «Деактивований». Активний акаунт потрібно спершу деактивувати.',
  })
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.usersService.remove(req.user.sub, id);
    return { message: 'Користувача успішно видалено' };
  }
}
