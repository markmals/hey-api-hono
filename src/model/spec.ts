/**
 * Read-only views of the parts of the source OpenAPI 3 document that Hey API's IR does not keep:
 * every media type of a request body or response, response headers, `content`-encoded
 * parameters and security requirements.
 */

type Reference = { readonly $ref: string };

type MediaTypeMap = Readonly<Record<string, { readonly schema?: unknown }>>;

type ParameterObject = {
    readonly name: string;
    readonly in: string;
    readonly content?: MediaTypeMap;
};

type ResponseObject = {
    readonly content?: MediaTypeMap;
    readonly headers?: Readonly<Record<string, Reference | { readonly required?: boolean }>>;
};

type OperationObject = {
    readonly parameters?: ReadonlyArray<Reference | ParameterObject>;
    readonly requestBody?: Reference | { readonly content?: MediaTypeMap };
    readonly responses?: Readonly<Record<string, Reference | ResponseObject>>;
    readonly security?: ReadonlyArray<SecurityRequirement>;
};

type PathItemObject = Readonly<Record<string, OperationObject | undefined>> & {
    readonly parameters?: ReadonlyArray<Reference | ParameterObject>;
};

type Document = {
    readonly openapi?: string;
    readonly paths?: Readonly<Record<string, PathItemObject>>;
    readonly security?: ReadonlyArray<SecurityRequirement>;
};

/** One alternative of an OpenAPI security requirement: scheme names mapped to required scopes. */
export type SecurityRequirement = Readonly<Record<string, ReadonlyArray<string>>>;

/** What the model needs from the source document of one operation. */
export interface SourceOperation {
    /** Every media type the request body accepts, in document order. */
    readonly requestMediaTypes: ReadonlyArray<string>;
    /** Whether every request media type shares one schema, so one validator covers them all. */
    readonly requestSchemasAgree: boolean;
    /** Response media types and required header names, keyed by status code, range or `default`. */
    readonly responses: ReadonlyMap<string, SourceResponse>;
    /** Parameters described by `content` rather than `schema`, such as `query parameter "filter"`. */
    readonly contentParameters: ReadonlyArray<string>;
    /** The effective security requirements: the operation's own, else the document's. */
    readonly security: ReadonlyArray<SecurityRequirement>;
}

export interface SourceResponse {
    readonly mediaTypes: ReadonlyArray<string>;
    readonly requiredHeaders: ReadonlyArray<string>;
}

/** Resolves a `$ref` against the source document, as Hey API's `context.resolveRef` does. */
export type ResolveRef = <T>(ref: string) => T;

function isReference(value: unknown): value is Reference {
    return typeof value === "object" && value !== null && "$ref" in value;
}

function deref<T>(value: Reference | T, resolveRef: ResolveRef): T {
    return isReference(value) ? resolveRef<T>(value.$ref) : value;
}

/** Returns the OpenAPI major.minor version of the document, or `undefined` for Swagger 2.0. */
export function openApiVersion(spec: unknown): string | undefined {
    const version = (spec as Document).openapi;
    return version === undefined ? undefined : version.split(".").slice(0, 2).join(".");
}

/**
 * Reads the parts of one operation that Hey API's IR collapses or drops.
 *
 * @param spec - The bundled source document (`plugin.context.spec`).
 */
export function readSourceOperation(
    spec: unknown,
    path: string,
    method: string,
    resolveRef: ResolveRef,
): SourceOperation {
    const document = spec as Document;
    const pathItem = document.paths?.[path];
    const operation = pathItem?.[method] ?? {};

    const requestBody = operation.requestBody && deref(operation.requestBody, resolveRef);
    const requestContent = Object.entries(requestBody?.content ?? {});
    const requestSchemas = requestContent.map(([, media]) => JSON.stringify(media.schema ?? null));

    const responses = new Map<string, SourceResponse>();
    for (const [key, value] of Object.entries(operation.responses ?? {})) {
        if (key.startsWith("x-")) continue;
        const response = deref(value, resolveRef);
        const requiredHeaders = Object.entries(response.headers ?? {})
            .filter(([, header]) => deref(header, resolveRef).required === true)
            .map(([name]) => name);
        responses.set(key, { mediaTypes: Object.keys(response.content ?? {}), requiredHeaders });
    }

    // An operation's parameter replaces the path's parameter of the same name and location.
    const parameters = new Map<string, ParameterObject>();
    for (const reference of [...(pathItem?.parameters ?? []), ...(operation.parameters ?? [])]) {
        const parameter = deref(reference, resolveRef);
        parameters.set(`${parameter.in}:${parameter.name}`, parameter);
    }

    return {
        requestMediaTypes: requestContent.map(([mediaType]) => mediaType),
        requestSchemasAgree: new Set(requestSchemas).size <= 1,
        responses,
        contentParameters: [...parameters.values()]
            .filter(parameter => parameter.content !== undefined)
            .map(parameter => `${parameter.in} parameter "${parameter.name}"`),
        security: operation.security ?? document.security ?? [],
    };
}
