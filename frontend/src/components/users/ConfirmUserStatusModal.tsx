import { useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Modal from 'react-bootstrap/Modal';
import Spinner from 'react-bootstrap/Spinner';
import {
    activateUser,
    deactivateUser,
    formatUserFullName,
    USER_ROLE_LABELS,
    type UserListItem,
} from '../../api/users';

interface ConfirmUserStatusModalProps {
    show: boolean;
    action: 'deactivate' | 'activate';
    user: UserListItem;
    onHide: () => void;
    onCompleted: (message: string) => Promise<void>;
}

export default function ConfirmUserStatusModal({
    show,
    action,
    user,
    onHide,
    onCompleted,
}: ConfirmUserStatusModalProps) {
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const fullName = formatUserFullName(user);
    const isDeactivate = action === 'deactivate';

    const handleConfirm = async () => {
        setError(null);
        setSubmitting(true);
        try {
            if (isDeactivate) {
                await deactivateUser(user.id);
                await onCompleted(
                    `Обліковий запис «${fullName}» деактивовано, усі активні сесії завершено.`,
                );
            } else {
                await activateUser(user.id);
                await onCompleted(`Обліковий запис «${fullName}» активовано.`);
            }
            onHide();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не вдалося змінити статус облікового запису',
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal show={show} onHide={onHide} centered backdrop="static">
            <Modal.Header closeButton={!submitting}>
                <Modal.Title className="h5">
                    {isDeactivate
                        ? 'Деактивувати обліковий запис?'
                        : 'Активувати обліковий запис?'}
                </Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {error && (
                    <Alert variant="danger" className="py-2 small">
                        {error}
                    </Alert>
                )}

                {isDeactivate ? (
                    <>
                        <p className="mb-2">
                            Ви збираєтеся деактивувати обліковий запис користувача{' '}
                            <strong>{fullName}</strong> (<code>{user.email}</code>,{' '}
                            {USER_ROLE_LABELS[user.role].toLowerCase()}).
                        </p>
                        <p className="small text-muted mb-0">
                            Користувач негайно втратить доступ до системи, а всі його
                            активні сесії буде завершено. Після деактивації обліковий
                            запис можна буде повторно активувати або остаточно видалити
                            (якщо з ним не пов’язані предметні записи).
                        </p>
                    </>
                ) : (
                    <>
                        <p className="mb-2">
                            Повторно активувати обліковий запис користувача{' '}
                            <strong>{fullName}</strong> (<code>{user.email}</code>)?
                        </p>
                        <p className="small text-muted mb-0">
                            Користувач знову зможе увійти в систему зі своїм паролем.
                        </p>
                    </>
                )}
            </Modal.Body>
            <Modal.Footer>
                <Button
                    variant="outline-secondary"
                    onClick={onHide}
                    disabled={submitting}
                >
                    Скасувати
                </Button>
                <Button
                    variant={isDeactivate ? 'warning' : 'success'}
                    onClick={handleConfirm}
                    disabled={submitting}
                >
                    {submitting ? (
                        <>
                            <Spinner size="sm" className="me-1" />
                            Виконання…
                        </>
                    ) : isDeactivate ? (
                        'Деактивувати'
                    ) : (
                        'Активувати'
                    )}
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
