import type { RecordObject } from "./types";

function calendarDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function taskDueLimit(now: Date, timeZone: string): string {
  const [year, month, day] = calendarDate(now, timeZone).split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

export function beyondTaskDueLimit(due: Date, limit: string, timeZone: string): boolean {
  return calendarDate(due, timeZone) > limit;
}

export function taskDeadline(value: FormDataEntryValue | null, timeZone?: string): string {
  const date = new Date(String(value ?? ""));
  if (!Number.isFinite(date.getTime())) throw new Error("Enter a due date and time.");
  if (timeZone) {
    const limit = taskDueLimit(new Date(), timeZone);
    if (beyondTaskDueLimit(date, limit, timeZone)) {
      throw new Error(`Choose a date on or before ${limit} (${timeZone}), or use Backlog.`);
    }
  }
  return date.toISOString();
}

const priorityOrder = ["high", "medium", "low"];
export function compareBacklog(left: RecordObject, right: RecordObject): number {
  return priorityOrder.indexOf(String(left.fields.priority)) - priorityOrder.indexOf(String(right.fields.priority))
    || left.title.localeCompare(right.title)
    || left.id.localeCompare(right.id);
}
