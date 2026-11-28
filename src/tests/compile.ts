import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

export const ROOT: string = path.resolve(import.meta.dirname, "../..");

const TSRS = path.join(ROOT, "node_modules/.bin/tsrs");
const DIAGNOSTIC = /^(.+?)\((\d+),\d+\): error (TS\d+):/;

/**
 * Compiles a TypeScript project with tsrs and returns each error as `file:line TS1234`, sorted.
 * The compiler's exit code only says whether there were errors, so the output is parsed.
 */
export async function compileErrors(project: string): Promise<ReadonlyArray<string>> {
    const output = await promisify(execFile)(TSRS, [
        "--project",
        project,
        "--pretty",
        "false",
    ]).then(
        result => result.stdout,
        (failure: { stdout?: string }) => failure.stdout ?? "",
    );
    return output
        .split("\n")
        .flatMap(line => {
            const match = DIAGNOSTIC.exec(line);
            return match ? [`${path.basename(match[1]!)}:${match[2]} ${match[3]}`] : [];
        })
        .sort();
}
