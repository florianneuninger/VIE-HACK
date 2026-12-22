import { digest } from "@/src/server/crypto";
import { BEAT, checkHost, eventStream, failed, signedIn } from "@/src/server/http";
import { listen } from "@/src/server/live";
import type { LiveEvent } from "@/src/shared/types";

export async function GET(request: Request): Promise<Response> {
  try {
    checkHost(request);
    const { person, session } = signedIn(request);
    return eventStream<LiveEvent>(request, (send, close) => {
      send({ type: "hello", every: BEAT });
      return listen({ personId: person.id, session: digest(session), send, close });
    }, { type: "beat", every: BEAT });
  } catch (error) {
    return failed(error);
  }
}
