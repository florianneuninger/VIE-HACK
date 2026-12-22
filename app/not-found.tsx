import Link from "next/link";

export default function NotFound() {
  return (
    <main className="home">
      <h1 className="home-title">There is nothing here.</h1>
      <p className="quiet">
        The link may be old. <Link className="text-link" href="/">Go home</Link>
      </p>
    </main>
  );
}
