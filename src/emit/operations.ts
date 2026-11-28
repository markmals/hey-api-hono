import { $, type TsDsl } from "@hey-api/openapi-ts";

import type { RouteOperation } from "../model/operation.ts";
import type { HonoPlugin } from "../types.ts";
import type { Declared } from "./dsl.ts";
import type { Runtime } from "./runtime.ts";

import { envParameter } from "./handlers.ts";

/** The operation metadata declarations; `nodes` holds the ones `createRoutes()` does not name. */
export interface OperationDeclarations {
    readonly operations: Declared;
    readonly routeOptions: Declared;
    readonly nodes: ReadonlyArray<TsDsl>;
}

/**
 * Builds `operations` (each operation's id, method, path and security), `Operation`, and
 * `RouteOptions`, through which an application adds middleware per operation.
 */
export function emitOperations(
    plugin: HonoPlugin["Instance"],
    runtime: Runtime,
    routes: ReadonlyArray<RouteOperation>,
): OperationDeclarations {
    const operations = plugin.symbol("operations");
    const metadata: Record<string, unknown> = {};
    for (const operation of routes) {
        metadata[operation.id] = {
            id: operation.id,
            method: operation.method.toUpperCase(),
            path: operation.path,
            security: operation.security,
        };
    }
    const operationsNode = $.const(operations)
        .export()
        .doc([
            "Each operation's id, method, path and security requirements, as the API description",
            "states them. The generated routes never authenticate: enforce `security` in middleware.",
        ])
        .assign($.as($.fromValue(metadata), "const"));

    const operation = plugin.symbol("Operation");
    const operationNode = $.type
        .alias(operation)
        .export()
        .doc("One entry of `operations`.")
        .type($.type.query(operations).idx($.type.query(operations).keyof()));

    const routeOptions = plugin.symbol("RouteOptions");
    const middlewareHandler = runtime.external("hono", "MiddlewareHandler", "type");
    const routeOptionsNode = $.type
        .alias(routeOptions)
        .export()
        .doc("Options for `createRoutes()`.")
        .generic("E", envParameter(runtime))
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
        );
    return {
        operations: { symbol: operations, node: operationsNode },
        routeOptions: { symbol: routeOptions, node: routeOptionsNode },
        nodes: [operationNode],
    };
}
