import type { HonoPlugin } from "./types.ts";

type Instance = HonoPlugin["Instance"];

/** A declaration another Hey API plugin generated; referencing it imports it. */
export type GeneratedSymbol = NonNullable<ReturnType<Instance["querySymbol"]>>;

/** The request parts the validator plugins generate one schema for. */
export type RequestLayer = "body" | "headers" | "path" | "query";

/**
 * Looks up the schemas and types other plugins generated, by the metadata those plugins attach,
 * never by their generated names or files: naming and output options cannot break the lookups.
 */
export class GeneratedSymbols {
    readonly #plugin: Instance;

    constructor(plugin: Instance) {
        this.#plugin = plugin;
    }

    /** The validator plugin's schema for one part of an operation's request. */
    requestSchema(operationId: string, layer: RequestLayer): GeneratedSymbol | undefined {
        return this.#plugin.querySymbol({
            artifact: this.#plugin.config.validator,
            category: "schema",
            resource: "operation",
            resourceId: operationId,
            role: `request-${layer}`,
        });
    }

    /** The validator plugin's schema for the union of an operation's success responses. */
    successSchema(operationId: string): GeneratedSymbol | undefined {
        return this.#plugin.querySymbol({
            artifact: this.#plugin.config.validator,
            category: "schema",
            resource: "operation",
            resourceId: operationId,
            role: "responses",
        });
    }

    /** The validator plugin's schema for a component, such as `#/components/schemas/Recipe`. */
    componentSchema(ref: string): GeneratedSymbol | undefined {
        return this.#plugin.querySymbol({
            artifact: this.#plugin.config.validator,
            category: "schema",
            resource: "definition",
            resourceId: ref,
        });
    }

    /** `@hey-api/typescript`'s type for a component, such as `#/components/schemas/Recipe`. */
    componentType(ref: string): GeneratedSymbol | undefined {
        return this.#plugin.querySymbol({
            artifact: "types",
            category: "type",
            resource: "definition",
            resourceId: ref,
        });
    }

    /**
     * `@hey-api/typescript`'s map from status code to body type: `responses` holds the 2XX
     * responses, `errors` the 4XX and 5XX ones, and `default` lands in either.
     */
    responseTypes(operationId: string, role: "errors" | "responses"): GeneratedSymbol | undefined {
        return this.#plugin.querySymbol({
            artifact: "types",
            category: "type",
            resource: "operation",
            resourceId: operationId,
            role,
        });
    }
}
