import { $, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { RouteResponse } from "../model/responses.ts";
import type { Runtime } from "./runtime.ts";

/** Statuses that cannot carry a body. */
export const CONTENTLESS: ReadonlyArray<number> = [101, 204, 205, 304];

/** The `hono/utils/http-status` union of each status range a response can document. */
const RANGE_TYPES = {
    2: "SuccessStatusCode",
    3: "RedirectStatusCode",
    4: "ClientErrorStatusCode",
    5: "ServerErrorStatusCode",
} as const;

type Digit = keyof typeof RANGE_TYPES;

const DIGITS: ReadonlyArray<Digit> = [2, 3, 4, 5];

export function inRange(code: number, digit: number): boolean {
    return Math.floor(code / 100) === digit;
}

/**
 * The status codes one documented response covers: its code; its range minus the codes
 * documented on their own; or, for `default`, every 2XX to 5XX status no other response covers.
 * A response with a body leaves out the statuses that cannot carry one, and informational
 * statuses are never covered, because Hono cannot send them.
 */
export function statusType(
    runtime: Runtime,
    responses: ReadonlyArray<RouteResponse>,
    response: RouteResponse,
): TypeTsDsl {
    const { status } = response;
    if (status.kind === "code") return $.type.literal(status.code);

    const digits =
        status.kind === "range"
            ? [status.digit]
            : DIGITS.filter(
                  digit =>
                      !responses.some(
                          other => other.status.kind === "range" && other.status.digit === digit,
                      ),
              );
    if (digits.length === 0) return $.type("never");

    const covered = (code: number) => digits.some(digit => inRange(code, digit));
    const excluded = new Set(
        responses.flatMap(other => (other.status.kind === "code" ? [other.status.code] : [])),
    );
    if (response.format !== "empty") CONTENTLESS.forEach(code => excluded.add(code));
    const literals = [...excluded]
        .filter(covered)
        .sort((a, b) => a - b)
        .map(code => $.type.literal(code));

    const ranges = digits.map(digit =>
        $.type(runtime.external("hono/utils/http-status", RANGE_TYPES[digit], "type")),
    );
    const base = ranges.length === 1 ? ranges[0]! : $.type.or(...ranges);
    return literals.length === 0 ? base : $.type("Exclude").generics(base, $.type.or(...literals));
}
