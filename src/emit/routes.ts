import { $, type TsDsl, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { RouteOperation } from "../model/operation.ts";
import type { HonoPlugin } from "../types.ts";
import type { Declared, Expression } from "./dsl.ts";
import type { Runtime } from "./runtime.ts";

import { envParameter, type HandlerTypes } from "./handlers.ts";
import { emitOperations } from "./operations.ts";

/** Everything `createRoutes()` needs to register one operation. */
export interface RouteCode {
    readonly operation: RouteOperation;
    readonly types: HandlerTypes;
    /** Request validators, in the order they run. */
    readonly middleware: ReadonlyArray<Expression>;
    /** The options of `respond()`, which then wraps the handler. */
    readonly respond?: Expression;
}

/**
 * Builds `RouteHandlers`, the operation metadata, `Routes` and `createRoutes()`, in file order.
 * `routes` is in registration order: Hono tries routes in the order they are registered.
 */
export function emitRoutes(
    plugin: HonoPlugin["Instance"],
    runtime: Runtime,
    routes: ReadonlyArray<RouteCode>,
): ReadonlyArray<TsDsl> {
    const routeHandlers = routeHandlersType(plugin, runtime, routes);
    const metadata = emitOperations(
        plugin,
        runtime,
        routes.map(route => route.operation),
    );
    const schema = routeSchema(plugin, runtime, routes);

    const hono = runtime.external("hono", "Hono");
    const every = runtime.external("hono/combine", "every");
    // HEAD and TRACE operations are reported as unsupported, so every method left has a shorthand.
    const registrations = routes.map(({ operation, middleware, respond }) => {
        const handler = $("handlers").attr(operation.id);
        return $("app")
            .attr(operation.method)
            .call(
                $.literal(operation.honoPath),
                $(every).call(
                    $.spread(
                        $("middleware").call($(metadata.operations.symbol).attr(operation.id)),
                    ),
                ),
                ...middleware,
                respond ? $(runtime.use("respond")).call(handler, respond) : handler,
            );
    });

    const createRoutes = $.func(plugin.symbol("createRoutes"))
        .export()
        .doc([
            "Builds a Hono app that serves every operation of the API description with `handlers`.",
            "Mount it with `app.route(basePath, createRoutes(handlers))`. Its type carries `Routes`,",
            "so a Hono RPC client (`hc`) of an app that mounts it with a chained `route()` is typed.",
        ])
        .generic("E", envParameter(runtime))
        .param("handlers", p => p.type($.type(routeHandlers.symbol).generic("E")))
        .param("options", p =>
            p.type($.type(metadata.routeOptions.symbol).generic("E")).assign($.object()),
        )
        .returns($.type(hono).generics("E", schema.symbol))
        .do(
            $.const("app").assign($.new(hono).generics("E", schema.symbol)),
            // A named function expression, not an arrow: no printer has to parenthesize it after `??`.
            $.const("middleware").assign(
                $.binary(
                    $("options").attr("middleware"),
                    "??",
                    $.func("noMiddleware").expr().do($.return($.array())),
                ),
            ),
            ...registrations,
            $.return("app"),
        );

    return [
        routeHandlers.node,
        metadata.operations.node,
        ...metadata.nodes,
        metadata.routeOptions.node,
        schema.node,
        createRoutes,
    ];
}

function routeHandlersType(
    plugin: HonoPlugin["Instance"],
    runtime: Runtime,
    routes: ReadonlyArray<RouteCode>,
): Declared {
    const symbol = plugin.symbol("RouteHandlers");
    const handlers = $.type.object();
    for (const route of [...routes].sort((a, b) => a.operation.id.localeCompare(b.operation.id))) {
        handlers.prop(route.operation.id, p => p.type($.type(route.types.handler).generic("E")));
    }
    const node = $.type
        .alias(symbol)
        .export()
        .doc("One handler per operation of the API description, keyed by operation id.")
        .generic("E", envParameter(runtime))
        .type(handlers);
    return { symbol, node };
}

/**
 * `Routes`: the schema Hono would infer for these routes, built with Hono's own `ToSchema` from
 * each operation's `in` types and documented responses.
 */
function routeSchema(
    plugin: HonoPlugin["Instance"],
    runtime: Runtime,
    routes: ReadonlyArray<RouteCode>,
): Declared {
    const toSchema = runtime.external("hono/types", "ToSchema", "type");
    const endpoints: Array<TypeTsDsl> = routes.map(({ operation, types }) =>
        $.type(toSchema).generics(
            $.type.literal(operation.method),
            $.type.literal(operation.honoPath),
            types.input ?? runtime.external("hono/types", "BlankInput", "type"),
            $.type(runtime.use("DocumentedResponse")).generic(types.result),
        ),
    );
    const symbol = plugin.symbol("Routes");
    const node = $.type
        .alias(symbol)
        .export()
        .doc([
            "The routes `createRoutes()` registers, as Hono's route schema: what a Hono RPC client",
            "sends to each, and the documented responses it can receive.",
        ])
        .type(
            endpoints.length === 0
                ? $.type(runtime.external("hono/types", "BlankSchema", "type"))
                : $.type.and(...endpoints),
        );
    return { symbol, node };
}
