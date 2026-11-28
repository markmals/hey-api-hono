import type { IR } from "@hey-api/openapi-ts";

import { shapeOf, type ResolveIrRef, type Scalar, type SchemaShape } from "./schema.ts";

/** The `@hono/standard-validator` target that reads a parameter location. */
export type ParameterTarget = "header" | "param" | "query";

/**
 * How a parameter's serialized form becomes the value its schema validates.
 *
 * - `scalar`: one string, converted to a number or boolean where the schema says so.
 * - `list`: an array. `separator` splits one value; without one, every repetition of the query
 *   key is an item (`form` style with `explode`).
 * - `deepObject`: an object read from `name[property]` query keys.
 */
export type Decoding =
    | { readonly kind: "scalar"; readonly scalar: Scalar }
    | { readonly kind: "list"; readonly items: Scalar; readonly separator?: "," | " " | "|" }
    | { readonly kind: "deepObject"; readonly properties: ReadonlyMap<string, Scalar> };

export interface RouteParameter {
    readonly name: string;
    readonly target: ParameterTarget;
    /** Path parameters are always required; others when the document says so. */
    readonly required: boolean;
    readonly decoding: Decoding;
}

const TARGETS: Readonly<Record<IR.ParameterObject["location"], ParameterTarget | undefined>> = {
    cookie: undefined,
    header: "header",
    path: "param",
    query: "query",
};

const SUPPORTED_STYLES: Readonly<
    Record<ParameterTarget, ReadonlyArray<IR.ParameterObject["style"]>>
> = {
    header: ["simple"],
    param: ["simple"],
    query: ["form", "spaceDelimited", "pipeDelimited", "deepObject"],
};

/** The character that separates list items within one value; `undefined` means repeated keys. */
function listSeparator(
    style: IR.ParameterObject["style"],
    explode: boolean,
): "," | " " | "|" | undefined {
    if (style === "simple") return ",";
    if (explode) return undefined;
    if (style === "spaceDelimited") return " ";
    return style === "pipeDelimited" ? "|" : ",";
}

/**
 * Decides how to decode one parameter, or reports why its serialization is not supported. The
 * supported combinations are the ones whose values `@hono/standard-validator` can receive
 * without loss: `simple` path and header parameters, `form`, `spaceDelimited` and
 * `pipeDelimited` query parameters, and `deepObject` query objects with scalar properties.
 */
export function routeParameter(
    parameter: IR.ParameterObject,
    resolveIrRef: ResolveIrRef,
    report: (problem: string) => void,
): RouteParameter | undefined {
    const where = `${parameter.location} parameter "${parameter.name}"`;
    const target = TARGETS[parameter.location];
    if (target === undefined) {
        report(`${where}: cookie parameters are not supported`);
        return undefined;
    }
    if (!SUPPORTED_STYLES[target].includes(parameter.style)) {
        report(`${where}: style "${parameter.style}" is not supported`);
        return undefined;
    }
    const decoding = decodingOf(parameter, shapeOf(parameter.schema, resolveIrRef), problem =>
        report(`${where}: ${problem}`),
    );
    if (decoding === undefined) return undefined;
    const required = target === "param" || parameter.required === true;
    return { name: parameter.name, target, required, decoding };
}

function decodingOf(
    parameter: IR.ParameterObject,
    shape: SchemaShape,
    report: (problem: string) => void,
): Decoding | undefined {
    const { style } = parameter;
    switch (shape.kind) {
        case "scalar":
            if (style === "deepObject") break;
            return shape;
        case "array": {
            if (shape.items === undefined) {
                report("arrays of arrays or objects are not supported");
                return undefined;
            }
            if (style === "deepObject") break;
            const separator = listSeparator(style, parameter.explode);
            return separator
                ? { kind: "list", items: shape.items, separator }
                : { kind: "list", items: shape.items };
        }
        case "object": {
            if (style !== "deepObject") {
                report('object values are only supported with style "deepObject"');
                return undefined;
            }
            const properties = new Map<string, Scalar>();
            for (const [name, scalar] of shape.properties) {
                if (scalar === undefined) {
                    report(`property "${name}" must be a string, number or boolean`);
                    return undefined;
                }
                properties.set(name, scalar);
            }
            return { kind: "deepObject", properties };
        }
        case "structured":
            report(`this schema cannot be decoded from a ${parameter.location} string`);
            return undefined;
    }
    report(`style "${style}" does not apply to this schema`);
    return undefined;
}
