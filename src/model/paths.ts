const TEMPLATE_SEGMENT = /^\{([A-Za-z0-9_.-]+)\}$/;

/** Characters Hono's router reads as syntax, so a literal segment containing one would not match. */
const ROUTER_SYNTAX = /[:*?{}()]/;

type Segment =
    | { readonly kind: "literal"; readonly text: string }
    | { readonly kind: "param"; readonly name: string };

function segmentsOf(path: string): ReadonlyArray<Segment> | string {
    const segments: Array<Segment> = [];
    for (const text of path.split("/").slice(1)) {
        const template = TEMPLATE_SEGMENT.exec(text);
        if (template) {
            segments.push({ kind: "param", name: template[1]! });
        } else if (text.includes("{") || ROUTER_SYNTAX.test(text)) {
            return `path segment "${text}" mixes a template with other text or uses characters Hono's router reserves`;
        } else {
            segments.push({ kind: "literal", text });
        }
    }
    return segments;
}

/**
 * Converts an OpenAPI path template to a Hono route path, or reports why it cannot be one.
 * Every templated segment must be exactly one `{name}`: Hono cannot match a parameter that
 * shares its segment with other text, such as `/files/{name}.{extension}`.
 */
export function toHonoPath(path: string, report: (problem: string) => void): string | undefined {
    const segments = segmentsOf(path);
    if (typeof segments === "string") {
        report(segments);
        return undefined;
    }
    return `/${segments.map(segment => (segment.kind === "param" ? `:${segment.name}` : segment.text)).join("/")}`;
}

/**
 * The path with every parameter name erased: two operations with the same method and shape
 * match exactly the same requests, so only one of them could ever run.
 */
export function pathShape(path: string): string {
    return path.replace(/\{[^}]*\}/g, "{}");
}

/**
 * Orders paths so that a literal segment comes before a parameter in the same position, which
 * is the precedence OpenAPI gives concrete paths over templated ones. Hono runs matching routes
 * in registration order, so `/recipes/featured` must be registered before `/recipes/{id}`.
 */
export function comparePaths(left: string, right: string): number {
    const a = left.split("/");
    const b = right.split("/");
    for (let index = 0; index < Math.min(a.length, b.length); index++) {
        const leftParam = a[index]!.startsWith("{");
        const rightParam = b[index]!.startsWith("{");
        if (leftParam !== rightParam) return leftParam ? 1 : -1;
        if (!leftParam && a[index] !== b[index]) return a[index]! < b[index]! ? -1 : 1;
    }
    return a.length - b.length;
}
