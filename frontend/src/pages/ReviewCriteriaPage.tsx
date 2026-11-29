import { useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import {
    activateReviewCriterion,
    createReviewCriterion,
    deactivateReviewCriterion,
    deleteReviewCriterion,
    fetchReviewCriteria,
    REVIEW_CRITERIA_KEY,
    updateReviewCriterion,
    type CriterionDirection,
    type ReviewCriterionItem,
} from '../api/reviewCriteria';
import { ApiError } from '../api/client';
import { useIsDesktop } from '../hooks/useMediaQuery';

interface CriterionFormModalProps {
    editing: ReviewCriterionItem | null;
    defaultSortOrder: number;
    onHide: () => void;
    onSaved: () => void;
}

function CriterionFormModal({
    editing,
    defaultSortOrder,
    onHide,
    onSaved,
}: CriterionFormModalProps) {
    const [name, setName] = useState(editing?.name ?? '');
    const [description, setDescription] = useState(editing?.description ?? '');
    const [direction, setDirection] = useState<CriterionDirection>(editing?.direction ?? 'max');
    const [sortOrder, setSortOrder] = useState(String(editing?.sortOrder ?? defaultSortOrder));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);

        const parsedOrder = Number(sortOrder);
        if (!Number.isInteger(parsedOrder) || parsedOrder < 0 || parsedOrder > 10000) {
            setError('Порядок сортування має бути цілим числом від 0 до 10000.');
            return;
        }

        setSaving(true);
        try {
            const payload = {
                name: name.trim(),
                description: description.trim() || null,
                direction,
                sortOrder: parsedOrder,
            };
            if (editing) {
                await updateReviewCriterion(editing.id, payload);
            } else {
                await createReviewCriterion(payload);
            }
            onSaved();
            onHide();
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося зберегти критерій. Перевірте введені дані.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>
                        {editing ? 'Редагувати критерій оцінювання' : 'Новий критерій оцінювання'}
                    </Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}

                    <Form.Group className="mb-3">
                        <Form.Label htmlFor="criterion-name">Назва критерію</Form.Label>
                        <Form.Control
                            id="criterion-name"
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            maxLength={200}
                            required
                            placeholder="Напр.: Підтримка підготовки до захисту"
                            disabled={saving}
                        />
                    </Form.Group>

                    <Form.Group className="mb-3">
                        <Form.Label htmlFor="criterion-description">
                            Пояснення для студентів{' '}
                            <span className="text-muted fw-normal">(необов’язково)</span>
                        </Form.Label>
                        <Form.Control
                            id="criterion-description"
                            as="textarea"
                            rows={3}
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            maxLength={1000}
                            placeholder="Коротко опишіть, що саме оцінює студент за шкалою 1–5…"
                            disabled={saving}
                        />
                    </Form.Group>

                    <div className="row g-3">
                        <div className="col-sm-7">
                            <Form.Group>
                                <Form.Label htmlFor="criterion-direction">
                                    Напрям у TOPSIS за замовчуванням
                                </Form.Label>
                                <Form.Select
                                    id="criterion-direction"
                                    value={direction}
                                    onChange={(e) =>
                                        setDirection(e.target.value as CriterionDirection)
                                    }
                                    disabled={saving}
                                >
                                    <option value="max">Чим вище, тим краще (max)</option>
                                    <option value="min">Чим нижче, тим краще (min)</option>
                                </Form.Select>
                            </Form.Group>
                        </div>
                        <div className="col-sm-5">
                            <Form.Group>
                                <Form.Label htmlFor="criterion-sort">Порядок</Form.Label>
                                <Form.Control
                                    id="criterion-sort"
                                    type="number"
                                    min={0}
                                    max={10000}
                                    value={sortOrder}
                                    onChange={(e) => setSortOrder(e.target.value)}
                                    required
                                    disabled={saving}
                                />
                            </Form.Group>
                        </div>
                    </div>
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

interface DeactivateModalProps {
    criterion: ReviewCriterionItem;
    onHide: () => void;
    onDone: () => void;
}

function DeactivateCriterionModal({ criterion, onHide, onDone }: DeactivateModalProps) {
    const [reason, setReason] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        setSaving(true);
        try {
            await deactivateReviewCriterion(criterion.id, reason.trim() || null);
            onDone();
            onHide();
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося деактивувати критерій.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>Деактивувати критерій</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}
                    <p className="small">
                        Критерій <strong>«{criterion.name}»</strong> буде прибрано з нових анкет
                        анонімного оцінювання та нових розрахунків TOPSIS. Уже зібрані історичні
                        оцінки ({criterion.scoresCount}) залишаться в базі без змін.
                    </p>
                    <Form.Group>
                        <Form.Label htmlFor="deactivate-reason">
                            Причина деактивації{' '}
                            <span className="text-muted fw-normal">(необов’язково)</span>
                        </Form.Label>
                        <Form.Control
                            id="deactivate-reason"
                            type="text"
                            maxLength={500}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="Напр.: Об’єднано з іншим критерієм"
                            disabled={saving}
                        />
                    </Form.Group>
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={onHide} disabled={saving}>
                        Скасувати
                    </Button>
                    <Button type="submit" variant="warning" disabled={saving}>
                        {saving ? <Spinner size="sm" /> : 'Деактивувати'}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}

export default function ReviewCriteriaPage() {
    const queryClient = useQueryClient();
    const isDesktop = useIsDesktop();
    const [includeInactive, setIncludeInactive] = useState(true);
    const [editing, setEditing] = useState<ReviewCriterionItem | null | undefined>(undefined);
    const [deactivating, setDeactivating] = useState<ReviewCriterionItem | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [actionSuccess, setActionSuccess] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<number | null>(null);

    const { data, isPending, isError, error } = useQuery({
        queryKey: [...REVIEW_CRITERIA_KEY, { includeInactive }],
        queryFn: () => fetchReviewCriteria(includeInactive),
    });

    const isSuperAdmin = Boolean(data?.actor.isSuperAdmin);
    const criteria = useMemo(() => data?.criteria ?? [], [data]);
    const nextSortOrder = useMemo(() => {
        if (criteria.length === 0) return 50;
        return Math.max(...criteria.map((c) => c.sortOrder)) + 10;
    }, [criteria]);

    const invalidate = () => {
        void queryClient.invalidateQueries({ queryKey: REVIEW_CRITERIA_KEY });
    };

    const handleActivate = async (item: ReviewCriterionItem) => {
        setActionError(null);
        setActionSuccess(null);
        setBusyId(item.id);
        try {
            await activateReviewCriterion(item.id);
            invalidate();
            setActionSuccess(`Критерій «${item.name}» знову активовано.`);
        } catch (err) {
            setActionError(
                err instanceof ApiError ? err.message : 'Не вдалося активувати критерій.',
            );
        } finally {
            setBusyId(null);
        }
    };

    const handleDelete = async (item: ReviewCriterionItem) => {
        setActionError(null);
        setActionSuccess(null);
        setBusyId(item.id);
        try {
            await deleteReviewCriterion(item.id);
            invalidate();
            setActionSuccess(`Критерій «${item.name}» видалено.`);
        } catch (err) {
            setActionError(
                err instanceof ApiError ? err.message : 'Не вдалося видалити критерій.',
            );
        } finally {
            setBusyId(null);
        }
    };

    return (
        <Container className="py-4">
            <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3 mb-4">
                <div>
                    <h1 className="h3 fw-bold mb-1">Критерії оцінювання наукових керівників</h1>
                    <p className="text-muted mb-0">
                        Загальноуніверситетський довідник критеріїв анонімного анкетування після
                        захисту (шкала 1–5) та багатокритеріального підбору TOPSIS.
                    </p>
                </div>
                {isSuperAdmin && (
                    <Button
                        variant="primary"
                        className="flex-shrink-0"
                        onClick={() => {
                            setActionError(null);
                            setActionSuccess(null);
                            setEditing(null);
                        }}
                    >
                        <i className="bi bi-plus-lg me-2" />
                        Додати критерій
                    </Button>
                )}
            </div>

            {!isPending && !isError && !isSuperAdmin && (
                <Alert variant="info" className="mb-3">
                    <i className="bi bi-info-circle me-2" />
                    Перегляд довідника доступний усім адміністраторам, а редагувати
                    загальноуніверситетський перелік критеріїв може лише головний адміністратор.
                </Alert>
            )}

            {actionError && (
                <Alert variant="danger" dismissible onClose={() => setActionError(null)}>
                    {actionError}
                </Alert>
            )}
            {actionSuccess && (
                <Alert variant="success" dismissible onClose={() => setActionSuccess(null)}>
                    {actionSuccess}
                </Alert>
            )}

            <Card className="border-0 shadow-sm">
                <Card.Header className="bg-white py-3 px-3 px-md-4 d-flex flex-wrap align-items-center justify-content-between gap-2">
                    <span className="fw-semibold">
                        Усього критеріїв у списку: {criteria.length}
                    </span>
                    <Form.Check
                        type="switch"
                        id="show-inactive-criteria"
                        label="Показувати деактивовані"
                        checked={includeInactive}
                        onChange={(e) => setIncludeInactive(e.target.checked)}
                        className="small mb-0"
                    />
                </Card.Header>
                <Card.Body className={isDesktop && criteria.length > 0 ? 'p-0' : ''}>
                    {isPending ? (
                        <div className="text-center py-5">
                            <Spinner />
                        </div>
                    ) : isError ? (
                        <Alert variant="danger" className="m-3">
                            {error instanceof Error
                                ? error.message
                                : 'Не вдалося завантажити критерії'}
                        </Alert>
                    ) : criteria.length === 0 ? (
                        <div className="text-center py-5 text-muted">
                            Критеріїв оцінювання не знайдено.
                        </div>
                    ) : isDesktop ? (
                        <Table hover responsive className="mb-0 align-middle">
                            <thead className="table-light">
                                <tr>
                                    <th className="ps-3 ps-md-4 py-2">Назва та пояснення</th>
                                    <th className="py-2" style={{ width: '130px' }}>
                                        Напрям
                                    </th>
                                    <th className="py-2" style={{ width: '95px' }}>
                                        Порядок
                                    </th>
                                    <th className="py-2" style={{ width: '110px' }}>
                                        Оцінок
                                    </th>
                                    <th
                                        className={`py-2 ${!isSuperAdmin ? 'pe-3 pe-md-4' : ''}`}
                                        style={{ width: '130px' }}
                                    >
                                        Статус
                                    </th>
                                    {isSuperAdmin && (
                                        <th
                                            style={{ width: '190px' }}
                                            className="text-end pe-3 pe-md-4 py-2"
                                        >
                                            Дії
                                        </th>
                                    )}
                                </tr>
                            </thead>
                            <tbody>
                                {criteria.map((item) => (
                                    <tr
                                        key={item.id}
                                        className={!item.isActive ? 'table-light text-muted' : ''}
                                    >
                                        <td className="ps-3 ps-md-4 py-3">
                                            <div className="fw-semibold">{item.name}</div>
                                            {item.description && (
                                                <div className="small text-muted">
                                                    {item.description}
                                                </div>
                                            )}
                                            {!item.isActive && item.deactivationReason && (
                                                <div className="small text-warning-emphasis mt-1">
                                                    Причина деактивації: {item.deactivationReason}
                                                </div>
                                            )}
                                        </td>
                                        <td className="py-3">
                                            <Badge
                                                bg={
                                                    item.direction === 'max'
                                                        ? 'primary-subtle'
                                                        : 'info-subtle'
                                                }
                                                text={item.direction === 'max' ? 'primary' : 'info'}
                                            >
                                                {item.direction === 'max' ? '↑ max' : '↓ min'}
                                            </Badge>
                                        </td>
                                        <td className="py-3">{item.sortOrder}</td>
                                        <td className="py-3">{item.scoresCount}</td>
                                        <td
                                            className={`py-3 ${!isSuperAdmin ? 'pe-3 pe-md-4' : ''}`}
                                        >
                                            <Badge bg={item.isActive ? 'success' : 'secondary'}>
                                                {item.isActive ? 'Активний' : 'Неактивний'}
                                            </Badge>
                                        </td>
                                        {isSuperAdmin && (
                                            <td className="text-end text-nowrap pe-3 pe-md-4 py-3">
                                                <div className="d-inline-flex gap-1">
                                                    <Button
                                                        size="sm"
                                                        variant="outline-primary"
                                                        disabled={busyId === item.id}
                                                        onClick={() => setEditing(item)}
                                                        title="Редагувати"
                                                    >
                                                        <i className="bi bi-pencil" />
                                                    </Button>
                                                    {item.isActive ? (
                                                        <Button
                                                            size="sm"
                                                            variant="outline-warning"
                                                            disabled={busyId === item.id}
                                                            onClick={() => setDeactivating(item)}
                                                            title="Деактивувати"
                                                        >
                                                            <i className="bi bi-pause-circle" />
                                                        </Button>
                                                    ) : (
                                                        <Button
                                                            size="sm"
                                                            variant="outline-success"
                                                            disabled={busyId === item.id}
                                                            onClick={() => handleActivate(item)}
                                                            title="Активувати"
                                                        >
                                                            <i className="bi bi-play-circle" />
                                                        </Button>
                                                    )}
                                                    <Button
                                                        size="sm"
                                                        variant="outline-danger"
                                                        disabled={
                                                            !item.canDelete || busyId === item.id
                                                        }
                                                        title={
                                                            item.canDelete
                                                                ? 'Видалити'
                                                                : 'Критерій уже має збережені оцінки — використовуйте деактивацію'
                                                        }
                                                        onClick={() => handleDelete(item)}
                                                    >
                                                        <i className="bi bi-trash" />
                                                    </Button>
                                                </div>
                                            </td>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </Table>
                    ) : (
                        <div className="d-flex flex-column gap-3">
                            {criteria.map((item) => (
                                <div key={item.id} className="border rounded-3 p-3">
                                    <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                        <div className="fw-bold">{item.name}</div>
                                        <Badge bg={item.isActive ? 'success' : 'secondary'}>
                                            {item.isActive ? 'Активний' : 'Неактивний'}
                                        </Badge>
                                    </div>
                                    {item.description && (
                                        <div className="small text-muted mb-2">
                                            {item.description}
                                        </div>
                                    )}
                                    <div className="small text-muted d-flex flex-wrap gap-3 mb-2">
                                        <span>Напрям: {item.direction}</span>
                                        <span>Порядок: {item.sortOrder}</span>
                                        <span>Оцінок: {item.scoresCount}</span>
                                    </div>
                                    {isSuperAdmin && (
                                        <div className="d-flex flex-wrap gap-2 pt-2 border-top">
                                            <Button
                                                size="sm"
                                                variant="outline-primary"
                                                onClick={() => setEditing(item)}
                                            >
                                                Редагувати
                                            </Button>
                                            {item.isActive ? (
                                                <Button
                                                    size="sm"
                                                    variant="outline-warning"
                                                    onClick={() => setDeactivating(item)}
                                                >
                                                    Деактивувати
                                                </Button>
                                            ) : (
                                                <Button
                                                    size="sm"
                                                    variant="outline-success"
                                                    onClick={() => handleActivate(item)}
                                                >
                                                    Активувати
                                                </Button>
                                            )}
                                            {item.canDelete && (
                                                <Button
                                                    size="sm"
                                                    variant="outline-danger"
                                                    onClick={() => handleDelete(item)}
                                                >
                                                    Видалити
                                                </Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </Card.Body>
            </Card>

            {editing !== undefined && (
                <CriterionFormModal
                    editing={editing}
                    defaultSortOrder={nextSortOrder}
                    onHide={() => setEditing(undefined)}
                    onSaved={() => {
                        invalidate();
                        setActionSuccess(
                            editing
                                ? 'Критерій оцінювання оновлено.'
                                : 'Новий критерій оцінювання додано.',
                        );
                    }}
                />
            )}

            {deactivating && (
                <DeactivateCriterionModal
                    criterion={deactivating}
                    onHide={() => setDeactivating(null)}
                    onDone={() => {
                        invalidate();
                        setActionSuccess(`Критерій «${deactivating.name}» деактивовано.`);
                    }}
                />
            )}
        </Container>
    );
}
