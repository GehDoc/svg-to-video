<!-- External contributors: if this is a small fix/CI/docs change under the fast path in CONTRIBUTING.md, set Spec File to N/A and leave the Subagent Review & Proposed Release Notes sections as N/A (maintainers/project agents handle those). -->

## 🎯 Objective & Spec Link

- **Spec File**: `specs/pending/[spec-file-name].md` (or `N/A` for fast-path small fixes)
- **GitHub Issue**: Fixes #[IssueNumber] (or N/A)

<!-- 1-2 sentence purpose-driven summary explaining the value delivered by this PR. -->

---

## 🛠 Key Changes

- **Shared Contracts**:
- **CLI / MCP**:
- **Web Studio / Docs**:

---

## 🕵️ Subagent PR Review Verdict

<!-- Maintainer / project-agent section: external contributors may leave as N/A. -->

- **Reviewer Persona**: N/A (or `[Senior Node.js & Systems Engineer / Senior Frontend & WebCodecs Engineer / Staff Full-Stack Architect / Principal DevEx Engineer]`)
- **Conversation ID**: `N/A`
- **Verdict**: N/A
- **Summary**:

---

## 🎨 Subagent UI/UX Review Verdict

<!-- Conditional maintainer / project-agent section (required only when adding or modifying frontend components or user-facing content; otherwise N/A). -->

- **Reviewer Persona**: N/A (or `Senior Frontend UI/UX & Accessibility Designer-Engineer`)
- **Conversation ID**: `N/A`
- **Verdict**: N/A
- **Summary**:

---

## 🛡️ Subagent Security Review Verdict

<!-- Maintainer / project-agent section: external contributors may leave as N/A. -->

- **Auditor Persona(s)**: N/A (or `[External CLI & Core Security Auditor + External Web Studio Security Auditor]`)
- **Conversation ID(s)**: `N/A`
- **Verdict**: N/A
- **Summary**:

---

## 🧪 Verification Evidence

- [ ] `npm run check:fast` (lint, Prettier formatting, TypeScript type-check across root and `web`)
- [ ] `npm run test:unit` (root + `web` workspace)
- [ ] `npm run build` / `npm run build -w web`
- [ ] Additional integration / E2E / visual suites (if applicable)
- [ ] Scope & contract hygiene: PR stays within spec non-goals or fast-path bounds (zero unreachable branches), new `?:` fields follow `CONTRIBUTING.md#interface--optionality-discipline` (empty arrays return `[]`, zero redundant `??`/`?.` on internal invariants), and cross-surface logic lives in `shared/`

---

## 📝 Proposed Release Notes (For PR Comment upon Approval)

<!-- Maintainer / project-agent section: external contributors may leave as N/A. -->

```markdown
## 🚀 Release vX.Y.Z

**X.Y.Z - [Purpose-Driven Title]**

[2-3 sentence punchline explaining the primary user value and final capabilities.]

### 🚀 New Features

- [Feature description]

### 🛠 Improvements

- [Improvement description]
```
