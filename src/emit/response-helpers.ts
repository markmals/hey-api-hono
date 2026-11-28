import { $ } from "@hey-api/openapi-ts";

import type { HelperBuilder, HelperContext } from "./runtime.ts";

import { arrow, call, readonlyArray, readonlyObject } from "./dsl.ts";

export type ResponseHelper =
    | "JsonResponse"
    | "TextResponse"
    | "BodyResponse"
    | "EmptyResponse"
    | "RedirectResponse"
    | "UncheckedResponse"
    | "uncheckedResponses"
    | "uncheckedResponse"
    | "documented"
    | "matchesMediaType"
    | "responseMediaTypes"
    | "ResponseRule"
    | "ResponseValidationError"
    | "validateResponse"
    | "responseIssues";

/** `type Name<S extends Constraint> = TypedResponse<Data, S, Format>`: one documented response format. */
function typedResponse(
    { self, external }: HelperContext,
    doc: string,
    constraint: "ContentfulStatusCode" | "RedirectStatusCode" | "StatusCode",
    format: "body" | "redirect" | "text",
    data: "null" | "string" | "undefined" | "unknown",
) {
    return $.type
        .alias(self)
        .doc(doc)
        .generic("S", g => g.extends(external("hono/utils/http-status", constraint, "type")))
        .type(
            $.type(external("hono", "TypedResponse", "type")).generics(
                data,
                "S",
                $.type.literal(format),
            ),
        );
}

/** `{ message: text }` as an issue list. */
const issue = (message: ReturnType<typeof $.literal> | ReturnType<typeof $.template>) =>
    $.return($.array($.object().prop("message", message)));

export const RESPONSE_HELPERS: Readonly<Record<ResponseHelper, HelperBuilder>> = {
    JsonResponse: ({ self, external }) =>
        $.type
            .alias(self)
            .doc("A JSON response: what `c.json(body, status)` returns for a body of type `T`.")
            .generic("T")
            .generic("S", g =>
                g.extends(external("hono/utils/http-status", "ContentfulStatusCode", "type")),
            )
            .type(
                $.type(external("hono", "TypedResponse", "type")).generics(
                    $.type(external("hono/utils/types", "JSONParsed", "type")).generic("T"),
                    "S",
                    $.type.literal("json"),
                ),
            ),

    TextResponse: context =>
        typedResponse(
            context,
            "A text response: what `c.text(text, status)` returns.",
            "ContentfulStatusCode",
            "text",
            "string",
        ),

    BodyResponse: context =>
        typedResponse(
            context,
            "Any other body: what `c.body(data, status)` returns.",
            "ContentfulStatusCode",
            "body",
            "unknown",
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

    documented: ({ self }) =>
        $.func(self)
            .doc([
                "The entry for `status` in a map keyed like OpenAPI responses: its code, else its range,",
                "else `default`. An entry may be `null`, which still counts as documented.",
            ])
            .generic("T")
            .param("responses", p =>
                p.type($.type("Readonly").generic($.type("Record").generics("string", "T"))),
            )
            .param("status", p => p.type("number"))
            .returns($.type.or("T", "undefined"))
            .do(
                $.const("range").assign(
                    $.template($(call("Math", "floor", $("status").div($.literal(100))))).add("XX"),
                ),
                $.if(call("Object", "hasOwn", "responses", "status")).do(
                    $.return($("responses").attr("status").computed()),
                ),
                $.if(call("Object", "hasOwn", "responses", "range")).do(
                    $.return($("responses").attr("range").computed()),
                ),
                $.return($("responses").attr("default")),
            ),

    matchesMediaType: ({ self }) =>
        $.func(self)
            .doc(
                "Whether `actual` is `expected`, or falls under it when `expected` is a range such as `image/*`.",
            )
            .param("expected", p => p.type("string"))
            .param("actual", p => p.type("string"))
            .returns("boolean")
            .do(
                $.if(
                    $.binary($("expected").eq($.literal("*/*")), "||", $("expected").eq("actual")),
                ).do($.return($.literal(true))),
                $.return(
                    $.binary(
                        call("expected", "endsWith", $.literal("/*")),
                        "&&",
                        call(
                            "actual",
                            "startsWith",
                            call("expected", "slice", $.literal(0), $.literal(-1)),
                        ),
                    ),
                ),
            ),

    responseMediaTypes: ({ self, use, external }) =>
        $.func(self)
            .doc([
                "Sends each response with the media type its operation documents for the status, when the",
                "handler used Hono's default for the format: `application/json` from `c.json()`, `text/plain`",
                "from `c.text()` or none from `c.body()`. `c.json(problem, 404)` then goes out as",
                "`application/problem+json` when that is what the document says.",
            ])
            .param("mediaTypes", p =>
                p.type(
                    $.type("Readonly").generic(
                        $.type("Record").generics("string", $.type.or("string", "null")),
                    ),
                ),
            )
            .returns(external("hono", "MiddlewareHandler", "type"))
            .do(
                $.return(
                    $.func()
                        .async()
                        .param("c")
                        .param("next")
                        .do(
                            $.await($("next").call()),
                            $.const("mediaType").assign(
                                $(use("documented")).call(
                                    "mediaTypes",
                                    $("c").attr("res").attr("status"),
                                ),
                            ),
                            $.if(
                                $.binary(
                                    $.binary(
                                        $("c").attr("error").neq("undefined"),
                                        "||",
                                        $.not("mediaType"),
                                    ),
                                    "||",
                                    call(use("uncheckedResponses"), "has", $("c").attr("res")),
                                ),
                            ).do($.return()),
                            $.const("contentType").assign(
                                call(
                                    $("c").attr("res").attr("headers"),
                                    "get",
                                    $.literal("Content-Type"),
                                ),
                            ),
                            $.if(
                                $.binary(
                                    $("contentType").eq($.literal(null)),
                                    "||",
                                    call(
                                        $.regexp(
                                            "^(?:application\\/json|text\\/plain)(?:;|$)",
                                            "i",
                                        ),
                                        "test",
                                        "contentType",
                                    ),
                                ),
                            ).do(
                                $.const("response").assign(
                                    $.new(
                                        "Response",
                                        $("c").attr("res").attr("body"),
                                        $("c").attr("res"),
                                    ),
                                ),
                                call(
                                    $("response").attr("headers"),
                                    "set",
                                    $.literal("Content-Type"),
                                    $.ternary($("contentType").eq($.literal(null)))
                                        .do("mediaType")
                                        .otherwise(
                                            call(
                                                "contentType",
                                                "replace",
                                                $.regexp("^[^;]*"),
                                                "mediaType",
                                            ),
                                        ),
                                ),
                                $("c").attr("res").assign("response"),
                            ),
                        ),
                ),
            ),

    ResponseRule: ({ self, use }) =>
        $.type
            .alias(self)
            .doc("What `validateResponse()` checks for one documented response.")
            .type(
                readonlyObject({
                    mediaTypes: readonlyArray("string"),
                    headers: readonlyArray("string"),
                    "schema?": use("StandardSchema"),
                }),
            ),

    ResponseValidationError: ({ self, use, external }) =>
        $.class(self)
            .export()
            .extends(external("hono/http-exception", "HTTPException"))
            .doc([
                "A response that does not match the API description. The client receives a plain 500;",
                "`issues` says what did not match. Log it in `app.onError`.",
            ])
            .field("issues", f => f.readonly().type(readonlyArray(use("Issue"))))
            .init(i =>
                i
                    .param("issues", p => p.type(readonlyArray(use("Issue"))))
                    .do(
                        $("super").call(
                            $.literal(500),
                            $.object().prop(
                                "message",
                                $.literal("Response does not match the API description"),
                            ),
                        ),
                        $("this").attr("name").assign($.literal("ResponseValidationError")),
                        $("this").attr("issues").assign("issues"),
                    ),
            ),

    validateResponse: ({ self, use, external }) =>
        $.func(self)
            .doc("Checks each response against the documented responses of its operation.")
            .param("rules", p =>
                p.type(
                    $.type("Readonly").generic(
                        $.type("Record").generics("string", use("ResponseRule")),
                    ),
                ),
            )
            .returns(external("hono", "MiddlewareHandler", "type"))
            .do(
                $.return(
                    $.func()
                        .async()
                        .param("c")
                        .param("next")
                        .do(
                            $.await($("next").call()),
                            $.if(
                                $.binary(
                                    $("c").attr("error").neq("undefined"),
                                    "||",
                                    call(use("uncheckedResponses"), "has", $("c").attr("res")),
                                ),
                            ).do($.return()),
                            $.const("issues").assign(
                                $.await(
                                    $(use("responseIssues")).call(
                                        $("c").attr("res"),
                                        $(use("documented")).call(
                                            "rules",
                                            $("c").attr("res").attr("status"),
                                        ),
                                    ),
                                ),
                            ),
                            $.if($("issues").attr("length").gt($.literal(0))).do(
                                $.throw($.new(use("ResponseValidationError"), "issues"), false),
                            ),
                        ),
                ),
            ),

    responseIssues: ({ self, use }) =>
        $.func(self)
            .async()
            .param("response", p => p.type("Response"))
            .param("rule", p => p.type($.type.or(use("ResponseRule"), "undefined")))
            .returns($.type("Promise").generic(readonlyArray(use("Issue"))))
            .do(
                $.if($("rule").eq("undefined")).do(
                    issue(
                        $.template("Status ")
                            .add($("response").attr("status"))
                            .add(" is not documented"),
                    ),
                ),
                $.const("missing").assign(
                    call(
                        $("rule").attr("headers"),
                        "filter",
                        arrow(
                            ["name"],
                            $.return($.not(call($("response").attr("headers"), "has", "name"))),
                        ),
                    ),
                ),
                $.if($("missing").attr("length").gt($.literal(0))).do(
                    issue(
                        $.template("Missing header ").add(call("missing", "join", $.literal(", "))),
                    ),
                ),
                $.if($("rule").attr("mediaTypes").attr("length").eq($.literal(0))).do(
                    $.return(
                        $.ternary($("response").attr("body").eq($.literal(null)))
                            .do($.array())
                            .otherwise(
                                $.array($.object().prop("message", $.literal("Expected no body"))),
                            ),
                    ),
                ),
                $.const("mediaType").assign(
                    $(use("mediaTypeOf")).call(
                        call($("response").attr("headers"), "get", $.literal("Content-Type")),
                    ),
                ),
                $.if(
                    $.not(
                        call(
                            $("rule").attr("mediaTypes"),
                            "some",
                            arrow(
                                ["expected"],
                                $.return($(use("matchesMediaType")).call("expected", "mediaType")),
                            ),
                        ),
                    ),
                ).do(issue($.template("Unexpected media type ").add($("mediaType")))),
                $.if($("rule").attr("schema").eq("undefined")).do($.return($.array())),
                $.let("body").type("unknown"),
                $.try($("body").assign($.await(call(call("response", "clone"), "json")))).catch(
                    issue($.literal("Body is not JSON")),
                ),
                $.const("result").assign(
                    $.await(call($("rule").attr("schema").attr("~standard"), "validate", "body")),
                ),
                $.return($.binary($("result").attr("issues"), "??", $.array())),
            ),
};
