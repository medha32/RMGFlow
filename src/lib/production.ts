
export type ProductionRecord = {
  id: string;
  production_date: string;
  line: string;
  style: string;
  buyer: string | null;
  po_number: string | null;
  target_quantity: number;
  actual_quantity: number;
  operators: number;
  efficiency: number;
  status: string;
  created_at: string;
};

export function getDhakaDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error("Could not calculate Dhaka date.");
  }

  return `${year}-${month}-${day}`;
}

export function getRecentDhakaDateKeys(count: number): string[] {
  if (!Number.isInteger(count) || count < 1) {
    return [];
  }

  const today = getDhakaDateKey();
  const [year, month, day] = today.split("-").map(Number);

  const cursor = new Date(Date.UTC(year, month - 1, day));
  const dates: string[] = [];

  for (let i = count - 1; i >= 0; i--) {
    const current = new Date(cursor);
    current.setUTCDate(cursor.getUTCDate() - i);

    const y = current.getUTCFullYear();
    const m = String(current.getUTCMonth() + 1).padStart(2, "0");
    const d = String(current.getUTCDate()).padStart(2, "0");

    dates.push(`${y}-${m}-${d}`);
  }

  return dates;
}

export function formatDhakaDate(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00+06:00`);

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function formatShortDhakaDate(dateKey: string): string {
  const date = new Date(`${dateKey}T12:00:00+06:00`);

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
  }).format(date);
}
