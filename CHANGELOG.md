## 0.1.0 (2026-11-28)

### Features

#### Generate strictly typed Hono sub-applications from OpenAPI documents

The first release of the plugin. Add `hono()` to the `plugins` of `openapi-ts.config.ts` next to `@hey-api/typescript` and `zod` or `valibot`, and Hey API writes `hono.gen.ts`: `createRoutes<Env>(handlers)` returns an ordinary Hono app to mount with `app.route()`, and `RouteHandlers<Env>` types one handler per operation. It works with Hono 4.11.2 and later, and with Hono 5 from 5.0.0-rc.1.

- Path, query, header and JSON body inputs are decoded by their OpenAPI serialization, validated with `@hono/standard-validator`, and typed in `c.req.valid()` as what validation outputs.
- A handler compiles only when it returns a documented status with a body of the documented type and format; `uncheckedResponse()` is the explicit escape hatch. `c.json(body)` without a status compiles only when 200 is documented.
- The routes carry their schema in their type, so Hono's RPC client (`hc`) of an app that mounts them with a chained `route()` is typed from the document.
- Invalid requests get 400 or 415 `application/problem+json` responses that never echo submitted values; `RequestValidationError` lets `app.onError` respond differently.
- Responses go out with their documented media type, such as `application/problem+json`, and `validateResponses: true` checks each one against the response documented for its status.
- OpenAPI features the plugin cannot serve exactly stop generation with an error naming each operation.
