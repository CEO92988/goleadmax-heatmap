import { requestPath } from "@/lib/marketing";
import { Marketing, metadataFor } from "@/components/public/marketing";
export const generateMetadata = () => metadataFor("/local-rank-heatmap");
export default async function Page({ searchParams }: PageProps<"/local-rank-heatmap">) {
  return <Marketing path="/local-rank-heatmap" destination={requestPath(await searchParams)} />;
}
