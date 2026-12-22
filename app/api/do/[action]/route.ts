import { body, checkSameSite, failed, json, origin, signedIn, SIZE } from "@/src/server/http";
import { perform } from "@/src/server/rpc";

export async function POST(request: Request, { params }: RouteContext<"/api/do/[action]">): Promise<Response> {
  try {
    checkSameSite(request);
    const caller = signedIn(request);
    const { action } = await params;
    return json(await perform(action, { ...caller, origin: origin(request) }, await body(request, SIZE.person)));
  } catch (error) {
    return failed(error);
  }
}
