import { Link } from 'react-router-dom';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ListGroup from 'react-bootstrap/ListGroup';
import Modal from 'react-bootstrap/Modal';
import type { ChatRoomDetailResponse } from '../../api/chats';

interface ChatParticipantsModalProps {
    show: boolean;
    onHide: () => void;
    room: ChatRoomDetailResponse;
}

const ROLE_LABELS = {
    supervisor: 'Керівник',
    student: 'Студент',
    admin: 'Адміністратор',
} as const;

export default function ChatParticipantsModal({
    show,
    onHide,
    room,
}: ChatParticipantsModalProps) {
    return (
        <Modal show={show} onHide={onHide} centered scrollable>
            <Modal.Header closeButton>
                <Modal.Title className="h5 mb-0">
                    <i className="bi bi-people text-primary me-2" />
                    Учасники чату ({room.participants.length})
                </Modal.Title>
            </Modal.Header>
            <Modal.Body className="p-0">
                <ListGroup variant="flush">
                    {room.participants.map((p) => {
                        const fullName = [p.lastName, p.firstName, p.patronymic]
                            .filter(Boolean)
                            .join(' ');
                        return (
                            <ListGroup.Item
                                key={p.id}
                                className="d-flex align-items-center justify-content-between gap-2 py-2 px-3"
                            >
                                <div style={{ minWidth: 0 }}>
                                    <div className="d-flex align-items-center gap-2 flex-wrap">
                                        <span
                                            className={`chat-online-dot ${p.isOnline ? 'is-online' : ''}`}
                                            title={p.isOnline ? 'Онлайн' : 'Офлайн'}
                                        />
                                        <Link
                                            to={`/users/${p.id}`}
                                            onClick={onHide}
                                            className="fw-medium text-decoration-none text-break"
                                        >
                                            {fullName}
                                        </Link>
                                        <Badge
                                            bg={
                                                p.role === 'supervisor'
                                                    ? 'primary-subtle'
                                                    : 'secondary-subtle'
                                            }
                                            text={p.role === 'supervisor' ? 'primary' : 'secondary'}
                                        >
                                            {ROLE_LABELS[p.role]}
                                        </Badge>
                                        {!p.isActive && (
                                            <Badge bg="secondary">Деактивовано</Badge>
                                        )}
                                    </div>
                                    {p.subtitle && (
                                        <div className="small text-muted text-break ps-3">
                                            {p.subtitle}
                                        </div>
                                    )}
                                </div>
                                <Link
                                    to={`/users/${p.id}`}
                                    onClick={onHide}
                                    className="btn btn-sm btn-outline-secondary flex-shrink-0"
                                    title="Відкрити профіль"
                                >
                                    <i className="bi bi-person" />
                                </Link>
                            </ListGroup.Item>
                        );
                    })}
                </ListGroup>
            </Modal.Body>
            <Modal.Footer>
                <Button variant="secondary" size="sm" onClick={onHide}>
                    Закрити
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
