import { useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Spinner from 'react-bootstrap/Spinner';
import {
    decideThesisTopic,
    updateThesisTopic,
    type CampaignWorkspaceResponse,
    type TopicApprovalStatus,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import { TOPIC_APPROVAL_STATUS_META } from './campaignLabels';

export interface TopicModalTarget {
    thesisId: number;
    studentFullName: string;
    groupName: string | null;
    titleUk: string | null;
    titleEn: string | null;
    proposedTitleUk: string | null;
    proposedTitleEn: string | null;
    topicApprovalStatus: TopicApprovalStatus;
    topicStudentComment: string | null;
    topicReviewComment: string | null;
}

interface ReviewTopicModalProps {
    campaignId: number;
    target: TopicModalTarget;
    onHide: () => void;
    onDecided: (next: CampaignWorkspaceResponse, decision: 'approve' | 'reject') => void;
}

export function ReviewTopicModal({
    campaignId,
    target,
    onHide,
    onDecided,
}: ReviewTopicModalProps) {
    const [comment, setComment] = useState('');
    const [submitting, setSubmitting] = useState<'approve' | 'reject' | null>(null);
    const [error, setError] = useState<string | null>(null);

    const statusMeta = TOPIC_APPROVAL_STATUS_META[target.topicApprovalStatus];

    const handleDecision = async (decision: 'approve' | 'reject') => {
        setError(null);
        const trimmed = comment.trim();
        if (decision === 'reject' && trimmed.length < 3) {
            setError(
                'Для повернення теми на доопрацювання вкажіть коментар із зауваженнями (щонайменше 3 символи).',
            );
            return;
        }

        setSubmitting(decision);
        try {
            const next = await decideThesisTopic(campaignId, target.thesisId, {
                decision,
                comment: trimmed || null,
            });
            onDecided(next, decision);
            onHide();
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося опрацювати рішення щодо теми.',
            );
        } finally {
            setSubmitting(null);
        }
    };

    return (
        <Modal
            show
            onHide={() => !submitting && onHide()}
            size="lg"
            centered
        >
            <Modal.Header closeButton={!submitting}>
                <Modal.Title className="fs-5">
                    <i className="bi bi-file-earmark-check me-2 text-primary" />
                    Розгляд поданої теми роботи
                </Modal.Title>
            </Modal.Header>

            <Modal.Body>
                {error && (
                    <Alert
                        variant="danger"
                        dismissible
                        onClose={() => setError(null)}
                        className="py-2 small"
                    >
                        {error}
                    </Alert>
                )}

                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 bg-light border rounded-3 p-3 mb-3">
                    <div>
                        <div className="fw-semibold">{target.studentFullName}</div>
                        <div className="small text-muted">
                            {target.groupName ?? 'Без групи'}
                        </div>
                    </div>
                    <Badge bg={statusMeta.badgeBg} text={statusMeta.badgeText}>
                        <i className={`bi ${statusMeta.icon} me-1`} />
                        {statusMeta.label}
                    </Badge>
                </div>

                {target.titleUk && (
                    <div className="border rounded-3 p-3 mb-3 bg-light bg-opacity-50 small">
                        <div className="fw-semibold text-muted mb-1">
                            Поточна затверджена тема:
                        </div>
                        <div className="mb-1">{target.titleUk}</div>
                        {target.titleEn && (
                            <div className="fst-italic text-muted">{target.titleEn}</div>
                        )}
                    </div>
                )}

                <div className="border border-warning rounded-3 p-3 mb-3 bg-warning bg-opacity-10">
                    <div className="small fw-semibold text-muted mb-1">
                        Запропонована тема (українською):
                    </div>
                    <div className="fw-semibold mb-2">
                        {target.proposedTitleUk ?? '—'}
                    </div>

                    <div className="small fw-semibold text-muted mb-1">
                        Переклад англійською (English title):
                    </div>
                    <div className="fst-italic">
                        {target.proposedTitleEn || (
                            <span className="text-muted">Не вказано</span>
                        )}
                    </div>

                    {target.topicStudentComment && (
                        <div
                            className="small mt-2 pt-2 border-top border-warning-subtle"
                            style={{ whiteSpace: 'pre-line' }}
                        >
                            <span className="text-muted fw-semibold">
                                Коментар студента:{' '}
                            </span>
                            {target.topicStudentComment}
                        </div>
                    )}
                </div>

                <Form.Group controlId="review-topic-comment">
                    <Form.Label className="fw-semibold">
                        Коментар (обов’язковий у разі відхилення)
                    </Form.Label>
                    <Form.Control
                        as="textarea"
                        rows={3}
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        maxLength={1000}
                        placeholder="Зауваження до формулювання чи англійського перекладу, або підтвердження узгодження…"
                        disabled={submitting !== null}
                    />
                </Form.Group>
            </Modal.Body>

            <Modal.Footer className="d-flex flex-wrap justify-content-between gap-2">
                <Button
                    variant="outline-secondary"
                    onClick={onHide}
                    disabled={submitting !== null}
                >
                    Скасувати
                </Button>
                <div className="d-flex flex-wrap gap-2">
                    <Button
                        variant="outline-danger"
                        disabled={submitting !== null}
                        onClick={() => void handleDecision('reject')}
                    >
                        {submitting === 'reject' ? (
                            <>
                                <Spinner size="sm" className="me-2" />
                                Повернення…
                            </>
                        ) : (
                            <>
                                <i className="bi bi-arrow-return-left me-1" />
                                Повернути на доопрацювання
                            </>
                        )}
                    </Button>
                    <Button
                        variant="success"
                        disabled={submitting !== null}
                        onClick={() => void handleDecision('approve')}
                    >
                        {submitting === 'approve' ? (
                            <>
                                <Spinner size="sm" className="me-2" />
                                Затвердження…
                            </>
                        ) : (
                            <>
                                <i className="bi bi-check2-circle me-1" />
                                Затвердити тему
                            </>
                        )}
                    </Button>
                </div>
            </Modal.Footer>
        </Modal>
    );
}

interface EditThesisTopicModalProps {
    campaignId: number;
    requireEnglishTitle: boolean;
    target: TopicModalTarget;
    onHide: () => void;
    onSaved: (next: CampaignWorkspaceResponse) => void;
}

export function EditThesisTopicModal({
    campaignId,
    requireEnglishTitle,
    target,
    onHide,
    onSaved,
}: EditThesisTopicModalProps) {
    const [titleUk, setTitleUk] = useState(
        target.titleUk ?? target.proposedTitleUk ?? '',
    );
    const [titleEn, setTitleEn] = useState(
        target.titleEn ?? target.proposedTitleEn ?? '',
    );
    const [comment, setComment] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        const trimmedUk = titleUk.trim();
        const trimmedEn = titleEn.trim();
        if (trimmedUk.length < 5) {
            setError('Вкажіть повну назву теми українською мовою (щонайменше 5 символів).');
            return;
        }
        if (requireEnglishTitle && trimmedEn.length < 5) {
            setError(
                'У цій кампанії обов’язково вказати переклад теми англійською мовою (щонайменше 5 символів).',
            );
            return;
        }

        setSaving(true);
        try {
            const next = await updateThesisTopic(campaignId, target.thesisId, {
                titleUk: trimmedUk,
                titleEn: trimmedEn || null,
                comment: comment.trim() || null,
            });
            onSaved(next);
            onHide();
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося оновити тему роботи.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={() => !saving && onHide()} size="lg" centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton={!saving}>
                    <Modal.Title className="fs-5">
                        <i className="bi bi-pencil-square me-2 text-primary" />
                        Редагування та затвердження теми
                    </Modal.Title>
                </Modal.Header>

                <Modal.Body>
                    {error && (
                        <Alert
                            variant="danger"
                            dismissible
                            onClose={() => setError(null)}
                            className="py-2 small"
                        >
                            {error}
                        </Alert>
                    )}

                    <div className="bg-light border rounded-3 p-3 mb-3">
                        <div className="fw-semibold">{target.studentFullName}</div>
                        <div className="small text-muted">
                            {target.groupName ?? 'Без групи'}
                        </div>
                    </div>

                    <Alert variant="info" className="py-2 small">
                        Після збереження тема автоматично отримає статус «Затверджено», а
                        студент отримає сповіщення про оновлення.
                    </Alert>

                    <Form.Group className="mb-3" controlId="edit-topic-title-uk">
                        <Form.Label className="fw-semibold">
                            Тема українською мовою <span className="text-danger">*</span>
                        </Form.Label>
                        <Form.Control
                            as="textarea"
                            rows={3}
                            value={titleUk}
                            onChange={(e) => setTitleUk(e.target.value)}
                            maxLength={500}
                            required
                        />
                    </Form.Group>

                    <Form.Group className="mb-3" controlId="edit-topic-title-en">
                        <Form.Label className="fw-semibold">
                            Переклад англійською (English title){' '}
                            {requireEnglishTitle ? (
                                <span className="text-danger">*</span>
                            ) : (
                                <span className="text-muted fw-normal">
                                    (необов’язково)
                                </span>
                            )}
                        </Form.Label>
                        <Form.Control
                            as="textarea"
                            rows={3}
                            value={titleEn}
                            onChange={(e) => setTitleEn(e.target.value)}
                            maxLength={500}
                            required={requireEnglishTitle}
                        />
                    </Form.Group>

                    <Form.Group controlId="edit-topic-comment">
                        <Form.Label className="fw-semibold">
                            Примітка до оновлення (необов’язково)
                        </Form.Label>
                        <Form.Control
                            type="text"
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            maxLength={1000}
                            placeholder="Напр.: Уточнено англійський переклад відповідно до методичних вимог"
                        />
                    </Form.Group>
                </Modal.Body>

                <Modal.Footer>
                    <Button
                        variant="outline-secondary"
                        onClick={onHide}
                        disabled={saving}
                    >
                        Скасувати
                    </Button>
                    <Button type="submit" variant="primary" disabled={saving}>
                        {saving ? (
                            <>
                                <Spinner size="sm" className="me-2" />
                                Збереження…
                            </>
                        ) : (
                            <>
                                <i className="bi bi-check2 me-1" />
                                Зберегти та затвердити
                            </>
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}
