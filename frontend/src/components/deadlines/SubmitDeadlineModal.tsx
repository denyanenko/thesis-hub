import { useState, type FormEvent } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Spinner from 'react-bootstrap/Spinner';
import {
    submitDeadline,
    type CalendarEventItem,
} from '../../api/deadlines';
import { ApiError } from '../../api/client';
import { formatDeadlineRange } from './deadlineMeta';

interface SubmitDeadlineModalProps {
    event: CalendarEventItem;
    onHide: () => void;
    onSubmitted: () => void;
}

export default function SubmitDeadlineModal({
    event,
    onHide,
    onSubmitted,
}: SubmitDeadlineModalProps) {
    const [comment, setComment] = useState(
        event.mySubmission?.studentComment ?? '',
    );
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (!event.deadlineId) return;
        setError(null);
        setSaving(true);
        try {
            await submitDeadline(event.deadlineId, {
                comment: comment.trim() || null,
            });
            onSubmitted();
            onHide();
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося подати виконання дедлайну.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={() => !saving && onHide()} centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton={!saving}>
                    <Modal.Title className="fs-5">
                        <i className="bi bi-check2-circle me-2 text-primary" />
                        Позначити дедлайн виконаним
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

                    <div className="bg-light border rounded-3 p-3 mb-3 small">
                        <div className="fw-semibold fs-6 mb-1">{event.title}</div>
                        <div className="text-muted">
                            <i className="bi bi-clock me-1" />
                            Термін: <strong>{formatDeadlineRange(event.startAt, event.dueAt)}</strong>
                        </div>
                        {event.description && (
                            <div
                                className="mt-2 pt-2 border-top text-body-secondary"
                                style={{ whiteSpace: 'pre-line' }}
                            >
                                {event.description}
                            </div>
                        )}
                    </div>

                    {event.mySubmission?.status === 'revision_requested' &&
                        event.mySubmission.reviewerComment && (
                            <Alert variant="danger" className="py-2 small">
                                <div className="fw-semibold mb-1">
                                    Попередні зауваження керівника:
                                </div>
                                <div style={{ whiteSpace: 'pre-line' }}>
                                    {event.mySubmission.reviewerComment}
                                </div>
                            </Alert>
                        )}

                    <Alert variant="info" className="py-2 small">
                        Час вашого подання буде зафіксовано. Після підтвердження науковим
                        керівником або адміністратором етап буде зараховано як виконаний
                        (вчасно — якщо подано до кінцевої дати).
                    </Alert>

                    <Form.Group controlId="submit-deadline-comment">
                        <Form.Label className="fw-semibold small">
                            Коментар / посилання на результат (необов’язково)
                        </Form.Label>
                        <Form.Control
                            as="textarea"
                            rows={3}
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            maxLength={1000}
                            placeholder="Напр.: Пояснювальну записку надіслано на нормоконтроль, зауваження усунуто…"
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
                                Надсилання…
                            </>
                        ) : (
                            <>
                                <i className="bi bi-send me-1" />
                                Подати на підтвердження
                            </>
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}
