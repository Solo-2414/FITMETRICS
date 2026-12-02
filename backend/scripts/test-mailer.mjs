import assert from 'node:assert/strict';
import { renderEmail } from '../src/services/mailer.js';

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
