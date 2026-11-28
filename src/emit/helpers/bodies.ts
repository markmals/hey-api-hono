import { $ } from "@hey-api/openapi-ts";

import type { HelperBuilder, HelperContext } from "../runtime.ts";

import { call, readonlyArray } from "../dsl.ts";

export type BodyHelper = "mediaTypeOf" | "requestBody";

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

/** The checks a JSON request body passes before its schema sees it. */
export const BODY_HELPERS: Readonly<Record<BodyHelper, HelperBuilder>> = {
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
                                $.binary($("contentType"), "??", $.literal("")),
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
                "Checks a JSON request body before `validate` sees it. An empty body is absent: a 400",
                "when the body is required, and `undefined` otherwise, whatever its `Content-Type` says.",
                "A media type the operation does not accept is a 415. Hono's JSON validator alone would",
                "validate `{}` in each of those cases.",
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
                            $.const("text").assign(
                                $.ternary(request().attr("raw").attr("body").eq($.literal(null)))
                                    .do($.literal(""))
                                    .otherwise($.await(call(request(), "text"))),
                            ),
                            $.if($("text").eq($.literal(""))).do(
                                $.if("required").do(
                                    rejectBody(context, 400, $.literal("Request body is required")),
                                ),
                                $.return($("next").call()),
                            ),
                            $.const("contentType").assign(
                                call(request(), "header", $.literal("Content-Type")),
                            ),
                            $.if($("contentType").eq("undefined")).do(
                                rejectBody(context, 415, $.literal("Content-Type is required")),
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
