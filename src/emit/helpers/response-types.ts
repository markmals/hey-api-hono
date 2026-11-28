import { $, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { HelperBuilder, HelperContext } from "../runtime.ts";

import { call, readonlyObject } from "../dsl.ts";

export type ResponseTypeHelper =
    | "JsonResponse"
    | "TextResponse"
    | "BodyResponse"
    | "EmptyResponse"
    | "RedirectResponse"
    | "OmittedStatus"
    | "DocumentedResponse"
    | "UncheckedResponse"
    | "uncheckedResponses"
    | "uncheckedResponse";

type StatusConstraint = "ContentfulStatusCode" | "RedirectStatusCode" | "StatusCode";

/**
 * `type Name<S> = Response & TypedResponse<Data, S, Format>`: exactly what Hono's helper for one
 * response format returns, so a handler's documented responses are ordinary `Response`s.
 */
function typedResponse(
    { self, external }: HelperContext,
    doc: string,
    constraint: StatusConstraint,
    format: "body" | "json" | "redirect" | "text",
    data: TypeTsDsl | string,
    body?: "T",
) {
    const alias = $.type.alias(self).doc(doc);
    if (body) alias.generic(body);
    return alias
        .generic("S", g => g.extends(external("hono/utils/http-status", constraint, "type")))
        .type(
            $.type.and(
                "Response",
                $.type(external("hono", "TypedResponse", "type")).generics(
                    data,
                    "S",
                    $.type.literal(format),
                ),
            ),
        );
}

/** The documented responses a handler may return, and the escape hatch for anything else. */
export const RESPONSE_TYPE_HELPERS: Readonly<Record<ResponseTypeHelper, HelperBuilder>> = {
    JsonResponse: context =>
        typedResponse(
            context,
            "A JSON response: what `c.json(body, status)` returns for a body of type `T`.",
            "ContentfulStatusCode",
            "json",
            $.type(context.external("hono/utils/types", "JSONParsed", "type")).generic("T"),
            "T",
        ),

    TextResponse: context =>
        typedResponse(
            context,
            "A text response: what `c.text(text, status)` returns for text of type `T`.",
            "ContentfulStatusCode",
            "text",
            $.type.ternary().check("T").extends("string").do("T").otherwise("string"),
            "T",
        ),

    BodyResponse: context =>
        typedResponse(
            context,
            "Any other body: what `c.body(data, status)` returns, for data that is not `null`.",
            "ContentfulStatusCode",
            "body",
            $.type("NonNullable").generic("unknown"),
        ),

    EmptyResponse: context =>
        typedResponse(
            context,
            "A response without a body: what `c.body(null, status)` returns.",
            "StatusCode",
            "body",
            "null",
        ),

    RedirectResponse: context =>
        typedResponse(
            context,
            "A redirect: what `c.redirect(location, status)` returns.",
            "RedirectStatusCode",
            "redirect",
            "undefined",
        ),

    OmittedStatus: ({ self, external }) => {
        // Hono infers an omitted status only from the variants whose format and, for `c.body(null)`,
        // whose `null` data match the call, so each format needs its own 200 variant.
        const omitted = (data: "never" | "null", format: "body" | "json" | "text") =>
            $.type.and(
                "Response",
                $.type(external("hono", "TypedResponse", "type")).generics(
                    data,
                    $.type.literal(200),
                    $.type.literal(format),
                ),
                readonlyObject({ "~omittedStatus": "never" }),
            );
        return $.type
            .alias(self)
            .doc([
                "Never a real response: its `~omittedStatus` property cannot be satisfied. Hono sends 200",
                "when `c.json()`, `c.text()` or `c.body()` is called without a status, but types the call",
                "with the status the handler's return type expects, such as 202. These variants add 200",
                "to that expectation, so omitting the status compiles only where 200 is documented.",
            ])
            .type(
                $.type.or(
                    omitted("never", "json"),
                    omitted("never", "text"),
                    omitted("null", "body"),
                    omitted("never", "body"),
                ),
            );
    },

    DocumentedResponse: ({ self, use, external }) =>
        $.type
            .alias(self)
            .doc(
                "The documented responses in a handler's result type, as Hono RPC clients see them.",
            )
            .generic("R")
            .type(
                $.type("Exclude").generics(
                    $.type("Extract").generics("R", external("hono", "TypedResponse", "type")),
                    use("OmittedStatus"),
                ),
            ),

    UncheckedResponse: ({ self }) =>
        $.type
            .alias(self)
            .export()
            .doc(
                "A response a handler returns outside its documented responses; see `uncheckedResponse()`.",
            )
            .type($.type.and("Response", readonlyObject({ "~unchecked": $.type.literal(true) }))),

    uncheckedResponses: ({ self }) => $.const(self).assign($.new("WeakSet").generic("Response")),

    uncheckedResponse: ({ self, use }) =>
        $.func(self)
            .export()
            .doc([
                "Lets a handler return `response` although it is not one of the operation's documented",
                "responses: a stream, a proxied `fetch()` result, or anything else Hono's typed helpers",
                "cannot describe. The generated routes pass an unchecked response through untouched.",
            ])
            .param("response", p => p.type("Response"))
            .returns(use("UncheckedResponse"))
            .do(
                call(use("uncheckedResponses"), "add", "response"),
                $.return($("response").as(use("UncheckedResponse"))),
            ),
};
