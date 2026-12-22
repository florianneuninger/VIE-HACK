/** Holds one line to the server for all tabs of this browser. It ends when the last of them is closed. */
import { openLine, type FromWorker, type Heard, type Line, type ToWorker } from "./line";

const pages = new Set<MessagePort>();
let line: Line | null = null;
/** How things stand, for a page that joins later: the greeting while the line works, `lost` while it does not. */
let state: Heard | null = null;

const tell = (page: MessagePort, what: FromWorker) => page.postMessage(what);

function join(page: MessagePort): void {
  pages.add(page);
  if (state) tell(page, state);
  line ??= openLine((heard) => {
    if (heard.type === "hello" || heard.type === "lost") state = heard;
    for (const one of pages) tell(one, heard);
  });
}

function leave(page: MessagePort): void {
  pages.delete(page);
  if (pages.size > 0) return;
  line?.close();
  line = null;
  state = null;
}

(self as unknown as { onconnect: (event: MessageEvent) => void }).onconnect = ({ ports: [page] }) => {
  if (!page) return;
  page.onmessage = ({ data }: MessageEvent<ToWorker>) => {
    if (data === "bye") return leave(page);
    tell(page, { type: "here" });
    line?.look();
  };
  join(page);
};
