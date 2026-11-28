import { $, type TsDsl, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { GeneratedSymbol } from "../symbols.ts";

/** A declaration and the symbol it declares. */
export interface Declared {
    readonly symbol: GeneratedSymbol;
    readonly node: TsDsl;
}

/** Anything the DSL accepts where a type goes: a name, a type node or a generated symbol. */
export type TypeInput = string | TypeTsDsl | GeneratedSymbol;

/** Anything the DSL accepts where an expression goes. */
export type ExpressionInput = Parameters<typeof $.call>[0];

/** An expression node, or a generated symbol, which the DSL treats as a reference to it. */
export type Expression = Exclude<ExpressionInput, string>;

export function readonlyArray(item: TypeInput): TypeTsDsl {
    return $.type("ReadonlyArray").generic(item);
}

/**
 * An object type whose properties are all `readonly`. A name ending in `?` declares an optional
 * property: `{ "path?": "string" }` emits `{ readonly path?: string }`.
 */
export function readonlyObject(properties: Readonly<Record<string, TypeInput>>): TypeTsDsl {
    const type = $.type.object();
    for (const [key, value] of Object.entries(properties)) {
        const optional = key.endsWith("?");
        type.prop(optional ? key.slice(0, -1) : key, p =>
            p.readonly().optional(optional).type(value),
        );
    }
    return type;
}

/** An arrow function: `(a, b) => { ...body }`. */
export function arrow(
    parameters: ReadonlyArray<string>,
    ...body: Array<Parameters<typeof $.block>[number]>
): ReturnType<typeof $.func> {
    const func = $.func();
    for (const parameter of parameters) func.param(parameter);
    return func.do(...body);
}

/** `target.method(...args)`. */
export function call(
    target: ExpressionInput,
    method: string,
    ...args: ReadonlyArray<ExpressionInput>
): ReturnType<typeof $.call> {
    return $(target)
        .attr(method)
        .call(...args);
}
