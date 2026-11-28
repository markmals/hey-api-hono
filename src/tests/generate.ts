// Regenerates the committed fixture output: `mise run fixtures`. The golden-file test fails
// until the committed files match what the plugin generates.
import { createClient } from "@hey-api/openapi-ts";

import { FIXTURES, fixtureConfig, fixtureOutput } from "./fixtures/fixtures.ts";

for (const fixture of FIXTURES) {
    await createClient(fixtureConfig(fixture, fixtureOutput(fixture)));
}
