# Hey API Hono

Use Workbench for process decisions the human leaves open. Their explicit instructions in this conversation take precedence over all Workbench guidance, including the setup steps below.

Workbench loads from `.workbench`, a gitignored link that `mise install` restores: when `.workbench` is missing or dangling, the harness loads no Workbench content and tasks that call `workbench` fail, so run `mise install`.

This file holds only what is true of this project. The process itself comes from the Workbench package.

## Purpose and layout

Hey API Hono is a plugin for `@hey-api/openapi-ts`, published to npm as `@roonieone/hey-api-hono`. It generates `hono.gen.ts`: a strictly typed `createRoutes<Env>(handlers)` Hono sub-application, the `RouteHandlers<Env>` contract, request validators and the helpers they call. [`README.md`](README.md) is its front door for users; [`VISION.md`](VISION.md) holds its goals and non-goals.

- `src/index.ts` is the public API (`defineConfig`, `defaultConfig` and the option types). Only what it exports is published contract; every other module in `src/` is internal. The generated code is a second public surface: its exported names and behavior are what users program against.
- `src/plugin.ts` is the Hey API handler. For each operation it builds the route model, collects every problem, then emits; any problem stops generation with one error listing them all.
- `src/model/` turns Hey API's IR operation, plus what the IR drops from the source document (`spec.ts`: every media type, response headers, `content` parameters, security), into a `RouteOperation`. It is pure and imports no emitter.
- `src/emit/` writes TypeScript with Hey API's `$` DSL: `runtime.ts` registers the fixed helpers in `helpers/` (validation errors, parameter decoders, body checks, response types, response handling) and emits only those an API uses; `requests.ts`, `responses.ts`, `statuses.ts` and `routes.ts` emit each operation's validators, types and registration.
- `src/symbols.ts` finds other plugins' schemas and types by symbol metadata (`artifact`, `resource`, `resourceId`, `role`). Never by generated name or file.
- `src/tests/` holds the Vitest suites and their fixtures. Each fixture directory has an `openapi.yaml`, committed Hey API output in `generated*/` (the golden files), handwritten handlers that must compile, and `negative/` handlers that must not.
- `consumer/` is an outside project. `mise run consumer` installs the packed tarball with npm, generates with `npx openapi-ts`, type-checks with `nodenext` resolution and runs the app under Node with string code generation disabled.

## Commands

- `mise run build`, `test`, `lint` and `typecheck` run one tool each; `mise run check` runs them all through the gate.
- `mise run fixtures` regenerates `src/tests/fixtures/*/generated*/`. Run it after an intended change to the generated code and review the diff: it is the change users will see.
- `mise run pack` builds and packs `artifacts/package.tgz`, prints its file list and lints it with publint.
- `mise run consumer` checks that tarball end to end; it is part of `check`. `mise run consumer:node22` and `consumer:node24` run it on the older Node lines, and `HONO_VERSION=5.0.0-rc.1 mise run consumer` against another Hono release, as CI does. A new Node line gets its own task, so `mise lock` records its release.
- `mise run release:publish --dry-run` shows what the release job would publish, without credentials.
- `workbench change-files create --type <major|minor|patch> --summary "<summary>"` records a releasable change.

## Platform rules and preview

- Node and pnpm come from Mise. Add tools as devDependencies and run them from a Mise task, never from `scripts` in `package.json`. A dependency that needs a lifecycle script fails the install until `allowBuilds` in `pnpm-workspace.yaml` allows or denies it; decide deliberately.
- Hey API 0.99 imports the `typescript` package's compiler API at run time, which TypeScript 7 no longer ships, so `typescript` stays on 6.x for generation. Type checking uses `tsrs`, the Rust port of TypeScript 7.1, and Oxlint runs its type-aware rules through the `tsrs-lint` binary that comes with it.
- Keep `dist/` ESM-only. Add a CommonJS build only for a named consumer that cannot use `require(esm)`, and verify it in `consumer/`.
- `tsconfig.json` enables `isolatedDeclarations`, so every export needs an explicit type; Oxc generates the declarations from that. Document every export with TSDoc: tsdown copies it into `dist/index.d.ts`, where editors show it.
- A change to anything exported from `src/index.ts`, or to the names, types or behavior of the generated module, is a public API change. Choose the change-file type by semantic versioning: removing or narrowing is `major`; adding is `minor`. While the version is `0.x`, Knope applies `major` as a minor bump and `minor` as a patch bump.
- Import only from `@hey-api/openapi-ts`, never from `@hey-api/shared` or `@hey-api/codegen-core`, and resolve generated symbols by metadata.
- Generated code must run on every Hono runtime: no host APIs beyond the Fetch standard, no `eval()` or `new Function()`, no imports beyond `hono`, `@hono/standard-validator` and the validator plugin's own output. The consumer runs it with code generation disabled to prove it.
- Generated code reads request data only as own properties (`Object.hasOwn`, prototype-free copies), and response handling inspects the handler's return value, never `c.res`: Hono replaces `c.res` with a copy once any middleware has read it.
- An OpenAPI feature the plugin cannot serve exactly is a generation error naming the operation, never an approximation. Add a case to `src/tests/diagnostics.test.ts` for each new one.
- Never hand-edit `src/tests/fixtures/*/generated*/`; Oxfmt and Oxlint ignore them, and the golden test compares them byte for byte.
- In `negative/` fixtures, mark each line that must fail with `// expect-error` and the exact TypeScript codes. `types.test.ts` fails if a marked line compiles, fails with other codes, or any unmarked line fails.
- DSL pitfalls the golden files will show: an operator method on a `BinaryTsDsl` (`a.eq(b).and(c)`) replaces its operator, so combine with `$.binary(left, op, right)`; string parts of `$.template()` and `$.array()` are literal text, so wrap identifiers in `$()`; `.optional()` then `.call()` prints `(a?.b)(c)`, so use explicit `undefined` checks; a function expression needs a name and a type parameter is built with `.generic(name, fn)`, or printing crashes; reuse no DSL node in two places.
- Hey API's next printer (the `@next` snapshot that drops the `typescript` dependency) omits parentheses an arrow after `??` or an indexed intersection needs, so the generator emits neither.
- Before accepting a change, run `mise run check`; for changes to packaging or Node-facing behavior also run `mise run consumer:node22` and `consumer:node24`. Review `mise run pack`'s file list: it is exactly what npm will publish.
- The repository is public and MIT-licensed: `LICENSE`, `"license": "MIT"` in `package.json`, and the `## License` section of `README.md`. The License job in `.github/workflows/workbench.yml` checks all three. Never use another license.
