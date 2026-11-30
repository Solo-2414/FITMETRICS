---
description: "Admin AI Assistant: working New chat, multi-select delete of conversations, and answers grounded in the gym's real data through read-only tools."
agent: 'agent'
---
# Task 37: Admin AI Assistant

Use `design-freeze`, `toast-feedback`, `skeleton-fidelity` and `verify-before-done`.

## How to use my notes
Notes come from an older snapshot; read the current code first and verify. Edit in place, keep the look. Never open `.env` or print API keys. Do not change the AI provider, key pool, model chain or quota logic unless a bug requires it.

## Files
`frontend/src/pages/admin/AdminAssistant.jsx` (+ `.module.css`), `backend/src/routes/ai.js` (`GET /admin/ai/conversations`, `GET .../:id`, `DELETE .../:id`, `POST /admin/ai/chat`, quota), `backend/src/services/aiAssistant.js` (`toolDeclarations`, `runTool`, `systemInstruction`, `chatWithAssistant`), `backend/src/services/ai/*`, tables `chatbot_conversations` and `chatbot_messages` (messages cascade on conversation delete), migrations 036 to 039, `backend/scripts/test-ai-assistant.mjs`.

## Part A: "New chat" must work
Leads: `newChat()` sets `conversationId = null`, `isNewChat = true` and clears messages, but `loadHistory` depends on `conversationId` and `isNewChat` and can re-select the first conversation or never reset the flag; there is no visible draft in the history list; the conversation is only created on the first message.
Required behavior: clicking New chat immediately shows an empty chat with a "New conversation" draft entry selected at the top of the history (not saved until the first message), clears messages, errors and the input, focuses the input, and works on mobile and with the keyboard. It is disabled only while a reply is being generated. Sending the first message creates the conversation on the server with a title taken from the first user message (trimmed to about 60 characters). Selecting an old conversation discards an empty draft; if the draft has typed text, confirm first. Find and fix the actual cause, and make sure loading history again never overrides a deliberate new chat.

## Part B: Delete multiple chats
- History panel gets a "Select" mode: a checkbox on each item, "Select all" and "Clear", a count, and "Delete selected". Exit select mode with Escape or a Cancel button. Single delete keeps working.
- Backend: `DELETE /admin/ai/conversations` with body `{ ids: [uuid...] }` (1 to 50, all valid UUIDs, deduplicated). Only conversations owned by `req.user.id` can be deleted; ids that are not owned or do not exist are reported, not deleted, and never reveal other users' data. Run it as one operation, return `{ deleted: n, skipped: n }`, audit it (`ai_conversations_deleted` with the count only), and rate limit it. Make sure this route does not clash with `/:id` routing.
- Frontend: confirm dialog stating the count ("Delete 3 conversations? This cannot be undone."), disabled controls while deleting, update the list from the response, switch to a new chat if the open conversation was deleted, toast with the result, friendly error on failure.

## Part C: Answers must come from the available data
Current design (verify): Gemini function calling over a fixed tool list in `aiAssistant.js`; the system instruction says to answer only from tool results and otherwise say "I do not have data for that."
Do:
1. Inventory the tools that exist and the data the app actually holds: members and their statuses, memberships (active, expiring, expired, queued), plans, coaches and their rates, payments (method, amount, date), walk-ins, attendance (check-ins, peak hours and days), announcements, gym settings (hours, capacity, contact), reports generated, churn and prediction snapshots.
2. List 25 realistic admin questions across revenue, attendance, memberships, members, coaches, plans and settings ("How much did we earn last month?", "Which plan is most popular?", "Who is expiring this week?", "What are our peak hours?", "How many walk-ins this month?", "What does Coach X charge?", "What are the gym hours?", "How many members joined this month?"). For each, say which tool answers it today.
3. Add the missing read-only tools as typed database queries with strict parameters: dates validated and interpreted in Asia/Manila, a maximum range (for example 366 days), row limits, `period_label` in every result so the answer can state its scope. Return only what is needed (names only where required; no emails, phone numbers, ID data or secrets). Register them in `toolDeclarations` and `runTool`, and keep `MAX_TOOL_CALLS` and quota behavior intact.
4. Keep the grounding rules: every number comes from a tool; empty result means "no records for that period" (not an invention); anything outside the data gets the exact fallback sentence. The model must never see raw SQL or write queries.
5. Extend `test-ai-assistant.mjs` offline with a mocked model and a mocked data layer: each of the 25 questions maps to the expected tool, empty results are reported honestly, an out-of-scope question returns the fallback, and tool results never contain forbidden fields.
6. After seeding (task 33) I will test with real data; mention in your reply any question that cannot be answered because the data does not exist, and the table or column that would be needed.

## Verify before done
`node --check` on touched backend files, `npm run test:ai-assistant` (or the existing command), `npm run check:guards`; frontend `npm run build` and `npm run lint`.

## Final reply
1. The root cause of the New chat bug. 2. Files changed and any migration. 3. The question-to-tool table and the tools you added. 4. Manual tests: new chat twice in a row, new chat then refresh, first message creates a titled conversation, select 3 and delete, select all, delete the open conversation, try deleting with a bad id list via the API, ask five data questions and one out-of-scope question. 5. Risks and anything unverified. 6. What you ran vs only read.
