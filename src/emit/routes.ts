import { $, toCase, type TsDsl, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { RouteOperation } from "../model/operation.ts";
import type { GeneratedSymbol } from "../symbols.ts";
import type { HonoPlugin } from "../types.ts";
import type { Expression } from "./dsl.ts";
import type { Runtime } from "./runtime.ts";

/** Everything `createRoutes()` needs to register one operation. */
export interface RouteCode {
    readonly operation: RouteOperation;
    readonly handler: GeneratedSymbol;
    /** Request validators, in the order they run. */
    readonly middleware: ReadonlyArray<Expression>;
    /** The options of `respond()`, which then wraps the handler. */
    readonly respond?: Expression;
}

/**
 * Declares the per-operation handler type: `(c: Context<E, Path, Input>) => Result | Promise<Result>`.
 * The context is Hono's own, so `c.req.valid()`, `c.env` and `c.var` keep their usual types.
 */
export function emitHandlerType(
    plugin: HonoPlugin["Instance"],
    runtime: Runtime,
    operation: RouteOperation,
    names: { readonly input: string; readonly result: string; readonly handler: string },
    input: TypeTsDsl | undefined,
    result: TypeTsDsl,
): { readonly declarations: ReadonlyArray<TsDsl>; readonly handler: GeneratedSymbol } {
    const declarations: Array<TsDsl> = [];
    let inputType: TypeTsDsl = $.type(runtime.external("hono/types", "BlankInput", "type"));
    if (input !== undefined) {
        const symbol = plugin.symbol(names.input);
        declarations.push(
            $.type
                .alias(symbol)
                .export()
                .doc(`The validated request of \`${operation.id}\`.`)
                .type(input),
        );
        inputType = $.type(symbol);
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
        inputType,
    );
    declarations.push(
        $.type
            .alias(handler)
            .export()
            .doc(`Handles \`${operation.method.toUpperCase()} ${operation.path}\`.`)
            .generic("E", g =>
                g
                    .extends(runtime.external("hono", "Env", "type"))
                    .default(runtime.external("hono/types", "BlankEnv", "type")),
            )
            .type(
                $.type
                    .func()
                    .param("c", p => p.type(context))
                    .returns($.type.or(resultSymbol, $.type("Promise").generic(resultSymbol))),
            ),
    );
    return { declarations, handler };
}

/** Declares `RouteHandlers`, `operations`, `Operation`, `RouteOptions` and `createRoutes()`. */
export function emitRoutes(
    plugin: HonoPlugin["Instance"],
    runtime: Runtime,
    routes: ReadonlyArray<RouteCode>,
): void {
    const env = runtime.external("hono", "Env", "type");
    const blankEnv = runtime.external("hono/types", "BlankEnv", "type");
    const middlewareHandler = runtime.external("hono", "MiddlewareHandler", "type");
    const withEnv = (
        g: Parameters<Parameters<ReturnType<typeof $.type.alias>["generic"]>[1] & object>[0],
    ) => g.extends(env).default(blankEnv);

    const routeHandlers = plugin.symbol("RouteHandlers");
    const handlersType = $.type.object();
    for (const route of [...routes].sort((a, b) => a.operation.id.localeCompare(b.operation.id))) {
        handlersType.prop(route.operation.id, p => p.type($.type(route.handler).generic("E")));
    }
    plugin.node(
        $.type
            .alias(routeHandlers)
            .export()
            .doc("One handler per operation of the API description, keyed by operation id.")
            .generic("E", withEnv)
            .type(handlersType),
    );

    const operations = plugin.symbol("operations");
    const metadata: Record<string, unknown> = {};
    for (const { operation } of routes) {
        metadata[operation.id] = {
            id: operation.id,
            method: operation.method.toUpperCase(),
            path: operation.path,
            security: operation.security,
        };
    }
    plugin.node(
        $.const(operations)
            .export()
            .doc([
                "Each operation's id, method, path and security requirements, as the API description",
                "states them. The generated routes never authenticate: enforce `security` in middleware.",
            ])
            .assign($.as($.fromValue(metadata), "const")),
    );

    const operation = plugin.symbol("Operation");
    plugin.node(
        $.type
            .alias(operation)
            .export()
            .doc("One entry of `operations`.")
            .type($.type.query(operations).idx($.type.query(operations).keyof())),
    );

    const routeOptions = plugin.symbol("RouteOptions");
    plugin.node(
        $.type
            .alias(routeOptions)
            .export()
            .doc("Options for `createRoutes()`.")
            .generic("E", withEnv)
            .type(
                $.type.object().prop("middleware", p =>
                    p
                        .readonly()
                        .optional()
                        .doc([
                            "Returns the middleware to run for an operation before its request is validated,",
                            "such as authentication for the operation's `security` requirements.",
                        ])
                        .type(
                            $.type
                                .func()
                                .param("operation", q => q.type(operation))
                                .returns(
                                    $.type("ReadonlyArray").generic(
                                        $.type(middlewareHandler).generic("E"),
                                    ),
                                ),
                        ),
                ),
            ),
    );

    const hono = runtime.external("hono", "Hono");
    const every = runtime.external("hono/combine", "every");
    // HEAD and TRACE operations are reported as unsupported, so every method left has a shorthand.
    const registrations = routes.map(({ operation, middleware, respond }) => {
        const handler = $("handlers").attr(operation.id);
        return $("app")
            .attr(operation.method)
            .call(
                $.literal(operation.honoPath),
                $(every).call($.spread($("middleware").call($(operations).attr(operation.id)))),
                ...middleware,
                respond ? $(runtime.use("respond")).call(handler, respond) : handler,
            );
    });

    plugin.node(
        $.func(plugin.symbol("createRoutes"))
            .export()
            .doc([
                "Builds a Hono app that serves every operation of the API description with `handlers`.",
                "Mount it with `app.route(basePath, createRoutes(handlers))`.",
            ])
            .generic("E", withEnv)
            .param("handlers", p => p.type($.type(routeHandlers).generic("E")))
            .param("options", p => p.type($.type(routeOptions).generic("E")).assign($.object()))
            .returns($.type(hono).generic("E"))
            .do(
                $.const("app").assign($.new(hono).generic("E")),
                $.const("middleware").assign(
                    $.binary(
                        $("options").attr("middleware"),
                        "??",
                        $.func().do($.return($.array())),
                    ),
                ),
                ...registrations,
                $.return("app"),
            ),
    );
}

export function operationNames(id: string): {
    readonly name: string;
    readonly input: string;
    readonly result: string;
    readonly handler: string;
} {
    const pascal = toCase(id, "PascalCase");
    return {
        name: toCase(id, "camelCase"),
        input: `${pascal}Input`,
        result: `${pascal}Result`,
        handler: `${pascal}Handler`,
    };
}
