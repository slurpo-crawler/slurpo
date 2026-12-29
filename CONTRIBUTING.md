# Contributing to Slurpo

Slurpo is built from a written plan, `docs/plan.md`, one phase at a time. Read sections 1 to 6 and section 9 of the plan before changing anything, and the specification in `docs/spec/` for the part you touch. When a change alters a decision in the plan or a rule in a specification, update that document in the same change.

## Setting up

You need Node.js 24.15 or later. Nothing is compiled during development: Node runs the TypeScript sources directly.

```bash
npm ci
```

```bash
npm run check
```

```bash
npm test
```

| Command | What it does |
|---|---|
| `npm run check` | Type check (`tsc --noEmit`) and lint (Biome). |
| `npm test` | Unit and integration tests against the local test website. |
| `npm run test:nightly` | The tests that are too slow for every push: the files named `*.nightly.ts` under `test/`. |
| `npm run testsite` | Serves the test website on `127.0.0.1:4700` for looking at by hand, and with TLS on port 4701. |
| `npm run schema` | Regenerates `schema/project-v1.json` after a change to the project-file schema. |
| `npm run snapshots:update` | Rewrites the expected outputs in `test/snapshots/`. Review the diff like code. |
| `npm run golden:update` | Rewrites the expected mirrors in `test/golden/`. Review the diff like code. |
| `npm run licences` | Fails if a dependency is not permissively licensed. |
| `npm run build` | Compiles to `dist/`, as the published package and the Docker image use it. |

To try the command line from a checkout, run `node bin/slurpo.js`, or `npm link` to put `slurpo` on your PATH.

## Rules that are not negotiable

- **Tests never contact a real site.** They use the test website in `testsite/`. The test runner sets `SLURPO_TEST_OFFLINE=1`, which makes the HTTP module refuse every address that is not on this machine.
- **Dependencies must be permissively licensed** (MIT, ISC, BSD, Apache-2.0 or similar). CI fails on anything else. Ask before adding a dependency.
- **No code from GPL or AGPL projects.** HTTrack, Wget, resticprofile, Dagu, Browsertrix and single-file-cli may be read for ideas only. MIT and Apache-2.0 code may be reused with attribution in `NOTICE`.
- **Slurpo does not defeat bot protection.** No CAPTCHA solving, no challenge bypass, no browser-fingerprint disguise.
- **The core never prints, prompts or exits.** Code in `src/core/` reports through events (`src/core/events.ts`); only `src/cli/` writes to the terminal.
- **Only type syntax that Node can strip.** No enums, namespaces or parameter properties, and relative imports end in `.ts`. The compiler option `erasableSyntaxOnly` enforces this.

## Sign your work

Contributions are accepted under the Developer Certificate of Origin, version 1.1. It is a statement that you have the right to submit what you are submitting. Add a line to every commit message:

```
Signed-off-by: Your Name <you@example.com>
```

`git commit -s` adds it for you. By signing off you certify the following:

> Developer Certificate of Origin
> Version 1.1
>
> Copyright (C) 2004, 2006 The Linux Foundation and its contributors.
>
> Everyone is permitted to copy and distribute verbatim copies of this
> license document, but changing it is not allowed.
>
> Developer's Certificate of Origin 1.1
>
> By making a contribution to this project, I certify that:
>
> (a) The contribution was created in whole or in part by me and I
>     have the right to submit it under the open source license
>     indicated in the file; or
>
> (b) The contribution is based upon previous work that, to the best
>     of my knowledge, is covered under an appropriate open source
>     license and I have the right under that license to submit that
>     work with modifications, whether created in whole or in part
>     by me, under the same open source license (unless I am
>     permitted to submit under a different license), as indicated
>     in the file; or
>
> (c) The contribution was provided directly to me by some other
>     person who certified (a), (b) or (c) and I have not modified
>     it.
>
> (d) I understand and agree that this project and the contribution
>     are public and that a record of the contribution (including all
>     personal information I submit with it, including my sign-off) is
>     maintained indefinitely and may be redistributed consistent with
>     this project or the open source license(s) involved.

## Licence

Slurpo is licensed under the Apache License, Version 2.0. See `LICENSE` and `NOTICE`.
