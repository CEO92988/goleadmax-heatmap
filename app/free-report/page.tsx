import { Marketing, metadataFor } from "@/components/public/marketing";
export const generateMetadata = () => metadataFor("/free-report");
export default function Page() {
  return <Marketing path="/free-report" />;
}
