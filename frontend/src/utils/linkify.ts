export type LinkifySegment =
    | { type: 'text'; value: string }
    | { type: 'link'; text: string; href: string; kind: 'url' | 'email' };

/**
 * Безпечні TLD, які не конфліктують із розширеннями файлів (.js, .ts, .py, .pdf, .docx тощо)
 * та типовими ідентифікаторами коду.
 */
const STANDALONE_BARE_TLDS =
    'ua|com|org|net|edu|gov|io|dev|app|info|co|me|gg|ai|eu|uk|de|fr|nl|ch|cz|ca|au|us|xyz|site|online|cloud|tech|academy|university|science';

/**
 * TLD популярних сервісів/скорочувачів (youtu.be/..., bit.ly/..., notion.so/...),
 * для яких без протоколу вимагаємо наявність шляху `/...`, щоб уникнути хибних спрацьовувань
 * на іменах файлів або коді (наприклад `libssl.so`, `range.to`).
 */
const PATH_REQUIRED_BARE_TLDS = 'be|so|ly|gl|to';

const DOMAIN_LABEL = '[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?';
const PATH_TAIL = '(?::\\d{1,5})?(?:[/?#][^\\s<>"`]*)?';
const EXPLICIT_TAIL = '(?::\\d{1,5})?[/?#][^\\s<>"`]*';
const REQUIRED_PATH_TAIL = '(?::\\d{1,5})?\\/[^\\s<>"`]+';
const BARE_END_LOOKAHEAD = '(?![\\p{L}\\p{N}._@-])';

const LINK_TOKEN_REGEX = new RegExp(
    [
        // 1. Посилання з явним протоколом http:// або https:// (регістронезалежно)
        '[hH][tT][tT][pP][sS]?:\\/\\/[^\\s<>"`]+',
        // 2. Посилання, що починаються з www. (регістронезалежно)
        `[wW][wW][wW]\\.${DOMAIN_LABEL}(?:\\.${DOMAIN_LABEL})+${PATH_TAIL}`,
        // 3. Електронні адреси
        `[a-zA-Z0-9._%+-]+@${DOMAIN_LABEL}(?:\\.${DOMAIN_LABEL})+`,
        // 4. Домени без протоколу з однозначними TLD у нижньому регістрі (kpi.ua, github.com/org/repo, t.me/user)
        `(?:${DOMAIN_LABEL}\\.)+(?:${STANDALONE_BARE_TLDS})(?:${EXPLICIT_TAIL}|(?::\\d{1,5})?${BARE_END_LOOKAHEAD})`,
        // 5. Домени без протоколу, що потребують шляху (youtu.be/..., bit.ly/..., notion.so/...)
        `(?:${DOMAIN_LABEL}\\.)+(?:${PATH_REQUIRED_BARE_TLDS})${REQUIRED_PATH_TAIL}`,
    ].join('|'),
    'gu',
);

const PRECEDING_FOR_PROTOCOL_RE = /[\p{L}\p{N}]/u;
const PRECEDING_FOR_DOMAIN_RE = /[\p{L}\p{N}./\\@_-]/u;
const PRECEDING_FOR_EMAIL_RE = /[\p{L}\p{N}._%+/@-]/u;

const TRAILING_PUNCTUATION_RE = /[.,;:!?…'"”’»›>]+$/;
const EMAIL_VALID_RE =
    /^[a-zA-Z0-9](?:[a-zA-Z0-9._%+-]*[a-zA-Z0-9])?@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/;

const BRACKET_PAIRS: ReadonlyArray<readonly [open: string, close: string]> = [
    ['(', ')'],
    ['[', ']'],
    ['{', '}'],
];

function countChar(str: string, ch: string): number {
    let count = 0;
    for (let i = 0; i < str.length; i += 1) {
        if (str[i] === ch) count += 1;
    }
    return count;
}

/**
 * Обрізає кінцеву пунктуацію речення та непарні закривальні дужки,
 * зберігаючи збалансовані дужки всередині URL (наприклад, посилання Вікіпедії).
 */
function trimTrailingPunctuation(raw: string): string {
    let result = raw;

    while (result.length > 0) {
        const before = result;
        result = result.replace(TRAILING_PUNCTUATION_RE, '');

        for (const [open, close] of BRACKET_PAIRS) {
            while (result.endsWith(close) && countChar(result, close) > countChar(result, open)) {
                result = result.slice(0, -1);
            }
        }

        if (result === before) break;
    }

    return result;
}

function normalizeSafeHttpUrl(raw: string): string | null {
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
        const parsed = new URL(withProtocol);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }
        const host = parsed.hostname;
        if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
            return null;
        }
        const isLocalOrIp =
            host === 'localhost' || (host.startsWith('[') && host.endsWith(']'));
        if (!isLocalOrIp && !host.includes('.')) {
            return null;
        }
        return parsed.href;
    } catch {
        return null;
    }
}

function isValidEmail(raw: string): boolean {
    if (raw.includes('..')) return false;
    return EMAIL_VALID_RE.test(raw);
}

function appendTextSegment(segments: LinkifySegment[], value: string): void {
    if (!value) return;
    const last = segments[segments.length - 1];
    if (last && last.type === 'text') {
        last.value += value;
    } else {
        segments.push({ type: 'text', value });
    }
}

/**
 * Розбиває довільний текст на масив текстових і клікабельних сегментів (URL та email).
 * Дозволяє лише безпечні схеми (`http:`, `https:`, `mailto:`).
 */
export function tokenizeLinks(text: string): LinkifySegment[] {
    if (!text) return [];

    const segments: LinkifySegment[] = [];
    const regex = new RegExp(LINK_TOKEN_REGEX.source, LINK_TOKEN_REGEX.flags);
    let cursor = 0;

    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
        const rawMatch = match[0];
        const start = match.index;
        const prevChar = start > 0 ? text[start - 1] : '';

        const hasProtocol = /^https?:\/\//i.test(rawMatch);
        const isWww = !hasProtocol && /^www\./i.test(rawMatch);
        const isEmailCandidate = !hasProtocol && !isWww && rawMatch.includes('@');

        // Перевірка лівої межі токена, щоб не розривати слова, шляхи або ідентифікатори коду
        if (hasProtocol) {
            if (prevChar && PRECEDING_FOR_PROTOCOL_RE.test(prevChar)) {
                continue;
            }
        } else if (isEmailCandidate) {
            if (prevChar && PRECEDING_FOR_EMAIL_RE.test(prevChar)) {
                continue;
            }
        } else if (prevChar && PRECEDING_FOR_DOMAIN_RE.test(prevChar)) {
            continue;
        }

        const cleaned = trimTrailingPunctuation(rawMatch);
        if (!cleaned) continue;

        let resolved: { href: string; kind: 'url' | 'email' } | null = null;

        if (isEmailCandidate) {
            if (isValidEmail(cleaned)) {
                resolved = { href: `mailto:${cleaned}`, kind: 'email' };
            }
        } else {
            const href = normalizeSafeHttpUrl(cleaned);
            if (href) {
                resolved = { href, kind: 'url' };
            }
        }

        if (!resolved) continue;

        if (start > cursor) {
            appendTextSegment(segments, text.slice(cursor, start));
        }

        segments.push({
            type: 'link',
            text: cleaned,
            href: resolved.href,
            kind: resolved.kind,
        });

        const end = start + cleaned.length;
        cursor = end;
        // Якщо ми обрізали кінцеву пунктуацію, повертаємо lastIndex, щоб не пропустити вміст після неї
        regex.lastIndex = end;
    }

    if (cursor < text.length) {
        appendTextSegment(segments, text.slice(cursor));
    }

    return segments;
}
