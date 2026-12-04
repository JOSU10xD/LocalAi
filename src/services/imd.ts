import { addDays, validDate } from './agenda';

export const IMD_BULLETIN = 'https://mausam.imd.gov.in/responsive/all_india_forcast_bulletin.php';
const origin = 'https://mausam.imd.gov.in';

export function officialImdPDF(url: string) {
  return /^https:\/\/mausam\.imd\.gov\.in\/backend\/assets\/aiwfb_pdf\/[0-9a-f]{31,32}\.pdf$/i.test(url);
}

export function imdPDFLink(html: string) {
  const published = /id=["']default-block-btn["'][^>]*href=["'](?:\.\.|https:\/\/mausam\.imd\.gov\.in)?(\/backend\/assets\/aiwfb_pdf\/[0-9a-f]{31,32}\.pdf)["']/i.exec(html);
  if (!published) throw new Error('IMD did not publish a recognized bulletin link.');
  return origin + published[1];
}

export function imdTiming(pages: Array<{ text: string }>) {
  const header = pages[0]?.text.slice(0, 900) ?? '';
  const issue = /(?:^|\s)(\d{4}-\d\d-\d\d)\s+Time\s+of\s+Issue\s*:\s*((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)\s+hours\s+IST\b/i.exec(header);
  if (!issue || !validDate(issue[1]) || !/ALL INDIA WEATHER SUMMARY AND FORECAST BULLETIN/i.test(header)) return null;
  const declared = pages.some(page => /Forecast\s+and\s+warning\s+for\s+any\s+day\s+is\s+valid\s+from\s+0830\s+hours\s+IST\s+of\s+day\s+till\s+0830\s+hours\s+IST\s+of\s+next\s+day/i.test(page.text));
  if (!declared) return null;
  const date = issue[1];
  const issued = Date.parse(`${date}T${issue[2]}+05:30`);
  const through = Date.parse(`${addDays(date, 1)}T08:30:00+05:30`);
  const from = Math.max(issued, Date.parse(`${date}T08:30:00+05:30`));
  return Number.isFinite(issued) && issued < through ? { date, issued, from, through } : null;
}
