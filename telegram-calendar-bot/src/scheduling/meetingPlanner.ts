import type { BusySlot, CalendarWindow } from "../calendar/types.js";

export type SlotOptions = {
  slotMinutes?: number;
  stepMinutes?: number;
  workStartHour?: number;
  workEndHour?: number;
};

export type ProposedSlot = {
  start: Date;
  end: Date;
};

export function findCommonSlots(
  busyByUser: BusySlot[][],
  window: CalendarWindow,
  options: SlotOptions = {}
): ProposedSlot[] {
  const slotMinutes = options.slotMinutes ?? 60;
  const stepMinutes = options.stepMinutes ?? 30;
  const workStartHour = options.workStartHour ?? 9;
  const workEndHour = options.workEndHour ?? 17;

  const slotMs = slotMinutes * 60 * 1000;
  const stepMs = stepMinutes * 60 * 1000;

  const slots: ProposedSlot[] = [];
  const startDay = startOfDay(window.start);
  const endDay = startOfDay(window.end);

  for (let day = startDay; day < endDay; day = addDays(day, 1)) {
    const dayStart = setTime(day, workStartHour, 0);
    const dayEnd = setTime(day, workEndHour, 0);

    for (let time = new Date(dayStart); time.getTime() + slotMs <= dayEnd.getTime(); ) {
      const slotStart = new Date(time);
      const slotEnd = new Date(time.getTime() + slotMs);

      if (isSlotFreeForAll(slotStart, slotEnd, busyByUser)) {
        slots.push({ start: slotStart, end: slotEnd });
      }

      time = new Date(time.getTime() + stepMs);
    }
  }

  return slots;
}

function isSlotFreeForAll(start: Date, end: Date, busyByUser: BusySlot[][]): boolean {
  return busyByUser.every(busySlots => isSlotFree(start, end, busySlots));
}

function isSlotFree(start: Date, end: Date, busySlots: BusySlot[]): boolean {
  return busySlots.every(busy => busy.end <= start || busy.start >= end);
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function setTime(date: Date, hours: number, minutes: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes, 0, 0);
}
