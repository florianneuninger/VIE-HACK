import { SettingsPage } from "@/src/ui/settings";

export default async function Page({ params }: PageProps<"/settings/[section]">) {
  return <SettingsPage section={(await params).section} />;
}
