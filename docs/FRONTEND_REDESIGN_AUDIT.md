# Flowra Frontend Redesign Audit

Status: audit baseline, no frontend implementation started.

## Design Read

Reading this as: a redesign-overhaul of a creator automation SaaS for creators and technical users, with a modern, premium, technical, and restrained visual language, using native CSS within the existing Vanilla JavaScript architecture.

## Design Dials

The `design-taste-frontend` skill uses three explicit dials. Flowra needs different density by surface while retaining one visual identity.

| Surface | Design Variance | Motion Intensity | Visual Density |
|---|---:|---:|---:|
| Landing page | 6 | 3 | 4 |
| Dashboard | 4 | 3 | 6 |
| API documentation | 4 | 2 | 5 |

Rationale:

- Landing should feel intentional and memorable without becoming experimental.
- Dashboard must optimize comprehension, state visibility, and repeated daily use.
- Documentation must optimize scanning, reading, navigation, and code retrieval.
- Motion remains functional: hover feedback, state transitions, drawers, dialogs, tabs, and loading feedback only.

## Skill Scope

The installed skill explicitly targets landing pages, portfolios, and visual redesigns. It explicitly marks dashboards, dense product UI, data tables, and multi-step product flows as out of scope.

Application to Flowra:

- Apply the skill directly to landing-page composition, content discipline, visual hierarchy, responsive behavior, and pre-flight checks.
- Apply its redesign protocol, token discipline, accessibility guardrails, anti-slop rules, and audit-first workflow across all surfaces.
- Do not force marketing-page patterns onto the dashboard or API reference.
- Keep dashboard patterns based on the existing application vocabulary and proven dense-product UI conventions.
- Do not add Fluent, Carbon, TanStack Table, or another large dependency during this redesign because the project is Vanilla JavaScript, its existing UI is functional, and a dependency migration would add risk without being required by the brief.

## Repository And Stack

- Frontend: Vanilla JavaScript, HTML, and CSS.
- Backend: Express/Node application serving the frontend and API.
- SPA routing: History API in `frontend/app.js` with clean route paths.
- Authentication: session token in local storage, validated through existing API helpers.
- Realtime state: Socket.IO.
- Drag ordering: SortableJS.
- Typography currently loaded from Google Fonts: Outfit, Inter or Plus Jakarta Sans, and JetBrains Mono.
- Icons: a mixture of inline stroke SVG, Unicode symbols, and emoji.
- Styling: one large dashboard stylesheet plus page-local inline styles for landing and documentation.
- Component model: view functions in `frontend/components/*.js` render markup into `#view`.
- No React, Vue, TypeScript, Tailwind, or formal component library.
- No lint, type-check, or production-build script in the root Flowra package. Validation must use the available test and syntax commands.

## Pages And Information Architecture

### Landing

File: `frontend/index.html`

Current sequence:

1. Sticky navigation.
2. Centered hero with release-version badge.
3. Six equal feature cards.
4. Four equal process cards.
5. Four pricing cards.
6. FAQ accordion.
7. Final CTA.
8. Footer.

Primary conversion paths:

- Register through `login?register=1`.
- Login or return to dashboard through the dynamic auth button.
- Review pricing.
- Read API documentation.

### Dashboard Application

Files: `frontend/app.html`, `frontend/app.js`, and `frontend/components/*.js`

Primary routes:

- `dashboard`
- `tasks`
- `assets`
- `metadata`
- `schedule`
- `settings`
- `billing`
- `apikeys`
- `users` for administrators

The app shell contains a desktop sidebar, topbar actions, mobile bottom navigation, dropdown menus, shared modal root, and shared toast root.

### API Documentation

File: `frontend/docs.html`

Current structure:

- Fixed topbar.
- Sticky endpoint sidebar with search.
- One vertical reference column.
- Dynamically generated endpoint sections.
- cURL, JavaScript, and Python tabs.
- Copy controls.
- API-key insertion into code examples.
- Language switch and mobile sidebar.

## Current Brand Tokens

- Brand: Flowra wordmark with a play-shaped mark.
- Main accent: blue, currently centered on `#3B82F6` and `#60A5FA`.
- Theme: dark-only visual language using near-black and cool slate surfaces.
- Display type: Outfit.
- Product/body type: Inter in dashboard/docs, Plus Jakarta Sans on landing.
- Code type: JetBrains Mono.
- Radius: inconsistent range from 8px controls to 24px CTA surfaces and pill buttons.
- Shadows: dark, relatively heavy in several elevated elements.
- Existing recognizable pattern: blue active state and dark creator-tool aesthetic.

## What Is Working And Should Be Preserved

- Flowra name, logo treatment, and blue brand accent.
- Current URL structure, route slugs, navigation labels, anchor IDs, and primary conversion paths.
- All product facts, plan names, prices, quotas, API behavior, and technical examples unless backend verification proves an error.
- Bilingual landing, dashboard, and documentation behavior.
- History API routing and `[data-spa]` link contract.
- Existing API helper, authentication, role checks, realtime updates, and state management.
- Existing accessible modal foundation: focus trap, Escape handling, focus restoration, and `aria-modal` behavior.
- Existing shared UI vocabulary: buttons, forms, cards, panels, task rows, segmented tabs, badges, tables, dropdowns, toasts, skeletons, and empty states.
- Existing dashboard data composition: key metrics, weekly activity, health, task states, quota, activity, queue, channel statistics, and administrator summaries.
- Endpoint data model and code-generation functions in API documentation.

## Main Design Problems

### Cross-Surface Consistency

- Landing and docs each define separate inline design systems while dashboard uses `style.css`.
- Neutral colors, text contrast, radii, controls, spacing, and shadows differ between surfaces.
- `card`, `panel`, and `data-panel` are visually overlapping concepts with inconsistent rules.
- Icon language mixes inline SVG, emoji, and text glyphs.
- Responsive density and touch target rules are inconsistent.

### Landing

- Centered hero, release badge, equal feature cards, equal process cards, and generic card rhythm match patterns the skill explicitly flags as templated.
- The release version is product metadata, not a useful hero message.
- Hero supporting copy exceeds the skill's preferred concise first-impression shape.
- The hero has no real product screenshot or real product component preview.
- The skill explicitly bans a fake dashboard assembled from decorative rectangles, so any product proof must be a real screenshot captured from the running application or a true embedded application view.
- Mobile navigation hides links instead of providing an accessible mobile menu.
- Section labels are used repeatedly, creating excessive eyebrow rhythm.
- Every major concept is placed inside a card, reducing hierarchy and visual variety.
- CTA wording varies for the same registration intent.
- FAQ buttons do not currently maintain `aria-expanded` and answer-region relationships.

### Dashboard

- Visual density becomes too small on mobile: some buttons and controls fall below recommended 44px touch targets.
- The mobile bottom navigation exposes only five routes and the hamburger behavior does not consistently open navigation at the smallest breakpoint.
- Sidebar icons are ambiguous Unicode symbols rather than a coherent accessible icon family.
- Topbar has several actions competing for attention, including a theme control that currently only reports a future feature.
- Dashboard uses many card boxes where grouping and separators could communicate hierarchy more effectively.
- KPI, status, quota, and panel systems have overlapping visual weight.
- Some generated strings remain Indonesian even when English is selected and rely on DOM translation after rendering.
- Several loading and error states are plain text inside empty-state containers rather than shaped skeleton/contextual error states.
- Tables rely primarily on horizontal scrolling on small screens.
- Clickable asset rows, dropzone, custom user selects, and schedule drag ordering lack complete keyboard alternatives.
- Many icon-only actions rely on `title` instead of explicit accessible names.
- Form labels are often visually present but not programmatically associated with inputs.
- Progress indicators generally lack `role="progressbar"` and value attributes.
- Dynamic images often lack explicit `alt` text.

### API Documentation

- Main content is capped at 1100px, leaving wide-screen space unused.
- Endpoints are rendered as one long vertical sequence instead of separating reference material and examples on large screens.
- Code tabs lack tab semantics and keyboard arrow navigation.
- Copy buttons can remain visually hidden while keyboard-focused.
- Search and API-key inputs rely on placeholders rather than labels.
- The mobile sidebar drawer lacks complete focus management, Escape behavior, and ARIA state.
- Sidebar link clicks suppress normal hash/history updates, weakening deep linking and browser navigation.
- Scroll-spy observers are recreated on language changes without disconnecting the previous observer.
- Response examples use a generic `div`, so multiline JSON whitespace can collapse.
- JSON syntax highlighting expects encoded quotes that the escaping helper does not produce.
- Parameter tables lack captions, scope relationships, and dedicated scrolling wrappers.
- Low-contrast dim text is used for essential labels at small font sizes.
- API-key values are inserted into an HTML value attribute through an incomplete attribute-escaping path.

## Existing Component Vocabulary

### Shared Page Structure

- `.page-fade`
- `.page-head`
- `.page-head-text`
- `.page-head-actions`
- `.toolbar`
- `.seg-tabs`
- `.seg-tab`

### Surfaces

- `.card`
- `.panel`
- `.data-panel`
- `.stat-card`
- `.kpi-card`
- `.status-card`

### Forms And Actions

- `.btn`
- `.btn-primary`
- `.btn-danger`
- `.btn-ghost`
- `.btn-sm`
- `.btn-icon`
- `.btn-icon-only`
- `.form-group`
- `.form-label`
- `.input`
- `.select`
- `.textarea`
- `.checkbox-custom`
- `.toggle-switch`

### Data And States

- `.task-item`
- `.task-info`
- `.task-meta`
- `.task-actions`
- `.data-table`
- `.badge`
- `.progress-bar`
- `.empty-state`
- `.empty-premium`
- `.page-loading`
- `.skel`
- `.toast`
- `.modal`

These classes should be refined and consolidated rather than replaced with a parallel component system.

## Interaction Contracts That Must Not Break

### Global Shell IDs

- `#app`
- `#view`
- `#sidebarOverlay`
- `#bottomNav`
- `#modalRoot`
- `#toastRoot`
- `#hamburgerBtn`
- `#pageTitle`
- `#pageSubtitle`
- `#wsStatus`
- `#wsStatusText`
- `#sidebarQuota`
- `#navSchedule`
- `#navApiKeys`
- `#navUsers`
- `#adminSeparator`

### Topbar IDs

- `#uploadMenu`, `#uploadMenuBtn`, `#uploadDropdown`
- `#ddImportBtn`, `#ddTiktokBtn`
- `#themeToggleBtn`
- `#notifMenu`, `#notifBtn`, `#notifBadge`, `#notifDropdown`, `#notifList`
- `#userMenu`, `#userMenuBtn`, `#userDropdown`
- `#ddLangBtn`, `#ddSettingsBtn`, `#ddLogoutBtn`

### Required Attributes And States

- `[data-spa]`
- `[data-route]`
- `[data-action]`
- `[data-id]`
- `[data-type]`
- `[data-field]`
- `[data-rel]`
- `[data-status]`
- `[data-count]`
- `[data-cat]`
- `[data-task-id]`
- `[data-preview]`
- `[data-keyid]`
- `[data-progress]`
- `[data-progress-msg]`
- `[data-copy]`
- `[data-close]`, `[data-cancel]`, `[data-confirm]`
- `.active`, `.open`, `.online`, `.offline`, and status-specific badge classes

### Dynamic Disclosure Warning

Several regions are shown and hidden through inline `style.display`, including render options, hook controls, watermark options, schedule configuration, footer settings, and progress regions. Redesign CSS must not override those states with `display: ... !important`.

### Secret Handling Warning

The newly generated API key appears in live markup for copy behavior. Redesign code must not duplicate that value through generated CSS content, debug markup, analytics hooks, screenshots, or logs.

## Target Design System Direction

### Theme

- Retain a dark theme across all three requested surfaces.
- Use one family of cool neutral surfaces and one blue brand accent.
- Avoid purple/lila expansion, neon glows, excessive gradients, and broad glass effects.
- Use solid surfaces as the baseline; reserve transparency for sticky navigation or overlays where depth has a functional purpose.

### Typography

- Keep Outfit as the display/brand face because it is already part of the product identity.
- Use one consistent body family across surfaces where feasible.
- Keep JetBrains Mono for code, API paths, IDs, and aligned numeric data.
- Use weight, spacing, and contrast before increasing raw heading size.

### Shape Rules

- Cards/panels: soft radius around 14-16px.
- Controls/inputs: 8-10px.
- Pills: only for compact statuses, language controls, and truly pill-shaped metadata.
- Do not use pill buttons as the default for every action.

### Surface Rules

- Cards only when containment or elevation communicates hierarchy.
- Use whitespace, alignment, grouped regions, and sparse dividers for ordinary sections.
- Unify `.card`, `.panel`, and `.data-panel` through common semantic tokens while retaining class names.
- Use tinted shadows tied to the cool background hue, not pure-black decorative shadows.

### State Rules

- Loading: skeletons that match final layout shapes.
- Empty: title, explanation, and one relevant next action where applicable.
- Error: contextual message with retry or recovery action where possible.
- Success: inline confirmation or toast based on persistence.
- Focus: visible two-pixel outline with sufficient offset and contrast.
- Active: not color-only; include a shape, border, or weight change.
- Reduced motion: disable nonessential transition and animation behavior.

## Planned Direction By Surface

### Landing

- Remove release-version metadata from the hero.
- Use an asymmetric hero with concise value proposition and a real application screenshot captured from the running project.
- Keep one primary registration CTA label consistently across navigation, hero, pricing, and final CTA.
- Move trust/product facts below the hero rather than putting micro-features beneath hero CTAs.
- Replace the six equal-card feature grid with an asymmetric composition based on real product capabilities.
- Present workflow with action labels such as Import, Prepare, Schedule, and Publish rather than generic step labels.
- Keep pricing facts intact while reducing decorative color variation between plan CTAs.
- Keep FAQ as an accessible accordion.
- Add a real mobile navigation menu.

### Dashboard

- Preserve current information architecture and API calls.
- Improve shell hierarchy: workspace/product identity, page context, primary upload action, then secondary controls.
- Reduce visual competition between KPI cards, status cards, quota, and panels.
- Keep charts only where they communicate the existing seven-day trend.
- Make system health explicitly derived from real states and not decorative status dots.
- Improve row, table, filter, bulk-action, and mobile behavior without renaming action hooks.
- Standardize loading, empty, error, disabled, and focus states.
- Improve accessible names, labels, progress semantics, keyboard operation, and image alternatives through targeted markup changes.

### API Documentation

- Preserve endpoint definitions and code generators.
- On large desktop, use three visual columns: endpoint navigation, reference details, and request/response examples.
- Collapse reference and examples into one column below the large-desktop breakpoint.
- Keep sidebar as an accessible drawer below tablet widths.
- Add proper tabs, table wrappers, labels, copy feedback, deep links, and current-location semantics.
- Fix response preformatting and syntax highlighting without changing endpoint data.

## Validation Plan

- Confirm all requested routes load.
- Confirm landing anchors, authentication links, language switch, mobile navigation, and FAQ behavior.
- Confirm every SPA route renders and navigation active states remain correct.
- Confirm API calls, authentication redirects, role visibility, Socket.IO updates, modal workflows, dropdowns, bulk actions, and upload flows remain wired.
- Confirm API docs search, deep links, language switch, tabs, copy, key insertion, and mobile drawer.
- Check mobile small, mobile large, tablet, laptop, and wide desktop breakpoints.
- Check horizontal overflow, code/table scrolling, and touch targets.
- Check keyboard order, visible focus, Escape behavior, dialogs, dropdowns, tabs, and drawers.
- Run JavaScript syntax checks.
- Run available backend test suite.
- Run available dependency audit.
- There is no project lint, type-check, or production-build script currently defined; report those as unavailable rather than claiming they ran.
- Use browser screenshots or automation if a usable local browser flow is available.

## Skill Pre-Flight Constraints To Enforce

- Declare the Design Read and dials before implementation.
- Preserve routes, information architecture, logo, navigation labels, analytics/action hooks, and accessibility wins.
- One theme, one accent family, and one documented radius system.
- No release/version label in the marketing hero.
- No fake dashboard built from decorative `div` rectangles.
- No three-equal-card feature row.
- No excessive section eyebrows.
- No duplicate CTA labels for the same intent.
- No visible em dash or en dash characters introduced by the redesign.
- No hand-rolled decorative SVG illustration.
- No generic filler copy or invented product metrics presented as facts.
- No hover-only essential controls.
- No placeholder-only form labels.
- No motion without a hierarchy, feedback, or state-transition purpose.
- Honor `prefers-reduced-motion`.
- Explicit mobile collapse for every multi-column layout.
- Re-read all visible copy before final delivery.

## Installation Record

Installed project skill:

`npx skills add https://github.com/Leonxlnx/taste-skill --skill "design-taste-frontend" --agent opencode -y --copy`

Installed at:

`.agents/skills/design-taste-frontend/SKILL.md`

The install is tracked by `skills-lock.json` and is visible through `npx skills list --json`.

## User-Provided Skill Reference

The user supplied the complete `tasteskill: Anti-Slop Frontend Skill` text in the conversation. Treat that supplied version as an explicit project instruction in addition to the installed copy.

Additional constraints confirmed from the supplied reference:

- Do not start implementation until the brief inference, design dials, system choice, redesign mode, and audit are documented.
- The landing page must not use a fake dashboard made from decorative `div` rectangles. Use a real screenshot, generated image, real component preview, or a clearly labeled placeholder slot.
- Do not use centered-hero defaults, AI-purple gradients, generic glassmorphism, three equal feature cards, excessive eyebrow labels, decorative status dots, or unnecessary motion.
- Use one accent family, one theme, and one documented radius system.
- Keep headline, supporting copy, CTA count, and hero top padding within the stated pre-flight limits.
- Do not duplicate CTA intent with multiple labels.
- Use real visual assets before considering hand-built substitutes. No image-generation tool is available in the current tool set, so the implementation must use an existing local asset, an actual application screenshot, or a clearly labeled placeholder rather than inventing a fake visual.
- Respect the explicit mobile collapse rules for asymmetric layouts.
- Do not add third-party imports without checking the relevant `package.json` first.
- Use the skill's motion guidance only where motion communicates hierarchy, feedback, storytelling, or a state transition. Keep reduced-motion behavior explicit.
- The skill is explicitly out of scope for dashboards, data tables, and multi-step product UI. Those surfaces require product-UI judgment, preservation of existing interaction contracts, and targeted accessibility improvements rather than blindly applying landing-page patterns.
- Run the complete pre-flight review before final delivery, including copy review, accent/theme/radius consistency, contrast, CTA wrapping, asset strategy, no-dash-character rule for newly introduced visible copy, mobile behavior, reduced motion, and validation coverage.

Implementation remains intentionally paused. This document is the recorded baseline for the next implementation request.
