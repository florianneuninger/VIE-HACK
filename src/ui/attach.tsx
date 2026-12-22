"use client";
/** Pictures and files that go along: pasted, dropped anywhere on the page, or picked. */
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { DownloadSimple, File as FileIcon, Paperclip, X } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { Attachment } from "../shared/types";
import { Problem, send } from "./api";
import { Button, IconButton } from "./parts";
import { toast } from "./store";

/** The server says the same, but later. */
const MOST = 10;
const MAX = 10 * 1024 * 1024;
/** Models look at no more than this, and photos from a phone are far larger. */
const EDGE = 2000;
const ENOUGH = 3_500_000;
const KNOWN = ["image/png", "image/jpeg", "image/gif", "image/webp"];

const isPicture = (file: Attachment) => file.type.startsWith("image/");
const address = (file: Attachment) => `/api/files/${file.id}`;
const size = (bytes: number) => (bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** A picture in a kind and size that every agent can look at. Anything else stays as it is. */
async function prepare(file: File): Promise<{ data: Blob; name: string; picture: boolean }> {
  const asFile = { data: file, name: file.name, picture: false };
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return asFile;
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return asFile;
  const scale = Math.min(1, EDGE / Math.max(image.width, image.height));
  if (KNOWN.includes(file.type) && scale === 1 && file.size <= ENOUGH) return { ...asFile, picture: true };
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const paper = canvas.getContext("2d")!;
  paper.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const as = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.88));
  const stem = file.name.replace(/\.\w+$/, "");
  const sharp = file.type === "image/png" || file.type === "image/gif" ? await as("image/png") : null;
  if (sharp && sharp.size <= ENOUGH) return { data: sharp, name: `${stem}.png`, picture: true };
  // This kind knows nothing see-through, and would make it black.
  paper.globalCompositeOperation = "destination-over";
  paper.fillStyle = "#fff";
  paper.fillRect(0, 0, canvas.width, canvas.height);
  const photo = await as("image/jpeg");
  return photo ? { data: photo, name: `${stem}.jpg`, picture: true } : asFile;
}

async function upload(file: File): Promise<Attachment> {
  const { data, name, picture } = await prepare(file);
  if (data.size > MAX) throw new Problem(`${file.name} is too large. 10 MB is the most.`, "too_big");
  return send<Attachment>(`/api/files?name=${encodeURIComponent(name)}${picture ? "&picture=1" : ""}`, data);
}

// ------------------------------------------------------------------ whoever opened last gets what is dropped or pasted

interface Taker {
  take(files: File[]): void;
  show(over: boolean): void;
}
const takers: Taker[] = [];
let listening = false;

/** Also where nothing takes them: a file dropped next to the target must not replace this page. */
export function watchForFiles(): void {
  if (listening) return;
  listening = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const show = (over: boolean) => {
    clearTimeout(timer);
    for (const taker of takers) taker.show(over && taker === takers.at(-1));
    // Not every browser says so when the pointer leaves with the file.
    if (over) timer = setTimeout(() => show(false), 800);
  };
  const holdsFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
  addEventListener("dragover", (event) => {
    if (!holdsFiles(event)) return;
    // Otherwise the browser would leave this page and open the file.
    event.preventDefault();
    if (takers.length === 0) event.dataTransfer!.dropEffect = "none";
    else show(true);
  });
  addEventListener("dragleave", (event) => holdsFiles(event) && !event.relatedTarget && show(false));
  addEventListener("drop", (event) => {
    if (!holdsFiles(event)) return;
    event.preventDefault();
    show(false);
    takers.at(-1)?.take([...event.dataTransfer!.files]);
  });
  addEventListener("paste", (event) => {
    const data = event.clipboardData;
    // Office programs put a picture of the text next to the text. The text is what is meant.
    if (!data?.files.length || (data.types.includes("text/plain") && data.types.includes("text/html")) || takers.length === 0) return;
    event.preventDefault();
    takers.at(-1)!.take([...data.files]);
  });
}

export interface Upload {
  /** So many are on their way to the server. */
  pending: number;
  /** Someone holds a file over the page, and it would end up here. */
  over: boolean;
  add(files: File[]): void;
}

/** `onDone` gets each file once the server has it. `have`: how many are there already. */
export function useUpload(have: number, onDone: (file: Attachment) => unknown, off = false): Upload {
  const [pending, setPending] = useState(0);
  const [over, setOver] = useState(false);

  async function add(files: File[]) {
    const room = Math.max(0, MOST - have - pending);
    if (files.length > room) toast(`${MOST} files fit into one message.`, true);
    const chosen = files.slice(0, room);
    setPending((now) => now + chosen.length);
    // One after the other, so that they stay in order.
    for (const file of chosen) {
      try {
        await onDone(await upload(file));
      } catch (error) {
        toast(error instanceof Problem ? error.message : `${file.name} could not be read.`, true);
      }
      setPending((now) => now - 1);
    }
  }

  const latest = useRef(add);
  useEffect(() => {
    latest.current = add;
  });
  useEffect(() => {
    if (off) return;
    const taker: Taker = { take: (files) => void latest.current(files), show: setOver };
    takers.push(taker);
    return () => void takers.splice(takers.indexOf(taker), 1);
  }, [off]);
  return { pending, over, add: (files) => void add(files) };
}

// ------------------------------------------------------------------ what it looks like

export function AddFiles({ upload, words }: { upload: Upload; words?: string }) {
  const field = useRef<HTMLInputElement>(null);
  const open = () => field.current?.click();
  return (
    <>
      <input
        ref={field}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          upload.add([...(event.target.files ?? [])]);
          // The same file can be picked again.
          event.target.value = "";
        }}
      />
      {words ? (
        <Button look="bare" size="small" onClick={open}>
          <Paperclip size={15} /> {words}
        </Button>
      ) : (
        <IconButton label="Add a picture or a file" onClick={open}>
          <Paperclip size={17} />
        </IconButton>
      )}
    </>
  );
}

/** The files next to something that is still being written. */
export function FileRow({ files, pending = 0, onDrop }: { files: Attachment[]; pending?: number; onDrop?: (file: Attachment) => void }) {
  if (files.length === 0 && pending === 0) return null;
  return (
    <ul className="files" aria-label="Files that go along">
      {files.map((file) => (
        <li key={file.id}>
          <OneFile file={file} />
          {onDrop && (
            <button type="button" className="files-drop" aria-label={`Take out ${file.name}`} onClick={() => onDrop(file)}>
              <X size={11} weight="bold" />
            </button>
          )}
        </li>
      ))}
      {Array.from({ length: pending }, (_, index) => (
        <li key={`pending-${index}`} className="files-wait" aria-label="On its way">
          <span className="spinner" />
        </li>
      ))}
    </ul>
  );
}

export function OneFile({ file }: { file: Attachment }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  if (!isPicture(file) || broken) {
    return (
      <a className="files-name" href={address(file)} download={file.name} title={file.name}>
        <FileIcon size={18} />
        <span className="cut">{file.name}</span>
        <span className="quiet num">{size(file.size)}</span>
      </a>
    );
  }
  return (
    <>
      <button type="button" className="files-picture" aria-label={`Look at ${file.name}`} onClick={() => setOpen(true)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- private, and small already */}
        <img src={address(file)} alt="" draggable={false} onError={() => setBroken(true)} />
      </button>
      <BaseDialog.Root open={open} onOpenChange={setOpen}>
        <BaseDialog.Portal>
          <BaseDialog.Backdrop className="shade" />
          <BaseDialog.Popup className="look" onClick={(event) => event.target === event.currentTarget && setOpen(false)}>
            <BaseDialog.Title className="sr">{file.name}</BaseDialog.Title>
            {/* eslint-disable-next-line @next/next/no-img-element -- private, and small already */}
            <img src={address(file)} alt={file.name} draggable={false} />
            <div className="look-foot">
              <span className="cut">{file.name}</span>
              <a className="btn btn-line btn-small" href={address(file)} download={file.name}>
                <DownloadSimple size={15} /> Save
              </a>
              <BaseDialog.Close className="btn btn-line btn-small">Close</BaseDialog.Close>
            </div>
          </BaseDialog.Popup>
        </BaseDialog.Portal>
      </BaseDialog.Root>
    </>
  );
}
