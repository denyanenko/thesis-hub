import { useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Row from 'react-bootstrap/Row';
import type { CampaignWorkspaceResponse } from '../../api/campaigns';
import SearchInput from '../SearchInput';
import {
    formatDateTimeShort,
    formatFullName,
    THESIS_STATUS_META,
} from './campaignLabels';

interface StudentCampaignViewsProps {
    workspace: CampaignWorkspaceResponse;
}

export default function StudentCampaignViews({ workspace }: StudentCampaignViewsProps) {
    const { uiMode, campaign, supervisors, myThesis } = workspace;
    const [searchQuery, setSearchQuery] = useState('');
    const [onlyAvailable, setOnlyAvailable] = useState(false);

    const filteredSupervisors = useMemo(() => {
        const needle = searchQuery.trim().toLocaleLowerCase('uk');
        return supervisors.filter((s) => {
            if (onlyAvailable && s.remainingSlots !== null && s.remainingSlots <= 0) {
                return false;
            }
            if (!needle) return true;
            const hay = [
                s.lastName,
                s.firstName,
                s.patronymic,
                s.academicDegree,
                s.academicTitle,
                s.position,
                s.department?.name,
                s.department?.shortName,
                s.note,
            ]
                .filter(Boolean)
                .join(' ')
                .toLocaleLowerCase('uk');
            return hay.includes(needle);
        });
    }, [supervisors, searchQuery, onlyAvailable]);

    if (uiMode === 'student_preparation') {
        return (
            <Card className="border-0 shadow-sm">
                <Card.Body className="p-4 text-center">
                    <i className="bi bi-hourglass-split fs-1 text-secondary mb-3 d-block" />
                    <h4 className="fw-bold mb-2">Кампанія готується до запуску</h4>
                    <p className="text-muted mb-0">
                        Адміністратор налаштовує списки керівників та графік. Щойно відкриється
                        етап вибору керівника, тут з’явиться каталог викладачів та інструмент
                        підбору.
                    </p>
                </Card.Body>
            </Card>
        );
    }

    if (uiMode === 'student_unassigned_locked') {
        return (
            <Alert variant="warning" className="shadow-sm border-0 p-4">
                <div className="d-flex align-items-start gap-3">
                    <i className="bi bi-exclamation-triangle-fill fs-3 text-warning" />
                    <div>
                        <h5 className="fw-bold mb-1">
                            Етап вибору керівника вже завершено
                        </h5>
                        <p className="mb-0">
                            За вами ще не закріплено наукового керівника в цій кампанії. Зверніться
                            до відповідального адміністратора вашої кафедри або очікуйте ручного
                            розподілу — щойно керівника буде призначено, тут автоматично відкриється
                            робочий простір вашої кваліфікаційної роботи.
                        </p>
                    </div>
                </div>
            </Alert>
        );
    }

    if (uiMode === 'student_selection') {
        return (
            <div className="d-flex flex-column gap-4">
                {campaign.description && (
                    <Alert variant="light" className="border shadow-sm mb-0">
                        <div className="fw-semibold small text-uppercase text-muted mb-1">
                            Інформація від підрозділу
                        </div>
                        <div style={{ whiteSpace: 'pre-line' }}>{campaign.description}</div>
                    </Alert>
                )}

                <Card className="border-primary-subtle bg-primary-subtle border shadow-sm">
                    <Card.Body className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3">
                        <div>
                            <div className="fw-bold text-primary-emphasis mb-1">
                                <i className="bi bi-sliders me-2" />
                                Етап вибору наукового керівника відкрито
                            </div>
                            <div className="small text-body-secondary">
                                Ознайомтеся з доступними науковими керівниками та вільними місцями.
                                Подання заявок (до {campaign.maxActiveRequests} одночасно) та
                                двофазовий інтелектуальний підбір (TOPSIS) будуть додані на
                                наступному етапі розробки.
                            </div>
                        </div>
                        {campaign.selectionEndsAt && (
                            <div className="text-md-end flex-shrink-0">
                                <div className="small text-muted">Дедлайн вибору</div>
                                <div className="fw-bold">
                                    {formatDateTimeShort(campaign.selectionEndsAt)}
                                </div>
                            </div>
                        )}
                    </Card.Body>
                </Card>

                <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2">
                    <h5 className="fw-bold mb-0">
                        Доступні наукові керівники ({filteredSupervisors.length})
                    </h5>
                    <div className="d-flex flex-column flex-sm-row align-items-sm-center gap-2">
                        <div style={{ minWidth: '240px' }}>
                            <SearchInput
                                size="sm"
                                value={searchQuery}
                                onCommit={setSearchQuery}
                                placeholder="ПІБ, кафедра, напрям…"
                            />
                        </div>
                        <Form.Check
                            type="switch"
                            id="only-available-sup"
                            label="Лише з вільними місцями"
                            checked={onlyAvailable}
                            onChange={(e) => setOnlyAvailable(e.target.checked)}
                            className="small mb-0 text-nowrap"
                        />
                    </div>
                </div>

                {filteredSupervisors.length === 0 ? (
                    <Card className="border-0 shadow-sm">
                        <Card.Body className="text-center py-5 text-muted">
                            <i className="bi bi-people fs-1 d-block mb-2" />
                            За заданими критеріями наукових керівників не знайдено.
                        </Card.Body>
                    </Card>
                ) : (
                    <Row className="g-3">
                        {filteredSupervisors.map((sup) => {
                            const isFull =
                                sup.remainingSlots !== null && sup.remainingSlots <= 0;
                            return (
                                <Col key={sup.userId} md={6} lg={4}>
                                    <Card className="h-100 border-0 shadow-sm">
                                        <Card.Body className="d-flex flex-column justify-content-between">
                                            <div>
                                                <div className="d-flex align-items-start justify-content-between gap-2 mb-2">
                                                    <h6 className="fw-bold mb-0">
                                                        {formatFullName(sup)}
                                                    </h6>
                                                    {sup.effectiveQuota === null ? (
                                                        <Badge bg="success-subtle" text="success">
                                                            Без ліміту
                                                        </Badge>
                                                    ) : isFull ? (
                                                        <Badge bg="secondary">Місць немає</Badge>
                                                    ) : (
                                                        <Badge bg="primary-subtle" text="primary">
                                                            Вільно {sup.remainingSlots} з{' '}
                                                            {sup.effectiveQuota}
                                                        </Badge>
                                                    )}
                                                </div>

                                                {(sup.academicDegree ||
                                                    sup.academicTitle ||
                                                    sup.position) && (
                                                    <div className="small text-muted mb-2">
                                                        {[
                                                            sup.position,
                                                            sup.academicDegree,
                                                            sup.academicTitle,
                                                        ]
                                                            .filter(Boolean)
                                                            .join(' · ')}
                                                    </div>
                                                )}

                                                {sup.department && (
                                                    <div className="small mb-2">
                                                        <i className="bi bi-building me-1 text-muted" />
                                                        {sup.department.shortName
                                                            ? `${sup.department.shortName} — `
                                                            : ''}
                                                        {sup.department.name}
                                                        {sup.isExternal && (
                                                            <Badge
                                                                bg="info-subtle"
                                                                text="info"
                                                                className="ms-1 fw-normal"
                                                            >
                                                                Зовнішній
                                                            </Badge>
                                                        )}
                                                    </div>
                                                )}

                                                {sup.note && (
                                                    <div className="small text-muted bg-light rounded-2 p-2 mb-2">
                                                        <i className="bi bi-bookmark-star me-1 text-primary" />
                                                        {sup.note}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="pt-2 mt-2 border-top d-flex align-items-center justify-content-between small text-muted">
                                                <span>
                                                    <i className="bi bi-envelope me-1" />
                                                    {sup.email}
                                                </span>
                                            </div>
                                        </Card.Body>
                                    </Card>
                                </Col>
                            );
                        })}
                    </Row>
                )}
            </div>
        );
    }

    // Режими, коли студент уже має закріплену роботу (work_in_progress / defense / completed)
    if (!myThesis) {
        return null;
    }

    const thesisStatusMeta = THESIS_STATUS_META[myThesis.status];

    return (
        <div className="d-flex flex-column gap-4">
            <Row className="g-4">
                <Col lg={8}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body className="p-4">
                            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                                <span className="text-uppercase small fw-semibold text-muted">
                                    Моя кваліфікаційна робота
                                </span>
                                <Badge bg={thesisStatusMeta.badgeBg}>
                                    {thesisStatusMeta.label}
                                </Badge>
                            </div>

                            <h4 className="fw-bold mb-2">
                                {myThesis.titleUk || 'Тему кваліфікаційної роботи ще не затверджено'}
                            </h4>
                            {myThesis.titleEn && (
                                <p className="text-muted fst-italic mb-3">{myThesis.titleEn}</p>
                            )}

                            <div className="small text-muted d-flex flex-wrap gap-3 mb-4">
                                <span>
                                    <i className="bi bi-calendar-check me-1" />
                                    Керівника закріплено:{' '}
                                    <strong>{formatDateTimeShort(myThesis.assignedAt)}</strong>
                                </span>
                                {myThesis.defendedAt && (
                                    <span>
                                        <i className="bi bi-award me-1 text-success" />
                                        Дата захисту:{' '}
                                        <strong>{formatDateTimeShort(myThesis.defendedAt)}</strong>
                                    </span>
                                )}
                            </div>

                            {uiMode === 'student_work_in_progress' && (
                                <Alert variant="info" className="mb-0 border-0">
                                    <div className="fw-semibold mb-1">
                                        <i className="bi bi-journal-code me-2" />
                                        Робочий простір виконання
                                    </div>
                                    <div className="small">
                                        Ваш науковий керівник уже закріплений. У наступних
                                        ітераціях тут з’являться узгодження теми, календарний план
                                        контрольних точок, завантаження чернеток і коментарі
                                        керівника.
                                    </div>
                                </Alert>
                            )}

                            {uiMode === 'student_defense' && (
                                <Alert variant="warning" className="mb-0 border-0">
                                    <div className="fw-semibold mb-1">
                                        <i className="bi bi-award me-2" />
                                        Підготовка до захисту
                                    </div>
                                    <div className="small">
                                        Кампанія перейшла до етапу подання та захисту
                                        {campaign.defenseStartsAt || campaign.defenseEndsAt
                                            ? ` (${formatDateTimeShort(campaign.defenseStartsAt)} — ${formatDateTimeShort(campaign.defenseEndsAt)})`
                                            : ''}
                                        . На етапі захисту тут відображатимуться фінальне подання
                                        документів, допуск та відгук керівника.
                                    </div>
                                </Alert>
                            )}

                            {uiMode === 'student_completed' && (
                                <Alert variant="success" className="mb-0 border-0">
                                    <div className="fw-semibold mb-1">
                                        <i className="bi bi-check-circle-fill me-2" />
                                        Підсумки кваліфікаційної роботи
                                    </div>
                                    <div className="small">
                                        Роботу зафіксовано в архіві кампанії. На етапі оцінювання
                                        тут відображатимуться підсумкові бали (100-бальна шкала /
                                        ECTS) та форма анонімного оцінювання наукового керівника
                                        для формування статистики підбору (TOPSIS) наступних
                                        потоків.
                                    </div>
                                </Alert>
                            )}
                        </Card.Body>
                    </Card>
                </Col>

                <Col lg={4}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body className="p-4">
                            <div className="text-uppercase small fw-semibold text-muted mb-3">
                                Науковий керівник
                            </div>
                            <h5 className="fw-bold mb-1">
                                {formatFullName(myThesis.supervisor)}
                            </h5>
                            {(myThesis.supervisor.position ||
                                myThesis.supervisor.academicDegree ||
                                myThesis.supervisor.academicTitle) && (
                                <div className="small text-muted mb-3">
                                    {[
                                        myThesis.supervisor.position,
                                        myThesis.supervisor.academicDegree,
                                        myThesis.supervisor.academicTitle,
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </div>
                            )}

                            <div className="d-flex flex-column gap-2 small">
                                {myThesis.supervisor.departmentName && (
                                    <div>
                                        <i className="bi bi-building me-2 text-muted" />
                                        {myThesis.supervisor.departmentShortName
                                            ? `${myThesis.supervisor.departmentShortName} — `
                                            : ''}
                                        {myThesis.supervisor.departmentName}
                                    </div>
                                )}
                                <div>
                                    <i className="bi bi-envelope me-2 text-muted" />
                                    <a href={`mailto:${myThesis.supervisor.email}`}>
                                        {myThesis.supervisor.email}
                                    </a>
                                </div>
                            </div>
                        </Card.Body>
                    </Card>
                </Col>
            </Row>
        </div>
    );
}
