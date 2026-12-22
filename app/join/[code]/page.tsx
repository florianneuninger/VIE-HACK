import { Join } from "@/src/ui/door";

export default async function Page({ params }: PageProps<"/join/[code]">) {
  return <Join code={(await params).code} />;
}
