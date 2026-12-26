import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  API_TOKEN_HEADER,
  API_TOKEN_STORAGE_KEY,
  createApiClient,
  extractFilenameFromContentDisposition,
  type StorageLike,
} from "./apiClient.ts";

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe("apiClient", () => {
  it("stores token in memory by default without writing to sessionStorage", () => {
    const storage = createMemoryStorage();
    const client = createApiClient({ storage });

    client.setApiToken("  secret-123  ");
    assert.equal(client.getApiToken(), "secret-123");
    assert.equal(storage.getItem(API_TOKEN_STORAGE_KEY), null);

    client.setApiToken("secret-456", true);
    assert.equal(storage.getItem(API_TOKEN_STORAGE_KEY), "secret-456");

    client.clearApiToken();
    assert.equal(client.getApiToken(), null);
    assert.equal(storage.getItem(API_TOKEN_STORAGE_KEY), null);
  });

  it("attaches X-Vertice-Token header when configured and preserves explicit Authorization", async () => {
    const seenHeaders: Headers[] = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      seenHeaders.push(new Headers(init?.headers));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const client = createApiClient({ storage: createMemoryStorage(), fetchImpl });
    client.setApiToken("tok-abc");

    await client.apiFetch("/api/projects", { method: "POST" });
    assert.equal(seenHeaders[0].get(API_TOKEN_HEADER), "tok-abc");

    await client.apiFetch("/api/projects", {
      method: "POST",
      headers: { Authorization: "Bearer custom" },
    });
    assert.equal(seenHeaders[1].get(API_TOKEN_HEADER), null);
    assert.equal(seenHeaders[1].get("authorization"), "Bearer custom");
  });

  it("prompts once on mutating 401 and retries with the entered token", async () => {
    const calls: { method: string; token: string | null }[] = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      const token = headers.get(API_TOKEN_HEADER);
      calls.push({ method: init?.method ?? "GET", token });
      if (token === "valid-token") {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    };

    const client = createApiClient({ storage: createMemoryStorage(), fetchImpl });
    let promptCount = 0;
    client.registerUnauthorizedHandler(async () => {
      promptCount += 1;
      return "valid-token";
    });

    const res = await client.apiFetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ goal: "Test" }),
    });

    assert.equal(res.status, 200);
    assert.equal(promptCount, 1);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].token, null);
    assert.equal(calls[1].token, "valid-token");
  });

  it("does not prompt on GET 401 and does not retry when user cancels the prompt", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response("unauthorized", { status: 401 });
    };

    const client = createApiClient({ storage: createMemoryStorage(), fetchImpl });
    let promptCount = 0;
    client.registerUnauthorizedHandler(async () => {
      promptCount += 1;
      return null;
    });

    const getRes = await client.apiFetch("/api/snapshot");
    assert.equal(getRes.status, 401);
    assert.equal(promptCount, 0);
    assert.equal(calls, 1);

    const postRes = await client.apiFetch("/api/projects", { method: "POST" });
    assert.equal(postRes.status, 401);
    assert.equal(promptCount, 1);
    assert.equal(calls, 2);
  });

  it("retries at most once if the supplied token is still rejected with 401", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response("unauthorized", { status: 401 });
    };

    const client = createApiClient({ storage: createMemoryStorage(), fetchImpl });
    let promptCount = 0;
    client.registerUnauthorizedHandler(async () => {
      promptCount += 1;
      return "still-wrong";
    });

    const res = await client.apiFetch("/api/jobs/j1", { method: "DELETE" });
    assert.equal(res.status, 401);
    assert.equal(promptCount, 1);
    assert.equal(calls, 2);
  });

  it("prompts on GET 401 when promptOnUnauthorized is explicitly true and retries", async () => {
    const tokens: (string | null)[] = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      const token = headers.get(API_TOKEN_HEADER);
      tokens.push(token);
      if (token === "read-tok") {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "auth required" }), { status: 401 });
    };

    const client = createApiClient({ storage: createMemoryStorage(), fetchImpl });
    let promptCount = 0;
    client.registerUnauthorizedHandler(async (ctx) => {
      assert.equal(ctx.method, "GET");
      promptCount += 1;
      return "read-tok";
    });

    const res = await client.apiFetch(
      "/api/jobs/j1/files",
      { method: "GET" },
      { promptOnUnauthorized: true }
    );
    assert.equal(res.status, 200);
    assert.equal(promptCount, 1);
    assert.deepEqual(tokens, [null, "read-tok"]);
  });

  it("extracts safe filenames from Content-Disposition headers", () => {
    assert.equal(
      extractFilenameFromContentDisposition('attachment; filename="vertice-job1.zip"'),
      "vertice-job1.zip"
    );
    assert.equal(
      extractFilenameFromContentDisposition("attachment; filename*=UTF-8''informe%20final.docx"),
      "informe final.docx"
    );
    assert.equal(
      extractFilenameFromContentDisposition('attachment; filename="../secret/file.md"'),
      "_secret_file.md"
    );
    assert.equal(extractFilenameFromContentDisposition(null), null);
  });

  it("authorizedDownload sends token, triggers anchor download with server filename, and revokes blob URL", async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const origDocument = (globalThis as { document?: unknown }).document;

    let clicked = false;
    let removed = false;
    const appended: unknown[] = [];
    const revokedUrls: string[] = [];
    const fakeAnchor = {
      href: "",
      download: "",
      style: { display: "" },
      click() {
        clicked = true;
      },
      remove() {
        removed = true;
      },
    };

    (globalThis as { document?: unknown }).document = {
      createElement: (tag: string) => {
        assert.equal(tag, "a");
        return fakeAnchor;
      },
      body: {
        appendChild: (el: unknown) => {
          appended.push(el);
        },
      },
    };
    URL.createObjectURL = () => "blob:vertice-test-url";
    URL.revokeObjectURL = (url: string) => {
      revokedUrls.push(url);
    };

    try {
      let seenToken: string | null = null;
      const fetchImpl: typeof fetch = async (_input, init) => {
        const headers = new Headers(init?.headers);
        seenToken = headers.get(API_TOKEN_HEADER);
        if (seenToken !== "dl-tok") {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("ZIPDATA", {
          status: 200,
          headers: {
            "Content-Type": "application/zip",
            "Content-Disposition": 'attachment; filename="entrega-vertice.zip"',
          },
        });
      };

      const client = createApiClient({ storage: createMemoryStorage(), fetchImpl });
      client.registerUnauthorizedHandler(async () => "dl-tok");

      await client.authorizedDownload("/api/jobs/j1/download", "fallback.zip");

      assert.equal(seenToken, "dl-tok");
      assert.equal(fakeAnchor.href, "blob:vertice-test-url");
      assert.equal(fakeAnchor.download, "entrega-vertice.zip");
      assert.equal(appended.length, 1);
      assert.equal(clicked, true);
      assert.equal(removed, true);
      assert.deepEqual(revokedUrls, ["blob:vertice-test-url"]);

      // Non-OK error surfaces server JSON message
      const failingClient = createApiClient({
        storage: createMemoryStorage(),
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: "Archivo no disponible" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          }),
      });
      await assert.rejects(
        () => failingClient.authorizedDownload("/api/jobs/missing/download", "missing.zip"),
        /Archivo no disponible/
      );
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      if (origDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = origDocument;
      }
    }
  });
});
