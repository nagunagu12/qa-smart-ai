import type { WorkspaceSettings } from '../features/settings/settings-context';

function orderedDate(parts: Record<string, string>, format: WorkspaceSettings['date_format']) {
  const dateParts = format === 'YYYY-MM-DD'
    ? [parts.year, parts.month, parts.day]
    : format === 'DD/MM/YYYY'
      ? [parts.day, parts.month, parts.year]
      : [parts.month, parts.day, parts.year];
  return dateParts.join(format === 'YYYY-MM-DD' ? '-' : '/');
}

export function formatWorkspaceDate(
  value: string | null | undefined,
  settings: WorkspaceSettings,
  includeTime = false,
) {
  if (!value) return '—';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const parsed = new Date(dateOnly ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(parsed.getTime())) return value;

  try {
    const formattedParts = new Intl.DateTimeFormat('en', {
      timeZone: dateOnly ? 'UTC' : settings.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(parsed);
    const dateParts = Object.fromEntries(
      formattedParts
        .filter((part) => part.type === 'year' || part.type === 'month' || part.type === 'day')
        .map((part) => [part.type, part.value]),
    ) as Record<string, string>;
    const formattedDate = orderedDate(dateParts, settings.date_format);
    if (!includeTime || dateOnly) return formattedDate;
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: settings.timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(parsed);
    return `${formattedDate} ${time}`;
  } catch {
    return includeTime ? parsed.toLocaleString() : parsed.toLocaleDateString();
  }
}
