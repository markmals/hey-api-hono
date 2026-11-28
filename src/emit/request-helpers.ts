import { $ } from "@hey-api/openapi-ts";

import type { HelperBuilder, HelperContext } from "./runtime.ts";

import { arrow, call, readonlyArray, readonlyObject } from "./dsl.ts";

export type RequestHelper =
    | "Issue"
    | "StandardSchema"
    | "Validated"
    | "RawParameters"
    | "RequestValidationError"
    | "problemResponse"
    | "pathKey"
    | "rejectInvalid"
    | "decoded"
    | "NUMBER"
    | "asNumber"
    | "asBoolean"
    | "asList"
    | "splitList"
    | "mapList"
    | "deepObject"
    | "mediaTypeOf"
    | "requestBody";

/** `string | ReadonlyArray<string> | undefined`: one raw parameter as the validator receives it. */
const rawValue = () => $.type.or("string", readonlyArray("string"), "undefined");

/** `throw new RequestValidationError(status, 'json', [{ message }])`. */
function rejectBody(
    { use }: HelperContext,
    status: 400 | 415,
    message: ReturnType<typeof $.literal> | ReturnType<typeof $.template>,
) {
    return $.throw(
        $.new(
            use("RequestValidationError"),
            $.literal(status),
            $.literal("json"),
            $.array($.object().prop("message", message)),
        ),
        false,
    );
}

export const REQUEST_HELPERS: Readonly<Record<RequestHelper, HelperBuilder>> = {
    Issue: ({ self }) =>
        $.type
            .alias(self)
            .doc("A Standard Schema issue: what failed validation, and where.")
            .type(
                readonlyObject({
                    message: "string",
                    "path?": $.type.or(
                        readonlyArray(
                            $.type.or("PropertyKey", readonlyObject({ key: "PropertyKey" })),
                        ),
                        "undefined",
                    ),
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
                        "types?": $.type.or(readonlyObject({ output: "unknown" }), "undefined"),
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

    RawParameters: ({ self }) =>
        $.type
            .alias(self)
            .doc(
                "Path, query or header values as `@hono/standard-validator` passes them to a schema.",
            )
            .type($.type("Readonly").generic($.type("Record").generics("string", rawValue()))),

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
            .field("issues", f => f.readonly().type(readonlyArray(use("Issue"))))
            .init(i =>
                i
                    .param("status", p =>
                        p.type($.type.or($.type.literal(400), $.type.literal(415))),
                    )
                    .param("target", p => p.type("string"))
                    .param("issues", p => p.type(readonlyArray(use("Issue"))))
                    .do(
                        $("super").call(
                            "status",
                            $.object()
                                .prop("message", $.template("Invalid request ").add($("target")))
                                .prop(
                                    "res",
                                    $(use("problemResponse")).call("status", "target", "issues"),
                                ),
                        ),
                        $("this").attr("name").assign($.literal("RequestValidationError")),
                        $("this").attr("target").assign("target"),
                        $("this").attr("issues").assign("issues"),
                    ),
            ),

    problemResponse: ({ self, use }) =>
        $.func(self)
            .param("status", p => p.type($.type.or($.type.literal(400), $.type.literal(415))))
            .param("target", p => p.type("string"))
            .param("issues", p => p.type(readonlyArray(use("Issue"))))
            .returns("Response")
            .do(
                $.const("body").assign(
                    $.object()
                        .prop(
                            "title",
                            $.ternary($("status").eq($.literal(415)))
                                .do($.literal("Unsupported Media Type"))
                                .otherwise($.literal("Bad Request")),
                        )
                        .prop("status", "status")
                        .prop("target", "target")
                        .prop(
                            "issues",
                            call(
                                "issues",
                                "map",
                                arrow(
                                    ["issue"],
                                    $.return(
                                        $.object()
                                            .prop("message", $("issue").attr("message"))
                                            .prop(
                                                "path",
                                                call(
                                                    $.binary(
                                                        $("issue").attr("path"),
                                                        "??",
                                                        $.array(),
                                                    ),
                                                    "map",
                                                    use("pathKey"),
                                                ),
                                            ),
                                    ),
                                ),
                            ),
                        ),
                ),
                $.return(
                    $.new(
                        "Response",
                        call("JSON", "stringify", "body"),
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

    pathKey: ({ self }) =>
        $.func(self)
            .param("segment", p =>
                p.type($.type.or("PropertyKey", readonlyObject({ key: "PropertyKey" }))),
            )
            .returns("PropertyKey")
            .do(
                $.return(
                    $.ternary($.typeofExpr("segment").eq($.literal("object")))
                        .do($("segment").attr("key"))
                        .otherwise("segment"),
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
                            $("result").attr("error").coalesce($.array()),
                        ),
                        false,
                    ),
                ),
            ),

    decoded: ({ self, use }) =>
        $.func(self)
            .doc(
                "Wraps `schema` so it validates the decoded form of raw path, query or header strings.",
            )
            .generic("S", g => g.extends(use("StandardSchema")))
            .param("schema", p => p.type("S"))
            .param("decode", p =>
                p.type(
                    $.type
                        .func()
                        .param("raw", q => q.type(use("RawParameters")))
                        .returns("unknown"),
                ),
            )
            .returns(readonlyObject({ "~standard": $.type("S").idx($.type.literal("~standard")) }))
            .do(
                $.const("standard").assign($("schema").attr("~standard")),
                $.return(
                    $.object().prop(
                        "~standard",
                        $.object()
                            .spread("standard")
                            .prop(
                                "validate",
                                $.func()
                                    .param("value", p => p.type("unknown"))
                                    .do(
                                        $.return(
                                            call(
                                                "standard",
                                                "validate",
                                                $("decode").call(
                                                    $("value").as(use("RawParameters")),
                                                ),
                                            ),
                                        ),
                                    ),
                            ),
                    ),
                ),
            ),

    NUMBER: ({ self }) =>
        $.const(self)
            .doc(
                "A JSON-style number literal; `Number()` alone would also accept hex, binary and whitespace.",
            )
            .assign($.regexp("^-?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?$")),

    asNumber: ({ self, use }) =>
        $.func(self)
            .doc(
                "A number for a numeric string. Anything else is returned unchanged for the schema to reject.",
            )
            .param("value", p => p.type("unknown"))
            .returns("unknown")
            .do(
                $.return(
                    $.ternary(
                        $.binary(
                            $.typeofExpr("value").eq($.literal("string")),
                            "&&",
                            call(use("NUMBER"), "test", "value"),
                        ),
                    )
                        .do($("Number").call("value"))
                        .otherwise("value"),
                ),
            ),

    asBoolean: ({ self }) =>
        $.func(self)
            .doc(
                "`true` or `false` for those strings. Anything else is returned unchanged for the schema to reject.",
            )
            .param("value", p => p.type("unknown"))
            .returns("unknown")
            .do(
                $.if($("value").eq($.literal("true"))).do($.return($.literal(true))),
                $.return(
                    $.ternary($("value").eq($.literal("false")))
                        .do($.literal(false))
                        .otherwise("value"),
                ),
            ),

    asList: ({ self }) =>
        $.func(self)
            .doc("Every value of a repeated query key, as a list.")
            .param("value", p => p.type(rawValue()))
            .returns($.type.or(readonlyArray("string"), "undefined"))
            .do(
                $.return(
                    $.ternary($.typeofExpr("value").eq($.literal("string")))
                        .do($.array($("value")))
                        .otherwise("value"),
                ),
            ),

    splitList: ({ self }) =>
        $.func(self)
            .doc(
                "The items of one delimited value. A repeated key stays a list of strings for the schema to reject.",
            )
            .param("value", p => p.type(rawValue()))
            .param("separator", p => p.type($.type.or("string", "RegExp")))
            .returns($.type.or(readonlyArray("string"), "undefined"))
            .do(
                $.return(
                    $.ternary($.typeofExpr("value").eq($.literal("string")))
                        .do(call("value", "split", "separator"))
                        .otherwise("value"),
                ),
            ),

    mapList: ({ self }) =>
        $.func(self)
            .doc("Decodes every item of a list.")
            .param("value", p => p.type($.type.or(readonlyArray("string"), "undefined")))
            .param("decode", p =>
                p.type(
                    $.type
                        .func()
                        .param("item", q => q.type("string"))
                        .returns("unknown"),
                ),
            )
            .returns("unknown")
            .do(
                $.return(
                    $.ternary($("value").eq("undefined"))
                        .do("undefined")
                        .otherwise(call("value", "map", "decode")),
                ),
            ),

    deepObject: ({ self, use }) =>
        $.func(self)
            .doc([
                "The `name[property]` query keys of a deepObject parameter, decoded by `decoders`, as an",
                "object without a prototype. A `__proto__` property is ignored.",
            ])
            .param("raw", p => p.type(use("RawParameters")))
            .param("name", p => p.type("string"))
            .param("decoders", p =>
                p.type(
                    $.type("Readonly").generic(
                        $.type("Record").generics(
                            "string",
                            $.type
                                .func()
                                .param("value", q => q.type("unknown"))
                                .returns("unknown"),
                        ),
                    ),
                ),
            )
            .returns($.type.or($.type("Record").generics("string", "unknown"), "undefined"))
            .do(
                $.const("result")
                    .type($.type("Record").generics("string", "unknown"))
                    .assign(call("Object", "create", $.literal(null))),
                $.let("found").assign($.literal(false)),
                $.for($.const().array("key", "value"))
                    .of(call("Object", "entries", "raw"))
                    .do(
                        $.const("property").assign(
                            $.ternary(
                                $.binary(
                                    call("key", "startsWith", $.template($("name")).add("[")),
                                    "&&",
                                    call("key", "endsWith", $.literal("]")),
                                ),
                            )
                                .do(
                                    call(
                                        "key",
                                        "slice",
                                        $("name").attr("length").plus($.literal(1)),
                                        $.literal(-1),
                                    ),
                                )
                                .otherwise("undefined"),
                        ),
                        $.if(
                            $.binary(
                                $("property").neq("undefined"),
                                "&&",
                                $("property").neq($.literal("__proto__")),
                            ),
                        ).do(
                            $.const("decode").assign($("decoders").attr("property").computed()),
                            $("result")
                                .attr("property")
                                .computed()
                                .assign(
                                    $.ternary("decode")
                                        .do($("decode").call("value"))
                                        .otherwise("value"),
                                ),
                            $("found").assign($.literal(true)),
                        ),
                    ),
                $.return($.ternary("found").do("result").otherwise("undefined")),
            ),

    mediaTypeOf: ({ self }) =>
        $.func(self)
            .doc("The lower-case media type of a `Content-Type` header, without parameters.")
            .param("contentType", p => p.type($.type.or("string", "null", "undefined")))
            .returns("string")
            .do(
                $.return(
                    call(
                        call(
                            call(
                                $("contentType").coalesce($.literal("")),
                                "replace",
                                $.regexp(";.*"),
                                $.literal(""),
                            ),
                            "trim",
                        ),
                        "toLowerCase",
                    ),
                ),
            ),

    requestBody: context => {
        const { self, use, external } = context;
        const request = () => $("c").attr("req");
        return $.func(self)
            .doc([
                "Checks a JSON request body before `validate` sees it. A media type the operation does not",
                "accept is a 415. A missing body is a 400 when required and `undefined` otherwise. Hono's",
                "JSON validator alone would validate `{}` for both.",
            ])
            .param("mediaTypes", p => p.type(readonlyArray("string")))
            .param("required", p => p.type("boolean"))
            .param("validate", p => p.type(external("hono", "MiddlewareHandler", "type")))
            .returns(external("hono", "MiddlewareHandler", "type"))
            .do(
                $.return(
                    $.func()
                        .async()
                        .param("c")
                        .param("next")
                        .do(
                            $.const("contentType").assign(
                                call(request(), "header", $.literal("Content-Type")),
                            ),
                            $.if($("contentType").eq("undefined")).do(
                                $.if(
                                    $.binary(
                                        request().attr("raw").attr("body").neq($.literal(null)),
                                        "&&",
                                        $.binary(
                                            $.await(call(request(), "text")),
                                            "!==",
                                            $.literal(""),
                                        ),
                                    ),
                                ).do(
                                    rejectBody(context, 415, $.literal("Content-Type is required")),
                                ),
                                $.if("required").do(
                                    rejectBody(context, 400, $.literal("Request body is required")),
                                ),
                                $.return($("next").call()),
                            ),
                            $.if(
                                $.not(
                                    call(
                                        "mediaTypes",
                                        "includes",
                                        $(use("mediaTypeOf")).call("contentType"),
                                    ),
                                ),
                            ).do(
                                rejectBody(
                                    context,
                                    415,
                                    $.template("Expected ").add(
                                        call("mediaTypes", "join", $.literal(" or ")),
                                    ),
                                ),
                            ),
                            $.try($.await(call(request(), "json"))).catch(
                                rejectBody(context, 400, $.literal("Malformed JSON")),
                            ),
                            $.return($("validate").call("c", "next")),
                        ),
                ),
            );
    },
};
