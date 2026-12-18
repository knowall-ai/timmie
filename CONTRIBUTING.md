# Contributing to Timmie

## Before you open a pull request

Run all checks:

```bash
bun run check
```

Each PR needs:

- a title starting with `feat:`, `fix:`, `perf:`, `refactor:`, `chore:`, `ci:`, `docs:`, `deps:`, `test:`, `build:` or `style:`
- a `Fixes #nnn` line (for `feat`/`fix`/`perf`/`refactor`)
- a `## Test plan` section
- a `## Screenshots` section (for `feat`/`fix`/`perf`/`refactor`/`style`): before/after images for UI changes, or `N/A — <reason>` when nothing visible changed. Commit images under `docs/images/pr/` and link them via `raw.githubusercontent.com` URLs at the commit SHA.

## No client data, anywhere

**This repository is public.** Never include real client or customer data in PR titles or descriptions, issues, commit messages, code comments, test data, docs, or screenshots.

That includes customer names, project names and descriptions, client-identifying task names, contact names, and monetary amounts (budgets, costs, prices, rates, chart axes in £).

It also includes passing mentions of other clients and their projects, even when they have nothing to do with Timmie: "copied from the X repo", "the X-style pattern", "same as we did for X". Say "another KnowAll AI project" or describe the pattern itself instead.

- Take screenshots from the Business Central demo company **CRONUS UK Ltd.** in a sandbox environment, adding the demo projects, timesheets and allocations you need. For written examples, use **Contoso**.
- If a screenshot has to come from a real company, blur every client-identifying area and monetary amount before committing it, then look at the image to confirm nothing is readable.
- When importing code or history from another repository (a subtree, a copied folder), search its commit messages and files for client names before opening the PR, for example `git log -i -E --grep='<name>'` and `git grep -i '<name>'`. Reword them first: once the import is merged into `main`, removing them means rewriting `main`.
- If client data is pushed by mistake, rewrite the branch history so the original never appears, then force-push. A follow-up commit isn't enough. Then ask GitHub Support to purge the old commits, which stay reachable by SHA.
