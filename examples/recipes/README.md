# Recipes example

The recipes API from the main [README](../../README.md), served by one set of handlers ([`src/recipes.ts`](src/recipes.ts)) on two runtimes: Cloudflare Workers with a KV namespace ([`src/worker.ts`](src/worker.ts)) and Bun with an in-memory store ([`src/bun.ts`](src/bun.ts)).

The example installs the plugin from this repository, so build it first:

```sh
mise run build          # at the repository root
cd examples/recipes
npm install
npx openapi-ts          # writes src/generated/
npx tsrs                # TypeScript 7.1 through tsrs, or any TypeScript 6+ checker
npx wrangler dev        # Cloudflare Workers, on http://localhost:8787
bun src/bun.ts          # Bun, on http://localhost:3000
```

Then try `curl -X POST localhost:8787/api/recipes -H 'Content-Type: application/json' -d '{"title":"Soup","minutes":30}'`, `curl localhost:8787/api/recipes/1` and `curl localhost:8787/api/recipes/2`, which answers with an `application/problem+json` 404.
