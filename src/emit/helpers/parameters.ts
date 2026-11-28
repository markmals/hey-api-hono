import { $ } from "@hey-api/openapi-ts";

import type { HelperBuilder } from "../runtime.ts";

import { call, readonlyArray, readonlyObject } from "../dsl.ts";

export type ParameterHelper =
    | "RawParameters"
    | "REPEATED_KEY"
    | "decoded"
    | "NUMBER"
    | "asNumber"
    | "asBoolean"
    | "asList"
    | "splitList"
    | "mapList"
    | "deepObject";

/** `string | ReadonlyArray<string> | undefined`: one raw parameter as the validator receives it. */
const rawValue = () => $.type.or("string", readonlyArray("string"), "undefined");

const record = (value: Parameters<typeof $.type.or>[number]) =>
    $.type("Record").generics("string", value);

/** Decoders that turn the strings in a URL or header into what a parameter's schema validates. */
export const PARAMETER_HELPERS: Readonly<Record<ParameterHelper, HelperBuilder>> = {
    RawParameters: ({ self }) =>
        $.type
            .alias(self)
            .doc(
                "Path, query or header values as `@hono/standard-validator` passes them to a schema.",
            )
            .type($.type("Readonly").generic(record(rawValue()))),

    REPEATED_KEY: ({ self }) =>
        $.const(self)
            .doc("What `splitList()` returns for a delimited list sent as repeated query keys.")
            .assign($("Symbol").call($.literal("repeated key"))),

    decoded: ({ self, use }) => {
        const issue = $.object()
            .prop("message", $.literal("Expected one value, not repeated keys"))
            .prop("path", $.array($("key")));
        return $.func(self)
            .doc([
                "Wraps `schema` so it validates the decoded form of raw path, query or header strings.",
                "The raw values are copied without a prototype first, so a parameter named like an",
                "`Object.prototype` member, such as `constructor`, reads as absent when it is.",
            ])
            .generic("S", g => g.extends(use("StandardSchema")))
            .param("schema", p => p.type("S"))
            .param("decode", p =>
                p.type(
                    $.type
                        .func()
                        .param("raw", q => q.type(use("RawParameters")))
                        .returns(record("unknown")),
                ),
            )
            .returns(readonlyObject({ "~standard": $.type("S").idx($.type.literal("~standard")) }))
            .do(
                $.const("standard").assign($("schema").attr("~standard")),
                $.const("validate").assign(
                    $.func()
                        .param("value", p => p.type("unknown"))
                        .do(
                            $.const("input").assign(
                                $("decode").call(
                                    call(
                                        "Object",
                                        "assign",
                                        call("Object", "create", $.literal(null)),
                                        "value",
                                    ),
                                ),
                            ),
                            $.const("repeated").assign(
                                call(
                                    call("Object", "keys", "input"),
                                    "filter",
                                    $.func()
                                        .param("key")
                                        .do(
                                            $.return(
                                                $("input")
                                                    .attr("key")
                                                    .computed()
                                                    .eq(use("REPEATED_KEY")),
                                            ),
                                        ),
                                ),
                            ),
                            $.return(
                                $.ternary($("repeated").attr("length").gt($.literal(0)))
                                    .do(
                                        $.object().prop(
                                            "issues",
                                            call(
                                                "repeated",
                                                "map",
                                                $.func().param("key").do($.return(issue)),
                                            ),
                                        ),
                                    )
                                    .otherwise(call("standard", "validate", "input")),
                            ),
                        ),
                ),
                $.return(
                    $.object().prop(
                        "~standard",
                        $.object().spread("standard").prop("validate", "validate"),
                    ),
                ),
            );
    },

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

    splitList: ({ self, use }) =>
        $.func(self)
            .doc([
                "The items of one delimited value. Repeated keys are not that serialization, so they",
                "become `REPEATED_KEY`, which `decoded()` reports.",
            ])
            .param("value", p => p.type(rawValue()))
            .param("separator", p => p.type($.type.or("string", "RegExp")))
            .returns(
                $.type.or(readonlyArray("string"), $.type.query(use("REPEATED_KEY")), "undefined"),
            )
            .do(
                $.if($.typeofExpr("value").eq($.literal("string"))).do(
                    $.return(call("value", "split", "separator")),
                ),
                $.return(
                    $.ternary($("value").eq("undefined"))
                        .do("undefined")
                        .otherwise($(use("REPEATED_KEY"))),
                ),
            ),

    mapList: ({ self }) =>
        $.func(self)
            .doc("Decodes every item of a list, and passes anything else through.")
            .param("value", p => p.type("unknown"))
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
                    $.ternary(call("Array", "isArray", "value"))
                        .do(call("value", "map", "decode"))
                        .otherwise("value"),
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
                        record(
                            $.type
                                .func()
                                .param("value", q => q.type("unknown"))
                                .returns("unknown"),
                        ),
                    ),
                ),
            )
            .returns($.type.or(record("unknown"), "undefined"))
            .do(
                $.const("result")
                    .type(record("unknown"))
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
                            $.const("decode").assign(
                                $.ternary(call("Object", "hasOwn", "decoders", "property"))
                                    .do($("decoders").attr("property").computed())
                                    .otherwise("undefined"),
                            ),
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
};
