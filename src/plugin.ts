import type { IR, TsDsl } from "@hey-api/openapi-ts";

import type { HonoPlugin } from "./types.ts";

import { emitHandlerTypes, operationNames } from "./emit/handlers.ts";
import { RequestEmitter } from "./emit/requests.ts";
import { ResponseEmitter } from "./emit/responses.ts";
import { emitRoutes, type RouteCode } from "./emit/routes.ts";
import { Runtime } from "./emit/runtime.ts";
import { routeOperation } from "./model/operation.ts";
import { comparePaths, pathShape } from "./model/paths.ts";
import { openApiVersion, readSourceOperation } from "./model/spec.ts";
import { GeneratedSymbols } from "./symbols.ts";

/** The order Hono must try routes in: concrete paths before templated ones, then by method. */
function registrationOrder(a: RouteCode, b: RouteCode): number {
    return (
        comparePaths(a.operation.path, b.operation.path) ||
        a.operation.method.localeCompare(b.operation.method)
    );
}

/** Operations no request can tell apart, such as `GET /a/{x}` and `GET /a/{y}`. */
function collisions(routes: ReadonlyArray<RouteCode>): ReadonlyArray<string> {
    const seen = new Map<string, string>();
    const problems: Array<string> = [];
    for (const { operation } of routes) {
        const key = `${operation.method.toUpperCase()} ${pathShape(operation.path)}`;
        const previous = seen.get(key);
        if (previous === undefined) {
            seen.set(key, operation.path);
        } else {
            problems.push(
                `${operation.method.toUpperCase()} ${operation.path}: matches the same requests as ${previous}`,
            );
        }
    }
    return problems;
}

function failure(problems: ReadonlyArray<string>): Error {
    return new Error(
        [
            `The hono plugin cannot serve this API description faithfully:`,
            ...problems.map(problem => `  - ${problem}`),
            "Change the document, or leave those operations out with `parser.filters.operations.exclude`",
            "and register their routes by hand.",
        ].join("\n"),
    );
}

export const handler: HonoPlugin["Handler"] = ({ plugin }) => {
    const { spec } = plugin.context;
    if (openApiVersion(spec) === undefined) {
        throw new Error(
            "The hono plugin reads OpenAPI 3.0 and 3.1 documents; convert this Swagger 2.0 document first.",
        );
    }

    const runtime = new Runtime(plugin);
    const symbols = new GeneratedSymbols(plugin);
    const requests = new RequestEmitter(plugin, runtime, symbols);
    const responses = new ResponseEmitter(plugin, runtime, symbols);
    const resolveIrRef = (ref: string) => plugin.context.resolveIrRef<IR.SchemaObject>(ref);
    const resolveRef = <T>(ref: string) => plugin.context.resolveRef<T>(ref);

    const problems: Array<string> = [];
    const declarations: Array<TsDsl> = [];
    const routes: Array<RouteCode> = [];
    plugin.forEach(
        "operation",
        ({ operation }) => {
            const report = (problem: string) =>
                problems.push(`${operation.method.toUpperCase()} ${operation.path}: ${problem}`);
            const source = readSourceOperation(spec, operation.path, operation.method, resolveRef);
            const route = routeOperation(operation, source, resolveIrRef, report);
            const names = operationNames(operation.id);
            const request = requests.emit(route, names.name, report);
            const response = responses.emit(route, report);
            const types = emitHandlerTypes(
                plugin,
                runtime,
                route,
                names,
                request.input,
                response.result,
            );
            declarations.push(...request.declarations, ...types.declarations);
            routes.push({
                operation: route,
                types,
                middleware: request.middleware,
                ...(response.respond && { respond: response.respond }),
            });
        },
        { order: "declarations" },
    );
    problems.push(...collisions(routes));
    if (problems.length > 0) throw failure(problems);

    // Every helper is known only once the routes are built, and helpers come first in the file.
    const routeNodes = emitRoutes(plugin, runtime, [...routes].sort(registrationOrder));
    runtime.emit();
    for (const node of [...declarations, ...routeNodes]) plugin.node(node);
};
