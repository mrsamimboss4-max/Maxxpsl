import Link from "next/link";

export default function RootNotFound() {
  return (
    <html lang="en" className="dark">
      <body className="flex min-h-screen flex-col items-center justify-center bg-[#09090b] px-6 text-center text-[#fafafa]">
        <p className="font-mono text-xs tracking-widest text-[#f5c451] uppercase">
          404 · Not Found
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          Page Not Found
        </h1>
        <p className="mt-3 max-w-md text-sm text-zinc-400">
          The page you requested could not be found on freepslrating.com.
        </p>
        <Link
          href="/en"
          className="mt-6 inline-flex items-center rounded-full bg-[#fafafa] px-5 py-2.5 text-sm font-medium text-[#09090b] transition-colors hover:bg-zinc-200 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
        >
          Back to PSL Scanner
        </Link>
      </body>
    </html>
  );
}
