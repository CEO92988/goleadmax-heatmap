import { SourceLink } from "@/components/public/source-link";

export default function ShareLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <footer className="py-6 text-center text-sm">
        <SourceLink />
      </footer>
    </>
  );
}
