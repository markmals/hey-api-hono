import type { IR } from "@hey-api/openapi-ts";

/** Resolves an IR `$ref`, as Hey API's `context.resolveIrRef` does. */
export type ResolveIrRef = (ref: string) => IR.SchemaObject;

/**
 * The JavaScript type a string from a URL or header becomes before validation. Only numbers and
 * booleans are converted; everything else reaches the validator as the string it arrived as.
 */
export type Scalar = "boolean" | "number" | "string";

/** The shape of a parameter schema, as far as decoding its string form needs to know. */
export type SchemaShape =
    | { readonly kind: "scalar"; readonly scalar: Scalar }
    | { readonly kind: "array"; readonly items: Scalar | undefined }
    | { readonly kind: "object"; readonly properties: ReadonlyMap<string, Scalar | undefined> }
    | { readonly kind: "structured" };

/**
 * `"untyped"` covers schemas whose string form is passed through unconverted: no type, `unknown`,
 * and unions of different scalar types. `"structured"` covers everything a single string cannot
 * hold, such as arrays, objects and tuples.
 */
type Primitive = Scalar | "null" | "untyped" | "structured";

function resolve(schema: IR.SchemaObject, resolveIrRef: ResolveIrRef): IR.SchemaObject {
    let current = schema;
    const seen = new Set<string>();
    while (current.$ref !== undefined && !seen.has(current.$ref)) {
        seen.add(current.$ref);
        current = resolveIrRef(current.$ref);
    }
    return current;
}

function primitiveOf(schema: IR.SchemaObject, resolveIrRef: ResolveIrRef): Primitive {
    const resolved = resolve(schema, resolveIrRef);
    switch (resolved.type) {
        case "boolean":
        case "null":
        case "string":
            return resolved.type;
        case "integer":
        case "number":
            return "number";
        case "enum":
            return combine((resolved.items ?? []).map(item => primitiveOf(item, resolveIrRef)));
        case "unknown":
            return "untyped";
        case undefined:
            if (resolved.const !== undefined) return constPrimitive(resolved.const);
            if (resolved.items === undefined) return "untyped";
            return combine(resolved.items.map(item => primitiveOf(item, resolveIrRef)));
        default:
            return "structured";
    }
}

function constPrimitive(value: unknown): Primitive {
    if (value === null) return "null";
    if (typeof value === "boolean") return "boolean";
    if (typeof value === "number") return "number";
    return typeof value === "string" ? "string" : "structured";
}

/** A union decodes to a number or boolean only when every non-null member is one. */
function combine(members: ReadonlyArray<Primitive>): Primitive {
    if (members.includes("structured")) return "structured";
    const kinds = new Set(members.filter(member => member !== "null"));
    if (kinds.size === 0) return members.length > 0 ? "null" : "untyped";
    const [only] = kinds;
    return kinds.size === 1 ? only! : "untyped";
}

function scalarOf(schema: IR.SchemaObject, resolveIrRef: ResolveIrRef): Scalar | undefined {
    const primitive = primitiveOf(schema, resolveIrRef);
    switch (primitive) {
        case "structured":
            return undefined;
        case "null":
        case "untyped":
            return "string";
        default:
            return primitive;
    }
}

/**
 * Classifies a parameter schema by what decoding its serialized form requires. Array items and
 * object properties that are not scalars classify as `undefined`, which the parameter model
 * reports as unsupported.
 */
export function shapeOf(schema: IR.SchemaObject, resolveIrRef: ResolveIrRef): SchemaShape {
    const resolved = resolve(schema, resolveIrRef);
    if (resolved.type === "array") {
        const items = resolved.items ?? [];
        const itemSchema =
            items.length === 1 ? items[0]! : { items, logicalOperator: "or" as const };
        return { kind: "array", items: scalarOf(itemSchema, resolveIrRef) };
    }
    if (resolved.type === "object") {
        const properties = new Map<string, Scalar | undefined>();
        for (const [name, property] of Object.entries(resolved.properties ?? {})) {
            properties.set(name, scalarOf(property, resolveIrRef));
        }
        return { kind: "object", properties };
    }
    const scalar = scalarOf(resolved, resolveIrRef);
    return scalar === undefined ? { kind: "structured" } : { kind: "scalar", scalar };
}
