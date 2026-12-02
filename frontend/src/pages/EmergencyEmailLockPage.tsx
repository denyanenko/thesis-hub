import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Container from 'react-bootstrap/Container';
import Spinner from 'react-bootstrap/Spinner';
import { Link, useSearchParams } from 'react-router-dom';
import { ME_KEY, emergencyLockEmailChange } from '../api/auth';
import { PROFILE_KEY } from '../api/profile';

export default function EmergencyEmailLockPage() {
    const [searchParams] = useSearchParams();
    const token = searchParams.get('token')?.trim() ?? '';

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [serverError, setServerError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    const queryClient = useQueryClient();

    const handleLock = async () => {
        setServerError(null);
        setIsSubmitting(true);
        try {
            const message = await emergencyLockEmailChange(token);
            queryClient.setQueryData(ME_KEY, null);
            queryClient.removeQueries({ queryKey: PROFILE_KEY });
            setSuccessMessage(message);
        } catch (err) {
            setServerError(
                err instanceof Error ? err.message : 'Не вдалося заблокувати акаунт',
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Container className="py-5">
            <Card className="auth-card mx-auto shadow-sm">
                <Card.Body className="p-4">
                    <h1 className="h4 mb-3 text-center">🛡️ Екстрене блокування акаунта</h1>

                    {!token ? (
                        <>
                            <Alert variant="danger" className="py-2">
                                Посилання для блокування акаунта відсутнє або некоректне.
                            </Alert>
                            <div className="d-grid gap-2">
                                <Link to="/login" className="btn btn-outline-secondary">
                                    Повернутися до входу
                                </Link>
                            </div>
                        </>
                    ) : successMessage ? (
                        <>
                            <Alert variant="success" className="py-2">
                                {successMessage}
                            </Alert>
                            <p className="text-muted small mb-4">
                                Вхід до акаунта та самостійне відновлення пароля призупинено.
                                Зверніться до адміністратора вашого підрозділу, щоб підтвердити
                                особу, перевірити актуальну електронну пошту та відновити доступ.
                            </p>
                            <div className="d-grid gap-2">
                                <Link to="/login" className="btn btn-primary">
                                    Перейти до сторінки входу
                                </Link>
                            </div>
                        </>
                    ) : (
                        <>
                            <Alert variant="warning" className="small py-2">
                                Використовуйте цю дію, якщо ви <strong>не змінювали</strong>{' '}
                                електронну пошту свого акаунта.
                            </Alert>

                            <p className="text-muted small mb-4">
                                Після натискання кнопки система негайно деактивує акаунт, скине
                                поточний пароль і завершить усі активні сеанси. Щоб відновити
                                доступ і підтвердити актуальну пошту, потрібно буде звернутися до
                                адміністратора.
                            </p>

                            {serverError && (
                                <Alert variant="danger" className="py-2">
                                    {serverError}
                                </Alert>
                            )}

                            <div className="d-grid gap-2">
                                <Button
                                    type="button"
                                    variant="danger"
                                    onClick={handleLock}
                                    disabled={isSubmitting}
                                >
                                    {isSubmitting ? (
                                        <>
                                            <Spinner
                                                size="sm"
                                                className="me-2"
                                                aria-hidden="true"
                                            />
                                            Блокування акаунта…
                                        </>
                                    ) : (
                                        'Заблокувати акаунт і завершити сеанси'
                                    )}
                                </Button>

                                <Link to="/login" className="btn btn-outline-secondary">
                                    Повернутися до входу
                                </Link>
                            </div>
                        </>
                    )}
                </Card.Body>
            </Card>
        </Container>
    );
}
