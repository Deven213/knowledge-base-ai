# UI/UX audit — Knowledge Base AI (12 Dec 2026)

Scope: the whole application. Local only; nothing committed, pushed or deployed. Real data was only read (the app's built-in demo
workspace on the local database, 139 documents); no document or database was changed.

## How it was inspected

| Area | How |
| --- | --- |
| Chat, dashboard, documents, integrations, AI model settings, team settings | Seen live in the browser pane as the demo Owner (desktop 1280 px; tablet and phone widths for the shell and chat) |
| Login, landing, change password, invite | Seen live (landing, login, invite page) in both themes; the change-password screen by component tests |
| Super Admin console (`/platform`) | Seen live on a **scratch copy** of the database (a throwaway owner who is a platform admin): customers list, customer detail, audit log, in both themes at desktop and phone width |
| Doctor flow | Seen live on the scratch copy (invited a throwaway Doctor through the Team page, accepted the invitation, signed in: sidebar entry, the "not set up on this server" state) and on the **mock-AI test copy** (`npm run mock:start`: production build, fake Gemini, throwaway database): consultation list and detail (note editor, items to review, transcript, player) in both themes, desktop and phone. The "new consultation" dialog and the recording states (they need a microphone) were checked by component tests only. |

## What is already good (kept)

* One working answer page (tabs, cards, sources, Copy/Listen, languages) with its own token set, tested for contrast.
* A real accessible Modal (focus trap, scroll lock), a ConfirmDialog, a Switch, a PageHeader, role-aware navigation, feature flags.
* Server-side authorization on every API; the UI only hides controls. None of that is touched.

## Problems found, highest impact first

**A. Theme and consistency**
1. Dark mode existed on the chat screen only. Every other screen (dashboard, documents, settings, platform, consultations, login, landing) stayed white, and there was no theme switch anywhere outside chat.
2. No shared palette for the app shell: ~22 files hard-code `bg-white`, `border-slate-*`, `text-slate-*`; buttons, cards and inputs come from three different places (`globals.css` classes, `ui.tsx`, one-off class strings).
3. Four places use the browser's native `confirm()` (delete chat, delete document, disconnect drive, remove member). `ConfirmDialog` exists *because* embedded browsers never show native dialogs, so in those browsers these four buttons silently do nothing.
4. Loading is a lone spinner on every page (no skeletons), so layouts jump when data arrives.

**B. Navigation**
5. Settings is navigated three ways at once: a sidebar sub-list, a tab bar at the top of the page, and a Back button.
6. "Open Chat" is a big sidebar button *and* a hero card on the dashboard *and* a link in the chat sidebar (called "Dashboard", pointing at `/admin`).
7. The menu has no grouping: workspace work, configuration, platform administration and settings are one flat list. Nine more entries are "Coming soon" placeholders when their flags are on.
8. The chat header carried a second "Dashboard" button (removed on request). The chat sidebar link still goes to the admin area.
9. On phones the top bar has only a logo and a hamburger: no page title, no theme switch.

**C. Dashboard**
10. Three numbers only (documents, conversations, questions). Processing and failed documents are mentioned in a grey hint line, not shown as status; "1284.65 MB" is hard to read; there is no workspace information, no AI provider status except an error banner, no recent *activity* (only recent files), and the page is half empty.
11. The "Ask your documents" hero duplicates the sidebar button.

**D. Documents**
12. 139 files in one unbroken list: no sorting, no pagination, no counts per status, no summary of how many are ready for AI search, no details view, no bulk actions beyond "clear failed".
13. Status is shown only when something is wrong; a user cannot see at a glance that everything is searchable. Page count and passage (chunk) count are not shown together.
14. Delete uses the native `confirm()` (see 3).
15. Upload dialog: a spinner only. No byte progress, no separate "uploading" and "processing" phases, no way to remove a queued file, no up-front check of type or size.
16. The original file is **not stored** by the backend, so "open the original" is not possible without a backend change (see Remaining issues).

**E. Chat**
17. Long answers and sources are already structured, but the screen around them is plain: no workspace indicator, welcome area is mostly empty, composer and header styled separately from the rest of the app.
18. Chat history actions (delete) rely on native `confirm()` (see 3).

**F. Settings, team, security, platform, consultations, auth**
19. Each uses its own card, table and badge markup; tables are lists of rows with no consistent header, and on phones several rows overflow or wrap awkwardly.
20. Forms use different label, spacing and button conventions page to page.
21. The login and landing pages are light only and use a different button and card style from the app.

**G. Responsive**
22. The sidebar becomes a drawer below 1024 px (good) but the drawer, the top bar and the chat sidebar are three separate implementations. Long file names and tables are the main overflow risks.

## Plan (module by module)

1. **Design system**: one set of tokens for the whole app (light and dark, the dark values taken from the approved reference), shared components in `components/ui.tsx` (Card, StatTile, StatusBadge, Skeleton, DataTable parts, Tabs, Field, Input, Button classes, EmptyState), a theme switch everywhere.
2. **Shell and navigation**: grouped sidebar, one way into settings, theme switch and account block in the footer, a useful phone top bar.
3. **Chat** (highest priority): header, source picker, composer, loading state, history; native confirm replaced.
4. **Dashboard**: real numbers only, status first, recent activity, shortcuts, workspace and AI status.
5. **Documents and upload**: status summary, search, filter chips with counts, sort, table on desktop and cards on phones, pagination, details drawer, bulk select and delete, upload with real progress.
6. **Settings, team, security, integrations, AI models**: same components, native confirm replaced.
7. **Platform console and consultations**: same components.
8. **Auth and landing**: themed, same buttons and cards.
9. Verify every page in both themes at desktop, tablet and phone; TypeScript, lint, tests, production build.

## Decisions that need your attention

* The brief says "respect the system theme when nothing is saved". You asked earlier today that chat open **white** and the user change it if they want, so the app opens **light** unless the person chose dark. This is one line to change back (`DEFAULT_THEME` in `src/lib/theme.ts`).

## What was implemented (all local, nothing committed, pushed or deployed)

| Module | Changes |
| --- | --- |
| **Design system** | One palette for the whole app in light and dark (`data-theme`, saved as `kb.theme`, no flash on load). Shared pieces in `src/components/ui.tsx`: `SectionCard`, `StatTile`, `ProgressBar`, `Skeleton`, `Toast`, `Field`, `TableFrame`, `Switch`, `formatBytes`. Solid coloured buttons keep a strong fill in dark, so white labels stay readable (checked by `tests/app-theme-scope.test.ts`). Rules are written down in `docs/ui-design-system.md`. |
| **Shell and navigation** | Sidebar grouped as Main / Configure / Platform, with a collapsed "Coming soon" group. Settings is reached through its own tabs (no second sidebar list). Account block and theme switch in the footer; the phone top bar has a menu, the name and the theme switch. Role-aware: a Doctor sees Consultations, a Super Admin sees Customers. |
| **Chat** | Redesigned welcome and composer, source picker and history; delete uses the in-page confirm dialog (not the native one that embedded browsers never show); `?conversation=<id>` opens a chat from the dashboard; skeletons while loading; a live seconds counter and a "taking longer than usual" message after 25 s; opens in the light theme unless the person chose dark. The answer page itself was not changed. |
| **Dashboard** | Real numbers only: documents ready / processing / failed, searchable passages, conversations, a readiness bar, recent conversations and documents, role-based shortcuts. Empty states tell the person what to do next. |
| **Documents and upload** | Status summary, search, filter chips with counts, sorting, table on desktop and cards on phones, pagination, details panel, select and bulk delete, confirm dialog for delete. Upload shows real byte progress (separate "uploading" and "processing" phases), lets you remove a queued file and checks type and size before sending. No backend change. |
| **Settings, Team, Security, Features, Integrations, AI models, Platform** | Same components throughout; tables become cards on phones; the native `confirm()` in Team and Cloud Drive is replaced by the in-page dialog; Platform customers, detail and audit log restyled. |
| **Login, landing, invite, change password** | `AuthShell` and `LandingHeader` share the app's buttons, cards and theme switch; password fields have a show/hide button; landing shows a real preview of the answer page. |
| **Consultations** | List, new-consultation dialog, detail, recorder panel, transcript, note editor and player restyled (markup and style only; the recording logic is unchanged from before). |

## Verification

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | clean |
| `npx eslint src tests scripts --max-warnings=0` | clean |
| `npx vitest run --maxWorkers=4` | **95 files passed, 2 skipped; 1739 tests passed, 2 skipped, 1 todo** (includes new test files for this work: theme scope, chat shell, dashboard, documents, upload dialog and progress, team table, settings tabs, cloud drive, top-level pages, feature management, platform cards, public screens, consultation restyle) |
| `npm run build` (Next 16.3.6, webpack) | succeeds; compiled and type-checked |
| Contrast (WCAG 4.5:1, 3:1 for large text) and sideways overflow, measured in the browser | **0 failures, no horizontal scroll** on: dashboard, documents, integrations (+ website scraper, Google Drive), AI models, settings (features, general, team, security), chat, platform customers / detail / audit log, landing, consultations (list, detail, not-set-up state), at 1280, 768 and 375 px, light and dark. The login and invite pages were checked at desktop width. |
| Real data | Read only: the local demo workspace (139 documents). Nothing was uploaded, deleted, saved or invited there. |

Problems the measurement found and that were fixed: sidebar group labels, chat disclaimer, empty history text and the "(optional)" labels were 2.6:1 in light (now `slate-500`); the red delete button turned salmon with white text in dark (now a fixed strong red, 4.5:1+ on hover too); `consultations:use` was checked without going through `can()` on the dashboard (an existing guard test caught it).

An existing test, `tests/consultation-panel-ui.test.tsx`, failed intermittently when the whole suite ran under load (a timing race between arming and releasing the "leave page?" guard). Its intent is unchanged; it now waits for the guard instead of assuming it is armed. Three full runs in a row passed afterwards, and a fourth at the end.

## Remaining issues and limits (stated plainly)

1. **Original file download** is not offered: the backend stores only the extracted text, not the uploaded file. Adding it is a backend/storage decision, so it was not done.
2. **Invitation links** cannot be copied again after they are created (the server keeps only a hash). The Team page says so; revoke and re-invite instead.
3. **Mutating flows against the real app** (upload, delete, bulk delete, clear failed, save settings) were not run on the real database, by design. They are covered by component tests with a mocked API, and the invite flow was run on the scratch copy.
4. **Recording** (microphone) and the new-consultation dialog were not driven live, only by component tests.
5. **Theme default:** the brief says to follow the system theme when nothing is saved; you asked for light first, so the app opens light. One line to change (`DEFAULT_THEME` and `THEME_INIT_SCRIPT` in `src/lib/theme.ts`).
6. The sidebar still lists Integrations sub-items under Integrations (kept: it is where the three source pages live).
7. Everything is uncommitted, together with the earlier work already in the tree.

## Screenshots

`E:\AI\data-mock\ui-redesign-demo\screenshots\` (ignored by git). Dark and light pairs unless noted.

* 01–07 desktop: dashboard, documents, chat, settings / team, integrations, settings / features, AI models
* 08–11 phone: dashboard, documents, chat, settings / team
* 12–13 login (light, dark); 18 invite (dark)
* 14–17 platform: customer detail (dark, light), customers list (light desktop and phone, e-mail addresses masked)
* 19–20 consultations, "not set up" state (dark, light)
* 21–23 landing (light and dark desktop, light phone)
* 24–28 consultations list and detail on the mock-AI copy (list light and dark, detail dark and light desktop, detail light phone). The note and transcript there are fixed fake text from the stand-in, marked "Test data" on screen.
