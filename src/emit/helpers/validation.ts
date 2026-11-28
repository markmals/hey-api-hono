import { $ } from "@hey-api/openapi-ts";

import type { HelperBuilder } from "../runtime.ts";

import { arrow, call, readonlyArray, readonlyObject } from "../dsl.ts";

export type ValidationHelper =
    | "Issue"
    | "StandardSchema"
    | "Validated"
    | "SchemaInput"
    | "ParamText"
    | "ProblemIssue"
    | "problemIssue"
    | "problemResponse"
    | "RequestValidationError"
    | "rejectInvalid";

const pathSegment = () => $.type.or("PropertyKey", readonlyObject({ key: "PropertyKey" }));

/** The types the generated routes need from Standard Schema, and the 400 and 415 responses. */
export const VALIDATION_HELPERS: Readonly<Record<ValidationHelper, HelperBuilder>> = {
    Issue: ({ self }) =>
        $.type
            .alias(self)
            .doc([
                "A Standard Schema issue: what failed validation, and where. Valibot's issues also",
                "carry `received`, the submitted value as its messages quote it.",
            ])
            .type(
                readonlyObject({
                    message: "string",
                    "path?": $.type.or(readonlyArray(pathSegment()), "undefined"),
                    "received?": "unknown",
                }),
            ),

    StandardSchema: ({ self, use }) => {
        const result = readonlyObject({
            "issues?": $.type.or(readonlyArray(use("Issue")), "undefined"),
        });
        const validate = $.type
            .func()
            .param("value", p => p.type("unknown"))
            .returns($.type.or(result, $.type("Promise").generic(result)));
        return $.type
            .alias(self)
            .doc("The part of the Standard Schema interface the generated routes rely on.")
            .type(
                readonlyObject({
                    "~standard": readonlyObject({
                        validate,
                        "types?": $.type.or(
                            readonlyObject({ input: "unknown", output: "unknown" }),
                            "undefined",
                        ),
                    }),
                }),
            );
    },

    Validated: ({ self, use }) =>
        $.type
            .alias(self)
            .export()
            .doc("The value `c.req.valid()` returns for a request part validated with `S`.")
            .generic("S", g => g.extends(use("StandardSchema")))
            .type(
                $.type("NonNullable")
                    .generic(
                        $.type("S").idx($.type.literal("~standard")).idx($.type.literal("types")),
                    )
                    .idx($.type.literal("output")),
            ),

    SchemaInput: ({ self, use }) =>
        $.type
            .alias(self)
            .doc("What a client sends for a request part validated with `S`.")
            .generic("S", g => g.extends(use("StandardSchema")))
            .type(
                $.type("NonNullable")
                    .generic(
                        $.type("S").idx($.type.literal("~standard")).idx($.type.literal("types")),
                    )
                    .idx($.type.literal("input")),
            ),

    ParamText: ({ self }) => {
        const defined = () => $.type("Exclude").generics("T", "undefined");
        return $.type
            .alias(self)
            .doc("What a client sends for a string parameter: one of its literals, or any string.")
            .generic("T")
            .type(
                $.type
                    .ternary()
                    .check($.type.tuple(defined()))
                    .extends($.type.tuple("string"))
                    .do(
                        $.type
                            .ternary()
                            .check("string")
                            .extends(defined())
                            .do("string")
                            .otherwise(defined()),
                    )
                    .otherwise("string"),
            );
    },

    ProblemIssue: ({ self }) =>
        $.type
            .alias(self)
            .export()
            .doc("One issue of a `RequestValidationError`: where it is, and why.")
            .type(readonlyObject({ path: readonlyArray("PropertyKey"), message: "string" })),

    problemIssue: ({ self, use }) =>
        $.func(self)
            .doc([
                "An issue as a problem document reports it, without the submitted value: Valibot's",
                "default messages end with `but received <value>` or `Received <value>`.",
            ])
            .param("issue", p => p.type(use("Issue")))
            .returns(use("ProblemIssue"))
            .do(
                $.const("path").assign(
                    call(
                        $.binary($("issue").attr("path"), "??", $.array()),
                        "map",
                        arrow(
                            ["segment"],
                            $.return(
                                $.ternary($.typeofExpr("segment").eq($.literal("object")))
                                    .do($("segment").attr("key"))
                                    .otherwise("segment"),
                            ),
                        ),
                    ),
                ),
                $.const().object("message", "received").assign("issue"),
                $.if(
                    $.binary(
                        $.typeofExpr("received").neq($.literal("string")),
                        "||",
                        $.not(call("message", "endsWith", "received")),
                    ),
                ).do($.return($.object().prop("path", "path").prop("message", "message"))),
                $.const("redacted").assign(
                    call(
                        call("message", "slice", $.literal(0), $.neg($("received").attr("length"))),
                        "replace",
                        $.regexp("(?:,? but r|: R)eceived $"),
                        $.literal(""),
                    ),
                ),
                $.return($.object().prop("path", "path").prop("message", "redacted")),
            ),

    problemResponse: ({ self, use }) =>
        $.func(self)
            .param("status", p => p.type($.type.or($.type.literal(400), $.type.literal(415))))
            .param("target", p => p.type("string"))
            .param("issues", p => p.type(readonlyArray(use("ProblemIssue"))))
            .returns("Response")
            .do(
                $.const("title").assign(
                    $.ternary($("status").eq($.literal(415)))
                        .do($.literal("Unsupported Media Type"))
                        .otherwise($.literal("Bad Request")),
                ),
                $.const("body").assign(
                    call(
                        "JSON",
                        "stringify",
                        $.object()
                            .prop("title", "title")
                            .prop("status", "status")
                            .prop("target", "target")
                            .prop("issues", "issues"),
                    ),
                ),
                $.return(
                    $.new(
                        "Response",
                        "body",
                        $.object()
                            .prop("status", "status")
                            .prop(
                                "headers",
                                $.object().prop(
                                    "Content-Type",
                                    $.literal("application/problem+json"),
                                ),
                            ),
                    ),
                ),
            ),

    RequestValidationError: ({ self, use, external }) =>
        $.class(self)
            .export()
            .extends(external("hono/http-exception", "HTTPException"))
            .doc([
                "A request that does not match the API description: 400 for invalid input, 415 for a body",
                "media type the operation does not accept. Its response is a problem details document",
                "listing where each issue is and why, never the submitted values. Handle it in",
                "`app.onError` to respond differently.",
            ])
            .field("target", f => f.readonly().type("string"))
            .field("issues", f => f.readonly().type(readonlyArray(use("ProblemIssue"))))
            .init(i =>
                i
                    .param("status", p =>
                        p.type($.type.or($.type.literal(400), $.type.literal(415))),
                    )
                    .param("target", p => p.type("string"))
                    .param("issues", p => p.type(readonlyArray(use("Issue"))))
                    .do(
                        $.const("problems").assign(call("issues", "map", use("problemIssue"))),
                        $("super").call(
                            "status",
                            $.object()
                                .prop("message", $.template("Invalid request ").add($("target")))
                                .prop(
                                    "res",
                                    $(use("problemResponse")).call("status", "target", "problems"),
                                ),
                        ),
                        $("this").attr("name").assign($.literal("RequestValidationError")),
                        $("this").attr("target").assign("target"),
                        $("this").attr("issues").assign("problems"),
                    ),
            ),

    rejectInvalid: ({ self, use }) =>
        $.func(self)
            .doc(
                "The `sValidator` hook of every generated route: invalid input throws rather than echoing the request.",
            )
            .param("result", p =>
                p.type(
                    readonlyObject({
                        success: "boolean",
                        target: "string",
                        "error?": readonlyArray(use("Issue")),
                    }),
                ),
            )
            .returns("void")
            .do(
                $.if($.not($("result").attr("success"))).do(
                    $.throw(
                        $.new(
                            use("RequestValidationError"),
                            $.literal(400),
                            $("result").attr("target"),
                            $.binary($("result").attr("error"), "??", $.array()),
                        ),
                        false,
                    ),
                ),
            ),
};
