import { APP_NAME } from '../config/app.constants.js';

export interface MailTemplate {
  subject: string;
  html: string;
  text: string;
}

export function resetPasswordTemplate(link: string): MailTemplate {
  return {
    subject: 'Відновлення пароля',
    text: [
      'Вітаємо!',
      '',
      `Ми отримали запит на відновлення пароля до вашого акаунта в ${APP_NAME}.`,
      'Щоб встановити новий пароль, перейдіть за посиланням:',
      link,
      '',
      'Посилання дійсне 1 годину.',
      'Якщо ви не надсилали цей запит, просто проігноруйте лист: ваш пароль залишиться без змін.',
    ].join('\n'),
    html: `
      <p>Вітаємо!</p>
      <p>Ми отримали запит на відновлення пароля до вашого акаунта в ${APP_NAME}.</p>
      <p>Щоб встановити новий пароль, <a href="${link}">перейдіть за посиланням</a>.</p>
      <p>Посилання дійсне 1 годину.</p>
      <p>Якщо ви не надсилали цей запит, просто проігноруйте лист: ваш пароль залишиться без змін.</p>
    `,
  };
}

export function passwordChangedTemplate(emergencyLink?: string): MailTemplate {
  if (emergencyLink) {
    return {
      subject: 'Пароль змінено',
      text: [
        'Вітаємо!',
        '',
        `Пароль до вашого акаунта в ${APP_NAME} щойно було змінено.`,
        'Усі інші активні сеанси завершено.',
        '',
        'Якщо це були не ви — негайно заблокуйте всі сеанси та задайте новий пароль за посиланням (дійсне 24 години):',
        emergencyLink,
      ].join('\n'),
      html: `
        <p>Вітаємо!</p>
        <p>Пароль до вашого акаунта в ${APP_NAME} щойно було змінено.</p>
        <p>Усі інші активні сеанси завершено.</p>
        <p>Якщо це були не ви — <a href="${emergencyLink}">негайно заблокуйте всі сеанси та задайте новий пароль</a> (посилання дійсне 24 години).</p>
      `,
    };
  }

  return {
    subject: 'Пароль змінено',
    text: [
      'Вітаємо!',
      '',
      `Пароль до вашого акаунта в ${APP_NAME} щойно було змінено.`,
      'Усі активні сеанси завершено, тож для входу використайте новий пароль.',
      'Якщо це були не ви, зверніться до адміністратора.',
    ].join('\n'),
    html: `
      <p>Вітаємо!</p>
      <p>Пароль до вашого акаунта в ${APP_NAME} щойно було змінено.</p>
      <p>Усі активні сеанси завершено, тож для входу використайте новий пароль.</p>
      <p>Якщо це були не ви, зверніться до адміністратора.</p>
    `,
  };
}

export function confirmEmailChangeTemplate(
  link: string,
  newEmail: string,
): MailTemplate {
  return {
    subject: 'Підтвердження нової електронної пошти',
    text: [
      'Вітаємо!',
      '',
      `Ми отримали запит на зміну електронної пошти вашого акаунта в ${APP_NAME} на ${newEmail}.`,
      'Щоб підтвердити зміну, перейдіть за посиланням:',
      link,
      '',
      'Посилання дійсне 1 годину.',
      'Якщо ви не надсилали цей запит, просто проігноруйте лист.',
    ].join('\n'),
    html: `
      <p>Вітаємо!</p>
      <p>Ми отримали запит на зміну електронної пошти вашого акаунта в ${APP_NAME} на <strong>${newEmail}</strong>.</p>
      <p>Щоб підтвердити зміну, <a href="${link}">перейдіть за посиланням</a>.</p>
      <p>Посилання дійсне 1 годину.</p>
      <p>Якщо ви не надсилали цей запит, просто проігноруйте лист.</p>
    `,
  };
}

export function emailChangedTemplate(
  newEmail: string,
  emergencyLockLink: string,
): MailTemplate {
  return {
    subject: 'Електронну пошту змінено',
    text: [
      'Вітаємо!',
      '',
      `Електронну пошту вашого акаунта в ${APP_NAME} щойно було змінено на ${newEmail}.`,
      'Усі активні сеанси завершено.',
      '',
      'Якщо це були не ви — негайно заблокуйте акаунт і завершіть усі сеанси за посиланням (дійсне 24 години), після чого зверніться до адміністратора для відновлення доступу:',
      emergencyLockLink,
    ].join('\n'),
    html: `
      <p>Вітаємо!</p>
      <p>Електронну пошту вашого акаунта в ${APP_NAME} щойно було змінено на <strong>${newEmail}</strong>.</p>
      <p>Усі активні сеанси завершено.</p>
      <p>Якщо це були не ви — <a href="${emergencyLockLink}">негайно заблокуйте акаунт і завершіть усі сеанси</a> (посилання дійсне 24 години), після чого зверніться до адміністратора для відновлення доступу.</p>
    `,
  };
}

export function emailChangeLockedTemplate(): MailTemplate {
  return {
    subject: 'Акаунт тимчасово заблоковано',
    text: [
      'Вітаємо!',
      '',
      `Ваш акаунт у ${APP_NAME} було тимчасово заблоковано через посилання безпеки зі старої поштової скриньки після зміни електронної пошти.`,
      'Усі активні сеанси завершено, а вхід до системи призупинено.',
      'Для підтвердження особи, перевірки актуальної електронної пошти та відновлення доступу зверніться до адміністратора вашого підрозділу.',
    ].join('\n'),
    html: `
      <p>Вітаємо!</p>
      <p>Ваш акаунт у ${APP_NAME} було тимчасово заблоковано через посилання безпеки зі старої поштової скриньки після зміни електронної пошти.</p>
      <p>Усі активні сеанси завершено, а вхід до системи призупинено.</p>
      <p>Для підтвердження особи, перевірки актуальної електронної пошти та відновлення доступу зверніться до адміністратора вашого підрозділу.</p>
    `,
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface UserInvitationTemplateParams {
  firstName: string;
  lastName: string;
  patronymic?: string | null;
  roleLabel: string;
  contextLabel?: string | null;
  link: string;
  expiresAtLabel: string;
}

export function userInvitationTemplate(
  params: UserInvitationTemplateParams,
): MailTemplate {
  const fullName = [params.lastName, params.firstName, params.patronymic]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(' ');

  const safeFullName = escapeHtml(fullName);
  const safeRole = escapeHtml(params.roleLabel);
  const safeContext = params.contextLabel
    ? escapeHtml(params.contextLabel)
    : null;
  const safeExpires = escapeHtml(params.expiresAtLabel);

  const contextTextLine = params.contextLabel
    ? `Підрозділ / група: ${params.contextLabel}.`
    : null;
  const contextHtmlLine = safeContext
    ? `<p><strong>Підрозділ / група:</strong> ${safeContext}</p>`
    : '';

  return {
    subject: `Запрошення до системи ${APP_NAME}`,
    text: [
      `Вітаємо, ${fullName}!`,
      '',
      `Вас запрошено до інформаційної системи ${APP_NAME} з роллю «${params.roleLabel}».`,
      ...(contextTextLine ? [contextTextLine] : []),
      '',
      'Щоб активувати акаунт і встановити пароль, перейдіть за посиланням:',
      params.link,
      '',
      `Посилання дійсне до ${params.expiresAtLabel}.`,
      'Якщо ви отримали цей лист помилково, просто проігноруйте його.',
    ].join('\n'),
    html: `
      <p>Вітаємо, <strong>${safeFullName}</strong>!</p>
      <p>Вас запрошено до інформаційної системи <strong>${APP_NAME}</strong> з роллю <strong>«${safeRole}»</strong>.</p>
      ${contextHtmlLine}
      <p>Щоб активувати акаунт і встановити пароль, <a href="${params.link}">перейдіть за посиланням</a>.</p>
      <p>Посилання дійсне до <strong>${safeExpires}</strong>.</p>
      <p style="color:#6c757d;font-size:0.9em;">Якщо ви отримали цей лист помилково, просто проігноруйте його.</p>
    `,
  };
}

export interface ChatNewMessageTemplateParams {
  recipientName: string;
  senderName: string;
  roomTitle: string;
  messagePreview: string;
  unreadCountInRoom: number;
  chatLink: string;
  settingsLink: string;
}

export function chatNewMessageTemplate(
  params: ChatNewMessageTemplateParams,
): MailTemplate {
  const safeRecipient = escapeHtml(params.recipientName);
  const safeSender = escapeHtml(params.senderName);
  const safeRoomTitle = escapeHtml(params.roomTitle);
  const safePreview = escapeHtml(params.messagePreview);
  const extraCountNote =
    params.unreadCountInRoom > 1
      ? ` (усього непрочитаних у цьому чаті: ${params.unreadCountInRoom})`
      : '';

  return {
    subject: `Нове повідомлення у чаті «${params.roomTitle}» — ${APP_NAME}`,
    text: [
      `Вітаємо, ${params.recipientName}!`,
      '',
      `${params.senderName} надіслав(-ла) повідомлення у чаті «${params.roomTitle}»${extraCountNote}:`,
      `«${params.messagePreview}»`,
      '',
      `Відкрити чат: ${params.chatLink}`,
      '',
      'Наступні повідомлення у цьому чаті не надсилатимуться окремими листами, поки ви не переглянете поточні.',
      `Налаштування сповіщень: ${params.settingsLink}`,
    ].join('\n'),
    html: `
      <p>Вітаємо, <strong>${safeRecipient}</strong>!</p>
      <p><strong>${safeSender}</strong> надіслав(-ла) нове повідомлення у чаті <strong>«${safeRoomTitle}»</strong>${extraCountNote}:</p>
      <blockquote style="margin:12px 0;padding:10px 14px;border-left:3px solid #0d6efd;background:#f8f9fa;color:#212529;">
        ${safePreview}
      </blockquote>
      <p><a href="${params.chatLink}" style="display:inline-block;padding:8px 16px;background:#0d6efd;color:#ffffff;text-decoration:none;border-radius:6px;">Відкрити чат</a></p>
      <p style="color:#6c757d;font-size:0.85em;margin-top:16px;">
        Щоб не перевантажувати вашу поштову скриньку, наступні повідомлення у цьому чаті не надсилатимуться окремими листами, поки ви не переглянете поточні.
        Ви можете змінити режим сповіщень у <a href="${params.settingsLink}">налаштуваннях профілю</a>.
      </p>
    `,
  };
}

export interface ChatUnreadDigestRoomItem {
  roomTitle: string;
  unreadCount: number;
  lastSenderName: string;
  lastMessagePreview: string;
  chatLink: string;
}

export interface ChatUnreadDigestTemplateParams {
  recipientName: string;
  totalUnread: number;
  rooms: ChatUnreadDigestRoomItem[];
  chatsLink: string;
  settingsLink: string;
}

export function chatUnreadDigestTemplate(
  params: ChatUnreadDigestTemplateParams,
): MailTemplate {
  const safeRecipient = escapeHtml(params.recipientName);

  const textLines = params.rooms.map(
    (room) =>
      `• ${room.roomTitle} (${room.unreadCount} непрочит.) — ${room.lastSenderName}: «${room.lastMessagePreview}» (${room.chatLink})`,
  );

  const htmlItems = params.rooms
    .map(
      (room) => `
      <li style="margin-bottom:10px;">
        <a href="${room.chatLink}" style="font-weight:600;color:#0d6efd;text-decoration:none;">${escapeHtml(room.roomTitle)}</a>
        <span style="color:#dc3545;font-weight:600;"> (${room.unreadCount})</span><br/>
        <span style="color:#495057;font-size:0.92em;">${escapeHtml(room.lastSenderName)}: «${escapeHtml(room.lastMessagePreview)}»</span>
      </li>`,
    )
    .join('');

  return {
    subject: `Нагадування: у вас ${params.totalUnread} непрочитаних повідомлень — ${APP_NAME}`,
    text: [
      `Вітаємо, ${params.recipientName}!`,
      '',
      `У системі ${APP_NAME} вас очікують непрочитані повідомлення (усього: ${params.totalUnread}):`,
      '',
      ...textLines,
      '',
      `Перейти до всіх чатів: ${params.chatsLink}`,
      `Налаштування сповіщень: ${params.settingsLink}`,
    ].join('\n'),
    html: `
      <p>Вітаємо, <strong>${safeRecipient}</strong>!</p>
      <p>У системі <strong>${APP_NAME}</strong> вас очікують непрочитані повідомлення (усього: <strong>${params.totalUnread}</strong>):</p>
      <ul style="padding-left:18px;margin:12px 0;">
        ${htmlItems}
      </ul>
      <p><a href="${params.chatsLink}" style="display:inline-block;padding:8px 16px;background:#0d6efd;color:#ffffff;text-decoration:none;border-radius:6px;">Перейти до чатів</a></p>
      <p style="color:#6c757d;font-size:0.85em;margin-top:16px;">
        Частоту нагадувань та «тихі години» можна змінити у <a href="${params.settingsLink}">налаштуваннях сповіщень</a>.
      </p>
    `,
  };
}

export interface SystemEventEmailTemplateParams {
  recipientName: string;
  title: string;
  body: string;
  actionLink: string | null;
  actionLabel?: string;
  settingsLink: string;
}

export function systemEventNotificationTemplate(
  params: SystemEventEmailTemplateParams,
): MailTemplate {
  const safeRecipient = escapeHtml(params.recipientName);
  const safeTitle = escapeHtml(params.title);
  const safeBody = escapeHtml(params.body);
  const actionLabel = params.actionLabel ?? 'Перейти до кампанії';
  const safeActionLabel = escapeHtml(actionLabel);

  const actionTextLines = params.actionLink
    ? ['', `${actionLabel}: ${params.actionLink}`]
    : [];
  const actionHtmlBlock = params.actionLink
    ? `<p><a href="${params.actionLink}" style="display:inline-block;padding:8px 16px;background:#0d6efd;color:#ffffff;text-decoration:none;border-radius:6px;">${safeActionLabel}</a></p>`
    : '';

  return {
    subject: `${params.title} — ${APP_NAME}`,
    text: [
      `Вітаємо, ${params.recipientName}!`,
      '',
      params.title,
      params.body,
      ...actionTextLines,
      '',
      `Налаштування сповіщень: ${params.settingsLink}`,
    ].join('\n'),
    html: `
      <p>Вітаємо, <strong>${safeRecipient}</strong>!</p>
      <h3 style="margin:12px 0 8px;color:#212529;font-size:1.05em;">${safeTitle}</h3>
      <div style="margin:12px 0;padding:12px 14px;border-left:3px solid #0d6efd;background:#f8f9fa;color:#212529;white-space:pre-line;">
        ${safeBody}
      </div>
      ${actionHtmlBlock}
      <p style="color:#6c757d;font-size:0.85em;margin-top:16px;">
        Керувати сповіщеннями про події кампаній можна у <a href="${params.settingsLink}">налаштуваннях профілю</a>.
      </p>
    `,
  };
}
