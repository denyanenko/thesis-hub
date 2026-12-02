import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import type { UserRole } from '../api/auth';
import { CHATS_LIST_KEY, openAdminDirectChat } from '../api/chats';
import { ApiError } from '../api/client';
import { DEGREE_LEVEL_LABELS, type DegreeLevel } from '../api/educationalPrograms';
import { ORG_UNIT_TYPE_LABELS } from '../api/orgUnits';
import {
    fetchPublicUserProfile,
    publicUserProfileKey,
    type OrgUnit,
} from '../api/profile';
import { useAuth } from '../auth/useAuth';
import SupervisorRadarChart, {
    RADAR_COMPACT_QUERY,
} from '../components/SupervisorRadarChart';
import { useMediaQuery } from '../hooks/useMediaQuery';

const ROLE_LABELS: Record<UserRole, string> = {
    student: 'Студент',
    supervisor: 'Науковий керівник',
    admin: 'Адміністратор',
};

const ROLE_ICON: Record<UserRole, string> = {
    student: 'bi-mortarboard',
    supervisor: 'bi-person-badge',
    admin: 'bi-shield-check',
};

function formatOrgUnitFull(unit: OrgUnit): string {
    const short = unit.shortName?.trim();
    if (short && short !== unit.name) {
        return `${unit.name} (${short})`;
    }
    return unit.name;
}

function formatDegreeLevel(level: DegreeLevel | string): string {
    return DEGREE_LEVEL_LABELS[level as DegreeLevel] ?? level;
}

function formatFullName(person: {
    firstName: string;
    lastName: string;
    patronymic: string | null;
}): string {
    return [person.lastName, person.firstName, person.patronymic].filter(Boolean).join(' ');
}

function formatReviewsPhrase(count: number): string {
    const mod100 = count % 100;
    const mod10 = count % 10;
    if (mod100 >= 11 && mod100 <= 14) {
        return `${count} анонімних відгуків`;
    }
    if (mod10 === 1) {
        return `${count} анонімного відгуку`;
    }
    return `${count} анонімних відгуків`;
}

function formatMonthYear(isoDate: string): string {
    const normalized = isoDate.includes('T') ? isoDate : `${isoDate}T00:00:00`;
    const parsed = new Date(normalized);
    if (Number.isNaN(parsed.getTime())) {
        return isoDate;
    }
    return new Intl.DateTimeFormat('uk-UA', {
        month: 'long',
        year: 'numeric',
    }).format(parsed);
}

function scoreVariant(score: number | null): string {
    if (score === null) return 'secondary';
    if (score >= 4.2) return 'success';
    if (score >= 3.2) return 'primary';
    if (score >= 2.3) return 'warning';
    return 'danger';
}

function DetailRow({ label, value }: { label: string; value?: string | number | null }) {
    return (
        <Row className="py-2 border-bottom">
            <Col sm={4} className="text-muted small">
                {label}
            </Col>
            <Col sm={8} className="fw-medium text-break">
                {value ?? '—'}
            </Col>
        </Row>
    );
}

export default function PublicProfilePage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { user } = useAuth();
    const isCompactRadar = useMediaQuery(RADAR_COMPACT_QUERY);
    const [activeCriterionId, setActiveCriterionId] = useState<number | null>(null);
    const [chatError, setChatError] = useState<string | null>(null);

    const parsedId = Number(id);
    const isValidId = Number.isInteger(parsedId) && parsedId > 0;

    const { data, isPending, isError, error } = useQuery({
        queryKey: publicUserProfileKey(parsedId),
        queryFn: () => fetchPublicUserProfile(parsedId),
        enabled: isValidId,
        retry: false,
    });

    const openChatMutation = useMutation({
        mutationFn: (targetUserId: number) => openAdminDirectChat(targetUserId),
        onSuccess: (room) => {
            setChatError(null);
            void queryClient.invalidateQueries({ queryKey: CHATS_LIST_KEY });
            void navigate(`/chats/${room.id}`);
        },
        onError: (err) => {
            setChatError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося відкрити чат із цим користувачем.',
            );
        },
    });

    const handleBack = () => {
        if (window.history.length > 1) {
            void navigate(-1);
        } else {
            void navigate('/campaigns');
        }
    };

    if (!isValidId) {
        return (
            <Container className="py-5">
                <Alert variant="warning" className="mb-3">
                    Некоректний ідентифікатор користувача.
                </Alert>
                <Button variant="outline-secondary" size="sm" onClick={handleBack}>
                    <i className="bi bi-arrow-left me-1" />
                    Повернутися
                </Button>
            </Container>
        );
    }

    if (isPending) {
        return (
            <Container className="py-5 text-center">
                <Spinner />
            </Container>
        );
    }

    if (isError || !data) {
        const message =
            error instanceof ApiError
                ? error.message
                : 'Не вдалося завантажити профіль користувача.';
        return (
            <Container className="py-5">
                <Alert variant="danger" className="mb-3">
                    {message}
                </Alert>
                <Button variant="outline-secondary" size="sm" onClick={handleBack}>
                    <i className="bi bi-arrow-left me-1" />
                    Повернутися
                </Button>
            </Container>
        );
    }

    const fullName = formatFullName(data);
    const isSuperAdmin = data.role === 'admin' && data.admin?.isSuperAdmin;
    const roleLabel = isSuperAdmin ? 'Головний адміністратор' : ROLE_LABELS[data.role];
    const orgUnitBreadcrumb = data.orgUnitPath
        .map((unit) => unit.shortName?.trim() || unit.name)
        .join(' › ');
    const isOwnProfile = user?.id === data.id;
    const canAdminMessage = user?.role === 'admin' && !isOwnProfile && data.isActive;

    let subtitle: string | null = null;
    if (data.supervisor) {
        subtitle =
            [
                data.supervisor.position,
                data.supervisor.academicDegree,
                data.supervisor.academicTitle,
            ]
                .filter(Boolean)
                .join(' · ') || null;
    } else if (data.student?.group) {
        const grp = data.student.group;
        subtitle = [
            `Група ${grp.name}`,
            formatDegreeLevel(grp.educationalProgram.degreeLevel),
            `${grp.educationalProgram.specialty.code} ${grp.educationalProgram.specialty.name}`,
        ]
            .filter(Boolean)
            .join(' · ');
    } else if (data.admin?.position) {
        subtitle = data.admin.position;
    }

    const isSupervisor = data.role === 'supervisor' && data.supervisor !== null;
    const containerStyle = isSupervisor ? undefined : { maxWidth: 860 };

    return (
        <Container className="py-4 py-sm-5">
            <div className={isSupervisor ? undefined : 'mx-auto'} style={containerStyle}>
                {/* Навігаційна панель */}
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                    <Button variant="outline-secondary" size="sm" onClick={handleBack}>
                        <i className="bi bi-arrow-left me-1" />
                        Назад
                    </Button>
                    <div className="d-flex flex-wrap align-items-center gap-2">
                        {canAdminMessage && (
                            <Button
                                variant="primary"
                                size="sm"
                                disabled={openChatMutation.isPending}
                                onClick={() => {
                                    setChatError(null);
                                    openChatMutation.mutate(data.id);
                                }}
                            >
                                {openChatMutation.isPending ? (
                                    <Spinner size="sm" className="me-1" />
                                ) : (
                                    <i className="bi bi-chat-dots me-1" />
                                )}
                                Написати в чат
                            </Button>
                        )}
                        {isOwnProfile && (
                            <Link to="/profile" className="btn btn-sm btn-outline-primary">
                                <i className="bi bi-person-gear me-1" />
                                Мій профіль
                            </Link>
                        )}
                    </div>
                </div>

                {chatError && (
                    <Alert
                        variant="danger"
                        dismissible
                        onClose={() => setChatError(null)}
                        className="py-2 mb-3 small"
                    >
                        {chatError}
                    </Alert>
                )}

                {!data.isActive && (
                    <Alert variant="warning" className="py-2 mb-3 small">
                        <i className="bi bi-exclamation-triangle me-2" />
                        Обліковий запис деактивовано. Цей профіль доступний для перегляду лише
                        адміністраторам та власнику акаунту.
                    </Alert>
                )}

                {/* Шапка профілю */}
                <Card className="border-0 shadow-sm mb-4">
                    <Card.Body className="p-3 p-sm-4">
                        <div className="d-flex flex-column flex-md-row align-items-start justify-content-between gap-3">
                            <div
                                className="d-flex align-items-start gap-3 flex-grow-1"
                                style={{ minWidth: 0 }}
                            >
                                <i
                                    className={`bi ${ROLE_ICON[data.role]} text-primary flex-shrink-0 lh-1`}
                                    style={{ fontSize: '3.25rem' }}
                                />
                                <div className="flex-grow-1" style={{ minWidth: 0 }}>
                                    <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                                        <h1 className="h4 fw-bold mb-0 text-break">{fullName}</h1>
                                        <Badge
                                            bg="primary-subtle"
                                            text="primary"
                                            className="fw-medium"
                                        >
                                            {roleLabel}
                                        </Badge>
                                        {!data.isActive && (
                                            <Badge bg="secondary">Деактивовано</Badge>
                                        )}
                                    </div>

                                    {subtitle && (
                                        <div className="text-muted mb-2 text-break">
                                            {subtitle}
                                        </div>
                                    )}

                                    <div className="d-flex flex-wrap align-items-center gap-y-1 small text-muted">
                                        {orgUnitBreadcrumb && (
                                            <span className="me-3">
                                                <i className="bi bi-building me-1" />
                                                {orgUnitBreadcrumb}
                                            </span>
                                        )}
                                        {isSuperAdmin && (
                                            <span className="me-3">
                                                <i className="bi bi-building me-1" />
                                                Усі підрозділи університету
                                            </span>
                                        )}
                                        <span>
                                            <i className="bi bi-envelope me-1" />
                                            <a
                                                href={`mailto:${data.email}`}
                                                className="text-decoration-none"
                                            >
                                                {data.email}
                                            </a>
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Підсумковий рейтинг керівника за відгуками */}
                            {data.supervisor && (
                                <div
                                    className="border rounded-3 px-3 py-2 bg-light text-md-end flex-shrink-0 w-100 w-md-auto"
                                    style={{ maxWidth: 230 }}
                                >
                                    <div className="small text-muted mb-1">
                                        Середня оцінка студентів
                                    </div>
                                    {data.supervisor.stats.overallReviewScore !== null ? (
                                        <>
                                            <div className="d-flex align-items-baseline justify-content-md-end gap-1">
                                                <i className="bi bi-star-fill text-warning fs-5" />
                                                <span className="fs-3 fw-bold lh-1">
                                                    {data.supervisor.stats.overallReviewScore.toFixed(
                                                        2,
                                                    )}
                                                </span>
                                                <span className="text-muted small">/ 5</span>
                                            </div>
                                            <div className="small text-muted mt-1">
                                                на основі{' '}
                                                {formatReviewsPhrase(
                                                    data.supervisor.stats.reviewsCount,
                                                )}
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            <div className="fs-4 fw-semibold text-muted lh-1">
                                                —
                                            </div>
                                            <div className="small text-muted mt-1">
                                                Відгуків ще немає
                                            </div>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>

                        {data.supervisor?.researchInterests && (
                            <div className="mt-3 pt-3 border-top">
                                <div className="small fw-semibold text-muted mb-1">
                                    <i className="bi bi-lightbulb text-warning me-1" />
                                    Наукові інтереси та напрями досліджень
                                </div>
                                <div className="text-body" style={{ whiteSpace: 'pre-line' }}>
                                    {data.supervisor.researchInterests}
                                </div>
                            </div>
                        )}
                    </Card.Body>
                </Card>

                {/* Блоки наукового керівника */}
                {data.supervisor && (
                    <>
                        {/* Ключові академічні показники */}
                        <Row className="g-3 mb-4">
                            <Col xs={6} lg={3}>
                                <Card className="border-0 shadow-sm h-100">
                                    <Card.Body className="p-3">
                                        <div className="d-flex align-items-center justify-content-between mb-2">
                                            <span className="small text-muted">Публікації</span>
                                            <i className="bi bi-journal-richtext text-primary fs-5" />
                                        </div>
                                        <div className="fs-3 fw-bold lh-1 mb-1">
                                            {data.supervisor.publicationsCount}
                                        </div>
                                        <div className="small text-muted">наукових праць</div>
                                    </Card.Body>
                                </Card>
                            </Col>

                            <Col xs={6} lg={3}>
                                <Card className="border-0 shadow-sm h-100">
                                    <Card.Body className="p-3">
                                        <div className="d-flex align-items-center justify-content-between mb-2">
                                            <span className="small text-muted">
                                                Захищені роботи
                                            </span>
                                            <i className="bi bi-mortarboard text-success fs-5" />
                                        </div>
                                        <div className="fs-3 fw-bold lh-1 mb-1">
                                            {data.supervisor.stats.totalSupervisedCount}
                                        </div>
                                        <div className="small text-muted">
                                            у системі:{' '}
                                            {data.supervisor.stats.historicalDefendedCount} · до:{' '}
                                            {data.supervisor.priorSupervisedCount}
                                            {data.supervisor.stats.activeThesesCount > 0 && (
                                                <>
                                                    {' '}
                                                    · у роботі:{' '}
                                                    {data.supervisor.stats.activeThesesCount}
                                                </>
                                            )}
                                        </div>
                                    </Card.Body>
                                </Card>
                            </Col>

                            <Col xs={6} lg={3}>
                                <Card className="border-0 shadow-sm h-100">
                                    <Card.Body className="p-3">
                                        <div className="d-flex align-items-center justify-content-between mb-2">
                                            <span className="small text-muted">
                                                Середній бал захистів
                                            </span>
                                            <i className="bi bi-award text-warning fs-5" />
                                        </div>
                                        <div className="fs-3 fw-bold lh-1 mb-1">
                                            {data.supervisor.stats.avgDefenseGrade !== null
                                                ? data.supervisor.stats.avgDefenseGrade.toFixed(1)
                                                : '—'}
                                        </div>
                                        <div className="small text-muted">
                                            {data.supervisor.stats.avgDefenseGrade !== null
                                                ? 'зі 100 балів'
                                                : 'немає даних про захисти'}
                                        </div>
                                    </Card.Body>
                                </Card>
                            </Col>

                            <Col xs={6} lg={3}>
                                <Card className="border-0 shadow-sm h-100">
                                    <Card.Body className="p-3">
                                        <div className="d-flex align-items-center justify-content-between mb-2">
                                            <span className="small text-muted">
                                                Своєчасність етапів
                                            </span>
                                            <i className="bi bi-clock-history text-info fs-5" />
                                        </div>
                                        <div className="fs-3 fw-bold lh-1 mb-1">
                                            {data.supervisor.stats.avgDeadlinesMetPercent !== null
                                                ? `${data.supervisor.stats.avgDeadlinesMetPercent.toFixed(1)}%`
                                                : '—'}
                                        </div>
                                        <div className="small text-muted">
                                            {data.supervisor.stats.avgDeadlinesMetPercent !== null
                                                ? 'дотримання дедлайнів'
                                                : 'немає даних по етапах'}
                                        </div>
                                    </Card.Body>
                                </Card>
                            </Col>
                        </Row>

                        {/* Пелюсткова діаграма характеристик (1–5) + деталізація */}
                        <Card className="border-0 shadow-sm mb-4">
                            <Card.Header className="bg-white py-3 px-3 px-sm-4 d-flex flex-wrap align-items-center justify-content-between gap-2">
                                <div>
                                    <h2 className="h5 fw-bold mb-1">
                                        Профіль характеристик керівника
                                    </h2>
                                    <div className="small text-muted">
                                        Агреговані анонімні оцінки студентів за шкалою від 1 до 5.
                                        Наведіть або натисніть на вершину діаграми чи критерій у
                                        списку для детального перегляду.
                                    </div>
                                </div>
                                <Badge bg="light" text="dark" className="border fw-medium">
                                    <i className="bi bi-pentagon me-1 text-primary" />
                                    Шкала 1–5 · {data.supervisor.reviewCriteriaStats.length}{' '}
                                    критеріїв
                                </Badge>
                            </Card.Header>
                            <Card.Body className="p-2 p-sm-4">
                                <Row className="g-4 align-items-center">
                                    <Col lg={7}>
                                        <SupervisorRadarChart
                                            criteria={data.supervisor.reviewCriteriaStats}
                                            activeCriterionId={activeCriterionId}
                                            onSelectCriterion={setActiveCriterionId}
                                            reviewsCount={data.supervisor.stats.reviewsCount}
                                        />
                                    </Col>

                                    <Col lg={5}>
                                        {data.supervisor.reviewCriteriaStats.length === 0 ? (
                                            <div className="text-muted small text-center py-4">
                                                Активні критерії оцінювання ще не налаштовано.
                                            </div>
                                        ) : (
                                            <div
                                                className="d-flex flex-column gap-2"
                                                onMouseLeave={() => {
                                                    if (!isCompactRadar) setActiveCriterionId(null);
                                                }}
                                            >
                                                {data.supervisor.reviewCriteriaStats.map(
                                                    (criterion, index) => {
                                                        const isActive =
                                                            activeCriterionId === criterion.id;
                                                        const percent =
                                                            criterion.averageScore !== null
                                                                ? Math.min(
                                                                      100,
                                                                      Math.max(
                                                                          0,
                                                                          (criterion.averageScore /
                                                                              5) *
                                                                              100,
                                                                      ),
                                                                  )
                                                                : 0;
                                                        const badgeBg = scoreVariant(
                                                            criterion.averageScore,
                                                        );

                                                        return (
                                                            <div
                                                                key={criterion.id}
                                                                className={`radar-criterion-item${isActive ? ' is-active' : ''}`}
                                                                onMouseEnter={() => {
                                                                    if (!isCompactRadar) {
                                                                        setActiveCriterionId(
                                                                            criterion.id,
                                                                        );
                                                                    }
                                                                }}
                                                                onClick={() =>
                                                                    setActiveCriterionId(
                                                                        isActive
                                                                            ? null
                                                                            : criterion.id,
                                                                    )
                                                                }
                                                                role="button"
                                                                tabIndex={0}
                                                                onKeyDown={(e) => {
                                                                    if (
                                                                        e.key === 'Enter' ||
                                                                        e.key === ' '
                                                                    ) {
                                                                        e.preventDefault();
                                                                        setActiveCriterionId(
                                                                            isActive
                                                                                ? null
                                                                                : criterion.id,
                                                                        );
                                                                    }
                                                                }}
                                                            >
                                                                <div className="d-flex align-items-start justify-content-between gap-2 mb-1">
                                                                    <div className="fw-semibold small lh-sm d-flex align-items-start gap-2">
                                                                        {isCompactRadar && (
                                                                            <Badge
                                                                                bg={
                                                                                    isActive
                                                                                        ? 'primary'
                                                                                        : 'light'
                                                                                }
                                                                                text={
                                                                                    isActive
                                                                                        ? undefined
                                                                                        : 'dark'
                                                                                }
                                                                                className="border flex-shrink-0"
                                                                            >
                                                                                #{index + 1}
                                                                            </Badge>
                                                                        )}
                                                                        <span>
                                                                            {criterion.name}
                                                                        </span>
                                                                    </div>
                                                                    <Badge
                                                                        bg={badgeBg}
                                                                        text={
                                                                            badgeBg === 'warning'
                                                                                ? 'dark'
                                                                                : undefined
                                                                        }
                                                                        className="flex-shrink-0"
                                                                    >
                                                                        {criterion.averageScore !==
                                                                        null
                                                                            ? `${criterion.averageScore.toFixed(2)} / 5`
                                                                            : '—'}
                                                                    </Badge>
                                                                </div>

                                                                <div className="radar-score-meter mb-1">
                                                                    <div
                                                                        className="radar-score-meter-fill"
                                                                        style={{
                                                                            width: `${percent}%`,
                                                                        }}
                                                                    />
                                                                </div>

                                                                <div className="d-flex align-items-start justify-content-between gap-2">
                                                                    {criterion.description ? (
                                                                        <div className="small text-muted lh-sm">
                                                                            {criterion.description}
                                                                        </div>
                                                                    ) : (
                                                                        <span />
                                                                    )}
                                                                    <span className="small text-muted flex-shrink-0">
                                                                        {criterion.ratingsCount > 0
                                                                            ? `Оцінок: ${criterion.ratingsCount}`
                                                                            : 'Без оцінок'}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                        );
                                                    },
                                                )}
                                            </div>
                                        )}
                                    </Col>
                                </Row>
                            </Card.Body>
                        </Card>

                        {/* Підрозділ та анонімні відгуки */}
                        <Row className="g-4">
                            <Col lg={5}>
                                <Card className="border-0 shadow-sm h-100">
                                    <Card.Header className="bg-white py-3 px-3 px-sm-4">
                                        <h2 className="h6 fw-bold mb-0">
                                            <i className="bi bi-diagram-3 me-2 text-primary" />
                                            Організаційна приналежність
                                        </h2>
                                    </Card.Header>
                                    <Card.Body className="p-3 px-sm-4">
                                        {data.orgUnitPath.length > 0 ? (
                                            <div className="d-flex flex-column">
                                                {data.orgUnitPath.map((unit, idx) => (
                                                    <div
                                                        key={unit.id}
                                                        className={`py-2${idx < data.orgUnitPath.length - 1 ? ' border-bottom' : ''}`}
                                                    >
                                                        <div className="small text-muted">
                                                            {ORG_UNIT_TYPE_LABELS[unit.unitType]}
                                                        </div>
                                                        <div className="fw-medium text-break">
                                                            {formatOrgUnitFull(unit)}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="small text-muted">
                                                Інформацію про підрозділ не вказано.
                                            </div>
                                        )}
                                    </Card.Body>
                                </Card>
                            </Col>

                            <Col lg={7}>
                                <Card className="border-0 shadow-sm h-100">
                                    <Card.Header className="bg-white py-3 px-3 px-sm-4 d-flex flex-wrap align-items-center justify-content-between gap-2">
                                        <h2 className="h6 fw-bold mb-0">
                                            <i className="bi bi-chat-square-quote me-2 text-primary" />
                                            Анонімні відгуки студентів
                                        </h2>
                                        <Badge bg="light" text="dark" className="border fw-normal">
                                            <i className="bi bi-shield-lock me-1 text-success" />
                                            Повна анонімність
                                        </Badge>
                                    </Card.Header>
                                    <Card.Body className="p-3 px-sm-4">
                                        {data.supervisor.recentComments.length === 0 ? (
                                            <div className="text-center text-muted py-4 small">
                                                <i className="bi bi-chat-dots fs-3 d-block mb-2 opacity-50" />
                                                {data.supervisor.stats.reviewsCount > 0
                                                    ? 'Студенти залишили оцінки за критеріями без текстових коментарів.'
                                                    : 'Анонімних відгуків про цього керівника ще немає.'}
                                            </div>
                                        ) : (
                                            <div className="d-flex flex-column gap-3">
                                                {data.supervisor.recentComments.map((item) => (
                                                    <div
                                                        key={item.id}
                                                        className="border rounded-3 p-3 bg-light bg-opacity-50"
                                                    >
                                                        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
                                                            <span className="small text-muted text-capitalize">
                                                                <i className="bi bi-calendar3 me-1" />
                                                                {formatMonthYear(
                                                                    item.submittedDate,
                                                                )}
                                                            </span>
                                                            {item.averageScore !== null && (
                                                                <Badge
                                                                    bg="primary-subtle"
                                                                    text="primary"
                                                                    className="fw-semibold"
                                                                >
                                                                    <i className="bi bi-star-fill text-warning me-1" />
                                                                    {item.averageScore.toFixed(1)} /
                                                                    5
                                                                </Badge>
                                                            )}
                                                        </div>
                                                        <div
                                                            className="small text-body"
                                                            style={{ whiteSpace: 'pre-line' }}
                                                        >
                                                            {item.comment}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </Card.Body>
                                </Card>
                            </Col>
                        </Row>
                    </>
                )}

                {/* Блоки студента */}
                {data.student && (
                    <div className="d-flex flex-column gap-4">
                        <Card className="border-0 shadow-sm">
                            <Card.Header className="bg-white py-3 px-3 px-sm-4">
                                <h2 className="h6 fw-bold mb-0">
                                    <i className="bi bi-mortarboard me-2 text-primary" />
                                    Навчання
                                </h2>
                            </Card.Header>
                            <Card.Body className="px-3 px-sm-4 py-2">
                                <DetailRow
                                    label="Освітній рівень"
                                    value={
                                        data.student.group
                                            ? formatDegreeLevel(
                                                  data.student.group.educationalProgram.degreeLevel,
                                              )
                                            : null
                                    }
                                />
                                <DetailRow
                                    label="Рік вступу"
                                    value={data.student.group?.enrollmentYear}
                                />
                                {data.student.studentNumber && (
                                    <DetailRow
                                        label="Номер студентського"
                                        value={data.student.studentNumber}
                                    />
                                )}
                                <DetailRow
                                    label="Спеціальність"
                                    value={
                                        data.student.group
                                            ? `${data.student.group.educationalProgram.specialty.code} ${data.student.group.educationalProgram.specialty.name}`
                                            : null
                                    }
                                />
                                <DetailRow
                                    label="Освітня програма"
                                    value={data.student.group?.educationalProgram.name}
                                />
                                <Row className="py-2">
                                    <Col sm={4} className="text-muted small">
                                        Група
                                    </Col>
                                    <Col sm={8} className="fw-medium">
                                        {data.student.group?.name ?? '—'}
                                    </Col>
                                </Row>
                            </Card.Body>
                        </Card>

                        {data.orgUnitPath.length > 0 && (
                            <Card className="border-0 shadow-sm">
                                <Card.Header className="bg-white py-3 px-3 px-sm-4">
                                    <h2 className="h6 fw-bold mb-0">
                                        <i className="bi bi-diagram-3 me-2 text-primary" />
                                        Організаційна приналежність
                                    </h2>
                                </Card.Header>
                                <Card.Body className="px-3 px-sm-4 py-2">
                                    {data.orgUnitPath.map((unit, idx) => (
                                        <Row
                                            key={unit.id}
                                            className={`py-2${idx < data.orgUnitPath.length - 1 ? ' border-bottom' : ''}`}
                                        >
                                            <Col sm={4} className="text-muted small">
                                                {ORG_UNIT_TYPE_LABELS[unit.unitType]}
                                            </Col>
                                            <Col sm={8} className="fw-medium text-break">
                                                {formatOrgUnitFull(unit)}
                                            </Col>
                                        </Row>
                                    ))}
                                </Card.Body>
                            </Card>
                        )}

                        {data.student.defendedTheses.length > 0 && (
                            <Card className="border-0 shadow-sm">
                                <Card.Header className="bg-white py-3 px-3 px-sm-4">
                                    <h2 className="h6 fw-bold mb-0">
                                        <i className="bi bi-award me-2 text-success" />
                                        Захищені кваліфікаційні роботи
                                    </h2>
                                </Card.Header>
                                <Card.Body className="p-3 px-sm-4 d-flex flex-column gap-3">
                                    {data.student.defendedTheses.map((thesis) => (
                                        <div
                                            key={thesis.id}
                                            className="border rounded-3 p-3 bg-light bg-opacity-50"
                                        >
                                            <div className="fw-semibold mb-1">
                                                {thesis.titleUk ||
                                                    'Кваліфікаційна робота (тему не вказано)'}
                                            </div>
                                            <div className="small text-muted d-flex flex-wrap gap-3">
                                                <span>
                                                    Керівник:{' '}
                                                    <Link
                                                        to={`/users/${thesis.supervisor.userId}`}
                                                        className="entity-link fw-medium"
                                                    >
                                                        {formatFullName(thesis.supervisor)}
                                                    </Link>
                                                </span>
                                                {thesis.defendedAt && (
                                                    <span className="text-capitalize">
                                                        <i className="bi bi-calendar-check me-1" />
                                                        {formatMonthYear(thesis.defendedAt)}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </Card.Body>
                            </Card>
                        )}
                    </div>
                )}

                {/* Блоки адміністратора */}
                {data.admin && (
                    <Card className="border-0 shadow-sm">
                        <Card.Header className="bg-white py-3 px-3 px-sm-4">
                            <h2 className="h6 fw-bold mb-0">
                                <i className="bi bi-diagram-3 me-2 text-primary" />
                                Адміністрування та підрозділ
                            </h2>
                        </Card.Header>
                        <Card.Body className="px-3 px-sm-4 py-2">
                            {data.admin.position && (
                                <DetailRow label="Посада" value={data.admin.position} />
                            )}
                            {data.admin.isSuperAdmin ? (
                                <Row className="py-2">
                                    <Col sm={4} className="text-muted small">
                                        Область відповідальності
                                    </Col>
                                    <Col sm={8} className="fw-medium">
                                        Увесь університет (головний адміністратор)
                                    </Col>
                                </Row>
                            ) : data.orgUnitPath.length > 0 ? (
                                data.orgUnitPath.map((unit, idx) => (
                                    <Row
                                        key={unit.id}
                                        className={`py-2${idx < data.orgUnitPath.length - 1 ? ' border-bottom' : ''}`}
                                    >
                                        <Col sm={4} className="text-muted small">
                                            {ORG_UNIT_TYPE_LABELS[unit.unitType]}
                                        </Col>
                                        <Col sm={8} className="fw-medium text-break">
                                            {formatOrgUnitFull(unit)}
                                        </Col>
                                    </Row>
                                ))
                            ) : (
                                <Row className="py-2">
                                    <Col sm={4} className="text-muted small">
                                        Підрозділ
                                    </Col>
                                    <Col sm={8} className="fw-medium">
                                        —
                                    </Col>
                                </Row>
                            )}
                        </Card.Body>
                    </Card>
                )}
            </div>
        </Container>
    );
}
