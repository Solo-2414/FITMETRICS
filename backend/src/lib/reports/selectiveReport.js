import { formatPeriod, formatValue } from './format.js';

export const SELECTIVE_REPORT_SECTIONS = ['sales', 'membership', 'attendance', 'inactive'];

const sectionDefinitions = {
  sales: {
    label: 'Monthly Sales Summary',
    metrics: (summary) => [
      ['Total Revenue', summary?.revenue?.total, 'money'],
      ['Discounts', summary?.revenue?.discounts, 'money'],
      ['Paid Transactions', Number(summary?.revenue?.cashCount || 0) + Number(summary?.revenue?.onlineCount || 0), 'int'],
    ],
  },
  membership: {
    label: 'Daily Cash & GCash Collection Log',
    metrics: (summary) => [
      ['Cash Collected', summary?.revenue?.cash, 'money'],
      ['GCash / Online Collected', summary?.revenue?.online, 'money'],
      ['Paid Transactions', Number(summary?.revenue?.cashCount || 0) + Number(summary?.revenue?.onlineCount || 0), 'int'],
    ],
  },
  attendance: {
    label: 'Member Attendance Summary',
    metrics: (summary) => [
      ['Total Visits', summary?.attendance?.total, 'int'],
      ['Average Per Day', summary?.attendance?.averagePerDay, 'number'],
      ['Peak Window', summary?.attendance?.peak
        ? `${summary.attendance.peak.startHour}:00 - ${summary.attendance.peak.endHour}:00`
        : 'No data', 'text'],
    ],
  },
  inactive: {
    label: 'Expired & Inactive Member List',
    metrics: (summary) => [
      ['Expired in Last 7 Days', summary?.members?.expiredLast7Days, 'int'],
      ['Expiring Within 48 Hours', summary?.members?.expiringWithin48Hours, 'int'],
      ['Inactive Members', summary?.members?.inactive, 'int'],
    ],
  },
};

export function buildSelectiveReportSpec({ summary, sections, start, end, gymName, generatedBy, generatedAt = new Date() }) {
  if (!Array.isArray(sections) || sections.length === 0 || sections.some((section) => !SELECTIVE_REPORT_SECTIONS.includes(section))) {
    throw new TypeError('Selective report sections are invalid.');
  }

  const rows = sections.flatMap((section) => sectionDefinitions[section].metrics(summary).map(([metric, value, type]) => ({
    section: sectionDefinitions[section].label,
    metric,
    value: formatValue(type, value),
  })));

  return {
    gymName,
    title: 'Selective Reports Summary',
    period: formatPeriod(start, end),
    generatedBy,
    generatedAt,
    columns: [
      { key: 'section', label: 'Report Section' },
      { key: 'metric', label: 'Metric' },
      { key: 'value', label: 'Value' },
    ],
    rows,
  };
}
