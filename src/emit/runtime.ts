import type { TsDsl } from "@hey-api/openapi-ts";

import type { GeneratedSymbol } from "../symbols.ts";
import type { HonoPlugin } from "../types.ts";

import { BODY_HELPERS, type BodyHelper } from "./helpers/bodies.ts";
import { PARAMETER_HELPERS, type ParameterHelper } from "./helpers/parameters.ts";
import { RESPONSE_TYPE_HELPERS, type ResponseTypeHelper } from "./helpers/response-types.ts";
import { RESPONSE_HELPERS, type ResponseHelper } from "./helpers/responses.ts";
import { VALIDATION_HELPERS, type ValidationHelper } from "./helpers/validation.ts";

/** A module the generated code imports at run time. */
export type ExternalModule =
    | "@hono/standard-validator"
    | "hono"
    | "hono/combine"
    | "hono/http-exception"
    | "hono/types"
    | "hono/utils/http-status"
    | "hono/utils/types";

/** What a helper builder can reach: its own symbol, other helpers and external imports. */
export interface HelperContext {
    readonly self: GeneratedSymbol;
    readonly use: (helper: HelperName) => GeneratedSymbol;
    readonly external: (module: ExternalModule, name: string, kind?: "type") => GeneratedSymbol;
}

export type HelperBuilder = (context: HelperContext) => TsDsl;

export type HelperName =
    | ValidationHelper
    | ParameterHelper
    | BodyHelper
    | ResponseTypeHelper
    | ResponseHelper;

/** Helper declarations, in the order they appear in the generated file. */
const HELPERS: Readonly<Record<HelperName, HelperBuilder>> = {
    ...VALIDATION_HELPERS,
    ...PARAMETER_HELPERS,
    ...BODY_HELPERS,
    ...RESPONSE_TYPE_HELPERS,
    ...RESPONSE_HELPERS,
};

/**
 * The fixed support code the generated routes call: types, error classes, decoders and
 * middleware. Only the helpers an API needs are emitted, so a document without query arrays,
 * for example, generates no list decoder.
 */
export class Runtime {
    readonly #plugin: HonoPlugin["Instance"];
    readonly #helpers = new Map<HelperName, GeneratedSymbol>();
    readonly #externals = new Map<string, GeneratedSymbol>();

    constructor(plugin: HonoPlugin["Instance"]) {
        this.#plugin = plugin;
    }

    /** The symbol of `helper`, which `emit()` will declare. */
    use(helper: HelperName): GeneratedSymbol {
        let symbol = this.#helpers.get(helper);
        if (symbol === undefined) {
            symbol = this.#plugin.symbol(helper);
            this.#helpers.set(helper, symbol);
        }
        return symbol;
    }

    /** An import of `name` from `module`, type-only when `kind` is `"type"`. */
    external(module: ExternalModule, name: string, kind?: "type"): GeneratedSymbol {
        const key = `${module}#${name}`;
        let symbol = this.#externals.get(key);
        if (symbol === undefined) {
            symbol = this.#plugin.symbol(name, { external: module, ...(kind && { kind }) });
            this.#externals.set(key, symbol);
        }
        return symbol;
    }

    /** Declares every helper used so far, and the helpers those depend on. */
    emit(): void {
        const nodes = new Map<HelperName, TsDsl>();
        let pending = [...this.#helpers.keys()];
        while (pending.length > 0) {
            for (const helper of pending) {
                nodes.set(helper, this.#build(helper));
            }
            pending = [...this.#helpers.keys()].filter(helper => !nodes.has(helper));
        }
        for (const helper of Object.keys(HELPERS) as Array<HelperName>) {
            const node = nodes.get(helper);
            if (node !== undefined) this.#plugin.node(node);
        }
    }

    #build(helper: HelperName): TsDsl {
        return HELPERS[helper]({
            self: this.use(helper),
            use: dependency => this.use(dependency),
            external: (module, name, kind) => this.external(module, name, kind),
        });
    }
}
