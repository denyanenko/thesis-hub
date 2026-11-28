import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { InvitationSpreadsheetService } from './invitation-spreadsheet.service.js';
import {
  SUPERADMIN_OPTION_LABEL,
  type InvitationCatalog,
} from './invitations.types.js';

function makeCatalog(isSuperAdmin = true): InvitationCatalog {
  return {
    isSuperAdmin,
    actorOrgUnitId: isSuperAdmin ? null : 10,
    groups: [
      {
        id: 15,
        name: 'ІП-21',
        enrollmentYear: 2022,
        educationalProgramId: 5,
        educationalProgramName: 'Інженерія програмного забезпечення',
        degreeLevel: 'bachelor',
        specialtyCode: 'F2',
        specialtyName: 'Інженерія програмного забезпечення',
        departmentId: 42,
        departmentName: 'Кафедра інформатики та програмної інженерії',
        departmentShortName: 'ІПІ',
        orgPath: 'КПІ / ФІОТ / ІПІ',
        templateOption:
          'ІП-21 — Інженерія програмного забезпечення (Бакалавр) [#15]',
      },
      {
        id: 16,
        name: 'ІП-22',
        enrollmentYear: 2022,
        educationalProgramId: 5,
        educationalProgramName: 'Інженерія програмного забезпечення',
        degreeLevel: 'bachelor',
        specialtyCode: 'F2',
        specialtyName: 'Інженерія програмного забезпечення',
        departmentId: 42,
        departmentName: 'Кафедра інформатики та програмної інженерії',
        departmentShortName: 'ІПІ',
        orgPath: 'КПІ / ФІОТ / ІПІ',
        templateOption:
          'ІП-22 — Інженерія програмного забезпечення (Бакалавр) [#16]',
      },
    ],
    departments: [
      {
        id: 42,
        name: 'Кафедра інформатики та програмної інженерії',
        shortName: 'ІПІ',
        unitType: 'department',
        parentId: 10,
        orgPath: 'КПІ / ФІОТ / ІПІ',
        templateOption:
          'Кафедра інформатики та програмної інженерії (ІПІ) [#42]',
      },
      {
        id: 43,
        name: 'Кафедра інформаційних систем та технологій',
        shortName: 'ІСТ',
        unitType: 'department',
        parentId: 10,
        orgPath: 'КПІ / ФІОТ / ІСТ',
        templateOption:
          'Кафедра інформаційних систем та технологій (ІСТ) [#43]',
      },
    ],
    orgUnits: [
      {
        id: 10,
        name: 'Факультет інформатики та обчислювальної техніки',
        shortName: 'ФІОТ',
        unitType: 'faculty',
        parentId: 1,
        orgPath: 'КПІ / ФІОТ',
        templateOption:
          'Факультет інформатики та обчислювальної техніки (ФІОТ) [#10]',
      },
      {
        id: 42,
        name: 'Кафедра інформатики та програмної інженерії',
        shortName: 'ІПІ',
        unitType: 'department',
        parentId: 10,
        orgPath: 'КПІ / ФІОТ / ІПІ',
        templateOption:
          'Кафедра інформатики та програмної інженерії (ІПІ) [#42]',
      },
      {
        id: 43,
        name: 'Кафедра інформаційних систем та технологій',
        shortName: 'ІСТ',
        unitType: 'department',
        parentId: 10,
        orgPath: 'КПІ / ФІОТ / ІСТ',
        templateOption:
          'Кафедра інформаційних систем та технологій (ІСТ) [#43]',
      },
    ],
  };
}

describe('InvitationSpreadsheetService', () => {
  const service = new InvitationSpreadsheetService();

  it('генерує .xlsx-шаблон для студентів із випадаючим списком груп у колонці і коректно парсить заповнений файл', async () => {
    const catalog = makeCatalog(true);
    const buffer = await service.generateTemplateBuffer('student', catalog);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Дані',
      'Довідник',
      'Інструкція',
      '_ThesisHubMeta',
    ]);

    const dataSheet = wb.getWorksheet('Дані')!;
    const refSheet = wb.getWorksheet('Довідник')!;
    expect(refSheet.getCell('A2').value).toBe(catalog.groups[0].templateOption);
    expect(refSheet.getCell('A3').value).toBe(catalog.groups[1].templateOption);
    expect(dataSheet.getCell('F2').dataValidation?.formulae).toEqual([
      "'Довідник'!$A$2:$A$3",
    ]);

    // Імітуємо заповнення шаблону користувачем у 2-му рядку
    dataSheet.getRow(2).values = [
      'student1@lll.kpi.ua',
      'Іваненко',
      'Іван',
      'Іванович',
      'КВ12345678',
      catalog.groups[0].templateOption,
    ];
    const filledBuffer = Buffer.from(await wb.xlsx.writeBuffer());

    const { rows, metadata } = await service.parseUploadedFile(
      filledBuffer,
      'students.xlsx',
      'student',
    );
    expect(metadata).toEqual({ role: 'student', layout: 'column' });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      rowNumber: 2,
      email: 'student1@lll.kpi.ua',
      lastName: 'Іваненко',
      firstName: 'Іван',
      patronymic: 'Іванович',
      studentNumber: 'КВ12345678',
      groupRef: catalog.groups[0].templateOption,
    });
  });

  it('генерує шаблон із клітинкою вибору групи в шапці (B2) без колонки «Група» і зчитує вибір старости при імпорті', async () => {
    const catalog = makeCatalog(true);
    const buffer = await service.generateTemplateBuffer('student', catalog, {
      singleTargetHeader: true,
      scopeUnitLabel: 'Факультет інформатики та обчислювальної техніки (ФІОТ)',
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Дані',
      'Довідник',
      'Інструкція',
      '_ThesisHubMeta',
    ]);

    const dataSheet = wb.getWorksheet('Дані')!;
    expect(dataSheet.getCell('A1').text).toContain('ФІОТ');
    expect(dataSheet.getCell('A2').text).toContain('Академічна група');
    expect(dataSheet.getCell('B2').dataValidation?.formulae).toEqual([
      "'Довідник'!$A$2:$A$3",
    ]);
    expect(dataSheet.getRow(4).getCell(1).value).toBe('Email *');
    expect(dataSheet.getRow(4).getCell(5).value).toBe('Номер студентського *');
    expect(dataSheet.getRow(4).getCell(6).value).toBeNull();

    // Староста обирає групу один раз у B2 і вписує 2 студентів з 5-го рядка
    dataSheet.getCell('B2').value = catalog.groups[1].templateOption;
    dataSheet.getRow(5).values = [
      'st1@lll.kpi.ua',
      'Коваль',
      'Олег',
      'Петрович',
      'КВ10000001',
    ];
    dataSheet.getRow(6).values = [
      'st2@lll.kpi.ua',
      'Бондар',
      'Марія',
      'Іванівна',
      'КВ10000002',
    ];
    const filledBuffer = Buffer.from(await wb.xlsx.writeBuffer());

    const { rows, metadata } = await service.parseUploadedFile(
      filledBuffer,
      'ip-22-students.xlsx',
      'student',
    );
    expect(metadata).toMatchObject({
      role: 'student',
      layout: 'header-picker',
      pickerCell: 'B2',
      headerGroupRef: catalog.groups[1].templateOption,
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      rowNumber: 5,
      email: 'st1@lll.kpi.ua',
      groupRef: null,
    });
    expect(rows[1]).toMatchObject({
      rowNumber: 6,
      email: 'st2@lll.kpi.ua',
      groupRef: null,
    });
  });

  it('генерує спрощений шаблон для конкретної групи без колонки «Група» та без аркуша «Довідник» і розпізнає метадані', async () => {
    const catalog = makeCatalog(true);
    const fixedGroup = catalog.groups[0];
    const buffer = await service.generateTemplateBuffer(
      'student',
      { ...catalog, groups: [fixedGroup] },
      { fixedGroup },
    );

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Дані',
      'Інструкція',
      '_ThesisHubMeta',
    ]);
    expect(wb.getWorksheet('_ThesisHubMeta')!.state).toBe('hidden');

    const dataSheet = wb.getWorksheet('Дані')!;
    expect(dataSheet.getCell('B2').text).toContain('ІП-21');
    expect(dataSheet.getRow(4).getCell(1).value).toBe('Email *');
    expect(dataSheet.getRow(4).getCell(5).value).toBe('Номер студентського *');
    expect(dataSheet.getRow(4).getCell(6).value).toBeNull();

    // Користувач заповнює рядок 5 без колонки «Група»
    dataSheet.getRow(5).values = [
      'fixed.student@lll.kpi.ua',
      'Мельник',
      'Оксана',
      'Петрівна',
      'КВ99887766',
    ];
    const filledBuffer = Buffer.from(await wb.xlsx.writeBuffer());

    const { rows, metadata } = await service.parseUploadedFile(
      filledBuffer,
      'thesis-hub-template-students-ip-21.xlsx',
      'student',
    );
    expect(metadata).toMatchObject({
      role: 'student',
      layout: 'fixed',
      fixedGroupId: 15,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      rowNumber: 5,
      email: 'fixed.student@lll.kpi.ua',
      lastName: 'Мельник',
      firstName: 'Оксана',
      patronymic: 'Петрівна',
      studentNumber: 'КВ99887766',
      groupRef: null,
    });
  });

  it('автоматично спрощує шаблон керівників, коли у каталозі доступна лише одна кафедра', async () => {
    const base = makeCatalog(false);
    const singleDeptCatalog: InvitationCatalog = {
      ...base,
      departments: [base.departments[0]],
    };

    const buffer = await service.generateTemplateBuffer(
      'supervisor',
      singleDeptCatalog,
    );

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Дані',
      'Інструкція',
      '_ThesisHubMeta',
    ]);

    const dataSheet = wb.getWorksheet('Дані')!;
    expect(dataSheet.getCell('B2').text).toContain('ІПІ');
    expect(dataSheet.getRow(4).getCell(5).value).toBe('Посада');

    dataSheet.getRow(5).values = [
      'docent@kpi.ua',
      'Сидоренко',
      'Андрій',
      'Вікторович',
      'Доцент',
      'к.т.н.',
      'доцент',
    ];
    const filledBuffer = Buffer.from(await wb.xlsx.writeBuffer());

    const { rows, metadata } = await service.parseUploadedFile(
      filledBuffer,
      'supervisors-ipi.xlsx',
      'supervisor',
    );
    expect(metadata).toMatchObject({
      role: 'supervisor',
      layout: 'fixed',
      fixedOrgUnitId: 42,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      rowNumber: 5,
      email: 'docent@kpi.ua',
      orgUnitRef: null,
      position: 'Доцент',
      academicDegree: 'к.т.н.',
      academicTitle: 'доцент',
    });
  });

  it('відхиляє завантаження шаблону іншої ролі за метаданими', async () => {
    const catalog = makeCatalog(true);
    const buffer = await service.generateTemplateBuffer('student', catalog);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const dataSheet = wb.getWorksheet('Дані')!;
    dataSheet.getRow(2).values = [
      'student1@lll.kpi.ua',
      'Іваненко',
      'Іван',
      '',
      'КВ12345678',
      catalog.groups[0].templateOption,
    ];
    const filledBuffer = Buffer.from(await wb.xlsx.writeBuffer());

    await expect(
      service.parseUploadedFile(filledBuffer, 'students.xlsx', 'supervisor'),
    ).rejects.toThrow(BadRequestException);
  });

  it('генерує шаблон для адміністраторів із опцією головного адміна для суперадміна і розпізнає її при імпорті', async () => {
    const catalog = makeCatalog(true);
    const buffer = await service.generateTemplateBuffer('admin', catalog);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    const refSheet = wb.getWorksheet('Довідник')!;
    expect(refSheet.getCell('A2').value).toBe(SUPERADMIN_OPTION_LABEL);

    const dataSheet = wb.getWorksheet('Дані')!;
    dataSheet.addRow([
      'admin.new@kpi.ua',
      'Коваленко',
      'Олена',
      '',
      SUPERADMIN_OPTION_LABEL,
      'Головний координатор',
    ]);
    const filledBuffer = Buffer.from(await wb.xlsx.writeBuffer());

    const { rows } = await service.parseUploadedFile(
      filledBuffer,
      'admins.xlsx',
      'admin',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      email: 'admin.new@kpi.ua',
      lastName: 'Коваленко',
      firstName: 'Олена',
      orgUnitRef: SUPERADMIN_OPTION_LABEL,
      position: 'Головний координатор',
    });
  });

  it('парсить CSV із шапкою «Академічна група *: | ІП-21» без прихованого аркуша метаданих', async () => {
    const csv = [
      '\uFEFFШаблон запрошення: Студенти · ФІОТ;;;;',
      'Академічна група *:;ІП-21;;;',
      'Оберіть групу вище;;;;',
      'Email *;Прізвище *;Імʼя *;По батькові;Номер студентського *',
      'csv.st@lll.kpi.ua;Ткаченко;Дмитро;Олегович;КВ55443322',
    ].join('\r\n');

    const { rows, metadata } = await service.parseUploadedFile(
      Buffer.from(csv, 'utf8'),
      'ip-21.csv',
      'student',
    );

    expect(metadata).toEqual({ headerGroupRef: 'ІП-21' });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      rowNumber: 5,
      email: 'csv.st@lll.kpi.ua',
      lastName: 'Ткаченко',
      firstName: 'Дмитро',
      studentNumber: 'КВ55443322',
      groupRef: null,
    });
  });

  it('парсить CSV із крапкою з комою, UTF-8 BOM та лапками і колонкою кафедри', async () => {
    const csv = [
      '\uFEFFEmail;Прізвище;Імʼя;По батькові;Кафедра;Посада;Науковий ступінь;Вчене звання',
      'docent@kpi.ua;Петренко;Олег;Сергійович;"Кафедра інформатики та програмної інженерії (ІПІ) [#42]";Доцент;к.т.н.;доцент',
      ';;;;;;;',
    ].join('\r\n');

    const { rows, metadata } = await service.parseUploadedFile(
      Buffer.from(csv, 'utf8'),
      'supervisors.csv',
      'supervisor',
    );

    expect(metadata).toBeNull();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      rowNumber: 2,
      email: 'docent@kpi.ua',
      lastName: 'Петренко',
      firstName: 'Олег',
      patronymic: 'Сергійович',
      orgUnitRef: 'Кафедра інформатики та програмної інженерії (ІПІ) [#42]',
      position: 'Доцент',
      academicDegree: 'к.т.н.',
      academicTitle: 'доцент',
    });
  });

  it('відхиляє непідтримувані розширення файлів та файли без заголовка Email', async () => {
    await expect(
      service.parseUploadedFile(Buffer.from('hello'), 'list.pdf', 'student'),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.parseUploadedFile(
        Buffer.from('Невідома1,Невідома2\nval1,val2', 'utf8'),
        'bad.csv',
        'student',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
