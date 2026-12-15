import { envOnly } from "@/tools/geogrid/providers";

const SOURCE_URL = "https://github.com/CEO92988/goleadmax-heatmap";

export function SourceLink() {
  return <a className="underline" href={envOnly("SOURCE_URL") ?? SOURCE_URL} rel="noreferrer">Source code (AGPL-3.0)</a>;
}
