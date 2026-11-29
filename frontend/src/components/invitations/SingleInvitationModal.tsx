import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import type { UserRole } from '../../api/auth';
import {
    createInvitation,
    type CreateInvitationPayload,
    type InvitationCatalog,
    type InvitationListItem,
} from '../../api/invitations';
import {
    DEGREE_LEVEL_LABELS,
    SUPERADMIN_LABEL,
    USER_ROLE_LABELS,
} from './invitationLabels';
import SearchableTargetSelect, {
    type SelectOptionItem,
} from './SearchableTargetSelect';

interface SingleInvitationModalProps {
    show: boolean;
    catalog: InvitationCatalog | undefined;
    defaultRole?: UserRole;
    onHide: () => void;
    onCreated: (created: InvitationListItem) => void;
}

interface SingleFormValues {
    email: string;
    lastName: string;
    firstName: string;
    patronymic: string;
    studentNumber: string;
    groupId: string;
    orgUnitId: string;
    position: string;
    academicDegree: string;
    academicTitle: string;
}

const ROLES: UserRole[] = ['student', 'supervisor', 'admin'];

function getDefaultScopeFields(
    targetRole: UserRole,
    catalog: InvitationCatalog | undefined,
): { groupId: string; orgUnitId: string } {
    if (!catalog) {
        return { groupId: '', orgUnitId: '' };
    }
    if (targetRole === 'student') {
        return {
            groupId:
                catalog.groups.length === 1 ? String(catalog.groups[0].id) : '',
            orgUnitId: '',
        };
    }
    if (targetRole === 'supervisor') {
        return {
            groupId: '',
            orgUnitId:
                catalog.departments.length === 1
                    ? String(catalog.departments[0].id)
                    : '',
        };
    }
    return {
        groupId: '',
        orgUnitId: catalog.isSuperAdmin
            ? '__superadmin__'
            : catalog.orgUnits.length === 1
              ? String(catalog.orgUnits[0].id)
              : '',
    };
}

export default function SingleInvitationModal({
    show,
    catalog,
    defaultRole = 'student',
    onHide,
    onCreated,
}: SingleInvitationModalProps) {
    const [role, setRole] = useState<UserRole>(defaultRole);
    const [serverError, setServerError] = useState<string | null>(null);

    const {
        control,
        register,
        handleSubmit,
        reset,
        setValue,
        formState: { errors, isSubmitting },
    } = useForm<SingleFormValues>({
        defaultValues: {
            email: '',
            lastName: '',
            firstName: '',
            patronymic: '',
            studentNumber: '',
            groupId: '',
            orgUnitId: '',
            position: '',
            academicDegree: '',
            academicTitle: '',
        },
    });

    const groupSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        for (const g of catalog?.groups ?? []) {
            const degreeLabel = DEGREE_LEVEL_LABELS[g.degreeLevel];
            const label = `${g.name} — ${g.educationalProgramName} (${degreeLabel})`;
            const val = String(g.id);
            options.push({
                value: val,
                label,
                searchText: `${g.name} ${g.educationalProgramName} ${degreeLabel} ${g.departmentName} ${g.departmentShortName ?? ''} ${g.orgPath}`.toLowerCase(),
            });
            labels.set(val, label);
        }
        return { options, labels };
    }, [catalog]);

    const departmentSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        for (const d of catalog?.departments ?? []) {
            const label = `${d.name}${d.shortName ? ` (${d.shortName})` : ''} — ${d.orgPath}`;
            const val = String(d.id);
            options.push({
                value: val,
                label,
                searchText: `${d.name} ${d.shortName ?? ''} ${d.orgPath}`.toLowerCase(),
            });
            labels.set(val, label);
        }
        return { options, labels };
    }, [catalog]);

    const adminUnitSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        if (catalog?.isSuperAdmin) {
            options.push({
                value: '__superadmin__',
                label: SUPERADMIN_LABEL,
                searchText: `${SUPERADMIN_LABEL} superadmin університет головний адміністратор`.toLowerCase(),
            });
            labels.set('__superadmin__', SUPERADMIN_LABEL);
        }
        for (const u of catalog?.orgUnits ?? []) {
            const label = `${u.orgPath} — ${u.name}`;
            const val = String(u.id);
            options.push({
                value: val,
                label,
                searchText: `${u.orgPath} ${u.name} ${u.shortName ?? ''}`.toLowerCase(),
            });
            labels.set(val, label);
        }
        return { options, labels };
    }, [catalog]);

    const handleModalEnter = () => {
        setRole(defaultRole);
        setServerError(null);
        const defaults = getDefaultScopeFields(defaultRole, catalog);
        reset({
            email: '',
            lastName: '',
            firstName: '',
            patronymic: '',
            studentNumber: '',
            groupId: defaults.groupId,
            orgUnitId: defaults.orgUnitId,
            position: '',
            academicDegree: '',
            academicTitle: '',
        });
    };

    const handleRoleChange = (nextRole: UserRole) => {
        setRole(nextRole);
        setServerError(null);
        const defaults = getDefaultScopeFields(nextRole, catalog);
        setValue('groupId', defaults.groupId, { shouldValidate: false });
        setValue('orgUnitId', defaults.orgUnitId, { shouldValidate: false });
    };

    const onSubmit = async (values: SingleFormValues) => {
        setServerError(null);

        const payload: CreateInvitationPayload = {
            role,
            email: values.email.trim(),
            lastName: values.lastName.trim(),
            firstName: values.firstName.trim(),
            patronymic: values.patronymic.trim() || null,
        };

        if (role === 'student') {
            payload.studentNumber = values.studentNumber.trim();
            payload.groupId = values.groupId ? Number(values.groupId) : null;
        } else if (role === 'supervisor') {
            payload.orgUnitId = values.orgUnitId
                ? Number(values.orgUnitId)
                : null;
            payload.position = values.position.trim() || null;
            payload.academicDegree = values.academicDegree.trim() || null;
            payload.academicTitle = values.academicTitle.trim() || null;
        } else {
            payload.orgUnitId =
                values.orgUnitId && values.orgUnitId !== '__superadmin__'
                    ? Number(values.orgUnitId)
                    : null;
            payload.position = values.position.trim() || null;
        }

        try {
            const created = await createInvitation(payload);
            onCreated(created);
            onHide();
        } catch (err: unknown) {
            setServerError(
                err instanceof Error
                    ? err.message
                    : 'Не вдалося створити запрошення',
            );
        }
    };

    return (
        <Modal
            show={show}
            onHide={onHide}
            onEnter={handleModalEnter}
            size="lg"
            centered
            enforceFocus={false}
        >
            <Modal.Header closeButton>
                <Modal.Title className="h5">
                    <i className="bi bi-person-plus me-2 text-primary" />
                    Запросити користувача
                </Modal.Title>
            </Modal.Header>

            <Form onSubmit={handleSubmit(onSubmit)} noValidate>
                <Modal.Body>
                    <div className="mb-3">
                        <Form.Label className="d-block small text-muted mb-1">
                            Роль користувача
                        </Form.Label>
                        <ButtonGroup className="w-100 flex-wrap">
                            {ROLES.map((item) => (
                                <Button
                                    key={item}
                                    type="button"
                                    variant={
                                        role === item
                                            ? 'primary'
                                            : 'outline-primary'
                                    }
                                    onClick={() => handleRoleChange(item)}
                                >
                                    {USER_ROLE_LABELS[item]}
                                </Button>
                            ))}
                        </ButtonGroup>
                    </div>

                    {serverError && (
                        <Alert variant="danger" className="py-2 small">
                            {serverError}
                        </Alert>
                    )}

                    <Row className="g-3">
                        <Col xs={12}>
                            <Form.Group controlId="single-invite-email">
                                <Form.Label>
                                    Електронна пошта{' '}
                                    <span className="text-danger">*</span>
                                </Form.Label>
                                <Form.Control
                                    type="email"
                                    placeholder="user@kpi.ua"
                                    isInvalid={!!errors.email}
                                    {...register('email', {
                                        required: 'Вкажіть електронну пошту',
                                        pattern: {
                                            value: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
                                            message:
                                                'Вкажіть коректну електронну пошту',
                                        },
                                    })}
                                />
                                <Form.Control.Feedback type="invalid">
                                    {errors.email?.message}
                                </Form.Control.Feedback>
                            </Form.Group>
                        </Col>

                        <Col md={4}>
                            <Form.Group controlId="single-invite-lastname">
                                <Form.Label>
                                    Прізвище{' '}
                                    <span className="text-danger">*</span>
                                </Form.Label>
                                <Form.Control
                                    placeholder="Іваненко"
                                    isInvalid={!!errors.lastName}
                                    {...register('lastName', {
                                        required: 'Вкажіть прізвище',
                                        maxLength: {
                                            value: 100,
                                            message: 'Максимум 100 символів',
                                        },
                                    })}
                                />
                                <Form.Control.Feedback type="invalid">
                                    {errors.lastName?.message}
                                </Form.Control.Feedback>
                            </Form.Group>
                        </Col>

                        <Col md={4}>
                            <Form.Group controlId="single-invite-firstname">
                                <Form.Label>
                                    Імʼя <span className="text-danger">*</span>
                                </Form.Label>
                                <Form.Control
                                    placeholder="Іван"
                                    isInvalid={!!errors.firstName}
                                    {...register('firstName', {
                                        required: 'Вкажіть імʼя',
                                        maxLength: {
                                            value: 100,
                                            message: 'Максимум 100 символів',
                                        },
                                    })}
                                />
                                <Form.Control.Feedback type="invalid">
                                    {errors.firstName?.message}
                                </Form.Control.Feedback>
                            </Form.Group>
                        </Col>

                        <Col md={4}>
                            <Form.Group controlId="single-invite-patronymic">
                                <Form.Label>По батькові</Form.Label>
                                <Form.Control
                                    placeholder="Іванович"
                                    isInvalid={!!errors.patronymic}
                                    {...register('patronymic', {
                                        maxLength: {
                                            value: 100,
                                            message: 'Максимум 100 символів',
                                        },
                                    })}
                                />
                                <Form.Control.Feedback type="invalid">
                                    {errors.patronymic?.message}
                                </Form.Control.Feedback>
                            </Form.Group>
                        </Col>

                        {role === 'student' && (
                            <>
                                <Col md={5}>
                                    <Form.Group controlId="single-invite-student-number">
                                        <Form.Label>
                                            Номер студентського{' '}
                                            <span className="text-danger">
                                                *
                                            </span>
                                        </Form.Label>
                                        <Form.Control
                                            placeholder="КВ12345678"
                                            isInvalid={!!errors.studentNumber}
                                            {...register('studentNumber', {
                                                validate: (v) =>
                                                    role !== 'student' ||
                                                    v.trim().length > 0 ||
                                                    'Вкажіть номер студентського',
                                            })}
                                        />
                                        <Form.Control.Feedback type="invalid">
                                            {errors.studentNumber?.message}
                                        </Form.Control.Feedback>
                                    </Form.Group>
                                </Col>

                                <Col md={7}>
                                    <Form.Group controlId="single-invite-group">
                                        <Form.Label>
                                            Академічна група{' '}
                                            <span className="text-danger">
                                                *
                                            </span>
                                        </Form.Label>
                                        <Controller
                                            control={control}
                                            name="groupId"
                                            rules={{
                                                validate: (v) =>
                                                    role !== 'student' ||
                                                    v.length > 0 ||
                                                    'Оберіть академічну групу',
                                            }}
                                            render={({ field }) => (
                                                <SearchableTargetSelect
                                                    id="single-invite-group"
                                                    size="md"
                                                    alwaysShowSearch
                                                    isInvalid={!!errors.groupId}
                                                    disabled={isSubmitting}
                                                    options={groupSelectData.options}
                                                    optionLabels={groupSelectData.labels}
                                                    value={field.value}
                                                    placeholder="— Оберіть групу —"
                                                    searchPlaceholder="Пошук групи за шифром, ОП або кафедрою…"
                                                    ariaLabel="Академічна група"
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        />
                                        {errors.groupId && (
                                            <div className="invalid-feedback d-block">
                                                {errors.groupId.message}
                                            </div>
                                        )}
                                    </Form.Group>
                                </Col>
                            </>
                        )}

                        {role === 'supervisor' && (
                            <>
                                <Col xs={12}>
                                    <Form.Group controlId="single-invite-department">
                                        <Form.Label>
                                            Кафедра{' '}
                                            <span className="text-danger">
                                                *
                                            </span>
                                        </Form.Label>
                                        <Controller
                                            control={control}
                                            name="orgUnitId"
                                            rules={{
                                                validate: (v) =>
                                                    role !== 'supervisor' ||
                                                    (v.length > 0 &&
                                                        v !== '__superadmin__') ||
                                                    'Оберіть кафедру',
                                            }}
                                            render={({ field }) => (
                                                <SearchableTargetSelect
                                                    id="single-invite-department"
                                                    size="md"
                                                    alwaysShowSearch
                                                    isInvalid={!!errors.orgUnitId}
                                                    disabled={isSubmitting}
                                                    options={departmentSelectData.options}
                                                    optionLabels={departmentSelectData.labels}
                                                    value={field.value}
                                                    placeholder="— Оберіть кафедру —"
                                                    searchPlaceholder="Пошук кафедри за назвою, абревіатурою або факультетом…"
                                                    ariaLabel="Кафедра"
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        />
                                        {errors.orgUnitId && (
                                            <div className="invalid-feedback d-block">
                                                {errors.orgUnitId.message}
                                            </div>
                                        )}
                                    </Form.Group>
                                </Col>

                                <Col md={4}>
                                    <Form.Group controlId="single-invite-sup-position">
                                        <Form.Label>Посада</Form.Label>
                                        <Form.Control
                                            placeholder="Доцент"
                                            {...register('position')}
                                        />
                                    </Form.Group>
                                </Col>

                                <Col md={4}>
                                    <Form.Group controlId="single-invite-degree">
                                        <Form.Label>
                                            Науковий ступінь
                                        </Form.Label>
                                        <Form.Control
                                            placeholder="к.т.н. / PhD"
                                            {...register('academicDegree')}
                                        />
                                    </Form.Group>
                                </Col>

                                <Col md={4}>
                                    <Form.Group controlId="single-invite-title">
                                        <Form.Label>Вчене звання</Form.Label>
                                        <Form.Control
                                            placeholder="доцент / професор"
                                            {...register('academicTitle')}
                                        />
                                    </Form.Group>
                                </Col>
                            </>
                        )}

                        {role === 'admin' && (
                            <>
                                <Col md={7}>
                                    <Form.Group controlId="single-invite-orgunit">
                                        <Form.Label>
                                            Структурний підрозділ{' '}
                                            {!catalog?.isSuperAdmin && (
                                                <span className="text-danger">
                                                    *
                                                </span>
                                            )}
                                        </Form.Label>
                                        <Controller
                                            control={control}
                                            name="orgUnitId"
                                            rules={{
                                                validate: (v) => {
                                                    if (role !== 'admin') {
                                                        return true;
                                                    }
                                                    if (catalog?.isSuperAdmin) {
                                                        return true;
                                                    }
                                                    return (
                                                        (v.length > 0 &&
                                                            v !==
                                                                '__superadmin__') ||
                                                        'Оберіть підрозділ'
                                                    );
                                                },
                                            }}
                                            render={({ field }) => (
                                                <SearchableTargetSelect
                                                    id="single-invite-orgunit"
                                                    size="md"
                                                    alwaysShowSearch
                                                    isInvalid={!!errors.orgUnitId}
                                                    disabled={isSubmitting}
                                                    options={adminUnitSelectData.options}
                                                    optionLabels={adminUnitSelectData.labels}
                                                    value={field.value}
                                                    placeholder="— Оберіть підрозділ —"
                                                    searchPlaceholder="Пошук підрозділу за назвою або шляхом…"
                                                    ariaLabel="Структурний підрозділ"
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        />
                                        {errors.orgUnitId && (
                                            <div className="invalid-feedback d-block">
                                                {errors.orgUnitId.message}
                                            </div>
                                        )}
                                    </Form.Group>
                                </Col>

                                <Col md={5}>
                                    <Form.Group controlId="single-invite-admin-position">
                                        <Form.Label>Посада</Form.Label>
                                        <Form.Control
                                            placeholder="Заступник декана"
                                            {...register('position')}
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
                        disabled={isSubmitting}
                    >
                        Скасувати
                    </Button>
                    <Button type="submit" disabled={isSubmitting}>
                        {isSubmitting ? (
                            <>
                                <Spinner
                                    size="sm"
                                    className="me-2"
                                    aria-hidden="true"
                                />
                                Надсилання…
                            </>
                        ) : (
                            <>
                                <i className="bi bi-send me-1" />
                                Надіслати запрошення
                            </>
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}
