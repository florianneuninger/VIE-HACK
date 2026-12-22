/** Everything that happens before someone is signed in. */
import { z } from "zod";
import * as auth from "@/src/server/auth";
import { touchPerson } from "@/src/server/board";
import { setting } from "@/src/server/db";
import { body as read, checkHost, checkSameSite, clientAddress, failed, json, origin, sessionCookie, sessionToken, SIZE } from "@/src/server/http";
import { Oops } from "@/src/server/oops";

const field = z.string().max(300);

export async function GET(request: Request, { params }: RouteContext<"/api/door/[step]">): Promise<Response> {
  try {
    checkHost(request);
    const { step } = await params;
    if (step === "status") {
      return json({
        needsSetup: auth.needsSetup(),
        local: auth.isLocal(),
        signedIn: auth.personFor(sessionToken(request)) !== null,
        team: setting("team"),
      });
    }
    if (step === "invite") return json(auth.describeInvite(new URL(request.url).searchParams.get("code") ?? "", clientAddress(request)));
    throw new Oops("not_found", "Nothing here.", 404);
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request, { params }: RouteContext<"/api/door/[step]">): Promise<Response> {
  try {
    checkSameSite(request);
    const { step } = await params;
    const body = await read(request, SIZE.stranger);
    if (step === "out") {
      const token = sessionToken(request);
      if (token) auth.endSession(token);
      return json({}, { headers: { "set-cookie": sessionCookie(request, null) } });
    }
    if (step === "rescue") {
      const code = auth.rescue(z.object({ proof: field, email: z.string().max(300) }).parse(body));
      return json({ link: `${origin(request)}/join/${code}` });
    }
    const from = clientAddress(request);
    let personId: string;
    if (step === "setup") {
      const input = z.object({ key: field, name: field, team: field, email: field.optional(), password: field.optional() }).parse(body);
      personId = await auth.createOwner({ ...input, from });
    } else if (step === "enter") {
      personId = auth.enterLocal(z.object({ key: field }).parse(body).key, from);
    } else if (step === "in") {
      personId = await auth.signIn({ ...z.object({ email: field, password: field }).parse(body), from });
    } else if (step === "join") {
      const { code, ...input } = z.object({ code: field, name: field.optional(), email: field.optional(), password: field }).parse(body);
      personId = await auth.useInvite(code, { ...input, from });
    } else {
      throw new Oops("not_found", "Nothing here.", 404);
    }
    touchPerson(personId);
    // The new cookie takes the place of the old one, so nobody could end that session any more.
    const before = sessionToken(request);
    if (before) auth.endSession(before);
    const token = auth.startSession(personId, request.headers.get("user-agent"));
    return json({}, { headers: { "set-cookie": sessionCookie(request, token) } });
  } catch (error) {
    return failed(error instanceof z.ZodError ? new Oops("invalid", "Fill in every field.") : error);
  }
}
