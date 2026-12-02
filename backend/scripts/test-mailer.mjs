import assert from 'node:assert/strict';
import { renderEmail, renderReceiptDocument } from '../src/services/mailer.js';

const churnReminder = renderEmail('expiry_reminder', {
  customMessage: 'We miss you at the gym.',
  memberName: 'Member',
  reminderKind: 'churn',
});
assert.equal(churnReminder.subject, 'A reminder from FITMETRICS');
assert.equal(churnReminder.text, 'We miss you at the gym.');

const expiryReminder = renderEmail('expiry_reminder', {
  expiryDate: '2026-12-10',
});
assert.equal(expiryReminder.subject, 'FITMETRICS membership expires on 2026-12-10');

const receiptDocument = renderReceiptDocument({
  gymName: 'Gym & Fitness',
  businessLegalName: 'Example Gym',
  businessTin: '123-456',
  receiptNumber: 'FM-2026-000001',
  dateTimePaid: 'Dec 3, 2026, 12:51 AM',
  memberName: '<script>unsafe</script>',
  planName: 'Weekly Pass',
  periodStart: '2026-12-16',
  periodEnd: '2026-12-22',
  subtotal: 300,
  discount: 10,
  amount: 290,
  method: 'Cash',
  cashTendered: 300,
  changeGiven: 10,
  vatStatus: 'non_vat',
});
assert.match(receiptDocument, /Gym &amp; Fitness/);
assert.match(receiptDocument, /FM-2026-000001/);
assert.match(receiptDocument, /Official Payment Receipt/);
assert.match(receiptDocument, /PHP 290\.00/);
assert.match(receiptDocument, /Non-VAT/);
assert.match(receiptDocument, /@media print/);
assert.match(receiptDocument, /background: #07111f/);
assert.match(receiptDocument, /background: #0d1b2e/);
assert.match(receiptDocument, /print-color-adjust: exact/);
assert.match(receiptDocument, /&lt;script&gt;unsafe&lt;\/script&gt;/);
assert.doesNotMatch(receiptDocument, /<script>/);
