// Local-time formatting for chart axis / crosshair / legend.
// Data stays epoch UTC everywhere; conversion happens ONLY at render time.
// Intl without an explicit timeZone option follows the browser's timezone.

const tickTimeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const tickDateFmt = new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short' });
const fullFmt = new Intl.DateTimeFormat(undefined, {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** Axis tick label: HH:mm for intraday, dd MMM for daily */
export function formatTickTime(epochSec: number, isDaily: boolean): string {
  if (!Number.isFinite(epochSec)) return '';
  const d = new Date(epochSec * 1000);
  return isDaily ? tickDateFmt.format(d) : tickTimeFmt.format(d);
}

/** Crosshair / legend label: dd MMM HH:mm in browser-local time */
export function formatFullTime(epochSec: number): string {
  if (!Number.isFinite(epochSec)) return '';
  return fullFmt.format(new Date(epochSec * 1000));
}
