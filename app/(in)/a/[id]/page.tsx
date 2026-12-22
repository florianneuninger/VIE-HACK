import { AgentPage } from "@/src/ui/agent";

export default async function Page({ params }: PageProps<"/a/[id]">) {
  return <AgentPage id={(await params).id} />;
}
