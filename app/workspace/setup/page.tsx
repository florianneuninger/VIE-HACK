import { PRODUCT_NAME } from "@/src/product";
import SetupScreen from "./setup";
import "../theme.css";

export const metadata = {
  title: `${PRODUCT_NAME} · Setup`,
  description: "Who you are, the coding agents on this machine, and your repositories.",
};

export default function SetupPage() {
  return <SetupScreen />;
}
