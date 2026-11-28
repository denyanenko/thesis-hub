import { BadRequestException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { UserRole } from '../auth/auth.service.js';
import { MAX_BULK_INVITATION_ROWS } from './dto/bulk-invitations.dto.js';
import {
  DEGREE_LEVEL_LABELS_UA,
  ORG_UNIT_TYPE_LABELS_UA,
  SUPERADMIN_OPTION_LABEL,
  USER_ROLE_LABELS_UA,
  type BulkInvitationRowInput,
  type InvitationCatalog,
  type ParsedSpreadsheetResult,
  type ParsedTemplateMetadata,
  type TemplateScopeContext,
} from './invitations.types.js';

const META_SHEET_NAME = '_ThesisHubMeta';
const HEADER_SCAN_LIMIT = 12;
const HEADER_PICKER_CELL = 'B2';
const CELL_REF_REGEX = /^[A-Z]{1,3}\d{1,3}$/;

type CanonicalField =
  | 'email'
  | 'lastName'
  | 'firstName'
  | 'patronymic'
  | 'studentNumber'
  | 'groupRef'
  | 'orgUnitRef'
  | 'position'
  | 'academicDegree'
  | 'academicTitle';

interface ColumnSpec {
  key: CanonicalField;
  header: string;
  width: number;
  required?: boolean;
  isTextFormat?: boolean;
}

const ROLE_COLUMNS: Record<UserRole, ColumnSpec[]> = {
  student: [
    { key: 'email', header: 'Email *', width: 32, required: true },
    { key: 'lastName', header: 'Прізвище *', width: 22, required: true },
    { key: 'firstName', header: 'Імʼя *', width: 20, required: true },
    { key: 'patronymic', header: 'По батькові', width: 22 },
    {
      key: 'studentNumber',
      header: 'Номер студентського *',
      width: 24,
      required: true,
      isTextFormat: true,
    },
    { key: 'groupRef', header: 'Група *', width: 52, required: true },
  ],
  supervisor: [
    { key: 'email', header: 'Email *', width: 32, required: true },
    { key: 'lastName', header: 'Прізвище *', width: 22, required: true },
    { key: 'firstName', header: 'Імʼя *', width: 20, required: true },
    { key: 'patronymic', header: 'По батькові', width: 22 },
    { key: 'orgUnitRef', header: 'Кафедра *', width: 52, required: true },
    { key: 'position', header: 'Посада', width: 28 },
    { key: 'academicDegree', header: 'Науковий ступінь', width: 24 },
    { key: 'academicTitle', header: 'Вчене звання', width: 22 },
  ],
  admin: [
    { key: 'email', header: 'Email *', width: 32, required: true },
    { key: 'lastName', header: 'Прізвище *', width: 22, required: true },
    { key: 'firstName', header: 'Імʼя *', width: 20, required: true },
    { key: 'patronymic', header: 'По батькові', width: 22 },
    { key: 'orgUnitRef', header: 'Підрозділ *', width: 52, required: true },
    { key: 'position', header: 'Посада', width: 30 },
  ],
};

const ROLE_PLURAL_LABELS_UA: Record<UserRole, string> = {
  student: 'Студенти',
  supervisor: 'Наукові керівники',
  admin: 'Адміністратори',
};

const VALID_ROLES = new Set<string>(['student', 'supervisor', 'admin']);
const VALID_META_LAYOUTS = new Set<string>([
  'fixed',
  'header-picker',
  'column',
]);

const STUDENT_HEADER_PICKER_LABELS = new Set([
  'група',
  'академічна група',
  'group',
]);

const ORG_UNIT_HEADER_PICKER_LABELS = new Set([
  'кафедра',
  'підрозділ',
  'структурний підрозділ',
  'підрозділ (або головний адмін)',
  'department',
  'orgunit',
]);

const HEADER_ALIASES: Record<string, CanonicalField> = {
  email: 'email',
  'e-mail': 'email',
  пошта: 'email',
  'електронна пошта': 'email',
  'ел. пошта': 'email',

  прізвище: 'lastName',
  lastname: 'lastName',
  last_name: 'lastName',
  surname: 'lastName',

  імя: 'firstName',
  "ім'я": 'firstName',
  firstname: 'firstName',
  first_name: 'firstName',
  name: 'firstName',

  'по батькові': 'patronymic',
  patronymic: 'patronymic',
  middlename: 'patronymic',
  middle_name: 'patronymic',

  'номер студентського': 'studentNumber',
  'номер студентського квитка': 'studentNumber',
  '№ студентського': 'studentNumber',
  студентський: 'studentNumber',
  'номер залікової': 'studentNumber',
  studentnumber: 'studentNumber',
  student_number: 'studentNumber',

  група: 'groupRef',
  'академічна група': 'groupRef',
  group: 'groupRef',
  group_id: 'groupRef',
  groupid: 'groupRef',
  group_name: 'groupRef',

  кафедра: 'orgUnitRef',
  підрозділ: 'orgUnitRef',
  'підрозділ (або головний адмін)': 'orgUnitRef',
  'структурний підрозділ': 'orgUnitRef',
  department: 'orgUnitRef',
  orgunit: 'orgUnitRef',
  org_unit: 'orgUnitRef',
  org_unit_id: 'orgUnitRef',
  orgunitid: 'orgUnitRef',

  посада: 'position',
  position: 'position',

  'науковий ступінь': 'academicDegree',
  ступінь: 'academicDegree',
  academicdegree: 'academicDegree',
  academic_degree: 'academicDegree',

  'вчене звання': 'academicTitle',
  звання: 'academicTitle',
  academictitle: 'academicTitle',
  academic_title: 'academicTitle',
};

function normalizeHeader(raw: string): string {
  return raw
    .replaceAll('\uFEFF', '')
    .replaceAll(/[’ʼ'`]/g, "'")
    .replaceAll('*', '')
    .trim()
    .replaceAll(/\s+/g, ' ')
    .toLowerCase();
}

function normalizeLabelKey(raw: string): string {
  return normalizeHeader(raw).replaceAll(':', '').trim();
}

function cellValueToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    if ('text' in value && typeof value.text === 'string') {
      return value.text.trim();
    }
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText
        .map((chunk) => chunk.text)
        .join('')
        .trim();
    }
    if ('result' in value) {
      return cellValueToString(value.result as ExcelJS.CellValue);
    }
  }
  return '';
}

function detectCsvDelimiter(headerLine: string): string {
  const candidates = [';', ',', '\t'];
  let bestDelimiter = ',';
  let bestCount = -1;

  for (const delimiter of candidates) {
    let count = 0;
    let inQuotes = false;
    for (const ch of headerLine) {
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        count += 1;
      }
    }
    if (count > bestCount) {
      bestCount = count;
      bestDelimiter = delimiter;
    }
  }

  return bestCount > 0 ? bestDelimiter : ',';
}

/**
 * Коректний RFC-4180 CSV-парсер із підтримкою лапок, переносів рядків усередині полів
 * та автовизначенням роздільника (`,` або `;` — типово для українського Excel).
 */
function parseCsvMatrix(content: string): string[][] {
  const cleaned = content.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/);
  const sampleLine =
    lines.find(
      (line) =>
        line.includes(';') || line.includes(',') || line.includes('\t'),
    ) ??
    lines[0] ??
    '';
  const delimiter = detectCsvDelimiter(sampleLine);

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    rows.push(currentRow);
  }

  return rows;
}

function mapRowHeaders(values: string[]): Map<number, CanonicalField> {
  const columnMap = new Map<number, CanonicalField>();
  values.forEach((cell, idx) => {
    const normalized = normalizeHeader(cell);
    const mapped = HEADER_ALIASES[normalized];
    if (mapped && !Array.from(columnMap.values()).includes(mapped)) {
      columnMap.set(idx, mapped);
    }
  });
  return columnMap;
}

function extractHeaderPickerFallback(
  rowsBeforeHeader: Array<{ rowNumber: number; values: string[] }>,
  role: UserRole,
): string | undefined {
  const labelSet =
    role === 'student'
      ? STUDENT_HEADER_PICKER_LABELS
      : ORG_UNIT_HEADER_PICKER_LABELS;

  for (const row of rowsBeforeHeader) {
    const nonEmptyCells = row.values
      .map((val, idx) => ({ idx, val: val.trim() }))
      .filter((entry) => entry.val.length > 0);
    if (nonEmptyCells.length < 2) continue;

    const firstKey = normalizeLabelKey(nonEmptyCells[0].val);
    if (labelSet.has(firstKey)) {
      const picked = nonEmptyCells[1].val;
      if (picked) return picked;
    }
  }
  return undefined;
}

function columnNumberToLetter(colNumber: number): string {
  return String.fromCharCode(64 + colNumber);
}

@Injectable()
export class InvitationSpreadsheetService {
  /**
   * Генерує динамічний .xlsx-шаблон для обраної ролі у трьох режимах:
   * 1. `fixed`: привʼязка вже зафіксована (1 варіант у межах прав або явний groupId) —
   *    у шапці вказано фіксовану групу/кафедру/підрозділ, без колонки й без «Довідника».
   * 2. `header-picker`: одна клітинка вибору вгорі (B2) з випадаючим списком із «Довідника»,
   *    без зайвої колонки в таблиці (зручно для розсилки старостам груп або на кафедри).
   * 3. `column`: класична таблиця з колонкою вибору в кожному рядку (зведений список).
   */
  async generateTemplateBuffer(
    role: UserRole,
    catalog: InvitationCatalog,
    context?: TemplateScopeContext,
  ): Promise<Buffer> {
    const fixedGroup =
      context?.fixedGroup ??
      (role === 'student' && catalog.groups.length === 1
        ? catalog.groups[0]
        : undefined);

    const fixedOrgUnit =
      context?.fixedOrgUnit ??
      (role === 'supervisor' && catalog.departments.length === 1
        ? catalog.departments[0]
        : role === 'admin' &&
            !catalog.isSuperAdmin &&
            catalog.orgUnits.length === 1
          ? catalog.orgUnits[0]
          : undefined);

    const isFixedTarget = Boolean(fixedGroup || fixedOrgUnit);
    const isHeaderPicker =
      !isFixedTarget && Boolean(context?.singleTargetHeader);
    const hasTopHeaderBlock = isFixedTarget || isHeaderPicker;

    const allColumns = ROLE_COLUMNS[role];
    const columns = hasTopHeaderBlock
      ? allColumns.filter((col) =>
          role === 'student'
            ? col.key !== 'groupRef'
            : col.key !== 'orgUnitRef',
        )
      : allColumns;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Thesis Hub';
    workbook.created = new Date();

    const headerRowIndex = hasTopHeaderBlock ? 4 : 1;
    const dataSheet = workbook.addWorksheet('Дані', {
      views: [{ state: 'frozen', ySplit: headerRowIndex }],
    });

    const fixedLabel = fixedGroup
      ? `${fixedGroup.name} — ${fixedGroup.educationalProgramName} (${DEGREE_LEVEL_LABELS_UA[fixedGroup.degreeLevel]})`
      : fixedOrgUnit
        ? fixedOrgUnit.shortName
          ? `${fixedOrgUnit.name} (${fixedOrgUnit.shortName})`
          : fixedOrgUnit.name
        : undefined;

    const targetLabelNoun =
      role === 'student'
        ? 'Академічна група'
        : role === 'supervisor'
          ? 'Кафедра'
          : 'Підрозділ';
    const targetAccusative =
      role === 'student'
        ? 'групу'
        : role === 'supervisor'
          ? 'кафедру'
          : 'підрозділ';

    if (hasTopHeaderBlock) {
      dataSheet.columns = columns.map((col) => ({
        key: col.key,
        width: col.width,
      }));

      const lastColLetter = columnNumberToLetter(columns.length);

      // Рядок 1: контекстний банер шаблону
      dataSheet.mergeCells(`A1:${lastColLetter}1`);
      const bannerCell = dataSheet.getCell('A1');
      const scopeSuffix = context?.scopeUnitLabel
        ? ` · ${context.scopeUnitLabel}`
        : '';
      bannerCell.value = `Шаблон запрошення: ${ROLE_PLURAL_LABELS_UA[role]}${scopeSuffix}`;
      bannerCell.font = { bold: true, color: { argb: 'FF084298' }, size: 12 };
      bannerCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE7F1FF' },
      };
      bannerCell.alignment = {
        vertical: 'middle',
        horizontal: 'left',
        wrapText: true,
      };
      dataSheet.getRow(1).height = 26;

      // Рядок 2: мітка + зафіксоване значення або клітинка вибору B2
      const isRequiredInHeader = !(role === 'admin' && catalog.isSuperAdmin);
      const labelCell = dataSheet.getCell('A2');
      labelCell.value = `${targetLabelNoun}${isHeaderPicker && isRequiredInHeader ? ' *' : ''}:`;
      labelCell.font = { bold: true, color: { argb: 'FF212529' }, size: 11 };
      labelCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE9ECEF' },
      };
      labelCell.alignment = { vertical: 'middle', horizontal: 'left' };
      labelCell.border = {
        top: { style: 'thin', color: { argb: 'FFADB5BD' } },
        bottom: { style: 'thin', color: { argb: 'FFADB5BD' } },
        left: { style: 'thin', color: { argb: 'FFADB5BD' } },
        right: { style: 'thin', color: { argb: 'FFADB5BD' } },
      };

      dataSheet.mergeCells(`B2:${lastColLetter}2`);
      const valueCell = dataSheet.getCell(HEADER_PICKER_CELL);
      if (isFixedTarget && fixedLabel) {
        valueCell.value = fixedLabel;
        valueCell.font = { bold: true, color: { argb: 'FF084298' }, size: 11 };
        valueCell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF0F6FF' },
        };
        valueCell.border = {
          top: { style: 'thin', color: { argb: 'FF9EC5FE' } },
          bottom: { style: 'thin', color: { argb: 'FF9EC5FE' } },
          left: { style: 'thin', color: { argb: 'FF9EC5FE' } },
          right: { style: 'thin', color: { argb: 'FF9EC5FE' } },
        };
      } else {
        valueCell.value = null;
        valueCell.font = { bold: true, color: { argb: 'FF212529' }, size: 11 };
        valueCell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFF8DB' },
        };
        valueCell.border = {
          top: { style: 'medium', color: { argb: 'FF0D6EFD' } },
          bottom: { style: 'medium', color: { argb: 'FF0D6EFD' } },
          left: { style: 'medium', color: { argb: 'FF0D6EFD' } },
          right: { style: 'medium', color: { argb: 'FF0D6EFD' } },
        };
      }
      valueCell.alignment = {
        vertical: 'middle',
        horizontal: 'left',
        wrapText: true,
      };
      dataSheet.getRow(2).height = 26;

      // Рядок 3: коротка підказка
      dataSheet.mergeCells(`A3:${lastColLetter}3`);
      const hintCell = dataSheet.getCell('A3');
      hintCell.value = isFixedTarget
        ? 'Привʼязка зафіксована для всього файлу — просто заповніть список користувачів нижче, починаючи з 5-го рядка (рядок заголовків не змінюйте).'
        : `Оберіть ${targetAccusative} один раз у виділеній клітинці ${HEADER_PICKER_CELL} вище (випадаючий список), а список користувачів заповнюйте нижче, починаючи з 5-го рядка.`;
      hintCell.font = { italic: true, color: { argb: 'FF495057' }, size: 10 };
      hintCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8F9FA' },
      };
      hintCell.alignment = {
        vertical: 'middle',
        horizontal: 'left',
        wrapText: true,
      };
      dataSheet.getRow(3).height = 22;

      const headerRow = dataSheet.getRow(headerRowIndex);
      columns.forEach((col, idx) => {
        headerRow.getCell(idx + 1).value = col.header;
      });
    } else {
      dataSheet.columns = columns.map((col) => ({
        header:
          role === 'admin' && col.key === 'orgUnitRef' && catalog.isSuperAdmin
            ? 'Підрозділ (або Головний адмін)'
            : col.header,
        key: col.key,
        width: col.width,
      }));
    }

    const headerRow = dataSheet.getRow(headerRowIndex);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0D6EFD' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FF0A58CA' } },
      };
    });

    for (let idx = 0; idx < columns.length; idx += 1) {
      if (columns[idx].isTextFormat) {
        dataSheet.getColumn(idx + 1).numFmt = '@';
      }
    }

    // Якщо привʼязка НЕ зафіксована — додаємо аркуш «Довідник» та Excel Data Validation
    if (!isFixedTarget) {
      const refSheet = workbook.addWorksheet('Довідник', {
        views: [{ state: 'frozen', ySplit: 1 }],
      });

      let refCount = 0;
      if (role === 'student') {
        refSheet.columns = [
          { header: 'Значення для вибору (не змінювати)', key: 'opt', width: 54 },
          { header: 'Група', key: 'name', width: 16 },
          { header: 'Освітня програма', key: 'program', width: 38 },
          { header: 'Рівень', key: 'degree', width: 18 },
          { header: 'Спеціальність', key: 'spec', width: 34 },
          { header: 'Кафедра', key: 'dept', width: 32 },
        ];
        for (const group of catalog.groups) {
          refSheet.addRow({
            opt: group.templateOption,
            name: group.name,
            program: group.educationalProgramName,
            degree: DEGREE_LEVEL_LABELS_UA[group.degreeLevel],
            spec: `${group.specialtyCode} ${group.specialtyName}`,
            dept: group.departmentName,
          });
        }
        refCount = catalog.groups.length;
      } else if (role === 'supervisor') {
        refSheet.columns = [
          { header: 'Значення для вибору (не змінювати)', key: 'opt', width: 54 },
          { header: 'Кафедра', key: 'name', width: 42 },
          { header: 'Скорочення', key: 'shortName', width: 16 },
          { header: 'Шлях у структурі', key: 'path', width: 48 },
        ];
        for (const dept of catalog.departments) {
          refSheet.addRow({
            opt: dept.templateOption,
            name: dept.name,
            shortName: dept.shortName ?? '',
            path: dept.orgPath,
          });
        }
        refCount = catalog.departments.length;
      } else {
        refSheet.columns = [
          { header: 'Значення для вибору (не змінювати)', key: 'opt', width: 54 },
          { header: 'Підрозділ', key: 'name', width: 42 },
          { header: 'Тип', key: 'type', width: 16 },
          { header: 'Шлях у структурі', key: 'path', width: 48 },
        ];
        if (catalog.isSuperAdmin) {
          refSheet.addRow({
            opt: SUPERADMIN_OPTION_LABEL,
            name: 'Увесь університет (суперадмін)',
            type: 'Головний адмін',
            path: 'Увесь університет',
          });
          refCount += 1;
        }
        for (const unit of catalog.orgUnits) {
          refSheet.addRow({
            opt: unit.templateOption,
            name: unit.name,
            type: ORG_UNIT_TYPE_LABELS_UA[unit.unitType],
            path: unit.orgPath,
          });
        }
        refCount += catalog.orgUnits.length;
      }

      const refHeaderRow = refSheet.getRow(1);
      refHeaderRow.height = 22;
      refHeaderRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF495057' },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      });

      if (refCount > 0) {
        const listFormula = `'Довідник'!$A$2:$A$${refCount + 1}`;
        const promptTitle =
          role === 'student'
            ? 'Вибір групи'
            : role === 'supervisor'
              ? 'Вибір кафедри'
              : 'Вибір підрозділу';

        const validations = (
          dataSheet as unknown as {
            dataValidations: {
              add: (address: string, validation: ExcelJS.DataValidation) => void;
            };
          }
        ).dataValidations;

        if (isHeaderPicker) {
          validations.add(HEADER_PICKER_CELL, {
            type: 'list',
            allowBlank: true,
            formulae: [listFormula],
            showInputMessage: true,
            promptTitle,
            prompt:
              'Оберіть значення один раз зі списку — воно автоматично застосується до всіх рядків нижче.',
            showErrorMessage: false,
          });
        } else {
          const refColIndex =
            columns.findIndex(
              (col) => col.key === 'groupRef' || col.key === 'orgUnitRef',
            ) + 1;
          const colLetter = columnNumberToLetter(refColIndex);
          const validationRange = `${colLetter}2:${colLetter}${MAX_BULK_INVITATION_ROWS + 1}`;
          validations.add(validationRange, {
            type: 'list',
            allowBlank: true,
            formulae: [listFormula],
            showInputMessage: true,
            promptTitle,
            prompt:
              'Оберіть значення зі списку або вкажіть точну назву / ID.',
            showErrorMessage: false,
          });
        }
      }
    }

    // Аркуш «Інструкція»
    const helpSheet = workbook.addWorksheet('Інструкція');
    helpSheet.columns = [{ width: 92 }];

    const instructions: string[] = [
      `Шаблон для масового запрошення: ${USER_ROLE_LABELS_UA[role]}`,
      '',
    ];

    if (isFixedTarget && fixedLabel) {
      instructions.push(
        `${targetLabelNoun} для цього шаблону зафіксовано: ${fixedLabel}.`,
        '1. Заповнюйте дані на аркуші «Дані», починаючи з 5-го рядка (рядки 1–4 із заголовками не видаляйте).',
        '2. Колонки, позначені зірочкою (*), є обовʼязковими для заповнення.',
        '3. Окрему колонку групи/підрозділу заповнювати не потрібно — система автоматично підставить зафіксовану привʼязку під час завантаження файлу.',
      );
    } else if (isHeaderPicker) {
      if (context?.scopeUnitLabel) {
        instructions.push(
          `Область шаблону: ${context.scopeUnitLabel} (варіанти на аркуші «Довідник» обмежено цим підрозділом).`,
          '',
        );
      }
      instructions.push(
        `1. Оберіть ${targetAccusative} ОДИН РАЗ у виділеній клітинці ${HEADER_PICKER_CELL} у верхній частині аркуша «Дані» (з випадаючого списку).`,
        '2. Заповніть список користувачів нижче, починаючи з 5-го рядка (рядки 1–4 із заголовками не видаляйте).',
        '3. Колонки, позначені зірочкою (*), є обовʼязковими для заповнення. Обрана в шапці привʼязка автоматично застосується до всіх рядків файлу.',
      );
    } else {
      if (context?.scopeUnitLabel) {
        instructions.push(
          `Область шаблону: ${context.scopeUnitLabel} (варіанти на аркуші «Довідник» обмежено цим підрозділом).`,
          '',
        );
      }
      instructions.push(
        '1. Заповнюйте дані на аркуші «Дані», починаючи з 2-го рядка (1-й рядок із заголовками не видаляйте).',
        '2. Колонки, позначені зірочкою (*), є обовʼязковими для заповнення.',
        role === 'student'
          ? '3. У колонці «Група *» оберіть потрібну академічну групу з випадаючого списку (актуальні групи зібрано на аркуші «Довідник»).'
          : role === 'supervisor'
            ? '3. У колонці «Кафедра *» оберіть активну кафедру з випадаючого списку (список зібрано на аркуші «Довідник»).'
            : catalog.isSuperAdmin
              ? `3. У колонці «Підрозділ» оберіть підрозділ або значення «${SUPERADMIN_OPTION_LABEL}» (або залиште порожнім для головного адміністратора).`
              : '3. У колонці «Підрозділ *» оберіть свій або підпорядкований підрозділ із випадаючого списку.',
      );
    }

    instructions.push(
      `4. За одне завантаження підтримується до ${MAX_BULK_INVITATION_ROWS} рядків.`,
      '5. Підтримуються формати .xlsx та .csv (UTF-8, роздільник «,» або «;»).',
      '6. Після завантаження файлу система перевірить кожен рядок до відправки листів — помилки можна виправити прямо в інтерфейсі.',
    );

    instructions.forEach((line, index) => {
      const row = helpSheet.addRow([line]);
      if (index === 0) {
        row.font = { bold: true, size: 13 };
      } else {
        row.font = { size: 11 };
      }
      row.alignment = { wrapText: true };
    });

    // Прихований службовий аркуш із метаданими для автоматичного розпізнавання контексту
    const metaSheet = workbook.addWorksheet(META_SHEET_NAME, {
      state: 'hidden',
    });
    metaSheet.addRow(['version', '1']);
    metaSheet.addRow(['role', role]);
    metaSheet.addRow([
      'layout',
      isFixedTarget ? 'fixed' : isHeaderPicker ? 'header-picker' : 'column',
    ]);
    if (isHeaderPicker) {
      metaSheet.addRow(['pickerCell', HEADER_PICKER_CELL]);
    }
    if (fixedGroup) {
      metaSheet.addRow(['fixedGroupId', String(fixedGroup.id)]);
    }
    if (fixedOrgUnit) {
      metaSheet.addRow(['fixedOrgUnitId', String(fixedOrgUnit.id)]);
    }
    if (fixedLabel) {
      metaSheet.addRow(['fixedLabel', fixedLabel]);
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Парсить завантажений .xlsx або .csv файл у масив рядків-кандидатів із номерами рядків
   * та зчитує метадані спеціалізованого шаблону (включно з обраним значенням у шапці B2).
   */
  async parseUploadedFile(
    buffer: Buffer,
    originalName: string,
    role: UserRole,
  ): Promise<ParsedSpreadsheetResult> {
    const ext = originalName.toLowerCase().trim().split('.').pop() ?? '';

    let rawRows: Array<{ rowNumber: number; values: string[] }>;
    let metadata: ParsedTemplateMetadata | null = null;
    let pickerValue: string | undefined;

    if (ext === 'xlsx') {
      const parsedXlsx = await this.readXlsxRowsAndMeta(buffer);
      rawRows = parsedXlsx.rows;
      metadata = parsedXlsx.metadata;
      pickerValue = parsedXlsx.pickerValue;
    } else if (ext === 'csv') {
      rawRows = this.readCsvRows(buffer);
    } else {
      throw new BadRequestException(
        'Підтримуються лише файли у форматах .xlsx та .csv',
      );
    }

    if (metadata?.role && metadata.role !== role) {
      throw new BadRequestException(
        `Цей шаблон створено для ролі «${USER_ROLE_LABELS_UA[metadata.role]}», а обрано роль «${USER_ROLE_LABELS_UA[role]}». Перемкніть роль або завантажте відповідний файл.`,
      );
    }

    if (rawRows.length === 0) {
      throw new BadRequestException('Файл порожній');
    }

    // Автоматично знаходимо рядок заголовків серед перших рядків (підтримує і шапку з вибором, і таблиці з 1-го рядка)
    let headerIdx = -1;
    let columnMap = new Map<number, CanonicalField>();
    const scanLimit = Math.min(rawRows.length, HEADER_SCAN_LIMIT);

    for (let i = 0; i < scanLimit; i += 1) {
      const candidateMap = mapRowHeaders(rawRows[i].values);
      const hasEmail = Array.from(candidateMap.values()).includes('email');
      if (!hasEmail) continue;

      if (candidateMap.size >= 2) {
        headerIdx = i;
        columnMap = candidateMap;
        break;
      }
      if (headerIdx === -1) {
        headerIdx = i;
        columnMap = candidateMap;
      }
    }

    if (headerIdx === -1) {
      const expectedHeaders = ROLE_COLUMNS[role]
        .map((c) => c.header.replace(' *', ''))
        .join(', ');
      throw new BadRequestException(
        `Не вдалося розпізнати заголовки таблиці (обовʼязково має бути колонка Email). Очікувані колонки: ${expectedHeaders}.`,
      );
    }

    // Привʼязка з клітинки в шапці (B2 за метаданими або запасний пошук у рядках до заголовка)
    const hasFixedMeta =
      metadata?.fixedGroupId !== undefined ||
      metadata?.fixedOrgUnitId !== undefined;

    if (!hasFixedMeta) {
      const resolvedHeaderPick =
        pickerValue?.trim() ||
        (headerIdx > 0
          ? extractHeaderPickerFallback(rawRows.slice(0, headerIdx), role)
          : undefined);

      if (resolvedHeaderPick) {
        metadata = {
          ...metadata,
          ...(role === 'student'
            ? { headerGroupRef: resolvedHeaderPick }
            : { headerOrgUnitRef: resolvedHeaderPick }),
        };
      }
    }

    const parsed: BulkInvitationRowInput[] = [];

    for (const entry of rawRows.slice(headerIdx + 1)) {
      const hasAnyValue = entry.values.some((v) => v.trim().length > 0);
      if (!hasAnyValue) {
        continue;
      }

      const row: BulkInvitationRowInput = {
        rowNumber: entry.rowNumber,
        email: '',
        lastName: '',
        firstName: '',
        patronymic: null,
        studentNumber: null,
        groupId: null,
        groupRef: null,
        orgUnitId: null,
        orgUnitRef: null,
        position: null,
        academicDegree: null,
        academicTitle: null,
      };

      for (const [colIdx, field] of columnMap.entries()) {
        const value = (entry.values[colIdx] ?? '').trim();
        if (!value) continue;

        switch (field) {
          case 'email':
            row.email = value;
            break;
          case 'lastName':
            row.lastName = value;
            break;
          case 'firstName':
            row.firstName = value;
            break;
          case 'patronymic':
            row.patronymic = value;
            break;
          case 'studentNumber':
            row.studentNumber = value;
            break;
          case 'groupRef':
            row.groupRef = value;
            break;
          case 'orgUnitRef':
            row.orgUnitRef = value;
            break;
          case 'position':
            row.position = value;
            break;
          case 'academicDegree':
            row.academicDegree = value;
            break;
          case 'academicTitle':
            row.academicTitle = value;
            break;
        }
      }

      parsed.push(row);

      if (parsed.length > MAX_BULK_INVITATION_ROWS) {
        throw new BadRequestException(
          `Файл містить понад ${MAX_BULK_INVITATION_ROWS} рядків. Розбийте список на кілька частин.`,
        );
      }
    }

    if (parsed.length === 0) {
      throw new BadRequestException(
        'У файлі немає жодного заповненого рядка даних після заголовка',
      );
    }

    return { rows: parsed, metadata };
  }

  private async readXlsxRowsAndMeta(buffer: Buffer): Promise<{
    rows: Array<{ rowNumber: number; values: string[] }>;
    metadata: ParsedTemplateMetadata | null;
    pickerValue?: string;
  }> {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw new BadRequestException(
        'Не вдалося прочитати .xlsx-файл. Перевірте, що файл не пошкоджений.',
      );
    }

    const sheet =
      workbook.worksheets.find(
        (ws) => ws.name.trim().toLowerCase() === 'дані',
      ) ??
      workbook.worksheets.find((ws) => ws.name !== META_SHEET_NAME) ??
      workbook.worksheets[0];

    if (!sheet) {
      throw new BadRequestException('Файл Excel не містить жодного аркуша');
    }

    const rows: Array<{ rowNumber: number; values: string[] }> = [];
    const columnCount = Math.max(sheet.columnCount, 12);

    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const values: string[] = [];
      for (let col = 1; col <= columnCount; col += 1) {
        values.push(cellValueToString(row.getCell(col).value));
      }
      rows.push({ rowNumber, values });
    });

    const metaSheet = workbook.getWorksheet(META_SHEET_NAME);
    let metadata: ParsedTemplateMetadata | null = null;
    let pickerValue: string | undefined;

    if (metaSheet) {
      const parsedMeta: ParsedTemplateMetadata = {};
      metaSheet.eachRow({ includeEmpty: false }, (row) => {
        const key = cellValueToString(row.getCell(1).value);
        const value = cellValueToString(row.getCell(2).value);
        if (!key || !value) return;

        if (key === 'role' && VALID_ROLES.has(value)) {
          parsedMeta.role = value as UserRole;
        } else if (key === 'layout' && VALID_META_LAYOUTS.has(value)) {
          parsedMeta.layout = value as ParsedTemplateMetadata['layout'];
        } else if (key === 'pickerCell' && CELL_REF_REGEX.test(value)) {
          parsedMeta.pickerCell = value;
        } else if (key === 'fixedGroupId') {
          const num = Number(value);
          if (Number.isInteger(num) && num > 0) {
            parsedMeta.fixedGroupId = num;
          }
        } else if (key === 'fixedOrgUnitId') {
          const num = Number(value);
          if (Number.isInteger(num) && num > 0) {
            parsedMeta.fixedOrgUnitId = num;
          }
        } else if (key === 'fixedLabel') {
          parsedMeta.fixedLabel = value;
        }
      });

      if (parsedMeta.pickerCell) {
        const rawPicked = cellValueToString(
          sheet.getCell(parsedMeta.pickerCell).value,
        );
        if (rawPicked) {
          pickerValue = rawPicked;
        }
      }

      if (Object.keys(parsedMeta).length > 0) {
        metadata = parsedMeta;
      }
    }

    return { rows, metadata, pickerValue };
  }

  private readCsvRows(
    buffer: Buffer,
  ): Array<{ rowNumber: number; values: string[] }> {
    const text = buffer.toString('utf8');
    const matrix = parseCsvMatrix(text);
    return matrix.map((values, index) => ({
      rowNumber: index + 1,
      values,
    }));
  }
}
