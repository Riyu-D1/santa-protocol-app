import { NextResponse } from "next/server";
import { ADMIN_COOKIE, sessionValue } from "./auth";

const SAFE_KEY = /^(notice|error|code|state|via|verdict|rule|count|mock)$/;

export function adminRedirect(
  request: Request,
  params: Record<string, string | number | null | undefined>,
  session?: { token: string } | { clear: true }
): NextResponse {
  const url = new URL("/admin", request.url);
  for (const [key, value] of Object.entries(params)) {
    if (!SAFE_KEY.test(key) || value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }

  const response = NextResponse.redirect(url, 303);
  response.headers.set("cache-control", "no-store");

  if (session && "clear" in session) {
    response.cookies.set(ADMIN_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0
    });
  } else if (session) {
    response.cookies.set(ADMIN_COOKIE, sessionValue(session.token), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 12
    });
  }

  return response;
}
