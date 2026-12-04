import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { eq, inArray, or } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import { DRIZZLE, type DrizzleDB } from '../database/database.constants.js';
import {
  campaignGroups,
  campaignStudentOverrides,
  educationalPrograms,
  groups,
  orgUnits,
  specialties,
  students,
  supervisors,
  theses,
  thesisCampaigns,
  users,
} from '../database/schema.js';
import type { DegreeLevel } from '../educational-programs/educational-programs.types.js';
import { OrgScopeService } from '../org-units/org-scope.service.js';
import type { OrgUnitType } from '../org-units/org-units.types.js';
import { compareUk, type OrgUnitCompact } from './campaigns.helpers.js';
import type { ThesisStatus } from './campaigns.types.js';
import type {
  ExportCampaignXlsxDto,
  ExportColumnKey,
  ExportGroupBy,
  ExportPresetKey,
  ExportTopicFilter,
} from './dto/export-campaign.dto.js';

export interface ExportColumnMeta {
  key: ExportColumnKey;
  label: string;
  width: number;
  wrap?: boolean;
  align?: 'left' | 'center' | 'right';
}

export interface CampaignExportOptionsResponse {
  campaignId: number;
  campaignName: string;
  academicYear: string;
  requireEnglishTitle: boolean;
  orgUnitType: OrgUnitType;
  availableGroupBy: Array<{ value: ExportGroupBy; label: string }>;
  presets: Array<{
    key: ExportPresetKey;
    label: string;
    description: string;
    columns: ExportColumnKey[];
  }>;
  columns: Array<{ key: ExportColumnKey; label: string }>;
  groups: Array<{
    id: number;
    name: string;
    departmentId: number;
    departmentName: string;
  }>;
  departments: Array<{
    id: number;
    name: string;
    shortName: string | null;
  }>;
  counts: {
    totalParticipants: number;
    assignedCount: number;
    approvedTopicsCount: number;
    pendingTopicsCount: number;
  };
}

const COLUMN_CATALOG: Record<ExportColumnKey, ExportColumnMeta> = {
  index: { key: 'index', label: '№ з/п', width: 7, align: 'center' },
  studentFullName: {
    key: 'studentFullName',
    label: 'ПІБ студента',
    width: 28,
    wrap: true,
  },
  studentNumber: {
    key: 'studentNumber',
    label: '№ студ. квитка',
    width: 16,
    align: 'center',
  },
  studentEmail: { key: 'studentEmail', label: 'Email студента', width: 26 },
  groupName: {
    key: 'groupName',
    label: 'Група',
    width: 13,
    align: 'center',
  },
  degreeLevel: {
    key: 'degreeLevel',
    label: 'Освітній рівень',
    width: 16,
    align: 'center',
  },
  specialty: {
    key: 'specialty',
    label: 'Спеціальність',
    width: 30,
    wrap: true,
  },
  educationalProgram: {
    key: 'educationalProgram',
    label: 'Освітня програма',
    width: 30,
    wrap: true,
  },
  departmentName: {
    key: 'departmentName',
    label: 'Кафедра',
    width: 28,
    wrap: true,
  },
  facultyName: {
    key: 'facultyName',
    label: 'Факультет / інститут',
    width: 28,
    wrap: true,
  },
  titleUk: {
    key: 'titleUk',
    label: 'Тема роботи (укр.)',
    width: 44,
    wrap: true,
  },
  titleEn: {
    key: 'titleEn',
    label: 'Тема роботи (англ.)',
    width: 44,
    wrap: true,
  },
  topicApprovalStatus: {
    key: 'topicApprovalStatus',
    label: 'Статус теми',
    width: 20,
    align: 'center',
  },
  thesisStatus: {
    key: 'thesisStatus',
    label: 'Статус роботи',
    width: 22,
    align: 'center',
  },
  supervisorFullName: {
    key: 'supervisorFullName',
    label: 'Науковий керівник',
    width: 28,
    wrap: true,
  },
  supervisorCredentials: {
    key: 'supervisorCredentials',
    label: 'Ступінь, звання, посада керівника',
    width: 32,
    wrap: true,
  },
  supervisorDepartment: {
    key: 'supervisorDepartment',
    label: 'Кафедра керівника',
    width: 26,
    wrap: true,
  },
  supervisorEmail: {
    key: 'supervisorEmail',
    label: 'Email керівника',
    width: 26,
  },
  deadlinesMetPercent: {
    key: 'deadlinesMetPercent',
    label: 'Дедлайни вчасно (%)',
    width: 18,
    align: 'center',
  },
  defenseGrade: {
    key: 'defenseGrade',
    label: 'Оцінка захисту',
    width: 15,
    align: 'center',
  },
  assignedAt: {
    key: 'assignedAt',
    label: 'Дата закріплення',
    width: 17,
    align: 'center',
  },
  topicApprovedAt: {
    key: 'topicApprovedAt',
    label: 'Дата затвердження теми',
    width: 19,
    align: 'center',
  },
};

const DEGREE_LABELS_UK: Record<DegreeLevel, string> = {
  bachelor: 'Бакалавр',
  master: 'Магістр',
  phd: 'Доктор філософії (PhD)',
};

const THESIS_STATUS_LABELS_UK: Record<ThesisStatus, string> = {
  assigned: 'Керівника призначено',
  topic_submitted: 'Тему подано на розгляд',
  topic_approved: 'Тему затверджено',
  in_progress: 'Виконання роботи',
  ready_for_defense: 'Допущено до захисту',
  defended: 'Захищено',
  failed: 'Не захищено',
  withdrawn: 'Знято з участі',
};

const TOPIC_STATUS_LABELS_UK: Record<string, string> = {
  none: 'Не подано',
  pending: 'На розгляді',
  approved: 'Затверджено',
  rejected: 'На доопрацюванні',
};

interface ExportRecord {
  studentUserId: number;
  studentFullName: string;
  studentNumber: string;
  studentEmail: string;
  groupId: number | null;
  groupName: string;
  degreeLevel: string;
  specialty: string;
  educationalProgram: string;
  departmentId: number | null;
  departmentName: string;
  departmentShortName: string;
  facultyName: string;
  facultyShortName: string;
  hasThesis: boolean;
  thesisStatus: ThesisStatus | null;
  topicApprovalStatus: 'none' | 'pending' | 'approved' | 'rejected' | null;
  titleUk: string;
  titleEn: string;
  supervisorUserId: number | null;
  supervisorFullName: string;
  supervisorCredentials: string;
  supervisorDepartment: string;
  supervisorEmail: string;
  deadlinesMetPercent: number | null;
  defenseGrade: number | null;
  assignedAt: string;
  topicApprovedAt: string;
}

function formatFullName(u: {
  lastName: string;
  firstName: string;
  patronymic?: string | null;
}): string {
  return [u.lastName, u.firstName, u.patronymic]
    .filter((p): p is string => Boolean(p && p.trim()))
    .join(' ')
    .trim();
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('uk-UA', {
      timeZone: 'Europe/Kyiv',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned = raw
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = (cleaned || 'Аркуш').slice(0, 31).trim();
  if (!used.has(base.toLowerCase())) {
    used.add(base.toLowerCase());
    return base;
  }
  let counter = 2;
  while (counter < 1000) {
    const suffix = ` (${counter})`;
    const candidate = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
    counter += 1;
  }
  return `Аркуш_${used.size + 1}`;
}

export function resolvePresetColumns(
  preset: ExportPresetKey,
  requireEnglishTitle: boolean,
): ExportColumnKey[] {
  if (preset === 'order_topics') {
    const cols: ExportColumnKey[] = [
      'index',
      'studentFullName',
      'groupName',
      'titleUk',
    ];
    if (requireEnglishTitle) {
      cols.push('titleEn');
    }
    cols.push('supervisorFullName', 'supervisorCredentials');
    return cols;
  }
  const full: ExportColumnKey[] = [
    'index',
    'studentFullName',
    'studentNumber',
    'groupName',
    'specialty',
    'educationalProgram',
    'departmentName',
    'titleUk',
  ];
  if (requireEnglishTitle) {
    full.push('titleEn');
  }
  full.push(
    'topicApprovalStatus',
    'thesisStatus',
    'supervisorFullName',
    'supervisorCredentials',
    'supervisorDepartment',
    'deadlinesMetPercent',
    'defenseGrade',
  );
  return full;
}

@Injectable()
export class CampaignExportService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly scopeService: OrgScopeService,
  ) {}

  async getExportOptions(
    adminUserId: number,
    campaignId: number,
  ): Promise<CampaignExportOptionsResponse> {
    const { campaign, orgUnit, records, attachedGroups, departments } =
      await this.loadExportContext(adminUserId, campaignId);

    const availableGroupBy = this.buildAvailableGroupBy(orgUnit.unitType);
    const orderCols = resolvePresetColumns(
      'order_topics',
      campaign.requireEnglishTitle,
    );
    const fullCols = resolvePresetColumns(
      'full_report',
      campaign.requireEnglishTitle,
    );

    const assignedCount = records.filter(
      (r) => r.hasThesis && r.thesisStatus !== 'withdrawn',
    ).length;
    const approvedTopicsCount = records.filter(
      (r) =>
        r.hasThesis &&
        r.thesisStatus !== 'withdrawn' &&
        r.topicApprovalStatus === 'approved',
    ).length;
    const pendingTopicsCount = records.filter(
      (r) =>
        r.hasThesis &&
        r.thesisStatus !== 'withdrawn' &&
        r.topicApprovalStatus === 'pending',
    ).length;

    return {
      campaignId: campaign.id,
      campaignName: campaign.name,
      academicYear: campaign.academicYear,
      requireEnglishTitle: campaign.requireEnglishTitle,
      orgUnitType: orgUnit.unitType,
      availableGroupBy,
      presets: [
        {
          key: 'order_topics',
          label: 'Наказ про затвердження тем',
          description:
            'Оптимальний формат для офіційного наказу: ПІБ, група, тема (укр./англ.), керівник та його регалії.',
          columns: orderCols,
        },
        {
          key: 'full_report',
          label: 'Повний звіт кампанії',
          description:
            'Розширена відомість зі спеціальністю, ОП, кафедрою, статусами тем/робіт, % дедлайнів та оцінками.',
          columns: fullCols,
        },
        {
          key: 'custom',
          label: 'Власний набір колонок',
          description: 'Оберіть потрібні поля вручну.',
          columns: orderCols,
        },
      ],
      columns: Object.values(COLUMN_CATALOG).map((c) => ({
        key: c.key,
        label: c.label,
      })),
      groups: attachedGroups,
      departments,
      counts: {
        totalParticipants: records.length,
        assignedCount,
        approvedTopicsCount,
        pendingTopicsCount,
      },
    };
  }

  async generateXlsx(
    adminUserId: number,
    campaignId: number,
    dto: ExportCampaignXlsxDto,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const { campaign, orgUnit, records } = await this.loadExportContext(
      adminUserId,
      campaignId,
    );

    const groupBy: ExportGroupBy = dto.groupBy ?? 'single';
    const availableGroupBy = this.buildAvailableGroupBy(orgUnit.unitType).map(
      (o) => o.value,
    );
    if (!availableGroupBy.includes(groupBy)) {
      throw new BadRequestException(
        'Обраний спосіб розбиття на аркуші недоступний для рівня цієї кампанії',
      );
    }

    const preset: ExportPresetKey = dto.preset ?? 'order_topics';
    const selectedColumns: ExportColumnKey[] =
      dto.columns && dto.columns.length > 0
        ? dto.columns
        : resolvePresetColumns(preset, campaign.requireEnglishTitle);

    const topicFilter: ExportTopicFilter = dto.topicFilter ?? 'assigned_only';
    const groupIdSet =
      dto.groupIds && dto.groupIds.length > 0 ? new Set(dto.groupIds) : null;
    const deptIdSet =
      dto.departmentIds && dto.departmentIds.length > 0
        ? new Set(dto.departmentIds)
        : null;

    const filtered = records.filter((r) => {
      if (groupIdSet !== null && (r.groupId === null || !groupIdSet.has(r.groupId))) {
        return false;
      }
      if (
        deptIdSet !== null &&
        (r.departmentId === null || !deptIdSet.has(r.departmentId))
      ) {
        return false;
      }
      if (topicFilter === 'assigned_only') {
        return r.hasThesis && r.thesisStatus !== 'withdrawn';
      }
      if (topicFilter === 'approved_only') {
        return (
          r.hasThesis &&
          r.thesisStatus !== 'withdrawn' &&
          r.topicApprovalStatus === 'approved'
        );
      }
      if (topicFilter === 'pending_topic') {
        return (
          r.hasThesis &&
          r.thesisStatus !== 'withdrawn' &&
          r.topicApprovalStatus === 'pending'
        );
      }
      return true;
    });

    const buckets = this.partitionRecords(filtered, groupBy);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Thesis Hub';
    workbook.created = new Date();

    const includeTitleHeader = dto.includeTitleHeader !== false;
    const includeSummarySheet =
      dto.includeSummarySheet !== false && buckets.length > 1;
    const usedSheetNames = new Set<string>();

    if (includeSummarySheet) {
      const summarySheet = workbook.addWorksheet(
        sanitizeSheetName('Зведення', usedSheetNames),
      );
      this.populateSummarySheet(summarySheet, campaign.name, campaign.academicYear, buckets);
    }

    for (const bucket of buckets) {
      const sheet = workbook.addWorksheet(
        sanitizeSheetName(bucket.sheetName, usedSheetNames),
      );
      this.populateDataSheet(
        sheet,
        campaign.name,
        campaign.academicYear,
        bucket.subtitle,
        selectedColumns,
        bucket.rows,
        includeTitleHeader,
      );
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const safeSlug = campaign.name
      .toLowerCase()
      .replace(/[^a-zа-яіїєґ0-9]+/gi, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `thesis_campaign_${campaign.id}_${safeSlug || 'export'}_${dateStamp}.xlsx`;

    return { buffer, filename };
  }

  private buildAvailableGroupBy(
    unitType: OrgUnitType,
  ): Array<{ value: ExportGroupBy; label: string }> {
    const options: Array<{ value: ExportGroupBy; label: string }> = [
      { value: 'single', label: 'Усі дані на одному аркуші' },
      { value: 'group', label: 'Окремий аркуш для кожної академічної групи' },
      { value: 'supervisor', label: 'Окремий аркуш для кожного наукового керівника' },
    ];
    if (unitType !== 'department') {
      options.splice(2, 0, {
        value: 'department',
        label: 'Окремий аркуш для кожної кафедри',
      });
    }
    if (unitType === 'university') {
      options.splice(3, 0, {
        value: 'faculty',
        label: 'Окремий аркуш для кожного факультету / інституту',
      });
    }
    return options;
  }

  private partitionRecords(
    records: ExportRecord[],
    groupBy: ExportGroupBy,
  ): Array<{ sheetName: string; subtitle: string | null; rows: ExportRecord[] }> {
    if (groupBy === 'single') {
      return [{ sheetName: 'Відомість', subtitle: null, rows: records }];
    }

    const map = new Map<string, { subtitle: string; rows: ExportRecord[] }>();
    for (const r of records) {
      let key: string;
      let subtitle: string;
      if (groupBy === 'group') {
        key = r.groupName || 'Без групи';
        subtitle = `Академічна група: ${key}`;
      } else if (groupBy === 'department') {
        key = r.departmentShortName || r.departmentName || 'Без кафедри';
        subtitle = `Кафедра: ${r.departmentName || key}`;
      } else if (groupBy === 'faculty') {
        key = r.facultyShortName || r.facultyName || 'Без факультету';
        subtitle = `Факультет / інститут: ${r.facultyName || key}`;
      } else {
        key = r.supervisorFullName || 'Без керівника';
        subtitle = `Науковий керівник: ${key}`;
      }

      const entry = map.get(key) ?? { subtitle, rows: [] };
      entry.rows.push(r);
      map.set(key, entry);
    }

    if (map.size === 0) {
      return [{ sheetName: 'Порожньо', subtitle: 'Немає записів за обраними фільтрами', rows: [] }];
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => compareUk(a, b))
      .map(([sheetName, entry]) => ({
        sheetName,
        subtitle: entry.subtitle,
        rows: entry.rows,
      }));
  }

  private populateSummarySheet(
    sheet: ExcelJS.Worksheet,
    campaignName: string,
    academicYear: string,
    buckets: Array<{ sheetName: string; subtitle: string | null; rows: ExportRecord[] }>,
  ): void {
    const titleRow = sheet.addRow([`Зведена відомість — ${campaignName} (${academicYear})`]);
    titleRow.font = { bold: true, size: 13 };
    sheet.mergeCells(1, 1, 1, 5);

    const dateRow = sheet.addRow([
      `Сформовано: ${formatShortDate(new Date().toISOString())}`,
    ]);
    dateRow.font = { italic: true, size: 10, color: { argb: 'FF555555' } };
    sheet.mergeCells(2, 1, 2, 5);
    sheet.addRow([]);

    const headerRow = sheet.addRow([
      'Розділ / аркуш',
      'Усього студентів',
      'Закріплено керівника',
      'Тем затверджено',
      'Тем на розгляді',
    ]);
    this.styleHeaderRow(headerRow);

    let totalStudents = 0;
    let totalAssigned = 0;
    let totalApproved = 0;
    let totalPending = 0;

    for (const b of buckets) {
      const assigned = b.rows.filter(
        (r) => r.hasThesis && r.thesisStatus !== 'withdrawn',
      ).length;
      const approved = b.rows.filter(
        (r) =>
          r.hasThesis &&
          r.thesisStatus !== 'withdrawn' &&
          r.topicApprovalStatus === 'approved',
      ).length;
      const pending = b.rows.filter(
        (r) =>
          r.hasThesis &&
          r.thesisStatus !== 'withdrawn' &&
          r.topicApprovalStatus === 'pending',
      ).length;

      totalStudents += b.rows.length;
      totalAssigned += assigned;
      totalApproved += approved;
      totalPending += pending;

      const row = sheet.addRow([
        b.sheetName,
        b.rows.length,
        assigned,
        approved,
        pending,
      ]);
      this.styleDataRow(row, false, ['left', 'center', 'center', 'center', 'center']);
    }

    const totalRow = sheet.addRow([
      'Разом',
      totalStudents,
      totalAssigned,
      totalApproved,
      totalPending,
    ]);
    totalRow.font = { bold: true };
    this.styleDataRow(totalRow, true, ['left', 'center', 'center', 'center', 'center']);

    sheet.columns = [
      { width: 32 },
      { width: 18 },
      { width: 22 },
      { width: 18 },
      { width: 18 },
    ];
    sheet.views = [{ state: 'frozen', ySplit: 4 }];
  }

  private populateDataSheet(
    sheet: ExcelJS.Worksheet,
    campaignName: string,
    academicYear: string,
    subtitle: string | null,
    columns: ExportColumnKey[],
    rows: ExportRecord[],
    includeTitleHeader: boolean,
  ): void {
    const metas = columns.map((k) => COLUMN_CATALOG[k]);
    const colCount = Math.max(1, metas.length);

    let headerRowIndex = 1;
    if (includeTitleHeader) {
      const r1 = sheet.addRow([`${campaignName} (${academicYear})`]);
      r1.font = { bold: true, size: 13 };
      if (colCount > 1) sheet.mergeCells(1, 1, 1, colCount);

      const subtitleText = subtitle
        ? `${subtitle} • Сформовано: ${formatShortDate(new Date().toISOString())}`
        : `Сформовано: ${formatShortDate(new Date().toISOString())}`;
      const r2 = sheet.addRow([subtitleText]);
      r2.font = { italic: true, size: 10, color: { argb: 'FF555555' } };
      if (colCount > 1) sheet.mergeCells(2, 1, 2, colCount);

      sheet.addRow([]);
      headerRowIndex = 4;
    }

    const headerRow = sheet.addRow(metas.map((m) => m.label));
    this.styleHeaderRow(headerRow);

    const alignments = metas.map((m) => m.align ?? 'left');

    rows.forEach((rec, idx) => {
      const values = metas.map((m) => this.extractCellValue(rec, m.key, idx + 1));
      const row = sheet.addRow(values);
      this.styleDataRow(row, idx % 2 === 1, alignments);
    });

    sheet.columns = metas.map((m) => ({
      width: m.width,
    }));

    sheet.views = [{ state: 'frozen', ySplit: headerRowIndex }];
    if (rows.length > 0) {
      sheet.autoFilter = {
        from: { row: headerRowIndex, column: 1 },
        to: { row: headerRowIndex + rows.length, column: colCount },
      };
    }
  }

  private extractCellValue(
    rec: ExportRecord,
    key: ExportColumnKey,
    rowIndex: number,
  ): string | number {
    switch (key) {
      case 'index':
        return rowIndex;
      case 'studentFullName':
        return rec.studentFullName;
      case 'studentNumber':
        return rec.studentNumber;
      case 'studentEmail':
        return rec.studentEmail;
      case 'groupName':
        return rec.groupName;
      case 'degreeLevel':
        return rec.degreeLevel;
      case 'specialty':
        return rec.specialty;
      case 'educationalProgram':
        return rec.educationalProgram;
      case 'departmentName':
        return rec.departmentName;
      case 'facultyName':
        return rec.facultyName;
      case 'titleUk':
        return rec.titleUk;
      case 'titleEn':
        return rec.titleEn;
      case 'topicApprovalStatus':
        return rec.topicApprovalStatus
          ? (TOPIC_STATUS_LABELS_UK[rec.topicApprovalStatus] ?? '')
          : 'Без керівника';
      case 'thesisStatus':
        return rec.thesisStatus
          ? THESIS_STATUS_LABELS_UK[rec.thesisStatus]
          : 'Не закріплено';
      case 'supervisorFullName':
        return rec.supervisorFullName;
      case 'supervisorCredentials':
        return rec.supervisorCredentials;
      case 'supervisorDepartment':
        return rec.supervisorDepartment;
      case 'supervisorEmail':
        return rec.supervisorEmail;
      case 'deadlinesMetPercent':
        return rec.deadlinesMetPercent !== null ? `${rec.deadlinesMetPercent}%` : '';
      case 'defenseGrade':
        return rec.defenseGrade !== null ? rec.defenseGrade : '';
      case 'assignedAt':
        return rec.assignedAt;
      case 'topicApprovedAt':
        return rec.topicApprovedAt;
    }
  }

  private styleHeaderRow(row: ExcelJS.Row): void {
    row.height = 28;
    row.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10.5 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E3A8A' },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: 'center',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF1E3A8A' } },
        bottom: { style: 'thin', color: { argb: 'FF1E3A8A' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
  }

  private styleDataRow(
    row: ExcelJS.Row,
    shaded: boolean,
    alignments: Array<'left' | 'center' | 'right'>,
  ): void {
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.alignment = {
        vertical: 'middle',
        horizontal: alignments[colNumber - 1] ?? 'left',
        wrapText: true,
      };
      if (shaded) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  }

  private async loadExportContext(adminUserId: number, campaignId: number) {
    const [actor, campaignRows, allUnits] = await Promise.all([
      this.scopeService.getAdminActor(adminUserId),
      this.db
        .select()
        .from(thesisCampaigns)
        .where(eq(thesisCampaigns.id, campaignId))
        .limit(1),
      this.db
        .select({
          id: orgUnits.id,
          parentId: orgUnits.parentId,
          unitType: orgUnits.unitType,
          name: orgUnits.name,
          shortName: orgUnits.shortName,
          isActive: orgUnits.isActive,
        })
        .from(orgUnits),
    ]);

    const campaign = campaignRows[0];
    if (!campaign) {
      throw new NotFoundException('Кампанію кваліфікаційних робіт не знайдено');
    }

    await this.scopeService.assertUnitInScope(
      actor,
      campaign.orgUnitId,
      { includeSelf: true },
      'Недостатньо прав для експорту даних цієї кампанії',
    );

    const unitsById = new Map<number, OrgUnitCompact>(
      allUnits.map((u) => [u.id, u]),
    );
    const orgUnit = unitsById.get(campaign.orgUnitId);
    if (!orgUnit) {
      throw new NotFoundException('Підрозділ кампанії не знайдено');
    }

    const findFacultyAncestor = (
      unitId: number | null,
    ): OrgUnitCompact | null => {
      let cur = unitId !== null ? unitsById.get(unitId) : undefined;
      let guard = 0;
      while (cur && guard < 16) {
        if (cur.unitType === 'faculty' || cur.unitType === 'institute') {
          return cur;
        }
        cur = cur.parentId !== null ? unitsById.get(cur.parentId) : undefined;
        guard += 1;
      }
      return null;
    };

    const [attachedGroupRows, overrideRows, thesisRows] = await Promise.all([
      this.db
        .select({
          groupId: campaignGroups.groupId,
          groupName: groups.name,
          departmentId: educationalPrograms.orgUnitId,
        })
        .from(campaignGroups)
        .innerJoin(groups, eq(campaignGroups.groupId, groups.id))
        .innerJoin(
          educationalPrograms,
          eq(groups.educationalProgramId, educationalPrograms.id),
        )
        .where(eq(campaignGroups.campaignId, campaignId)),
      this.db
        .select()
        .from(campaignStudentOverrides)
        .where(eq(campaignStudentOverrides.campaignId, campaignId)),
      this.db.select().from(theses).where(eq(theses.campaignId, campaignId)),
    ]);

    const attachedGroupIds = attachedGroupRows.map((g) => g.groupId);
    const extraStudentIds = Array.from(
      new Set([
        ...overrideRows.map((o) => o.studentUserId),
        ...thesisRows.map((t) => t.studentUserId),
      ]),
    );

    const studentConditions = [];
    if (attachedGroupIds.length > 0) {
      studentConditions.push(inArray(students.groupId, attachedGroupIds));
    }
    if (extraStudentIds.length > 0) {
      studentConditions.push(inArray(students.userId, extraStudentIds));
    }

    const studentRows =
      studentConditions.length > 0
        ? await this.db
            .select({
              userId: students.userId,
              studentNumber: students.studentNumber,
              groupId: students.groupId,
              groupName: groups.name,
              programName: educationalPrograms.name,
              degreeLevel: educationalPrograms.degreeLevel,
              departmentId: educationalPrograms.orgUnitId,
              specialtyCode: specialties.code,
              specialtyName: specialties.name,
              firstName: users.firstName,
              lastName: users.lastName,
              patronymic: users.patronymic,
              email: users.email,
              isActive: users.isActive,
              passwordHash: users.passwordHash,
            })
            .from(students)
            .innerJoin(users, eq(students.userId, users.id))
            .leftJoin(groups, eq(students.groupId, groups.id))
            .leftJoin(
              educationalPrograms,
              eq(groups.educationalProgramId, educationalPrograms.id),
            )
            .leftJoin(
              specialties,
              eq(educationalPrograms.specialtyId, specialties.id),
            )
            .where(or(...studentConditions))
        : [];

    const supervisorIds = Array.from(
      new Set(thesisRows.map((t) => t.supervisorUserId)),
    );
    const supervisorRows =
      supervisorIds.length > 0
        ? await this.db
            .select({
              userId: supervisors.userId,
              academicDegree: supervisors.academicDegree,
              academicTitle: supervisors.academicTitle,
              position: supervisors.position,
              orgUnitId: supervisors.orgUnitId,
              firstName: users.firstName,
              lastName: users.lastName,
              patronymic: users.patronymic,
              email: users.email,
            })
            .from(supervisors)
            .innerJoin(users, eq(supervisors.userId, users.id))
            .where(inArray(supervisors.userId, supervisorIds))
        : [];

    const supById = new Map(supervisorRows.map((s) => [s.userId, s]));
    const overrideByStudent = new Map(
      overrideRows.map((o) => [o.studentUserId, o.overrideType]),
    );
    const thesisByStudent = new Map(
      thesisRows.map((t) => [t.studentUserId, t]),
    );
    const attachedGroupIdSet = new Set(attachedGroupIds);

    const records: ExportRecord[] = [];
    const departmentMap = new Map<
      number,
      { id: number; name: string; shortName: string | null }
    >();

    for (const s of studentRows) {
      const thesis = thesisByStudent.get(s.userId);
      const ov = overrideByStudent.get(s.userId);
      const inGroup = s.groupId !== null && attachedGroupIdSet.has(s.groupId);

      if (!s.isActive && s.passwordHash !== null && !thesis && !ov) {
        continue;
      }
      if (ov === 'exclude' && !thesis) continue;
      if (!thesis && !inGroup && ov !== 'include') continue;

      const dept =
        s.departmentId !== null ? unitsById.get(s.departmentId) : undefined;
      if (dept) {
        departmentMap.set(dept.id, {
          id: dept.id,
          name: dept.name,
          shortName: dept.shortName,
        });
      }
      const faculty = findFacultyAncestor(s.departmentId);

      const sup = thesis ? supById.get(thesis.supervisorUserId) : undefined;
      const supDept =
        sup && sup.orgUnitId !== null ? unitsById.get(sup.orgUnitId) : undefined;

      const credentials = sup
        ? [sup.academicDegree, sup.academicTitle, sup.position]
            .filter((p): p is string => Boolean(p && p.trim()))
            .join(', ')
        : '';

      records.push({
        studentUserId: s.userId,
        studentFullName: formatFullName(s),
        studentNumber: s.studentNumber,
        studentEmail: s.email,
        groupId: s.groupId,
        groupName: s.groupName ?? '',
        degreeLevel: s.degreeLevel ? DEGREE_LABELS_UK[s.degreeLevel] : '',
        specialty:
          s.specialtyCode && s.specialtyName
            ? `${s.specialtyCode} ${s.specialtyName}`
            : '',
        educationalProgram: s.programName ?? '',
        departmentId: s.departmentId,
        departmentName: dept?.name ?? '',
        departmentShortName: dept?.shortName ?? dept?.name ?? '',
        facultyName: faculty?.name ?? '',
        facultyShortName: faculty?.shortName ?? faculty?.name ?? '',
        hasThesis: Boolean(thesis),
        thesisStatus: thesis?.status ?? null,
        topicApprovalStatus: thesis?.topicApprovalStatus ?? null,
        titleUk: thesis?.titleUk ?? '',
        titleEn: thesis?.titleEn ?? '',
        supervisorUserId: thesis?.supervisorUserId ?? null,
        supervisorFullName: sup ? formatFullName(sup) : '',
        supervisorCredentials: credentials,
        supervisorDepartment: supDept?.shortName ?? supDept?.name ?? '',
        supervisorEmail: sup?.email ?? '',
        deadlinesMetPercent: thesis?.deadlinesMetPercent ?? null,
        defenseGrade: thesis?.defenseGrade ?? null,
        assignedAt: formatShortDate(thesis?.assignedAt),
        topicApprovedAt: formatShortDate(thesis?.topicApprovedAt),
      });
    }

    records.sort((a, b) => {
      const gCmp = compareUk(a.groupName, b.groupName);
      if (gCmp !== 0) return gCmp;
      return compareUk(a.studentFullName, b.studentFullName);
    });

    const attachedGroups = attachedGroupRows
      .map((g) => {
        const d = unitsById.get(g.departmentId);
        if (d) {
          departmentMap.set(d.id, {
            id: d.id,
            name: d.name,
            shortName: d.shortName,
          });
        }
        return {
          id: g.groupId,
          name: g.groupName,
          departmentId: g.departmentId,
          departmentName: d?.shortName ?? d?.name ?? '',
        };
      })
      .sort((a, b) => compareUk(a.name, b.name));

    const departments = Array.from(departmentMap.values()).sort((a, b) =>
      compareUk(a.name, b.name),
    );

    if (!actor) {
      throw new ForbiddenException('Профіль адміністратора не знайдено');
    }

    return {
      campaign,
      orgUnit,
      records,
      attachedGroups,
      departments,
    };
  }
}
