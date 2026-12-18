import { PRODUCT_NAME } from "@/src/product";
import Ui from "./ui";
import "./theme.css";

export const metadata = {
  title: `${PRODUCT_NAME} · Workspace`,
  description: "Workspace for the projects, plan, and claims on this machine.",
};

export default function WorkspacePage() {
  return <Ui />;
}
