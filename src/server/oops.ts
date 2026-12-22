/** An error with a sentence a person can act on. Anything else becomes "Something went wrong". */
export class Oops extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "Oops";
    this.code = code;
    this.status = status;
  }
}

export const notFound = (what: string) => new Oops("not_found", `${what} is gone. Someone may have removed it.`, 404);
export const notAllowed = (message = "Your role does not allow that. Ask an admin of this team.") => new Oops("forbidden", message, 403);

export function must<T>(value: T | null | undefined, what: string): T {
  if (value === undefined || value === null) throw notFound(what);
  return value;
}
