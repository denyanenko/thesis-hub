import { useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Spinner from 'react-bootstrap/Spinner';
import {
    submitMyThesisTopic,
    type CampaignListItem,
    type CampaignMyThesisSummary,
    type CampaignWorkspaceResponse,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import {
    formatDateTimeShort,
    TOPIC_APPROVAL_STATUS_META,
} from './campaignLabels';

interface ThesisTopicCardProps {
    campaign: CampaignListItem;
    myThesis: CampaignMyThesisSummary;
    onWorkspaceUpdated: (next: CampaignWorkspaceResponse) => void;
}

const READONLY_CAMPAIGN_STATUSES = new Set(['completed']);
const READONLY_THESIS_STATUSES = new Set(['defended', 'failed', 'withdrawn']);

export default function ThesisTopicCard({
    campaign,
    myThesis,
    onWorkspaceUpdated,
}: ThesisTopicCardProps) {
    const [showModal, setShowModal] = useState(false);
    const [titleUk, setTitleUk] = useState('');
    const [titleEn, setTitleEn] = useState('');
    const [comment, setComment] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const statusMeta = TOPIC_APPROVAL_STATUS_META[myThesis.topicApprovalStatus];
    const canSubmit =
        !READONLY_CAMPAIGN_STATUSES.has(campaign.status) &&
        !READONLY_THESIS_STATUSES.has(myThesis.status);

    const isChangeRequest =
        Boolean(myThesis.titleUk) &&
        myThesis.topicApprovalStatus === 'approved';

    const openModal = () => {
        setError(null);
        setTitleUk(myThesis.proposedTitleUk ?? myThesis.titleUk ?? '');
        setTitleEn(myThesis.proposedTitleEn ?? myThesis.titleEn ?? '');
        setComment(myThesis.topicStudentComment ?? '');
        setShowModal(true);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        const trimmedUk = titleUk.trim();
        const trimmedEn = titleEn.trim();
        if (trimmedUk.length < 5) {
            setError('Вкажіть повну назву теми українською мовою (щонайменше 5 символів).');
            return;
        }
        if (campaign.requireEnglishTitle && trimmedEn.length < 5) {
            setError(
                'У цій кампанії обов’язково вказати переклад теми англійською мовою (щонайменше 5 символів).',
            );
            return;
        }

        setSaving(true);
        try {
            const next = await submitMyThesisTopic(campaign.id, {
                titleUk: trimmedUk,
                titleEn: trimmedEn || null,
                comment: comment.trim() || null,
            });
            onWorkspaceUpdated(next);
            setShowModal(false);
            setNotice(
                isChangeRequest
                    ? 'Запит на зміну теми надіслано науковому керівнику. Поточна затверджена тема зберігається до прийняття рішення.'
                    : 'Тему кваліфікаційної роботи подано на затвердження науковому керівнику.',
            );
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося подати тему на затвердження.',
            );
        } finally {
            setSaving(false);
        }
    };

    const buttonLabel =
        myThesis.topicApprovalStatus === 'none'
            ? 'Подати тему на затвердження'
            : myThesis.topicApprovalStatus === 'pending'
              ? 'Оновити подану тему'
              : myThesis.topicApprovalStatus === 'rejected'
                ? 'Подати виправлену тему'
                : 'Запропонувати зміну теми';

    return (
        <>
            <Card className="border-0 shadow-sm">
                <Card.Body className="p-4">
                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                        <div className="d-flex flex-wrap align-items-center gap-2">
                            <span className="text-uppercase small fw-semibold text-muted">
                                <i className="bi bi-file-earmark-text me-1" />
                                Узгодження та затвердження теми
                            </span>
                            <Badge
                                bg={statusMeta.badgeBg}
                                text={statusMeta.badgeText}
                            >
                                <i className={`bi ${statusMeta.icon} me-1`} />
                                {statusMeta.label}
                            </Badge>
                        </div>

                        {canSubmit && (
                            <Button
                                size="sm"
                                variant={
                                    myThesis.topicApprovalStatus === 'approved'
                                        ? 'outline-secondary'
                                        : 'primary'
                                }
                                onClick={openModal}
                            >
                                <i
                                    className={`bi ${
                                        myThesis.topicApprovalStatus === 'approved'
                                            ? 'bi-pencil-square'
                                            : 'bi-send'
                                    } me-1`}
                                />
                                {buttonLabel}
                            </Button>
                        )}
                    </div>

                    {notice && (
                        <Alert
                            variant="success"
                            dismissible
                            onClose={() => setNotice(null)}
                            className="py-2 small mb-3"
                        >
                            {notice}
                        </Alert>
                    )}

                    {/* Затверджена тема */}
                    {myThesis.titleUk ? (
                        <div className="border rounded-3 p-3 bg-light bg-opacity-50 mb-3">
                            <div className="small text-muted mb-1">
                                Затверджена тема (українською):
                            </div>
                            <div className="fw-semibold mb-2">{myThesis.titleUk}</div>

                            <div className="small text-muted mb-1">
                                Тема англійською (English title):
                            </div>
                            {myThesis.titleEn ? (
                                <div className="fst-italic text-body-secondary">
                                    {myThesis.titleEn}
                                </div>
                            ) : (
                                <div className="small text-muted fst-italic">
                                    Не вказано
                                </div>
                            )}

                            {myThesis.topicApprovedAt && (
                                <div className="small text-muted mt-2 pt-2 border-top">
                                    <i className="bi bi-check2-circle text-success me-1" />
                                    Затверджено:{' '}
                                    <strong>
                                        {formatDateTimeShort(myThesis.topicApprovedAt)}
                                    </strong>
                                </div>
                            )}
                        </div>
                    ) : (
                        <Alert variant="light" className="border small text-muted mb-3">
                            Узгодьте формулювання теми з науковим керівником (зокрема в чаті),
                            після чого подайте фінальну назву українською
                            {campaign.requireEnglishTitle
                                ? ' та її переклад англійською мовою'
                                : ' (переклад англійською — за бажанням)'}{' '}
                            на офіційне затвердження.
                        </Alert>
                    )}

                    {/* Активна пропозиція на розгляді */}
                    {myThesis.topicApprovalStatus === 'pending' &&
                        myThesis.proposedTitleUk && (
                            <Alert variant="warning" className="border-0 mb-3 small">
                                <div className="fw-semibold mb-1">
                                    <i className="bi bi-hourglass-split me-1" />
                                    {myThesis.titleUk
                                        ? 'Запит на зміну теми очікує рішення керівника'
                                        : 'Подана тема очікує підтвердження керівника'}
                                </div>
                                <div className="mb-1">
                                    <span className="text-muted">УКР: </span>
                                    <strong>{myThesis.proposedTitleUk}</strong>
                                </div>
                                {myThesis.proposedTitleEn && (
                                    <div className="mb-1">
                                        <span className="text-muted">ENG: </span>
                                        <span className="fst-italic">
                                            {myThesis.proposedTitleEn}
                                        </span>
                                    </div>
                                )}
                                {myThesis.topicStudentComment && (
                                    <div
                                        className="mt-2 pt-2 border-top border-warning-subtle"
                                        style={{ whiteSpace: 'pre-line' }}
                                    >
                                        <span className="text-muted">Ваш коментар: </span>
                                        {myThesis.topicStudentComment}
                                    </div>
                                )}
                                {myThesis.topicSubmittedAt && (
                                    <div className="text-muted mt-1">
                                        Подано:{' '}
                                        {formatDateTimeShort(myThesis.topicSubmittedAt)}
                                    </div>
                                )}
                            </Alert>
                        )}

                    {/* Відхилення / коментар керівника */}
                    {myThesis.topicApprovalStatus === 'rejected' && (
                        <Alert variant="danger" className="border-0 mb-0 small">
                            <div className="fw-semibold mb-1">
                                <i className="bi bi-exclamation-triangle-fill me-1" />
                                Керівник повернув тему на доопрацювання
                            </div>
                            {myThesis.proposedTitleUk && (
                                <div className="mb-1">
                                    <span className="text-muted">Поданий варіант (УКР): </span>
                                    {myThesis.proposedTitleUk}
                                </div>
                            )}
                            {myThesis.proposedTitleEn && (
                                <div className="mb-1 fst-italic">
                                    <span className="text-muted not-italic">ENG: </span>
                                    {myThesis.proposedTitleEn}
                                </div>
                            )}
                            {myThesis.topicReviewComment && (
                                <div
                                    className="mt-2 p-2 bg-white rounded-2 border-start border-3 border-danger"
                                    style={{ whiteSpace: 'pre-line' }}
                                >
                                    <div className="fw-semibold text-muted mb-1">
                                        Коментар керівника:
                                    </div>
                                    {myThesis.topicReviewComment}
                                </div>
                            )}
                        </Alert>
                    )}

                    {/* Коментар керівника при затвердженні, якщо він є */}
                    {myThesis.topicApprovalStatus === 'approved' &&
                        myThesis.topicReviewComment && (
                            <div
                                className="small text-muted border-start border-3 border-success ps-2"
                                style={{ whiteSpace: 'pre-line' }}
                            >
                                <strong>Коментар керівника:</strong>{' '}
                                {myThesis.topicReviewComment}
                            </div>
                        )}
                </Card.Body>
            </Card>

            <Modal
                show={showModal}
                onHide={() => !saving && setShowModal(false)}
                size="lg"
                centered
            >
                <Form onSubmit={handleSubmit}>
                    <Modal.Header closeButton={!saving}>
                        <Modal.Title className="fs-5">
                            <i className="bi bi-file-earmark-text me-2 text-primary" />
                            {isChangeRequest
                                ? 'Запит на зміну теми роботи'
                                : 'Подання теми на затвердження'}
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

                        {isChangeRequest && (
                            <Alert variant="info" className="py-2 small">
                                Поточна затверджена тема залишиться чинною, доки науковий
                                керівник не підтвердить нове формулювання.
                            </Alert>
                        )}

                        <Form.Group className="mb-3" controlId="topic-title-uk">
                            <Form.Label className="fw-semibold">
                                Тема роботи українською мовою{' '}
                                <span className="text-danger">*</span>
                            </Form.Label>
                            <Form.Control
                                as="textarea"
                                rows={3}
                                value={titleUk}
                                onChange={(e) => setTitleUk(e.target.value)}
                                maxLength={500}
                                required
                                placeholder="Напр.: Інформаційна система підтримки вибору наукового керівника та супроводу кваліфікаційних робіт"
                            />
                            <Form.Text className="text-muted">
                                Вкажіть точне офіційне формулювання без лапок на початку й у кінці.
                            </Form.Text>
                        </Form.Group>

                        <Form.Group className="mb-3" controlId="topic-title-en">
                            <Form.Label className="fw-semibold">
                                Переклад теми англійською мовою (English title){' '}
                                {campaign.requireEnglishTitle ? (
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
                                required={campaign.requireEnglishTitle}
                                placeholder="e.g.: Information system for supporting the selection of an academic supervisor
and the management of student research papers"
                            />
                            <Form.Text className="text-muted">
                                {campaign.requireEnglishTitle
                                    ? 'Обов’язкове поле для наказу та додатка до диплома.'
                                    : 'У цій кампанії англійський переклад є необов’язковим.'}
                            </Form.Text>
                        </Form.Group>

                        <Form.Group controlId="topic-student-comment">
                            <Form.Label className="fw-semibold">
                                Коментар для керівника (необов’язково)
                            </Form.Label>
                            <Form.Control
                                as="textarea"
                                rows={2}
                                value={comment}
                                onChange={(e) => setComment(e.target.value)}
                                maxLength={1000}
                                placeholder="Коротке уточнення щодо формулювання або причини зміни теми…"
                            />
                        </Form.Group>
                    </Modal.Body>
                    <Modal.Footer>
                        <Button
                            variant="outline-secondary"
                            onClick={() => setShowModal(false)}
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
                                    Подати на затвердження
                                </>
                            )}
                        </Button>
                    </Modal.Footer>
                </Form>
            </Modal>
        </>
    );
}
