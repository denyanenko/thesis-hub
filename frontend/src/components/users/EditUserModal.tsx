import { useMemo, useState, type FormEvent } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import { DEGREE_LEVEL_SHORT_LABELS } from '../../api/educationalPrograms';
import { ORG_UNIT_TYPE_LABELS } from '../../api/orgUnits';
import {
    formatUserFullName,
    updateUser,
    USER_ROLE_BADGE_BG,
    USER_ROLE_LABELS,
    type UpdateUserPayload,
    type UserListItem,
    type UsersCatalogResponse,
} from '../../api/users';
import SearchableTargetSelect, {
    type SelectOptionItem,
} from '../invitations/SearchableTargetSelect';

interface EditUserModalProps {
    show: boolean;
    user: UserListItem;
    catalog: UsersCatalogResponse | undefined;
    onHide: () => void;
    onSaved: (message: string) => Promise<void>;
}

const SUPERADMIN_OPTION_VALUE = '__SUPERADMIN__';

export default function EditUserModal({
    show,
    user,
    catalog,
    onHide,
    onSaved,
}: EditUserModalProps) {
    const [lastName, setLastName] = useState(user.lastName);
    const [firstName, setFirstName] = useState(user.firstName);
    const [patronymic, setPatronymic] = useState(user.patronymic ?? '');
    const [email, setEmail] = useState(user.email);

    // Поля студента
    const [studentNumber, setStudentNumber] = useState(
        user.student?.studentNumber ?? '',
    );
    const [groupIdStr, setGroupIdStr] = useState(
        user.student?.group ? String(user.student.group.id) : '',
    );

    // Поля керівника та адміна
    const [orgUnitValue, setOrgUnitValue] = useState(() => {
        if (user.role === 'supervisor') {
            return user.supervisor?.department
                ? String(user.supervisor.department.id)
                : '';
        }
        if (user.role === 'admin') {
            if (user.admin?.isSuperAdmin) return SUPERADMIN_OPTION_VALUE;
            return user.admin?.orgUnit ? String(user.admin.orgUnit.id) : '';
        }
        return '';
    });
    const [position, setPosition] = useState(
        user.role === 'supervisor'
            ? (user.supervisor?.position ?? '')
            : user.role === 'admin'
              ? (user.admin?.position ?? '')
              : '',
    );
    const [academicDegree, setAcademicDegree] = useState(
        user.supervisor?.academicDegree ?? '',
    );
    const [academicTitle, setAcademicTitle] = useState(
        user.supervisor?.academicTitle ?? '',
    );

    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const groupSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        const currentGroupId = user.student?.group?.id ?? null;

        for (const g of catalog?.groups ?? []) {
            if (!g.isActive && g.id !== currentGroupId) continue;
            const deptLabel = g.departmentShortName ?? g.departmentName;
            const label = `${g.name} — ${deptLabel} (${g.specialtyCode} · ${DEGREE_LEVEL_SHORT_LABELS[g.degreeLevel]})${g.isActive ? '' : ' [архівна]'}`;
            const val = String(g.id);
            options.push({
                value: val,
                label,
                searchText: `${g.name} ${g.programName} ${g.specialtyCode} ${g.departmentName} ${g.departmentShortName ?? ''} ${g.enrollmentYear ?? ''}`.toLowerCase(),
            });
            labels.set(val, label);
        }

        if (currentGroupId !== null && !labels.has(String(currentGroupId)) && user.student?.group) {
            const g = user.student.group;
            const val = String(g.id);
            const label = `${g.name} — ${g.program.department.shortName ?? g.program.department.name}${g.isActive ? '' : ' [архівна]'}`;
            options.unshift({
                value: val,
                label,
                searchText: label.toLowerCase(),
            });
            labels.set(val, label);
        }

        return { options, labels };
    }, [catalog, user.student]);

    const departmentSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        const currentDeptId = user.supervisor?.department?.id ?? null;

        for (const d of catalog?.departments ?? []) {
            if (!d.isActive && d.id !== currentDeptId) continue;
            const parentPrefix = d.parentShortName
                ? `[${d.parentShortName}] `
                : d.parentName
                  ? `[${d.parentName}] `
                  : '';
            const label = `${parentPrefix}${d.shortName ? `${d.shortName} — ` : ''}${d.name}${d.isActive ? '' : ' [неактивна]'}`;
            const val = String(d.id);
            options.push({
                value: val,
                label,
                searchText: `${d.name} ${d.shortName ?? ''} ${d.parentName ?? ''} ${d.parentShortName ?? ''}`.toLowerCase(),
            });
            labels.set(val, label);
        }

        if (
            currentDeptId !== null &&
            !labels.has(String(currentDeptId)) &&
            user.supervisor?.department
        ) {
            const d = user.supervisor.department;
            const val = String(d.id);
            const label = `${d.shortName ? `${d.shortName} — ` : ''}${d.name}${d.isActive ? '' : ' [неактивна]'}`;
            options.unshift({
                value: val,
                label,
                searchText: label.toLowerCase(),
            });
            labels.set(val, label);
        }

        return { options, labels };
    }, [catalog, user.supervisor]);

    const adminUnitSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        const currentUnitId = user.admin?.orgUnit?.id ?? null;

        if (catalog?.actor.isSuperAdmin) {
            const superLabel = 'Увесь університет (Головний адміністратор)';
            options.push({
                value: SUPERADMIN_OPTION_VALUE,
                label: superLabel,
                searchText: 'увесь університет головний адміністратор superadmin',
            });
            labels.set(SUPERADMIN_OPTION_VALUE, superLabel);
        }

        for (const u of catalog?.orgUnits ?? []) {
            if (!u.canAssignAdmin && u.id !== currentUnitId) continue;
            if (!u.isActive && u.id !== currentUnitId) continue;
            const parentPrefix = u.parentShortName
                ? `${u.parentShortName} → `
                : '';
            const label = `${ORG_UNIT_TYPE_LABELS[u.unitType]}: ${parentPrefix}${u.shortName ? `${u.shortName} — ` : ''}${u.name}${u.isActive ? '' : ' [неактивний]'}`;
            const val = String(u.id);
            options.push({
                value: val,
                label,
                searchText: `${ORG_UNIT_TYPE_LABELS[u.unitType]} ${u.name} ${u.shortName ?? ''} ${u.parentName ?? ''} ${u.parentShortName ?? ''}`.toLowerCase(),
            });
            labels.set(val, label);
        }

        if (
            currentUnitId !== null &&
            !labels.has(String(currentUnitId)) &&
            user.admin?.orgUnit
        ) {
            const u = user.admin.orgUnit;
            const val = String(u.id);
            const label = `${ORG_UNIT_TYPE_LABELS[u.unitType]}: ${u.shortName ? `${u.shortName} — ` : ''}${u.name}${u.isActive ? '' : ' [неактивний]'}`;
            options.unshift({
                value: val,
                label,
                searchText: label.toLowerCase(),
            });
            labels.set(val, label);
        }

        return { options, labels };
    }, [catalog, user.admin]);

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);

        const trimmedLast = lastName.trim();
        const trimmedFirst = firstName.trim();
        const trimmedPatronymic = patronymic.trim();
        const normalizedEmail = email.trim().toLowerCase();

        if (!trimmedLast || !trimmedFirst) {
            setError('Прізвище та ім’я є обов’язковими.');
            return;
        }
        if (!normalizedEmail) {
            setError('Вкажіть електронну пошту.');
            return;
        }

        const payload: UpdateUserPayload = {
            lastName: trimmedLast,
            firstName: trimmedFirst,
            patronymic: trimmedPatronymic || null,
        };

        if (!user.hasActiveInvitation) {
            payload.email = normalizedEmail;
        }

        if (user.role === 'student') {
            const trimmedNumber = studentNumber.trim();
            if (!trimmedNumber) {
                setError('Вкажіть номер студентського квитка.');
                return;
            }
            const parsedGroupId = Number(groupIdStr);
            if (!groupIdStr || !Number.isInteger(parsedGroupId) || parsedGroupId < 1) {
                setError('Оберіть академічну групу.');
                return;
            }
            payload.studentNumber = trimmedNumber;
            payload.groupId = parsedGroupId;
        } else if (user.role === 'supervisor') {
            const parsedDeptId = Number(orgUnitValue);
            if (!orgUnitValue || !Number.isInteger(parsedDeptId) || parsedDeptId < 1) {
                setError('Оберіть кафедру наукового керівника.');
                return;
            }
            payload.orgUnitId = parsedDeptId;
            payload.position = position.trim() || null;
            payload.academicDegree = academicDegree.trim() || null;
            payload.academicTitle = academicTitle.trim() || null;
        } else if (user.role === 'admin') {
            if (!orgUnitValue) {
                setError('Оберіть підрозділ адміністрування.');
                return;
            }
            payload.orgUnitId =
                orgUnitValue === SUPERADMIN_OPTION_VALUE
                    ? null
                    : Number(orgUnitValue);
            payload.position = position.trim() || null;
        }

        setSaving(true);
        try {
            const updated = await updateUser(user.id, payload);
            await onSaved(
                `Дані користувача «${formatUserFullName(updated)}» оновлено.`,
            );
            onHide();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не вдалося оновити дані користувача',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            show={show}
            onHide={onHide}
            size="lg"
            centered
            backdrop="static"
            enforceFocus={false}
        >
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton={!saving}>
                    <Modal.Title className="h5 d-flex align-items-center gap-2 flex-wrap">
                        <span>Редагувати користувача</span>
                        <Badge bg={USER_ROLE_BADGE_BG[user.role]} className="fw-normal">
                            {USER_ROLE_LABELS[user.role]}
                        </Badge>
                    </Modal.Title>
                </Modal.Header>

                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2 small">
                            {error}
                        </Alert>
                    )}

                    <Row className="g-3">
                        <Col md={4}>
                            <Form.Group controlId="edit-user-last-name">
                                <Form.Label className="small fw-medium">
                                    Прізвище <span className="text-danger">*</span>
                                </Form.Label>
                                <Form.Control
                                    type="text"
                                    value={lastName}
                                    onChange={(e) => setLastName(e.target.value)}
                                    required
                                    maxLength={100}
                                    disabled={saving}
                                />
                            </Form.Group>
                        </Col>
                        <Col md={4}>
                            <Form.Group controlId="edit-user-first-name">
                                <Form.Label className="small fw-medium">
                                    Ім’я <span className="text-danger">*</span>
                                </Form.Label>
                                <Form.Control
                                    type="text"
                                    value={firstName}
                                    onChange={(e) => setFirstName(e.target.value)}
                                    required
                                    maxLength={100}
                                    disabled={saving}
                                />
                            </Form.Group>
                        </Col>
                        <Col md={4}>
                            <Form.Group controlId="edit-user-patronymic">
                                <Form.Label className="small fw-medium">
                                    По батькові
                                </Form.Label>
                                <Form.Control
                                    type="text"
                                    value={patronymic}
                                    onChange={(e) => setPatronymic(e.target.value)}
                                    maxLength={100}
                                    disabled={saving}
                                />
                            </Form.Group>
                        </Col>

                        <Col xs={12}>
                            <Form.Group controlId="edit-user-email">
                                <Form.Label className="small fw-medium">
                                    Електронна пошта <span className="text-danger">*</span>
                                </Form.Label>
                                <Form.Control
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    required
                                    maxLength={255}
                                    disabled={saving || user.hasActiveInvitation}
                                />
                                {user.hasActiveInvitation && (
                                    <Form.Text className="text-warning-emphasis">
                                        Змінити email неможливо, доки є активне запрошення.
                                        Відкличте його в розділі «Запрошення» та створіть нове.
                                    </Form.Text>
                                )}
                            </Form.Group>
                        </Col>

                        {user.role === 'student' && (
                            <>
                                <Col md={5}>
                                    <Form.Group controlId="edit-user-student-number">
                                        <Form.Label className="small fw-medium">
                                            Номер студентського квитка{' '}
                                            <span className="text-danger">*</span>
                                        </Form.Label>
                                        <Form.Control
                                            type="text"
                                            value={studentNumber}
                                            onChange={(e) =>
                                                setStudentNumber(e.target.value)
                                            }
                                            required
                                            maxLength={64}
                                            disabled={saving}
                                        />
                                    </Form.Group>
                                </Col>
                                <Col md={7}>
                                    <Form.Label
                                        htmlFor="edit-user-group"
                                        className="small fw-medium"
                                    >
                                        Академічна група{' '}
                                        <span className="text-danger">*</span>
                                    </Form.Label>
                                    <SearchableTargetSelect
                                        id="edit-user-group"
                                        size="md"
                                        alwaysShowSearch
                                        options={groupSelectData.options}
                                        optionLabels={groupSelectData.labels}
                                        value={groupIdStr}
                                        placeholder="Оберіть академічну групу…"
                                        searchPlaceholder="Пошук за шифром групи, ОП, спеціальністю або кафедрою…"
                                        ariaLabel="Академічна група"
                                        disabled={saving}
                                        onChange={setGroupIdStr}
                                    />
                                    <Form.Text className="text-muted">
                                        Переведення можливе лише до активної академічної групи.
                                    </Form.Text>
                                </Col>
                            </>
                        )}

                        {user.role === 'supervisor' && (
                            <>
                                <Col xs={12}>
                                    <Form.Label
                                        htmlFor="edit-user-department"
                                        className="small fw-medium"
                                    >
                                        Кафедра <span className="text-danger">*</span>
                                    </Form.Label>
                                    <SearchableTargetSelect
                                        id="edit-user-department"
                                        size="md"
                                        alwaysShowSearch
                                        options={departmentSelectData.options}
                                        optionLabels={departmentSelectData.labels}
                                        value={orgUnitValue}
                                        placeholder="Оберіть кафедру…"
                                        searchPlaceholder="Пошук за назвою або скороченням кафедри…"
                                        ariaLabel="Кафедра наукового керівника"
                                        disabled={saving}
                                        onChange={setOrgUnitValue}
                                    />
                                </Col>
                                <Col md={4}>
                                    <Form.Group controlId="edit-user-sup-position">
                                        <Form.Label className="small fw-medium">
                                            Посада
                                        </Form.Label>
                                        <Form.Control
                                            type="text"
                                            value={position}
                                            onChange={(e) => setPosition(e.target.value)}
                                            placeholder="Напр., Доцент"
                                            maxLength={150}
                                            disabled={saving}
                                        />
                                    </Form.Group>
                                </Col>
                                <Col md={4}>
                                    <Form.Group controlId="edit-user-sup-degree">
                                        <Form.Label className="small fw-medium">
                                            Науковий ступінь
                                        </Form.Label>
                                        <Form.Control
                                            type="text"
                                            value={academicDegree}
                                            onChange={(e) =>
                                                setAcademicDegree(e.target.value)
                                            }
                                            placeholder="Напр., к.т.н."
                                            maxLength={150}
                                            disabled={saving}
                                        />
                                    </Form.Group>
                                </Col>
                                <Col md={4}>
                                    <Form.Group controlId="edit-user-sup-title">
                                        <Form.Label className="small fw-medium">
                                            Вчене звання
                                        </Form.Label>
                                        <Form.Control
                                            type="text"
                                            value={academicTitle}
                                            onChange={(e) =>
                                                setAcademicTitle(e.target.value)
                                            }
                                            placeholder="Напр., Професор"
                                            maxLength={150}
                                            disabled={saving}
                                        />
                                    </Form.Group>
                                </Col>
                            </>
                        )}

                        {user.role === 'admin' && (
                            <>
                                <Col md={7}>
                                    <Form.Label
                                        htmlFor="edit-user-admin-unit"
                                        className="small fw-medium"
                                    >
                                        Підрозділ адміністрування{' '}
                                        <span className="text-danger">*</span>
                                    </Form.Label>
                                    <SearchableTargetSelect
                                        id="edit-user-admin-unit"
                                        size="md"
                                        alwaysShowSearch
                                        options={adminUnitSelectData.options}
                                        optionLabels={adminUnitSelectData.labels}
                                        value={orgUnitValue}
                                        placeholder="Оберіть підрозділ…"
                                        searchPlaceholder="Пошук за назвою або скороченням підрозділу…"
                                        ariaLabel="Підрозділ адміністрування"
                                        disabled={saving}
                                        onChange={setOrgUnitValue}
                                    />
                                </Col>
                                <Col md={5}>
                                    <Form.Group controlId="edit-user-admin-position">
                                        <Form.Label className="small fw-medium">
                                            Посада
                                        </Form.Label>
                                        <Form.Control
                                            type="text"
                                            value={position}
                                            onChange={(e) => setPosition(e.target.value)}
                                            placeholder="Напр., Заступник декана"
                                            maxLength={150}
                                            disabled={saving}
                                        />
                                    </Form.Group>
                                </Col>
                            </>
                        )}
                    </Row>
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
                                <Spinner size="sm" className="me-1" />
                                Збереження…
                            </>
                        ) : (
                            'Зберегти зміни'
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}
