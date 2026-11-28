import { $, toCase, type TsDsl, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { RouteOperation } from "../model/operation.ts";
import type { GeneratedSymbol } from "../symbols.ts";
import type { HonoPlugin } from "../types.ts";
import type { Runtime } from "./runtime.ts";

type TypeParameter = ReturnType<typeof $.type.param>;

/** Makes `E` the environment type parameter of the generated API: `E extends Env = BlankEnv`. */
export function envParameter(runtime: Runtime): (parameter: TypeParameter) => void {
    return parameter => {
        parameter
            .extends(runtime.external("hono", "Env", "type"))
            .default(runtime.external("hono/types", "BlankEnv", "type"));
    };
}

export interface OperationNames {
    readonly name: string;
    readonly input: string;
    readonly result: string;
    readonly handler: string;
}

export function operationNames(id: string): OperationNames {
    const pascal = toCase(id, "PascalCase");
    return {
        name: toCase(id, "camelCase"),
        input: `${pascal}Input`,
        result: `${pascal}Result`,
        handler: `${pascal}Handler`,
    };
}

/** The types of one operation's handler, and the declarations that define them. */
export interface HandlerTypes {
    readonly declarations: ReadonlyArray<TsDsl>;
    readonly handler: GeneratedSymbol;
    /** The validated request, when the operation validates anything. */
    readonly input?: GeneratedSymbol;
    readonly result: GeneratedSymbol;
}

/**
 * Declares the per-operation types: `XInput`, `XResult`, and the handler type
 * `(c: Context<E, Path, XInput>) => XResult | Promise<XResult>`. The context is Hono's own, so
 * `c.req.valid()`, `c.env` and `c.var` keep their usual types.
 */
export function emitHandlerTypes(
    plugin: HonoPlugin["Instance"],
    runtime: Runtime,
    operation: RouteOperation,
    names: OperationNames,
    input: TypeTsDsl | undefined,
    result: TypeTsDsl,
): HandlerTypes {
    const declarations: Array<TsDsl> = [];
    const inputSymbol = input === undefined ? undefined : plugin.symbol(names.input);
    if (inputSymbol !== undefined && input !== undefined) {
        declarations.push(
            $.type
                .alias(inputSymbol)
                .export()
                .doc([
                    `The request of \`${operation.id}\`: \`in\` is what a client sends, and \`out\` what`,
                    "`c.req.valid()` returns once it is validated.",
                ])
                .type(input),
        );
    }
    const resultSymbol = plugin.symbol(names.result);
    declarations.push(
        $.type
            .alias(resultSymbol)
            .export()
            .doc(`The documented responses of \`${operation.id}\`.`)
            .type(result),
    );

    const handler = plugin.symbol(names.handler);
    const context = $.type(runtime.external("hono", "Context", "type")).generics(
        "E",
        $.type.literal(operation.honoPath),
        inputSymbol ?? runtime.external("hono/types", "BlankInput", "type"),
    );
    declarations.push(
        $.type
            .alias(handler)
            .export()
            .doc(`Handles \`${operation.method.toUpperCase()} ${operation.path}\`.`)
            .generic("E", envParameter(runtime))
            .type(
                $.type
                    .func()
                    .param("c", p => p.type(context))
                    .returns($.type.or(resultSymbol, $.type("Promise").generic(resultSymbol))),
            ),
    );
    return {
        declarations,
        handler,
        result: resultSymbol,
        ...(inputSymbol && { input: inputSymbol }),
    };
}
