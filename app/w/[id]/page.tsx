import { Frame, WindowView } from "@/components/step";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Frame title="Launch window"><WindowView id={id} /></Frame>;
}
