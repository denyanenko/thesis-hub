import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import ProgressBar from 'react-bootstrap/ProgressBar';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import {
    CAMPAIGNS_CATALOG_KEY,
    CAMPAIGNS_KEY,
    fetchCampaignCatalog,
    fetchCampaigns,
    type CampaignListItem,
    type CampaignStatus,
} from '../api/campaigns';
import type { DegreeLevel } from '../api/educationalPrograms';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/useAuth';
import SearchInput from '../components/SearchInput';
import CreateCampaignModal from '../components/campaigns/CreateCampaignModal';
import {
    CAMPAIGN_STATUS_META,
    CAMPAIGN_STATUS_STEPS,
    DEGREE_LEVEL_LABELS,
    formatDateTimeShort,
    formatFullName,
    getDefenseGradeScale,
    THESIS_STATUS_META,
} from '../components/campaigns/campaignLabels';
import { useIsDesktop } from '../hooks/useMediaQuery';
import { useProgressiveList } from '../hooks/useProgressiveList';

export default function CampaignsPage() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const isDesktop = useIsDesktop();
    const isAdmin = user?.role === 'admin';

    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<CampaignStatus | ''>('');
    const [degreeFilter, setDegreeFilter] = useState<DegreeLevel | ''>('');
    const [yearFilter, setYearFilter] = useState('');
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [createdNotice, setCreatedNotice] = useState<string | null>(null);

    const queryParams = useMemo(
        () => ({
            status: statusFilter || undefined,
            degreeLevel: degreeFilter || undefined,
            academicYear: yearFilter || undefined,
            q: searchQuery.trim() || undefined,
        }),
        [statusFilter, degreeFilter, yearFilter, searchQuery],
    );

    const { data, isLoading, isFetching, error } = useQuery({
        queryKey: [...CAMPAIGNS_KEY, queryParams],
        queryFn: () => fetchCampaigns(queryParams),
    });

    const { data: catalog, isLoading: catalogLoading } = useQuery({
        queryKey: CAMPAIGNS_CATALOG_KEY,
        queryFn: fetchCampaignCatalog,
        enabled: isAdmin && showCreateModal,
    });

    const items = useMemo(() => data?.items ?? [], [data?.items]);
    const academicYears = data?.academicYears ?? [];
    const pendingSurveyCampaigns = useMemo(
        () =>
            user?.role === 'student'
                ? items.filter(
                      (c) =>
                          c.myThesis?.status === 'defended' &&
                          c.myThesis.defenseGrade !== null &&
                          c.myThesis.defenseGrade !== undefined &&
                          !c.myThesis.hasSubmittedReview,
                  )
                : [],
        [items, user?.role],
    );

    const {
        visibleItems,
        hasMore,
        remainingCount,
        nextBatchSize,
        loadMore,
        sentinelRef,
    } = useProgressiveList(items);

    const handleCreated = async (created: CampaignListItem[]) => {
        await queryClient.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
        setShowCreateModal(false);
        if (created.length === 1) {
            navigate(`/campaigns/${created[0].id}`);
        } else if (created.length > 1) {
            setCreatedNotice(
                `Успішно створено ${created.length} кампаній для обраних кафедр.`,
            );
        }
    };

    const hasActiveFilters = Boolean(
        searchQuery || statusFilter || degreeFilter || yearFilter,
    );

    const pageSubtitle = isAdmin
        ? 'Створення та супровід кампаній кваліфікаційних робіт, керування етапами, групами та квотами керівників.'
        : user?.role === 'supervisor'
          ? 'Кампанії, у яких ви берете участь як науковий керівник, ваші квоти та закріплені студенти.'
          : 'Доступні вам кампанії кваліфікаційних робіт: вибір наукового керівника, виконання та захист.';

    return (
        <Container className="py-4">
            {/* Заголовок сторінки */}
            <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3 mb-4">
                <div>
                    <h1 className="h3 fw-bold mb-1">
                        <i className="bi bi-kanban me-2 text-primary" />
                        Кампанії кваліфікаційних робіт
                    </h1>
                    <p className="text-muted mb-0">{pageSubtitle}</p>
                </div>

                {isAdmin && (
                    <Button
                        variant="primary"
                        onClick={() => {
                            setCreatedNotice(null);
                            setShowCreateModal(true);
                        }}
                    >
                        <i className="bi bi-plus-lg me-2" />
                        Створити кампанію
                    </Button>
                )}
            </div>

            {createdNotice && (
                <Alert
                    variant="success"
                    dismissible
                    onClose={() => setCreatedNotice(null)}
                    className="mb-4"
                >
                    <i className="bi bi-check-circle-fill me-2" />
                    {createdNotice}
                </Alert>
            )}

            {pendingSurveyCampaigns.length > 0 && (
                <Alert
                    variant="warning"
                    className="border-0 shadow-sm mb-4 d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3"
                >
                    <div className="d-flex align-items-start gap-2">
                        <i className="bi bi-star-fill fs-5 text-warning-emphasis flex-shrink-0 mt-1" />
                        <div>
                            <div className="fw-semibold">
                                Відкрито анонімне опитування про наукового керівника
                            </div>
                            <div className="small">
                                Оцінку захисту вже виставлено! Поділіться анонімним
                                відгуком про співпрацю з керівником — це допоможе
                                майбутнім студентам.
                            </div>
                        </div>
                    </div>
                    <div className="d-flex flex-wrap gap-2 flex-shrink-0">
                        {pendingSurveyCampaigns.map((c) => (
                            <Link
                                key={c.id}
                                to={`/campaigns/${c.id}#supervisor-survey`}
                                className="btn btn-sm btn-warning fw-semibold"
                            >
                                <i className="bi bi-pencil-square me-1" />
                                {pendingSurveyCampaigns.length === 1
                                    ? 'Пройти опитування'
                                    : `Опитування: ${c.name}`}
                            </Link>
                        ))}
                    </div>
                </Alert>
            )}

            {/* Панель фільтрів */}
            <Card className="border-0 shadow-sm mb-4">
                <Card.Body>
                    <Row className="g-2 align-items-center">
                        <Col lg={4} md={6}>
                            <SearchInput
                                value={searchQuery}
                                onCommit={setSearchQuery}
                                isLoading={isFetching}
                                placeholder="Пошук за назвою або підрозділом…"
                                ariaLabel="Пошук кампаній"
                            />
                        </Col>
                        <Col lg={3} md={6}>
                            <Form.Select
                                value={statusFilter}
                                onChange={(e) =>
                                    setStatusFilter(
                                        e.target.value as CampaignStatus | '',
                                    )
                                }
                                aria-label="Фільтр за етапом"
                            >
                                <option value="">Усі етапи</option>
                                {CAMPAIGN_STATUS_STEPS.map((st) => (
                                    <option key={st} value={st}>
                                        {CAMPAIGN_STATUS_META[st].label}
                                    </option>
                                ))}
                            </Form.Select>
                        </Col>
                        <Col lg={2} sm={6}>
                            <Form.Select
                                value={degreeFilter}
                                onChange={(e) =>
                                    setDegreeFilter(
                                        e.target.value as DegreeLevel | '',
                                    )
                                }
                                aria-label="Фільтр за рівнем освіти"
                            >
                                <option value="">Усі рівні</option>
                                <option value="bachelor">Бакалавр</option>
                                <option value="master">Магістр</option>
                                <option value="phd">PhD</option>
                            </Form.Select>
                        </Col>
                        <Col lg={2} sm={6}>
                            <Form.Select
                                value={yearFilter}
                                onChange={(e) => setYearFilter(e.target.value)}
                                aria-label="Фільтр за навчальним роком"
                            >
                                <option value="">Усі роки</option>
                                {academicYears.map((yr) => (
                                    <option key={yr} value={yr}>
                                        {yr}
                                    </option>
                                ))}
                            </Form.Select>
                        </Col>
                        <Col lg={1} className="d-grid">
                            {hasActiveFilters && (
                                <Button
                                    variant="outline-secondary"
                                    onClick={() => {
                                        setSearchQuery('');
                                        setStatusFilter('');
                                        setDegreeFilter('');
                                        setYearFilter('');
                                    }}
                                    title="Скинути фільтри"
                                >
                                    <i className="bi bi-x-lg" />
                                </Button>
                            )}
                        </Col>
                    </Row>
                </Card.Body>
            </Card>

            {/* Контент */}
            {error ? (
                <Alert variant="danger">
                    {error instanceof ApiError
                        ? error.message
                        : 'Не вдалося завантажити список кампаній.'}
                </Alert>
            ) : isLoading ? (
                <div className="text-center py-5">
                    <Spinner animation="border" variant="primary" />
                    <div className="text-muted mt-2">Завантаження кампаній…</div>
                </div>
            ) : items.length === 0 ? (
                <Card className="border-0 shadow-sm text-center py-5">
                    <Card.Body>
                        <i className="bi bi-kanban fs-1 text-muted mb-3 d-block" />
                        <h5 className="fw-semibold">Кампаній не знайдено</h5>
                        <p className="text-muted mb-3">
                            {hasActiveFilters
                                ? 'Спробуйте змінити або скинути параметри фільтрації.'
                                : isAdmin
                                  ? 'Створіть першу кампанію кваліфікаційних робіт для кафедри або факультету.'
                                  : 'Наразі для вас немає активних або архівних кампаній.'}
                        </p>
                        {isAdmin && !hasActiveFilters && (
                            <Button
                                variant="primary"
                                onClick={() => setShowCreateModal(true)}
                            >
                                <i className="bi bi-plus-lg me-2" />
                                Створити кампанію
                            </Button>
                        )}
                    </Card.Body>
                </Card>
            ) : isAdmin && isDesktop ? (
                /* Десктопна таблиця для адміністратора */
                <Card className="border-0 shadow-sm">
                    <div className="table-responsive">
                        <Table hover className="align-middle mb-0">
                            <thead className="table-light">
                                <tr>
                                    <th>Кампанія</th>
                                    <th>Підрозділ</th>
                                    <th>Рівень / Рік</th>
                                    <th>Етап</th>
                                    <th>Прогрес розподілу</th>
                                    <th>Керівники</th>
                                    <th className="text-end">Дії</th>
                                </tr>
                            </thead>
                            <tbody>
                                {visibleItems.map((c) => {
                                    const meta = CAMPAIGN_STATUS_META[c.status];
                                    const pct =
                                        c.stats.eligibleStudentsCount > 0
                                            ? Math.round(
                                                  (c.stats.assignedStudentsCount /
                                                      c.stats.eligibleStudentsCount) *
                                                      100,
                                              )
                                            : 0;
                                    return (
                                        <tr key={c.id}>
                                            <td>
                                                <Link
                                                    to={`/campaigns/${c.id}`}
                                                    className="fw-semibold text-decoration-none"
                                                >
                                                    {c.name}
                                                </Link>
                                                <div className="small text-muted">
                                                    Груп: {c.stats.groupsCount} ·
                                                    Студентів:{' '}
                                                    {c.stats.eligibleStudentsCount}
                                                </div>
                                            </td>
                                            <td>
                                                <div className="small fw-semibold">
                                                    {c.orgUnit.shortName ??
                                                        c.orgUnit.name}
                                                </div>
                                                {c.orgUnit.parentShortName && (
                                                    <div className="small text-muted">
                                                        {c.orgUnit.parentShortName}
                                                    </div>
                                                )}
                                            </td>
                                            <td>
                                                <div className="small fw-semibold">
                                                    {
                                                        DEGREE_LEVEL_LABELS[
                                                            c.degreeLevel
                                                        ]
                                                    }
                                                </div>
                                                <div className="small text-muted">
                                                    {c.academicYear}
                                                </div>
                                            </td>
                                            <td>
                                                <Badge bg={meta.badgeBg}>
                                                    <i
                                                        className={`bi ${meta.icon} me-1`}
                                                    />
                                                    {meta.shortLabel}
                                                </Badge>
                                            </td>
                                            <td style={{ minWidth: '160px' }}>
                                                <div className="small d-flex justify-content-between mb-1">
                                                    <span>
                                                        {
                                                            c.stats
                                                                .assignedStudentsCount
                                                        }{' '}
                                                        /{' '}
                                                        {
                                                            c.stats
                                                                .eligibleStudentsCount
                                                        }
                                                    </span>
                                                    <span className="text-muted">
                                                        {pct}%
                                                    </span>
                                                </div>
                                                <ProgressBar
                                                    now={pct}
                                                    variant={
                                                        pct === 100
                                                            ? 'success'
                                                            : 'primary'
                                                    }
                                                    style={{ height: '6px' }}
                                                />
                                            </td>
                                            <td className="small">
                                                <div>
                                                    <strong>
                                                        {
                                                            c.stats
                                                                .participatingSupervisorsCount
                                                        }
                                                    </strong>{' '}
                                                    у пулі
                                                </div>
                                                <div className="text-muted">
                                                    {c.stats.totalSupervisorQuota !==
                                                    null
                                                        ? `Квота: ${c.stats.totalSupervisorQuota}`
                                                        : 'Без ліміту'}
                                                </div>
                                            </td>
                                            <td className="text-end">
                                                <Link
                                                    to={`/campaigns/${c.id}`}
                                                    className="btn btn-sm btn-outline-primary"
                                                >
                                                    Відкрити
                                                </Link>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </Table>
                    </div>
                </Card>
            ) : (
                /* Картки для студентів, керівників та мобільного вигляду адміна */
                <Row className="g-3">
                    {visibleItems.map((c) => {
                        const meta = CAMPAIGN_STATUS_META[c.status];
                        const myGrade = c.myThesis?.defenseGrade;
                        const hasGrade =
                            myGrade !== null && myGrade !== undefined;
                        const gradeScale = hasGrade
                            ? getDefenseGradeScale(myGrade)
                            : null;
                        const needsSurvey =
                            user?.role === 'student' &&
                            c.myThesis?.status === 'defended' &&
                            hasGrade &&
                            !c.myThesis.hasSubmittedReview;

                        return (
                            <Col key={c.id} md={6} lg={4}>
                                <Card className="h-100 border-0 shadow-sm">
                                    <Card.Body className="d-flex flex-column">
                                        <div className="d-flex align-items-start justify-content-between gap-2 mb-2">
                                            <Badge bg={meta.badgeBg}>
                                                <i
                                                    className={`bi ${meta.icon} me-1`}
                                                />
                                                {meta.shortLabel}
                                            </Badge>
                                            <span className="small text-muted">
                                                {c.academicYear}
                                            </span>
                                        </div>

                                        <Card.Title className="h6 fw-bold mb-1">
                                            <Link
                                                to={
                                                    needsSurvey
                                                        ? `/campaigns/${c.id}#supervisor-survey`
                                                        : `/campaigns/${c.id}`
                                                }
                                                className="text-decoration-none text-dark stretched-link"
                                            >
                                                {c.name}
                                            </Link>
                                        </Card.Title>

                                        <div className="small text-muted mb-3">
                                            {c.orgUnit.shortName ?? c.orgUnit.name} ·{' '}
                                            {DEGREE_LEVEL_LABELS[c.degreeLevel]}
                                        </div>

                                        {/* Персоналізований контекст за роллю */}
                                        {user?.role === 'student' && (
                                            <div className="bg-light rounded-2 p-2 px-3 small mb-3">
                                                {c.myThesis ? (
                                                    <>
                                                        <div className="d-flex justify-content-between align-items-center mb-1 gap-2">
                                                            <span className="text-muted">
                                                                Ваш керівник:
                                                            </span>
                                                            <Badge
                                                                bg={
                                                                    THESIS_STATUS_META[
                                                                        c.myThesis
                                                                            .status
                                                                    ].badgeBg
                                                                }
                                                            >
                                                                {
                                                                    THESIS_STATUS_META[
                                                                        c.myThesis
                                                                            .status
                                                                    ].label
                                                                }
                                                            </Badge>
                                                        </div>
                                                        <div className="fw-semibold">
                                                            {formatFullName(
                                                                c.myThesis
                                                                    .supervisor,
                                                            )}
                                                        </div>
                                                        {hasGrade && gradeScale && (
                                                            <div className="d-flex flex-wrap align-items-center gap-2 mt-2 pt-2 border-top">
                                                                <span className="text-muted">
                                                                    Оцінка захисту:
                                                                </span>
                                                                <Badge
                                                                    bg={
                                                                        gradeScale.badgeBg
                                                                    }
                                                                >
                                                                    {myGrade} / 100 ·{' '}
                                                                    {gradeScale.ects}
                                                                </Badge>
                                                                {needsSurvey && (
                                                                    <Badge
                                                                        bg="warning"
                                                                        text="dark"
                                                                    >
                                                                        <i className="bi bi-star-fill me-1" />
                                                                        Опитування відкрито
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                        )}
                                                    </>
                                                ) : (
                                                    <div className="text-muted">
                                                        {c.status ===
                                                        'supervisor_selection'
                                                            ? 'Вибір керівника відкрито — перегляньте доступних викладачів.'
                                                            : 'Керівника ще не призначено.'}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {user?.role === 'supervisor' &&
                                            c.mySupervisor && (
                                                <div className="bg-light rounded-2 p-2 px-3 small mb-3">
                                                    <div className="d-flex justify-content-between">
                                                        <span className="text-muted">
                                                            Ваше навантаження:
                                                        </span>
                                                        <strong>
                                                            {
                                                                c.mySupervisor
                                                                    .assignedCount
                                                            }
                                                            {c.mySupervisor
                                                                .effectiveQuota !==
                                                            null
                                                                ? ` / ${c.mySupervisor.effectiveQuota}`
                                                                : ' (без ліміту)'}
                                                        </strong>
                                                    </div>
                                                </div>
                                            )}

                                        {isAdmin && (
                                            <div className="bg-light rounded-2 p-2 px-3 small mb-3">
                                                Груп: <strong>{c.stats.groupsCount}</strong> ·
                                                Розподілено:{' '}
                                                <strong>
                                                    {c.stats.assignedStudentsCount}/
                                                    {c.stats.eligibleStudentsCount}
                                                </strong>{' '}
                                                · Керівників:{' '}
                                                <strong>
                                                    {
                                                        c.stats
                                                            .participatingSupervisorsCount
                                                    }
                                                </strong>
                                            </div>
                                        )}

                                        <div className="mt-auto d-flex align-items-center justify-content-between small text-muted pt-2 border-top">
                                            <span>
                                                {c.selectionEndsAt
                                                    ? `Вибір до ${formatDateTimeShort(c.selectionEndsAt)}`
                                                    : c.defenseStartsAt
                                                      ? `Захист з ${formatDateTimeShort(c.defenseStartsAt)}`
                                                      : 'Графік не задано'}
                                            </span>
                                            <span className="text-primary fw-semibold">
                                                {needsSurvey
                                                    ? 'Пройти опитування'
                                                    : 'Відкрити'}{' '}
                                                <i className="bi bi-arrow-right" />
                                            </span>
                                        </div>
                                    </Card.Body>
                                </Card>
                            </Col>
                        );
                    })}
                </Row>
            )}

            {hasMore && (
                <div ref={sentinelRef} className="text-center pt-3">
                    <Button
                        size="sm"
                        variant="outline-secondary"
                        onClick={loadMore}
                    >
                        Показати ще {nextBatchSize} (залишилось {remainingCount})
                    </Button>
                </div>
            )}

            {isAdmin && (
                <CreateCampaignModal
                    show={showCreateModal}
                    catalog={catalog}
                    catalogLoading={catalogLoading}
                    onHide={() => setShowCreateModal(false)}
                    onCreated={(created) => void handleCreated(created)}
                />
            )}
        </Container>
    );
}
