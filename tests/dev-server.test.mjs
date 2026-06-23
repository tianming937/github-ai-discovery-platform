import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createDevServer } from "../scripts/dev-server.mjs";

const listen = (server) => new Promise((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve(server.address().port));
});

test("refresh endpoint runs the snapshot updater", async () => {
  const root = await mkdtemp(join(tmpdir(), "top-repos-server-"));
  let updateInput;
  const server = createDevServer({
    root,
    updateSnapshots: async (input) => {
      updateInput = input;
      return {
        generatedAt: "2026-06-21T00:20:00.000Z",
        layers: [{ snapshotDate: "2026-06-21" }]
      };
    }
  });

  const port = await listen(server);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/refresh-top-repos`, {
      method: "POST"
    });
    const payload = await response.json();

    assert.equal(response.status, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.snapshotDate, "2026-06-21");
    assert.match(updateInput.htmlPath, /index\.html$/);
    assert.match(updateInput.dataPath, /top-repos\.json$/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

