import { ProjectPage } from "@/src/ui/board";

export default async function Page({ params }: PageProps<"/p/[slug]">) {
  return <ProjectPage slug={(await params).slug} />;
}
