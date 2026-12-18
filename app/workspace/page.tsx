import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ui from "./ui";
import "./theme.css";

export const metadata = {
  title: "TBD · Workspace",
  description: "UI sample of the workspace. Nothing is connected.",
};

const names = ["README.md", "SPEC.md", "BRAND_GUIDE.md"];

export default function WorkspacePage() {
  const docs = names.map((name) => ({
    name,
    text: readFileSync(join(process.cwd(), name), "utf8"),
  }));
  return <Ui docs={docs} />;
}
