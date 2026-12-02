import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import type { Transporter } from 'nodemailer';
import { AppConfigService } from '../config/app-config.service.js';
import { MAIL_TRANSPORTER } from './mail.constants.js';
import {
  chatNewMessageTemplate,
  chatUnreadDigestTemplate,
  confirmEmailChangeTemplate,
  emailChangedTemplate,
  emailChangeLockedTemplate,
  passwordChangedTemplate,
  resetPasswordTemplate,
  systemEventNotificationTemplate,
  userInvitationTemplate,
  type ChatNewMessageTemplateParams,
  type ChatUnreadDigestTemplateParams,
  type SystemEventEmailTemplateParams,
  type UserInvitationTemplateParams,
} from './mail.templates.js';

export interface SendMailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
}

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);

  constructor(
    @Inject(MAIL_TRANSPORTER) private readonly transporter: Transporter,
    private readonly config: AppConfigService,
  ) {}

  /**
   * Перевірка SMTP-з'єднання під час старту. Не блокує запуск застосунку,
   * лише логує попередження, якщо налаштування некоректні.
   */
  async onModuleInit() {
    try {
      await this.transporter.verify();
      this.logger.log('SMTP-з’єднання встановлено');
    } catch (err) {
      this.logger.warn(
        `Не вдалося підключитися до SMTP: ${(err as Error).message}`,
      );
    }
  }

  async send({ to, subject, html, text }: SendMailOptions): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.config.get('MAIL_FROM'),
        to,
        subject,
        html,
        text,
      });
    } catch (err) {
      this.logger.error(
        `Не вдалося надіслати лист на ${String(to)}`,
        (err as Error).stack,
      );
      throw new InternalServerErrorException('Не вдалося надіслати лист');
    }
  }

  /** Лист із посиланням для скидання пароля. Посилання формує викликаюча сторона. */
  async sendResetPasswordEmail(to: string, link: string): Promise<void> {
    await this.send({ to, ...resetPasswordTemplate(link) });
  }

  /** Сповіщення про зміну пароля (з опціональним аварійним посиланням «Це були не ви?»). */
  async sendPasswordChangedEmail(
    to: string,
    emergencyLink?: string,
  ): Promise<void> {
    await this.send({ to, ...passwordChangedTemplate(emergencyLink) });
  }

  /** Лист на нову адресу з посиланням для підтвердження зміни пошти. */
  async sendConfirmEmailChangeEmail(to: string, link: string): Promise<void> {
    await this.send({ to, ...confirmEmailChangeTemplate(link, to) });
  }

  /** Лист на стару адресу з 24-годинним посиланням для екстреного блокування акаунта. */
  async sendEmailChangedEmail(
    oldEmail: string,
    newEmail: string,
    emergencyLockLink: string,
  ): Promise<void> {
    await this.send({
      to: oldEmail,
      ...emailChangedTemplate(newEmail, emergencyLockLink),
    });
  }

  /** Сповіщення на нову адресу, якщо акаунт заблоковано зі старої поштової скриньки. */
  async sendEmailChangeLockedEmail(to: string): Promise<void> {
    await this.send({ to, ...emailChangeLockedTemplate() });
  }

  /** Лист-запрошення новому користувачу з посиланням для активації акаунта та задання пароля. */
  async sendUserInvitationEmail(
    to: string,
    params: UserInvitationTemplateParams,
  ): Promise<void> {
    await this.send({ to, ...userInvitationTemplate(params) });
  }

  /** Перше email-сповіщення про нове непрочитане повідомлення у чаті. */
  async sendChatNewMessageEmail(
    to: string,
    params: ChatNewMessageTemplateParams,
  ): Promise<void> {
    await this.send({ to, ...chatNewMessageTemplate(params) });
  }

  /** Зведений email-дайджест про непрочитані повідомлення в чатах. */
  async sendChatUnreadDigestEmail(
    to: string,
    params: ChatUnreadDigestTemplateParams,
  ): Promise<void> {
    await this.send({ to, ...chatUnreadDigestTemplate(params) });
  }

  /** Email-сповіщення про важливу подію в кампанії кваліфікаційних робіт. */
  async sendSystemEventNotificationEmail(
    to: string,
    params: SystemEventEmailTemplateParams,
  ): Promise<void> {
    await this.send({ to, ...systemEventNotificationTemplate(params) });
  }
}
