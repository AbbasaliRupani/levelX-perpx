import { describe, test, expect, beforeAll } from "bun:test";

// Integration tests: they hit the REAL running system.
// Before running, start: redis, the engine, and the backend.
// Run with: bun test

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const AUTH_HEADER = "token"; // change to whatever your authMiddleware reads

async function post(path: string, body: unknown, token?: string) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers[AUTH_HEADER] = token;
    const res = await fetch(BASE_URL + path, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
}

async function get(path: string, token?: string) {
    const headers: Record<string, string> = {};
    if (token) headers[AUTH_HEADER] = token;
    const res = await fetch(BASE_URL + path, { headers });
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
}

// creates a brand new user and returns a valid token
// (a fresh user per test keeps tests independent of each other)
async function new_user() {
    const username = "user_" + crypto.randomUUID();
    const password = "password123";

    const signup = await post("/api/v1/signup", { username, password });
    expect(signup.status).toBe(200);

    const signin = await post("/api/v1/signin", { username, password });
    expect(signin.status).toBe(200);
    expect(typeof signin.data.token).toBe("string");

    return { username, token: signin.data.token as string };
}

describe("auth", () => {
    test("signup with the same username twice returns 409", async () => {
        const username = "user_" + crypto.randomUUID();
        const first = await post("/api/v1/signup", { username, password: "password123" });
        const second = await post("/api/v1/signup", { username, password: "password123" });
        expect(first.status).toBe(200);
        expect(second.status).toBe(409);
    });

    test("signin with a wrong password returns 403", async () => {
        const { username } = await new_user();
        const res = await post("/api/v1/signin", { username, password: "wrong" });
        expect(res.status).toBe(403);
    });
});

describe("onramp: auth", () => {
    test("no token is rejected", async () => {
        const res = await post("/api/v1/onramp", { amount: 100 });
        expect([401, 403]).toContain(res.status);
    });

    test("garbage token is rejected", async () => {
        const res = await post("/api/v1/onramp", { amount: 100 }, "not-a-real-token");
        expect([401, 403]).toContain(res.status);
    });
});

describe("onramp: validation (bad input must never reach the engine)", () => {
    let token: string;
    beforeAll(async () => {
        token = (await new_user()).token;
    });

    const bad_bodies: [string, unknown][] = [
        ["missing amount", {}],
        ["amount is null", { amount: null }],
        ["amount is text", { amount: "abc" }],
        ["amount is empty string", { amount: "" }],
        ["amount is zero", { amount: 0 }],
        ["amount is negative", { amount: -5 }],
        ["amount has too many decimals", { amount: 1.1234567 }],
        ["amount has two dots", { amount: "1.2.3" }],
        ["amount is an object", { amount: { value: 5 } }],
    ];

    for (const [name, body] of bad_bodies) {
        test(`${name} -> 400`, async () => {
            const res = await post("/api/v1/onramp", body, token);
            expect(res.status).toBe(400);
        });
    }
});

describe("onramp: happy path", () => {
    test("number amount -> 200", async () => {
        const { token } = await new_user();
        const res = await post("/api/v1/onramp", { amount: 101.5 }, token);
        expect(res.status).toBe(200);
    });

    test("string amount with spaces -> 200", async () => {
        const { token } = await new_user();
        const res = await post("/api/v1/onramp", { amount: "101.5 " }, token);
        expect(res.status).toBe(200);
    });

    test("smallest allowed amount (6 decimals) -> 200", async () => {
        const { token } = await new_user();
        const res = await post("/api/v1/onramp", { amount: "0.000001" }, token);
        expect(res.status).toBe(200);
    });
});

// TDD: these FAIL until you build GET /api/v1/balance.
// Expected response shape: { available: "150.500000", locked: "0.000000" }
// (strings made with fromScaled(x, USD_DECIMALS))
describe("balance after onramp", () => {
    test("new user starts with zero balance", async () => {
        const { token } = await new_user();
        const res = await get("/api/v1/balance", token);
        expect(res.status).toBe(200);
        expect(res.data.available).toBe("0.000000");
        expect(res.data.locked).toBe("0.000000");
    });

    test("one onramp adds to the balance", async () => {
        const { token } = await new_user();
        await post("/api/v1/onramp", { amount: 100.5 }, token);
        const res = await get("/api/v1/balance", token);
        expect(res.data.available).toBe("100.500000");
    });

    test("two onramps add up exactly (no float drift)", async () => {
        const { token } = await new_user();
        await post("/api/v1/onramp", { amount: 0.1 }, token);
        await post("/api/v1/onramp", { amount: 0.2 }, token);
        const res = await get("/api/v1/balance", token);
        // with floats this would be 0.30000000000000004
        expect(res.data.available).toBe("0.300000");
    });

    test("one user's onramp does not affect another user", async () => {
        const a = await new_user();
        const b = await new_user();
        await post("/api/v1/onramp", { amount: 500 }, a.token);
        const res = await get("/api/v1/balance", b.token);
        expect(res.data.available).toBe("0.000000");
    });
});