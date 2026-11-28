---
title: A Vision for Hey API Hono
updated: 2026-11-28
---

# A Vision for Hey API Hono

## Introduction

Hey API Hono is a plugin for `@hey-api/openapi-ts` that turns an OpenAPI document into a strictly typed Hono sub-application. It is for teams that write their API contract in OpenAPI first and serve it with Hono, and who today either restate that contract in TypeScript (as TS-Rest and `@hono/zod-openapi` require) or hand-write route registration, request parsing and response types that drift from the document.

The document stays the single source of truth. Hey API already parses it and generates types and validation schemas; this plugin generates the HTTP plumbing on top of them, so developers write only ordinary Hono handlers and the compiler rejects any handler that breaks the documented contract.

## Goals

- **The document is the contract.** Every route, parameter, body, status code and media type a handler sees comes from the OpenAPI document, never from a second TypeScript definition.
- **Handlers are plain Hono.** Developers use Hono's own `Context`, middleware, environment bindings and composition, and the generated application mounts with `app.route()` like any other.
- **Contract violations fail at compile time.** A missing handler, an undocumented status, a body that does not match its status, or a misread request value does not compile.
- **Requests mean what the document says.** Parameters are decoded by their OpenAPI serialization before validation, and anything the plugin cannot decode faithfully stops generation with a diagnostic instead of being served wrongly.
- **Generated code runs anywhere Hono runs.** No host-specific APIs, no runtime code compilation, and no runtime package beyond Hono and its validator middleware.

## Minimum viable product

A developer configures the plugin next to Hey API's TypeScript and Zod or Valibot plugins, runs generation, implements one handler per operation against `RouteHandlers<Env>`, and mounts `createRoutes<Env>(handlers)` in a Hono application. Path, query, header and JSON body inputs are validated with `@hono/standard-validator` and typed as validation outputs. Handler return types correlate status, body and format for every documented response, including ranges, `default`, empty, text and binary responses. Invalid requests receive 400 or 415 problem documents that never echo submitted values, and the generated server works with code generation from strings disabled. The mounted routes carry their schema, so Hono's RPC client is typed from the document too.

## Design principles

- **Generate the contract and the plumbing, never the logic.** The plugin emits types, validators and route registration; business logic stays in handwritten files that the generator never touches.
- **Prefer ordinary generated code to a runtime abstraction.** Generated routes are readable Hono calls with a small set of emitted helpers, so a developer can debug them without learning a framework.
- **Refuse rather than approximate.** An OpenAPI feature the plugin cannot serve exactly (a serialization style, a request media type, a path Hono cannot match) is a generation error with the operation named, never a silently lossy route.
- **Find generated symbols by meaning, not by name.** Schemas and types are resolved through Hey API's symbol metadata, so naming and output options cannot break the generated code.
- **Strict by default, explicit escape hatches.** Response types are strict unless the developer opts out, and responses outside the documented set go through a named, greppable `uncheckedResponse()`.

## Beyond the minimum

- Form, multipart, text and binary request bodies, and cookie parameters, which need their own decoding and validator support.
- Precompiled standalone Ajv validators, for environments where Zod's or Valibot's runtime cost matters.
- Typed response headers, which Hono's typed responses cannot currently express.

## Non-goals

- **Authentication and authorization.** OpenAPI security requirements describe policy, not enforcement; the plugin exposes them to application middleware and never pretends to authenticate.
- **Regenerating the OpenAPI document at runtime.** The document already exists; serving it is the application's choice.
- **A custom router or runtime package.** Hono already routes, composes and handles errors; another layer would hide Hono rather than serve it.
- **Swagger 2.0 input.** Hey API reads it, but its request and response model differs enough that serving it faithfully would need a second model; converting to OpenAPI 3 is the supported path.
- **`@hono/zod-openapi` route definitions.** `createRoutes()` already serves the document with plain Hono, and the document already exists, so a second route format for `OpenAPIHono` would duplicate the contract without serving a goal.

## Revision history

| Date       | Change                                                                                              | Related proposal |
| ---------- | --------------------------------------------------------------------------------------------------- | ---------------- |
| 2026-11-27 | Created this vision.                                                                                | N/A              |
| 2026-11-28 | Typed Hono RPC clients joined the minimum; `@hono/zod-openapi` route definitions became a non-goal. | N/A              |
