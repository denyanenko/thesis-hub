import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Spinner from 'react-bootstrap/Spinner';
import {
    submitMyThesisReview,
    type CampaignMyThesisSummary,
    type CampaignWorkspaceResponse,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import {
    ACTIVE_REVIEW_CRITERIA_KEY,
    fetchActiveReviewCriteria,
} from '../../api/reviewCriteria';
import { formatFullName } from './campaignLabels';

interface AnonymousReviewCardProps {
    campaignId: number;
    myThesis: CampaignMyThesisSummary;
    onWorkspaceUpdated: (next: CampaignWorkspaceResponse) => void;
}

const SCORE_LABELS: Record<number, string> = {
    1: '1 — Дуже низько',
    2: '2 — Нижче середнього',
    3: '3 — Задовільно',
    4: '4 — Добре',
    5: '5 — Відмінно',
};

export default function AnonymousReviewCard({
    campaignId,
    myThesis,
    onWorkspaceUpdated,
}: AnonymousReviewCardProps) {
    const [scores, setScores] = useState<Record<number, number>>({});
    const [comment, setComment] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const hasGrade =
        myThesis.defenseGrade !== null && myThesis.defenseGrade !== undefined;
    const isUnlocked = myThesis.status === 'defended' && hasGrade;

    const { data: criteria, isPending } = useQuery({
        queryKey: ACTIVE_REVIEW_CRITERIA_KEY,
        queryFn: fetchActiveReviewCriteria,
        enabled: isUnlocked && !myThesis.hasSubmittedReview,
    });

    if (myThesis.status !== 'defended') {
        return null;
    }

    if (!hasGrade) {
        return (
            <Card id="supervisor-survey" className="border-0 shadow-sm">
                <Card.Body className="p-4">
                    <div className="d-flex align-items-start gap-3">
                        <i className="bi bi-hourglass-split fs-2 text-primary flex-shrink-0" />
                        <div>
                            <h5 className="fw-bold mb-1">
                                Анонімне опитування про наукового керівника
                            </h5>
                            <p className="text-muted small mb-0">
                                Вашу роботу позначено як захищену. Анонімне
                                опитування щодо співпраці з керівником відкриється
                                одразу після того, як адміністратор внесе
                                підсумкову оцінку захисту — ви отримаєте
                                сповіщення.
                            </p>
                        </div>
                    </div>
                </Card.Body>
            </Card>
        );
    }

    if (myThesis.hasSubmittedReview) {
        return (
            <Card id="supervisor-survey" className="border-0 shadow-sm">
                <Card.Body className="p-4">
                    <div className="d-flex align-items-start gap-3">
                        <i className="bi bi-shield-check fs-2 text-success flex-shrink-0" />
                        <div>
                            <h5 className="fw-bold mb-1">
                                Анонімний відгук зараховано
                            </h5>
                            <p className="text-muted small mb-0">
                                Дякуємо за оцінку співпраці з науковим
                                керівником! Ваші бали збережено окремо без
                                прив’язки до вашого профілю чи роботи — вони
                                допоможуть майбутнім студентам під час вибору
                                керівника.
                            </p>
                        </div>
                    </div>
                </Card.Body>
            </Card>
        );
    }

    const activeCriteria = criteria ?? [];
    const scoredCount = activeCriteria.filter(
        (c) => typeof scores[c.id] === 'number' && scores[c.id] >= 1,
    ).length;
    const allScored =
        activeCriteria.length > 0 && scoredCount === activeCriteria.length;

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        if (!allScored) {
            setError(
                'Будь ласка, виставте оцінку від 1 до 5 за кожним критерієм.',
            );
            return;
        }

        setSubmitting(true);
        try {
            const next = await submitMyThesisReview(campaignId, {
                scores: activeCriteria.map((c) => ({
                    criterionId: c.id,
                    score: scores[c.id],
                })),
                comment: comment.trim() || null,
            });
            onWorkspaceUpdated(next);
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося надіслати відгук. Спробуйте ще раз.',
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Card
            id="supervisor-survey"
            className="border-0 shadow-sm border-top border-3 border-warning"
        >
            <Card.Header className="bg-white py-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
                <div>
                    <h5 className="mb-0 fw-bold fs-6">
                        <i className="bi bi-star-half text-warning me-2" />
                        Анонімне опитування про наукового керівника
                    </h5>
                    <div className="small text-muted">
                        Керівник: {formatFullName(myThesis.supervisor)}
                    </div>
                </div>
                <div className="d-flex align-items-center gap-2">
                    {activeCriteria.length > 0 && (
                        <Badge bg={allScored ? 'primary' : 'light'} text={allScored ? undefined : 'dark'}>
                            Оцінено {scoredCount} з {activeCriteria.length}
                        </Badge>
                    )}
                    <Badge bg="success-subtle" text="success">
                        <i className="bi bi-incognito me-1" />
                        Повністю анонімно
                    </Badge>
                </div>
            </Card.Header>
            <Card.Body className="p-4">
                <Alert variant="light" className="border small mb-4">
                    <i className="bi bi-shield-lock me-2 text-primary" />
                    Система фіксує лише факт проходження анкети, щоб уникнути
                    повторного голосування, а самі оцінки та коментар
                    зберігаються{' '}
                    <strong>
                        без жодного зв’язку з вашим акаунтом чи роботою
                    </strong>
                    . Ваші відповіді допоможуть майбутнім студентам обрати
                    керівника. Відгук можна надіслати лише один раз.
                </Alert>

                {error && (
                    <Alert variant="danger" className="py-2">
                        {error}
                    </Alert>
                )}

                {isPending ? (
                    <div className="text-center py-4">
                        <Spinner size="sm" className="me-2" />
                        Завантаження критеріїв…
                    </div>
                ) : activeCriteria.length === 0 ? (
                    <Alert variant="secondary" className="mb-0">
                        Наразі немає активних критеріїв оцінювання.
                    </Alert>
                ) : (
                    <Form onSubmit={handleSubmit}>
                        <div className="d-flex flex-column gap-3 mb-4">
                            {activeCriteria.map((criterion) => {
                                const current = scores[criterion.id] ?? 0;
                                return (
                                    <div
                                        key={criterion.id}
                                        className="border rounded-3 p-3"
                                    >
                                        <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2">
                                            <div>
                                                <div className="fw-semibold">
                                                    {criterion.name}
                                                </div>
                                                {criterion.description && (
                                                    <div className="small text-muted">
                                                        {criterion.description}
                                                    </div>
                                                )}
                                            </div>
                                            <div className="d-flex align-items-center gap-1 flex-shrink-0">
                                                {[1, 2, 3, 4, 5].map((star) => (
                                                    <Button
                                                        key={star}
                                                        type="button"
                                                        size="sm"
                                                        variant={
                                                            current >= star
                                                                ? 'warning'
                                                                : 'outline-secondary'
                                                        }
                                                        onClick={() =>
                                                            setScores(
                                                                (prev) => ({
                                                                    ...prev,
                                                                    [criterion.id]:
                                                                        star,
                                                                }),
                                                            )
                                                        }
                                                        disabled={submitting}
                                                        title={
                                                            SCORE_LABELS[star]
                                                        }
                                                        aria-label={`${criterion.name}: ${star} з 5`}
                                                    >
                                                        <i
                                                            className={`bi ${
                                                                current >= star
                                                                    ? 'bi-star-fill'
                                                                    : 'bi-star'
                                                            }`}
                                                        />
                                                    </Button>
                                                ))}
                                                <span
                                                    className="small fw-semibold ms-2 text-muted"
                                                    style={{ minWidth: '32px' }}
                                                >
                                                    {current > 0
                                                        ? `${current}/5`
                                                        : '—'}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <Form.Group className="mb-3">
                            <Form.Label htmlFor="anonymous-review-comment">
                                Анонімний коментар{' '}
                                <span className="text-muted fw-normal">
                                    (необов’язково)
                                </span>
                            </Form.Label>
                            <Form.Control
                                id="anonymous-review-comment"
                                as="textarea"
                                rows={3}
                                maxLength={2000}
                                value={comment}
                                onChange={(e) => setComment(e.target.value)}
                                placeholder="Поділіться враженнями від співпраці (не вказуйте особистих даних, якщо бажаєте повної анонімності)…"
                                disabled={submitting}
                            />
                        </Form.Group>

                        <div className="d-flex justify-content-end">
                            <Button
                                type="submit"
                                variant="primary"
                                disabled={!allScored || submitting}
                            >
                                {submitting ? (
                                    <>
                                        <Spinner size="sm" className="me-2" />
                                        Надсилання…
                                    </>
                                ) : (
                                    <>
                                        <i className="bi bi-send-check me-2" />
                                        Надіслати анонімний відгук
                                    </>
                                )}
                            </Button>
                        </div>
                    </Form>
                )}
            </Card.Body>
        </Card>
    );
}
