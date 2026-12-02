import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { ChatEmailMode } from '../chats.types.js';

export class ListMessagesQueryDto {
  @ApiPropertyOptional({ description: 'Кількість повідомлень (1–100)', default: 40 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit має бути цілим числом' })
  @Min(1, { message: 'limit має бути не менше 1' })
  @Max(100, { message: 'limit має бути не більше 100' })
  limit?: number;

  @ApiPropertyOptional({ description: 'Завантажити повідомлення старіші за вказаний ID' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'beforeId має бути цілим числом' })
  @Min(1, { message: 'beforeId має бути додатним числом' })
  beforeId?: number;

  @ApiPropertyOptional({ description: 'Завантажити повідомлення новіші за вказаний ID' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'afterId має бути цілим числом' })
  @Min(1, { message: 'afterId має бути додатним числом' })
  afterId?: number;

  @ApiPropertyOptional({
    description: 'Завантажити вікно повідомлень навколо першого непрочитаного',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  aroundUnread?: boolean;
}

export class SendMessageDto {
  @ApiProperty({ description: 'Текст повідомлення (до 4000 символів)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Текст повідомлення має бути рядком' })
  @IsNotEmpty({ message: 'Повідомлення не може бути порожнім' })
  @MaxLength(4000, {
    message: 'Повідомлення не може перевищувати 4000 символів',
  })
  content!: string;

  @ApiPropertyOptional({
    description: 'UUID клієнта для захисту від дублювання при повторному надсиланні',
  })
  @IsOptional()
  @IsUUID('4', { message: 'clientMessageId має бути коректним UUID v4' })
  clientMessageId?: string;
}

export class MarkChatReadDto {
  @ApiProperty({ description: 'ID останнього переглянутого повідомлення' })
  @Type(() => Number)
  @IsInt({ message: 'messageId має бути цілим числом' })
  @Min(1, { message: 'messageId має бути додатним числом' })
  messageId!: number;
}

export class ToggleChatMuteDto {
  @ApiProperty({ description: 'Вимкнути сповіщення для цього чату' })
  @IsBoolean({ message: 'isMuted має бути булевим значенням' })
  isMuted!: boolean;
}

export class CreateSupervisorGroupChatDto {
  @ApiPropertyOptional({ description: 'Власна назва групового чату (необов’язково)' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @IsString({ message: 'Назва чату має бути рядком' })
  @MaxLength(160, { message: 'Назва чату не може перевищувати 160 символів' })
  title?: string;
}

export class CreateAdminDirectChatDto {
  @ApiProperty({ description: 'ID користувача, з яким потрібно розпочати діалог' })
  @Type(() => Number)
  @IsInt({ message: 'targetUserId має бути цілим числом' })
  @Min(1, { message: 'targetUserId має бути додатним числом' })
  targetUserId!: number;
}

export class ListAdminContactsQueryDto {
  @ApiPropertyOptional({ description: 'Пошук за ПІБ, email або підрозділом' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(120)
  search?: string;
}

const VALID_EMAIL_MODES: ChatEmailMode[] = [
  'off',
  'instant_and_digest',
  'digest_only',
];

const VALID_DIGEST_INTERVALS = [3, 6, 12, 24] as const;

export class UpdateNotificationPreferencesDto {
  @ApiPropertyOptional({ description: 'Показувати спливаючі сповіщення всередині сайту' })
  @IsOptional()
  @IsBoolean({ message: 'inAppToastsEnabled має бути булевим значенням' })
  inAppToastsEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Відтворювати легкий звук при новому повідомленні' })
  @IsOptional()
  @IsBoolean({ message: 'soundEnabled має бути булевим значенням' })
  soundEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Надсилати Web Push-сповіщення у браузер' })
  @IsOptional()
  @IsBoolean({ message: 'webPushEnabled має бути булевим значенням' })
  webPushEnabled?: boolean;

  @ApiPropertyOptional({
    description: 'Режим email-сповіщень для чатів: off | instant_and_digest | digest_only',
    enum: VALID_EMAIL_MODES,
  })
  @IsOptional()
  @IsIn(VALID_EMAIL_MODES, {
    message: 'Некоректний режим email-сповіщень',
  })
  emailMode?: ChatEmailMode;

  @ApiPropertyOptional({
    description: 'Затримка перед першим email-сповіщенням у хвилинах (0–60)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Затримка має бути цілим числом' })
  @Min(0, { message: 'Затримка не може бути менше 0 хвилин' })
  @Max(60, { message: 'Затримка не може перевищувати 60 хвилин' })
  emailInstantDelayMinutes?: number;

  @ApiPropertyOptional({
    description: 'Інтервал нагадувань (дайджесту) про непрочитані у годинах: 3, 6, 12 або 24',
    enum: VALID_DIGEST_INTERVALS,
  })
  @IsOptional()
  @Type(() => Number)
  @IsIn(VALID_DIGEST_INTERVALS, {
    message: 'Інтервал дайджесту може бути 3, 6, 12 або 24 години',
  })
  emailDigestIntervalHours?: number;

  @ApiPropertyOptional({
    description: 'Надсилати email-сповіщення про ключові події кампаній та заявок',
  })
  @IsOptional()
  @IsBoolean({ message: 'systemEventsEmailEnabled має бути булевим значенням' })
  systemEventsEmailEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Увімкнути «тихі години» для push та email' })
  @IsOptional()
  @IsBoolean({ message: 'quietHoursEnabled має бути булевим значенням' })
  quietHoursEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Початок тихих годин (0–23)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Початок тихих годин має бути цілим числом' })
  @Min(0, { message: 'Година має бути від 0 до 23' })
  @Max(23, { message: 'Година має бути від 0 до 23' })
  quietHoursStart?: number;

  @ApiPropertyOptional({ description: 'Завершення тихих годин (0–23)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Завершення тихих годин має бути цілим числом' })
  @Min(0, { message: 'Година має бути від 0 до 23' })
  @Max(23, { message: 'Година має бути від 0 до 23' })
  quietHoursEnd?: number;
}

export class PushSubscriptionKeysDto {
  @ApiProperty({ description: 'Ключ p256dh браузера' })
  @IsString({ message: 'p256dh має бути рядком' })
  @IsNotEmpty({ message: 'p256dh є обов’язковим' })
  @MaxLength(512)
  p256dh!: string;

  @ApiProperty({ description: 'Ключ auth браузера' })
  @IsString({ message: 'auth має бути рядком' })
  @IsNotEmpty({ message: 'auth є обов’язковим' })
  @MaxLength(512)
  auth!: string;
}

export class UpsertPushSubscriptionDto {
  @ApiProperty({ description: 'URL push-endpoint браузера' })
  @IsString({ message: 'endpoint має бути рядком' })
  @IsNotEmpty({ message: 'endpoint є обов’язковим' })
  @MaxLength(2048)
  endpoint!: string;

  @ApiProperty({ type: PushSubscriptionKeysDto })
  @IsObject({ message: 'keys має бути об’єктом' })
  @ValidateNested()
  @Type(() => PushSubscriptionKeysDto)
  keys!: PushSubscriptionKeysDto;
}

export class DeletePushSubscriptionDto {
  @ApiProperty({ description: 'URL push-endpoint браузера для видалення' })
  @IsString({ message: 'endpoint має бути рядком' })
  @IsNotEmpty({ message: 'endpoint є обов’язковим' })
  @MaxLength(2048)
  endpoint!: string;
}
