import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ListGroup from 'react-bootstrap/ListGroup';
import Modal from 'react-bootstrap/Modal';
import Spinner from 'react-bootstrap/Spinner';
import {
    CHATS_LIST_KEY,
    chatAdminContactsKey,
    fetchAdminChatContacts,
    openAdminDirectChat,
    type AdminChatContactRelation,
} from '../../api/chats';
import { ApiError } from '../../api/client';
import SearchInput from '../SearchInput';

interface AdminNewChatModalProps {
    show: boolean;
    onHide: () => void;
    onRoomOpened: (roomId: number) => void;
}

const RELATION_META: Record<
    AdminChatContactRelation,
    { label: string; bg: string; text?: string }
> = {
    upper_admin: { label: 'Адмін на рівень вище', bg: 'warning', text: 'dark' },
    same_unit: { label: 'Ваш підрозділ', bg: 'primary-subtle', text: 'primary' },
    subordinate: { label: 'Підпорядкований підрозділ', bg: 'secondary-subtle', text: 'secondary' },
    any: { label: 'Університет', bg: 'light', text: 'dark' },
};

const ROLE_LABELS = {
    admin: 'Адмін',
    supervisor: 'Керівник',
    student: 'Студент',
} as const;

export default function AdminNewChatModal({
    show,
    onHide,
    onRoomOpened,
}: AdminNewChatModalProps) {
    const queryClient = useQueryClient();
    const [search, setSearch] = useState('');
    const [openingUserId, setOpeningUserId] = useState<number | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const { data, isPending, isFetching, isError, error } = useQuery({
        queryKey: chatAdminContactsKey(search),
        queryFn: () => fetchAdminChatContacts(search),
        enabled: show,
    });

    const openMutation = useMutation({
        mutationFn: (targetUserId: number) => openAdminDirectChat(targetUserId),
        onSuccess: (room) => {
            setOpeningUserId(null);
            setActionError(null);
            void queryClient.invalidateQueries({ queryKey: CHATS_LIST_KEY });
            onHide();
            onRoomOpened(room.id);
        },
        onError: (err) => {
            setOpeningUserId(null);
            setActionError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося відкрити чат із цим користувачем.',
            );
        },
    });

    const handleSelect = (targetUserId: number) => {
        setActionError(null);
        setOpeningUserId(targetUserId);
        openMutation.mutate(targetUserId);
    };

    const contacts = data?.contacts ?? [];

    return (
        <Modal
            show={show}
            onHide={() => {
                setActionError(null);
                onHide();
            }}
            size="lg"
            centered
            scrollable
        >
            <Modal.Header closeButton>
                <Modal.Title className="h5 mb-0">
                    <i className="bi bi-chat-square-text text-primary me-2" />
                    Новий чат адміністратора
                </Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <p className="small text-muted mb-3">
                    Ви можете розпочати діалог із будь-яким активним користувачем вашого рівня та
                    підпорядкованих підрозділів, а також з адміністратором на рівень вище.
                </p>

                <div className="mb-3">
                    <SearchInput
                        value={search}
                        onCommit={setSearch}
                        isLoading={isFetching && !isPending}
                        placeholder="Пошук за ПІБ, email, групою або підрозділом…"
                        ariaLabel="Пошук контактів"
                    />
                </div>

                {actionError && (
                    <Alert variant="danger" className="py-2 small">
                        {actionError}
                    </Alert>
                )}

                {isPending ? (
                    <div className="py-5 text-center">
                        <Spinner size="sm" />
                    </div>
                ) : isError ? (
                    <Alert variant="danger" className="mb-0 small">
                        {error instanceof ApiError
                            ? error.message
                            : 'Не вдалося завантажити список контактів.'}
                    </Alert>
                ) : contacts.length === 0 ? (
                    <div className="text-center text-muted py-4 small">
                        За вашим запитом доступних контактів не знайдено.
                    </div>
                ) : (
                    <ListGroup variant="flush" className="border rounded">
                        {contacts.map((contact) => {
                            const relMeta = RELATION_META[contact.relation];
                            const fullName = [
                                contact.lastName,
                                contact.firstName,
                                contact.patronymic,
                            ]
                                .filter(Boolean)
                                .join(' ');
                            const isBusy = openingUserId === contact.id;

                            return (
                                <ListGroup.Item
                                    key={contact.id}
                                    action
                                    disabled={openMutation.isPending}
                                    onClick={() => handleSelect(contact.id)}
                                    className="d-flex align-items-center justify-content-between gap-2 py-2"
                                >
                                    <div style={{ minWidth: 0 }}>
                                        <div className="d-flex flex-wrap align-items-center gap-2">
                                            <span className="fw-medium text-break">{fullName}</span>
                                            <Badge bg="light" text="dark" className="border">
                                                {ROLE_LABELS[contact.role]}
                                            </Badge>
                                            {contact.relation !== 'any' && (
                                                <Badge bg={relMeta.bg} text={relMeta.text}>
                                                    {relMeta.label}
                                                </Badge>
                                            )}
                                        </div>
                                        <div className="small text-muted text-break">
                                            {[contact.subtitle, contact.email]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </div>
                                    </div>
                                    <div className="flex-shrink-0">
                                        {isBusy ? (
                                            <Spinner size="sm" />
                                        ) : (
                                            <span className="small text-primary text-nowrap">
                                                {contact.existingRoomId
                                                    ? 'Відкрити чат'
                                                    : 'Написати'}
                                                <i className="bi bi-chevron-right ms-1" />
                                            </span>
                                        )}
                                    </div>
                                </ListGroup.Item>
                            );
                        })}
                    </ListGroup>
                )}
            </Modal.Body>
            <Modal.Footer>
                <Button variant="secondary" size="sm" onClick={onHide}>
                    Закрити
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
