import { readSiteSettings, SITE_SETTINGS_KEY, validateSiteSettingsPatch } from '../../_lib/site-settings.js';
import { COURSE_PLAN_KEY, MAX_COURSE_PLAN_BYTES, validateCoursePlan } from '../../_lib/course-plan.js';
import { CLOSET_IMAGE_PREFIX, CLOSET_KEY, MAX_CLOSET_BYTES, MAX_IMAGE_BYTES, imageType, isImageId, removeUnusedImages, validateCloset } from '../../_lib/closet.js';

import { ADMIN_EMAIL, SESSION_TTL_SECONDS, constantTimeEqual, digest, makeSession, isAuthenticated } from '../../_lib/admin-auth.js';
import { WAIT_MS, forgetTries, takeTry, triesKey } from '../../_lib/sign-in-limit.js';

const COOKIE_NAME = "portfolio_admin_session";
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const RESUME_KEY = "resume/resume.pdf";
const json = (data, status = 200, headers = {}) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", ...headers },
});

const sameOrigin = (request) => {
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
};

const tooManyTries = (waitMs) => {
  const minutes = Math.ceil(waitMs / 60000);
  return json(
    { error: waitMs <= 1000 ? "Too many sign-ins at once. Try again in a moment." : `Too many wrong passwords. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.` },
    429,
    { "Retry-After": String(Math.ceil(waitMs / 1000)) },
  );
};

const currentResume = async (bucket) => {
  if (!bucket) return null;
  const object = await bucket.head(RESUME_KEY);
  if (!object) return null;
  return { uploadedAt: object.uploaded.toISOString(), size: object.size };
};

export async function onRequest(context) {
  const { request, env } = context;
  const route = new URL(request.url).pathname.replace(/^\/api\/admin\/?/, "").replace(/\/$/, "");

  if (request.method === "POST" && !sameOrigin(request)) {
    return json({ error: "Request origin was not accepted." }, 403);
  }

  if (route === "login" && request.method === "POST") {
    if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) {
      return json({ error: "Admin access has not been configured yet." }, 503);
    }

    let body;
    try {
      body = await request.json();
    } catch (_) {
      return json({ error: "Invalid sign-in request." }, 400);
    }

    // Without somewhere to count wrong passwords, nobody gets to guess.
    const unavailable = () => json({ error: "Sign-in is unavailable right now. Please try again." }, 503);
    if (!env.RESUMES) return unavailable();
    const key = await triesKey(request, env.ADMIN_SESSION_SECRET);
    let attempt;
    try { attempt = await takeTry(env.RESUMES, key); } catch { return unavailable(); }
    if (attempt.waitMs) return tooManyTries(attempt.waitMs);

    const emailMatches = String(body.email || "").trim().toLowerCase() === ADMIN_EMAIL;
    const suppliedDigest = await digest(String(body.password || ""));
    const expectedDigest = await digest(env.ADMIN_PASSWORD);
    const passwordMatches = constantTimeEqual(suppliedDigest, expectedDigest);

    if (!emailMatches || !passwordMatches) {
      const { triesLeft } = attempt;
      if (!triesLeft) return tooManyTries(WAIT_MS);
      const warning = triesLeft <= 2 ? ` ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.` : "";
      return json({ error: `The email or password is incorrect.${warning}`, triesLeft }, 401);
    }

    const forgetting = forgetTries(env.RESUMES, key).catch(() => {});
    if (context.waitUntil) context.waitUntil(forgetting); else await forgetting;

    const session = await makeSession(env.ADMIN_SESSION_SECRET);
    return json(
      { ok: true, resume: await currentResume(env.RESUMES) },
      200,
      {
        "Set-Cookie": `${COOKIE_NAME}=${session}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}`,
      },
    );
  }

  if (route === "logout" && request.method === "POST") {
    return json(
      { ok: true },
      200,
      { "Set-Cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` },
    );
  }

  if (!(await isAuthenticated(request, env.ADMIN_SESSION_SECRET))) {
    return json({ error: "Please sign in to continue." }, 401);
  }

  if (route === "session" && request.method === "GET") {
    return json({ authenticated: true, resume: await currentResume(env.RESUMES) });
  }

  if (route === "settings" && (request.method === "GET" || request.method === "POST")) {
    if (!env.RESUMES) return json({ error: "Site settings storage is unavailable." }, 503);
    try {
      if (request.method === "GET") return json(await readSiteSettings(env.RESUMES));
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid settings request." }, 400); }
      try { validateSiteSettingsPatch(body); } catch (error) { return json({ error: error.message }, 400); }
      const settings = { ...await readSiteSettings(env.RESUMES), ...body };
      await env.RESUMES.put(SITE_SETTINGS_KEY, JSON.stringify(settings), {
        httpMetadata: { contentType: "application/json", cacheControl: "no-store" },
      });
      return json(settings);
    } catch {
      return json({ error: "Site settings could not be saved or loaded. Please try again." }, 503);
    }
  }

  if (route === "courses" && (request.method === "GET" || request.method === "POST")) {
    if (!env.RESUMES) return json({ error: "Course plan storage is unavailable." }, 503);
    try {
      if (request.method === "GET") {
        const object = await env.RESUMES.get(COURSE_PLAN_KEY);
        if (!object) return json({ plan: null, updatedAt: null });
        return json({ plan: await object.json(), updatedAt: object.uploaded?.toISOString?.() ?? null });
      }
      const raw = await request.text();
      if (raw.length > MAX_COURSE_PLAN_BYTES) return json({ error: "The plan is too large to save." }, 413);
      let plan;
      try {
        plan = validateCoursePlan(JSON.parse(raw));
      } catch (error) {
        return json({ error: error instanceof SyntaxError ? "Invalid plan request." : error.message }, 400);
      }
      const updatedAt = new Date().toISOString();
      await env.RESUMES.put(COURSE_PLAN_KEY, JSON.stringify(plan), {
        httpMetadata: { contentType: "application/json", cacheControl: "no-store" },
      });
      return json({ ok: true, updatedAt });
    } catch {
      return json({ error: "The course plan could not be saved or loaded. Please try again." }, 503);
    }
  }

  if (route === "closet" && (request.method === "GET" || request.method === "POST")) {
    if (!env.RESUMES) return json({ error: "Closet storage is unavailable." }, 503);
    try {
      if (request.method === "GET") {
        const object = await env.RESUMES.get(CLOSET_KEY);
        if (!object) return json({ closet: null });
        return json({ closet: await object.json() });
      }
      const raw = await request.text();
      if (raw.length > MAX_CLOSET_BYTES) return json({ error: "The closet is too large to save." }, 413);
      let closet;
      try {
        const sent = JSON.parse(raw);
        // A page left open since before there were notes doesn't send any, and mustn't wipe them.
        if (sent && sent.notes === undefined) sent.notes = (await (await env.RESUMES.get(CLOSET_KEY))?.json())?.notes;
        closet = validateCloset(sent);
      } catch (error) {
        return json({ error: error instanceof SyntaxError ? "Invalid closet request." : error.message }, 400);
      }
      await env.RESUMES.put(CLOSET_KEY, JSON.stringify(closet), {
        httpMetadata: { contentType: "application/json", cacheControl: "no-store" },
      });
      // Tidying up is optional: the save above already succeeded.
      await removeUnusedImages(env.RESUMES, closet).catch(() => {});
      return json({ ok: true });
    } catch {
      return json({ error: "The closet could not be saved or loaded. Please try again." }, 503);
    }
  }

  if (route === "closet/images" && request.method === "POST") {
    if (!env.RESUMES) return json({ error: "Closet storage is unavailable." }, 503);
    if (Number(request.headers.get("Content-Length")) > MAX_IMAGE_BYTES) return json({ error: "That picture is too large." }, 413);
    const picture = await request.arrayBuffer();
    if (picture.byteLength > MAX_IMAGE_BYTES) return json({ error: "That picture is too large." }, 413);
    const contentType = imageType(picture);
    if (!contentType) return json({ error: "That picture could not be read." }, 415);
    const image = crypto.randomUUID();
    try {
      await env.RESUMES.put(CLOSET_IMAGE_PREFIX + image, picture, { httpMetadata: { contentType } });
    } catch {
      return json({ error: "The picture could not be saved. Please try again." }, 503);
    }
    return json({ image });
  }

  if (route.startsWith("closet/images/") && request.method === "GET") {
    const image = route.slice("closet/images/".length);
    const object = isImageId(image) ? await env.RESUMES?.get(CLOSET_IMAGE_PREFIX + image) : null;
    if (!object) return json({ error: "Not found." }, 404);
    return new Response(object.body, {
      headers: {
        "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (route === "resume" && request.method === "POST") {
    if (!env.RESUMES) {
      return json({ error: "Resume storage has not been configured yet." }, 503);
    }

    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > MAX_FILE_SIZE) {
      return json({ error: "The PDF must be 10 MB or smaller." }, 413);
    }

    const file = await request.arrayBuffer();
    if (!file.byteLength || file.byteLength > MAX_FILE_SIZE) {
      return json({ error: "The PDF must be between 1 byte and 10 MB." }, 413);
    }

    const signature = new TextDecoder().decode(file.slice(0, 5));
    if (signature !== "%PDF-") {
      return json({ error: "The selected file is not a valid PDF." }, 415);
    }

    const uploadedAt = new Date();
    await env.RESUMES.put(RESUME_KEY, file, {
      httpMetadata: {
        contentType: "application/pdf",
        contentDisposition: 'inline; filename="Jalol-Satimov-Resume.pdf"',
        cacheControl: "public, max-age=0, must-revalidate",
      },
      customMetadata: {
        uploadedAt: uploadedAt.toISOString(),
      },
    });

    return json({
      ok: true,
      resume: { uploadedAt: uploadedAt.toISOString(), size: file.byteLength },
    });
  }

  return json({ error: "Not found." }, 404);
}
