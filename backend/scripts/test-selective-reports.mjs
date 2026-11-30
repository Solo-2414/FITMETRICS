import assert from 'node:assert/strict';
import { buildSelectiveReportSpec } from '../src/lib/reports/selectiveReport.js';
import { buildReportCsv } from '../src/lib/reports/csvReport.js';
import { buildReportPdf } from '../src/lib/reports/pdfReport.js';

const spec = buildSelectiveReportSpec({
  summary: {
    revenue: { total: 1250, discounts: 50, cash: 700, online: 550, cashCount: 2, onlineCount: 1 },
    attendance: { total: 12, averagePerDay: 4, peak: { startHour: 8, endHour: 10 } },
    members: { expiredLast7Days: 2, expiringWithin48Hours: 3, inactive: 4 },
  },
  sections: ['sales', 'attendance'],
  start: '2026-10-01',
  end: '2026-10-31',
  gymName: 'FITMETRICS Test Gym',
  generatedBy: 'Test Admin',
});

assert.equal(spec.rows.length, 6);
assert.deepEqual([...new Set(spec.rows.map((row) => row.section))], [
  'Monthly Sales Summary',
  'Member Attendance Summary',
]);
assert.equal(spec.rows.find((row) => row.metric === 'Paid Transactions').value, '3');
assert.equal(spec.rows.find((row) => row.metric === 'Peak Window').value, '8:00 - 10:00');
assert.ok(spec.period.includes('Oct'));

const csv = buildReportCsv(spec).toString('utf8');
assert.ok(csv.includes('Monthly Sales Summary'));
assert.ok(csv.includes('Member Attendance Summary'));
assert.ok(!csv.includes('Daily Cash & GCash Collection Log'));
assert.throws(() => buildSelectiveReportSpec({ ...spec, sections: ['unknown'] }), /sections are invalid/);

const pdf = await buildReportPdf(spec);
assert.ok(pdf.subarray(0, 5).equals(Buffer.from('%PDF-')));

console.log('selective report exports: 10 assertions passed');
