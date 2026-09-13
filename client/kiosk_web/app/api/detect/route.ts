import { NextRequest, NextResponse } from "next/server";

const AI_URL = process.env.AI_URL ?? "";
const AI_KEY = process.env.AI_KEY ?? "";
// Server-side only. Prefer an internal address: kiosk_web and the API run on
// the SAME host, so going out through the public tunnel and back is a
// hairpin — measured 2026-09-13 at 11.9s for the API and a hard failure for
// the AI server, which made this probe report the backend offline while it
// was perfectly healthy. localhost also survives tunnel rotation.
const API_URL =
  process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "";

function maskKey(k: string) {
  if (!k) return "(not set)";

  return `${k.slice(0, 6)}...${k.slice(-4)}`;
}

async function relayAiError(
  status: number,
  detail: string,
  sessionId?: string,
) {
  if (!API_URL) return;
  try {
    await fetch(`${API_URL}/api/log/ai-error`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        detail,
        url: AI_URL,
        session_id: sessionId,
      }),
      signal: AbortSignal.timeout(3_000),
    });
  } catch {
    /* best-effort */
  }
}

export async function POST(req: NextRequest) {
  if (!AI_URL) {
    console.error("[detect] AI_URL not configured — check Render env vars");

    return NextResponse.json(
      { error: "AI_URL not configured" },
      { status: 503 },
    );
  }
  if (!AI_KEY) {
    console.error("[detect] AI_KEY not configured — check Render env vars");

    return NextResponse.json(
      { error: "AI_KEY not configured" },
      { status: 503 },
    );
  }

  // Extract session_id from query param (passed by kiosk so it appears in logs)
  const sessionId = req.nextUrl.searchParams.get("session_id") ?? undefined;

  // Preserve the original Content-Type (includes the multipart boundary)
  const contentType = req.headers.get("content-type") ?? "";

  console.log(
    `[Stage 2] detect — session=${sessionId ?? "?"} AI_URL=${AI_URL} AI_KEY=${maskKey(AI_KEY)} content-type=${contentType.slice(0, 60)}`,
  );

  let res: Response;

  try {
    // Pipe the raw body directly — avoids re-encoding FormData and boundary corruption
    res = await fetch(`${AI_URL}/api/detect`, {
      method: "POST",
      headers: {
        "X-Api-Key": AI_KEY,
        "Content-Type": contentType,
      },
      // @ts-expect-error — duplex required for streaming body in Node.js fetch
      duplex: "half",
      body: req.body,
      signal: AbortSignal.timeout(12_000),
    });
  } catch (err) {
    const msg = (err as Error).message ?? String(err);

    console.error(`[detect] AI server unreachable: ${msg} | url=${AI_URL}`);
    await relayAiError(0, `unreachable: ${msg}`, sessionId);

    return NextResponse.json(
      { error: "AI server unreachable" },
      { status: 503 },
    );
  }

  let data: unknown;

  try {
    data = await res.json();
  } catch {
    console.error(
      `[detect] AI server returned non-JSON — status=${res.status}`,
    );
    await relayAiError(res.status, "non-JSON response", sessionId);

    return NextResponse.json(
      { error: `AI error ${res.status}` },
      { status: res.status },
    );
  }

  if (!res.ok) {
    const detail =
      typeof data === "object" && data !== null
        ? ((data as Record<string, unknown>).detail ??
          (data as Record<string, unknown>).error ??
          JSON.stringify(data))
        : String(data);

    console.error(
      `[detect] AI error — status=${res.status} detail=${detail} | session=${sessionId ?? "?"}`,
    );
    await relayAiError(res.status, String(detail), sessionId);

    return NextResponse.json(data, { status: res.status });
  }

  console.log(`[Stage 2→3] AI OK — ${JSON.stringify(data).slice(0, 120)}`);

  return NextResponse.json(data, { status: res.status });
}
