import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  resolvePresetColumns,
  sanitizeSheetName,
} from './campaign-export.service.js';

describe('CampaignExportService helpers', () => {
  describe('sanitizeSheetName', () => {
    it('strips forbidden Excel characters and trims to 31 chars', () => {
      const used = new Set<string>();
      const raw = 'Кафедра [ПЗКС] / ФІОТ: група ІП-21*2026? довга назва';
      const name = sanitizeSheetName(raw, used);

      expect(name.length).toBeLessThanOrEqual(31);
      expect(name).not.toMatch(/[\\/?*[\]:]/);
      expect(used.size).toBe(1);
    });

    it('deduplicates colliding sheet names case-insensitively', () => {
      const used = new Set<string>();
      const first = sanitizeSheetName('ІП-21', used);
      const second = sanitizeSheetName('іп-21', used);
      const third = sanitizeSheetName('ІП-21', used);

      expect(first).toBe('ІП-21');
      expect(second).toBe('іп-21 (2)');
      expect(third).toBe('ІП-21 (3)');
    });

    it('falls back to Аркуш when input contains only forbidden characters', () => {
      const used = new Set<string>();
      expect(sanitizeSheetName('///???:::', used)).toBe('Аркуш');
    });
  });

  describe('resolvePresetColumns', () => {
    it('includes titleEn when requireEnglishTitle is true', () => {
      const orderCols = resolvePresetColumns('order_topics', true);
      expect(orderCols).toContain('titleUk');
      expect(orderCols).toContain('titleEn');
      expect(orderCols).toContain('supervisorFullName');

      const fullCols = resolvePresetColumns('full_report', true);
      expect(fullCols).toContain('titleEn');
      expect(fullCols).toContain('deadlinesMetPercent');
      expect(fullCols).toContain('defenseGrade');
    });

    it('omits titleEn when requireEnglishTitle is false', () => {
      const orderCols = resolvePresetColumns('order_topics', false);
      expect(orderCols).toContain('titleUk');
      expect(orderCols).not.toContain('titleEn');

      const fullCols = resolvePresetColumns('full_report', false);
      expect(fullCols).toContain('titleUk');
      expect(fullCols).not.toContain('titleEn');
    });
  });

  describe('ExcelJS workbook sanity check', () => {
    it('writes a valid xlsx buffer with sanitized Cyrillic sheet names', async () => {
      const workbook = new ExcelJS.Workbook();
      const used = new Set<string>();
      const sheet = workbook.addWorksheet(
        sanitizeSheetName('ІП-21 / Теми', used),
      );
      sheet.addRow(['№ з/п', 'ПІБ студента', 'Тема роботи (укр.)']);
      sheet.addRow([1, 'Петренко Іван', 'Система підтримки вибору керівника']);

      const raw = await workbook.xlsx.writeBuffer();
      const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      expect(buffer.length).toBeGreaterThan(0);

      const reloaded = new ExcelJS.Workbook();
      await reloaded.xlsx.load(buffer as unknown as ArrayBuffer);
      expect(reloaded.worksheets[0]?.name).toBe('ІП-21 Теми');
      expect(reloaded.worksheets[0]?.rowCount).toBe(2);
    });
  });
});
