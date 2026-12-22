import { snapshot } from "@/src/server/board";
import { checkHost, failed, json, signedIn } from "@/src/server/http";

export async function GET(request: Request): Promise<Response> {
  try {
    checkHost(request);
    return json(snapshot(signedIn(request).person));
  } catch (error) {
    return failed(error);
  }
}
