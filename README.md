# Hey API Hono

A [Hey API](https://heyapi.dev) plugin that turns an OpenAPI document into a strictly typed [Hono](https://hono.dev) sub-application. You write ordinary Hono handlers; the plugin generates route registration, request decoding and validation, and a handler contract that rejects, at compile time, any handler that answers with a status, body or format the document does not allow. [`VISION.md`](VISION.md) explains why it exists.

## Use it

Install the plugin and Hey API as development dependencies, and Hono, its Standard Schema validator and your schema library as dependencies of the application:

```sh
npm install --save-dev @roonieone/hey-api-hono @hey-api/openapi-ts typescript@6
npm install hono @hono/standard-validator @standard-schema/spec zod
```

Hey API 0.99 builds its output with the TypeScript 5.5–6 compiler API, so generation needs `typescript` 6 installed even when you type-check with TypeScript 7.

### Configure Hey API

```ts
// openapi-ts.config.ts
import { defineConfig } from "@hey-api/openapi-ts";
import { defineConfig as hono } from "@roonieone/hey-api-hono";

export default defineConfig({
    input: "./openapi.yaml",
    output: "./src/generated",
    plugins: [
        "@hey-api/typescript",
        { name: "zod", requests: true, responses: true },
        hono({ validation: "standard", strictResponses: true }),
    ],
});
```

Run `npx openapi-ts`. Next to Hey API's `types.gen.ts` and `zod.gen.ts`, the plugin writes `hono.gen.ts`. Never edit it: regenerating replaces it.

| Option              | Default                         | Meaning                                                                                                                                                     |
| ------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `validation`        | `"standard"`                    | Validate every documented parameter and JSON body with `@hono/standard-validator`.                                                                          |
| `validator`         | the validator plugin you listed | Which Hey API plugin's schemas to validate with: `"zod"` or `"valibot"`. With neither listed, Hey API adds `zod`.                                           |
| `strictResponses`   | `true`                          | Restrict each handler's return type to its documented responses. With `false`, a handler may return any `Response`; requests are still validated and typed. |
| `validateResponses` | `false`                         | Check every response at run time against the documented response for its status: media type, required headers and, for JSON, the body schema.               |

The plugin finds Hey API's generated schemas and types through their symbol metadata, never by name, so Hey API's naming and output options do not affect it.

### Implement the handlers

`createRoutes<Env>()` takes one handler per operation, keyed by operation id. Each handler is contextually typed: no annotations needed.

```ts
// src/recipes.ts
import { createRoutes } from "./generated/hono.gen";

type Env = {
    Bindings: { DB: D1Database };
    Variables: { user: User };
};

export const recipes = createRoutes<Env>({
    async listRecipes(c) {
        const { limit, offset } = c.req.valid("query"); // numbers, with the document's defaults
        return c.json(await listRecipesFromDB(c.env.DB, { limit, offset }), 200);
    },

    async getRecipe(c) {
        const { id } = c.req.valid("param");
        const recipe = await findRecipe(c.env.DB, id);
        if (!recipe) {
            return c.json({ title: "Recipe not found", status: 404 }, 404);
        }
        return c.json(recipe, 200);
    },

    async createRecipe(c) {
        return c.json(await insertRecipe(c.env.DB, c.req.valid("json")), 201);
    },
});
```

To define the handlers separately, check them with `satisfies RouteHandlers<Env>`, or type one with its operation's handler type, such as `GetRecipeHandler<Env>`. The module also exports each operation's request (`GetRecipeInput`: `in` is what a client sends, `out` what `c.req.valid()` returns) and documented responses (`GetRecipeResult`).

### Mount the routes

`createRoutes()` returns an ordinary `Hono<Env, Routes>`, so it mounts like any sub-application and runs behind any middleware:

```ts
// src/index.ts
import { Hono } from "hono";
import { logger } from "hono/logger";
import { recipes } from "./recipes";

const app = new Hono<Env>();
app.use("*", logger());
app.route("/api", recipes); // GET /api/recipes, GET /api/recipes/:id, POST /api/recipes

export default app;
```

The same `export default app` runs on Cloudflare Workers, Bun and Deno, and on Node.js through `@hono/node-server`. The generated code uses no host-specific APIs and never compiles code at run time, so it also runs where a Content Security Policy forbids `eval()`.

## What the types guarantee

`c.req.valid()` exposes only the request parts the operation documents (`param`, `query`, `header`, `json`), typed as what validation outputs: a query parameter declared as an integer with a default is a `number`, never `string | undefined`. An optional request body is `undefined` when the client sends none, or an empty one.

A handler's return type is the union of its documented responses, each correlating a status code with a body type and a format:

| The document says                     | The handler returns                                                       |
| ------------------------------------- | ------------------------------------------------------------------------- |
| `200` with an `application/json` body | `c.json(body, 200)` with a body of the documented type                    |
| `4XX` with a body                     | `c.json(body, status)` for any 4XX status not listed alone                |
| `default` with a body                 | `c.json(body, status)` for any 2XX–5XX status no other response has       |
| `204`, or any status without content  | `c.body(null, 204)`                                                       |
| `302` without content                 | `c.redirect(location, 302)` or `c.body(null, 302)`                        |
| a `text/*` body                       | `c.text(text, status)`, with text of the documented type, such as an enum |
| any other body, such as `image/png`   | `c.body(data, status)` with data, never `null`                            |

These fail to compile: a missing or unknown handler, a status the operation does not document, a body of the wrong type for its status, the wrong helper for the documented format, a raw `Response`, and reading a request part as the wrong type. So does leaving out the status (`c.json(body)`) unless 200 is the only status it could mean: Hono sends 200 when the status is omitted.

For a response no typed helper can describe, such as a stream or a proxied `fetch()` result, return `uncheckedResponse(response)`. It is the only way to return an arbitrary `Response`, and the generated routes send it untouched, whatever middleware runs around them.

## Requests

Before validation, the generated routes decode each parameter by its OpenAPI serialization: numbers and booleans are converted only when the whole string is one (`5px` and `0x10` stay strings and fail validation), and lists and objects are rebuilt from their style.

| Location | Supported                                                                                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| path     | `simple` scalars and lists                                                                                                                                        |
| query    | `form` scalars and lists (repeated keys with `explode`, one comma-separated value without it), `spaceDelimited`, `pipeDelimited`, `deepObject` objects of scalars |
| header   | `simple` scalars and lists; names match case-insensitively                                                                                                        |
| body     | JSON media types, including `+json` suffixes; required or optional                                                                                                |

A request that does not match the document is rejected before the handler runs, with an `application/problem+json` response that lists where each problem is and why. It never echoes the submitted values, including from Valibot's default messages, which quote them.

```json
{
    "title": "Bad Request",
    "status": 400,
    "target": "query",
    "issues": [{ "message": "Too big: expected number to be <=100", "path": ["limit"] }]
}
```

Invalid parameters or bodies, malformed JSON, a missing required body, and repeated keys for a list documented as one delimited value are 400; a body whose media type the operation does not accept is 415. Each is a `RequestValidationError`, an `HTTPException` with `status`, `target` and the same `issues` as the response, so `app.onError` can respond differently:

```ts
import { RequestValidationError } from "./generated/hono.gen";

app.onError((error, c) => {
    if (error instanceof RequestValidationError) {
        return c.json({ error: "invalid_request", fields: error.issues.map(issue => issue.path) }, error.status);
    }
    return c.text("Internal Server Error", 500);
});
```

Hono 5 calls `onError` like middleware: write `app.onError(c => …)` and read the error from `c.error`.

## Responses

When the document gives a status one media type that differs from what Hono's helper sets, the generated routes apply it: a `404` documented as `application/problem+json` goes out as `application/problem+json` although the handler called `c.json()`, and a `text/csv` response written with `c.text()` keeps its charset but becomes `text/csv`.

With `validateResponses: true`, a response that does not match the documented response for its status (an undocumented status, a missing required header, a missing or unexpected body, the wrong media type, or a JSON body that breaks that status's schema) becomes a 500 `ResponseValidationError` whose `issues` say what went wrong. Each status is checked against its own schema, not against a union of the operation's responses. Response bodies must reference schemas in `components/schemas`, or be an operation's only success response, so the plugin can find their validators. A JSON response documented without a schema is checked for its media type only.

## Middleware and security

The generated routes never authenticate: an OpenAPI `security` requirement describes a policy, and enforcing it is the application's job. `operations` lists each operation's id, method, path and security requirements, and `createRoutes()` runs the middleware you return for an operation before its request is validated, so unauthenticated requests never reach validation:

```ts
import { bearerAuth } from "hono/bearer-auth";
import { createRoutes, type Operation } from "./generated/hono.gen";

const requireToken = bearerAuth({ token: TOKEN });

app.route(
    "/api",
    createRoutes<Env>(handlers, {
        middleware: (operation: Operation) => (operation.security.length > 0 ? [requireToken] : []),
    }),
);
```

Middleware registered on the parent application before `app.route()` also runs for every generated route.

## Hono RPC clients

`createRoutes()` returns its routes' schema in its type (`Routes`), as Hono's own route chaining would, so [Hono's RPC client](https://hono.dev/docs/guides/rpc) is typed from the API description too. Mount the routes with a chained `route()` so the app's type keeps the schema:

```ts
import { Hono } from "hono";
import { hc } from "hono/client";

const app = new Hono<Env>().route("/api", recipes);
export type AppType = typeof app;

// In the client:
const client = hc<AppType>("https://example.com");
const response = await client.api.recipes[":id"].$get({ param: { id: "42" } });
if (response.status === 200) {
    const recipe = await response.json(); // Recipe
}
```

The client's request types follow what the routes decode: path, query and header values are strings (string enums keep their literals); a list documented as one delimited value is one string, such as `"1,2,3"`, while an exploded list takes an array; a `deepObject` parameter is sent as its bracketed keys, such as `"price[min]"`. Each documented status has its own response body type, and `uncheckedResponse()` responses are not part of the schema.

## Compatibility

| Package                    | Versions                                                                                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@hey-api/openapi-ts`      | 0.99 (Hey API changes its plugin API between minor versions)                                                                                                                                                                   |
| `hono`                     | 4.11.2 and later 4.x, and 5 from 5.0.0-rc.1. With npm, installing the Hono 5 release candidate next to `@hono/standard-validator` 0.4 needs `--legacy-peer-deps`, because that package's peer range does not admit prereleases |
| `@hono/standard-validator` | 0.4                                                                                                                                                                                                                            |
| Schema plugins             | Hey API's `zod` (Zod 4) and `valibot` (Valibot 1) plugins                                                                                                                                                                      |
| OpenAPI                    | 3.0 and 3.1                                                                                                                                                                                                                    |
| Node.js                    | 22.18 and later, for generation                                                                                                                                                                                                |

## Known limitations

Generation stops with an error naming each operation the plugin cannot serve faithfully, rather than generating routes that would accept or reject the wrong requests. Leave such operations out with Hey API's `parser.filters.operations.exclude` and register their routes by hand. Today that covers:

- cookie parameters, `label` and `matrix` path styles, `form`-exploded query objects, and parameters described by `content` instead of `schema`;
- request bodies that are not JSON (forms, multipart, text, binary), and JSON media types of one body with different schemas;
- `HEAD` operations, which Hono answers with the `GET` route; `TRACE` operations, which the Fetch standard forbids;
- path templates that share a segment with other text, such as `/files/{name}.{extension}`, and templates that match the same requests;
- informational (1XX) responses, bodies on statuses that cannot have one, and 3XX JSON bodies that do not reference `components/schemas`, which `@hey-api/typescript` generates no type for.

These are served, with limits:

- **Response headers** are not part of the handler types; `validateResponses` checks required ones at run time.
- **Several media types for one response:** the types describe the JSON one, or the first. Return the others with `uncheckedResponse()`.
- **Recursive schemas:** Hey API's Zod plugin types a recursive reference as `any`, so `c.req.valid()` does too below the first level.
- **`exactOptionalPropertyTypes`:** Zod and Valibot type optional properties as `T | undefined`, which does not assign to Hey API's `T`-only types under that option. The generated code itself compiles with it.

## Develop it

[Mise](https://mise.jdx.dev) installs every tool, including Node and [pnpm](https://pnpm.io), and owns every task.

```sh
mise trust && mise install   # Node, pnpm, hk, dprint, Knope, Workbench, …
mise run setup               # dependencies, Beads, git hooks
mise run check               # the blocking gate CI runs
```

| Command             | Does                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| `mise run test`     | run the Vitest suite once: golden output, compile-time contracts, diagnostics and runtime behavior |
| `mise run fixtures` | regenerate the committed fixture output after an intended change to the generated code             |
| `mise run build`    | build `dist/` with tsdown: ESM and bundled declarations                                            |
| `mise run pack`     | pack `artifacts/package.tgz` exactly as npm will receive it; lint it                               |
| `mise run consumer` | install the tarball into a fresh project, generate with it, type-check, and run the app under Node |
| `mise run check`    | the gate: tests, the consumer, formatting, lint, types, records                                    |
| `mise run fmt`      | format and apply safe lint fixes                                                                   |
| `mise run status`   | where the work stands: phase, next action, who acts                                                |
| `mise tasks`        | everything else, with descriptions                                                                 |

## Layout

| Path                               | Holds                                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| `src/index.ts`                     | the public API: everything exported here is the published contract                     |
| `src/plugin.ts`                    | the Hey API handler: builds the operation model, then emits `hono.gen.ts`              |
| `src/model/`                       | the operation model: parameters, bodies, responses, paths, and what the IR drops       |
| `src/emit/`                        | the emitters: emitted helpers, request validators, response types, route registration  |
| `src/tests/`                       | Vitest suites and their fixtures: documents, committed output, handlers that must fail |
| `consumer/`                        | an outside project that generates with the packed tarball, as a user would             |
| `examples/`                        | the recipes API from this README on Cloudflare Workers and Bun                         |
| `tsdown.config.ts`, `package.json` | the build and the published manifest                                                   |
| `knope.toml`, `.github/workflows/` | versioning, changelog, CI, release and npm publishing                                  |
| `proposals/`, `VISION.md`, …       | the Workbench process record                                                           |

## Releasing

Each pull request adds a change file (`workbench change-files create`) or a `Release-Note: none` trailer. On `main`, Knope keeps a release pull request open with the next version and changelog. Merging it runs the gate (`mise run check`, which packs and checks the tarball), publishes that tarball to npm with provenance through [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/), and only then tags `v<version>` and creates the GitHub release. An npm version can never be replaced, while a failed GitHub release can be re-run, so npm goes first. No npm token exists anywhere.

Knope opens the release pull request as GitHub Actions, so the repository's **Settings → Actions → General → Workflow permissions** must allow GitHub Actions to create and approve pull requests.

The first release is 0.1.0, whatever its change files say: until a release reaches the repository variable `RELEASE_VERSION` (0.1.0 when unset), the Prepare release workflow uses that variable as the next version. Set it to `1.0.0` to declare a stable release.

Publishing starts once the package exists on npm and its trusted publisher is configured; until then the publish job is skipped and the GitHub release proceeds without it. See [npm publishing setup](#npm-publishing-setup).

### npm publishing setup

Publishing makes the source public, so the repository must be public first, with the license [`AGENTS.md`](AGENTS.md) describes; the release workflow refuses to publish from a private repository. npm can only trust a workflow for a package that already exists, so the first version is published by hand, without provenance:

1. Merge the first release pull request. The release workflow runs the gate, skips the publish job, and creates the GitHub release.
2. Check out the release tag and run `mise run pack`. Then, as an npm account with two-factor authentication, run `mise exec -- npm login` and `mise exec -- npm publish ./artifacts/package.tgz --access public`.
3. On npmjs.com, open the package's **Settings → Trusted publishing**, choose **GitHub Actions**, and enter organization or user `markmals`, repository `hey-api-hono`, workflow filename `release.yml`, and no environment. Allow **npm publish**: without it a new trusted publisher only permits staged publishing. The configuration expires unless a publish through it succeeds within two days, so add it shortly before merging the next release pull request.
4. In the GitHub repository's **Settings → Secrets and variables → Actions → Variables**, set `NPM_TRUSTED_PUBLISHING` to `true`.
5. Once a release has published through the workflow, set the package's **Publishing access** to **Require two-factor authentication and disallow tokens**.

Provenance requires a public GitHub repository and a public package, and `repository.url` in `package.json` must name this repository.

## License

MIT. See [LICENSE](LICENSE).
