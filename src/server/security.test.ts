import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import {
  createOptionalTokenAuth,
  createRateLimiter,
  createSseTicketManager,
  getClientIp,
  securityHeadersMiddleware,
} from "./security.ts";

function createMockReq(overrides: Partial<Request> = {}): Request {
  return {
    method: "POST",
    ip: "127.0.0.1",
    headers: {},
    socket: { remoteAddress: "127.0.0.1" },
    ...overrides,
  } as unknown as Request;
}

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown;
  const res = {
    setHeader(name: string, val: string) {
      headers[name.toLowerCase()] = val;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;
  return {
    res,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
    headers,
  };
}

describe("createRateLimiter", () => {
  it("allows under threshold, blocks with 429 at limit, and resets after window", () => {
    const limiter = createRateLimiter({
      windowMs: 1_000,
      max: 2,
      message: "Demasiadas peticiones.",
    });
    try {
      const t0 = 10_000;
      assert.equal(limiter.check("ip-a", t0).allowed, true);
      assert.equal(limiter.check("ip-a", t0 + 10).allowed, true);
      const blocked = limiter.check("ip-a", t0 + 20);
      assert.equal(blocked.allowed, false);
      assert.ok(blocked.retryAfterSec >= 1);

      // Different IP is unaffected
      assert.equal(limiter.check("ip-b", t0 + 20).allowed, true);

      // After window expires, IP is released again
      assert.equal(limiter.check("ip-a", t0 + 1_001).allowed, true);
    } finally {
      limiter.stop();
    }
  });

  it("middleware responds 429 with Retry-After when limit is exceeded", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      max: 1,
      message: "Límite alcanzado.",
    });
    try {
      let nextCalls = 0;
      const r1 = createMockRes();
      limiter.middleware(createMockReq(), r1.res, () => {
        nextCalls += 1;
      });
      assert.equal(nextCalls, 1);

      const r2 = createMockRes();
      limiter.middleware(createMockReq(), r2.res, () => {
        nextCalls += 1;
      });
      assert.equal(nextCalls, 1);
      assert.equal(r2.statusCode, 429);
      assert.ok(r2.headers["retry-after"]);
      assert.deepEqual(r2.body, { error: "Límite alcanzado." });
    } finally {
      limiter.stop();
    }
  });
});

describe("createOptionalTokenAuth", () => {
  it("stays open when token is unset", () => {
    const auth = createOptionalTokenAuth("");
    let passed = false;
    auth(createMockReq({ method: "POST" }), createMockRes().res, () => {
      passed = true;
    });
    assert.equal(passed, true);
  });

  it("allows safe GETs and enforces 401 on mutating routes when token is configured", () => {
    const auth = createOptionalTokenAuth("secreto-123");

    let getPassed = false;
    auth(createMockReq({ method: "GET" }), createMockRes().res, () => {
      getPassed = true;
    });
    assert.equal(getPassed, true);

    const missing = createMockRes();
    auth(createMockReq({ method: "POST" }), missing.res, () => {
      throw new Error("Should not call next without token");
    });
    assert.equal(missing.statusCode, 401);

    const wrong = createMockRes();
    auth(
      createMockReq({ method: "DELETE", headers: { authorization: "Bearer malo" } }),
      wrong.res,
      () => {
        throw new Error("Should not call next with invalid token");
      }
    );
    assert.equal(wrong.statusCode, 401);

    let bearerOk = false;
    auth(
      createMockReq({ method: "POST", headers: { authorization: "Bearer secreto-123" } }),
      createMockRes().res,
      () => {
        bearerOk = true;
      }
    );
    assert.equal(bearerOk, true);

    let xTokenOk = false;
    auth(
      createMockReq({ method: "PUT", headers: { "x-vertice-token": "secreto-123" } }),
      createMockRes().res,
      () => {
        xTokenOk = true;
      }
    );
    assert.equal(xTokenOk, true);
  });

  it("enforces token on GET reads when protectReads is true", () => {
    const auth = createOptionalTokenAuth("secreto-123", { protectReads: true });

    const missing = createMockRes();
    auth(createMockReq({ method: "GET" }), missing.res, () => {
      throw new Error("Should not allow unauthenticated GET when protectReads is true");
    });
    assert.equal(missing.statusCode, 401);

    let ok = false;
    auth(
      createMockReq({ method: "GET", headers: { "x-vertice-token": "secreto-123" } }),
      createMockRes().res,
      () => {
        ok = true;
      }
    );
    assert.equal(ok, true);
  });

  it("accepts a valid ephemeral SSE ticket only on GET /events and rejects expired, tampered, or wrong-route tickets", () => {
    let now = 1_000_000;
    const tickets = createSseTicketManager({
      secret: "secreto-123",
      ttlMs: 60_000,
      now: () => now,
    });
    const auth = createOptionalTokenAuth("secreto-123", {
      protectReads: true,
      sseTicketManager: tickets,
    });

    const issued = tickets.issue("sse");
    assert.equal(issued.expiresInSec, 60);
    assert.equal(issued.ticket.includes("secreto-123"), false);

    // Valid ticket on GET /events -> allowed
    let sseOk = false;
    auth(
      createMockReq({ method: "GET", path: "/events", query: { ticket: issued.ticket } }),
      createMockRes().res,
      () => {
        sseOk = true;
      }
    );
    assert.equal(sseOk, true);

    // Valid ticket rejected outside GET /events (e.g. GET /snapshot or POST /events)
    const wrongRoute = createMockRes();
    auth(
      createMockReq({ method: "GET", path: "/snapshot", query: { ticket: issued.ticket } }),
      wrongRoute.res,
      () => {
        throw new Error("SSE ticket must not authorize non-SSE routes");
      }
    );
    assert.equal(wrongRoute.statusCode, 401);

    const wrongMethod = createMockRes();
    auth(
      createMockReq({ method: "POST", path: "/events", query: { ticket: issued.ticket } }),
      wrongMethod.res,
      () => {
        throw new Error("SSE ticket must not authorize POST /events");
      }
    );
    assert.equal(wrongMethod.statusCode, 401);

    // Tampered signature -> 401
    const [payloadPart, sigPart] = issued.ticket.split(".");
    const flippedLast = sigPart.endsWith("A") ? "B" : "A";
    const tamperedTicket = `${payloadPart}.${sigPart.slice(0, -1)}${flippedLast}`;
    const tamperedRes = createMockRes();
    auth(
      createMockReq({ method: "GET", path: "/events", query: { ticket: tamperedTicket } }),
      tamperedRes.res,
      () => {
        throw new Error("Tampered SSE ticket must be rejected");
      }
    );
    assert.equal(tamperedRes.statusCode, 401);

    // Expired ticket -> 401
    now += 60_001;
    const expiredRes = createMockRes();
    auth(
      createMockReq({ method: "GET", path: "/events", query: { ticket: issued.ticket } }),
      expiredRes.res,
      () => {
        throw new Error("Expired SSE ticket must be rejected");
      }
    );
    assert.equal(expiredRes.statusCode, 401);
  });
});

describe("getClientIp", () => {
  it("ignores X-Forwarded-For when trustProxy is false and trusts it only when true", () => {
    const req = createMockReq({
      ip: "10.0.0.1",
      socket: { remoteAddress: "192.168.1.50" } as Request["socket"],
      headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
    });

    assert.equal(getClientIp(req, false), "192.168.1.50");
    assert.equal(getClientIp(req, true), "203.0.113.9");
  });
});

describe("securityHeadersMiddleware", () => {
  it("sets lightweight headers without X-Frame-Options so iframe preview works", () => {
    const r = createMockRes();
    let passed = false;
    securityHeadersMiddleware(createMockReq(), r.res, () => {
      passed = true;
    });
    assert.equal(passed, true);
    assert.equal(r.headers["x-content-type-options"], "nosniff");
    assert.equal(r.headers["referrer-policy"], "strict-origin-when-cross-origin");
    assert.equal(r.headers["x-frame-options"], undefined);
  });
});
