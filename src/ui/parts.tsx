"use client";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { Select as BaseSelect } from "@base-ui/react/select";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { Tooltip } from "@base-ui/react/tooltip";
import { Check, CaretDown, Copy, X } from "@phosphor-icons/react";
import { useId, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ComponentProps, type ReactElement, type ReactNode } from "react";
import type { Person } from "../shared/types";
import { initials } from "./look";
import { attempt, dropToast, toast, useBoard } from "./store";

type Look = "main" | "line" | "bare" | "bad";

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  look?: Look;
  size?: "small" | "large";
  wide?: boolean;
  busy?: boolean;
  /** May take a while: the button shows that and ignores further clicks. Failures are shown to the person. */
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => unknown;
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({ look = "line", size, wide, busy: outside, onClick, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  const [inside, setInside] = useState(false);
  const busy = outside ?? inside;
  return (
    <button
      type={type}
      className={["btn", `btn-${look}`, size && `btn-${size}`, wide && "btn-wide", className].filter(Boolean).join(" ")}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={
        onClick &&
        ((event) => {
          const result = onClick(event);
          if (!(result instanceof Promise)) return;
          setInside(true);
          void attempt(() => result).finally(() => setInside(false));
        })
      }
      {...rest}
    >
      {busy && <span className="spinner" />}
      {children}
    </button>
  );
}

/** People type `code` too. Everything else stays exactly as written. */
export const withCode = (text: string): ReactNode[] => text.split(/(`[^`\n]+`)/).map((part, index) => (index % 2 === 1 ? <code key={index}>{part.slice(1, -1)}</code> : part));

export function Tip({ text, children, side = "top" }: { text: ReactNode; children: ReactElement; side?: "top" | "right" | "bottom" | "left" }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={7} className="pop-layer">
          <Tooltip.Popup className="tip">{text}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function IconButton({ label, className, side, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; side?: "top" | "right" | "bottom" | "left"; ref?: React.Ref<HTMLButtonElement> }) {
  return (
    <Tip text={label} side={side}>
      <button type="button" aria-label={label} className={["icon-btn", className].filter(Boolean).join(" ")} {...rest} />
    </Tip>
  );
}

/** The key people hold for shortcuts. The server cannot know it, so it starts with the common one. */
export const useMod = (): string =>
  useSyncExternalStore(
    () => () => {},
    () => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl "),
    () => "Ctrl ",
  );

// ------------------------------------------------------------------ menu

export type MenuEntry =
  | { label: string; icon?: ReactNode; help?: string; bad?: boolean; disabled?: boolean; onSelect: () => unknown }
  | { heading: string }
  | "line";

export function Menu({ trigger, entries, align = "end" }: { trigger: ReactElement; entries: (MenuEntry | false | null | undefined)[]; align?: "start" | "end" }) {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner align={align} sideOffset={6} className="pop-layer">
          <BaseMenu.Popup className="pop">
            {entries.map((entry, index) => {
              if (!entry) return null;
              if (entry === "line") return <BaseMenu.Separator key={index} className="pop-line" />;
              if ("heading" in entry) return <div key={index} className="pop-label">{entry.heading}</div>;
              return (
                <BaseMenu.Item key={index} className="pop-item" data-bad={entry.bad || undefined} disabled={entry.disabled} onClick={() => void attempt(async () => entry.onSelect())}>
                  {entry.icon}
                  <span className="pop-text">
                    {entry.label}
                    {entry.help && <span className="pop-help">{entry.help}</span>}
                  </span>
                </BaseMenu.Item>
              );
            })}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

// ------------------------------------------------------------------ select

export interface Choice {
  value: string;
  label: string;
  /** Said instead once it is chosen, where there is little room. */
  short?: string;
  help?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export function Picker({ label, value, choices, onChange, icon, boxed, id }: { label: string; value: string; choices: Choice[]; onChange: (value: string) => void; icon?: ReactNode; boxed?: boolean; id?: string }) {
  const current = choices.find((choice) => choice.value === value);
  return (
    <BaseSelect.Root value={value} onValueChange={(next) => next !== null && onChange(next)} items={choices}>
      <BaseSelect.Trigger className={boxed ? "picker picker-boxed" : "picker"} aria-label={`${label}: ${current?.label ?? "not set"}`} id={id}>
        {current?.icon ?? icon}
        <span className="cut">{current?.short ?? current?.label ?? label}</span>
        <CaretDown size={11} weight="bold" />
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={6} alignItemWithTrigger={false} align="start" className="pop-layer">
          <BaseSelect.Popup className="pop">
            {choices.map((choice) => (
              <BaseSelect.Item key={choice.value} value={choice.value} disabled={choice.disabled} className="pop-item">
                {choice.icon}
                <span className="pop-text">
                  <BaseSelect.ItemText>{choice.label}</BaseSelect.ItemText>
                  {choice.help && <span className="pop-help">{choice.help}</span>}
                </span>
                <BaseSelect.ItemIndicator className="pop-check">
                  <Check size={14} weight="bold" />
                </BaseSelect.ItemIndicator>
              </BaseSelect.Item>
            ))}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

// ------------------------------------------------------------------ dialog

export function Dialog({ open, onClose, title, width, children, foot, bare }: { open: boolean; onClose: () => void; title: string; width?: number; children: ReactNode; foot?: ReactNode; bare?: boolean }) {
  return (
    <BaseDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="shade" />
        <BaseDialog.Popup className="dialog" style={width ? ({ "--dialog-width": `${width}px` } as React.CSSProperties) : undefined}>
          {bare ? (
            <BaseDialog.Title className="sr">{title}</BaseDialog.Title>
          ) : (
            <div className="dialog-head">
              <BaseDialog.Title>{title}</BaseDialog.Title>
              <BaseDialog.Close className="icon-btn" aria-label="Close">
                <X size={16} />
              </BaseDialog.Close>
            </div>
          )}
          {bare ? children : <div className="dialog-body">{children}</div>}
          {foot && <div className="dialog-foot">{foot}</div>}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

/** Asks before something that cannot be taken back. */
export function Confirm({ open, onClose, title, children, action, onConfirm }: { open: boolean; onClose: () => void; title: string; children: ReactNode; action: string; onConfirm: () => Promise<unknown> }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      width={440}
      foot={
        <>
          <Button look="bare" onClick={onClose}>
            Cancel
          </Button>
          <Button look="bad" onClick={async () => onConfirm().then(onClose)}>
            {action}
          </Button>
        </>
      }
    >
      <p className="quiet">{children}</p>
    </Dialog>
  );
}

// ------------------------------------------------------------------ forms

export function Field({ label, help, children }: { label: string; help?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {help && <p className="field-help">{help}</p>}
    </div>
  );
}

export function TextField({ label, help, ...rest }: { label: string; help?: ReactNode } & ComponentProps<"input">) {
  return (
    <Field label={label} help={help}>
      {(id) => <input id={id} className="input" {...rest} />}
    </Field>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => unknown; label: string; disabled?: boolean }) {
  return (
    <BaseSwitch.Root className="switch" checked={checked} disabled={disabled} aria-label={label} onCheckedChange={(next) => void attempt(async () => onChange(next))}>
      <BaseSwitch.Thumb className="switch-thumb" />
    </BaseSwitch.Root>
  );
}

/** Copies, and is true for a moment afterwards. */
function useCopy(): [boolean, (text: string) => Promise<void>] {
  const [done, setDone] = useState(false);
  return [
    done,
    async (text) => {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        return toast("Your browser did not allow copying. Select the text instead.", true);
      }
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    },
  ];
}

/** Code in an answer. It scrolls sideways, so the keyboard has to be able to reach it. */
export function CodeBlock({ children }: { children?: ReactNode }) {
  const [done, copy] = useCopy();
  const code = useRef<HTMLPreElement>(null);
  return (
    <div className="code">
      <pre ref={code} tabIndex={0}>
        {children}
      </pre>
      <button type="button" className="icon-btn code-copy" aria-label={done ? "Copied" : "Copy this code"} onClick={() => copy(code.current!.innerText.replace(/\n$/, ""))}>
        {done ? <Check size={15} weight="bold" /> : <Copy size={15} />}
      </button>
    </div>
  );
}

/** When there is no room for all of it, the folder gives way and the file name stays. */
export function PathName({ path }: { path: string }) {
  const name = path.lastIndexOf("/") + 1;
  return (
    <span className="path mono" title={path}>
      {name > 0 && <span className="path-folder">{path.slice(0, name)}</span>}
      <span className="path-file">{path.slice(name)}</span>
    </span>
  );
}

export function CopyLine({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, copy] = useCopy();
  return (
    <div className="copy">
      {/* Too long for its box, so the keyboard has to be able to scroll it. */}
      <code tabIndex={0} role="group" aria-label="What to copy">
        {text}
      </code>
      <Button
        size="small"
        onClick={() => copy(text)}
      >
        {done ? <Check size={14} weight="bold" /> : <Copy size={14} />}
        {done ? "Copied" : label}
      </Button>
    </div>
  );
}

// ------------------------------------------------------------------ people

export function Avatar({ person, size = 26 }: { person: Person | undefined; size?: number }) {
  const name = person?.name ?? "Someone who left";
  return (
    <span className="avatar" style={{ "--size": `${size}px` } as React.CSSProperties} title={name}>
      {person ? initials(name) : "–"}
    </span>
  );
}

export function Toasts() {
  const toasts = useBoard((state) => state.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((item) => (
        <div key={item.id} className="toast">
          <span>{item.text}</span>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dropToast(item.id)}>
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

const NUMBER = new Intl.NumberFormat("en");

export function Changes({ files, added, removed }: { files?: number; added: number; removed: number }) {
  return (
    <span>
      {files !== undefined && `${NUMBER.format(files)} ${files === 1 ? "file" : "files"} `}
      {(added > 0 || removed === 0) && <span className="plus">+{NUMBER.format(added)}</span>} {removed > 0 && <span className="minus">−{NUMBER.format(removed)}</span>}
    </span>
  );
}
