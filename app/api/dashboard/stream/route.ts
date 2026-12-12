import { momentFromUrl, readLive } from "../_lib/read-live";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("game");
  if (!code) {
    return Response.json({ error: "game_required" }, { status: 400 });
  }

  const moment = momentFromUrl(url.searchParams.get("moment"));
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const push = async () => {
        const result = await readLive(code, moment, url.searchParams.get("k"));
        const payload = result.ok ? result.view : { error: result.error };
        controller.enqueue(encoder.encode(`event: state\ndata: ${JSON.stringify(payload)}\n\n`));
        if (!result.ok) {
          if (timer) clearInterval(timer);
          controller.close();
        }
      };

      void push().catch(() => {
        if (timer) clearInterval(timer);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });

      timer = setInterval(() => {
        void push().catch(() => {
          if (timer) clearInterval(timer);
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        });
      }, 2000);

      const stop = () => {
        if (timer) clearInterval(timer);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      request.signal.addEventListener("abort", stop);
    },
    cancel() {
      if (timer) clearInterval(timer);
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    }
  });
}
