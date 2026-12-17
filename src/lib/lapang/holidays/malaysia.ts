export interface MalaysianHoliday {
  date: string; // YYYY-MM-DD
  name: string;
}

/**
 * Curated Malaysian national public holidays (2025–2027).
 */
export const MALAYSIA_PUBLIC_HOLIDAYS: readonly MalaysianHoliday[] = [
  // 2025
  { date: "2025-01-01", name: "New Year's Day" },
  { date: "2025-01-29", name: "Chinese New Year" },
  { date: "2025-01-30", name: "Chinese New Year (Day 2)" },
  { date: "2025-03-31", name: "Hari Raya Aidilfitri" },
  { date: "2025-04-01", name: "Hari Raya Aidilfitri (Day 2)" },
  { date: "2025-05-01", name: "Labour Day" },
  { date: "2025-05-12", name: "Wesak Day" },
  { date: "2025-06-02", name: "Agong's Birthday" },
  { date: "2025-06-07", name: "Hari Raya Haji" },
  { date: "2025-06-27", name: "Awal Muharram" },
  { date: "2025-08-31", name: "Merdeka Day" },
  { date: "2025-09-05", name: "Prophet Muhammad's Birthday" },
  { date: "2025-09-16", name: "Malaysia Day" },
  { date: "2025-10-20", name: "Deepavali" },
  { date: "2025-12-25", name: "Christmas Day" },

  // 2026
  { date: "2026-01-01", name: "New Year's Day" },
  { date: "2026-02-01", name: "Thaipusam / Federal Territory Day" },
  { date: "2026-02-17", name: "Chinese New Year" },
  { date: "2026-02-18", name: "Chinese New Year (Day 2)" },
  { date: "2026-03-20", name: "Hari Raya Aidilfitri" },
  { date: "2026-03-21", name: "Hari Raya Aidilfitri (Day 2)" },
  { date: "2026-05-01", name: "Labour Day" },
  { date: "2026-05-27", name: "Hari Raya Haji" },
  { date: "2026-05-31", name: "Wesak Day" },
  { date: "2026-06-01", name: "Agong's Birthday" },
  { date: "2026-06-16", name: "Awal Muharram" },
  { date: "2026-08-25", name: "Prophet Muhammad's Birthday" },
  { date: "2026-08-31", name: "Merdeka Day" },
  { date: "2026-09-16", name: "Malaysia Day" },
  { date: "2026-11-08", name: "Deepavali" },
  { date: "2026-12-25", name: "Christmas Day" },

  // 2027
  { date: "2027-01-01", name: "New Year's Day" },
  { date: "2027-02-06", name: "Chinese New Year" },
  { date: "2027-02-07", name: "Chinese New Year (Day 2)" },
  { date: "2027-03-10", name: "Hari Raya Aidilfitri" },
  { date: "2027-03-11", name: "Hari Raya Aidilfitri (Day 2)" },
  { date: "2027-05-01", name: "Labour Day" },
  { date: "2027-05-16", name: "Hari Raya Haji" },
  { date: "2027-05-20", name: "Wesak Day" },
  { date: "2027-06-06", name: "Awal Muharram" },
  { date: "2027-06-07", name: "Agong's Birthday" },
  { date: "2027-08-15", name: "Prophet Muhammad's Birthday" },
  { date: "2027-08-31", name: "Merdeka Day" },
  { date: "2027-09-16", name: "Malaysia Day" },
  { date: "2027-10-29", name: "Deepavali" },
  { date: "2027-12-25", name: "Christmas Day" },
];

const HOLIDAY_MAP = new Map<string, string>(
  MALAYSIA_PUBLIC_HOLIDAYS.map((h) => [h.date, h.name])
);

export function getMalaysianHolidayName(dateStr: string): string | null {
  return HOLIDAY_MAP.get(dateStr) ?? null;
}

export function isMalaysianHoliday(dateStr: string): boolean {
  return HOLIDAY_MAP.has(dateStr);
}

export function getHolidaysInRange(
  startDate: string,
  endDate: string
): MalaysianHoliday[] {
  return MALAYSIA_PUBLIC_HOLIDAYS.filter(
    (h) => h.date >= startDate && h.date <= endDate
  );
}
