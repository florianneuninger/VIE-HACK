import { openFile } from "@/src/server/attachments";
import { checkHost, failed, fileResponse, signedIn } from "@/src/server/http";

export async function GET(request: Request, { params }: RouteContext<"/api/files/[id]">): Promise<Response> {
  try {
    checkHost(request);
    return fileResponse(request, openFile(signedIn(request).person, (await params).id));
  } catch (error) {
    return failed(error);
  }
}
