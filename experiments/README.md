# Experiments and check scripts

Everything here is throwaway code. Nothing under `src/` imports it.

| Folder | What it is |
|---|---|
| `e1/`, `e2/`, `e5/` | The experiments of `docs/plan.md`, section 7. Their write-ups are in `docs/experiments/`. |
| `naming/`, `urls/`, `state-store/`, `localize/` | The scripts the authors of the Phase 2 specifications used to check their tables. `docs/spec/engine.md`, section 5, says which of them become tests. |

Run a script from its own folder, for example `cd experiments/urls && node verify.mjs`. The scripts in `localize/` use the packages installed for E1, so run `npm install` in `experiments/e1/` first. Scripts that read saved pages need the output of E1 under `experiments/e1/out/`, which is not committed.
