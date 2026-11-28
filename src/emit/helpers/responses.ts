import { $ } from "@hey-api/openapi-ts";

import type { HelperBuilder } from "../runtime.ts";

import { arrow, call, readonlyArray, readonlyObject } from "../dsl.ts";

export type ResponseHelper =
    | "documented"
    | "matchesMediaType"
    | "withMediaType"
    | "ResponseRule"
    | "ResponseValidationError"
    | "responseIssues"
    | "respond";

const record = (value: Parameters<typeof $.type.or>[number]) =>
    $.type("Readonly").generic($.type("Record").generics("string", value));

/** `return [{ message }]`. */
const issue = (message: ReturnType<typeof $.literal> | ReturnType<typeof $.template>) =>
    $.return($.array($.object().prop("message", message)));

/** What the generated routes do with the response a handler returns. */
export const RESPONSE_HELPERS: Readonly<Record<ResponseHelper, HelperBuilder>> = {
    documented: ({ self }) =>
        $.func(self)
            .doc([
                "The entry for `status` in a map keyed like OpenAPI responses: its code, else its range,",
                "else `default`. An entry may be `null`, which still counts as documented.",
            ])
            .generic("T")
            .param("responses", p => p.type(record("T")))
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

    withMediaType: ({ self }) =>
        $.func(self)
            .doc([
                "`response` sent as `mediaType` when the handler used Hono's default for its format:",
                "`application/json` from `c.json()`, `text/plain` from `c.text()`, or none from `c.body()`.",
                "`c.json(problem, 404)` then goes out as `application/problem+json` when that is documented.",
            ])
            .param("response", p => p.type("Response"))
            .param("mediaType", p => p.type("string"))
            .returns("Response")
            .do(
                $.const("contentType").assign(
                    call($("response").attr("headers"), "get", $.literal("Content-Type")),
                ),
                $.if(
                    $.binary(
                        $("contentType").neq($.literal(null)),
                        "&&",
                        $.not(
                            call(
                                $.regexp("^(?:application\\/json|text\\/plain)(?:;|$)", "i"),
                                "test",
                                "contentType",
                            ),
                        ),
                    ),
                ).do($.return("response")),
                $.const("typed").assign($.new("Response", $("response").attr("body"), "response")),
                call(
                    $("typed").attr("headers"),
                    "set",
                    $.literal("Content-Type"),
                    $.ternary($("contentType").eq($.literal(null)))
                        .do("mediaType")
                        .otherwise(call("contentType", "replace", $.regexp("^[^;]*"), "mediaType")),
                ),
                $.return("typed"),
            ),

    ResponseRule: ({ self, use }) =>
        $.type
            .alias(self)
            .doc("What `validateResponses` checks for one documented response.")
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

    responseIssues: ({ self, use }) =>
        $.func(self)
            .doc("How `response` differs from the documented response `rule` describes.")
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
                $.if($("response").attr("body").eq($.literal(null))).do(
                    issue($.literal("Expected a body")),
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

    respond: ({ self, use }) =>
        $.func(self)
            .doc([
                "Wraps a handler so each response it returns goes out as its operation documents it:",
                "with the documented media type and, given `rules`, checked against the documented",
                "response. It inspects the handler's own return value rather than `c.res`, which Hono",
                "replaces with a copy once middleware has read it, so `uncheckedResponse()` stays",
                "recognizable and untouched.",
            ])
            .generic("C")
            .param("handler", p =>
                p.type(
                    $.type
                        .func()
                        .param("c", q => q.type("C"))
                        .returns($.type.or("Response", $.type("Promise").generic("Response"))),
                ),
            )
            .param("options", p =>
                p.type(
                    readonlyObject({
                        "mediaTypes?": record($.type.or("string", "null")),
                        "rules?": record(use("ResponseRule")),
                    }),
                ),
            )
            .returns(
                $.type
                    .func()
                    .param("c", q => q.type("C"))
                    .returns($.type("Promise").generic("Response")),
            )
            .do(
                $.return(
                    $.func()
                        .async()
                        .param("c", p => p.type("C"))
                        .do(
                            $.const("returned").assign($.await($("handler").call("c"))),
                            $.if(call(use("uncheckedResponses"), "has", "returned")).do(
                                $.return("returned"),
                            ),
                            $.const("mediaType").assign(
                                $.ternary($("options").attr("mediaTypes").eq("undefined"))
                                    .do("undefined")
                                    .otherwise(
                                        $(use("documented")).call(
                                            $("options").attr("mediaTypes"),
                                            $("returned").attr("status"),
                                        ),
                                    ),
                            ),
                            $.const("response").assign(
                                $.ternary("mediaType")
                                    .do($(use("withMediaType")).call("returned", "mediaType"))
                                    .otherwise("returned"),
                            ),
                            $.if($("options").attr("rules").neq("undefined")).do(
                                $.const("issues").assign(
                                    $.await(
                                        $(use("responseIssues")).call(
                                            "response",
                                            $(use("documented")).call(
                                                $("options").attr("rules"),
                                                $("response").attr("status"),
                                            ),
                                        ),
                                    ),
                                ),
                                $.if($("issues").attr("length").gt($.literal(0))).do(
                                    $.throw($.new(use("ResponseValidationError"), "issues"), false),
                                ),
                            ),
                            $.return("response"),
                        ),
                ),
            ),
};
