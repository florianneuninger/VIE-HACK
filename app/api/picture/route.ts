/** A picture an agent changed: how it was, or how it is now. */
import { checkHost, failed, fileResponse, signedIn } from "@/src/server/http";
import { pictureOf } from "@/src/server/projects";

export async function GET(request: Request): Promise<Response> {
  try {
    checkHost(request);
    signedIn(request);
    const query = new URL(request.url).searchParams;
    return fileResponse(request, await pictureOf(query.get("agent") ?? "", query.get("path") ?? "", query.has("before")));
  } catch (error) {
    return failed(error);
  }
}
