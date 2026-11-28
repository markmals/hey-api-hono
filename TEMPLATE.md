# The `npm-package` template

Instructions for the agent instantiating this template. Delete this file once the project exists.

## Purpose, stack and status

A TypeScript library published to npm: one ES module entry with bundled declarations, no runtime dependencies, and a small real API (`parseDuration`, `formatDuration`, `DurationParseError`) to replace with the product's own.

| Concern       | Choice                                                                                                                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime, deps | Node 26.13.1 and pnpm 12.21.0 through Mise; `pnpm-lock.yaml`; `allowBuilds` in `pnpm-workspace.yaml` is empty because no dependency runs a build script.                                                                  |
| Build         | tsdown: ESM only, `platform: "neutral"`, declarations from Oxc via `isolatedDeclarations` (no TypeScript compiler package).                                                                                               |
| Quality       | Vitest (`vitest run`), Oxfmt (TS/JS only), Oxlint type-aware (`oxlint-tsgolint`), tsrs, dprint for Markdown/JSON/YAML/TOML, publint.                                                                                      |
| Proof         | The gate packs `artifacts/package.tgz` with `pnpm pack`, installs it with npm into a fresh project, type-checks that project and runs it under the pinned Node. CI repeats the consumer on Node 22 and 24.                |
| Release       | The release workflow runs the gate, publishes the checked tarball through npm trusted publishing (OIDC), then Knope tags it and creates the GitHub release. Knope also versions `package.json` and writes `CHANGELOG.md`. |

Status: integration-unblocked. Prerequisites are Mise 2026.11.9 or later and network access for the first `mise install` and `pnpm install`. Publishing additionally needs a public GitHub repository and an npm account; see `README.md` → npm publishing setup.

Why ESM only: Node 22.12 or later loads it from `import` and from CommonJS through `require(esm)` (`consumer/require.cjs` proves this on every supported Node line). One format also rules out the dual-package hazard. Add a CommonJS build only for a named consumer that cannot use `require(esm)`, and add that consumer to `consumer/`.

## What this template owns

**The npm-package component:** `src/`, `consumer/`, `tsdown.config.ts`, `tsconfig.json`, `package.json`, `.oxfmtrc.jsonc`, `.oxlintrc.jsonc`, `README.md`, and these parts of the shared files: the `deps`, `build`, `test`, `lint`, `typecheck`, `pack`, `consumer` and `release:publish` tasks in `mise.toml`; the Oxfmt, Oxlint and tsrs steps in `hk.pkl`; the `node-consumer` CI job; the tarball upload of the release `check` job and the `publish` job, with the `release` job's dependency on it; the `[package]` table in `knope.toml`; the `api` and `packaging` commit scopes.

**Shared with any other TypeScript component** (one per JavaScript workspace): the `node` and `pnpm` pins, `[env] _.path`, `pnpm-workspace.yaml` and `pnpm-lock.yaml`.

**Shared product infrastructure,** one per repository whatever components it holds: the Workbench pin and its files (`AGENTS.md` preamble, `VISION.md`, `proposals/`, `policies/`, `decisions/`, `guides/`, `.claude/`, `.omp/`, `workbench.yml`), Beads, the root Mise tools and the `setup`, `check`, `fmt`, `status`, `validate` and `beads:*` tasks, `hk.pkl` with its Workbench hooks, `knope.toml`'s changes, release notes and workflows, `prepare-release.yml` and the `release` job, `.env.schema` and Varlock, `dprint.json`, `.gitignore`, `.config/wt.toml` and `.worktreeinclude`.

## Create a project

1. Copy and start a repository:

   ```sh
   cp -R npm-package ~/Developer/<repository>
   cd ~/Developer/<repository>
   git init -b main
   git remote add origin https://github.com/<owner>/<repository>.git
   ```

2. Rename the placeholders (`pnpm-lock.yaml` contains none):

   | Placeholder  | Means                                                                   | Example         |
   | ------------ | ----------------------------------------------------------------------- | --------------- |
   | `my-package` | npm package name, GitHub repository name and Beads prefix               | `tiny-duration` |
   | `My Package` | display name in documents and the release pull request                  | `Tiny Duration` |
   | `OWNER`      | GitHub user or organization (`package.json` URLs, `knope.toml`, README) | `acme`          |

   For a **scoped package** (`@<scope>/my-package`), replace the package-name occurrences first: `name` in `package.json`, the import specifiers in `consumer/index.ts` and `consumer/require.cjs`, the README examples and the name in `AGENTS.md`. The scope is the npm user or organization, always lowercase, and need not match the GitHub owner. The remaining `my-package` occurrences (repository URLs, `knope.toml` `repo`, the Beads prefix) take the repository name. Nothing else changes: `release:publish` already passes `--access public`, which a scoped package's first publish needs, and the tarball is always `artifacts/package.tgz`.

   Rename the rest, then check that none is left (the second command must print nothing):

   ```sh
   rg -l --hidden -g '!.git' -g '!.beads' -g '!TEMPLATE.md' -e 'my-package' -e 'My Package' -e 'OWNER' . \
       | xargs perl -pi -e 's/my-package/tiny-duration/g; s/My Package/Tiny Duration/g; s/OWNER/acme/g'
   rg -n --hidden -g '!.git' -g '!.beads' -g '!TEMPLATE.md' -e 'my-package' -e 'My Package' -e 'OWNER' .
   ```

   `rg` respects `.gitignore` inside the repository from step 1, and `.beads/` is excluded by name, so the rename touches only source files, never `node_modules/`, `dist/`, `artifacts/` or Beads' database, even when run again after `mise run setup`.

   Also replace the example API, its tests, `consumer/index.ts` and `consumer/require.cjs` with the library's own, and update `description` and `keywords`. Leave the package unlicensed: `AGENTS.md` says what to add when the repository is made public, which must happen before the first publish.

3. Install and bootstrap:

   ```sh
   mise trust && mise install   # Node, pnpm, hk, dprint, actionlint, Knope, Varlock, Workbench, Beads, …
   mise run setup               # pnpm install --frozen-lockfile, Beads, hk hooks
   mise run fmt                 # renaming changes line lengths; Oxfmt rewraps the imports
   mise run check               # must pass before the first commit
   ```

   The first `mise run setup` in a repository without `.beads/` runs `bd init`, which makes its own commit, `bd init: initialize beads issue tracking`, containing `.beads/` plus `.agents/commit-scopes`, `.claude/settings.json`, `.gitignore` and `AGENTS.md` unchanged. Your first commit follows it; nothing needs undoing. In a clone, where `.beads/` exists, setup runs `bd bootstrap` instead, which fetches the Beads data from the GitHub remote and fails until that repository exists and is reachable.

4. Write `VISION.md` with the owner, and replace the first paragraph of `README.md`.

5. Commit everything. This is the only commit where `git add -A` is right:

   ```sh
   git add -A
   git commit -m 'treewide: start <project> from the npm-package template'
   ```

   The pre-commit hook re-runs the linters and tsrs; the commit-msg hook checks the Scoped Commits subject.

6. Delete this file in the next commit, together with `.beads/issues.jsonl`: the Beads pre-commit hook exports it during the first commit, after staging, so it is left untracked.

## Add this template to an existing product

Put the library in `packages/<name>/` unless the product already places packages elsewhere, and make it a member of the product's pnpm workspace. Copy only the component files listed above, then merge:

- **pnpm.** Add `packages/<name>` to `packages` in the root `pnpm-workspace.yaml`, merge this template's `allowBuilds` decisions into the root's, and keep one `pnpm-lock.yaml` at the root. `packageManager` belongs in the root `package.json`; the library keeps its own manifest without it. Update the lockfile with `pnpm install` (`--no-frozen-lockfile` where `CI=true`, because pnpm then defaults to a frozen lockfile).
- **Mise.** Keep the root `node` and `pnpm` pins. Add the component tasks with a prefix and `dir = "packages/<name>"`, for example `<name>:build`, `<name>:test`, `<name>:pack`, `<name>:consumer` and `<name>:release:publish`, and add `<name>:test` and `<name>:consumer` to the root `check`'s `depends`. In the consumer task, `{{config_root}}/artifacts/package.tgz` becomes `{{config_root}}/packages/<name>/artifacts/package.tgz`. Tasks call the CLIs by bare name: pnpm links a member's CLIs into its own `node_modules/.bin`, so append `{{config_root}}/packages/<name>/node_modules/.bin` to the root `[env] _.path` after `{{config_root}}/node_modules/.bin`. The first entry on `PATH` wins where two members install the same CLI, so give each such CLI one version in a `catalog` in the root `pnpm-workspace.yaml` and name it `"catalog:"` in every manifest.
- **hk, Oxfmt, Oxlint, tsrs.** Reuse the root steps. Point the tsrs step at a task that type-checks the package (`tsrs --project packages/<name>`), and change `consumer/**` in `.oxlintrc.jsonc` to `packages/<name>/consumer/**`.
- **dprint and `.gitignore`.** Add `packages/<name>/dist/**` and `packages/<name>/artifacts/**` to the excludes, and ignore those directories.
- **Knope.** Turn `[package]` into `[packages.<name>]` alongside the existing packages, with `versioned_files = [{ path = "packages/<name>/package.json", regex = '"version": "(?<version>[^"]+)"' }]` and `changelog = "packages/<name>/CHANGELOG.md"`. Tags become `<name>/v<version>`, and change files name `<name>` instead of `default`. In the existing release workflow, upload this package's tarball from the job that runs the gate, add the `publish` job, and make the job that runs `knope release` wait for it as this template's `release` job does: npm first, GitHub release last. Register that workflow's filename as the npm trusted publisher. [Not verified here: multi-package Knope.]
- **CI and environment.** Add the `node-consumer` job; add `GITHUB_TOKEN` to `.env.schema` if Knope is new to the product.

Never copy a second Workbench setup, `.beads/`, `setup`/`check`/`fmt`, `hk.pkl`, `knope.toml`, release workflow, `.env.schema`, `dprint.json`, `pnpm-workspace.yaml` or lockfile; merge into the product's own.

### Accepting a `content-website` as `apps/site/`

`content-website/TEMPLATE.md` ("Add this site to an existing product") moves the site's files into `apps/site/` and merges its `site:*` tasks, daemons, hk steps, dprint excludes, workflows and skill. These are the npm-package side's changes. The library stays at the repository root, which is both the published package and the workspace root. In a new project, compose after step 2 (renames) and before step 3, and run `mise trust` before the site's `mise install`.

- **Naming.** The site's package and Worker are `<repository name>-site` and its display name is the library's, so with this template's placeholders intact they are `my-package-site` and `My Package`. The rename in step 2 then renames them along with the library (to `tiny-duration-site` and `Tiny Duration` in its example; for a scoped package, `my-package-site` takes the repository name like the other remaining occurrences). It lists only files Git does not ignore, so it is safe once the site's `node_modules` exists.
- **Workspace.** Add `apps/site` to the root `pnpm-workspace.yaml`'s `packages`; pnpm always includes the root, so the library needs no entry. Merge the site's `allowBuilds` entries (`esbuild: false`, `workerd: false`) into the root's empty map. The site's dependencies stay in `apps/site/package.json` (`"private": true`), never in the root manifest: every consumer of the library installs its `dependencies`. Both manifests install the same Oxfmt, Oxlint, oxlint-tsgolint, tsrs and Vitest, and through `_.path` (below) the site's tasks run the library's copies, so add a `catalog` with the ranges both manifests declare and point both at it. Upgrade those CLIs in the catalog only.

  ```yaml
  packages:
      - apps/site
  allowBuilds:
      esbuild: false
      workerd: false
  # The CLIs both members install. `_.path` puts the library's node_modules/.bin first, so the
  # site's tasks run the library's copies; one version each keeps them the versions the site declares.
  catalog:
      oxfmt: ^0.79.0
      oxlint: ^1.94.0
      oxlint-tsgolint: ^7.0.2007
      tsrs: 0.25.0-ts7.1.0-beta
      vitest: ^5.1.0
  ```

  ```sh
  perl -pi -e 's/^(\s*"(?:oxfmt|oxlint|oxlint-tsgolint|tsrs|vitest)": )"[^"]*"/$1"catalog:"/' package.json apps/site/package.json
  ```

  Copy neither the site's `pnpm-lock.yaml` nor its `pnpm-workspace.yaml`; run `pnpm install` once at the root (`--no-frozen-lockfile` where `CI=true`) to record the site and the catalog in the root `pnpm-lock.yaml`.
- **The tarball does not change.** `files: ["dist"]` keeps the site out of it: `mise run pack` lists exactly what ships, and publint stays clean. `pnpm pack` writes the catalog's ranges back into the packed `package.json`, so its `devDependencies` read as before.
- **Tasks.** The root `deps` stays the one install; the site's `site:deps` depends on it rather than running a second `pnpm install`. `setup` depends on `["deps", "site:deps", "site:e2e:install"]` and `check` on `["test", "consumer", "site:check"]`. The library's tasks keep their names and aliases. `[env] _.path` becomes `["{{config_root}}/node_modules/.bin", "{{config_root}}/apps/site/node_modules/.bin"]`: the site's tasks, daemons and hk steps find Astro, ESLint, Playwright and Wrangler in the site's directory and the shared CLIs in the library's (`mise exec -- which astro wrangler vitest` shows it). The site's `pitchfork` pin is new to this product: `mise install` adds it to `mise.lock`, which you commit. CI's Node 22 and 24 consumer jobs keep working; their `deps` installs the site's dependencies under that Node too.
- **Keep the library's checks off the site.** Already scoped: `test` runs `vitest run --dir src` (a bare `vitest run` would collect the site's unit tests and Playwright specs and fail on them), and `tsconfig.json` includes only `src` and `tsdown.config.ts`. Change the `lint` task to `oxlint --deny-warnings --disable-nested-config` and add `"apps/site/**"` to `ignorePatterns` in the root `.oxlintrc.jsonc`: without the flag, Oxlint loads the site's nested config and stops with "The `options.typeAware` option is only supported in the root config"; the pattern keeps the library's rules off the site's files. In `hk.pkl`, give the library's `oxfmt`, `oxlint` and `tsrs` steps `exclude = List("apps/site/**")`; the site's own steps run with `dir = "apps/site"`.
- **Environment.** The site's `@required` `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` join `.env.schema`; its `GITHUB_TOKEN` is the library's existing item, so keep that one. Knope's steps in `prepare-release.yml` and `release.yml` already load only `GITHUB_TOKEN` (`varlock run --filter GITHUB_TOKEN`), so they neither receive nor require the Cloudflare items (an unfiltered `varlock run` stops with "Invalid env vars: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID"), and the publish job reads no Varlock item at all.
- **Releases do not change.** Knope keeps the library's single `[package]`, the `release: prepare $version` pull request, `v<version>` tags and `workbench change-files create` without `--package`. `ci.yml`, `prepare-release.yml` and `release.yml` stay as they are: their gate, root `check`, now includes `site:check`. The site has no version: a site-only pull request carries a `Release-Note: none` trailer instead of a change file, so it never bumps the library, and merging it deploys the site through `site.yml`.
- **Public facts only.** The site may read the released version from the root `package.json` (Knope updates it) and link to npm and the GitHub release. It must not import `dist/` or depend on `"my-package": "workspace:*"` merely to show examples, which would force a library build for a content change; use code samples instead.
- **Ignored files and documents.** The library's `.gitignore` anchors `/dist/` and `/artifacts/` to the root, and the site's block (its step 4) is anchored the same way: `.dev.vars*` stays repository-wide, and `/apps/site/dist/`, `/apps/site/.astro/`, `/apps/site/.wrangler/`, `/apps/site/test-results/` and `/apps/site/playwright-report/` are the site's. The unanchored `node_modules` already covers `apps/site/node_modules`, in `.gitignore` and `.worktreeinclude` alike. Add a "Website (`apps/site/`)" section to `AGENTS.md` with the site's platform rules, and the `site:*` commands and `apps/site/` to `README.md`'s "Develop it" and layout tables. `README.md` is also the package's npm page, so keep the website to those rows.
- **Text the merge makes untrue.** Update `mise.toml`'s descriptions of `setup` and `check` and the comment on `check`, which lists what `hk check --all` runs (now also the site's Oxfmt, Oxlint and type check); `hk.pkl`'s ownership comment, which says Oxfmt formats TypeScript and JavaScript only (the site's step also formats its CSS and `.astro` files); the `.env.schema` header (name `mise run site:deploy` and `site:deploy:preview`, which load only `CLOUDFLARE_*`); and in `README.md` the `check` and `fmt` rows and a "Releasing" sentence that the site deploys from `site.yml` once `CLOUDFLARE_DEPLOY` is set, previews pull requests once `CLOUDFLARE_PREVIEW` is set, and never waits for a library release.
- **First commit.** Follow steps 5 and 6; the site adds nothing to them. `bd init`'s own commit then holds the merged `AGENTS.md`, `.agents/` (the site's skill included) and `.gitignore` as they were before `mise run fmt`; step 5 carries their formatted versions, and step 6 commits the `.beads/issues.jsonl` that Beads' hook leaves untracked.
- **Proof that the site needs none of the library's packages.** Both share the root `node_modules/.pnpm` store, so remove only the library's links beside it, run the site's tasks without their install dependency (`site:deps` would restore the links), then reinstall:

  ```sh
  find node_modules -mindepth 1 -maxdepth 1 ! -name .pnpm -exec rm -rf {} +
  mise run --skip-deps site:test && mise run --skip-deps site:build && mise run --skip-deps site:e2e && mise run --skip-deps site:check
  mise run deps
  ```

Verified on 2026-11-17 with the real site in `apps/site/` from a fresh copy: root `mise run setup`, `mise run check` (library tests and consumer, site tests, build and Playwright, every hk step), the Node 22.23.5 and 24.22.3 consumers and the first commit through the hooks. The packed file list, `dist/`, `LICENSE` and `package.json` were byte-identical to the standalone library's; `README.md` differed only by the merged website text.

## Verify

From a fresh copy with the placeholders intact. Mise must put its Node first on `PATH`; a Node manager earlier on `PATH` shadows it, so check that the consumer reports Node 26.13.1:

```sh
mise install && mise run setup     # leaves mise.lock unchanged
mise run check                     # tests, the Node consumer, linters, tsrs, records
mise run fmt                       # changes no template file
for v in 22.23.5 24.22.3; do MISE_NODE_VERSION=$v mise run consumer; done
git add -A && git commit -m 'treewide: start my-project from the npm-package template'
workbench change-files create --type minor --summary "Add a first feature"
knope prepare-release --dry-run    # package.json → 0.0.1, CHANGELOG.md entry, release PR body
```

`mise run consumer` (inside `check`) proves the real artifact: it packs the tarball with `pnpm pack`, lints it with publint, installs it with npm into a temporary copy of `consumer/` outside the source tree, type-checks that consumer with tsrs against the published declarations (`module: nodenext`, `skipLibCheck: false`, with `@ts-expect-error` lines proving the types are precise and deep imports are closed), and runs it under Node as ESM and through `require()`. The scoped variant `@<scope>/my-package` passes the same task.

After renaming to a name that is free on npm, `mise run release:publish --dry-run` runs `npm publish --provenance --access public --dry-run` on the tarball without credentials. With `my-package` it fails because that name is taken on npm.

Not verifiable locally: the OIDC exchange and provenance attestation of the publish job, the GitHub release, and the release pull request; they run only in GitHub Actions.

## Customize

- **Add an export** (verified). Implement and test it in `src/`, export it from `src/index.ts` with TSDoc and an explicit type, use it in `consumer/index.ts`, and add a `minor` change file.
- **Add a subpath export** such as `my-package/testing` (verified). Add `"src/testing.ts"` to `entry` in `tsdown.config.ts`, and add `"./testing": { "types": "./dist/testing.d.ts", "default": "./dist/testing.js" }` to `exports`. Import the subpath in `consumer/index.ts`. tsdown moves shared code into a hashed chunk, which `files: ["dist"]` already ships.
- **Add a runtime dependency** (verified with `picocolors`). `pnpm add <dependency>` records it in `dependencies` and `pnpm-lock.yaml`; tsdown keeps it external, and the consumer task installs it from the registry along with the tarball. Every consumer installs it too, so prefer none.
- **Add a dependency with a build script** (verified with `esbuild`). Without a decision the install fails with `ERR_PNPM_IGNORED_BUILDS`. `pnpm add -D <dependency> --allow-build=<dependency>` records `true` in `allowBuilds`; `--allow-build='!<dependency>'` records a denial.
- **Target a specific runtime** (unverified). Set `platform` to `"node"` or `"browser"` in `tsdown.config.ts`, add that runtime's types to `tsconfig.json` (`"types": ["node"]` with `@types/node`, for example), and state the narrower support in `README.md` and `engines`.
- **Opt in to 1Password** (unverified; nothing reads a secret today). Add `# @plugin(@varlock/1password-plugin@<version>)` and `# @initOp(...)` to the `.env.schema` header and give an item `op(op://<vault>/<item>/<field>)` as its value.
- **Add a record site** (unverified here). `workbench project init --site github-pages` or `--site cloudflare`.
