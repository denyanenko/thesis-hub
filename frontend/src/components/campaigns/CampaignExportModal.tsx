import { useId, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import {
    campaignExportOptionsKey,
    exportCampaignXlsx,
    fetchCampaignExportOptions,
    type ExportColumnKey,
    type ExportGroupBy,
    type ExportPresetKey,
    type ExportTopicFilter,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';

interface CampaignExportModalProps {
    campaignId: number;
    onHide: () => void;
}

const TOPIC_FILTER_OPTIONS: Array<{ value: ExportTopicFilter; label: string }> = [
    { value: 'all_participants', label: 'Усі допущені учасники кампанії' },
    { value: 'assigned_only', label: 'Лише студенти із закріпленим керівником' },
    { value: 'approved_only', label: 'Лише із затвердженою темою (для наказу)' },
    { value: 'pending_topic', label: 'Лише теми, що очікують затвердження' },
];

export default function CampaignExportModal({
    campaignId,
    onHide,
}: CampaignExportModalProps) {
    const formId = useId();
    const {
        data: options,
        isLoading,
        error: loadError,
    } = useQuery({
        queryKey: campaignExportOptionsKey(campaignId),
        queryFn: () => fetchCampaignExportOptions(campaignId),
    });

    const [presetOverride, setPresetOverride] =
        useState<ExportPresetKey | null>(null);
    const [groupByOverride, setGroupByOverride] =
        useState<ExportGroupBy | null>(null);
    const [topicFilter, setTopicFilter] =
        useState<ExportTopicFilter>('all_participants');
    const [selectedColumnsOverride, setSelectedColumnsOverride] = useState<
        ExportColumnKey[] | null
    >(null);
    const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);
    const [selectedDepartmentIds, setSelectedDepartmentIds] = useState<number[]>(
        [],
    );
    const [includeTitleHeader, setIncludeTitleHeader] = useState(true);
    const [includeSummarySheet, setIncludeSummarySheet] = useState(true);

    const [exporting, setExporting] = useState(false);
    const [exportError, setExportError] = useState<string | null>(null);

    const defaultPresetObj = useMemo(() => {
        if (!options) return null;
        return (
            options.presets.find((p) => p.key === 'order_topics') ??
            options.presets[0] ??
            null
        );
    }, [options]);

    const preset: ExportPresetKey =
        presetOverride ?? defaultPresetObj?.key ?? 'order_topics';

    const groupBy: ExportGroupBy = useMemo(() => {
        if (groupByOverride) return groupByOverride;
        if (!options) return 'group';
        return (
            options.availableGroupBy.find((g) => g.value === 'group')?.value ??
            options.availableGroupBy[0]?.value ??
            'single'
        );
    }, [groupByOverride, options]);

    const selectedColumns: ExportColumnKey[] = useMemo(() => {
        if (selectedColumnsOverride) return selectedColumnsOverride;
        if (!options) return [];
        if (defaultPresetObj && defaultPresetObj.columns.length > 0) {
            return defaultPresetObj.columns;
        }
        return options.columns.map((c) => c.key);
    }, [selectedColumnsOverride, options, defaultPresetObj]);

    const handlePresetChange = (nextPreset: ExportPresetKey) => {
        setPresetOverride(nextPreset);
        const found = options?.presets.find((p) => p.key === nextPreset);
        if (found && found.columns.length > 0) {
            setSelectedColumnsOverride(found.columns);
        }
        if (nextPreset === 'order_topics') {
            setTopicFilter('approved_only');
        } else if (nextPreset === 'full_report') {
            setTopicFilter('all_participants');
        }
    };

    const toggleColumn = (colKey: ExportColumnKey) => {
        setPresetOverride('custom');
        setSelectedColumnsOverride((prev) => {
            const base = prev ?? selectedColumns;
            return base.includes(colKey)
                ? base.filter((k) => k !== colKey)
                : [...base, colKey];
        });
    };

    const toggleGroupId = (id: number) => {
        setSelectedGroupIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
        );
    };

    const toggleDepartmentId = (id: number) => {
        setSelectedDepartmentIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
        );
    };

    const orderedSelectedColumns = useMemo(() => {
        if (!options) return selectedColumns;
        const selectedSet = new Set(selectedColumns);
        return options.columns
            .map((c) => c.key)
            .filter((key) => selectedSet.has(key));
    }, [options, selectedColumns]);

    const handleDownload = async (e: React.FormEvent) => {
        e.preventDefault();
        setExportError(null);
        if (orderedSelectedColumns.length === 0) {
            setExportError('Оберіть принаймні одну колонку для експорту.');
            return;
        }

        setExporting(true);
        try {
            await exportCampaignXlsx(campaignId, {
                preset,
                groupBy,
                topicFilter,
                columns: orderedSelectedColumns,
                groupIds:
                    selectedGroupIds.length > 0 ? selectedGroupIds : undefined,
                departmentIds:
                    selectedDepartmentIds.length > 0
                        ? selectedDepartmentIds
                        : undefined,
                includeTitleHeader,
                includeSummarySheet,
            });
            onHide();
        } catch (err) {
            setExportError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося сформувати Excel-файл. Спробуйте ще раз.',
            );
        } finally {
            setExporting(false);
        }
    };

    return (
        <Modal
            show
            onHide={() => !exporting && onHide()}
            size="lg"
            centered
            scrollable
        >
            <Modal.Header closeButton={!exporting}>
                <Modal.Title className="fs-5">
                    <i className="bi bi-file-earmark-spreadsheet me-2 text-success" />
                    Експорт даних кампанії в Excel (.xlsx)
                </Modal.Title>
            </Modal.Header>

            <Modal.Body>
                <Form id={formId} onSubmit={handleDownload}>
                    {exportError && (
                        <Alert
                            variant="danger"
                            dismissible
                            onClose={() => setExportError(null)}
                            className="py-2 small"
                        >
                            {exportError}
                        </Alert>
                    )}

                    {isLoading ? (
                        <div className="text-center py-4">
                            <Spinner animation="border" size="sm" className="me-2" />
                            Завантаження параметрів експорту…
                        </div>
                    ) : loadError || !options ? (
                        <Alert variant="danger" className="mb-0">
                            {loadError instanceof ApiError
                                ? loadError.message
                                : 'Не вдалося завантажити налаштування експорту.'}
                        </Alert>
                    ) : (
                        <div className="d-flex flex-column gap-3">
                            {/* Коротка статистика */}
                            <div className="d-flex flex-wrap gap-2">
                                <Badge bg="light" text="dark" className="border fw-normal">
                                    Учасників: <strong>{options.counts.totalParticipants}</strong>
                                </Badge>
                                <Badge bg="light" text="dark" className="border fw-normal">
                                    Із керівником:{' '}
                                    <strong>{options.counts.assignedCount}</strong>
                                </Badge>
                                <Badge bg="success" className="bg-opacity-10 text-success border fw-normal">
                                    Тем затверджено:{' '}
                                    <strong>{options.counts.approvedTopicsCount}</strong>
                                </Badge>
                                {options.counts.pendingTopicsCount > 0 && (
                                    <Badge
                                        bg="warning"
                                        text="dark"
                                        className="bg-opacity-25 border fw-normal"
                                    >
                                        Очікують затвердження:{' '}
                                        <strong>{options.counts.pendingTopicsCount}</strong>
                                    </Badge>
                                )}
                            </div>

                            {/* Шаблон (пресет) */}
                            <div>
                                <div className="fw-semibold small mb-2">
                                    1. Шаблон таблиці
                                </div>
                                <Row className="g-2">
                                    {options.presets.map((p) => {
                                        const active = preset === p.key;
                                        return (
                                            <Col md={4} key={p.key}>
                                                <button
                                                    type="button"
                                                    onClick={() => handlePresetChange(p.key)}
                                                    className={`w-100 h-100 text-start p-2 px-3 rounded-3 border ${
                                                        active
                                                            ? 'border-primary bg-primary bg-opacity-10'
                                                            : 'bg-white'
                                                    }`}
                                                >
                                                    <div className="fw-semibold small">
                                                        {p.label}
                                                    </div>
                                                    <div
                                                        className="text-muted mt-1"
                                                        style={{ fontSize: '0.78rem' }}
                                                    >
                                                        {p.description}
                                                    </div>
                                                </button>
                                            </Col>
                                        );
                                    })}
                                </Row>
                            </div>

                            {/* Розбиття на аркуші та фільтр */}
                            <Row className="g-3">
                                <Col md={6}>
                                    <Form.Group controlId="export-group-by">
                                        <Form.Label className="fw-semibold small">
                                            2. Розбиття на аркуші (сторінки)
                                        </Form.Label>
                                        <Form.Select
                                            size="sm"
                                            value={groupBy}
                                            onChange={(e) =>
                                                setGroupByOverride(
                                                    e.target.value as ExportGroupBy,
                                                )
                                            }
                                        >
                                            {options.availableGroupBy.map((item) => (
                                                <option key={item.value} value={item.value}>
                                                    {item.label}
                                                </option>
                                            ))}
                                        </Form.Select>
                                        <Form.Text className="text-muted">
                                            Набір варіантів автоматично адаптований до рівня
                                            підрозділу кампанії.
                                        </Form.Text>
                                    </Form.Group>
                                </Col>

                                <Col md={6}>
                                    <Form.Group controlId="export-topic-filter">
                                        <Form.Label className="fw-semibold small">
                                            3. Кого включити до таблиці
                                        </Form.Label>
                                        <Form.Select
                                            size="sm"
                                            value={topicFilter}
                                            onChange={(e) =>
                                                setTopicFilter(
                                                    e.target.value as ExportTopicFilter,
                                                )
                                            }
                                        >
                                            {TOPIC_FILTER_OPTIONS.map((opt) => (
                                                <option key={opt.value} value={opt.value}>
                                                    {opt.label}
                                                </option>
                                            ))}
                                        </Form.Select>
                                    </Form.Group>
                                </Col>
                            </Row>

                            {/* Фільтр за кафедрами (якщо їх більше 1) */}
                            {options.departments.length > 1 && (
                                <div className="border rounded-3 p-3 bg-light bg-opacity-50">
                                    <div className="d-flex align-items-center justify-content-between mb-2">
                                        <span className="fw-semibold small">
                                            Фільтр за кафедрами{' '}
                                            <span className="text-muted fw-normal">
                                                (якщо не обрано жодної — експортуються всі)
                                            </span>
                                        </span>
                                        {selectedDepartmentIds.length > 0 && (
                                            <Button
                                                variant="link"
                                                size="sm"
                                                className="p-0 text-decoration-none"
                                                onClick={() => setSelectedDepartmentIds([])}
                                            >
                                                Скинути
                                            </Button>
                                        )}
                                    </div>
                                    <div className="d-flex flex-wrap gap-2">
                                        {options.departments.map((dept) => (
                                            <Form.Check
                                                key={dept.id}
                                                type="checkbox"
                                                id={`export-dept-${dept.id}`}
                                                checked={selectedDepartmentIds.includes(
                                                    dept.id,
                                                )}
                                                onChange={() => toggleDepartmentId(dept.id)}
                                                label={
                                                    <span className="small">
                                                        {dept.shortName || dept.name}
                                                    </span>
                                                }
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Фільтр за групами (якщо їх більше 1) */}
                            {options.groups.length > 1 && (
                                <div className="border rounded-3 p-3 bg-light bg-opacity-50">
                                    <div className="d-flex align-items-center justify-content-between mb-2">
                                        <span className="fw-semibold small">
                                            Фільтр за групами{' '}
                                            <span className="text-muted fw-normal">
                                                (порожньо — усі підключені групи)
                                            </span>
                                        </span>
                                        {selectedGroupIds.length > 0 && (
                                            <Button
                                                variant="link"
                                                size="sm"
                                                className="p-0 text-decoration-none"
                                                onClick={() => setSelectedGroupIds([])}
                                            >
                                                Скинути
                                            </Button>
                                        )}
                                    </div>
                                    <div
                                        className="d-flex flex-wrap gap-3"
                                        style={{ maxHeight: '110px', overflowY: 'auto' }}
                                    >
                                        {options.groups.map((g) => (
                                            <Form.Check
                                                key={g.id}
                                                type="checkbox"
                                                id={`export-group-${g.id}`}
                                                checked={selectedGroupIds.includes(g.id)}
                                                onChange={() => toggleGroupId(g.id)}
                                                label={
                                                    <span className="small">{g.name}</span>
                                                }
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Колонки */}
                            <div className="border rounded-3 p-3">
                                <div className="d-flex align-items-center justify-content-between mb-2">
                                    <span className="fw-semibold small">
                                        4. Колонки у файлі ({orderedSelectedColumns.length} із{' '}
                                        {options.columns.length})
                                    </span>
                                    <div className="d-flex gap-2">
                                        <Button
                                            type="button"
                                            variant="link"
                                            size="sm"
                                            className="p-0 text-decoration-none"
                                            onClick={() => {
                                                setPresetOverride('custom');
                                                setSelectedColumnsOverride(
                                                    options.columns.map((c) => c.key),
                                                );
                                            }}
                                        >
                                            Обрати всі
                                        </Button>
                                    </div>
                                </div>
                                <Row className="g-1">
                                    {options.columns.map((col) => (
                                        <Col sm={6} key={col.key}>
                                            <Form.Check
                                                type="checkbox"
                                                id={`export-col-${col.key}`}
                                                checked={selectedColumns.includes(col.key)}
                                                onChange={() => toggleColumn(col.key)}
                                                label={
                                                    <span className="small">{col.label}</span>
                                                }
                                            />
                                        </Col>
                                    ))}
                                </Row>
                            </div>

                            {/* Додаткові параметри */}
                            <div className="d-flex flex-column gap-2">
                                <Form.Check
                                    type="switch"
                                    id="export-title-header"
                                    label="Додати шапку документа (назва кампанії, навчальний рік, дата формування) на кожному аркуші"
                                    checked={includeTitleHeader}
                                    onChange={(e) =>
                                        setIncludeTitleHeader(e.target.checked)
                                    }
                                />
                                <Form.Check
                                    type="switch"
                                    id="export-summary-sheet"
                                    label="Додати перший підсумковий аркуш «Зведення» зі статистикою по групах / кафедрах"
                                    checked={includeSummarySheet}
                                    onChange={(e) =>
                                        setIncludeSummarySheet(e.target.checked)
                                    }
                                />
                            </div>
                        </div>
                    )}
                </Form>
            </Modal.Body>

            <Modal.Footer>
                <Button
                    variant="outline-secondary"
                    onClick={onHide}
                    disabled={exporting}
                >
                    Закрити
                </Button>
                <Button
                    type="submit"
                    form={formId}
                    variant="success"
                    disabled={
                        exporting ||
                        isLoading ||
                        !options ||
                        orderedSelectedColumns.length === 0
                    }
                >
                    {exporting ? (
                        <>
                            <Spinner size="sm" className="me-2" />
                            Формування файлу…
                        </>
                    ) : (
                        <>
                            <i className="bi bi-download me-1" />
                            Завантажити .xlsx
                        </>
                    )}
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
