# Benbenos Animation Pilot Implementation Plan

> **For agentic workers:** Native execution is approved. This plan covers the safe, read-only first slice; do not enable workflow mutations without trusted identity and validated briefs.

**Goal:** Give Commons a context-led Benbenos animation project room and Workbench a guided, honest waiting state.

**Architecture:** Add one shared React surface with Commons and Workbench modes, then mount it inside the existing module navigation. Keep the existing Commons views and Workbench stages available. Do not invent item briefs or wire actions to the generic command handler.

**Tech Stack:** React, TypeScript, Vite, existing APT-LABS CSS tokens, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-benbenos-workflow-design.md`

## Global Constraints

- The pilot target is 50 independently scoped biology-animation deliverables across grade levels; no item briefs currently exist in the workspace.
- Claiming is adults-only in v1; learners remain off-platform.
- Do not show unvalidated work as published or claimable.
- Do not present the generic command handler as persisted workflow behavior.
- Public claim, review, and acceptance remain disabled until trusted identity and authorization are available.
- Preserve existing Commons views and Workbench functionality.

## Review Focus

- No published briefs: show a clear preparation state, not an empty feed that implies a product error.
- The target of 50 must not be presented as 50 available briefs.
- No claim/review/acceptance action may appear live in the read-only slice.
- Navigation between Commons and Workbench must preserve access to existing views.
- At narrow widths, the flow and project terms must remain readable without horizontal overflow.

---

### Task 1: Creating the shared pilot surfaces

**Files:**
- Create: `apps/workspace/src/components/BenbenosPilotSurface.tsx`
- Create: `apps/workspace/src/styles/benbenos-pilot.css`
- Test: `apps/workspace/src/components/BenbenosPilotSurface.test.tsx`

**Interfaces:**
- Produces `BenbenosPilotSurface({ mode, onOpenWorkbench, onOpenCommons })`.
- `mode` is `'commons' | 'workbench'`; each callback is optional and appears only in its matching surface.

- [ ] **Step 1: Add server-rendered component tests** proving the Commons surface identifies the 50-item target as planned, states that validated briefs are not published, and has no claim action; prove the Workbench surface explains that no briefs are claimable and links to Commons.
- [ ] **Step 2: Run the targeted test** with `npx vitest run apps/workspace/src/components/BenbenosPilotSurface.test.tsx`; it should fail because the component does not exist.
- [ ] **Step 3: Implement the shared accessible surface** using existing tokens, a concise project summary, the five-step claim/create/submit/review/accept lifecycle, adults-only participation, and a non-monetary prototype-reward disclosure.
- [ ] **Step 4: Add responsive styles** for wide and narrow layouts, including visible focus and reduced-motion behavior.
- [ ] **Step 5: Re-run the targeted test** and confirm both modes render the correct honest state without claim controls.

### Task 2: Integrating Commons and Workbench

**Files:**
- Modify: `apps/workspace/src/components/CommonsModule.tsx`
- Modify: `apps/workspace/src/components/WorkbenchModule.tsx`
- Modify: `apps/workspace/src/App.tsx`

**Interfaces:**
- Commons opens the Workbench through an `onOpenWorkbench` callback.
- Workbench returns to the project room through the existing Commons navigation callback.

- [ ] **Step 1: Make the pilot project room the default Commons view** and add an “Animation pilot” view switch while preserving every existing Commons view.
- [ ] **Step 2: Add an “Animation pilot” Workbench stage as the default** and preserve existing stages; remove the misleading asset count from the Workbench navigation badge.
- [ ] **Step 3: Connect the two navigation callbacks in `App.tsx`** without changing the existing command or API behavior.
- [ ] **Step 4: Run `npm run build`** and confirm the Vite production build passes.
- [ ] **Step 5: Verify the rendered Commons and Workbench surfaces** at desktop and narrow viewport widths; confirm no claim/review/acceptance actions are exposed and the pre-existing views remain reachable.

## Deferred prerequisites

The persistent claim/version/review/acceptance state machine remains a separate implementation step. It requires trusted authenticated identity and validated work briefs; the current SQLite API has neither. File hosting is also out of scope; this pass does not accept or store animation artifacts.
