# UI design system — Knowledge Base AI

One look for every screen, in two themes. Build screens from the pieces below; do not write a new variant of something that exists.

## Theme

* The theme is `data-theme="light|dark"` on `<html>`. A saved choice (`localStorage` key `kb.theme`) wins; with none saved the app opens **light**. A fixed script in `<head>` applies it before first paint (`src/lib/theme.ts`).
* `<body>` carries `kb-themed`. In dark, `globals.css` re-points the neutral colour scale (`slate-50…950`), the tints (`red/amber/emerald/blue/orange/teal/sky/violet-50/100/200/600/700/800/900`) and `brand-*`. So **you write the normal light utilities** (`bg-white`, `border-slate-200`, `text-slate-900`, `bg-emerald-50 text-emerald-700`) and the dark scheme follows. Never write `dark:` colour pairs for these, and never hard-code a hex colour in a component.
* Exceptions that need a fixed colour (a thumb that must stay white, a white label on a coloured button): use `text-white` on a coloured background (`bg-red-600`, `bg-brand-600`, `btn-dark`, `btn-danger`), or an arbitrary value such as `bg-[#fff]`.
* The AI answer page has its own tokens (`ans-*`); do not touch them.
* `ThemeToggle` (`components/theme/ThemeToggle.tsx`) is the only switch. It is in the sidebar footer, the phone top bar, the chat header, the landing header and `AuthShell` (sign-in, invite and change-password). A new screen outside the shell should use `AuthShell` or `LandingHeader` rather than adding its own.

## Type, space, shape

| What | Use |
| --- | --- |
| Page title | `PageHeader` (24 px semibold) — one per page |
| Section title | `SectionCard title` (15 px semibold) |
| Body | 14 px (`text-sm`); secondary text `text-slate-500`; captions 12 px (`text-xs`) |
| Numbers that are counts | `tabular-nums` |
| Radius | cards `rounded-xl` (`.card`), controls `rounded-lg` (`.btn`, `.input`), pills `rounded-full` |
| Borders | one thin border (`border-slate-200`), dividers `border-slate-100`. No double borders (a card inside a card). |
| Shadows | **none on surfaces.** Shadows only for things that float: menus, dialogs, toasts. |
| Page rhythm | sections `space-y-6`; inside a card `px-5`, header `pt-4 pb-3`; lists `divide-y divide-slate-100` |
| Colour | brand teal for "you are here" and links; navy (`btn-dark`) for the one main action of a screen; red only for danger or failure; amber only for "needs attention"; green only for "ok/ready". Do not add new accent colours. |

## Components (`src/components/ui.tsx` unless noted)

`PageHeader` · `SectionCard` (title, description, actions, `flush` for edge-to-edge tables and lists) · `StatTile` (label, number, hint, `tone`, optional `href`) · `Badge` (`green|red|amber|blue|slate`) · `Alert` · `EmptyState` · `Skeleton` and `.skeleton` · `ProgressBar` · `Toast` · `Field` (label + control + hint + error, wired for screen readers) · `TableFrame` + `table.kb-table` (never lets the page scroll sideways) · `Modal` · `RowMenu` · `Switch` · `Spinner` · `formatBytes` · `formatDate` · `ConfirmDialog` (`components/ConfirmDialog.tsx`).

Classes in `globals.css`: `.card`, `.btn` + `.btn-dark | .btn-primary | .btn-outline | .btn-ghost | .btn-danger`, `.btn-sm`, `.input`, `.label`, `.kb-table`, `.skeleton`.

## Rules

1. **Never use the browser's `confirm()` / `alert()` / `prompt()`.** Embedded browsers do not show them, so the button silently does nothing. Use `ConfirmDialog`.
2. **Loading = a skeleton the shape of the content**, not a lone spinner. A spinner is for a button that is working.
3. **Every list and table has an empty state** that says what to do next, and an error state that says what went wrong in plain words.
4. **No horizontal page scroll at 375 px.** Wide tables sit in `TableFrame`; or render cards below `md` and a table from `md` up. Long names `truncate` with a `title`.
5. **Touch targets** at least 36 px; every icon-only button has an `aria-label`; every control has a visible focus ring (the shared classes already do).
6. **Real data only.** A number on screen comes from the API; if the API does not return it, do not show it.
7. A page has one main action (`btn-dark`); other actions are `btn-outline` or `btn-ghost`.
8. Back buttons only on a page that has a real parent (an integration page, one consultation). Top-level pages reached from the sidebar have none.
