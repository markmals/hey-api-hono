import type { IR } from "@hey-api/openapi-ts";

import type { ResolveIrRef } from "./schema.ts";
import type { SecurityRequirement, SourceOperation } from "./spec.ts";

import { routeParameter, type RouteParameter } from "./parameters.ts";
import { toHonoPath } from "./paths.ts";
import { isJsonMediaType, routeResponses, type RouteResponse } from "./responses.ts";

export type HttpMethod = IR.OperationObject["method"];

export interface RouteBody {
    /** Every media type the body accepts; all are JSON. */
    readonly mediaTypes: ReadonlyArray<string>;
    readonly required: boolean;
}

/**
 * One OpenAPI operation as the emitters see it: everything needed to register its Hono route,
 * validate its request and type its handler, independent of how the code is written.
 */
export interface RouteOperation {
    /** Hey API's operation id: the handler's key in `RouteHandlers`. */
    readonly id: string;
    readonly method: HttpMethod;
    /** The OpenAPI path template, such as `/recipes/{id}`. */
    readonly path: string;
    /** The Hono route path, such as `/recipes/:id`. */
    readonly honoPath: string;
    readonly parameters: ReadonlyArray<RouteParameter>;
    readonly body?: RouteBody;
    readonly responses: ReadonlyArray<RouteResponse>;
    readonly security: ReadonlyArray<SecurityRequirement>;
}

function routeBody(
    body: IR.BodyObject,
    source: SourceOperation,
    report: (problem: string) => void,
): RouteBody | undefined {
    const mediaTypes =
        source.requestMediaTypes.length > 0 ? source.requestMediaTypes : [body.mediaType];
    const unsupported = mediaTypes.filter(mediaType => !isJsonMediaType(mediaType));
    if (unsupported.length > 0) {
        report(
            `request body: media type ${unsupported.join(", ")} is not supported; only JSON bodies are`,
        );
        return undefined;
    }
    if (!source.requestSchemasAgree) {
        report(`request body: the media types ${mediaTypes.join(", ")} have different schemas`);
        return undefined;
    }
    return {
        mediaTypes: mediaTypes.map(mediaType => mediaType.toLowerCase()),
        required: body.required === true,
    };
}

/**
 * Builds the route model of one operation. Every reason the operation cannot be served
 * faithfully goes to `report`; the result is only meaningful when nothing was reported.
 */
export function routeOperation(
    operation: IR.OperationObject,
    source: SourceOperation,
    resolveIrRef: ResolveIrRef,
    report: (problem: string) => void,
): RouteOperation {
    if (operation.method === "head") {
        report(
            "Hono answers HEAD requests with the GET route of the same path, so a HEAD operation cannot have its own handler",
        );
    }
    if (operation.method === "trace") {
        report(
            "the Fetch standard forbids TRACE requests, so Node.js and Cloudflare Workers never deliver one to Hono",
        );
    }
    for (const parameter of source.contentParameters) {
        report(`${parameter}: parameters described by "content" are not supported`);
    }

    const parameters: Array<RouteParameter> = [];
    const groups = operation.parameters ?? {};
    for (const group of [groups.path, groups.query, groups.header, groups.cookie]) {
        for (const parameter of Object.values(group ?? {})) {
            const route = routeParameter(parameter, resolveIrRef, report);
            if (route) parameters.push(route);
        }
    }

    const body = operation.body && routeBody(operation.body, source, report);
    return {
        id: operation.id,
        method: operation.method,
        path: operation.path,
        honoPath: toHonoPath(operation.path, report) ?? operation.path,
        parameters,
        ...(body && { body }),
        responses: routeResponses(operation.responses ?? {}, source.responses, report),
        security: source.security,
    };
}
