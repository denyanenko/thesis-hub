export type EctsGradeLetter = 'A' | 'B' | 'C' | 'D' | 'E' | 'FX';

export interface DefenseGradeScaleInfo {
  ects: EctsGradeLetter;
  national: string;
}

/**
 * Переводить підсумкову оцінку захисту (0–100) у шкалу ЄКТС та національну шкалу (КПІ ім. Ігоря Сікорського).
 */
export function getDefenseGradeScale(grade: number): DefenseGradeScaleInfo {
  if (grade >= 95) {
    return { ects: 'A', national: 'Відмінно' };
  }
  if (grade >= 85) {
    return { ects: 'B', national: 'Дуже добре' };
  }
  if (grade >= 75) {
    return { ects: 'C', national: 'Добре' };
  }
  if (grade >= 65) {
    return { ects: 'D', national: 'Задовільно' };
  }
  if (grade >= 60) {
    return { ects: 'E', national: 'Достатньо' };
  }
  return { ects: 'FX', national: 'Незадовільно' };
}
