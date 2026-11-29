import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import { useProfile } from '../auth/useProfile';
import type { UserRole } from '../api/auth';
import { ApiError } from '../api/client';
import {
    PROFILE_KEY,
    updateSupervisorProfile,
    type UserProfile,
} from '../api/profile';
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

            while (textEl.getBoundingClientRect().width > availableWidth && targetPx > minPx) {
                targetPx = Math.max(minPx, Math.round((targetPx - 0.2) * 10) / 10);
                container.style.fontSize = `${targetPx}px`;
            }

            if (textEl.getBoundingClientRect().width <= availableWidth) {
                return;
            }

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

function Section({
    title,
    action,
    children,
}: {
    title: string;
    action?: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <div className="mb-4">
            <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                <h2 className="h5 mb-0">{title}</h2>
                {action}
            </div>
            {children}
        </div>
    );
}

function EditSupervisorAnalyticsModal({
    supervisor,
    onHide,
    onSaved,
}: {
    supervisor: NonNullable<UserProfile['supervisor']>;
    onHide: () => void;
    onSaved: (next: UserProfile) => void;
}) {
    const [publicationsCount, setPublicationsCount] = useState(
        String(supervisor.publicationsCount),
    );
    const [priorSupervisedCount, setPriorSupervisedCount] = useState(
        String(supervisor.priorSupervisedCount),
    );
    const [researchInterests, setResearchInterests] = useState(
        supervisor.researchInterests ?? '',
    );
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);

        const pub = Number(publicationsCount);
        const prior = Number(priorSupervisedCount);
        if (!Number.isInteger(pub) || pub < 0 || pub > 5000) {
            setError('Кількість публікацій має бути цілим числом від 0 до 5000.');
            return;
        }
        if (!Number.isInteger(prior) || prior < 0 || prior > 2000) {
            setError('Кількість попередніх захищених робіт має бути цілим числом від 0 до 2000.');
            return;
        }

        setSaving(true);
        try {
            const updated = await updateSupervisorProfile({
                publicationsCount: pub,
                priorSupervisedCount: prior,
                researchInterests: researchInterests.trim() || null,
            });
            onSaved(updated);
            onHide();
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося оновити академічні показники.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>Академічні показники керівника</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}

                    <Form.Group className="mb-3">
                        <Form.Label htmlFor="sup-pub-count">
                            Кількість наукових публікацій
                        </Form.Label>
                        <Form.Control
                            id="sup-pub-count"
                            type="number"
                            min={0}
                            max={5000}
                            value={publicationsCount}
                            onChange={(e) => setPublicationsCount(e.target.value)}
                            required
                            disabled={saving}
                        />
                        <Form.Text className="text-muted">
                            Використовується студентами як об’єктивний критерій C1 при підборі
                            керівника.
                        </Form.Text>
                    </Form.Group>

                    <Form.Group className="mb-3">
                        <Form.Label htmlFor="sup-prior-count">
                            Захищені роботи до впровадження системи
                        </Form.Label>
                        <Form.Control
                            id="sup-prior-count"
                            type="number"
                            min={0}
                            max={2000}
                            value={priorSupervisedCount}
                            onChange={(e) => setPriorSupervisedCount(e.target.value)}
                            required
                            disabled={saving}
                        />
                        <Form.Text className="text-muted">
                            Додається до кількості робіт, захищених безпосередньо в Thesis Hub
                            (критерій C2).
                        </Form.Text>
                    </Form.Group>

                    <Form.Group>
                        <Form.Label htmlFor="sup-interests">
                            Наукові інтереси та напрями робіт
                        </Form.Label>
                        <Form.Control
                            id="sup-interests"
                            as="textarea"
                            rows={3}
                            maxLength={1000}
                            value={researchInterests}
                            onChange={(e) => setResearchInterests(e.target.value)}
                            placeholder="Напр.: Веб-технології, розподілені системи, аналіз даних…"
                            disabled={saving}
                        />
                    </Form.Group>
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={onHide} disabled={saving}>
                        Скасувати
                    </Button>
                    <Button type="submit" variant="primary" disabled={saving}>
                        {saving ? (
                            <>
                                <Spinner size="sm" className="me-2" />
                                Збереження…
                            </>
                        ) : (
                            'Зберегти'
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}

export default function ProfilePage() {
    const queryClient = useQueryClient();
    const { data: profile, isPending, isError, error } = useProfile();
    const [successNotice, setSuccessNotice] = useState<string | null>(null);
    const [showChangePassword, setShowChangePassword] = useState(false);
    const [showChangeEmail, setShowChangeEmail] = useState(false);
    const [showEditSupervisor, setShowEditSupervisor] = useState(false);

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

                    {successNotice && (
                        <Alert
                            variant="success"
                            dismissible
                            onClose={() => setSuccessNotice(null)}
                            className="py-2 mb-4"
                        >
                            {successNotice}
                        </Alert>
                    )}

                    {profile.student && (
                        <Section title="Навчання">
                            <InfoRow
                                label="Номер студентського"
                                value={profile.student.studentNumber}
                            />
                            <InfoRow label="Група" value={profile.student.group.name} />
                            <InfoRow
                                label="Рік вступу"
                                value={profile.student.group.enrollmentYear}
                            />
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
                        <Section
                            title="Академічна інформація"
                            action={
                                <Button
                                    size="sm"
                                    variant="outline-primary"
                                    onClick={() => setShowEditSupervisor(true)}
                                >
                                    <i className="bi bi-pencil me-1" />
                                    Оновити показники
                                </Button>
                            }
                        >
                            <InfoRow
                                label="Науковий ступінь"
                                value={profile.supervisor.academicDegree}
                            />
                            <InfoRow
                                label="Вчене звання"
                                value={profile.supervisor.academicTitle}
                            />
                            <InfoRow label="Посада" value={profile.supervisor.position} />
                            <InfoRow
                                label="Підрозділ"
                                value={profile.supervisor.orgUnit.name}
                            />
                            <InfoRow
                                label="Наукові публікації"
                                value={profile.supervisor.publicationsCount}
                            />
                            <InfoRow
                                label="Захищені роботи до системи"
                                value={profile.supervisor.priorSupervisedCount}
                            />
                            <InfoRow
                                label="Наукові інтереси"
                                value={profile.supervisor.researchInterests}
                            />
                        </Section>
                    )}

                    {profile.admin && (
                        <Section title="Робота">
                            <InfoRow label="Посада" value={profile.admin.position} />
                            <InfoRow label="Підрозділ" value={profile.admin.orgUnit?.name} />
                        </Section>
                    )}

                    <Section title="Зміна даних">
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

            {showEditSupervisor && profile.supervisor && (
                <EditSupervisorAnalyticsModal
                    supervisor={profile.supervisor}
                    onHide={() => setShowEditSupervisor(false)}
                    onSaved={(next) => {
                        queryClient.setQueryData(PROFILE_KEY, next);
                        setSuccessNotice('Академічні показники профілю успішно оновлено.');
                    }}
                />
            )}
        </Container>
    );
}
