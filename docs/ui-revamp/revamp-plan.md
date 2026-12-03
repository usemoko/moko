# Moko UI Revamp Plan

Status: proposal · Branch: `ui/revamp` · Scope: `gui/` (desktop webview) on top of `@moko/ui`

This document critiques the current GUI and lays out a screen-by-screen plan for the revamp. It covers layout, information architecture, interaction and visual decisions. It does not prescribe code. Domain terms (Project, Focus, Focus recap, Practice problem, Grounded turn, Grounding confirmation, General help, Provider account, Independent/Assisted attempt, Hint, Clarification, Correction, Reused attempt) follow `docs/learning/GLOSSARY.md` and must keep their meaning. The revamp changes presentation, not domain rules.

---

## 0. TL;DR

Today the whole app is one route (`/`) that renders one vertical column. Every state (chat, Focus, Practice, Sources, grounding prompts, errors, model picker, composer and sign-in) is stacked into that column and shown or hidden by flags. It works, but it reads as a debugging harness, not a learning tool.

The revamp does five things:

1. **Give the app a shell.** Use a real three-region desktop layout: a collapsible sidebar, a main canvas, and an optional context panel. Drop the stray `<h1>Chat</h1>`.
2. **Make each surface a place.** Chat, Focus, Practice, Sources and Settings each get their own routed view with a header, and navigating between them stops toggling visibility.
3. **Make the Project the hub.** A Project gets a home screen (goal, progress, next step, chats, sources) instead of being a folder whose features hide in a `⋯` menu.
4. **Put the composer in charge.** The composer is docked at the bottom and owns the model picker, discussion attachments, grounding state and send. Inline consent prompts become a clear, single decision card.
5. **Calm, crafted visual language.** Use the existing warm palette, give DM Serif a deliberate role, apply a consistent type and spacing scale, use real icons, keep motion restrained, and design empty, loading and error states properly.

---

## 1. Critique of the current design

### 1.1 Global / shell

| Issue                                                                                           | Where                    | Why it hurts                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page-level `<h1>Chat</h1>` above everything                                                     | `routes/chat.tsx` main   | Wastes vertical space, is wrong for Focus and Sources views, and reads as a placeholder.                                                                        |
| `container` + `p-4` wrapper around the app                                                      | `routes/chat.tsx`        | A desktop app should be edge-to-edge. The centered container leaves dead gutters on wide windows and squeezes the sidebar.                                      |
| One route, everything flag-driven (`showFocus`, `showSources`, `projectFocus`…)                 | `routes/chat.tsx`        | There's no URL state, so there's no back/forward, no deep link and no restoring the view on relaunch. Users can't build a mental model of where they are.       |
| Errors render as bare `<p>` + "Retry" stacked in the column                                     | `ChatError`              | Errors appear between the content and the composer, push the layout around, and have no visual severity.                                                        |
| Sign-in (`AgentAuthSection`) renders under the composer with raw `<button>`/`<select>` elements | `agent-auth-section.tsx` | These are unstyled native controls in an otherwise styled app. The first-run experience is the least polished screen, and it's the first thing a new user sees. |
| `<title>moko</title>`, Vite favicon                                                             | `index.html`             | Small, but it signals an unfinished product.                                                                                                                    |
| Dark mode follows the OS only                                                                   | `main.tsx`               | Fine as a default, but there's no in-app override.                                                                                                              |

### 1.2 Sidebar (`chat-sidebar.tsx`)

- **The hierarchy is flat and noisy.** Every Project row always shows three affordances (folder, `⋯`, `✎`), and every chat row always shows `×`. Text glyphs (`×`, `⋯`, `✎`, `+`) stand in for icons, and they render inconsistently across fonts.
- **The most important features are hidden.** Focus and Sources, the product's differentiators, sit inside a `⋯` dropdown next to "Delete". Users won't find them.
- **"Goal & path" is jargon,** and it lives in a modal rather than on the Project's own surface.
- **Delete is one click away on every chat row,** right next to the title. The confirm dialog catches mistakes but adds friction to a destructive action that shouldn't be that prominent.
- **Nothing indicates state.** You can't see which chat has a practice problem in progress, which Project has new progress, or how recent anything is. There's no search.
- **Projects can't be collapsed.** With five or more Projects, standalone chats fall below the fold.
- **The "New chat" primary button** is full-width and black at the top. It's heavy for an action that should be one keystroke away (⌘N).
- **The whole sidebar disables during streaming or navigation** (`disabled={sidebarNavLocked}`). It reads as frozen. Users should still be able to browse, with only conflicting actions guarded.

### 1.3 Chat view

- **The conversation has no frame.** There's no header with the chat title, its Project, or actions. You can't tell what you're looking at.
- **The attribution badge** (`Provider · account · model`) sits on every assistant message. It's useful metadata, but it repeats on every turn and competes with the content.
- **Grounding footer** is a muted text list. Citations are the trust feature of grounded learning, so they deserve to be first-class chips that open the source.
- **The streaming placeholder** ("Thinking…" with a spinner inside a bubble) is fine. There's no stop button.
- **The action row under the conversation** ("Practice", "Start Project", "Retry feedback") floats between the messages and the composer. There's no clear owner, and "Start Project" is a big secondary button on every standalone chat.
- **The hint offer** is a sentence plus two equal-weight buttons inline in the column, easy to miss and visually equal to errors.
- **Model picker** is three native-ish selects (provider/account/model) rendered _above_ the composer on every turn. That's too much chrome for a setting that changes rarely.
- **Composer** is a default textarea and a separate "Send" button stacked vertically. It doesn't auto-grow, has no ⌘/Ctrl+Enter hint, and there's no visual container.
- **The discussion attachment** ("Discussing Focus claim: …" + Remove) is a bordered box above the composer. Good concept, weak form.

### 1.4 Grounding & reuse confirmation

- **Placement.** Both the consent card and the "unavailable" card render _below the conversation_, between messages and errors. It's a privacy decision that's easy to miss, and the composer stays visible next to it.
- **The copy is engineer-facing:** "(data kind: source excerpts)", "Eligible connected accounts (switch in the model picker if you want grounded help)".
- **The two choices aren't clearly different.** "Confirm and send" and "Continue with general help" look nearly the same, and nothing explains what the learner gives up by choosing general help.
- When an account is ineligible, the fix ("switch in the model picker") points to a control elsewhere instead of offering the switch right there.

### 1.5 Focus (chat-scoped and Project-scoped)

- **Too many surfaces stack together.** `ProjectFocusRecap` / `FocusRecap` cards stack with `PracticeFocus`, plus a loose `<p>` warning ("Leave the problem to save your draft…"). The view has no single primary purpose.
- **The recap is a Card with nested sections** (Activity / Claims / Next step / Goal), each with a small `text-sm font-medium` header. Everything has the same weight, nothing guides the eye, and the "Next step" (the one thing to _do_) isn't visually primary.
- **Claims are paragraphs with "Inspect" and "Discuss" buttons.** The evidence behind each claim (cited attempts) is the core trust mechanism, and it's hidden behind a toggle that expands an unstyled bordered box.
- **The "Refresh" action** sits in the card header with secondary styling. It's unclear when a recap is stale.
- **Getting back to chat** is an easy-to-miss ghost button inside Practice, and Focus has no persistent way back.

### 1.6 Practice problem (`practice-focus.tsx`)

- **The action bar has six buttons of mixed variants:** Submit, Get help, Reveal solution, Mark solution seen, Leave problem, Skip practice. Choice paralysis, at the exact moment the learner should be thinking.
- **Each action changes the attempt classification differently** (Independent vs Assisted, revealed), but the UI doesn't show those consequences before the click. "Reveal solution" sits next to "Submit" at the same visual weight.
- **"Mark solution seen" vs "Reveal solution"** is a confusing distinction to put on screen.
- **The problem statement is plain `<p>` text** in a card. It's the hero of this screen and should look like it.
- **The response textarea is default-sized,** even though it's where the learner does real work.
- **There's no sense of time or focus mode.** The sidebar, model picker and everything else stay visible.
- **The status Badge** (In progress / Independent attempt…) is the only status indicator, and it's small.

### 1.7 Sources (`project-sources.tsx`)

- **It replaces the chat column** instead of being a place in the Project. Back navigation is a ghost "Back" button.
- **A single list + form flips between create, rename, replace and PDF-preview states** in one card. There's no drag-and-drop, and the URL, paste and file inputs are stacked together, so it's unclear which one to use.
- **The eligibility notice** ("The selected account cannot receive source excerpts. Connect Sign in with ChatGPT or a Kimi For Coding key…") is a plain sentence at the top. It's important, but it isn't designed as a warning, and it isn't actionable.
- **Source rows show `name (kind)`** with no icon, size, date or indexing status.
- **The source detail view** has five same-looking buttons in a row and preview text in a `pre`-like block.

### 1.8 Project dialog (`project-dialog.tsx`)

- **A two-phase flow** (name + goal → AI-drafted path + next step) is a good idea, but it's crammed into a `sm:max-w-md` dialog with stacked textareas and four or five buttons ("Use suggestion", "Skip suggested path", "Keep current path", "Clear path"…).
- **"Path" isn't defined anywhere for the user.**
- **Editing a Project's goal** re-opens the same creation modal. Editing should happen inline on the Project home.

### 1.9 Accounts & model selection

- **Account management only exists inside the chat column,** and only when you're logged out or need re-login. A signed-in user can't manage accounts anywhere.
- **The raw HTML controls** have no hierarchy, no provider logos (generic marks are fine) and no explanation of OAuth vs API key.
- **The device-code flow** ("Enter code **X** at url") is a plain sentence. The code should be big, copyable and the main thing on the screen.

---

## 2. Design principles for the revamp

1. **One primary action per screen.** Each view has one obvious thing to do: in Chat that's typing, in Focus it's the next step, and in Practice it's writing the answer. Everything else is quieter.
2. **Places, not states.** Every surface has a route, a header with a title and breadcrumb, and a predictable way back. URLs live in the router (TanStack Router is already in place).
3. **Show consequences before the click.** Any action that changes how an attempt is classified (hint, reveal) or what data leaves the machine (grounding, reuse) explains its consequence in-line, in plain language, before you commit.
4. **Evidence is visible.** Claims, citations and corrections are core to Moko's honesty, so they get first-class visual forms (chips, expandable evidence rows) instead of hidden toggles.
5. **Quiet chrome, loud content.** Metadata such as model attribution, timestamps and status recedes into small muted text. Problem statements, the learner's writing and recaps get the space and type.
6. **Keyboard-first and instant.** This is a desktop tool used every day. Navigation, palette and composer actions don't animate, and everything has a shortcut.
7. **Calm by design.** Learning needs focus. Use a warm neutral palette and a single accent (the existing amber, `--accent`), with no gratuitous color.

---

## 3. Information architecture

### 3.1 Routes (the surfaces the user can navigate to)

| Route                                                         | Surface                                                                              | Replaces                                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `/`                                                           | **Home**: greeting, "Continue where you left off" cards, recent chats, Projects grid | the "Select a chat or create a new one." empty text |
| `/chat/:chatId`                                               | **Standalone chat**                                                                  | `selected` chat without project                     |
| `/p/:projectId`                                               | **Project home**: goal, progress (Focus recap), next step, chats, sources summary    | the `⋯ → Focus` + `⋯ → Goal & path`                 |
| `/p/:projectId/chat/:chatId`                                  | **Project chat**                                                                     | nested chat                                         |
| `/p/:projectId/sources` and `/p/:projectId/sources/:sourceId` | **Sources library**                                                                  | `⋯ → Sources`                                       |
| `/chat/:chatId/focus`                                         | **Chat Focus** (recap for a standalone chat)                                         | `showFocus` for a standalone chat                   |
| `…/practice/:problemId`                                       | **Practice**: dedicated focus-mode screen                                            | `PracticeFocus` card in the column                  |
| `/settings/accounts`                                          | **Accounts and models**                                                              | `AgentAuthSection` below the composer               |
| `/welcome`                                                    | **First run**: connect a provider account                                            | logged-out `AgentAuthSection`                       |

### 3.2 Navigation model

- The **sidebar** is the persistent spatial map: Projects, then chats.
- The **header breadcrumb** shows the path (`Linear Algebra › Eigenvectors chat`) and offers the local tabs for a Project: **Overview · Chats · Sources**.
- The **command palette (⌘K)** jumps to any chat, Project or source, and runs actions (New chat, New Project, Practice, Switch model, Settings).
- **Back/forward** follow standard platform shortcuts and work because views are routes.

---

## 4. The application shell

```
┌──────────────┬───────────────────────────────────────────────┬──────────────┐
│ Sidebar      │ Header: breadcrumb · title · view actions     │ Context      │
│ 248px,       ├───────────────────────────────────────────────┤ panel        │
│ collapsible  │                                               │ (optional,   │
│ to 0 (⌘B)    │ Main canvas                                   │ 320px)       │
│              │ content column max ~720px, centered           │ e.g. cited   │
│              │                                               │ source,      │
│              │                                               │ claim        │
│              │                                               │ evidence     │
│              ├───────────────────────────────────────────────┤              │
│ Account chip │ Docked composer (chat views only)             │              │
└──────────────┴───────────────────────────────────────────────┴──────────────┘
```

- **Full-bleed window.** Remove the `container` wrapper and outer padding. The sidebar uses the `--sidebar` tone, the canvas uses `--background`, and they're divided by a single hairline `--sidebar-border`.
- **Readable measure.** The main content column is capped at about 720px (~68ch) and centered in the canvas, so long assistant answers stay readable on wide windows.
- **Header (48px, sticky)** holds the breadcrumb on the left and view actions on the right (for example _Practice_, _Focus_ and `⋯` in a chat). The title can be renamed by double-clicking it.
- **Context panel (right, 320px, closed by default).** It slides in for secondary detail without leaving the current view: a cited source excerpt, a claim's evidence, an attempt inspection, or a reused attempt's origin. Press Esc to close it. Below ~1100px window width it becomes an overlay sheet.
- **The bottom-left account chip** in the sidebar footer shows the selected provider account and model as `● Claude · Sonnet`. Clicking it opens a popover to switch, and it links to Settings. This replaces the per-turn model picker selects.
- **Toasts (Sonner-style, bottom-right)** handle transient outcomes such as "Source added", "Chat deleted" and "Copied". Inline errors stay inline, where they relate to the content.
- **Window title** follows the view: `Eigenvectors · Linear Algebra — Moko`. Ship a real app icon and favicon.

---

## 5. Screen-by-screen plan

### 5.1 First run / sign-in (`/welcome`)

**Goal:** get from launch to a first message in under a minute, with confidence about what's happening to the user's accounts.

Layout: a single centered panel (~440px) on the plain background, with no sidebar.

1. Moko wordmark, plus a one-line value statement in DM Serif: _"Learn by doing. Keep an honest record of what you know."_
2. **Provider cards** come next as a vertical list of large, selectable rows. Each row has a provider mark, name, and a one-line note ("Sign in with your ChatGPT subscription", "Use an API key"). Rows that are **eligible for grounding** (an Eligible provider account) get a small "Works with Project sources" tag, so the user learns the concept up front, when it's cheap to understand.
3. Choosing a row expands it in place:
   - **OAuth:** a primary "Continue in browser" button, then a waiting state with a spinner and a "Cancel" text link.
   - **Device code:** the code in large mono (DM Mono, 28px, letter-spaced) with a copy button and an "Open verification page" button. Tell the user the screen will update by itself.
   - **Paste (code, redirect URL or key):** one input with a contextual placeholder, a show/hide toggle for keys, and a "Connect" button.
   - **Method select:** a segmented choice, not a row of loose buttons.
4. Errors appear inline under the expanded row in destructive tone, with a "Try again" action.
5. Once connected, go straight to Home (`/`) with the composer focused.

**Re-login needed** (an expired account) doesn't take over the page. It's a slim amber banner under the header on every screen ("Your Claude account needs to sign in again · Reconnect"), and the composer is disabled with the same reason shown inside it.

### 5.2 Home (`/`)

Replaces the "Select a chat or create a new one." text. It answers "what should I do now?"

From top to bottom, in the 720px column:

1. **Greeting** in DM Serif (~28px): "Good evening." Use no name if none is known. Keep it to one line, with no dashboard chrome.
2. **Composer (hero variant)** with the placeholder "Ask anything, or start learning something new…" and a target selector chip in the composer footer: `Standalone ▾` / `In Project: Linear Algebra ▾`. Sending creates the chat and navigates to it. This is the fastest path to value.
3. **Continue** shows up to three horizontal cards, built from existing data:
   - **Practice in progress** (an active or left problem): "You left a problem in _Eigenvectors_ · draft saved", with a **Resume** button.
   - **Project next step** (from Project Focus `nextStep`): the Project name, the next-step text, and the action.
   - **Recent chat**: title, Project, relative time.
     If none apply, hide the section rather than showing an empty one.
4. **Projects:** a grid of compact cards (2–3 columns). Each card has the title, a one-line goal (truncated), the last activity time, and a subtle count ("4 chats · 3 sources"). The last card is a "+ New Project" card with a dashed border.
5. **Recent chats:** a list of up to eight rows with title, Project tag and relative time, plus a "View all" link that opens the palette filtered to chats.

### 5.3 Sidebar

```
┌────────────────────────┐
│ ◐ Moko        [⌕] [✎]  │  ← search (⌘K), new chat (⌘N)
│                        │
│ ⌂ Home                 │
│                        │
│ PROJECTS            +  │
│ ▾ ▣ Linear Algebra     │  ← chevron collapses; click name → Project home
│     Eigenvectors    •  │  ← dot = practice in progress
│     Gram–Schmidt       │
│     + New chat         │  ← appears on hover only
│ ▸ ▣ Spanish B1         │
│                        │
│ CHATS                  │
│   Tax question         │
│   Rust lifetimes       │
│                        │
│ ─────────────────────  │
│ ● Claude · Sonnet 4  ⚙ │  ← account chip + settings
└────────────────────────┘
```

Changes:

- **Real icon set** (Lucide or similar, at a consistent 16px with 1.5 stroke) replaces the `×`, `⋯`, `✎` and `+` glyphs and the hand-rolled FolderIcon.
- **Clicking a Project name opens the Project home.** The chevron toggles expand and collapse, and that state is remembered. The Project's own row always shows **Focus** and **Sources** entry points on the Project home, so they never live only in a menu.
- **Row actions appear on hover or focus only** (`⋯` at the row end), and they also open by right-click as a context menu. Chat menu: Rename, Move to Project…, Delete. Project menu: Open, New chat, Sources, Edit goal, Delete. **Delete is always last and separated.**
- **Status dots** to the right of a row: an amber dot means a practice problem is active or left; a subtle pulse while a reply streams in that chat is a reduced-motion-safe opacity fade, used only while it's actually streaming.
- **The selected row** uses a filled `--sidebar-accent` background with full-contrast text and medium weight. Unselected rows use `--sidebar-foreground` at about 80%. Don't use the muted-grey-for-everything approach.
- **Rename the "Standalone chats" heading to "Chats".** "Standalone" is glossary language, and the absence of a Project already says it. Sort by recent activity, and group by Today / This week / Earlier once the list passes about 15 items.
- **Don't disable the whole sidebar** during streaming. Navigation stays available. If leaving would discard something (an unsent grounding decision, an active practice draft), save the draft automatically and continue. Only actions that truly conflict, like deleting the chat that's streaming, are disabled, and they get a tooltip explaining why.
- **Collapsed sidebar (⌘B).** It hides completely, and the header gets a sidebar toggle. There's no icon-rail. It isn't worth it with this few top-level items.
- **Deleting is permanent** (a hard delete, see §13), so both chats and Projects keep a confirm dialog. Delete is reached only through the `⋯` menu or the context menu, never by an always-visible `×`. The Project dialog names the count ("Delete _Linear Algebra_ and its 4 chats?").

### 5.4 Chat view (`/chat/:id`, `/p/:pid/chat/:id`)

```
Header:  Linear Algebra › Eigenvectors                [Practice] [Focus] [⋯]
─────────────────────────────────────────────────────────────────────────────
                         ┌──────────────────────────────┐
                         │ user message (right, tinted) │
                         └──────────────────────────────┘
  Assistant message (left, no bubble, full measure, prose styling)       ⧉ copy
  [▤ Lecture 3.pdf · p.12] [▤ Notes] ← citation chips
  Sonnet 4 · 2m ago                  ← meta row, visible on hover / last msg
─────────────────────────────────────────────────────────────────────────────
┌─ Composer ─────────────────────────────────────────────────────────────┐
│ ┌ Discussing claim: "You can compute eigenvalues of 2×2…"        ✕ ┐  │
│ Type a message…                                                       │
│                                                                       │
│ [◎ Grounded in 3 sources ▾]          [Sonnet 4 ▾]   ⌘↵   [ ↑ Send ]   │
└───────────────────────────────────────────────────────────────────────┘
```

**Messages**

- **User messages:** a right-aligned bubble with a soft tint (`--secondary`), max ~80% width.
- **Assistant messages:** no bubble. Render them as **prose** at full column width with proper markdown: headings, lists, code blocks (the existing `code-block` with the highlighter), math if the backend emits it, and comfortable leading (1.6). Long-form teaching reads like a document, not a chat ping.
- **The attribution badge moves into a quiet meta row** under the assistant message (model name only, with the full provider · account · model in a tooltip). It's visible on hover and always visible on the latest message. When the model changes between turns, show a centered divider: "Switched to GPT-5 · ChatGPT (work)". This keeps the attribution honesty without repeating it on every message.
- **Grounding citations become chips:** a file-type icon, the source name, and the page. Clicking a chip opens the **context panel** with the excerpt highlighted and an "Open in Sources" link.
- **General help** shows as one small muted line with an info icon: "General help — no Project sources used." Its tooltip explains why: you chose it, or the account isn't eligible.
- **Streaming:** text appears progressively. Before the first token, show a three-dot shimmer or "Thinking…" in muted text, without a bubble. **The Send button turns into Stop** while streaming, and Esc stops too.
- **Errors on a turn** render _attached to the failed message_: a small destructive-tinted inline row under it saying "Couldn't get a reply · Retry", instead of a floating alert under the column.

**Header actions** replace the floating action row:

- **Practice** (secondary button) opens or resumes Practice for this chat or Project. When a problem is left, the label becomes **Resume practice** with an amber dot.
- **Focus** opens the recap.
- `⋯` contains Rename, **Move to Project / Start a Project from this chat** (instead of the big "Start Project" button), Export and Delete.

**Hint offer** (during practice-linked chats): show a distinct callout card pinned _above the composer_, with an amber left rule and a lightbulb icon. The copy reads: "A hint is ready. Taking it will mark this attempt as _assisted_." The actions are **Show hint** (secondary) and **Not now** (ghost). The consequence is stated before the choice.

**Retry feedback:** an inline row on the submitted-attempt message ("Feedback didn't arrive · Retry"), not a loose button.

**Composer**

- A single rounded container (radius ~12px) with a border and a focus ring in `--ring`. The textarea auto-grows from 1 to about 10 lines, then scrolls.
- **Enter to send, Shift+Enter for a newline** (or ⌘↵ with a setting toggle). Show the hint faintly in the footer.
- **The footer row inside the container** has, on the left, the **grounding status pill** for Project chats: "◎ Grounded · 3 sources", or "General help" with a slash icon, or "Sources unavailable for this account" in amber. Clicking it explains and offers to switch. On the right, the **model chip** opens a compact popover with accounts grouped by provider, the models under each, and a check mark on the current one. Then the send button.
- **Discussion attachment:** a quoted chip inside the top of the composer. It has a left rule, a "Discussing claim" overline, the claim text clamped to two lines, and a ✕. That's the same visual language as reply-quoting in messaging apps, which users already know.
- **Disabled states explain themselves inside the composer.** For example the placeholder reads "Connect an account to start chatting · Connect", "Reconnect Claude to continue", or "Finish or leave your practice problem to chat" (with a link).

### 5.5 Grounding & reuse confirmation (Decision card)

This is the most important trust moment in the product. Redesign it as a **decision card that replaces the composer** until the user resolves it. The composer slides down and the card takes its place. The decision blocks the send, so it occupies the send position. The user can't miss it, and doesn't have to scroll to find it.

```
┌─ ◎ Use your Project sources with Claude (work)? ────────────────────┐
│ To answer from your sources, Moko will send the most relevant        │
│ excerpts from "Linear Algebra" sources to this account.              │
│                                                                      │
│  What's sent      Short excerpts from your sources                   │
│  Sent to          Claude · work@acme.com                             │
│  Training         {trainingNote}                                     │
│                                                                      │
│ You'll only be asked once per Project and account.                   │
│                                                                      │
│ [ Use sources and send ]     [ Answer without sources ]              │
└──────────────────────────────────────────────────────────────────────┘
```

- **The title is a question,** and the details sit in a 3-row key/value list, which beats prose for scanning. Drop the parenthetical "(data kind: …)" phrasing.
- **Reuse variant:** the title is "Include your attempts from _Calculus I_?" and the "What's sent" value is "Relevant problems, your responses, help received, feedback and corrections". Origin Projects appear as Project tag chips.
- **Primary vs secondary are clearly weighted.** "Answer without sources" is explicitly what General help means, and the decision card links "What's the difference?" to a tooltip.
- **Focus-refresh variant:** the primary reads "Use sources and refresh Focus" and the secondary is a "Cancel" ghost. The card shows inside Focus, under the header, not in the chat composer slot.
- **Unavailable variant** ("This account can't receive source excerpts"): lists the eligible connected accounts as **selectable rows with a "Switch & send" action each**, so the user doesn't have to hunt for the model picker. If none are connected, offer "Connect an eligible account" (opens Settings in a sheet) next to "Answer without sources".
- **The confirm button is disabled when the selected account doesn't match the payload,** and it gets a visible reason ("Switch back to Claude (work) to confirm") instead of silently disabling.

### 5.6 Project home (`/p/:projectId`)

New surface. It merges what today is spread across `⋯ → Focus`, `⋯ → Goal & path`, the sidebar nest and Sources.

```
Header:  Linear Algebra                       [Overview · Chats · Sources]  [⋯]
──────────────────────────────────────────────────────────────────────────────
GOAL                                                              Edit
"Be able to diagonalize matrices and explain why it works."
Path: 1 Eigenvalues → 2 Eigenvectors → 3 Diagonalization   (if a path exists)

┌ NEXT STEP ─────────────────────────────────────────────────────────────┐
│ Try a fresh problem on eigenvectors of a 3×3 matrix.                   │
│                                              [ Start a problem → ]     │
└────────────────────────────────────────────────────────────────────────┘

PROGRESS · updated 2 days ago · Refresh
  ✓ You computed eigenvalues of 2×2 matrices independently.   2 attempts ▸
  ~ You applied the characteristic polynomial with a hint.    1 attempt  ▸
  ? Uncertain: whether you understand geometric multiplicity. 1 attempt  ▸

RECENT ACTIVITY
  Submitted attempt · "Find eigenvalues of…" · Mon

──────────────────────────────────────────────────────────────────────────────
[ Ask something about Linear Algebra… ]   ← compact composer; creates a chat
```

- **Goal block:** the goal in DM Serif at ~22px, which is the emotional anchor of the Project. Clicking **Edit** turns it into an inline editor right there (goal textarea, then "Suggest a path" which runs the existing draft endpoint inline), without a modal. Show the path as a numbered horizontal stepper when one exists.
- **The Next step card is the primary visual element.** It sits on the `--card` surface with an amber accent rule and holds the single primary button on the page. Its label reads "Resume practice" when a problem is left, otherwise "Start a problem".
- **Progress (Project Focus claims)** is a list of claim rows. Each row has:
  - A leading **classification glyph** (independent, assisted, uncertain), always paired with a text label in the tooltip and an `aria-label`, never conveyed by color alone.
  - The claim text.
  - A trailing **evidence count** ("2 attempts ▸"). Clicking expands the row **in place** (height plus opacity, ~200ms ease-out) to reveal the cited attempts as compact cards. Each card shows the problem's first line, Independent/Assisted, date, a "From _Calculus I_" tag for reused attempts, and a **Corrections** marker if there are any. Clicking an attempt card opens the full inspection in the **context panel**.
  - A hover action, **Discuss**, which attaches the claim to the composer at the bottom of the page.
- **The Refresh affordance** is a text button next to "updated 2 days ago". When refreshing, the timestamp becomes "Refreshing…" with an inline spinner, and the old recap stays visible but slightly dimmed (opacity .6). It's never swapped for a spinner.
- **Activity** is a short timeline list with up to five entries.
- **Chats tab:** a list of Project chats with title, last message preview (one line, muted) and relative time.
- **Sources tab:** see 5.8.
- **Practice-active guard.** While a problem is active, Discuss and Refresh are disabled with the tooltip "Leave or finish your problem first", and a slim banner shows at the top: "Practice in progress · Return to problem". This replaces the loose `<p>` warning.

### 5.7 Chat Focus (`/chat/:id/focus`)

The same layout language as the Project home, minus the Goal and Chats/Sources tabs:

- Header "Focus · _Tax question_" with a back arrow to the chat.
- **Where you left off:** the activity block, rendered as a single quiet card.
- **Claims:** the same claim-row component as 5.6.
- **Next step:** the same primary card. For a standalone chat, the action is "Start a problem".
- The footer has "Turn this chat into a Project →" as a gentle upsell, since Projects unlock progress across chats.

### 5.8 Sources library (`/p/:projectId/sources`)

```
Header:  Linear Algebra › Sources                               [+ Add source]
──────────────────────────────────────────────────────────────────────────────
⚠ Claude (work) can't read your sources. Answers will be general help.
   [Switch account]  [Learn more]                                (only if true)

┌────────────────────────────────────────────────────────────────────┐
│        Drop PDFs or text files here, or paste a link               │  ← dropzone
└────────────────────────────────────────────────────────────────────┘

 ▤ Lecture 3 – Eigenvalues.pdf    PDF · 24 pages     Added Mon      ⋯
 ⌘ MIT 18.06 notes                Web page           Added Mon      ⋯
 ¶ My summary                     Pasted text        Added today    ⋯
```

- **Eligibility warning:** an amber callout with an icon and two actions. It appears only when the selected account is ineligible, so it's never shown as a permanent paragraph.
- **The add flow is a single "Add source" popover or sheet with three tabs: File · Link · Paste.** Each tab shows only its own fields. Dropping files anywhere on the page goes straight to the File flow.
- **The URL fallback** (when a page can't be fetched) moves to the Paste tab with the URL prefilled as the name, and says: "We couldn't read that page. Paste its text instead."
- **The partial PDF review** opens as a modal ("We could only read 12 of 24 pages"), with a scrollable preview and the actions **Keep what we read** / **Cancel**.
- **Rows** have a type icon, the name, the kind label, the host of `originUrl` or "Fetched {date}" when present, an amber "{n} pages unreadable" note when present, and a `⋯` menu. No size or date added; the backend doesn't provide them (§13). (Rename inline, Replace, Delete). Clicking a row opens the **source detail** in the context panel (or full-width at narrow sizes). The detail shows the name, kind, origin URL or file name, a readable text preview (serif-free body, `--muted` background, generous padding) and the "passages withheld" notice as an info callout.
- **Empty state** is a centered illustration-free block: "Add material you want Moko to teach from. Lecture notes, papers, web pages." Then the dropzone and an **Add source** button.

### 5.9 Practice (`…/practice/:problemId`): focus mode

Practice is where real learning happens, so treat it as a **distinct mode**.

- **Sidebar auto-collapses on entry** and restores on exit. The header shows the "Practice · _Linear Algebra_" breadcrumb, a status pill, and an **Exit** button (Esc) that leaves the problem and auto-saves the draft. The model picker and other chrome are hidden.
- **The layout is a two-pane split on wide windows (≥1100px), stacked on narrow ones:**
  - **Left, the problem:** the statement in DM Serif at ~20px with generous leading. It supports markdown and math. Below it, **Help so far** is a vertical list of hint and clarification cards, each labeled with a small tag (Hint in amber, Clarification in neutral).
  - **Right, your response:** a large writing area that fills the pane height, with a subtle "Draft saved · 12s ago" indicator. It autosaves on pause, so the user never needs an explicit save.
- **A sticky action bar at the bottom of the response pane** cuts six buttons down to a clear hierarchy:
  - **Submit** (primary, right) with a ⌘↵ hint.
  - **Get help** (secondary) opens a small menu with two clearly different choices. **"Clarify the question"** carries the note "Doesn't affect your attempt". **"Give me a hint"** carries "Marks this attempt as assisted" in amber.
  - `⋯` overflow with **Reveal solution** and **Skip this problem**. Reveal opens a confirm popover: "Reveal the solution? This attempt won't count as independent." The buttons are **Reveal** (destructive-ish outline) and **Keep trying**.
  - **"Mark solution seen"** is removed from the action bar. The Reveal popover gets a secondary text link, "I've already seen it elsewhere", which records `solution-seen`. The paused card offers the same link, because the backend allows it from `left` (see §13).
  - "Leave problem" becomes the header **Exit** button.
- **Classification is always visible.** The status pill in the header reads **Independent** (neutral) until a hint is taken, then animates its label to **Assisted** (amber) with a short crossfade. The user always knows the state of the attempt they're creating.
- **Empty response submit error:** inline under the textarea, with focus moved to the textarea.
- **After submit,** the right pane turns into **Feedback**, which streams in. The solution appears as a collapsible section under the problem. If there are **Corrections**, they show beneath the feedback as a distinct "Correction" card that keeps the original visible, which follows the append-only rule. The bar now reads **Try a fresh problem** (primary) and **Back to chat** (ghost).
- **The idle state (no problem)** is a centered card: "Ready for a fresh problem?" with a one-line explanation ("The solution stays hidden until you submit or reveal it") and **Start a problem**.
- **The paused state** (left) is the same card: "Your draft is saved" with a two-line preview of the draft, and **Resume**.
- **Skipped:** a muted card, "Skipped · solution stays hidden", and **Start a problem**.

### 5.10 New Project flow

Replace the cramped dialog with a **two-step sheet** (a right-side drawer, ~520px) or a centered modal at ~560px. Prefer the modal, because the flow is short.

- **Step 1, "What do you want to learn?"**: a large goal textarea first (it's the important input), with the placeholder "e.g. Understand eigenvectors well enough to explain them to a friend". The Project name sits _below_ it and is auto-suggested from the goal (editable). If started from a chat, show a compact "Include _Tax question_" toggle row, using a switch rather than radio labels. The button is **Continue**.
- **Step 2, "Here's a suggested path"**: the AI path renders as an editable numbered list, not a raw textarea, with the suggested first step highlighted. The actions are **Create Project** (primary), with **Edit path** and **Skip path** as text links. While it's drafting, show skeleton lines inside the list, not a disabled form.
- **A step indicator** (two dots) in the header, and a back arrow on step 2.
- **Editing an existing Project's goal and path happens inline on the Project home (5.6),** not in this modal.

### 5.11 Settings (`/settings/accounts`)

Opened from the sidebar account chip, as a full view with its own left sub-nav (Accounts · Models · Appearance · Shortcuts · About).

- **Accounts:** a card per connected Provider account with the provider mark, label, auth method (Subscription / API key), a **"Can use Project sources"** badge when eligible, a "Selected" radio, and Remove (in a `⋯` menu). Re-login-needed accounts show an amber "Reconnect" button. **+ Connect account** reuses the same expanding provider list as `/welcome`. "Sign out of all accounts" sits at the bottom as a destructive text button with a confirm.
- **Models:** the default model per account.
- **Appearance:** Theme (System / Light / Dark), and composer send key (Enter vs ⌘Enter).
- **Shortcuts:** a read-only list using the `kbd` component.

### 5.12 Command palette (⌘K)

- Uses the existing `command` component. It's centered, ~560px wide, and **has no open or close animation** (it's used constantly).
- Groups: **Actions** (New chat, New Project, Practice, Switch model…), **Projects**, **Chats**, **Sources**. Empty query shows the recents.
- Each result shows an icon, a title, a muted context (Project name), and its shortcut on the right.

---

## 6. Visual language

### 6.1 Typography

| Role     | Face                                     | Size / line-height | Use                                           |
| -------- | ---------------------------------------- | ------------------ | --------------------------------------------- |
| Display  | DM Serif Text                            | 28 / 1.2           | Home greeting, empty-state headlines          |
| Title    | DM Serif Text                            | 22 / 1.3           | Project goal, Practice problem statement (20) |
| Heading  | DM Sans 600                              | 15 / 1.4           | Section headings ("Progress", "Next step")    |
| Overline | DM Sans 500, uppercase, +0.06em tracking | 11 / 1.3           | Sidebar group labels, card overlines          |
| Body     | DM Sans 400                              | 15 / 1.6           | Messages, recap text                          |
| UI       | DM Sans 500                              | 13–14 / 1.4        | Buttons, rows, inputs                         |
| Meta     | DM Sans 400, muted                       | 12 / 1.4           | Timestamps, attribution, citations            |
| Mono     | DM Mono                                  | 13                 | Code, device codes, keys                      |

The serif is reserved for **the learner's own intent and the material they're working on** (goal, problem, greeting). That gives the serif meaning instead of decoration. Use tabular numbers for counts and timestamps.

### 6.2 Color

- Keep the existing warm neutral tokens. Use **amber `--accent` only for one meaning: "attention / assisted / next step".** Don't use it for decoration or hover.
- Selection and active states use neutral contrast (`--sidebar-accent`, `--secondary`), not the accent.
- Destructive red appears only in confirm dialogs and destructive menu items, never as a resting state.
- Classification colors: Independent is neutral foreground with a check glyph; Assisted is amber with a lightbulb glyph; Uncertain is muted with a question glyph. **Every color is paired with a glyph and a label.**
- Check every token pair for WCAG AA contrast in both themes. `--muted-foreground` on `--sidebar` is the risky pair today.

### 6.3 Spacing, radius, surfaces

- **4px base grid.** Section gaps are 32px, block gaps 16px, row gaps 4px, and in-card padding is 16–20px.
- **Radius:** rows and inputs 8px, cards 12px, the composer 14px, pills fully round. Inner radius equals outer radius minus padding, so nested corners stay concentric.
- **Surfaces:** the canvas uses `--background`, raised cards use `--card` with a hairline border and **no shadow**, and only floating layers (popovers, dialogs, palette, toasts) get shadow. Cut down on nested bordered boxes. Today's recap is a card inside a card inside a bordered box, and the revamp should use spacing and headings for grouping instead.

### 6.4 Iconography

- **One icon set** (Lucide) at 16px with a 1.5px stroke in rows and 20px in empty states. No text glyphs as icons.
- **Icon-only buttons** always get a tooltip (with the shortcut where one exists) and an `aria-label`.

---

## 7. Motion

Following the "should this animate at all?" rule. The app is used daily, so the default is **no animation** unless an animation has a job.

| Element                                                               | Motion                                                                                           | Why                                                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Command palette, sidebar collapse via ⌘B, route changes, keyboard nav | **None**                                                                                         | High-frequency or keyboard-initiated. Animating them makes the app feel slow. |
| Button press                                                          | `scale(0.97)` on `:active`, 160ms ease-out                                                       | Confirms the press.                                                           |
| Popovers and menus (model chip, row `⋯`, Get help)                    | Fade plus `scale(0.96→1)`, ~150ms, `cubic-bezier(0.23,1,0.32,1)`, origin at the trigger          | Spatial link to the trigger.                                                  |
| Dialogs (Project create, Reveal confirm, Delete Project)              | Fade plus `scale(0.97→1)`, 200ms, centered origin. The exit is faster, at 150ms.                 | Standard modal entry. Exits are snappier.                                     |
| Context panel                                                         | Slide from right `translateX(100%)→0`, 240ms with the drawer curve `cubic-bezier(0.32,0.72,0,1)` | It enters from the edge where it lives.                                       |
| Decision card replacing the composer                                  | The composer fades out at 120ms, the card fades and slides up 8px over 200ms ease-out            | Draws the eye to a blocking decision without being loud.                      |
| Claim evidence expand                                                 | Height plus opacity, 200ms ease-out                                                              | Keeps the user's place.                                                       |
| Status pill Independent→Assisted                                      | Blur-crossfade on the label (2px blur), 200ms                                                    | Shows a state change the learner needs to notice.                             |
| Toasts                                                                | Enter from the bottom, transition-based (interruptible), swipe to dismiss                        | Spatial consistency, and they stack smoothly.                                 |
| Streaming text                                                        | No per-token animation. A caret blink at most.                                                   | It's frequent, and an animation here would be noise.                          |
| Home "Continue" cards on first paint                                  | 40ms stagger, 6px rise and fade, **first load only**                                             | It happens rarely, so a little delight is fine.                               |

- Respect `prefers-reduced-motion` everywhere. Keep opacity changes and drop translate and scale.
- Gate hover effects behind `(hover: hover) and (pointer: fine)`.

---

## 8. States checklist (every view)

Each surface must design all of these explicitly. Today most render nothing or a single muted sentence.

| State                  | Treatment                                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Loading (first)        | Skeletons shaped like the content (message lines, claim rows, source rows). No centered spinners for content areas.                 |
| Loading (refresh)      | Keep the stale content visible and dimmed, with an inline "Refreshing…" note.                                                       |
| Empty                  | A one-line headline, one sentence of purpose, one primary action.                                                                   |
| Error (recoverable)    | Inline near the thing that failed, with plain copy, a Retry, and details behind a "Show details" link.                              |
| Error (blocking: auth) | A banner under the header plus a reason inside the disabled composer.                                                               |
| Disabled               | Always explained, either in a tooltip or inline text. Never silently greyed out.                                                    |
| Long content           | Truncate titles with a tooltip, clamp claim and attachment text with "more", and wrap long URLs (`break-all` only in detail views). |

---

## 9. Keyboard map

| Shortcut       | Action                                                             |
| -------------- | ------------------------------------------------------------------ |
| ⌘K             | Command palette                                                    |
| ⌘N             | New chat (in current Project if inside one)                        |
| ⌘⇧N            | New Project                                                        |
| ⌘B             | Toggle sidebar                                                     |
| ⌘P             | Practice (open or resume)                                          |
| ⌘⇧F            | Focus for current chat/Project                                     |
| ⌘,             | Settings                                                           |
| Enter / ⇧Enter | Send / newline (configurable)                                      |
| ⌘↵             | Submit practice response                                           |
| Esc            | Stop streaming · close panel/popover · exit practice (saves draft) |
| ⌘[ / ⌘]        | Back / forward                                                     |

Use Ctrl in place of ⌘ on Linux and Windows. Show shortcuts in tooltips and palette rows.

---

## 10. Copy changes (selected)

| Current                                                                              | Proposed                                                             |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| "Standalone chats"                                                                   | "Chats"                                                              |
| "Goal & path"                                                                        | "Edit goal" (Project home)                                           |
| "Select a chat or create a new one."                                                 | Home screen (5.2)                                                    |
| "Confirm sending source excerpts to X"                                               | "Use your Project sources with X?"                                   |
| "(data kind: source excerpts)"                                                       | key/value row "What's sent: Short excerpts from your sources"        |
| "Continue with general help"                                                         | "Answer without sources"                                             |
| "A hint is available. Accept it only if you want help on the method."                | "A hint is ready. Taking it marks this attempt as assisted."         |
| "Accept hint / Decline hint"                                                         | "Show hint / Not now"                                                |
| "Leave the problem to save your draft before discussing claims or refreshing Focus." | Banner: "Practice in progress · Return to problem"                   |
| "Mark solution seen"                                                                 | Removed from the primary UI (see 5.9)                                |
| "Skip practice"                                                                      | "Skip this problem"                                                  |
| "not signed in" / "sign-in failed"                                                   | "Connect an account to get started" / "Couldn't connect. Try again." |
| "Sign out all"                                                                       | "Sign out of all accounts"                                           |
| "Loading Focus…"                                                                     | Skeleton (no text)                                                   |

Use sentence case everywhere, and keep the glossary capitalization for **Project** and **Focus**, which the codebase already uses.

---

## 11. Accessibility requirements

- Landmarks: `nav` (sidebar), `main` (canvas), `aside` (context panel), and `header`. One `h1` per view: the view title in the header, replacing the global "Chat".
- **Focus management:** on route change, move focus to the view `h1`. On opening a decision card, focus its title. On closing a panel, return focus to the trigger.
- Streaming replies announce through a polite live region, throttled to sentence boundaries, with a final "Reply complete".
- Every status (classification, grounding, eligibility) is conveyed by text, not color or glyph alone.
- Hit targets are at least 28px in dense rows and 36px for primary actions.
- The whole app is operable with the keyboard alone, including row menus via Shift+F10 and the context-menu key.

---

## 12. Rollout order

Each step can ship on its own, and each improves the app even if later steps slip.

1. **Shell and routing:** routes per surface, full-bleed shell, header with breadcrumb, removal of the global `h1`. (This unblocks everything else.)
2. **Sidebar:** icons, hover actions, collapse, status dots, the account chip, no global disabling.
3. **Chat view and composer:** prose messages, top-right copy action, meta row, citation chips, docked composer with the model chip and grounding pill, Stop button, inline turn errors.
4. **Decision card:** grounding, reuse and unavailable variants.
5. **Project home and Focus:** goal block, next-step card, claim rows with evidence, inline goal editing.
6. **Practice focus mode:** split layout, reduced action bar, classification pill, feedback view.
7. **Sources library:** dropzone, tabbed add flow, context-panel detail.
8. **Welcome and Settings:** replace `AgentAuthSection` entirely.
9. **Home, command palette and shortcuts.**
10. **Polish pass:** the motion table, the states checklist audit, contrast audit, and a worst-case data pass (long titles, 50 Projects, 0 sources, non-Latin text).

---

## 13. Decisions resolved from the code

These were open questions. Each one is settled by the current code, so the plan follows it. Changing any of them would be a backend or domain change and is out of scope for this revamp.

| Question                                         | Answer from the code                                                                                                                                                                                                                          | What the plan does                                                                                                                                                                                                                 |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can deleting a chat be undone?                   | No. `deleteChat` runs `DELETE FROM chats` (`packages/learning/src/index.ts`), which is a hard delete.                                                                                                                                         | Keep a confirm dialog for chat deletion as well as Project deletion. Move Delete into the row `⋯` menu, last and separated, and don't use undo toasts for deletes.                                                                 |
| Is "Mark solution seen" different from "Reveal"? | Both set the problem to `revealed`. `reveal` only works from `active`, while `solution-seen` also works from `left`, and the teaching model can record it via a tool (`learning-tools.ts`). It means "I've seen the solution some other way". | Remove the button from the action bar. The Reveal confirm popover gets a secondary text link, "I've already seen it elsewhere", which records `solution-seen`. On a paused (left) problem, offer the same link on the paused card. |
| Can a Project exist without a goal?              | No. The API schema requires `goal` (`routes/projects.ts`), and the dialog blocks Draft and Save on an empty goal.                                                                                                                             | Home's composer only creates chats, either standalone or inside an existing Project. A new Project always goes through the goal step (5.10).                                                                                       |
| Is the model selection per chat or app-wide?     | App-wide. The glossary defines the Selected provider account that way, and `setActiveSelection` is global.                                                                                                                                    | The model chip in the composer changes the selection everywhere, and its popover says "Applies to all chats".                                                                                                                      |
| What source metadata is available?               | `ProjectSource` has `id`, `name`, `kind` (text/file/pdf/url), `passages`, and optionally `originUrl`, `fetchedAt` and `unreadablePages`. There's no size, page count, created date or indexing status.                                        | Source rows show a kind icon, the name, the kind label, the host of `originUrl` for links, "Fetched {date}" when `fetchedAt` exists, and "{n} pages unreadable" when `unreadablePages` is set. They don't show size or date added. |
