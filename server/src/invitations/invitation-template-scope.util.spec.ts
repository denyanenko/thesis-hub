import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  applyUploadContextDefaults,
  resolveTemplateScope,
  toTemplateFilenameSlug,
} from './invitation-template-scope.util.js';
import type { InvitationCatalog } from './invitations.types.js';

function makeMultiUnitCatalog(isSuperAdmin = true): InvitationCatalog {
  return {
    isSuperAdmin,
    actorOrgUnitId: isSuperAdmin ? null : 10,
    orgUnits: [
      {
        id: 1,
        name: 'КПІ ім. Ігоря Сікорського',
        shortName: 'КПІ',
        unitType: 'university',
        parentId: null,
        orgPath: 'КПІ',
        templateOption: 'КПІ ім. Ігоря Сікорського (КПІ) [#1]',
      },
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
        id: 20,
        name: 'Інститут прикладного системного аналізу',
        shortName: 'ІПСА',
        unitType: 'institute',
        parentId: 1,
        orgPath: 'КПІ / ІПСА',
        templateOption: 'Інститут прикладного системного аналізу (ІПСА) [#20]',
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
      {
        id: 50,
        name: 'Кафедра математичних методів системного аналізу',
        shortName: 'ММСА',
        unitType: 'department',
        parentId: 20,
        orgPath: 'КПІ / ІПСА / ММСА',
        templateOption:
          'Кафедра математичних методів системного аналізу (ММСА) [#50]',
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
      {
        id: 50,
        name: 'Кафедра математичних методів системного аналізу',
        shortName: 'ММСА',
        unitType: 'department',
        parentId: 20,
        orgPath: 'КПІ / ІПСА / ММСА',
        templateOption:
          'Кафедра математичних методів системного аналізу (ММСА) [#50]',
      },
    ],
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
        name: 'ІС-51мп',
        enrollmentYear: 2025,
        educationalProgramId: 6,
        educationalProgramName: 'Інформаційні системи та технології',
        degreeLevel: 'master',
        specialtyCode: 'F6',
        specialtyName: 'Інформаційні системи та технології',
        departmentId: 43,
        departmentName: 'Кафедра інформаційних систем та технологій',
        departmentShortName: 'ІСТ',
        orgPath: 'КПІ / ФІОТ / ІСТ',
        templateOption:
          'ІС-51мп — Інформаційні системи та технології (Магістр) [#16]',
      },
      {
        id: 17,
        name: 'КА-31',
        enrollmentYear: 2023,
        educationalProgramId: 7,
        educationalProgramName: 'Системний аналіз',
        degreeLevel: 'bachelor',
        specialtyCode: 'F4',
        specialtyName: 'Системний аналіз',
        departmentId: 50,
        departmentName: 'Кафедра математичних методів системного аналізу',
        departmentShortName: 'ММСА',
        orgPath: 'КПІ / ІПСА / ММСА',
        templateOption: 'КА-31 — Системний аналіз (Бакалавр) [#17]',
      },
    ],
  };
}

describe('invitation-template-scope.util', () => {
  describe('toTemplateFilenameSlug', () => {
    it('транслітерує українські назви груп та підрозділів у безпечний ASCII-слаг', () => {
      expect(toTemplateFilenameSlug('ІС-51мп')).toBe('is-51mp');
      expect(toTemplateFilenameSlug('ФІОТ')).toBe('fiot');
      expect(toTemplateFilenameSlug('Кафедра ІПІ (№1)')).toBe('kafedra-ipi-1');
    });
  });

  describe('resolveTemplateScope', () => {
    it('фіксує шаблон студентів для конкретної групи за groupId', () => {
      const catalog = makeMultiUnitCatalog();
      const resolved = resolveTemplateScope('student', catalog, {
        groupId: 16,
      });

      expect(resolved.scopedCatalog.groups.map((g) => g.id)).toEqual([16]);
      expect(resolved.scopeContext.fixedGroup?.id).toBe(16);
      expect(resolved.filename).toBe('thesis-hub-template-students-is-51mp.xlsx');
    });

    it('підтримує режим layout=header (вибір у шапці) із звуженням підрозділу та без нього', () => {
      const catalog = makeMultiUnitCatalog();

      const fiotHeader = resolveTemplateScope('student', catalog, {
        orgUnitId: 10,
        layout: 'header',
      });
      expect(fiotHeader.scopedCatalog.groups.map((g) => g.id)).toEqual([
        15, 16,
      ]);
      expect(fiotHeader.scopeContext.singleTargetHeader).toBe(true);
      expect(fiotHeader.scopeContext.scopeUnitLabel).toContain('ФІОТ');
      expect(fiotHeader.filename).toBe('thesis-hub-template-students-fiot.xlsx');

      const allHeader = resolveTemplateScope('student', catalog, {
        layout: 'header',
      });
      expect(allHeader.scopeContext.singleTargetHeader).toBe(true);
      expect(allHeader.filename).toBe('thesis-hub-template-students-group.xlsx');
    });

    it('звужує вибір груп студентів до піддерева факультету (якщо груп > 1) і автофіксує, якщо в піддереві 1 група', () => {
      const catalog = makeMultiUnitCatalog();

      const fiot = resolveTemplateScope('student', catalog, {
        orgUnitId: 10,
        layout: 'column',
      });
      expect(fiot.scopedCatalog.groups.map((g) => g.id)).toEqual([15, 16]);
      expect(fiot.scopeContext.fixedGroup).toBeUndefined();
      expect(fiot.scopeContext.singleTargetHeader).toBe(false);
      expect(fiot.filename).toBe('thesis-hub-template-students-fiot.xlsx');

      // ІПСА має лише 1 групу (КА-31) → автоматична фіксація
      const ipsa = resolveTemplateScope('student', catalog, { orgUnitId: 20 });
      expect(ipsa.scopedCatalog.groups.map((g) => g.id)).toEqual([17]);
      expect(ipsa.scopeContext.fixedGroup?.id).toBe(17);
      expect(ipsa.filename).toBe('thesis-hub-template-students-ka-31.xlsx');
    });

    it('автоматично фіксує кафедру для керівників, якщо в scope адміна лише 1 кафедра', () => {
      const base = makeMultiUnitCatalog(false);
      const deptAdminCatalog: InvitationCatalog = {
        ...base,
        actorOrgUnitId: 42,
        orgUnits: [base.orgUnits[3]],
        departments: [base.departments[0]],
        groups: [base.groups[0]],
      };

      const resolved = resolveTemplateScope('supervisor', deptAdminCatalog);
      expect(resolved.scopeContext.fixedOrgUnit?.id).toBe(42);
      expect(resolved.filename).toBe(
        'thesis-hub-template-supervisors-ipi.xlsx',
      );
    });

    it('звужує підрозділи для шаблону адміністраторів до піддерева факультету та автофіксує при виборі окремої кафедри', () => {
      const catalog = makeMultiUnitCatalog(true);

      // ФІОТ має 3 підрозділи в піддереві (ФІОТ + ІПІ + ІСТ) → звужений список без суперадміна
      const fiotAdmins = resolveTemplateScope('admin', catalog, {
        orgUnitId: 10,
        layout: 'header',
      });
      expect(fiotAdmins.scopedCatalog.isSuperAdmin).toBe(false);
      expect(fiotAdmins.scopedCatalog.orgUnits.map((u) => u.id)).toEqual([
        10, 42, 43,
      ]);
      expect(fiotAdmins.scopeContext.fixedOrgUnit).toBeUndefined();
      expect(fiotAdmins.scopeContext.singleTargetHeader).toBe(true);
      expect(fiotAdmins.filename).toBe('thesis-hub-template-admins-fiot.xlsx');

      // Кафедра ІПІ — лист дерева → автоматична фіксація
      const ipiAdmins = resolveTemplateScope('admin', catalog, {
        orgUnitId: 42,
      });
      expect(ipiAdmins.scopeContext.fixedOrgUnit?.id).toBe(42);
      expect(ipiAdmins.filename).toBe('thesis-hub-template-admins-ipi.xlsx');
    });

    it('викидає BadRequestException для groupId поза роллю student або неіснуючих ID', () => {
      const catalog = makeMultiUnitCatalog();
      expect(() =>
        resolveTemplateScope('supervisor', catalog, { groupId: 15 }),
      ).toThrow(BadRequestException);
      expect(() =>
        resolveTemplateScope('student', catalog, { groupId: 999 }),
      ).toThrow(BadRequestException);
      expect(() =>
        resolveTemplateScope('supervisor', catalog, { orgUnitId: 999 }),
      ).toThrow(BadRequestException);
    });
  });

  describe('applyUploadContextDefaults', () => {
    it('застосовує вибір старости з клітинки шапки (header-picker) — як зі списку, так і скорочену назву', () => {
      const catalog = makeMultiUnitCatalog();
      const baseRow = {
        rowNumber: 5,
        email: 'st@lll.kpi.ua',
        lastName: 'Іваненко',
        firstName: 'Іван',
        studentNumber: 'КВ12345678',
        groupId: null,
        groupRef: null,
      };

      const fromPickerOption = applyUploadContextDefaults('student', catalog, {
        rows: [baseRow],
        metadata: {
          role: 'student',
          layout: 'header-picker',
          pickerCell: 'B2',
          headerGroupRef: catalog.groups[1].templateOption,
        },
      });
      expect(fromPickerOption.rows[0].groupId).toBe(16);
      expect(fromPickerOption.appliedContext).toMatchObject({
        groupId: 16,
        source: 'header-picker',
      });

      const fromShortName = applyUploadContextDefaults('student', catalog, {
        rows: [baseRow],
        metadata: {
          headerGroupRef: 'ІП-21',
        },
      });
      expect(fromShortName.rows[0].groupId).toBe(15);
      expect(fromShortName.appliedContext).toMatchObject({
        groupId: 15,
        source: 'header-picker',
      });

      // Якщо староста вписав невідому групу — передається як groupRef для помилки у validateRows
      const unknownPick = applyUploadContextDefaults('student', catalog, {
        rows: [baseRow],
        metadata: {
          headerGroupRef: 'ХХ-99',
        },
      });
      expect(unknownPick.rows[0].groupId).toBeNull();
      expect(unknownPick.rows[0].groupRef).toBe('ХХ-99');
      expect(unknownPick.appliedContext).toMatchObject({
        groupId: null,
        label: 'ХХ-99',
        source: 'header-picker',
      });
    });

    it('пріоритет для студентів: fixedGroupId > headerGroupRef > defaultGroupId > single-scope', () => {
      const catalog = makeMultiUnitCatalog();
      const baseRow = {
        rowNumber: 5,
        email: 'st@lll.kpi.ua',
        lastName: 'Іваненко',
        firstName: 'Іван',
        studentNumber: 'КВ12345678',
        groupId: null,
        groupRef: null,
      };

      const fromTemplate = applyUploadContextDefaults(
        'student',
        catalog,
        {
          rows: [baseRow],
          metadata: {
            role: 'student',
            fixedGroupId: 15,
            headerGroupRef: 'ІС-51мп',
          },
        },
        { defaultGroupId: 17 },
      );
      expect(fromTemplate.rows[0].groupId).toBe(15);
      expect(fromTemplate.appliedContext?.source).toBe('template');

      const fromHeaderOverDefault = applyUploadContextDefaults(
        'student',
        catalog,
        {
          rows: [baseRow],
          metadata: { role: 'student', headerGroupRef: 'ІС-51мп' },
        },
        { defaultGroupId: 17 },
      );
      expect(fromHeaderOverDefault.rows[0].groupId).toBe(16);
      expect(fromHeaderOverDefault.appliedContext?.source).toBe(
        'header-picker',
      );

      // Якщо рядок уже має явну групу — вона не перезаписується
      const explicitRow = { ...baseRow, groupRef: 'КА-31' };
      const keptExplicit = applyUploadContextDefaults(
        'student',
        catalog,
        { rows: [explicitRow], metadata: null },
        { defaultGroupId: 16 },
      );
      expect(keptExplicit.rows[0].groupId).toBeNull();
      expect(keptExplicit.rows[0].groupRef).toBe('КА-31');
      expect(keptExplicit.appliedContext).toBeNull();
    });

    it('автоматично підставляє єдину кафедру для керівників (single-scope) і не чіпає порожній підрозділ для суперадміна', () => {
      const base = makeMultiUnitCatalog(true);
      const singleDeptCatalog: InvitationCatalog = {
        ...base,
        isSuperAdmin: false,
        departments: [base.departments[0]],
        orgUnits: [base.departments[0]],
      };

      const supRes = applyUploadContextDefaults('supervisor', singleDeptCatalog, {
        rows: [
          {
            rowNumber: 2,
            email: 'sup@kpi.ua',
            lastName: 'Петренко',
            firstName: 'Олег',
            orgUnitId: null,
            orgUnitRef: null,
          },
        ],
        metadata: null,
      });
      expect(supRes.rows[0].orgUnitId).toBe(42);
      expect(supRes.appliedContext).toMatchObject({
        orgUnitId: 42,
        source: 'single-scope',
      });

      const superAdminRes = applyUploadContextDefaults('admin', base, {
        rows: [
          {
            rowNumber: 2,
            email: 'new.super@kpi.ua',
            lastName: 'Сидоренко',
            firstName: 'Анна',
            orgUnitId: null,
            orgUnitRef: null,
          },
        ],
        metadata: null,
      });
      expect(superAdminRes.rows[0].orgUnitId).toBeNull();
      expect(superAdminRes.appliedContext).toBeNull();
    });
  });
});
