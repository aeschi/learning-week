const pad = (n: number) => String(n).padStart(2, "0");

export function formatDateTime(date: Date): string {
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = String(date.getFullYear()).slice(-2);
  return `${day}.${month}.${year} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

export function formatSliderTime(date: Date): string {
  return `${WEEKDAYS[date.getDay()]} ${pad(date.getDate())}.${pad(date.getMonth() + 1)}. ${pad(date.getHours())}:00`;
}

export function formatSpeed(ms: number): string {
  return `${ms.toFixed(1)} m/s`;
}
