import Button from 'react-bootstrap/Button';
import Modal from 'react-bootstrap/Modal';
import NotificationSettingsPanel from './NotificationSettingsPanel';

interface NotificationSettingsModalProps {
    show: boolean;
    onHide: () => void;
}

export default function NotificationSettingsModal({
    show,
    onHide,
}: NotificationSettingsModalProps) {
    return (
        <Modal show={show} onHide={onHide} size="lg" centered scrollable>
            <Modal.Header closeButton>
                <Modal.Title className="h5 mb-0">
                    <i className="bi bi-sliders text-primary me-2" />
                    Налаштування сповіщень чату
                </Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <NotificationSettingsPanel />
            </Modal.Body>
            <Modal.Footer>
                <Button variant="secondary" size="sm" onClick={onHide}>
                    Закрити
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
