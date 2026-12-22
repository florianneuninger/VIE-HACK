/** Takes in a picture or a file. It belongs to nobody but the person until a message or a task goes out with it. */
import { keepFile } from "@/src/server/attachments";
import { bytes, checkSameSite, failed, json, signedIn, SIZE } from "@/src/server/http";

export async function POST(request: Request): Promise<Response> {
  try {
    checkSameSite(request, "application/octet-stream");
    const { person } = signedIn(request);
    const query = new URL(request.url).searchParams;
    return json(keepFile(person, query.get("name") ?? "", await bytes(request, SIZE.file), query.get("picture") === "1"));
  } catch (error) {
    return failed(error);
  }
}
