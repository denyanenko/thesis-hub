import { useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Modal from 'react-bootstrap/Modal';
import Spinner from 'react-bootstrap/Spinner';
import {
    deleteUser,
    formatUserFullName,
    USER_ROLE_LABELS,
    type UserListItem,
} from '../../api/users';

interface ConfirmDeleteUserModalProps {
    show: boolean;
    user: UserListItem;
    onHide: () => void;
    onDeleted: (message: string) => Promise<void>;
}

export default function ConfirmDeleteUserModal({
    show,
    user,
    onHide,
    onDeleted,
}: ConfirmDeleteUserModalProps) {
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const fullName = formatUserFullName(user);
    const isPending = user.status === 'pending_activation';

    const handleConfirm = async () => {
        setError(null);
        setSubmitting(true);
        try {
            await deleteUser(user.id);
            await onDeleted(
                isPending
                    ? `Неактивований обліковий запис «${fullName}» видалено, невикористане запрошення відкликано.`
                    : `Обліковий запис «${fullName}» остаточно видалено.`,
            );
            onHide();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не вдалося видалити обліковий запис користувача',
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal show={show} onHide={onHide} centered backdrop="static">
            <Modal.Header closeButton={!submitting}>
                <Modal.Title className="h5 text-danger">
                    <i className="bi bi-trash me-2" />
                    Видалити користувача?
                </Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {error && (
                    <Alert variant="danger" className="py-2 small">
                        {error}
                    </Alert>
                )}

                <p className="mb-2">
                    Ви збираєтеся <strong>остаточно видалити</strong> обліковий запис{' '}
                    <strong>{fullName}</strong> (<code>{user.email}</code>,{' '}
                    {USER_ROLE_LABELS[user.role].toLowerCase()}
                    {user.student?.studentNumber
                        ? `, квиток ${user.student.studentNumber}`
                        : ''}
                    ).
                </p>

                <Alert variant="warning" className="py-2 small mb-2">
                    <i className="bi bi-exclamation-triangle me-1" />
                    <strong>Цю дію неможливо скасувати.</strong>{' '}
                    {isPending
                        ? 'Невикористане запрошення буде автоматично відкликано, а електронна пошта та дані профілю звільняться для повторного використання.'
                        : 'Обліковий запис, профіль ролі та історію сесій буде видалено, а електронна пошта (та номер студентського квитка) звільняться для повторного використання.'}
                </Alert>

                {user.role === 'admin' && (
                    <p className="small text-muted mb-0">
                        Якщо цей адміністратор раніше надсилав запрошення іншим
                        користувачам, їхні облікові записи та історія запрошень
                        збережуться.
                    </p>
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
                    variant="danger"
                    onClick={handleConfirm}
                    disabled={submitting}
                >
                    {submitting ? (
                        <>
                            <Spinner size="sm" className="me-1" />
                            Видалення…
                        </>
                    ) : (
                        <>
                            <i className="bi bi-trash me-1" />
                            Видалити назавжди
                        </>
                    )}
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
