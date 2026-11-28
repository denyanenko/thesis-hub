import { BadRequestException } from '@nestjs/common';
import type { UserRole } from '../auth/auth.service.js';
import {
  DEGREE_LEVEL_LABELS_UA,
  SUPERADMIN_OPTION_LABEL,
  type AppliedPreviewContext,
  type BulkInvitationRowInput,
  type CatalogGroupItem,
  type CatalogOrgUnitItem,
  type InvitationCatalog,
  type ParsedSpreadsheetResult,
  type TemplateGenerationOptions,
  type TemplateScopeContext,
  type UploadPreviewDefaults,
} from './invitations.types.js';

const ID_SUFFIX_REGEX = /\[#(\d+)\]\s*$/;
const PURE_INT_REGEX = /^\d+$/;

const SUPERADMIN_REF_ALIASES = new Set([
  SUPERADMIN_OPTION_LABEL.toLowerCase(),
  'головний адміністратор',
  'суперадмін',
  'суперадміністратор',
  'superadmin',
  'увесь університет',
]);

const UA_TRANSLIT_MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  є: 'ie',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  ї: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  ю: 'iu',
  я: 'ia',
};

export function toTemplateFilenameSlug(input: string, maxLength = 32): string {
  const lower = input.toLowerCase().trim();
  let result = '';

  for (const ch of lower) {
    if (ch in UA_TRANSLIT_MAP) {
      result += UA_TRANSLIT_MAP[ch];
    } else if (/^[a-z0-9]$/.test(ch)) {
      result += ch;
    } else if (ch === '-' || ch === '_' || /\s/.test(ch)) {
      result += '-';
    }
  }

  return result
    .replaceAll(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLength)
    .replace(/-$/, '');
}

function buildTemplateFilename(role: UserRole, suffixSource?: string): string {
  const base = `thesis-hub-template-${role}s`;
  if (!suffixSource) return `${base}.xlsx`;
  const slug = toTemplateFilenameSlug(suffixSource);
  return slug ? `${base}-${slug}.xlsx` : `${base}.xlsx`;
}

function formatOrgUnitDisplay(unit: CatalogOrgUnitItem): string {
  return unit.shortName ? `${unit.name} (${unit.shortName})` : unit.name;
}

function formatGroupDisplay(group: CatalogGroupItem): string {
  return `${group.name} — ${group.educationalProgramName} (${DEGREE_LEVEL_LABELS_UA[group.degreeLevel]})`;
}

function collectSubtreeUnitIds(
  rootUnitId: number,
  orgUnits: CatalogOrgUnitItem[],
): Set<number> {
  const childrenByParent = new Map<number, number[]>();
  for (const unit of orgUnits) {
    if (unit.parentId === null) continue;
    const list = childrenByParent.get(unit.parentId) ?? [];
    list.push(unit.id);
    childrenByParent.set(unit.parentId, list);
  }

  const visited = new Set<number>();
  const queue: number[] = [rootUnitId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const children = childrenByParent.get(current) ?? [];
    for (const childId of children) {
      if (!visited.has(childId)) {
        queue.push(childId);
      }
    }
  }

  return visited;
}

function findGroupByRef(
  ref: string,
  groups: CatalogGroupItem[],
): CatalogGroupItem | undefined {
  const trimmed = ref.trim();
  if (!trimmed) return undefined;

  const idMatch = ID_SUFFIX_REGEX.exec(trimmed);
  if (idMatch) {
    return groups.find((g) => g.id === Number(idMatch[1]));
  }
  if (PURE_INT_REGEX.test(trimmed)) {
    const byId = groups.find((g) => g.id === Number(trimmed));
    if (byId) return byId;
  }

  const lower = trimmed.toLowerCase();
  const byTemplate = groups.find(
    (g) => g.templateOption.toLowerCase() === lower,
  );
  if (byTemplate) return byTemplate;

  const byDisplay = groups.find(
    (g) => formatGroupDisplay(g).toLowerCase() === lower,
  );
  if (byDisplay) return byDisplay;

  const byName = groups.filter((g) => g.name.toLowerCase() === lower);
  return byName.length === 1 ? byName[0] : undefined;
}

function findOrgUnitByRef(
  ref: string,
  units: CatalogOrgUnitItem[],
): CatalogOrgUnitItem | undefined {
  const trimmed = ref.trim();
  if (!trimmed) return undefined;

  const idMatch = ID_SUFFIX_REGEX.exec(trimmed);
  if (idMatch) {
    return units.find((u) => u.id === Number(idMatch[1]));
  }
  if (PURE_INT_REGEX.test(trimmed)) {
    const byId = units.find((u) => u.id === Number(trimmed));
    if (byId) return byId;
  }

  const lower = trimmed.toLowerCase();
  const byTemplate = units.find(
    (u) => u.templateOption.toLowerCase() === lower,
  );
  if (byTemplate) return byTemplate;

  const byDisplay = units.find(
    (u) => formatOrgUnitDisplay(u).toLowerCase() === lower,
  );
  if (byDisplay) return byDisplay;

  const byExact = units.filter(
    (u) =>
      u.name.toLowerCase() === lower ||
      (u.shortName && u.shortName.toLowerCase() === lower) ||
      u.orgPath.toLowerCase() === lower,
  );
  return byExact.length === 1 ? byExact[0] : undefined;
}

export interface ResolvedTemplateScope {
  scopedCatalog: InvitationCatalog;
  scopeContext: TemplateScopeContext;
  filename: string;
}

/**
 * Визначає область дії шаблону та формат привʼязки:
 * - автофіксація, якщо обрано конкретну групу або в межах прав / піддерева лишився 1 варіант;
 * - режим однієї клітинки вибору в шапці (`layout === 'header'`) без колонки в таблиці;
 * - або класична таблиця з колонкою вибору в кожному рядку (`layout === 'column'`).
 */
export function resolveTemplateScope(
  role: UserRole,
  catalog: InvitationCatalog,
  options?: TemplateGenerationOptions,
): ResolvedTemplateScope {
  const wantsHeaderPicker = options?.layout === 'header';

  if (options?.groupId !== undefined) {
    if (role !== 'student') {
      throw new BadRequestException(
        'Фільтр за академічною групою доступний лише для шаблону студентів',
      );
    }

    const group = catalog.groups.find((g) => g.id === options.groupId);
    if (!group) {
      throw new BadRequestException(
        'Обрану академічну групу не знайдено серед активних груп у межах ваших прав',
      );
    }

    return {
      scopedCatalog: { ...catalog, groups: [group] },
      scopeContext: { fixedGroup: group },
      filename: buildTemplateFilename('student', group.name),
    };
  }

  if (options?.orgUnitId !== undefined) {
    const unit = catalog.orgUnits.find((u) => u.id === options.orgUnitId);
    if (!unit) {
      throw new BadRequestException(
        'Обраний структурний підрозділ не знайдено серед активних підрозділів у межах ваших прав',
      );
    }

    const subtreeIds = collectSubtreeUnitIds(unit.id, catalog.orgUnits);
    const unitLabel = formatOrgUnitDisplay(unit);
    const unitSlugBase = unit.shortName || unit.name;

    if (role === 'student') {
      const scopedGroups = catalog.groups.filter((g) =>
        subtreeIds.has(g.departmentId),
      );
      if (scopedGroups.length === 0) {
        throw new BadRequestException(
          'У межах обраного підрозділу немає активних академічних груп',
        );
      }
      if (scopedGroups.length === 1) {
        return {
          scopedCatalog: { ...catalog, groups: scopedGroups },
          scopeContext: { fixedGroup: scopedGroups[0] },
          filename: buildTemplateFilename('student', scopedGroups[0].name),
        };
      }
      return {
        scopedCatalog: { ...catalog, groups: scopedGroups },
        scopeContext: {
          scopeUnitLabel: unitLabel,
          singleTargetHeader: wantsHeaderPicker,
        },
        filename: buildTemplateFilename('student', unitSlugBase),
      };
    }

    if (role === 'supervisor') {
      const scopedDepts = catalog.departments.filter((d) =>
        subtreeIds.has(d.id),
      );
      if (scopedDepts.length === 0) {
        throw new BadRequestException(
          'У межах обраного підрозділу немає активних кафедр',
        );
      }
      if (scopedDepts.length === 1) {
        const dept = scopedDepts[0];
        return {
          scopedCatalog: { ...catalog, departments: scopedDepts },
          scopeContext: { fixedOrgUnit: dept },
          filename: buildTemplateFilename(
            'supervisor',
            dept.shortName || dept.name,
          ),
        };
      }
      return {
        scopedCatalog: { ...catalog, departments: scopedDepts },
        scopeContext: {
          scopeUnitLabel: unitLabel,
          singleTargetHeader: wantsHeaderPicker,
        },
        filename: buildTemplateFilename('supervisor', unitSlugBase),
      };
    }

    // role === 'admin': звужуємо до піддерева обраного підрозділу (якщо там лише 1 підрозділ — фіксуємо)
    const scopedUnits = catalog.orgUnits.filter((u) => subtreeIds.has(u.id));
    if (scopedUnits.length === 1) {
      const onlyUnit = scopedUnits[0];
      return {
        scopedCatalog: {
          ...catalog,
          isSuperAdmin: false,
          orgUnits: scopedUnits,
        },
        scopeContext: { fixedOrgUnit: onlyUnit },
        filename: buildTemplateFilename(
          'admin',
          onlyUnit.shortName || onlyUnit.name,
        ),
      };
    }
    return {
      scopedCatalog: {
        ...catalog,
        isSuperAdmin: false,
        orgUnits: scopedUnits,
      },
      scopeContext: {
        scopeUnitLabel: unitLabel,
        singleTargetHeader: wantsHeaderPicker,
      },
      filename: buildTemplateFilename('admin', unitSlugBase),
    };
  }

  // Без явного фільтра: автоматично спрощуємо шаблон, якщо в межах прав адміна лише 1 варіант
  if (role === 'student' && catalog.groups.length === 1) {
    const onlyGroup = catalog.groups[0];
    return {
      scopedCatalog: catalog,
      scopeContext: { fixedGroup: onlyGroup },
      filename: buildTemplateFilename('student', onlyGroup.name),
    };
  }

  if (role === 'supervisor' && catalog.departments.length === 1) {
    const onlyDept = catalog.departments[0];
    return {
      scopedCatalog: catalog,
      scopeContext: { fixedOrgUnit: onlyDept },
      filename: buildTemplateFilename(
        'supervisor',
        onlyDept.shortName || onlyDept.name,
      ),
    };
  }

  if (
    role === 'admin' &&
    !catalog.isSuperAdmin &&
    catalog.orgUnits.length === 1
  ) {
    const onlyUnit = catalog.orgUnits[0];
    return {
      scopedCatalog: catalog,
      scopeContext: { fixedOrgUnit: onlyUnit },
      filename: buildTemplateFilename(
        'admin',
        onlyUnit.shortName || onlyUnit.name,
      ),
    };
  }

  const headerSuffix = wantsHeaderPicker
    ? role === 'student'
      ? 'group'
      : role === 'supervisor'
        ? 'department'
        : 'unit'
    : undefined;

  return {
    scopedCatalog: catalog,
    scopeContext: {
      singleTargetHeader: wantsHeaderPicker,
    },
    filename: buildTemplateFilename(role, headerSuffix),
  };
}

/**
 * Підставляє привʼязку з метаданих шаблону, обраного значення в шапці файлу (B2),
 * значення за замовчуванням або єдиного доступного варіанту в межах прав адміністратора
 * для рядків без явної колонки.
 */
export function applyUploadContextDefaults(
  role: UserRole,
  catalog: InvitationCatalog,
  parsed: ParsedSpreadsheetResult,
  defaults?: UploadPreviewDefaults,
): {
  rows: BulkInvitationRowInput[];
  appliedContext: AppliedPreviewContext | null;
} {
  if (role === 'student') {
    const headerRef = parsed.metadata?.headerGroupRef?.trim();

    if (parsed.metadata?.fixedGroupId !== undefined) {
      const fixedId = parsed.metadata.fixedGroupId;
      const rows = parsed.rows.map((row) =>
        row.groupId == null && !row.groupRef?.trim()
          ? { ...row, groupId: fixedId }
          : row,
      );
      const group = catalog.groups.find((g) => g.id === fixedId);
      const label = group
        ? formatGroupDisplay(group)
        : (parsed.metadata.fixedLabel ?? `Група #${fixedId}`);
      return {
        rows,
        appliedContext: {
          groupId: fixedId,
          orgUnitId: null,
          label,
          source: 'template',
        },
      };
    }

    if (headerRef) {
      const matched = findGroupByRef(headerRef, catalog.groups);
      const rows = parsed.rows.map((row) => {
        if (row.groupId == null && !row.groupRef?.trim()) {
          return matched
            ? { ...row, groupId: matched.id }
            : { ...row, groupRef: headerRef };
        }
        return row;
      });
      return {
        rows,
        appliedContext: {
          groupId: matched?.id ?? null,
          orgUnitId: null,
          label: matched ? formatGroupDisplay(matched) : headerRef,
          source: 'header-picker',
        },
      };
    }

    let fallbackGroupId: number | undefined;
    let source: 'default' | 'single-scope' | undefined;

    if (defaults?.defaultGroupId !== undefined) {
      fallbackGroupId = defaults.defaultGroupId;
      source = 'default';
    } else if (catalog.groups.length === 1) {
      fallbackGroupId = catalog.groups[0].id;
      source = 'single-scope';
    }

    if (fallbackGroupId === undefined || !source) {
      return { rows: parsed.rows, appliedContext: null };
    }

    let appliedCount = 0;
    const rows = parsed.rows.map((row) => {
      if (row.groupId == null && !row.groupRef?.trim()) {
        appliedCount += 1;
        return { ...row, groupId: fallbackGroupId };
      }
      return row;
    });

    if (appliedCount === 0) {
      return { rows, appliedContext: null };
    }

    const group = catalog.groups.find((g) => g.id === fallbackGroupId);
    const label = group
      ? formatGroupDisplay(group)
      : `Група #${fallbackGroupId}`;

    return {
      rows,
      appliedContext: {
        groupId: fallbackGroupId,
        orgUnitId: null,
        label,
        source,
      },
    };
  }

  // supervisor або admin
  const allowedUnits =
    role === 'supervisor' ? catalog.departments : catalog.orgUnits;
  const headerRef = parsed.metadata?.headerOrgUnitRef?.trim();

  if (parsed.metadata?.fixedOrgUnitId !== undefined) {
    const fixedId = parsed.metadata.fixedOrgUnitId;
    const rows = parsed.rows.map((row) =>
      row.orgUnitId == null && !row.orgUnitRef?.trim()
        ? { ...row, orgUnitId: fixedId }
        : row,
    );
    const unit = allowedUnits.find((u) => u.id === fixedId);
    const label = unit
      ? formatOrgUnitDisplay(unit)
      : (parsed.metadata.fixedLabel ?? `Підрозділ #${fixedId}`);
    return {
      rows,
      appliedContext: {
        groupId: null,
        orgUnitId: fixedId,
        label,
        source: 'template',
      },
    };
  }

  if (headerRef) {
    const isSuperAdminChoice =
      role === 'admin' && SUPERADMIN_REF_ALIASES.has(headerRef.toLowerCase());
    const matched = isSuperAdminChoice
      ? undefined
      : findOrgUnitByRef(headerRef, allowedUnits);

    const rows = parsed.rows.map((row) => {
      if (row.orgUnitId == null && !row.orgUnitRef?.trim()) {
        if (matched) {
          return { ...row, orgUnitId: matched.id };
        }
        return { ...row, orgUnitRef: headerRef };
      }
      return row;
    });

    return {
      rows,
      appliedContext: {
        groupId: null,
        orgUnitId: matched?.id ?? null,
        label: isSuperAdminChoice
          ? SUPERADMIN_OPTION_LABEL
          : matched
            ? formatOrgUnitDisplay(matched)
            : headerRef,
        source: 'header-picker',
      },
    };
  }

  let fallbackOrgUnitId: number | undefined;
  let source: 'default' | 'single-scope' | undefined;

  if (defaults?.defaultOrgUnitId !== undefined) {
    fallbackOrgUnitId = defaults.defaultOrgUnitId;
    source = 'default';
  } else if (role === 'supervisor' && catalog.departments.length === 1) {
    fallbackOrgUnitId = catalog.departments[0].id;
    source = 'single-scope';
  } else if (
    role === 'admin' &&
    !catalog.isSuperAdmin &&
    catalog.orgUnits.length === 1
  ) {
    fallbackOrgUnitId = catalog.orgUnits[0].id;
    source = 'single-scope';
  }

  if (fallbackOrgUnitId === undefined || !source) {
    return { rows: parsed.rows, appliedContext: null };
  }

  let appliedCount = 0;
  const rows = parsed.rows.map((row) => {
    if (row.orgUnitId == null && !row.orgUnitRef?.trim()) {
      appliedCount += 1;
      return { ...row, orgUnitId: fallbackOrgUnitId };
    }
    return row;
  });

  if (appliedCount === 0) {
    return { rows, appliedContext: null };
  }

  const unit = allowedUnits.find((u) => u.id === fallbackOrgUnitId);
  const label = unit
    ? formatOrgUnitDisplay(unit)
    : `Підрозділ #${fallbackOrgUnitId}`;

  return {
    rows,
    appliedContext: {
      groupId: null,
      orgUnitId: fallbackOrgUnitId,
      label,
      source,
    },
  };
}
