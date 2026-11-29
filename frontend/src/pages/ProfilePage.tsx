import { useLayoutEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import { useProfile } from '../auth/useProfile';
import type { UserRole } from '../api/auth';
import ChangePasswordModal from '../components/ChangePasswordModal';
import ChangeEmailModal from '../components/ChangeEmailModal';

const ROLE_LABELS: Record<UserRole, string> = {
    student: 'Студент',
    supervisor: 'Науковий керівник',
    admin: 'Адміністратор',
};

/**
 * Відображає email в один рядок, плавно зменшуючи шрифт під доступну ширину
 * до minScale від базового розміру (за замовчуванням 75% ≈ 12px), і переходить
 * на перенос (переважно перед «@») лише тоді, коли адреса не вміщається навіть
 * на мінімальному читабельному розмірі.
 */
function AutoFitEmail({
    email,
    minScale = 0.75,
    className,
}: {
    email: string;
    minScale?: number;
    className?: string;
}) {
    const containerRef = useRef<HTMLDivElement>(null);
    const textRef = useRef<HTMLSpanElement>(null);

    useLayoutEffect(() => {
        const container = containerRef.current;
        const textEl = textRef.current;
        if (!container || !textEl) return;

        let lastWidth = -1;

        const fit = () => {
            const availableWidth = container.getBoundingClientRect().width;
            if (availableWidth <= 0) return;
            lastWidth = availableWidth;

            // Скидаємо до базового розміру, щоб виміряти точну ширину самого тексту в один рядок
            container.style.fontSize = '';
            container.style.whiteSpace = 'nowrap';

            const basePx = parseFloat(getComputedStyle(container).fontSize) || 16;
            const naturalTextWidth = textEl.getBoundingClientRect().width;

            if (naturalTextWidth <= availableWidth) {
                container.style.whiteSpace = '';
                return;
            }

            const minPx = Math.max(11, Math.round(basePx * minScale * 10) / 10);
            let targetPx = Math.max(
                minPx,
                Math.floor((availableWidth / naturalTextWidth) * basePx * 10) / 10,
            );

            container.style.fontSize = `${targetPx}px`;

            // Якщо через хінтинг/кернінг шрифту текст ще трохи ширший — коригуємо дрібним кроком
            while (textEl.getBoundingClientRect().width > availableWidth && targetPx > minPx) {
                targetPx = Math.max(minPx, Math.round((targetPx - 0.2) * 10) / 10);
                container.style.fontSize = `${targetPx}px`;
            }

            if (textEl.getBoundingClientRect().width <= availableWidth) {
                return;
            }

            // Навіть при minPx не вміщається — дозволяємо перенос
            container.style.whiteSpace = '';
        };

        fit();

        const observer = new ResizeObserver(() => {
            const nextWidth = container.getBoundingClientRect().width;
            if (Math.abs(nextWidth - lastWidth) > 0.5) {
                fit();
            }
        });
        observer.observe(container);

        let cancelled = false;
        void document.fonts?.ready.then(() => {
            if (!cancelled) {
                fit();
            }
        });

        return () => {
            cancelled = true;
            observer.disconnect();
        };
    }, [email, minScale]);

    const atIndex = email.indexOf('@');

    return (
        <div ref={containerRef} className={className}>
            <span ref={textRef}>
                {atIndex > 0 ? (
                    <>
                        {email.slice(0, atIndex)}
                        <wbr />
                        {email.slice(atIndex)}
                    </>
                ) : (
                    email
                )}
            </span>
        </div>
    );
}

/** Один рядок «назва: значення». Порожнє значення показуємо як «—». */
function InfoRow({ label, value }: { label: string; value?: string | number | null }) {
    return (
        <Row className="py-2 border-bottom">
            <Col sm={4} className="text-muted">
                {label}
            </Col>
            <Col sm={8} className="fw-medium text-break">
                {value ?? '—'}
            </Col>
        </Row>
    );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div className="mb-4">
            <h2 className="h5 mb-2">{title}</h2>
            {children}
        </div>
    );
}

export default function ProfilePage() {
    const { data: profile, isPending, isError, error } = useProfile();
    const [successNotice, setSuccessNotice] = useState<string | null>(null);
    const [showChangePassword, setShowChangePassword] = useState(false);
    const [showChangeEmail, setShowChangeEmail] = useState(false);

    if (isPending) {
        return (
            <Container className="py-5 text-center">
                <Spinner />
            </Container>
        );
    }

    if (isError) {
        return (
            <Container className="py-5">
                <Alert variant="danger">
                    {error instanceof Error ? error.message : 'Не вдалося завантажити профіль'}
                </Alert>
            </Container>
        );
    }

    const fullName = [profile.lastName, profile.firstName, profile.patronymic]
        .filter(Boolean)
        .join(' ');

    return (
        <Container className="py-4 py-sm-5">
            <Card className="mx-auto shadow-sm" style={{ maxWidth: 720 }}>
                <Card.Body className="p-3 p-sm-4">
                    {/* Шапка */}
                    <div className="d-flex align-items-center gap-3 mb-4">
                        <i
                            className="bi bi-person-circle text-secondary flex-shrink-0 lh-1"
                            style={{ fontSize: '3.25rem' }}
                        />
                        <div className="flex-grow-1" style={{ minWidth: 0 }}>
                            <h1 className="h4 mb-1 text-break">{fullName}</h1>
                            <AutoFitEmail
                                email={profile.email}
                                className="text-muted mb-1 text-break"
                            />
                            <Badge bg="primary">{ROLE_LABELS[profile.role]}</Badge>
                        </div>
                    </div>

                    {profile.student && (
                        <Section title="Навчання">
                            <InfoRow label="Номер студентського" value={profile.student.studentNumber} />
                            <InfoRow label="Група" value={profile.student.group.name} />
                            <InfoRow label="Рік вступу" value={profile.student.group.enrollmentYear} />
                            <InfoRow
                                label="Спеціальність"
                                value={`${profile.student.group.educationalProgram.specialty.code} ${profile.student.group.educationalProgram.specialty.name}`}
                            />
                            <InfoRow
                                label="Освітня програма"
                                value={profile.student.group.educationalProgram.name}
                            />
                            <InfoRow
                                label="Рівень"
                                value={profile.student.group.educationalProgram.degreeLevel}
                            />
                        </Section>
                    )}

                    {profile.supervisor && (
                        <Section title="Академічна інформація">
                            <InfoRow label="Науковий ступінь" value={profile.supervisor.academicDegree} />
                            <InfoRow label="Вчене звання" value={profile.supervisor.academicTitle} />
                            <InfoRow label="Посада" value={profile.supervisor.position} />
                            <InfoRow label="Підрозділ" value={profile.supervisor.orgUnit.name} />
                        </Section>
                    )}

                    {profile.admin && (
                        <Section title="Робота">
                            <InfoRow label="Посада" value={profile.admin.position} />
                            <InfoRow label="Підрозділ" value={profile.admin.orgUnit?.name} />
                        </Section>
                    )}

                    <Section title="Зміна даних">
                        {successNotice && (
                            <Alert
                                variant="success"
                                dismissible
                                onClose={() => setSuccessNotice(null)}
                                className="py-2"
                            >
                                {successNotice}
                            </Alert>
                        )}
                        <div className="d-grid gap-2">
                            <Button
                                variant="outline-primary"
                                onClick={() => setShowChangeEmail(true)}
                            >
                                Змінити пошту
                            </Button>
                            <Button
                                variant="outline-warning"
                                onClick={() => setShowChangePassword(true)}
                            >
                                Змінити пароль
                            </Button>
                        </div>
                    </Section>
                </Card.Body>
            </Card>

            <ChangeEmailModal
                show={showChangeEmail}
                currentEmail={profile.email}
                onHide={() => setShowChangeEmail(false)}
            />

            <ChangePasswordModal
                show={showChangePassword}
                onHide={() => setShowChangePassword(false)}
                onSuccess={(message) => {
                    setShowChangePassword(false);
                    setSuccessNotice(message);
                }}
            />
        </Container>
    );
}
